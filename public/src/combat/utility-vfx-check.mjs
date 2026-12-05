// node --experimental-vm-modules public/src/combat/utility-vfx-check.mjs
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createRequire } from 'node:module';
import { createUtilityVfx, UTILITY_FX_LIMITS } from './utility-vfx.js';
const { createHarness } = createRequire(import.meta.url)('./node-check.cjs');
const priorDocument = globalThis.document, documentListeners = new Set();
globalThis.document = { hidden: false, addEventListener(type, fn) { if (type === 'visibilitychange') documentListeners.add(fn); },
  removeEventListener(type, fn) { if (type === 'visibilitychange') documentListeners.delete(fn); } };
const listeners = new Map(), zone = { id: 'tier1' }, other = { id: 'tier2' };
let held = true, quiet = false;
const player = { alive: true, position: new THREE.Vector3(), object3D: new THREE.Group(), facing: new THREE.Vector3(0, 0, 1),
  grounded: true, currentAction: 'idle', zone, hp: 73, takeDamage() { throw Error('特效不可呼叫傷害'); } };
const game = { player, scene: new THREE.Scene(), paused: false, world: { groundHeight: () => 0 }, inventory: { current: null }, input: { held: () => held },
  events: { on(type, fn) { const list = listeners.get(type) || []; list.push(fn); listeners.set(type, list);
    return () => listeners.set(type, (listeners.get(type) || []).filter((f) => f !== fn)); },
  emit(type, data = {}) { for (const fn of listeners.get(type) || []) fn(data); } } };
const fx = createUtilityVfx(game, { reducedMotion: () => quiet }), root = fx.root;
const flight = root.getObjectByName('c-utility-flight');
const rings = () => root.children.filter((n) => n.name === 'c-utility-ground-ring' && n.visible);
const nodes = new Set(), geometries = new Set(), buffers = new Set();
root.traverse((node) => { nodes.add(node); if (node.geometry) { geometries.add(node.geometry); buffers.add(node.geometry.attributes.position.array); } });
const tools = {
  bounce: { id: 'grip', use: 'bounce', mode: 'grip' }, pad: { id: 'pad', use: 'bounce', mode: 'place' },
  glide: { id: 'glide', use: 'glide', mode: 'overhead' }, wings: { id: 'wings', use: 'glide', mode: 'back' },
  rocket: { id: 'rocket', use: 'bounce', mode: 'back' }, ladder: { id: 'ladder', use: 'bounce', mode: 'climb' },
};
function reset() { player.zone = zone; player.alive = true; player.position.set(0, 0, 0); player.grounded = true; player.currentAction = 'idle'; held = true; game.paused = false; fx.clear(); }
function use(weapon, action = 'jump') {
  game.inventory.current = weapon; game.events.emit('item:used', { weapon }); player.grounded = false; player.currentAction = action; fx.update(0.016);
}

try {
  // 放置按鍵／普通跳躍本身沒有 item:used，不應誤畫一次輔助道具啟動。
  game.inventory.current = tools.pad; player.grounded = false; player.currentAction = 'jump'; fx.update(0.016);
  assert.equal(flight.visible, false); assert.equal(rings().length, 0); reset();
  for (const weapon of [tools.bounce, tools.pad]) {
    game.inventory.current = { use: 'weapon' }; // 已放置的墊子可在拿別把武器時生效。
    game.events.emit('item:used', { weapon }); player.grounded = false; player.currentAction = 'jump'; fx.update(0.016);
    assert.equal(flight.userData.kind, 'bounce'); assert.equal(flight.visible, true); assert.equal(rings()[0].userData.phase, 'launch');
    for (let i = 0; i < 8; i++) { player.position.y += 0.15; player.position.z += 0.06; fx.update(0.04); }
    const trail = flight.children[0].geometry.attributes.position;
    assert.ok(Math.min(...trail.array.filter((_, i) => i % 3 === 1)) < -0.4, '彈跳拖尾保存真正較低的起跳位置');
    player.position.y = 0; player.grounded = true; player.currentAction = 'idle'; fx.update(0.05);
    assert.equal(flight.visible, false); assert.ok(rings().some((n) => n.userData.phase === 'landing'));
    fx.update(1); assert.equal(rings().length, 0); reset();
  }
  for (const weapon of [tools.glide, tools.wings]) {
    player.position.y = 4; player.grounded = false; player.currentAction = weapon.mode === 'back' ? 'fall' : 'glide'; fx.clear();
    game.inventory.current = weapon; fx.update(0.016); assert.equal(flight.visible, false, '動作名稱不能代替真正展傘事件');
    game.events.emit('item:used', { weapon }); fx.update(0.016);
    assert.equal(flight.visible, true); assert.equal(flight.userData.kind, 'glide'); assert.equal(rings().length, 0, '空中展傘不畫浮空地環');
    held = false; fx.update(0.016); assert.equal(flight.visible, false, '放開滑翔立刻收風流'); reset();
  }
  use(tools.rocket, 'fly'); assert.equal(flight.userData.kind, 'rocket');
  player.position.y = 0.3; fx.update(0.05); player.currentAction = 'fall'; fx.update(0.016);
  assert.equal(flight.visible, false, '火箭熄火即停止噴焰，不能把普通fall猜成滑翔');
  player.currentAction = 'fly'; fx.update(0.016); assert.equal(flight.visible, true, '空中再次點火沒有item事件，需用真正fly邊緣');
  const priorRingCount = rings().length; fx.update(0.016); assert.equal(rings().length, priorRingCount, '持續fly不重複起飛環'); reset();
  game.inventory.current = tools.ladder; game.events.emit('item:used', { weapon: tools.ladder }); fx.update(0.016);
  assert.equal(flight.visible, false); assert.equal(rings()[0].userData.kind, 'climb', '架梯成功只有架設提示，不直接假造攀爬');
  player.currentAction = 'climb'; player.grounded = false; fx.update(0.016);
  assert.equal(flight.visible, true); assert.equal(root.getObjectByName('c-utility-climb-rungs').visible, true);
  player.currentAction = 'idle'; player.grounded = true; fx.update(0.016); assert.equal(flight.visible, false); reset();

  for (const event of ['weapon:changed', 'player:fell', 'zone:entered', 'forge:open']) {
    use(tools.rocket, 'fly'); game.events.emit(event); assert.equal(flight.visible, false); assert.equal(rings().length, 0);
    fx.update(0.016); assert.equal(flight.visible, false, `${event} 後同一fly狀態不補播`); reset();
  }
  use(tools.bounce); player.zone = other; fx.update(0.016); assert.equal(flight.visible, false); assert.equal(rings().length, 0); reset();
  use(tools.bounce); player.position.z = 25; fx.update(0.016); assert.equal(flight.visible, false, '傳送不拉出長拖尾'); reset();
  use(tools.rocket, 'fly'); document.hidden = true; for (const fn of documentListeners) fn();
  assert.equal(flight.visible, false); assert.equal(rings().length, 0);
  document.hidden = false; fx.update(0.016); assert.equal(flight.visible, false, 'hidden期間零update，回來也不補點火'); reset();
  use(tools.bounce); const before = [...flight.children[0].geometry.attributes.position.array];
  game.paused = true; fx.update(1); assert.deepEqual([...flight.children[0].geometry.attributes.position.array], before);
  game.paused = false; fx.update(0.016); assert.equal(flight.visible, true, '短hitstop只凍結，不切斷同一條拖尾'); reset();
  quiet = true; use(tools.rocket, 'fly');
  for (const n of flight.children) if (n.visible && n.material.uniforms) assert.ok(n.material.uniforms.opacity.value <= 0.22);
  assert.equal(flight.children.filter((n) => n.visible).length, 2); reset(); quiet = false;

  for (let i = 0; i < 1000; i++) {
    const weapon = [tools.bounce, tools.glide, tools.rocket, tools.ladder][i % 4];
    reset(); use(weapon, ['jump', 'glide', 'fly', 'climb'][i % 4]); player.position.y = 0.12; fx.update(0.016);
  }
  root.traverse((node) => {
    assert.ok(nodes.has(node));
    if (node.geometry) { assert.ok(geometries.has(node.geometry)); assert.ok(buffers.has(node.geometry.attributes.position.array)); assert.ok(node.geometry.attributes.position.array.every(Number.isFinite)); }
    if (node.isInstancedMesh) assert.ok(node.instanceMatrix.array.every(Number.isFinite));
  });
  assert.equal(player.hp, 73); assert.equal(root.children.length, UTILITY_FX_LIMITS.rings + 1);
  reset(); const versions = new Map();root.traverse(n=>{if(n.geometry)versions.set(n.geometry,n.geometry.attributes.position.version);});
  for (let i = 0; i < 60; i++) fx.update(0.016);
  for (const [g, version] of versions) assert.equal(g.attributes.position.version, version, '閒置零頂點上傳');
  use(tools.rocket, 'fly'); game.events.emit('game:won'); assert.equal(flight.visible, false); game.events.emit('item:used', { weapon: tools.rocket }); fx.update(0.016);
  assert.equal(flight.visible, false); assert.equal(rings().length, 0, '終局後不能重新啟動');
  fx.dispose(); assert.equal(root.parent, null); assert.equal(documentListeners.size, 0); assert.ok([...listeners.values()].every(list=>list.length===0));

  // 真combat掛接確認；不載入或替換world物理，也不更改公開事件payload。
  const h = await createHarness(1), p = h.game.player;
  h.game.inventory.weapons.push(tools.bounce); h.game.inventory.index = h.game.inventory.weapons.length - 1;
  p.grounded = false; p.currentAction = 'jump'; h.game.events.emit('item:used', { weapon: tools.bounce }); h.advance(0.016);
  const integrated = h.game.scene.getObjectByName('c-utility-flight'); assert.equal(integrated.visible, true);
  h.game.events.emit('weapon:changed', { weapon: h.game.inventory.weapons[0] }); assert.equal(integrated.visible, false);
  assert.equal(p.hp, 100); assert.equal(h.logs.errors.length, 0);
  console.log(JSON.stringify({ pass: true, fixedNodes: nodes.size, fixedGeometries: geometries.size,
    checks: ['真item事件啟動／放置不誤播', '彈跳實際路徑與落地收尾', '滑翔與背負fall不猜狀態', '火箭空中再點火／熄火', '架梯與攀爬分離',
      '換裝／跨區／傳送／hidden零update清理', '短暫停凍結／鍛造清理', '縮減動態', '千次固定池／閒置零上傳', '終局與dispose', '真combat事件整合'] }, null, 2));
} finally { fx.dispose(); globalThis.document = priorDocument; }
