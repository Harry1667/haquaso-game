// 甲：滑鼠滾輪切換武器。往下滾＝下一把、往上滾＝上一把，頭尾循環。
// 切換一律走丙的 game.inventory.select(i)，跟按數字鍵 1–8 是同一個函式（武器欄沒有空格：weapons 是連續的陣列）。
// 鍛造面板開著、暫停、開場或過場中不切。

const STEP_INTERVAL = 110; // 毫秒；觸控板一次滑動會送出一長串事件，隔這麼久才算下一格

export function initWheelSelect(game) {
  let lastStep = 0;

  function busy() {
    return game.paused || game.userPaused || !game.player?.alive
      || Boolean(document.querySelector('.f-panel:not([hidden])'))
      || document.getElementById('hud-intro')?.childElementCount > 0;
  }

  window.addEventListener('wheel', (event) => {
    const inventory = game.inventory;
    const count = inventory?.weapons?.length ?? 0;
    if (!event.deltaY || count < 2 || busy()) return;
    const now = performance.now();
    if (now - lastStep < STEP_INTERVAL) return;
    lastStep = now;
    const step = event.deltaY > 0 ? 1 : -1;
    inventory.select((inventory.index + step + count) % count);
  }, { passive: true });
}
