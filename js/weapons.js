/* ============================================================
   weapons.js — 两把近战刀具定义（动作套系 / 攻击判定参数）
   ============================================================ */
const Weapons = {
  DEFS: {
    reshape: {                       // 重塑系列：快刀，出刀轻快、连招回旋
      id: 'reshape', name: '重塑·锯刃', series: '重塑',
      dmg: 14, reach: 22, arc: 1.55, cd: 0.40,
      frames: 3, frameTime: 0.085,   // 攻击动画帧
      active: [0.09, 0.20],          // 判定生效时间窗（秒）
      knock: 90,
      desc: '出刀极快、连招回旋的锯齿短刃。冷却短、攻速高，靠连击压制；单次伤害偏低。',
      pros: '攻速快 · 冷却短 · 连招顺滑', cons: '单次伤害低 · 距离较短'
    },
    blackmerchant: {                 // 黑商系列：重刃，突刺+上挑斩杀
      id: 'blackmerchant', name: '黑商·断斩', series: '黑商',
      dmg: 27, reach: 28, arc: 1.12, cd: 0.78,
      frames: 3, frameTime: 0.11,
      active: [0.16, 0.34],
      knock: 170,
      desc: '黑市流通的重型长刃：突刺接上挑斩杀，伤害极高、范围更长，但出刀与冷却较慢。',
      pros: '伤害高 · 范围长 · 强击退', cons: '出刀慢 · 冷却长'
    }
  },
  list() { return [this.DEFS.reshape, this.DEFS.blackmerchant]; },
  get(id) { return this.DEFS[id] || this.DEFS.reshape; },
  animDuration(id) { const d = this.get(id); return d.frames * d.frameTime; }
};
