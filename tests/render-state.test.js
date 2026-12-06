import test from 'node:test';
import assert from 'node:assert/strict';
import { Goomba } from '../js/enemies.js';
import { Game } from '../js/game.js';
import { SPRITES } from '../js/sprites.js';

function makeInput() {
  return {
    left: false, right: false, jump: false, jumpPressed: false,
    shoot: false, up: false, down: false, run: false, restartPressed: false,
    postUpdate() { this.jumpPressed = false; this.restartPressed = false; },
  };
}

function makeContext() {
  let depth = 0;
  return {
    save() { depth++; },
    restore() { depth--; },
    translate() {},
    rotate() {},
    drawImage() {},
    scale() {},
    get depth() { return depth; },
  };
}

SPRITES.goombaA = { width: 32, height: 30 };
SPRITES.goombaB = { width: 32, height: 30 };
SPRITES.goombaSquash = { width: 32, height: 16 };

test('Goomba normal rendering preserves the canvas state stack', () => {
  const ctx = makeContext();
  const goomba = new Goomba(1, 1);

  goomba.render(ctx, 0);

  assert.equal(ctx.depth, 0, 'normal rendering must balance save() and restore()');
});

test('Goomba flipped rendering preserves the canvas state stack', () => {
  const ctx = makeContext();
  const goomba = new Goomba(1, 1);
  goomba.state = 'flip';

  goomba.render(ctx, 0);

  assert.equal(ctx.depth, 0, 'flipped rendering must balance save() and restore()');
});

test('question blocks, mushroom blocks, and big-Mario bricks resolve to their expected states', () => {
  const game = new Game({}, makeInput());
  game.handleHeadHit(16, 9, '?');
  assert.equal(game.level.get(16, 9), 'U');
  assert.equal(game.coins, 1);

  game.handleHeadHit(23, 9, 'M');
  assert.equal(game.level.get(23, 9), 'U');
  assert.ok(game.items.length >= 2, '问号砖和蘑菇砖应生成对应道具或特效');

  game.player.big = true;
  game.handleHeadHit(20, 9, 'B');
  assert.equal(game.level.get(20, 9), '.');
  assert.equal(game.particles.length, 4, '大马里奥顶砖应生成四块碎屑');
});

test('death respawns with one fewer life and game over restarts the whole run', () => {
  const input = makeInput();
  const game = new Game({}, input);
  const startLives = game.lives;
  game.killPlayer();
  for (let i = 0; i < 141; i++) game.update();
  assert.equal(game.state, 'play');
  assert.equal(game.lives, startLives - 1);
  assert.equal(game.player.dead, false);

  game.lives = 0;
  game.killPlayer();
  for (let i = 0; i < 141; i++) game.update();
  assert.equal(game.state, 'gameover');

  input.restartPressed = true;
  game.update();
  assert.equal(game.state, 'play');
  assert.equal(game.lives, startLives);
  assert.equal(game.mode, 'mario');
});

test('reaching the flag completes stage one and starts the stage-two transition', () => {
  const game = new Game({}, makeInput());
  game.player.x = game.level.flagTX * 32;
  game.reachFlag(game.player);
  assert.equal(game.state, 'clear');
  assert.equal(game.player.clearSliding, true);

  for (let i = 0; i < 40 && game.state === 'clear'; i++) game.update();
  assert.equal(game.state, 'clearWait');
  const scoreAfterFlag = game.score;
  assert.ok(scoreAfterFlag > 0, '剩余时间应折算为分数');

  for (let i = 0; i < 46; i++) game.update();
  assert.equal(game.mode, 'transition');
  assert.ok(game.transition);
});
