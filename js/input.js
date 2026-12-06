// 键盘输入模块：方向、跳跃（含按下沿检测）、加速、重开
export const INPUT_KEYMAP = {
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'jump', KeyW: 'jump', Space: 'jump',
  KeyI: 'up',
  KeyC: 'shoot',
  ArrowDown: 'down', KeyS: 'down',
  ShiftLeft: 'run', ShiftRight: 'run',
};

export class Input {
  constructor() {
    this.left = false;
    this.right = false;
    this.jump = false;
    this.run = false;
    this.shoot = false;
    this.up = false;
    this.down = false;
    this.jumpPressed = false;   // 本帧刚按下跳跃（边沿）
    this.shootPressed = false;
    this.restartPressed = false;

    const keymap = INPUT_KEYMAP;
    const actions = new Set(Object.values(keymap));
    const held = new Set();
    const document = globalThis.document;

    // 同一动作可以由多个键维持；松开一个键不影响其余按键。
    const syncHeld = () => {
      for (const action of actions) this[action] = false;
      for (const code of held) {
        if (code !== 'KeyR') this[keymap[code]] = true;
      }
      this.up ||= held.has('ArrowUp') || held.has('KeyW');
    };

    addEventListener('keydown', (e) => {
      const { code } = e;
      const action = Object.hasOwn(keymap, code) ? keymap[code] : null;
      if (action) e.preventDefault();
      else if (code !== 'KeyR') return;
      if (document?.hidden || e.repeat || held.has(code)) return;

      held.add(code);
      if (action === 'jump') this.jumpPressed = true;
      if (action === 'shoot') this.shootPressed = true;
      if (code === 'KeyR') this.restartPressed = true;
      syncHeld();
    });

    addEventListener('keyup', (e) => {
      if (Object.hasOwn(keymap, e.code)) e.preventDefault();
      if (held.delete(e.code)) syncHeld();
    });

    // 失焦时可能收不到 keyup，丢弃旧按键和未消费的边沿。
    const clear = () => {
      held.clear();
      syncHeld();
      this.postUpdate();
    };
    addEventListener('blur', clear);
    document?.addEventListener?.('visibilitychange', () => {
      if (document.hidden) clear();
    });
  }

  // 每帧末尾调用，清除边沿状态
  postUpdate() {
    this.jumpPressed = false;
    this.shootPressed = false;
    this.restartPressed = false;
  }
}
