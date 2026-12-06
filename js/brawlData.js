// 第五关（热血物语）关卡数据：一条街区，四个清版战斗区。
// 玩法聚焦 Technos《热血物语》(River City Ransom, 1989) 的核心循环：
// 街头帮派清版、拳脚连击、掉钱、便当/拉面回血、番长 Boss。

export const FLOOR = 382;
export const PLAYER_HP = 100;
export const PLAYER_LIVES = 3;

// 帮派成员：血量 / 速度 / 伤害 / 攻击距离 / 掉落金钱 / 出招前摇
export const ENEMY_STATS = {
  punk: {
    label: 'PUNK', hp: 30, speed: 0.95, dmg: 8, reach: 44,
    w: 20, h: 28, money: 80, windup: 18, cooldown: 62, score: 100,
    colors: { coat: '#7d88ad', trim: '#2b3a6b', pants: '#343a4f', hair: '#241a16', shoe: '#1c1c24' },
  },
  tough: {
    label: 'TOUGH', hp: 52, speed: 0.72, dmg: 13, reach: 46,
    w: 22, h: 30, money: 130, windup: 24, cooldown: 80, score: 150,
    colors: { coat: '#c84a44', trim: '#6b1f24', pants: '#3a2a2e', hair: '#1c1410', shoe: '#17171c' },
  },
  pipe: {
    label: 'PIPE', hp: 40, speed: 0.85, dmg: 10, reach: 58,
    w: 20, h: 28, money: 110, windup: 26, cooldown: 72, score: 130,
    colors: { coat: '#d6a83c', trim: '#6b4a12', pants: '#3a3226', hair: '#241a16', shoe: '#201c14' },
  },
};

export const STAGE = {
  name: '5',
  theme: 'street',
  width: 4200,
  goalX: 4100,
  // 战斗区：玩家踏入 trigger 后镜头锁死，清光该区敌人才能继续前进
  zones: [
    {
      trigger: 620,
      spawns: [
        { kind: 'punk', side: 'right', offset: 600 },
        { kind: 'punk', side: 'right', offset: 690 },
        { kind: 'punk', side: 'left', offset: 40 },
      ],
    },
    {
      trigger: 1600,
      spawns: [
        { kind: 'tough', side: 'right', offset: 620 },
        { kind: 'punk', side: 'right', offset: 710 },
        { kind: 'punk', side: 'left', offset: 40 },
      ],
    },
    {
      trigger: 2550,
      spawns: [
        { kind: 'pipe', side: 'right', offset: 600 },
        { kind: 'tough', side: 'right', offset: 700 },
        { kind: 'punk', side: 'left', offset: 50 },
      ],
    },
    { trigger: 3450, boss: true, spawns: [] },
  ],
  // 拉面摊：站在摊前按 C 花 ¥200 回 55 点体力
  shops: [{ x: 2200, price: 200, heal: 55 }],
  // 可打碎的街边道具：垃圾桶掉钱/便当，自动售货机掉更多钱
  props: [
    { type: 'trash', x: 980 },
    { type: 'trash', x: 1180 },
    { type: 'vending', x: 1850 },
    { type: 'trash', x: 2320 },
    { type: 'trash', x: 3060 },
    { type: 'vending', x: 3260 },
  ],
  checkpoints: [1150, 2450, 3400],
  boss: {
    kind: 'bancho',
    hp: 180,
    w: 36,
    h: 46,
    dmg: 16,
    speed: 1.0,
    offset: 600,
  },
};

export const STAGE_BONUS = 1000;
export const BOSS_SCORE = 3000;
