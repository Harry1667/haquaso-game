// 本機檢查：node public/src/combat/fx-update-check.mjs
// 使用真實 Three.js 檢查粒子資料及上傳標記；不建立 WebGL，結果不是 FPS 或 GPU 量測。
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { initFx, updateFx, burst, elementBurst, ring, shake, FX_LIMITS } from './fx.js';

const callbacks = new Map();
const game = {
  scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
  renderer: { getPixelRatio: () => 1 }, world: { groundHeight: () => 0 },
  events: { on(name, fn) { callbacks.set(name, fn); } },
};
initFx(game);
const particles = game.scene.children.find((object) => object.isPoints);
const attrs = particles.geometry.attributes;
const names = ['position', 'color', 'shape', 'size', 'angle', 'fade'];
const versions = () => Object.fromEntries(names.map((name) => [name, attrs[name].version]));
const arrays = Object.fromEntries(names.map((name) => [name, attrs[name].array]));
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} 應接近 ${expected}`);
function expectChanges(before, changed, message) {
  for (const name of names) {
    assert.equal(attrs[name].version - before[name], changed.includes(name) ? 1 : 0, `${message}：${name}`);
  }
}
function idle(frames) {
  const before = versions();
  for (let i = 0; i < frames; i += 1) updateFx(1 / 60);
  assert.deepEqual(versions(), before, '閒置時六個粒子屬性均不應重傳');
}
const nativeRandom = Math.random;
Math.random = () => 0.5;
try {
  idle(180);
  burst(new THREE.Vector3(), 0xffffff, { count: 0 });
  let before = versions();
  updateFx(0.1);
  expectChanges(before, [], '空的發射不標記更新');

  // 火焰不旋轉；首次發射完整上傳，之後只有位置、顏色和透明度改變。
  const at = new THREE.Vector3(2, 3, 4);
  elementBurst(at, '火', { count: 1, lifeTime: 1 });
  before = versions();
  updateFx(0.1);
  expectChanges(before, names, '首次發射');
  assert.equal(attrs.shape.getX(0), 1);
  near(attrs.size.getX(0), 0.38);
  assert.equal(attrs.angle.getX(0), 0);
  near(attrs.fade.getX(0), 0.9);
  near(attrs.position.getY(0), 3.157);
  const firstColor = attrs.color.getX(0);
  before = versions();
  updateFx(0.1);
  expectChanges(before, ['position', 'color', 'fade'], '火焰移動');
  near(attrs.fade.getX(0), 0.8);
  assert.ok(attrs.color.getX(0) < firstColor, '原有顏色衰減仍須更新');
  before = versions();
  updateFx(2);
  expectChanges(before, ['position', 'color', 'fade'], '最後一顆到期');
  assert.equal(attrs.position.getY(0), -1000);
  assert.equal(attrs.fade.getX(0), 0);
  assert.deepEqual(Array.from(attrs.color.array.slice(0, 3)), [0, 0, 0]);
  idle(120);

  // 雷電的角度每秒增加 12 弧度，不能因精簡靜態屬性而停止旋轉。
  elementBurst(at, '雷', { count: 1, lifeTime: 1 });
  before = versions();
  updateFx(0.1);
  expectChanges(before, names, '旋轉粒子首次發射');
  near(attrs.angle.getX(1), Math.PI + 1.2);
  before = versions();
  updateFx(0.1);
  expectChanges(before, ['position', 'color', 'angle', 'fade'], '雷電旋轉');
  near(attrs.angle.getX(1), Math.PI + 2.4);

  // 跨越池尾並覆寫仍活躍的粒子，必須更新所有形狀、大小與初始角度。
  elementBurst(at, '水', { count: FX_LIMITS.particles, lifeTime: 1 });
  before = versions();
  updateFx(0);
  expectChanges(before, names, '整池覆寫水粒子');
  assert.ok(attrs.shape.array.every((value) => value === 2));
  assert.ok(attrs.fade.array.every((value) => value === 1));
  near(attrs.angle.getX(1), Math.PI);
  for (let i = 0; i < FX_LIMITS.particles; i += 1) {
    assert.equal(attrs.position.getX(i), at.x);
    assert.equal(attrs.position.getY(i), at.y);
    assert.equal(attrs.position.getZ(i), at.z);
  }
  elementBurst(at, '火', { count: FX_LIMITS.particles + 5, lifeTime: 1 });
  before = versions();
  updateFx(0.1);
  expectChanges(before, names, '超額發射仍完整覆寫固定池');
  assert.equal(attrs.position.count, FX_LIMITS.particles);
  assert.ok(attrs.shape.array.every((value) => value === 1));
  assert.ok(attrs.angle.array.every((value) => value === 0));
  for (const name of names) assert.equal(attrs[name].array, arrays[name], '重用原本的粒子陣列');
  updateFx(2);
  idle(60);

  // 在首次更新就到期的短粒子也要把出生位置清掉，不能殘留可見資料。
  elementBurst(at, '冰', { count: 1, lifeTime: 0.001 });
  before = versions();
  updateFx(0.05);
  expectChanges(before, names, '首次更新即到期');
  assert.ok(attrs.fade.array.every((value) => value === 0));
  assert.ok(attrs.color.array.every((value) => value === 0));
  idle(60);

  // 沒有粒子時，光圈和鏡頭震動仍繼續更新。
  const groundRing = game.scene.children[1];
  const cameraBefore = game.camera.position.clone();
  ring(at, 0xff0000, { from: 0.3, to: 2, lifeTime: 0.5 });
  shake(0.5);
  Math.random = () => 0.75;
  before = versions();
  updateFx(0.1);
  expectChanges(before, [], '光圈與鏡頭不觸發粒子上傳');
  assert.ok(groundRing.scale.x > 0.3 && groundRing.material.opacity < 0.9);
  assert.equal(game.camera.position.equals(cameraBefore), false);
  updateFx(1);
  assert.equal(groundRing.visible, false);

  // 揮擊會在 updateFx 內生成粒子，當格仍須完整傳送新資料。
  callbacks.get('player:attack')({
    weapon: { id: 'sword', element: '水', attackStyle: 'slash' },
    origin: at, facing: new THREE.Vector3(0, 0, 1),
  });
  const trail = game.scene.children[1 + FX_LIMITS.rings];
  before = versions();
  updateFx(0.01);
  expectChanges(before, names, '揮擊當格生成粒子');
  assert.equal(trail.visible, true);
  assert.equal(attrs.fade.array.filter((value) => value > 0).length, 2);
  updateFx(0.25);
  assert.equal(trail.visible, false);
  updateFx(2);
  idle(180);
  assert.equal(game.scene.children.length, 1 + FX_LIMITS.rings + FX_LIMITS.trails);

  console.log(JSON.stringify({
    通過: true,
    量測方式: 'Three.js BufferAttribute.version 增量，非實際 GPU 或 FPS 量測',
    空閒180格上傳標記: { 修改前: 1080, 修改後: 0 },
    每格火焰移動上傳項目: { 修改前: 6, 修改後: 3 },
    每格雷電移動上傳項目: { 修改前: 6, 修改後: 4 },
    驗證: ['生成', '移動', '旋轉', '池覆寫', '到期清理', '揮擊當格生成', '光圈與震動持續更新'],
  }, null, 2));
} finally {
  Math.random = nativeRandom;
}
