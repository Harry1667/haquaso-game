// 共用檔案：只有隊長（丙）可以改。
// 鍵盤和滑鼠輸入。用法：
//   game.input.held('KeyW')      這一格按鍵是否按著
//   game.input.pressed('KeyJ')   這一格是否「剛按下」（只會是 true 一格）
//   game.input.mouse             { dx, dy, left, right, clicked }  dx、dy 是這一格的移動量
// 按鍵名稱用 KeyboardEvent.code（KeyW、Space、Digit1、ArrowLeft…）。

export function createInput(canvas) {
  const held = new Set();
  const pressed = new Set();
  const mouse = { dx: 0, dy: 0, left: false, right: false, clicked: false };

  const typing = () => {
    const el = document.activeElement;
    return !!el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
  };

  addEventListener('keydown', (e) => {
    if (typing()) return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
    if (!held.has(e.code)) pressed.add(e.code);
    held.add(e.code);
  });
  addEventListener('keyup', (e) => held.delete(e.code));
  addEventListener('blur', () => {
    held.clear();
    mouse.left = false;
    mouse.right = false;
  });

  // 只有點在畫布上才算遊戲操作；點在 HUD 的按鈕上不算
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button === 0) {
      mouse.left = true;
      mouse.clicked = true;
    }
    if (e.button === 2) mouse.right = true;
  });
  addEventListener('pointerup', (e) => {
    if (e.button === 0) mouse.left = false;
    if (e.button === 2) mouse.right = false;
  });
  addEventListener('pointermove', (e) => {
    mouse.dx += e.movementX || 0;
    mouse.dy += e.movementY || 0;
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  return {
    held: (code) => held.has(code),
    pressed: (code) => pressed.has(code),
    mouse,
    // main.js 每一格結束時呼叫，清掉「剛按下」的狀態
    endFrame() {
      pressed.clear();
      mouse.dx = 0;
      mouse.dy = 0;
      mouse.clicked = false;
    },
  };
}
