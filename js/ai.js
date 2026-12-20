/* ============================================================
   ai.js — 敌人 AI 与队友 AI
   敌人：巡游 → 侦测(受视线/烟雾影响) → 追击 → 前摇攻击
   队友：跟随玩家 → 就近接敌 → 协同攻击
   ============================================================ */
const AI = {
  // 视线是否被墙体或烟雾阻挡
  visionBlocked(world, ox, oy, tx, ty) {
    if (!GameMap.lineOfSight(ox, oy, tx, ty)) return true;
    const dx = tx - ox, dy = ty - oy, dist = Math.hypot(dx, dy);
    const steps = Math.max(2, Math.ceil(dist / 8));
    for (const s of world.smokes) {
      if (s.r < 6) continue;
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        if (Math.hypot(ox + dx * t - s.x, oy + dy * t - s.y) < s.r) return true;
      }
    }
    return false;
  },

  nearestVisibleFoe(world, self, range) {
    let best = null, bd = range;
    for (const t of world.entities) {
      if (t.dead || t.team === self.team) continue;
      const d = Math.hypot(t.x - self.x, t.y - self.y);
      if (d >= bd) continue;
      if (this.visionBlocked(world, self.x, self.y, t.x, t.y)) continue;
      bd = d; best = t;
    }
    return best;
  },

  steerToward(e, tx, ty) {
    const dx = tx - e.x, dy = ty - e.y, d = Math.hypot(dx, dy) || 1;
    e.moveDir = { x: dx / d, y: dy / d };
    e.facing = Math.atan2(dy, dx);
    e.play('walk', { loop: true });
  },

  /* -------------------- 敌人 -------------------- */
  enemyThink(e, dt, world) {
    if (e.dead) return;
    if (e.stunTimer > 0) { e.moveDir = { x: 0, y: 0 }; return; }

    const E = CONFIG.Enemy;
    const detect = E.DETECT_RANGE * (e.elite ? 1.15 : 1);

    // 侦测
    const seen = this.nearestVisibleFoe(world, e, detect);
    if (seen) { e.alerted = true; e.target = seen; e.lostT = 0; }
    else if (e.alerted) {
      e.lostT += dt;
      if (e.lostT > E.LOSE_TARGET) { e.alerted = false; e.target = null; }
    }

    // 处理前摇攻击
    if (e.pendingHit > 0) {
      e.pendingHit -= dt;
      e.moveDir = { x: 0, y: 0 };
      if (e.target) e.facing = Math.atan2(e.target.y - e.y, e.target.x - e.x);
      if (e.pendingHit <= 0) {
        e.pendingHit = 0;
        const reach = E.ATTACK_RANGE + 6, arc = 1.35;
        for (const t of world.entities) {
          if (t.dead || t.team === e.team) continue;
          if (Combat.inArc(e, t, reach, arc)) Combat.damage(world, t, e.dmg, { source: e, type: 'melee', knock: 90 });
        }
      }
      return;
    }

    if (e.alerted && e.target && !e.target.dead) {
      const tgt = e.target;
      const d = Math.hypot(tgt.x - e.x, tgt.y - e.y);
      e.facing = Math.atan2(tgt.y - e.y, tgt.x - e.x);
      if (d > E.ATTACK_RANGE) {
        // 追击（简单避障）
        const before = { x: e.x, y: e.y };
        this.steerToward(e, tgt.x, tgt.y);
        e.updateBaseVisual = true;
      } else {
        e.moveDir = { x: 0, y: 0 };
        if (e.attackCd <= 0 && e.pose !== 'attack') {
          e.attackCd = E.ATTACK_CD;
          e.pendingHit = E.ATTACK_WINDUP;
          e.play('attack', { frameTime: E.ATTACK_WINDUP / 2 });
        }
      }
      return;
    }

    // 未警觉：巡游
    if (!e.patrolT || e.patrolT <= 0) {
      if (e.patrolIdle > 0) { e.patrolIdle -= dt; e.moveDir = { x: 0, y: 0 }; e.play('idle', { loop: true }); return; }
      const a = Math.random() * Math.PI * 2;
      e.patrolT = 0.7 + Math.random() * 1.4;
      e.patrolDir = { x: Math.cos(a), y: Math.sin(a) };
    }
    e.patrolT -= dt;
    const px = e.x, py = e.y;
    e.moveDir = { x: e.patrolDir.x * 0.55, y: e.patrolDir.y * 0.55 };
    if (e.patrolT > 0) e.play('walk', { loop: true });
    // 撞墙则换向并停顿
    const moved = Math.hypot(e.x - px, e.y - py);
    if (moved < 0.15) { e.patrolT = 0; e.patrolIdle = 0.3 + Math.random() * 0.6; e.patrolDir = { x: -e.patrolDir.x, y: -e.patrolDir.y }; }
    if (e.patrolT <= 0) { e.patrolIdle = 0.4 + Math.random() * 1.0; }
  },

  /* -------------------- 队友 -------------------- */
  allyThink(a, dt, world) {
    if (a.dead) return;
    if (a.stunTimer > 0) { a.moveDir = { x: 0, y: 0 }; return; }
    const P = world.player;
    const A = CONFIG.Ally;

    // 前摇
    if (a.pendingHit > 0) {
      a.pendingHit -= dt;
      a.moveDir = { x: 0, y: 0 };
      if (a.target) a.facing = Math.atan2(a.target.y - a.y, a.target.x - a.x);
      if (a.pendingHit <= 0) {
        a.pendingHit = 0;
        for (const t of world.entities) {
          if (t.dead || t.team === a.team) continue;
          if (Combat.inArc(a, t, A.ATTACK_RANGE + 6, 1.4)) Combat.damage(world, t, a.dmg, { source: a, type: 'melee', knock: 60 });
        }
      }
      return;
    }

    // 找最近的敌人
    const foe = this.nearestVisibleFoe(world, a, 130);

    if (foe) {
      a.target = foe;
      const d = Math.hypot(foe.x - a.x, foe.y - a.y);
      a.facing = Math.atan2(foe.y - a.y, foe.x - a.x);
      if (d > A.ATTACK_RANGE) this.steerToward(a, foe.x, foe.y);
      else {
        a.moveDir = { x: 0, y: 0 };
        if (a.attackCd <= 0 && a.pose !== 'attack') {
          a.attackCd = A.ATTACK_CD;
          a.pendingHit = 0.35;
          a.play('attack', { frameTime: 0.13 });
        }
      }
      return;
    }

    // 无敌人：跟随玩家
    const dp = Math.hypot(P.x - a.x, P.y - a.y);
    if (dp > A.FOLLOW_DIST) {
      this.steerToward(a, P.x, P.y);
      // 避免与玩家重叠：靠近时减速
      if (dp < A.FOLLOW_DIST + 8) a.moveDir = { x: a.moveDir.x * 0.4, y: a.moveDir.y * 0.4 };
    } else {
      a.moveDir = { x: 0, y: 0 };
      a.facing = P.facing;
      a.play('idle', { loop: true });
    }
  }
};
