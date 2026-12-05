// 精準公開UI控制與目標鎖定聲音；不讓任意click、重選或隱藏控制產生聲音。
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { makeAudioHarness, routedSources } = require('./audio-check.cjs');

async function checkUiAudio() {
  const h = await makeAudioHarness(new Map([['handy-arsenal-music-volume', '0']]));
  await h.window.dispatch('pointerdown', { target: h.canvas }); await h.assets.flush();
  const ctx = h.contexts[0], count = () => routedSources(ctx, ctx.gains[1]).length;
  function button(dataset, { selected = false, hidden = false, disabled = false, forge = true } = {}) {
    return { dataset, disabled, classList: { contains: () => selected }, closest(selector) {
      return selector === 'button' ? this : selector === '.f-panel' ? forge && {} : selector === '[hidden]' ? hidden && {} : null;
    } };
  }
  const styles = new Set();
  for (const dataset of [{ tab: 'cam' }, { kind: '刀劍' }, { color: '#ff0000' }, { size: '16' },
    { act: 'eraser' }, { act: 'clear' }, { act: 'undo' }, { act: 'again' }, { act: 'upload' }]) {
    ctx.advance(1); const before = count();
    await h.document.dispatch('click', { target: button(dataset) });
    assert.ok(count() > before, `${JSON.stringify(dataset)}具有對應操作回饋`);
    styles.add(JSON.stringify(ctx.sources.slice(before).map((source) => ({
      pitch: source.frequency.values.map((event) => event.value),
      filter: [...source.routeAtStart].filter((node) => node.kind === 'filter').map((node) => node.frequency.values.map((event) => event.value)),
    }))));
  }
  assert.ok(styles.size >= 6, '翻頁、工具、材質、抹除、復原、選檔不共用一個泛用點擊音');
  for (const target of [button({}, {}), button({ act: 'clear' }, { forge: false }),
    button({ tab: 'draw' }, { selected: true }), button({ color: '#fff' }, { selected: true }),
    button({ act: 'undo' }, { disabled: true }), button({ act: 'clear' }, { hidden: true }),
    button({ act: 'close' }), button({ act: 'drawforge' }), button({ act: 'shoot' })]) {
    ctx.advance(1); const before = count(); await h.document.dispatch('click', { target });
    assert.equal(count(), before, '任意/隱藏/停用/重選控制不響；已有真開關與送出事件不雙播');
  }
  await h.mute.dispatch('click'); const quiet = count();
  await h.document.dispatch('click', { target: button({ act: 'clear' }) }); assert.equal(count(), quiet);
  await h.mute.dispatch('click'); ctx.advance(1);
  h.game.time = 0.1; h.audio.update(0.016); ctx.advance(1);

  const a = { id: 'a', alive: true }, b = { id: 'b', alive: true };
  let before = count(); h.game.player.lockTarget = a; h.audio.update(0.016);
  assert.ok(count() > before, '真公開鎖定目標改變有鎖定音');
  const locked = count(); h.audio.update(0.016); assert.equal(count(), locked);
  ctx.advance(0.2); h.game.player.lockTarget = b; h.audio.update(0.016); assert.ok(count() > locked);
  ctx.advance(0.2); before = count(); h.game.player.lockTarget = null; h.audio.update(0.016); assert.ok(count() > before);
  ctx.advance(0.2); before = count(); h.game.input.press('Tab'); h.audio.update(0.016); h.game.input.endFrame();
  assert.ok(count() > before, 'Tab但沒有目標用短失敗觸點');
  h.game.paused = true; before = count(); h.game.player.lockTarget = a; h.audio.update(0.016);
  h.game.paused = false; h.audio.update(0.016); assert.equal(count(), before, '暫停中的目標變動被消費，不補播');

  const { initUiAudio } = await import('./ui-audio.js');
  const savedDocument = globalThis.document, savedObserver = globalThis.MutationObserver;
  const messages = []; let notify, click, hidden = false, audible = true;
  const error = { textContent: '', closest: () => hidden ? {} : null };
  const cameraError = { textContent: '', closest: () => hidden ? {} : null };
  const countdown = { textContent: '', hidden: true, closest() { return this.hidden || hidden ? {} : null; } };
  const waiting = { hidden: true, closest() { return this.hidden || hidden ? {} : null; } };
  const forge = { get hidden() { return hidden; } };
  const toasts = [];
  const elements = { '.f-error': error, '.f-camoff': cameraError, '.f-count': countdown, '.f-panel': forge, '[data-view="wait"]': waiting };
  const uiPanel = { querySelector: (selector) => elements[selector], querySelectorAll: () => toasts };
  globalThis.document = { getElementById: (id) => id === 'hud-forge' ? uiPanel : null, addEventListener(name, fn) { click = fn; } };
  globalThis.MutationObserver = class { constructor(fn) { notify = fn; } observe() {} };
  try {
    initUiAudio({ play: (name) => messages.push(name), isAudible: () => audible });
    error.textContent = '畫布還是空的，先畫一點東西。'; notify(); notify();
    assert.deepEqual(messages, ['failed'], '同一可見錯誤只播一次');
    error.textContent = ''; notify(); error.textContent = '無法開啟鏡頭'; notify();
    assert.equal(messages.length, 2);
    hidden = true; error.textContent = '隱藏面板錯誤'; notify();
    hidden = false; notify(); assert.equal(messages.length, 2, '重新開啟不補播隱藏期間的舊錯誤');
    audible = false; error.textContent = '靜音中失敗'; notify(); assert.equal(messages.length, 2);
    audible = true; error.textContent = ''; cameraError.textContent = '開不了鏡頭'; notify();
    assert.equal(messages.at(-1), 'failed', '.f-camoff的權限／不支援錯誤也要有回饋');
    cameraError.textContent = ''; notify();
    click({ target: button({ act: 'shoot' }) });
    countdown.hidden = false;
    for (const value of ['3', '2', '1']) { countdown.textContent = value; notify(); notify(); }
    assert.equal(messages.filter((name) => name === 'camera-count').length, 3, '相機倒數只在數字改變發三次觸點');
    countdown.hidden = true; waiting.hidden = false; notify(); notify();
    assert.equal(messages.filter((name) => name === 'camera-shutter').length, 1, '真正進入鍛造wait才代表拍攝提交，不能任意click即快門');
    toasts.push({ textContent: '要到鍛造爐旁邊才能鍛造，找發著橘光的爐子', closest: () => null });
    notify(); notify(); assert.equal(messages.filter((name) => name === 'action-denied').length, 1);
  } finally { globalThis.document = savedDocument; globalThis.MutationObserver = savedObserver; }
  const fs = require('node:fs/promises'), path = require('node:path');
  const combat = await fs.readFile(path.join(__dirname, '../combat/index.js'), 'utf8');
  const restartSource = combat.slice(combat.indexOf('let restartPending = false;'));
  for (const audible of [true, false]) {
    let reloads = 0, plays = 0; const timers = [];
    const sandbox = vm.createContext({ game: { audio: { playInteraction(name) { assert.equal(name, 'restart'); plays++; return audible; } } },
      location: { reload() { reloads++; } }, setTimeout(fn, delay) { timers.push({ fn, delay }); } });
    vm.runInContext(restartSource, sandbox); vm.runInContext('restart(); restart();', sandbox);
    assert.equal(plays, 1, '重玩click／R重入只播放一次');
    assert.equal(reloads, audible ? 0 : 1);
    if (audible) { assert.equal(timers[0].delay, 80); timers[0].fn(); assert.equal(reloads, 1); }
  }
  h.game.events.emit('game:lost', {}); ctx.advance(0.3);
  before = count(); assert.equal(h.game.audio.playInteraction('restart'), true); assert.ok(count() > before, '終局僅重玩按鈕允許短確認音');
  assert.equal(h.game.audio.playInteraction('unknown'), false);
  return ['鍛造分頁、選類、畫筆／顏色、清除、復原與選檔分辨音色；排除任意click／停用／重選及既有事件雙播',
    '公開目標鎖定／切換／解除與無目標回饋，暫停消費不補播；可見鍛造錯誤去重、隱藏／靜音不晚補',
    '鏡頭權限錯誤、倒數與真拍攝提交、離爐拒絕皆依公開UI結果；重玩只延後80ms且重入安全、靜音立即重載'];
}
module.exports = { checkUiAudio };
if (require.main === module) {
  if (!vm.SourceTextModule) {
    const result = require('node:child_process').spawnSync(process.execPath, ['--experimental-vm-modules', __filename], { stdio: 'inherit' });
    process.exitCode = result.status ?? 1;
  } else checkUiAudio().then((checks) => console.log(JSON.stringify(checks, null, 2)))
    .catch((error) => { console.error(error); process.exitCode = 1; });
}
