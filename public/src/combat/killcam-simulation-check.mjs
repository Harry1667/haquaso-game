// 本機模擬：node --experimental-vm-modules public/src/combat/killcam-simulation-check.mjs
// 使用真實 Three.js、粒子與擊殺模組；DOM、時鐘及死亡動作進度是替身，不驗證 GPU 畫面。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import * as THREE from 'three';

async function createHarness(reducedMotion) {
  let now = 0, nextTimer = 1;
  const timers = new Map();
  class Element {
    constructor() {
      this.children = [];
      this.style = { setProperty() {} };
      this.lookup = new Map();
    }
    appendChild(child) { child.parent = this; this.children.push(child); }
    remove() { if (this.parent) this.parent.children = this.parent.children.filter((item) => item !== this); }
    querySelector(selector) {
      if (!this.lookup.has(selector)) this.lookup.set(selector, new Element());
      return this.lookup.get(selector);
    }
  }
  const root = new Element();
  const context = vm.createContext({
    console, innerWidth: 390, innerHeight: 844,
    performance: { now: () => now },
    matchMedia(query) { assert.equal(query, '(prefers-reduced-motion: reduce)'); return { matches: reducedMotion }; },
    document: { createElement: () => new Element() },
    setTimeout(fn, delay) { const id = nextTimer++; timers.set(id, { fn, at: now + delay }); return id; },
    clearTimeout(id) { timers.delete(id); },
  });
  const three = new vm.SyntheticModule(Object.keys(THREE), function exposeThree() {
    for (const key of Object.keys(THREE)) this.setExport(key, THREE[key]);
  }, { context });
  const fx = new vm.SourceTextModule(await fs.readFile(new URL('./fx.js', import.meta.url), 'utf8'), { context });
  await fx.link((name) => { assert.equal(name, 'three'); return three; });
  await fx.evaluate();
  const killcam = new vm.SourceTextModule(await fs.readFile(new URL('./killcam.js', import.meta.url), 'utf8'), { context });
  await killcam.link((name) => {
    assert.ok(name === 'three' || name === './fx.js');
    return name === 'three' ? three : fx;
  });
  await killcam.evaluate();
  const game = {
    paused: false, events: { on() {} }, scene: new THREE.Scene(),
    renderer: { getPixelRatio: () => 1 },
    camera: new THREE.PerspectiveCamera(55, 390 / 844, 0.1, 100),
    player: { position: new THREE.Vector3(0, 0, 3), hp: 100 },
    world: { groundHeight: () => 0 },
  };
  game.camera.position.set(0, 4, 8);
  game.camera.lookAt(0, 1, 0);
  game.camera.updateMatrixWorld();
  fx.namespace.initFx(game);
  killcam.namespace.initKillcam(game, root);
  const material = new THREE.MeshStandardMaterial();
  material.userData.baseEmissive = { color: material.emissive.clone(), intensity: material.emissiveIntensity };
  const monster = {
    name: '驗證怪物', hp: 0, alive: false, position: new THREE.Vector3(), height: 1.7, size: 1.7,
    body: new THREE.Group(),
    model: { materials: [material], setSpeed(speed) { this.speed = speed; }, progress: () => 1 },
  };
  return {
    game, monster, root, fx: fx.namespace, killcam: killcam.namespace,
    particleCount: () => game.scene.children.find((item) => item.isPoints).geometry.attributes.fade.array.filter((value) => value > 0).length,
    advanceClock(ms) {
      now += ms;
      for (const [id, timer] of [...timers]) {
        if (timer.at <= now) { timers.delete(id); timer.fn(); }
      }
    },
    timerCount: () => timers.size,
  };
}

for (const reducedMotion of [false, true]) {
  for (const finalKill of [false, true]) {
    const h = await createHarness(reducedMotion);
    const cameraBefore = h.game.camera.position.clone();
    // 模擬弱點命中已先觸發停頓，擊殺只延長到較晚的結束點，不能相加。
    h.fx.hitstop(0.055);
    h.killcam.playKill(h.monster, { id: 'hammer', name: '驗證錘', element: '火' }, finalKill);
    assert.equal(h.game.paused, true);
    assert.equal(h.monster.model.speed, 0.35, '演出強度不能改死亡動作速度');
    const classes = h.root.children.map((node) => node.className);
    assert.equal(classes.length, finalKill && !reducedMotion ? 7 : 1);
    if (!finalKill) {
      assert.ok(classes[0].startsWith('c-kill-pop'));
      assert.equal(h.root.children[0].textContent, '擊破！');
    } else {
      const title = h.root.children.find((node) => node.className.includes('c-kill-last'));
      assert.equal(title.querySelector('.c-kill-big').textContent, '全部擊破！');
    }
    assert.equal(h.particleCount(), reducedMotion ? 8 : finalKill ? 100 : 24);
    h.advanceClock(finalKill ? 701 : 91);
    assert.equal(h.game.paused, false, '弱點與擊殺停頓不可累加');
    h.killcam.updateKillCamera(0.1);
    assert.equal(h.game.camera.position.equals(cameraBefore), !finalKill || reducedMotion);
    // 完成倒地與崩解；普通擊殺、減少動態效果不可再暫停遊戲。
    let done = false;
    for (let frame = 0; frame < 240 && !done; frame += 1) {
      done = h.killcam.updateKill(h.monster, 1 / 60);
      if (!finalKill || reducedMotion) assert.equal(h.game.paused, false);
      h.advanceClock(1000 / 60);
    }
    assert.equal(done, true, '所有展示模式均應完成死亡清理');
    assert.equal(h.monster.kill, null);
    assert.equal(h.monster.model.speed, 1);
    assert.equal(h.monster.hp, 0);
    assert.equal(h.game.player.hp, 100);
    h.advanceClock(4000);
    assert.equal(h.root.children.length, 0, '擊殺文字與電影遮罩須自行清除');
    assert.equal(h.timerCount(), 0, '不得留下展示計時器');
    h.fx.updateFx(2);
    assert.equal(h.particleCount(), 0, '粒子應在壽命結束後清除');
    console.log(`通過：${finalKill ? '魔王' : '一般'}擊殺，${reducedMotion ? '減少動態' : '完整動態'}，分流、停頓、鏡頭與清理`);
  }
}
