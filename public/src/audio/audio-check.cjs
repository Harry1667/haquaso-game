// 本機驗證：node public/src/audio/audio-check.cjs（需要時自動加上 VM 模組旗標）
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

function reachableNodes(node, visited = new Set()) {
  if (!node || visited.has(node)) return visited;
  visited.add(node);
  for (const target of node.connections || []) reachableNodes(target, visited);
  return visited;
}

// 以開始播放時的路由判定通道，避免把測試綁死在固定濾波器層數或已清理的連線上。
const routedSources = (context, bus) => context.sources.filter((source) => source.routeAtStart?.has(bus));

function createModuleLoader(sandbox, baseDir = __dirname) {
  if (!vm.SourceTextModule) throw new Error('匯入此測試工具時，請以 node --experimental-vm-modules 執行。');
  const modules = new Map();
  async function getModule(filename) {
    filename = path.resolve(filename);
    if (modules.has(filename)) return modules.get(filename);
    const source = await fs.readFile(filename, 'utf8');
    const module = new vm.SourceTextModule(source, { context: sandbox, identifier: filename });
    modules.set(filename, module);
    await module.link((specifier, from) => {
      if (!specifier.startsWith('.')) throw new Error(`音效檢查不載入外部相依：${specifier}`);
      return getModule(path.resolve(path.dirname(from.identifier), specifier));
    });
    return module;
  }
  return async (relative) => {
    const module = await getModule(path.resolve(baseDir, relative));
    if (module.status !== 'evaluated') await module.evaluate();
    return module.namespace;
  };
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
  const parameter = (name, initial = 0, minimum = -Infinity, maximum = Infinity) => {
    let current = initial;
    const values = [];
    const writes = [];
    const validValue = (value) => {
      assert.ok(Number.isFinite(value), `${name}必須是有限數字`);
      assert.ok(value >= minimum && value <= maximum, `${name}超出有效範圍：${value}`);
    };
    const validTime = (at) => assert.ok(Number.isFinite(at) && at >= 0, `${name}時間必須有限且非負：${at}`);
    const schedule = (method, value, at, extra = {}) => {
      validValue(value); validTime(at);
      const event = { method, value, at, ...extra };
      values.push(event); writes.push(event);
    };
    return {
      name, values, writes,
      get value() { return current; },
      set value(value) { validValue(value); current = value; writes.push({ method: 'value', value }); },
      setValueAtTime(value, at) { schedule('set', value, at); current = value; },
      setTargetAtTime(value, at, timeConstant) {
        assert.ok(Number.isFinite(timeConstant) && timeConstant > 0, `${name}淡變時間必須大於零`);
        schedule('target', value, at, { timeConstant }); current = value;
      },
      exponentialRampToValueAtTime(value, at) {
        assert.ok(value > 0, `${name}指數淡變終點必須大於零`);
        schedule('exponential', value, at);
      },
      linearRampToValueAtTime(value, at) { schedule('linear', value, at); },
      cancelScheduledValues(at) { validTime(at); writes.push({ method: 'cancel', at }); },
      cancelAndHoldAtTime(at) { validTime(at); writes.push({ method: 'hold', at }); },
    };
  };
  class AudioContext {
    constructor() {
      this.currentTime = 0; this.state = 'suspended'; this.sampleRate = 48000;
      this.destination = {}; this.sources = []; this.gains = []; this.compressors = []; this.filters = [];
      this.nodes = []; this.buffers = []; this.maxActive = 0;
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
    node(kind, values) {
      const node = Object.assign({ kind, connections: [], disconnects: 0,
        connect(to) { assert.ok(to, '節點必須連到有效目的地'); this.connections.push(to); },
        disconnect() { this.connections = []; this.disconnects += 1; },
      }, values);
      this.nodes.push(node); return node;
    }
    createGain() { const node = this.node('gain', { gain: parameter('gain', 1, 0, 1) }); this.gains.push(node); return node; }
    createDynamicsCompressor() {
      const node = this.node('compressor', Object.fromEntries(['threshold', 'knee', 'ratio', 'attack', 'release'].map((key) => [key, parameter(key)])));
      this.compressors.push(node); return node;
    }
    createBiquadFilter() {
      const node = this.node('filter', { frequency: parameter('filter.frequency', 350, 0, this.sampleRate / 2), Q: parameter('filter.Q', 1, 0) });
      this.filters.push(node); return node;
    }
    createBuffer(channels, length, sampleRate = this.sampleRate) {
      assert.ok(Number.isInteger(length) && length > 0 && Number.isFinite(sampleRate) && sampleRate > 0);
      const samples = Array.from({ length: channels }, () => new Float32Array(length));
      const buffer = { length, duration: length / sampleRate, sampleRate, samples, getChannelData: (i) => samples[i] };
      this.buffers.push(buffer); return buffer;
    }
    source(noise) {
      const context = this;
      const source = this.node(noise ? 'buffer-source' : 'oscillator', { noise, frequency: parameter('oscillator.frequency', 440, 0, this.sampleRate / 2), active: false, stopCalls: [],
        start(at, offset = 0) {
          assert.ok(Number.isFinite(at) && at >= 0, '聲源開始時間有效');
          assert.ok(Number.isFinite(offset) && offset >= 0, '雜訊取樣位移有效');
          if (noise) assert.ok(this.buffer && offset < this.buffer.duration, '雜訊取樣起點不得超出音訊資料');
          this.startAt = at; this.offset = offset; this.routeAtStart = reachableNodes(this);
          this.active = true;
          context.maxActive = Math.max(context.maxActive, context.sources.filter((s) => s.active).length);
        },
        stop(at = context.currentTime) {
          assert.ok(Number.isFinite(at) && at >= 0, '聲源停止時間有效');
          this.stopCalls.push(at); this.stopAt = at; if (at <= context.currentTime) this.finish();
        },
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
  const testMath = Object.create(Math); testMath.random = options.random || Math.random;
  const sandbox = vm.createContext({ window, document, Math: testMath, Float32Array,
    addEventListener: window.addEventListener.bind(window),
    localStorage: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    console: { warn: (...args) => warnings.push(args.map(String).join(' ')), error: (...args) => errors.push(args.map(String).join(' ')) },
  });
  // 載入真正 ES 模組與相對相依，保留 index → music 的產品模組邊界。
  const loadModule = createModuleLoader(sandbox);
  const audio = await loadModule('index.js');
  const { createInput } = await loadModule('../core/input.js');
  const canvas = new Element('canvas'); document.body.appendChild(canvas);
  game.input = createInput(canvas);
  await audio.init(game);
  return { game, audio, contexts, window, document, errors, warnings, storage, hud, canvas, sandbox, Element, resumeStarted, loadModule,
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
  const runAt = motion.contexts[0].currentTime;
  motion.frames(30, (player) => { player.position.x += 0.18; });
  assert.ok(motion.count() > before, '實際在地面奔跑應有腳步');
  const stepFrames = new Set(motion.contexts[0].sources.slice(before).map((source) => Math.round((source.startAt - runAt) / 0.05)));
  assert.ok(stepFrames.size < 30, '腳步以移動節奏觸發，不可每幀發聲；同一步可包含多層音色');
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

function assertVoiceCleanup(context, sources = context.sources) {
  const shared = new Set([...context.gains.slice(0, 3), ...context.compressors, context.destination]);
  for (const source of sources) {
    assert.equal(source.active, false, '短音結束後聲源必須停止');
    for (const node of source.routeAtStart || []) {
      if (shared.has(node)) continue;
      assert.equal(node.connections.length, 0, `${node.kind}聲部支路結束後必須斷線`);
      assert.ok(node.disconnects >= 1, `${node.kind}聲部支路必須確實執行清理`);
    }
  }
}

async function checkSoundDesign() {
  const results = [];
  let random = 0.5;
  const h = await interactionHarness(true, { random: () => random });
  const context = h.contexts[0];
  const [master, effectsBus, musicBus] = context.gains;
  const variants = [];
  for (random of [0, 0.25, 0.5, 0.75, 0.999]) {
    context.advance(2);
    const first = context.sources.length;
    h.game.events.emit('monster:hit', { monster: { type: 'skeleton' }, multiplier: 1,
      weapon: { attackStyle: 'smash', element: '鋼' } });
    const sources = context.sources.slice(first);
    assert.ok(sources.length > 0, '每個獨立命中仍需有回饋');
    assert.ok(sources.every((source) => source.routeAtStart.has(effectsBus) && !source.routeAtStart.has(musicBus)), '命中必須走音效通道');
    variants.push(sources.map((source) => {
      const branch = [...source.routeAtStart];
      const filter = branch.find((node) => node.kind === 'filter');
      const envelope = branch.find((node) => node.kind === 'gain' && ![master, effectsBus, musicBus].includes(node));
      return {
        noise: source.noise, type: source.type, offset: source.offset,
        pitch: source.noise ? null : source.frequency.values[0]?.value,
        filter: filter.frequency.values[0]?.value ?? filter.frequency.value,
        peak: Math.max(...envelope.gain.values.map((event) => event.value)),
      };
    }));
  }
  assert.ok(new Set(variants.map((variant) => JSON.stringify(variant))).size > 1, '重複命中必須有受控音色變化');
  // 比較同一設計的變體，不寫死一聲包含幾個振盪器或任何旋律音高。
  const layers = Math.max(...variants.map((variant) => variant.length));
  for (let layer = 0; layer < layers; layer++) for (const [key, ratio] of [['pitch', 1.1], ['filter', 1.1], ['peak', 1.13]]) {
    const values = variants.map((variant) => variant[layer]?.[key]).filter((value) => Number.isFinite(value) && value > 0);
    if (!values.length) continue;
    assert.ok(Math.max(...values) / Math.min(...values) <= ratio + 1e-9, `${key}隨機變化必須有界，不能改變命中的辨識度或突然放大`);
  }
  context.advance(5); assertVoiceCleanup(context);
  results.push('相同命中具有有界音色變化，保留音效通道路由與聲部清理');

  random = 0.5;
  const round = (value) => Math.round(value * 1e6) / 1e6;
  const describeSources = (sources, at) => sources.map((source) => {
      assert.ok(source.routeAtStart.has(effectsBus), '戰鬥回饋走音效通道');
      const branch = [...source.routeAtStart];
      const filter = branch.find((node) => node.kind === 'filter');
      const envelope = branch.find((node) => node.kind === 'gain' && ![master, effectsBus, musicBus].includes(node));
      return {
        kind: source.kind, waveform: source.type,
        pitch: source.noise ? [] : source.frequency.values.map((event) => round(event.value)),
        filter: filter.frequency.values.map((event) => round(event.value)), q: round(filter.Q.value),
        delay: round(source.startAt - at), duration: round(source.stopCalls[0] - source.startAt),
        envelope: envelope.gain.values.map((event) => [event.method, round(event.at - source.startAt)]),
      };
    });
  const profile = (name, payload) => {
    context.advance(2);
    const at = context.currentTime;
    const first = context.sources.length;
    h.game.events.emit(name, payload);
    const sources = context.sources.slice(first);
    assert.ok(sources.length > 0, `${name}必須有音效`);
    const voiceProfiles = describeSources(sources, at);
    // 不含音量與雜訊offset；單純放大或換取樣起點不能假裝是另一種命中回饋。
    return { voices: voiceProfiles, signature: JSON.stringify(voiceProfiles), onsets: new Set(voiceProfiles.map((voice) => voice.delay)) };
  };
  const normalStyles = new Set();
  for (const style of ['smash', 'slash', 'shoot', 'magic']) {
    const sounds = new Map();
    for (const [kind, multiplier] of [['resist', 0.5], ['normal', 1], ['weak', 2]]) {
      sounds.set(kind, profile('monster:hit', { monster: { type: 'skeleton' }, multiplier,
        weapon: { attackStyle: style, element: '無' } }));
    }
    normalStyles.add(sounds.get('normal').signature);
    assert.equal(new Set([...sounds.values()].map((sound) => sound.signature)).size, 3, `${style}弱點／普通／抵抗必須有不同音色或節奏，不能只變音量`);
    assert.ok(sounds.get('weak').onsets.size > sounds.get('normal').onsets.size, `${style}弱點命中應有可辨認的額外節奏提示`);
  }
  assert.equal(normalStyles.size, 4, '敲擊、斬擊、射擊與魔法命中應有四種不同音色配方');
  const shooting = ['bow', 'gun', 'palm'].map((hold) => profile('player:attack', { weapon: { attackStyle: 'shoot', hold } }).signature);
  assert.equal(new Set(shooting).size, 3, '拉弓、槍械與投擲的出手音不能共用同一配方');
  context.advance(5); assertVoiceCleanup(context);
  results.push('四種武器命中音色獨立，弱點／普通／抵抗具不同配方與弱點節奏，弓／槍／投擲出手有區別');

  const hit = { monster: { type: 'skeleton' }, weapon: { attackStyle: 'smash', element: '無' } };
  // 三層識別提示是弱點訊息的保留配額；比較實際獨立播放的配方，不鎖死音高或包絡。
  const weakIdentity = profile('monster:hit', { ...hit, multiplier: 2 }).voices.slice(0, 3);
  assert.equal(weakIdentity.length, 3, '弱點必須具備完整識別提示');
  context.advance(2);
  h.game.events.emit('monster:hit', { ...hit, multiplier: 1 });
  let weakFirst = context.sources.length;
  h.game.events.emit('monster:hit', { ...hit, multiplier: 2 });
  assert.deepEqual(describeSources(context.sources.slice(weakFirst, weakFirst + 3), context.currentTime), weakIdentity,
    '同一揮擊先碰到一般怪，仍須完整播放其後的弱點提示');
  let afterWeak = context.sources.length;
  for (let i = 0; i < 100; i++) h.game.events.emit('monster:hit', { ...hit, multiplier: 2 });
  assert.equal(context.sources.length, afterWeak, '同格命中整群弱點怪不可重複灌入提示');
  context.advance(1);
  h.game.events.emit('monster:hit', { ...hit, multiplier: 2 });
  assert.ok(context.sources.length > afterWeak, '冷卻後的新弱點命中仍需有回饋');

  context.advance(2);
  for (const effect of ['pull', 'burn', 'trap']) h.game.audio.playEffect(effect);
  h.game.events.emit('player:attack', { weapon: { attackStyle: 'magic' } });
  h.game.events.emit('monster:hit', { ...hit, multiplier: 1 });
  h.game.events.emit('monster:died', { monster: { type: 'skeleton' } });
  h.game.events.emit('weapon:added', {});
  assert.equal(context.sources.filter((source) => source.active).length, 17, '一般音效飽和時須保留三個重要提示聲部');
  weakFirst = context.sources.length;
  h.game.events.emit('monster:hit', { ...hit, multiplier: 2 });
  assert.deepEqual(describeSources(context.sources.slice(weakFirst), context.currentTime), weakIdentity,
    '一般音效飽和時仍先保留完整弱點識別提示，不能只剩武器本體聲');
  afterWeak = context.sources.length;
  for (let i = 0; i < 100; i++) h.game.events.emit('monster:hit', { ...hit, multiplier: 2 });
  assert.equal(context.sources.length, afterWeak, '聲部飽和時重複弱點命中仍應去重');
  assert.ok(context.maxActive <= 24, '弱點提示與密集一般音效不能超過總聲部上限');
  context.advance(5); assertVoiceCleanup(context);
  results.push('同格普通命中不吞弱點，群怪弱點提示去重；一般音效飽和仍保留完整弱點識別提示');

  const burst = await makeAudioHarness();
  await burst.window.dispatch('pointerdown', { target: burst.canvas, button: 0, pointerType: 'mouse' });
  const dense = burst.contexts[0];
  const styles = ['smash', 'slash', 'shoot', 'magic'];
  const effects = ['explode', 'burn', 'pull', 'pull-end', 'trap', 'trap-trigger', 'heal', 'dud'];
  for (let i = 0; i < 120; i++) {
    dense.advance(0.08);
    const weapon = { id: `burst-${i}`, name: '密集事件測試', attackStyle: styles[i % styles.length], element: ['火', '水', '雷', '鋼'][i % 4] };
    burst.game.inventory.current = weapon; burst.game.inventory.weapons.push(weapon);
    for (const [name, data] of [
      ['player:attack', { weapon }], ['monster:hit', { monster: { type: 'skeleton' }, weapon, multiplier: [0.5, 1, 2][i % 3] }],
      ['monster:died', { monster: { type: 'skeleton' } }], ['player:hurt', {}], ['player:blocked', {}],
      ['weapon:changed', { weapon }], ['weapon:added', { weapon }], ['weapon:upgraded', { weapon }], ['weapon:broken', { weapon }],
      ['gate:hit', { weapon }], ['gate:opened', {}], ['item:used', { weapon: { use: i % 2 ? 'glide' : 'bounce' } }],
      ['zone:entered', { zone: { id: i % 2 ? 'tier2' : 'tier4' } }],
      ['forge:open', {}], ['forge:stage', { stage: 'reading' }], ['forge:stage', { stage: 'drawing' }],
      ['forge:stage', { stage: 'failed' }], ['forge:close', {}], ['player:fell', {}],
    ]) burst.game.events.emit(name, data);
    burst.game.audio.playForgeHammer(weapon.element);
    for (const effect of effects) burst.game.audio.playEffect(effect);
    burst.audio.update(0.016);
  }
  assert.ok(dense.maxActive <= 24, `全事件密集觸發連同預排音符最多24聲部，實際${dense.maxActive}`);
  assert.ok(dense.sources.length > 100, '壓力檢查應涵蓋持續建立與回收，而非只有首次飽和');
  for (const source of dense.sources) {
    assert.ok(source.routeAtStart.has(dense.destination), '所有聲部應有完整輸出路徑');
    assert.ok(source.stopCalls[0] >= source.startAt, '最初排定的短音停止時間不可早於起音；取消預排聲音可提早停止');
    if (source.noise) assert.ok(source.offset + source.stopCalls[0] - source.startAt <= source.buffer.duration + 0.02, '雜訊起點與音長不可讀過資料尾端');
  }
  for (const buffer of dense.buffers) for (const samples of buffer.samples) {
    assert.ok(samples.every((sample) => Number.isFinite(sample) && Math.abs(sample) <= 1), '合成雜訊資料必須有限且正規化');
  }
  dense.advance(5); assertVoiceCleanup(dense);
  assert.ok(routedSources(dense, dense.gains[1]).length > 0 && routedSources(dense, dense.gains[2]).length > 0, '壓力檢查需同時涵蓋音效及配樂通道');
  results.push('全事件加配樂密集觸發不超24聲部；音高、濾波、包絡、取樣與排程參數有效，聲部完整斷線');

  for (const mode of ['effects-zero', 'music-zero', 'muted', 'hidden']) {
    const quiet = await makeAudioHarness();
    await quiet.window.dispatch('pointerdown', { target: quiet.canvas, button: 0, pointerType: 'mouse' });
    const ctx = quiet.contexts[0];
    quiet.audio.update(0.016);
    quiet.game.audio.playEffect('heal'); quiet.game.audio.playEffect('pull');
    const previous = [...ctx.sources];
    const channel = mode === 'music-zero' ? ctx.gains[2] : ctx.gains[1];
    if (mode === 'effects-zero') { quiet.effects.value = '0'; await quiet.effects.dispatch('input'); }
    if (mode === 'music-zero') { quiet.music.value = '0'; await quiet.music.dispatch('input'); }
    if (mode === 'muted') await quiet.mute.dispatch('click');
    if (mode === 'hidden') { quiet.document.hidden = true; await quiet.document.dispatch('visibilitychange'); }
    ctx.advance(0.1);
    assert.equal((mode.endsWith('zero') ? channel : ctx.gains[0]).gain.value, 0, `${mode}必須靜音對應輸出`);
    const before = mode.endsWith('zero') ? routedSources(ctx, channel).length : ctx.sources.length;
    for (let i = 0; i < 10; i++) {
      quiet.game.audio.playEffect('explode'); quiet.game.audio.playEffect('heal');
      quiet.audio.update(0.05); ctx.advance(0.5);
    }
    const after = mode.endsWith('zero') ? routedSources(ctx, channel).length : ctx.sources.length;
    assert.equal(after, before, `${mode}期間不可建立被靜音通道的新聲部`);
    ctx.advance(5); assertVoiceCleanup(ctx, previous);
    if (mode === 'effects-zero') { quiet.effects.value = '100'; await quiet.effects.dispatch('input'); }
    if (mode === 'music-zero') { quiet.music.value = '100'; await quiet.music.dispatch('input'); }
    if (mode === 'muted') await quiet.mute.dispatch('click');
    if (mode === 'hidden') { quiet.document.hidden = false; await quiet.document.dispatch('visibilitychange'); }
    assert.ok(previous.every((source) => !source.active && source.connections.length === 0), `${mode}恢復不可復活已結束的尾音`);
    assert.deepEqual(quiet.errors, []); assert.deepEqual(quiet.warnings, []);
  }
  for (const event of ['game:won', 'player:died', 'monster:died']) {
    const terminal = await makeAudioHarness();
    await terminal.window.dispatch('pointerdown', { target: terminal.canvas, button: 0, pointerType: 'mouse' });
    terminal.audio.update(0.016);
    terminal.game.events.emit(event, { monster: { type: 'boss' } });
    const ctx = terminal.contexts[0]; ctx.advance(6); terminal.audio.update(0.05);
    assertVoiceCleanup(ctx);
    assert.deepEqual(terminal.errors, []);
  }
  results.push('音量0／靜音／隱藏切斷對應輸出且不排新音，恢復不復活舊尾音，勝敗音完成後完整清理');
  assert.deepEqual(h.errors, []); assert.deepEqual(burst.errors, []);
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
  const defaultMaster = master.gain.value;
  const defaultEffects = effectsBus.gain.value;
  const defaultMusic = musicBus.gain.value;
  for (const value of [defaultMaster, defaultEffects, defaultMusic]) assert.ok(Number.isFinite(value) && value > 0 && value <= 1, '預設通道音量必須有效且非靜音');
  const closeTo = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-10, message);
  assert.equal(h.game.audio.toggleButton, h.button);
  assert.equal(typeof h.game.audio.playForgeHammer, 'function');
  const musicAutomation = musicBus.gain.values.length;
  const effectsAutomation = effectsBus.gain.values.length;
  for (let i = 0; i < 60; i++) h.audio.update(0.016);
  assert.equal(musicBus.gain.values.length, musicAutomation, '同音量不可每幀堆疊 BGM 淡變');
  assert.equal(effectsBus.gain.values.length, effectsAutomation, '同音量不可每幀堆疊 SFX 淡變');
  h.music.value = '35'; await h.music.dispatch('input');
  h.effects.value = '60'; await h.effects.dispatch('input');
  closeTo(musicBus.gain.value, defaultMusic * 0.35, '音樂滑桿依預設混音等比例調整');
  closeTo(effectsBus.gain.value, defaultEffects * 0.6, '音效滑桿依預設混音等比例調整');
  assert.equal(h.music.attributes['aria-valuetext'], '35%');
  assert.equal(h.storage.get('handy-arsenal-music-volume'), '35');
  h.game.paused = true; h.audio.update(0.016);
  const pausedAt35 = musicBus.gain.value;
  h.music.value = '100'; await h.music.dispatch('input');
  assert.ok(musicBus.gain.value > 0 && musicBus.gain.value < defaultMusic, '暫停時配樂應適度降低');
  closeTo(pausedAt35, musicBus.gain.value * 0.35, '暫停混音仍保留使用者音量比例');
  h.music.value = '35'; await h.music.dispatch('input');
  assert.equal(h.button.hidden, false, '短命中停頓不應讓喇叭閃動');
  for (let i = 0; i < 11; i++) h.audio.update(0.05);
  assert.equal(h.button.hidden, false, '開場暫停仍可調整音量');
  h.game.paused = false; h.audio.update(0.016);
  h.music.value = '0'; await h.music.dispatch('input');
  assert.equal(musicBus.gain.value, 0, '可單獨關閉音樂');
  closeTo(effectsBus.gain.value, defaultEffects * 0.6, '音樂音量不影響音效');
  ctx.advance(2);
  const noMusic = ctx.sources.length;
  for (let i = 0; i < 10; i++) { h.audio.update(0.05); ctx.advance(0.42); }
  assert.equal(ctx.sources.length, noMusic, '音樂 0% 不應建立無聲 BGM 聲部');
  h.effects.value = '0'; await h.effects.dispatch('input');
  h.game.audio.playEffect('explode');
  assert.equal(ctx.sources.length, noMusic, '音效 0% 不應建立無聲聲部');
  h.effects.value = '60'; await h.effects.dispatch('input'); ctx.advance(1);
  results.push('預設混音有效、音樂／音效獨立0–100%、百分比、儲存、暫停比例、避免每幀重排音量');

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
  assert.equal(master.gain.value, defaultMaster, '取消靜音恢復目前設計的主音量');
  closeTo(effectsBus.gain.value, defaultEffects * 0.6, '取消靜音保留通道音量');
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
  const deniedEffectsDefault = denied.contexts[0].gains[1].gain.value;
  denied.effects.value = '25'; await denied.effects.dispatch('input');
  closeTo(denied.contexts[0].gains[1].gain.value, deniedEffectsDefault * 0.25, '儲存失敗也必須即時套用音量比例');
  assert.ok(denied.warnings.length >= 4, '儲存錯誤需可追蹤');
  assert.ok(denied.panel.children.at(-1).textContent.includes('無法儲存'));
  assert.equal(h.errors.length, 0); assert.equal(denied.errors.length, 0);
  results.push('重新載入靜音／通道音量、無效偏好回退、儲存失敗仍套用並顯示原因');
  results.push(...await checkInteractions());
  results.push(...await checkSoundDesign());
  return results;
}

module.exports = { makeAudioHarness, checkAudio, checkInteractions, checkSoundDesign, routedSources, createModuleLoader };
if (require.main === module) {
  if (!vm.SourceTextModule) {
    const result = require('node:child_process').spawnSync(process.execPath, ['--experimental-vm-modules', __filename], { stdio: 'inherit' });
    if (result.error) console.error(result.error);
    process.exitCode = result.status ?? 1;
  } else checkAudio().then((results) => console.log(JSON.stringify({ audio: results }, null, 2))).catch((error) => { console.error(error); process.exitCode = 1; });
}
