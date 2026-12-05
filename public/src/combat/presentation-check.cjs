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
    contains(child) { return Boolean(child) && (child === this || this.children.some((node) => node.contains(child))); }
    focus() {
      const before = document.activeElement;
      document.activeElement = this;
      for (let node = before; node; node = node.parentNode) void node.dispatch('focusout', { target: before, relatedTarget: this });
      for (let node = this; node; node = node.parentNode) void node.dispatch('focusin', { target: this });
    }
    blur() { if (document.activeElement === this) document.body.focus(); }
    getAttribute(key) { return this.attributes[key] ?? null; }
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
  document = Object.assign(new Events(), {
    createElement: (tag) => new Element(tag), getElementById: (id) => document.body.querySelector(`#${id}`),
    querySelector: (selector) => document.body.querySelector(selector),
    querySelectorAll: (selector) => document.body.querySelectorAll(selector),
    hidden: false, pointerLockElement: null,
    exitPointerLock() { this.pointerLockElement = null; },
  });
  document.body = new Element('body'); document.activeElement = document.body;
  const root = new Element('div'); root.id = 'hud-intro'; document.body.appendChild(root);
  return { document, root, Element };
}

async function makeIntroHarness(search = '', paused = false, coarse = false) {
  const { document, root, Element } = introDocument();
  const window = new KeyboardWindow();
  let now = 0;
  const sandbox = vm.createContext({ window, document, location: { search }, URLSearchParams,
    performance: { now: () => now }, addEventListener: window.addEventListener.bind(window),
    matchMedia: () => ({ matches: coarse }) });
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
  const speakerButton = new Element('button'); speakerButton.className = 'c-audio-toggle'; document.body.appendChild(speakerButton);
  const game = { input, paused, audio: { toggleButton: speakerButton } };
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
  assert.equal(h.game.paused, true);
  assert.equal(h.overlay().dataset.stage, 'title');
  assert.ok(h.overlay().textContent.includes('隨手神兵') && h.overlay().textContent.includes('Handy Arsenal')
    && h.overlay().textContent.includes('拍下身邊的東西，鍛造成你的武器'));
  assert.ok(h.overlay().textContent.includes('WASD 移動'), '桌面標題應保留簡短鍵盤提示');
  assert.equal(h.overlay().querySelector('[data-action="skip"]').hidden, true, '單頁開場不顯示多餘的跳過按鈕');
  assert.equal(h.document.activeElement.dataset.action, 'play');
  h.key('Tab');
  assert.equal(h.document.activeElement, h.game.audio.toggleButton, '標題頁應能以Tab移到聲音按鈕');
  for (const code of ['Enter', 'Space']) {
    const muteKey = h.key(code);
    assert.equal(muteKey.defaultPrevented, false, '聲音按鈕應保留原生click');
    assert.equal(h.overlay().dataset.stage, 'title', '調音量不可結束開場');
    assert.equal(h.game.input.pressed(code), false, '聲音鍵盤操作不可穿透');
    h.keyup(code);
  }
  h.key('Tab');
  assert.equal(h.document.activeElement.dataset.action, 'play', 'Tab應回到開始按鈕');
  h.key('Tab', { shiftKey: true });
  assert.equal(h.document.activeElement, h.game.audio.toggleButton, 'Shift+Tab應反向圈回聲音按鈕');
  h.key('Tab');
  for (const code of ['KeyF', 'KeyJ', 'KeyW', 'Digit1', 'ArrowLeft']) {
    h.key(code);
    assert.equal(h.overlay().dataset.stage, 'title', '一般遊戲按鍵不可開始遊戲');
    assert.equal(h.game.input.pressed(code), false, `${code} 不可穿透為遊戲指令`);
    assert.equal(h.game.input.held(code), false, `${code} 不可留下 held`);
    h.keyup(code);
  }
  h.key('Enter', { repeat: true });
  assert.equal(h.overlay().dataset.stage, 'title', '長按repeat不可直接結束開場');
  h.game.input.press('KeyF'); h.game.input.press('KeyJ'); h.game.input.setHeld('Space', true);
  h.game.input.mouse.left = h.game.input.mouse.right = true;
  h.game.input.stick.x = h.game.input.stick.y = 1;
  h.game.paused = false; h.intro.update(0.016);
  assert.equal(h.game.paused, true);
  assert.equal(h.game.input.pressed('KeyF'), false);
  assert.equal(h.game.input.pressed('KeyJ'), false);
  assert.equal(h.game.input.held('Space'), false);
  assert.equal(h.game.input.mouse.left, false); assert.equal(h.game.input.mouse.right, false);
  assert.equal(h.game.input.stick.x, 0); assert.equal(h.game.input.stick.y, 0);
  await h.click();
  assert.equal(h.overlay().dataset.stage, 'title', '標題背景點擊不可意外開始');
  await h.click('[data-action="play"]');
  assert.equal(h.overlay(), null, '單頁標題點開始後應直接進遊戲');
  assert.equal(h.game.paused, false);
  assert.equal(h.document.activeElement, h.document.body, '開始後應恢復原本焦點');
  h.key('KeyJ');
  assert.equal(h.game.input.pressed('KeyJ'), true, '開場結束後鍵盤應還原');
  assert.ok(h.audioGestures() > 0, '開場不能阻擋較早註冊的音效手勢捕捉');
  results.push('單頁標題直接開始、焦點圈與聲音鍵盤操作、遊戲按鍵隔離、背景誤觸防護、清除輔助輸入及恢復焦點');

  const paused = await makeIntroHarness('', true);
  await paused.click('[data-action="play"]');
  assert.equal(paused.overlay(), null);
  assert.equal(paused.game.paused, true, '應保留原本的paused');
  const mobile = await makeIntroHarness('', false, true);
  assert.ok(mobile.overlay().textContent.includes('左搖桿移動'), '粗略指標裝置顯示觸控提示');
  assert.ok(!mobile.overlay().textContent.includes('WASD 移動'), '觸控提示不重複桌面操作');
  results.push('原本paused=true正確還原、桌面與觸控簡短操作提示');

  for (const [code, release] of [['Enter', 'keyup'], ['Enter', 'blur'], ['Space', 'keyup'], ['Space', 'blur']]) {
    const finalKey = await makeIntroHarness();
    const shortcut = finalKey.key('KeyF', { ctrlKey: true });
    assert.equal(shortcut.defaultPrevented, false, '瀏覽器快捷鍵應保留預設行為');
    assert.equal(finalKey.game.input.pressed('KeyF'), false, '快捷鍵不可穿透為鍛造指令');
    assert.equal(finalKey.overlay().dataset.stage, 'title');
    finalKey.key(code);
    assert.equal(finalKey.overlay(), null);
    assert.equal(finalKey.game.paused, false);
    finalKey.key(code, { repeat: true });
    assert.equal(finalKey.game.input.pressed(code), false, '開始遊戲後的長按不可穿透');
    assert.equal(finalKey.game.input.held(code), false);
    if (release === 'keyup') finalKey.keyup(code);
    else finalKey.window.dispatch('blur');
    finalKey.key(code);
    assert.equal(finalKey.game.input.pressed(code), true, `${release}後應恢復新操作`);
  }
  results.push('Enter/Space開始後隔離長按、keyup或blur恢復、瀏覽器快捷鍵保留預設且不穿透');

  for (const query of ['?dev=1', '?skip=1', '?demo=1', '?tier=4', '?tier=', '?tier=2&touch=1']) {
    for (const before of [false, true]) {
      const skipped = await makeIntroHarness(query, before);
      assert.equal(skipped.overlay(), null, `${query}應略過開場`);
      assert.equal(skipped.game.paused, before, '略過開場不能修改既有暫停狀態');
    }
  }
  const main = await fs.readFile(path.join(__dirname, '../main.js'), 'utf8');
  assert.ok(main.indexOf('await audio.init(game)') < main.indexOf('await intro.init(game)'));
  assert.ok(main.indexOf('intro.update(dt)') < main.indexOf('if (!game.paused)'));
  assert.ok(main.indexOf('intro.update(dt)') < main.indexOf('forge.update(dt)'));
  results.push('dev/skip/demo/tier略過、main先初始化音效、開場更新先於遊戲與鍛造');
  return results;
}

async function checkAudioIntro() {
  // 共用音效測試的 Web Audio 替身，並把真正的 audio、intro、core.input 放在同一個頁面環境。
  const { makeAudioHarness } = require('../audio/audio-check.cjs');
  const audioFixture = await makeAudioHarness();
  const { document, root, Element } = introDocument();
  const window = new KeyboardWindow();
  window.AudioContext = audioFixture.window.AudioContext;
  const hud = new Element('div'); hud.id = 'hud-audio'; document.body.appendChild(hud);
  const canvas = new Element('canvas'); document.body.appendChild(canvas);
  const storage = new Map();
  const errors = [];
  const sandbox = vm.createContext({ window, document, location: { search: '' }, URLSearchParams,
    performance: { now: () => 1000 }, addEventListener: window.addEventListener.bind(window),
    matchMedia: () => ({ matches: false }),
    localStorage: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    console: { error: (...args) => errors.push(args), warn: (...args) => errors.push(args) },
  });
  async function load(relative) {
    const source = await fs.readFile(path.join(__dirname, relative), 'utf8');
    const mod = new vm.SourceTextModule(source, { context: sandbox });
    await mod.link(() => { throw new Error('音效開場整合檢查未預期的 import'); });
    await mod.evaluate(); return mod.namespace;
  }
  const core = await load('../core/input.js');
  const listeners = new Map();
  const game = { input: core.createInput(canvas), paused: false, time: 0, monsters: [],
    player: { alive: true, grounded: true, currentAction: 'idle', position: { x: 0, y: 0, z: 0 }, zone: { id: 'tier1' } },
    inventory: { current: { id: 'initial', attackStyle: 'smash' } }, events: {
    on(name, fn) { const list = listeners.get(name) || []; list.push(fn); listeners.set(name, list); },
    emit(name, data) { for (const fn of listeners.get(name) || []) fn(data); },
  } };
  const audio = await load('../audio/index.js');
  const intro = await load('../intro/index.js');
  await audio.init(game); await intro.init(game); audio.update(0.016);
  const speaker = game.audio.toggleButton;
  const panel = document.getElementById('c-audio-panel');
  const mute = hud.querySelector('.c-audio-mute');
  const music = document.getElementById('c-audio-music');
  const effects = document.getElementById('c-audio-effects');
  const key = (code, extra = {}) => window.dispatch('keydown', { code, target: document.activeElement, ...extra });
  assert.equal(hud.querySelector('.c-audio-settings'), null, '不再保留額外音量按鈕');
  key('Tab');
  assert.equal(document.activeElement, speaker, '開場仍可Tab到原喇叭');
  assert.equal(key('Enter').defaultPrevented, false, '喇叭保留原生Enter啟用');
  await speaker.dispatch('click', { target: speaker });
  assert.equal(panel.hidden, false, '開場期間喇叭也應開啟設定');
  assert.equal(document.activeElement, mute);
  assert.equal(root.querySelector('.c-intro').dataset.stage, 'title');
  assert.equal(game.paused, true, '調整聲音不能解除開場暫停');
  const visited = new Set([document.activeElement]);
  for (let i = 0; i < 10; i++) {
    key('Tab');
    assert.ok(document.activeElement === speaker || panel.contains(document.activeElement), '面板Tab不能被開場拉回開始按鈕');
    visited.add(document.activeElement);
  }
  for (const control of [speaker, mute, music, effects, hud.querySelector('.c-audio-close')]) {
    assert.ok(visited.has(control), '面板Tab循環應可到達每個聲音控制');
  }
  key('Tab', { shiftKey: true });
  assert.ok(document.activeElement === speaker || panel.contains(document.activeElement));
  music.focus();
  for (const code of ['ArrowLeft', 'ArrowRight', 'KeyF', 'KeyJ', 'Space']) {
    assert.equal(key(code).defaultPrevented, false, '滑桿保留原生鍵盤行為');
    assert.equal(game.input.pressed(code), false, `${code}不可穿透遊戲`);
    assert.ok(root.querySelector('.c-intro'), '滑桿按鍵不能開始遊戲');
  }
  music.value = '37'; await music.dispatch('input');
  effects.value = '0'; await effects.dispatch('input');
  assert.equal(storage.get('handy-arsenal-music-volume'), '37');
  assert.equal(storage.get('handy-arsenal-effects-volume'), '0');
  mute.focus();
  assert.equal(key('Space').defaultPrevented, false);
  await mute.dispatch('click', { target: mute });
  assert.equal(storage.get('handy-arsenal-muted'), '1');
  assert.ok(root.querySelector('.c-intro'), '面板靜音不能開始遊戲');
  intro.update(0.016); audio.update(0.016);
  assert.equal(panel.hidden, false, '開場每幀更新不得關閉正在操作的面板');
  // 開場已能操作聲音面板，但「進入遊戲」必須等真正開始遊戲才響。
  effects.value = '100'; await effects.dispatch('input');
  await mute.dispatch('click', { target: mute });
  const context = audioFixture.contexts.at(-1);
  const effectsBus = context.gains[1];
  const effectCount = () => context.sources.filter((source) => source.connections[0]?.connections[0]?.connections[0] === effectsBus).length;
  // 不推進 AudioContext，保留連線以便統計這一小段測試中新增的音效聲部。
  const beforeWaiting = effectCount();
  for (let i = 0; i < 10; i++) { intro.update(0.016); audio.update(0.016); }
  assert.equal(effectCount(), beforeWaiting, '音效解鎖且開場尚在時，不可提早播放進入遊戲提示');
  key('Escape');
  assert.equal(panel.hidden, true); assert.equal(document.activeElement, speaker);
  key('Tab');
  assert.equal(document.activeElement.dataset.action, 'play', '關面板後Tab應交回開場');
  key('Tab');
  assert.equal(document.activeElement, speaker);
  const play = root.querySelector('[data-action="play"]');
  const beforeStart = effectCount();
  // 模擬真實滑鼠順序：pointerdown 捕捉時焦點還在喇叭，之後才轉移並送出 click。
  window.dispatch('pointerdown', { target: play });
  play.focus();
  await root.querySelector('.c-intro').dispatch('click', { target: play });
  assert.equal(root.querySelector('.c-intro'), null, '恢復開始按鈕後仍可進遊戲');
  assert.equal(game.paused, false);
  game.time = 0.016; audio.update(0.016);
  assert.ok(effectCount() > beforeStart, '真正開始遊戲後應發出進入提示');
  const afterStart = effectCount();
  for (let i = 0; i < 10; i++) { game.time += 0.016; audio.update(0.016); }
  game.paused = true; audio.update(0.016);
  game.paused = false; game.time += 0.016; audio.update(0.016);
  assert.equal(effectCount(), afterStart, '連續更新或暫停後恢復不可重播進入提示');
  assert.deepEqual(errors, []);
  return ['真實audio／intro／core.input整合：單一喇叭、開場音量與靜音、雙向焦點循環、輸入隔離及開始遊戲只提示一次'];
}

async function run() {
  // 音效使用同一個回歸入口，避免展示檢查保留過時的DOM／Web Audio替身。
  const { checkAudio } = require('../audio/audio-check.cjs');
  const audio = await checkAudio();
  const intro = await checkIntro();
  const integration = await checkAudioIntro();
  console.log(JSON.stringify({ passed: true, audio, intro, integration,
    limitation: 'Node DOM/Web Audio替身搭配真實core.input：未驗證真實瀏覽器、畫面、實際出聲、波形峰值或聽感。' }, null, 2));
}

if (require.main === module) run().catch((error) => { console.error(error); process.exitCode = 1; });
module.exports = { checkIntro, checkAudioIntro };
