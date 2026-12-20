/* ============================================================
   pixels.js — 复古像素美术：调色板 + 程序化精灵生成
   所有角色 / 瓦片 / 过渡 / 装饰 / 物体 / 特效均以代码逐像素绘制，
   预渲染到离屏 canvas 缓存后按整数贴图，保证纯像素观感。
   ============================================================ */
const Pixels = (function () {
  // 人物本体盒尺寸 16×22；四周额外留白，容纳挥举的长刀，避免刀锋被裁切
  const BW = 16, BH = 22;
  const PADL = 20, PADR = 20, PADT = 14, PADB = 2;
  const CW = BW + PADL + PADR;     // 56
  const CH = BH + PADT + PADB;     // 38
  const ANCHOR = { x: PADL + 8, y: PADT + 19 };   // 双脚落点（画布坐标）
  const BODY = { x: PADL, y: PADT, w: BW, h: BH };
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
  function hex2rgb(h) {
    h = h.replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const n = parseInt(h, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }

  /* ---------- 描边：给不透明像素外圈补一层暗色轮廓 ---------- */
  function outlineCanvas(c, col) {
    let img;
    try { img = c.getContext('2d').getImageData(0, 0, c.width, c.height); } catch (e) { return; }
    if (!img || !img.data || img.data.length < c.width * c.height * 4) return;
    const w = c.width, h = c.height, d = img.data;
    const src = new Uint8ClampedArray(d);
    const o = hex2rgb(col);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (src[i + 3] > 20) continue;             // 已有像素（含半透明影子）跳过
      let edge = false;
      if (x > 0 && src[i - 4 + 3] > 200) edge = true;
      else if (x < w - 1 && src[i + 4 + 3] > 200) edge = true;
      else if (y > 0 && src[i - w * 4 + 3] > 200) edge = true;
      else if (y < h - 1 && src[i + w * 4 + 3] > 200) edge = true;
      if (edge) { d[i] = o.r; d[i + 1] = o.g; d[i + 2] = o.b; d[i + 3] = 255; }
    }
    c.getContext('2d').putImageData(img, 0, 0);
  }

  /* ---------- 调色板 ---------- */
  const PAL = {
    rex: {
      skin: '#e6b888', skinSh: '#c08753', hair: '#2a2016', hairHi: '#4a3a26', eye: '#12100c',
      top: '#5f6d34', topSh: '#39451c', topHi: '#7c8c44', pants: '#3c4a2a', pantsSh: '#26301a',
      vest: '#2f3a1c', strap: '#9c8850', belt: '#e7c86a', accent: '#c94f3a',
      glove: '#2a2622', gloveHi: '#474038',
      boot: '#241c14', bootHi: '#3a2c1e', outline: '#151009'
    },
    coat: {
      skin: '#eccaa2', skinSh: '#c99e74', hair: '#4a3a2a', hairHi: '#6a5640', eye: '#12100c',
      top: '#bda672', topSh: '#877245', topHi: '#d8c48e', pants: '#414a60', pantsSh: '#2b3242',
      vest: '#7a6440', strap: '#c9b98a', belt: '#e7c86a', accent: '#6db2c9',
      glove: '#33302a', gloveHi: '#4f4b42',
      boot: '#221c16', bootHi: '#3a3026', outline: '#141009'
    },
    ally_rex: null, ally_coat: null,
    foe: {
      skin: '#c69a6e', skinSh: '#a2764f', hair: '#181818', hairHi: '#333333', eye: '#d0503c',
      top: '#4a3a3a', topSh: '#2b2121', topHi: '#635050', pants: '#2a2a2e', pantsSh: '#191919',
      vest: '#2f2222', strap: '#5a3a3a', belt: '#c9a25f', accent: '#d0503c',
      glove: '#26201c', gloveHi: '#3a322c',
      boot: '#171310', bootHi: '#2c241c', outline: '#0b0906'
    },
    elite: {
      skin: '#b98a5e', skinSh: '#8f6742', hair: '#101010', hairHi: '#2a2a2a', eye: '#ff5a44',
      top: '#3b4247', topSh: '#22282d', topHi: '#525c62', pants: '#2d3237', pantsSh: '#1c2024',
      vest: '#1e2429', strap: '#5a6772', belt: '#ffb347', accent: '#ff8a4a',
      glove: '#20262b', gloveHi: '#39424a',
      boot: '#141414', bootHi: '#2a2a2a', outline: '#07080a'
    }
  };
  PAL.ally_rex = Object.assign({}, PAL.rex, { accent: '#7fd0ff', outline: '#0c1a22' });
  PAL.ally_coat = Object.assign({}, PAL.coat, { accent: '#7fd0ff', outline: '#0c1a22' });

  /* ---------- 刀具视觉样式 ---------- */
  const KNIVES = {
    reshape: {           // 重塑系列：琥珀金短刃，回旋连招
      blade: '#e7c86a', edge: '#fff7d8', spine: '#9c7624', handle: '#8a5a2a', clade: '#b9913a',
      guard: '#b9913a', fuller: '#c39a30', grip: '#5c3d1e',
      glow: '#ffd873', length: 10, arc: [2.5, 5.9], arcColor: '#ffd873', arcCore: '#fff2c4'
    },
    blackmerchant: {     // 黑商系列：黑铁长刃，突刺斩杀
      blade: '#4a515a', edge: '#d0503c', spine: '#0b0d10', handle: '#191919', clade: '#0e0e0e',
      guard: '#0e0e0e', fuller: '#333941', grip: '#0e0e0e',
      glow: '#d0503c', length: 13, arc: [2.2, 6.2], arcColor: '#d0503c', arcCore: '#ff8a6a'
    }
  };

  /* ---------- 角色绘制 ---------- */
  // 刀具：柄尾配重 + 缠绕握柄 + 十字护手 + 带血槽的刀身 + 寒光刃口
  function knife(ctx, style, x, y, angle) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    const L = style.length;
    const B = style.blade, E = style.edge, S = style.spine, C = style.clade, H = style.handle, G = style.guard, F = style.fuller;

    // 柄尾配重球
    px(ctx, -6, -1, 2, 3, C);
    px(ctx, -6, -1, 2, 1, B);
    // 缠绕握柄（三道缠绳）
    px(ctx, -4, -1, 4, 3, H);
    px(ctx, -4, -1, 4, 1, C);
    px(ctx, -3, 0, 1, 1, style.grip);
    px(ctx, -2, 0, 1, 1, style.grip);
    px(ctx, -1, 0, 1, 1, style.grip);
    // 十字护手
    px(ctx, 0, -2, 2, 5, G);
    px(ctx, 0, -2, 2, 1, E);
    px(ctx, 0, 3, 2, 1, 'rgba(0,0,0,0.45)');
    // 刀身：上缘寒光刃 / 中段刀面 / 血槽 / 刀背暗面，形成立体斜面
    px(ctx, 2, -2, L, 4, B);                         // 刀面
    px(ctx, 2, -2, L, 1, E);                         // 上缘刃口
    px(ctx, 3, 0, L - 2, 1, F);                      // 中段血槽
    px(ctx, 2, 1, L, 1, S);                          // 刀背
    px(ctx, 3, -1, 2, 1, 'rgba(255,255,255,0.55)');  // 近护手反光
    // 刀尖：逐级收窄成锋
    px(ctx, 2 + L, -2, 2, 3, B);
    px(ctx, 2 + L, -2, 2, 1, E);
    px(ctx, 2 + L + 2, -1, 2, 2, B);
    px(ctx, 2 + L + 2, -1, 2, 1, E);
    px(ctx, 2 + L + 4, -1, 1, 1, '#ffffff');         // 刀尖寒光
    ctx.restore();
  }

  // 刀具图标（装备卡片展示用）：复用 knife() 并按整数倍放大，保持像素锐利
  function knifeIcon(id, scale) {
    scale = scale || 2;
    const key = 'kicon_' + id + '_' + scale;
    if (fxCache[key]) return fxCache[key];
    const c = nc(28 * scale, 9 * scale), ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.scale(scale, scale);
    ctx.translate(8, 5);
    knife(ctx, KNIVES[id] || KNIVES.reshape, 0, 0, 0);
    fxCache[key] = c;
    return c;
  }

  function drawFigure(ctx, pal, mode, rig, style) {
    const hy = 3 + (rig.headY || 0);
    const hx = 8 + (rig.headX || 0);
    const ty = 8 + (rig.torsoY || 0);

    // 落地影子
    px(ctx, 3, BH - 2, 10, 2, 'rgba(0,0,0,0.30)');
    px(ctx, 5, BH - 2, 6, 1, 'rgba(0,0,0,0.35)');

    // 腿
    const fL = rig.footL, fR = rig.footR;
    line(ctx, 6, ty + 6, fL.x, fL.y - 1, pal.pants, 3);
    line(ctx, 10, ty + 6, fR.x, fR.y - 1, pal.pantsSh, 3);
    // 护膝
    px(ctx, fL.x, fL.y - 5, 3, 2, pal.pantsSh);
    px(ctx, fR.x, fR.y - 5, 3, 2, pal.pantsSh);
    // 靴子（含鞋底）
    px(ctx, fL.x - 1, fL.y - 1, 3, 3, pal.boot);
    px(ctx, fR.x - 1, fR.y - 1, 3, 3, pal.boot);
    px(ctx, fL.x - 1, fL.y - 1, 3, 1, pal.bootHi);
    px(ctx, fR.x - 1, fR.y - 1, 3, 1, pal.bootHi);
    px(ctx, fL.x - 1, fL.y + 1, 3, 1, 'rgba(0,0,0,0.45)');
    px(ctx, fR.x - 1, fR.y + 1, 3, 1, 'rgba(0,0,0,0.45)');

    // 躯干（左侧亮面 / 右侧暗面 / 顶部高光 / 下摆阴影）
    px(ctx, 4, ty, 8, 7, pal.top);
    px(ctx, 4, ty, 8, 1, pal.topHi);
    px(ctx, 4, ty, 1, 7, pal.topHi);
    px(ctx, 11, ty, 1, 7, pal.topSh);
    px(ctx, 4, ty + 6, 8, 1, pal.topSh);
    // 战术背心 + 斜挎带 + 胸前徽记
    px(ctx, 5, ty + 1, 6, 3, pal.vest);
    px(ctx, 5, ty + 1, 6, 1, pal.strap);
    px(ctx, 6, ty + 2, 1, 3, pal.strap);
    px(ctx, 9, ty + 3, 2, 1, pal.accent);
    // 腰带 + 金属扣
    px(ctx, 4, ty + 5, 8, 1, pal.topSh);
    px(ctx, 7, ty + 5, 2, 1, pal.belt);
    // 肩甲
    px(ctx, 3, ty, 2, 3, pal.topSh);
    px(ctx, 11, ty, 2, 3, pal.topSh);
    px(ctx, 3, ty, 2, 1, pal.topHi);

    if (mode === 'back') {
      // 背面：背包与肩带
      px(ctx, 5, ty + 1, 6, 4, pal.topSh);
      px(ctx, 5, ty + 1, 6, 1, pal.topHi);
      px(ctx, 7, ty + 1, 2, 4, pal.strap);
      px(ctx, 4, ty + 5, 8, 1, pal.topSh);
    }

    // 手臂
    const hL = rig.handL, hR = rig.handR;
    line(ctx, 4, ty + 2, hL.x, hL.y, pal.top, 3);
    line(ctx, 11, ty + 2, hR.x, hR.y, pal.top, 3);
    // 战术手套
    px(ctx, hL.x - 1, hL.y - 1, 3, 3, pal.glove);
    px(ctx, hR.x - 1, hR.y - 1, 3, 3, pal.glove);
    px(ctx, hL.x - 1, hL.y - 1, 3, 1, pal.gloveHi);
    px(ctx, hR.x - 1, hR.y - 1, 3, 1, pal.gloveHi);

    // 头
    px(ctx, hx - 3, hy, 6, 5, pal.skin);
    px(ctx, hx - 3, hy, 6, 1, pal.skinSh);
    px(ctx, hx - 3, hy + 4, 6, 1, pal.skinSh);
    if (mode === 'side') px(ctx, hx + 1, hy + 1, 2, 3, pal.skinSh);
    // 头发
    px(ctx, hx - 4, hy - 2, 8, 3, pal.hair);
    px(ctx, hx - 4, hy - 2, 8, 1, pal.hairHi);
    px(ctx, hx - 4, hy + 1, 1, 3, pal.hair);
    px(ctx, hx + 3, hy + 1, 1, 3, pal.hair);
    if (mode === 'front') {
      px(ctx, hx - 2, hy + 1, 2, 1, pal.hair);       // 眉
      px(ctx, hx + 1, hy + 1, 2, 1, pal.hair);
      px(ctx, hx - 2, hy + 2, 1, 1, pal.eye);
      px(ctx, hx + 1, hy + 2, 1, 1, pal.eye);
      px(ctx, hx - 1, hy + 3, 1, 1, pal.skinSh);     // 鼻影
    } else if (mode === 'side') {
      px(ctx, hx + 1, hy + 2, 1, 1, pal.eye);
    }

    // 武器
    if (style && rig.weapon && rig.weapon.show !== false) {
      const a = (rig.weapon.angle || 0) + (rig.weapon.base || 0);
      knife(ctx, style, hR.x + 1, hR.y - 1, a);
    }
    // 投掷/施法时手中的道具
    if (rig.weapon && rig.weapon.hold) {
      const hb = rig.weapon.hold === 'med' ? '#e8f5ec' : rig.weapon.hold === 'smoke' ? '#9aa6b0' : '#2f3338';
      px(ctx, hR.x - 1, hR.y - 2, 3, 3, hb);
      px(ctx, hR.x - 1, hR.y - 2, 3, 1, '#ffffff88');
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
        r.handL = { x: 3, y: f ? 12 : 13 }; r.handR = { x: 12, y: f ? 12 : 13 };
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
      case 'cast': {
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
    const style = kind === 'rex' || kind === 'ally_rex' ? KNIVES.reshape : KNIVES.blackmerchant;
    const c = nc(CW, CH), ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    const mode = dir === 'up' ? 'back' : (dir === 'left' || dir === 'right') ? 'side' : 'front';
    const rig = rigFor(pose, frame || 0);
    // 先镜像（左向），再平移到本体盒在原画布中的位置
    if (dir === 'left') { ctx.translate(CW, 0); ctx.scale(-1, 1); }
    ctx.translate(PADL, PADT);
    // 手持道具
    if (pose === 'throw') rig.weapon.hold = (kind === 'coat' || kind === 'ally_coat') ? 'smoke' : 'bomb';
    if (pose === 'cast' && (kind === 'coat' || kind === 'ally_coat')) rig.weapon.hold = 'med';
    drawFigure(ctx, pal, mode, rig, style);
    outlineCanvas(c, pal.outline);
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
        const base = ['#3d5a2a', '#416030', '#3a5527'][(variant || 0) % 3];
        px(ctx, 0, 0, T, T, base);
        for (let i = 0; i < 34; i++) { const x = (R() * T) | 0, y = (R() * T) | 0; const r = R(); px(ctx, x, y, 1, 1, r < 0.4 ? '#4e7038' : r < 0.72 ? '#33501f' : '#5c8040'); }
        for (let i = 0; i < 5; i++) { const x = (R() * T) | 0, y = (R() * T) | 0; px(ctx, x, y, 1, 2, '#5f8544'); }
        for (let i = 0; i < 3; i++) { const x = (R() * T) | 0, y = (R() * T) | 0; px(ctx, x, y, 2, 2, '#31491d'); }
        break;
      }
      case 'dirt': {
        px(ctx, 0, 0, T, T, '#5b442b');
        for (let i = 0; i < 36; i++) { const x = (R() * T) | 0, y = (R() * T) | 0; const r = R(); px(ctx, x, y, 1, 1, r < 0.45 ? '#6b5236' : r < 0.8 ? '#493720' : '#78603f'); }
        for (let i = 0; i < 5; i++) { const x = (R() * T) | 0, y = (R() * T) | 0; px(ctx, x, y, 2, 1, '#3f2f1c'); }
        break;
      }
      case 'path': {
        px(ctx, 0, 0, T, T, '#6d5535');
        for (let i = 0; i < 30; i++) { const x = (R() * T) | 0, y = (R() * T) | 0; const r = R(); px(ctx, x, y, 2, 1, r < 0.5 ? '#82694a' : r < 0.82 ? '#54402a' : '#907953'); }
        for (let i = 0; i < 4; i++) { const x = (R() * T) | 0, y = (R() * T) | 0; px(ctx, x, y, 2, 2, '#4a3823'); }
        break;
      }
      case 'water': {
        px(ctx, 0, 0, T, T, '#1f3f62');
        px(ctx, 0, 0, T, 1, '#2b5478');
        const off = (variant || 0) % 4;
        for (let i = 0; i < 4; i++) {
          const y = (i * 4 + off * 2) % T;
          px(ctx, (i * 5 + off) % T, y, 5, 1, '#2f6089');
          px(ctx, (i * 7 + off * 3) % T, (y + 3) % T, 3, 1, '#3d7aa6');
        }
        for (let i = 0; i < 3; i++) { const x = (R() * T) | 0, y = (R() * T) | 0; px(ctx, x, y, 1, 1, '#6fa8cf'); }
        break;
      }
      case 'rock': {
        px(ctx, 0, 0, T, T, '#4b5056');
        px(ctx, 1, 1, T - 2, T - 2, '#5c626a');
        px(ctx, 3, 3, 6, 5, '#6f777f');
        px(ctx, 2, 9, 8, 4, '#43484e');
        break;
      }
      case 'wall': {
        px(ctx, 0, 0, T, T, '#5f5340');
        px(ctx, 0, 0, T, 2, '#7a6a52');          // 顶面高光
        px(ctx, 0, 2, T, 1, '#4a4030');
        for (let y = 3; y < T; y += 5) {
          px(ctx, 0, y, T, 1, '#3f3628');
          const xo = (((y - 3) / 5) % 2) ? 8 : 0;
          px(ctx, xo, y, 1, 5, '#3f3628');
          px(ctx, xo === 8 ? 1 : 9, y, 2, 1, '#6d5f48');
        }
        px(ctx, T - 1, 3, 1, T - 3, '#463c2c');
        break;
      }
      case 'floor': {
        px(ctx, 0, 0, T, T, '#77664a');
        for (let x = 0; x < T; x += 8) { px(ctx, x, 0, 1, T, '#5c4e36'); px(ctx, x + 1, 0, 1, T, '#857453'); }
        for (let y = 0; y < T; y += 8) px(ctx, 0, y, T, 1, '#544731');
        for (let i = 0; i < 6; i++) { const x = (R() * T) | 0, y = (R() * T) | 0; px(ctx, x, y, 2, 1, '#6a5b41'); }
        break;
      }
      case 'door': {
        px(ctx, 0, 0, T, T, '#7a6b4a');
        px(ctx, 2, 1, T - 4, T - 2, '#3a2f1e');
        px(ctx, 2, 1, T - 4, 1, '#8f7d57');
        px(ctx, 3, 3, T - 6, 4, '#4a3d28');
        px(ctx, 3, 9, T - 6, 5, '#4a3d28');
        px(ctx, T - 6, 8, 2, 2, '#e7c86a');
        break;
      }
      case 'bridge': {
        px(ctx, 0, 0, T, T, '#6f5231');
        for (let y = 0; y < T; y += 3) { px(ctx, 0, y, T, 2, '#7f5f39'); px(ctx, 0, y + 2, T, 1, '#523c22'); }
        for (let x = 0; x < T; x += 6) px(ctx, x, 0, 1, T, '#4a3720');
        px(ctx, 0, 0, 1, T, '#8a6a40'); px(ctx, T - 1, 0, 1, T, '#432f1b');
        break;
      }
      default: px(ctx, 0, 0, T, T, '#3d5a2a');
    }
    tileCache[key] = c;
    return c;
  }

  /* ---------- 地形过渡（mask: 1上 2右 4下 8左） ---------- */
  const fxCache = {};
  function fx(name, key, w, h, draw) {
    const k = name + '|' + key;
    if (fxCache[k]) return fxCache[k];
    const c = nc(w, h), ctx = c.getContext('2d');
    draw(ctx, c);
    fxCache[k] = c;
    return c;
  }
  function trans(kind, mask) {
    return fx('trans_' + kind, mask, TILE, TILE, (ctx) => {
      const R = mulberry32(77 + mask * 131);
      const T = TILE;
      if (kind === 'sand') {
        const sand = '#c7ae74', hi = '#ddc690', sh = '#9c8250';
        if (mask & 1) for (let x = 0; x < T; x++) { const h = 2 + ((R() < 0.5) ? 1 : 0); px(ctx, x, 0, 1, h, sand); px(ctx, x, 0, 1, 1, hi); px(ctx, x, h, 1, 1, sh); }
        if (mask & 4) for (let x = 0; x < T; x++) { const h = 2 + ((R() < 0.5) ? 1 : 0); px(ctx, x, T - h, 1, h, sand); px(ctx, x, T - 1, 1, 1, hi); px(ctx, x, T - h - 1, 1, 1, sh); }
        if (mask & 2) for (let y = 0; y < T; y++) { const w = 2 + ((R() < 0.5) ? 1 : 0); px(ctx, T - w, y, w, 1, sand); px(ctx, T - 1, y, 1, 1, hi); px(ctx, T - w - 1, y, 1, 1, sh); }
        if (mask & 8) for (let y = 0; y < T; y++) { const w = 2 + ((R() < 0.5) ? 1 : 0); px(ctx, 0, y, w, 1, sand); px(ctx, 0, y, 1, 1, hi); px(ctx, w, y, 1, 1, sh); }
      } else if (kind === 'foam') {
        const a = '#8fb8d8', b = '#cfe6f5';
        if (mask & 1) for (let x = 0; x < T; x += 2) px(ctx, x + (R() < 0.5 ? 0 : 1), 0, 2, 1, R() < 0.4 ? b : a);
        if (mask & 4) for (let x = 0; x < T; x += 2) px(ctx, x + (R() < 0.5 ? 0 : 1), T - 1, 2, 1, R() < 0.4 ? b : a);
        if (mask & 2) for (let y = 0; y < T; y += 2) px(ctx, T - 1, y + (R() < 0.5 ? 0 : 1), 1, 2, R() < 0.4 ? b : a);
        if (mask & 8) for (let y = 0; y < T; y += 2) px(ctx, 0, y + (R() < 0.5 ? 0 : 1), 1, 2, R() < 0.4 ? b : a);
      } else if (kind === 'soft') {
        const tint = 'rgba(46,70,30,';
        if (mask & 1) for (let x = 0; x < T; x++) { const h = 1 + ((R() < 0.6) ? 1 : 0); for (let k = 0; k < h; k++) px(ctx, x, k, 1, 1, tint + (0.55 - k * 0.2) + ')'); }
        if (mask & 4) for (let x = 0; x < T; x++) { const h = 1 + ((R() < 0.6) ? 1 : 0); for (let k = 0; k < h; k++) px(ctx, x, T - 1 - k, 1, 1, tint + (0.55 - k * 0.2) + ')'); }
        if (mask & 2) for (let y = 0; y < T; y++) { const w = 1 + ((R() < 0.6) ? 1 : 0); for (let k = 0; k < w; k++) px(ctx, T - 1 - k, y, 1, 1, tint + (0.55 - k * 0.2) + ')'); }
        if (mask & 8) for (let y = 0; y < T; y++) { const w = 1 + ((R() < 0.6) ? 1 : 0); for (let k = 0; k < w; k++) px(ctx, k, y, 1, 1, tint + (0.55 - k * 0.2) + ')'); }
      }
    });
  }

  /* ---------- 地表装饰 ---------- */
  function decor(kind, variant) {
    return fx('decor_' + kind, variant || 0, TILE, TILE, (ctx) => {
      const R = mulberry32(300 + kind.length * 53 + (variant || 0) * 17);
      const ox = 3 + ((R() * 8) | 0), oy = 5 + ((R() * 7) | 0);
      switch (kind) {
        case 'tuft': {
          const g = ['#4e7536', '#5c8a40', '#3f6329'];
          for (let i = 0; i < 5; i++) {
            const x = ox + i - 2, h = 2 + ((R() * 3) | 0);
            px(ctx, x, oy - h, 1, h + 1, g[(R() * 3) | 0]);
          }
          px(ctx, ox - 1, oy, 4, 1, 'rgba(0,0,0,0.18)');
          break;
        }
        case 'flower_r': case 'flower_y': {
          const pet = kind === 'flower_r' ? '#e0574a' : '#f0cf5a';
          const core = kind === 'flower_r' ? '#ffd3c8' : '#fff4c8';
          px(ctx, ox, oy - 3, 1, 4, '#3f6329');
          px(ctx, ox - 2, oy - 4, 2, 2, pet); px(ctx, ox + 1, oy - 4, 2, 2, pet);
          px(ctx, ox - 2, oy - 2, 2, 2, pet); px(ctx, ox + 1, oy - 2, 2, 2, pet);
          px(ctx, ox, oy - 3, 1, 1, core);
          break;
        }
        case 'pebble': {
          px(ctx, ox - 1, oy - 1, 4, 3, '#6b7076');
          px(ctx, ox - 1, oy - 1, 4, 1, '#868d94');
          px(ctx, ox, oy + 1, 3, 1, '#4c5157');
          break;
        }
        case 'mushroom': {
          px(ctx, ox, oy - 1, 1, 3, '#e8dcc0');
          px(ctx, ox - 2, oy - 3, 5, 2, '#c0392b');
          px(ctx, ox - 1, oy - 3, 1, 1, '#f2e6cf'); px(ctx, ox + 1, oy - 2, 1, 1, '#f2e6cf');
          break;
        }
        default: { // clover
          px(ctx, ox - 1, oy - 1, 2, 2, '#5c8a40'); px(ctx, ox + 1, oy - 1, 2, 2, '#5c8a40');
          px(ctx, ox - 1, oy + 1, 2, 2, '#4e7536'); px(ctx, ox + 1, oy + 1, 2, 2, '#4e7536');
        }
      }
    });
  }

  /* ---------- 物体 ---------- */
  const objCache = {};
  function obj(kind, variant) {
    const key = kind + '|' + (variant || 0);
    if (objCache[key]) return objCache[key];
    let c, ctx;
    switch (kind) {
      case 'tree': {
        c = nc(20, 26); ctx = c.getContext('2d');
        const R = mulberry32(7 + (variant || 0) * 91);
        px(ctx, 4, 18, 10, 3, 'rgba(0,0,0,0.22)');            // 树影
        px(ctx, 8, 15, 3, 10, '#4a331e');                     // 树干
        px(ctx, 8, 15, 1, 10, '#5f4527');
        if ((variant || 0) % 2 === 0) {
          // 阔叶树冠
          const greens = ['#2f4a22', '#3a5a29', '#476b31', '#547d3a'];
          for (let i = 0; i < 90; i++) {
            const x = 2 + (R() * 16) | 0, y = (R() * 18) | 0;
            const d = Math.hypot(x - 10, y - 9);
            if (d < 9) px(ctx, x, y, 2, 2, greens[(R() * 4) | 0]);
          }
          px(ctx, 5, 3, 5, 2, '#5d8a40');
        } else {
          // 针叶松树
          for (let t2 = 0; t2 < 5; t2++) {
            const cy = 1 + t2 * 4, half = 3 + t2 * 2;
            for (let x = 0; x < half * 2; x++) px(ctx, 10 - half + x, cy, 1, 4, (x + t2) % 2 ? '#2f4a22' : '#3a5a29');
            px(ctx, 10 - half, cy, half * 2, 1, '#466a30');
          }
          px(ctx, 8, 0, 4, 2, '#547d3a');
        }
        break;
      }
      case 'rock_big': {
        c = nc(18, 16); ctx = c.getContext('2d');
        px(ctx, 2, 12, 14, 3, 'rgba(0,0,0,0.22)');
        if ((variant || 0) % 2 === 0) {
          px(ctx, 2, 6, 14, 9, '#4a4f55');
          px(ctx, 4, 3, 10, 9, '#5c626a');
          px(ctx, 5, 4, 5, 4, '#6f777f');
          px(ctx, 4, 11, 9, 3, '#3d4247');
          px(ctx, 5, 4, 3, 1, '#8a929a');
        } else {
          px(ctx, 2, 8, 5, 7, '#50555b'); px(ctx, 9, 5, 7, 10, '#5c626a');
          px(ctx, 10, 6, 4, 3, '#71797f'); px(ctx, 3, 10, 3, 3, '#454a50');
        }
        break;
      }
      case 'safe': {
        const opened = variant === 1;
        c = nc(16, 16); ctx = c.getContext('2d');
        px(ctx, 2, 14, 12, 2, 'rgba(0,0,0,0.28)');
        px(ctx, 2, 3, 12, 11, '#565d64');                    // 箱体
        px(ctx, 2, 3, 12, 1, '#7b848c');
        px(ctx, 2, 13, 12, 1, '#3a3f45');
        px(ctx, 3, 4, 2, 9, '#6b737b');
        px(ctx, 4, 5, 9, 8, opened ? '#1b1a17' : '#454b51'); // 门面
        px(ctx, 4, 5, 9, 1, opened ? '#000' : '#5b626a');
        // 金库转盘
        px(ctx, 9, 7, 3, 3, '#e7c86a');
        px(ctx, 10, 8, 1, 1, '#8a5a2a');
        px(ctx, 4, 11, 8, 1, '#e7c86a');
        if (opened) px(ctx, 4, 5, 9, 8, 'rgba(0,0,0,0.4)');
        else { px(ctx, 4, 5, 2, 1, '#c9d2da'); }
        break;
      }
      case 'crate': {
        c = nc(14, 14); ctx = c.getContext('2d');
        px(ctx, 1, 12, 12, 2, 'rgba(0,0,0,0.25)');
        px(ctx, 1, 2, 12, 11, '#7a5a34');
        px(ctx, 1, 2, 12, 1, '#96733f');
        px(ctx, 1, 12, 12, 1, '#5b4225');
        px(ctx, 2, 2, 1, 11, '#8f6d40'); px(ctx, 11, 2, 1, 11, '#5b4225');
        px(ctx, 1, 2, 12, 1, '#a5834a');
        px(ctx, 3, 2, 1, 11, '#5b4225'); px(ctx, 10, 2, 1, 11, '#5b4225');
        px(ctx, 1, 6, 12, 1, '#5b4225');
        px(ctx, 2, 3, 2, 1, '#c9a25f'); px(ctx, 2, 10, 1, 1, '#c9a25f');
        break;
      }
      case 'extract': {
        c = nc(20, 20); ctx = c.getContext('2d');
        px(ctx, 2, 2, 16, 16, '#1d3524');
        px(ctx, 3, 3, 14, 14, '#2f5a3c');
        px(ctx, 3, 3, 14, 1, '#417a52');
        px(ctx, 3, 16, 14, 1, '#1d3524');
        // 撤离箭头
        const yel = '#e7c86a', yelHi = '#fff2c4';
        px(ctx, 9, 5, 2, 10, yel);
        px(ctx, 6, 7, 2, 2, yel); px(ctx, 7, 6, 2, 2, yel);
        px(ctx, 12, 7, 2, 2, yel); px(ctx, 11, 6, 2, 2, yel);
        px(ctx, 9, 5, 1, 10, yelHi);
        break;
      }
      default: c = nc(16, 16); ctx = c.getContext('2d'); px(ctx, 0, 0, 16, 16, '#f0f');
    }
    objCache[key] = c;
    return c;
  }

  /* ---------- 特效 ---------- */
  function slash(type, frame) {
    return fx('slash_' + type, frame, 48, 48, (ctx) => {
      const st = KNIVES[type];
      const cx = 13, cy = 24;
      const t = frame / 2;
      const a0 = st.arc[0];
      const a1 = st.arc[0] + (st.arc[1] - st.arc[0]) * (0.4 + 0.6 * t);
      const r = 15 + t * 6;
      for (let i = 0; i <= 34; i++) {
        const a = a0 + (a1 - a0) * (i / 34);
        const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
        px(ctx, x - 2, y - 2, 4, 4, st.arcColor);
        px(ctx, x - 1, y - 1, 2, 2, st.arcCore);
      }
      for (let i = 0; i <= 26; i++) {
        const a = a0 + (a1 - a0) * (i / 26);
        const x = cx + Math.cos(a) * (r + 1), y = cy + Math.sin(a) * (r + 1);
        px(ctx, x, y, 1, 1, st.arcCore);
      }
    });
  }
  function bomb(frame) {
    return fx('bomb', frame, 8, 8, (ctx) => {
      px(ctx, 1, 3, 6, 4, '#23262a');
      px(ctx, 2, 2, 4, 6, '#2f3338');
      px(ctx, 2, 2, 2, 2, '#4a5058');
      px(ctx, 3, 1, 2, 1, '#8a5a2a');
      const s = frame % 2;
      px(ctx, 5 + s, 0, 1, 1, '#ffd873');
    });
  }
  function explosion(frame) {
    return fx('explo', frame, 40, 40, (ctx) => {
      const cx = 20, cy = 20;
      const p = frame / 3;
      const r = 5 + p * 15;
      const cols = ['#fff2c4', '#ffb347', '#e8642a', '#a33a14'];
      for (let ring = 0; ring < 4; ring++) {
        const rr = r - ring * 3.4;
        if (rr <= 0) continue;
        for (let i = 0; i < 72; i++) {
          const a = (i / 72) * Math.PI * 2;
          const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
          if ((i + ring * 7 + frame) % 2 === 0) px(ctx, x, y, 1, 1, cols[ring]);
        }
      }
    });
  }
  function smoke(frame) {
    return fx('smoke', frame, 72, 72, (ctx) => {
      const R = mulberry32(55 + frame * 13);
      for (let i = 0; i < 200; i++) {
        const a = R() * Math.PI * 2, d = R() * 30;
        const x = 36 + Math.cos(a) * d, y = 36 + Math.sin(a) * d;
        const g = (R() * 44 + 88) | 0;
        px(ctx, x, y, 2, 2, 'rgba(' + g + ',' + g + ',' + (g + 6) + ',0.68)');
      }
    });
  }
  function heal(frame) {
    return fx('heal', frame, 28, 28, (ctx) => {
      const c = '#5fe08a', c2 = '#b9ffd0';
      const s = frame;
      px(ctx, 12, 5 - s, 4, 18, c);
      px(ctx, 5 - s, 12, 18, 4, c);
      px(ctx, 13, 7 - s, 2, 14, c2);
      px(ctx, 7 - s, 13, 14, 2, c2);
    });
  }
  function sneeze(frame) {
    return fx('sneeze', frame, 44, 26, (ctx) => {
      const R = mulberry32(9 + frame * 7);
      const spread = 0.3 + frame * 0.22;
      for (let i = 0; i < 80; i++) {
        const d = R() * 32;
        const a = (R() - 0.5) * spread * 2;
        const x = 6 + Math.cos(a) * d, y = 13 + Math.sin(a) * d * 1.1;
        const c = i % 3 === 0 ? '#b9ffd0' : '#7fe0a0';
        px(ctx, x, y, 2, 2, c);
      }
    });
  }
  // 命中火花
  function spark(frame) {
    return fx('spark', frame, 12, 12, (ctx) => {
      const R = mulberry32(21 + frame * 5);
      const c = frame === 0 ? '#fff2c4' : '#ffb347';
      px(ctx, 5, 5, 2, 2, '#ffffff');
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + R();
        const d = 2 + R() * 4;
        px(ctx, 6 + Math.cos(a) * d, 6 + Math.sin(a) * d, 1, 1, c);
      }
    });
  }
  // 走动尘土
  function dust(frame) {
    return fx('dust', frame, 8, 8, (ctx) => {
      const R = mulberry32(41 + frame * 3);
      const g = 150 + frame * 10;
      for (let i = 0; i < 6; i++) px(ctx, 2 + R() * 4, 4 + R() * 2, 1, 1, 'rgba(' + g + ',' + (g - 20) + ',' + (g - 50) + ',0.5)');
    });
  }
  function particle() { return fx('dump', 0, 2, 2, (c) => px(c, 0, 0, 2, 2, '#fff')); }

  return {
    CW, CH, ANCHOR, BODY, PAL, KNIVES,
    getChar, knifeIcon, tile, trans, decor, obj, slash, bomb, explosion, smoke, heal, sneeze, spark, dust, particle,
    px, line, nc
  };
})();
