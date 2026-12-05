// 乙：無瀏覽器時的程式驗證輔助。使用真實 Three.js、GLTF 解析、動畫與戰鬥模組。
// DOM、Canvas、圖片像素解碼及主角介面是替身，不驗證 WebGL、畫面或甲的翻滾實作。
// 使用：node --experimental-vm-modules 測試檔.cjs
const fs = require('node:fs/promises');
const path = require('node:path');
const vm = require('node:vm');
const { fileURLToPath, pathToFileURL } = require('node:url');

const projectRoot = path.resolve(__dirname, '../../..');
const publicRoot = path.join(projectRoot, 'public');
const threeRoot = path.join(projectRoot, 'node_modules/three');

function createDocument() {
  let document;
  const voidTags = new Set(['img', 'br', 'hr', 'input', 'meta', 'link']);
  class Element {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.childNodes = [];
      this.parentNode = null;
      this.attributes = {};
      this.className = '';
      this.hidden = false;
      this.style = { setProperty(name, value) { this[name] = value; } };
      this.listeners = new Map();
      this.offsetWidth = 100;
      this.width = 1;
      this.height = 1;
      this.classList = {
        contains: (name) => this.className.split(/\s+/).includes(name),
        add: (...names) => { this.className = [...new Set([...this.className.split(/\s+/).filter(Boolean), ...names])].join(' '); },
        remove: (...names) => { this.className = this.className.split(/\s+/).filter((name) => !names.includes(name)).join(' '); },
        toggle: (name, force) => {
          const enabled = force ?? !this.classList.contains(name);
          this.classList[enabled ? 'add' : 'remove'](name);
          return enabled;
        },
      };
    }
    get children() { return this.childNodes.filter((node) => node.tagName !== '#TEXT'); }
    get parentElement() { return this.parentNode; }
    appendChild(child) {
      child.remove();
      child.parentNode = this;
      this.childNodes.push(child);
      return child;
    }
    append(...children) {
      for (const child of children) this.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    }
    insertBefore(child, before) {
      child.remove();
      const index = this.childNodes.indexOf(before);
      if (index < 0) return this.appendChild(child);
      child.parentNode = this;
      this.childNodes.splice(index, 0, child);
      return child;
    }
    remove() {
      if (!this.parentNode) return;
      const parent = this.parentNode;
      parent.childNodes.splice(parent.childNodes.indexOf(this), 1);
      this.parentNode = null;
    }
    setAttribute(name, value) {
      this.attributes[name] = String(value);
      if (name === 'class') this.className = String(value);
      if (name === 'id') this.id = String(value);
    }
    getAttribute(name) { return name === 'class' ? this.className : name === 'id' ? this.id : this.attributes[name] ?? null; }
    addEventListener(name, fn, options = {}) {
      if (!this.listeners.has(name)) this.listeners.set(name, []);
      this.listeners.get(name).push({ fn, once: Boolean(options.once) });
    }
    removeEventListener(name, fn) { this.listeners.set(name, (this.listeners.get(name) || []).filter((entry) => entry.fn !== fn)); }
    dispatchEvent(event) {
      event.target ??= this;
      for (const { fn, once } of [...this.listeners.get(event.type) || []]) {
        fn.call(this, event);
        if (once) this.removeEventListener(event.type, fn);
      }
      return true;
    }
    click() { this.dispatchEvent({ type: 'click' }); }
    focus() { document.activeElement = this; }
    set src(value) {
      this._src = String(value);
      // 保留真正材質與貼圖物件，但 Node 不做瀏覽器的圖片解碼。
      if (this.tagName === 'IMG') queueMicrotask(() => this.dispatchEvent({ type: 'load' }));
    }
    get src() { return this._src || ''; }
    set textContent(text) {
      this.childNodes = [];
      this._text = String(text ?? '');
    }
    get textContent() { return (this._text || '') + this.childNodes.map((child) => child.textContent).join(''); }
    set innerHTML(html) {
      this.childNodes = [];
      this._text = '';
      const stack = [this];
      for (const token of String(html).match(/<[^>]+>|[^<]+/g) || []) {
        if (token.startsWith('</')) { if (stack.length > 1) stack.pop(); continue; }
        if (token.startsWith('<')) {
          const tag = token.match(/^<([\w-]+)/)?.[1];
          if (!tag) continue;
          const child = document.createElement(tag);
          for (const [, name, quoted, single, unquoted] of token.matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
            child.setAttribute(name, quoted ?? single ?? unquoted);
          }
          stack.at(-1).appendChild(child);
          if (!voidTags.has(tag) && !token.endsWith('/>')) stack.push(child);
        } else stack.at(-1).appendChild(document.createTextNode(token));
      }
    }
    matches(selector) {
      const tag = selector.match(/^[\w-]+/)?.[0];
      if (tag && this.tagName !== tag.toUpperCase()) return false;
      const id = selector.match(/#([\w-]+)/)?.[1];
      if (id && this.id !== id) return false;
      return [...selector.matchAll(/\.([\w-]+)/g)].every(([, name]) => this.classList.contains(name));
    }
    querySelectorAll(selector) {
      const parts = selector.trim().split(/\s+/);
      let parents = [this];
      for (const part of parts) {
        const matches = [];
        const walk = (node) => {
          for (const child of node.children) {
            if (child.matches(part)) matches.push(child);
            walk(child);
          }
        };
        for (const parent of parents) walk(parent);
        parents = [...new Set(matches)];
      }
      return parents;
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    getContext() {
      return {
        createRadialGradient: () => ({ addColorStop() {} }),
        fillRect() {}, translate() {}, beginPath() {}, lineTo() {}, closePath() {}, fill() {}, stroke() {},
      };
    }
  }
  document = {
    createElement: (tag) => new Element(tag),
    createElementNS: (_namespace, tag) => new Element(tag),
    createTextNode(text) { const node = new Element('#text'); node.textContent = text; return node; },
    getElementById: (id) => document.body.querySelector(`#${id}`),
    querySelector: (selector) => document.body.querySelector(selector),
    querySelectorAll: (selector) => document.body.querySelectorAll(selector),
  };
  document.body = new Element('body');
  const hud = new Element('div');
  hud.id = 'hud-combat';
  document.body.appendChild(hud);
  return document;
}

async function createHarness(tier = 1) {
  if (!vm.SourceTextModule) throw new Error('請加上 --experimental-vm-modules 執行 Node 驗證');
  const document = createDocument();
  const logs = { errors: [], warnings: [] };
  const eventLog = [];
  const timers = new Map();
  let timerId = 0;
  let now = 0;
  const location = { search: `?dev=1&tier=${tier}`, reloadCount: 0, reload() { this.reloadCount += 1; } };
  const sandbox = {
    document, location, innerWidth: 1280, innerHeight: 800, URL, URLSearchParams,
    ArrayBuffer, Uint8Array, Blob, TextDecoder, TextEncoder, Request, Response, Headers,
    queueMicrotask, performance: { now: () => now },
    console: {
      ...console,
      error(...args) { logs.errors.push(args.map(String).join(' ')); console.error(...args); },
      warn(...args) { logs.warnings.push(args.map(String).join(' ')); console.warn(...args); },
    },
    setTimeout(fn, delay = 0) { const id = ++timerId; timers.set(id, { fn, due: now + delay }); return id; },
    clearTimeout(id) { timers.delete(id); },
    fetch: (url, options) => fetch(new URL(typeof url === 'string' ? url : url.url, 'http://localhost:5180'), options),
    ProgressEvent: class { constructor(type, properties) { this.type = type; Object.assign(this, properties); } },
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  const context = vm.createContext(sandbox);
  const cache = new Map();
  function resolve(specifier, referencing) {
    if (specifier === 'three') return path.join(threeRoot, 'build/three.module.js');
    if (specifier.startsWith('three/addons/')) return path.join(threeRoot, 'examples/jsm', specifier.slice('three/addons/'.length));
    if (specifier.startsWith('file:')) return fileURLToPath(specifier);
    return path.resolve(path.dirname(referencing.identifier), specifier);
  }
  async function moduleAt(filename) {
    if (!cache.has(filename)) {
      cache.set(filename, fs.readFile(filename, 'utf8').then((source) => new vm.SourceTextModule(source, {
        identifier: filename, context,
        initializeImportMeta(meta) { meta.url = pathToFileURL(filename).href; },
      })));
    }
    return cache.get(filename);
  }
  async function loadModule(filename) {
    const module = await moduleAt(filename);
    if (module.status === 'unlinked') await module.link((specifier, referencing) => moduleAt(resolve(specifier, referencing)));
    if (module.status === 'linked') await module.evaluate();
    return module.namespace;
  }
  const THREE = await loadModule(path.join(threeRoot, 'build/three.module.js'));
  const { GLTFLoader } = await loadModule(path.join(threeRoot, 'examples/jsm/loaders/GLTFLoader.js'));
  // 只替換讀檔傳輸層，幾何、材質、骨架與動畫仍由原版 GLTFLoader 解析。
  GLTFLoader.prototype.loadAsync = async function loadLocalModel(url) {
    const filename = path.join(publicRoot, new URL(url, 'http://localhost:5180').pathname);
    const data = await fs.readFile(filename);
    return this.parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), `${pathToFileURL(path.dirname(filename)).href}/`);
  };
  const { game } = await loadModule(path.join(publicRoot, 'src/core/game.js'));
  const emit = game.events.emit.bind(game.events);
  game.events.emit = (name, payload) => { eventLog.push({ name, payload, time: game.time }); emit(name, payload); };
  const mountain = await fs.readFile(path.join(publicRoot, 'src/world/mountain.js'), 'utf8');
  const levelSource = mountain.match(/const LEVELS = (\[[\s\S]*?\n\]);/)?.[1];
  if (!levelSource) throw new Error('讀不到山層設定，請同步更新測試輔助');
  const levels = vm.runInNewContext(`(${levelSource})`);
  const zones = levels.map((level, index) => ({
    id: `tier${index + 1}`, name: level.name, radius: level.radius,
    center: { x: level.center[0], y: level.center[1], z: level.center[2] },
    spawns: level.spawns.map(([x, z]) => ({ x, z })),
  }));
  const selected = Math.min(4, Math.max(1, Number(tier))) - 1;
  const zone = zones[selected];
  const object3D = new THREE.Group();
  object3D.position.set(levels[selected].entry[0], zone.center.y, levels[selected].entry[1]);
  game.player = {
    object3D, position: object3D.position, facing: new THREE.Vector3(0, 0, -1), radius: 0.5,
    handSlot: new THREE.Group(), hp: 100, maxHp: 100, alive: true, grounded: true,
    isAttacking: false, currentAction: 'idle', lockTarget: null, zone,
    damageLog: [], invulnerable: false,
    playAction(name) { this.currentAction = name; return 1; },
    takeDamage(amount) {
      if (!this.alive || this.invulnerable) return;
      this.damageLog.push({ amount, time: game.time, position: this.position.clone() });
      this.hp = Math.max(0, this.hp - amount);
      game.events.emit('player:hurt', { amount, hp: this.hp });
      if (this.hp <= 0) { this.alive = false; game.events.emit('player:died', {}); }
    },
  };
  game.world = {
    zones, obstacles: [], forges: [], gates: [],
    get radius() { return game.player.zone.radius; },
    groundHeight(x, z) {
      const at = zones.find((candidate) => Math.hypot(x - candidate.center.x, z - candidate.center.z) <= candidate.radius);
      return at ? at.center.y : -Infinity;
    },
  };
  const weapons = [
    ['敲擊錘', 'smash', 'weapon'], ['斬擊劍', 'slash', 'weapon'], ['射擊鏢', 'shoot', 'weapon'],
    ['滑翔傘', 'smash', 'glide'], ['彈簧靴', 'smash', 'bounce'], ['魔法杖', 'magic', 'weapon'],
  ].map(([name, attackStyle, use], index) => ({
    id: `test-${index}`, name, attackStyle, use, attack: use === 'weapon' ? 10 : 1,
    kind: name, element: '火', durability: 6, maxDurability: 6, imageUrl: '', item: index % 2 ? '' : '測試物品',
  }));
  game.inventory = {
    weapons, forged: [...weapons], index: 0,
    get current() { return this.weapons[this.index]; },
    select(index) { this.index = index; game.events.emit('weapon:changed', { weapon: this.current }); },
  };
  const presses = new Set();
  game.input = { pressed: (key) => presses.delete(key), held: () => false, press: (key) => presses.add(key), mouse: {} };
  game.scene = new THREE.Scene();
  game.scene.add(object3D);
  game.camera = new THREE.PerspectiveCamera(55, 1.6, 0.1, 500);
  game.camera.position.copy(game.player.position).add(new THREE.Vector3(0, 8, 12));
  game.camera.lookAt(game.player.position);
  game.camera.updateMatrixWorld();
  const combat = await loadModule(path.join(__dirname, 'index.js'));
  function tickTimers(milliseconds) {
    now += milliseconds;
    for (;;) {
      const due = [...timers].filter(([, timer]) => timer.due <= now).sort((a, b) => a[1].due - b[1].due);
      if (!due.length) break;
      for (const [id, timer] of due) { if (timers.delete(id)) timer.fn(); }
    }
  }
  async function flush() {
    for (let i = 0; i < 8; i += 1) await new Promise((done) => setImmediate(done));
    tickTimers(0);
  }
  function advance(seconds, step = 0.05) {
    let elapsed = 0;
    while (elapsed < seconds - 1e-9) {
      const dt = Math.min(step, 0.05, seconds - elapsed);
      tickTimers(dt * 1000);
      if (!game.paused) { game.time += dt; combat.update(dt); }
      elapsed += dt;
    }
  }
  await combat.init(game);
  await flush();
  return { game, combat, document, THREE, advance, flush, tickTimers, logs, eventLog, events: eventLog,
    errors: logs.errors, warnings: logs.warnings, location, loadModule,
    limitations: 'DOM／Canvas／圖片像素解碼／主角介面為替身，未驗證瀏覽器、WebGL、畫面或甲的翻滾。' };
}

module.exports = { createHarness };
