/* ============================================================
   input.js — 键盘 / 鼠标输入
   ============================================================ */
const Input = {
  down: {},        // 当前按住
  pressed: {},     // 本帧刚按下（边沿触发）
  released: {},    // 本帧刚松开
  mouse: { x: 240, y: 135, down: false, justDown: false, justUp: false },
  _canvas: null,

  init(canvas) {
    this._canvas = canvas;

    window.addEventListener('keydown', (e) => {
      // 阻止方向键滚动与空格滚动
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      if (!this.down[e.code]) this.pressed[e.code] = true;
      this.down[e.code] = true;
    });
    window.addEventListener('keyup', (e) => {
      this.down[e.code] = false;
      this.released[e.code] = true;
    });
    window.addEventListener('blur', () => { this.down = {}; });

    canvas.addEventListener('mousemove', (e) => {
      const r = canvas.getBoundingClientRect();
      const sx = CONFIG.Render.W / r.width;
      const sy = CONFIG.Render.H / r.height;
      this.mouse.x = (e.clientX - r.left) * sx;
      this.mouse.y = (e.clientY - r.top) * sy;
    });
    canvas.addEventListener('mousedown', () => { this.mouse.down = true; this.mouse.justDown = true; });
    canvas.addEventListener('mouseup', () => { this.mouse.down = false; this.mouse.justUp = true; });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  },

  isDown(code) { return !!this.down[code]; },
  justPressed(code) { return !!this.pressed[code]; },
  justReleased(code) { return !!this.released[code]; },

  // 方向输入 -> 归一化向量
  axis() {
    let x = 0, y = 0;
    if (this.isDown('KeyA') || this.isDown('ArrowLeft')) x -= 1;
    if (this.isDown('KeyD') || this.isDown('ArrowRight')) x += 1;
    if (this.isDown('KeyW') || this.isDown('ArrowUp')) y -= 1;
    if (this.isDown('KeyS') || this.isDown('ArrowDown')) y += 1;
    const len = Math.hypot(x, y);
    if (len > 0) { x /= len; y /= len; }
    return { x, y, len: len > 0 ? 1 : 0 };
  },

  // 每帧末尾清除边沿状态
  postUpdate() {
    this.pressed = {};
    this.released = {};
    this.mouse.justDown = false;
    this.mouse.justUp = false;
  }
};
