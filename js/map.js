/* ============================================================
   map.js — 长弓溪谷：种子化随机生成 / 瓦片渲染 / 碰撞
   ============================================================ */
const TILE = { GRASS: 0, DIRT: 1, PATH: 2, WATER: 3, WALL: 4, FLOOR: 5, DOOR: 6, BRIDGE: 7, ROCK: 8 };
const SOLID = { 3: true, 4: true, 8: true };   // 水 / 墙 / 巨石 不可通行

const GameMap = {
  W: 0, H: 0, tiles: null,
  safeList: [], extractList: [], objectList: [], crateList: [],
  spawn: { x: 0, y: 0 }, allySpawn: { x: 0, y: 0 }, enemySpawns: [],
  rng: null, _r: null,

  _rand() { return this._r(); },
  _irange(a, b) { return a + Math.floor(this._r() * (b - a + 1)); },

  generate(seed, mode) {
    this._r = mulberry32(seed);
    const M = CONFIG.Map;
    this.W = M.W; this.H = M.H;
    this.tiles = new Uint8Array(this.W * this.H).fill(TILE.GRASS);
    this.safeList = []; this.extractList = []; this.objectList = []; this.crateList = [];
    this.enemySpawns = [];

    this._genRiver();
    this._genForest();
    this._genRocks();
    this._genOutposts();
    this._genPaths();
    this._genSafes(mode);
    this._genExtracts();
    this._genCrates();
    this._genSpawnPoints();
    return this;
  },

  idx(tx, ty) { return ty * this.W + tx; },
  get(tx, ty) {
    if (tx < 0 || ty < 0 || tx >= this.W || ty >= this.H) return TILE.WALL;
    return this.tiles[this.idx(tx, ty)];
  },
  set(tx, ty, v) {
    if (tx < 0 || ty < 0 || tx >= this.W || ty >= this.H) return;
    this.tiles[this.idx(tx, ty)] = v;
  },

  _genRiver() {
    const M = CONFIG.Map;
    let x = this._irange(12, this.W - 12);
    let dir = this._r() > 0.5 ? 1 : -1;
    for (let y = 0; y < this.H; y++) {
      const w = M.RIVER_WIDTH + this._irange(0, 2);
      for (let i = -w; i <= w; i++) this.set(x + i, y, TILE.WATER);
      // 蜿蜒
      x += (this._r() - 0.5) * 2 + dir * 0.4;
      if (this._r() < 0.06) dir *= -1;
      x = Math.max(6, Math.min(this.W - 7, x));
      // 桥梁
      if (y > 6 && y < this.H - 6 && this._r() < 0.03) {
        for (let i = -w - 1; i <= w + 1; i++) this.set(x + i, y, TILE.BRIDGE);
      }
    }
  },

  _genForest() {
    const M = CONFIG.Map;
    for (let c = 0; c < M.TREE_CLUSTERS; c++) {
      const cx = this._irange(3, this.W - 4), cy = this._irange(3, this.H - 4);
      const n = this._irange(M.TREE_PER_CLUSTER[0], M.TREE_PER_CLUSTER[1]);
      for (let i = 0; i < n; i++) {
        const tx = cx + this._irange(-3, 3), ty = cy + this._irange(-3, 3);
        if (this.get(tx, ty) !== TILE.GRASS) continue;
        this.set(tx, ty, TILE.ROCK); // 树干作为阻挡（渲染时覆盖为树）
        this.objectList.push({ type: 'tree', tx, ty, variant: this._irange(0, 2) });
      }
    }
  },

  _genRocks() {
    const M = CONFIG.Map;
    for (let c = 0; c < M.ROCK_CLUSTERS; c++) {
      const cx = this._irange(3, this.W - 4), cy = this._irange(3, this.H - 4);
      const n = this._irange(M.ROCK_PER_CLUSTER[0], M.ROCK_PER_CLUSTER[1]);
      for (let i = 0; i < n; i++) {
        const tx = cx + this._irange(-2, 2), ty = cy + this._irange(-2, 2);
        if (this.get(tx, ty) !== TILE.GRASS) continue;
        this.set(tx, ty, TILE.ROCK);
        this.objectList.push({ type: 'rock_big', tx, ty, variant: this._irange(0, 1) });
      }
    }
  },

  _genOutposts() {
    const M = CONFIG.Map;
    const count = this._irange(M.OUTPOSTS[0], M.OUTPOSTS[1]);
    for (let o = 0; o < count; o++) {
      const bw = this._irange(M.BUILDING_MIN, M.BUILDING_MAX);
      const bh = this._irange(M.BUILDING_MIN, M.BUILDING_MAX);
      const bx = this._irange(2, this.W - bw - 3);
      const by = this._irange(2, this.H - bh - 3);
      // 检查是否与水/已有的墙重叠
      let ok = true;
      for (let y = by - 1; y <= by + bh; y++)
        for (let x = bx - 1; x <= bx + bw; x++)
          if (this.get(x, y) === TILE.WATER || this.get(x, y) === TILE.WALL) ok = false;
      if (!ok) continue;
      for (let y = by; y <= by + bh; y++)
        for (let x = bx; x <= bx + bw; x++) {
          const edge = (x === bx || x === bx + bw || y === by || y === by + bh);
          this.set(x, y, edge ? TILE.WALL : TILE.FLOOR);
        }
      // 开门
      const side = this._irange(0, 3);
      let dx, dy;
      if (side === 0) { dx = this._irange(bx + 1, bx + bw - 1); dy = by; }
      else if (side === 1) { dx = this._irange(bx + 1, bx + bw - 1); dy = by + bh; }
      else if (side === 2) { dx = bx; dy = this._irange(by + 1, by + bh - 1); }
      else { dx = bx + bw; dy = this._irange(by + 1, by + bh - 1); }
      this.set(dx, dy, TILE.DOOR);
      // 据点内保险箱
      const sx = bx + ((bw / 2) | 0), sy = by + ((bh / 2) | 0);
      this.safeList.push({ tx: sx, ty: sy, loot: this._rollLoot(), looted: false, primary: false, inBuilding: true });
    }
  },

  _genPaths() {
    // 简单随机游走小径，增强地形可读性
    for (let p = 0; p < 6; p++) {
      let x = this._irange(2, this.W - 3), y = this._irange(2, this.H - 3);
      for (let s = 0; s < 90; s++) {
        if (this.get(x, y) === TILE.GRASS) this.set(x, y, this._r() > 0.5 ? TILE.PATH : TILE.DIRT);
        x += this._irange(-1, 1); y += this._irange(-1, 1);
        x = Math.max(1, Math.min(this.W - 2, x)); y = Math.max(1, Math.min(this.H - 2, y));
      }
    }
  },

  _genSafes(mode) {
    const want = mode.id === 'secret' ? CONFIG.Map.SAFES_SECRET : CONFIG.Map.SAFES_NORMAL;
    let tries = 0;
    while (this.safeList.length < want && tries < 800) {
      tries++;
      const tx = this._irange(3, this.W - 4), ty = this._irange(3, this.H - 4);
      const t = this.get(tx, ty);
      if (t !== TILE.GRASS && t !== TILE.DIRT && t !== TILE.PATH) continue;
      // 与既有保险箱保持距离
      let near = false;
      for (const s of this.safeList) if (Math.hypot(s.tx - tx, s.ty - ty) < 5) near = true;
      if (near) continue;
      this.safeList.push({ tx, ty, loot: this._rollLoot(), looted: false, primary: false, inBuilding: false });
    }
    // 随机分配“保险点位”给玩家（主目标）
    const n = Math.min(mode.assignedSafes, this.safeList.length);
    const pool = this.safeList.slice();
    for (let i = 0; i < n; i++) {
      const k = this._irange(0, pool.length - 1);
      pool[k].primary = true;
      pool.splice(k, 1);
    }
  },

  _rollLoot() {
    const sv = CONFIG.Economy.SAFE_VALUES;
    let total = 0; for (const s of sv) total += s.w;
    let r = this._r() * total;
    for (const s of sv) { r -= s.w; if (r <= 0) return { name: s.name, value: s.value, color: s.color }; }
    return { name: sv[0].name, value: sv[0].value, color: sv[0].color };
  },

  _genExtracts() {
    const M = CONFIG.Map;
    const edges = [];
    for (let i = 0; i < M.EXTRACT_COUNT; i++) {
      let tx, ty, t = 0;
      do {
        const side = this._irange(0, 3);
        if (side === 0) { tx = this._irange(2, this.W - 3); ty = 2; }
        else if (side === 1) { tx = this._irange(2, this.W - 3); ty = this.H - 3; }
        else if (side === 2) { tx = 2; ty = this._irange(2, this.H - 3); }
        else { tx = this.W - 3; ty = this._irange(2, this.H - 3); }
        t++;
      } while ((this.get(tx, ty) === TILE.WATER || this.get(tx, ty) === TILE.ROCK) && t < 50);
      this.extractList.push({ tx, ty });
    }
  },

  _genCrates() {
    for (let i = 0; i < 14; i++) {
      const tx = this._irange(2, this.W - 3), ty = this._irange(2, this.H - 3);
      const t = this.get(tx, ty);
      if (t === TILE.GRASS || t === TILE.DIRT || t === TILE.PATH) this.crateList.push({ tx, ty, looted: false });
    }
  },

  _genSpawnPoints() {
    // 玩家出生在非水的随机空地
    let t = 0;
    do {
      this.spawn = { x: this._irange(4, this.W - 5) * 16 + 8, y: this._irange(4, this.H - 5) * 16 + 8 };
      t++;
    } while (this.isSolidWorld(this.spawn.x, this.spawn.y) && t < 200);
    this.allySpawn = { x: this.spawn.x - 20, y: this.spawn.y + 8 };
    // 敌人出生点：离玩家较远
    let n = 0;
    while (n < 24) {
      const wx = this._irange(4, this.W - 5) * 16 + 8;
      const wy = this._irange(4, this.H - 5) * 16 + 8;
      if (this.isSolidWorld(wx, wy)) continue;
      if (Math.hypot(wx - this.spawn.x, wy - this.spawn.y) < 220) continue;
      this.enemySpawns.push({ x: wx, y: wy });
      n++;
    }
    for (const e of this.extractList) e.wx = e.tx * 16 + 8, e.wy = e.ty * 16 + 8;
  },

  isSolidTile(tx, ty) { return !!SOLID[this.get(tx, ty)]; },
  isSolidWorld(x, y) { return this.isSolidTile((x / 16) | 0, (y / 16) | 0); },

  hit(x, y, r) {
    return this.isSolidWorld(x - r, y - r) || this.isSolidWorld(x + r, y - r) ||
      this.isSolidWorld(x - r, y + r) || this.isSolidWorld(x + r, y + r) ||
      this.isSolidWorld(x, y);
  },

  tryMove(x, y, r, dx, dy) {
    let nx = x + dx;
    if (!this.hit(nx, y, r)) x = nx;
    let ny = y + dy;
    if (!this.hit(x, ny, r)) y = ny;
    return { x, y };
  },

  lineOfSight(x0, y0, x1, y1) {
    const dx = x1 - x0, dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    const steps = Math.ceil(dist / 6);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (this.isSolidWorld(x0 + dx * t, y0 + dy * t)) return false;
    }
    return true;
  },

  // 找一个附近的可行走点（用于卡住时脱困）
  nearbyOpen(x, y, r) {
    for (let ring = 1; ring < 8; ring++) {
      for (let a = 0; a < 8; a++) {
        const ang = a / 8 * Math.PI * 2;
        const nx = x + Math.cos(ang) * ring * 8, ny = y + Math.sin(ang) * ring * 8;
        if (!this.hit(nx, ny, r)) return { x: nx, y: ny };
      }
    }
    return { x, y };
  },

  /* ---------- 渲染 ---------- */
  // 判断某地块是否与指定地形相邻（4 向），返回方向掩码：1上 2右 4下 8左
  _edgeMask(tx, ty, allow) {
    let m = 0;
    if (allow(this.get(tx, ty - 1))) m |= 1;
    if (allow(this.get(tx + 1, ty))) m |= 2;
    if (allow(this.get(tx, ty + 1))) m |= 4;
    if (allow(this.get(tx - 1, ty))) m |= 8;
    return m;
  },

  render(ctx, cam) {
    const TS = 16;
    const x0 = Math.max(0, Math.floor(cam.x / TS));
    const y0 = Math.max(0, Math.floor(cam.y / TS));
    const x1 = Math.min(this.W - 1, Math.floor((cam.x + cam.w) / TS));
    const y1 = Math.min(this.H - 1, Math.floor((cam.y + cam.h) / TS));
    const t0 = Math.floor(performance.now() / 220);

    // 第一遍：基础瓦片
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const t = this.get(tx, ty);
        let kind = 'grass', v = (tx * 7 + ty * 13) % 3;
        if (t === TILE.GRASS) kind = 'grass';
        else if (t === TILE.DIRT) kind = 'dirt';
        else if (t === TILE.PATH) kind = 'path';
        else if (t === TILE.WATER) { kind = 'water'; v = (t0 + tx) % 4; }
        else if (t === TILE.WALL) kind = 'wall';
        else if (t === TILE.FLOOR) kind = 'floor';
        else if (t === TILE.DOOR) kind = 'door';
        else if (t === TILE.BRIDGE) kind = 'bridge';
        else if (t === TILE.ROCK) kind = 'grass'; // 石头地形用物体覆盖
        ctx.drawImage(Pixels.tile(kind, v), tx * TS, ty * TS);
      }
    }

    // 第二遍：地形过渡 + 地表装饰
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const t = this.get(tx, ty);
        const isWater = t === TILE.WATER;
        const isLand = !isWater && t !== TILE.WALL && t !== TILE.FLOOR && t !== TILE.DOOR;
        // 岸线：陆地邻水铺沙，水面邻陆泛沫
        if (isLand) {
          const m = this._edgeMask(tx, ty, (n) => n === TILE.WATER);
          if (m) ctx.drawImage(Pixels.trans('sand', m), tx * TS, ty * TS);
        } else if (isWater) {
          const m = this._edgeMask(tx, ty, (n) => n !== TILE.WATER);
          if (m) ctx.drawImage(Pixels.trans('foam', m), tx * TS, ty * TS);
        }
        // 小径/泥土与草地的柔边
        if (t === TILE.PATH || t === TILE.DIRT) {
          const m = this._edgeMask(tx, ty, (n) => n === TILE.GRASS);
          if (m) ctx.drawImage(Pixels.trans('soft', m), tx * TS, ty * TS);
        }
        // 草地/泥土/小径上的装饰散布
        if (t === TILE.GRASS || t === TILE.DIRT || t === TILE.PATH) {
          const h = (tx * 928371 + ty * 1237) >>> 0;
          if ((h % 1000) < 95) {
            const pool = t === TILE.GRASS ? ['tuft', 'tuft', 'flower_r', 'flower_y', 'pebble', 'clover', 'mushroom']
              : (t === TILE.PATH ? ['pebble', 'pebble'] : ['pebble', 'tuft']);
            const d = pool[(h >> 3) % pool.length];
            ctx.drawImage(Pixels.decor(d, (h >> 5) % 3), tx * TS, ty * TS);
          }
        }
      }
    }
  },

  renderObjects(ctx, cam) {
    const TS = 16;
    ctx.save();
    for (const o of this.objectList) {
      const sx = o.tx * TS, sy = o.ty * TS;
      if (sx + 24 < cam.x || sx - 24 > cam.x + cam.w || sy + 30 < cam.y || sy - 30 > cam.y + cam.h) continue;
      if (o.type === 'tree') ctx.drawImage(Pixels.obj('tree', o.variant), sx - 2, sy - 10);
      else ctx.drawImage(Pixels.obj('rock_big', o.variant), sx - 1, sy);
    }
    ctx.restore();
  }
};

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
