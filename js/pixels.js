/* ============================================================
   pixels.js — 复古像素美术：调色板 + 程序化精灵生成
   所有角色 / 瓦片 / 物体 / 特效均以代码逐像素绘制，
   预渲染到离屏 canvas 后按整数缩放贴合，保证纯像素观感。
   ============================================================ */
const Pixels = (function () {
  const CW = 16, CH = 22;         // 角色精灵画布尺寸
  const TILE = CONFIG.Render.TILE; // 16

  /* ---------- 工具 ---------- */
  function nc(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function px(ctx, x, y, w, h, col) { ctx.fillStyle = col; ctx.fillRect(x | 0, y | 0, w, h); }
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  // 粗线（用于四肢），保证像素对齐
  function line(ctx, x0, y0, x1, y1, col, t) {
    t = t || 2;
    x0 |= 0; y0 |= 0; x1 |= 0; y1 |= 0;
    const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx - dy, x = x0, y = y0;
    ctx.fillStyle = col;
    for (let i = 0; i < 200; i++) {
      ctx.fillRect(x - (t >> 1), y - (t >> 1), t, t);
      if (x === x1 && y === y1) break;
      const e2 = 2 * err;
      if (e2 > -dy) { err -= dy; x += sx; }
      if (e2 < dx) { err += dx; y += sy; }
    }
  }

  /* ---------- 调色板 ---------- */
  const PAL = {
    rex: {
      skin: '#e2b184', skinSh: '#c1875b', hair: '#2b2016', eye: '#12100c',
      top: '#5d6b32', topSh: '#3e4a1f', pants: '#3c4a2a', pantsSh: '#26301a',
      boot: '#241c14', accent: '#c94f3a'
    },
    coat: {
      skin: '#e8c6a0', skinSh: '#c79c72', hair: '#4a3a2a', eye: '#12100c',
      top: '#b8a06c', topSh: '#8b7448', pants: '#414a60', pantsSh: '#2b3242',
      boot: '#221c16', accent: '#6db2c9'
    },
    ally_rex: null, ally_coat: null, // 运行时继承并覆盖描边色
    foe: {
      skin: '#c69a6e', skinSh: '#a2764f', hair: '#181818', eye: '#d0503c',
      top: '#4a3a3a', topSh: '#2f2424', pants: '#2a2a2e', pantsSh: '#191919',
      boot: '#171310', accent: '#d0503c'
    },
    elite: {
      skin: '#b98a5e', skinSh: '#8f6742', hair: '#101010', eye: '#ff5a44',
      top: '#3b4247', topSh: '#262b2f', pants: '#2d3237', pantsSh: '#1c2024',
      boot: '#141414', accent: '#ff8a4a'
    }
  };
  PAL.ally_rex = Object.assign({}, PAL.rex, { accent: '#7fd0ff' });
  PAL.ally_coat = Object.assign({}, PAL.coat, { accent: '#7fd0ff' });

  /* ---------- 刀具视觉样式 ---------- */
  const KNIVES = {
    reshape: {           // 重塑系列：琥珀金短刃，回旋连招
      blade: '#e7c86a', edge: '#fff2c4', handle: '#8a5a2a', clade: '#b9913a',
      glow: '#ffd873', length: 8, arc: [2.5, 5.9], arcColor: '#ffd873', arcCore: '#fff2c4'
    },
    blackmerchant: {     // 黑商系列：黑铁长刃，突刺斩杀
      blade: '#41474f', edge: '#d0503c', handle: '#191919', clade: '#0e0e0e',
      glow: '#d0503c', length: 11, arc: [2.2, 6.2], arcColor: '#d0503c', arcCore: '#ff8a6a'
    }
  };

  /* ---------- 角色绘制 ---------- */
  function knife(ctx, style, x, y, angle) {
    // 绘制在 (x,y) 手部位置，angle 为弧度（0=水平向右）
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    const L = style.length;
    px(ctx, -2, -1, 3, 3, style.handle);           // 刀柄
    px(ctx, 0, -1, 1, 3, style.clade);
    px(ctx, 1, -1, L, 3, style.blade);             // 刀身
    px(ctx, 1, -1, L, 1, style.edge);              // 刀刃高光
    px(ctx, L, -1, 2, 1, style.edge);              // 刀尖
    ctx.restore();
  }

  function drawFigure(ctx, pal, mode, rig, style) {
    const hy = 3 + (rig.headY || 0);
    const hx = 8 + (rig.headX || 0);
    const ty = 8 + (rig.torsoY || 0);

    // 影子
    px(ctx, 3, CH - 2, 10, 2, 'rgba(0,0,0,0.28)');

    // 腿
    const fL = rig.footL, fR = rig.footR;
    line(ctx, 6, ty + 6, fL.x, fL.y - 1, pal.pants, 3);
    line(ctx, 10, ty + 6, fR.x, fR.y - 1, pal.pants, 3);
    px(ctx, fL.x - 1, fL.y - 1, 3, 2, pal.boot);
    px(ctx, fR.x - 1, fR.y - 1, 3, 2, pal.boot);

    // 躯干
    px(ctx, 4, ty, 8, 6, pal.top);
    px(ctx, 4, ty + 5, 8, 1, pal.topSh);
    px(ctx, 11, ty, 1, 6, pal.topSh);
    px(ctx, 5, ty + 3, 6, 1, pal.accent);          // 战术腰带
    if (mode === 'back') { px(ctx, 5, ty + 1, 6, 3, pal.topSh); } // 背包

    // 手臂
    const hL = rig.handL, hR = rig.handR;
    line(ctx, 4, ty + 1, hL.x, hL.y, pal.top, 3);
    line(ctx, 11, ty + 1, hR.x, hR.y, pal.top, 3);
    px(ctx, hL.x - 1, hL.y - 1, 3, 3, pal.skin);
    px(ctx, hR.x - 1, hR.y - 1, 3, 3, pal.skin);

    // 头
    px(ctx, hx - 3, hy, 6, 5, pal.skin);
    px(ctx, hx - 3, hy + 4, 6, 1, pal.skinSh);
    px(ctx, hx - 4, hy - 2, 8, 3, pal.hair);
    px(ctx, hx - 4, hy + 1, 1, 3, pal.hair);
    px(ctx, hx + 3, hy + 1, 1, 3, pal.hair);
    if (mode === 'front') {
      px(ctx, hx - 2, hy + 2, 1, 1, pal.eye);
      px(ctx, hx + 1, hy + 2, 1, 1, pal.eye);
    } else if (mode === 'side') {
      px(ctx, hx + 1, hy + 2, 1, 1, pal.eye);
    }

    // 武器
    if (style && rig.weapon && rig.weapon.show !== false) {
      const a = (rig.weapon.angle || 0) + (rig.weapon.base || 0);
      knife(ctx, style, hR.x + 1, hR.y - 1, a);
    }
  }

  function baseRig() {
    return {
      headX: 0, headY: 0, torsoY: 0,
      footL: { x: 6, y: 19 }, footR: { x: 9, y: 19 },
      handL: { x: 3, y: 13 }, handR: { x: 12, y: 13 },
      weapon: { show: true, angle: -0.5 }
    };
  }

  function rigFor(pose, f) {
    const r = baseRig();
    switch (pose) {
      case 'idle':
        r.torsoY = f ? -1 : 0; r.headY = f ? -1 : 0;
        r.weapon.angle = -0.6; break;
      case 'walk': {
        const ph = f % 4;
        const sw = [2, 0, -2, 0][ph];
        r.footL = { x: 6 + sw, y: 19 - Math.max(0, sw) };
        r.footR = { x: 9 - sw, y: 19 - Math.max(0, -sw) };
        r.handL = { x: 3 - sw, y: 13 }; r.handR = { x: 12 + sw, y: 13 };
        r.torsoY = (ph % 2) ? -1 : 0;
        r.weapon.angle = -0.7; break;
      }
      case 'attack': {
        // 0 蓄力 1 出招 2 收势
        if (f === 0) { r.handR = { x: 13, y: 7 }; r.weapon.angle = -1.5; r.torsoY = 0; }
        else if (f === 1) { r.handR = { x: 15, y: 10 }; r.weapon.angle = 0.1; r.headX = 1; r.footL = { x: 5, y: 19 }; r.footR = { x: 11, y: 19 }; }
        else { r.handR = { x: 14, y: 14 }; r.weapon.angle = 0.7; r.torsoY = 1; }
        break;
      }
      case 'defend':
        r.handL = { x: 5, y: 9 }; r.handR = { x: 11, y: 9 };
        r.weapon.angle = -1.57; r.torsoY = 1; r.footL = { x: 5, y: 19 }; r.footR = { x: 10, y: 19 }; break;
      case 'execute': {
        if (f === 0) { r.handR = { x: 12, y: 4 }; r.weapon.angle = -2.2; r.headY = -1; }
        else if (f === 1) { r.handR = { x: 15, y: 13 }; r.weapon.angle = 1.0; r.headX = 1; r.torsoY = 2; }
        else { r.handR = { x: 12, y: 14 }; r.weapon.angle = 0.4; r.torsoY = 1; }
        break;
      }
      case 'throw': {
        r.weapon.show = false;
        if (f === 0) { r.handR = { x: 13, y: 6 }; r.headY = -1; }
        else if (f === 1) { r.handR = { x: 15, y: 8 }; r.headX = 1; }
        else { r.handR = { x: 11, y: 12 }; }
        break;
      }
      case 'cast': {   // 施法/治疗/喷嚏
        r.weapon.show = false;
        if (f === 0) { r.handL = { x: 4, y: 9 }; r.handR = { x: 12, y: 9 }; r.headY = -1; }
        else if (f === 1) { r.handL = { x: 3, y: 12 }; r.handR = { x: 13, y: 12 }; r.headY = -2; }
        else { r.handL = { x: 4, y: 13 }; r.handR = { x: 12, y: 13 }; }
        break;
      }
      case 'hurt':
        r.headX = -1; r.torsoY = 1; r.handL = { x: 2, y: 10 }; r.handR = { x: 13, y: 10 }; r.weapon.angle = -1.2; break;
      case 'dead':
        r.headX = -2; r.torsoY = 3; r.footL = { x: 7, y: 20 }; r.footR = { x: 10, y: 20 }; r.handL = { x: 2, y: 15 }; r.handR = { x: 13, y: 15 }; r.weapon.angle = 1.2; break;
    }
    return r;
  }

  const charCache = {};
  function getChar(kind, dir, pose, frame) {
    const key = kind + '|' + dir + '|' + pose + '|' + (frame || 0);
    if (charCache[key]) return charCache[key];
    const pal = PAL[kind] || PAL.foe;
    const style = kind === 'rex' || kind === 'ally_rex' ? KNIVES.reshape
      : kind === 'coat' || kind === 'ally_coat' ? KNIVES.blackmerchant : KNIVES.blackmerchant;
    const c = nc(CW, CH), ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    const mode = dir === 'up' ? 'back' : (dir === 'left' || dir === 'right') ? 'side' : 'front';
    const rig = rigFor(pose, frame || 0);
    if (dir === 'left') { ctx.translate(CW, 0); ctx.scale(-1, 1); }
    drawFigure(ctx, pal, mode, rig, style);
    charCache[key] = c;
    return c;
  }

  /* ---------- 瓦片 ---------- */
  const tileCache = {};
  function tile(kind, variant) {
    const key = kind + '|' + (variant || 0);
    if (tileCache[key]) return tileCache[key];
    const c = nc(TILE, TILE), ctx = c.getContext('2d');
    const R = mulberry32(1000 + (variant || 0) * 977 + kind.length * 31);
    const T = TILE;
    switch (kind) {
      case 'grass': {
        px(ctx, 0, 0, T, T, '#3f5d2c');
        for (let i = 0; i < 26; i++) {
          const x = (R() * T) | 0, y = (R() * T) | 0;
          px(ctx, x, y, 1, 1, R() > 0.5 ? '#4e7038' : '#34501f');
        }
        for (let i = 0; i < 4; i++) { const x = (R() * T) | 0, y = (R() * T) | 0; px(ctx, x, y, 1, 2, '#5a7d40'); }
        break;
      }
      case 'dirt': {
        px(ctx, 0, 0, T, T, '#5a442c');
        for (let i = 0; i < 30; i++) { const x = (R() * T) | 0, y = (R() * T) | 0; px(ctx, x, y, 1, 1, R() > 0.5 ? '#6b5236' : '#493720'); }
        break;
      }
      case 'path': {
        px(ctx, 0, 0, T, T, '#6b5238');
        for (let i = 0; i < 22; i++) { const x = (R() * T) | 0, y = (R() * T) | 0; px(ctx, x, y, 2, 1, R() > 0.5 ? '#7d6244' : '#5c4630'); }
        break;
      }
      case 'water': {
        px(ctx, 0, 0, T, T, '#22456a');
        const off = (variant || 0) % 4;
        for (let i = 0; i < 3; i++) {
          const y = (i * 5 + off * 2) % T;
          px(ctx, (i * 5 + off) % T, y, 4, 1, '#2f6089');
          px(ctx, (i * 7 + off * 3) % T, (y + 3) % T, 3, 1, '#3d7aa6');
        }
        break;
      }
      case 'rock': {
        px(ctx, 0, 0, T, T, '#4f545a');
        px(ctx, 1, 1, T - 2, T - 2, '#5c626a');
        px(ctx, 3, 3, 6, 5, '#6b737c');
        px(ctx, 2, 9, 8, 4, '#454a50');
        break;
      }
      case 'wall': {
        px(ctx, 0, 0, T, T, '#6a5a44');
        px(ctx, 0, 0, T, 1, '#4c4030');
        for (let y = 0; y < T; y += 5) {
          px(ctx, 0, y, T, 1, '#4c4030');
          const xo = ((y / 5) % 2) ? 8 : 0;
          px(ctx, xo, y, 1, 5, '#4c4030');
        }
        break;
      }
      case 'floor': {
        px(ctx, 0, 0, T, T, '#7a6b4a');
        for (let y = 0; y < T; y += 6) px(ctx, 0, y, T, 1, '#5f5238');
        px(ctx, 7, 0, 1, T, '#5f5238');
        break;
      }
      case 'door': {
        px(ctx, 0, 0, T, T, '#7a6b4a');
        px(ctx, 2, 1, T - 4, T - 2, '#2b2417');
        px(ctx, 2, 1, T - 4, 1, '#6a5a44');
        px(ctx, T - 6, 8, 2, 2, '#e7c86a');
        break;
      }
      case 'bridge': {
        px(ctx, 0, 0, T, T, '#7a5a34');
        for (let x = 0; x < T; x += 4) px(ctx, x, 0, 1, T, '#5b4225');
        px(ctx, 0, 0, T, 2, '#8a6a40');
        break;
      }
      default: px(ctx, 0, 0, T, T, '#3f5d2c');
    }
    tileCache[key] = c;
    return c;
  }

  /* ---------- 物体 ---------- */
  const objCache = {};
  function obj(kind, variant) {
    const key = kind + '|' + (variant || 0);
    if (objCache[key]) return objCache[key];
    let c, ctx;
    switch (kind) {
      case 'tree': {
        c = nc(16, 24); ctx = c.getContext('2d');
        const R = mulberry32(7 + (variant || 0) * 91);
        px(ctx, 7, 14, 3, 10, '#4a331e');
        px(ctx, 7, 14, 1, 10, '#5c4026');
        // 树冠
        const greens = ['#2f4a22', '#3a5a29', '#476b31'];
        for (let i = 0; i < 40; i++) {
          const x = 1 + (R() * 14) | 0, y = 0 + (R() * 15) | 0;
          const d = Math.hypot(x - 8, y - 8);
          if (d < 8) px(ctx, x, y, 2, 2, greens[(R() * 3) | 0]);
        }
        px(ctx, 4, 3, 4, 2, '#4e7536');
        break;
      }
      case 'rock_big': {
        c = nc(16, 16); ctx = c.getContext('2d');
        px(ctx, 1, 6, 14, 9, '#4a4f55');
        px(ctx, 3, 3, 10, 9, '#5c626a');
        px(ctx, 4, 4, 5, 4, '#6f777f');
        px(ctx, 3, 11, 9, 3, '#3d4247');
        break;
      }
      case 'safe': {
        const opened = variant === 1;
        c = nc(16, 16); ctx = c.getContext('2d');
        px(ctx, 2, 3, 12, 11, '#565d64');
        px(ctx, 2, 3, 12, 1, '#7b848c');
        px(ctx, 2, 13, 12, 1, '#3a3f45');
        px(ctx, 3, 4, 2, 9, '#6b737b');
        px(ctx, 4, 5, 8, 7, opened ? '#1b1a17' : '#454b51'); // 门面
        // 金库转盘
        px(ctx, 9, 7, 3, 3, '#e7c86a');
        px(ctx, 10, 8, 1, 1, '#8a5a2a');
        px(ctx, 4, 10, 6, 1, '#e7c86a');
        if (opened) px(ctx, 3, 4, 9, 8, 'rgba(0,0,0,0.35)');
        break;
      }
      case 'crate': {
        c = nc(14, 14); ctx = c.getContext('2d');
        px(ctx, 1, 2, 12, 11, '#7a5a34');
        px(ctx, 1, 2, 12, 1, '#8f6d40');
        px(ctx, 1, 12, 12, 1, '#5b4225');
        px(ctx, 3, 2, 1, 11, '#5b4225'); px(ctx, 10, 2, 1, 11, '#5b4225');
        px(ctx, 1, 6, 12, 1, '#5b4225');
        break;
      }
      case 'extract': {
        c = nc(18, 18); ctx = c.getContext('2d');
        px(ctx, 1, 1, 16, 16, '#213b2a');
        px(ctx, 2, 2, 14, 14, '#2f5a3c');
        // 撤离箭头
        const yel = '#e7c86a';
        px(ctx, 8, 4, 2, 10, yel);
        px(ctx, 5, 6, 2, 2, yel); px(ctx, 6, 5, 2, 2, yel);
        px(ctx, 11, 6, 2, 2, yel); px(ctx, 10, 5, 2, 2, yel);
        break;
      }
      default: c = nc(16, 16); ctx = c.getContext('2d'); px(ctx, 0, 0, 16, 16, '#f0f');
    }
    objCache[key] = c;
    return c;
  }

  /* ---------- 特效 ---------- */
  const fxCache = {};
  function fx(name, key, w, h, draw) {
    const k = name + '|' + key;
    if (fxCache[k]) return fxCache[k];
    const c = nc(w, h), ctx = c.getContext('2d');
    draw(ctx, c);
    fxCache[k] = c;
    return c;
  }
  // 挥砍弧光（朝右，40x40）
  function slash(type, frame) {
    return fx('slash_' + type, frame, 44, 44, (ctx) => {
      const st = KNIVES[type];
      const cx = 12, cy = 22;
      const t = frame / 2;                          // 0..1
      const a0 = st.arc[0];
      const a1 = st.arc[0] + (st.arc[1] - st.arc[0]) * (0.4 + 0.6 * t);
      const r = 14 + t * 6;
      for (let i = 0; i <= 30; i++) {
        const a = a0 + (a1 - a0) * (i / 30);
        const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
        px(ctx, x - 1, y - 1, 2, 2, st.arcCore);
        px(ctx, x - 2, y - 2, 4, 4, st.arcColor + '');
      }
      // 再叠一层更亮内核
      for (let i = 0; i <= 24; i++) {
        const a = a0 + (a1 - a0) * (i / 24);
        const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
        px(ctx, x, y, 1, 1, st.arcCore);
      }
    });
  }
  // 炸弹（8x8）
  function bomb(frame) {
    return fx('bomb', frame, 8, 8, (ctx) => {
      px(ctx, 1, 3, 6, 4, '#23262a');
      px(ctx, 2, 2, 4, 6, '#2f3338');
      px(ctx, 2, 2, 2, 2, '#4a5058');
      px(ctx, 3, 1, 2, 1, '#8a5a2a'); // 引线
      const s = frame % 2;
      px(ctx, 5 + s, 0, 1, 1, '#ffd873'); // 火花
    });
  }
  // 爆炸（32x32）
  function explosion(frame) {
    return fx('explo', frame, 36, 36, (ctx) => {
      const cx = 18, cy = 18;
      const p = frame / 3;
      const r = 4 + p * 14;
      const cols = ['#fff2c4', '#ffb347', '#e8642a', '#a33a14'];
      for (let ring = 0; ring < 4; ring++) {
        const rr = r - ring * 3;
        if (rr <= 0) continue;
        for (let i = 0; i < 60; i++) {
          const a = (i / 60) * Math.PI * 2;
          const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
          if ((i + ring * 7 + frame) % 2 === 0) px(ctx, x, y, 1, 1, cols[ring]);
        }
      }
    });
  }
  // 烟雾（64x64，随机点阵）
  function smoke(frame) {
    return fx('smoke', frame, 64, 64, (ctx) => {
      const R = mulberry32(55 + frame * 13);
      for (let i = 0; i < 160; i++) {
        const a = R() * Math.PI * 2, d = R() * 26;
        const x = 32 + Math.cos(a) * d, y = 32 + Math.sin(a) * d;
        const g = (R() * 40 + 90) | 0;
        px(ctx, x, y, 2, 2, 'rgba(' + g + ',' + g + ',' + (g + 6) + ',0.72)');
      }
    });
  }
  // 治疗十字特效（24x24）
  function heal(frame) {
    return fx('heal', frame, 24, 24, (ctx) => {
      const c = '#5fe08a', c2 = '#b9ffd0';
      const s = 1 + frame * 0.6;
      px(ctx, 10, 4 - frame, 4, 16, c);
      px(ctx, 4 - frame, 10, 16, 4, c);
      px(ctx, 11, 6 - frame, 2, 12, c2);
      px(ctx, 6 - frame, 11, 12, 2, c2);
    });
  }
  // 喷嚏锥（32x20）
  function sneeze(frame) {
    return fx('sneeze', frame, 40, 24, (ctx) => {
      const R = mulberry32(9 + frame * 7);
      const spread = 0.3 + frame * 0.22;
      for (let i = 0; i < 70; i++) {
        const d = R() * 30;
        const a = (R() - 0.5) * spread * 2;
        const x = 6 + Math.cos(a) * d, y = 12 + Math.sin(a) * d * 1.1;
        const c = i % 3 === 0 ? '#b9ffd0' : '#7fe0a0';
        px(ctx, x, y, 2, 2, c);
      }
    });
  }
  function particle() { return fx('dump', 0, 2, 2, (c) => px(c, 0, 0, 2, 2, '#fff')); }

  return {
    CW, CH, PAL, KNIVES,
    getChar, tile, obj, slash, bomb, explosion, smoke, heal, sneeze, particle,
    px, line, nc
  };
})();
