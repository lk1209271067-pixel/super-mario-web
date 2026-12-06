import test from 'node:test';
import assert from 'node:assert/strict';
import { ContraStage } from '../js/contra.js';
import { SPRITES } from '../js/sprites.js';

function input(overrides = {}) {
  return { left:false, right:false, jump:false, jumpPressed:false, shoot:false, up:false, down:false, run:false, ...overrides };
}

test('Contra stage includes a classic jungle route, mixed enemies, pickups, and final boss', () => {
  const stage = new ContraStage();
  assert.ok(stage.worldWidth >= 5000);
  assert.ok(stage.platforms.length >= 12);
  assert.ok(stage.enemies.some((e) => e.kind === 'runner'));
  assert.ok(stage.enemies.some((e) => e.kind === 'turret'));
  assert.ok(stage.enemies.some((e) => e.kind === 'sniper'));
  assert.ok(stage.pickups.some((p) => p.weapon === 'spread'));
  assert.equal(stage.boss.kind, 'green-cap-commando');
  assert.ok(stage.boss.hp >= 40);
});

test('stage two continues with the same Mario carrying a pistol and first-stage progress', () => {
  const stage = new ContraStage({ score: 2400, lives: 2, big: true, continuous: true });
  assert.equal(stage.player.identity, 'mario');
  assert.equal(stage.player.weapon, 'pistol');
  assert.equal(stage.score, 2400);
  assert.equal(stage.player.hp, 2);
  assert.equal(stage.state, 'arrival');
  assert.equal(stage.player.y, 92, 'Mario should enter stage two at the same on-screen height as the flight handoff');
});

test('player can fire, jump, aim, and collect a spread weapon', () => {
  const stage = new ContraStage();
  stage.state = 'play';
  stage.player.onGround = true;
  stage.update(input({ shoot:true, up:true, jumpPressed:true }));
  assert.ok(stage.player.vy < 0);
  assert.ok(stage.bullets.length > 0);
  assert.ok(stage.bullets[0].vy < 0);

  const pickup = stage.pickups.find((p) => p.weapon === 'spread');
  stage.player.x = pickup.x;
  stage.player.y = pickup.y;
  stage.update(input());
  assert.equal(stage.player.weapon, 'spread');
});

test('defeating the boss opens the third-level entrance placeholder', () => {
  const stage = new ContraStage();
  stage.boss.active = true;
  stage.boss.hp = 1;
  stage.damageBoss(1);
  assert.equal(stage.boss.dead, true);
  assert.equal(stage.thirdLevelEntrance.open, true);
  assert.equal(stage.state, 'mission-complete');
});

test('holding Shift produces a clearly faster running speed', () => {
  const walking = new ContraStage(); walking.state = 'play';
  const running = new ContraStage(); running.state = 'play';
  for (let i = 0; i < 30; i++) {
    walking.update(input({ right:true }));
    running.update(input({ right:true, run:true }));
  }
  assert.ok(running.player.vx >= walking.player.vx * 1.35);
});

test('Mario can crouch and fire low while standing on the ground', () => {
  const stage = new ContraStage(); stage.state = 'play'; stage.player.onGround = true;
  stage.update(input({ down:true, shoot:true }));
  assert.equal(stage.player.crouching, true);
  assert.ok(stage.bullets[0].y > stage.player.y + 20);
});

test('the raised machine-gun platform is reachable without requiring Shift', () => {
  const stage = new ContraStage();
  const takeoff = stage.platforms.find((p) => p.x === 1770);
  const landing = stage.platforms.find((p) => p.x === 2020 && p.y === 220);
  const horizontalGap = landing.x - (takeoff.x + takeoff.w);
  assert.ok(horizontalGap <= 125, `platform gap ${horizontalGap}px exceeds the normal-jump reach`);
});

test('Mario can double jump but cannot jump a third time before landing', () => {
  const stage = new ContraStage(); stage.state = 'play'; stage.player.onGround = true;
  stage.update(input({ jumpPressed:true }));
  const first = stage.player.vy;
  stage.update(input());
  stage.update(input({ jumpPressed:true }));
  const second = stage.player.vy;
  stage.update(input({ jumpPressed:true }));
  assert.ok(first < 0 && second < 0);
  assert.equal(stage.player.jumpsUsed, 2);
});

test('shooting a hidden wall cache reveals its weapon reward', () => {
  const stage = new ContraStage();
  const cache = stage.caches[0];
  cache.hp = 1;
  stage.damageCache(cache, 1);
  assert.equal(cache.broken, true);
  assert.ok(stage.pickups.some((p) => p.fromCache === cache.id && p.alive));
});

test('stage has flying capsules, water cover, explosive bridge, and reinforcements', () => {
  const stage = new ContraStage();
  assert.ok(stage.capsules.length >= 2);
  assert.ok(stage.waterZones.length >= 1);
  assert.ok(stage.bridge && stage.bridge.segments.length >= 5);
  assert.ok(stage.spawners.length >= 3);
});

test('the boss arena does not strand Mario at the old world boundary', () => {
  const stage = new ContraStage();
  assert.ok(stage.worldWidth >= 6200);
  assert.ok(stage.thirdLevelEntrance.x < stage.worldWidth - stage.thirdLevelEntrance.w);
  assert.ok(stage.worldWidth - (stage.boss.x + stage.boss.w) >= 450);
});

test('laser pierces targets while flame has a visibly curved trajectory', () => {
  const laser = new ContraStage(); laser.state='play'; laser.player.weapon='laser';
  laser.update(input({shoot:true,right:true}));
  assert.ok(laser.bullets[0].pierce >= 3);
  assert.ok(laser.bullets[0].w >= 18);

  const flame = new ContraStage(); flame.state='play'; flame.player.weapon='flame';
  flame.update(input({shoot:true,right:true}));
  assert.equal(flame.bullets[0].kind, 'flame');
  assert.notEqual(flame.bullets[0].wave, 0);
});

test('final boss is the green-cap muscle commando with multiple phases', () => {
  const stage = new ContraStage();
  assert.equal(stage.boss.kind, 'green-cap-commando');
  assert.ok(stage.boss.maxHp >= 60);
  assert.ok(stage.boss.phases >= 3);
});

test('Mario can keep moving toward stage three after defeating the boss', () => {
  const stage = new ContraStage();
  stage.boss.hp = 1;
  stage.damageBoss(1);
  const startX = stage.player.x;
  for (let i = 0; i < 20; i++) stage.update(input({ right:true }));
  assert.ok(stage.player.x > startX, 'post-boss state must not freeze movement input');
});

test('all five weapons are available and keep distinct firing profiles', () => {
  const stage = new ContraStage();
  const available = new Set([
    'pistol',
    ...stage.pickups.map((p) => p.weapon),
    ...stage.caches.map((c) => c.weapon),
    ...stage.capsules.map((c) => c.weapon),
  ]);
  assert.deepEqual([...available].sort(), ['flame', 'laser', 'pistol', 'rapid', 'spread']);

  const profile = (weapon) => {
    const sample = new ContraStage();
    sample.player.weapon = weapon;
    sample.player.onGround = true;
    sample.shoot(input({ right: true }));
    return {
      count: sample.bullets.length,
      cooldown: sample.player.fireCd,
      speed: Math.hypot(sample.bullets[0].vx, sample.bullets[0].vy),
      width: sample.bullets[0].w,
      pierce: sample.bullets[0].pierce,
      kind: sample.bullets[0].kind,
    };
  };

  const pistol = profile('pistol');
  const rapid = profile('rapid');
  const spread = profile('spread');
  const laser = profile('laser');
  const flame = profile('flame');
  assert.equal(pistol.count, 1);
  assert.ok(rapid.cooldown < pistol.cooldown && rapid.speed > pistol.speed);
  assert.equal(spread.count, 3);
  assert.ok(laser.pierce >= 3 && laser.width > pistol.width);
  assert.equal(flame.kind, 'flame');
  assert.ok(flame.cooldown > laser.cooldown);
});

test('airborne downward aim fires below Mario', () => {
  const stage = new ContraStage();
  stage.player.onGround = false;
  stage.shoot(input({ down: true }));
  assert.ok(stage.bullets[0].vy > 0);
});

test('vertical aim stays vertical without a direction, with or without a previous facing', () => {
  const stage = new ContraStage();
  stage.player.facing = -1;
  stage.shoot(input({ up: true }));
  assert.ok(Math.abs(stage.bullets[0].vx) < 1e-9);
  assert.ok(stage.bullets[0].vy < 0);
});

test('a head-high bullet misses the crouch pose but hits a standing player', () => {
  for (const down of [true, false]) {
    const s = new ContraStage(); s.state = 'play';
    s.enemyBullets.push({ x: s.player.x + 8, y: s.player.y + 3, w: 7, h: 7, vx: 0, vy: 0, life: 20 });
    s.update(input({ down }));
    assert.equal(s.player.hp, down ? 5 : 4);
  }
});

test('ordinary damage in midair does not relocate the player to the ground', () => {
  const s = new ContraStage(); s.state = 'play';
  Object.assign(s.player, { y: 140, vy: -2, onGround: false });
  s.hurt(false);
  assert.equal(s.player.hp, 4);
  assert.equal(s.player.y, 140);
});

test('a round enemy bullet grazing only the empty corner of its box does no damage', () => {
  const s = new ContraStage(); s.state = 'play';
  const p = s.player;
  const bullet = { x: p.x - 6.75, y: p.y + 12 - 6.75, w: 7, h: 7, vx: 0, vy: 0, life: 20 };
  s.enemyBullets.push(bullet);
  s.update(input({ down: true }));
  assert.equal(p.hp, 5);
  bullet.x += 2;
  bullet.y += 2;
  s.update(input({ down: true }));
  assert.equal(p.hp, 4);
});

test('enemy projectiles render centered in the same box used for collisions', () => {
  const s = new ContraStage();
  s.enemyBullets.push({ x: 20, y: 30, w: 9, h: 9 });
  const arcs = [];
  s.drawProjectiles({ beginPath() {}, arc(...a) { arcs.push(a); }, fill() {} });
  assert.deepEqual(arcs[0].slice(0, 3), [24.5, 34.5, 4.5]);
});

test('grounded small and big poses occupy the full height of the matching hurtbox', () => {
  const ctx = { save() {}, restore() {}, translate() {}, scale() {}, fillRect() {}, drawImage() {} };
  const s = new ContraStage();
  for (const [big, height] of [[false, 28], [true, 44]]) {
    const key = big ? 'marioBigStand' : 'marioSmallStand';
    const previous = SPRITES[key];
    const img = SPRITES[key] = { width: 32, height };
    try {
      for (const crouching of [false, true]) {
        Object.assign(s.player, { big, crouching });
        let baseline, scaleY, top;
        ctx.translate = (_x, y) => { if (baseline === undefined) baseline = y; };
        ctx.scale = (_x, y) => { if (scaleY === undefined) scaleY = y; };
        ctx.drawImage = (drawn, _x, y) => { assert.equal(drawn, img); top = baseline + scaleY * y; };
        s.drawPlayer(ctx);
        const box = s.playerHurtbox();
        assert.ok(Math.abs(top - box.y) < 0.01);
        assert.equal(baseline, box.y + box.h);
      }
    } finally {
      if (previous === undefined) delete SPRITES[key];
      else SPRITES[key] = previous;
    }
  }
});

test('boss contact above a crouched player only hurts the standing pose', () => {
  for (const crouching of [true, false]) {
    const s = new ContraStage();
    Object.assign(s.player, { x: s.boss.x, crouching });
    // At the highest point of the second phase, the feet end near y=346.
    Object.assign(s.boss, { active: true, hp: 36, t: 134 });
    s.updateBoss();
    assert.equal(s.player.hp, crouching ? 5 : 4);
  }
});

test('zero HP uses one spare life, but a failed last attempt can be retried with entry resources', () => {
  const s = new ContraStage({ score: 4000, lives: 1, continuous: true });
  s.state = 'play'; s.score += 100;
  s.hurt(false);
  assert.equal(s.state, 'retry');
  assert.equal(s.spareLives, 0);
  for (let i = 0; i < 60; i++) s.update(input());
  assert.equal(s.state, 'play');
  assert.equal(s.player.hp, 1);
  assert.equal(s.score, 4000);
  s.hurt(false);
  assert.equal(s.state, 'gameover');
  assert.equal(s.player.hp, 0);
  s.update(input({ restartPressed: true }));
  assert.equal(s.player.hp, 1);
  assert.equal(s.spareLives, 1);
});

test('losing the final HP on the frame of the exit cannot carry a dead player onward', () => {
  const s = new ContraStage({ lives: 0 });
  s.state = 'mission-complete';
  s.boss.dead = true;
  s.thirdLevelEntrance.open = true;
  s.player.x = s.thirdLevelEntrance.x;
  s.player.hp = 1;
  s.enemyBullets.push({ x: s.player.x + 8, y: s.player.y + 15, w: 7, h: 7, vx: 0, vy: 0, life: 20 });
  s.update(input());
  assert.equal(s.state, 'gameover');
  assert.equal(s.exitReady, false);
});

test('submerging in water protects Mario from enemy projectiles', () => {
  const stage = new ContraStage();
  stage.state = 'play';
  stage.enemies.forEach((enemy) => { enemy.alive = false; });
  stage.boss.dead = true;
  const water = stage.waterZones[0];
  stage.player.x = water.x + 40;
  stage.player.y = water.y - stage.player.h + 2;
  stage.player.onGround = true;
  stage.enemyBullets.push({
    x: stage.player.x + 5, y: stage.player.y + 5,
    w: 7, h: 7, vx: 0, vy: 0, life: 20,
  });
  const hp = stage.player.hp;
  stage.update(input({ down: true }));
  assert.equal(stage.player.submerged, true);
  assert.equal(stage.player.hp, hp);
});

test('approaching scripted zones starts reinforcements and the exploding bridge', () => {
  const stage = new ContraStage();
  const initialEnemies = stage.enemies.length;
  stage.player.x = stage.spawners[0].x - 300;
  stage.updateStageMechanics();
  assert.equal(stage.spawners[0].done, true);
  assert.ok(stage.enemies.length > initialEnemies);

  stage.player.x = stage.bridge.triggerX - 300;
  for (let i = 0; i < 17; i++) stage.updateStageMechanics();
  assert.equal(stage.bridge.started, true);
  assert.equal(stage.bridge.segments[0].broken, true);
});
