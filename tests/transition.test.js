import test from 'node:test';
import assert from 'node:assert/strict';
import { Transition } from '../js/transition.js';
import { Game, parseDebugOptions } from '../js/game.js';

function makeInput(overrides = {}) {
  return {
    left:false, right:false, jump:false, jumpPressed:false, shoot:false,
    up:false, down:false, run:false, restartPressed:false,
    postUpdate() { this.jumpPressed = false; this.restartPressed = false; },
    ...overrides,
  };
}

const input = makeInput();

test('flight transition continuously moves the camera upward before handing off', () => {
  const t = new Transition({ score: 500, lives: 3, big: false });
  const startCameraY = t.cameraY;
  for (let i = 0; i < 80; i++) t.update(input);
  assert.ok(t.cameraY < startCameraY - 100);
  assert.equal(t.done, false);
});

test('Mario draws his pistol during the flight before stage two begins', () => {
  const t = new Transition({ score: 500, lives: 3, big: false });
  for (let i = 0; i < 60; i++) t.update(input);
  assert.equal(t.hasPistol, true);
  while (!t.done) t.update(input);
  assert.equal(t.handoff.playerScreenY, 92);
  assert.equal(t.handoff.score, 500);
});

test('all three stages preserve run state through both handovers without reinitializing', () => {
  const controls = makeInput({ jumpPressed: true });
  const game = new Game({}, controls);
  game.score = 4321;
  game.lives = 2;
  game.player.big = true;
  game.godMode = true;

  game.state = 'clearWait';
  game.stateT = 45;
  game.update();
  assert.equal(game.mode, 'transition');
  assert.deepEqual(
    { score: game.transition.carry.score, lives: game.transition.carry.lives, big: game.transition.carry.big, godMode: game.transition.carry.godMode },
    { score: 4321, lives: 2, big: true, godMode: true },
  );

  game.transition.t = 131;
  game.update();
  assert.equal(game.mode, 'contra');
  assert.equal(game.contra.score, 4321);
  assert.equal(game.contra.player.hp, 2);
  assert.equal(game.contra.player.big, true);
  assert.equal(game.contra.godMode, true);
  assert.equal(controls.jumpPressed, false, '转场后不应遗留跳跃按下沿');

  game.contra.score = 7654;
  game.contra.player.hp = 1;
  game.contra.player.weapon = 'laser';
  game.contra.exitReady = true;
  game.update();
  assert.equal(game.mode, 'island');
  assert.deepEqual(
    { score: game.islandTransition.carry.score, lives: game.islandTransition.carry.lives, weapon: game.islandTransition.carry.weapon, godMode: game.islandTransition.carry.godMode },
    { score: 7654, lives: 2, weapon: 'laser', godMode: true },
  );

  game.islandTransition.t = 95;
  game.update();
  assert.equal(game.mode, 'adventure');
  assert.equal(game.adventure.score, 7654);
  assert.equal(game.adventure.hp, 2);
  assert.equal(game.adventure.godMode, true);
  assert.equal(game.adventure.player.weapon, null, '第二关枪械应在冒险岛入口按关卡规则卸下');
  const adventure = game.adventure;
  game.update();
  assert.equal(game.adventure, adventure, '第三关进入后不应重复初始化');
});

test('stage and god-mode query parameters keep their documented debug behavior', () => {
  assert.deepEqual(parseDebugOptions('?stage=2', 'localhost'), { stage: '2', godMode: false });
  assert.deepEqual(parseDebugOptions('?stage=3&god=1', 'localhost'), { stage: '3', godMode: true });
  assert.deepEqual(parseDebugOptions('?stage=4', 'localhost'), { stage: '4', godMode: false });
  assert.deepEqual(parseDebugOptions('?stage=5&god=1', 'localhost'), { stage: '5', godMode: true });
  assert.deepEqual(parseDebugOptions('?stage=9&god=0', 'localhost'), { stage: '1', godMode: false });
});

test('the public game entry ignores stage shortcuts and invincibility flags', () => {
  for (const host of ['lk1209271067-pixel.github.io', 'example.com', 'localhost.example.com']) {
    assert.deepEqual(parseDebugOptions('?stage=5&god=1', host), { stage: '1', godMode: false });
  }
  assert.deepEqual(parseDebugOptions('?stage=5&god=1', '127.0.0.1'), { stage: '5', godMode: true });
});

test('the island ending hands over to the circus with score and lives intact', () => {
  const controls = makeInput();
  const game = new Game({}, controls);
  game.startAdventure({ score: 5000, lives: 2 });
  game.adventure.state = 'ending';
  game.adventure.stateT = 0;

  for (let i = 0; i < 400 && game.mode === 'adventure'; i++) game.update();
  assert.equal(game.mode, 'bigtop');
  assert.deepEqual(
    { score: game.circusTransition.carry.score, lives: game.circusTransition.carry.lives },
    { score: 5000, lives: 2 },
  );

  for (let i = 0; i < 120 && game.mode === 'bigtop'; i++) game.update();
  assert.equal(game.mode, 'circus');
  assert.equal(game.circus.score, 5000);
  assert.equal(game.circus.hp, 2);
  assert.equal(game.circus.godMode, false);

  const circus = game.circus;
  game.update();
  assert.equal(game.circus, circus, '第四关进入后不应重复初始化');
});

test('pressing jump during the island curtain call skips the wait', () => {
  const controls = makeInput();
  const game = new Game({}, controls);
  game.startAdventure({ score: 100, lives: 1 });
  game.adventure.state = 'ending';
  game.adventure.stateT = 200;

  controls.jumpPressed = true;
  game.update();
  assert.equal(game.mode, 'bigtop');
});

test('the circus finale hands over to the street with score and lives intact', () => {
  const controls = makeInput();
  const game = new Game({}, controls);
  game.startCircus({ score: 6400, lives: 3 });
  game.circus.state = 'ending';
  game.circus.stateT = 0;

  for (let i = 0; i < 400 && game.mode === 'circus'; i++) game.update();
  assert.equal(game.mode, 'street');
  assert.deepEqual(
    { score: game.brawlTransition.carry.score, lives: game.brawlTransition.carry.lives },
    { score: 6400, lives: 3 },
  );

  for (let i = 0; i < 120 && game.mode === 'street'; i++) game.update();
  assert.equal(game.mode, 'brawl');
  assert.equal(game.brawl.score, 6400);
  assert.equal(game.brawl.lives, 3);
  assert.equal(game.brawl.godMode, false);

  const brawl = game.brawl;
  game.update();
  assert.equal(game.brawl, brawl, '第五关进入后不应重复初始化');
});

test('pressing jump during the circus curtain call skips the wait', () => {
  const controls = makeInput();
  const game = new Game({}, controls);
  game.startCircus({ score: 100, lives: 1 });
  game.circus.state = 'ending';
  game.circus.stateT = 200;

  controls.jumpPressed = true;
  game.update();
  assert.equal(game.mode, 'street');
});

for (const spare of [0, 1, 3]) {
  test(`campaign carries ${spare} spare lives through all four handoffs`, () => {
    const game = new Game(null, makeInput());
    game.lives = spare;
    game.state = 'clearWait';
    game.stateT = 45;
    const until = (mode) => {
      for (let f = 0; f < 600 && game.mode !== mode; f++) game.update();
      assert.equal(game.mode, mode);
    };
    until('contra');
    assert.equal(game.contra.player.hp, Math.max(1, spare));
    assert.equal(game.contra.spareLives, spare);
    game.contra.exitReady = true;
    until('adventure');
    assert.equal(game.adventure.hp, spare);
    Object.assign(game.adventure, { state: 'ending', stateT: 361 });
    until('circus');
    assert.equal(game.circus.hp, spare);
    Object.assign(game.circus, { state: 'ending', stateT: 361 });
    until('brawl');
    assert.equal(game.brawl.lives, spare);
    assert.ok(game.brawl.player.hp > 0);
  });
}

test('the flight and arrival render the same player center across neighboring frames', () => {
  const game = new Game(null, makeInput());
  game.state = 'clearWait';
  game.stateT = 45;
  game.update();
  while (game.transition.t < 131) game.update();
  const t = game.transition;
  const translates = [];
  const ctx = new Proxy({ translate(x, y) { translates.push([x, y]); }, createLinearGradient() { return { addColorStop() {} }; } }, {
    get(obj, key) { return obj[key] ?? (() => {}); },
  });
  t.render(ctx, () => {});
  const centerBefore = [translates[0][0], translates[0][1] + (translates[1]?.[1] ?? 0)];
  game.update();
  assert.equal(game.mode, 'contra');
  const { x, y, w, h } = game.contra.player;
  assert.ok(Math.abs(x + w / 2 - game.contra.cameraX - centerBefore[0]) < 2);
  assert.ok(Math.abs(y + h / 2 - centerBefore[1]) < 2);
});
