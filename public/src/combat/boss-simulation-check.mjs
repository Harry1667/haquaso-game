// 離線魔王檢查：使用真正 Three.js、boss 與 killcam，DOM／計時器以最小替身模擬。
// 執行：node public/src/combat/boss-simulation-check.mjs；不啟動伺服器、不連線、不讀取金鑰。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { BOSS_DEF, createBossModel, updateBoss, syncBossWeakness, clearBossAttack } from './boss.js';
import { initFx } from './fx.js';
import { initEffects } from './effects.js';
import { initHud } from './hud.js';
import { initKillcam, playKill, updateKill, updateKillCamera } from './killcam.js';

const native = { document: globalThis.document, setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
function fakeElement() {
  return {
    classList: { add() {}, remove() {} }, style: { setProperty() {} },
    appendChild() {}, setAttribute() {}, remove() {}, querySelector: fakeElement,
    getContext() { return { createRadialGradient() { return { addColorStop() {} }; }, fillRect() {} }; },
  };
}
globalThis.document = { createElement: fakeElement };
globalThis.setTimeout = () => 0;
globalThis.clearTimeout = () => {};
globalThis.innerWidth = 390;
globalThis.innerHeight = 844;
const zone = { id: 'tier4', center: { x: 0, y: 20, z: 0 }, radius: 10.7 };
const eventListeners = new Map();
const game = {
  scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), time: 0, paused: false,
  world: { groundHeight: () => 20 }, events: {
    on(name, fn) {
      const listeners = eventListeners.get(name) || new Set(); listeners.add(fn); eventListeners.set(name, listeners);
      return () => listeners.delete(fn);
    },
    emit(name, data) { for (const fn of eventListeners.get(name) || []) fn(data); },
  },
};
initFx(game);
// 魔王傷害會先經過盾牌判定；此案例沒有盾牌，仍需提供所屬遊戲。
initEffects(game, {});
initHud(fakeElement());
initKillcam(game, fakeElement());
const round = (n) => Math.round(n * 10000) / 10000;
const report = { 驗證環境: '離線 Node／假 DOM／真正 Three.js，未驗證瀏覽器畫面', 時序: [], 邊界: [], 逃脫: [], 轉階: [], 死亡: [] };
let assertions = 0;
function check(condition, message) { assertions += 1; assert.ok(condition, message); }
function fixture(localZ = 4) {
  const root = new THREE.Group();
  root.position.set(0, 20, -1);
  const model = createBossModel();
  const body = new THREE.Group();
  body.add(model.root); root.add(body); game.scene.add(root);
  const m = {
    ...BOSS_DEF, object3D: root, position: root.position, model, body, zone,
    alive: true, maxHp: 260, def: BOSS_DEF, height: 4.5, size: 4.5,
  };
  const state = { m, time: 0, hits: [], attempted: [], rollElapsed: Infinity };
  game.player = {
    alive: true, hp: 100, zone, radius: 0.5, position: new THREE.Vector3(0, 20, -1 + localZ),
    takeDamage(amount) {
      state.attempted.push({ time: round(state.time), amount });
      if (state.rollElapsed < 0.4) return;
      state.hits.push({ time: round(state.time), amount });
      this.hp -= amount;
    },
  };
  game.time = 0;
  updateBoss(m, 0, game);
  return state;
}
function begin(f, attack) {
  f.m.boss.timer = 0;
  f.m.boss.nextAttack = ['slap', 'bombs', 'shockwave'].indexOf(attack);
  updateBoss(f.m, 0, game);
  check(f.m.boss.phase === 'windup', `${attack} 必須先進入預告`);
}
function tick(f, dt) {
  f.time += dt; game.time = f.time;
  f.m.model.mixer.update(dt);
  updateBoss(f.m, dt, game);
}
function until(f, predicate, dt = 0.01, limit = 10) {
  while (!predicate() && f.time < limit) tick(f, dt);
  check(predicate(), '狀態機應在期限內前進');
}
function finish(f) { clearBossAttack(f.m); f.m.model.dispose(); f.m.object3D.removeFromParent(); }
function radii(mesh) {
  const p = mesh.geometry.attributes.position;
  let min = Infinity, max = 0;
  for (let i = 0; i < p.count; i += 1) {
    const r = Math.hypot(p.getX(i), p.getY(i)); min = Math.min(min, r); max = Math.max(max, r);
  }
  return [min, max];
}

try {
  // 直接執行狀態機，覆蓋正常畫格與契約允許的最長 0.05 秒畫格。
  for (const dt of [1 / 60, 0.05]) for (const attack of ['slap', 'bombs', 'shockwave']) {
    const f = fixture(attack === 'shockwave' ? 2.8 : 4);
    begin(f, attack);
    until(f, () => f.m.boss.phase === 'active', dt);
    const release = f.time;
    check(release >= 0.8, '蓄力至少 0.8 秒');
    until(f, () => f.m.boss.phase === 'idle', dt);
    const end = f.time;
    until(f, () => f.m.boss.phase === 'windup', dt);
    const gap = f.time - end;
    check(gap >= 1.2 && Math.abs(gap - 1.8) <= dt + 1e-6, '每招後留 1.8 秒空檔');
    report.時序.push({ 畫格秒: round(dt), 招式: attack, 蓄力秒: round(release), 收招秒: round(end), 空檔秒: round(gap), 命中: f.hits });
    finish(f);
  }
  // 三顆彈分別站在對應落點，驗證完整預告至每顆爆炸的時間。
  const bombTimes = [];
  for (let index = 0; index < 3; index += 1) {
    const f = fixture(); begin(f, 'bombs');
    game.player.position.copy(f.m.boss.landings[index]); game.player.position.y = 20;
    until(f, () => f.m.boss.phase === 'idle');
    check(f.hits.length === 1, '每個分離落點只命中一顆彈');
    check(Math.abs(f.hits[0].time - (2.25 + index * 0.1)) < 0.021, '三顆彈落地時序一致');
    bombTimes.push(f.hits[0].time); finish(f);
  }
  report.三顆彈落地秒 = bombTimes;

  for (const [name, distance, angle, hit] of [
    ['拍擊半徑內', 6.99, 0, true], ['拍擊半徑外', 7.01, 0, false],
    ['拍擊角度內', 4, Math.PI / 3 - 0.001, true], ['拍擊角度外', 4, Math.PI / 3 + 0.001, false],
  ]) {
    const f = fixture(); begin(f, 'slap');
    game.player.position.set(Math.sin(angle) * distance, 20, -1 + Math.cos(angle) * distance);
    until(f, () => f.m.boss.phase === 'active');
    check(Boolean(f.hits.length) === hit, name); report.邊界.push({ 檢查: name, 受傷: Boolean(f.hits.length) }); finish(f);
  }
  for (const [distance, hit] of [[1.69, true], [1.71, false]]) {
    const f = fixture(); begin(f, 'bombs');
    const at = f.m.boss.landings[1]; game.player.position.set(at.x, 20, at.z + distance);
    check(f.m.boss.telegraphs[1].geometry.parameters.radius === 1.7, '紅圈半徑固定 1.7 公尺');
    until(f, () => f.m.boss.phase === 'idle');
    check(Boolean(f.hits.length) === hit, '熔渣彈命中與紅圈半徑一致');
    report.邊界.push({ 檢查: `熔渣彈 ${distance} 公尺`, 受傷: Boolean(f.hits.length) }); finish(f);
  }
  for (const [distance, hit] of [[2.37, false], [2.39, true], [3.21, true], [3.23, false]]) {
    const f = fixture(8); begin(f, 'shockwave'); const warning = radii(f.m.boss.telegraphs[0]);
    until(f, () => f.m.boss.phase === 'active'); const active = radii(f.m.boss.wave.mesh);
    check(Math.abs(warning[0] - active[0]) < 1e-6 && Math.abs(warning[1] - active[1]) < 1e-6, '震波初始警示／活動環完全同寬');
    const sphere = f.m.boss.wave.mesh.geometry.boundingSphere;
    game.player.position.set(0, 20, -1 + distance); tick(f, 0);
    check(Boolean(f.hits.length) === hit, '震波初始內外邊界一致');
    tick(f, 0.05); check(f.m.boss.wave.mesh.geometry.boundingSphere === sphere, '活動環重用同一個包圍球');
    report.邊界.push({ 檢查: `震波初環 ${distance} 公尺`, 當下受傷: hit, 初環內外徑: active.map(round) }); finish(f);
  }

  // 玩家先移動再更新戰鬥，順序與主迴圈一致；跑步含 0.1 秒加速，翻滾含 0.4 秒無敵。
  for (const dt of [1 / 60, 0.05]) for (const attack of ['slap', 'bombs', 'shockwave']) {
    const start = attack === 'slap' ? 7 / (1 + Math.sin(Math.PI / 3)) : attack === 'shockwave' ? 6 : 4;
    const f = fixture(start); begin(f, attack); let travel = 0;
    while (f.m.boss.phase !== 'idle' && f.time < 6) {
      if (attack === 'shockwave') {
        const rollStart = 1.6;
        const active = Math.max(0, Math.min(f.time + dt, rollStart + 0.55) - Math.max(f.time, rollStart));
        game.player.position.z -= active * 4 / 0.55; travel += active * 4 / 0.55;
        f.rollElapsed = f.time + dt >= rollStart ? f.time + dt - rollStart : Infinity;
      } else {
        // 解析積分避免不同畫格把起跑距離多算。
        const distanceAt = (t) => t < 0.1 ? 25 * t * t : 5 * t - 0.25;
        // 出圈就停下，確認不用一路跑到平台外才能閃過。
        const stopAt = attack === 'slap' ? 4 : 2;
        const delta = Math.max(0, Math.min(stopAt - travel, distanceAt(f.time + dt) - distanceAt(f.time)));
        game.player.position.z += delta; travel += delta;
      }
      check(Math.hypot(game.player.position.x, game.player.position.z) < zone.radius, '逃脫路線全程留在平台安全半徑內');
      tick(f, dt);
    }
    check(f.hits.length === 0, `${attack} 預告後確實跑得掉或滾得掉`);
    if (attack === 'shockwave') check(f.attempted.length === 1, '迎著震波翻滾確實通過傷害判定而由無敵避免受傷');
    report.逃脫.push({ 畫格秒: round(dt), 招式: attack, 方法: attack === 'shockwave' ? '1.60 秒迎向光環翻滾' : '預告起跑，含加速', 受傷次數: f.hits.length, 移動公尺: round(travel) });
    finish(f);
  }

  for (const attack of ['slap', 'bombs', 'shockwave']) for (const phase of ['windup', 'active']) {
    const f = fixture(10); begin(f, attack);
    if (phase === 'active') until(f, () => f.m.boss.phase === 'active');
    const oldMeshes = [...f.m.boss.telegraphs, ...f.m.boss.bombs.map((bomb) => bomb.mesh)];
    if (f.m.boss.wave) oldMeshes.push(f.m.boss.wave.mesh);
    let disposedAttacks = 0;
    for (const mesh of oldMeshes) mesh.geometry.addEventListener('dispose', () => { disposedAttacks += 1; });
    f.hits.length = 0; f.m.hp = 195;
    check(syncBossWeakness(f.m), '跨 195 血立即換殼');
    check(f.m.weak === 'slash' && f.m.boss.phase === 'transition', '弱點和轉階狀態同步');
    check(!f.m.boss.telegraphs.length && !f.m.boss.bombs.length && !f.m.boss.wave, '轉階立即清掉所有攻擊');
    check(oldMeshes.every((mesh) => !mesh.parent) && disposedAttacks === oldMeshes.length, '被取消攻擊的物件已離開場景並釋放幾何');
    const started = f.time;
    until(f, () => f.m.boss.phase === 'idle', 0.05);
    const duration = f.time - started;
    check(Math.abs(duration - 1) < 1e-6, '明顯轉階固定一秒');
    until(f, () => f.m.boss.phase === 'windup', 0.05);
    check(f.hits.length === 0 && f.time - started >= 2.8 - 1e-6, '轉階與後續 1.8 秒空檔不攻擊');
    report.轉階.push({ 中斷: `${attack}/${phase}`, 停攻秒: round(f.time - started), 吼叫秒: round(duration) }); finish(f);
  }
  {
    const f = fixture();
    for (const [hp, weak] of [[196, 'smash'], [195, 'slash'], [131, 'slash'], [130, 'shoot'], [66, 'shoot'], [65, 'magic']]) {
      f.m.hp = hp; syncBossWeakness(f.m); check(f.m.weak === weak, `${hp} 血的弱點正確`);
    }
    finish(f);
  }
  for (const dt of [1 / 60, 0.05]) {
    const f = fixture(); const m = f.m;
    m.alive = false; m.model.play('die', { restart: true }); clearBossAttack(m);
    playKill(m, { element: '火', name: '測試武器' }, true);
    // 此模型測試略過牆鐘計時器，從真正freeze結束後開始；完整凍結由victory模擬驗證。
    check(game.paused, '擊殺先進入hitstop，不能在定格內推進Boss舞台');
    game.paused = false;
    let done = false;
    while (!done && f.time < 10) {
      f.time += dt; m.model.mixer.update(dt); done = updateKill(m, dt);
      updateKillCamera(dt); // 與combat.update相同：屍體之後才推進完整魔王分鏡。
    }
    check(done && m.model.progress() === 1, '崩解播完後 killcam 能完成，不會卡住');
    const geometries = new Set(), materials = new Set(), textures = new Set();
    m.model.root.traverse((node) => {
      if (node.geometry) geometries.add(node.geometry);
      if (node.material) for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        materials.add(material); if (material.gradientMap) textures.add(material.gradientMap);
      }
    });
    const disposed = new Map();
    for (const resource of [...geometries, ...materials, ...textures]) {
      disposed.set(resource, 0); resource.addEventListener('dispose', () => disposed.set(resource, disposed.get(resource) + 1));
    }
    m.model.dispose(); m.object3D.removeFromParent(); m.model.dispose();
    check([...disposed.values()].every((n) => n === 1), '每個共享資源恰好釋放一次，重複 dispose 安全');
    check(m.model.root.children.length === 0 && m.model.materials.length === 0 && !m.object3D.parent, '碎塊與材質列表清空，根節點已離開場景');
    report.死亡.push({ 畫格秒: round(dt), 完成遊戲秒: round(f.time), 加原有定格秒: round(f.time + 0.75), 釋放幾何: geometries.size, 釋放材質: materials.size, 釋放貼圖: textures.size, 剩餘碎塊: m.model.root.children.length });
  }
  // 從本機既有主角模型讀動畫長度，避免憑空假設每秒能打幾下。
  const glb = await readFile(new URL('../../assets/models/hero/Apprentice.glb', import.meta.url));
  const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
  const scales = { smash: 2.5, slash: 1.5, shoot: 2.2, magic: 1.3 };
  const cycles = {};
  for (const style of Object.keys(scales)) {
    const clip = json.animations.find((entry) => entry.name === `attack_${style}`);
    cycles[style] = Math.max(...clip.samplers.map((s) => json.accessors[s.input].max[0])) / scales[style];
  }
  const full = 6 * cycles.smash + 5 * cycles.slash + 6 * cycles.shoot + 5 * cycles.magic;
  const ideal = full - cycles.magic * 0.7 + 21 * 0.07;
  report.擊殺估算 = { 血量: BOSS_DEF.hp, 每下弱點傷害: 12, 所需命中: 22, 各階命中: [6, 5, 6, 5], 各式週期秒: Object.fromEntries(Object.entries(cycles).map(([s, v]) => [s, round(v)])), 理想連打秒: round(ideal), 轉階停止出手一秒三次: round(ideal + 3), 備註: '未包含走位、換武器、遠程飛行及鍛造等待；轉階本身仍可被玩家打。低於30秒，血量未修改。' };
  check(BOSS_DEF.hp === 260, '保持血量 260 不變');
  report.通過斷言 = assertions;
  console.log(JSON.stringify(report, null, 2));
} finally {
  globalThis.document = native.document;
  globalThis.setTimeout = native.setTimeout;
  globalThis.clearTimeout = native.clearTimeout;
}
