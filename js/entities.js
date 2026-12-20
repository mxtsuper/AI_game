/* ============================================================
   entities.js — 实体基类 / 玩家 / 敌人 / 队友 / 投掷物
   ============================================================ */
const POSEFRAMES = { idle: 2, walk: 4, attack: 3, defend: 1, execute: 3, throw: 3, cast: 3, hurt: 1, dead: 1 };
const POSEFRAMETIME = { idle: 0.42, walk: 0.11, execute: 0.14, hurt: 0.2, dead: 9, attack: 0.1, throw: 0.11, cast: 0.1, defend: 9 };

function dirFromAngle(a) {
  let deg = (a * 180 / Math.PI) % 360; if (deg < 0) deg += 360;
  if (deg >= 45 && deg < 135) return 'down';
  if (deg >= 135 && deg < 225) return 'left';
  if (deg >= 225 && deg < 315) return 'up';
  return 'right';
}

class Entity {
  constructor(o) {
    this.x = o.x; this.y = o.y;
    this.team = o.team; this.role = o.role;
    this.radius = o.radius || CONFIG.Player.RADIUS;
    this.maxHp = o.hp; this.hp = o.hp;
    this.speed = o.speed;
    this.spriteKind = o.spriteKind || 'foe';
    this.weapon = o.weapon || 'reshape';
    this.name = o.name || '';
    this.facing = o.facing || Math.PI / 2;
    this.dir = 'down';
    this.moveDir = { x: 0, y: 0 };
    this.kb = { x: 0, y: 0 };
    this.iframe = 0; this.stunTimer = 0; this.hurtTimer = 0; this.dead = false;
    this.defending = false;
    this.pose = 'idle'; this.poseT = 0; this.poseFrame = 0; this.poseTime = POSEFRAMETIME.idle;
    this.poseLoop = true; this.onPoseEnd = null;
    this.attackCd = 0; this.attackTimer = -1; this.didHit = false;
    this.skills = (o.skills || []).map(id => ({ id, cd: Skills[id].cd, timer: 0 }));
    this.stunFxT = 0;
    this.flash = 0;
  }

  play(pose, opts) {
    opts = opts || {};
    const looping = !!opts.loop;
    // 若已在同一循环动作中，保持不变以维持动画推进（避免每帧重置帧）
    if (this.pose === pose && this.poseLoop === looping && looping) {
      if (opts.frameTime) this.poseTime = opts.frameTime;
      return;
    }
    this.pose = pose;
    this.poseT = 0; this.poseFrame = 0;
    this.poseTime = opts.frameTime || POSEFRAMETIME[pose] || 0.12;
    this.poseLoop = looping;
    this.onPoseEnd = opts.onEnd || null;
  }

  busy() { return ['attack', 'execute', 'throw', 'cast'].includes(this.pose); }

  updateBase(dt) {
    if (this.dead && this.pose !== 'dead') this.play('dead', { loop: true });
    if (this.iframe > 0) this.iframe -= dt;
    if (this.hurtTimer > 0) this.hurtTimer -= dt;
    if (this.stunTimer > 0) this.stunTimer -= dt;
    if (this.attackCd > 0) this.attackCd -= dt;
    if (this.flash > 0) this.flash -= dt;
    for (const s of this.skills) if (s.timer > 0) s.timer -= dt;

    // 击退速度衰减
    const decay = Math.max(0, 1 - CONFIG.Combat.KNOCKBACK_DECAY * dt / 100);
    this.kb.x *= decay; this.kb.y *= decay;

    // 位移
    let dx = this.moveDir.x * this.speed * dt + this.kb.x * dt;
    let dy = this.moveDir.y * this.speed * dt + this.kb.y * dt;
    if (this.stunTimer > 0) { dx = this.kb.x * dt; dy = this.kb.y * dt; }
    const p = GameMap.tryMove(this.x, this.y, this.radius, dx, dy);
    this.x = p.x; this.y = p.y;
    this.x = Math.max(8, Math.min(GameMap.W * 16 - 8, this.x));
    this.y = Math.max(8, Math.min(GameMap.H * 16 - 8, this.y));

    // 动画推进
    this.poseT += dt;
    const total = (POSEFRAMES[this.pose] || 1) * this.poseTime;
    if (this.poseLoop) {
      this.poseFrame = Math.floor(this.poseT / this.poseTime) % (POSEFRAMES[this.pose] || 1);
    } else if (this.poseT >= total) {
      const cb = this.onPoseEnd; this.onPoseEnd = null;
      if (cb) cb();
      else this.play('idle', { loop: true });
    } else {
      this.poseFrame = Math.min((POSEFRAMES[this.pose] || 1) - 1, Math.floor(this.poseT / this.poseTime));
    }
    this.dir = dirFromAngle(this.facing);
  }

  draw(ctx) {
    const img = Pixels.getChar(this.spriteKind, this.dir, this.pose, this.poseFrame);
    const dx = Math.round(this.x - Pixels.ANCHOR.x), dy = Math.round(this.y - Pixels.ANCHOR.y);
    if (this.dead) { ctx.globalAlpha = 0.8; }
    ctx.drawImage(img, dx, dy);
    if (this.dead) ctx.globalAlpha = 1;

    // 眩晕星
    if (this.stunTimer > 0) {
      const t = performance.now() / 120;
      for (let i = 0; i < 3; i++) {
        const a = t + i * 2.1;
        Pixels.px(ctx, this.x - 3 + Math.cos(a) * 6, this.y - 22 + Math.sin(a) * 2, 2, 2, '#ffd873');
      }
    }
    // 队友标识
    if (this.team === 'player' && this.role === 'ally') {
      Pixels.px(ctx, this.x - 1, this.y - 24, 2, 3, '#7fd0ff');
    }
  }
}

/* ============================ 玩家 ============================ */
class Player extends Entity {
  constructor(o) {
    super(o);
    this.stamina = CONFIG.Player.STAMINA;
    this.aim = { x: o.x + 10, y: o.y };
    this.interact = null;     // {kind,ref,t}
    this.sprinting = false;
    this.loot = 0;
    this.safeOpened = 0;
    this.lastMoveA = Math.PI / 2;
  }

  update(dt, world) {
    this.updateBase(dt);
    if (this.dead) { this.moveDir = { x: 0, y: 0 }; return; }

    // 瞄准朝向
    this.facing = Math.atan2(this.aim.y - this.y, this.aim.x - this.x);

    const stun = this.stunTimer > 0;
    const busy = this.busy();

    // --- 移动 ---
    const ax = Input.axis();
    const wantSprint = Input.isDown('ShiftLeft') || Input.isDown('ShiftRight');
    this.sprinting = wantSprint && ax.len > 0 && this.stamina > 1 && !this.defending;
    let spd = this.speed;
    if (this.sprinting) { spd *= CONFIG.Player.SPRINT_MUL; this.stamina -= CONFIG.Player.STAMINA_DRAIN * dt; }
    else this.stamina = Math.min(CONFIG.Player.STAMINA, this.stamina + CONFIG.Player.STAMINA_REGEN * dt);

    // --- 防御 ---
    this.defending = Input.isDown('KeyK') && !busy && !stun;
    if (this.defending) { spd *= CONFIG.Combat.DEFEND_SPEED_MUL; this.play('defend', { loop: true }); }

    if (!stun && !busy && !this.defending) {
      this.moveDir = { x: ax.x * spd / this.speed, y: ax.y * spd / this.speed };
      if (ax.len > 0) this.play('walk', { loop: true });
      else this.play('idle', { loop: true });
    } else if (stun || busy || this.defending) {
      if (stun) this.moveDir = { x: 0, y: 0 };
      else if (busy) this.moveDir = { x: ax.x * 0.35, y: ax.y * 0.35 };
      else if (this.defending) this.moveDir = { x: ax.x * (spd / this.speed), y: ax.y * (spd / this.speed) };
    }

    // --- 攻击 ---
    if (!stun && !busy && Input.justPressed('KeyJ') && this.attackCd <= 0 && !this.defending) {
      this.startAttack(world);
    }
    if (this.attackTimer >= 0) this.tickAttack(dt, world);

    // --- 处决 ---
    if (!stun && !busy && Input.justPressed('KeyL')) this.tryExecute(world);

    // --- 技能 ---
    if (!stun && !busy) {
      if (Input.justPressed('KeyQ')) this.useSkill(0, world);
      if (Input.justPressed('KeyE')) this.useSkill(1, world);
    }

    // --- 搜刮 / 撤离 ---
    this.tickInteract(dt, world);
  }

  startAttack(world) {
    const w = Weapons.get(this.weapon);
    this.attackTimer = 0; this.didHit = false;
    this.attackCd = w.cd;
    this.play('attack', { frameTime: w.frameTime });
    this.moveDir = { x: 0, y: 0 };
  }

  tickAttack(dt, world) {
    const w = Weapons.get(this.weapon);
    const prev = this.attackTimer;
    this.attackTimer += dt;
    if (!this.didHit && this.attackTimer >= w.active[0] && prev < w.active[0]) {
      this.didHit = true;
      const style = w.id;
      world.fx.push({ k: 'sprite', img: Pixels.slash(style, 1), x: this.x, y: this.y - 6, rot: this.facing, t: 0, ttl: 0.16, anchor: 'center' });
      Combat.applyMelee(world, this, world.entities);
    }
    if (this.attackTimer >= w.frames * w.frameTime) this.attackTimer = -1;
  }

  tryExecute(world) {
    let best = null, bd = 1e9;
    for (const t of world.entities) {
      if (t.dead || t.team === this.team) continue;
      if (!Combat.canExecute(t)) continue;
      const d = Math.hypot(t.x - this.x, t.y - this.y);
      if (d < 30 && d < bd) { bd = d; best = t; }
    }
    if (!best) { world.fx.push({ k: 'text', x: this.x, y: this.y - 16, t: 0, ttl: 0.5, txt: '无可处决目标', color: '#86a06f' }); return; }
    this.play('execute', { frameTime: 0.16 });
    this.moveDir = { x: 0, y: 0 };
    const tgt = best;
    setTimeout(() => { if (!tgt.dead) Combat.execute(world, this, tgt); }, 150);
  }

  useSkill(i, world) {
    const slot = this.skills[i];
    if (!slot) return;
    if (slot.timer > 0) { world.fx.push({ k: 'text', x: this.x, y: this.y - 16, t: 0, ttl: 0.5, txt: '冷却中', color: '#86a06f' }); return; }
    const sk = Skills[slot.id];
    slot.timer = slot.cd;
    this.play(sk.anim, { frameTime: sk.animTime / 3 });
    this.moveDir = { x: 0, y: 0 };
    sk.cast(world, this, this.aim);
  }

  tickInteract(dt, world) {
    // 撤离
    if (this.interact && this.interact.kind === 'extract') { this._progressExtract(dt, world); return; }
    // 若正在搜刮
    if (this.interact) {
      const it = this.interact;
      const gone = it.kind === 'safe' ? it.ref.looted : it.ref.looted;
      const far = Math.hypot(it.ref.tx * 16 + 8 - this.x, it.ref.ty * 16 + 8 - this.y) > 24;
      if (gone || far || this.dead) { this.interact = null; this.play('idle', { loop: true }); return; }
      it.t += dt;
      this.play('cast', { frameTime: 0.11 });
      this.moveDir = { x: 0, y: 0 };
      if (it.t >= CONFIG.Player.INTERACT_TIME) this._finishLoot(world, it);
      return;
    }
    // 启动搜刮 / 撤离
    if (Input.justPressed('KeyF')) {
      // 优先撤离点
      for (const e of GameMap.extractList) {
        if (Math.hypot(e.wx - this.x, e.wy - this.y) < 22) { this.interact = { kind: 'extract', ref: e, t: 0 }; return; }
      }
      let best = null, bd = 22;
      for (const s of GameMap.safeList) {
        if (s.looted) continue;
        const d = Math.hypot(s.tx * 16 + 8 - this.x, s.ty * 16 + 8 - this.y);
        if (d < bd) { bd = d; best = s; }
      }
      if (best) { this.interact = { kind: 'safe', ref: best, t: 0 }; return; }
      for (const c of GameMap.crateList) {
        if (c.looted) continue;
        const d = Math.hypot(c.tx * 16 + 8 - this.x, c.ty * 16 + 8 - this.y);
        if (d < 20) { this.interact = { kind: 'crate', ref: c, t: 0 }; return; }
      }
      world.fx.push({ k: 'text', x: this.x, y: this.y - 16, t: 0, ttl: 0.6, txt: '附近无可搜刮物', color: '#86a06f' });
    }
  }

  _finishLoot(world, it) {
    const mul = world.mode.lootMul;
    if (it.kind === 'safe') {
      it.ref.looted = true;
      const val = Math.round(it.ref.loot.value * mul);
      this.loot += val; this.safeOpened++;
      world.fx.push({ k: 'text', x: this.x, y: this.y - 18, t: 0, ttl: 1.0, txt: '+' + it.ref.loot.name + ' ' + val, color: it.ref.loot.color });
      world.fx.push({ k: 'ring', x: it.ref.tx * 16 + 8, y: it.ref.ty * 16 + 8, t: 0, ttl: 0.4, r: 26, color: it.ref.loot.color });
    } else {
      it.ref.looted = true;
      const val = Math.round(CONFIG.Economy.SMALL_LOOT_VALUE * CONFIG.Economy.SMALL_LOOT_MUL * mul);
      this.loot += val;
      world.fx.push({ k: 'text', x: this.x, y: this.y - 18, t: 0, ttl: 0.8, txt: '+' + val, color: '#cfe6b8' });
    }
    this.interact = null;
    this.play('idle', { loop: true });
  }

  _progressExtract(dt, world) {
    const it = this.interact;
    const e = it.ref;
    if (Math.hypot(e.wx - this.x, e.wy - this.y) > 30) { this.interact = null; return; }
    it.t += dt;
    this.moveDir = { x: 0, y: 0 };
    this.play('cast', { frameTime: 0.14 });
    if (it.t >= 2.0) { this.interact = null; world.endRun(true); }
  }
}

/* ============================ 敌人 ============================ */
class Enemy extends Entity {
  constructor(o) {
    super(o);
    this.alerted = false;
    this.target = null;
    this.lostT = 0;
    this.windup = -1;
    this.patrol = { x: o.x, y: o.y };
    this.attackT = 0;
  }
  think(dt, world) { AI.enemyThink(this, dt, world); }
}

/* ============================ 队友 ============================ */
class Ally extends Entity {
  constructor(o) {
    super(o);
    this.target = null;
    this.attackT = 0;
  }
  think(dt, world) { AI.allyThink(this, dt, world); }
}

/* ============================ 投掷物系统 ============================ */
const Projectiles = {
  update(dt, world) {
    for (let i = world.projectiles.length - 1; i >= 0; i--) {
      const p = world.projectiles[i];
      p.t += dt;
      p.z = Math.sin(Math.min(1, p.t / p.dur) * Math.PI) * (p.type === 'bomb' ? 22 : 16);
      if (p.t >= p.dur) {
        world.projectiles.splice(i, 1);
        if (p.type === 'bomb') this.explode(world, p.tx, p.ty);
        else this.smoke(world, p.tx, p.ty);
      }
    }
  },
  explode(world, x, y) {
    const R = 40, DMG = 34;
    for (const t of world.entities) {
      if (t.dead) continue;
      const d = Math.hypot(t.x - x, t.y - y);
      if (d <= R + t.radius) {
        Combat.damage(world, t, DMG, { source: { x, y }, type: 'skill', knock: 220 });
        t.stunTimer = Math.max(t.stunTimer, 0.3);
      }
    }
    for (let f = 0; f < 4; f++)
      world.fx.push({ k: 'sprite', img: Pixels.explosion(f), x, y, t: f * 0.06, ttl: 0.35, anchor: 'center' });
    world.fx.push({ k: 'ring', x, y, t: 0, ttl: 0.45, r: R, color: '#ffb347' });
    world.shake(5);
  },
  smoke(world, x, y) {
    world.smokes.push({ x, y, r: 0, maxR: 50, t: 0, ttl: 7 });
    world.shake(1.5);
  }
};
