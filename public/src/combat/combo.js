// 乙：連擊數字。連續命中時在畫面右側跳「N 連擊」，數字越大字越大、顏色越熱；
// 約 2.5 秒沒命中就歸零淡出。只用一個固定的畫面元素，不會越打越多。
const COMBO_TIMEOUT = 2.5; // 幾秒沒命中就歸零
const SHOW_FROM = 2; // 從第幾下開始顯示
const FULL_HEAT = 20; // 打到幾下時字最大、顏色最熱

let game;
let el = null;
let numberEl = null;
let count = 0;
let idle = 0;

export function initCombo(g, root) {
  game = g;
  count = 0;
  idle = 0;
  el = document.createElement('div');
  el.className = 'c-combo';
  el.hidden = true;
  el.innerHTML = '<b></b><span>連擊</span>';
  numberEl = el.querySelector('b');
  root.appendChild(el);
  // 復活後從頭算
  game.events.on('player:revived', reset);
}

// 每命中一下呼叫一次
export function comboHit() {
  count += 1;
  idle = 0;
  game.events.emit('combat:combo', { count });
  if (count < SHOW_FROM) return;
  const heat = Math.min(1, (count - SHOW_FROM) / (FULL_HEAT - SHOW_FROM));
  numberEl.textContent = String(count);
  el.style.setProperty('--s', (1 + heat * 0.9).toFixed(2));
  el.style.setProperty('--h', String(Math.round(52 - heat * 52))); // 黃 → 橘 → 紅
  el.hidden = false;
  // 重新觸發彈跳動畫
  el.classList.remove('c-combo-out', 'c-combo-pop');
  void el.offsetWidth;
  el.classList.add('c-combo-pop');
}

function reset() {
  if (!count) return;
  count = 0;
  idle = 0;
  game.events.emit('combat:combo', { count: 0 });
  if (el.hidden) return;
  el.classList.remove('c-combo-pop');
  el.classList.add('c-combo-out');
}

// dt 用真實時間（不受清場慢動作影響）
export function updateCombo(dt) {
  if (!count) return;
  idle += dt;
  if (idle >= COMBO_TIMEOUT) reset();
}

export const comboCount = () => count;
