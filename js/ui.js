/* ============================================================
   ui.js — 菜单交互 / 选刀选人 / 模式选择 / 匹配 / 结算
   ============================================================ */
const UI = {
  selection: { weapon: 'reshape', agent: 'rex', mode: 'normal' },
  meta: { assets: 0, extracts: 0 },
  _cur: 'main',
  _prev: 'main',

  init() {
    this.load();
    this.buildKnifeCards();
    this.buildAgentCards();
    this.buildModeCards();
    this.refreshLoadoutDetail();
    this.refreshModeDetail();
    this.refreshMeta();

    document.getElementById('stage').addEventListener('click', (e) => {
      const el = e.target.closest('[data-action]');
      if (el) this.action(el.dataset.action);
    });
    // 卡片点击（事件委托）
    document.getElementById('knife-cards').addEventListener('click', (e) => {
      const c = e.target.closest('.card'); if (!c) return;
      this.selection.weapon = c.dataset.id; this.buildKnifeCards(); this.refreshLoadoutDetail();
    });
    document.getElementById('agent-cards').addEventListener('click', (e) => {
      const c = e.target.closest('.card'); if (!c) return;
      this.selection.agent = c.dataset.id; this.buildAgentCards(); this.refreshLoadoutDetail();
    });
    document.getElementById('mode-cards').addEventListener('click', (e) => {
      const c = e.target.closest('.card'); if (!c) return;
      this.selection.mode = c.dataset.id; this.buildModeCards(); this.refreshModeDetail();
    });
  },

  action(a) {
    switch (a) {
      case 'to-loadout': this.show('loadout'); break;
      case 'back-main': this.show('main'); break;
      case 'to-mode': this.show('mode'); break;
      case 'back-loadout': this.show('loadout'); break;
      case 'to-matching': Game.startMatch(); break;
      case 'show-help': this._prev = this._cur; this.show('help'); break;
      case 'close-help': this.show(this._prev); break;
      case 'resume': Game.resume(); break;
      case 'abort': Game.abort(); break;
      case 'again': Game.restart(); break;
      case 'clear-save': this.meta = { assets: 0, extracts: 0 }; this.save(); this.refreshMeta(); break;
    }
  },

  show(id) {
    this._cur = id;
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('show'));
    const el = document.getElementById('screen-' + id);
    if (el) el.classList.add('show');
  },
  hideAll() { document.querySelectorAll('.screen').forEach(s => s.classList.remove('show')); },

  /* -------------------- 刀具卡片 -------------------- */
  buildKnifeCards() {
    const box = document.getElementById('knife-cards');
    box.innerHTML = '';
    for (const w of Weapons.list()) {
      const card = document.createElement('div');
      card.className = 'card' + (this.selection.weapon === w.id ? ' sel' : '');
      card.dataset.id = w.id;
      const cv = document.createElement('canvas'); cv.width = 60; cv.height = 34;
      this.drawKnife(cv, w.id);
      const info = document.createElement('div');
      info.innerHTML = '<span class="cname">' + w.name + '</span><span class="ctag">' + w.series + '系列 · 伤害 ' + w.dmg + '</span>';
      card.appendChild(cv); card.appendChild(info);
      box.appendChild(card);
    }
  },
  drawKnife(cv, id) {
    const st = Pixels.KNIVES[id], ctx = cv.getContext('2d');
    ctx.imageSmoothingEnabled = false; ctx.clearRect(0, 0, cv.width, cv.height);
    const s = 3, y = cv.height / 2 - 3;
    const bx = 8;
    Pixels.px(ctx, bx, y - 3, 5 * s * 0.4, 6, st.handle);
    Pixels.px(ctx, bx + 6, y - 3, 3, 6, st.clade);
    Pixels.px(ctx, bx + 9, y - 4, 12 * s / 2, 7, st.blade);
    Pixels.px(ctx, bx + 9, y - 4, 12 * s / 2, 2, st.edge);
    for (let i = 0; i < 24; i++) Pixels.px(ctx, bx + 9 + i * 2, y - 3, 1, 5, i % 3 === 0 ? st.clade : st.blade);
    Pixels.px(ctx, bx + 9 + 24 * 2 - 2, y - 3, 3, 5, st.edge);
  },

  /* -------------------- 干员卡片 -------------------- */
  buildAgentCards() {
    const box = document.getElementById('agent-cards');
    box.innerHTML = '';
    for (const a of Characters.list()) {
      const card = document.createElement('div');
      card.className = 'card' + (this.selection.agent === a.id ? ' sel' : '');
      card.dataset.id = a.id;
      const cv = document.createElement('canvas'); cv.width = 34; cv.height = 46;
      const ctx = cv.getContext('2d'); ctx.imageSmoothingEnabled = false;
      ctx.drawImage(Pixels.getChar(a.kind, 'down', 'idle', 0), 1, 0, 32, 44);
      const info = document.createElement('div');
      info.innerHTML = '<span class="cname">' + a.name + '</span><span class="ctag">' + a.tag + ' · ' + a.skills.map(s => Skills[s].name).join('/') + '</span>';
      card.appendChild(cv); card.appendChild(info);
      box.appendChild(card);
    }
  },

  /* -------------------- 模式卡片 -------------------- */
  buildModeCards() {
    const box = document.getElementById('mode-cards');
    box.innerHTML = '';
    for (const id of ['normal', 'secret']) {
      const m = CONFIG.Modes[id];
      const card = document.createElement('div');
      card.className = 'card' + (this.selection.mode === id ? ' sel' : '');
      card.dataset.id = id;
      card.innerHTML = '<div><span class="cname" style="color:' + m.color + '">' + m.label + '</span><span class="ctag">' + m.tag + '</span></div>';
      box.appendChild(card);
    }
  },

  refreshLoadoutDetail() {
    const w = Weapons.get(this.selection.weapon);
    const a = Characters.get(this.selection.agent);
    const sk = a.skills.map(s => Skills[s]);
    const det = document.getElementById('loadout-detail');
    det.innerHTML =
      '<div><b>刀具 · ' + w.name + '</b>　<span class="k">' + w.pros + '</span></div>' +
      '<div>' + w.desc + '</div>' +
      '<div><span class="warn">代价：' + w.cons + '</span></div>' +
      '<div style="margin-top:6px"><b>干员 · ' + a.name + '</b>（' + a.tag + '）</div>' +
      '<div>' + a.desc + '</div>' +
      '<div>' + sk.map(s => '<span class="k">[' + s.key + '] ' + s.name + '</span> ' + s.desc).join('<br>') + '</div>';
  },

  refreshModeDetail() {
    const m = CONFIG.Modes[this.selection.mode];
    const det = document.getElementById('mode-detail');
    det.innerHTML =
      '<div><b style="color:' + m.color + '">' + m.label + '</b> — ' + m.desc + '</div>' +
      '<div style="margin-top:6px">' +
      '<span class="k">敌人数量</span> ' + m.enemyCount + '　' +
      '<span class="k">敌人强度</span> ×' + m.enemyTier.toFixed(2) + '　' +
      '<span class="k">精英概率</span> ' + Math.round(m.eliteChance * 100) + '%　' +
      '<span class="k">收益倍率</span> ×' + m.lootMul.toFixed(1) + '　' +
      '<span class="k">撤离</span> ' + (m.timeLimit ? '限时 ' + m.timeLimit + 's' : '随时') +
      '</div>';
  },

  refreshMeta() {
    document.getElementById('meta-assets').textContent = this.meta.assets;
    document.getElementById('meta-extracts').textContent = this.meta.extracts;
  },

  /* -------------------- 匹配 -------------------- */
  runMatching(mode, info, done) {
    const bar = document.getElementById('matching-bar');
    const logs = document.getElementById('matching-logs');
    document.getElementById('matching-mode').textContent = mode.label + ' · 长弓溪谷';
    bar.style.width = '0%'; logs.innerHTML = '';
    this.show('matching');

    const lines = [
      '正在接入【长弓溪谷】战区……',
      '分配保险点位：<b>#' + info.safeTags + '</b>',
      '行动模式：<b>' + mode.label + '</b>（收益 ×' + mode.lootMul.toFixed(1) + '）',
      '同步小队：我方 <b>' + (mode.allyCount + 1) + '</b> 人 · 敌方目标 <b>' + mode.enemyCount + '</b> 名',
      info.extractNote,
      '投放完成，掩护就位！'
    ];
    let i = 0, p = 0;
    const timer = setInterval(() => {
      p += 12 + Math.random() * 12;
      if (p > 100) p = 100;
      bar.style.width = p + '%';
      if (i < lines.length && p >= (i + 1) * (100 / lines.length)) {
        const li = document.createElement('li'); li.innerHTML = '&gt; ' + lines[i]; logs.appendChild(li);
        logs.scrollTop = logs.scrollHeight; i++;
      }
      if (p >= 100 && i >= lines.length) {
        clearInterval(timer);
        setTimeout(done, 380);
      }
    }, 130);
  },

  /* -------------------- 结算 -------------------- */
  showResult(res) {
    const t = document.getElementById('result-title');
    t.textContent = res.win ? '撤离成功' : '行动失联';
    t.style.color = res.win ? '#76c442' : '#d0503c';
    const g = document.getElementById('result-grid');
    const rows = [
      ['行动模式', res.modeLabel, ''],
      ['保险点位', res.safeOpened + ' / ' + res.safeTotal, ''],
      ['战利品估值', res.loot, ''],
      ['奖励系数', '×' + res.bonus, ''],
      ['本局结算', (res.win ? '+' : '-') + res.gain, res.win ? 'win' : 'lose'],
      ['当前战术资产', res.assets, ''],
      ['存活时间', res.timeStr, '']
    ];
    g.innerHTML = rows.map(r => '<div>' + r[0] + '</div><div class="v ' + r[2] + '">' + r[1] + '</div>').join('');
    this.show('result');
  },

  /* -------------------- 存档 -------------------- */
  load() {
    try { const s = JSON.parse(localStorage.getItem('mojin_meta')); if (s) this.meta = s; } catch (e) {}
  },
  save() { try { localStorage.setItem('mojin_meta', JSON.stringify(this.meta)); } catch (e) {} }
};
