// 乙（由甲代做外觀）：怪物的原創配件。
// 怪物本體是現成的模型檔，網格沒辦法改，所以替每種怪物掛上不同的角、護甲、尖刺、發光魔紋，
// 位置照模型原始大小（rawHeight 那一組單位）在站姿下算好，掛在骨頭上，跟著動畫動。
// 同一種怪物的配件幾何只算一次（快取），每隻怪物只建自己的材質，被打中閃色時才不會整群一起閃。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addMoreDetails } from './monster-gear-more.js';

const UP = new THREE.Vector3(0, 1, 0);
const CONE = new THREE.ConeGeometry(1, 1, 7);
const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL = new THREE.CylinderGeometry(1, 1, 1, 14);
const SPHERE = new THREE.SphereGeometry(1, 12, 9);
const DOME = new THREE.SphereGeometry(1, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2);
const TORUS = new THREE.TorusGeometry(1, 0.14, 8, 28);
const GEM = new THREE.OctahedronGeometry(1, 0);
const v = (x, y, z) => new THREE.Vector3(x, y, z);
const none = new THREE.Quaternion();
const quatOf = (dir) => new THREE.Quaternion().setFromUnitVectors(UP, dir.clone().normalize());

// 每種怪物的配件做法。part(骨頭, 形狀, 顏色, 位置, 朝向, 縮放, 是否發光)
const RECIPES = {
  // ── 骷髏戰士：角盔、背脊尖刺、疊片肩甲、胸甲加發光魔星、骷髏腰飾、膝刺、護腕 ──
  skeleton({ part, star }) {
    const IRON = 0x3b3944;
    const RUST = 0x7c4c36;
    const BONE = 0xded6bc;
    const BRASS = 0xa07c38;
    const GLOW = 0x7dffb0;
    // 頭盔兩側的彎角（分兩段，越到尖端越細）和頭頂的脊刺
    for (const sx of [-1, 1]) {
      part('head', CONE, BONE, v(sx * 0.62, 2.15, 0), quatOf(v(sx * 1.0, 0.55, 0)), [0.13, 0.5, 0.13]);
      part('head', CONE, BONE, v(sx * 0.98, 2.43, 0), quatOf(v(sx * 0.35, 1.0, 0)), [0.09, 0.42, 0.09]);
      part('head', CYL, BRASS, v(sx * 0.5, 2.07, 0), quatOf(v(sx * 1.0, 0.55, 0)), [0.15, 0.06, 0.15]);
    }
    for (let i = 0; i < 6; i += 1) {
      const z = 0.45 - i * 0.2;
      part('head', CONE, i % 2 ? RUST : IRON, v(0, 2.62 - Math.abs(i - 1.5) * 0.04, z), quatOf(v(0, 1, -0.18)), [0.08, 0.3 - i * 0.015, 0.08]);
    }
    // 面頰的發光裂紋
    part('head', BOX, GLOW, v(-0.2, 1.52, 0.31), none, [0.04, 0.2, 0.02], true);
    part('head', BOX, GLOW, v(0.2, 1.52, 0.31), none, [0.04, 0.2, 0.02], true);
    // 疊片肩甲（兩層，帶尖刺）
    for (const sx of [-1, 1]) {
      const bone = sx > 0 ? 'upperarml' : 'upperarmr';
      const d = v(sx * 0.7, 0.7, 0);
      for (let i = 0; i < 2; i += 1) {
        part(bone, DOME, i ? RUST : IRON, v(sx * (0.3 + i * 0.1), 1.2 - i * 0.12, 0), quatOf(d), [0.3 - i * 0.03, 0.2, 0.34 - i * 0.03]);
        part(bone, CYL, BRASS, v(sx * (0.3 + i * 0.1), 1.2 - i * 0.12, 0), quatOf(d), [0.31 - i * 0.03, 0.025, 0.35 - i * 0.03]);
      }
      part(bone, CONE, BONE, v(sx * 0.38, 1.46, 0), quatOf(d), [0.07, 0.32, 0.07]);
      // 護腕：鐵環加發光細線和外翻的尖刺
      const arm = sx > 0 ? 'lowerarml' : 'lowerarmr';
      part(arm, CYL, IRON, v(sx * 0.58, 1.1, 0), quatOf(v(sx, 0, 0)), [0.14, 0.22, 0.14]);
      part(arm, CYL, GLOW, v(sx * 0.58, 1.1, 0), quatOf(v(sx, 0, 0)), [0.145, 0.03, 0.145], true);
      part(arm, CONE, BONE, v(sx * 0.58, 1.27, 0), none, [0.045, 0.2, 0.045]);
      // 膝護加尖刺
      const leg = sx > 0 ? 'lowerlegl' : 'lowerlegr';
      part(leg, DOME, IRON, v(sx * 0.17, 0.33, 0.14), quatOf(v(0, 0.2, 1)), [0.15, 0.1, 0.15]);
      part(leg, CONE, BONE, v(sx * 0.17, 0.33, 0.3), quatOf(v(0, 0, 1)), [0.045, 0.2, 0.045]);
    }
    // 胸甲：深鐵板、金邊，中央一顆發光魔星
    part('chest', BOX, IRON, v(0, 0.96, 0.25), none, [0.5, 0.58, 0.08]);
    part('chest', BOX, BRASS, v(0, 1.27, 0.25), none, [0.54, 0.05, 0.1]);
    part('chest', BOX, BRASS, v(0, 0.66, 0.25), none, [0.54, 0.05, 0.1]);
    star('chest', v(0, 0.96, 0.3), 0.17, GLOW);
    // 腰間的三顆小骷髏
    for (const [x, y, z] of [[0, 0.58, 0.26], [-0.24, 0.55, 0.2], [0.24, 0.55, 0.2]]) {
      part('hips', SPHERE, BONE, v(x, y, z), none, [0.1, 0.09, 0.1]);
      part('hips', BOX, 0x15121a, v(x - 0.035, y + 0.015, z + 0.085), none, [0.03, 0.03, 0.02]);
      part('hips', BOX, 0x15121a, v(x + 0.035, y + 0.015, z + 0.085), none, [0.03, 0.03, 0.02]);
    }
  },

  // ── 飛蟲：頭冠尖刺、獠牙、金屬腹節環、翅刃、尾針、背上魔星 ──
  flyer({ part, star }) {
    const GOLD = 0xc99a2e;
    const DARK = 0x2a2230;
    const GLOW = 0xffb347;
    // 頭冠：一圈向後翹的尖刺
    for (let i = 0; i < 5; i += 1) {
      const a = (i - 2) * 0.42;
      part('Head', CONE, i % 2 ? GOLD : DARK, v(Math.sin(a) * 0.36, 2.78 + Math.cos(a) * 0.04, 0.2 - Math.abs(a) * 0.2), quatOf(v(Math.sin(a) * 0.6, 1, -0.4)), [0.07, 0.38 - Math.abs(a) * 0.12, 0.07]);
    }
    // 獠牙與觸角（觸角尖端發光）
    for (const sx of [-1, 1]) {
      part('Head', CONE, 0xf2ead2, v(sx * 0.2, 2.0, 0.5), quatOf(v(sx * 0.15, -1, 0.35)), [0.06, 0.34, 0.06]);
      part('Head', CYL, DARK, v(sx * 0.18, 2.85, 0.1), quatOf(v(sx * 0.3, 1, 0.25)), [0.025, 0.5, 0.025]);
      part('Head', SPHERE, GLOW, v(sx * 0.3, 3.1, 0.2), none, [0.07, 0.07, 0.07], true);
    }
    // 腹節環：三道黑金相間的護環
    for (let i = 0; i < 3; i += 1) {
      part('Body1', CYL, i % 2 ? DARK : GOLD, v(0, 1.58 + i * 0.22, -0.03), none, [0.58 + i * 0.05, 0.06, 0.62 + i * 0.05]);
    }
    // 尾針：往後下方伸出，尖端發光
    part('Body1', CONE, DARK, v(0, 1.2, -0.68), quatOf(v(0, -0.7, -1)), [0.14, 0.7, 0.14]);
    part('Body1', CONE, GLOW, v(0, 0.88, -1.0), quatOf(v(0, -0.7, -1)), [0.07, 0.3, 0.07], true);
    // 翅膀邊緣的刀刃
    for (const s of ['L', 'R']) {
      const sx = s === 'L' ? 1 : -1;
      for (let i = 0; i < 3; i += 1) {
        part(`Wing${i + 2}${s}`, BOX, i % 2 ? GOLD : DARK, v(sx * (1.1 + i * 0.28), 1.86 - i * 0.22, -0.4), quatOf(v(sx * 0.4, -1, 0)), [0.05, 0.36, 0.04]);
      }
    }
    // 背上的發光魔星
    star('Torso', v(0, 2.0, -0.73), 0.2, GLOW, Math.PI);
  },

  // ── 幽靈：頭上的角與光環、胸前魔星、手腕鎖鏈環、肩上的鬼火、環繞身體的符文圈 ──
  ghost({ part, star }) {
    const SPIRIT = 0x9a6cff;
    const CYAN = 0x6ff0ff;
    const BONE = 0xe8e0f4;
    for (const sx of [-1, 1]) {
      part('Head', CONE, SPIRIT, v(sx * 0.38, 2.75, 0.05), quatOf(v(sx * 0.7, 1, 0)), [0.1, 0.55, 0.1], true);
      part('Head', CONE, CYAN, v(sx * 0.62, 3.1, 0.05), quatOf(v(sx * 0.35, 1, 0)), [0.06, 0.4, 0.06], true);
    }
    part('Head', TORUS, CYAN, v(0, 3.15, 0.05), quatOf(v(0, 1, 0)).multiply(new THREE.Quaternion().setFromAxisAngle(v(1, 0, 0), Math.PI / 2)), [0.5, 0.5, 0.5], true);
    star('Torso', v(0, 1.5, 0.28), 0.22, CYAN);
    for (const s of ['L', 'R']) {
      const sx = s === 'L' ? 1 : -1;
      part(`LowerArm${s}`, TORUS, SPIRIT, v(sx * 1.1, 0.98, -0.07), quatOf(v(sx, -0.5, 0)), [0.2, 0.2, 0.2], true);
      part(`Shoulder${s}`, CONE, CYAN, v(sx * 0.36, 1.78, -0.12), none, [0.12, 0.42, 0.12], true);
      part(`Shoulder${s}`, CONE, SPIRIT, v(sx * 0.5, 1.7, -0.12), quatOf(v(sx, 1, 0)), [0.08, 0.3, 0.08], true);
      part(`UpperArm${s}`, SPHERE, BONE, v(sx * 0.42, 1.6, 0.05), none, [0.09, 0.09, 0.09]);
    }
    // 繞著身體的符文圈（一圈小方塊，像飄浮的符文碑）
    for (let i = 0; i < 10; i += 1) {
      const a = (i / 10) * Math.PI * 2;
      part('Torso', BOX, i % 2 ? SPIRIT : CYAN, v(Math.cos(a) * 1.0, 1.0 + (i % 3) * 0.08, -0.25 + Math.sin(a) * 1.0), quatOf(v(Math.cos(a), 0.2, Math.sin(a))), [0.1, 0.22, 0.05], true);
    }
  },

  // ── 綠團子：背上的毒晶、頭頂尖刺、牙齒、發光膿包 ──
  blob({ part, star }) {
    const TOX = 0x74ff7c;
    const DEEP = 0x1f5a2c;
    const TEETH = 0xf4f0d8;
    for (let i = 0; i < 5; i += 1) {
      const a = (i - 2) * 0.5;
      const h = 0.7 + (i % 2) * 0.35;
      part('Head2', CONE, TOX, v(Math.sin(a) * 0.55, 1.35 + h * 0.4, -0.55 + Math.cos(a) * 0.1), quatOf(v(Math.sin(a) * 0.7, 1, -0.6)), [0.13, h, 0.13], true);
    }
    for (let i = 0; i < 3; i += 1) {
      part('Head3', CONE, DEEP, v((i - 1) * 0.28, 1.78, 0.05), none, [0.09, 0.4 - Math.abs(i - 1) * 0.1, 0.09]);
    }
    // 牙齒：嘴巴那一圈上下各一排
    for (let i = 0; i < 7; i += 1) {
      const t = (i - 3) / 3;
      const x = t * 0.5;
      const z = 1.0 + (1 - Math.abs(t)) * 0.1;
      part('Head', CONE, TEETH, v(x, 0.9, z), quatOf(v(0, -1, 0.15)), [0.045, 0.16, 0.045]);
      part('Head', CONE, TEETH, v(x, 0.68, z), quatOf(v(0, 1, 0.15)), [0.04, 0.13, 0.04]);
    }
    // 膿包（發光的小球）
    for (const [x, y, z, r] of [[-0.8, 0.7, 0.6, 0.14], [0.85, 0.95, 0.35, 0.12], [-0.6, 1.3, 0.55, 0.1], [0.5, 1.5, 0.5, 0.11], [0.0, 0.35, 1.0, 0.1]]) {
      part('Head', SPHERE, TOX, v(x, y, z), none, [r, r, r], true);
    }
    star('Head2', v(0, 1.05, -1.0), 0.2, TOX, Math.PI);
  },
};

// 魔星：一個發光的五芒星（五條交叉的細光條）加中央一點亮光
function starParts(part, bone, center, size, color, flip = 0) {
  const points = Array.from({ length: 5 }, (_, i) => {
    const a = Math.PI / 2 + (i * 4 * Math.PI) / 5;
    return [Math.cos(a), Math.sin(a)];
  });
  for (let i = 0; i < 5; i += 1) {
    const [ax, ay] = points[i];
    const [bx, by] = points[(i + 1) % 5];
    const mx = (ax + bx) / 2;
    const my = (ay + by) / 2;
    const length = Math.hypot(bx - ax, by - ay);
    const angle = Math.atan2(by - ay, bx - ax);
    const q = new THREE.Quaternion().setFromAxisAngle(v(0, 0, 1), angle);
    if (flip) q.premultiply(new THREE.Quaternion().setFromAxisAngle(v(0, 1, 0), flip));
    const offset = v(mx * size, my * size, 0);
    if (flip) offset.applyAxisAngle(v(0, 1, 0), flip);
    part(bone, BOX, color, center.clone().add(offset), q, [length * size, size * 0.09, size * 0.06], true);
  }
  part(bone, GEM, color, center, none, [size * 0.16, size * 0.16, size * 0.1], true);
}

const plans = new Map(); // 種類 → { boneName, glow, geometry }[]

function buildPlan(type, rest) {
  const recipe = RECIPES[type];
  if (!recipe) return [];
  rest.updateMatrixWorld(true);
  const bones = new Map();
  rest.traverse((o) => { if (o.isBone) bones.set(o.name, o); });
  const groups = new Map();
  const matrix = new THREE.Matrix4();
  const inverse = new THREE.Matrix4();
  const one = new THREE.Vector3(1, 1, 1);
  function part(boneName, geometry, color, position, quaternion, scale, glow = false) {
    const bone = bones.get(boneName);
    if (!bone) throw new Error(`怪物 ${type} 缺少骨頭：${boneName}`);
    const key = `${boneName}|${glow}`;
    if (!groups.has(key)) groups.set(key, { boneName, glow, geometries: [] });
    const piece = geometry.toNonIndexed();
    piece.deleteAttribute('uv');
    piece.applyMatrix4(matrix.compose(position, quaternion, new THREE.Vector3(...scale)));
    piece.applyMatrix4(inverse.copy(bone.matrixWorld).invert());
    const tint = new THREE.Color(color);
    const count = piece.attributes.position.count;
    piece.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [tint.r, tint.g, tint.b]).flat(), 3));
    groups.get(key).geometries.push(piece);
  }
  void one;
  const star = (boneName, center, size, color, flip = 0) => starParts(part, boneName, center, size, color, flip);
  recipe({ part, star });
  // 第二層細節（護甲片、鎖鏈、爪子、昆蟲腿等）放在另一個檔案
  addMoreDetails(type, { part, star, S: { CONE, BOX, CYL, SPHERE, DOME, TORUS, GEM, v, quatOf, none } });
  return [...groups.values()].map(({ boneName, glow, geometries }) => ({ boneName, glow, geometry: mergeGeometries(geometries, false) }));
}

// 替一隻怪物掛上配件。rest 是沒動過的原始模型（取站姿用），model 是這一隻自己的複製品。
// 回傳這隻怪物專屬的材質（要加進受擊閃色的清單）。
export function addMonsterGear(type, rest, model) {
  if (!plans.has(type)) plans.set(type, buildPlan(type, rest));
  const materials = [];
  const solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.12 });
  solid.userData.baseEmissive = { color: solid.emissive.clone(), intensity: solid.emissiveIntensity };
  materials.push(solid);
  const glow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  for (const { boneName, glow: isGlow, geometry } of plans.get(type)) {
    const bone = model.getObjectByName(boneName);
    if (!bone) continue;
    const mesh = new THREE.Mesh(geometry, isGlow ? glow : solid);
    mesh.name = `配件-${type}-${boneName}${isGlow ? '-發光' : ''}`;
    mesh.castShadow = !isGlow;
    mesh.frustumCulled = false;
    bone.add(mesh);
  }
  return materials;
}
