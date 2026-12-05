// node public/src/combat/projectile-spectacle-check.mjs
// 真 Three.js 與正式投射物模組；不替代瀏覽器著色器／構圖檢查。
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createProjectileSpectacle, projectileVisualKind, PROJECTILE_SPECTACLE_LIMITS } from './projectile-spectacle.js';

const motion = { matches: false };
globalThis.matchMedia = () => motion;
const canvasContext = { translate() {}, beginPath() {}, lineTo() {}, moveTo() {}, closePath() {}, fill() {}, stroke() {}, fillRect() {}, createRadialGradient: () => ({ addColorStop() {} }) };
globalThis.document = { createElement: () => ({ getContext: () => canvasContext }) };
const origin = new THREE.Vector3(), forward = new THREE.Vector3(0, 0, 1);
const scene = new THREE.Scene(), manager = createProjectileSpectacle({ scene });
const heads = manager.root.children.filter((node) => node.name === 'c-projectile-head');
const echoes = manager.root.children.filter((node) => node.name === 'c-flight-afterimage');
const muzzles = manager.root.children.filter((node) => node.name === 'c-flight-launch-flash');
const geometries = new Set(), materials = new Set(), arrays = new Set();
let nodeCount = 0;
manager.root.traverse((node) => {
  nodeCount++;
  if (node.geometry) { geometries.add(node.geometry); arrays.add(node.geometry.attributes.position.array); }
  if (node.material) materials.add(node.material);
});
assert.equal(heads.length, PROJECTILE_SPECTACLE_LIMITS.heads);
assert.equal(echoes.length, PROJECTILE_SPECTACLE_LIMITS.echoes);
assert.equal(geometries.size, 7);
assert.equal(projectileVisualKind({ attackStyle: 'shoot' }), 'throw');
assert.equal(projectileVisualKind({ attackStyle: 'shoot', hold: 'bow' }), 'bow');
assert.equal(projectileVisualKind({ attackStyle: 'shoot', hold: 'gun' }), 'gun');
assert.equal(projectileVisualKind({ attackStyle: 'shoot', hold: 'gun', attackAnim: 'attack_bow' }), 'gun');
assert.equal(projectileVisualKind({ attackStyle: 'shoot', attackAnim: 'attack_bow' }), 'bow');
assert.equal(projectileVisualKind({ attackStyle: 'shoot', attackAnim: 'attack_slash' }), 'throw', '非弓箭動作不能誤判發射器');
assert.equal(projectileVisualKind({ attackStyle: 'shoot', attackAnim: 'custom' }), 'throw');
assert.equal(projectileVisualKind({ attackStyle: 'magic' }), 'magic');
assert.equal(projectileVisualKind({ attackStyle: 'shoot', effect: 'explode' }), 'lob');

let handle = manager.begin({ attackStyle: 'shoot' }, origin, forward, 0x78caff, 0xffffff);
let head = heads[handle % heads.length];
manager.update(0.1);
assert.ok(head.getObjectByName('c-wind-four-blade').visible);
assert.ok(head.getObjectByName('c-wind-inner-ring').rotation.z < 0);
assert.ok(head.getObjectByName('c-wind-outer-ring').rotation.z > 0, '雙圈必須反向旋轉');
assert.ok(head.scale.x > 1, '風壓需有一眼可讀的大輪廓');
const blade = head.getObjectByName('c-wind-four-blade');
assert.equal(blade.geometry.attributes.position.count, 4 * 17 * 2, '四刃各有完整連續曲線帶');
const next = new THREE.Vector3(1, 2, 3), diagonal = new THREE.Vector3(1, 0.4, 2).normalize();
manager.move(handle, next, diagonal); manager.update(0.06);
assert.ok(head.position.equals(next));
assert.ok(new THREE.Vector3(0, 0, 1).applyQuaternion(head.quaternion).distanceTo(diagonal) < 1e-7, '輪廓必須跟真實飛行方向');
assert.ok(muzzles[handle % heads.length].position.equals(origin), '發射瞬態留在發射位置');
assert.ok(echoes.some((node) => node.visible && node.position.distanceTo(next) < 0.1), '殘像必須記錄飛行路徑');
manager.end(handle); manager.update(0.05);
assert.ok(head.visible, '命中後保留短消散');
manager.update(0.25);
assert.equal(head.visible, false); assert.ok(echoes.every((node) => !node.visible));

handle = manager.begin({ attackStyle: 'magic' }, origin, forward, 0xb879ff);
head = heads[handle % heads.length]; manager.update(0.1);
assert.ok(head.getObjectByName('c-comet-core').visible);
assert.ok(head.getObjectByName('c-comet-helix-a').visible && head.getObjectByName('c-comet-helix-b').visible);
assert.ok(head.getObjectByName('c-wind-outer-ring').position.z < -1, '符文環沿彗尾分層');
manager.end(handle); manager.update(0.3);
const bow = manager.begin({ attackStyle: 'shoot', hold: 'bow' }, origin, forward, 0xffdd88);
const gun = manager.begin({ attackStyle: 'shoot', hold: 'gun' }, origin, forward, 0xffdd88);
manager.update(0.1);
assert.ok(heads[bow % heads.length].getObjectByName('c-flight-speed-tip').scale.z > heads[gun % heads.length].getObjectByName('c-flight-speed-tip').scale.z);
assert.equal(muzzles[gun % heads.length].visible, false, '槍口瞬態應很短');

const stale = manager.begin({ attackStyle: 'shoot' }, origin, forward, 0xffffff);
for (let i = 0; i < heads.length; i++) handle = manager.begin({ attackStyle: 'shoot' }, next, diagonal, 0xffffff);
manager.move(stale, new THREE.Vector3(999, 999, 999), forward); manager.end(stale);
assert.ok(heads[stale % heads.length].position.equals(next), '舊 handle 不可覆寫新飛行物');
for (let i = 0; i < 2000; i++) {
  handle = manager.begin({ attackStyle: i % 2 ? 'shoot' : 'magic' }, next, diagonal, 0x55aaff);
  manager.update(0.06); manager.end(handle); manager.update(0.02);
}
let afterNodes = 0;
manager.root.traverse((node) => {
  afterNodes++;
  if (node.geometry) {
    assert.ok(geometries.has(node.geometry)); assert.ok(arrays.has(node.geometry.attributes.position.array));
    assert.ok(node.geometry.attributes.position.array.every(Number.isFinite));
  }
  if (node.material) assert.ok(materials.has(node.material));
});
assert.equal(afterNodes, nodeCount, '大量發射不能新增特效節點、幾何、材質或陣列');

motion.matches = true;
handle = manager.begin({ attackStyle: 'shoot' }, origin, forward, 0xffffff); manager.update(0.1);
head = heads[handle % heads.length]; const angle = head.getObjectByName('c-wind-four-blade').rotation.z;
manager.update(0.1);
assert.equal(head.getObjectByName('c-wind-four-blade').rotation.z, angle);
assert.ok(head.scale.x < 0.6);
assert.equal(head.getObjectByName('c-wind-outer-ring').visible, false);
assert.equal(head.getObjectByName('c-flight-wind-cuts').visible, false);
assert.ok(echoes.every((node) => !node.visible));
assert.ok(muzzles.every((node) => !node.visible));
motion.matches = false;

// 正式 fire/updateProjectiles 仍使用原本速度、拋物線、命中與跨層清理。
const fx = await import('./fx.js');
const projectiles = await import('./projectiles.js');
const zone = {}, hits = [], lands = [];
const game = { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
  world: { groundHeight: () => 0 }, player: { alive: true, position: origin.clone(), zone }, monsters: [],
  events: { on() {} }, renderer: { getPixelRatio: () => 1 } };
fx.initFx(game); projectiles.initProjectiles(game, (...args) => hits.push(args), (...args) => lands.push(args));
const active = () => game.scene.children.filter((node) => node.name === 'c-projectile' && node.visible);
const visualRoot = game.scene.getObjectByName('c-projectile-spectacle');
const clear = () => { for (let i = 0; i < 50; i++) projectiles.updateProjectiles(0.05); };
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
projectiles.fire({ id: 'test', attackStyle: 'shoot', element: '鋼' }, origin, forward);
projectiles.updateProjectiles(0.1);
close(active()[0].position.z, 2.7);
assert.ok(active()[0].children[0].visible, '原武器 sprite 保持可見');
const visibleHead = visualRoot.children.find((node) => node.name === 'c-projectile-head' && node.visible);
assert.ok(visibleHead.position.equals(active()[0].position));
assert.ok(new THREE.Box3().setFromObject(visibleHead, true).min.y >= 0, '平射風壓不可有一半輪廓埋進地面');
clear();
projectiles.fire({ id: 'custom-throw', attackStyle: 'shoot', attackAnim: 'custom' }, origin, forward);
projectiles.updateProjectiles(0.05);
assert.ok(active()[0].children[0].material.rotation < 0, '未知 attackAnim 的原武器仍是旋轉投擲物');
clear();
projectiles.fire({ id: 'bow', attackStyle: 'shoot', attackAnim: 'attack_bow' }, origin, forward);
projectiles.updateProjectiles(0.05);
assert.equal(active()[0].children[0].material.rotation, 0, '明確弓箭動畫使用不旋轉箭矢');
clear();
projectiles.fire({ id: 'test', attackStyle: 'magic', element: '光' }, origin, forward);
projectiles.updateProjectiles(0.1); close(active()[0].position.z, 2); clear();
projectiles.fire({ id: 'lob', attackStyle: 'shoot', effect: 'explode' }, origin, forward);
projectiles.updateProjectiles(0.1);
const time = 5.3 / 11, vy = (-1.25 + 0.5 * 18 * time * time) / time;
close(active()[0].position.z, 1.8); close(active()[0].position.y, 1.25 + (vy - 1.8) * 0.1);
clear(); assert.equal(lands.length, 1); assert.equal(hits.length, 0);
game.monsters.push({ alive: true, zone, position: new THREE.Vector3(0, 0, 3), height: 2, size: 1.5, radius: 0.8 });
projectiles.fire({ id: 'hit', attackStyle: 'shoot', effect: 'explode' }, origin, forward);
clear(); assert.equal(hits.length, 1); assert.equal(lands.length, 1, '直接命中不得再落地重複觸發');
game.monsters.length = 0;
projectiles.fire({ id: 'cross-zone', attackStyle: 'shoot' }, origin, forward);
game.player.zone = {}; projectiles.updateProjectiles(0.05);
assert.equal(active().length, 0); assert.equal(hits.length, 1);
game.player.zone = zone;
for (let i = 0; i < 20; i++) projectiles.fire({ id: `overflow-${i}`, attackStyle: 'shoot' }, origin, forward);
assert.equal(active().length, 20, '視覺池滿不能丟棄真正飛行物');
assert.equal(visualRoot.children.filter((node) => node.name === 'c-projectile-head').length, 16);
clear(); assert.equal(active().length, 0);
assert.ok(visualRoot.children.every((node) => !node.visible), '飛行物移除後大輪廓、發射瞬態與殘像皆清掉');
console.log(JSON.stringify({ pass: true, limits: PROJECTILE_SPECTACLE_LIMITS, nodes: nodeCount, geometries: geometries.size,
  checks: ['四刃風壓', '反向雙圈', '沿飛行方向', '路徑殘像', '彗星雙螺旋', '弓槍分流', '2000次池重用', '舊handle', '減少動態效果', '原速度/拋物線/命中/跨層', '超額不漏傷害', '消散清理'] }, null, 2));
