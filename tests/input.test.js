import test from 'node:test';
import assert from 'node:assert/strict';
import { Input, INPUT_KEYMAP } from '../js/input.js';

test('C is the shooting key', () => {
  assert.equal(INPUT_KEYMAP.KeyC, 'shoot');
  assert.notEqual(INPUT_KEYMAP.KeyJ, 'shoot');
  assert.notEqual(INPUT_KEYMAP.KeyK, 'shoot');
});

test('movement, jump, crouch, and run controls keep their documented bindings', () => {
  assert.equal(INPUT_KEYMAP.KeyA, 'left');
  assert.equal(INPUT_KEYMAP.KeyD, 'right');
  assert.equal(INPUT_KEYMAP.KeyW, 'jump');
  assert.equal(INPUT_KEYMAP.Space, 'jump');
  assert.equal(INPUT_KEYMAP.KeyS, 'down');
  assert.equal(INPUT_KEYMAP.ShiftLeft, 'run');
  assert.equal(INPUT_KEYMAP.ShiftRight, 'run');
});

function keyboard(t) {
  const window = new EventTarget();
  const document = Object.assign(new EventTarget(), { hidden: false });
  const oldListener = Object.getOwnPropertyDescriptor(globalThis, 'addEventListener');
  const oldDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  globalThis.addEventListener = window.addEventListener.bind(window);
  globalThis.document = document;
  t.after(() => {
    for (const [key, descriptor] of [['addEventListener', oldListener], ['document', oldDocument]]) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });

  function dispatch(type, code, repeat = false) {
    const event = Object.assign(new Event(type, { cancelable: true }), { code, repeat });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }

  return {
    input: new Input(), window, document,
    down: (code, repeat) => dispatch('keydown', code, repeat),
    up: (code) => dispatch('keyup', code),
  };
}

test('releasing one physical alias keeps the action held by the other', (t) => {
  const { input, down, up } = keyboard(t);
  for (const [action, first, second] of [
    ['left', 'ArrowLeft', 'KeyA'], ['right', 'KeyD', 'ArrowRight'],
    ['jump', 'KeyW', 'Space'], ['up', 'ArrowUp', 'KeyW'],
    ['down', 'ArrowDown', 'KeyS'], ['run', 'ShiftLeft', 'ShiftRight'],
  ]) {
    assert.equal(down(first), true, `${first} should prevent browser defaults`);
    down(second);
    assert.equal(up(first), true, `${first} keyup should prevent browser defaults`);
    assert.equal(input[action], true, `${action} should still be held by ${second}`);
    up(second);
    assert.equal(input[action], false, `${action} should be released by the last keyup`);
  }
});

test('I aims upward independently without changing the legacy jump and aim keys', (t) => {
  const { input, down, up } = keyboard(t);
  assert.equal(down('KeyI'), true);
  assert.equal(input.up, true);
  assert.equal(input.jump, false);
  assert.equal(input.jumpPressed, false);

  down('ArrowUp');
  assert.equal(input.jump, true);
  assert.equal(input.jumpPressed, true);
  up('ArrowUp');
  assert.equal(input.jump, false);
  assert.equal(input.up, true, 'I still holds aim after releasing the arrow');
  up('KeyI');
  assert.equal(input.up, false);

  input.postUpdate();
  down('KeyW');
  assert.equal(input.up, true);
  down('Space');
  up('KeyW');
  assert.equal(input.up, false, 'Space jumps but does not aim');
  assert.equal(input.jump, true);
});

test('each new physical jump key produces an edge even while another jump key is held', (t) => {
  const { input, down, up } = keyboard(t);
  down('KeyW');
  assert.equal(input.jumpPressed, true);
  input.postUpdate();
  down('KeyW', true);
  down('KeyW');
  assert.equal(input.jumpPressed, false, 'held keys do not generate another press');
  down('Space');
  assert.equal(input.jumpPressed, true, 'Space is a new physical press');
  up('Space');
  up('KeyW');
  assert.equal(input.jump, false);
  assert.equal(input.jumpPressed, true, 'an edge survives a quick tap within one frame');
  input.postUpdate();
  assert.equal(input.jumpPressed, false);
});

test('C exposes a one-frame physical shooting edge separately from held shooting', (t) => {
  const { input, down, up } = keyboard(t);
  assert.equal(input.shootPressed, false);
  down('KeyC');
  assert.equal(input.shoot, true);
  assert.equal(input.shootPressed, true);
  input.postUpdate();
  assert.equal(input.shoot, true);
  assert.equal(input.shootPressed, false);
  down('KeyC', true);
  down('KeyC');
  assert.equal(input.shootPressed, false);
  up('KeyC');
  assert.equal(input.shoot, false);
  down('KeyC');
  up('KeyC');
  assert.equal(input.shootPressed, true, 'a quick tap is still a press');
  assert.equal(input.shoot, false);
});

test('R only sets restartPressed for a new physical press', (t) => {
  const { input, down, up } = keyboard(t);
  down('KeyR');
  assert.equal(input.restartPressed, true);
  input.postUpdate();
  down('KeyR', true);
  down('KeyR');
  assert.equal(input.restartPressed, false);
  up('KeyR');
  down('KeyR');
  assert.equal(input.restartPressed, true);
});

const heldKeys = ['KeyA', 'KeyD', 'ArrowRight', 'KeyW', 'KeyI', 'KeyS', 'ShiftRight', 'KeyC', 'KeyR'];
const inputFlags = ['left', 'right', 'jump', 'up', 'down', 'run', 'shoot',
  'jumpPressed', 'shootPressed', 'restartPressed'];

test('blur discards held keys and unconsumed edges even without keyup', (t) => {
  const { input, window, down, up } = keyboard(t);
  for (const code of heldKeys) down(code);
  for (const flag of inputFlags) assert.equal(input[flag], true, flag);

  window.dispatchEvent(new Event('blur'));
  for (const flag of inputFlags) assert.equal(input[flag], false, flag);

  for (const code of heldKeys) down(code, true); // Repeats from keys still physically down.
  for (const flag of inputFlags) assert.equal(input[flag], false, flag);
  up('ArrowRight'); // A delayed keyup from before blur.
  down('KeyD');
  down('KeyC');
  assert.equal(input.right, true);
  assert.equal(input.shootPressed, true);
});

test('visibility loss clears input even without a window blur', (t) => {
  const { input, document, down } = keyboard(t);
  for (const code of heldKeys) down(code);
  document.dispatchEvent(new Event('visibilitychange'));
  for (const flag of inputFlags) assert.equal(input[flag], true, `still visible: ${flag}`);

  document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  for (const flag of inputFlags) assert.equal(input[flag], false, `hidden: ${flag}`);
  down('KeyR');
  assert.equal(input.restartPressed, false, 'background input should not queue a restart');

  document.hidden = false;
  document.dispatchEvent(new Event('visibilitychange'));
  down('KeyR');
  assert.equal(input.restartPressed, true);
});
