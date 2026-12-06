// 第五关：RIVER CITY RANSOM（热血物语）—— 白衣马里奥的街区清版。
// 只保留 Technos《热血物语》(1989) 的核心循环：
//   街头帮派分波拦路，清光一波镜头才解锁；
//   拳 / 重踢 / 飞踢三段近身连招，敌人有硬直与倒地；
//   敌人掉钱，垃圾桶和售货机出钱与便当，拉面摊花 ¥200 回血；
//   番长 Boss 三阶段（冲撞、震地波、召唤小弟），终战清场后校门开启。
// 手感、镜头锁、检查点、结算与第三/四关同一标定。
import { VIEW_W, VIEW_H } from './config.js';
import { SPRITES, drawSprite } from './sprites.js';
import {
  STAGE, FLOOR, PLAYER_HP, PLAYER_LIVES, ENEMY_STATS, STAGE_BONUS, BOSS_SCORE,
} from './brawlData.js';

const GRAVITY = 0.5;
const MAX_FALL = 11;
const WALK_MAX = 2.4;
const DASH_MAX = 3.2;
const JUMP_V = -10.4;
const COYOTE_FRAMES = 6;
const JUMP_BUFFER = 6;

// 攻击帧数据：从第 from 帧到第 to 帧之间判定命中，一次挥击只打一个目标
const ATTACKS = {
  punch: { dur: 16, from: 3, to: 8, dmg: 7, reach: 30, h: 18, cd: 10, heavy: false },
  kick: { dur: 24, from: 6, to: 14, dmg: 15, reach: 40, h: 22, cd: 18, heavy: true },
  jumpkick: { dur: 34, from: 4, to: 30, dmg: 12, reach: 36, h: 26, cd: 12, heavy: true },
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const hit = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const inMeleeReach = (attacker, target, reach) =>
  Math.abs(target.x + target.w / 2 - (attacker.x + attacker.w / 2)) < reach &&
  target.y + target.h > attacker.y && target.y < attacker.y + attacker.h;

export class BrawlStage {
  constructor(carry = {}) {
    this.carry = carry;
    this.godMode = !!carry.godMode;
    this.reset();
  }

  reset() {
    const c = this.carry;
    this.score = c.score || 0;
    this.lives = c.lives ?? PLAYER_LIVES;
    this.money = c.money || 0;
    this.frame = 0;
    this.state = 'intro';
    this.stateT = 0;
    this.banner = null;
    this.shake = 0;
    this.screenFlash = 0;
    this.screenFlashColor = '#fff';
    this.clearBonus = 0;
    this.build();
  }

  // ---------------- 关卡装配 ----------------

  build() {
    this.worldWidth = STAGE.width;
    this.goalX = STAGE.goalX;
    this.cameraX = 0;
    this.enemies = [];
    this.pickups = [];
    this.waves = [];
    this.particles = [];
    this.props = STAGE.props.map((p) => ({
      ...p,
      w: p.type === 'vending' ? 30 : 24,
      h: p.type === 'vending' ? 52 : 26,
      y: FLOOR - (p.type === 'vending' ? 52 : 26),
      broken: false,
    }));
    this.shop = STAGE.shops[0] ? { ...STAGE.shops[0], y: FLOOR - 58 } : null;
    this.checkpoints = STAGE.checkpoints.map((x) => ({ x, y: FLOOR - 70, w: 26, h: 70, taken: false }));
    this.zones = STAGE.zones.map((z, i) => ({ ...z, index: i, active: false, cleared: false, lockX: 0 }));
    this.activeZone = null;
    this.boss = null;
    this.goalOpen = false;
    this.shopNear = false;

    this.player = {
      x: 60, y: FLOOR - 28, w: 20, h: 28,
      vx: 0, vy: 0, onGround: true, facing: 1, anim: 0,
      hp: PLAYER_HP, invuln: 90, dead: false,
      attack: null, attackCd: 0, jumpKicked: false,
      coyote: 0, jumpBuffer: 0,
    };
    this.checkpointX = 60;
  }

  makeEnemy(kind, x, zone) {
    const st = ENEMY_STATS[kind];
    return {
      kind, zone, x, y: FLOOR - st.h, w: st.w, h: st.h,
      hp: st.hp, maxHp: st.hp, speed: st.speed, dmg: st.dmg, reach: st.reach,
      dir: -1, state: 'walk', t: 0, attackCd: 30 + Math.random() * 40,
      windup: st.windup, cooldown: st.cooldown, money: st.money, score: st.score,
      alive: true, flash: 0, invuln: 0, anim: 0, colors: st.colors,
    };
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
        // 开场远离敌人，不需要出生无敌，避免刚开打就闪烁看不清
        this.player.invuln = 0;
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
    if (this.state === 'ending') { this.stateT++; return; }
    if (this.state === 'cleared') {
      this.stateT++;
      this.updateParticles();
      if (this.stateT > 90) this.state = 'ending';
      return;
    }
    if (this.state === 'dying') {
      this.stateT++;
      this.updateDownedPlayer();
      this.updateParticles();
      if (this.stateT > 80) this.respawnPlayer();
      return;
    }
    if (this.state !== 'play') return;

    this.updateCamera();
    this.checkZones();
    this.updatePlayer(input);
    this.updateAttack();
    this.updateEnemies();
    this.updateBoss();
    this.updateWaves();
    this.updatePickups();
    this.updateCheckpoints();
    this.updateShopPrompt();
    this.updateGoal();
    this.checkZoneClear();
    this.updateParticles();
    this.updateCamera();
  }

  updateCamera() {
    if (this.activeZone) {
      this.cameraX = this.activeZone.lockX;
      return;
    }
    this.cameraX = clamp(this.player.x - VIEW_W * 0.36, 0, Math.max(0, this.worldWidth - VIEW_W));
  }

  // ---------------- 战斗区（镜头锁） ----------------

  checkZones() {
    if (this.activeZone) return;
    // 只允许按顺序触发下一个未清空的战斗区，避免一次激活多个镜头锁
    for (const z of this.zones) {
      if (z.cleared) continue;
      if (this.player.x + this.player.w / 2 >= z.trigger) this.activateZone(z);
      return;
    }
  }

  activateZone(z) {
    z.active = true;
    z.lockX = clamp(this.cameraX, 0, this.worldWidth - VIEW_W);
    this.activeZone = z;
    for (const s of z.spawns) {
      const e = this.makeEnemy(s.kind, z.lockX + s.offset, z);
      e.dir = s.side === 'right' ? -1 : 1;
      this.enemies.push(e);
    }
    if (z.boss) this.spawnBoss(z);
    this.banner = {
      text: z.boss ? 'BANCHO' : 'GANGS',
      sub: z.boss ? '番长挡在路中央' : '街头帮派拦路',
      t: 0, life: 80,
    };
    this.flash('#ff8a4a', 8);
  }

  checkZoneClear() {
    const z = this.activeZone;
    if (!z || this.state !== 'play') return;
    const minions = this.enemies.some((e) => e.zone === z && e.alive);
    const boss = this.boss?.zone === z ? this.boss : null;
    if (minions || (z.boss && !boss?.dead)) return;
    z.active = false;
    z.cleared = true;
    this.activeZone = null;
    this.score += 300;
    if (boss) {
      // 终战重试前不发放番长奖励；清场、解锁和结算只发生一次。
      this.score += BOSS_SCORE;
      this.dropMoney(boss.x + boss.w / 2, boss.y + 20, 600);
      this.goalOpen = true;
      this.banner = { text: '番长被击倒', sub: '冷峰学园大门开启', t: 0, life: 120 };
    } else {
      this.banner = { text: 'GO →', sub: '此路已清空', t: 0, life: 80 };
    }
    this.flash('#baffc8', 8);
  }

  // ---------------- 玩家 ----------------

  updatePlayer(input) {
    const p = this.player;
    const p0 = p.x;
    // 购买只消费按下沿，不受攻击硬直影响；长按仍可正常出招。
    const shopHandled = input.shootPressed && this.tryShop();

    if (p.attack) {
      // 出招期间不能移动，保持横版清版的出招硬直
      p.vx *= 0.55;
      if (input.jumpPressed) p.jumpBuffer = JUMP_BUFFER;
    } else {
      const move = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      const maxSpeed = input.run ? DASH_MAX : WALK_MAX;
      if (move) {
        p.vx += move * (input.run ? 0.46 : 0.36);
        p.facing = move;
      } else {
        p.vx *= p.onGround ? 0.72 : 0.94;
      }
      p.vx = clamp(p.vx, -maxSpeed, maxSpeed);

      if (!shopHandled && input.shoot && p.attackCd <= 0) {
        if (!p.onGround && !p.jumpKicked) {
          this.startAttack('jumpkick');
          p.jumpKicked = true;
        } else if (p.onGround) {
          this.startAttack(input.run || input.down ? 'kick' : 'punch');
        }
      }
    }

    if (input.jumpPressed) p.jumpBuffer = JUMP_BUFFER;
    else if (p.jumpBuffer > 0) p.jumpBuffer--;

    if (p.onGround) p.coyote = COYOTE_FRAMES;
    else if (p.coyote > 0) p.coyote--;

    if (p.jumpBuffer > 0 && p.coyote > 0) {
      p.vy = JUMP_V;
      p.onGround = false;
      p.jumpBuffer = 0;
      p.coyote = 0;
      p.jumpKicked = false;
    }
    if (!input.jump && p.vy < -4) p.vy = -4;
    p.vy = Math.min(MAX_FALL, p.vy + GRAVITY);

    p.x += p.vx;
    p.y += p.vy;
    const minX = this.activeZone ? this.activeZone.lockX + 10 : 0;
    const maxX = this.activeZone ? this.activeZone.lockX + VIEW_W - 10 - p.w : this.worldWidth - p.w;
    p.x = clamp(p.x, minX, maxX);
    p.vx = p0 === p.x ? 0 : p.vx;

    if (p.y + p.h >= FLOOR) {
      p.y = FLOOR - p.h;
      p.vy = 0;
      p.onGround = true;
      p.jumpKicked = false;
    } else {
      p.onGround = false;
    }

    if (p.attackCd > 0) p.attackCd--;
    if (p.invuln > 0) p.invuln--;
    if (p.onGround && Math.abs(p.vx) > 0.2) p.anim += Math.abs(p.vx) * 0.28;
    else if (!p.onGround) p.anim += 0.2;
  }

  startAttack(type) {
    const p = this.player;
    p.attack = { type, t: 0, hit: false };
    p.vx *= 0.2;
    this.spark(p.x + p.w / 2 + p.facing * 18, p.y + 12, '#fff3b0', 3);
  }

  attackBox(cfg) {
    const p = this.player;
    const x = p.facing > 0 ? p.x + p.w - 6 : p.x - cfg.reach + 6;
    return { x, y: p.y + 4, w: cfg.reach, h: cfg.h };
  }

  updateAttack() {
    const p = this.player;
    const a = p.attack;
    if (!a) return;
    const cfg = ATTACKS[a.type];
    a.t++;

    if (a.t >= cfg.from && a.t <= cfg.to && !a.hit) {
      const box = this.attackBox(cfg);
      let best = null;
      let bestDist = Infinity;
      const targets = this.enemies.filter((e) => e.alive && e.invuln <= 0 && e.state !== 'down');
      if (this.boss && !this.boss.dead && this.boss.hp > 0) targets.push(this.boss);
      for (const t of targets) {
        if (!hit(box, t)) continue;
        const d = Math.abs(t.x + t.w / 2 - (p.x + p.w / 2));
        if (d < bestDist) { bestDist = d; best = t; }
      }
      if (best) {
        a.hit = true;
        if (best === this.boss) this.damageBoss(cfg.dmg);
        else this.damageEnemy(best, cfg);
      } else {
        for (const pr of this.props) {
          if (pr.broken || !hit(box, pr)) continue;
          a.hit = true;
          this.breakProp(pr);
          break;
        }
      }
    }

    if (a.t >= cfg.dur || (a.type === 'jumpkick' && p.onGround && a.t > 6)) {
      p.attack = null;
      p.attackCd = cfg.cd;
    }
  }

  damageEnemy(e, cfg) {
    const p = this.player;
    e.hp -= cfg.dmg;
    e.flash = 6;
    e.invuln = 10;
    e.vx = (e.x + e.w / 2 < p.x + p.w / 2 ? -1 : 1) * (cfg.heavy ? 3.4 : 2.0);
    this.spark(e.x + e.w / 2, e.y + 12, '#ffe066', 8);
    this.shake = Math.max(this.shake, cfg.heavy ? 5 : 3);

    if (e.hp <= 0) {
      e.hp = 0;
      e.alive = false;
      this.score += e.score;
      this.dropMoney(e.x + e.w / 2, e.y + 8, e.money);
      if (e.kind === 'tough' && Math.random() < 0.5) this.dropFood(e.x + e.w / 2, e.y + 6, 25);
      this.spark(e.x + e.w / 2, e.y + 14, '#ff8a4a', 16);
      this.flash('#ffd166', 4);
    } else if (cfg.heavy) {
      e.state = 'down';
      e.t = 0;
    } else {
      e.state = 'hurt';
      e.t = 0;
    }
  }

  hurtPlayer(dmg, srcX) {
    const p = this.player;
    if (this.godMode) return;
    if (this.state !== 'play' || p.dead || p.invuln > 0) return;
    p.hp -= dmg;
    p.invuln = 45;
    p.vx = (p.x + p.w / 2 < srcX ? -1 : 1) * 2.4;
    p.vy = -2.6;
    p.onGround = false;
    this.shake = 7;
    this.flash('#ff5050', 8);
    this.spark(p.x + p.w / 2, p.y + 12, '#ff6b6b', 12);
    if (p.hp <= 0) {
      p.hp = 0;
      this.knockDown();
    }
  }

  knockDown() {
    const p = this.player;
    p.dead = true;
    p.attack = null;
    p.vy = -6;
    p.vx = -p.facing * 2.6;
    this.state = 'dying';
    this.stateT = 0;
    this.shake = 10;
    this.banner = { text: 'K.O.', sub: '生命 -1', t: 0, life: 70 };
    this.spark(p.x + p.w / 2, p.y + 10, '#ff6b6b', 20);
    this.flash('#ff5050', 12);
  }

  updateDownedPlayer() {
    const p = this.player;
    p.vy = Math.min(MAX_FALL, p.vy + GRAVITY);
    p.x += p.vx;
    p.y += p.vy;
    p.vx *= 0.94;
    if (p.y + p.h >= FLOOR) {
      p.y = FLOOR - p.h;
      p.vy = 0;
    }
  }

  respawnPlayer() {
    this.lives--;
    if (this.lives < 0) {
      this.state = 'gameover';
      return;
    }
    // 仅重置尚未清空的战斗区；已解锁的校门和奖励保留。
    if (this.activeZone) {
      const z = this.activeZone;
      z.active = false;
      z.cleared = false;
      this.enemies = this.enemies.filter((e) => e.zone !== z);
      if (this.boss && this.boss.zone === z) this.boss = null;
      this.waves = [];
      this.activeZone = null;
    }
    const p = this.player;
    p.x = clamp(this.checkpointX, 0, this.worldWidth - p.w);
    p.y = FLOOR - p.h;
    p.vx = 0;
    p.vy = 0;
    p.hp = PLAYER_HP;
    p.dead = false;
    p.invuln = 100;
    p.attack = null;
    p.attackCd = 0;
    p.jumpKicked = false;
    this.state = 'play';
    this.stateT = 0;
    this.banner = { text: '再战', sub: `剩余生命 ${this.lives}`, t: 0, life: 60 };
    this.flash('#ffffff', 6);
  }

  // ---------------- 敌人 ----------------

  updateEnemies() {
    const p = this.player;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      e.t++;
      if (e.flash > 0) e.flash--;
      if (e.invuln > 0) e.invuln--;

      if (e.state === 'down') {
        e.x += e.vx;
        e.vx *= 0.9;
        if (e.t > 46) { e.state = 'walk'; e.t = 0; e.invuln = 20; }
        continue;
      }
      if (e.state === 'hurt') {
        e.x += e.vx;
        e.vx *= 0.85;
        if (e.t > 12) { e.state = 'walk'; e.t = 0; }
        continue;
      }

      e.dir = p.x + p.w / 2 < e.x + e.w / 2 ? -1 : 1;

      if (e.state === 'windup') {
        if (e.t >= e.windup) {
          e.state = 'walk';
          e.t = 0;
          e.attackCd = e.cooldown;
          this.enemyStrike(e);
        }
        this.clampEnemy(e);
        continue;
      }

      if (e.attackCd > 0) e.attackCd--;
      const dx = Math.abs(p.x + p.w / 2 - (e.x + e.w / 2));
      if (dx > e.reach - 8) {
        e.x += e.dir * e.speed;
        e.anim += e.speed * 0.25;
      } else if (e.attackCd <= 0 && p.invuln <= 0 && !p.dead) {
        e.state = 'windup';
        e.t = 0;
      }
      this.clampEnemy(e);
    }
    this.enemies = this.enemies.filter((e) => e.alive || e.state === 'down');
  }

  clampEnemy(e) {
    const minX = e.zone ? e.zone.lockX + 14 : 0;
    const maxX = e.zone ? e.zone.lockX + VIEW_W - 14 - e.w : this.worldWidth - e.w;
    e.x = clamp(e.x, minX, maxX);
  }

  enemyStrike(e) {
    const p = this.player;
    this.spark(e.x + e.w / 2 + e.dir * 26, e.y + 12, '#ffd166', 5);
    if (inMeleeReach(e, p, e.reach + 10) && p.invuln <= 0) this.hurtPlayer(e.dmg, e.x);
  }

  // ---------------- Boss：番长 ----------------

  spawnBoss(z) {
    const bd = STAGE.boss;
    this.boss = {
      x: z.lockX + bd.offset, y: FLOOR - bd.h, w: bd.w, h: bd.h,
      hp: bd.hp, maxHp: bd.hp, dmg: bd.dmg, speed: bd.speed,
      phase: 1, dead: false, t: 0, state: 'walk', t2: 0, vx: 0, dir: -1,
      attackCd: 90, chargeCd: 220, shockCd: 150, flash: 0, summoned: false, zone: z,
    };
  }

  updateBoss() {
    const b = this.boss;
    if (!b || b.dead) return;
    const p = this.player;
    b.t++;
    if (b.flash > 0) b.flash--;

    const nextPhase = b.hp > b.maxHp * 0.66 ? 1 : b.hp > b.maxHp * 0.33 ? 2 : 3;
    if (nextPhase !== b.phase) {
      b.phase = nextPhase;
      this.banner = {
        text: `BANCHO · PHASE ${b.phase}`,
        sub: b.phase === 2 ? '冲撞与震地波' : '召唤手下',
        t: 0, life: 76,
      };
      this.shake = 8;
      this.flash(b.phase === 3 ? '#ff6b35' : '#ffb06a', 10);
      if (b.phase === 3 && !b.summoned) {
        b.summoned = true;
        for (let i = 0; i < 2; i++) {
          const e = this.makeEnemy('punk', b.zone.lockX + (i ? VIEW_W - 40 : 40), b.zone);
          e.dir = i ? -1 : 1;
          this.enemies.push(e);
        }
      }
    }

    if (b.state === 'charge') {
      b.t2--;
      b.x += b.vx;
      const minX = b.zone.lockX + 24;
      const maxX = b.zone.lockX + VIEW_W - 24 - b.w;
      if (b.x <= minX || b.x >= maxX) { b.x = clamp(b.x, minX, maxX); b.state = 'walk'; b.attackCd = 70; }
      if (b.t2 <= 0) { b.state = 'walk'; b.attackCd = 70; }
      if (p.invuln <= 0 && hit(b, p)) this.hurtPlayer(14, b.x);
      return;
    }

    if (b.state === 'windup') {
      b.t2++;
      b.dir = p.x + p.w / 2 < b.x + b.w / 2 ? -1 : 1;
      if (b.t2 >= 26) {
        b.state = 'walk';
        b.attackCd = 110 - b.phase * 20;
        if (inMeleeReach(b, p, 92)) this.hurtPlayer(b.dmg, b.x);
      }
      return;
    }

    b.dir = p.x + p.w / 2 < b.x + b.w / 2 ? -1 : 1;
    const dx = Math.abs(p.x + p.w / 2 - (b.x + b.w / 2));
    if (dx > 60) b.x += b.dir * b.speed * (0.8 + b.phase * 0.15);
    this.clampBoss(b);

    if (b.attackCd > 0) b.attackCd--;
    if (b.chargeCd > 0) b.chargeCd--;
    if (b.shockCd > 0) b.shockCd--;

    if (b.chargeCd <= 0 && dx > 110) {
      b.state = 'charge';
      b.t2 = 40;
      b.vx = b.dir * (5 + b.phase * 0.6);
      b.chargeCd = 250 - b.phase * 30;
      this.banner = { text: 'CHARGE!', sub: '番长冲撞', t: 0, life: 30 };
      return;
    }
    if (b.shockCd <= 0 && b.phase >= 2) {
      this.spawnWave(b);
      b.shockCd = 190;
    }
    if (dx < 76 && b.attackCd <= 0 && p.invuln <= 0) {
      b.state = 'windup';
      b.t2 = 0;
    }
  }

  clampBoss(b) {
    const minX = b.zone.lockX + 24;
    const maxX = b.zone.lockX + VIEW_W - 24 - b.w;
    b.x = clamp(b.x, minX, maxX);
  }

  spawnWave(b) {
    this.waves.push({
      x: b.x + b.w / 2 - 14, y: FLOOR - 18, w: 28, h: 18,
      vx: b.dir * 4.8, life: 130, dead: false,
    });
    this.spark(b.x + b.w / 2, FLOOR - 8, '#ffb06a', 10);
    this.shake = Math.max(this.shake, 4);
  }

  updateWaves() {
    const p = this.player;
    for (const w of this.waves) {
      if (w.dead) continue;
      w.x += w.vx;
      w.life--;
      if (w.life <= 0 || w.x < -40 || w.x > this.worldWidth + 40) w.dead = true;
      if (!w.dead && p.invuln <= 0 && p.y + p.h > FLOOR - 22 && hit(w, p)) {
        this.hurtPlayer(12, w.x);
      }
    }
    this.waves = this.waves.filter((w) => !w.dead);
  }

  damageBoss(dmg) {
    const b = this.boss;
    if (!b || b.dead) return;
    b.hp -= dmg;
    b.flash = 6;
    this.spark(b.x + b.w / 2, b.y + 20, '#ffe066', 7);
    this.shake = Math.max(this.shake, 4);
    if (b.hp > 0) return;

    b.hp = 0;
    b.dead = true;
    this.waves = [];
    for (let i = 0; i < 50; i++) {
      this.spark(b.x + Math.random() * b.w, b.y + Math.random() * b.h, i % 2 ? '#ff6b35' : '#ffe66d', 1);
    }
    this.shake = 14;
    this.flash('#fff0a8', 18);
  }

  // ---------------- 拾取物 / 道具 / 商店 ----------------

  dropMoney(x, y, value) {
    this.pickups.push({
      type: 'money', value, x: x - 7, y: y - 8,
      vx: (Math.random() - 0.5) * 2, vy: -3.4, t: 0, w: 14, h: 14,
    });
  }

  dropFood(x, y, heal) {
    this.pickups.push({
      type: 'food', heal, x: x - 8, y: y - 8,
      vx: (Math.random() - 0.5) * 1.6, vy: -3, t: 0, w: 16, h: 14,
    });
  }

  updatePickups() {
    const p = this.player;
    for (const it of this.pickups) {
      it.t++;
      it.vy = Math.min(9, it.vy + 0.32);
      it.x += it.vx;
      it.y += it.vy;
      if (it.y + it.h >= FLOOR) {
        it.y = FLOOR - it.h;
        it.vy *= -0.42;
        it.vx *= 0.7;
        if (Math.abs(it.vy) < 0.8) it.vy = 0;
      }
      if (it.t > 16 && !it.dead && hit(it, p)) {
        it.dead = true;
        if (it.type === 'money') {
          this.money += it.value;
          this.spark(p.x + p.w / 2, p.y + 8, '#ffd166', 6);
        } else {
          p.hp = Math.min(PLAYER_HP, p.hp + it.heal);
          this.spark(p.x + p.w / 2, p.y + 8, '#8cff66', 8);
        }
      }
    }
    this.pickups = this.pickups.filter((it) => !it.dead);
  }

  updateShopPrompt() {
    const p = this.player;
    this.shopNear = !!(this.shop && Math.abs(p.x + p.w / 2 - this.shop.x) < 78);
  }

  tryShop() {
    const s = this.shop;
    const p = this.player;
    if (!s || p.hp >= PLAYER_HP) return false;
    // 直接按当前位置判定，避免"走到摊前那一帧按 C 没反应"
    if (Math.abs(p.x + p.w / 2 - s.x) > 78) return false;
    if (this.money < s.price) {
      this.banner = { text: '钱不够', sub: `拉面 ¥${s.price} · 现有 ¥${this.money}`, t: 0, life: 50 };
      return true;
    }
    const restored = Math.min(s.heal, PLAYER_HP - p.hp);
    this.money -= s.price;
    p.hp += restored;
    this.banner = { text: '好吃！', sub: `HP +${restored}`, t: 0, life: 50 };
    this.spark(s.x, FLOOR - 58, '#ffd166', 14);
    return true;
  }

  breakProp(pr) {
    pr.broken = true;
    this.score += 50;
    this.shake = Math.max(this.shake, 4);
    this.spark(pr.x + pr.w / 2, pr.y + 10, '#c8c8c8', 12);
    if (pr.type === 'vending') {
      for (let i = 0; i < 3; i++) this.dropMoney(pr.x + pr.w / 2, pr.y + 10, 90);
    } else {
      this.dropMoney(pr.x + pr.w / 2, pr.y + 8, 70);
      if (Math.random() < 0.7) this.dropFood(pr.x + pr.w / 2, pr.y + 6, 25);
    }
  }

  updateCheckpoints() {
    const p = this.player;
    for (const c of this.checkpoints) {
      if (c.taken || !hit(c, p)) continue;
      c.taken = true;
      this.checkpointX = c.x;
      this.banner = { text: 'CHECKPOINT', sub: '复活点已记录', t: 0, life: 70 };
      this.spark(c.x + 13, c.y + 10, '#7dff95', 14);
      this.flash('#baffc8', 8);
    }
  }

  updateGoal() {
    if (this.state !== 'play' || !this.goalOpen) return;
    const p = this.player;
    if (p.x + p.w < this.goalX) return;
    this.clearBonus = STAGE_BONUS + Math.round(p.hp) * 10 + this.money;
    this.score += this.clearBonus;
    this.state = 'cleared';
    this.stateT = 0;
    this.banner = null;
    this.spark(this.goalX, FLOOR - 50, '#ffd166', 24);
    this.flash('#fff0a8', 18);
  }

  // ---------------- 特效 ----------------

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
        life: 20 + Math.random() * 22,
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
    const sx = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    ctx.save();
    ctx.translate(sx, 0);
    this.drawSky(ctx);
    ctx.save();
    ctx.translate(-Math.round(this.cameraX), 0);
    this.drawStorefronts(ctx);
    this.drawStreet(ctx);
    this.drawLamps(ctx);
    this.drawProps(ctx);
    this.drawShop(ctx);
    this.drawCheckpoints(ctx);
    this.drawGoal(ctx);
    this.drawPickups(ctx);
    this.drawEnemies(ctx);
    this.drawBoss(ctx);
    this.drawWaves(ctx);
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
    g.addColorStop(0, '#1b1230');
    g.addColorStop(0.55, '#5a2144');
    g.addColorStop(1, '#c85a30');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    // 月亮与星
    ctx.fillStyle = '#ffe9b0';
    ctx.beginPath();
    ctx.arc(640, 62, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1b1230';
    ctx.beginPath();
    ctx.arc(650, 56, 20, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 26; i++) {
      const x = ((i * 137 + this.frame * 0.05) % 768);
      const y = 20 + (i * 53) % 150;
      ctx.fillStyle = i % 3 ? 'rgba(255,240,200,.6)' : 'rgba(255,255,255,.32)';
      ctx.fillRect(x, y, 2, 2);
    }

    // 远景楼群（视差 0.2）
    const off = (this.cameraX * 0.2) % 220;
    for (let layer = 0; layer < 2; layer++) {
      const color = layer ? '#3a2340' : '#2a1a33';
      ctx.fillStyle = color;
      for (let i = -1; i < 6; i++) {
        const x = i * 220 - off + layer * 40;
        const h = 90 + ((i * 37 + layer * 57) % 70);
        ctx.fillRect(x, FLOOR - 30 - h, 130, h);
        if (layer === 0) {
          ctx.fillStyle = 'rgba(255,206,120,.28)';
          for (let wy = 0; wy < 3; wy++) {
            for (let wx = 0; wx < 4; wx++) {
              if ((wx + wy + i) % 3 === 0) continue;
              ctx.fillRect(x + 16 + wx * 26, FLOOR - 30 - h + 16 + wy * 22, 9, 10);
            }
          }
          ctx.fillStyle = color;
        }
      }
    }
    // 电线
    ctx.strokeStyle = 'rgba(18,12,20,.6)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.moveTo(0, 150 + i * 22);
      ctx.quadraticCurveTo(VIEW_W / 2, 168 + i * 22, VIEW_W, 150 + i * 22);
      ctx.stroke();
    }
  }

  drawStorefronts(ctx) {
    const from = Math.floor(this.cameraX / 240) - 1;
    const to = from + Math.ceil(VIEW_W / 240) + 2;
    const signs = ['RAMEN', 'BOOKS', 'MART', 'GAME', 'CAFE'];
    for (let i = from; i <= to; i++) {
      const x = i * 240;
      const tone = ['#4a2f3c', '#3d3048', '#5a3a34', '#333a4c'][Math.abs(i) % 4];
      ctx.fillStyle = tone;
      ctx.fillRect(x, 236, 220, FLOOR - 14 - 236);
      // 二楼窗
      ctx.fillStyle = (Math.floor(this.frame / 50) + i) % 4 === 0 ? '#ffcf6a' : '#241a2a';
      for (let k = 0; k < 3; k++) ctx.fillRect(x + 18 + k * 66, 254, 40, 34);
      // 雨棚
      for (let k = 0; k < 10; k++) {
        ctx.fillStyle = k % 2 ? '#d9d2c4' : '#b83b3b';
        ctx.fillRect(x + 8 + k * 21, 300, 21, 10);
      }
      // 店面
      ctx.fillStyle = '#171320';
      ctx.fillRect(x + 22, 316, 176, FLOOR - 14 - 316);
      ctx.fillStyle = 'rgba(120,190,255,.16)';
      ctx.fillRect(x + 30, 324, 92, FLOOR - 330);
      // 招牌
      ctx.fillStyle = '#101018';
      ctx.fillRect(x + 130, 318, 62, 36);
      ctx.fillStyle = ['#ffd166', '#7df5ff', '#ff9ecb'][Math.abs(i) % 3];
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(signs[Math.abs(i) % signs.length], x + 161, 340);
      ctx.textAlign = 'left';
    }
  }

  drawStreet(ctx) {
    // 人行道
    ctx.fillStyle = '#8d867c';
    ctx.fillRect(0, FLOOR - 14, this.worldWidth, 22);
    ctx.fillStyle = '#a49c90';
    ctx.fillRect(0, FLOOR - 14, this.worldWidth, 4);
    ctx.fillStyle = '#6e685f';
    ctx.fillRect(0, FLOOR + 8, this.worldWidth, 4);
    // 车道
    ctx.fillStyle = '#3a3640';
    ctx.fillRect(0, FLOOR + 12, this.worldWidth, VIEW_H - FLOOR);
    // 车道分隔线
    for (let x = 0; x < this.worldWidth; x += 96) {
      ctx.fillStyle = '#d9d2b8';
      ctx.fillRect(x, FLOOR + 44, 46, 4);
    }
    ctx.fillStyle = '#2a2730';
    ctx.fillRect(0, FLOOR + 12, this.worldWidth, 5);

    // 人行道砖缝
    for (let x = 0; x < this.worldWidth; x += 56) {
      ctx.fillStyle = 'rgba(40,36,32,.28)';
      ctx.fillRect(x, FLOOR - 14, 2, 22);
    }

    // 背景围栏
    for (let x = 0; x < this.worldWidth; x += 120) {
      ctx.fillStyle = '#3d3244';
      ctx.fillRect(x + 4, FLOOR - 34, 4, 28);
      ctx.fillRect(x + 52, FLOOR - 34, 4, 28);
      ctx.fillStyle = 'rgba(200,190,180,.18)';
      ctx.fillRect(x + 4, FLOOR - 30, 52, 3);
      ctx.fillRect(x + 4, FLOOR - 22, 52, 3);
    }
  }

  drawLamps(ctx) {
    for (let x = 320; x < this.worldWidth; x += 520) {
      ctx.fillStyle = '#26222c';
      ctx.fillRect(x, FLOOR - 120, 5, 114);
      ctx.fillRect(x - 14, FLOOR - 122, 34, 5);
      const glow = ctx.createRadialGradient(x + 36, FLOOR - 116, 4, x + 36, FLOOR - 116, 120);
      glow.addColorStop(0, 'rgba(255,214,120,.30)');
      glow.addColorStop(1, 'rgba(255,214,120,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(x + 36, FLOOR - 116, 120, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffe1a0';
      ctx.fillRect(x + 22, FLOOR - 122, 28, 8);
    }
  }

  drawProps(ctx) {
    for (const pr of this.props) {
      if (pr.broken) {
        ctx.fillStyle = 'rgba(30,26,32,.5)';
        ctx.fillRect(pr.x, FLOOR - 6, pr.w, 5);
        continue;
      }
      if (pr.type === 'vending') {
        ctx.fillStyle = '#2c3c5c';
        ctx.fillRect(pr.x, pr.y, pr.w, pr.h);
        ctx.fillStyle = '#7fd4ff';
        ctx.fillRect(pr.x + 4, pr.y + 6, pr.w - 8, 22);
        ctx.fillStyle = '#d94b4b';
        ctx.fillRect(pr.x + 4, pr.y + 32, pr.w - 8, 12);
        ctx.fillStyle = '#ffe066';
        ctx.fillRect(pr.x + 8, pr.y + 36, 6, 4);
        ctx.fillStyle = '#1a2233';
        ctx.fillRect(pr.x + 3, pr.y + pr.h - 8, pr.w - 6, 8);
      } else {
        ctx.fillStyle = '#6b7078';
        ctx.fillRect(pr.x + 2, pr.y + 6, pr.w - 4, pr.h - 6);
        ctx.fillStyle = '#8d949c';
        ctx.fillRect(pr.x + 2, pr.y + 6, pr.w - 4, 3);
        ctx.fillStyle = '#4c5259';
        ctx.fillRect(pr.x, pr.y, pr.w, 7);
        ctx.fillStyle = '#a8b0b8';
        ctx.fillRect(pr.x + 7, pr.y + 12, 3, pr.h - 16);
        ctx.fillRect(pr.x + pr.w - 10, pr.y + 12, 3, pr.h - 16);
      }
    }
  }

  drawShop(ctx) {
    const s = this.shop;
    if (!s) return;
    // 拉面摊
    ctx.fillStyle = '#2b1a16';
    ctx.fillRect(s.x - 52, FLOOR - 84, 104, 84);
    ctx.fillStyle = '#c23c2e';
    ctx.fillRect(s.x - 58, FLOOR - 92, 116, 16);
    // 暖帘
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = i % 2 ? '#efe6d6' : '#c23c2e';
      ctx.fillRect(s.x - 50 + i * 20, FLOOR - 76, 20, 22);
    }
    ctx.fillStyle = '#ffe066';
    ctx.font = 'bold 13px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('拉面', s.x, FLOOR - 96);
    ctx.textAlign = 'left';
    // 灯笼
    const glow = ctx.createRadialGradient(s.x + 44, FLOOR - 58, 2, s.x + 44, FLOOR - 58, 40);
    glow.addColorStop(0, 'rgba(255,180,80,.5)');
    glow.addColorStop(1, 'rgba(255,180,80,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(s.x + 44, FLOOR - 58, 40, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e8632c';
    ctx.beginPath();
    ctx.ellipse(s.x + 44, FLOOR - 58, 12, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    // 热气
    for (let i = 0; i < 3; i++) {
      const y = FLOOR - 110 - ((this.frame * 0.6 + i * 22) % 40);
      ctx.fillStyle = `rgba(255,255,255,${0.18 - i * 0.04})`;
      ctx.beginPath();
      ctx.arc(s.x - 20 + i * 20, y, 8 + i * 2, 0, Math.PI * 2);
      ctx.fill();
    }
    // 价目
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`¥${s.price}`, s.x, FLOOR - 48);
    ctx.textAlign = 'left';
    if (this.shopNear && this.state === 'play') {
      ctx.fillStyle = 'rgba(10,8,14,.82)';
      ctx.fillRect(s.x - 92, FLOOR - 138, 184, 22);
      ctx.fillStyle = this.money >= s.price ? '#9efcff' : '#ff9c9c';
      ctx.font = 'bold 12px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(this.money >= s.price ? '按 C 吃一碗拉面' : '钱不够，先揍几个混混', s.x, FLOOR - 123);
      ctx.textAlign = 'left';
    }
  }

  drawCheckpoints(ctx) {
    for (const c of this.checkpoints) {
      // 电话亭
      ctx.fillStyle = c.taken ? '#2f5a44' : '#33475c';
      ctx.fillRect(c.x, c.y, c.w, c.h);
      ctx.fillStyle = 'rgba(160,220,255,.35)';
      ctx.fillRect(c.x + 4, c.y + 6, c.w - 8, c.h - 12);
      ctx.strokeStyle = '#c9d4dc';
      ctx.lineWidth = 2;
      ctx.strokeRect(c.x + 1, c.y + 1, c.w - 2, c.h - 2);
      ctx.fillStyle = c.taken ? '#7dff95' : '#ffd166';
      ctx.fillRect(c.x + 9, c.y + 12, 8, 4);
      ctx.fillRect(c.x + 9, c.y + 20, 8, 4);
      if (c.taken) {
        ctx.fillStyle = '#eaffef';
        ctx.font = 'bold 9px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('SAVE', c.x + c.w / 2, c.y + 44);
        ctx.textAlign = 'left';
      }
    }
  }

  drawGoal(ctx) {
    const x = this.goalX;
    ctx.fillStyle = '#3a2a24';
    ctx.fillRect(x - 60, FLOOR - 130, 16, 130);
    ctx.fillRect(x + 46, FLOOR - 130, 16, 130);
    ctx.fillStyle = '#24181a';
    ctx.fillRect(x - 76, FLOOR - 144, 152, 18);
    ctx.fillStyle = '#ffd166';
    ctx.font = 'bold 13px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('冷峰学園', x, FLOOR - 151);
    ctx.textAlign = 'left';
    if (this.goalOpen) {
      const glow = 14 + Math.round(Math.sin(this.frame * 0.12) * 5);
      ctx.fillStyle = 'rgba(255,224,102,.20)';
      ctx.fillRect(x - 46 - glow, FLOOR - 128, 92 + glow * 2, 128);
      ctx.fillStyle = '#ffe066';
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('OPEN', x, FLOOR - 100);
      ctx.textAlign = 'left';
    } else {
      ctx.strokeStyle = '#9aa0a8';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(x - 46, FLOOR - 96);
      ctx.lineTo(x + 46, FLOOR - 26);
      ctx.moveTo(x + 46, FLOOR - 96);
      ctx.lineTo(x - 46, FLOOR - 26);
      ctx.stroke();
    }
  }

  drawPickups(ctx) {
    for (const it of this.pickups) {
      if (it.type === 'money') {
        ctx.fillStyle = '#b8860b';
        ctx.beginPath();
        ctx.ellipse(it.x + 7, it.y + 7, 7, 8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffd83d';
        ctx.beginPath();
        ctx.ellipse(it.x + 7, it.y + 7, 5, 6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#7a4a08';
        ctx.font = 'bold 8px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('¥', it.x + 7, it.y + 10);
        ctx.textAlign = 'left';
      } else {
        ctx.fillStyle = '#2b1a16';
        ctx.fillRect(it.x, it.y + 2, 16, 10);
        ctx.fillStyle = '#f0e6d2';
        ctx.fillRect(it.x + 2, it.y + 4, 12, 6);
        ctx.fillStyle = '#e7402e';
        ctx.fillRect(it.x + 6, it.y + 5, 4, 4);
      }
    }
  }

  drawEnemies(ctx) {
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const down = e.state === 'down';
      ctx.fillStyle = 'rgba(20,16,24,.26)';
      ctx.beginPath();
      ctx.ellipse(e.x + e.w / 2, FLOOR - 1, down ? 16 : 11, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.save();
      ctx.translate(e.x + e.w / 2, e.y + e.h);
      if (down) ctx.rotate(-Math.PI / 2);
      ctx.scale(e.dir, 1);
      this.drawGang(ctx, e);
      ctx.restore();
      // 血条
      if (e.hp < e.maxHp && !down) {
        ctx.fillStyle = 'rgba(10,8,14,.7)';
        ctx.fillRect(e.x - 2, e.y - 14, e.w + 4, 4);
        ctx.fillStyle = '#ff5a4a';
        ctx.fillRect(e.x - 1, e.y - 13, (e.w + 2) * (e.hp / e.maxHp), 2);
      }
    }
  }

  drawGang(ctx, e) {
    const c = e.colors;
    const flash = e.flash > 0;
    const skin = flash ? '#fff' : '#e3b083';
    const coat = flash ? '#fff' : c.coat;
    const t = e.state === 'windup';

    // 腿
    ctx.fillStyle = flash ? '#fff' : c.pants;
    ctx.fillRect(-8, -10, 6, 10);
    ctx.fillRect(2, -10, 6, 10);
    ctx.fillStyle = c.shoe;
    ctx.fillRect(-9, -3, 7, 3);
    ctx.fillRect(2, -3, 7, 3);
    // 身体（立领制服）
    ctx.fillStyle = coat;
    ctx.fillRect(-9, -26, 18, 17);
    ctx.fillStyle = flash ? '#fff' : c.trim;
    ctx.fillRect(-9, -26, 18, 3);
    ctx.fillRect(-2, -24, 4, 14);
    // 手臂
    ctx.fillStyle = skin;
    if (t) {
      ctx.fillRect(6, -27, 10, 5);
      ctx.fillRect(12, -32, 5, 7);
    } else {
      ctx.fillRect(-13, -24, 4, 12);
      ctx.fillRect(9, -24, 4, 12);
    }
    // 头
    ctx.fillStyle = skin;
    ctx.fillRect(-6, -38, 12, 12);
    // 飞机头
    ctx.fillStyle = flash ? '#fff' : c.hair;
    ctx.fillRect(-7, -41, 12, 5);
    ctx.fillRect(-9, -38, 4, 3);
    ctx.fillRect(5, -40, 4, 3);
    // 眼睛
    ctx.fillStyle = '#24130e';
    ctx.fillRect(1, -34, 2, 2);
    ctx.fillRect(-4, -34, 2, 2);
    // 铁管
    if (e.kind === 'pipe') {
      ctx.strokeStyle = '#b9c2c8';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(11, -22);
      ctx.lineTo(24, -34);
      ctx.stroke();
    }
    if (t) {
      ctx.fillStyle = 'rgba(255,90,60,.9)';
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('!', 0, -46);
      ctx.textAlign = 'left';
    }
  }

  drawBoss(ctx) {
    const b = this.boss;
    if (!b || b.dead) return;
    const cx = b.x + b.w / 2;
    const flash = b.flash > 0;
    const skin = flash ? '#fff' : '#e3b083';
    const coat = flash ? '#fff' : '#e6dfd0';

    ctx.fillStyle = 'rgba(0,0,0,.28)';
    ctx.beginPath();
    ctx.ellipse(cx, FLOOR - 1, 22, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    if (b.phase > 1) {
      for (let i = 0; i < (b.phase === 3 ? 10 : 6); i++) {
        const a = this.frame * 0.06 + i * Math.PI * 2 / (b.phase === 3 ? 10 : 6);
        ctx.fillStyle = b.phase === 3 ? '#ff7a2e' : '#ffb06a';
        ctx.fillRect(Math.round(cx + Math.cos(a) * 42) - 2, Math.round(b.y + 26 + Math.sin(a) * 30) - 2, 5, 5);
      }
    }

    ctx.save();
    ctx.translate(cx, b.y + b.h);
    ctx.scale(b.dir, 1);
    // 腿
    ctx.fillStyle = '#241c28';
    ctx.fillRect(-13, -20, 11, 20);
    ctx.fillRect(3, -20, 11, 20);
    ctx.fillStyle = '#14101a';
    ctx.fillRect(-15, -6, 14, 6);
    ctx.fillRect(3, -6, 14, 6);
    // 长外套（番长招牌的白长风衣）
    ctx.fillStyle = coat;
    ctx.fillRect(-18, -46, 36, 30);
    ctx.fillStyle = flash ? '#fff' : '#3d2f46';
    ctx.fillRect(-18, -46, 36, 5);
    ctx.fillRect(-18, -22, 36, 4);
    ctx.fillStyle = '#241c28';
    ctx.fillRect(-5, -42, 10, 22);
    // 金色学生链
    ctx.fillStyle = '#ffd166';
    for (let i = 0; i < 4; i++) ctx.fillRect(-8 + i * 4, -38 + Math.abs(1 - i) * 2, 3, 3);
    // 红色臂章
    ctx.fillStyle = '#c42f3c';
    ctx.fillRect(-22, -38, 7, 5);
    // 手臂
    ctx.fillStyle = skin;
    if (b.state === 'windup') {
      ctx.fillRect(14, -44, 18, 7);
      ctx.fillRect(26, -52, 7, 10);
    } else {
      ctx.fillRect(-24, -42, 8, 24);
      ctx.fillRect(16, -42, 8, 24);
    }
    // 头
    ctx.fillStyle = skin;
    ctx.fillRect(-10, -62, 20, 18);
    // 大飞机头 + 墨镜
    ctx.fillStyle = flash ? '#fff' : '#181018';
    ctx.fillRect(-12, -68, 20, 8);
    ctx.fillRect(-15, -64, 6, 5);
    ctx.fillRect(7, -66, 7, 5);
    ctx.fillStyle = '#0d0a10';
    ctx.fillRect(-6, -55, 14, 5);
    ctx.fillStyle = '#ff6b6b';
    ctx.fillRect(-5, -54, 4, 3);
    ctx.fillRect(3, -54, 4, 3);
    // 嘴角
    ctx.fillStyle = '#3a2018';
    ctx.fillRect(-2, -48, 6, 2);
    ctx.restore();

    if (b.state === 'charge') {
      ctx.fillStyle = 'rgba(255,120,60,.25)';
      ctx.fillRect(b.x - 10, b.y, b.w + 20, b.h);
    }
  }

  drawWaves(ctx) {
    for (const w of this.waves) {
      ctx.fillStyle = 'rgba(255,150,80,.35)';
      ctx.fillRect(w.x - 6, w.y - 6, w.w + 12, w.h + 10);
      ctx.fillStyle = '#ffb06a';
      ctx.beginPath();
      ctx.moveTo(w.x, w.y + w.h);
      ctx.lineTo(w.x + w.w / 2, w.y);
      ctx.lineTo(w.x + w.w, w.y + w.h);
      ctx.fill();
      ctx.fillStyle = '#fff0c0';
      ctx.fillRect(w.x + 8, w.y + 8, w.w - 16, 4);
    }
  }

  drawPlayer(ctx) {
    const p = this.player;
    if (p.invuln > 0 && !p.dead && Math.floor(p.invuln / 4) % 2 === 0) return;

    let img;
    if (p.attack) {
      img = p.attack.type === 'punch' ? SPRITES.marioGiPunch : SPRITES.marioGiKick;
    } else if (!p.onGround) {
      img = SPRITES.marioGiJump;
    } else if (Math.abs(p.vx) > 0.3) {
      img = Math.floor(p.anim / 5) % 2 ? SPRITES.marioGiWalk : SPRITES.marioGiWalk2;
    } else {
      img = SPRITES.marioGiStand;
    }
    if (!img) return;

    // 地面投影：白衣在浅色人行道上靠阴影拉开层次
    ctx.fillStyle = 'rgba(20,16,24,.28)';
    ctx.beginPath();
    ctx.ellipse(p.x + p.w / 2, FLOOR - 1, 12, 4, 0, 0, Math.PI * 2);
    ctx.fill();

    if (p.dead) {
      ctx.save();
      ctx.translate(p.x + p.w / 2, p.y + p.h / 2);
      ctx.rotate(this.stateT * 0.12);
      drawSprite(ctx, img, -img.width / 2, -img.height / 2, p.facing < 0);
      ctx.restore();
      return;
    }

    drawSprite(ctx, img, p.x + p.w / 2 - img.width / 2, p.y + p.h - img.height, p.facing < 0);
  }

  drawParticles(ctx) {
    for (const p of this.particles) {
      ctx.globalAlpha = Math.min(1, p.life / 18);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x, p.y, 4, 4);
    }
    ctx.globalAlpha = 1;
  }

  drawHUD(ctx) {
    const p = this.player;
    ctx.fillStyle = 'rgba(12,8,16,.9)';
    ctx.fillRect(0, 0, VIEW_W, 52);
    ctx.fillStyle = '#5a2438';
    ctx.fillRect(0, 50, VIEW_W, 2);

    ctx.fillStyle = '#fff';
    ctx.font = 'bold 13px monospace';
    ctx.fillText(`SCORE ${String(this.score).padStart(6, '0')}`, 14, 18);
    ctx.fillStyle = '#ffd166';
    ctx.fillText('STAGE 5', 148, 18);
    ctx.fillStyle = '#fff';
    ctx.fillText('HEART', 232, 18);
    ctx.fillStyle = '#ff8fbd';
    ctx.fillText(`x${Math.max(0, this.lives)}`, 287, 18);
    ctx.fillStyle = '#a8bac4';
    ctx.fillText('¥', 330, 18);
    ctx.fillStyle = '#ffd166';
    ctx.fillText(String(this.money).padStart(4, '0'), 348, 18);

    // 体力条
    ctx.fillStyle = '#a8bac4';
    ctx.font = 'bold 10px monospace';
    ctx.fillText('HP', 444, 18);
    ctx.fillStyle = '#241820';
    ctx.fillRect(470, 8, 280, 12);
    const ratio = Math.max(0, p.hp / PLAYER_HP);
    ctx.fillStyle = ratio > 0.5 ? '#5ad46a' : ratio > 0.25 ? '#ffd166' : '#ff5a4a';
    ctx.fillRect(472, 10, 276 * ratio, 8);

    // 第二行：区域提示 / Boss 血条
    ctx.fillStyle = '#a8bac4';
    ctx.font = 'bold 10px monospace';
    if (this.activeZone) {
      const left = this.enemies.filter((e) => e.zone === this.activeZone && e.alive).length;
      ctx.fillStyle = '#ff9c9c';
      ctx.fillText(this.activeZone.boss ? 'BOSS AREA' : `GANGS  x${left}`, 14, 40);
    } else {
      ctx.fillStyle = '#8fd44f';
      ctx.fillText('STREET', 14, 40);
    }

    if (this.boss && !this.boss.dead) {
      ctx.fillStyle = '#ffd9b0';
      ctx.fillText(`BANCHO  PHASE ${this.boss.phase}`, 300, 40);
      ctx.fillStyle = '#26182d';
      ctx.fillRect(470, 30, 280, 12);
      ctx.fillStyle = this.boss.phase === 3 ? '#df5cff' : this.boss.phase === 2 ? '#ef5b45' : '#e08a2e';
      ctx.fillRect(472, 32, 276 * (this.boss.hp / this.boss.maxHp), 8);
    }

    if (this.banner) {
      const a = Math.min(1, this.banner.t / 12) * Math.min(1, (this.banner.life - this.banner.t) / 16);
      ctx.globalAlpha = Math.max(0, a);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 20px monospace';
      ctx.fillText(this.banner.text, VIEW_W / 2, 88);
      if (this.banner.sub) {
        ctx.fillStyle = '#ffd166';
        ctx.font = '13px monospace';
        ctx.fillText(this.banner.sub, VIEW_W / 2, 108);
      }
      ctx.textAlign = 'left';
      ctx.globalAlpha = 1;
    }
  }

  drawOverlay(ctx) {
    if (this.state === 'intro') {
      ctx.fillStyle = 'rgba(8,4,12,.72)';
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ff5448';
      ctx.font = 'bold 40px monospace';
      ctx.fillText('STAGE 5', VIEW_W / 2, 142);
      ctx.fillStyle = '#ffd83d';
      ctx.font = 'bold 24px monospace';
      ctx.fillText('RIVER CITY RANSOM', VIEW_W / 2, 180);
      ctx.fillStyle = '#e8f4ff';
      ctx.font = '14px monospace';
      ctx.fillText('移动 A/D　跳跃 W　出拳 C　重踢 Shift + C　飞踢 空中 C', VIEW_W / 2, 232);
      ctx.fillText('清光一波混混镜头才会解锁，别忘了捡钱', VIEW_W / 2, 258);
      ctx.fillText('拉面摊按 C 花 ¥200 回体力，垃圾桶里也有便当', VIEW_W / 2, 284);
      ctx.fillText('番长会冲撞、震地、召唤手下，看准前摇再出拳', VIEW_W / 2, 310);
      ctx.fillStyle = '#ffd166';
      ctx.fillText('按 C 或 W 开打', VIEW_W / 2, 352);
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
      ctx.fillStyle = 'rgba(0,0,0,.74)';
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      ctx.fillStyle = '#c42f3c';
      ctx.fillRect(180, 132, 408, 8);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd83d';
      ctx.font = 'bold 34px monospace';
      ctx.fillText('STAGE CLEAR', VIEW_W / 2, 180);
      ctx.fillStyle = '#fff';
      ctx.font = '16px monospace';
      ctx.fillText(`体力与金钱奖励 +${this.clearBonus || 0}`, VIEW_W / 2, 220);
      ctx.fillStyle = '#9efcff';
      ctx.font = 'bold 14px monospace';
      ctx.fillText(`得分 ${String(this.score).padStart(6, '0')}`, VIEW_W / 2, 252);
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
      ctx.fillText('按 R 重新挑战街区', VIEW_W / 2, 238);
      ctx.textAlign = 'left';
    } else if (this.state === 'ending') {
      ctx.fillStyle = 'rgba(10,4,12,.9)';
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd83d';
      ctx.font = 'bold 34px monospace';
      ctx.fillText('RIVER CITY CLEARED', VIEW_W / 2, 142);
      ctx.fillStyle = '#ffb3e0';
      ctx.font = 'bold 17px monospace';
      ctx.fillText('番长倒下，五关巡演全部通关', VIEW_W / 2, 182);
      ctx.fillStyle = '#ffe066';
      ctx.font = 'bold 22px monospace';
      ctx.fillText(`最终得分 ${String(this.score).padStart(6, '0')}`, VIEW_W / 2, 238);
      ctx.fillStyle = '#8fb3c2';
      ctx.font = '14px monospace';
      ctx.fillText(`剩余生命 ${Math.max(0, this.lives)} · 持有金钱 ¥${this.money}`, VIEW_W / 2, 268);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 16px monospace';
      ctx.fillText('按 R 从第一关重新开始', VIEW_W / 2, 316);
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
