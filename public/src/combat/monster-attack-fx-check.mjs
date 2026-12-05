// node --experimental-vm-modules public/src/combat/monster-attack-fx-check.mjs
// 真幾何／固定池與真正戰鬥模組；WebGL 外觀由瀏覽器另驗。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as THREE from 'three';
import { createMonsterAttackFx, MONSTER_ATTACK_FX_LIMITS } from './monster-attack-fx.js';
const { createHarness } = createRequire(import.meta.url)('./node-check.cjs');

const zone = { id: 'tier1' }, game = { scene: new THREE.Scene(), player: { alive: true, zone, position: new THREE.Vector3() } };
let quiet = false;
const fx = createMonsterAttackFx(game, { reducedMotion: () => quiet });
const root = game.scene.getObjectByName('c-monster-attack-fx');
const visible = (name) => root.children.filter((n) => n.visible && (!name || n.name === name));
const geometry = new Set(), arrays = new Set(), nodes = new Set();
root.traverse((n) => { nodes.add(n); if (n.geometry) { geometry.add(n.geometry); arrays.add(n.geometry.attributes.position.array); } });
const fixture = (type) => {
  const object3D = new THREE.Group(), body = new THREE.Group(); body.position.y = type === 'flyer' ? 2 : type === 'ghost' ? 0.4 : 0;
  return { type, alive: true, zone, object3D, position: object3D.position, body, def: { attackRange: 1.6 }, state: 'windup', timer: 0.5 };
};
const shape = (slot) => slot.children.filter((n) => n.visible && n.geometry && !n.isInstancedMesh)
  .map((n) => Array.from(n.geometry.attributes.position.array));
const fingerprints = new Set(), colors = new Set();
for (const type of ['skeleton', 'flyer', 'ghost', 'blob']) {
  const m = fixture(type); fx.windup(m, 0.5); m.timer = 0.25; fx.update(0.1);
  let slot = visible('c-monster-attack')[0];
  assert.equal(slot.userData.phase, 'windup'); assert.equal(visible('c-monster-contact').length, 0);
  assert.ok(slot.children.some((n) => n.visible));
  assert.equal(m.timer, 0.25, '特效不得倒數或改動戰鬥計時');
  m.state = 'recover'; fx.swing(m); fx.update(0.08);
  slot = visible('c-monster-attack')[0];
  fingerprints.add(JSON.stringify(shape(slot)));
  colors.add(slot.children.find((n) => n.visible && n.material.uniforms)?.material.uniforms.tint.value.getHex());
  assert.equal(visible('c-monster-contact').length, 0, '揮擊軌跡不能自行假造命中');
  fx.contact(m, game.player.position); assert.equal(visible('c-monster-contact').length, 1);
  fx.update(0.23); assert.equal(visible('c-monster-contact').length, 0);
  fx.update(1); assert.equal(visible().length, 0);
}
assert.equal(fingerprints.size, 4, '四怪須有不同幾何輪廓，不能只有換色'); assert.equal(colors.size, 4);

const flyer = fixture('flyer'); flyer.state = 'swoop'; fx.swoopStart(flyer);
for (let i = 0; i < 6; i++) {
  flyer.position.z += 0.24; flyer.body.position.y -= 0.2; fx.swoopMove(flyer, 0.04); fx.update(0.04);
}
let slot = visible('c-monster-attack')[0], tail = slot.getObjectByName('c-monster-dive-tail');
assert.equal(tail.visible, true);
assert.ok(Math.max(...tail.geometry.attributes.position.array.filter((_, i) => i % 3 === 1)) > 1,
  '俯衝尾線保存之前較高的飛行位置');
flyer.state = 'grounded'; fx.swoopEnd(flyer); fx.update(0.08);
assert.equal(tail.visible, false); assert.equal(slot.getObjectByName('c-monster-wave').visible, true);
assert.equal(visible('c-monster-contact').length, 0, '落地震圈不代表玩家被擊中'); fx.clear();

quiet = true;
for (const type of ['skeleton', 'flyer', 'ghost', 'blob']) {
  const m = fixture(type); m.state = 'recover'; fx.swing(m); fx.contact(m, game.player.position); fx.update(0.06);
  for (const group of visible()) group.traverse((n) => {
    if (n.visible && n.material?.uniforms?.opacity) assert.ok(n.material.uniforms.opacity.value <= 0.30);
    if (n.isInstancedMesh) assert.equal(n.visible, false, '減少動態時不噴碎片');
  }); fx.clear();
}
quiet = false;
for (const interrupt of ['hurt', 'zone', 'far', 'dead']) {
  const m = fixture('ghost'); fx.windup(m, 0.5);
  if (interrupt === 'hurt') m.state = 'hurt';
  if (interrupt === 'zone') m.zone = { id: 'tier2' };
  if (interrupt === 'far') m.position.z = 30;
  if (interrupt === 'dead') m.alive = false;
  fx.update(0.01); assert.equal(visible().length, 0, `${interrupt} 應立即取消前搖特效`);
}

for (let i = 0; i < 1000; i++) {
  const m = fixture(['skeleton', 'flyer', 'ghost', 'blob'][i % 4]); m.state = 'recover';
  fx.swing(m); if (i % 3 === 0) fx.contact(m, game.player.position); fx.update(1 / 120);
}
assert.ok(visible('c-monster-attack').length <= MONSTER_ATTACK_FX_LIMITS.attacks);
assert.ok(visible('c-monster-contact').length <= MONSTER_ATTACK_FX_LIMITS.contacts);
root.traverse((n) => {
  assert.ok(nodes.has(n), '攻擊不可新增場景節點');
  if (n.geometry) {
    assert.ok(geometry.has(n.geometry)); assert.ok(arrays.has(n.geometry.attributes.position.array));
    assert.ok(n.geometry.attributes.position.array.every(Number.isFinite));
  }
  if (n.isInstancedMesh) assert.ok(n.instanceMatrix.array.every(Number.isFinite));
});
fx.update(1); assert.equal(visible().length, 0);
const versions = new Map(); root.traverse((n) => { if (n.geometry) versions.set(n.geometry, n.geometry.attributes.position.version); });
for (let i = 0; i < 60; i++) fx.update(1 / 60);
for (const [g, version] of versions) assert.equal(g.attributes.position.version, version, '閒置不更新頂點');
const m = fixture('skeleton'); fx.windup(m, 0.5); fx.end(); fx.swing(m); fx.contact(m, game.player.position);
assert.equal(visible().length, 0, '結算清空兩池，後續事件不能重新點亮');

// 真模型／AI／判定整合，所有注入只設定玩家位置，不替換傷害或攻擊函式。
async function encounter(type) {
  const tier = type === 'skeleton' ? 1 : type === 'ghost' ? 3 : 2;
  const h = await createHarness(tier), p = h.game.player;
  h.game.events.emit('zone:entered', { zone: p.zone }); await h.flush();
  const m = h.game.monsters.find((n) => n.type === type);
  h.game.monsters = [m]; m.position.set(m.zone.center.x, m.zone.center.y, m.zone.center.z); m.home.copy(m.position);
  p.position.copy(m.position).setZ(m.position.z + (type === 'flyer' ? 4 : 1.4));
  m.state = 'chase'; m.cooldown = 0;
  const root = h.game.scene.getObjectByName('c-monster-attack-fx');
  return { h, m, p, root, visible: (phase) => root.children.filter((n) => n.visible && (!phase || n.userData.phase === phase)) };
}
for (const type of ['skeleton', 'ghost', 'blob']) {
  for (const result of ['hit', 'range', 'angle', 'height', 'invulnerable']) {
    const e = await encounter(type), { h, m, p } = e;
    h.advance(0.01, 0.01); assert.equal(m.state, 'windup'); assert.equal(e.visible('windup').length, 1);
    const started = h.game.time;
    if (result === 'range') p.position.z += 6;
    if (result === 'angle') p.position.z = m.position.z - 1.4;
    if (result === 'height') p.position.y += 6;
    if (result === 'invulnerable') p.invulnerable = true;
    h.advance(m.def.windup - 0.02, 0.01);
    assert.equal(p.damageLog.length, 0, '前搖還沒結束不可先傷害');
    h.advance(0.03, 0.01);
    assert.equal(m.state, 'recover'); assert.equal(e.visible('swing').length, 1, '揮空仍有實際攻擊軌跡');
    assert.equal(p.damageLog.length, result === 'hit' ? 1 : 0, `${type}/${result} 維持原命中判定`);
    assert.equal(e.visible('contact').length, result === 'hit' ? 1 : 0, `${type}/${result} 只有真正扣血才有接觸閃光`);
    if (result === 'hit') {
      assert.equal(p.damageLog[0].amount, m.def.damage);
      assert.ok(p.damageLog[0].time - started >= m.def.windup - 1e-8);
    }
    assert.equal(h.logs.errors.length, 0);
  }
}
for (const result of ['hit', 'miss', 'zone']) {
  const e = await encounter('flyer'), { h, m, p } = e;
  h.advance(0.01, 0.01); assert.equal(m.state, 'windup'); assert.equal(e.visible('windup').length, 1);
  h.advance(m.def.windup + 0.01, 0.01);
  assert.equal(m.state, 'swoop'); assert.equal(e.visible('swoop').length, 1); assert.equal(p.damageLog.length, 0);
  h.advance(0.1, 0.01);
  const current = e.visible('swoop')[0]; assert.equal(current.getObjectByName('c-monster-dive-tail').visible, true);
  if (result === 'miss') p.position.x += 6;
  if (result === 'zone') p.zone = h.game.world.zones[0];
  h.advance(0.30, 0.01); assert.equal(p.damageLog.length, 0, '俯衝抵達前不得提早命中');
  h.advance(0.12, 0.01);
  assert.equal(p.damageLog.length, result === 'hit' ? 1 : 0);
  assert.equal(e.visible('contact').length, result === 'hit' ? 1 : 0);
  assert.equal(e.visible('landing').length, result === 'zone' ? 0 : 1, '只有完成俯衝才有落地震圈');
  assert.ok(!e.visible('swoop').length);
}
for (const result of ['game:won', 'game:lost']) {
  const e = await encounter('skeleton'); e.h.advance(0.01);
  assert.equal(e.visible('windup').length, 1); e.h.game.events.emit(result, {});
  assert.equal(e.visible().length, 0, '結算事件立即清理，不等下一格');
}
console.log(JSON.stringify({ pass: true, fixedNodes: nodes.size, fixedGeometries: geometry.size,
  checks: ['四怪專屬形狀與顏色', '前搖／揮擊／接觸分離', '俯衝路徑與落地震圈', '固定池與閒置零上傳', '減少動態',
    '距離／角度／高度／無敵不假命中', '真實前搖與傷害數值不變', '俯衝鎖定後可躲開', '跨層／中斷／死亡／結算清理'] }, null, 2));
