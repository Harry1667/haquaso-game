// node public/src/combat/melee-spectacle-check.mjs；真Three.js幾何／池生命週期，畫面另以WebGL確認。
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createMeleeSpectacle, MELEE_SPECTACLE_LIMIT } from './melee-spectacle.js';
import { elementProfile } from './fx.js';

const parent = new THREE.Group();
let reduced = false, voidGround = false;
const floor = (x, z) => voidGround ? -Infinity : x * 0.08 + z * 0.025;
const melee = createMeleeSpectacle({ parent, groundHeight: floor, elementProfile, reducedMotion: () => reduced });
const root = parent.getObjectByName('c-melee-spectacle');
assert.equal(root.children.length, MELEE_SPECTACLE_LIMIT);
const geometry = new Set(), arrays = new Set(), nodes = new Set();
root.traverse((node) => {
  nodes.add(node);
  if (node.geometry) { geometry.add(node.geometry); arrays.add(node.geometry.attributes.position.array); }
});
let cursor = 0;
const origin = new THREE.Vector3(), facing = new THREE.Vector3(0, 0, 1);
function attack(style, element = '火', reach = 0) {
  melee.attack({ id: 'melee-test', attackStyle: style, element, reach }, origin, facing);
  const slot = root.children[cursor++ % MELEE_SPECTACLE_LIMIT];
  return slot;
}
const parts = (slot, name) => slot.children.filter((node) => node.name === name);
const points = (mesh) => Array.from(mesh.geometry.attributes.position.array);

let slot = attack('slash');
const main = parts(slot, 'c-blade-crescent')[0];
const echoes = parts(slot, 'c-blade-afterimage');
melee.update(0.035);
assert.equal(main.visible, true); assert.ok(echoes.every((mesh) => !mesh.visible), '斬擊先出主刃，殘影不能同格一起亮');
let p = main.geometry.attributes.position;
const center = Math.floor(p.count / 4) * 2;
assert.ok(Math.hypot(p.getX(center) - p.getX(center + 1), p.getZ(center) - p.getZ(center + 1)) > 0.45, '主刀光須有可讀的寬刃輪廓');
assert.ok([...Array(p.count).keys()].every((i) => Math.hypot(p.getX(i), p.getZ(i)) > 1.4), '寬刀光中央留空，不鋪滿玩家與目標中心');
melee.update(0.08);
assert.ok(echoes.every((mesh) => mesh.visible), '後續兩道殘影各自延遲出現');
assert.notDeepEqual(points(main), points(echoes[0]), '殘影應是較早的刀路，不是同一片重複加亮');
assert.notDeepEqual(points(echoes[0]), points(echoes[1]));
const bankAngle = (mesh) => {
  const p = mesh.geometry.attributes.position, i = Math.floor(p.count / 4) * 2;
  return Math.atan2(Math.abs(p.getY(i + 1) - p.getY(i)), Math.hypot(p.getX(i + 1) - p.getX(i), p.getZ(i + 1) - p.getZ(i))) * 180 / Math.PI;
};
assert.ok(bankAngle(main) >= 20 && bankAngle(main) <= 30, '主刀面傾斜20–30度，背後視角不只剩水平細線');
assert.ok(Math.abs(bankAngle(echoes[0]) - bankAngle(echoes[1])) > 5, '殘影用不同刃面角度，避免疊成同平面三條線');
const scar = parts(slot, 'c-ground-brush')[0];
assert.equal(scar.visible, true);
const scarP = scar.geometry.attributes.position;
for (let i = 0; i < scarP.count; i++) assert.ok(Math.abs(scarP.getY(i) - floor(scarP.getX(i), scarP.getZ(i)) - 0.035) < 1e-5, '地面切痕沿平台坡度貼地');
assert.equal(scar.material.blending, THREE.NormalBlending, '筆觸地痕保留暗邊，不只加亮');
melee.update(2); assert.ok(root.children.every((node) => !node.visible));

const silhouettes = new Set(), colors = new Set();
for (const element of ['火', '水', '雷', '冰', '鋼', '暗']) {
  slot = attack('slash', element); melee.update(0.115);
  const blade = parts(slot, 'c-blade-crescent')[0];
  silhouettes.add(JSON.stringify(points(blade)));
  colors.add(blade.material.uniforms.tint.value.getHex());
  melee.update(2);
}
assert.ok(silhouettes.size >= 4, '火／水／雷／冰等元素不只換色，刃緣輪廓也需有差異');
assert.equal(colors.size, 6);

slot = attack('smash', '土'); melee.update(0.025);
const charge = parts(slot, 'c-smash-charge')[0], crown = parts(slot, 'c-smash-crown')[0];
const cracks = parts(slot, 'c-ground-fractures')[0], rocks = parts(slot, 'c-smash-silhouettes')[0];
assert.equal(slot.userData.phase, 'gather'); assert.equal(charge.visible, true);
assert.equal(crown.visible, false); assert.equal(cracks.visible, false);
melee.update(0.10);
assert.equal(slot.userData.phase, 'impact'); assert.equal(charge.visible, false);
assert.equal(crown.visible, true); assert.equal(cracks.visible, true); assert.equal(rocks.visible, true);
const heights = points(crown).filter((_, i) => i % 3 === 1);
assert.ok(Math.max(...heights) > 0.4 && Math.max(...heights) < 1.5, '衝擊冠有尖峰輪廓且維持低矮，留出怪物軀幹視野');
assert.ok(Math.max(...points(cracks).filter((_, i) => i % 3 === 0)) > 1.4);
assert.ok(Math.min(...points(cracks).filter((_, i) => i % 3 === 0)) < -1.4, '裂線向各方向展開');
assert.ok(rocks.isInstancedMesh && rocks.count > 0, '碎石剪影批次繪製');
assert.ok(rocks.instanceMatrix.array.every(Number.isFinite));
const peak = crown.material.uniforms.opacity.value;
melee.update(0.3); assert.ok(crown.material.uniforms.opacity.value < peak, '衝擊後輪廓與碎石自然退場');
melee.update(2);

reduced = true;
slot = attack('slash', '雷'); melee.update(0.12);
assert.ok(parts(slot, 'c-blade-afterimage').every((mesh) => !mesh.visible), '減少動態效果不留錯時殘影');
assert.ok(parts(slot, 'c-blade-crescent')[0].material.uniforms.opacity.value <= 0.30);
slot = attack('smash', '火'); melee.update(0.12);
assert.equal(parts(slot, 'c-smash-crown')[0].visible, false);
assert.equal(parts(slot, 'c-smash-silhouettes')[0].visible, false);
assert.equal(parts(slot, 'c-smash-wave')[0].visible, true, '縮減動態後仍保留低調的接觸位置');
melee.update(2); reduced = false;

voidGround = true;
slot = attack('smash'); melee.update(0.15);
assert.ok(slot.children.every((node) => !node.visible), '懸崖外不可在空中憑空畫地裂或碎石');
melee.update(2); voidGround = false;

for (let i = 0; i < 1000; i++) {
  attack(i % 2 ? 'slash' : 'smash', ['火', '水', '雷', '冰'][i % 4]); melee.update(0.016);
}
assert.ok(root.children.filter((node) => node.visible).length <= MELEE_SPECTACLE_LIMIT);
let count = 0;
root.traverse((node) => {
  count++; assert.ok(nodes.has(node), '連擊不可新增場景節點');
  if (node.geometry) {
    assert.ok(geometry.has(node.geometry), '連擊不可新增幾何');
    assert.ok(arrays.has(node.geometry.attributes.position.array), '每個畫格重用固定頂點陣列');
    assert.ok(node.geometry.attributes.position.array.every(Number.isFinite));
  }
});
assert.equal(count, nodes.size);
melee.update(2); assert.ok(root.children.every((node) => !node.visible));
const versions = new Map();
root.traverse((node) => { if (node.geometry) versions.set(node.geometry, node.geometry.attributes.position.version); });
for (let i = 0; i < 120; i++) melee.update(1 / 60);
for (const [geometry, version] of versions) assert.equal(geometry.attributes.position.version, version, '閒置不重傳幾何資料');
melee.attack({ id: 'broken', attackStyle: 'slash' }, { x: NaN, y: 0, z: 0 }, facing); melee.update(0.1);
assert.ok(root.children.every((node) => !node.visible), '無效攻擊座標不污染池');
console.log(JSON.stringify({ pass: true, fixedSlots: MELEE_SPECTACLE_LIMIT, fixedNodes: nodes.size, fixedGeometries: geometry.size,
  checks: ['寬幅中空刀刃與傾斜刃面', '兩道錯時異角殘影', '貼地筆觸切痕', '元素輪廓差異', '收束後衝擊冠', '放射地裂與批次碎石', '減少動態效果', '懸崖不畫地裂', '千次固定池', '閒置零上傳'] }, null, 2));
