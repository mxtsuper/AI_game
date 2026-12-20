/* ============================================================
   characters.js — 两个可玩角色 + 专属技能
   暴龙：喷嚏（锥形击退眩晕） / 炸弹投掷（AoE）
   风衣：治疗（自身+队友回血） / 烟雾弹（遮蔽敌人视野）
   ============================================================ */

const Skills = {
  /* ---------------- 暴龙·喷嚏 ---------------- */
  sneeze: {
    id: 'sneeze', name: '喷嚏', key: 'Q', cd: 6.5, anim: 'cast', animTime: 0.30, icon: '#7fe0a0',
    desc: '朝面向喷出喷嚏：锥形范围内敌人被击退并眩晕 1.6 秒，附带少量伤害。',
    cast(world, caster, aim) {
      const RANGE = 74, ARC = 0.62;
      for (const t of world.entities) {
        if (t.dead || t.team === caster.team) continue;
        if (!Combat.inArc(caster, t, RANGE, ARC)) continue;
        Combat.damage(world, t, 4, { source: caster, type: 'skill', knock: 200 });
        t.stunTimer = Math.max(t.stunTimer, 1.6);
        t.alerted = true; t.target = caster;
      }
      // 特效：喷嚏锥
      for (let f = 0; f < 3; f++)
        world.fx.push({ k: 'sprite', img: Pixels.sneeze(f), x: caster.x, y: caster.y - 4, rot: caster.facing, t: -f * 0.04, ttl: 0.28, anchor: 'center' });
      world.fx.push({ k: 'text', x: caster.x, y: caster.y - 16, t: 0, ttl: 0.7, txt: '喷嚏!', color: '#7fe0a0' });
      world.shake(2);
    }
  },

  /* ---------------- 暴龙·炸弹投掷 ---------------- */
  bomb: {
    id: 'bomb', name: '炸弹投掷', key: 'E', cd: 9.0, anim: 'throw', animTime: 0.33, icon: '#ff8a4a',
    desc: '向准星方向抛出炸弹，落地后爆炸：范围伤害并强击退。',
    cast(world, caster, aim) {
      const p = aimTarget(world, caster, aim, 130);
      world.projectiles.push({ type: 'bomb', x: caster.x, y: caster.y - 6, tx: p.x, ty: p.y, t: 0, dur: 0.55, z: 0, owner: caster });
      world.fx.push({ k: 'text', x: caster.x, y: caster.y - 16, t: 0, ttl: 0.6, txt: '炸弹!', color: '#ff8a4a' });
    }
  },

  /* ---------------- 风衣·治疗 ---------------- */
  heal: {
    id: 'heal', name: '急救治疗', key: 'Q', cd: 11.0, anim: 'cast', animTime: 0.36, icon: '#5fe08a',
    desc: '释放治疗波：自身与范围内队友（AI 队友）同时回复生命。',
    cast(world, caster, aim) {
      const RANGE = 84, AMT = 34;
      const targets = [caster, ...world.entities.filter(e => e.team === caster.team && e !== caster && !e.dead && e.role === 'ally' && Math.hypot(e.x - caster.x, e.y - caster.y) < RANGE)];
      for (const t of targets) {
        t.hp = Math.min(t.maxHp, t.hp + AMT);
        for (let f = 0; f < 3; f++)
          world.fx.push({ k: 'sprite', img: Pixels.heal(f), x: t.x, y: t.y, t: f * 0.08, ttl: 0.5, anchor: 'center' });
        world.fx.push({ k: 'text', x: t.x, y: t.y - 18, t: 0, ttl: 0.8, txt: '+' + AMT, color: '#5fe08a' });
      }
      world.fx.push({ k: 'ring', x: caster.x, y: caster.y, t: 0, ttl: 0.5, r: RANGE, color: '#5fe08a' });
    }
  },

  /* ---------------- 风衣·烟雾弹 ---------------- */
  smoke: {
    id: 'smoke', name: '烟雾弹', key: 'E', cd: 8.0, anim: 'throw', animTime: 0.33, icon: '#b9c4cf',
    desc: '投掷烟雾弹，形成遮蔽区：进入烟雾的敌人会丢失目标视野。',
    cast(world, caster, aim) {
      const p = aimTarget(world, caster, aim, 150);
      world.projectiles.push({ type: 'smoke', x: caster.x, y: caster.y - 6, tx: p.x, ty: p.y, t: 0, dur: 0.6, z: 0, owner: caster });
      world.fx.push({ k: 'text', x: caster.x, y: caster.y - 16, t: 0, ttl: 0.6, txt: '烟雾弹!', color: '#b9c4cf' });
    }
  }
};

// 计算投掷落点（限制最大距离，且不可落在墙内）
function aimTarget(world, caster, aim, maxDist) {
  let dx = aim.x - caster.x, dy = aim.y - caster.y;
  const d = Math.hypot(dx, dy) || 1;
  const dist = Math.min(d, maxDist);
  let x = caster.x + dx / d * dist, y = caster.y + dy / d * dist;
  for (let i = 0; i < 6 && GameMap.hit(x, y, 6); i++) { x = caster.x + dx / d * dist * (1 - i * 0.15); y = caster.y + dy / d * dist * (1 - i * 0.15); }
  return { x, y };
}

const Characters = {
  DEFS: {
    rex: {
      id: 'rex', name: '暴龙', kind: 'rex', tag: '重装先锋',
      hpMul: 1.18, speedMul: 0.94,
      skills: ['sneeze', 'bomb'],
      desc: '体格壮硕的先锋干员。专属技能【喷嚏】可击退眩晕前方敌人，【炸弹投掷】提供范围爆发。',
      stats: { 生命: '高', 机动: '中', 爆发: '高', 控制: '强' }
    },
    coat: {
      id: 'coat', name: '风衣', kind: 'coat', tag: '支援干员',
      hpMul: 0.96, speedMul: 1.06,
      skills: ['heal', 'smoke'],
      desc: '身着风衣的支援干员。专属技能【急救治疗】为自己与队友回复生命，【烟雾弹】遮蔽敌人视野创造机会。',
      stats: { 生命: '中', 机动: '高', 爆发: '中', 支援: '强' }
    }
  },
  list() { return [this.DEFS.rex, this.DEFS.coat]; },
  get(id) { return this.DEFS[id] || this.DEFS.rex; },
  skillsOf(id) { return this.get(id).skills.map(s => Skills[s]); }
};
