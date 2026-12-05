// 本機替身驗證：node --experimental-vm-modules public/src/combat/presentation-check.cjs
// 不連網、不開攝影機、不呼叫鍛造。Web Audio 與 DOM 是替身，不能取代真實瀏覽器試聽。
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const vm = require('node:vm');

class Events {
  constructor() { this.listeners = new Map(); }
  addEventListener(name, fn) {
    const list = this.listeners.get(name) || [];
    list.push(fn); this.listeners.set(name, list);
  }
  removeEventListener(name, fn) { this.listeners.set(name, (this.listeners.get(name) || []).filter((f) => f !== fn)); }
  async dispatch(name, event = {}) { for (const fn of this.listeners.get(name) || []) await fn(event); }
}

async function makeAudioHarness(storage = new Map()) {
  const errors = [];
  const warnings = [];
  const contexts = [];
  const buttons = [];
  const window = new Events();
  const document = new Events();
  document.hidden = false;
  document.getElementById = () => ({ appendChild(el) { buttons.push(el); } });
  document.createElement = () => Object.assign(new Events(), {
    attributes: {}, setAttribute(key, value) { this.attributes[key] = value; },
  });
  const parameter = () => ({
    value: 0, values: [],
    setValueAtTime(value, at) { this.value = value; this.values.push({ value, at }); },
    setTargetAtTime(value, at) { this.value = value; this.values.push({ value, at }); },
    exponentialRampToValueAtTime(value, at) { this.values.push({ value, at }); },
    linearRampToValueAtTime(value, at) { this.values.push({ value, at }); },
    cancelScheduledValues() {},
  });
  class AudioContext {
    constructor() {
      this.currentTime = 0; this.state = 'suspended'; this.sampleRate = 8000;
      this.destination = {}; this.sources = []; this.gains = []; this.compressors = []; this.maxActive = 0;
      contexts.push(this);
    }
    async resume() { this.state = 'running'; }
    async suspend() { this.state = 'suspended'; }
    createGain() { const node = this.node({ gain: parameter() }); this.gains.push(node); return node; }
    createDynamicsCompressor() {
      const node = this.node(Object.fromEntries(['threshold', 'knee', 'ratio', 'attack', 'release'].map((key) => [key, parameter()])));
      this.compressors.push(node); return node;
    }
    node(values) { return Object.assign({ connections: [], connect(to) { this.connections.push(to); }, disconnect() { this.connections = []; } }, values); }
    createBiquadFilter() { return this.node({ frequency: parameter(), Q: parameter() }); }
    createBuffer(_channels, length) { return { getChannelData: () => new Float32Array(length) }; }
    source(noise) {
      const context = this;
      const node = this.node({ noise, frequency: parameter(), active: false,
        start(at) { this.startAt = at; this.active = true; context.maxActive = Math.max(context.maxActive, context.sources.filter((s) => s.active).length); },
        stop(at = context.currentTime) { this.stopAt = at; if (at <= context.currentTime) this.finish(); },
        finish() { if (!this.active) return; this.active = false; this.onended?.(); },
      });
      this.sources.push(node); return node;
    }
    createOscillator() { return this.source(false); }
    createBufferSource() { return this.source(true); }
    advance(seconds) { this.currentTime += seconds; for (const node of this.sources) if (node.stopAt <= this.currentTime) node.finish(); }
  }
  window.AudioContext = AudioContext;
  const listeners = new Map();
  const game = { monsters: [], paused: false, events: {
    on(name, fn) { const list = listeners.get(name) || []; list.push(fn); listeners.set(name, list); },
    emit(name, payload) { for (const fn of listeners.get(name) || []) fn(payload); },
  } };
  const sandbox = vm.createContext({ window, document, Math, Uint8Array, Float32Array,
    localStorage: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    console: { warn: (...args) => warnings.push(args.map(String).join(' ')), error: (...args) => errors.push(args.map(String).join(' ')) },
  });
  const code = await fs.readFile(path.join(__dirname, '../audio/index.js'), 'utf8');
  const module = new vm.SourceTextModule(code, { context: sandbox });
  await module.link(() => { throw new Error('音效模組不可依賴未提供的外部模組'); });
  await module.evaluate();
  const audio = module.namespace;
  await audio.init(game);
  return { game, audio, contexts, buttons, window, document, errors, warnings, storage, listeners };
}

// 保留捕捉／冒泡順序與停止傳播，驗證開場是否擋住實際 core.input 的鍵盤監聽。
class KeyboardWindow {
  constructor() { this.listeners = new Map(); }
  addEventListener(name, fn, capture = false) {
    const list = this.listeners.get(name) || [];
    list.push({ fn, capture: capture === true || Boolean(capture.capture) });
    this.listeners.set(name, list);
  }
  removeEventListener(name, fn) { this.listeners.set(name, (this.listeners.get(name) || []).filter((entry) => entry.fn !== fn)); }
  dispatch(name, values = {}) {
    const event = { type: name, code: '', defaultPrevented: false, stopped: false,
      preventDefault() { this.defaultPrevented = true; },
      stopImmediatePropagation() { this.stopped = true; }, ...values };
    const list = [...this.listeners.get(name) || []].sort((a, b) => Number(b.capture) - Number(a.capture));
    for (const { fn } of list) { fn(event); if (event.stopped) break; }
    return event;
  }
}

function introDocument() {
  let document;
  class Element extends Events {
    constructor(tag) {
      super(); this.tagName = tag.toUpperCase(); this.children = []; this.parentNode = null;
      this.className = ''; this.attributes = {}; this.dataset = {}; this.hidden = false; this._text = '';
      this.classList = {
        contains: (name) => this.className.split(/\s+/).includes(name),
        add: (name) => { this.className += ` ${name}`; },
        remove: (name) => { this.className = this.className.split(/\s+/).filter((part) => part !== name).join(' '); },
      };
    }
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
    remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((child) => child !== this); this.parentNode = null; }
    focus() { document.activeElement = this; }
    setAttribute(key, value) {
      this.attributes[key] = String(value);
      if (key === 'class') this.className = value;
      if (key === 'id') this.id = value;
      if (key === 'hidden') this.hidden = true;
      if (key.startsWith('data-')) this.dataset[key.slice(5)] = value;
    }
    matches(selector) {
      if (selector.includes(',')) return selector.split(',').some((part) => this.matches(part.trim()));
      if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
      if (selector.startsWith('#')) return this.id === selector.slice(1);
      const data = selector.match(/^\[data-([\w-]+)="([^"]+)"\]$/);
      if (data) return this.dataset[data[1]] === data[2];
      return this.tagName === selector.toUpperCase();
    }
    closest(selector) { return this.matches(selector) ? this : this.parentNode?.closest(selector) || null; }
    querySelectorAll(selector) {
      const found = [];
      const visit = (node) => { for (const child of node.children) { if (child.matches(selector)) found.push(child); visit(child); } };
      visit(this); return found;
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    set textContent(text) { this._text = String(text); this.children = []; }
    get textContent() { return this._text + this.children.map((child) => child.textContent).join(''); }
    set innerHTML(html) {
      this._text = ''; this.children = [];
      const stack = [this];
      for (const token of String(html).match(/<[^>]+>|[^<]+/g) || []) {
        if (token.startsWith('</')) { stack.pop(); continue; }
        if (!token.startsWith('<')) { const text = new Element('#text'); text.textContent = token; stack.at(-1).appendChild(text); continue; }
        const tag = token.match(/^<([\w-]+)/)?.[1]; if (!tag) continue;
        const child = new Element(tag);
        for (const [, key, quoted, single, bare] of token.matchAll(/([\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
          if (key !== tag) child.setAttribute(key, quoted ?? single ?? bare ?? '');
        }
        stack.at(-1).appendChild(child);
        if (!['br', 'input', 'img', 'hr'].includes(tag)) stack.push(child);
      }
    }
  }
  document = { createElement: (tag) => new Element(tag), getElementById: (id) => document.body.querySelector(`#${id}`) };
  document.body = new Element('body'); document.activeElement = document.body;
  const root = new Element('div'); root.id = 'hud-intro'; document.body.appendChild(root);
  return { document, root, Element };
}

async function makeIntroHarness(search = '', paused = false) {
  const { document, root, Element } = introDocument();
  const window = new KeyboardWindow();
  let now = 0;
  const sandbox = vm.createContext({ window, document, location: { search }, URLSearchParams,
    performance: { now: () => now }, addEventListener: window.addEventListener.bind(window) });
  async function load(relative) {
    const source = await fs.readFile(path.join(__dirname, relative), 'utf8');
    const module = new vm.SourceTextModule(source, { context: sandbox });
    await module.link(() => { throw new Error('開場驗證未預期的 import'); }); await module.evaluate(); return module.namespace;
  }
  const core = await load('../core/input.js');
  const canvas = new Element('canvas');
  const input = core.createInput(canvas);
  let audioGestures = 0;
  // main 先 audio.init 再 intro.init，音效捕捉監聽因此先收到手勢。
  window.addEventListener('keydown', () => { audioGestures += 1; }, true);
  const muteButton = new Element('button'); muteButton.className = 'c-audio-toggle'; document.body.appendChild(muteButton);
  const game = { input, paused, audio: { toggleButton: muteButton } };
  const intro = await load('../intro/index.js');
  await intro.init(game);
  const overlay = () => root.querySelector('.c-intro');
  return { intro, game, document, root, window, overlay,
    audioGestures: () => audioGestures,
    key(code, extra = {}) { now += 250; return window.dispatch('keydown', { code, ...extra }); },
    keyup(code) { return window.dispatch('keyup', { code }); },
    async click(selector) { now += 250; const target = selector ? overlay().querySelector(selector) : overlay(); await overlay().dispatch('click', { target }); },
  };
}

async function checkIntro() {
  const results = [];
  const h = await makeIntroHarness();
  assert.equal(h.game.paused, true); assert.equal(h.overlay().dataset.stage, 'title');
  assert.ok(h.overlay().textContent.includes('隨手神兵') && h.overlay().textContent.includes('Handy Arsenal')
    && h.overlay().textContent.includes('拍下身邊的東西，鍛造成你的武器'));
  h.key('Tab');
  assert.equal(h.document.activeElement, h.game.audio.toggleButton, '標題頁應能以Tab移到靜音按鈕');
  const muteKey = h.key('Enter');
  assert.equal(muteKey.defaultPrevented, false, '靜音按鈕的Enter應保留原生click');
  assert.equal(h.overlay().dataset.stage, 'title', '調音量不可翻故事');
  h.key('Tab');
  assert.equal(h.document.activeElement.dataset.action, 'next', 'Tab應回到開場內的按鈕');
  h.key('KeyF'); assert.equal(h.overlay().dataset.stage, 'title');
  await h.click('[data-action="next"]');
  const expected = ['魔王熔渣魔，一夜之間吞掉了世界上所有的武器。', '劍、弓、法杖……全都成了牠身上的熔渣。',
    '只剩一個鍛造學徒，空著手，站在山腳下。', '鍛造精靈轉頭看向螢幕外的你：『把你身邊的東西借我——什麼都可以！』'];
  for (let i = 0; i < 4; i += 1) {
    assert.equal(h.overlay().dataset.stage, 'story');
    assert.equal(h.overlay().querySelector('h1').textContent, expected[i]);
    assert.equal(h.game.paused, true);
    h.key('KeyJ', { repeat: true });
    assert.equal(h.overlay().querySelector('h1').textContent, expected[i], '長按 repeat 不可翻頁');
    const code = ['KeyF', 'KeyJ', 'Space', 'KeyX'][i];
    h.key(code);
    assert.equal(h.game.input.pressed(code), false, `${code} 不可穿透為遊戲指令`);
    assert.equal(h.game.input.held(code), false, `${code} 不可留下 held`);
    h.keyup(code);
  }
  assert.equal(h.overlay().dataset.stage, 'controls');
  const controls = h.overlay().textContent;
  for (const text of ['W A S D', 'Space', 'Shift', 'J ／滑鼠左鍵', 'F', '1–8', '左搖桿移動，右邊按鈕攻擊']) assert.ok(controls.includes(text));
  h.game.input.press('KeyF'); h.game.input.press('KeyJ'); h.game.input.setHeld('Space', true);
  h.game.paused = false; h.intro.update(0.016);
  assert.equal(h.game.paused, true); assert.equal(h.game.input.pressed('KeyF'), false);
  assert.equal(h.game.input.pressed('KeyJ'), false); assert.equal(h.game.input.held('Space'), false);
  await h.click('[data-action="play"]');
  assert.equal(h.overlay(), null); assert.equal(h.game.paused, false); assert.equal(h.document.activeElement, h.document.body);
  h.key('KeyJ'); assert.equal(h.game.input.pressed('KeyJ'), true, '開場結束後鍵盤應還原');
  assert.ok(h.audioGestures() > 0, '開場不能阻擋較早註冊的音效手勢捕捉');
  results.push('標題、四張逐字故事、操作卡、任意鍵、repeat防連翻、F/J/Space不穿透、外部輸入清除、恢復遊戲與焦點');

  const skip = await makeIntroHarness('', true);
  skip.key('Enter'); await skip.click('[data-action="skip"]');
  assert.equal(skip.overlay().dataset.stage, 'controls', '跳過故事仍須顯示操作說明');
  skip.key('Enter'); assert.equal(skip.overlay(), null); assert.equal(skip.game.paused, true, '應保留原本的 paused');
  const mouse = await makeIntroHarness();
  await mouse.click('[data-action="next"]'); await mouse.click();
  assert.equal(mouse.overlay().querySelector('h1').textContent, expected[1], '故事背景點擊應翻頁');
  results.push('滑鼠點擊翻卡、跳過保留操作卡、原本 paused=true 正確還原');

  for (const [code, release] of [['KeyF', 'keyup'], ['KeyJ', 'blur'], ['Space', 'keyup']]) {
    const finalKey = await makeIntroHarness();
    await finalKey.click('[data-action="next"]');
    const shortcut = finalKey.key('KeyF', { ctrlKey: true });
    assert.equal(shortcut.defaultPrevented, false, '瀏覽器快捷鍵應保留預設行為');
    assert.equal(finalKey.game.input.pressed('KeyF'), false, '快捷鍵不可穿透為鍛造指令');
    assert.equal(finalKey.overlay().querySelector('h1').textContent, expected[0]);
    await finalKey.click('[data-action="skip"]');
    finalKey.key(code);
    assert.equal(finalKey.overlay(), null); assert.equal(finalKey.game.paused, false);
    finalKey.key(code, { repeat: true });
    assert.equal(finalKey.game.input.pressed(code), false, '離開操作卡後的長按不可穿透');
    assert.equal(finalKey.game.input.held(code), false);
    if (release === 'keyup') finalKey.keyup(code);
    else finalKey.window.dispatch('blur');
    finalKey.key(code);
    assert.equal(finalKey.game.input.pressed(code), true, `${release} 後應恢復新操作`);
  }
  results.push('操作卡以F/J/Space結束後攔截長按，keyup或blur後恢復；瀏覽器快捷鍵保留預設且不穿透');

  for (const query of ['?dev=1', '?skip=1', '?tier=4', '?tier=', '?tier=2&touch=1']) {
    const skipped = await makeIntroHarness(query);
    assert.equal(skipped.overlay(), null, `${query} 應略過開場`); assert.equal(skipped.game.paused, false);
  }
  const main = await fs.readFile(path.join(__dirname, '../main.js'), 'utf8');
  assert.ok(main.indexOf('await audio.init(game)') < main.indexOf('await intro.init(game)'));
  assert.ok(main.indexOf('intro.update(dt)') < main.indexOf('if (!game.paused)'));
  assert.ok(main.indexOf('intro.update(dt)') < main.indexOf('forge.update(dt)'));
  results.push('dev/skip/tier略過、main先初始化音效、開場更新先於遊戲與鍛造');
  return results;
}

async function run() {
  const results = [];
  const h = await makeAudioHarness();
  h.game.events.emit('forge:open', {});
  assert.equal(h.buttons[0].hidden, true, '鍛造台開啟時應收起靜音按鈕以避開關閉鈕');
  h.game.events.emit('forge:close', {});
  assert.equal(h.buttons[0].hidden, false, '關閉鍛造台後應恢復靜音按鈕');
  assert.equal(h.contexts.length, 0, '鍛造台顯示事件不可自行建立音效內容');
  results.push('鍛造台開啟收起靜音按鈕，關閉後還原且不自行啟動AudioContext');
  h.audio.update(0.016);
  h.game.events.emit('weapon:added', { weapon: {} });
  assert.equal(h.contexts.length, 0, '使用者操作前不可建立 AudioContext');
  await h.window.dispatch('pointerdown');
  assert.equal(h.contexts.length, 1);
  const ctx = h.contexts[0];
  assert.equal(ctx.state, 'running');
  await h.window.dispatch('keydown');
  assert.equal(h.contexts.length, 1, '重複操作不能建立第二個 AudioContext');
  assert.equal(ctx.gains[0].gain.value, 0.24);
  assert.equal(ctx.compressors[0].ratio.value, 12);
  results.push('操作前不建立 AudioContext、首次操作啟動、重複操作共用、保守總音量及壓縮器');

  const signatures = new Set();
  for (const style of ['smash', 'slash', 'shoot', 'magic']) {
    ctx.advance(2);
    const start = ctx.sources.length;
    h.game.events.emit('player:attack', { weapon: { attackStyle: style } });
    const added = ctx.sources.slice(start);
    assert.ok(added.length > 0, `${style} 必須產生聲部`);
    signatures.add(JSON.stringify(added.map((s) => [s.noise, s.type, s.frequency.values[0]?.value, s.stopAt - s.startAt])));
  }
  assert.equal(signatures.size, 4, '四種攻擊合成參數必須不同');
  results.push('敲擊、斬擊、射擊、魔法的聲部參數各不相同');

  const monster = { id: 'test-boss', type: 'boss', alive: true, weak: 'smash' };
  h.game.monsters.push(monster);
  h.audio.update(0.016);
  const events = [
    ['monster:hit', { monster, multiplier: 2, weapon: { attackStyle: 'smash' } }],
    ['monster:died', { monster: { type: 'skeleton' } }],
    ['player:hurt', {}], ['weapon:added', { weapon: {} }], ['weapon:broken', { weapon: {} }],
    ['gate:opened', { gate: {} }], ['zone:entered', { zone: { id: 'tier2' } }],
    ['item:used', { weapon: { use: 'glide' } }], ['item:used', { weapon: { use: 'bounce' } }],
  ];
  for (const [name, payload] of events) {
    ctx.advance(2);
    const before = ctx.sources.length;
    h.game.events.emit(name, payload);
    assert.ok(ctx.sources.length > before, `${name} 未合成音效`);
  }
  ctx.advance(2);
  const weakStart = ctx.sources.length;
  monster.weak = 'slash';
  h.audio.update(0.016);
  assert.ok(ctx.sources.length - weakStart >= 4, '換弱點應有合成提示');
  results.push('命中、怪物死亡、受傷、鍛造、損壞、關卡、進層、兩類道具、魔王換弱點有音效');

  ctx.advance(2);
  for (let i = 0; i < 100; i += 1) {
    for (const [name, payload] of events) h.game.events.emit(name, payload);
    h.audio.update(0.016);
  }
  assert.ok(ctx.maxActive <= 24, `同時聲部數超過上限：${ctx.maxActive}`);
  results.push(`密集事件限流：同時聲部最高 ${ctx.maxActive}，未超過 24`);

  await h.buttons[0].dispatch('click');
  assert.equal(h.storage.get('handy-arsenal-muted'), '1');
  assert.equal(ctx.gains[0].gain.value, 0);
  ctx.advance(0.02);
  assert.equal(ctx.sources.filter((s) => s.active).length, 0);
  const mutedCount = ctx.sources.length;
  h.game.events.emit('weapon:added', { weapon: {} }); h.audio.update(1);
  assert.equal(ctx.sources.length, mutedCount, '靜音時不建立聲部');
  const reload = await makeAudioHarness(h.storage);
  assert.equal(reload.buttons[0].textContent, '🔇');
  assert.equal(reload.contexts.length, 0);
  await h.buttons[0].dispatch('click');
  assert.equal(ctx.gains[0].gain.value, 0.24);
  results.push('靜音停止聲部、儲存設定、新工作階段沿用偏好、解除靜音');

  ctx.advance(2);
  const fieldStart = ctx.sources.length;
  h.audio.update(0.016); ctx.advance(0.1); h.audio.update(0.016);
  const field = ctx.sources.slice(fieldStart).filter((s) => !s.noise).map((s) => s.frequency.values[0]?.value);
  h.game.events.emit('zone:entered', { zone: { id: 'tier4' } });
  ctx.advance(2);
  const bossStart = ctx.sources.length;
  h.audio.update(0.016);
  const boss = ctx.sources.slice(bossStart).filter((s) => !s.noise).map((s) => s.frequency.values[0]?.value);
  assert.ok(field.length && boss.length && JSON.stringify(field) !== JSON.stringify(boss));
  h.document.hidden = true; await h.document.dispatch('visibilitychange');
  assert.equal(ctx.state, 'suspended'); assert.equal(ctx.gains[0].gain.value, 0);
  h.document.hidden = false; await h.document.dispatch('visibilitychange');
  assert.equal(ctx.state, 'running');
  results.push('第四層切換配樂、分頁隱藏靜音與暫停、恢復分頁');

  for (const [name, payload] of [['monster:died', { monster }], ['game:won', {}], ['player:died', {}]]) {
    ctx.advance(3);
    const before = ctx.sources.length;
    h.game.events.emit(name, payload);
    assert.ok(ctx.sources.length > before, `${name} 缺少結尾音效`);
    ctx.advance(3);
    const endedCount = ctx.sources.length;
    h.audio.update(0.016);
    assert.equal(ctx.sources.length, endedCount, '結束後背景音樂不可重新排程');
  }
  results.push('魔王倒下、勝利、主角死亡的音效與停樂');
  const mutedDeath = await makeAudioHarness();
  await mutedDeath.window.dispatch('pointerdown');
  const mutedContext = mutedDeath.contexts[0];
  mutedDeath.audio.update(0.016); mutedContext.advance(0.1); mutedDeath.audio.update(0.016);
  await mutedDeath.buttons[0].dispatch('click'); mutedContext.advance(0.02);
  mutedDeath.game.events.emit('monster:died', { monster: { id: 'muted-boss', type: 'boss' } });
  await mutedDeath.buttons[0].dispatch('click'); mutedContext.advance(1);
  const endedSources = mutedContext.sources.length;
  mutedDeath.audio.update(0.016);
  assert.equal(mutedContext.sources.length, endedSources, '靜音時魔王死亡後，解除靜音不可重播背景音樂');
  assert.deepEqual(mutedDeath.errors, []); assert.deepEqual(mutedDeath.warnings, []);
  results.push('靜音切換以18ms淡出清理、靜音期間魔王死亡仍停樂、解除靜音不復播');
  assert.deepEqual(h.errors, []); assert.deepEqual(h.warnings, []);
  results.push(...await checkIntro());
  console.log(JSON.stringify({ passed: true, results, errors: h.errors, warnings: h.warnings,
    limitation: 'Node DOM/Web Audio替身搭配真實core.input：未驗證真實瀏覽器、畫面、實際出聲、波形峰值或聽感。' }, null, 2));
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
