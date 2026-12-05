// 真 Three.js 與真 Boss 外形的結構檢查；畫面質感仍由瀏覽器驗收。
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBossModel } from './boss.js';
import { createBossMeleeFinisher, BOSS_MELEE_IMPACTS } from './boss-melee-finisher.js';

function fixture(kind) {
  const scene = new THREE.Scene(), stage = new THREE.Group(); scene.add(stage);
  const heroSource = new THREE.Group();
  const skin = new THREE.Mesh(new THREE.BoxGeometry(.65, 1.85, .48), new THREE.MeshStandardMaterial({ color: 0xdbc5a2 }));
  skin.position.y = .925; heroSource.add(skin);
  for (const name of ['chest', 'head', 'spine', 'upperarmr', 'lowerarmr', 'upperarml', 'lowerarml', 'upperlegl', 'lowerlegl', 'upperlegr']) {
    const bone = new THREE.Bone(); bone.name = name; heroSource.add(bone);
  }
  const hero = heroSource.clone(true); stage.add(hero); hero.position.set(-1.45, 0, 1.2);
  const model = createBossModel(), foeSource = new THREE.Group(); foeSource.add(model.root);
  const foe = foeSource.clone(true); stage.add(foe);
  const bounds = new THREE.Box3().setFromObject(foe), size = bounds.getSize(new THREE.Vector3()), center = bounds.getCenter(new THREE.Vector3());
  foe.children[0].position.set(-center.x, -bounds.min.y, -center.z);
  foe.scale.setScalar(Math.min(3.4 / size.y, 3.9 / size.x, 2.8 / size.z)); foe.position.set(1.45, 0, -.25);
  const weaponClose = new THREE.Group(); weaponClose.add(new THREE.Mesh(new THREE.BoxGeometry(.1, 1.4, .2), skin.material)); stage.add(weaponClose);
  const geometries = new Set(), materials = new Set(), environments = [];
  const profile = createBossMeleeFinisher({ kind, stage, hero, foe, weaponClose, focus: new THREE.Vector3(1.45, 1.65, -.25),
    geometry: value => { geometries.add(value); return value; }, material: value => { materials.add(value); return value; },
    setEnvironment: (...value) => environments.push(value),
  });
  return { scene, stage, hero, heroSource, foe, foeSource, weaponClose, geometries, materials, environments, profile };
}
function objects(group) { const values = []; group.traverse(node => values.push(node)); return values; }
function pose(object) { return [...object.position, ...object.quaternion, ...object.scale]; }
function projected(object, camera) {
  object.updateWorldMatrix(true, true);
  const bounds = new THREE.Box3().setFromObject(object), p = new THREE.Vector3();
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z]) {
    p.set(x, y, z).project(camera); minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  return { minX, maxX, minY, maxY };
}
const cameraSignatures = new Set(), shapeSignatures = new Set(), environmentSignatures = new Set();
const results = [];
for (const kind of ['slash', 'smash', 'throw']) {
  const f = fixture(kind), { profile, stage, geometries, materials } = f;
  const nodes = objects(stage), oldGeometry = [...geometries], oldMaterials = [...materials];
  const original = objects(f.heroSource).map(pose), originalBoss = objects(f.foeSource).map(pose);
  const cameraAt = new THREE.Vector3(), aim = new THREE.Vector3(), camera = new THREE.PerspectiveCamera(50, 16 / 9, .1, 100);
  const shotSamples = [], phases = new Set(), shapes = [];
  const count = nodes.length;
  assert.ok(count < 230 && geometries.size < 35 && materials.size < 100, '每套使用有限舞台節點與共用幾何');
  for (let i = 0; i < 1000; i += 1) {
    const time = i / 1000 * 6.6;
    profile.update(time); phases.add(profile.phase(time));
    const fov = profile.poseCamera(time, cameraAt, aim, i % 2 ? 16 / 9 : .6);
    if (time < 5.05) assert.ok(Number.isFinite(fov) && fov > 25 && fov < 70);
    else assert.equal(fov, undefined, '交接後不覆寫共用尾段鏡頭');
    assert.ok([...cameraAt, ...aim].every(Number.isFinite));
    if (i % 100 === 0) shotSamples.push([...cameraAt, ...aim]);
    for (const node of nodes) {
      assert.ok(pose(node).every(Number.isFinite), `${kind} ${node.name} 轉換有效`);
      if (node.material) for (const mat of Array.isArray(node.material) ? node.material : [node.material]) assert.ok(Number.isFinite(mat.opacity));
    }
  }
  assert.deepEqual(objects(stage), nodes, '更新不新增節點');
  assert.deepEqual([...geometries], oldGeometry, '更新不新增幾何');
  assert.deepEqual([...materials], oldMaterials, '更新不新增材質');
  assert.deepEqual(objects(f.heroSource).map(pose), original, '只動主角複本');
  assert.deepEqual(objects(f.foeSource).map(pose), originalBoss, '只動 Boss 複本');
  assert.equal(profile.group.visible, false, '共用崩解尾段結束前移除近戰／投刃殘光');
  assert.ok(phases.size >= 6, '包含獨立的蓄勢、停頓、主擊與殘光段落');
  assert.ok(BOSS_MELEE_IMPACTS[kind] < 5.05);
  // 手動快照可跳時間，更新是絕對時間取樣，不能依賴上一格位置。
  profile.update(2.3); const expected = nodes.map(pose); profile.update(4.7); profile.update(.2); profile.update(2.3);
  assert.deepEqual(nodes.map(pose), expected, '同秒數重播產生相同姿態');
  profile.update(5.049); const actors = [f.hero, f.foe, f.weaponClose].map(pose), envCount = f.environments.length;
  const bones = objects(f.hero).filter(node => node.isBone).map(pose);
  profile.update(5.1); profile.update(5.8);
  assert.deepEqual([f.hero, f.foe, f.weaponClose].map(pose), actors, '5.05秒後保留共用尾段的角色控制權');
  assert.deepEqual(objects(f.hero).filter(node => node.isBone).map(pose), bones);
  assert.equal(f.environments.length, envCount, '5.05秒後不搶背景設定');
  for (const geometry of geometries) {
    assert.ok([...geometry.attributes.position.array].every(Number.isFinite));
    assert.ok(Number.isFinite(geometry.boundingSphere?.radius ?? 0));
  }
  for (const aspect of [16 / 9, .6]) for (const time of [1.2, 2.2, 4.7]) {
    profile.update(time); camera.aspect = aspect; camera.fov = profile.poseCamera(time, cameraAt, aim, aspect);
    camera.position.copy(cameraAt); camera.lookAt(aim); camera.updateProjectionMatrix(); camera.updateMatrixWorld(); stage.updateMatrixWorld(true);
    const rect = projected(f.foe, camera);
    assert.ok(rect.maxX - rect.minX < 1.75 && rect.maxY - rect.minY < 1.8, `${kind} ${time}s ${aspect} Boss 不能遮滿畫面 ${JSON.stringify(rect)}`);
    assert.ok(rect.minX > -1.3 && rect.maxX < 1.3 && rect.minY > -1.3 && rect.maxY < 1.3, `${kind} ${time}s ${aspect} Boss 輪廓須留在主擊構圖 ${JSON.stringify(rect)}`);
  }
  cameraSignatures.add(JSON.stringify(shotSamples));
  profile.group.traverse(node => { if (node.geometry) shapes.push([node.name, node.geometry.type, node.geometry.attributes.position.count]); });
  shapeSignatures.add(JSON.stringify(shapes)); environmentSignatures.add(JSON.stringify([...new Set(f.environments.map(value => value[0]))]));
  const identity = { slash: 'long-black-fractures', smash: 'colossal-hammer', throw: 'four-blade-rotor' }[kind];
  assert.ok(stage.getObjectByName(`c-boss-${kind}-${identity}`), `${kind} 核心形狀存在`);
  profile.update(.2); const armBefore = f.hero.getObjectByName('upperarmr').quaternion.clone();
  profile.update(3); assert.ok(armBefore.angleTo(f.hero.getObjectByName('upperarmr').quaternion) > .1, '主角手臂確實依武器動作，不全程垂手站著');
  if (kind === 'smash') for (const aspect of [16 / 9, .6]) {
    profile.update(3); camera.aspect = aspect; camera.fov = profile.poseCamera(3, cameraAt, aim, aspect);
    camera.position.copy(cameraAt); camera.lookAt(aim); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    const head = projected(stage.getObjectByName('c-boss-smash-hammer-face'), camera);
    assert.ok(head.maxY < .98 && head.minX > -1 && head.maxX < 1, `抬起的巨型錘頭不可因推近而裁掉 ${aspect} ${JSON.stringify(head)}`);
  }
  profile.update(4.8);
  assert.ok(stage.getObjectByName(`c-boss-${kind}-${identity}`).visible, '主擊後持續保留可辨識的輪廓');
  results.push({ kind, nodes: count, geometries: geometries.size, materials: materials.size, phases: phases.size, impact: profile.impactAt });
  for (const geometry of geometries) geometry.dispose(); for (const material of materials) material.dispose();
}
assert.equal(cameraSignatures.size, 3, '三種武器有不同鏡頭路徑');
assert.equal(shapeSignatures.size, 3, '三種武器有不同輪廓而非換色');
assert.equal(environmentSignatures.size, 3, '三種武器有不同背景舞台節奏');
console.log(JSON.stringify({ pass: true, checks: ['三套鏡頭／形狀／背景', '真Boss橫直構圖', '絕對時間可倒轉', '1000格固定資源', '複本骨架與5.05s控制交接'], results }, null, 2));
