// 第四关：CIRCUS（马戏团）—— 小丑装马里奥的帐篷大秀。
// 只保留小霸王《马戏团》(Konami, 1984) 的三个核心项目：
//   蹦床：踩上垫面直接高弹，是够到高空平台与金币的唯一手段；
//   火圈：圈体周期性喷火，必须等火焰熄灭的空档穿圈而过；
//   滚球 / 猴子：地面杂耍干扰，碰到或掉进火坑即丢命。
// 手感、镜头、检查点、Boss 三阶段与结算全部对齐第三关，保持连续难度。
import { VIEW_W, VIEW_H } from './config.js';
import { SPRITES, drawSprite, drawCoin } from './sprites.js';
import { STAGE, FLOOR, HOOP_RADIUS, ENEMY_SIZE, CLEAR_BONUS, BOSS_SCORE } from './circusData.js';

const GRAVITY = 0.5;
const MAX_FALL = 11;
const RUN_MAX = 2.9;
const JUMP_V = -10.8;
const COYOTE_FRAMES = 6;         // 土狼时间：踏空后仍可起跳的宽限帧
const JUMP_BUFFER = 6;           // 跳跃预输入：落地前按下也能生效
const BOUNCE_V = -17.2;          // 蹦床弹速（约 296px 弹高）
const TRAMP_TOP = FLOOR - 12;
const BALL_LIMIT = 3;
const BALL_COOLDOWN = 16;
const HOOP_PERIOD = 168;         // 火圈周期：102 帧安全 + 66 帧喷火
const HOOP_LIT_FRAMES = 66;
const HOOP_WARN = 24;
const HOOP_HIT_R = HOOP_RADIUS - 4;   // 判定略小于火焰外观，给玩家留出容错

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const hit = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const circleHitsBox = (cx, cy, r, box) => {
  const nx = clamp(cx, box.x, box.x + box.w);
  const ny = clamp(cy, box.y, box.y + box.h);
  return (cx - nx) ** 2 + (cy - ny) ** 2 < r * r;
};

export class CircusStage {
  constructor(carry = {}) {
    this.carry = carry;
    this.godMode = !!carry.godMode;
    this.reset();
  }

  reset() {
    const c = this.carry;
    this.score = c.score || 0;
    this.coins = c.coins || 0;
    this.hp = c.lives ?? 5;
    this.frame = 0;
    this.shake = 0;
    this.screenFlash = 0;
    this.screenFlashColor = '#fff';
    this.banner = null;
    this.state = 'intro';
    this.stateT = 0;
    this.buildStage();
  }

  // ---------------- 关卡装配 ----------------

  buildStage() {
    const s = STAGE;
    this.worldWidth = s.width;
    this.goalX = s.goalX;
    this.cameraX = 0;
    this.platforms = s.platforms.map((p) => ({ ...p }));
    this.pits = s.pits.map((p) => ({ ...p }));
    this.trampolines = s.trampolines.map((t) => ({ ...t, y: TRAMP_TOP, squash: 0 }));
    this.hoops = s.hoops.map((h) => ({
      x: h.x, y: FLOOR - HOOP_RADIUS, r: HOOP_RADIUS,
      speed: h.speed, angle: h.phase,
      t: Math.floor((h.phase / (Math.PI * 2)) * HOOP_PERIOD + HOOP_PERIOD) % HOOP_PERIOD,
      lit: false, warn: false,
    }));
    this.coinsList = s.coins.map((c) => ({ ...c, w: 14, h: 14, alive: true, t: Math.random() * 6 }));
    this.enemies = s.enemies.map((e) => this.initEnemy(e));
    this.checkpoints = s.checkpoints.map((x) => ({ x, y: FLOOR - 62, w: 30, h: 62, taken: false }));
    this.balls = [];
    this.bossBullets = [];
    this.particles = [];
    this.goalOpen = false;
    this.boss = {
      ...s.boss,
      hp: s.boss.hp,
      maxHp: s.boss.hp,
      active: false,
      dead: false,
      t: 0,
      phase: 1,
      vy: 0,
      dir: -1,
      fireCd: 100,
      rollCd: 150,
      flash: 0,
    };

    this.player = {
      x: 60, y: FLOOR - 28, w: 20, h: 28,
      vx: 0, vy: 0, onGround: false, facing: 1, anim: 0,
      invuln: 90, dead: false, jumpBuffer: 0, coyote: 0,
      ballCd: 0, weapon: 'ball', bounceLock: 0,
    };
    this.checkpointX = 60;
  }

  initEnemy(e) {
    const [w, h] = ENEMY_SIZE[e.kind];
    const en = {
      ...e, w, h, baseX: e.x, dir: -1, alive: true,
      t: Math.random() * 60, flash: 0,
    };
    if (e.y > FLOOR - 30) en.y = FLOOR - h;
    const span = this.surfaceSpan(en);
    // 每个杂耍演员只在自己的表演区内来回，不会一路走到出生点
    const range = e.kind === 'ball' ? 130 : 110;
    en.minX = Math.max(span[0], e.x - range);
    en.maxX = Math.min(span[1], e.x + range);
    return en;
  }

  // 敌人在其所在平面上的可行走区间（避开火坑）
  surfaceSpan(e) {
    const footY = e.y + e.h;
    const plat = this.platforms.find((p) => Math.abs(p.y - footY) < 8 && e.x + e.w > p.x && e.x < p.x + p.w);
    if (plat) return [plat.x + 4, plat.x + plat.w - e.w - 4];
    let left = 0;
    let right = this.worldWidth;
    for (const pit of this.pits) {
      if (pit.x + pit.w <= e.x) left = Math.max(left, pit.x + pit.w + 6);
      if (pit.x >= e.x + e.w) right = Math.min(right, pit.x - 6);
    }
    return [left, right - e.w];
  }

  // ---------------- 主更新 ----------------

  update(input) {
    this.frame++;
    if (this.shake > 0) this.shake--;
    if (this.screenFlash > 0) this.screenFlash--;
    if (this.banner) {
      this.banner.t++;
      if (this.banner.t > this.banner.life) this.banner = null;
    }

    if (this.state === 'intro') {
      this.stateT++;
      if (this.stateT > 120 || input.shoot || input.jumpPressed) {
        this.state = 'play';
        this.stateT = 0;
      }
      return;
    }
    if (this.state === 'gameover') {
      if (input.restartPressed) {
        this.carry = { ...this.carry, continuous: false };
        this.reset();
      }
      return;
    }
    if (this.state === 'ending') {
      this.stateT++;
      return;
    }
    if (this.state === 'cleared') {
      this.stateT++;
      this.updateParticles();
      if (this.stateT > 90) this.state = 'ending';
      return;
    }
    if (this.state === 'dying') {
      this.stateT++;
      const p = this.player;
      p.vy = Math.min(MAX_FALL, p.vy + GRAVITY);
      p.y += p.vy;
      this.updateParticles();
      if (this.stateT > 80) this.respawn();
      return;
    }
    if (this.state !== 'play') return;

    const prevX = this.player.x;
    this.updatePlayer(input);
    this.updateHoops();
    this.updateBalls();
    this.updateEnemies();
    this.updateBoss();
    this.updateBossBullets();
    this.updateCoins();
    this.updateCheckpoints(prevX);
    this.updateGoal();
    this.updateParticles();

    this.cameraX = clamp(this.player.x - VIEW_W * 0.36, 0, Math.max(0, this.worldWidth - VIEW_W));
  }

  updatePlayer(input) {
    const p = this.player;
    const prevFeet = p.y + p.h;

    const move = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    if (move) {
      p.vx += move * 0.34;
      p.facing = move;
    } else {
      p.vx *= p.onGround ? 0.74 : 0.94;
    }
    p.vx = clamp(p.vx, -RUN_MAX, RUN_MAX);

    if (input.jumpPressed) p.jumpBuffer = JUMP_BUFFER;
    else if (p.jumpBuffer > 0) p.jumpBuffer--;

    if (p.onGround) p.coyote = COYOTE_FRAMES;
    else if (p.coyote > 0) p.coyote--;

    if (p.jumpBuffer > 0 && p.coyote > 0) {
      p.vy = JUMP_V;
      p.onGround = false;
      p.jumpBuffer = 0;
      p.coyote = 0;
    }
    // 蹦床弹起是固定弹道，不因松开跳跃键而被截断
    if (p.bounceLock > 0) p.bounceLock--;
    else if (!input.jump && p.vy < -4) p.vy = -4;   // 可变跳高
    p.vy = Math.min(MAX_FALL, p.vy + GRAVITY);

    p.x = clamp(p.x + p.vx, 0, this.worldWidth - p.w);
    p.y += p.vy;
    p.onGround = false;

    // 蹦床：下落途中踩到垫面直接弹起，越过普通跳跃高度
    let bounced = false;
    if (p.vy > 2) {
      for (const t of this.trampolines) {
        if (p.x + p.w > t.x + 4 && p.x < t.x + t.w - 4 &&
            prevFeet <= t.y + 2 && p.y + p.h >= t.y) {
          p.y = t.y - p.h;
          p.vy = BOUNCE_V;
          p.onGround = false;
          p.bounceLock = 30;
          t.squash = 12;
          bounced = true;
          this.spark(p.x + p.w / 2, t.y, '#ffe066', 8);
          break;
        }
      }
    }

    if (!bounced) {
      const overPit = this.pits.some((g) => p.x + p.w * 0.65 > g.x && p.x + p.w * 0.35 < g.x + g.w);
      if (!overPit && p.y + p.h >= FLOOR && prevFeet <= FLOOR + 16) {
        p.y = FLOOR - p.h;
        p.vy = 0;
        p.onGround = true;
      }
      for (const q of this.platforms) {
        if (p.x + p.w > q.x && p.x < q.x + q.w && prevFeet <= q.y && p.y + p.h >= q.y) {
          p.y = q.y - p.h;
          p.vy = 0;
          p.onGround = true;
        }
      }
    }

    if (p.invuln > 0) p.invuln--;
    if (p.ballCd > 0) p.ballCd--;
    p.anim += Math.abs(p.vx) * 0.25;

    if (input.shoot) this.throwBall();

    // 掉进火坑必死
    if (p.y > VIEW_H + 40) this.die('pit');
  }

  // ---------------- 彩球（C 键投掷） ----------------

  throwBall() {
    const p = this.player;
    if (p.ballCd > 0 || this.balls.length >= BALL_LIMIT) return;
    p.ballCd = BALL_COOLDOWN;
    this.balls.push({
      x: p.x + p.w / 2 + p.facing * 10,
      y: p.y + 12,
      vx: p.facing * 6.2,
      vy: -2.4,
      w: 14, h: 14,
      life: 110, t: 0, rot: 0, bounces: 0,
    });
    this.spark(p.x + p.w / 2 + p.facing * 12, p.y + 12, '#ffe066', 3);
  }

  updateBalls() {
    for (const b of this.balls) {
      b.t++;
      b.vy += 0.26;
      b.x += b.vx;
      b.y += b.vy;
      b.rot += b.vx * 0.05;
      b.life--;
      if (b.y + b.h >= FLOOR && b.vy > 0 && b.bounces < 1) {
        b.y = FLOOR - b.h;
        b.vy = -3.4;
        b.bounces++;
      }
    }

    const remove = new Set();
    for (const b of this.balls) {
      if (b.life <= 0 || b.x < -24 || b.x > this.worldWidth + 24 || b.y > VIEW_H + 40) remove.add(b);

      for (const e of this.enemies) {
        if (!e.alive || !hit(b, e)) continue;
        e.alive = false;
        remove.add(b);
        this.score += 100;
        this.spark(e.x + e.w / 2, e.y + e.h / 2, '#ffd166', 12);
        break;
      }

      if (this.boss && !this.boss.dead && this.boss.active && hit(b, this.boss)) {
        this.damageBoss(1);
        remove.add(b);
      }
    }
    this.balls = this.balls.filter((b) => !remove.has(b));
  }

  // ---------------- 火圈 ----------------

  updateHoops() {
    const p = this.player;
    const box = { x: p.x + 3, y: p.y + 2, w: p.w - 6, h: p.h - 4 };
    for (const h of this.hoops) {
      h.t = (h.t + 1) % HOOP_PERIOD;
      h.angle += h.speed;
      h.lit = h.t >= HOOP_PERIOD - HOOP_LIT_FRAMES;
      h.warn = h.t >= HOOP_PERIOD - HOOP_LIT_FRAMES - HOOP_WARN && !h.lit;
      // 站在火圈上方的看台上不算被烧到，只有落进圈内才会受伤
      const insideHeight = box.y + box.h > h.y - h.r + 10;
      if (h.lit && insideHeight && circleHitsBox(h.x, h.y, HOOP_HIT_R, box)) this.die('fire');
    }
  }

  // ---------------- 敌人 ----------------

  updateEnemies() {
    const p = this.player;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      e.t++;
      if (e.flash > 0) e.flash--;

      const speed = e.kind === 'ball' ? 1.5 : 0.55;
      e.x += e.dir * speed;
      if (e.x <= e.minX) { e.x = e.minX; e.dir = 1; }
      if (e.x >= e.maxX) { e.x = e.maxX; e.dir = -1; }

      if (p.invuln <= 0 && hit(e, p)) this.die('enemy');
    }
    this.enemies = this.enemies.filter((e) => e.alive);
  }

  // ---------------- 金币 / 检查点 / 终点 ----------------

  updateCoins() {
    const p = this.player;
    for (const c of this.coinsList) {
      if (!c.alive) continue;
      c.t += 0.1;
      if (!hit(c, p)) continue;
      c.alive = false;
      this.coins++;
      this.score += 200;
      if (this.coins >= 100) { this.coins -= 100; this.hp++; }
      this.spark(c.x + 7, c.y + 7, '#ffe066', 8);
    }
  }

  updateCheckpoints(prevX = this.player.x) {
    const p = this.player;
    if (p.dead || p.x < prevX) return;
    for (const c of this.checkpoints) {
      // 旗杆按横向经过存档，高跳也能触发；复活点只向前推进。
      if (c.x <= this.checkpointX || p.x + p.w <= c.x || prevX >= c.x + c.w) continue;
      c.taken = true;
      this.checkpointX = c.x;
      this.banner = { text: 'CHECKPOINT', sub: '复活点已记录', t: 0, life: 70 };
      this.spark(c.x + 15, c.y + 10, '#7dff95', 14);
      this.flash('#baffc8', 8);
    }
  }

  updateGoal() {
    if (!this.goalOpen) return;
    const p = this.player;
    if (p.x + p.w < this.goalX) return;
    const bonus = Math.round(Math.max(0, this.hp) * 500) + CLEAR_BONUS;
    this.score += bonus;
    this.state = 'cleared';
    this.stateT = 0;
    this.clearBonus = bonus;
    this.banner = null;
    this.spark(this.goalX, FLOOR - 40, '#ffd166', 24);
    this.flash('#fff0a8', 18);
  }

  // ---------------- Boss：火圈狮子 ----------------

  updateBoss() {
    const b = this.boss;
    if (!b || b.dead) return;
    if (!b.active) {
      if (this.player.x > b.x - STAGE.boss.activateRange) {
        b.active = true;
        this.banner = { text: 'FIRE LION', sub: '火圈狮子登场', t: 0, life: 80 };
        this.flash('#ffb06a', 10);
      } else return;
    }
    b.t++;
    if (b.flash > 0) b.flash--;

    const nextPhase = b.hp > b.maxHp * 0.66 ? 1 : b.hp > b.maxHp * 0.33 ? 2 : 3;
    if (nextPhase !== b.phase) {
      b.phase = nextPhase;
      this.banner = {
        text: `FIRE LION · PHASE ${b.phase}`,
        sub: b.phase === 2 ? '火焰弹加速' : '满圈烈焰',
        t: 0, life: 72,
      };
      this.shake = 6;
      this.flash(b.phase === 3 ? '#ff8a2e' : '#ffb06a', 10);
      this.spark(b.x + b.w / 2, b.y + 26, b.phase === 3 ? '#ff6b35' : '#ffd166', 20);
    }

    // 左右跃扑
    b.vy = Math.min(9, b.vy + 0.42);
    b.y += b.vy;
    if (b.y + b.h >= FLOOR) {
      b.y = FLOOR - b.h;
      b.vy = -7.4 - b.phase * 0.6;
      b.dir = this.player.x < b.x ? -1 : 1;
    }
    b.x = clamp(b.x + b.dir * (0.9 + b.phase * 0.35), STAGE.bossArenaMin, this.worldWidth - b.w - 20);

    // 喷火弹
    b.fireCd--;
    if (b.fireCd <= 0) {
      b.fireCd = b.phase === 1 ? 100 : b.phase === 2 ? 78 : 58;
      const aim = this.player.x < b.x ? -1 : 1;
      const count = b.phase + 1;
      for (let i = 0; i < count; i++) {
        const spread = (i - (count - 1) / 2) * 0.5;
        this.bossBullets.push({
          x: b.x + b.w / 2, y: b.y + 32,
          vx: aim * (2.2 + b.phase * 0.5) + spread,
          vy: -3.4,
          w: 12, h: 12, life: 220, kind: 'fire',
        });
      }
    }

    // 最终阶段追加贴地滚火球
    if (b.phase === 3) {
      b.rollCd--;
      if (b.rollCd <= 0) {
        b.rollCd = 132;
        const aim = this.player.x < b.x ? -1 : 1;
        this.bossBullets.push({
          x: b.x + b.w / 2, y: FLOOR - 18,
          vx: aim * 5.2, vy: 0,
          w: 18, h: 18, life: 200, kind: 'roller', rot: 0,
        });
      }
    }

    if (this.player.invuln <= 0 && hit(b, this.player)) this.die('enemy');
  }

  updateBossBullets() {
    const p = this.player;
    for (const b of this.bossBullets) {
      b.life--;
      if (b.kind === 'roller') {
        b.x += b.vx;
        b.rot = (b.rot || 0) + b.vx * 0.06;
      } else {
        b.vy += 0.14;
        b.x += b.vx;
        b.y += b.vy;
      }
      if (b.life <= 0 || b.y > VIEW_H + 40 || b.x < -30 || b.x > this.worldWidth + 30) b.dead = true;
      if (!b.dead && p.invuln <= 0 && hit(b, p)) this.die('fire');
    }
    this.bossBullets = this.bossBullets.filter((b) => !b.dead);
  }

  damageBoss(n) {
    const b = this.boss;
    if (b.dead) return;
    b.hp -= n;
    b.flash = 5;
    this.spark(b.x + b.w / 2, b.y + 40, '#ffe066', 6);
    if (b.hp <= 0) {
      b.hp = 0;
      b.dead = true;
      b.active = false;
      this.bossBullets = [];
      this.goalOpen = true;
      this.score += BOSS_SCORE;
      for (let i = 0; i < 60; i++) {
        this.spark(b.x + Math.random() * b.w, b.y + Math.random() * b.h, i % 2 ? '#ff6b35' : '#ffe66d', 1);
      }
      this.banner = { text: '火圈狮子被击败', sub: '中央舞台已开启', t: 0, life: 120 };
      this.shake = 14;
      this.flash('#fff0a8', 18);
    }
  }

  // ---------------- 死亡与复活 ----------------

  die(reason) {
    const p = this.player;
    if (p.dead || this.state !== 'play') return;
    if (this.godMode && reason !== 'pit') return;
    if (this.godMode && reason === 'pit') {
      p.x = Math.max(20, this.checkpointX);
      p.y = FLOOR - p.h;
      p.vx = 0;
      p.vy = 0;
      return;
    }
    p.dead = true;
    this.deathReason = reason;
    p.vy = -6;
    p.vx = 0;
    this.state = 'dying';
    this.stateT = 0;
    this.shake = 8;
    this.spark(p.x + p.w / 2, p.y + p.h / 2, '#ff4747', 18);
    const reasonText = reason === 'pit' ? '跌入火坑' : reason === 'fire' ? '被火焰吞噬' : '被撞倒';
    this.banner = { text: reasonText, sub: '准备从最近检查点出发', t: 0, life: 66 };
    this.flash('#ff5a5a', 12);
  }

  respawn() {
    this.hp--;
    if (this.hp < 0) {
      this.state = 'gameover';
      return;
    }
    const p = this.player;
    p.x = this.checkpointX;
    p.y = FLOOR - p.h;
    p.vx = 0;
    p.vy = 0;
    p.dead = false;
    p.invuln = 100;
    p.ballCd = 0;
    p.bounceLock = 0;
    this.balls = [];
    this.state = 'play';
    this.stateT = 0;
    this.deathReason = null;
    this.banner = { text: '重新出发', sub: `剩余生命 ${Math.max(0, this.hp)}`, t: 0, life: 54 };
    this.flash('#ffffff', 6);
  }

  flash(color, frames) {
    this.screenFlashColor = color;
    this.screenFlash = Math.max(this.screenFlash, frames);
  }

  spark(x, y, color, n) {
    for (let i = 0; i < n; i++) {
      this.particles.push({
        x, y,
        vx: (Math.random() - 0.5) * 6,
        vy: (Math.random() - 0.5) * 6,
        life: 22 + Math.random() * 24,
        color,
      });
    }
  }

  updateParticles() {
    for (const p of this.particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.08;
      p.life--;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
  }

  // ---------------- 渲染 ----------------

  render(ctx) {
    const shakeX = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    ctx.save();
    ctx.translate(shakeX, 0);
    this.drawSky(ctx);
    ctx.save();
    ctx.translate(-Math.round(this.cameraX), 0);
    this.drawGround(ctx);
    this.drawPlatforms(ctx);
    this.drawTrampolines(ctx);
    this.drawHoops(ctx);
    this.drawCheckpoints(ctx);
    this.drawGoal(ctx);
    this.drawCoins(ctx);
    this.drawEnemies(ctx);
    this.drawBoss(ctx);
    this.drawProjectiles(ctx);
    this.drawPlayer(ctx);
    this.drawParticles(ctx);
    ctx.restore();
    this.drawHUD(ctx);
    this.drawOverlay(ctx);
    this.drawScreenFlash(ctx);
    ctx.restore();
  }

  drawSky(ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    g.addColorStop(0, '#160b26');
    g.addColorStop(0.55, '#38122c');
    g.addColorStop(1, '#571b22');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    // 帐篷布幔竖条纹（视差 0.1）
    const stripe = (this.cameraX * 0.1) % 160;
    ctx.fillStyle = 'rgba(255,255,255,.045)';
    for (let i = -1; i < 7; i++) ctx.fillRect(i * 160 - stripe, 0, 80, VIEW_H);

    // 顶棚灯串
    const bulbOff = (this.cameraX * 0.18) % 96;
    for (let i = -1; i < 10; i++) {
      const x = i * 96 - bulbOff;
      const y = 20 + Math.sin((x + this.frame * 0.5) * 0.03) * 5;
      const on = (Math.floor(this.frame / 24) + i) % 3 !== 0;
      ctx.fillStyle = on ? '#ffd67a' : '#7a5a3a';
      ctx.fillRect(x, y, 5, 5);
      if (on) {
        ctx.fillStyle = 'rgba(255,214,122,.16)';
        ctx.fillRect(x - 3, y - 3, 11, 11);
      }
    }

    // 三道追光
    const sweep = Math.sin(this.frame * 0.008) * 60;
    for (let k = 0; k < 3; k++) {
      const x0 = 140 + k * 250 + sweep * (k === 1 ? -1 : 1);
      const cone = ctx.createLinearGradient(x0, 0, x0 + 90, VIEW_H);
      cone.addColorStop(0, 'rgba(255,236,170,.10)');
      cone.addColorStop(1, 'rgba(255,236,170,0)');
      ctx.fillStyle = cone;
      ctx.beginPath();
      ctx.moveTo(x0, 0);
      ctx.lineTo(x0 + 74, 0);
      ctx.lineTo(x0 + 190, VIEW_H);
      ctx.lineTo(x0 - 60, VIEW_H);
      ctx.closePath();
      ctx.fill();
    }

    // 观众席剪影
    const crowd = (this.cameraX * 0.24) % 52;
    ctx.fillStyle = '#1a0c1e';
    for (let row = 0; row < 3; row++) {
      const y = 288 + row * 20;
      for (let i = -1; i < 17; i++) {
        const x = i * 52 - crowd + (row % 2) * 24;
        ctx.beginPath();
        ctx.arc(x, y, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(x - 9, y + 6, 18, 16);
      }
    }
    // 看台挡板
    ctx.fillStyle = '#2a1226';
    ctx.fillRect(0, 344, VIEW_W, 34);
    ctx.fillStyle = '#4a1f34';
    ctx.fillRect(0, 344, VIEW_W, 4);
    // 彩旗
    ctx.fillStyle = '#e8e2d8';
    for (let i = 0; i < 10; i++) {
      const x = ((i * 92 - this.cameraX * 0.3) % 920 + 920) % 920;
      ctx.beginPath();
      ctx.moveTo(x, 344);
      ctx.lineTo(x + 18, 344);
      ctx.lineTo(x + 9, 356);
      ctx.fill();
    }
  }

  drawGround(ctx) {
    ctx.fillStyle = '#d8a95c';
    ctx.fillRect(0, FLOOR, this.worldWidth, VIEW_H - FLOOR);
    ctx.fillStyle = '#b07a3c';
    ctx.fillRect(0, FLOOR + 5, this.worldWidth, 4);
    for (let x = 0; x < this.worldWidth; x += 46) {
      ctx.fillStyle = '#c08d47';
      ctx.fillRect(x + 8, FLOOR + 18 + (x % 3) * 6, 18, 3);
      ctx.fillStyle = '#e6c68c';
      ctx.fillRect(x + 30, FLOOR + 38, 8, 3);
    }
    // 场地边线：红白相间的马戏围栏
    for (let x = 0; x < this.worldWidth; x += 40) {
      ctx.fillStyle = (x / 40) % 2 === 0 ? '#e8e2d8' : '#d23b2e';
      ctx.fillRect(x, FLOOR - 6, 40, 6);
    }

    // 火坑
    for (const pit of this.pits) {
      const g = ctx.createLinearGradient(0, FLOOR - 6, 0, VIEW_H);
      g.addColorStop(0, '#3a1206');
      g.addColorStop(1, '#080202');
      ctx.fillStyle = g;
      ctx.fillRect(pit.x, FLOOR - 6, pit.w, VIEW_H - FLOOR + 6);
      ctx.fillStyle = '#7a4a26';
      ctx.fillRect(pit.x - 5, FLOOR - 6, 5, VIEW_H - FLOOR + 6);
      ctx.fillRect(pit.x + pit.w, FLOOR - 6, 5, VIEW_H - FLOOR + 6);
      // 火焰舌
      for (let x = pit.x + 4; x < pit.x + pit.w - 4; x += 12) {
        const h = 10 + Math.abs(Math.sin((x + this.frame * 3) * 0.08)) * 12;
        ctx.fillStyle = '#ff8a2e';
        ctx.fillRect(x, FLOOR - 6 - h, 7, h);
        ctx.fillStyle = '#ffd166';
        ctx.fillRect(x + 2, FLOOR - 6 - h * 0.55, 3, h * 0.55);
      }
      ctx.fillStyle = 'rgba(255,120,40,.18)';
      ctx.fillRect(pit.x - 6, FLOOR - 26, pit.w + 12, 26);
    }
  }

  drawPlatforms(ctx) {
    for (const p of this.platforms) {
      ctx.fillStyle = '#7a4a26';
      ctx.fillRect(p.x, p.y, p.w, p.h);
      ctx.fillStyle = '#c98b4a';
      ctx.fillRect(p.x, p.y, p.w, 4);
      ctx.fillStyle = '#54301a';
      for (let x = p.x + 8; x < p.x + p.w - 8; x += 26) ctx.fillRect(x, p.y + 7, 13, 2);
      // 台沿的红白布裙
      for (let x = p.x; x < p.x + p.w; x += 16) {
        ctx.fillStyle = ((x - p.x) / 16) % 2 === 0 ? '#e8e2d8' : '#d23b2e';
        ctx.fillRect(x, p.y + p.h, Math.min(16, p.x + p.w - x), 4);
      }
    }
  }

  drawTrampolines(ctx) {
    for (const t of this.trampolines) {
      if (t.squash > 0) t.squash--;
      const dip = t.squash > 6 ? 4 : t.squash > 0 ? 2 : 0;
      // 支架
      ctx.fillStyle = '#3a2a20';
      ctx.fillRect(t.x + 6, t.y + 10, 6, FLOOR - t.y - 10);
      ctx.fillRect(t.x + t.w - 12, t.y + 10, 6, FLOOR - t.y - 10);
      ctx.fillStyle = '#6b5238';
      ctx.fillRect(t.x + 2, FLOOR - 4, t.w - 4, 4);
      // 弹簧
      ctx.strokeStyle = '#cfd4da';
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        const sx = t.x + 10 + i * (t.w - 20) / 3;
        ctx.beginPath();
        ctx.moveTo(sx, t.y + 8);
        ctx.lineTo(sx + 4, t.y + 16);
        ctx.lineTo(sx, t.y + 24);
        ctx.stroke();
      }
      // 弹面
      ctx.fillStyle = '#2b2b3a';
      ctx.fillRect(t.x, t.y + dip, t.w, 8);
      ctx.fillStyle = '#e7402e';
      ctx.fillRect(t.x + 2, t.y + dip, t.w - 4, 5);
      for (let x = t.x + 6; x < t.x + t.w - 6; x += 14) {
        ctx.fillStyle = '#ffe066';
        ctx.fillRect(x, t.y + dip + 1, 6, 3);
      }
    }
  }

  drawHoops(ctx) {
    for (const h of this.hoops) {
      // 底座
      ctx.fillStyle = '#4a3548';
      ctx.fillRect(h.x - 26, FLOOR - 6, 52, 6);
      ctx.fillStyle = '#6b4a63';
      ctx.fillRect(h.x - 8, FLOOR - 14, 16, 8);

      // 圈体
      ctx.strokeStyle = '#2a2030';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(h.x, h.y, h.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#c9ccd8';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(h.x, h.y, h.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#7a7f92';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(h.x, h.y, h.r - 4, 0, Math.PI * 2);
      ctx.stroke();

      // 顶部星星装饰
      ctx.fillStyle = h.lit ? '#fff2a8' : '#ffd166';
      ctx.beginPath();
      ctx.moveTo(h.x, h.y - h.r - 12);
      ctx.lineTo(h.x + 4, h.y - h.r - 4);
      ctx.lineTo(h.x + 12, h.y - h.r - 4);
      ctx.lineTo(h.x + 6, h.y - h.r + 2);
      ctx.lineTo(h.x + 8, h.y - h.r + 10);
      ctx.lineTo(h.x, h.y - h.r + 5);
      ctx.lineTo(h.x - 8, h.y - h.r + 10);
      ctx.lineTo(h.x - 6, h.y - h.r + 2);
      ctx.lineTo(h.x - 12, h.y - h.r - 4);
      ctx.lineTo(h.x - 4, h.y - h.r - 4);
      ctx.closePath();
      ctx.fill();

      if (h.lit) {
        // 圈内被火焰填满：明确告诉玩家此时不能穿
        const fire = ctx.createRadialGradient(h.x, h.y, 6, h.x, h.y, h.r);
        fire.addColorStop(0, 'rgba(255,246,190,.92)');
        fire.addColorStop(0.55, 'rgba(255,150,44,.82)');
        fire.addColorStop(1, 'rgba(224,52,16,.9)');
        ctx.fillStyle = fire;
        ctx.beginPath();
        ctx.arc(h.x, h.y, h.r - 1, 0, Math.PI * 2);
        ctx.fill();

        // 外沿火舌
        for (let i = 0; i < 12; i++) {
          const a = h.angle + i * Math.PI / 6;
          const len = 10 + Math.sin(this.frame * 0.3 + i) * 5;
          const fx = h.x + Math.cos(a) * (h.r + 3);
          const fy = h.y + Math.sin(a) * (h.r + 3);
          ctx.fillStyle = i % 2 ? '#ff8a2e' : '#ffd166';
          ctx.fillRect(fx - 3, fy - 3, 7, 7);
          ctx.fillStyle = 'rgba(255,90,20,.7)';
          ctx.fillRect(fx - 2 + Math.cos(a) * len * 0.5, fy - 2 + Math.sin(a) * len * 0.5, 4, 4);
        }
        ctx.fillStyle = 'rgba(255,140,50,.14)';
        ctx.beginPath();
        ctx.arc(h.x, h.y, h.r + 26, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // 熄灭后的余烬与警示
        for (let i = 0; i < 6; i++) {
          const a = h.angle + i * Math.PI / 3;
          const on = Math.sin(this.frame * 0.2 + i * 2) > 0.4;
          ctx.fillStyle = on ? '#7a3a1c' : '#4a2a18';
          ctx.fillRect(h.x + Math.cos(a) * h.r - 2, h.y + Math.sin(a) * h.r - 2, 4, 4);
        }
        if (h.warn) {
          ctx.fillStyle = `rgba(255,209,102,${0.35 + Math.sin(this.frame * 0.4) * 0.25})`;
          ctx.font = 'bold 13px monospace';
          ctx.textAlign = 'center';
          ctx.fillText('!', h.x, h.y - h.r - 18);
          ctx.textAlign = 'left';
        }
      }
    }
  }

  drawCheckpoints(ctx) {
    for (const c of this.checkpoints) {
      const wave = Math.round(Math.sin(this.frame * 0.16 + c.x * 0.01) * 3);
      ctx.fillStyle = '#6b4a2b';
      ctx.fillRect(c.x + 12, c.y, 5, c.h);
      ctx.fillStyle = '#f2df9d';
      ctx.fillRect(c.x + 13, c.y, 2, c.h);
      ctx.fillStyle = c.taken ? '#7dff95' : '#e8e2d8';
      ctx.beginPath();
      ctx.moveTo(c.x + 17, c.y + 4);
      ctx.lineTo(c.x + 44 + wave, c.y + 14);
      ctx.lineTo(c.x + 17, c.y + 24);
      ctx.fill();
      if (c.taken) {
        ctx.fillStyle = '#eaffef';
        ctx.fillRect(c.x + 22, c.y + 11, 8, 3);
      }
    }
  }

  drawGoal(ctx) {
    const x = this.goalX;
    // 中央舞台拱门
    ctx.fillStyle = '#2b1030';
    ctx.fillRect(x - 44, FLOOR - 116, 88, 116);
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 ? '#e8e2d8' : '#c42f3c';
      ctx.fillRect(x - 44 + i * 15, FLOOR - 116, 15, 116);
    }
    ctx.fillStyle = '#ffe066';
    ctx.beginPath();
    ctx.moveTo(x - 46, FLOOR - 116);
    ctx.lineTo(x, FLOOR - 132);
    ctx.lineTo(x + 46, FLOOR - 116);
    ctx.fill();

    if (this.goalOpen) {
      const glow = 12 + Math.round(Math.sin(this.frame * 0.12) * 4);
      ctx.fillStyle = 'rgba(255,224,102,.24)';
      ctx.fillRect(x - 46 - glow, FLOOR - 132 - glow, 92 + glow * 2, 132 + glow);
      ctx.fillStyle = '#fff6c0';
      ctx.beginPath();
      ctx.arc(x, FLOOR - 66, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ff5252';
      ctx.font = 'bold 12px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('FINALE', x, FLOOR - 40);
      ctx.textAlign = 'left';
    } else {
      ctx.fillStyle = 'rgba(20,10,20,.6)';
      ctx.fillRect(x - 40, FLOOR - 112, 80, 112);
      ctx.strokeStyle = '#9e9e9e';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(x - 26, FLOOR - 100);
      ctx.lineTo(x + 26, FLOOR - 20);
      ctx.moveTo(x + 26, FLOOR - 100);
      ctx.lineTo(x - 26, FLOOR - 20);
      ctx.stroke();
      ctx.fillStyle = '#9e9e9e';
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('LOCKED', x, FLOOR - 136);
      ctx.textAlign = 'left';
    }
  }

  drawCoins(ctx) {
    for (const c of this.coinsList) {
      if (!c.alive) continue;
      drawCoin(ctx, c.x + 7, c.y + 7 + Math.sin(c.t) * 3, this.frame * 0.12 + c.x * 0.01);
    }
  }

  drawEnemies(ctx) {
    for (const e of this.enemies) {
      if (!e.alive) continue;
      ctx.fillStyle = 'rgba(4,10,8,.24)';
      ctx.fillRect(e.x + 2, e.y + e.h - 2, e.w - 4, 4);
      if (e.kind === 'ball') this.drawRollingBall(ctx, e);
      else this.drawMonkey(ctx, e);
    }
  }

  drawMonkey(ctx, e) {
    const cx = e.x + e.w / 2;
    const cy = e.y + e.h / 2;
    // 尾巴
    ctx.strokeStyle = '#8a5a2b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(e.x - 2, e.y + 8, 7, -0.4, 1.8);
    ctx.stroke();
    // 身体
    ctx.fillStyle = e.flash ? '#fff' : '#a9713e';
    ctx.beginPath();
    ctx.ellipse(cx, e.y + 12, 9, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    // 头
    ctx.beginPath();
    ctx.arc(cx, e.y + 6, 7, 0, Math.PI * 2);
    ctx.fill();
    // 耳朵
    ctx.beginPath();
    ctx.arc(cx - 8, e.y + 5, 3.5, 0, Math.PI * 2);
    ctx.arc(cx + 8, e.y + 5, 3.5, 0, Math.PI * 2);
    ctx.fill();
    // 脸
    ctx.fillStyle = '#f2d3a8';
    ctx.beginPath();
    ctx.ellipse(cx, e.y + 8, 5, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#20140c';
    ctx.fillRect(cx - 3, e.y + 5, 2, 2);
    ctx.fillRect(cx + 1, e.y + 5, 2, 2);
    // 手脚
    ctx.fillStyle = '#a9713e';
    ctx.fillRect(cx - 10, e.y + 13, 4, 5);
    ctx.fillRect(cx + 6, e.y + 13, 4, 5);
    ctx.fillStyle = '#e8b06a';
    ctx.fillRect(cx - 4, e.y + 16, 8, 2);
  }

  drawRollingBall(ctx, e) {
    const cx = e.x + e.w / 2;
    const cy = e.y + e.h / 2;
    const r = e.w / 2;
    ctx.fillStyle = e.flash ? '#fff' : '#e7402e';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#f6efe2';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 3, -0.5 + e.t * 0.12, 0.5 + e.t * 0.12);
    ctx.arc(cx, cy, r - 3, Math.PI - 0.5 + e.t * 0.12, Math.PI + 0.5 + e.t * 0.12);
    ctx.stroke();
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  drawBoss(ctx) {
    const b = this.boss;
    if (!b || b.dead) return;
    const cx = b.x + b.w / 2;

    // 阶段光环
    if (b.active && b.phase > 1) {
      const auraColor = b.phase === 3 ? '#ff7a2e' : '#ffb06a';
      const count = b.phase === 3 ? 8 : 5;
      for (let i = 0; i < count; i++) {
        const a = this.frame * 0.07 + i * Math.PI * 2 / count;
        ctx.fillStyle = auraColor;
        ctx.fillRect(Math.round(cx + Math.cos(a) * 56) - 2, Math.round(b.y + 44 + Math.sin(a) * 44) - 2, 5, 5);
      }
    }

    // 影子
    ctx.fillStyle = 'rgba(0,0,0,.22)';
    ctx.beginPath();
    ctx.ellipse(cx, FLOOR - 2, 46, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    // 尾巴
    ctx.strokeStyle = b.flash ? '#fff' : '#c98b4a';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(b.x + 8, b.y + 66);
    ctx.quadraticCurveTo(b.x - 26, b.y + 46, b.x - 16, b.y + 30);
    ctx.stroke();
    ctx.fillStyle = '#8a4b2a';
    ctx.beginPath();
    ctx.arc(b.x - 15, b.y + 28, 7, 0, Math.PI * 2);
    ctx.fill();

    // 身体
    ctx.fillStyle = b.flash ? '#fff' : '#d99a4e';
    ctx.beginPath();
    ctx.ellipse(cx, b.y + 66, 38, 26, 0, 0, Math.PI * 2);
    ctx.fill();
    // 腹部
    ctx.fillStyle = b.flash ? '#fff' : '#f0c481';
    ctx.beginPath();
    ctx.ellipse(cx, b.y + 72, 24, 17, 0, 0, Math.PI * 2);
    ctx.fill();
    // 四肢
    ctx.fillStyle = b.flash ? '#fff' : '#c98b4a';
    ctx.fillRect(b.x + 14, b.y + 78, 12, 18);
    ctx.fillRect(b.x + b.w - 30, b.y + 78, 12, 18);
    ctx.fillStyle = '#8a4b2a';
    ctx.fillRect(b.x + 10, b.y + 90, 18, 6);
    ctx.fillRect(b.x + b.w - 32, b.y + 90, 18, 6);

    // 鬃毛：随阶段由橙变红再转紫焰
    const maneColor = b.phase === 1 ? '#e08a2e' : b.phase === 2 ? '#d1492e' : '#9b4bff';
    ctx.fillStyle = b.flash ? '#fff' : maneColor;
    for (let i = 0; i < 14; i++) {
      const a = i * Math.PI * 2 / 14 + this.frame * 0.004;
      const len = 42 + Math.sin(this.frame * 0.2 + i) * 4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 28, b.y + 32 + Math.sin(a) * 28);
      ctx.lineTo(cx + Math.cos(a + 0.18) * len, b.y + 32 + Math.sin(a + 0.18) * len);
      ctx.lineTo(cx + Math.cos(a - 0.18) * len, b.y + 32 + Math.sin(a - 0.18) * len);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(cx, b.y + 32, 35, 0, Math.PI * 2);
    ctx.fill();
    // 鬃毛内圈，让脸部与鬃毛分层
    ctx.fillStyle = b.flash ? '#fff' : b.phase === 3 ? '#b96bff' : b.phase === 2 ? '#e2603c' : '#efa24a';
    ctx.beginPath();
    ctx.arc(cx, b.y + 32, 28, 0, Math.PI * 2);
    ctx.fill();

    // 脸
    ctx.fillStyle = b.flash ? '#fff' : '#f0c481';
    ctx.beginPath();
    ctx.ellipse(cx, b.y + 36, 25, 23, 0, 0, Math.PI * 2);
    ctx.fill();
    // 眼睛：白色眼白 + 深色瞳孔，远看也能读出凶相
    ctx.fillStyle = '#fff8e8';
    ctx.fillRect(cx - 17, b.y + 23, 12, 10);
    ctx.fillRect(cx + 5, b.y + 23, 12, 10);
    ctx.fillStyle = b.phase === 3 ? '#ff3b30' : '#24130e';
    ctx.fillRect(cx - 11, b.y + 26, 5, 5);
    ctx.fillRect(cx + 11, b.y + 26, 5, 5);
    // 眉骨
    ctx.fillStyle = '#8a4b2a';
    ctx.fillRect(cx - 18, b.y + 20, 14, 3);
    ctx.fillRect(cx + 4, b.y + 20, 14, 3);
    // 口鼻
    ctx.fillStyle = '#f6dfb0';
    ctx.beginPath();
    ctx.ellipse(cx, b.y + 46, 15, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3a2018';
    ctx.beginPath();
    ctx.moveTo(cx - 5, b.y + 36);
    ctx.lineTo(cx + 5, b.y + 36);
    ctx.lineTo(cx, b.y + 43);
    ctx.fill();
    // 张开的嘴与獠牙
    ctx.fillStyle = '#a3282a';
    ctx.beginPath();
    ctx.ellipse(cx, b.y + 49, 8, 4, 0, 0, Math.PI);
    ctx.fill();
    ctx.fillStyle = '#fff8e8';
    ctx.fillRect(cx - 6, b.y + 49, 3, 3);
    ctx.fillRect(cx + 3, b.y + 49, 3, 3);
    // 胡须
    ctx.strokeStyle = '#8a4b2a';
    ctx.lineWidth = 1;
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(cx - 13, b.y + 45 + i * 3);
      ctx.lineTo(cx - 28, b.y + 42 + i * 5);
      ctx.moveTo(cx + 13, b.y + 45 + i * 3);
      ctx.lineTo(cx + 28, b.y + 42 + i * 5);
      ctx.stroke();
    }
    if (b.phase >= 2) {
      ctx.fillStyle = 'rgba(255,120,40,.32)';
      ctx.beginPath();
      ctx.arc(cx, b.y + 44, 22, 0, Math.PI * 2);
      ctx.fill();
    }
    // 小礼帽，点明马戏团驯兽的出处
    ctx.fillStyle = '#2b1030';
    ctx.fillRect(cx - 20, b.y - 8, 40, 5);
    ctx.fillStyle = '#c42f3c';
    ctx.fillRect(cx - 13, b.y - 24, 26, 16);
    ctx.fillStyle = '#ffe066';
    ctx.fillRect(cx - 13, b.y - 14, 26, 3);
  }

  drawProjectiles(ctx) {
    for (const b of this.balls) {
      ctx.save();
      ctx.translate(b.x + b.w / 2, b.y + b.h / 2);
      ctx.rotate(b.rot);
      this.drawBallIcon(ctx, 0, 0);
      ctx.restore();
    }
    for (const b of this.bossBullets) {
      if (b.kind === 'roller') {
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(b.rot || 0);
        ctx.fillStyle = '#ff8a2e';
        ctx.beginPath();
        ctx.arc(0, 0, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffd166';
        ctx.beginPath();
        ctx.arc(0, 0, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#e7402e';
        ctx.lineWidth = 3;
        for (let i = 0; i < 3; i++) {
          const a = i * Math.PI * 2 / 3;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(a) * 9, Math.sin(a) * 9);
          ctx.stroke();
        }
        ctx.restore();
        continue;
      }
      const g = ctx.createRadialGradient(b.x, b.y, 2, b.x, b.y, 12);
      g.addColorStop(0, '#fff6b0');
      g.addColorStop(0.5, '#ff9b26');
      g.addColorStop(1, 'rgba(255,60,20,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(b.x, b.y, 12, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawBallIcon(ctx, cx, cy) {
    ctx.fillStyle = '#e7402e';
    ctx.beginPath();
    ctx.arc(cx, cy, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#f6efe2';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 5, -0.6, 0.6);
    ctx.arc(cx, cy, 5, Math.PI - 0.6, Math.PI + 0.6);
    ctx.stroke();
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(cx - 1, cy - 1, 2, 2);
  }

  drawPlayer(ctx) {
    const p = this.player;
    if (p.invuln > 0 && Math.floor(p.invuln / 4) % 2 === 0) return;
    const walking = Math.abs(p.vx) > 0.4;
    const walkFrame = Math.floor(p.anim / 5) % 2;
    const img = !p.onGround
      ? SPRITES.marioClownJump
      : walking
        ? (walkFrame ? SPRITES.marioClownWalk : SPRITES.marioClownWalk2)
        : SPRITES.marioClownStand;
    if (!img) return;

    const dx = p.x + p.w / 2 - img.width / 2;
    const dy = p.y + p.h - img.height;

    if (p.dead) {
      ctx.save();
      ctx.translate(p.x + p.w / 2, p.y + p.h / 2);
      ctx.rotate(this.stateT * 0.12 * (p.facing || 1));
      drawSprite(ctx, img, -img.width / 2, -img.height / 2, p.facing < 0);
      ctx.restore();
      return;
    }

    drawSprite(ctx, img, dx, dy, p.facing < 0);

    // 手里的彩球：投掷冷却结束时会亮起
    const ready = p.ballCd <= 0;
    ctx.globalAlpha = ready ? 1 : 0.4;
    this.drawBallIcon(ctx, p.x + p.w / 2 + p.facing * 15, p.y + 17);
    ctx.globalAlpha = 1;
  }

  drawParticles(ctx) {
    for (const p of this.particles) {
      ctx.globalAlpha = Math.min(1, p.life / 20);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x, p.y, 4, 4);
    }
    ctx.globalAlpha = 1;
  }

  drawHUD(ctx) {
    const p = this.player;
    ctx.fillStyle = 'rgba(12,6,18,.9)';
    ctx.fillRect(0, 0, VIEW_W, 50);
    ctx.fillStyle = '#5a2438';
    ctx.fillRect(0, 48, VIEW_W, 2);

    ctx.fillStyle = '#fff';
    ctx.font = 'bold 13px monospace';
    ctx.fillText(`SCORE ${String(this.score).padStart(6, '0')}`, 14, 18);
    ctx.fillStyle = '#ffd166';
    ctx.fillText('STAGE 4', 160, 18);

    ctx.fillStyle = '#fff';
    ctx.fillText('LIFE', 260, 18);
    ctx.fillStyle = this.hp <= 1 ? '#ff6b6b' : '#ff8fbd';
    ctx.fillText(`x${Math.max(0, this.hp)}`, 302, 18);

    ctx.fillStyle = '#a8bac4';
    ctx.fillText('COIN', 350, 18);
    ctx.fillStyle = '#ffd166';
    ctx.fillText(`x${String(this.coins).padStart(2, '0')}`, 392, 18);

    if (p.invuln > 0 && this.state === 'play') {
      ctx.fillStyle = '#ffd166';
      ctx.font = 'bold 11px monospace';
      ctx.fillText('闪烁防敌人攻击，不防火圈和火坑', 450, 18);
    }

    ctx.fillStyle = p.ballCd <= 0 ? '#9efcff' : '#71828c';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(p.ballCd <= 0 ? 'BALL READY' : 'BALL ...', VIEW_W - 14, 18);
    ctx.textAlign = 'left';

    // 第二行：最近火圈的状态，帮玩家读节奏
    const nearest = this.hoops.reduce((best, h) => {
      const d = Math.abs(h.x - p.x);
      return d < best.d ? { d, h } : best;
    }, { d: Infinity, h: null });
    ctx.fillStyle = '#a8bac4';
    ctx.font = 'bold 10px monospace';
    ctx.fillText('HOOPS', 14, 39);
    if (nearest.h && nearest.d < 240) {
      ctx.fillStyle = nearest.h.lit ? '#ff8a2e' : nearest.h.warn ? '#ffd166' : '#8fd44f';
      ctx.fillText(nearest.h.lit ? 'FIRE' : nearest.h.warn ? 'IGNITE' : 'SAFE', 62, 39);
      if (nearest.h === this.hoops[3]) {
        const wait = nearest.h.lit || nearest.h.warn;
        ctx.fillText(wait ? '第 4 圈：等火熄灭再走过去' : '第 4 圈：火已熄灭，快走', 112, 39);
      }
    } else {
      ctx.fillStyle = '#4f6270';
      ctx.fillText('--', 62, 39);
    }

    if (this.boss && this.boss.active && !this.boss.dead) {
      const phaseColor = this.boss.phase === 1 ? '#e08a2e' : this.boss.phase === 2 ? '#ef5b45' : '#df5cff';
      ctx.fillStyle = '#ffd9b0';
      ctx.fillText(`FIRE LION  PHASE ${this.boss.phase}`, 270, 39);
      ctx.fillStyle = '#26182d';
      ctx.fillRect(444, 29, 310, 12);
      ctx.fillStyle = phaseColor;
      ctx.fillRect(446, 31, 306 * (this.boss.hp / this.boss.maxHp), 8);
    }

    if (this.banner) {
      const a = Math.min(1, this.banner.t / 12) * Math.min(1, (this.banner.life - this.banner.t) / 16);
      ctx.globalAlpha = Math.max(0, a);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 20px monospace';
      ctx.fillText(this.banner.text, VIEW_W / 2, 88);
      if (this.banner.sub) {
        ctx.font = '13px monospace';
        ctx.fillStyle = '#ffd166';
        ctx.fillText(this.banner.sub, VIEW_W / 2, 108);
      }
      ctx.textAlign = 'left';
      ctx.globalAlpha = 1;
    }
  }

  drawOverlay(ctx) {
    if (this.state === 'intro') {
      ctx.fillStyle = 'rgba(8,3,12,.66)';
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      // 标题后方补一束暖光，避免深色帐篷里开场画面过暗
      const spot = ctx.createRadialGradient(VIEW_W / 2, 220, 40, VIEW_W / 2, 220, 320);
      spot.addColorStop(0, 'rgba(255,214,140,.18)');
      spot.addColorStop(1, 'rgba(255,214,140,0)');
      ctx.fillStyle = spot;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ff5448';
      ctx.font = 'bold 40px monospace';
      ctx.fillText('STAGE 4', VIEW_W / 2, 148);
      ctx.fillStyle = '#ffd83d';
      ctx.font = 'bold 26px monospace';
      ctx.fillText('CIRCUS', VIEW_W / 2, 188);
      ctx.fillStyle = '#e8f4ff';
      ctx.font = '14px monospace';
      ctx.fillText('移动 A/D　跳跃 W（长按跳更高）　投掷彩球 C', VIEW_W / 2, 238);
      ctx.fillText('踩上蹦床可以弹到高空看台，但落点要自己控制', VIEW_W / 2, 262);
      ctx.fillText('火圈喷火时不可穿越，等火焰熄灭再穿圈', VIEW_W / 2, 286);
      ctx.fillText('碰到猴子 / 滚球、踩空火坑都会丢命', VIEW_W / 2, 310);
      ctx.fillStyle = '#ffd166';
      ctx.fillText('按 C 或 W 拉开帷幕', VIEW_W / 2, 348);
      ctx.textAlign = 'left';
    } else if (this.state === 'dying') {
      ctx.fillStyle = 'rgba(70,8,12,.44)';
      ctx.fillRect(0, VIEW_H - 58, VIEW_W, 58);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd6d6';
      ctx.font = 'bold 14px monospace';
      ctx.fillText('生命 -1', VIEW_W / 2, VIEW_H - 25);
      ctx.textAlign = 'left';
    } else if (this.state === 'cleared') {
      ctx.fillStyle = 'rgba(0,0,0,.72)';
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      ctx.fillStyle = '#c42f3c';
      ctx.fillRect(180, 132, 408, 8);
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(220, 276, 328, 6);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd83d';
      ctx.font = 'bold 34px monospace';
      ctx.fillText('STAGE CLEAR', VIEW_W / 2, 180);
      ctx.fillStyle = '#fff';
      ctx.font = '16px monospace';
      ctx.fillText(`剩余生命奖励 +${this.clearBonus || 0}`, VIEW_W / 2, 220);
      ctx.fillStyle = '#9efcff';
      ctx.font = 'bold 14px monospace';
      ctx.fillText(`得分 ${String(this.score).padStart(6, '0')}`, VIEW_W / 2, 250);
      ctx.textAlign = 'left';
    } else if (this.state === 'gameover') {
      ctx.fillStyle = 'rgba(0,0,0,.78)';
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ff4949';
      ctx.font = 'bold 38px monospace';
      ctx.fillText('GAME OVER', VIEW_W / 2, 200);
      ctx.fillStyle = '#fff';
      ctx.font = '16px monospace';
      ctx.fillText('按 R 重新挑战马戏团', VIEW_W / 2, 238);
      ctx.textAlign = 'left';
    } else if (this.state === 'ending') {
      ctx.fillStyle = 'rgba(10,4,12,.9)';
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd83d';
      ctx.font = 'bold 36px monospace';
      ctx.fillText('CIRCUS CLEARED', VIEW_W / 2, 146);
      ctx.fillStyle = '#ffb3e0';
      ctx.font = 'bold 18px monospace';
      ctx.fillText('火圈狮子谢幕，下一站：热血街区', VIEW_W / 2, 186);
      ctx.fillStyle = '#ffe066';
      ctx.font = 'bold 22px monospace';
      ctx.fillText(`最终得分 ${String(this.score).padStart(6, '0')}`, VIEW_W / 2, 242);
      ctx.fillStyle = '#8fb3c2';
      ctx.font = '14px monospace';
      ctx.fillText(`剩余生命 ${Math.max(0, this.hp)}`, VIEW_W / 2, 272);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 16px monospace';
      ctx.fillText('按 W 前往 STAGE 5 热血物语 · 按 R 从第一关重新开始', VIEW_W / 2, 318);
      ctx.textAlign = 'left';
    }
  }

  drawScreenFlash(ctx) {
    if (this.screenFlash <= 0) return;
    ctx.globalAlpha = Math.min(0.42, this.screenFlash / 28);
    ctx.fillStyle = this.screenFlashColor;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.globalAlpha = 1;
  }
}
