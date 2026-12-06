import { VIEW_W, VIEW_H, CONTRA_ENTRY } from './config.js';
import { SPRITES, drawSprite } from './sprites.js';

// 第一、二关之间的同一世界纵向镜头过渡。
export class Transition {
  constructor(carry) {
    this.carry = carry;
    this.t = 0;
    this.cameraY = 0;
    this.marioScreenY = 255;
    this.hasPistol = false;
    this.done = false;
    this.handoff = null;
  }

  update() {
    if (this.done) return;
    this.t++;
    // 先起跳抬升，再让镜头追上并持续向天空推进。
    if (this.t < 38) this.marioScreenY -= 4.3;
    else this.marioScreenY += (CONTRA_ENTRY.y + CONTRA_ENTRY.h / 2 - this.marioScreenY) * .08;
    if (this.t > 18) this.cameraY -= Math.min(5.4, 1.5 + (this.t - 18) * .06);
    if (this.t === 48) this.hasPistol = true;
    if (this.t >= 132) {
      this.done = true;
      this.handoff = { ...this.carry, continuous:true, playerScreenY:CONTRA_ENTRY.y };
    }
  }

  render(ctx, drawMario) {
    const progress = Math.min(1, Math.max(0, (-this.cameraY - 80) / 420));
    const sky = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    sky.addColorStop(0, progress < .55 ? '#398cf2' : '#071a35');
    sky.addColorStop(1, progress < .55 ? '#7ec7ff' : '#164b62');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    // 第一关山地随镜头向下离场。
    const groundY = 365 - this.cameraY;
    ctx.fillStyle = '#3cb034';
    ctx.beginPath(); ctx.moveTo(0, groundY); ctx.lineTo(150, groundY - 110); ctx.lineTo(310, groundY); ctx.fill();
    ctx.fillStyle = '#c06018'; ctx.fillRect(0, groundY, VIEW_W, VIEW_H - groundY + 20);

    // 上层逐渐出现第二关丛林剪影，形成一个连续空间。
    const jungleY = -310 - this.cameraY;
    ctx.fillStyle = '#173f3b';
    for (let i = -1; i < 7; i++) {
      const x = i * 150;
      ctx.beginPath(); ctx.moveTo(x, jungleY + 290); ctx.lineTo(x + 75, jungleY + 90 + (i % 2) * 45); ctx.lineTo(x + 165, jungleY + 290); ctx.fill();
    }
    ctx.fillStyle = '#4f7b32'; ctx.fillRect(0, jungleY + 350, VIEW_W, 12);
    ctx.fillStyle = '#172b1d'; ctx.fillRect(0, jungleY + 362, VIEW_W, 100);

    ctx.save();
    const approach = Math.min(1, Math.max(0, (this.t - 88) / 43));
    const eased = approach * approach * (3 - 2 * approach);
    const screenX = VIEW_W * .5 + (CONTRA_ENTRY.x + CONTRA_ENTRY.w / 2 - VIEW_W * .5) * eased;
    ctx.translate(screenX, this.marioScreenY);
    const bob = Math.sin(this.t * .35) * 3 * (1 - eased);
    ctx.translate(0, bob);
    ctx.rotate(Math.sin(this.t * .22) * .04 * (1 - eased));
    drawMario(ctx, this.hasPistol);
    ctx.restore();

    if (this.t > 40 && this.t < 92) {
      ctx.globalAlpha = Math.min(1, (this.t - 40) / 16) * Math.min(1, (92 - this.t) / 14);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 18px monospace'; ctx.textAlign = 'center';
      ctx.fillText(this.hasPistol ? '武器装配完成' : '飞向下一战区', VIEW_W / 2, 55);
      ctx.textAlign = 'left'; ctx.globalAlpha = 1;
    }
  }
}

// 第二关 → 第三关：走进基地大门后的白闪过渡，落到热带岛屿。
export class IslandTransition {
  constructor(carry) {
    this.carry = carry;
    this.t = 0;
    this.done = false;
    this.handoff = null;
  }

  update() {
    if (this.done) return;
    this.t++;
    if (this.t >= 96) {
      this.done = true;
      this.handoff = { ...this.carry, continuous: false };
    }
  }

  render(ctx) {
    const t = this.t;
    ctx.fillStyle = '#02070a';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    // 白闪：进门瞬间整屏过曝，随后退去露出岛屿
    const flash = t < 10 ? t / 10 : Math.max(0, 1 - (t - 10) / 26);
    const skyProgress = Math.min(1, Math.max(0, (t - 20) / 46));
    const g = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    g.addColorStop(0, '#67c8f5');
    g.addColorStop(1, '#f5e4a8');
    ctx.globalAlpha = skyProgress;
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.globalAlpha = 1;

    // 岛屿剪影自下而上出现
    if (t > 26) {
      const rise = Math.min(1, (t - 26) / 30);
      const baseY = VIEW_H - 70 + (1 - rise) * 120;
      ctx.fillStyle = '#2f7fb8';
      ctx.fillRect(0, baseY + 44, VIEW_W, 26);
      ctx.fillStyle = '#d9b877';
      ctx.beginPath();
      ctx.moveTo(0, baseY + 70);
      ctx.quadraticCurveTo(VIEW_W * 0.5, baseY + 20, VIEW_W, baseY + 70);
      ctx.lineTo(VIEW_W, VIEW_H);
      ctx.lineTo(0, VIEW_H);
      ctx.fill();
      ctx.fillStyle = '#2b6b3c';
      for (let i = 0; i < 4; i++) {
        const x = 90 + i * 190;
        ctx.fillRect(x, baseY - 26, 7, 96);
        for (let k = 0; k < 3; k++) {
          ctx.beginPath();
          ctx.ellipse(x + 4, baseY - 26, 34 - k * 7, 10, (k - 1) * 0.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    if (t > 44) {
      const a = Math.min(1, (t - 44) / 14) * Math.min(1, (96 - t) / 14);
      ctx.globalAlpha = Math.max(0, a);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#0e2a3d';
      ctx.font = 'bold 30px monospace';
      ctx.fillText('STAGE 3', VIEW_W / 2, VIEW_H / 2 - 16);
      ctx.fillStyle = '#8a4b12';
      ctx.font = 'bold 18px monospace';
      ctx.fillText('ADVENTURE ISLAND', VIEW_W / 2, VIEW_H / 2 + 16);
      ctx.textAlign = 'left';
      ctx.globalAlpha = 1;
    }

    if (flash > 0) {
      ctx.globalAlpha = flash;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      ctx.globalAlpha = 1;
    }
  }
}

// 第三关 → 第四关：岛屿落幕，马戏团帐篷在夜色中升起，马里奥换上小丑装。
export class CircusTransition {
  constructor(carry) {
    this.carry = carry;
    this.t = 0;
    this.done = false;
    this.handoff = null;
  }

  update() {
    if (this.done) return;
    this.t++;
    if (this.t >= 108) {
      this.done = true;
      this.handoff = { ...this.carry, continuous: false };
    }
  }

  render(ctx) {
    const t = this.t;
    // 黄昏收场：天空由暖色转入帐篷夜色
    const g = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    g.addColorStop(0, '#1c1030');
    g.addColorStop(0.55, '#3a1630');
    g.addColorStop(1, '#5c1d24');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    // 远处的海岛剪影缓缓落下
    const sink = Math.min(1, t / 50) * 60;
    ctx.fillStyle = '#123a46';
    ctx.fillRect(0, VIEW_H - 96 + sink, VIEW_W, 96);
    ctx.fillStyle = '#0d2a33';
    for (let i = 0; i < 4; i++) {
      const x = 70 + i * 200;
      ctx.fillRect(x, VIEW_H - 128 + sink, 7, 34);
      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        ctx.ellipse(x + 4, VIEW_H - 128 + sink, 28 - k * 6, 8, (k - 1) * 0.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 马戏团帐篷自下而上升起
    const rise = Math.min(1, Math.max(0, (t - 14) / 34));
    const baseY = 360 + (1 - rise) * 180;
    const apexY = baseY - 152;
    ctx.fillStyle = '#2b1030';
    ctx.beginPath();
    ctx.moveTo(VIEW_W / 2 - 240, baseY + 30);
    ctx.lineTo(VIEW_W / 2, apexY);
    ctx.lineTo(VIEW_W / 2 + 240, baseY + 30);
    ctx.fill();
    // 红白条纹顶棚
    for (let i = 0; i < 9; i++) {
      const x = VIEW_W / 2 - 240 + i * 54;
      ctx.fillStyle = i % 2 ? '#c42f3c' : '#efe6d6';
      ctx.beginPath();
      ctx.moveTo(VIEW_W / 2, apexY);
      ctx.lineTo(x, baseY + 30);
      ctx.lineTo(x + 54, baseY + 30);
      ctx.fill();
    }
    // 门帘
    ctx.fillStyle = '#1a0a1e';
    ctx.fillRect(VIEW_W / 2 - 46, baseY - 6, 92, 44);
    // 顶端旗帜
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(VIEW_W / 2 - 1, apexY - 40, 3, 42);
    ctx.beginPath();
    ctx.moveTo(VIEW_W / 2 + 2, apexY - 40);
    ctx.lineTo(VIEW_W / 2 + 34, apexY - 30);
    ctx.lineTo(VIEW_W / 2 + 2, apexY - 20);
    ctx.fill();

    // 场地与马戏圈
    ctx.fillStyle = '#c9924f';
    ctx.fillRect(0, baseY + 30, VIEW_W, VIEW_H - baseY - 30);
    ctx.fillStyle = '#a06a34';
    ctx.fillRect(0, baseY + 30, VIEW_W, 5);
    ctx.strokeStyle = '#e8e2d8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(VIEW_W / 2, baseY + 58, 150, 16, 0, 0, Math.PI * 2);
    ctx.stroke();

    // 帐篷前的马戏圈
    ctx.strokeStyle = 'rgba(232,226,216,.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(VIEW_W / 2, baseY + 82, 176, 22, 0, 0, Math.PI * 2);
    ctx.stroke();

    // 追光与彩带
    if (t > 30) {
      const sweep = Math.sin(t * 0.06) * 40;
      for (let k = -1; k <= 1; k++) {
        const x0 = VIEW_W / 2 + k * 150 + sweep;
        const cone = ctx.createLinearGradient(x0, 0, x0, baseY + 60);
        cone.addColorStop(0, 'rgba(255,236,170,.16)');
        cone.addColorStop(1, 'rgba(255,236,170,0)');
        ctx.fillStyle = cone;
        ctx.beginPath();
        ctx.moveTo(x0 - 40, 0);
        ctx.lineTo(x0 + 40, 0);
        ctx.lineTo(x0 + 12, baseY + 60);
        ctx.lineTo(x0 - 12, baseY + 60);
        ctx.fill();
      }
      for (let i = 0; i < 18; i++) {
        const x = ((i * 61 + t * 2.4) % 768);
        const y = ((i * 37 + t * 3.1) % 340) + 20;
        ctx.fillStyle = i % 3 === 0 ? '#ffd166' : i % 3 === 1 ? '#ff7ac8' : '#7df5ff';
        ctx.fillRect(x, y, 4, 6);
      }
    }

    // 换装：白闪散去后出现小丑马里奥
    if (t > 40) {
      const sparkle = 1 - Math.min(1, (t - 40) / 26);
      if (sparkle > 0) {
        ctx.fillStyle = `rgba(255,255,255,${sparkle * 0.7})`;
        ctx.beginPath();
        ctx.arc(VIEW_W / 2, baseY + 22, 34 + (1 - sparkle) * 26, 0, Math.PI * 2);
        ctx.fill();
      }
      const img = SPRITES.marioClownStand;
      if (img) {
        ctx.save();
        ctx.translate(VIEW_W / 2, baseY + 18);
        ctx.translate(0, Math.sin(t * 0.2) * 2);
        drawSprite(ctx, img, -img.width / 2, -img.height / 2, false);
        ctx.restore();
      }
    }

    if (t > 58) {
      const a = Math.min(1, (t - 58) / 12) * Math.min(1, (108 - t) / 14);
      ctx.globalAlpha = Math.max(0, a);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd83d';
      ctx.font = 'bold 30px monospace';
      ctx.fillText('STAGE 4', VIEW_W / 2, 120);
      ctx.fillStyle = '#ffb3e0';
      ctx.font = 'bold 18px monospace';
      ctx.fillText('CIRCUS', VIEW_W / 2, 152);
      ctx.textAlign = 'left';
      ctx.globalAlpha = 1;
    }

    // 收尾白闪
    const flash = t < 8 ? t / 8 : t > 96 ? (t - 96) / 12 : 0;
    if (flash > 0) {
      ctx.globalAlpha = Math.min(1, flash);
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      ctx.globalAlpha = 1;
    }
  }
}

// 第四关 → 第五关：马戏散场，夜色街区亮起，马里奥换上白色格斗服。
export class BrawlTransition {
  constructor(carry) {
    this.carry = carry;
    this.t = 0;
    this.done = false;
    this.handoff = null;
  }

  update() {
    if (this.done) return;
    this.t++;
    if (this.t >= 108) {
      this.done = true;
      this.handoff = { ...this.carry, continuous: false };
    }
  }

  render(ctx) {
    const t = this.t;
    const g = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    g.addColorStop(0, '#080b18');
    g.addColorStop(0.6, '#161d33');
    g.addColorStop(1, '#2a2140');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    // 星与月
    for (let i = 0; i < 30; i++) {
      const x = (i * 137) % 768;
      const y = 18 + (i * 53) % 150;
      ctx.fillStyle = i % 3 ? 'rgba(255,245,210,.55)' : 'rgba(255,255,255,.3)';
      ctx.fillRect(x, y, 2, 2);
    }
    ctx.fillStyle = '#fdf3c8';
    ctx.beginPath();
    ctx.arc(636, 74, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#161d33';
    ctx.beginPath();
    ctx.arc(646, 68, 18, 0, Math.PI * 2);
    ctx.fill();

    // 街区天际线升起
    const rise = Math.min(1, Math.max(0, (t - 10) / 40));
    const baseY = 400 + (1 - rise) * 150;
    ctx.fillStyle = '#1a2338';
    for (let i = 0; i < 6; i++) {
      const w = 110 + (i % 3) * 34;
      const h = 90 + (i % 4) * 42;
      const x = i * 140 - 20;
      ctx.fillRect(x, baseY - h, w, h + 60);
      // 窗
      for (let wy = 0; wy < 3; wy++) {
        for (let wx = 0; wx < 3; wx++) {
          if ((i + wx + wy) % 3 === 0) continue;
          ctx.fillStyle = (Math.floor(t / 20) + wx + wy) % 4 === 0 ? '#ffcf6a' : 'rgba(150,200,255,.34)';
          ctx.fillRect(x + 14 + wx * 30, baseY - h + 16 + wy * 26, 12, 14);
        }
        ctx.fillStyle = '#1a2338';
      }
    }
    // 街道
    ctx.fillStyle = '#2c2834';
    ctx.fillRect(0, baseY + 4, VIEW_W, VIEW_H - baseY - 4);
    ctx.fillStyle = '#4a4450';
    ctx.fillRect(0, baseY + 4, VIEW_W, 6);
    for (let x = 0; x < VIEW_W; x += 96) {
      ctx.fillStyle = '#cfc6a8';
      ctx.fillRect(x, baseY + 36, 44, 3);
    }

    // 路灯与霓虹
    for (const lx of [90, 660]) {
      const glow = ctx.createRadialGradient(lx, baseY - 96, 4, lx, baseY - 96, 120);
      glow.addColorStop(0, 'rgba(255,214,120,.32)');
      glow.addColorStop(1, 'rgba(255,214,120,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(lx, baseY - 96, 120, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1a1720';
      ctx.fillRect(lx - 2, baseY - 100, 4, 96);
      ctx.fillStyle = '#ffe1a0';
      ctx.fillRect(lx - 14, baseY - 104, 28, 7);
    }
    const neon = [
      { x: 250, y: baseY - 120, w: 54, h: 20, color: '#7df5ff', text: 'GAME' },
      { x: 380, y: baseY - 96, w: 56, h: 20, color: '#ff7ac8', text: 'BAR' },
      { x: 520, y: baseY - 132, w: 60, h: 20, color: '#ffd166', text: 'RAMEN' },
    ];
    for (const n of neon) {
      const pulse = 0.55 + Math.sin(t * 0.18 + n.x) * 0.3;
      ctx.globalAlpha = Math.max(0.2, pulse);
      ctx.strokeStyle = n.color;
      ctx.lineWidth = 2;
      ctx.strokeRect(n.x, n.y, n.w, n.h);
      ctx.fillStyle = n.color;
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(n.text, n.x + n.w / 2, n.y + 14);
      ctx.textAlign = 'left';
      ctx.globalAlpha = 1;
    }

    // 换装：白衣格斗服马里奥出现在街心
    if (t > 42) {
      const sparkle = 1 - Math.min(1, (t - 42) / 26);
      const halo = ctx.createRadialGradient(VIEW_W / 2, baseY - 24, 8, VIEW_W / 2, baseY - 24, 150);
      halo.addColorStop(0, 'rgba(255,235,190,.22)');
      halo.addColorStop(1, 'rgba(255,235,190,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(VIEW_W / 2, baseY - 24, 150, 0, Math.PI * 2);
      ctx.fill();
      if (sparkle > 0) {
        ctx.fillStyle = `rgba(255,255,255,${sparkle * 0.75})`;
        ctx.beginPath();
        ctx.arc(VIEW_W / 2, baseY - 30, 30 + (1 - sparkle) * 30, 0, Math.PI * 2);
        ctx.fill();
      }
      const img = SPRITES.marioGiStand;
      if (img) {
        ctx.save();
        ctx.translate(VIEW_W / 2, baseY - 4);
        ctx.translate(0, Math.sin(t * 0.2) * 2);
        drawSprite(ctx, img, -img.width / 2, -img.height / 2, false);
        ctx.restore();
      }
    }

    if (t > 58) {
      const a = Math.min(1, (t - 58) / 12) * Math.min(1, (108 - t) / 14);
      ctx.globalAlpha = Math.max(0, a);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd83d';
      ctx.font = 'bold 30px monospace';
      ctx.fillText('STAGE 5', VIEW_W / 2, 108);
      ctx.fillStyle = '#7df5ff';
      ctx.font = 'bold 17px monospace';
      ctx.fillText('RIVER CITY RANSOM', VIEW_W / 2, 140);
      ctx.fillStyle = '#ffb3e0';
      ctx.font = 'bold 13px monospace';
      ctx.fillText('白色格斗服已换好', VIEW_W / 2, 168);
      ctx.textAlign = 'left';
      ctx.globalAlpha = 1;
    }

    const flash = t < 8 ? t / 8 : t > 96 ? (t - 96) / 12 : 0;
    if (flash > 0) {
      ctx.globalAlpha = Math.min(1, flash);
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      ctx.globalAlpha = 1;
    }
  }
}

