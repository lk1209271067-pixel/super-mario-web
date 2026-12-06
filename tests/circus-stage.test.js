import test from 'node:test';
import assert from 'node:assert/strict';
import { CircusStage } from '../js/circus.js';
import { STAGE, FLOOR } from '../js/circusData.js';
import { MAPS, validateMaps } from '../js/sprites.js';

const input = (o = {}) => ({
  left: false, right: false, jump: false, jumpPressed: false,
  shoot: false, up: false, down: false, run: false, restartPressed: false, ...o,
});

function playing() {
  const s = new CircusStage();
  s.state = 'play';
  s.player.invuln = 0;
  return s;
}

test('stage four is a single Circus Charlie show sized like the earlier stages', () => {
  assert.equal(STAGE.width, 4400, '单关长度应与前三关同一量级');
  assert.ok(STAGE.platforms.length >= 10);
  assert.ok(STAGE.enemies.length >= 8);
  assert.ok(STAGE.pits.length >= 3);
  assert.ok(STAGE.trampolines.length >= 3, '缺少蹦床就失去了马戏团的核心玩法');
  assert.ok(STAGE.hoops.length >= 5, '火圈数量不足以构成关卡节奏');
  assert.ok(STAGE.coins.length >= 20);
  assert.equal(STAGE.checkpoints.length, 2);

  const s = new CircusStage();
  assert.equal(s.round, undefined, '不应再有多小关结构');
  assert.equal(s.boss.kind, 'fire-lion');
});

test('the clown-Mario sprite set is valid pixel data in the existing 16x14 grid', () => {
  assert.deepEqual(validateMaps(), []);
  const keys = ['MARIO_CLOWN_STAND', 'MARIO_CLOWN_WALK', 'MARIO_CLOWN_WALK_2', 'MARIO_CLOWN_JUMP'];
  for (const key of keys) {
    assert.equal(MAPS[key][0].length, 16);
    assert.equal(MAPS[key].length, 14);
  }
  // 彩色假发（粉/青/绿/橙）与白色荷叶领必须真的出现在像素图里
  const painting = MAPS.MARIO_CLOWN_STAND.join('');
  for (const color of ['P', 'C', 'G', 'O', 'W']) {
    assert.ok(painting.includes(color), `小丑装缺少色块 ${color}`);
  }
  // 面部与红色大鞋保留马里奥的识别特征
  assert.ok(painting.includes('SS') && painting.includes('K'));
});

test('clown Mario keeps the stage-three jump band and clears every fire pit', () => {
  const s = new CircusStage({ godMode: true });
  s.state = 'play';
  // 在无障碍平地测量裸跳：平台与蹦床都会改变落点，不计入测量
  s.platforms = [];
  s.trampolines = [];
  s.player.x = 300;
  for (let i = 0; i < 60; i++) s.update(input({ right: true }));
  const x0 = s.player.x;
  const y0 = s.player.y;
  let apex = 0;
  for (let i = 0; i < 200; i++) {
    s.update(input({ right: true, jump: true, jumpPressed: i === 0 }));
    apex = Math.max(apex, y0 - s.player.y);
    if (i > 3 && s.player.onGround) break;
  }
  const width = s.player.x - x0;
  assert.ok(width > 110, `跳跃水平射程 ${width.toFixed(1)}px 过短`);
  assert.ok(apex > 100, `跳跃高度 ${apex.toFixed(1)}px 过低`);
  for (const pit of STAGE.pits) {
    assert.ok(width - pit.w >= 24, `火坑 x=${pit.x} 宽 ${pit.w}px 仅剩 ${(width - pit.w).toFixed(1)}px 余量`);
  }
});

test('every fire pit has enough flat runway before it to build up speed', () => {
  for (const pit of STAGE.pits) {
    const blocking = STAGE.platforms.filter((q) => q.x + q.w > pit.x - 110 && q.x < pit.x + pit.w);
    assert.equal(blocking.length, 0, `火坑 x=${pit.x} 前 110px 内有平台，落地即入坑`);
    const tramp = STAGE.trampolines.filter((q) => q.x + q.w > pit.x - 60 && q.x < pit.x);
    assert.equal(tramp.length, 0, `火坑 x=${pit.x} 前紧贴蹦床，会把人直接弹进坑里`);
  }
});

test('trampolines launch Mario far above a normal jump, even when jump is released', () => {
  const s = new CircusStage({ godMode: true });
  s.state = 'play';
  const tramp = s.trampolines[0];
  s.player.x = tramp.x + 20;
  s.player.y = tramp.y - 60;
  s.player.vy = 3;
  s.player.onGround = false;

  let apex = 0;
  for (let i = 0; i < 220; i++) {
    s.update(input());               // 不按跳跃键：弹道不应被截断
    apex = Math.max(apex, tramp.y - s.player.y);
  }
  assert.ok(apex > 240, `蹦床弹高只有 ${apex.toFixed(1)}px，够不到高空看台`);
  assert.equal(tramp.squash >= 0, true);
});

test('fire hoops alternate a long safe window with a lethal flame burst', () => {
  const s = new CircusStage();
  s.state = 'play';
  const hoop = s.hoops[0];
  let lit = 0;
  let warned = 0;
  for (let i = 0; i < 168; i++) {
    s.updateHoops();
    if (hoop.lit) lit++;
    if (hoop.warn) warned++;
  }
  assert.equal(lit, 66, `喷火时长 ${lit} 帧偏离标定`);
  assert.ok(168 - lit >= 90, '安全空档过短，玩家来不及穿圈');
  assert.ok(warned >= 20, '喷火前缺少足够的预警帧');
});

test('a lit hoop kills anyone inside it, an extinguished hoop lets Mario through', () => {
  const lit = new CircusStage();
  lit.state = 'play';
  lit.player.invuln = 0;
  lit.player.x = lit.hoops[0].x - 10;
  lit.player.y = FLOOR - lit.player.h;
  lit.hoops[0].t = 101;             // 下一帧进入喷火段
  lit.updateHoops();
  assert.equal(lit.hoops[0].lit, true);
  assert.equal(lit.state, 'dying');
  assert.equal(lit.banner.text, '被火焰吞噬');

  const safe = new CircusStage();
  safe.state = 'play';
  safe.player.invuln = 0;
  safe.player.x = safe.hoops[0].x - 10;
  safe.player.y = FLOOR - safe.player.h;
  safe.hoops[0].t = 0;              // 安全空档
  safe.updateHoops();
  assert.equal(safe.hoops[0].lit, false);
  assert.equal(safe.state, 'play');
});

test('a well-timed jump clears a burning hoop from above', () => {
  const s = new CircusStage();
  s.state = 'play';
  s.pits = [];
  s.player.x = 290;
  s.player.vx = 2.9;
  s.player.onGround = true;
  for (let i = 0; i < 60; i++) {
    s.hoops[0].lit = true;          // 锁死喷火状态，验证"从上方跳过"的替代路线
    s.hoops[0].t = 120;
    s.update(input({ right: true, jump: true, jumpPressed: i === 0 }));
    assert.equal(s.state, 'play', `第 ${i} 帧被火焰判定命中，跳跃越圈路线不可用`);
  }
  assert.ok(s.player.x > s.hoops[0].x + 30, '应已越过火圈');
});

test('standing on the bleacher above a burning hoop is not a hit', () => {
  const s = new CircusStage();
  s.state = 'play';
  s.player.invuln = 0;
  const platform = s.platforms.find((p) => p.x <= 380 && p.x + p.w >= 380);
  assert.ok(platform, '测试依赖火圈上方的看台');
  s.player.x = 380 - s.player.w / 2;
  s.player.y = platform.y - s.player.h;
  s.player.onGround = true;
  s.hoops[0].t = 101;
  s.updateHoops();
  assert.equal(s.hoops[0].lit, true);
  assert.equal(s.state, 'play', '看台上的玩家不应被脚下的火圈判定命中');
});

test('enemies never spawn inside a fire pit', () => {
  for (const e of STAGE.enemies) {
    const inside = STAGE.pits.some((p) => e.x + 22 > p.x && e.x < p.x + p.w);
    assert.equal(inside, false, `${e.kind} 在 x=${e.x} 的火坑内生成`);
  }
});

test('coins score points and 100 coins grant an extra life', () => {
  const s = playing();
  const coin = s.coinsList[0];
  coin.x = s.player.x;
  coin.y = s.player.y;
  const score = s.score;
  s.update(input());
  assert.equal(coin.alive, false);
  assert.equal(s.coins, 1);
  assert.ok(s.score > score);

  s.coins = 99;
  const life = s.hp;
  const extra = s.coinsList[1];
  extra.x = s.player.x;
  extra.y = s.player.y;
  s.update(input());
  assert.equal(s.coins, 0);
  assert.equal(s.hp, life + 1);
});

test('thrown balls are capped at three and respect the throw cooldown', () => {
  const s = playing();
  s.throwBall();
  assert.equal(s.balls.length, 1);
  s.throwBall();
  assert.equal(s.balls.length, 1, '冷却未结束时不应连发');

  for (let i = 0; i < 3; i++) {
    s.player.ballCd = 0;
    s.throwBall();
  }
  assert.equal(s.balls.length, 3, '同屏彩球上限应为 3');

  s.player.ballCd = 0;
  s.throwBall();
  assert.equal(s.balls.length, 3, '达到上限后不应继续生成');

  s.balls = [];
  s.throwBall();
  assert.equal(s.balls.length, 1);
  assert.ok(s.player.ballCd > 0, '成功投掷后应进入冷却');
});

test('a thrown ball damages the lion once before disappearing', () => {
  const s = playing();
  s.boss.active = true;
  const hp = s.boss.hp;
  s.balls.push({
    x: s.boss.x + 20, y: s.boss.y + 30, vx: 0, vy: 0,
    w: 14, h: 14, life: 60, t: 0, rot: 0, bounces: 0,
  });
  s.updateBalls();
  assert.equal(s.boss.hp, hp - 1);
  assert.equal(s.balls.length, 0);
});

test('touching a monkey or rolling ball costs a life', () => {
  const s = playing();
  const hp = s.hp;
  const monkey = s.enemies.find((e) => e.kind === 'monkey');
  // 把玩家放到猴子当前巡逻位置上，避免猴子的巡逻边界把测试对象拉回原位
  s.player.x = monkey.x;
  s.player.y = monkey.y;
  s.update(input());
  assert.equal(s.state, 'dying');
  for (let i = 0; i < 90; i++) s.update(input());
  assert.equal(s.hp, hp - 1);
  assert.equal(s.state, 'play');
});

test('falling into a fire pit is instant death', () => {
  const s = playing();
  s.player.y = 600;
  s.update(input());
  assert.equal(s.state, 'dying');
  assert.equal(s.deathReason, 'pit');
});

test('death feedback names each circus hazard before the respawn', () => {
  for (const [reason, label] of [['pit', '跌入火坑'], ['fire', '被火焰吞噬'], ['enemy', '被撞倒']]) {
    const s = playing();
    s.die(reason);
    assert.equal(s.state, 'dying');
    assert.equal(s.banner.text, label);
    assert.ok(s.screenFlash > 0);
  }
});

test('checkpoints record the respawn point and death returns Mario there', () => {
  const s = playing();
  const cp = s.checkpoints[0];
  s.player.x = cp.x;
  s.player.y = cp.y;
  s.update(input());
  assert.equal(cp.taken, true);
  assert.equal(s.checkpointX, cp.x);

  s.player.invuln = 0;
  s.die('enemy');
  for (let i = 0; i < 90; i++) s.update(input());
  assert.equal(s.state, 'play');
  assert.equal(s.player.x, cp.x);
  assert.equal(s.banner.text, '重新出发');
});

test('jumping over the first flag saves it before a fall into the next pit', () => {
  const s = playing();
  const flag = s.checkpoints[0];
  const bleacher = s.platforms.find((p) => p.x + p.w === flag.x - 20);
  Object.assign(s.player, { x: bleacher.x + bleacher.w - 10, y: bleacher.y - s.player.h,
    onGround: true, vx: 2.9 });
  assert.ok(s.player.x + s.player.w < flag.x);

  for (let i = 0; s.player.x < flag.x && i < 30; i++) {
    s.update(input({ right: true, jump: true, jumpPressed: i === 0 }));
  }
  assert.ok(s.player.x >= flag.x && s.player.y + s.player.h < flag.y, 'crossed above the flag');
  assert.equal(flag.taken, true);
  assert.equal(s.checkpointX, flag.x);

  for (let i = 0; i < 80 && s.state === 'play'; i++) s.update(input({ right: true }));
  assert.equal(s.state, 'dying');
  assert.equal(s.deathReason, 'pit');
  for (let i = 0; i < 90; i++) s.update(input());
  assert.equal(s.state, 'play');
  assert.equal(s.player.x, flag.x);
});

test('an earlier unactivated flag cannot replace a later checkpoint when backtracking', () => {
  const s = playing();
  const [earlier, later] = s.checkpoints;
  // Start at the later flag with no prior activation to exercise a skipped checkpoint.
  Object.assign(s.player, { x: later.x, y: FLOOR - s.player.h });
  s.update(input());
  assert.equal(s.checkpointX, later.x);

  Object.assign(s.player, { x: earlier.x + 2, y: FLOOR - s.player.h, vx: -2.9 });
  s.update(input({ left: true }));
  assert.equal(s.checkpointX, later.x);
  assert.equal(earlier.taken, false, 'a stale flag should not announce another save');
});

test('moving left past a flag does not activate it', () => {
  const s = playing();
  const [flag] = s.checkpoints;
  const start = s.checkpointX;
  Object.assign(s.player, { x: flag.x + flag.w + 1, y: FLOOR - s.player.h, vx: -2.9 });
  s.update(input({ left: true }));
  assert.ok(s.player.x < flag.x + flag.w);
  assert.equal(flag.taken, false);
  assert.equal(s.checkpointX, start);
});

test('ordinary hit protection does not make a lit hoop safe', () => {
  const s = playing();
  const hoop = s.hoops[3];
  s.player.invuln = 100;
  const enemy = s.enemies[0];
  Object.assign(s.player, { x: enemy.x, y: enemy.y });
  s.updateEnemies();
  assert.equal(s.state, 'play');

  Object.assign(s.player, { x: hoop.x - s.player.w / 2, y: FLOOR - s.player.h });
  hoop.t = 101;
  s.updateHoops();
  assert.equal(s.state, 'dying');
  assert.equal(s.deathReason, 'fire');
});

test('the center ring stays locked until the fire lion is defeated', () => {
  const s = playing();
  assert.equal(s.goalOpen, false);
  s.player.x = s.goalX;
  s.update(input());
  assert.notEqual(s.state, 'cleared');

  s.boss.active = true;
  s.boss.hp = 1;
  s.damageBoss(1);
  assert.equal(s.boss.dead, true);
  assert.equal(s.goalOpen, true);

  s.player.x = s.goalX;
  s.update(input());
  assert.equal(s.state, 'cleared');
});

test('the fire lion escalates through three attack phases', () => {
  const s = playing();
  s.boss.active = true;
  const volleys = [];
  for (const ratio of [0.9, 0.5, 0.2]) {
    s.boss.hp = s.boss.maxHp * ratio;
    s.boss.fireCd = 0;
    const before = s.bossBullets.filter((b) => b.kind === 'fire').length;
    s.updateBoss();
    const after = s.bossBullets.filter((b) => b.kind === 'fire').length;
    volleys.push(after - before);
  }
  assert.deepEqual(volleys, [2, 3, 4]);
  assert.equal(s.boss.phase, 3);
  assert.equal(s.banner.text, 'FIRE LION · PHASE 3');
  assert.ok(s.screenFlash > 0);
});

test('defeating the lion announces the open center ring with a finale cue', () => {
  const s = playing();
  s.boss.active = true;
  s.boss.hp = 1;
  s.damageBoss(1);
  assert.equal(s.goalOpen, true);
  assert.equal(s.banner.text, '火圈狮子被击败');
  assert.equal(s.banner.sub, '中央舞台已开启');
  assert.ok(s.shake >= 14);
  assert.ok(s.screenFlash >= 18);
});

test('clearing the stage shows the clear screen then the finale', () => {
  const s = playing();
  s.goalOpen = true;
  s.player.x = s.goalX;
  s.update(input());
  assert.equal(s.state, 'cleared');
  assert.ok(s.clearBonus >= 1000);

  for (let i = 0; i < 100; i++) s.update(input());
  assert.equal(s.state, 'ending');
});

test('enemy density and lion health stay within the calibrated difficulty band', () => {
  const positions = [60, ...STAGE.enemies.map((e) => e.x), STAGE.bossX].sort((a, b) => a - b);
  for (let i = 1; i < positions.length; i++) {
    assert.ok(positions[i] - positions[i - 1] <= 600, '连续安全路段过长，敌人密度失衡');
  }
  const s = new CircusStage();
  assert.ok(s.boss.maxHp >= 45 && s.boss.maxHp <= 60, `Boss 血量 ${s.boss.maxHp} 超出标定范围`);
});

test('every high platform is reachable from a trampoline or a lower platform', () => {
  const normalApex = 111;   // 与第三关同一跳跃参数
  for (const p of STAGE.platforms) {
    const height = FLOOR - p.y;
    if (height <= normalApex - 10) continue;
    const nearbyTramp = STAGE.trampolines.some((t) => t.x + t.w > p.x - 260 && t.x < p.x + p.w + 60);
    const step = STAGE.platforms.some((q) => q !== p && q.y < p.y + 70 && q.y > p.y - 4 &&
      q.x + q.w > p.x - 90 && q.x < p.x + p.w + 90);
    assert.ok(nearbyTramp || step, `平台 x=${p.x} y=${p.y} 高度 ${height}px 且缺少到达手段`);
  }
});
