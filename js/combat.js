/* ============================================================
   combat.js — 攻击 / 防御 / 处决 结算
   ============================================================ */
const Combat = {
  norm(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; },

  // 目标是否处于攻击者刀锋扇形内
  inArc(attacker, target, reach, arc) {
    const dx = target.x - attacker.x, dy = target.y - attacker.y;
    const d = Math.hypot(dx, dy);
    if (d > reach + (target.radius || 6)) return false;
    const ang = Math.atan2(dy, dx);
    return Math.abs(this.norm(ang - attacker.facing)) <= arc;
  },

  // 近战挥砍结算：返回命中列表
  applyMelee(world, attacker, targets) {
    const w = Weapons.get(attacker.weapon);
    const hits = [];
    for (const t of targets) {
      if (t === attacker || t.dead) continue;
      if (t.team === attacker.team) continue;
      if (this.inArc(attacker, t, w.reach, w.arc)) hits.push(t);
    }
    for (const t of hits) this.damage(world, t, w.dmg, { source: attacker, type: 'melee', knock: w.knock });
    if (hits.length) world.shake(2.4);
    return hits;
  },

  canExecute(t) {
    return !t.dead && (t.stunTimer > 0 || t.hp <= t.maxHp * CONFIG.Combat.EXECUTE_HP_RATIO);
  },

  // 处决：秒杀并处决特效
  execute(world, attacker, target) {
    if (!target || target.dead) return false;
    this.damage(world, target, CONFIG.Combat.EXECUTE_DAMAGE, { source: attacker, type: 'execute', knock: 260 });
    world.fx.push({ k: 'text', x: target.x, y: target.y - 14, t: 0, ttl: 0.9, txt: '处决!', color: '#ff5a44' });
    world.shake(4);
    return true;
  },

  damage(world, target, amount, opts) {
    opts = opts || {};
    if (target.dead) return 0;
    if (target.iframe > 0 && opts.type !== 'execute') return 0;

    let dmg = amount;
    // 防御减伤（仅近战/投掷，处决无视防御）
    if (target.defending && opts.type !== 'execute') {
      dmg *= (1 - CONFIG.Combat.DEFEND_REDUCE);
      world.fx.push({ k: 'text', x: target.x, y: target.y - 12, t: 0, ttl: 0.6, txt: '防御', color: '#6db2c9' });
    }
    target.hp -= dmg;
    target.iframe = CONFIG.Combat.IFRAME;
    target.hurtTimer = 0.16;

    // 击退
    if (opts.knock && opts.source) {
      const dx = target.x - opts.source.x, dy = target.y - opts.source.y;
      const d = Math.hypot(dx, dy) || 1;
      target.kb.x += dx / d * opts.knock;
      target.kb.y += dy / d * opts.knock;
    }

    // 命中火花（打击反馈）
    if (opts.type !== 'execute') {
      const fr = dmg >= 20 ? 2 : 1;
      for (let i = 0; i < fr; i++)
        world.fx.push({
          k: 'sprite', img: Pixels.spark(i), x: target.x, y: target.y - 6,
          t: i * 0.05, ttl: 0.22, rot: Math.random() * Math.PI * 2, anchor: 'center'
        });
    }

    // 血花
    const bn = Math.min(6, 2 + (dmg / 8) | 0);
    for (let i = 0; i < bn; i++) {
      const a = Math.random() * Math.PI * 2, s = 30 + Math.random() * 60;
      world.fx.push({
        k: 'blood', x: target.x, y: target.y - 6, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 20,
        t: 0, ttl: CONFIG.Combat.BLOOD_TTL
      });
    }

    if (target.onDamaged) target.onDamaged(opts.source);

    if (target.hp <= 0) {
      target.hp = 0; target.dead = true;
      if (target.kb) { /* 死亡保留击退 */ }
      if (target.onDeath) target.onDeath();
    }
    return dmg;
  }
};
