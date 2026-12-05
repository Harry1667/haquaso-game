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

async function makeAudioHarness(storage = new Map(), options = {}) {
  const errors = [], warnings = [], contexts = [];
  let notifyResume;
  const resumeStarted = new Promise((resolve) => { notifyResume = resolve; });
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
    async resume() {
      if (!options.deferResume) { this.state = 'running'; return; }
      await new Promise((resolve) => {
        this.finishResume = () => { this.state = 'running'; resolve(); };
        notifyResume(this);
      });
    }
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
  const starterWeapon = { id: 'starter', name: '測試劍', attackStyle: 'slash' };
  // 舊混音測試不推進 game.time；互動測試才逐格推進，避免開始提示混入聲部斷言。
  const game = {
    time: 0, monsters: [], paused: false,
    player: { alive: true, grounded: true, currentAction: 'idle', position: { x: 0, y: 0, z: 0 } },
    inventory: { current: starterWeapon, weapons: [starterWeapon] },
    events: {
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
  return { game, audio, contexts, window, document, errors, warnings, storage, hud, canvas, sandbox, Element, resumeStarted,
    button: game.audio.toggleButton,
    mute: all().find((node) => node.className === 'c-audio-mute'),
    close: all().find((node) => node.className === 'c-audio-close'),
    panel: document.getElementById('c-audio-panel'),
    music: document.getElementById('c-audio-music'), effects: document.getElementById('c-audio-effects'),
  };
}

async function interactionHarness(started = true, options = {}) {
  // 關閉配樂，只觀察互動是否建立新聲部；不綁死音高、音符數或合成配方。
  const h = await makeAudioHarness(new Map([['handy-arsenal-music-volume', '0']]), options);
  h.tick = (dt = 0.05, advanceGame = true) => {
    h.contexts[0]?.advance(dt);
    if (advanceGame) h.game.time += dt;
    h.audio.update(dt);
  };
  h.frames = (count, change) => {
    for (let i = 0; i < count; i++) { change?.(h.game.player, i); h.tick(); }
  };
  h.count = () => h.contexts[0]?.sources.length || 0;
  h.settle = () => h.frames(24);
  h.game.paused = true;
  h.tick(0.05, false);
  if (started) {
    await h.window.dispatch('pointerdown', { target: h.canvas, button: 0, pointerType: 'mouse' });
    h.game.paused = false;
    h.tick();
    h.settle();
  }
  return h;
}

async function checkInteractions() {
  const results = [];
  const start = await interactionHarness(false);
  await start.window.dispatch('pointerdown', { target: start.button, button: 0, pointerType: 'mouse' });
  start.tick(0.05, false);
  assert.equal(start.count(), 0, '開場停留或調音量手勢不可播放開始音');
  start.game.paused = false;
  start.tick();
  assert.equal(start.count(), 0, '只有遊戲時間前進、沒有遊戲手勢時不可播放開始音');
  await start.window.dispatch('keydown', { target: start.canvas, code: 'Tab' }); start.tick();
  await start.window.dispatch('keydown', { target: start.canvas, code: 'KeyF', ctrlKey: true }); start.tick();
  assert.equal(start.count(), 0, '焦點移動與瀏覽器快捷鍵不可當成開始遊戲');
  await start.window.dispatch('pointerdown', { target: start.canvas, button: 0, pointerType: 'mouse' });
  start.tick();
  assert.ok(start.count() > 0, '首次有效遊戲手勢且時間開始前進應播放開始音');
  const once = start.count();
  start.settle();
  start.game.paused = true; start.tick(0.05, false);
  start.game.paused = false;
  await start.window.dispatch('keydown', { target: start.canvas, code: 'KeyJ' });
  start.settle();
  assert.equal(start.count(), once, '開始提示不可因持續遊玩、再操作或暫停恢復而重播');
  for (const mode of ['muted', 'hidden', 'paused', 'zero']) {
    const h = await interactionHarness(false);
    await h.window.dispatch('pointerdown', { target: h.canvas, button: 0, pointerType: 'mouse' });
    if (mode !== 'paused') h.game.paused = false;
    if (mode === 'muted') await h.mute.dispatch('click');
    if (mode === 'hidden') { h.document.hidden = true; await h.document.dispatch('visibilitychange'); }
    if (mode === 'zero') { h.effects.value = '0'; await h.effects.dispatch('input'); }
    h.tick();
    assert.equal(h.count(), 0, `${mode}開始時不應建立聲部`);
    if (mode === 'muted') await h.mute.dispatch('click');
    if (mode === 'hidden') { h.document.hidden = false; await h.document.dispatch('visibilitychange'); }
    if (mode === 'paused') h.game.paused = false;
    if (mode === 'zero') { h.effects.value = '100'; await h.effects.dispatch('input'); }
    const restored = h.count();
    h.settle();
    assert.equal(h.count(), restored, `${mode}解除後不能補播開始提示`);
  }
  for (const delayedFrames of [1, 20]) {
    const h = await interactionHarness(false, { deferResume: true });
    const activation = h.window.dispatch('pointerdown', { target: h.canvas, button: 0, pointerType: 'mouse' });
    const ctx = await h.resumeStarted;
    h.game.paused = false;
    h.frames(delayedFrames);
    assert.equal(ctx.state, 'suspended');
    assert.equal(h.count(), 0, 'resume未完成前不能建立聲部');
    ctx.finishResume(); await activation;
    h.tick();
    if (delayedFrames === 1) assert.ok(h.count() > 0, '正常晚一幀resume仍應播放首次開始提示');
    else assert.equal(h.count(), 0, '長時間無法resume後不可補播過期開始提示');
    const completed = h.count(); h.settle();
    assert.equal(h.count(), completed, '非同步啟動完成後仍只能播開始一次');
  }
  results.push('開始提示需有效遊戲手勢與遊戲時間，調音量不觸發，暫停恢復不重播');

  const events = await interactionHarness();
  const emit = (name, payload, audible, message) => {
    events.settle();
    const before = events.count();
    events.game.events.emit(name, payload);
    if (audible) assert.ok(events.count() > before, message);
    else assert.equal(events.count(), before, message);
  };
  const original = events.game.inventory.current;
  emit('weapon:changed', { weapon: original }, false, '重選目前武器不可播放換武器音');
  const sword = { id: 'new-sword', name: '新劍', attackStyle: 'slash' };
  events.game.inventory.weapons.push(sword); events.game.inventory.current = sword;
  emit('weapon:changed', { weapon: sword }, true, '真正換到另一把武器應有回饋');
  emit('weapon:changed', { weapon: { ...sword } }, false, '同ID重新整理不可重播換武器音');
  events.game.inventory.current = original;
  emit('weapon:changed', { weapon: original }, true, '切回前一把武器仍是有效換武器');
  emit('weapon:upgraded', { weapon: original }, false, '初始化已有武器載入不可誤播鍛造成形');
  sword.is3D = true;
  emit('weapon:upgraded', { weapon: sword }, true, '新武器從平面成立體應播放成形音');
  emit('weapon:upgraded', { weapon: sword }, false, '相同武器成形事件重送不可重播');
  const removed = { id: 'removed', name: '已移除', is3D: true };
  emit('weapon:upgraded', { weapon: removed }, false, '已不在武器欄的模型完成不可播放成形');

  events.game.paused = true;
  emit('forge:open', {}, true, '打開鍛造台應有提示，即使遊戲已暫停');
  emit('forge:open', {}, false, '鍛造開啟狀態重送不可疊音');
  for (const stage of ['reading', 'drawing']) {
    emit('forge:stage', { stage }, true, `${stage}第一次進入應有提示`);
    emit('forge:stage', { stage }, false, `${stage}進度重送不可重播`);
  }
  const forged = { id: 'forged', name: '完成品', attackStyle: 'smash' };
  events.game.inventory.weapons.push(forged);
  emit('weapon:added', { weapon: forged }, true, '武器加入背包應有完成提示');
  emit('forge:stage', { stage: 'done', weapon: forged }, false, 'done不得和weapon:added重複播放完成提示');
  emit('forge:stage', { stage: 'done', weapon: forged }, false, '完成進度重送仍應安靜');
  emit('forge:stage', { stage: 'reading' }, true, '下一次鍛造可重新播放進度提示');
  emit('forge:stage', { stage: 'failed' }, true, '鍛造失敗應有提示');
  emit('forge:stage', { stage: 'failed' }, false, '同次鍛造失敗重送不重播');
  emit('forge:close', {}, true, '關閉鍛造台應有提示');
  emit('forge:close', {}, false, '重複關閉不重播');
  events.game.paused = false;
  events.game.player.currentAction = 'fall'; events.game.player.grounded = false;
  events.frames(3, (p) => { p.position.y -= 0.4; });
  const beforeFell = events.count();
  events.game.player.position = { x: 20, y: 0, z: 20 };
  events.game.player.grounded = true; events.game.player.currentAction = 'idle';
  events.game.events.emit('player:fell', {});
  assert.ok(events.count() > beforeFell, '跌落回位應有回饋');
  const fellOnce = events.count();
  events.game.events.emit('player:fell', {}); events.tick(); events.settle();
  assert.equal(events.count(), fellOnce, '跌落回位不得疊出第二個落地或即時重送音');
  results.push('換武器依身分去重、鍛造開關／進度／失敗與成形、完成不雙播、跌落回位不疊落地音');

  const motion = await interactionHarness();
  const p = motion.game.player;
  let before = motion.count();
  p.grounded = false; p.currentAction = 'jump'; p.position.y = 0.15; motion.tick();
  assert.ok(motion.count() > before, '真正進入起跳應有聲音');
  const jumpOnce = motion.count();
  motion.frames(8, (player) => { player.position.y += 0.1; });
  assert.equal(motion.count(), jumpOnce, '持續jump動作不可逐幀重播');
  p.currentAction = 'fall';
  motion.frames(3, (player) => { player.position.y -= 0.15; });
  before = motion.count();
  p.grounded = true; p.currentAction = 'idle'; p.position.y = 0; motion.tick();
  assert.ok(motion.count() > before, '觀察到真實騰空與下降後落地應有回饋');
  const landOnce = motion.count(); motion.settle();
  assert.equal(motion.count(), landOnce, '站在地上不重複播放落地音');
  before = motion.count();
  p.currentAction = 'roll'; p.position.x += 0.3; motion.tick();
  assert.ok(motion.count() > before, '進入翻滾應有聲音');
  const rollOnce = motion.count();
  motion.frames(10, (player) => { player.position.x += 0.3; });
  assert.equal(motion.count(), rollOnce, '一段翻滾只播放一次，不能混入腳步');
  p.currentAction = 'idle'; motion.settle();
  p.currentAction = 'run'; before = motion.count(); motion.frames(20);
  assert.equal(motion.count(), before, '跑步動畫但位置不動時不可播放腳步');
  motion.frames(30, (player) => { player.position.x += 0.18; });
  assert.ok(motion.count() > before, '實際在地面奔跑應有腳步');
  assert.ok(motion.count() - before < 30, '腳步以移動節奏觸發，不可每幀建聲部');
  p.currentAction = 'idle'; motion.settle(); before = motion.count();
  p.currentAction = 'run'; p.position.x += 50; motion.tick();
  p.currentAction = 'idle'; motion.settle();
  assert.equal(motion.count(), before, '傳送位移不得當成奔跑腳步');
  p.currentAction = 'climb'; p.grounded = false;
  motion.frames(5, (player) => { player.position.y += 0.3; });
  before = motion.count(); p.grounded = true; p.currentAction = 'idle'; motion.tick();
  assert.equal(motion.count(), before, '攀爬到平台不應誤播跳躍落地');
  before = motion.count(); p.grounded = false; p.currentAction = 'fall'; motion.tick();
  p.grounded = true; p.currentAction = 'idle'; motion.tick();
  assert.equal(motion.count(), before, '單幀貼地抖動不應播放落地');
  motion.settle(); before = motion.count();
  motion.game.events.emit('item:used', { weapon: { use: 'bounce' } });
  assert.ok(motion.count() > before);
  const bounce = motion.count(); p.grounded = false; p.currentAction = 'jump'; p.position.y += 0.15; motion.tick();
  assert.equal(motion.count(), bounce, '彈跳道具同格起跳不可疊第二個跳躍音');
  results.push('跳躍／翻滾邊緣觸發、實際落地與步距、靜止／傳送／攀爬不誤響、道具起跳不雙播');

  for (const mode of ['muted', 'hidden', 'paused', 'zero']) {
    const h = await interactionHarness();
    const player = h.game.player;
    if (mode === 'muted') await h.mute.dispatch('click');
    if (mode === 'hidden') { h.document.hidden = true; await h.document.dispatch('visibilitychange'); }
    if (mode === 'paused') h.game.paused = true;
    if (mode === 'zero') { h.effects.value = '0'; await h.effects.dispatch('input'); }
    before = h.count();
    player.grounded = false; player.currentAction = 'jump'; player.position.y = 0.2; h.tick();
    h.frames(5, (q) => { q.position.y += 0.1; });
    player.currentAction = 'fall'; h.frames(3, (q) => { q.position.y -= 0.15; });
    player.grounded = true; player.currentAction = 'roll'; player.position.y = 0; h.tick();
    player.currentAction = 'run'; h.frames(15, (q) => { q.position.x += 0.2; });
    assert.equal(h.count(), before, `${mode}期間不能建立動作音效`);
    if (mode === 'muted') await h.mute.dispatch('click');
    if (mode === 'hidden') { h.document.hidden = false; await h.document.dispatch('visibilitychange'); }
    if (mode === 'paused') h.game.paused = false;
    if (mode === 'zero') { h.effects.value = '100'; await h.effects.dispatch('input'); }
    h.tick();
    assert.equal(h.count(), before, `${mode}恢復第一格不能補播積欠動作或腳步`);
    player.currentAction = 'idle'; h.settle();
    assert.equal(h.count(), before, `${mode}恢復後停在原地不可延後補播`);
    player.currentAction = 'roll'; player.position.x += 0.3; h.tick();
    assert.ok(h.count() > before, `${mode}恢復後的新動作仍須播放`);
    assert.deepEqual(h.errors, []); assert.deepEqual(h.warnings, []);
  }
  // 瀏覽器隱藏後可能完全停止畫格，不能只靠隱藏期間的update重建移動基準。
  const sleeping = await interactionHarness();
  const sleptBefore = sleeping.count();
  sleeping.document.hidden = true; await sleeping.document.dispatch('visibilitychange');
  sleeping.contexts[0].advance(2);
  sleeping.game.player.currentAction = 'roll';
  sleeping.game.player.position.x += 0.3;
  sleeping.document.hidden = false; await sleeping.document.dispatch('visibilitychange');
  sleeping.tick();
  assert.equal(sleeping.count(), sleptBefore, '分頁隱藏期間完全無update，恢復首格仍不可補播舊動作');
  sleeping.game.player.currentAction = 'idle'; sleeping.settle();
  sleeping.game.player.currentAction = 'roll'; sleeping.tick();
  assert.ok(sleeping.count() > sleptBefore, '恢復後下一個真正新動作仍應有聲');
  results.push('靜音／隱藏／暫停／音效0%消費動作狀態，恢復不補播，新的動作恢復聲音');
  for (const h of [start, events, motion]) { assert.deepEqual(h.errors, []); assert.deepEqual(h.warnings, []); }
  return results;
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
  results.push(...await checkInteractions());
  return results;
}

module.exports = { makeAudioHarness, checkAudio, checkInteractions };
if (require.main === module) checkAudio().then((results) => console.log(JSON.stringify({ audio: results }, null, 2))).catch((error) => { console.error(error); process.exitCode = 1; });
