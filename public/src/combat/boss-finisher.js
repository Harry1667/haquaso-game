// 六種武器各有 Boss 長分鏡，最後共用熔渣魔岩甲崩解；只操作舞台複本。
import * as THREE from 'three';
import { createBossMeleeFinisher } from './boss-melee-finisher.js';
import { createBossRangedFinisher } from './boss-ranged-finisher.js';

const TAU = Math.PI * 2;
const clamp = (n) => Math.max(0, Math.min(1, n));
const ease = (n) => { const t = clamp(n); return t * t * (3 - 2 * t); };
const ROCK_NAMES = new Set(['熔爐胸甲', '腰部爐渣', '左胸岩板', '右胸岩板', '左腿', '右腿', '左岩足', '右岩足', '左肩甲', '右肩甲', '左前臂', '右前臂', '左熔岩拳', '右熔岩拳', '爐冠頭部']);
export const BOSS_FINISHER_IMPACT = 5.05;

function radialCracks() {
  const positions = [], indices = [];
  for (let i = 0; i < 14; i += 1) {
    const first = positions.length / 3;
    for (let n = 0; n <= 8; n += 1) {
      const t = n / 8, angle = i / 14 * TAU + Math.sin(n * 2.3 + i) * 0.045;
      const r = 0.45 + t * (6.1 + i % 3 * 0.4), width = 0.045 + (1 - t) * 0.23;
      for (const side of [-1, 1]) positions.push(Math.cos(angle) * r - Math.sin(angle) * width * side, 0, Math.sin(angle) * r + Math.cos(angle) * width * side);
      if (n < 8) { const k = first + n * 2; indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices); geo.computeBoundingSphere(); return geo;
}

export function createBossFinisher({ kind, stage, focus, foe, hero, weaponClose, dome, geometry, material }) {
  const group = new THREE.Group(); group.name = 'c-boss-finisher-overload'; stage.add(group);
  const center = focus.clone();
  const furnace = foe?.getObjectByName('弱點熔爐');
  if (furnace) { stage.updateMatrixWorld(true); furnace.getWorldPosition(center); stage.worldToLocal(center); }
  group.position.copy(center);
  const glow = (color, opacity = 1) => material(new THREE.MeshBasicMaterial({ color, opacity, transparent: true,
    depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false, toneMapped: false }));
  const stone = material(new THREE.MeshStandardMaterial({ color: 0x3d3032, roughness: 0.9, metalness: 0.1,
    emissive: 0xff4512, emissiveIntensity: 0.3, transparent: true, depthWrite: false, fog: false }));
  const paleStone = material(new THREE.MeshStandardMaterial({ color: 0x735045, roughness: 0.9, metalness: 0.05,
    emissive: 0xf35b17, emissiveIntensity: 0.22, transparent: true, depthWrite: false, fog: false }));
  function mesh(name, geo, mat, parent = group) {
    const node = new THREE.Mesh(geo, mat); node.name = `c-boss-finisher-${name}`; parent.add(node); return node;
  }
  const coreGeo = geometry(new THREE.IcosahedronGeometry(0.48, 1));
  const core = mesh('exposed-furnace-core', coreGeo, glow(0xffce64));
  const coreEdge = mesh('core-armature', geometry(new THREE.IcosahedronGeometry(0.61, 0)),
    material(new THREE.MeshBasicMaterial({ color: 0xff7629, transparent: true, opacity: 0.9, wireframe: true, fog: false, toneMapped: false })));
  const light = new THREE.PointLight(0xff6c23, 0, 16, 2); light.name = 'c-boss-finisher-core-light'; group.add(light);

  const floor = new THREE.Group(); floor.name = 'c-boss-finisher-ground'; floor.position.set(center.x, 0.07, center.z); stage.add(floor);
  const ash = mesh('scorched-ground', geometry(new THREE.CircleGeometry(4.3, 64)),
    material(new THREE.MeshBasicMaterial({ color: 0x100a0c, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, fog: false })), floor);
  ash.rotation.x = -Math.PI / 2;
  const cracks = mesh('radial-ground-fracture', geometry(radialCracks()), glow(0xff5b16, 0), floor); cracks.position.y = 0.04;
  const pressure = Array.from({ length: 3 }, (_, i) => {
    const node = mesh(`ground-pressure-ring-${i}`, geometry(new THREE.RingGeometry(i === 0 ? 0.76 : 0.88, 1, 80)), glow(i === 0 ? 0xffd88c : 0xff4e10), floor);
    node.rotation.x = -Math.PI / 2; node.position.y = 0.06 + i * 0.05; return node;
  });
  const rockGeo = geometry(new THREE.IcosahedronGeometry(1, 0));
  const rubble = new THREE.InstancedMesh(rockGeo, stone, 48); rubble.name = 'c-boss-finisher-secondary-rubble'; rubble.frustumCulled = false; stage.add(rubble);
  const sparks = new THREE.InstancedMesh(geometry(new THREE.OctahedronGeometry(1, 0)), glow(0xffb94f), 72);
  sparks.name = 'c-boss-finisher-embers'; sparks.frustumCulled = false; stage.add(sparks);
  const slabs = Array.from({ length: 8 }, (_, i) => mesh(`raised-crater-slab-${i}`, rockGeo, paleStone, floor));
  const dummy = new THREE.Object3D();
  let portraitLayout = false;
  const pieces = [];
  if (foe) {
    stage.updateMatrixWorld(true);
    const selected = [];
    foe.traverse((node) => { if (ROCK_NAMES.has(node.name)) selected.push(node); });
    for (const [i, node] of selected.entries()) {
      // attach 只操作已複製的骨架／岩甲，維持出鏡時姿態，再從各岩甲局部座標崩開。
      foe.attach(node);
      const mats = []; node.traverse((child) => { if (child.material) mats.push(...(Array.isArray(child.material) ? child.material : [child.material])); });
      const base = node.position.clone();
      const outward = new THREE.Vector3(base.x, (base.y - 2.1) * 0.35, base.z + Math.sin(i * 2.4) * 0.8);
      if (outward.lengthSq() < 0.05) outward.set(Math.cos(i * 2.4), 0.3, Math.sin(i * 2.4));
      outward.normalize();
      pieces.push({ node, base, quaternion: node.quaternion.clone(), scale: node.scale.clone(), outward, materials: mats, release: 5.08 + i % 5 * 0.025 });
    }
  }

  const domain = new THREE.Group(); domain.name = 'c-boss-domain'; stage.add(domain);
  const domainFloor = mesh('domain-floor', geometry(new THREE.CircleGeometry(22, 80)),
    material(new THREE.MeshBasicMaterial({ color: 0x121b2c, side: THREE.DoubleSide, fog: false, toneMapped: false })), domain);
  domainFloor.rotation.x = -Math.PI / 2; domainFloor.position.y = -0.08;
  const horizonGeometry = geometry(new THREE.RingGeometry(11.8, 12, 96));
  const horizons = Array.from({ length: 3 }, (_, i) => {
    const node = mesh(`domain-horizon-${i}`, horizonGeometry, glow(0x33465c, 0.25), domain);
    node.rotation.x = -Math.PI / 2; node.position.y = -0.025 + i * 0.025; node.scale.setScalar(0.6 + i * 0.45); return node;
  });
  const palettes = [];
  for (const actor of [hero, foe]) for (const mat of actor?.userData.finisherMaterials || [])
    palettes.push({ mat, color: mat.color?.clone(), emissive: mat.emissive?.clone(), intensity: mat.emissiveIntensity });
  const environments = { night: [0x080d19, 0x121b2c, 0x33465c], white: [0xa7a6a7, 0x817d83, 0x2d2732],
    void: [0x100b20, 0x1e1730, 0x655180], storm: [0x123039, 0x13252e, 0x4b8b8f],
    gold: [0x3d2b18, 0x594326, 0xaf8040], steel: [0x0b1828, 0x142838, 0x507d9a] };
  function setEnvironment(mode, silhouette = 0) {
    const values = environments[mode] || environments.night;
    if (dome) dome.material.color.setHex(values[0]); domainFloor.material.color.setHex(values[1]);
    for (const node of horizons) node.material.color.setHex(values[2]);
    stage.userData.environment = mode; stage.userData.silhouette = silhouette;
    for (const p of palettes) {
      if (p.color) p.mat.color.copy(p.color).multiplyScalar(1 - silhouette * 0.94);
      if (p.emissive) { p.mat.emissive.copy(p.emissive); p.mat.emissiveIntensity = p.intensity * (1 - silhouette); }
    }
  }
  const creator = ['magic', 'bow', 'gun'].includes(kind) ? createBossRangedFinisher : createBossMeleeFinisher;
  const weaponScene = creator({ kind, stage, foe, hero, weaponClose, focus, geometry, material, setEnvironment });
  function phase(t) {
    if (t < BOSS_FINISHER_IMPACT) return weaponScene.phase(t);
    if (t < BOSS_FINISHER_IMPACT + 0.055) return 'impact';
    if (t < 5.6) return 'core-break';
    if (t < 6.65) return 'embers';
    return 'return';
  }
  function poseCamera(t, cameraAt, aim, aspect) {
    portraitLayout = aspect < 0.8;
    if (t < BOSS_FINISHER_IMPACT) return weaponScene.poseCamera(t, cameraAt, aim, aspect);
    const u = ease((t - 5.2) / 1.45), age = Math.max(0, t - 5.35);
    const kick = t >= 5.35 && age < 0.3 ? Math.cos(age * 61) * Math.exp(-age * 13) * 0.08 : 0;
    cameraAt.set(0.7 + kick * 0.4, 2.8 + u * 0.9 + kick, 9.4 + u * 1.1 + (portraitLayout ? 3 : 0));
    aim.set(0.8 + (portraitLayout ? 0.6 : 0), 1.25 - u * 0.25, 0);
    return 55 + u * 2;
  }
  function set(node, opacity) { node.visible = opacity > 0.001; node.material.opacity = Math.max(0, opacity); }
  function updateCollapse(t) {
    const overload = 0;
    const fall = ease((t - 5.35) / 0.8), after = Math.max(0, t - 5.35);
    const fade = 1 - ease((t - 6) / 0.65);
    const pulse = 0;
    group.position.y = center.y - fall * 0.9;
    core.visible = coreEdge.visible = t >= 5.05 && t < 5.85;
    core.scale.setScalar(t < 5.35 ? 0.9 - ease((t - 5.05) / 0.3) * 0.65 : 0.25 + ease(after / 0.3) * 1.4);
    core.rotation.set(t * 0.6, t * 0.9, 0.2); core.material.opacity = 0.72;
    coreEdge.scale.setScalar(0.75 + overload * 0.85 + pulse * 0.55); coreEdge.rotation.set(-t * 0.35, t * 0.5, t * 0.2);
    light.intensity = t < 0.6 ? 0 : t < 5.05 ? 8 + overload * 26 + pulse * 32 : Math.max(0, 58 * (1 - after / 0.85));
    if (hero) {
      hero.position.set(portraitLayout ? -0.85 : -2.15, 0, 1.5);
      hero.rotation.set(0, 0.55, 0);
    }
    if (weaponClose) { weaponClose.visible = t < 0.65; weaponClose.rotation.y = t * 0.4; }
    if (foe) {
      foe.position.y = -fall * 0.08; foe.rotation.z = -fall * 0.08;
      if (!pieces.length) {
        foe.position.y = -fall * 0.8;
        for (const m of foe.userData.finisherMaterials) m.opacity = m.userData.finisherOpacity * fade;
      }
      for (const [i, piece] of pieces.entries()) {
        const separation = ease((t - piece.release) / 0.65), spread = separation * (0.55 + i % 3 * 0.18) + pulse * 0.22;
        piece.node.position.copy(piece.base).addScaledVector(piece.outward, spread);
        piece.node.position.y += overload * Math.sin(t * 8 + i) * 0.025 + separation * 0.35;
        piece.node.quaternion.copy(piece.quaternion);
        piece.node.rotateX(separation * (i % 2 ? 0.2 : -0.2)); piece.node.rotateZ(separation * (i % 2 ? -0.24 : 0.24));
        if (t >= 5.35) {
          const outward = fall * (0.45 + i % 4 * 0.2);
          piece.node.position.addScaledVector(piece.outward, outward);
          const ground = 0.18 + i % 3 * 0.16;
          piece.node.position.y = THREE.MathUtils.lerp(piece.node.position.y, ground, fall);
          if (after > 0) piece.node.position.y += Math.abs(Math.sin(after * (8 + i % 3))) * Math.exp(-after * 5) * 0.32;
          piece.node.rotateX(fall * (i % 2 ? 0.8 : -0.7)); piece.node.rotateZ(fall * 0.4);
        }
        for (const mat of piece.materials) {
          mat.opacity = mat.userData.finisherOpacity * fade;
          if (mat.emissive && mat.userData.baseEmissive?.intensity > 0.3) {
            mat.emissive.setHex(0xff561b); mat.emissiveIntensity = (0.7 + overload * 0.8 + pulse * 0.7) * fade;
          }
        }
      }
    }
    const impact = t >= 5.35;
    set(ash, impact ? 0.8 * fade : 0); ash.scale.setScalar(0.4 + ease(after / 0.6) * 0.6);
    set(cracks, impact ? (1 - ease(after / 1.8)) : 0); cracks.scale.setScalar(0.3 + ease(after / 0.28) * 0.7);
    for (let i = 0; i < pressure.length; i += 1) {
      const age = after - i * 0.13;
      pressure[i].scale.setScalar(0.75 + Math.max(0, age) * (8.5 - i * 0.7));
      set(pressure[i], impact && age >= 0 ? (1 - ease(age / 1.05)) * (0.85 - i * 0.15) : 0);
    }
    for (let i = 0; i < slabs.length; i += 1) {
      const angle = i / slabs.length * TAU, rise = impact ? Math.sin(clamp(after / 0.85) * Math.PI) : 0;
      slabs[i].visible = impact && fade > 0; slabs[i].position.set(Math.cos(angle) * (2 + after * 0.25), rise * 0.6 + 0.08, Math.sin(angle) * (2 + after * 0.25));
      slabs[i].rotation.set(0.1 + rise * 0.45, angle, rise * 0.22); slabs[i].scale.set(0.6, 0.12 + rise * 0.4, 0.4);
    }
    stone.opacity = paleStone.opacity = fade;
    rubble.visible = t >= 2 && fade > 0;
    sparks.visible = t >= 0.8 && t < 6.65; sparks.material.opacity = 0.8 * fade;
    for (let i = 0; i < rubble.count; i += 1) {
      const angle = i * 2.399963, born = 5.35 + i % 8 * 0.025;
      const age = Math.max(0, t - born), active = t >= born;
      const r = 0.8 + Math.min(age, 1.7) * (0.9 + i % 4 * 0.28);
      const y = Math.max(0.12, center.y + age * (2.3 + i % 3 * 0.6) - age * age * 2.9);
      dummy.position.set(center.x + Math.cos(angle) * r, y, center.z + Math.sin(angle) * r);
      dummy.rotation.set(age * 1.8, angle + age, age * 0.9); const scale = active ? 0.08 + i % 4 * 0.035 : 0;
      dummy.scale.set(scale * 1.3, scale, scale); dummy.updateMatrix(); rubble.setMatrixAt(i, dummy.matrix);
    }
    for (let i = 0; i < sparks.count; i += 1) {
      const angle = i * 2.399963, born = i % 12 / 12 * 1.1;
      const age = t < 5.05 ? (Math.max(0, t - 0.8) + born) % 1.4 : after + born * 0.35;
      const r = t < 5.05 ? 0.4 + age * (0.5 + overload) : 0.4 + age * (2.7 + i % 3);
      const y = t < 5.05 ? center.y + age * 1.3 : Math.max(0.08, age * (4 + i % 5 * 0.45) - age * age * 4);
      dummy.position.set(center.x + Math.cos(angle) * r, y, center.z + Math.sin(angle) * r);
      dummy.rotation.set(angle, t + i, angle * 0.5); const scale = (1 - clamp(age / (t < 5.05 ? 1.4 : 1.8))) * 0.028;
      dummy.scale.set(scale, scale * 3.4, scale); dummy.updateMatrix(); sparks.setMatrixAt(i, dummy.matrix);
    }
    if (rubble.visible) rubble.instanceMatrix.needsUpdate = true;
    if (sparks.visible) sparks.instanceMatrix.needsUpdate = true;
  }
  function update(t) {
    if (t < BOSS_FINISHER_IMPACT) {
      group.visible = floor.visible = rubble.visible = sparks.visible = false;
      weaponScene.update(t); return;
    }
    // 絕對時間交接，預覽跳到尾段也會先取得同一個攻擊結束姿態。
    weaponScene.update(BOSS_FINISHER_IMPACT - 0.0001);
    weaponScene.update(t);
    setEnvironment(t < 5.6 ? 'void' : 'night');
    group.visible = floor.visible = true;
    updateCollapse(t);
  }
  return { group, instanced: [...weaponScene.instanced, rubble, sparks], phase, poseCamera, update, impactAt: BOSS_FINISHER_IMPACT,
    returnAt: 6.65, returnDuration: 0.65, pieceCount: pieces.length,
    impactBackground: weaponScene.impactBackground || 'rgba(5,8,15,.65)' };
}
