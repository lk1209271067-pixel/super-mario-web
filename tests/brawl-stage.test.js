import test from 'node:test';
import assert from 'node:assert/strict';
import { BrawlStage } from '../js/brawl.js';
import { STAGE, FLOOR, ENEMY_STATS, PLAYER_HP, BOSS_SCORE } from '../js/brawlData.js';
import { MAPS, validateMaps } from '../js/sprites.js';

const idle = (o = {}) => ({
  left: false, right: false, jump: false, jumpPressed: false,
  shoot: false, shootPressed: false, up: false, down: false, run: false, restartPressed: false, ...o,
});

function playing() {
  const s = new BrawlStage();
  s.state = 'play';
  s.player.invuln = 0;
  return s;
}

test('stage five is a single River City Ransom street sized like the earlier stages', () => {
  assert.equal(STAGE.width, 4200);
  assert.equal(STAGE.zones.length, 4);
  assert.equal(STAGE.zones.reduce((n, z) => n + z.spawns.length, 0), 9);
  assert.ok(STAGE.zones.some((z) => z.boss), '最后一区必须是 Boss 战');
  assert.equal(STAGE.shops.length, 1);
  assert.ok(STAGE.props.length >= 4);
  assert.equal(STAGE.checkpoints.length, 3, 'Boss 前应有一个检查点');
  assert.equal(STAGE.boss.kind, 'bancho');
  const s = new BrawlStage();
  assert.equal(s.round, undefined);
  assert.equal(s.boss, null, 'Boss 只在最后一区生成');
});

test('the white-gi sprite set is valid pixel data in the existing 16x14 grid', () => {
  assert.deepEqual(validateMaps(), []);
  const keys = ['MARIO_GI_STAND', 'MARIO_GI_WALK', 'MARIO_GI_WALK_2', 'MARIO_GI_JUMP', 'MARIO_GI_PUNCH', 'MARIO_GI_KICK'];
  for (const key of keys) {
    assert.equal(MAPS[key][0].length, 16);
    assert.equal(MAPS[key].length, 14);
  }
  const painting = MAPS.MARIO_GI_STAND.join('');
  for (const color of ['W', 'K', 'R', 'S']) {
    assert.ok(painting.includes(color), `白色格斗服缺少色块 ${color}`);
  }
  // 出拳帧必须真的把手臂伸出去
  assert.ok(MAPS.MARIO_GI_PUNCH[8].endsWith('SS..'));
  // 踢腿帧必须有向前伸出的腿和鞋
  assert.ok(MAPS.MARIO_GI_KICK[12].includes('SSSSKK'));
});

test('punch hits the gang member in front but not the one behind', () => {
  const s = playing();
  s.zones.forEach((z) => { z.cleared = true; });
  const front = s.makeEnemy('punk', 300, null);
  s.enemies = [front];
  s.player.x = 270;
  s.player.facing = 1;
  s.player.attackCd = 0;
  s.startAttack('punch');
  for (let i = 0; i < 8; i++) s.updateAttack();
  assert.equal(front.hp, ENEMY_STATS.punk.hp - 7);

  const behind = s.makeEnemy('punk', 200, null);
  const s2 = playing();
  s2.zones.forEach((z) => { z.cleared = true; });
  s2.enemies = [behind];
  s2.player.x = 300;
  s2.player.facing = 1;
  s2.player.attackCd = 0;
  s2.startAttack('punch');
  for (let i = 0; i < 8; i++) s2.updateAttack();
  assert.equal(behind.hp, ENEMY_STATS.punk.hp, '背后的敌人不应被拳头打到');
});

test('the heavy kick does more damage and knocks the target down', () => {
  const s = playing();
  s.zones.forEach((z) => { z.cleared = true; });
  const e = s.makeEnemy('tough', 320, null);
  s.enemies = [e];
  s.player.x = 280;
  s.player.facing = 1;
  s.player.attackCd = 0;
  s.startAttack('kick');
  for (let i = 0; i < 16; i++) s.updateAttack();
  assert.equal(e.hp, ENEMY_STATS.tough.hp - 15);
  assert.equal(e.state, 'down');
});

test('attacking in the air becomes a jump kick, on the ground it is a punch', () => {
  const air = playing();
  air.zones.forEach((z) => { z.cleared = true; });
  air.player.y = FLOOR - 90;
  air.player.onGround = false;
  air.player.vy = 0;
  air.player.attackCd = 0;
  air.update(idle({ shoot: true }));
  assert.equal(air.player.attack.type, 'jumpkick');

  const ground = playing();
  ground.zones.forEach((z) => { z.cleared = true; });
  ground.player.attackCd = 0;
  ground.update(idle({ shoot: true }));
  assert.equal(ground.player.attack.type, 'punch');
});

test('gang members wind up before striking, and the punch costs HP', () => {
  const s = playing();
  s.zones.forEach((z) => { z.cleared = true; });
  s.player.hp = 100;
  const e = s.makeEnemy('punk', s.player.x + 30, null);
  e.attackCd = 0;
  s.enemies = [e];

  s.updateEnemies();
  assert.equal(e.state, 'windup');
  assert.equal(s.player.hp, 100, '前摇期间不应立刻造成伤害');

  for (let i = 0; i < e.windup + 2; i++) s.updateEnemies();
  assert.ok(s.player.hp < 100, '前摇结束后应命中玩家');
});

test('a gang punch hits a low hop but misses a player far above', () => {
  for (const [rise, damage] of [[12, ENEMY_STATS.punk.dmg], [96, 0]]) {
    const s = playing();
    const e = s.makeEnemy('punk', s.player.x + 30, null);
    Object.assign(e, { state: 'windup', t: e.windup - 1 });
    s.enemies = [e];
    s.player.y -= rise;
    s.player.onGround = false;
    s.update(idle());
    assert.equal(e.state, 'walk', 'the enemy swung');
    assert.equal(s.player.hp, PLAYER_HP - damage, `player ${rise}px above the ground`);
  }
});

test('getting hit costs HP and invulnerability prevents instantly losing a life', () => {
  const s = playing();
  s.player.hp = 100;
  s.hurtPlayer(8, s.player.x + 40);
  assert.equal(s.player.hp, 92);
  assert.ok(s.player.invuln > 0);
  s.hurtPlayer(8, s.player.x + 40);
  assert.equal(s.player.hp, 92, '无敌帧内不应再次受伤');
});

test('losing all HP costs a life and respawns at the last checkpoint with full HP', () => {
  const s = playing();
  s.checkpointX = STAGE.checkpoints[0];
  s.player.x = 700;
  s.update(idle());
  assert.ok(s.activeZone, '进入战斗区后镜头应锁住');
  s.player.hp = 5;
  s.player.invuln = 0;
  s.hurtPlayer(20, s.player.x + 40);
  assert.equal(s.state, 'dying');
  const lives = s.lives;
  for (let i = 0; i < 90; i++) s.update(idle());
  assert.equal(s.state, 'play');
  assert.equal(s.lives, lives - 1);
  assert.equal(s.player.hp, PLAYER_HP);
  assert.equal(Math.round(s.player.x), STAGE.checkpoints[0]);
  // 检查点落在战斗区之后，复活后会从该位置重新开打，敌人以满血重新登场
  assert.ok(s.enemies.every((e) => e.hp === e.maxHp), '复活后重开的敌人应为满血');
});

test('a battle zone locks the camera and unlocks only after the gang is cleared', () => {
  const s = new BrawlStage({ godMode: true });
  s.state = 'play';
  s.player.x = 620;
  s.update(idle());
  assert.ok(s.activeZone);
  const lockX = s.activeZone.lockX;
  for (let i = 0; i < 240; i++) s.update(idle({ right: true }));
  assert.equal(Math.round(s.cameraX), Math.round(lockX), '战斗区内镜头不应滚动');
  assert.ok(s.player.x <= lockX + 768 - 30, '玩家不能越过锁定的战场右边界');

  s.enemies.forEach((e) => { e.alive = false; });
  s.update(idle());
  assert.equal(s.zones[0].cleared, true);
  assert.equal(s.activeZone, null);
  assert.equal(s.banner.text, 'GO →');
});

test('defeated gang members drop money that can be collected', () => {
  const s = playing();
  s.zones.forEach((z) => { z.cleared = true; });
  const e = s.makeEnemy('punk', 300, null);
  e.hp = 1;
  s.enemies = [e];
  s.player.x = 270;
  s.player.facing = 1;
  s.player.attackCd = 0;
  s.startAttack('punch');
  for (let i = 0; i < 8; i++) s.updateAttack();
  assert.equal(e.alive, false);
  assert.equal(s.pickups.length, 1);
  const money = s.money;
  const drop = s.pickups[0];
  drop.x = s.player.x;
  drop.y = s.player.y;
  drop.t = 20;
  s.update(idle());
  assert.ok(s.money > money);
  assert.equal(s.pickups.length, 0);
});

function atRamenShop(hp, money) {
  const s = playing();
  s.zones.forEach((z) => { z.cleared = true; });
  s.money = money;
  s.player.hp = hp;
  s.player.x = s.shop.x - s.player.w / 2;
  return s;
}

const pressC = idle({ shoot: true, shootPressed: true });
const holdC = idle({ shoot: true });

test('one C press buys one ¥200 ramen without starting an attack; holding C still attacks', () => {
  const s = atRamenShop(20, 600);
  s.update(pressC);
  assert.equal(s.money, 400);
  assert.equal(s.player.hp, 75);
  assert.equal(s.player.attack, null);
  assert.equal(s.banner.text, '好吃！');
  assert.equal(s.banner.sub, 'HP +55');
  for (let i = 0; i < 4; i++) s.update(holdC);
  assert.equal(s.money, 400);
  assert.equal(s.player.hp, 75);
  assert.equal(s.player.attack?.type, 'punch');
});

test('releasing and pressing C again buys a second ramen even during an ordinary swing', () => {
  const s = atRamenShop(20, 600);
  s.update(pressC);
  s.update(holdC);
  const swing = s.player.attack;
  s.update(idle());
  s.update(pressC);
  assert.equal(s.money, 200);
  assert.equal(s.player.hp, PLAYER_HP);
  assert.ok(swing);
  assert.equal(s.player.attack, swing, 'the purchase does not start a new swing');
});

test('ramen reports the HP actually restored when capped', () => {
  const s = atRamenShop(PLAYER_HP - 12, 300);
  s.update(pressC);
  assert.equal(s.money, 100);
  assert.equal(s.player.hp, PLAYER_HP);
  assert.equal(s.banner?.sub, 'HP +12');
});

test('the ramen shop does not charge at full HP', () => {
  const s = atRamenShop(PLAYER_HP, 300);
  s.update(pressC);
  assert.equal(s.money, 300);
  assert.equal(s.player.hp, PLAYER_HP);
});

test('the ramen shop refuses when broke', () => {
  const s = atRamenShop(40, 10);
  s.update(pressC);
  assert.equal(s.money, 10);
  assert.equal(s.player.hp, 40);
  assert.equal(s.banner?.text, '钱不够');
});

test('street props break into money and food when punched', () => {
  const s = playing();
  s.zones.forEach((z) => { z.cleared = true; });
  const prop = s.props.find((p) => p.type === 'trash');
  s.player.x = prop.x - 30;
  s.player.facing = 1;
  s.player.attackCd = 0;
  for (let i = 0; i < 5; i++) s.update(idle({ shoot: true }));
  assert.equal(prop.broken, true);
  assert.ok(s.pickups.some((p) => p.type === 'money'));
});

test('checkpoints record the respawn position', () => {
  const s = playing();
  s.zones.forEach((z) => { z.cleared = true; });
  const cp = s.checkpoints[0];
  s.player.x = cp.x;
  s.player.y = FLOOR - s.player.h;
  s.update(idle());
  assert.equal(cp.taken, true);
  assert.equal(s.checkpointX, cp.x);
});

test('the boss spawns with the last zone and escalates through three phases', () => {
  const s = playing();
  s.zones.forEach((z, i) => { if (i < 3) z.cleared = true; });
  s.player.x = STAGE.zones[3].trigger;
  s.update(idle());
  assert.ok(s.boss, '进入最后一区应生成番长');
  assert.equal(s.boss.phase, 1);

  s.boss.hp = s.boss.maxHp * 0.5;
  s.update(idle());
  assert.equal(s.boss.phase, 2);
  assert.equal(s.banner.text, 'BANCHO · PHASE 2');

  s.boss.hp = s.boss.maxHp * 0.2;
  s.boss.shockCd = 0;
  s.update(idle());
  assert.equal(s.boss.phase, 3);
  assert.equal(s.banner.text, 'BANCHO · PHASE 3');
  assert.ok(s.enemies.length >= 2, '第三阶段应召唤手下');
});

test('the boss ground wave is dodged by jumping', () => {
  const grounded = playing();
  grounded.zones.forEach((z) => { z.cleared = true; });
  grounded.waves.push({ x: grounded.player.x, y: FLOOR - 18, w: 28, h: 18, vx: 0, life: 100, dead: false });
  grounded.player.invuln = 0;
  grounded.updateWaves();
  assert.ok(grounded.player.hp < PLAYER_HP);

  const airborne = playing();
  airborne.zones.forEach((z) => { z.cleared = true; });
  airborne.waves.push({ x: airborne.player.x, y: FLOOR - 18, w: 28, h: 18, vx: 0, life: 100, dead: false });
  airborne.player.y = FLOOR - 90;
  airborne.player.invuln = 0;
  airborne.updateWaves();
  assert.equal(airborne.player.hp, PLAYER_HP, '跳起后应躲过贴地冲击波');
});

function finalArena() {
  const s = playing();
  const z = s.zones.at(-1);
  for (const earlier of s.zones.slice(0, -1)) earlier.cleared = true;
  s.player.x = s.checkpoints.at(-1).x;
  s.update(idle());
  s.player.x = z.trigger;
  s.update(idle());
  assert.equal(s.activeZone, z);
  return { s, z };
}

test('the ordinary Boss swing hits a low hop but misses a player far above', () => {
  for (const [rise, damage] of [[12, STAGE.boss.dmg], [96, 0]]) {
    const { s } = finalArena();
    Object.assign(s.boss, { state: 'windup', t2: 25 });
    s.player.x = s.boss.x - 35;
    s.player.y -= rise;
    s.player.onGround = false;
    s.update(idle());
    assert.equal(s.boss.state, 'walk', 'the Boss swung');
    assert.equal(s.player.hp, PLAYER_HP - damage, `player ${rise}px above the ground`);
  }
});

function callBossMinions(s) {
  s.damageBoss(s.boss.hp - Math.floor(s.boss.maxHp / 4));
  s.update(idle());
  assert.equal(s.enemies.filter((e) => e.alive).length, 2);
}

const bossDrops = (s) => s.pickups.filter((it) => it.type === 'money' && it.value === 600);

function loseLife(s) {
  s.player.invuln = 0;
  s.hurtPlayer(PLAYER_HP, s.player.x + 40);
  assert.equal(s.state, 'dying');
  for (let i = 0; i < 81; i++) s.update(idle());
  assert.equal(s.state, 'play');
  assert.equal(s.player.x, s.checkpoints.at(-1).x);
}

test('defeating the bancho does not open or announce the gate while minions remain', () => {
  const { s, z } = finalArena();
  callBossMinions(s);
  s.damageBoss(s.boss.hp);
  assert.ok(s.shake >= 12, 'the knock-out still gives immediate visual feedback');
  s.update(idle());
  assert.equal(s.boss.dead, true);
  assert.equal(s.activeZone, z);
  assert.equal(z.cleared, false);
  assert.equal(s.goalOpen, false);
  assert.doesNotMatch(s.banner?.sub ?? '', /大门开启/);
});

test('a pre-clear KO retries the final fight and only the clear earns the Boss reward', () => {
  const { s, z } = finalArena();
  callBossMinions(s);
  s.damageBoss(s.boss.hp);
  s.update(idle());
  assert.equal(s.score, 0);
  assert.equal(bossDrops(s).length, 0);

  loseLife(s);
  assert.equal(s.activeZone, null);
  assert.equal(s.boss, null);
  assert.equal(s.goalOpen, false);
  s.player.x = z.trigger;
  s.update(idle());
  assert.equal(s.activeZone, z);
  assert.equal(s.boss.hp, STAGE.boss.hp);
  callBossMinions(s);
  for (const e of s.enemies) s.damageEnemy(e, { dmg: e.hp });
  s.update(idle());
  assert.equal(s.activeZone, z, 'the living Boss still locks the arena without minions');
  assert.equal(s.goalOpen, false);

  const before = s.score;
  s.damageBoss(s.boss.hp);
  s.update(idle());
  assert.equal(s.activeZone, null);
  assert.equal(z.cleared, true);
  assert.equal(s.goalOpen, true);
  assert.equal(s.banner?.sub, '冷峰学园大门开启');
  assert.equal(s.score - before, BOSS_SCORE + 300);
  assert.equal(bossDrops(s).length, 1);
});

test('respawning after the final clear preserves the arena and its single payout and exit', () => {
  const { s, z } = finalArena();
  callBossMinions(s);
  const minions = [...s.enemies];
  s.damageBoss(s.boss.hp);
  for (const e of minions) s.damageEnemy(e, { dmg: e.hp });
  s.update(idle());
  const score = s.score;
  const [drop] = bossDrops(s);
  assert.equal(z.cleared, true);
  assert.ok(drop);
  assert.equal(score, BOSS_SCORE + 300 + minions.reduce((sum, e) => sum + e.score, 0));

  loseLife(s);
  s.player.x = z.trigger;
  s.update(idle());
  assert.equal(z.cleared, true);
  assert.equal(s.activeZone, null);
  assert.equal(s.boss.dead, true);
  assert.equal(s.goalOpen, true);
  assert.equal(s.score, score);
  assert.deepEqual(bossDrops(s), [drop]);

  Object.assign(drop, { x: s.player.x, y: s.player.y + 4, t: 20, vx: 0, vy: 0 });
  s.updatePickups();
  assert.equal(s.money, 600);
  assert.equal(bossDrops(s).length, 0);
  s.player.x = s.goalX;
  s.update(idle());
  assert.equal(s.state, 'cleared');
  assert.ok(s.clearBonus >= 1000);
  for (let i = 0; i < 100; i++) s.update(idle());
  assert.equal(s.state, 'ending');
});

test('health, damage and boss health stay in the calibrated band', () => {
  const maxHit = Math.max(...Object.values(ENEMY_STATS).map((e) => e.dmg));
  assert.ok(PLAYER_HP / maxHit >= 6, `一次重击 ${maxHit} 点，生命值容错过低`);
  assert.ok(STAGE.boss.hp >= 150 && STAGE.boss.hp <= 220, `番长血量 ${STAGE.boss.hp} 超出标定范围`);
  const total = STAGE.zones.reduce((n, z) => n + z.spawns.length, 0);
  assert.ok(total >= 8, '帮派数量不足以形成清版压力');
});

test('every gang spawn keeps a safe distance from the player entry point', () => {
  for (const z of STAGE.zones) {
    for (const s of z.spawns) {
      assert.ok(s.offset >= 36, `${s.kind} 在 x 偏移 ${s.offset} 处出现，可能直接压到玩家`);
    }
  }
});
