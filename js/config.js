/* ============================================================
   config.js — 《摸金行动》全局数值配置
   所有平衡性数值集中在此，便于调参
   ============================================================ */
const CONFIG = {
  /* ---------- 渲染 ---------- */
  Render: {
    W: 480,            // 像素画布内部分辨率（宽）
    H: 270,            // 像素画布内部分辨率（高）
    TILE: 16,          // 单个瓦片边长（世界像素）
    ZOOMS: [1.6, 1.0, 0.65], // 视角缩放（近景 / 标准 / 全局），R 键循环
    ZOOM_NAMES: ['近景', '标准', '全局'],
    PIXEL_FONT: '10px "Courier New", monospace'
  },

  /* ---------- 地图：长弓溪谷 ---------- */
  Map: {
    W: 64, H: 48,          // 瓦片数量（64*16=1024 x 48*16=768 世界像素）
    RIVER_WIDTH: 3,        // 溪流基础宽度
    TREE_CLUSTERS: 10,     // 树林簇数量
    TREE_PER_CLUSTER: [4, 9],
    ROCK_CLUSTERS: 8,
    ROCK_PER_CLUSTER: [2, 5],
    OUTPOSTS: [3, 4],      // 据点（建筑）数量区间
    BUILDING_MIN: 6, BUILDING_MAX: 9, // 建筑边长区间（瓦片）
    SAFES_NORMAL: 6,       // 普通行动随机保险箱数量
    SAFES_SECRET: 8,       // 机密行动随机保险箱数量
    EXTRACT_COUNT: 2       // 撤离点数量
  },

  /* ---------- 玩家基础 ---------- */
  Player: {
    HP: 100,
    STAMINA: 100,
    SPEED: 46,             // 世界像素/秒
    SPRINT_MUL: 1.65,
    STAMINA_DRAIN: 26,     // 疾跑每秒消耗
    STAMINA_REGEN: 18,
    RADIUS: 6,             // 碰撞半径
    INTERACT_TIME: 2.2,    // 搜刮保险箱耗时（秒）
    REVIVE_HP: 0.45        // 队友救援后恢复比例（预留）
  },

  /* ---------- 战斗通用 ---------- */
  Combat: {
    IFRAME: 0.35,          // 受击无敌帧（秒）
    DEFEND_REDUCE: 0.65,   // 防御时正面减伤比例
    DEFEND_SPEED_MUL: 0.42,
    EXECUTE_HP_RATIO: 0.28,// 生命低于该比例可触发处决
    EXECUTE_DAMAGE: 999,   // 处决伤害（秒杀）
    KNOCKBACK_DECAY: 340,  // 击退衰减
    BLOOD_TTL: 0.5
  },

  /* ---------- 行动模式 ---------- */
  Modes: {
    normal: {
      id: 'normal', label: '普通行动', tag: '稳妥 · 低风险',
      color: '#76c442',
      allyCount: 1,          // AI 队友数量
      enemyCount: 5,         // AI 敌人数量
      enemyTier: 1.0,        // 敌人生命/伤害倍率
      eliteChance: 0.0,      // 精英概率
      lootMul: 1.0,          // 战利品价值倍率
      timeLimit: 0,          // 0 = 不限时
      extractAlways: true,   // 随时可撤离
      assignedSafes: 1,      // 分配给你的保险点位数
      deathLootKeep: 0.0,    // 阵亡保留战利品比例
      entryCost: 0,          // 入场消耗
      rewardBonus: 1.0,      // 结算奖励系数
      desc: '稳健的常规搜刮。敌人稀少、收益倍率 ×1.0、随时可撤离，适合练手与积累资产。'
    },
    secret: {
      id: 'secret', label: '机密行动', tag: '高危 · 高回报',
      color: '#e7c86a',
      allyCount: 1,
      enemyCount: 10,
      enemyTier: 1.75,
      eliteChance: 0.35,
      lootMul: 2.5,
      timeLimit: 180,        // 限时撤离（秒）
      extractAlways: false,
      assignedSafes: 2,
      deathLootKeep: 0.0,
      entryCost: 0,
      rewardBonus: 1.5,
      desc: '机密级高价值目标。敌人多且更强、存在精英、收益倍率 ×2.5；必须在 180 秒内撤离，超时失联将损失全部战利品。'
    }
  },

  /* ---------- 敌人 ---------- */
  Enemy: {
    HP: 46, DMG: 9, SPEED: 34,
    ELITE_HP_MUL: 2.1, ELITE_DMG_MUL: 1.6, ELITE_SPEED_MUL: 0.95,
    DETECT_RANGE: 150,     // 视野半径（世界像素）
    ATTACK_RANGE: 22,
    ATTACK_WINDUP: 0.45,   // 前摇
    ATTACK_CD: 1.25,
    LOSE_TARGET: 2.4,      // 丢失目标时间
    AGRO_SHARE_RANGE: 130  // 同伴受击时共享仇恨范围
  },

  /* ---------- 队友 AI ---------- */
  Ally: {
    HP: 80, DMG: 12, SPEED: 44,
    FOLLOW_DIST: 34,       // 跟随距离
    ATTACK_RANGE: 24,
    ATTACK_CD: 1.0,
    KEEP_UP: 260           // 距玩家过远时的追赶距离
  },

  /* ---------- 经济 ---------- */
  Economy: {
    // 保险箱内战利品价值的档位（会乘以模式倍率）
    SAFE_VALUES: [
      { name: '情报文件', value: 180, w: 30, color: '#cfe6b8' },
      { name: '军用电池', value: 320, w: 26, color: '#6db2c9' },
      { name: '黄金怀表', value: 520, w: 20, color: '#e7c86a' },
      { name: '加密芯片', value: 860, w: 14, color: '#76c442' },
      { name: '绝密档案', value: 1500, w: 10, color: '#d98bb0' }
    ],
    SMALL_LOOT_VALUE: 60,  // 地图散落小物资
    SMALL_LOOT_MUL: 0.6
  },

  /* ---------- 画布 UI 配色 ---------- */
  UI: {
    hp: '#d0503c', hpBg: '#3a1512',
    stamina: '#e7c86a', staminaBg: '#3a3215',
    skill: '#6db2c9', skillReady: '#76c442',
    text: '#e2f2d2', dim: '#aacb90', gold: '#f0d477',
    danger: '#e6684f', panel: '#0b1109', line: '#3c5a33'
  }
};
