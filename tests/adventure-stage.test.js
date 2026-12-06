import test from 'node:test';
import assert from 'node:assert/strict';
import { AdventureStage } from '../js/adventure.js';
import { STAGE, FLOOR, FRUITS } from '../js/adventureData.js';
import { ContraStage } from '../js/contra.js';
import { MAPS, validateMaps } from '../js/sprites.js';

const input = (o = {}) => ({
  left: false, right: false, jump: false, jumpPressed: false,
  shoot: false, up: false, down: false, run: false, restartPressed: false, ...o,
});

function playing() {
  const s = new AdventureStage();
  s.state = 'play';
  s.player.invuln = 0;
  return s;
}

test('stage three is a single Adventure Island level sized like the earlier stages', () => {
  assert.equal(STAGE.width, 4200, '单关长度应与前两关同一量级');
  assert.ok(STAGE.platforms.length >= 10);
  assert.ok(STAGE.enemies.length >= 8);
  assert.ok(STAGE.pits.length >= 3);
  assert.equal(STAGE.eggs.length, 5);
  const s = new AdventureStage();
  assert.equal(s.round, undefined, '不应再有多小关结构');
});

test('the wild-Mario sprite set is valid pixel data in the existing 16x14 grid', () => {
  assert.deepEqual(validateMaps(), []);
  for (const key of ['MARIO_WILD_STAND', 'MARIO_WILD_WALK', 'MARIO_WILD_WALK_2', 'MARIO_WILD_JUMP']) {
    assert.equal(MAPS[key][0].length, 16);
    assert.equal(MAPS[key].length, 14);
  }
});

test('vitality drains continuously and fruit restores it', () => {
  const s = playing();
  const before = s.player.vital;
  for (let i = 0; i < 300; i++) s.update(input());
  assert.ok(s.player.vital < before, '体力槽应随时间衰减');

  const fruit = s.fruits.find((f) => f.alive);
  fruit.x = s.player.x;
  fruit.y = s.player.y;
  const low = s.player.vital;
  s.update(input());
  assert.ok(s.player.vital > low, '吃到水果应回复体力');
  assert.ok(s.score >= FRUITS[fruit.kind].points);
});

test('running out of vitality costs a life', () => {
  const s = playing();
  s.player.vital = 0.0005;
  const hp = s.hp;
  s.update(input());
  assert.equal(s.state, 'dying');
  for (let i = 0; i < 90; i++) s.update(input());
  assert.equal(s.hp, hp - 1);
  assert.equal(s.state, 'play');
  assert.ok(s.player.vital > 11.9, '复活后体力回满（原作规则）');
});

test('touching an enemy costs a life and strips the weapon', () => {
  const s = playing();
  s.player.weapon = 'axe';
  s.player.board = false;
  const hp = s.hp;
  const enemy = s.enemies[0];
  enemy.x = s.player.x;
  enemy.y = s.player.y;
  s.update(input());
  assert.equal(s.state, 'dying');
  for (let i = 0; i < 90; i++) s.update(input());
  assert.equal(s.hp, hp - 1);
  assert.equal(s.player.weapon, null, '死亡后失去武器');
});

test('a skateboard absorbs one hit instead of a life', () => {
  const s = playing();
  s.player.board = true;
  s.player.invuln = 0;
  const hp = s.hp;
  const enemy = s.enemies[0];
  enemy.x = s.player.x;
  enemy.y = s.player.y;
  s.update(input());
  assert.equal(s.hp, hp);
  assert.equal(s.player.board, false, '滑板被撞毁');
  assert.equal(s.state, 'play');
});

test('a fairy makes contact harmless and kills the enemy', () => {
  const s = playing();
  s.player.fairy = 300;
  const hp = s.hp;
  const enemy = s.enemies[0];
  enemy.x = s.player.x;
  enemy.y = s.player.y;
  s.update(input());
  assert.equal(s.hp, hp);
  assert.equal(enemy.alive, false);
});

test('frogs stay finite from spawn through their first hop and landing', () => {
  for (const spawn of STAGE.enemies.filter((e) => e.kind === 'frog')) {
    const s = playing();
    const frog = s.enemies.find((e) => e.kind === 'frog' && e.x === spawn.x);
    const framesToHop = Math.ceil(frog.hopCd);
    for (let i = 1; i < framesToHop; i++) {
      s.update(input());
      assert.equal(frog.x, spawn.x, `frog at x=${spawn.x} should wait in place before its first hop`);
      assert.equal(frog.y + frog.h, FLOOR);
    }
    s.update(input());
    assert.ok(frog.x < spawn.x, 'the first hop moves toward the player');
    assert.ok(frog.y + frog.h < FLOOR, 'the first hop leaves the ground');
    for (let i = 0; i < 40 && !frog.onGround; i++) {
      assert.ok([frog.x, frog.y, frog.vx, frog.vy].every(Number.isFinite));
      s.update(input());
    }
    assert.equal(frog.onGround, true);
    assert.equal(frog.y + frog.h, FLOOR);
    assert.equal(frog.vx, 0);
  }
});

test('stone axes are capped at two on screen', () => {
  const s = playing();
  s.player.weapon = 'axe';
  s.throwWeapon();
  s.throwWeapon();
  s.throwWeapon();
  assert.equal(s.weapons.length, 2);
});

test('an egg cracks on the first hit and yields its item on the second', () => {
  const s = playing();
  const egg = s.eggs[0];
  const hitWithAxe = () => s.weapons.push({ kind: 'axe', x: egg.x, y: egg.y, vx: 0, vy: 0, w: 12, h: 12, life: 60, t: 0 });
  hitWithAxe();
  s.updateWeapons();
  assert.equal(egg.cracked, 1);
  assert.equal(egg.alive, true);
  hitWithAxe();
  s.updateWeapons();
  assert.equal(egg.alive, false);
  assert.equal(s.drops.length, 1);
  assert.equal(s.drops[0].kind, egg.content);
});

test('milk refills the whole vitality meter', () => {
  const s = playing();
  s.player.vital = 1;
  s.applyItem('milk');
  assert.equal(s.player.vital, 12);
});

test('every core egg reward is present exactly once', () => {
  assert.deepEqual(
    STAGE.eggs.map((egg) => egg.content).sort(),
    ['axe', 'fairy', 'fire', 'milk', 'skateboard'],
  );
});

test('fireballs fly flatter and farther than stone axes', () => {
  const axeStage = playing();
  axeStage.player.weapon = 'axe';
  axeStage.throwWeapon();
  const fireStage = playing();
  fireStage.player.weapon = 'fire';
  fireStage.throwWeapon();
  for (let i = 0; i < 20; i++) {
    axeStage.updateWeapons();
    fireStage.updateWeapons();
  }
  assert.ok(fireStage.weapons[0].x > axeStage.weapons[0].x);
  assert.ok(fireStage.weapons[0].y < axeStage.weapons[0].y, '火球下坠应小于石斧');
});

test('checkpoints record the respawn position', () => {
  const s = playing();
  const cp = s.checkpoints[0];
  s.player.x = cp.x;
  s.player.y = cp.y;
  s.update(input());
  assert.equal(cp.taken, true);
  assert.equal(s.checkpointX, cp.x);
});

test('death after a checkpoint respawns Mario at that checkpoint', () => {
  const s = playing();
  const cp = s.checkpoints[0];
  s.player.x = cp.x;
  s.player.y = cp.y;
  s.update(input());
  s.player.invuln = 0;
  s.die('enemy');
  for (let i = 0; i < 90; i++) s.update(input());
  assert.equal(s.state, 'play');
  assert.equal(s.player.x, cp.x);
  assert.ok(s.player.vital > 11.9);
  assert.equal(s.banner.text, '重新出发');
  assert.equal(s.player.weapon, null, 'the forward fire and fairy eggs still offer an attack');
});

const attackEggs = (s) => s.eggs.filter((e) => ['axe', 'fire', 'fairy'].includes(e.content));

function takeLastCheckpoint(s) {
  s.player.x = s.checkpoints.at(-1).x;
  s.player.y = FLOOR - s.player.h;
  s.updateCheckpoints();
}

function finishRespawn(s) {
  assert.equal(s.state, 'dying');
  for (let i = 0; i < 81; i++) s.update(input());
  assert.equal(s.state, 'play');
  assert.equal(s.player.x, s.checkpointX);
}

test('a late checkpoint retry after spending axe, fire and fairy can beat the live witch doctor with axes', () => {
  const s = playing();
  takeLastCheckpoint(s);
  // Seed an interrupted boss attempt, with the route already clear of enemies and fruit.
  s.enemies = [];
  s.fruits = [];
  for (const egg of attackEggs(s)) {
    s.breakEgg(egg);
    Object.assign(s.player, { x: egg.x, y: egg.y });
    s.updateDrops();
  }
  assert.equal(s.player.weapon, 'fire');
  assert.ok(s.player.fairy > 0);
  assert.equal(s.drops.length, 0);
  const score = s.score;
  const lives = s.hp;
  s.boss.active = true;
  s.damageBoss(s.boss.hp - 13);
  Object.assign(s.player, { x: s.boss.x, y: FLOOR - s.player.h, fairy: 1 });
  s.update(input()); // Fairy expires on the same frame as boss contact.
  finishRespawn(s);

  assert.equal(s.hp, lives - 1);
  assert.equal(s.player.weapon, 'axe', 'the retry needs a throwable attack');
  assert.equal(s.player.fairy, 0);
  assert.equal(s.score, score);
  assert.equal(s.boss.hp, 13);
  assert.equal(s.goalOpen, false);
  assert.ok(attackEggs(s).every((egg) => !egg.alive));

  // Cross the last pit, jump onto the ledge at x=3300 and shoot from its right side.
  const jumpAt = [s.pits.at(-1).x - 16, 3330];
  for (let i = 0; i < 600 && s.state === 'play'; i++) {
    const x = s.player.x;
    const jumpPressed = s.player.onGround && x >= jumpAt[0];
    if (jumpPressed) jumpAt.shift();
    s.update(input({ right: x < 3400 || s.boss.dead, jump: true, jumpPressed, shoot: x >= 3400 }));
  }
  assert.equal(s.boss.dead, true, 'the recovered axe must deal real boss damage');
  assert.equal(s.state, 'cleared');
  assert.equal(s.score, score + 3000 + s.clearBonus, 'only the boss and flag award points on the retry');
});

test('an attack egg or drop behind the checkpoint does not block the recovery axe', () => {
  for (const opened of [false, true]) {
    const s = playing();
    takeLastCheckpoint(s);
    const axe = attackEggs(s).find((egg) => egg.content === 'axe');
    for (const egg of attackEggs(s)) egg.alive = egg === axe;
    if (opened) s.breakEgg(axe);

    for (let retry = 0; retry < 2; retry++) {
      s.die('enemy');
      finishRespawn(s);
      assert.equal(s.player.weapon, 'axe', opened ? 'left-behind drop' : 'left-behind egg');
      assert.equal(s.score, 0, 'repeated checkpoint recovery does not award item points');
      assert.equal(axe.alive, !opened);
      assert.equal(s.drops.length, opened ? 1 : 0);
    }
  }
});

test('a fire or fairy egg or drop ahead leaves the normal weapon loss intact', () => {
  for (const kind of ['fire', 'fairy']) {
    for (const opened of [false, true]) {
      const s = playing();
      takeLastCheckpoint(s);
      for (const egg of attackEggs(s)) egg.alive = egg.content === kind;
      if (opened) s.breakEgg(s.eggs.find((egg) => egg.content === kind));
      s.player.weapon = 'axe';
      s.die('enemy');
      finishRespawn(s);
      assert.equal(s.player.weapon, null, `${kind} ${opened ? 'drop' : 'egg'} is still ahead`);
    }
  }
});

test('a checkpoint retry after the witch doctor dies does not grant an axe or award the boss again', () => {
  const s = playing();
  takeLastCheckpoint(s);
  for (const egg of attackEggs(s)) egg.alive = false;
  s.damageBoss(s.boss.hp);
  const score = s.score;
  s.player.weapon = 'fire';
  s.die('enemy');
  finishRespawn(s);
  assert.equal(s.player.weapon, null);
  assert.equal(s.boss.dead, true);
  assert.equal(s.goalOpen, true);
  assert.equal(s.score, score);
});

test('death feedback names the cause before the respawn animation', () => {
  for (const [reason, label] of [['water', '落入深水'], ['exhausted', '体力耗尽'], ['enemy', '受到撞击']]) {
    const s = playing();
    s.die(reason);
    assert.equal(s.state, 'dying');
    assert.equal(s.banner.text, label);
    assert.ok(s.screenFlash > 0);
  }
});

test('falling into water is instant death', () => {
  const s = playing();
  s.player.y = 600;
  s.update(input());
  assert.equal(s.state, 'dying');
});

test('the goal is locked until the witch doctor dies', () => {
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

test('clearing the stage shows the clear screen then the ending', () => {
  const s = playing();
  s.goalOpen = true;
  s.player.x = s.goalX;
  s.update(input());
  assert.equal(s.state, 'cleared');
  for (let i = 0; i < 100; i++) s.update(input());
  assert.equal(s.state, 'ending');
});

test('stage two hands over to stage three when Mario walks into the opened gate', () => {  const stage = new ContraStage();
  stage.boss.hp = 1;
  stage.damageBoss(1);
  assert.equal(stage.thirdLevelEntrance.open, true);
  assert.equal(stage.exitReady, false);

  stage.player.x = stage.thirdLevelEntrance.x;
  stage.player.y = stage.thirdLevelEntrance.y + 10;
  stage.update(input());
  assert.equal(stage.exitReady, true);
});

test('a closed gate cannot be entered', () => {
  const stage = new ContraStage();
  stage.state = 'play';
  stage.player.x = stage.thirdLevelEntrance.x;
  stage.player.y = stage.thirdLevelEntrance.y + 10;
  stage.update(input());
  assert.equal(stage.exitReady, false);
});

// ---------------- 手感与难度标定（防止后续调参破坏公平性） ----------------

function measureJump() {
  const s = new AdventureStage({ godMode: true });
  s.state = 'play';
  s.player.x = 60;
  for (let i = 0; i < 60; i++) s.update(input({ right: true }));
  const x0 = s.player.x;
  const y0 = s.player.y;
  let apex = 0;
  for (let i = 0; i < 200; i++) {
    s.update(input({ right: true, jump: true, jumpPressed: i === 0 }));
    apex = Math.max(apex, y0 - s.player.y);
    if (i > 3 && s.player.onGround) break;
  }
  return { width: s.player.x - x0, apex };
}

test('a held jump clears every water gap with a comfortable margin', () => {
  const { width, apex } = measureJump();
  assert.ok(width > 110, `跳跃水平射程 ${width.toFixed(1)}px 过短`);
  assert.ok(apex > 100, `跳跃高度 ${apex.toFixed(1)}px 过低`);
  for (const pit of STAGE.pits) {
    const margin = width - pit.w;
    assert.ok(margin >= 24, `水沟 x=${pit.x} 宽 ${pit.w}px 仅剩 ${margin.toFixed(1)}px 余量，容错过低`);
  }
});

test('every water gap has enough flat runway before it to build up speed', () => {
  for (const pit of STAGE.pits) {
    const blocking = STAGE.platforms.filter((q) => q.x + q.w > pit.x - 110 && q.x < pit.x + pit.w);
    assert.equal(blocking.length, 0, `水沟 x=${pit.x} 前 110px 内有平台，落地即入水`);
  }
});

test('fruit and milk distribution provides enough recovery across the whole route', () => {
  const fruitRecovery = STAGE.fruits.reduce((sum, fruit) => sum + FRUITS[fruit.kind].bars, 0);
  assert.ok(fruitRecovery >= 12, `水果总回复 ${fruitRecovery} 格不足以支撑完整路线`);
  assert.ok(STAGE.eggs.some((egg) => egg.content === 'milk'), '关卡应包含一次回满体力的牛奶');

  const supplies = [60, ...STAGE.fruits.map((fruit) => fruit.x), STAGE.bossX].sort((a, b) => a - b);
  for (let i = 1; i < supplies.length; i++) {
    const gap = supplies[i] - supplies[i - 1];
    assert.ok(gap <= 660, `补给间距 ${gap}px 过长`);
  }
});

test('enemy density and boss health stay within the calibrated difficulty band', () => {
  const enemyPositions = [60, ...STAGE.enemies.map((enemy) => enemy.x), STAGE.bossX].sort((a, b) => a - b);
  for (let i = 1; i < enemyPositions.length; i++) {
    assert.ok(enemyPositions[i] - enemyPositions[i - 1] <= 600, '连续安全路段过长，敌人密度失衡');
  }
  const s = new AdventureStage();
  assert.ok(s.boss.maxHp >= 45 && s.boss.maxHp <= 60, `Boss 血量 ${s.boss.maxHp} 超出标定范围`);
});

test('the witch doctor escalates through three projectile phases', () => {
  const s = playing();
  s.boss.active = true;
  const phaseShots = [];
  for (const ratio of [0.9, 0.5, 0.2]) {
    s.boss.hp = s.boss.maxHp * ratio;
    s.boss.throwCd = 0;
    const before = s.bossBullets.length;
    s.updateBoss();
    phaseShots.push(s.bossBullets.length - before);
  }
  assert.deepEqual(phaseShots, [1, 2, 3]);
  assert.equal(s.boss.phase, 3);
  assert.equal(s.banner.text, 'WITCH DOCTOR · PHASE 3');
  assert.ok(s.screenFlash > 0);
});

test('defeating the witch doctor announces the open goal with a finale cue', () => {
  const s = playing();
  s.boss.active = true;
  s.boss.hp = 1;
  s.damageBoss(1);
  assert.equal(s.goalOpen, true);
  assert.equal(s.banner.text, '巫医被击败');
  assert.equal(s.banner.sub, '终点旗已开启');
  assert.ok(s.shake >= 14);
  assert.ok(s.screenFlash >= 18);
});

test('the vitality meter empties in roughly 40 seconds of play', () => {
  const s = new AdventureStage();
  s.state = 'play';
  s.fruits.forEach((f) => { f.alive = false; });
  s.eggs.forEach((e) => { e.alive = false; });
  s.enemies.forEach((e) => { e.alive = false; });
  let frames = 0;
  while (s.state === 'play' && frames < 4000) {
    s.update(input());
    frames++;
  }
  const seconds = frames / 60;
  assert.ok(seconds > 36 && seconds < 46, `满槽续航 ${seconds.toFixed(1)}s 偏离 40s 标定，饥饿压力会失衡`);
});

test('coyote time lets Mario jump shortly after running off a ledge', () => {
  const s = new AdventureStage();
  s.state = 'play';
  const plat = s.platforms[0];
  s.player.x = plat.x + plat.w - s.player.w - 2;
  s.player.y = plat.y - s.player.h;
  s.player.onGround = true;
  let guard = 0;
  while (s.player.onGround && guard < 40) {
    s.update(input({ right: true }));
    guard++;
  }
  assert.equal(s.player.onGround, false, '应已离开平台');
  assert.ok(s.player.coyote > 0, '离开边缘后应仍有土狼时间');
  s.update(input({ jumpPressed: true, jump: true }));
  assert.ok(s.player.vy < 0, '离开边缘后 6 帧内仍应能起跳');
});

test('jump buffering allows a jump pressed just before landing', () => {
  const s = new AdventureStage();
  s.state = 'play';
  s.player.x = 200;
  s.player.y = FLOOR - s.player.h - 10;
  s.player.vy = 6;
  s.player.onGround = false;
  s.player.coyote = 0;
  s.player.jumpBuffer = 0;

  s.update(input({ jump: true, jumpPressed: true }));
  assert.equal(s.player.onGround, false, '按下跳跃时角色应仍在空中');
  assert.ok(s.player.jumpBuffer > 0, '落地前的跳跃输入应进入缓冲');

  let framesToLand = 0;
  while (!s.player.onGround && framesToLand < 10) {
    s.update(input({ jump: true }));
    framesToLand++;
  }
  assert.equal(s.player.onGround, true, '角色应在缓冲有效期内落地');

  s.update(input({ jump: true }));
  assert.ok(s.player.vy < 0, '落地后的下一帧应自动再次起跳');
  assert.equal(s.player.onGround, false, '消费缓冲后角色应离开地面');
  assert.equal(s.player.jumpBuffer, 0, '自动起跳后应消费跳跃缓冲');
});

