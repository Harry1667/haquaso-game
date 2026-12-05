// 僅辨識鍛造介面的公開控制，不修改事件、不播放任意click或每像素畫筆聲。
export function initUiAudio({ play, isAudible }) {
  const panel = document.getElementById('hud-forge');
  let pendingShot = false;
  function visible(node) { return node && !node.closest?.('[hidden]'); }
  document.addEventListener('click', (event) => {
    const button = event.target?.closest?.('button');
    const forge = button?.closest?.('.f-panel');
    if (!forge || button.disabled || !visible(button)) return;
    const data = button.dataset, selected = button.classList.contains('f-on');
    if (data.act === 'shoot') pendingShot = true;
    else if (['drawforge', 'upload', 'close', 'again'].includes(data.act)) pendingShot = false;
    let name;
    if (data.tab && !selected) name = 'forge-tab';
    else if (data.kind) name = 'forge-kind';
    else if ((data.color || data.size) && !selected || data.act === 'eraser') name = 'forge-tool';
    else name = { clear: 'forge-clear', undo: 'forge-undo', again: 'forge-tab', upload: 'forge-upload' }[data.act];
    if (name && isAudible()) play(name);
    // close、送出、補充武器已有真正狀態事件；不再疊按鈕音假裝成功。
  }, true);
  if (typeof MutationObserver !== 'function') return;
  let lastError = '', lastToast = null, lastCount = '';
  if (!panel) return;
  const observer = new MutationObserver(() => {
    const errors = [panel.querySelector('.f-error'), panel.querySelector('.f-camoff')];
    const message = errors.map((node) => node?.textContent?.trim() || '').join('|');
    if (message !== lastError) {
      lastError = message;
      if (errors.some((node) => node?.textContent?.trim() && visible(node))) {
        pendingShot = false;
        if (isAudible()) play('failed');
      }
    }
    const toast = [...panel.querySelectorAll('.f-toast')].at(-1);
    if (toast !== lastToast) {
      lastToast = toast;
      if (toast?.textContent?.includes('要到鍛造爐旁邊才能鍛造') && visible(toast) && isAudible()) play('action-denied');
    }
    const count = panel.querySelector('.f-count');
    const digit = visible(count) && /^[123]$/.test(count.textContent) ? count.textContent : '';
    if (digit && digit !== lastCount && isAudible()) play('camera-count');
    lastCount = digit;
    const forge = panel.querySelector('.f-panel');
    if (forge?.hidden) pendingShot = false;
    if (pendingShot && visible(panel.querySelector('[data-view="wait"]'))) {
      pendingShot = false;
      if (isAudible()) play('camera-shutter');
    }
  });
  observer.observe(panel, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
}
