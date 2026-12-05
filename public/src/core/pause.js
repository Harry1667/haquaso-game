// 共用：Esc 暫停。只有隊長（丙）可以改。
// 做法：game.paused 原本就是「world 和 combat 這一格要不要更新」的開關，鍛造面板、開場、打擊停頓都在用。
// 這裡把它換成「別人設的值 或 玩家按了暫停」，所以玩家暫停期間，打擊停頓到期、鍛造面板關閉都不會把遊戲偷偷解除暫停。
const UNLOCK_GRACE = 400; // 滑鼠鎖定被放開時如果剛好在打擊停頓中，最多等這麼久（毫秒）再補上暫停
const DOUBLE_EVENT_GAP = 300; // 有些瀏覽器按 Esc 會同時送出「放開滑鼠」和按鍵兩個事件，這段時間內只算一次

export function initPause(game) {
  const canvas = game.renderer.domElement;
  let others = Boolean(game.paused); // 鍛造面板、開場、打擊停頓設的值
  let user = false; // 玩家自己按的暫停
  let changedAt = 0;
  let wasLocked = false;

  Object.defineProperty(game, 'paused', {
    get: () => others || user,
    set: (value) => { others = Boolean(value); },
    configurable: true,
    enumerable: true,
  });

  const overlay = document.createElement('div');
  overlay.className = 'p-pause';
  overlay.hidden = true;
  overlay.innerHTML = `
    <div class="p-pause-box" role="dialog" aria-modal="true" aria-label="遊戲暫停">
      <div class="p-pause-title">暫停</div>
      <button type="button" class="p-pause-resume">繼續遊戲</button>
      <div class="p-pause-hint">按 Esc 或點「繼續遊戲」回到遊戲</div>
    </div>`;
  document.getElementById('hud').appendChild(overlay);
  const resumeButton = overlay.querySelector('.p-pause-resume');

  // 只有遊戲真的在進行時才能暫停：開場、鍛造面板、結算畫面、打擊停頓中都不算
  let ended = false; // 勝利或失敗之後只剩結算畫面，不再需要暫停
  for (const name of ['game:won', 'game:lost']) game.events.on(name, () => { ended = true; });
  function canPause() {
    return !user && !others && !ended && game.player?.alive !== false;
  }

  function setUserPaused(value) {
    if (user === value) return;
    user = value;
    game.userPaused = value; // 給其他模組看（例如暫停時不開鍛造面板）
    changedAt = performance.now();
    overlay.hidden = !value;
    game.events.emit(value ? 'game:paused' : 'game:resumed', {});
    if (value) {
      if (document.pointerLockElement) document.exitPointerLock();
      resumeButton.focus({ preventScroll: true });
    } else {
      resumeButton.blur();
    }
  }

  window.addEventListener('keydown', (event) => {
    if (event.code !== 'Escape' || event.repeat) return;
    if (performance.now() - changedAt < DOUBLE_EVENT_GAP) return;
    if (user) setUserPaused(false);
    else if (canPause()) setUserPaused(true);
  });

  // 滑鼠鎖定時按 Esc，瀏覽器只會放開滑鼠、不一定把按鍵交給網頁，所以「鎖定被放開」也當成按了暫停。
  // 切到別的視窗也會放開鎖定，順便暫停，回來不會發現主角被打死。
  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === canvas;
    const released = wasLocked && !locked;
    wasLocked = locked;
    if (!released || user) return;
    if (canPause()) {
      setUserPaused(true);
      return;
    }
    // 剛好卡在打擊停頓（others 短暫為 true）：停頓結束後補上暫停。鍛造面板或結算造成的放開不會在這麼短的時間內解除，所以不會誤判。
    const started = performance.now();
    const timer = setInterval(() => {
      if (user || document.pointerLockElement || performance.now() - started > UNLOCK_GRACE) clearInterval(timer);
      else if (canPause()) {
        clearInterval(timer);
        setUserPaused(true);
      }
    }, 50);
  });

  resumeButton.addEventListener('click', async () => {
    setUserPaused(false);
    // 這一下點擊就是瀏覽器要求的使用者操作，順便把滑鼠鎖回畫面；觸控裝置或被拒絕就算了，玩家再點一下畫面即可
    if (matchMedia('(pointer: coarse)').matches || typeof canvas.requestPointerLock !== 'function') return;
    try {
      await canvas.requestPointerLock();
    } catch (error) {
      console.warn('繼續遊戲時鎖定滑鼠指標失敗：', error);
    }
  });
}
