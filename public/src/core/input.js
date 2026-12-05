// 共用檔案：只有隊長（丙）可以改。
// 鍵盤和滑鼠輸入。用法：
//   game.input.held('KeyW')      這一格按鍵是否按著
//   game.input.pressed('KeyJ')   這一格是否「剛按下」（只會是 true 一格）
//   game.input.mouse             { dx, dy, left, right, clicked }  dx、dy 是這一格的移動量
// 觸控按鈕或虛擬搖桿用下面三個，效果和真的按鍵一樣：
//   game.input.press('KeyJ')          模擬「剛按下」一次
//   game.input.setHeld('KeyW', true)  模擬按著／放開
//   game.input.stick                  { x, y }  虛擬搖桿，各 -1 到 1；x 右為正、y 前為正。沒有搖桿時是 0
// 按鍵名稱用 KeyboardEvent.code（KeyW、Space、Digit1、ArrowLeft…）。

export function createInput(canvas) {
  const held = new Set();
  const pressed = new Set();
  const mouse = { dx: 0, dy: 0, left: false, right: false, clicked: false };
  const stick = { x: 0, y: 0 };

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
  // 手指觸控不當成滑鼠（否則拖曳轉鏡頭時會一直攻擊），觸控的操作由畫面上的按鈕負責
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') return;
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
    if (e.pointerType === 'touch') return;
    mouse.dx += e.movementX || 0;
    mouse.dy += e.movementY || 0;
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  return {
    held: (code) => held.has(code),
    pressed: (code) => pressed.has(code),
    mouse,
    stick,
    press: (code) => pressed.add(code),
    setHeld: (code, on) => {
      if (on) held.add(code);
      else held.delete(code);
    },
    // main.js 每一格結束時呼叫，清掉「剛按下」的狀態
    endFrame() {
      pressed.clear();
      mouse.dx = 0;
      mouse.dy = 0;
      mouse.clicked = false;
    },
  };
}
