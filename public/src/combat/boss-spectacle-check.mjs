// 真正 Three.js 的池化 Boss 演出檢查；不啟動瀏覽器或連線。
// 執行：node public/src/combat/boss-spectacle-check.mjs
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBossSpectacle, BOSS_SPECTACLE_LIMITS, bossImpactShakeAmount } from './boss-spectacle.js';

const nativeMatchMedia = globalThis.matchMedia;
const preference = { matches: false };
globalThis.matchMedia = () => preference;
const zone = { id: 'tier4', center: new THREE.Vector3(0, 20, 0), radius: 10.7 };
const listeners = new Map(), shakes = [];
const game = { scene: new THREE.Scene(), paused: false,
  player: { alive: true, hp: 73, zone, position: new THREE.Vector3(0, 20, 4), takeDamage() { throw Error('展示不能扣血'); } },
  events: { on(name, fn) { listeners.set(name, fn); } } };
const fx = createBossSpectacle(game, { shake(amount, direction) { shakes.push({ amount, direction: direction.clone() }); } });
const at = new THREE.Vector3(0, 20, 0), flight = new THREE.Vector3(2, 4, 3);
const named = (name) => { const nodes = []; fx.root.traverse((node) => { if (node.name === name) nodes.push(node); }); return nodes; };
const visibleRoots = () => fx.root.children.filter((node) => node.visible);
function resources() {
  const nodes = [], geometries = new Set(), materials = new Set(), attributes = new Set();
  fx.root.traverse((node) => {
    nodes.push(node.uuid);
    if (node.geometry) { geometries.add(node.geometry); for (const attr of Object.values(node.geometry.attributes)) attributes.add(attr); }
    if (node.material) materials.add(node.material);
  });
  return { nodes, geometries, materials, attributes };
}
let checks = 0;
function check(value, message) { assert.ok(value, message); checks += 1; }

try {
  const initial = resources();
  check(named('c-boss-fireball').length === BOSS_SPECTACLE_LIMITS.bombs, '固定三火球');
  check(named('c-boss-ground-impact').length === BOSS_SPECTACLE_LIMITS.impacts, '固定六落地效果');
  check(named('c-boss-impact-embers').every((node) => node.count === BOSS_SPECTACLE_LIMITS.embers), '每槽固定十八火花');
  check(named('c-boss-wave-slag-ridges')[0].count === BOSS_SPECTACLE_LIMITS.ridges, '震波固定三十二熔渣脊');
  check(visibleRoots().length === 0, '未出招完全隱藏');

  const handle = fx.beginBomb(at, flight, zone);
  const head = named('c-boss-fireball').find((node) => node.visible);
  const next = new THREE.Vector3(1, 24, 3), descending = new THREE.Vector3(2, -7, 3);
  fx.moveBomb(handle, next, descending); fx.update(0.05);
  check(head.position.equals(next), '火核跟著真實彈體位置');
  const facing = new THREE.Vector3(0, 0, 1).applyQuaternion(head.quaternion);
  check(facing.dot(descending.clone().normalize()) > 0.999999, '後緣跟拋物線切線對齊');
  const trail = named('c-boss-fireball-tail').find((node) => node.visible);
  check(trail.geometry.attributes.position.array.every(Number.isFinite), '移動尾帶沒有無效座標');
  const startPosition = trail.geometry.attributes.position;
  const last = (BOSS_SPECTACLE_LIMITS.trailPoints - 1) * 2;
  check(Math.abs(startPosition.getX(last) - at.x) < 1e-6 && Math.abs(startPosition.getY(last) - at.y) < 1e-6, '尾帶保存之前路徑而不是貼頭直線');
  const landing = new THREE.Vector3(1, 20.065, 4);
  fx.impactBomb(handle, landing, zone);
  const impact = named('c-boss-ground-impact').find((node) => node.visible);
  check(!head.visible && trail.visible, '落地立即關閉飛行核但保留短尾');
  check(impact.position.x === landing.x && impact.position.z === landing.z && impact.position.y === 20.09, '落地環在真正落點的本層地表');
  check(shakes.length === 1 && shakes[0].amount > 0.6 && shakes[0].amount <= 0.75, '近距離落地有明顯且有上限的震動');
  check(shakes[0].direction.x < 0 && shakes[0].direction.y > 0, '震動由落點朝玩家方向');
  fx.clear({ tails: true }); fx.update(0.15);
  check(impact.visible && trail.visible, '正常收招後尾韻繼續淡出');
  fx.update(0.15); check(!trail.visible && impact.visible, '飛行尾先於落地餘焰消散');
  fx.update(0.5); check(visibleRoots().length === 0, '落地演出不殘留');

  game.player.position.copy(at);
  const near = bossImpactShakeAmount(game, at, zone, 0.74);
  game.player.position.x = 7; const middle = bossImpactShakeAmount(game, at, zone, 0.74);
  game.player.position.x = 13; const far = bossImpactShakeAmount(game, at, zone, 0.74);
  game.player.position.x = 15;
  check(near > middle && middle > far && far > 0 && bossImpactShakeAmount(game, at, zone, 0.74) === 0, '震動近強遠弱、十四公尺外為零');
  game.player.zone = { ...zone, id: 'tier3' };
  check(bossImpactShakeAmount(game, at, zone, 0.74) === 0, '另一層不震動');
  game.player.zone = zone; game.player.position.set(0, 26, 0);
  check(bossImpactShakeAmount(game, at, zone, 0.74) === 0, '傳送後還沒同步 zone 時由高度擋掉跨層震動');
  game.player.position.set(0, 20, 4);

  fx.slap(at, Math.PI / 2, zone);
  const slap = named('c-boss-slap-sweep')[0];
  check(slap.visible && slap.rotation.y === Math.PI / 2, '橫掃跟鎖定出招方向');
  check(named('c-boss-ground-impact').some((node) => node.visible && Math.abs(node.position.x - 4) < 1e-6), '拍擊的地裂沿正確朝向');
  fx.update(0.2); const opacity = named('c-boss-slap-wide-arc')[0].material.opacity;
  game.paused = true; fx.update(2);
  check(slap.visible && named('c-boss-slap-wide-arc')[0].material.opacity === opacity, '暫停不追進展示時間');
  game.paused = false; fx.update(0.6); check(visibleRoots().length === 0, '拍擊完整消散');

  shakes.length = 0; game.player.position.set(0, 20, 8);
  fx.beginWave(at, 2.8, zone);
  const waveRoot = named('c-boss-wave-spectacle')[0], crest = named('c-boss-wave-crest')[0];
  const waveAttribute = crest.geometry.attributes.position;
  const startShakes = shakes.length;
  fx.moveWave(7.7); fx.update(0.1);
  check(shakes.length === startShakes + 1, '震波接近玩家時一次定向衝擊');
  fx.moveWave(8); fx.moveWave(8.2);
  check(shakes.length === startShakes + 1, '不在前緣每幀堆疊震動');
  check(waveAttribute === crest.geometry.attributes.position, '擴張沿用同一緩衝區');
  for (let i = 0; i < waveAttribute.count; i += 1) {
    const radius = Math.hypot(waveAttribute.getX(i), waveAttribute.getZ(i));
    check(radius >= 8.2 - 0.181 && radius <= 8.2 - 0.099, '熔岩稜保持固定寬度並在原危險環內');
    check(waveAttribute.getY(i) <= 0.371, '低矮前緣不擋住跳躍提示');
  }
  fx.clear({ tails: true }); fx.update(0.1); check(waveRoot.visible, '震波自然收招保留短尾');
  fx.update(0.25); check(!waveRoot.visible, '震波收招不殘留');

  // 舊 handle 不能移動、引爆下一輪重用的槽。
  const old = fx.beginBomb(at, flight, zone);
  for (let i = 0; i < BOSS_SPECTACLE_LIMITS.bombs; i += 1) fx.beginBomb(next, flight, zone);
  const positions = named('c-boss-fireball').map((node) => node.position.clone());
  const oldShakeCount = shakes.length;
  fx.moveBomb(old, at, flight); fx.impactBomb(old, at, zone);
  check(named('c-boss-fireball').every((node, i) => node.position.equals(positions[i])), '過期 handle 不改重用中的火球');
  check(shakes.length === oldShakeCount, '過期 handle 不觸發落地震動');
  fx.clear();

  preference.matches = true; shakes.length = 0;
  const reducedBomb = fx.beginBomb(at, flight, zone);
  check(named('c-boss-fireball').some((node) => node.visible), '減少動態仍可看見實際火球');
  check(named('c-boss-fireball-tail').every((node) => !node.visible) && named('c-boss-fireball-flames').every((node) => !node.parent.visible || !node.visible), '減少動態從第一格關閉尾帶與旋焰');
  fx.impactBomb(reducedBomb, landing, zone); fx.slap(at, 0, zone); fx.beginWave(at, 2.8, zone); fx.update(0.05);
  check(shakes.length === 0 && !slap.visible, '減少動態沒有鏡頭震動或大橫掃');
  check(named('c-boss-impact-flame-column').every((node) => !node.parent.visible || !node.visible), '減少動態關閉高火柱');
  check(!named('c-boss-wave-slag-ridges')[0].visible, '減少動態關閉熔渣脊');
  check(named('c-boss-impact-ring').some((node) => node.parent.visible && node.material.opacity > 0), '減少動態仍保留落點提示');
  preference.matches = false; fx.clear();

  for (let i = 0; i < 1500; i += 1) {
    const h = fx.beginBomb(at, flight, zone); fx.moveBomb(h, next, descending); fx.impactBomb(h, landing, zone);
    fx.slap(at, i * 0.07, zone); fx.beginWave(at, 2.8, zone); fx.moveWave(10); fx.update(0.016); fx.clear();
  }
  const after = resources();
  assert.deepEqual(after.nodes, initial.nodes); assert.deepEqual(after.geometries, initial.geometries);
  assert.deepEqual(after.materials, initial.materials); assert.deepEqual(after.attributes, initial.attributes);
  checks += 4;
  const versions = [...after.attributes].map((attribute) => attribute.version);
  for (let i = 0; i < 180; i += 1) fx.update(1 / 60);
  assert.deepEqual([...after.attributes].map((attribute) => attribute.version), versions); checks += 1;
  check(game.player.hp === 73, '整段展示沒有改玩家生命');

  for (const event of ['player:died', 'game:lost', 'game:won']) {
    const h = fx.beginBomb(at, flight, zone); fx.impactBomb(h, landing, zone); fx.slap(at, 0, zone); fx.beginWave(at, 2.8, zone);
    listeners.get(event)(); check(visibleRoots().length === 0, `${event} 同步清空所有展示`);
  }
  fx.beginBomb(at, flight, zone); fx.beginWave(at, 2.8, zone); fx.slap(at, 0, zone);
  game.player.zone = { ...zone, id: 'tier3' }; fx.update(0.016);
  check(visibleRoots().length === 0, '跨層清空飛行、震波及餘焰');
  console.log(JSON.stringify({ assertions: checks, cycles: 1500, nodes: after.nodes.length,
    geometries: after.geometries.size, materials: after.materials.size, idleAttributeUploads: 0,
    scope: '真正 Three.js；池穩定、落點／方向、距離衰減、減少動態與終局清理；畫面交由瀏覽器檢查' }, null, 2));
} finally {
  globalThis.matchMedia = nativeMatchMedia;
}
