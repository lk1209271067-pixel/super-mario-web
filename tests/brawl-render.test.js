// 第五关渲染冒烟测试：用伪造的 Canvas 上下文把每个状态都画一遍，
// 在 Node 环境里捕获渲染路径上的运行时错误。
import test from 'node:test';
import assert from 'node:assert/strict';

function fakeContext() {
  const gradient = { addColorStop() {} };
  const target = { canvas: { width: 768, height: 448 }, texts: [] };
  return new Proxy(target, {
    get(t, key) {
      if (typeof key === 'symbol') return undefined;
      if (key in t) return t[key];
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => gradient;
      if (key === 'measureText') return (value) => ({ width: String(value).length * 8 });
      if (key === 'fillText') return (value, x, y) => t.texts.push({ value: String(value), x, y, align: t.textAlign || 'left' });
      return () => {};
    },
    set(t, key, value) {
      t[key] = value;
      return true;
    },
  });
}

globalThis.document = {
  createElement() {
    return { width: 0, height: 0, getContext: () => fakeContext() };
  },
};

const { initSprites } = await import('../js/sprites.js');
const { BrawlStage } = await import('../js/brawl.js');
const { Game } = await import('../js/game.js');
const { STAGE } = await import('../js/brawlData.js');

const input = {
  left: false, right: false, jump: false, jumpPressed: false,
  shoot: false, up: false, down: false, run: false, restartPressed: false,
  postUpdate() {},
};

function build() {
  initSprites();
  return new BrawlStage();
}

test('every brawl state renders without throwing', () => {
  for (const state of ['intro', 'play', 'dying', 'cleared', 'gameover', 'ending']) {
    const stage = build();
    stage.state = state;
    stage.stateT = 40;
    stage.banner = { text: 'TEST', sub: 'SUB', t: 10, life: 60 };
    const ctx = fakeContext();
    assert.doesNotThrow(() => stage.render(ctx), `state=${state} 渲染失败`);
  }
});

test('every brawl state exposes its expected on-screen cue', () => {
  const expected = {
    intro: 'RIVER CITY RANSOM',
    play: 'STAGE 5',
    dying: '生命 -1',
    cleared: 'STAGE CLEAR',
    gameover: 'GAME OVER',
    ending: 'RIVER CITY CLEARED',
  };
  for (const [state, cue] of Object.entries(expected)) {
    const stage = build();
    stage.state = state;
    stage.stateT = 40;
    stage.clearBonus = 1500;
    stage.banner = null;
    const ctx = fakeContext();
    stage.render(ctx);
    assert.ok(ctx.texts.some((entry) => entry.value === cue), `state=${state} 缺少提示 ${cue}`);
  }
});

test('street combat art renders with gangs, boss, waves, drops and props', () => {
  const ctx = fakeContext();
  const stage = build();
  stage.state = 'play';
  stage.zones.forEach((z, i) => { if (i < 3) z.cleared = true; });
  stage.player.x = STAGE.zones[3].trigger;
  stage.update(input);
  assert.ok(stage.boss);
  stage.boss.phase = 3;
  stage.boss.hp = 40;
  stage.boss.state = 'windup';
  stage.boss.dir = -1;
  stage.enemies.push(stage.makeEnemy('punk', stage.boss.x - 60, stage.activeZone));
  stage.enemies.push(stage.makeEnemy('tough', stage.boss.x + 40, stage.activeZone));
  const downed = stage.makeEnemy('pipe', stage.boss.x - 120, stage.activeZone);
  downed.state = 'down';
  downed.t = 10;
  downed.hp = 10;
  stage.enemies.push(downed);
  stage.waves.push({ x: 600, y: 364, w: 28, h: 18, vx: -4, life: 60, dead: false });
  stage.pickups.push({ type: 'money', value: 80, x: 400, y: 350, vx: 0, vy: 0, t: 4, w: 14, h: 14 });
  stage.pickups.push({ type: 'food', heal: 25, x: 440, y: 350, vx: 0, vy: 0, t: 4, w: 16, h: 14 });
  stage.props[0].broken = true;
  stage.checkpoints[0].taken = true;
  stage.goalOpen = true;
  stage.shopNear = true;
  stage.player.attack = { type: 'kick', t: 8, hit: false };
  stage.player.ballCd = 0;
  stage.screenFlash = 6;
  stage.updateParticles();
  assert.doesNotThrow(() => stage.render(ctx));
});

test('HUD keeps every brawl state readable inside the 768px canvas', () => {
  const variants = [
    { name: 'normal', apply() {} },
    { name: 'low hp', apply(stage) { stage.player.hp = 18; } },
    { name: 'shop prompt', apply(stage) { stage.shopNear = true; } },
    { name: 'zone lock', apply(stage) { stage.zones[0].active = true; stage.activeZone = stage.zones[0]; } },
    { name: 'boss phase three', apply(stage) { stage.boss = { x: 4000, y: 300, w: 36, h: 46, hp: 20, maxHp: 180, phase: 3, dead: false, state: 'walk', dir: -1, zone: stage.zones[3] }; } },
  ];

  for (const variant of variants) {
    const stage = build();
    stage.state = 'play';
    stage.banner = null;
    variant.apply(stage);
    const ctx = fakeContext();
    assert.doesNotThrow(() => stage.drawHUD(ctx), variant.name);
    const labels = ctx.texts.map((entry) => entry.value);
    for (const required of ['SCORE 000000', 'STAGE 5', 'HEART', 'HP']) {
      assert.ok(labels.includes(required), `${variant.name}: 缺少 ${required}`);
    }
    for (const entry of ctx.texts) {
      assert.ok(entry.x >= 0 && entry.x <= 768, `${variant.name}: ${entry.value} 横向越界`);
      assert.ok(entry.y >= 0 && entry.y <= 448, `${variant.name}: ${entry.value} 纵向越界`);
    }
  }
});

test('the game shell boots into the street and plays the circus handover', () => {
  initSprites();
  const ctx = fakeContext();
  const game = new Game(ctx, input);

  game.startBrawl({ score: 7654, lives: 2 });
  assert.equal(game.mode, 'brawl');
  assert.equal(game.brawl.score, 7654);
  assert.equal(game.brawl.lives, 2);
  for (let i = 0; i < 5; i++) {
    game.update();
    assert.doesNotThrow(() => game.render());
  }

  game.startBrawlTransition({ score: 7654, lives: 2 });
  assert.equal(game.mode, 'street');
  for (let i = 0; i < 50; i++) {
    game.update();
    assert.doesNotThrow(() => game.render());
  }
  assert.ok(game.brawlTransition.t >= 50);
});
