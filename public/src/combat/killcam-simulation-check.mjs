// 本機模擬：node --experimental-vm-modules public/src/combat/killcam-simulation-check.mjs
// 使用真實 Three.js、粒子與擊殺模組；DOM、時鐘及死亡動作進度是替身，不驗證 GPU 畫面。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import * as THREE from 'three';

async function createHarness(reducedMotion) {
  let now = 0, nextTimer = 1;
  const timers = new Map();
  const frames = new Map(), documentEvents = new Map();
  let nextFrame = 1;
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
    document: { hidden: false, createElement: () => new Element(),
      addEventListener(name, fn) { documentEvents.set(name, fn); },
      removeEventListener(name, fn) { if (documentEvents.get(name) === fn) documentEvents.delete(name); },
    },
    requestAnimationFrame(fn) { const id = nextFrame++; frames.set(id, fn); return id; },
    cancelAnimationFrame(id) { frames.delete(id); },
    setTimeout(fn, delay) { const id = nextTimer++; timers.set(id, { fn, at: now + delay }); return id; },
    clearTimeout(id) { timers.delete(id); },
  });
  const three = new vm.SyntheticModule(Object.keys(THREE), function exposeThree() {
    for (const key of Object.keys(THREE)) this.setExport(key, THREE[key]);
  }, { context });
  const modules = new Map();
  async function sourceModule(url) {
    const key = String(url);
    if (!modules.has(key)) modules.set(key, new vm.SourceTextModule(await fs.readFile(url, 'utf8'), { context, identifier: key }));
    return modules.get(key);
  }
  const killcam = await sourceModule(new URL('./killcam.js', import.meta.url));
  await killcam.link((name, parent) => name === 'three' ? three : sourceModule(new URL(name, parent.identifier)));
  await killcam.evaluate();
  const fx = modules.get(String(new URL('./fx.js', import.meta.url)));
  const listeners = new Map();
  const events = {
    on(name, fn) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(fn);
      return () => listeners.get(name).delete(fn);
    },
    emit(name, data = {}) { for (const fn of listeners.get(name) || []) fn(data); },
  };
  const game = {
    paused: false, events, scene: new THREE.Scene(),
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
      for (const [id, fn] of [...frames]) { frames.delete(id); fn(now); }
    },
    advanceFrames(ms) { for (let elapsed = 0; elapsed < ms; elapsed += 1000 / 60) this.advanceClock(1000 / 60); },
    setHidden(value) { context.document.hidden = value; documentEvents.get('visibilitychange')?.(); },
    frameCount: () => frames.size,
    timerCount: () => timers.size,
  };
}

for (const event of ['game:won', 'game:lost', 'player:died', 'forge:open']) {
  const h = await createHarness(false);
  const base = h.game.camera.position.clone();
  const audioStarts = [], audioEnds = [];
  h.game.events.on('combat:finisher:start', (data) => audioStarts.push(data));
  h.game.events.on('combat:finisher:end', (data) => audioEnds.push(data));
  h.killcam.playKill(h.monster, { attackStyle: 'slash', element: '雷' }, true);
  assert.equal(audioStarts.length, 0, 'Boss音訊不能在freeze前先排整段，應等實際舞台開始');
  const frozenCamera = h.game.camera.position.clone(), frozenFov = h.game.camera.fov;
  h.killcam.updateKillCamera(0.05); // combat擊殺當幀仍會走到函式末端。
  assert.equal(audioStarts.length, 0, '同幀已進入hitstop時，正值dt也不能提前排Boss音訊');
  assert.ok(h.game.camera.position.equals(frozenCamera));
  assert.equal(h.game.camera.fov, frozenFov, '同幀hitstop不可先推進Boss鏡頭');
  h.advanceClock(701);
  h.killcam.updateKillCamera(0.05);
  assert.equal(audioStarts.length, 1); assert.equal(audioStarts[0].boss, true);
  assert.equal(audioStarts[0].duration, 7.3);
  const heldCamera = h.game.camera.position.clone(), heldFov = h.game.camera.fov;
  h.game.paused = true; h.killcam.updateKillCamera(0.5);
  assert.ok(h.game.camera.position.equals(heldCamera)); assert.equal(h.game.camera.fov, heldFov);
  h.game.paused = false;
  h.killcam.updateKillCamera(0.05);
  assert.equal(audioStarts.length, 1, '恢復後沿原舞台繼續，不再重發開始');
  const stage = h.game.scene.getObjectByName('c-finisher-boss');
  assert.ok(stage, '已建立魔王舞台');
  h.killcam.playKill(h.monster, { attackStyle: 'slash' }, true);
  assert.equal(h.game.scene.getObjectByName('c-finisher-boss'), stage, '重複死亡不得再建舞台');
  const ordinary = { ...h.monster, kill: null, position: new THREE.Vector3(1, 0, 0), body: new THREE.Group() };
  h.killcam.playKill(ordinary, { attackStyle: 'smash' }, false);
  assert.equal(h.game.scene.getObjectByName('c-finisher-boss'), stage, '普通擊殺不能取消魔王鏡頭');
  h.game.events.emit(event);
  h.game.events.emit(event);
  assert.equal(audioEnds.length, 1, 'Boss音訊中斷清理事件只發一次');
  assert.ok(!h.game.scene.children.some((node) => node.name.startsWith('c-finisher')));
  assert.equal(h.root.children.length, 0, '結算或開鍛造立即清理遮罩，不等待下一個 update');
  assert.equal(h.game.camera.fov, 55); assert.ok(h.game.camera.position.equals(base));
  h.advanceClock(5000);
  assert.equal(h.timerCount(), 0);
  console.log(`通過：${event} 同步復原鏡頭與清理，重複死亡／普通擊殺不干擾`);
}

for (const event of ['game:won', 'game:lost', 'player:died', 'forge:open', 'hidden']) {
  const h = await createHarness(false);
  const base = h.game.camera.position.clone();
  h.fx.hitstop(0.055);
  h.killcam.playKill(h.monster, { attackStyle: 'slash', element: '雷' }, false);
  assert.ok(h.game.scene.getObjectByName('c-finisher-normal'));
  assert.equal(h.game.paused, true);
  h.advanceClock(20);
  if (event === 'hidden') h.setHidden(true);
  else h.game.events.emit(event);
  assert.equal(h.frameCount(), 0, '中斷立即取消 RAF');
  assert.ok(!h.game.scene.children.some((node) => node.name.startsWith('c-finisher')));
  assert.ok(h.game.camera.position.equals(base)); assert.equal(h.game.camera.fov, 55);
  h.advanceClock(5000);
  assert.equal(h.game.paused, event !== 'hidden', '結算與鍛造保有暫停，舊 hitstop 計時器不得誤解鎖');
  assert.equal(h.root.children.length, 0);
  console.log(`通過：普通完整演出 ${event} 中斷，RAF／鏡頭／暫停所有權清理`);
}

{
  const h = await createHarness(false);
  h.killcam.playKill(h.monster, { attackStyle: 'slash', element: '雷' }, false);
  const normal = h.game.scene.getObjectByName('c-finisher-normal');
  const second = { ...h.monster, kill: null, position: new THREE.Vector3(1, 0, 0), body: new THREE.Group() };
  h.killcam.playKill(second, { attackStyle: 'slash' }, false);
  assert.equal(h.game.scene.getObjectByName('c-finisher-normal'), normal);
  assert.equal(normal.userData.kills, 2);
  assert.equal(h.frameCount(), 1, '同格多殺只保留一個展示時計');
  assert.equal(h.root.children.find((node) => node.className === 'c-finisher-caption').querySelector('.c-finisher-title').textContent, '連續擊破 ×2');
  const boss = { ...h.monster, kill: null, position: new THREE.Vector3(2, 0, 0), body: new THREE.Group() };
  h.killcam.playKill(boss, { attackStyle: 'smash' }, true);
  assert.equal(h.game.scene.getObjectByName('c-finisher-normal'), undefined);
  assert.ok(h.game.scene.getObjectByName('c-finisher-boss'));
  assert.equal(h.frameCount(), 0, '魔王接管後取消普通 RAF');
  h.game.events.emit('game:won'); h.advanceClock(5000);
  assert.equal(h.game.paused, true, '魔王結算不能被先前普通或 hitstop 解鎖');
  console.log('通過：同格多殺合併一場，魔王演出優先且沒有殘留 RAF');
}

{
  const h = await createHarness(false);
  h.game.paused = true;
  assert.equal(h.fx.acquireCinematicPause(), null, '不接管其他模組已持有的暫停');
  h.game.paused = false;
  const first = h.fx.acquireCinematicPause(), second = h.fx.acquireCinematicPause();
  first(); first(); assert.equal(h.game.paused, true, '暫停租約可重複釋放且不能蓋過其他租約');
  second(); assert.equal(h.game.paused, false);
  h.killcam.playKill(h.monster, { attackStyle: 'slash' }, false);
  h.advanceClock(3900);
  assert.equal(h.frameCount(), 0); assert.equal(h.game.paused, false, '極低幀率的展示有有限安全期限');
  assert.equal(h.game.scene.getObjectByName('c-finisher-normal'), undefined);
  console.log('通過：暫停租約所有權、重複清理與停滯 watchdog');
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
    assert.equal(classes.length, !reducedMotion ? 2 : 1);
    if (!finalKill && reducedMotion) {
      assert.ok(classes[0].startsWith('c-kill-pop'));
      assert.equal(h.root.children[0].textContent, '擊破！');
    } else {
      const title = h.root.children.find((node) => node.className.includes('c-finisher-caption'));
      assert.equal(title.querySelector('.c-finisher-title').textContent, finalKill ? '全部擊破！' : '擊破！');
      assert.equal(title.style.opacity, '0', '近景和蓄勢階段不顯示結算字幕');
    }
    assert.equal(h.particleCount(), reducedMotion ? 8 : finalKill ? 100 : 24);
    h.advanceClock(finalKill ? 701 : 91);
    if (!finalKill && !reducedMotion) {
      assert.equal(h.game.paused, true, '普通完整分鏡不被先前弱點停頓計時器提早解除');
      assert.ok(!h.game.camera.position.equals(cameraBefore), '普通擊殺也有近景鏡頭');
      h.advanceFrames(1400);
      assert.equal(h.game.paused, true, '普通演出不可在舊1.3秒期限提早結束');
      assert.equal(h.frameCount(), 1);
      h.advanceFrames(1350);
      assert.equal(h.frameCount(), 0, '普通演出完成不留下 RAF');
    }
    assert.equal(h.game.paused, false, '展示完成後只解除自己持有的暫停');
    h.killcam.updateKillCamera(0.1);
    assert.equal(h.game.camera.position.equals(cameraBefore), !finalKill || reducedMotion);
    // 完成倒地與崩解；普通擊殺、減少動態效果不可再暫停遊戲。
    let done = false;
    for (let frame = 0; frame < 600 && !done; frame += 1) {
      done = h.killcam.updateKill(h.monster, 1 / 60);
      h.killcam.updateKillCamera(1 / 60);
      if (finalKill && !reducedMotion && frame === 240) {
        assert.equal(done, false, '原屍體已淡出也必須等八秒Boss舞台，不得提早結算');
        assert.equal(h.killcam.isFinalPresentationActive(), true);
      }
      if (h.monster.kill?.caption && h.monster.kill.t < 1.5) assert.equal(h.monster.kill.caption.style.opacity, '0');
      if (!finalKill || reducedMotion) assert.equal(h.game.paused, false);
      h.advanceClock(1000 / 60);
    }
    assert.equal(done, true, '所有展示模式均應完成死亡清理');
    assert.equal(h.killcam.isFinalPresentationActive(), false, '長Boss舞台結束後才能釋放結算門檻');
    assert.equal(h.monster.kill, null);
    assert.equal(h.monster.model.speed, 1);
    assert.equal(h.monster.hp, 0);
    assert.equal(h.game.camera.fov, 55, '演出結束還原 FOV');
    assert.ok(h.game.camera.position.equals(cameraBefore), '演出結束還原鏡頭');
    assert.ok(!h.game.scene.children.some((node) => node.name.startsWith('c-finisher')), '舞台幾何已移除');
    assert.equal(h.game.player.hp, 100);
    h.advanceClock(4000);
    assert.equal(h.root.children.length, 0, '擊殺文字與電影遮罩須自行清除');
    assert.equal(h.timerCount(), 0, '不得留下展示計時器');
    h.fx.updateFx(2);
    assert.equal(h.particleCount(), 0, '粒子應在壽命結束後清除');
    console.log(`通過：${finalKill ? '魔王' : '一般'}擊殺，${reducedMotion ? '減少動態' : '完整動態'}，分流、停頓、鏡頭與清理`);
  }
}
