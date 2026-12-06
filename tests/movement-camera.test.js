import test from 'node:test';
import assert from 'node:assert/strict';
import { Camera } from '../js/camera.js';
import { GRAVITY, JUMP_SPEED, TILE, VIEW_W } from '../js/config.js';
import { buildLevel1 } from '../js/level.js';
import { Player } from '../js/player.js';

const input = (overrides = {}) => ({
  left: false, right: false, jump: false, jumpPressed: false, run: false,
  ...overrides,
});

const game = {
  handleHeadHit() {},
  collectCoin() {},
  reachFlag() {},
};

function settledPlayer() {
  const level = buildLevel1();
  const player = new Player({ x: 3 * TILE, y: 10 * TILE });
  for (let i = 0; i < 20; i++) player.update(input(), level, game);
  assert.equal(player.onGround, true);
  return { level, player };
}

function simulatedJumpRise() {
  let y = 0;
  let vy = -JUMP_SPEED;
  while (vy < 0) {
    vy += GRAVITY;
    y += vy;
  }
  return -y;
}

test('normal jump clears a four-tile pipe with a safety margin', () => {
  assert.ok(
    simulatedJumpRise() >= 4 * TILE + 4,
    `jump rise ${simulatedJumpRise().toFixed(1)}px must clear a ${4 * TILE}px pipe`,
  );
});

test('camera follows the player back to the left', () => {
  const camera = new Camera();
  camera.x = 500;
  const player = { x: 500 + VIEW_W * 0.2, w: 20 };

  camera.update(player, 212 * TILE);

  assert.ok(camera.x < 500, `camera should move left, got ${camera.x}`);
});

test('running accelerates Mario beyond walking speed', () => {
  const walking = settledPlayer();
  const running = settledPlayer();
  for (let i = 0; i < 30; i++) {
    walking.player.update(input({ right: true }), walking.level, game);
    running.player.update(input({ right: true, run: true }), running.level, game);
  }
  assert.ok(running.player.vx > walking.player.vx, 'Shift 加速应产生更高水平速度');
  assert.ok(running.player.x > walking.player.x, '加速跑应在相同帧数内移动更远');
});

function jumpApex(heldFrames) {
  const { level, player } = settledPlayer();
  const floorY = player.y;
  let apex = floorY;
  for (let frame = 0; frame < 90; frame++) {
    const held = frame < heldFrames;
    player.update(input({ jump: held, jumpPressed: frame === 0 }), level, game);
    apex = Math.min(apex, player.y);
    if (frame > 3 && player.onGround) break;
  }
  return floorY - apex;
}

test('holding jump reaches higher than releasing it early', () => {
  const shortRise = jumpApex(2);
  const heldRise = jumpApex(40);
  assert.ok(heldRise > shortRise + 24, `长按跳跃高度 ${heldRise.toFixed(1)} 应明显高于短按 ${shortRise.toFixed(1)}`);
});

test('coyote time accepts a jump shortly after leaving the ground', () => {
  const { level, player } = settledPlayer();
  player.onGround = false;
  player.coyote = 3;
  player.update(input({ jump: true, jumpPressed: true }), level, game);
  assert.ok(player.vy < 0, '离地宽限期内应能起跳');
  assert.equal(player.jumpBuf, 0, '起跳后应消费跳跃缓冲');
});

test('jump buffering consumes a pre-landing press on the next grounded frame', () => {
  const level = buildLevel1();
  const player = new Player({ x: 4 * TILE, y: 12 * TILE - 27 - 10 });
  player.vy = 6;
  player.onGround = false;
  player.coyote = 0;

  player.update(input({ jump: true, jumpPressed: true }), level, game);
  assert.equal(player.onGround, false, '按下跳跃时应仍在空中');
  assert.ok(player.jumpBuf > 0, '落地前输入应进入缓冲');

  let frames = 0;
  while (!player.onGround && frames++ < 10) player.update(input({ jump: true }), level, game);
  assert.equal(player.onGround, true, '角色应在缓冲有效期内落地');
  player.update(input({ jump: true }), level, game);
  assert.ok(player.vy < 0, '落地后的下一帧应自动起跳');
  assert.equal(player.onGround, false);
  assert.equal(player.jumpBuf, 0);
});

test('tile collision keeps Mario inside both horizontal level boundaries', () => {
  const level = buildLevel1();
  const left = new Player({ x: 1, y: 12 * TILE - 27 });
  left.onGround = true;
  left.vx = -4;
  left.update(input({ left: true, run: true }), level, game);
  assert.ok(left.x >= 0, `左边界发生穿透：x=${left.x}`);

  const right = new Player({ x: level.pixelWidth - 21, y: 12 * TILE - 27 });
  right.onGround = true;
  right.vx = 4;
  right.update(input({ right: true, run: true }), level, game);
  assert.ok(right.x + right.w <= level.pixelWidth, `右边界发生穿透：right=${right.x + right.w}`);
});
