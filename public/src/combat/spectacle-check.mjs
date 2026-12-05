// node public/src/combat/spectacle-check.mjs；真 Three.js 資料驗證，著色器與構圖另以瀏覽器確認。
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { initFx, updateFx, skillFx, shake, beginProjectileTrail, moveProjectileTrail, FX_LIMITS } from './fx.js';

const motion = { matches: false };
globalThis.matchMedia = () => motion;
const callbacks = new Map();
const game = {
  scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), paused: false,
  player: { hp: 100, alive: true, position: new THREE.Vector3() },
  world: { groundHeight: () => 0 }, events: { on: (name, fn) => callbacks.set(name, fn) },
};
game.camera.position.set(4, 5, -7);
initFx(game);
const root = game.scene.getObjectByName('c-spectacle');
const accents = root.children.filter((node) => node.name === 'c-element-accent');
const bolts = root.children.filter((node) => node.name === 'c-projectile-ribbon');
const blades = game.scene.children.filter((node) => node.name === 'c-melee-ribbon');
const geometry = new Set(), arrays = new Set();
game.scene.traverse((node) => {
  if (node.geometry) { geometry.add(node.geometry); arrays.add(node.geometry.attributes.position.array); }
});
const nodeCount = (() => { let count = 0; game.scene.traverse(() => count++); return count; })();
assert.equal(accents.length, FX_LIMITS.accents);
assert.equal(bolts.length, FX_LIMITS.projectileTrails);
assert.equal(blades.length, FX_LIMITS.trails);
const origin = new THREE.Vector3(), facing = new THREE.Vector3(0, 0, 1);
const attack = (style, element = '火') => callbacks.get('player:attack')({ weapon: { id: 'test', element, attackStyle: style }, origin, facing });

attack('slash'); updateFx(0.06);
const blade = blades.find((node) => node.visible);
assert.equal(blade.geometry.attributes.position.count, 50);
let positions = Array.from(blade.geometry.attributes.position.array);
assert.ok(Math.max(...positions.filter((_, i) => i % 3 === 2)) - Math.min(...positions.filter((_, i) => i % 3 === 2)) > 0.4, '刀光必須真有曲率，不是一片直線');
updateFx(0.06);
assert.notDeepEqual(Array.from(blade.geometry.attributes.position.array), positions, '刀光應沿曲線連續移動');
attack('smash'); updateFx(0.1);
const meleeRoot = root.getObjectByName('c-melee-spectacle');
assert.ok(meleeRoot.children.some((node) => node.visible && node.userData.kind === 'smash'));
assert.ok(meleeRoot.getObjectsByProperty('name', 'c-smash-crown').some((node) => node.visible), '一般錘擊使用低矮衝擊冠，保留目標視野');
const smash = blades.find((node) => node !== blade && node.visible);
const y = Array.from(smash.geometry.attributes.position.array).filter((_, i) => i % 3 === 1);
assert.ok(Math.max(...y) - Math.min(...y) > 0.5, '錘擊應有縱向弧線');
attack('magic', '雷'); updateFx(0.05);
assert.ok(accents.some((node) => node.visible && node.userData.kind === 'cast'));

skillFx(origin, '光', { kind: 'finish' });
const finale = accents.find((node) => node.visible && node.userData.kind === 'finish');
updateFx(0.05); const chargeHeight = finale.children[0].scale.y;
updateFx(0.2); const burstHeight = finale.children[0].scale.y;
assert.ok(burstHeight > chargeHeight * 2, '終結應先收束再爆發');
const peakOpacity = finale.children[0].material.uniforms.opacity.value;
updateFx(0.3);
assert.ok(finale.children[0].material.uniforms.opacity.value < peakOpacity, '爆發後必須淡出');

let handle = beginProjectileTrail(origin, '水', true);
for (let i = 0; i < 12; i++) { moveProjectileTrail(handle, new THREE.Vector3(i * 0.2, 1 + i * 0.03, i * 0.4)); updateFx(0.016); }
const bolt = bolts[handle % FX_LIMITS.projectileTrails];
assert.ok(bolt.visible);
positions = Array.from(bolt.geometry.attributes.position.array);
assert.ok(Math.max(...positions) > 3, '投射物光帶應保留已飛過的路徑');
moveProjectileTrail(handle, new THREE.Vector3(2.4, 1.36, 4.8), true); updateFx(0.25);
assert.equal(bolt.visible, false, '命中或消失後光帶必須自行清掉');

const stale = beginProjectileTrail(origin, '火');
for (let i = 0; i < FX_LIMITS.projectileTrails; i++) handle = beginProjectileTrail(origin, '雷');
moveProjectileTrail(stale, new THREE.Vector3(999, 999, 999)); updateFx(0.01);
assert.ok(bolts.every((node) => node.geometry.attributes.position.array.every((v) => Math.abs(v) < 100)), '舊飛行物不能覆寫被重用的光帶');

for (let i = 0; i < 1000; i++) {
  skillFx(origin, i % 2 ? '火' : '暗', { kind: i % 2 ? 'burst' : 'vortex' });
  attack(i % 2 ? 'slash' : 'smash');
  const h = beginProjectileTrail(origin, '水', true);
  moveProjectileTrail(h, facing, true); updateFx(0.016);
}
let afterCount = 0;
game.scene.traverse((node) => {
  afterCount++;
  if (node.geometry) {
    assert.ok(geometry.has(node.geometry), '戰鬥中不可配置新 geometry');
    assert.ok(arrays.has(node.geometry.attributes.position.array), '頂點陣列必須重用');
    assert.ok(node.geometry.attributes.position.array.every(Number.isFinite));
  }
});
assert.equal(afterCount, nodeCount);
assert.ok(accents.filter((node) => node.visible).length <= FX_LIMITS.accents);
updateFx(2);
assert.ok(accents.every((node) => !node.visible));
assert.ok(blades.every((node) => !node.visible));

game.camera.position.set(0, 0, 0); shake(10, new THREE.Vector3(1, 0, 0)); updateFx(0.01);
assert.ok(game.camera.position.x > Math.abs(game.camera.position.y), '震動應保有命中方向');
assert.ok(game.camera.position.length() < 0.28, '連續強命中仍有震幅上限');
for (let i = 0; i < 60; i++) { game.camera.position.set(0, 0, 0); updateFx(1 / 60); }
assert.equal(game.camera.position.length(), 0, '鏡頭震動應衰減完畢');

motion.matches = true;
skillFx(origin, '火', { kind: 'finish' }); attack('slash');
handle = beginProjectileTrail(origin, '雷'); moveProjectileTrail(handle, facing);
shake(10, facing); game.camera.position.set(0, 0, 0); updateFx(0.04);
assert.equal(game.camera.position.length(), 0, '減少動態效果必須禁止震動');
assert.ok(accents.filter((node) => node.visible).every((node) => !node.children[0].visible && !node.children[1].visible && !node.children[2].visible));
assert.ok(bolts.every((node) => !node.visible), '減少動態效果停用長飛行光帶');
assert.equal(game.player.hp, 100); assert.equal(game.player.alive, true); assert.equal(game.paused, false);
console.log(JSON.stringify({ pass: true, limits: FX_LIMITS, fixedSceneNodes: nodeCount, fixedGeometries: geometry.size,
  checks: ['曲線刀光', '縱向錘擊', '魔法螺旋', '終結三階段', '飛行歷史光帶', '舊 handle 防覆寫', '千次池重用', '方向震動與衰減', '減少動態效果', '不改血量與停頓'] }, null, 2));
