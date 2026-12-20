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
    Input.init(canvas);
    requestAnimationFrame((t) => this.loop(t));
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
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0a0f08';
    ctx.fillRect(0, 0, CONFIG.Render.W, CONFIG.Render.H);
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

    if (this.state === 'playing' || this.state === 'paused') this.drawHUD(ctx);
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
      e.draw(ctx);
      // 血条
      if (!e.dead && e !== this.player) {
        const w = 18, x = e.x - w / 2, y = e.y - 22;
        Pixels.px(ctx, x - 1, y - 1, w + 2, 4, '#000');
        Pixels.px(ctx, x, y, w, 2, '#3a1512');
        Pixels.px(ctx, x, y, w * Math.max(0, e.hp / e.maxHp), 2, e.team === 'enemy' ? '#d0503c' : '#76c442');
      }
    }
    // 玩家准星
    const p = this.player;
    if (!p.dead) {
      const mx = p.aim.x, my = p.aim.y;
      ctx.strokeStyle = '#cfe6b8'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(mx, my, 5, 0, Math.PI * 2); ctx.stroke();
      Pixels.px(ctx, mx - 1, my - 1, 2, 2, '#e7c86a');
    }
  },

  /* -------------------- HUD -------------------- */
  drawHUD(ctx) {
    const p = this.player, U = CONFIG.UI, W = CONFIG.Render.W;
    // 生命
    this.bar(ctx, 8, 8, 96, 8, p.hp / p.maxHp, U.hp, U.hpBg);
    ctx.fillStyle = U.text; ctx.font = '7px "Courier New", monospace';
    ctx.fillText('HP ' + Math.ceil(p.hp) + '/' + p.maxHp, 10, 15);
    // 体力
    this.bar(ctx, 8, 18, 96, 5, p.stamina / CONFIG.Player.STAMINA, U.stamina, U.staminaBg);

    // 技能
    for (let i = 0; i < p.skills.length; i++) {
      const s = p.skills[i], sk = Skills[s.id];
      const x = 8 + i * 40, y = 232;
      Pixels.px(ctx, x, y, 34, 30, '#000');
      Pixels.px(ctx, x + 1, y + 1, 32, 28, '#0b1109');
      Pixels.px(ctx, x + 1, y + 1, 32, 28, sk.icon + '22');
      Pixels.px(ctx, x + 2, y + 2, 4, 4, sk.icon);
      ctx.fillStyle = U.text; ctx.font = '7px "Courier New", monospace';
      ctx.fillText(sk.name, x + 4, y + 20);
      ctx.fillStyle = U.dim; ctx.fillText('[' + sk.key + ']', x + 22, y + 20);
      if (s.timer > 0) {
        const h = 28 * (s.timer / s.cd);
        ctx.globalAlpha = 0.6; Pixels.px(ctx, x + 1, y + 1, 32, h, '#000'); ctx.globalAlpha = 1;
      }
    }

    // 目标提示 / 战利品
    const pri = GameMap.safeList.find(s => s.primary && !s.looted);
    ctx.font = '7px "Courier New", monospace';
    ctx.fillStyle = U.gold; ctx.textAlign = 'center';
    let hint = '全部保险点位已搜刮 · 前往撤离点';
    if (pri) {
      const dx = pri.tx * 16 + 8 - p.x, dy = pri.ty * 16 + 8 - p.y;
      const arrow = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? '→' : '←') : (dy > 0 ? '↓' : '↑');
      hint = '目标保险点位 ' + arrow + ' ' + Math.round(Math.hypot(dx, dy) / 16) + '格';
    }
    ctx.fillText(hint, W / 2, 16);
    ctx.fillStyle = U.gold; ctx.fillText('战利品 ¥' + Math.round(p.loot), W / 2, 26);
    ctx.textAlign = 'left';

    // 计时
    ctx.fillStyle = U.text; ctx.textAlign = 'right';
    if (this.mode.extractAlways) ctx.fillText('用时 ' + this.fmt(this.time), W - 8, 16);
    else {
      const rem = Math.max(0, this.mode.timeLimit - this.time);
      ctx.fillStyle = rem < 30 ? U.danger : U.gold;
      ctx.fillText('撤离倒计时 ' + this.fmt(rem), W - 8, 16);
    }
    ctx.fillStyle = U.dim; ctx.fillText('视角[' + CONFIG.Render.ZOOM_NAMES[this.cam.zi] + '] R切换', W - 8, 26);
    ctx.textAlign = 'left';

    // 小地图
    if (this.showMinimap) this.drawMinimap(ctx);

    // 搜刮进度
    if (p.interact) {
      const it = p.interact;
      const total = it.kind === 'extract' ? 2.0 : CONFIG.Player.INTERACT_TIME;
      this.bar(ctx, W / 2 - 40, 200, 80, 8, it.t / total, U.skill, '#0b1109');
      ctx.fillStyle = U.text; ctx.textAlign = 'center'; ctx.font = '7px "Courier New", monospace';
      ctx.fillText(it.kind === 'extract' ? '撤离中…' : '搜刮保险箱…', W / 2, 196);
      ctx.textAlign = 'left';
    }
  },

  drawMinimap(ctx) {
    const tw = 2, mw = GameMap.W * tw, mh = GameMap.H * tw;
    const x0 = CONFIG.Render.W - mw - 8, y0 = 34;
    Pixels.px(ctx, x0 - 2, y0 - 2, mw + 4, mh + 4, '#000');
    for (let ty = 0; ty < GameMap.H; ty++)
      for (let tx = 0; tx < GameMap.W; tx++) {
        const t = GameMap.get(tx, ty);
        const col = t === TILE.WATER ? '#22456a' : t === TILE.WALL ? '#6a5a44' : t === TILE.FLOOR ? '#7a6b4a' : t === TILE.PATH ? '#6b5238' : t === TILE.DIRT ? '#5a442c' : '#33501f';
        Pixels.px(ctx, x0 + tx * tw, y0 + ty * tw, tw, tw, col);
      }
    // 撤离点
    for (const e of GameMap.extractList) Pixels.px(ctx, x0 + e.tx * tw - 1, y0 + e.ty * tw - 1, 3, 3, '#76c442');
    // 主目标保险
    for (const s of GameMap.safeList) if (s.primary && !s.looted) Pixels.px(ctx, x0 + s.tx * tw - 1, y0 + s.ty * tw - 1, 3, 3, '#e7c86a');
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
  },

  fmt(s) {
    s = Math.max(0, Math.floor(s));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
};
