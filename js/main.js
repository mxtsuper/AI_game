/* ============================================================
   main.js — 启动入口
   ============================================================ */
window.addEventListener('DOMContentLoaded', () => {
  UI.init();
  Game.init(document.getElementById('game'));
  // 初始展示主菜单
  UI.show('main');
});
