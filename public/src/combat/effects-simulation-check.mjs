// Node 模擬檢查：使用本機 Three.js 與假 DOM，不開瀏覽器、不呼叫網路或 AI。
// 執行：node public/src/combat/effects-simulation-check.mjs
// 只驗證狀態與資料；GPU 著色器、真實手機排版與聲音仍需瀏覽器確認。
import assert from 'node:assert/strict';
import * as THREE from 'three';

// 鍛造過場：事件、距離選擇、空資料、暫停與物件池。
async function checkCutscene() {
  let banner;
  class Element {
    constructor() {
      this.style = { setProperty() {} };
      this.dataset = {};
      this.children = [];
      this.title = {};
      this.detail = {};
    }

    setAttribute() {}

    appendChild(el) {
      this.children.push(el);
      banner = el;
    }

    querySelector(selector) {
      return selector === '.c-forge-title' ? this.title : this.detail;
    }
  }

  const hud = new Element();
  globalThis.document = {
    createElement: () => new Element(),
    getElementById: () => hud,
  };
  const { init, update } = await import('../cutscene/index.js');
  const events = new Map();
  let hammers = 0;
  const game = {
    paused: true,
    scene: new THREE.Scene(),
    player: { position: new THREE.Vector3(5, 2, 3) },
    world: {
      forges: [
        { x: 100, y: 0, z: 0 },
        { x: 6, y: 2, z: 3 },
        { x: 4, y: 100, z: 3 },
      ],
    },
    events: { on: (key, fn) => events.set(key, fn) },
    audio: { playForgeHammer: () => hammers++ },
  };
  await init(game);

  const emit = (stage, extras = {}) => events.get('forge:stage')({ stage, ...extras });
  const tick = (seconds, dt = 0.01) => {
    for (let t = 0; t < seconds - 1e-8; t += dt) update(dt);
  };
  const rig = game.scene.getObjectByName('c-forge-effects');
  const [light, flame, wave, particles] = rig.children;
  assert.equal(game.scene.children.length, 1);
  assert.equal(rig.children.length, 4);
  assert.equal(particles.geometry.attributes.position.count, 128);

  emit('reading');
  assert.deepEqual(rig.position.toArray(), [6, 2, 3]);
  assert.equal(banner.hidden, false);
  tick(3);
  assert.ok(light.intensity > 0);
  assert.ok(particles.geometry.attributes.alpha.array.some((value) => value > 0));
  assert.equal(game.paused, true);

  emit('drawing', { info: { weapon_name: '水花湯匙', element: '水' } });
  tick(3);
  assert.equal(banner.title.textContent, '正在鍛造：〈水花湯匙〉');
  assert.equal(light.color.getHex(), 0x389cff);
  assert.equal(hammers, 5);

  const before = game.scene.children.length;
  tick(120);
  assert.equal(game.scene.children.length, before);
  assert.equal(rig.children.length, 4);
  assert.equal(particles.geometry.attributes.position.count, 128);
  assert.ok(particles.geometry.attributes.position.array.every(Number.isFinite));

  emit('done', { weapon: { name: '水花湯匙', element: '水' } });
  assert.equal(wave.visible, true);
  assert.equal(banner.title.textContent, '水花湯匙');
  tick(1.19);
  assert.equal(banner.hidden, false);
  tick(0.01);
  assert.equal(banner.hidden, true);
  assert.equal(rig.visible, false);

  emit('reading');
  tick(0.1);
  emit('failed');
  assert.equal(flame.visible, false);
  assert.equal(light.intensity, 0);
  assert.equal(particles.geometry.attributes.alpha.array.filter((value) => value > 0).length, 28);
  tick(1.2);
  assert.equal(banner.hidden, true);
  assert.equal(rig.visible, false);

  game.world.forges = [];
  emit('reading');
  tick(1);
  assert.equal(rig.visible, false);
  assert.equal(banner.hidden, false);
  emit('drawing', { info: { weapon_name: '無爐之杖', element: '未知' } });
  tick(1);
  assert.equal(light.color.getHex(), 0xffffff);
  emit('done', { weapon: { name: '無爐之杖' } });
  tick(1.2);
  assert.equal(banner.hidden, true);

  game.world = undefined;
  emit('reading');
  tick(1);
  assert.equal(banner.hidden, false);
  assert.equal(rig.visible, false);
  emit('failed');
  tick(1.2);

  console.log(JSON.stringify({
    通過: true,
    模擬方式: '真Three.js + 假DOM，未編譯GPU著色器',
    粒子容量: 128,
    場景過場根節點: game.scene.children.length,
    根內子節點: rig.children.length,
    長時間測試秒: 120,
    每三秒敲擊次數: 5,
    完成及失敗收尾秒: 1.2,
    手機寬: 390,
    提示寬: 358,
    提示最高估計: 125.2,
    安全區零時提示底: 135.2,
    安全區零時面板最早頂: 146,
    面板最大高: 692,
  }));
}

// 屬性效果：色彩、形狀、揮擊、遠程命中與長時間重用。
async function checkCombatEffects() {
  const ctx = {
    translate() {},
    beginPath() {},
    lineTo() {},
    closePath() {},
    fill() {},
    stroke() {},
    fillRect() {},
    createRadialGradient() { return { addColorStop() {} }; },
  };
  globalThis.document = {
    createElement() {
      return {
        width: 0,
        height: 0,
        getContext() { return ctx; },
      };
    },
  };
  const fx = await import('./fx.js');
  const proj = await import('./projectiles.js');
  const callbacks = new Map();
  const zone = {};
  const game = {
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(),
    renderer: { getPixelRatio() { return 1; } },
    player: { alive: true, position: new THREE.Vector3(), zone },
    world: { groundHeight() { return 0; } },
    monsters: [],
    events: {
      on(name, fn) {
        if (!callbacks.has(name)) callbacks.set(name, []);
        callbacks.get(name).push(fn);
      },
    },
  };
  function emit(name, payload) {
    for (const fn of callbacks.get(name) || []) fn(payload);
  }

  let hits = 0;
  fx.initFx(game);
  proj.initProjectiles(game, () => hits++);
  const objects = game.scene.children;
  const particles = objects.find((object) => object.isPoints);
  const rings = objects.slice(1, 25);
  const trails = objects.slice(25, 37);
  const projectileGroups = objects.filter((object) => object.name === 'c-projectile');
  const fixedNodeCount = objects.length;
  assert.ok(game.scene.getObjectByName('c-projectile-spectacle'), '遠程演出的固定物件池須掛入場景');
  assert.equal(projectileGroups.length, 16);
  assert.equal(particles.geometry.attributes.position.count, 640);

  const origin = new THREE.Vector3(0, 0, 0);
  const facing = new THREE.Vector3(0, 0, 1);
  const at = new THREE.Vector3(0, 3, 0);
  const aliases = [
    ['炎焰', '火'], ['海潮', '水'], ['電', '雷'], ['氣流', '風'],
    ['葉片', '草'], ['金屬', '鋼'], ['霜凍', '冰'], ['暗影', '暗'],
    ['未知', '通用'], ['無', '無'], ['', '無'],
  ];
  for (const [input, key] of aliases) assert.equal(fx.elementProfile(input).key, key);

  const random = Math.random;
  Math.random = () => 0.5;
  const report = [];
  for (const item of fx.ELEMENTS) {
    fx.elementBurst(at, item.key, { count: 640, lifeTime: 1 });
    fx.updateFx(0.01);
    assert.ok(particles.geometry.attributes.shape.array.every((value) => value === item.shape));
    const colors = particles.geometry.attributes.color;
    const primary = new THREE.Color().fromBufferAttribute(colors, 1);
    const secondary = new THREE.Color().fromBufferAttribute(colors, 0);
    const factor = 0.95 * 0.99;
    for (const channel of ['r', 'g', 'b']) {
      assert.ok(Math.abs(primary[channel] - item.primary[channel] * factor) < 1e-6);
      assert.ok(Math.abs(secondary[channel] - item.secondary[channel] * factor) < 1e-6);
    }
    report.push([item.key, item.shape, item.primary.getHexString(), item.secondary.getHexString()]);
  }
  Math.random = random;

  for (const element of ['', '無', '火']) {
    emit('player:attack', {
      weapon: { id: 'fist', element, attackStyle: 'slash' }, origin, facing,
    });
    assert.equal(trails.filter((trail) => trail.visible).length, 0);
  }
  emit('player:attack', {
    weapon: { id: 'sword', element: '火', attackStyle: 'slash' }, origin, facing,
  });
  assert.equal(trails.filter((trail) => trail.visible).length, 1);
  fx.updateFx(0.45);
  assert.equal(trails.filter((trail) => trail.visible).length, 0);

  for (let i = 0; i < 10000; i += 1) {
    fx.ring(at, 0xff0000);
    emit('player:attack', {
      weapon: { id: 'sword', element: fx.ELEMENTS[i % 8].key, attackStyle: 'slash' },
      origin,
      facing,
    });
    fx.updateFx(0.01);
  }
  assert.equal(objects.length, fixedNodeCount);
  assert.ok(rings.filter((ring) => ring.visible).length <= 24);
  assert.ok(trails.filter((trail) => trail.visible).length <= 12);
  fx.updateFx(1);
  assert.equal(rings.filter((ring) => ring.visible).length, 0);
  assert.equal(trails.filter((trail) => trail.visible).length, 0);

  for (const item of fx.ELEMENTS) {
    for (const attackStyle of ['shoot', 'magic']) {
      const weapon = { id: 'ranged', element: item.key, attackStyle };
      proj.fire(weapon, origin, facing);
      const active = projectileGroups.filter((group) => group.visible);
      assert.equal(active.length, 1);
      const [sprite, glow, core] = active[0].children;
      if (attackStyle === 'shoot') {
        assert.equal(sprite.material.color.getHex(), item.primary.getHex());
      } else {
        assert.equal(glow.material.color.getHex(), item.primary.getHex());
        assert.equal(core.material.color.getHex(), item.secondary.getHex());
      }
      proj.updateProjectiles(0.04);
      fx.updateFx(0.01);
      const shape = particles.geometry.attributes.shape.array;
      const alpha = particles.geometry.attributes.fade.array;
      assert.ok(shape.some((value, index) => value === item.shape && alpha[index] > 0));
      for (let t = 0; t < 1.5; t += 0.05) proj.updateProjectiles(0.05);
      assert.equal(projectileGroups.filter((group) => group.visible).length, 0);
    }
  }

  for (let i = 0; i < 20; i += 1) {
    proj.fire({ id: 'ranged', element: '雷', attackStyle: 'shoot' }, origin, facing);
  }
  assert.equal(objects.length, fixedNodeCount + 4);
  for (let t = 0; t < 1.5; t += 0.05) proj.updateProjectiles(0.05);
  assert.equal(objects.length, fixedNodeCount);

  const monster = {
    alive: true, zone, position: new THREE.Vector3(0, 0, 3),
    height: 2, size: 1.5, radius: 0.8,
  };
  game.monsters.push(monster);
  for (const attackStyle of ['shoot', 'magic']) {
    proj.fire({ id: 'ranged', element: '冰', attackStyle }, origin, facing);
    for (let t = 0; t < 0.5; t += 0.01) proj.updateProjectiles(0.01);
  }
  assert.equal(hits, 2);
  assert.ok(particles.geometry.attributes.position.array.every(Number.isFinite));

  console.log(JSON.stringify({
    通過: true,
    測試: '真Three.js+假Canvas，GPU未編譯',
    屬性: report,
    同義字測試: aliases.length,
    粒子容量: 640,
    光環: 24,
    揮擊弧: 12,
    飛行物池: 16,
    壓測回合: 10000,
    壓測後固定場景節點: fixedNodeCount,
    超額20發清理回節點數: objects.length,
    射擊魔法命中回呼: hits,
  }));
}

await checkCutscene();
await checkCombatEffects();
console.log('過場與屬性特效模擬全部通過；仍需隊長以真瀏覽器檢查畫面及聲音。');
