// 甲：畫面左上的按鍵說明，以及第一次進遊戲時的鏡頭操作提示。
// 兩者都只在遊戲真的在跑（world.update 有被呼叫）時才計時，開場動畫和暫停不算。

const KEYS_DIM_AFTER = 12;
const LOOK_TIP_AFTER = 8;
const LOOK_TIP_TEXT = {
  mouse: '點一下畫面，用滑鼠轉視角（Esc 暫停）',
  touch: '在畫面右半邊拖曳可以轉視角',
};

export function createHudTips(game, root, cameraRig) {
  const keys = document.createElement('div');
  keys.className = 'w-keys';
  keys.innerHTML = `
    <span class="w-keys-line">WASD 移動　滑鼠 轉鏡頭　C 回正　Space 跳／滑翔</span>
    <span class="w-keys-line">J 攻擊　Shift 翻滾　Tab 鎖定　1–8 武器　F 鍛造</span>
    <span class="w-keys-line">Esc 暫停　H 收起說明</span>
    <span class="w-keys-more">H 按鍵說明</span>`;
  const lookTip = document.createElement('div');
  lookTip.className = 'w-look-tip';
  lookTip.setAttribute('role', 'status');
  lookTip.hidden = true;
  root.append(keys, lookTip);

  let playTime = 0;
  let keysShownAt = 0;
  let tipDone = false;
  let tipSuppressed = false;

  const isTouch = () => root.classList.contains('w-touch-enabled');

  function syncKeys() {
    // 觸控裝置完全不顯示鍵盤說明（CSS 也有同樣的保險）。
    keys.hidden = isTouch();
    keys.classList.toggle('w-keys-dim', playTime - keysShownAt >= KEYS_DIM_AFTER);
  }

  function endTip() {
    tipDone = true;
    lookTip.hidden = true;
  }

  // 鍛造台打開或遊戲結束時，提示不要留在畫面上。
  game.events.on('forge:open', () => {
    tipSuppressed = true;
    lookTip.hidden = true;
  });
  game.events.on('forge:close', () => {
    tipSuppressed = false;
  });
  for (const name of ['game:won', 'game:lost', 'player:died']) game.events.on(name, endTip);

  syncKeys();
  return {
    update(dt) {
      playTime += dt;
      if (game.input.pressed('KeyH') && !isTouch()) {
        // 已經收成一行就展開（再過 12 秒自己收起來），展開中就立刻收起來。
        const collapsed = playTime - keysShownAt >= KEYS_DIM_AFTER;
        keysShownAt = collapsed ? playTime : -KEYS_DIM_AFTER;
      }
      syncKeys();

      if (tipDone) return;
      if (cameraRig.looked || (!isTouch() && cameraRig.cannotLockPointer)) {
        endTip();
        return;
      }
      if (tipSuppressed || playTime < LOOK_TIP_AFTER) return;
      lookTip.textContent = isTouch() ? LOOK_TIP_TEXT.touch : LOOK_TIP_TEXT.mouse;
      lookTip.hidden = false;
    },
  };
}
