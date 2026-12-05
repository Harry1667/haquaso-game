// 真正 Three.js 幾何／骨架與假 DOM：驗證時間、資源所有權及鏡頭，不代替 WebGL 畫面驗收。
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createFinisher, FINISHER_DURATION, NORMAL_FINISHER_DURATION, BOSS_FINISHER_DURATION } from './finisher.js';
import { finisherKind } from './finisher-profiles.js';
import { createBossModel } from './boss.js';

class Element {
  constructor() { this.style = {}; this.children = []; }
  setAttribute() {}
  appendChild(child) { child.parent = this; this.children.push(child); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((item) => item !== this); }
}
globalThis.document = { createElement: () => new Element() };

function fixture() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x29486a);
  scene.fog = new THREE.Fog(0x516376, 10, 100);
  const camera = new THREE.PerspectiveCamera(55, 0.6, 0.1, 500);
  camera.position.set(0, 4, 8); camera.lookAt(0, 1, 0); camera.updateMatrixWorld();
  const player = new THREE.Group();
  const originalGeometry = new THREE.BoxGeometry(0.7, 1.8, 0.5);
  const count = originalGeometry.attributes.position.count;
  originalGeometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4));
  const weights = new Float32Array(count * 4);
  for (let i = 0; i < count; i += 1) weights[i * 4] = 1;
  originalGeometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  const originalMaterial = new THREE.MeshStandardMaterial({ color: 0xc8aa90 });
  const heroMesh = new THREE.SkinnedMesh(originalGeometry, originalMaterial);
  const bone = new THREE.Bone(); heroMesh.add(bone); heroMesh.bind(new THREE.Skeleton([bone]));
  heroMesh.position.y = 0.9; player.add(heroMesh); scene.add(player);
  const weapon = new THREE.Group();
  weapon.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.6, 0.2), originalMaterial));
  weapon.position.set(0.5, 1, 0); player.add(weapon);
  const monster = { position: new THREE.Vector3(2, 0, -1), height: 4, size: 4, object3D: new THREE.Group() };
  monster.object3D.add(new THREE.Mesh(new THREE.BoxGeometry(2, 4, 1), originalMaterial));
  scene.add(monster.object3D);
  const root = new Element();
  const game = { scene, camera, player: { object3D: player, position: player.position } };
  return { game, root, monster, weapon, originalGeometry, originalMaterial, bone, heroMesh };
}

const signatures = new Set();
const profiles = [
  { kind: 'slash', attackStyle: 'slash', shape: 'katana-final-seam' },
  { kind: 'smash', attackStyle: 'smash', shape: 'hammer-anvil-head' },
  { kind: 'throw', attackStyle: 'shoot', hold: 'throw', shape: 'throw-four-wind-blades' },
  { kind: 'magic', attackStyle: 'magic', shape: 'magic-vertical-verdict' },
  { kind: 'bow', attackStyle: 'shoot', hold: 'bow', shape: 'bow-single-piercing-arrow' },
  { kind: 'gun', attackStyle: 'shoot', hold: 'gun', shape: 'gun-final-puncture' },
];
assert.equal(finisherKind({ attackStyle: 'shoot', attackAnim: 'attack_slash' }), 'throw');
assert.equal(finisherKind({ attackStyle: 'shoot', attackAnim: 'attack_bow' }), 'bow');
assert.equal(finisherKind({ attackStyle: 'shoot', hold: 'gun', attackAnim: 'attack_bow' }), 'gun');
for (const profile of profiles) {
  const { kind } = profile;
  const f = fixture();
  const originalPosition = f.game.camera.position.clone(), originalQuaternion = f.game.camera.quaternion.clone();
  const background = f.game.scene.background.clone(), fog = f.game.scene.fog;
  let originalDisposed = 0;
  f.originalGeometry.addEventListener('dispose', () => originalDisposed++);
  f.originalMaterial.addEventListener('dispose', () => originalDisposed++);
  const fx = createFinisher({ ...f, weapon: { object3D: f.weapon, ...profile }, color: new THREE.Color(0x55ccff), boss: false, full: true });
  assert.equal(fx.stage.userData.profile, kind);
  assert.ok(fx.stage.getObjectByName(`c-finisher-${profile.shape}`), `${kind} 有專屬輪廓`);
  assert.ok(fx.stage.getObjectByName('c-finisher-weapon'), '保留主角實際武器近景');
  const owned = new Map();
  const sharedGeometries = new Set();
  f.game.player.object3D.traverse((node) => { if (node.geometry) sharedGeometries.add(node.geometry); });
  f.monster.object3D.traverse((node) => { if (node.geometry) sharedGeometries.add(node.geometry); });
  const clonedSkins = [];
  fx.stage.traverse((node) => {
    if (node.isSkinnedMesh) clonedSkins.push(node);
    if (node.geometry && !sharedGeometries.has(node.geometry)) owned.set(node.geometry, 0);
    for (const mat of Array.isArray(node.material) ? node.material : node.material ? [node.material] : []) owned.set(mat, 0);
  });
  assert.ok(clonedSkins.length > 0, '近景使用真正骨架角色快照');
  assert.notEqual(clonedSkins[0].skeleton, f.heroMesh.skeleton);
  assert.notEqual(clonedSkins[0].skeleton.bones[0], f.bone);
  assert.equal(clonedSkins[0].geometry, f.originalGeometry, '幾何只借用，不複製或修改角色資產');
  for (const item of owned.keys()) item.addEventListener('dispose', () => owned.set(item, owned.get(item) + 1));
  const phases = new Set();
  const fovs = new Set();
  let impactFrames = 0, flashIntervals = 0, wasImpact = false;
  const positions = [];
  const initialNodes = [], initialGeometry = new Set(), initialMaterials = new Set();
  fx.stage.traverse((node) => { initialNodes.push(node); if (node.geometry) initialGeometry.add(node.geometry); if (node.material) initialMaterials.add(node.material); });
  let shotBefore = null, shotAfter = null, seamBeforeCracks = false, cracksAfterSeam = false;
  for (let i = 0; i < 180 && !fx.disposed; i += 1) {
    // 同實際主迴圈：world 先還原正常跟隨鏡頭。
    f.game.camera.position.copy(originalPosition); f.game.camera.quaternion.copy(originalQuaternion);
    fx.update(1 / 60);
    if (fx.disposed) break;
    phases.add(fx.stage.userData.phase); fovs.add(f.game.camera.fov);
    positions.push(f.game.camera.position.clone());
    if (kind === 'slash') {
      const seam = fx.stage.getObjectByName('c-finisher-katana-final-seam');
      const crack = fx.stage.getObjectByName('c-finisher-katana-fracture-dark-0');
      if (fx.time > 1.04 && fx.time < 1.17) seamBeforeCracks ||= seam.visible && !crack.visible;
      if (fx.time > 1.5 && fx.time < 1.7) cracksAfterSeam ||= crack.visible && crack.scale.x > 0.7;
    }
    const pathNode = kind === 'throw' ? fx.stage.getObjectByName('c-finisher-throw-four-wind-blades')
      : kind === 'bow' ? fx.stage.getObjectByName('c-finisher-bow-single-piercing-arrow') : null;
    if (pathNode && fx.time > 0.7 && !shotBefore) shotBefore = pathNode.position.clone();
    if (pathNode && fx.time > 0.99 && !shotAfter) shotAfter = pathNode.position.clone();
    const impact = fx.stage.userData.phase === 'impact';
    if (impact) impactFrames++;
    if (impact && !wasImpact) flashIntervals++;
    wasImpact = impact;
    assert.ok([f.game.camera.position.x, f.game.camera.position.y, f.game.camera.position.z, f.game.camera.fov].every(Number.isFinite));
    assert.ok(f.game.camera.position.y < 10 || f.game.camera.position.y > 70, '暗幕下切鏡，不穿越八十公尺的舞台空間');
  }
  assert.equal(flashIntervals, 1); assert.ok(impactFrames <= 4, '全演出只有一次小於七十毫秒的衝擊幕');
  assert.equal(phases.size, 6, '近景、蓄勢、斬切、衝擊、爆發、收尾各有段落');
  if (kind === 'slash') assert.ok(seamBeforeCracks && cracksAfterSeam, '刀類先保留長切縫，再將黑色長裂刃撐開');
  if (shotBefore) assert.ok(shotBefore.distanceTo(shotAfter) > 1, `${kind} 有實際攻擊路徑`);
  assert.ok(fovs.size >= 3, '鏡頭有近景、交戰與遠景構圖');
  assert.ok(fx.disposed && fx.time <= 2.7);
  assert.equal(f.game.camera.fov, 55); assert.ok(f.game.camera.position.equals(originalPosition));
  assert.ok(f.game.camera.quaternion.angleTo(originalQuaternion) < 1e-6);
  assert.ok(f.game.scene.background.equals(background)); assert.equal(f.game.scene.fog, fog);
  assert.equal(f.root.children.length, 0); assert.equal(fx.stage.parent, null);
  fx.dispose();
  assert.ok([...owned.values()].every((n) => n === 1), '所有演出幾何與材質只釋放一次');
  assert.equal(originalDisposed, 0, '不釋放角色的共用幾何或材質');
  const shape = [];
  const finalNodes = [], finalGeometry = new Set(), finalMaterials = new Set();
  fx.stage.traverse((node) => { finalNodes.push(node); if (node.geometry) finalGeometry.add(node.geometry); if (node.material) finalMaterials.add(node.material); });
  assert.deepEqual(finalNodes, initialNodes, '每幀不產生額外節點');
  assert.deepEqual(finalGeometry, initialGeometry, '每幀沿用固定幾何');
  assert.deepEqual(finalMaterials, initialMaterials, '每幀沿用固定材質');
  fx.stage.traverse((node) => { if (node.isMesh || node.isGroup) shape.push([node.geometry?.type || 'Group', ...node.scale.toArray(), ...node.rotation.toArray()]); });
  signatures.add(JSON.stringify(shape));
  console.log(`通過：${kind} 專屬輪廓與路徑、六段演出、骨架快照、單次衝擊、暗幕返場與資源回收`);
}
assert.equal(signatures.size, 6, '六種武器使用不同收尾形狀');

for (const profile of profiles) for (const reducedMotion of [false, true]) {
  const f = fixture();
  const before = f.game.camera.position.clone();
  const fx = createFinisher({ ...f, weapon: profile, color: new THREE.Color('orange'), boss: false, full: true, reducedMotion });
  if (reducedMotion) assert.equal(fx, null, '減少動態時不建立額外舞台或閃幕');
  else {
    const phases = new Set();
    assert.ok(!f.game.camera.position.equals(before), '普通擊殺同樣切進角色近景');
    for (let i = 0; i < 170; i += 1) {
      fx.update(1 / 60);
      if (!fx.disposed) phases.add(fx.stage.userData.phase);
      if (i === 78) assert.ok(!fx.disposed && fx.stage.userData.phase === 'release', '普通擊殺超過原 1.3 秒仍播放主擊後半段');
    }
    assert.equal(phases.size, 6, '普通演出保留完整六個武器分鏡');
    assert.ok(fx.disposed && fx.time >= FINISHER_DURATION && fx.time < FINISHER_DURATION + 0.05);
  }
  assert.ok(f.game.camera.position.equals(before)); assert.equal(f.game.camera.fov, 55);
  assert.equal(f.root.children.length, 0);
}
console.log('通過：六武器普通擊殺保持 2.65 秒完整六段鏡頭且恢復，減少動態不建立演出舞台');

// 真正熔渣魔有寬前臂，立方體／舊 Giant 替身無法驗證遮滿鏡頭的問題。
function projectedBounds(object, camera) {
  object.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(object), p = new THREE.Vector3();
  const bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
    p.set(x, y, z).project(camera);
    bounds.minX = Math.min(bounds.minX, p.x); bounds.maxX = Math.max(bounds.maxX, p.x);
    bounds.minY = Math.min(bounds.minY, p.y); bounds.maxY = Math.max(bounds.maxY, p.y);
  }
  return bounds;
}
function visibleProjectedHeight(object, camera) {
  const point = new THREE.Vector3(); let low = Infinity, high = -Infinity;
  object.updateWorldMatrix(true, true);
  object.traverseVisible((node) => {
    const positions = node.geometry?.attributes.position; if (!positions) return;
    for (let i = 0; i < positions.count; i += 1) {
      point.fromBufferAttribute(positions, i).applyMatrix4(node.matrixWorld).project(camera);
      low = Math.min(low, point.y); high = Math.max(high, point.y);
    }
  });
  return (high - low) / 2;
}
for (const aspect of [16 / 9, 0.6]) for (const profile of profiles) {
  const f = fixture(), model = createBossModel();
  f.monster.object3D.clear(); f.monster.object3D.add(model.root);
  model.setPose('slap', 'windup', 0.8); model.update(0.05);
  f.game.camera.aspect = aspect; f.game.camera.updateProjectionMatrix();
  const fx = createFinisher({ ...f, weapon: { object3D: f.weapon, ...profile }, color: new THREE.Color(0xff681a), boss: true });
  const foe = fx.stage.getObjectByName('c-finisher-foe');
  assert.ok(foe.userData.finisherBounds.width <= 3.90001 && foe.userData.finisherBounds.depth <= 2.80001, '以真前臂寬深限制作為舞台體型');
  const compositionTimes = [1.2, 2.2, 4.7, 5.75];
  let nextComposition = 0;
  while (fx.time < 5.8) {
    fx.update(1 / 60);
    if (nextComposition >= compositionTimes.length || fx.time < compositionTimes[nextComposition]) continue;
    nextComposition += 1;
    fx.stage.updateMatrixWorld(true);
    const enemy = projectedBounds(foe, f.game.camera), hero = projectedBounds(fx.stage.getObjectByName('c-finisher-hero'), f.game.camera);
    assert.ok(enemy.maxX - enemy.minX < (aspect < 0.8 ? 1.85 : 1.25) && enemy.maxY - enemy.minY < 1.55,
      `${profile.kind} 真 Boss 不可占滿主擊鏡頭：aspect=${aspect} t=${fx.time.toFixed(2)} width=${((enemy.maxX - enemy.minX) / 2).toFixed(2)} height=${((enemy.maxY - enemy.minY) / 2).toFixed(2)}`);
    assert.ok(enemy.minX > -0.98 && enemy.maxX < 0.98 && enemy.maxY < 0.98,
      `${profile.kind} Boss 上半身及雙手留在畫面內：aspect=${aspect} t=${fx.time.toFixed(2)} x=${enemy.minX.toFixed(2)}..${enemy.maxX.toFixed(2)}`);
    assert.ok(hero.minX > -0.98 && hero.maxX < 0.98 && hero.minY > -0.98 && hero.maxY < 0.98, `${profile.kind} 主角留在可見畫面內 aspect=${aspect} t=${fx.time.toFixed(2)} ${JSON.stringify(hero)}`);
    if (aspect > 1 && fx.time > 4.6 && fx.time < 5 && ['slash', 'smash', 'throw'].includes(profile.kind)) {
      const height = visibleProjectedHeight(foe, f.game.camera);
      assert.ok(height >= 0.50 && height <= 0.62, `近戰主擊時真 Boss 約占五至六成畫面，實測 ${height.toFixed(3)}`);
    }
    if (aspect > 1 && fx.time < 2.4) {
      const height = visibleProjectedHeight(foe, f.game.camera);
      assert.ok(height >= 0.23 && height <= 0.62, `建立技能環境時仍能辨識真 Boss，實測 ${height.toFixed(3)}`);
    }
  }
  assert.equal(nextComposition, compositionTimes.length, '蓄勢、拆甲、三段爆發與重落地構圖都經過檢查');
  fx.dispose(); model.dispose();
}
console.log('通過：真熔渣魔專屬演出在橫式／直式均保留主角及完整敵人上半身，前臂不蓋滿畫面');

// Boss 各武器有獨立長版分鏡，尾段才交給共同的真岩甲崩解。
for (const weapon of profiles) {
  const f = fixture(), model = createBossModel();
  f.monster.object3D.clear(); f.monster.object3D.add(model.root);
  const source = new Map(), shared = new Set();
  f.monster.object3D.traverse((node) => {
    source.set(node, { parent: node.parent, position: node.position.clone(), quaternion: node.quaternion.clone(), visible: node.visible });
    if (node.geometry) shared.add(node.geometry);
    if (node.material) shared.add(node.material);
  });
  f.game.player.object3D.traverse((node) => { if (node.geometry) shared.add(node.geometry); if (node.material) shared.add(node.material); });
  const before = f.game.camera.position.clone(), rotation = f.game.camera.quaternion.clone();
  const fx = createFinisher({ ...f, weapon: { object3D: f.weapon, ...weapon }, color: new THREE.Color('orange'), boss: true });
  assert.equal(fx.duration, BOSS_FINISHER_DURATION); assert.equal(fx.stage.userData.profile, `boss-${weapon.kind}`);
  assert.ok(!fx.stage.getObjectByName(`c-finisher-profile-${weapon.kind}`), 'Boss 不套用普通怪的短版終結');
  const shell = fx.stage.getObjectByName('c-finisher-foe');
  const plate = shell.getObjectByName('左胸岩板'), originalPlate = model.root.getObjectByName('左胸岩板');
  assert.ok(plate && plate !== originalPlate && plate.parent === shell, '實際 Boss 岩甲複本可獨立斷裂');
  const plateAt = plate.position.clone();
  const owned = new Map(), sourceDisposals = new Map(), nodes = [];
  for (const item of shared) { sourceDisposals.set(item, 0); item.addEventListener('dispose', () => sourceDisposals.set(item, sourceDisposals.get(item) + 1)); }
  fx.stage.traverse((node) => {
    nodes.push(node);
    if (node.geometry && !shared.has(node.geometry)) owned.set(node.geometry, 0);
    if (node.material && !shared.has(node.material)) owned.set(node.material, 0);
  });
  for (const item of owned.keys()) item.addEventListener('dispose', () => owned.set(item, owned.get(item) + 1));
  const phases = new Set(); let flashes = 0, flashTime = null, sawPlateMove = false, sawEmbers = false;
  for (let n = 0; n < 460 && !fx.disposed; n += 1) {
    f.game.camera.position.copy(before); f.game.camera.quaternion.copy(rotation);
    fx.update(1 / 60);
    if (fx.disposed) break;
    phases.add(fx.stage.userData.phase);
    if (fx.stage.userData.phase === 'impact') { flashes++; flashTime ??= fx.time; }
    if (fx.time > 5.7 && fx.time < 6) sawPlateMove ||= plate.position.distanceTo(plateAt) > 0.3;
    if (fx.time > 5.6 && fx.time < 6) sawEmbers ||= fx.stage.getObjectByName('c-boss-finisher-embers').visible;
    if (fx.time > 3 && fx.time < 6.65) assert.ok(fx.stage.visible, '不能在舊 2.65 秒就提前回場');
    assert.ok(f.game.camera.position.y < 10 || f.game.camera.position.y > 70, 'Boss 回場在暗幕切鏡，不穿越舞台距離');
  }
  assert.ok([...phases].some((name) => name.endsWith('portrait')) && phases.has('impact') && phases.has('core-break') && phases.has('embers') && phases.has('return'));
  assert.ok(phases.size >= 7, '各武器主段分鏡與共用尾段都完整走完');
  assert.ok(sawPlateMove && sawEmbers, '真的拆甲並留下落地餘燼');
  assert.ok(flashTime >= 5.05 && flashTime < 5.08 && flashes <= 4, '唯一主衝擊在 5.05 秒，沒有反覆全屏閃幕');
  assert.ok(fx.disposed && fx.time >= 7.3 && fx.time < 7.35);
  fx.dispose();
  assert.ok([...owned.values()].every((n) => n === 1), 'Boss 舞台獨有幾何與材質恰好釋放一次');
  assert.ok([...sourceDisposals.values()].every((n) => n === 0), '舞台不釋放來源模型共用資產');
  const finalNodes = []; fx.stage.traverse((node) => finalNodes.push(node)); assert.deepEqual(finalNodes, nodes, '長演出每幀不建立額外幾何節點');
  for (const [node, base] of source) {
    assert.equal(node.parent, base.parent); assert.ok(node.position.equals(base.position));
    assert.ok(node.quaternion.angleTo(base.quaternion) < 1e-6); assert.equal(node.visible, base.visible);
  }
  assert.ok(f.game.camera.position.equals(before) && f.game.camera.quaternion.angleTo(rotation) < 1e-6);
  assert.equal(f.game.camera.fov, 55); assert.equal(f.root.children.length, 0); assert.equal(fx.stage.parent, null);
  model.dispose();
}
assert.equal(NORMAL_FINISHER_DURATION, 2.65); assert.equal(FINISHER_DURATION, NORMAL_FINISHER_DURATION);
{
  const f = fixture();
  const reduced = createFinisher({ ...f, weapon: {}, boss: true, reducedMotion: true, color: new THREE.Color('orange') });
  assert.equal(reduced, null, '減少動態仍略過 Boss 額外舞台');
  const fx = createFinisher({ ...f, weapon: {}, boss: false, full: true, color: new THREE.Color('orange') });
  fx.update(0.2); assert.equal(fx.time, 0.2, '低幀率時接受實際時計，不累積音畫漂移');
  fx.update(NaN); assert.equal(fx.time, 0.2); fx.dispose();
}
console.log('通過：六種武器各自的 7.3 秒 Boss 場景、真岩甲尾段、5.05 秒交接、長尾與完整所有權回收');
