/* ============================================================
   game.js — 主循环 / 状态机 / 相机 / 渲染 / HUD
   Game 对象本身即“世界(world)”，供 combat / skills / ai 调用
   ============================================================ */
const Game = {
  state: 'menu',
  canvas: null, ctx: null,
  time: 0, mode: null,
  entities: [], player: null, projectiles: [], smokes: [], fx: [],
  cam: { x: 0, y: 0, w: 480, h: 270, zoom: 1, zi: 1 },
  shakeT: 0, shakeMag: 0,
  showMinimap: true,
  runSeed: 0,

  init(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;
    this.buildOverlay();
    Input.init(canvas);
    requestAnimationFrame((t) => this.loop(t));
  },

  // 预生成氛围层：轻扫描线 + 柔和暗角（每帧整屏叠加，营造 CRT 复古观感）
  buildOverlay() {
    const W = CONFIG.Render.W, H = CONFIG.Render.H;
    const c = Pixels.nc(W, H), g = c.getContext('2d');
    g.fillStyle = 'rgba(0,0,0,0.055)';
    for (let y = 0; y < H; y += 3) g.fillRect(0, y, W, 1);
    const rg = g.createRadialGradient(W / 2, H / 2, H * 0.44, W / 2, H / 2, H * 0.92);
    rg.addColorStop(0, 'rgba(0,0,0,0)');
    rg.addColorStop(0.7, 'rgba(4,9,6,0.16)');
    rg.addColorStop(1, 'rgba(3,6,4,0.40)');
    g.fillStyle = rg; g.fillRect(0, 0, W, H);
    this.overlay = c;
  },

  /* -------------------- 开局匹配 -------------------- */
  startMatch() {
    const sel = UI.selection;
    const mode = CONFIG.Modes[sel.mode];
    this.mode = mode;
    this.runSeed = (Math.random() * 1e9) | 0;
    GameMap.generate(this.runSeed, mode);
    this.buildRun();
    const primary = GameMap.safeList.filter(s => s.primary).map(s => s.tx + ',' + s.ty).join(' / ');
    const info = {
      safeTags: primary || '—',
      extractNote: mode.extractAlways ? '撤离点：<b>随时可撤离</b>' : '撤离点：<b>限时 ' + mode.timeLimit + ' 秒</b>'
    };
    this.state = 'matching';
    UI.runMatching(mode, info, () => this.startPlaying());
  },

  buildRun() {
    const sel = UI.selection;
    const mode = this.mode;
    const agent = Characters.get(sel.agent);
    this.entities = []; this.projectiles = []; this.smokes = []; this.fx = [];
    this.time = 0;

    // 玩家
    const sp = GameMap.spawn;
    const p = new Player({
      x: sp.x, y: sp.y, team: 'player', role: 'player',
      hp: Math.round(CONFIG.Player.HP * agent.hpMul), speed: CONFIG.Player.SPEED * agent.speedMul,
      spriteKind: agent.kind, weapon: sel.weapon, name: agent.name,
      skills: agent.skills, facing: Math.PI / 2
    });
    this.player = p; this.entities.push(p);
    p.onDeath = () => this.endRun(false);

    // AI 队友（另一名干员）
    const other = sel.agent === 'rex' ? 'coat' : 'rex';
    const oa = Characters.get(other);
    for (let i = 0; i < mode.allyCount; i++) {
      const a = new Ally({
        x: sp.x - 22 + i * 6, y: sp.y + 14, team: 'player', role: 'ally',
        hp: CONFIG.Ally.HP, speed: CONFIG.Ally.SPEED,
        spriteKind: 'ally_' + oa.kind, weapon: 'reshape', name: oa.name,
        facing: Math.PI / 2
      });
      a.dmg = CONFIG.Ally.DMG;
      this.entities.push(a);
    }

    // 敌人
    let idx = 0;
    for (let i = 0; i < mode.enemyCount; i++) {
      const s = GameMap.enemySpawns[idx % GameMap.enemySpawns.length]; idx++;
      const jitter = { x: s.x + (Math.random() - 0.5) * 22, y: s.y + (Math.random() - 0.5) * 22 };
      if (GameMap.hit(jitter.x, jitter.y, 6)) { jitter.x = s.x; jitter.y = s.y; }
      const elite = Math.random() < mode.eliteChance;
      const e = new Enemy({
        x: jitter.x, y: jitter.y, team: 'enemy', role: 'enemy',
        hp: Math.round(CONFIG.Enemy.HP * mode.enemyTier * (elite ? CONFIG.Enemy.ELITE_HP_MUL : 1)),
        speed: CONFIG.Enemy.SPEED * (elite ? CONFIG.Enemy.ELITE_SPEED_MUL : 1),
        spriteKind: elite ? 'elite' : 'foe', weapon: 'blackmerchant', name: elite ? '精锐敌人' : '敌人',
        facing: Math.random() * Math.PI * 2
      });
      e.dmg = Math.round(CONFIG.Enemy.DMG * mode.enemyTier * (elite ? CONFIG.Enemy.ELITE_DMG_MUL : 1));
      e.elite = elite;
      e.pendingHit = 0; e.patrolT = 0; e.patrolIdle = 0;
      const mSelf = this;
      e.onDeath = () => {
        const v = Math.round((elite ? 120 : 60) * mSelf.mode.lootMul);
        mSelf.player.loot += v;
        mSelf.fx.push({ k: 'text', x: e.x, y: e.y - 16, t: 0, ttl: 0.9, txt: '击杀 +' + v, color: '#e7c86a' });
      };
      this.entities.push(e);
    }
    // 相机
    this.cam.zi = 1; this.cam.zoom = CONFIG.Render.ZOOMS[1];
  },

  startPlaying() {
    this.state = 'playing';
    UI.hideAll();
  },

  shake(m) { this.shakeT = 0.18; this.shakeMag = m; },

  /* -------------------- 结束 / 暂停 -------------------- */
  endRun(win) {
    if (this.state !== 'playing') return;
    this.state = 'result';
    const p = this.player;
    const loot = Math.round(p.loot);
    const gain = win ? Math.round(loot * this.mode.rewardBonus) : 0;
    UI.meta.assets += gain;
    if (win) UI.meta.extracts++;
    UI.save(); UI.refreshMeta();
    const t = Math.floor(this.time);
    const timeStr = Math.floor(t / 60) + '分' + String(t % 60).padStart(2, '0') + '秒';
    UI.showResult({
      win,
      modeLabel: this.mode.label,
      safeOpened: p.safeOpened, safeTotal: GameMap.safeList.length,
      loot: loot, bonus: this.mode.rewardBonus,
      gain: win ? gain : -loot,
      assets: UI.meta.assets, timeStr
    });
  },
  resume() { if (this.state === 'paused') { this.state = 'playing'; UI.hideAll(); } },
  abort() { if (this.state === 'paused') { this.state = 'playing'; this.endRun(true); } },
  restart() { this.state = 'menu'; UI.show('main'); },

  /* -------------------- 主循环 -------------------- */
  loop(ts) {
    const now = ts / 1000;
    let dt = this._last ? now - this._last : 0;
    this._last = now;
    dt = Math.min(dt, 0.05);

    if (this.state === 'playing') this.update(dt);
    this.render();
    Input.postUpdate();
    requestAnimationFrame((t) => this.loop(t));
  },

  update(dt) {
    this.time += dt;
    if (this.state === 'playing') {
      // 视角
      if (Input.justPressed('KeyR')) { this.cam.zi = (this.cam.zi + 1) % CONFIG.Render.ZOOMS.length; this.cam.zoom = CONFIG.Render.ZOOMS[this.cam.zi]; }
      if (Input.justPressed('KeyM')) this.showMinimap = !this.showMinimap;
      if (Input.justPressed('Escape')) { this.state = 'paused'; UI.show('pause'); return; }
    }

    // 限时撤离（机密行动）
    if (!this.mode.extractAlways && this.mode.timeLimit > 0) {
      if (this.time >= this.mode.timeLimit) { this.fx.push({ k: 'text', x: this.player.x, y: this.player.y - 20, t: 0, ttl: 1.2, txt: '超时失联!', color: '#d0503c' }); this.endRun(false); return; }
    }

    // 玩家
    this.player.aim = this.screenToWorld(Input.mouse.x, Input.mouse.y);
    this.player.update(dt, this);

    // 其它实体
    for (const e of this.entities) {
      if (e === this.player) continue;
      if (e.dead) { e.updateBase(dt); continue; }
      if (e.think) e.think(dt, this);
      e.updateBase(dt);
    }

    // 走动尘土
    for (const e of this.entities) {
      if (e.dead || e.pose !== 'walk') continue;
      if (Math.random() > dt * 7) continue;
      this.fx.push({ k: 'sprite', img: Pixels.dust(Math.floor(performance.now() / 120) % 2), x: e.x + (Math.random() - 0.5) * 4, y: e.y + 3, t: 0, ttl: 0.35, rot: 0, anchor: 'center' });
    }

    Projectiles.update(dt, this);

    // 烟雾
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const s = this.smokes[i];
      s.t += dt;
      s.r = Math.min(s.maxR, s.r + dt * 90);
      if (s.t > s.ttl) { s.r -= dt * 60; if (s.r <= 0) this.smokes.splice(i, 1); }
    }

    // 特效
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i];
      f.t += dt;
      if (f.k === 'blood') { f.x += f.vx * dt; f.y += f.vy * dt; f.vy += 240 * dt; f.vx *= 0.96; }
      const gone = f.t > f.ttl;
      if (gone) this.fx.splice(i, 1);
    }

    // 相机
    this.cam.w = CONFIG.Render.W / this.cam.zoom;
    this.cam.h = CONFIG.Render.H / this.cam.zoom;
    const tx = this.player.x - this.cam.w / 2, ty = this.player.y - this.cam.h / 2;
    this.cam.x += (tx - this.cam.x) * Math.min(1, dt * 9);
    this.cam.y += (ty - this.cam.y) * Math.min(1, dt * 9);
    this.cam.x = Math.max(0, Math.min(GameMap.W * 16 - this.cam.w, this.cam.x));
    this.cam.y = Math.max(0, Math.min(GameMap.H * 16 - this.cam.h, this.cam.y));

    if (this.shakeT > 0) this.shakeT -= dt;
  },

  screenToWorld(sx, sy) {
    return { x: this.cam.x + sx / this.cam.zoom, y: this.cam.y + sy / this.cam.zoom };
  },

  /* -------------------- 渲染 -------------------- */
  render() {
    const ctx = this.ctx, W = CONFIG.Render.W, H = CONFIG.Render.H;
    ctx.imageSmoothingEnabled = false;
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    // 菜单 / 匹配 / 结算：动态像素背景
    if (this.state === 'menu' || this.state === 'matching' || this.state === 'result') {
      this.drawMenuBg(ctx);
      return;
    }

    ctx.fillStyle = '#0a0f08';
    ctx.fillRect(0, 0, W, H);
    if (!this.mode || !this.player) return;

    ctx.save();
    let ox = 0, oy = 0;
    if (this.shakeT > 0) { ox = (Math.random() - 0.5) * this.shakeMag; oy = (Math.random() - 0.5) * this.shakeMag; }
    ctx.scale(this.cam.zoom, this.cam.zoom);
    ctx.translate(-Math.round(this.cam.x) + ox, -Math.round(this.cam.y) + oy);

    GameMap.render(ctx, this.cam);
    GameMap.renderObjects(ctx, this.cam);
    this.drawSafes(ctx);
    this.drawExtracts(ctx);
    this.drawSmokes(ctx);
    this.drawEntities(ctx);
    this.drawProjectiles(ctx);
    this.drawFx(ctx);
    ctx.restore();

    this.drawAtmosphere(ctx);
    if (this.state === 'playing' || this.state === 'paused') this.drawHUD(ctx);
  },

  // 氛围层：暖色调 + 扫描线暗角
  drawAtmosphere(ctx) {
    const W = CONFIG.Render.W, H = CONFIG.Render.H;
    ctx.fillStyle = 'rgba(255,170,88,0.055)';
    ctx.fillRect(0, 0, W, H);
    if (this.overlay) ctx.drawImage(this.overlay, 0, 0);
  },

  // 菜单动态像素背景：暮色长弓溪谷剪影
  drawMenuBg(ctx) {
    const W = CONFIG.Render.W, H = CONFIG.Render.H, t = performance.now() / 1000;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#14241a');
    g.addColorStop(0.5, '#22391f');
    g.addColorStop(1, '#33512f');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    // 月光
    const mg = ctx.createRadialGradient(W * 0.72, H * 0.26, 3, W * 0.72, H * 0.26, 120);
    mg.addColorStop(0, 'rgba(214,238,196,0.34)');
    mg.addColorStop(1, 'rgba(214,238,196,0)');
    ctx.fillStyle = mg; ctx.fillRect(0, 0, W, H);
    Pixels.px(ctx, W * 0.72 - 7, H * 0.26 - 7, 14, 14, 'rgba(232,246,214,0.92)');
    Pixels.px(ctx, W * 0.72 - 4, H * 0.26 - 8, 12, 16, 'rgba(190,218,172,0.32)');

    // 星点 / 萤火（闪烁）
    for (let i = 0; i < 46; i++) {
      const x = (i * 137 + 29) % W, y = (i * 61 + 17) % (H * 0.6);
      const a = 0.25 + 0.6 * Math.abs(Math.sin(t * 1.3 + i * 1.7));
      Pixels.px(ctx, x, y, 1, 1, 'rgba(206,228,182,' + a.toFixed(2) + ')');
    }

    // 远山
    ctx.fillStyle = '#203524';
    for (let x = 0; x < W; x++) {
      const y = H * 0.55 - Math.sin(x * 0.014) * 16 - Math.sin(x * 0.045 + 1.3) * 8;
      ctx.fillRect(x, y, 1, H * 0.7 - y);
    }
    // 近树林剪影
    ctx.fillStyle = '#152a1c';
    for (let x = 0; x < W; x += 3) {
      const hh = 10 + Math.abs(Math.sin(x * 0.09 + 2.1)) * 22;
      const y = H * 0.72 - hh;
      ctx.fillRect(x, y, 3, H * 0.72 - y + 4);
    }
    // 地面
    ctx.fillStyle = '#122417';
    ctx.fillRect(0, H * 0.72, W, H * 0.28);
    ctx.fillStyle = 'rgba(96,152,88,0.28)';
    ctx.fillRect(0, H * 0.72, W, 2);

    // 飘动的浮尘
    for (let i = 0; i < 22; i++) {
      const x = (i * 71 + t * 8) % W;
      const y = H * 0.6 + ((i * 53) % (H * 0.3)) + Math.sin(t + i) * 3;
      Pixels.px(ctx, x, y, 1, 1, 'rgba(180,210,150,0.18)');
    }

    if (this.overlay) ctx.drawImage(this.overlay, 0, 0);
  },

  drawSafes(ctx) {
    for (const s of GameMap.safeList) {
      const x = s.tx * 16, y = s.ty * 16;
      ctx.drawImage(Pixels.obj('safe', s.looted ? 1 : 0), x, y);
      if (s.primary && !s.looted) {
        const t = performance.now() / 300;
        const a = 0.4 + Math.sin(t) * 0.25;
        ctx.globalAlpha = a; Pixels.px(ctx, x + 2, y + 2, 12, 12, '#e7c86a'); ctx.globalAlpha = 1;
      }
    }
    for (const c of GameMap.crateList) ctx.drawImage(Pixels.obj('crate'), c.tx * 16 + 1, c.ty * 16 + 1);
  },

  drawExtracts(ctx) {
    for (const e of GameMap.extractList) {
      const t = performance.now() / 400;
      const s = Math.sin(t) * 0.12 + 0.9;
      ctx.globalAlpha = 0.85;
      ctx.drawImage(Pixels.obj('extract'), e.wx - 9, e.wy - 9);
      ctx.globalAlpha = 0.25 + Math.sin(t * 2) * 0.12;
      Pixels.px(ctx, e.wx - 14, e.wy - 14, 28, 28, '#76c442');
      ctx.globalAlpha = 1;
    }
  },

  drawSmokes(ctx) {
    for (const s of this.smokes) {
      const fr = Math.floor(performance.now() / 160) % 4;
      const img = Pixels.smoke(fr);
      const sc = (s.r * 2) / 64;
      ctx.globalAlpha = Math.min(0.82, s.r / 24);
      ctx.save(); ctx.translate(s.x, s.y); ctx.scale(sc, sc);
      ctx.drawImage(img, -32, -32); ctx.restore();
      ctx.globalAlpha = 1;
    }
  },

  drawProjectiles(ctx) {
    for (const p of this.projectiles) {
      const x = p.x + (p.tx - p.x) * (p.t / p.dur);
      const y = p.y + (p.ty - p.y) * (p.t / p.dur) - p.z;
      if (p.type === 'bomb') Pixels.px(ctx, x - 1, y - 1, 3, 3, '#23262a'), Pixels.px(ctx, x, y, 2, 2, '#ffd873');
      else Pixels.px(ctx, x - 1, y - 1, 3, 3, '#b9c4cf');
    }
  },

  drawFx(ctx) {
    for (const f of this.fx) {
      if (f.t < 0) continue;
      const k = f.t / f.ttl;
      switch (f.k) {
        case 'blood':
          ctx.globalAlpha = 1 - k; Pixels.px(ctx, f.x, f.y, 2, 2, '#c0392b'); ctx.globalAlpha = 1; break;
        case 'text':
          ctx.globalAlpha = 1 - k; ctx.fillStyle = f.color; ctx.font = '8px "Courier New", monospace'; ctx.textAlign = 'center';
          ctx.fillText(f.txt, f.x, f.y - k * 12); ctx.globalAlpha = 1; ctx.textAlign = 'left'; break;
        case 'sprite': {
          const img = f.img; ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot || 0);
          ctx.globalAlpha = 1 - k * 0.5;
          ctx.drawImage(img, -img.width / 2, -img.height / 2); ctx.restore(); ctx.globalAlpha = 1; break;
        }
        case 'ring': {
          ctx.globalAlpha = 1 - k; ctx.strokeStyle = f.color; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(f.x, f.y, f.r * (0.3 + k * 0.9), 0, Math.PI * 2); ctx.stroke();
          ctx.globalAlpha = 1; break;
        }
      }
    }
  },

  drawEntities(ctx) {
    const list = this.entities.slice().sort((a, b) => a.y - b.y);
    for (const e of list) {
      // 脚下阵营环（增强辨识度）
      if (!e.dead) {
        const col = e.team === 'enemy'
          ? (e.elite ? '#ff8a4a' : '#d0503c')
          : (e.role === 'player' ? '#e7c86a' : '#7fd0ff');
        ctx.save();
        ctx.globalAlpha = 0.42;
        ctx.strokeStyle = col; ctx.lineWidth = 1.5;
        ctx.translate(e.x, e.y + 2); ctx.scale(1, 0.42);
        ctx.beginPath(); ctx.arc(0, 0, 8, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
      e.draw(ctx);
      // 血条
      if (!e.dead && e !== this.player) {
        const w = 18, x = Math.round(e.x - w / 2), y = Math.round(e.y - 23);
        Pixels.px(ctx, x - 1, y - 1, w + 2, 5, 'rgba(0,0,0,0.75)');
        Pixels.px(ctx, x, y, w, 3, '#2a1512');
        const col = e.team === 'enemy' ? '#d0503c' : '#76c442';
        Pixels.px(ctx, x, y, w * Math.max(0, e.hp / e.maxHp), 3, col);
        Pixels.px(ctx, x, y, w * Math.max(0, e.hp / e.maxHp), 1, e.team === 'enemy' ? '#ff8a7a' : '#a6e86a');
      }
    }
    // 玩家准星
    const p = this.player;
    if (!p.dead) {
      const mx = p.aim.x, my = p.aim.y;
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = '#cfe6b8'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(mx, my, 6, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 0.5;
      ctx.beginPath(); ctx.arc(mx, my, 9, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
      Pixels.px(ctx, mx - 1, my - 1, 2, 2, '#e7c86a');
      Pixels.px(ctx, mx - 4, my, 1, 1, '#cfe6b8'); Pixels.px(ctx, mx + 3, my, 1, 1, '#cfe6b8');
      Pixels.px(ctx, mx, my - 4, 1, 1, '#cfe6b8'); Pixels.px(ctx, mx, my + 3, 1, 1, '#cfe6b8');
    }
  },

  /* -------------------- HUD -------------------- */
  drawHUD(ctx) {
    const p = this.player, U = CONFIG.UI, W = CONFIG.Render.W;
    ctx.font = '7px "Courier New", monospace';

    // 左上：生命 / 体力
    this.panel(ctx, 6, 6, 116, 28);
    ctx.fillStyle = U.text;
    ctx.fillText('HP ' + Math.ceil(p.hp) + ' / ' + p.maxHp, 12, 15);
    ctx.fillStyle = U.dim;
    ctx.fillText('STA', 12, 30);
    this.bar(ctx, 12, 17, 104, 7, p.hp / p.maxHp, U.hp, U.hpBg);
    this.bar(ctx, 28, 27, 88, 4, p.stamina / CONFIG.Player.STAMINA, U.stamina, U.staminaBg);

    // 顶部中央：目标 / 战利品
    this.panel(ctx, W / 2 - 104, 4, 208, 24);
    const pri = GameMap.safeList.find(s => s.primary && !s.looted);
    ctx.fillStyle = U.gold; ctx.textAlign = 'center';
    let hint = '全部保险点位已搜刮 · 前往撤离点';
    if (pri) {
      const dx = pri.tx * 16 + 8 - p.x, dy = pri.ty * 16 + 8 - p.y;
      const arrow = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? '→' : '←') : (dy > 0 ? '↓' : '↑');
      hint = '目标保险点位 ' + arrow + ' ' + Math.round(Math.hypot(dx, dy) / 16) + ' 格';
    }
    ctx.fillText(hint, W / 2, 15);
    ctx.fillStyle = U.text; ctx.fillText('战利品 ¥ ' + Math.round(p.loot), W / 2, 25);
    ctx.textAlign = 'left';

    // 右上：计时 / 视角
    this.panel(ctx, W - 124, 6, 118, 28);
    ctx.textAlign = 'right';
    if (this.mode.extractAlways) { ctx.fillStyle = U.text; ctx.fillText('用时 ' + this.fmt(this.time), W - 12, 16); }
    else {
      const rem = Math.max(0, this.mode.timeLimit - this.time);
      ctx.fillStyle = rem < 30 ? U.danger : U.gold;
      ctx.fillText('撤离 ' + this.fmt(rem), W - 12, 16);
    }
    ctx.fillStyle = U.dim; ctx.fillText('视角[' + CONFIG.Render.ZOOM_NAMES[this.cam.zi] + '] R', W - 12, 28);
    ctx.textAlign = 'left';

    // 左下：技能槽
    for (let i = 0; i < p.skills.length; i++) {
      const s = p.skills[i], sk = Skills[s.id];
      const x = 8 + i * 40, y = 232, w = 34, h = 30;
      this.panel(ctx, x, y, w, h);
      Pixels.px(ctx, x + 4, y + 5, 12, 12, '#060b06');
      Pixels.px(ctx, x + 5, y + 6, 10, 10, sk.icon);
      Pixels.px(ctx, x + 5, y + 6, 10, 3, 'rgba(255,255,255,0.28)');
      // 技能符号
      const sym = s.id === 'heal' ? '+' : s.id === 'bomb' ? 'o' : s.id === 'smoke' ? '*' : '~';
      ctx.fillStyle = '#0b1109'; ctx.textAlign = 'center'; ctx.font = 'bold 7px "Courier New", monospace';
      ctx.fillText(sym, x + 10, y + 15);
      ctx.textAlign = 'left'; ctx.font = '7px "Courier New", monospace';
      ctx.fillStyle = U.text; ctx.fillText(sk.name, x + 3, y + 27);
      ctx.fillStyle = U.dim; ctx.textAlign = 'right'; ctx.fillText(sk.key, x + w - 4, y + 27); ctx.textAlign = 'left';
      if (s.timer > 0) {
        const hh = (h - 2) * (s.timer / s.cd);
        ctx.globalAlpha = 0.62; Pixels.px(ctx, x + 1, y + 1, w - 2, hh, '#04070a'); ctx.globalAlpha = 1;
      }
    }

    // 小地图
    if (this.showMinimap) this.drawMinimap(ctx);

    // 搜刮 / 撤离进度
    if (p.interact) {
      const it = p.interact;
      const total = it.kind === 'extract' ? 2.0 : CONFIG.Player.INTERACT_TIME;
      this.panel(ctx, W / 2 - 52, 190, 104, 26);
      ctx.fillStyle = U.text; ctx.textAlign = 'center'; ctx.font = '7px "Courier New", monospace';
      ctx.fillText(it.kind === 'extract' ? '撤离中…' : '搜刮保险箱…', W / 2, 200);
      this.bar(ctx, W / 2 - 44, 205, 88, 7, it.t / total, U.skill, '#0b1109');
      ctx.textAlign = 'left';
    }
  },

  panel(ctx, x, y, w, h) {
    ctx.fillStyle = 'rgba(7,13,7,0.74)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(60,90,51,0.95)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fillRect(x + 1, y + 1, w - 2, 1);
  },

  drawMinimap(ctx) {
    const tw = 2, mw = GameMap.W * tw, mh = GameMap.H * tw;
    const x0 = CONFIG.Render.W - mw - 8, y0 = 42;
    this.panel(ctx, x0 - 3, y0 - 3, mw + 6, mh + 6);
    for (let ty = 0; ty < GameMap.H; ty++)
      for (let tx = 0; tx < GameMap.W; tx++) {
        const t = GameMap.get(tx, ty);
        const col = t === TILE.WATER ? '#22456a' : t === TILE.WALL ? '#6a5a44' : t === TILE.FLOOR ? '#7a6b4a' : t === TILE.PATH ? '#6b5238' : t === TILE.DIRT ? '#5a442c' : '#33501f';
        Pixels.px(ctx, x0 + tx * tw, y0 + ty * tw, tw, tw, col);
      }
    // 撤离点
    for (const e of GameMap.extractList) { Pixels.px(ctx, x0 + e.tx * tw - 1, y0 + e.ty * tw - 1, 3, 3, '#0d1a10'); Pixels.px(ctx, x0 + e.tx * tw - 1, y0 + e.ty * tw - 1, 3, 3, '#76c442'); }
    // 主目标保险
    for (const s of GameMap.safeList) if (s.primary && !s.looted) { Pixels.px(ctx, x0 + s.tx * tw - 1, y0 + s.ty * tw - 1, 3, 3, '#e7c86a'); }
    // 敌人（警觉或靠近才显示）
    for (const e of this.entities) {
      if (e.dead || e.team !== 'enemy') continue;
      if (!e.alerted && Math.hypot(e.x - this.player.x, e.y - this.player.y) > 150) continue;
      Pixels.px(ctx, x0 + (e.x / 16) * tw - 1, y0 + (e.y / 16) * tw - 1, 3, 3, '#d0503c');
    }
    // 队友
    for (const e of this.entities) if (!e.dead && e.role === 'ally') Pixels.px(ctx, x0 + (e.x / 16) * tw - 1, y0 + (e.y / 16) * tw - 1, 3, 3, '#7fd0ff');
    // 玩家
    Pixels.px(ctx, x0 + (this.player.x / 16) * tw - 1, y0 + (this.player.y / 16) * tw - 1, 3, 3, '#ffffff');
  },

  bar(ctx, x, y, w, h, r, col, bg) {
    r = Math.max(0, Math.min(1, r));
    ctx.fillStyle = '#000'; ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = bg; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = col; ctx.fillRect(x, y, w * r, h);
    if (r > 0) { ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(x, y, w * r, 1); }
  },

  fmt(s) {
    s = Math.max(0, Math.floor(s));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
};
