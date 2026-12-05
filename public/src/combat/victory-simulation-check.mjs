// 唯讀 Node 模擬：使用真實戰鬥、魔王、特效與結算模組，不啟動伺服器或呼叫網路。
// 執行：node --experimental-vm-modules public/src/combat/victory-simulation-check.mjs
// DOM、時計與一般怪模型預載為替身；此檢查不能代替瀏覽器畫面或 GPU 驗證。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

const combatDirectory = path.dirname(fileURLToPath(import.meta.url));

if (typeof vm.SourceTextModule !== 'function') {
  throw new Error('請使用 node --experimental-vm-modules 執行此模擬檢查。');
}

// 只模擬模組需要的 DOM 操作，不計算 CSS、版面或像素。
class NodeMock {
  constructor(tag = 'div') {
    this.tagName = tag;
    this.children = [];
    this.lookup = new Map();
    this.className = '';
    this.style = { setProperty() {} };
    this.classList = {
      add: (...names) => this.setClasses(names, []),
      remove: (...names) => this.setClasses([], names),
      toggle: (name, force) => {
        const present = this.className.split(/\s+/).includes(name);
        const enabled = force === undefined ? !present : force;
        this.setClasses(enabled ? [name] : [], enabled ? [] : [name]);
        return enabled;
      },
    };
  }

  setClasses(added, removed) {
    const names = new Set(this.className.split(/\s+/).filter(Boolean));
    for (const name of added) names.add(name);
    for (const name of removed) names.delete(name);
    this.className = [...names].join(' ');
  }

  appendChild(node) {
    node.parent = this;
    this.children.push(node);
    return node;
  }

  append(...nodes) {
    for (const node of nodes) this.appendChild(node);
  }

  insertBefore(node) {
    return this.appendChild(node);
  }

  querySelector(selector) {
    if (!this.lookup.has(selector)) {
      const node = new NodeMock(selector);
      this.lookup.set(selector, node);
      this.appendChild(node);
    }
    return this.lookup.get(selector);
  }

  remove() {
    if (this.parent) {
      this.parent.children = this.parent.children.filter((node) => node !== this);
    }
    this.parent = null;
  }

  setAttribute(key, value) {
    this[key] = value;
  }

  addEventListener() {}
  focus() {}

  getContext() {
    return {
      createRadialGradient() { return { addColorStop() {} }; },
      fillRect() {},
      translate() {},
      beginPath() {},
      moveTo() {},
      lineTo() {},
      closePath() {},
      fill() {},
      stroke() {},
    };
  }
}

async function runCase(dt, pauseMode, reducedMotion = false, weaponProfile = { kind: 'smash', attackStyle: 'smash' }) {
  let now = 0;
  let nextTimer = 1;
  const timers = new Map();
  const hudRoot = new NodeMock();
  const context = vm.createContext({
    console,
    innerWidth: 390,
    innerHeight: 844,
    performance: { now: () => now },
    matchMedia: () => ({ matches: reducedMotion }),
    setTimeout(fn, delay) {
      const id = nextTimer++;
      timers.set(id, { fn, at: now + delay });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    document: {
      getElementById(id) {
        assert.equal(id, 'hud-combat', '戰鬥模組不應取得別的 HUD 容器');
        return hudRoot;
      },
      createElement: (tag) => new NodeMock(tag),
    },
    location: {
      reload() { throw new Error('死亡流程不應意外重新載入'); },
    },
  });

  const threeModule = new vm.SyntheticModule(Object.keys(THREE), function exposeThree() {
    for (const key of Object.keys(THREE)) this.setExport(key, THREE[key]);
  }, { context, identifier: 'three' });

  const modules = new Map();
  const modelsPath = path.join(combatDirectory, 'models.js');
  function sourceModule(file) {
    if (modules.has(file)) return modules.get(file);
    // 只略過無關本案例的一般怪模型預載；魔王程序化模型仍執行原碼。
    const code = file === modelsPath ? `
      export const MODEL_DEFS = {};
      export async function preloadModels() {}
      export async function createMonsterModel() {
        throw new Error('本案例不應建立一般怪物');
      }
    ` : fs.readFileSync(file, 'utf8');
    const module = new vm.SourceTextModule(code, { context, identifier: file });
    modules.set(file, module);
    return module;
  }

  const entry = sourceModule(path.join(combatDirectory, 'index.js'));
  await entry.link((specifier, parent) => {
    if (specifier === 'three') return threeModule;
    assert(specifier.startsWith('.'), `模擬不允許額外外部模組：${specifier}`);
    return sourceModule(path.resolve(path.dirname(parent.identifier), specifier));
  });
  await entry.evaluate();
  const killcam = modules.get(path.join(combatDirectory, 'killcam.js')).namespace;
  const { BOSS_FINISHER_DURATION } = modules.get(path.join(combatDirectory, 'finisher.js')).namespace;
  assert.ok(Number.isFinite(BOSS_FINISHER_DURATION) && BOSS_FINISHER_DURATION > 0, '測試沿用產品分鏡長度');

  const listeners = new Map();
  const events = {
    on(name, listener) {
      if (!listeners.has(name)) listeners.set(name, []);
      listeners.get(name).push(listener);
      return () => {
        listeners.set(name, listeners.get(name).filter((item) => item !== listener));
      };
    },
    emit(name, data) {
      for (const listener of listeners.get(name) || []) listener(data);
    },
  };
  const zone = {
    id: 'tier4',
    center: { x: 0, y: 0, z: 0 },
    radius: 16,
    spawns: [{ x: 0, z: 0 }],
  };
  const game = {
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(55, 390 / 844, 0.1, 500),
    events,
    time: 0,
    paused: false,
    renderer: { getPixelRatio: () => 1 },
    input: { pressed: () => false },
    inventory: { current: { attackStyle: 'smash' }, forged: [] },
    world: { groundHeight: () => 0, obstacles: [], zones: [zone] },
    player: {
      position: new THREE.Vector3(0, 0, -4),
      facing: new THREE.Vector3(0, 0, 1),
      zone,
      radius: 0.5,
      alive: true,
      hp: 100,
      takeDamage() { throw new Error('魔王死亡流程不應傷害主角'); },
    },
  };
  game.camera.position.set(8, 6, 10);
  game.camera.lookAt(0, 2, 0);
  game.camera.updateMatrixWorld();
  await entry.namespace.init(game);
  events.emit('zone:entered', { zone });
  for (let i = 0; i < 20 && game.monsters.length === 0; i += 1) await Promise.resolve();
  assert.equal(game.monsters.length, 1, '進入山頂後應建立一隻魔王');
  const boss = game.monsters[0];

  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  const disposed = new Map();
  let initialNodes = 0;
  boss.model.root.traverse((part) => {
    initialNodes += 1;
    if (part.geometry) geometries.add(part.geometry);
    if (!part.material) return;
    const list = Array.isArray(part.material) ? part.material : [part.material];
    for (const material of list) {
      materials.add(material);
      if (material.gradientMap) textures.add(material.gradientMap);
    }
  });
  for (const resource of [...geometries, ...materials, ...textures]) {
    disposed.set(resource, 0);
    resource.addEventListener('dispose', () => {
      disposed.set(resource, disposed.get(resource) + 1);
    });
  }

  const presentationDisposed = new Map();
  let diedAt = 0;
  let diedWallAt = 0;
  let presentationStarts = 0;
  let deaths = 0;
  let wins = 0;
  let wonAt = null;
  let wallAt = null;
  let presentationFinishedAt = null;
  events.on('monster:died', ({ monster }) => {
    assert.equal(monster, boss);
    assert.equal(boss.alive, false);
    assert(boss.kill, '死亡事件發生時應已開始擊殺特效');
    assert.equal(boss.gone, false, '死亡事件不應直接略過崩解');
    deaths += 1;
    diedAt = game.time;
    diedWallAt = now;
  });
  events.on('combat:finisher:start', ({ boss: isBoss }) => {
    if (!isBoss) return;
    assert.equal(game.paused, false, '真combat擊殺當幀的hitstop未解除，不能先排Boss音訊');
    assert.ok(now >= diedWallAt + 700 - 1e-6, 'Boss聲畫從真正0.7秒freeze結束後才開始');
    presentationStarts += 1;
  });
  events.on('game:won', () => {
    assert.equal(killcam.isFinalPresentationActive(), false, '勝利不可截斷仍在進行的完整分鏡');
    assert.equal(game.scene.getObjectByName('c-finisher-boss'), undefined, '勝利前分鏡必須完成或被明確取消');
    assert.equal(boss.gone, true, '勝利必須等屍體清理完成');
    assert.equal(boss.object3D.parent, null, '勝利時魔王不應留在場景');
    assert.equal(boss.model.root.children.length, 0, '勝利時魔王碎塊應已移除');
    assert.equal(boss.model.materials.length, 0, '勝利時魔王材質參照應已清空');
    wins += 1;
    wonAt = game.time;
    wallAt = now / 1000;
  });

  function tick() {
    now += dt * 1000;
    for (const [id, timer] of [...timers]) {
      if (timer.at > now + 1e-7) continue;
      timers.delete(id);
      timer.fn();
    }
    // 與 main.js 相同：暫停時不呼叫 combat.update。
    if (!game.paused) {
      game.time += dt;
      const wasPresenting = killcam.isFinalPresentationActive();
      entry.namespace.update(dt);
      if (wasPresenting && !killcam.isFinalPresentationActive()) presentationFinishedAt = game.time;
      if (killcam.isFinalPresentationActive()) assert.equal(wins, 0, '分鏡尚存的每個畫格都不得先結算');
    }
  }
  function advance(seconds) {
    for (let i = 0; i < Math.ceil(seconds / dt); i += 1) tick();
  }
  function setForgePaused(paused) {
    if (pauseMode === 'forge') events.emit(paused ? 'forge:open' : 'forge:close', {});
    game.paused = paused;
  }
  function victoryScreens() {
    return hudRoot.children.filter((node) => node.className.split(/\s+/).includes('c-won'));
  }

  // 只縮短本案例的前置戰鬥；最後一擊仍經正式事件、傷害與死亡流程。
  boss.hp = 1;
  const finalWeapon = { id: 'test', name: '測試武器', element: '火', attack: 6, ...weaponProfile };
  game.inventory.current = finalWeapon;
  events.emit('player:attack', {
    weapon: finalWeapon,
    origin: game.player.position.clone(),
    facing: game.player.facing.clone(),
  });
  // 遠程同樣走真正投射物與命中流程，不用直接呼叫kill或替換傷害判定。
  while (!deaths && game.time < 2) tick();
  assert.equal(deaths, 1, `${weaponProfile.kind} 真正最後一擊應命中並啟動死亡`);
  assert.equal(presentationStarts, 0, '真投射物／近戰擊殺同幀不可先啟動完整Boss聲段');
  const stage = game.scene.getObjectByName('c-finisher-boss');
  stage?.traverse((node) => {
    if (node.geometry && !geometries.has(node.geometry)) presentationDisposed.set(node.geometry, 0);
    for (const material of Array.isArray(node.material) ? node.material : node.material ? [node.material] : []) {
      if (!materials.has(material)) presentationDisposed.set(material, 0);
    }
    if (node.isInstancedMesh) presentationDisposed.set(node, 0);
  });
  for (const item of presentationDisposed.keys()) item.addEventListener('dispose', () => presentationDisposed.set(item, presentationDisposed.get(item) + 1));
  assert.equal(wins, 0, '最後一擊不應立刻發出勝利事件');
  assert(game.paused, '最後一擊應啟動打擊停頓');
  assert.equal(killcam.isFinalPresentationActive(), !reducedMotion);

  if (pauseMode !== 'none') {
    if (pauseMode === 'hold') {
      // 等真正打擊停頓釋放後模擬一般暫停，避免把仍在跑的hitstop timer誤當暫停擁有者。
      while (game.paused && now < 2000) tick();
    }
    const initialProgress = boss.kill.t;
    setForgePaused(true);
    advance(3);
    assert.equal(wins, 0);
    assert.equal(boss.kill.t, initialProgress, '第一段暫停時不應推進崩解');
    assert.equal(boss.gone, false);
    assert.equal(boss.object3D.parent, game.scene);

    setForgePaused(false);
    advance(1);
    assert.equal(wins, 0);
    const progressBeforePause = boss.kill.t;
    setForgePaused(true);
    advance(2);
    assert.equal(boss.kill.t, progressBeforePause, '中途暫停時不應推進崩解');
    assert.equal(wins, 0);
    setForgePaused(false);
  }

  if (pauseMode !== 'forge' && !reducedMotion) {
    // 明確跨過舊的短屍體時間，仍須等新分鏡完成；共用模型幾何也不能先dispose。
    while (game.time < diedAt + BOSS_FINISHER_DURATION * 0.6) tick();
    assert.equal(wins, 0); assert.equal(boss.gone, false);
    assert.equal(killcam.isFinalPresentationActive(), true);
    assert([...disposed.values()].every((count) => count === 0), '長分鏡仍借用的原模型資源不能提早釋放');
  }
  advance(BOSS_FINISHER_DURATION + 1);
  assert.equal(wins, 1, '崩解完成後應恰好勝利一次');
  assert.equal(deaths, 1, '死亡事件不應重複');
  assert.equal(presentationStarts, pauseMode === 'forge' || reducedMotion ? 0 : 1,
    '解除freeze後只開始一次；提早取消或縮減動態不排完整Boss聲段');
  assert.equal(boss.kill, null);
  assert.equal(boss.body.children.length, 0);
  assert.equal(boss.model.root.parent, null);
  assert.equal(victoryScreens().length, 1);
  assert.equal(victoryScreens()[0].querySelector('h1').textContent, '你的神兵圖鑑');
  assert(disposed.size > 0, '必須實際追蹤魔王資源');
  assert([...disposed.values()].every((count) => count === 1), '每個資源應恰好釋放一次');
  if (pauseMode !== 'forge' && !reducedMotion) {
    assert(wonAt >= diedAt + BOSS_FINISHER_DURATION && wonAt <= diedAt + BOSS_FINISHER_DURATION + dt * 4,
      '勝利沿真正分鏡完成，只容許完成後少數畫格的屍體收尾');
    assert(presentationFinishedAt !== null && wonAt >= presentationFinishedAt);
  } else assert(wonAt < BOSS_FINISHER_DURATION, '取消分鏡或縮減動態不必空等完整長片');
  assert(wallAt >= wonAt, '暫停只延長實際經過時間，不能追補分鏡');

  advance(2);
  assert.equal(wins, 1, '繼續更新不應再次勝利');
  assert.equal(deaths, 1);
  assert.equal(victoryScreens().length, 1, '繼續更新不應建立第二個結算畫面');
  assert([...disposed.values()].every((count) => count === 1), '後續更新不應重複釋放資源');
  assert.equal(game.scene.getObjectByName('c-finisher-boss'), undefined);
  if (!reducedMotion) assert(presentationDisposed.size > 0, '必須追蹤舞台獨有資源');
  assert([...presentationDisposed.values()].every((count) => count === 1), '所有舞台幾何／材質／instance均恰好釋放一次');

  return {
    最後武器: weaponProfile.kind,
    每格秒數: dt,
    暫停類型: pauseMode,
    縮減動態: reducedMotion,
    人工暫停秒數: pauseMode === 'none' ? 0 : 5,
    死亡事件次數: deaths,
    勝利事件次數: wins,
    勝利畫面數量: victoryScreens().length,
    勝利所需遊戲秒: Number(wonAt.toFixed(3)),
    含暫停的模擬經過秒: Number(wallAt.toFixed(3)),
    初始模型節點: initialNodes,
    清理後模型子節點: boss.model.root.children.length,
    釋放幾何數量: geometries.size,
    釋放材質數量: materials.size,
    釋放貼圖數量: textures.size,
    舞台資源釋放數量: presentationDisposed.size,
    最後命中遊戲秒: Number(diedAt.toFixed(3)),
    命中至勝利遊戲秒: Number((wonAt - diedAt).toFixed(3)),
    每項資源釋放次數: 1,
  };
}

const results = [];
for (const dt of [0.01, 0.05]) {
  for (const pauseMode of ['none', 'forge', 'hold']) results.push(await runCase(dt, pauseMode));
}
results.push(await runCase(0.05, 'none', true));
for (const weapon of [
  { kind: 'slash', attackStyle: 'slash' }, { kind: 'throw', attackStyle: 'shoot' },
  { kind: 'magic', attackStyle: 'magic' }, { kind: 'bow', attackStyle: 'shoot', hold: 'bow' },
  { kind: 'gun', attackStyle: 'shoot', hold: 'gun' },
]) results.push(await runCase(0.05, 'none', false, weapon));
console.log('勝利流程模擬全部通過；未驗證瀏覽器版面、著色器編譯或實際 GPU 資源。');
console.log(JSON.stringify(results, null, 2));
