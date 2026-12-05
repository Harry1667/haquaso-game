// 本機驗證：node public/src/audio/audio-check.cjs
// 以 DOM／Web Audio 替身檢查混音與事件行為；不能取代瀏覽器試聽。
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const vm = require('node:vm');

class Events {
  constructor() { this.listeners = new Map(); }
  addEventListener(name, fn, capture = false) {
    const list = this.listeners.get(name) || [];
    list.push({ fn, capture: capture === true || Boolean(capture?.capture) });
    this.listeners.set(name, list);
  }
  removeEventListener(name, fn) { this.listeners.set(name, (this.listeners.get(name) || []).filter((entry) => entry.fn !== fn)); }
  async dispatch(type, values = {}) {
    const event = { type, target: this, defaultPrevented: false, stopped: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.stopped = true; },
      stopImmediatePropagation() { this.stopped = true; }, ...values };
    const list = [...this.listeners.get(type) || []].sort((a, b) => Number(b.capture) - Number(a.capture));
    for (const { fn } of list) { await fn(event); if (event.stopped) break; }
    return event;
  }
}

async function makeAudioHarness(storage = new Map()) {
  const errors = [], warnings = [], contexts = [];
  const window = new Events();
  const document = new Events();
  class Element extends Events {
    constructor(tag) {
      super(); this.tagName = tag.toUpperCase(); this.children = []; this.parentNode = null;
      this.attributes = {}; this.hidden = false; this.className = ''; this.textContent = '';
    }
    setAttribute(key, value) { this.attributes[key] = String(value); }
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
    contains(child) { return Boolean(child) && (child === this || this.children.some((node) => node.contains(child))); }
    focus() {
      const before = document.activeElement;
      document.activeElement = this;
      for (let node = before; node; node = node.parentNode) void node.dispatch('focusout', { target: before, relatedTarget: this });
      for (let node = this; node; node = node.parentNode) void node.dispatch('focusin', { target: this });
    }
    blur() { if (document.activeElement === this) document.body.focus(); }
  }
  document.hidden = false;
  document.body = new Element('body'); document.activeElement = document.body;
  const hud = new Element('div'); hud.id = 'hud-audio'; document.body.appendChild(hud);
  document.createElement = (tag) => new Element(tag);
  const all = (root = document.body) => [root, ...root.children.flatMap((child) => all(child))];
  document.getElementById = (id) => all().find((node) => node.id === id);
  document.exitPointerLock = () => { document.pointerLockElement = null; };
  const parameter = () => ({ value: 0, values: [],
    setValueAtTime(value, at) { this.value = value; this.values.push({ value, at }); },
    setTargetAtTime(value, at) { this.value = value; this.values.push({ value, at }); },
    exponentialRampToValueAtTime(value, at) { this.values.push({ value, at }); },
    linearRampToValueAtTime(value, at) { this.values.push({ value, at }); },
    cancelScheduledValues() {}, cancelAndHoldAtTime() {},
  });
  class AudioContext {
    constructor() {
      this.currentTime = 0; this.state = 'suspended'; this.sampleRate = 8000;
      this.destination = {}; this.sources = []; this.gains = []; this.compressors = []; this.maxActive = 0;
      contexts.push(this);
    }
    async resume() { this.state = 'running'; }
    async suspend() { this.state = 'suspended'; }
    node(values) { return Object.assign({ connections: [], connect(to) { this.connections.push(to); }, disconnect() { this.connections = []; } }, values); }
    createGain() { const node = this.node({ gain: parameter() }); this.gains.push(node); return node; }
    createDynamicsCompressor() {
      const node = this.node(Object.fromEntries(['threshold', 'knee', 'ratio', 'attack', 'release'].map((key) => [key, parameter()])));
      this.compressors.push(node); return node;
    }
    createBiquadFilter() { return this.node({ frequency: parameter(), Q: parameter() }); }
    createBuffer(_channels, length) { return { getChannelData: () => new Float32Array(length) }; }
    source(noise) {
      const context = this;
      const source = this.node({ noise, frequency: parameter(), active: false,
        start(at) { this.startAt = at; this.active = true; context.maxActive = Math.max(context.maxActive, context.sources.filter((s) => s.active).length); },
        stop(at = context.currentTime) { this.stopAt = at; if (at <= context.currentTime) this.finish(); },
        finish() { if (!this.active) return; this.active = false; this.onended?.(); },
      });
      this.sources.push(source); return source;
    }
    createOscillator() { return this.source(false); }
    createBufferSource() { return this.source(true); }
    advance(seconds) { this.currentTime += seconds; for (const source of this.sources) if (source.stopAt <= this.currentTime) source.finish(); }
  }
  window.AudioContext = AudioContext;
  const listeners = new Map();
  const game = { monsters: [], paused: false, events: {
    on(name, fn) { const list = listeners.get(name) || []; list.push(fn); listeners.set(name, list); },
    emit(name, payload) { for (const fn of listeners.get(name) || []) fn(payload); },
  } };
  const sandbox = vm.createContext({ window, document, Math, Float32Array,
    addEventListener: window.addEventListener.bind(window),
    localStorage: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    console: { warn: (...args) => warnings.push(args.map(String).join(' ')), error: (...args) => errors.push(args.map(String).join(' ')) },
  });
  // 模組不含 import；僅移除 export 關鍵字，執行同一份產品程式與真正的 core.input。
  const source = await fs.readFile(path.join(__dirname, 'index.js'), 'utf8');
  const audio = vm.runInContext(`(() => { ${source.replace(/^export /gm, '')}\nreturn {init, update}; })()`, sandbox);
  const coreSource = await fs.readFile(path.join(__dirname, '../core/input.js'), 'utf8');
  const createInput = vm.runInContext(`(() => { ${coreSource.replace(/^export /gm, '')}\nreturn createInput; })()`, sandbox);
  const canvas = new Element('canvas'); document.body.appendChild(canvas);
  game.input = createInput(canvas);
  await audio.init(game);
  return { game, audio, contexts, window, document, errors, warnings, storage, hud, canvas, sandbox, Element,
    button: game.audio.toggleButton,
    mute: all().find((node) => node.className === 'c-audio-mute'),
    close: all().find((node) => node.className === 'c-audio-close'),
    panel: document.getElementById('c-audio-panel'),
    music: document.getElementById('c-audio-music'), effects: document.getElementById('c-audio-effects'),
  };
}

async function checkAudio() {
  const results = [];
  const h = await makeAudioHarness();
  h.audio.update(0.016);
  h.game.audio.playEffect('explode');
  assert.equal(h.contexts.length, 0, '手勢前不可啟用 AudioContext');
  await h.window.dispatch('pointerdown', { target: h.canvas });
  const ctx = h.contexts[0];
  const [master, effectsBus, musicBus] = ctx.gains;
  assert.equal(master.gain.value, 0.24);
  assert.equal(effectsBus.gain.value, 0.8); assert.equal(musicBus.gain.value, 0.28);
  assert.equal(h.game.audio.toggleButton, h.button);
  assert.equal(typeof h.game.audio.playForgeHammer, 'function');
  const musicAutomation = musicBus.gain.values.length;
  const effectsAutomation = effectsBus.gain.values.length;
  for (let i = 0; i < 60; i++) h.audio.update(0.016);
  assert.equal(musicBus.gain.values.length, musicAutomation, '同音量不可每幀堆疊 BGM 淡變');
  assert.equal(effectsBus.gain.values.length, effectsAutomation, '同音量不可每幀堆疊 SFX 淡變');
  h.music.value = '35'; await h.music.dispatch('input');
  h.effects.value = '60'; await h.effects.dispatch('input');
  assert.ok(Math.abs(musicBus.gain.value - 0.098) < 1e-10);
  assert.equal(effectsBus.gain.value, 0.48);
  assert.equal(h.music.attributes['aria-valuetext'], '35%');
  assert.equal(h.storage.get('handy-arsenal-music-volume'), '35');
  h.game.paused = true; h.audio.update(0.016);
  assert.ok(Math.abs(musicBus.gain.value - 0.042) < 1e-10, '暫停混音應保留使用者音量比例');
  assert.equal(h.button.hidden, false, '短命中停頓不應讓喇叭閃動');
  for (let i = 0; i < 11; i++) h.audio.update(0.05);
  assert.equal(h.button.hidden, false, '開場暫停仍可調整音量');
  h.game.paused = false; h.audio.update(0.016);
  h.music.value = '0'; await h.music.dispatch('input');
  assert.equal(musicBus.gain.value, 0, '可單獨關閉音樂');
  assert.equal(effectsBus.gain.value, 0.48, '音樂音量不影響音效');
  ctx.advance(2);
  const noMusic = ctx.sources.length;
  for (let i = 0; i < 10; i++) { h.audio.update(0.05); ctx.advance(0.42); }
  assert.equal(ctx.sources.length, noMusic, '音樂 0% 不應建立無聲 BGM 聲部');
  h.effects.value = '0'; await h.effects.dispatch('input');
  h.game.audio.playEffect('explode');
  assert.equal(ctx.sources.length, noMusic, '音效 0% 不應建立無聲聲部');
  h.effects.value = '60'; await h.effects.dispatch('input'); ctx.advance(1);
  results.push('原混音、音樂／音效獨立 0–100%、百分比、儲存、暫停比例、避免每幀重排音量');

  ctx.advance(2);
  for (const effect of ['explode', 'burn', 'pull', 'pull-end', 'trap', 'trap-trigger', 'heal', 'dud']) {
    const before = ctx.sources.length;
    h.game.audio.playEffect(effect);
    assert.ok(ctx.sources.length > before, `${effect} 應發出效果音`);
    const once = ctx.sources.length;
    h.game.audio.playEffect(effect);
    assert.equal(ctx.sources.length, once, `${effect} 同時重複呼叫應去重`);
    ctx.advance(1);
    h.game.audio.playEffect(effect);
    assert.ok(ctx.sources.length > once, `${effect} 冷卻後可重播`);
    ctx.advance(1);
  }
  const beforeBlock = ctx.sources.length;
  h.game.events.emit('player:blocked', {});
  assert.ok(ctx.sources.length > beforeBlock, '盾擋事件應播放金屬音');
  const beforeUnknown = ctx.sources.length;
  h.game.audio.playEffect('unknown');
  h.game.audio.playEffect('toString'); h.game.audio.playEffect('__proto__');
  assert.equal(ctx.sources.length, beforeUnknown, '未知效果不應報錯或誤播');
  const weapon = { attackStyle: 'smash' };
  for (let i = 0; i < 100; i++) {
    ctx.currentTime += 0.08;
    h.game.events.emit('player:attack', { weapon });
    h.game.events.emit('monster:hit', { monster: {}, multiplier: 2, weapon });
    h.audio.update(0.016);
  }
  assert.ok(ctx.maxActive <= 24, `最多 24 聲部，目前 ${ctx.maxActive}`);
  await h.mute.dispatch('click'); ctx.advance(0.03);
  assert.equal(master.gain.value, 0);
  assert.equal(ctx.sources.filter((s) => s.active).length, 0, '靜音應停止並清除所有聲部');
  const mutedCount = ctx.sources.length;
  h.game.audio.playEffect('heal'); h.audio.update(1);
  assert.equal(ctx.sources.length, mutedCount, '靜音期間不建立新聲部');
  await h.mute.dispatch('click');
  assert.equal(master.gain.value, 0.24);
  assert.equal(effectsBus.gain.value, 0.48, '取消靜音保留通道音量');
  results.push('八種效果、盾擋事件、效果冷卻、24 聲部上限、靜音清理與還原');

  h.game.input.setHeld('KeyW', true); h.game.input.press('KeyJ'); h.game.input.mouse.right = true;
  h.document.pointerLockElement = h.canvas;
  await h.button.dispatch('click');
  assert.equal(h.panel.hidden, false); assert.equal(h.document.activeElement, h.mute);
  assert.equal(h.button.attributes['aria-expanded'], 'true');
  assert.equal(h.button.attributes['aria-pressed'], undefined, '喇叭是設定入口，不可宣稱為靜音切換');
  assert.equal(h.mute.attributes['aria-pressed'], 'false');
  assert.equal(h.document.pointerLockElement, null);
  assert.equal(h.game.paused, false, '音量面板不可暫停遊戲');
  assert.equal(h.game.input.held('KeyW'), false); assert.equal(h.game.input.pressed('KeyJ'), false);
  assert.equal(h.game.input.mouse.right, false);
  h.game.paused = true; h.audio.update(0.05);
  assert.equal(h.panel.hidden, false, '短打擊停頓不應關閉已開音量面板');
  h.game.paused = false; h.audio.update(0.016);
  h.music.focus();
  for (const code of ['KeyJ', 'KeyF', 'Space', 'Digit1', 'ArrowLeft']) {
    const key = await h.window.dispatch('keydown', { code, target: h.music });
    assert.equal(h.game.input.pressed(code), false, `${code} 不可穿透`);
    assert.equal(key.defaultPrevented, false, `${code} 保留原生控制操作`);
  }
  await h.window.dispatch('keydown', { code: 'Tab', target: h.music });
  assert.equal(h.document.activeElement, h.effects);
  await h.window.dispatch('keydown', { code: 'Tab', target: h.effects });
  assert.equal(h.document.activeElement, h.button, 'Tab 在設定面板與喇叭內循環');
  assert.equal(h.panel.hidden, false);
  h.music.focus();
  h.game.input.setHeld('KeyW', true);
  await h.window.dispatch('keyup', { code: 'KeyW', target: h.music });
  assert.equal(h.game.input.held('KeyW'), false, 'keyup 不可阻止釋放舊按鍵');
  await h.window.dispatch('keydown', { code: 'Escape', target: h.music });
  assert.equal(h.panel.hidden, true); assert.equal(h.document.activeElement, h.button);
  await h.button.dispatch('click'); h.canvas.focus();
  assert.equal(h.panel.hidden, true, '焦點離開應收起面板');
  await h.button.dispatch('click'); await h.window.dispatch('blur');
  assert.equal(h.panel.hidden, true, '離開視窗應收起面板');
  await h.button.dispatch('click'); h.game.events.emit('forge:open', {});
  assert.equal(h.panel.hidden, true); assert.equal(h.button.hidden, true);
  h.game.events.emit('forge:close', {}); h.audio.update(0.016);
  assert.equal(h.button.hidden, false);
  h.game.paused = true; h.audio.update(0.016); h.button.focus();
  let introTab = 0;
  h.window.addEventListener('keydown', (event) => { introTab++; event.stopImmediatePropagation(); }, true);
  await h.window.dispatch('keydown', { code: 'Tab', target: h.button });
  assert.equal(introTab, 1, '開場 Tab 留給原本焦點管理');
  await h.window.dispatch('keydown', { code: 'Enter', target: h.button });
  assert.equal(introTab, 1, '靜音 Enter 不可穿透開場');
  await h.button.dispatch('click');
  assert.equal(h.panel.hidden, false, '開場暫停時仍可開設定');
  assert.equal(h.game.paused, true, '調音量不能開始遊戲');
  await h.window.dispatch('keydown', { code: 'Tab', target: h.mute });
  assert.equal(h.document.activeElement, h.music);
  assert.equal(introTab, 1, '面板 Tab 不能被開場接走');
  await h.mute.dispatch('click');
  assert.equal(h.button.textContent, '🔇'); assert.equal(h.mute.attributes['aria-pressed'], 'true');
  await h.mute.dispatch('click');
  results.push('面板焦點、Escape／失焦／鍛造收起、解除滑鼠鎖定、真實 core.input 不穿透、開場按鈕相容');

  h.document.hidden = true; await h.document.dispatch('visibilitychange'); ctx.advance(0.03);
  assert.equal(ctx.state, 'suspended'); assert.equal(master.gain.value, 0);
  assert.equal(ctx.sources.filter((s) => s.active).length, 0);
  h.document.hidden = false; await h.document.dispatch('visibilitychange');
  assert.equal(ctx.state, 'running');
  for (const endEvent of ['game:won', 'player:died', 'monster:died']) {
    const ended = await makeAudioHarness(); await ended.window.dispatch('pointerdown', { target: ended.canvas });
    ended.audio.update(0.016);
    ended.game.events.emit(endEvent, { monster: { type: 'boss' } });
    const afterEnd = ended.contexts[0].sources.length;
    ended.contexts[0].advance(3); ended.audio.update(1);
    assert.equal(ended.contexts[0].sources.length, afterEnd, `${endEvent} 後停止 BGM`);
    assert.equal(ended.errors.length, 0);
  }
  results.push('分頁 suspend／resume、勝利／死亡／魔王死亡停樂');

  const restored = await makeAudioHarness(new Map([
    ['handy-arsenal-muted', '1'], ['handy-arsenal-music-volume', '35'], ['handy-arsenal-effects-volume', '0'],
  ]));
  await restored.window.dispatch('pointerdown', { target: restored.canvas });
  assert.equal(restored.contexts[0].gains[0].gain.value, 0);
  assert.equal(restored.music.value, '35'); assert.equal(restored.effects.value, '0');
  const invalid = await makeAudioHarness(new Map([
    ['handy-arsenal-music-volume', 'garbage'], ['handy-arsenal-effects-volume', '150'],
  ]));
  assert.equal(invalid.music.value, '100'); assert.equal(invalid.effects.value, '100');
  const denied = await makeAudioHarness({ get() { throw new Error('禁止儲存'); }, set() { throw new Error('禁止儲存'); } });
  await denied.window.dispatch('pointerdown', { target: denied.canvas });
  denied.effects.value = '25'; await denied.effects.dispatch('input');
  assert.equal(denied.contexts[0].gains[1].gain.value, 0.2);
  assert.ok(denied.warnings.length >= 4, '儲存錯誤需可追蹤');
  assert.ok(denied.panel.children.at(-1).textContent.includes('無法儲存'));
  assert.equal(h.errors.length, 0); assert.equal(denied.errors.length, 0);
  results.push('重新載入靜音／通道音量、無效偏好回退、儲存失敗仍套用並顯示原因');
  return results;
}

module.exports = { makeAudioHarness, checkAudio };
if (require.main === module) checkAudio().then((results) => console.log(JSON.stringify({ audio: results }, null, 2))).catch((error) => { console.error(error); process.exitCode = 1; });
