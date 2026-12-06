// 第四关渲染冒烟测试：用伪造的 Canvas 上下文把每个状态都画一遍，
// 在 Node 环境里捕获渲染路径上的运行时错误（未定义变量、错用 API 等）。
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
const { CircusStage } = await import('../js/circus.js');
const { Game } = await import('../js/game.js');

const input = {
  left: false, right: false, jump: false, jumpPressed: false,
  shoot: false, up: false, down: false, run: false, restartPressed: false,
  postUpdate() {},
};

function build() {
  initSprites();
  return new CircusStage();
}

test('every circus state renders without throwing', () => {
  for (const state of ['intro', 'play', 'dying', 'cleared', 'gameover', 'ending']) {
    const stage = build();
    stage.state = state;
    stage.stateT = 40;
    stage.banner = { text: 'TEST', sub: 'SUB', t: 10, life: 60 };
    const ctx = fakeContext();
    assert.doesNotThrow(() => stage.render(ctx), `state=${state} 渲染失败`);
  }
});

test('every circus state exposes its expected on-screen cue', () => {
  const expected = {
    intro: 'CIRCUS',
    play: 'STAGE 4',
    dying: '生命 -1',
    cleared: 'STAGE CLEAR',
    gameover: 'GAME OVER',
    ending: 'CIRCUS CLEARED',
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

test('circus gameplay art renders with hoops, trampolines, enemies, boss and projectiles', () => {
  const ctx = fakeContext();
  const stage = build();
  stage.state = 'play';
  stage.boss.active = true;
  stage.boss.phase = 3;
  stage.hoops[0].lit = true;
  stage.hoops[1].warn = true;
  stage.hoops[2].lit = false;
  stage.trampolines[0].squash = 8;
  stage.player.ballCd = 6;
  stage.balls.push({ x: 120, y: 200, vx: 6, vy: -2, w: 14, h: 14, life: 60, t: 5, rot: 1, bounces: 0 });
  stage.bossBullets.push({ x: 400, y: 200, vx: -2, vy: -3, w: 12, h: 12, life: 60, kind: 'fire' });
  stage.bossBullets.push({ x: 500, y: 360, vx: -5, vy: 0, w: 18, h: 18, life: 60, kind: 'roller', rot: 2 });
  stage.coinsList.forEach((c) => { c.alive = true; });
  stage.checkpoints[0].taken = true;
  stage.goalOpen = true;
  stage.player.invuln = 0;
  stage.screenFlash = 6;
  assert.doesNotThrow(() => stage.render(ctx));
});

test('HUD keeps every circus state readable inside the 768px canvas', () => {
  const variants = [
    { name: 'normal', apply() {} },
    { name: 'ball cooldown', apply(stage) { stage.player.ballCd = 10; } },
    { name: 'danger hoop', apply(stage) { stage.hoops[0].x = stage.player.x + 40; stage.hoops[0].lit = true; } },
    { name: 'boss phase three', apply(stage) { stage.boss.active = true; stage.boss.phase = 3; stage.boss.hp = 10; } },
    { name: 'cleared', apply(stage) { stage.state = 'cleared'; } },
  ];

  for (const variant of variants) {
    const stage = build();
    stage.state = 'play';
    stage.banner = null;
    variant.apply(stage);
    const ctx = fakeContext();
    assert.doesNotThrow(() => stage.drawHUD(ctx), variant.name);
    const labels = ctx.texts.map((entry) => entry.value);
    for (const required of ['SCORE 000000', 'STAGE 4', 'LIFE', 'COIN', 'HOOPS']) {
      assert.ok(labels.includes(required), `${variant.name}: 缺少 ${required}`);
    }
    for (const entry of ctx.texts) {
      assert.ok(entry.x >= 0 && entry.x <= 768, `${variant.name}: ${entry.value} 横向越界`);
      assert.ok(entry.y >= 0 && entry.y <= 448, `${variant.name}: ${entry.value} 纵向越界`);
    }
  }

  const ready = build();
  const readyCtx = fakeContext();
  ready.drawHUD(readyCtx);
  assert.ok(readyCtx.texts.some((entry) => entry.value === 'BALL READY'));

  const danger = build();
  danger.hoops[0].x = danger.player.x + 40;
  danger.hoops[0].lit = true;
  const dangerCtx = fakeContext();
  danger.drawHUD(dangerCtx);
  assert.ok(dangerCtx.texts.some((entry) => entry.value === 'FIRE'));
});

test('the fourth hoop tells players when to wait and when to walk through', () => {
  const stage = build();
  stage.state = 'play';
  const hoop = stage.hoops[3];
  stage.player.x = hoop.x - hoop.r - 40;

  for (const [lit, warn, status, cue] of [
    [true, false, 'FIRE', '第 4 圈：等火熄灭再走过去'],
    [false, true, 'IGNITE', '第 4 圈：等火熄灭再走过去'],
    [false, false, 'SAFE', '第 4 圈：火已熄灭，快走'],
  ]) {
    Object.assign(hoop, { lit, warn });
    const ctx = fakeContext();
    stage.drawHUD(ctx);
    assert.ok(ctx.texts.some((entry) => entry.value === status));
    assert.ok(ctx.texts.some((entry) => entry.value === cue), `${status}: missing ${cue}`);
  }

  stage.player.x = stage.hoops[0].x;
  const ctx = fakeContext();
  stage.drawHUD(ctx);
  assert.ok(!ctx.texts.some((entry) => entry.value.startsWith('第 4 圈')));
});

test('the flashing protection cue excludes hoop flames and fire pits', () => {
  const stage = build();
  stage.state = 'play';
  const cue = '闪烁防敌人攻击，不防火圈和火坑';
  const protectedCtx = fakeContext();
  stage.drawHUD(protectedCtx);
  assert.ok(protectedCtx.texts.some((entry) => entry.value === cue));

  stage.player.invuln = 0;
  const exposedCtx = fakeContext();
  stage.drawHUD(exposedCtx);
  assert.ok(!exposedCtx.texts.some((entry) => entry.value === cue));
});

test('the game shell boots into the circus and plays the stage-three handover', () => {
  initSprites();
  const ctx = fakeContext();
  const game = new Game(ctx, input);

  game.startCircus({ score: 4321, lives: 2 });
  assert.equal(game.mode, 'circus');
  assert.equal(game.circus.score, 4321);
  assert.equal(game.circus.hp, 2);
  for (let i = 0; i < 5; i++) {
    game.update();
    assert.doesNotThrow(() => game.render());
  }

  game.startCircusTransition({ score: 4321, lives: 2 });
  assert.equal(game.mode, 'bigtop');
  for (let i = 0; i < 50; i++) {
    game.update();
    assert.doesNotThrow(() => game.render());
  }
  assert.ok(game.circusTransition.t >= 50);
});
