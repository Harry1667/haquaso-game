// 山的場景細節（花、果子、遺跡碎片、餘燼、外緣岩塊……）。
// 全部走 mountain-art.js 的批次畫法（batch.add / batch.solid），不另外建一個一個的 Mesh。
// 位置用自己的固定亂數，每次重新整理都一樣；不影響 mountain-art.js 原本那串亂數。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toonMaterial } from './toon.js';
import { addRuinsDecor } from './mountain-ruins.js';
import { addBridgeDecor } from './mountain-bridge.js';
import { addArenaDecor, createRuneHalo } from './mountain-arena.js';
import { createBackdrop } from './mountain-backdrop.js';
import { addCliffsAndIslets } from './mountain-cliffs.js';

// ───────────── 搖動材質（花、草、垂藤、樹冠共用，全部在顯示卡上算，不花 CPU） ─────────────
const swayTime = { value: 0 };

// 回傳一個會隨風擺動的材質。越靠近形狀頂端擺得越多；whole 是整顆一起晃（花瓣、樹冠）。
// gradient 是 [底部色彩倍率, 頂端色彩倍率]（各三個數字），讓每一片葉子由下往上漸變。
// basic 為 true 時做成自己會發亮的材質（不受光照）。
export function createSway(geometry, { amp = 0.08, speed = 2, whole = false, basic = false, gradient = null, leaf = false } = {}) {
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const material = basic ? new THREE.MeshBasicMaterial({ toneMapped: false }) : toonMaterial();
  // leaf：葉片是單面薄片，要雙面都看得到，並吃每片葉子自己的頂點顏色（明暗不同）
  if (leaf) {
    material.side = THREE.DoubleSide;
    material.vertexColors = true;
  }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSwayTime = swayTime;
    shader.uniforms.uSwayAmp = { value: amp };
    shader.uniforms.uSwaySpeed = { value: speed };
    shader.uniforms.uSwayRange = { value: new THREE.Vector2(min.y, Math.max(0.001, max.y - min.y)) };
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `uniform float uSwayTime;
        uniform float uSwayAmp;
        uniform float uSwaySpeed;
        uniform vec2 uSwayRange;
        varying float vSwayH;
        void main() {`)
      .replace('#include <project_vertex>', `
        vec4 mvPosition = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
          vec3 swayOrigin = instanceMatrix[3].xyz + modelMatrix[3].xyz;
        #else
          vec3 swayOrigin = modelMatrix[3].xyz;
        #endif
        float swayHeight = clamp((position.y - uSwayRange.x) / uSwayRange.y, 0.0, 1.0);
        vSwayH = swayHeight;
        float swayWeight = ${whole ? '1.0' : 'pow(swayHeight, 1.6)'};
        float swayPhase = uSwayTime * uSwaySpeed + swayOrigin.x * 0.45 + swayOrigin.z * 0.37;
        // 主要的來回擺動，加一點快一點的陣風
        mvPosition.x += (sin(swayPhase) + 0.3 * sin(swayPhase * 2.3 + 1.7)) * uSwayAmp * swayWeight;
        mvPosition.z += cos(swayPhase * 0.8) * uSwayAmp * 0.6 * swayWeight;
        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;`);
    if (gradient) {
      shader.uniforms.uGradLow = { value: new THREE.Vector3(...gradient[0]) };
      shader.uniforms.uGradHigh = { value: new THREE.Vector3(...gradient[1]) };
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', `uniform vec3 uGradLow;
          uniform vec3 uGradHigh;
          varying float vSwayH;
          void main() {`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          diffuseColor.rgb *= mix(uGradLow, uGradHigh, vSwayH);`);
    }
  };
  material.customProgramCacheKey = () => `sway-${whole ? 'whole' : 'blade'}-${basic ? 'basic' : 'toon'}-${gradient ? 'grad' : 'flat'}-${leaf ? 'leaf' : 'solid'}`;
  return material;
}

// ───────────── 葉片形狀（啟動時算一次，之後全部用批次畫） ─────────────
function paint(geometry, shade, hue = [1, 1, 1]) {
  const count = geometry.attributes.position.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    colors[i * 3] = shade * hue[0];
    colors[i * 3 + 1] = shade * hue[1];
    colors[i * 3 + 2] = shade * hue[2];
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

function triangles(points) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
  geometry.computeVertexNormals();
  return geometry;
}

// 一片對折的菱形葉子，根在原點，長 L 往 +Y 伸出
function leafShape(L, W) {
  const base = [0, 0, 0];
  const left = [-W / 2, L * 0.45, L * 0.1];
  const right = [W / 2, L * 0.45, L * 0.1];
  const tip = [0, L, L * 0.02];
  return triangles([base, right, left, left, right, tip]);
}

// 一團樹葉／灌木：中間一顆暗色小核，外面三層共 26 片單獨的葉子往四面八方伸出，每片明暗不同
function buildLeafy() {
  const random = makeRandom(31337);
  const parts = [];
  const core = new THREE.IcosahedronGeometry(0.7, 0);
  core.deleteAttribute('uv');
  parts.push(paint(core, 0.5, [0.95, 1, 0.9]));
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const roll = new THREE.Quaternion();
  const position = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const unit = new THREE.Vector3(1, 1, 1);
  const count = 26;
  for (let i = 0; i < count; i += 1) {
    const y = 1 - 2 * (i + 0.5) / count;
    const ring = Math.sqrt(1 - y * y);
    const a = i * 2.39996;
    const normal = new THREE.Vector3(ring * Math.cos(a), y, ring * Math.sin(a));
    const layer = i % 3;
    const L = [0.55, 0.72, 0.9][layer] * (0.85 + 0.3 * random());
    const leaf = leafShape(L, L * (0.6 + 0.25 * random()));
    dir.copy(normal).add(new THREE.Vector3(0, 0.3 + 0.15 * layer, 0)).normalize();
    position.copy(normal).multiplyScalar(0.58 + 0.1 * layer);
    quat.setFromUnitVectors(_upAxis, dir).multiply(roll.setFromAxisAngle(_upAxis, random() * 6.28));
    leaf.applyMatrix4(matrix.compose(position, quat, unit));
    const shade = 0.82 + 0.45 * random() + 0.22 * normal.y + 0.1 * layer;
    parts.push(paint(leaf, shade, [0.94 + 0.1 * random(), 1, 0.84 + 0.12 * random()]));
  }
  return mergeGeometries(parts);
}

// 一片彎彎的草葉：底在原點，往上到 1，尖端往 +Z 彎
function buildBlade() {
  const rows = 4;
  const edge = (i) => {
    const t = i / rows;
    const half = 0.5 * (1 - t ** 1.3);
    return [[-half, t, 0.3 * t * t], [half, t, 0.3 * t * t]];
  };
  const points = [];
  for (let i = 0; i < rows - 1; i += 1) {
    const [l0, r0] = edge(i);
    const [l1, r1] = edge(i + 1);
    points.push(l0, r0, l1, r0, r1, l1);
  }
  const [l, r] = edge(rows - 1);
  points.push(l, r, [0, 1, 0.3]);
  return paint(triangles(points), 1, [1, 1, 1]);
}

// 一片蕨葉：中軸往上微彎，兩側各十對往外下垂的小葉
function buildFrond() {
  const points = [];
  const spine = (t) => [0, t, 0.18 * t * t];
  for (let k = 0; k < 10; k += 1) {
    const t = (k + 0.5) / 10;
    const len = 0.34 * (1 - t) ** 0.75 + 0.04;
    for (const side of [-1, 1]) {
      const a = spine(t - 0.05);
      const b = spine(t + 0.05);
      points.push(side > 0 ? [a, b, [len, t + 0.07, 0.18 * t * t - 0.06]] : [b, a, [-len, t + 0.07, 0.18 * t * t - 0.06]]);
    }
  }
  return paint(triangles(points.flat()), 1, [1, 1, 1]);
}

const _upAxis = new THREE.Vector3(0, 1, 0);
// 花瓣：只有六邊形一片，平放在地面方向，比小球省很多面
export const PETAL = paint(new THREE.CircleGeometry(1, 6).rotateX(-Math.PI / 2), 1);
// 一片平放的落葉
export const FALLEN = paint(leafShape(0.36, 0.24).rotateX(-Math.PI / 2), 1);
export const LEAFY = buildLeafy();
export const BLADE = buildBlade();
export const FROND = buildFrond();

// ───────────── 哪裡可以放東西 ─────────────
function distanceToPolyline(points, x, z) {
  let best = Infinity;
  for (let i = 1; i < points.length; i += 1) {
    const [ax, az] = points[i - 1];
    const [bx, bz] = points[i];
    const dx = bx - ax;
    const dz = bz - az;
    const t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    best = Math.min(best, Math.hypot(x - (ax + t * dx), z - (az + t * dz)));
  }
  return best;
}

// 回傳 allowed(層, x, z, { solid, pad })：這個位置能不能放東西。
// 純裝飾（花、碎磚）只躲開入口、爐子、步道和既有障礙；會擋人的（solid）還要躲開出生點、
// 石階／岩壁／跳台前後的通道，山頂還要讓出魔王周圍的繞行路線。
function makeRules({ zones, forges, entries, trails, groundHeight, obstacles, stairs, wall, launch }) {
  const lanes = [
    (x, z) => z < -9 && Math.abs(x - stairs.x) < stairs.width / 2 + 2,
    (x, z) => (z > -31 && Math.abs(x - stairs.x) < stairs.width / 2 + 2)
      || (z < -41 && Math.abs(x - wall.x) < wall.width / 2 + 2.2),
    (x, z) => (z > -58 && Math.abs(x - wall.x) < wall.width / 2 + 2)
      || (z < -66 && Math.abs(x - launch.x) < launch.width / 2 + 2.2),
    (x, z) => z > -105 && Math.abs(x - launch.x) < launch.width / 2 + 3,
  ];
  return (tier, x, z, { solid = false, pad = 0 } = {}) => {
    const zone = zones[tier];
    if (groundHeight(x, z) !== zone.center.y) return false;
    if (Math.hypot(x - entries[tier].x, z - entries[tier].z) < 3.7 + pad) return false;
    const forge = forges[tier];
    if (Math.hypot(x - forge.x, z - forge.z) < (solid ? 4.2 : 2.0) + pad) return false;
    for (const o of obstacles) {
      if (Math.hypot(x - o.x, z - o.z) < o.r + (solid ? 1.2 : 0.15) + pad) return false;
    }
    for (const trail of trails) {
      if (trail.tier !== tier) continue;
      if (distanceToPolyline(trail.points, x, z) < trail.half * (solid ? 1.6 : 1.15) + (solid ? 1.2 : 0.25)) return false;
    }
    if (solid) {
      if (zone.spawns.some((s) => Math.hypot(s.x - x, s.z - z) < 1.8)) return false;
      if (lanes[tier](x, z)) return false;
      // 山頂：魔王站在平台中央，繞行路線在半徑 7.6 公尺以內，大件的東西只放外圈
      if (tier === 3 && Math.hypot(x - zone.center.x, z - zone.center.z) < 7.6) return false;
    }
    return true;
  };
}

function makeRandom(seed) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

// 在某一層找一個合法位置，找不到回傳 null。rMin、rMax 是平台半徑的比例。
function pick(ctx, tier, rMin, rMax, rule) {
  const { zones, random, allowed } = ctx;
  const { x, y, z } = zones[tier].center;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const angle = random() * Math.PI * 2;
    const r = zones[tier].radius * (rMin + random() * (rMax - rMin));
    const px = x + r * Math.cos(angle);
    const pz = z + r * Math.sin(angle);
    if (allowed(tier, px, pz, rule)) return [px, y, pz, angle];
  }
  return null;
}

// ───────────── 植被：越靠平台邊緣越茂密、越高；起點附近壓低 ─────────────
// 在一層裡找一個「越往外越容易被選中」的位置。bias 越大越集中在邊緣。
// 回傳 [x, y, z, 角度, 外圍程度 0（中心）到 1（邊緣）]，找不到回傳 null。
function pickEdgeBiased(ctx, tier, bias, rule) {
  const { zones, random, allowed } = ctx;
  const { x, y, z } = zones[tier].center;
  const R = zones[tier].radius;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const angle = random() * Math.PI * 2;
    const r = R * 1.05 * random() ** (1 / (2 + bias));
    const px = x + r * Math.cos(angle);
    const pz = z + r * Math.sin(angle);
    if (allowed(tier, px, pz, rule)) return [px, y, pz, angle, Math.min(1, r / R)];
  }
  return null;
}

const SWAY_SOFT = [[0.6, 0.66, 0.5], [1.18, 1.14, 0.8]]; // 葉片：根部深綠、尖端偏亮黃綠

function addVegetation(ctx, tier, style) {
  const { batch, entries, geo: { STONE, LEAVES, STEM, SPIRE, GLOW }, random } = ctx;
  const pickOne = (list) => list[Math.floor(random() * list.length)];
  const mix = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();
  // 離入口越近，高的植物越矮；1 表示離得夠遠、不受影響
  const far = (x, z) => THREE.MathUtils.smoothstep(Math.hypot(x - entries[tier].x, z - entries[tier].z), 4, 13);

  const flowerStalk = createSway(STEM, { amp: 0.07, speed: 2.1, gradient: [[0.7, 0.85, 0.6], [1.15, 1.1, 0.85]] });
  const flowerHead = createSway(STONE, { amp: 0.07, speed: 2.1, whole: true });
  const petalMat = createSway(PETAL, { amp: 0.07, speed: 2.1, whole: true, leaf: true });
  const bulbHead = createSway(STONE, { amp: 0.07, speed: 2.1, whole: true, basic: true });
  const bladeMat = createSway(BLADE, { amp: 0.11, speed: 2.4, gradient: SWAY_SOFT, leaf: true });
  const fernMat = createSway(FROND, { amp: 0.05, speed: 1.6, gradient: SWAY_SOFT, leaf: true });
  const reedStalk = createSway(STEM, { amp: 0.17, speed: 1.5, gradient: [[0.8, 0.85, 0.6], [1.2, 1.15, 0.9]] });
  const reedHead = createSway(STONE, { amp: 0.17, speed: 1.5, whole: true });
  const bushMat = createSway(LEAFY, { amp: 0.035, speed: 1.3, gradient: [[0.62, 0.7, 0.7], [1.2, 1.15, 0.85]], leaf: true });

  // 貼地的深綠草皮：先鋪在邊緣，讓地面本身也有深淺
  for (let i = 0; i < style.groundCover; i += 1) {
    const spot = pickEdgeBiased(ctx, tier, 3);
    if (!spot) continue;
    const [x, y, z, , edge] = spot;
    const r = 0.8 + random() * 1.4 + edge;
    batch.add(LEAVES, pickOne(style.cover), [x, y + 0.01, z], [r, 0.06, r * 0.8], [0, random() * 6, 0],
      undefined, false);
  }

  // 草叢：每叢 7 到 10 片彎曲的草葉，內圈高、外圈矮，外圈的葉尖往外彎，邊緣的叢又高又密
  for (let i = 0; i < style.clumps; i += 1) {
    const spot = pickEdgeBiased(ctx, tier, 2.2);
    if (!spot) continue;
    const [x, y, z, , edge] = spot;
    const height = (0.28 + 0.5 * random() + 1.15 * edge ** 2 * (0.6 + 0.7 * random())) * (0.35 + 0.65 * far(x, z));
    const blades = 7 + Math.floor(random() * 4 + edge * 3);
    for (let b = 0; b < blades; b += 1) {
      const a = random() * Math.PI * 2;
      const layer = b / blades;
      const spread = 0.04 + layer * 0.32;
      const h = height * (1.2 - 0.6 * layer) * (0.75 + random() * 0.4);
      batch.add(BLADE, pickOne(style.greens), [x + spread * Math.cos(a), y, z + spread * Math.sin(a)],
        [0.1 + 0.08 * random(), h, h * 0.6], [0, Math.PI / 2 - a, (random() - 0.5) * 0.35 + layer * 0.3], bladeMat, false);
    }
  }

  // 蕨：每株 5 到 7 片有一對對小葉的蕨葉，從中心向外斜著散開，大小錯落，中外圈才有
  for (let i = 0; i < style.ferns; i += 1) {
    const spot = pickEdgeBiased(ctx, tier, 2.5);
    if (!spot || spot[4] < 0.45 || far(spot[0], spot[2]) < 0.3) continue;
    const [x, y, z, , edge] = spot;
    const len = (0.7 + 0.5 * random() + 0.4 * edge) * (0.6 + 0.4 * far(x, z));
    const fronds = 5 + Math.floor(random() * 3);
    for (let f = 0; f < fronds; f += 1) {
      const a = f * Math.PI * 2 / fronds + random() * 0.4;
      const size = len * (0.65 + 0.5 * random());
      batch.add(FROND, pickOne(style.ferns2), [x + Math.cos(a) * 0.08, y + 0.02, z + Math.sin(a) * 0.08],
        [size, size, size * 0.9], [0, -a, -(0.75 + random() * 0.45)], fernMat, false);
    }
  }

  // 芒草穗：細細的高桿，頂端一顆淺色穗，只長在最外圈，離起點太近的不長
  for (let i = 0; i < style.reeds; i += 1) {
    const spot = pickEdgeBiased(ctx, tier, 4);
    if (!spot || spot[4] < 0.7 || far(spot[0], spot[2]) < 0.85) continue;
    const [x, y, z, , edge] = spot;
    for (let k = 0; k < 3 + Math.floor(random() * 3); k += 1) {
      const rx = x + (random() - 0.5) * 0.7;
      const rz = z + (random() - 0.5) * 0.7;
      const h = 1.2 + random() * 0.9 + edge * 0.3;
      batch.add(STEM, style.reedStem, [rx, y + h / 2, rz], [0.022, h, 0.022], [0, 0, 0], reedStalk, false);
      if (k === 0) {
        for (let b = 0; b < 4; b += 1) {
          const la = b * 1.57 + random();
          batch.add(BLADE, pickOne(style.greens), [rx, y, rz], [0.11, 0.6 + 0.5 * random(), 0.35],
            [0, Math.PI / 2 - la, 0.15], bladeMat, false);
        }
      }
      batch.add(STONE, style.reedHead, [rx, y + h, rz], [0.085, 0.3, 0.085], [0, 0, 0], reedHead, false);
    }
  }

  // 小花叢：越往外越多，外圈的花桿也比較高
  for (let patch = 0; patch < style.patches; patch += 1) {
    const spot = pickEdgeBiased(ctx, tier, 1.2);
    if (!spot) continue;
    const [cx, y, cz, , edge] = spot;
    const color = style.petals[patch % style.petals.length];
    const count = 7 + Math.floor(random() * 6 + edge * 5);
    for (let i = 0; i < count; i += 1) {
      const a = random() * Math.PI * 2;
      const r = Math.sqrt(random()) * (1.1 + edge * 0.5);
      const fx = cx + r * Math.cos(a);
      const fz = cz + r * Math.sin(a);
      if (!ctx.allowed(tier, fx, fz)) continue;
      const h = (0.35 + random() * 0.3 + edge * 0.45 * random()) * (0.5 + 0.5 * far(fx, fz));
      batch.add(STEM, style.stem, [fx, y + h / 2, fz], [0.026, h, 0.026], [0, 0, 0], flowerStalk, false);
      for (let k = 0; k < 2; k += 1) {
        const la = random() * 6.28;
        batch.add(BLADE, pickOne(style.greens), [fx, y + 0.02, fz], [0.07, 0.22 + h * 0.25, 0.12],
          [0, Math.PI / 2 - la, 0.35], bladeMat, false);
      }
      batch.add(STONE, style.center, [fx, y + h + 0.02, fz], [0.065, 0.05, 0.065], [0, 0, 0], flowerHead, false);
      for (let p = 0; p < 5; p += 1) {
        const pa = p * Math.PI * 2 / 5 + i;
        batch.add(PETAL, color, [fx + 0.105 * Math.cos(pa), y + h, fz + 0.105 * Math.sin(pa)],
          [0.09, 1, 0.07], [0, -pa, 0.3], petalMat, false);
      }
    }
  }

  // 大朵的花：兩圈花瓣，外圈深、內圈淺，中心會發亮。離起點太近的不長
  for (let i = 0; i < style.blooms; i += 1) {
    const spot = pickEdgeBiased(ctx, tier, 1.6);
    if (!spot || far(spot[0], spot[2]) < 0.45) continue;
    const [x, y, z, , edge] = spot;
    const [deep, light] = pickOne(style.bloomColors);
    const h = (0.75 + random() * 0.5 + edge * 0.55) * (0.55 + 0.45 * far(x, z));
    batch.add(STEM, style.stem, [x, y + h / 2, z], [0.04, h, 0.04], [0, 0, 0], flowerStalk, false);
    for (let k = 0; k < 4; k += 1) {
      const la = k * 1.57 + 0.4;
      batch.add(BLADE, pickOne(style.greens), [x, y + h * (0.05 + 0.12 * k), z], [0.12, 0.35 + 0.1 * k, 0.22],
        [0, Math.PI / 2 - la, 0.6], bladeMat, false);
    }
    for (let p = 0; p < 8; p += 1) {
      const pa = p * Math.PI / 4;
      batch.add(PETAL, deep, [x + 0.2 * Math.cos(pa), y + h - 0.01, z + 0.2 * Math.sin(pa)],
        [0.17, 1, 0.1], [0, -pa, 0.35], petalMat, false);
    }
    for (let p = 0; p < 6; p += 1) {
      const pa = p * Math.PI / 3 + 0.5;
      batch.add(PETAL, light, [x + 0.115 * Math.cos(pa), y + h + 0.035, z + 0.115 * Math.sin(pa)],
        [0.1, 1, 0.07], [0, -pa, 0.5], petalMat, false);
    }
    batch.add(STONE, style.glowCenter, [x, y + h + 0.07, z], [0.07, 0.055, 0.07], [0, 0, 0], bulbHead, false);
  }

  // 穗狀花：細桿上疊七顆花球，由下往上顏色漸漸變淺
  for (let i = 0; i < style.spikes; i += 1) {
    const spot = pickEdgeBiased(ctx, tier, 1.8);
    if (!spot || far(spot[0], spot[2]) < 0.4) continue;
    const [x, y, z, , edge] = spot;
    const [deep, light] = pickOne(style.spikeColors);
    const h = (0.8 + random() * 0.7 + edge * 0.5) * (0.55 + 0.45 * far(x, z));
    batch.add(STEM, style.stem, [x, y + h / 2, z], [0.028, h, 0.028], [0, 0, 0], flowerStalk, false);
    for (let k = 0; k < 7; k += 1) {
      const t = k / 6;
      const r = 0.1 - 0.065 * t;
      const a = k * 2.4;
      batch.add(STONE, mix(deep, light, t), [x + 0.045 * Math.cos(a), y + h * 0.45 + k * h * 0.082, z + 0.045 * Math.sin(a)],
        [r, r * 0.9, r], [0, a, 0], flowerHead, false);
    }
  }

  // 發光花苞：細桿頂著一顆會發亮的圓球
  for (let i = 0; i < style.bulbs; i += 1) {
    const spot = pickEdgeBiased(ctx, tier, 1.5);
    if (!spot || far(spot[0], spot[2]) < 0.45) continue;
    const [x, y, z, , edge] = spot;
    const h = (0.5 + random() * 0.45 + edge * 0.4) * (0.55 + 0.45 * far(x, z));
    batch.add(STEM, style.stem, [x, y + h / 2, z], [0.022, h, 0.022], [0, 0, 0], flowerStalk, false);
    batch.add(STONE, pickOne(style.bulbColors), [x, y + h + 0.06, z], [0.095, 0.115, 0.095], [0, 0, 0], bulbHead, false);
  }

  // 蘑菇：一小簇三朵大小不同，有一部分會發亮
  for (let i = 0; i < style.mushrooms; i += 1) {
    const spot = pickEdgeBiased(ctx, tier, 1.2);
    if (!spot || spot[4] < 0.45 || far(spot[0], spot[2]) < 0.4) continue;
    const [x, y, z] = spot;
    const glowing = i % 3 === 0;
    const cap = glowing ? pickOne(style.bulbColors) : pickOne(style.capColors);
    for (let k = 0; k < 3; k += 1) {
      const a = k * 2.1 + i;
      const size = [1, 0.7, 0.5][k];
      const mx = x + 0.2 * k * Math.cos(a);
      const mz = z + 0.2 * k * Math.sin(a);
      batch.add(STEM, 0xf1e6cf, [mx, y + 0.11 * size, mz], [0.07 * size, 0.22 * size, 0.07 * size]);
      batch.add(STONE, cap, [mx, y + 0.25 * size, mz], [0.2 * size, 0.11 * size, 0.2 * size],
        [0, 0, 0], glowing ? GLOW : undefined, false);
      if (!glowing) {
        for (let d = 0; d < 3; d += 1) {
          const da = d * 2.1 + k;
          batch.add(STONE, 0xfff6e6, [mx + 0.09 * size * Math.cos(da), y + 0.32 * size, mz + 0.09 * size * Math.sin(da)],
            [0.028 * size, 0.02 * size, 0.028 * size], [0, 0, 0], undefined, false);
        }
      }
    }
  }

  // 灌木：中間只有零星小的，邊緣又大又多，三顆球疊成一叢，上面撒幾朵小花
  for (let i = 0; i < style.bushes; i += 1) {
    const spot = pickEdgeBiased(ctx, tier, 2, { pad: 0.5 });
    if (!spot) continue;
    const [bx, y, bz, , edge] = spot;
    const size = (0.4 + random() * 0.35 + 0.95 * edge ** 1.5 * random()) * (0.55 + 0.45 * far(bx, bz));
    for (const [dx, dz, k, color] of [[0, 0, 1, style.bush[0]], [0.5, 0.2, 0.72, style.bush[1]],
      [-0.38, 0.32, 0.66, style.bush[2]]]) {
      const r = size * k * 0.82;
      batch.add(LEAFY, color, [bx + dx * size, y + r * 0.62, bz + dz * size],
        [r, r * 0.85, r], [0, random() * 6, 0], bushMat, false);
    }
    if (i % 2 === 0) {
      const dot = pickOne(style.petals);
      for (let d = 0; d < 6; d += 1) {
        const a = random() * Math.PI * 2;
        const rr = random() * size * 0.7;
        batch.add(STONE, dot, [bx + rr * Math.cos(a), y + size * (0.55 + 0.3 * (1 - rr / size)), bz + rr * Math.sin(a)],
          [0.055, 0.04, 0.055], [0, 0, 0], undefined, false);
      }
    }
  }
}

// ───────────── 樹：彎曲的樹幹、往外伸的樹枝、漸變的樹葉 ─────────────
const TAPER = new THREE.CylinderGeometry(0.78, 1, 1, 7);
const TAPER_THIN = new THREE.CylinderGeometry(0.5, 1, 1, 5);
const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();

// 樹皮紋理：用程式畫一張灰階的直紋裂紋貼圖，乘上每根樹枝自己的顏色。左右、上下都接得起來。
function createBarkMaterial() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d');
  g.fillStyle = '#e8e8e8';
  g.fillRect(0, 0, size, size);
  const random = makeRandom(4242);
  const crack = (shade, alpha, width, count) => {
    for (let i = 0; i < count; i += 1) {
      const x0 = random() * size;
      const phase = random() * 6.28;
      const wave = 2 + random() * 3;
      const points = [];
      for (let y = 0; y <= size; y += 8) {
        const k = y === size ? 0 : y;
        points.push([x0 + Math.sin(k / size * Math.PI * 4 + phase) * wave, y]);
      }
      g.strokeStyle = `rgba(${shade},${shade},${shade},${alpha})`;
      g.lineWidth = width * (0.6 + random() * 0.9);
      for (const offset of [-size, 0, size]) {
        g.beginPath();
        points.forEach(([x, y], index) => (index ? g.lineTo(x + offset, y) : g.moveTo(x + offset, y)));
        g.stroke();
      }
    }
  };
  crack(235, 0.9, 5, 10); // 先鋪淺色的樹皮脊
  crack(95, 0.9, 2.4, 24); // 再畫深色的裂縫
  crack(60, 0.8, 1.2, 14);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.repeat.set(2, 2);
  const material = toonMaterial({ map: texture });
  material.userData.receiveShadow = true;
  return material;
}
let barkMaterial = null;

// 一段上粗下細（或下粗上細）的圓柱，從 a 連到 b。bottom 是 a 端的半徑。
// 兩端各多伸出一點點，和相鄰的樹枝互相重疊，轉彎處才不會有縫。
function limb(batch, geometry, a, b, bottom, color, solid = false) {
  barkMaterial ??= createBarkMaterial();
  _dir.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const length = _dir.length();
  _dir.normalize();
  _euler.setFromQuaternion(_quat.setFromUnitVectors(_up, _dir));
  const extra = length * 0.07;
  const position = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  const scale = [bottom, length + extra * 2, bottom];
  const rotation = [_euler.x, _euler.y, _euler.z];
  batch.add(geometry, color, position, scale, rotation, barkMaterial, true, solid ? 'solid' : '');
}

// 橘子的顏色：橘、深橘、亮橘、帶紅
const FRUIT = [0xff7a12, 0xff8f1f, 0xff6a0a, 0xffa02e, 0xe84a10];

const BARK = [[0x80583a, 0x9a6d47], [0x8f6844, 0xaa7c53], [0x73503a, 0x8f6648], [0x9a7452, 0xb48a62]];
// 樹葉由暗到亮五個顏色；每顆葉球再由下往上漸變
const FOLIAGE = [
  [0xb4400c, 0xd65a0e, 0xe8760f, 0xf79a1c, 0xffc23d],
  [0xa83a0a, 0xc94e0a, 0xdc6a0b, 0xf2891a, 0xffb12e],
];

// 四種體型：巨木（又高又粗、三層樹冠）、矮寬（橫向伸得很遠、扭曲）、細高、普通。
// h 高度倍率、r 樹幹粗細倍率、span 樹枝長度倍率、tMin 最低的枝從樹幹多高處伸出（比例）、tiers 疊幾層樹冠、curl 扭曲程度
const TREE_KINDS = {
  giant: { h: 1.9, r: 1.4, span: 1.35, branches: 8, tMin: 0.42, tiers: 3, curl: 2.2 },
  normal: { h: 1, r: 1, span: 1, branches: 6, tMin: 0.55, tiers: 1, curl: 1 },
  spread: { h: 0.8, r: 1.2, span: 1.55, branches: 7, tMin: 0.7, tiers: 2, curl: 2.8 },
  slender: { h: 1.55, r: 0.78, span: 0.8, branches: 6, tMin: 0.5, tiers: 2, curl: 1.4 },
};
// 每一層每棵樹的體型（照 trees 清單的順序）。巨木放在離步道遠的地方。
const TREE_PLAN = [
  ['giant', 'spread', 'giant', 'normal', 'slender', 'spread'],
  ['spread', 'slender', 'giant', 'giant', 'normal', 'giant', 'slender', 'spread', 'normal', 'slender', 'spread'],
];

export function buildTree(root, batch, geo, x, y, z, s, index, level) {
  const { STONE } = geo;
  const kind = TREE_KINDS[TREE_PLAN[level]?.[index] ?? 'normal'];
  const random = makeRandom(7919 + index * 131 + level * 977);
  const bark = BARK[Math.floor(random() * BARK.length)];
  // 粗壯的老樹：樹幹半徑是上一版的 1.6 倍左右，樹也略高一點，最低的橫枝才在頭頂以上
  const r0 = (0.5 + random() * 0.16) * s * kind.r;
  const height = (3.0 + random() * 0.9) * s * kind.h;
  const leanDir = random() * Math.PI * 2;
  const lean = (random() - 0.4) * 0.3 * kind.curl;
  const wobble = random() * 6;
  // 樹幹中心線：整體傾斜，再加明顯的 S 形彎曲
  const spine = (t) => [
    x + Math.cos(leanDir) * lean * height * t ** 1.3 + Math.sin(t * 4 + wobble) * 0.13 * s * kind.curl * t,
    y + height * t,
    z + Math.sin(leanDir) * lean * height * t ** 1.3 + Math.cos(t * 3.4 + wobble) * 0.13 * s * kind.curl * t,
  ];
  const radiusAt = (t) => r0 * 0.78 ** (t * 3);

  // 外擴的底座，加上幾條又粗又長、貼著地面伸出去的板根
  limb(batch, TAPER, [x, y - 0.05 * s, z], [x, y + 0.55 * s, z], r0 * 1.3, mix3(bark[0], 0.8));
  const roots = 5 + Math.floor(random() * 2);
  for (let i = 0; i < roots; i += 1) {
    const a = i * Math.PI * 2 / roots + random() * 0.6;
    const reach = (1.3 + random() * 0.8) * s;
    limb(batch, TAPER_THIN, [x + Math.cos(a) * 0.3 * s, y + 0.5 * s, z + Math.sin(a) * 0.3 * s],
      [x + Math.cos(a) * reach, y - 0.05 * s, z + Math.sin(a) * reach], r0 * 0.62, mix3(bark[0], 0.85));
  }
  // 樹幹三段，顏色由深到淺；下面兩段會擋人
  const trunkColors = [bark[0], mix3(bark[0], 1.12, bark[1]), bark[1]];
  for (let i = 0; i < 3; i += 1) {
    limb(batch, TAPER, spine(i / 3 + (i ? 0 : 0.05)), spine((i + 1) / 3), radiusAt(i / 3), trunkColors[i], i < 2);
  }
  // 樹瘤
  for (let i = 0; i < 3; i += 1) {
    const t = 0.15 + i * 0.22 + random() * 0.1;
    const [kx, ky, kz] = spine(t);
    const a = random() * Math.PI * 2;
    batch.add(STONE, mix3(bark[0], 0.7), [kx + Math.cos(a) * radiusAt(t) * 0.92, ky, kz + Math.sin(a) * radiusAt(t) * 0.92],
      [0.17 * s, 0.22 * s, 0.17 * s], [0.3, a, 0.2]);
  }

  // 樹枝：從樹幹中上段幾乎水平地伸出去，分三段慢慢往上翹，尾端分叉；樹葉長在枝尾
  const blobs = [];
  const branches = kind.branches + Math.floor(random() * 2);
  for (let j = 0; j < branches; j += 1) {
    const u = j / (branches - 1);
    const t = kind.tMin + (0.95 - kind.tMin) * u + (random() - 0.5) * 0.04;
    const start = spine(t);
    const az = leanDir + j * 2.4 + random() * 0.5;
    // 越低的枝越長、越水平（phi 是和垂直方向的夾角，1.57 是完全水平）
    const flat = 1.3 + 0.17 * (1 - u) * random();
    const length = (1.5 + random() * 0.7) * s * kind.span * (1.2 - 0.45 * u);
    const bottom = radiusAt(t) * 0.62;
    const points = [start];
    let phi = flat;
    let heading = az;
    for (let seg = 0; seg < 3; seg += 1) {
      const last = points[seg];
      const len = length * [0.9, 0.8, 0.6][seg];
      points.push([last[0] + Math.sin(phi) * Math.cos(heading) * len, last[1] + Math.cos(phi) * len,
        last[2] + Math.sin(phi) * Math.sin(heading) * len]);
      phi -= [0.12, 0.45, 0.4][seg];
      heading += (random() - 0.5) * 0.7;
    }
    const widths = [bottom, bottom * 0.62, bottom * 0.38];
    for (let seg = 0; seg < 3; seg += 1) limb(batch, TAPER_THIN, points[seg], points[seg + 1], widths[seg], bark[1]);
    // 從第二段中間分出一根斜向上的叉枝
    if (level === 1) {
      // 橘子用細蒂掛在枝上，不放進樹冠（樹冠淡出時果子不會浮在半空）
      for (let f = 0; f < 3; f += 1) {
        const base = points[1 + f];
        const fx = base[0] + (random() - 0.5) * 0.4 * s;
        const fz = base[2] + (random() - 0.5) * 0.4 * s;
        const fy = base[1] - (0.42 + random() * 0.3) * s;
        limb(batch, TAPER_THIN, [fx, base[1] - 0.04 * s, fz], [fx, fy + 0.1 * s, fz], 0.03 * s, 0x4f6b2a);
        batch.add(STONE, FRUIT[Math.floor(random() * FRUIT.length)], [fx, fy, fz],
          [0.2 * s, 0.19 * s, 0.2 * s], [random() * 3, random() * 3, random() * 3]);
      }
    }
    const fork = points[1];
    const forkTip = [fork[0] + Math.cos(heading + 1.1) * 0.9 * s, fork[1] + 0.95 * s, fork[2] + Math.sin(heading + 1.1) * 0.9 * s];
    limb(batch, TAPER_THIN, fork, forkTip, widths[1] * 0.6, bark[1]);
    blobs.push([forkTip, (0.7 + random() * 0.3) * s]);
    blobs.push([points[3], (1.0 + random() * 0.4) * s]);
    blobs.push([points[2], (0.75 + random() * 0.25) * s]);
  }
  const top = spine(1);
  blobs.push([[top[0], top[1] + 0.55 * s, top[2]], 1.3 * s]);
  blobs.push([[top[0] + 0.9 * s, top[1] + 0.1 * s, top[2] + 0.3 * s], 1.0 * s]);
  blobs.push([[top[0] - 0.85 * s, top[1] + 0.05 * s, top[2] - 0.4 * s], 1.0 * s]);
  // 疊層：每一層是繞著樹幹一圈攤開的葉盤，一層比一層高、一層比一層小
  for (let tier = 0; tier < kind.tiers; tier += 1) {
    const centre = spine(Math.min(1, 0.78 + 0.07 * tier));
    const reach = (1.5 + 0.8 * (kind.tiers - tier)) * s * kind.span;
    const count = 4 + tier;
    for (let i = 0; i < count; i += 1) {
      const a = i * Math.PI * 2 / count + tier * 0.9 + random() * 0.4;
      const d = reach * (0.7 + random() * 0.35);
      blobs.push([[centre[0] + Math.cos(a) * d, centre[1] + (0.2 + 0.55 * tier + (random() - 0.5) * 0.3) * s,
        centre[2] + Math.sin(a) * d], (0.85 + random() * 0.35) * s * (1 - 0.12 * tier)]);
    }
  }

  // 樹葉：一個樹冠一個 InstancedMesh，材質帶漸層和輕微擺動，擋到鏡頭時整團淡出
  const palette = FOLIAGE[level ? 1 : 0];
  const ys = blobs.map(([p]) => p[1]);
  const minY = Math.min(...ys);
  const rangeY = Math.max(...ys) - minY || 1;
  // 平常是不透明的（省效能）；被 fadeCanopies 淡出時才切成透明
  const material = createSway(LEAFY, { amp: 0.045, speed: 1.1, whole: true, gradient: [[0.78, 0.8, 0.86], [1.25, 1.15, 0.9]], leaf: true });
  const mesh = new THREE.InstancedMesh(LEAFY, material, blobs.length);
  const dummy = new THREE.Object3D();
  const centre = new THREE.Vector3();
  blobs.forEach(([p, r], i) => {
    dummy.position.set(p[0] - x, p[1] - y, p[2] - z);
    dummy.scale.set(r * 0.82, r * 0.5, r * 0.76);
    dummy.rotation.set((random() - 0.5) * 0.5, random() * 6, (random() - 0.5) * 0.5);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    const level01 = (p[1] - minY) / rangeY;
    const pickIndex = THREE.MathUtils.clamp(Math.floor(level01 * 4.6 + random() * 1.3 - 0.35), 0, palette.length - 1);
    mesh.setColorAt(i, new THREE.Color(palette[pickIndex]));
    centre.add(new THREE.Vector3(p[0], p[1], p[2]));
  });
  centre.divideScalar(blobs.length);
  const radius = Math.min(4.8 * s, Math.max(...blobs.map(([p, r]) => Math.hypot(p[0] - centre.x, p[2] - centre.z) + r * 0.55)));
  mesh.name = '樹冠';
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  root.add(mesh);
  return { mesh, center: centre, radius, trunkRadius: r0 * 1.05 };
}

// 把顏色乘上倍率；有第二個顏色時先往它靠攏一半
function mix3(color, factor, other) {
  const c = new THREE.Color(color);
  if (other !== undefined) c.lerp(new THREE.Color(other), 0.5);
  return c.multiplyScalar(factor).getHex();
}

// ───────────── 第二層：橘樹林的地面（落果、落葉堆、單片落葉） ─────────────
const LEAF_COLORS = [0xe8760f, 0xd65a0e, 0xf79a1c, 0xffc23d, 0xb4400c, 0xc9501a];

function addOrchard(ctx) {
  const { batch, geo: { STONE, LEAVES }, treeSpots, random, zones } = ctx;
  const pickOne = (list) => list[Math.floor(random() * list.length)];
  const ground = zones[1].center.y;
  const litter = createSway(FALLEN, { amp: 0, leaf: true });
  for (const tree of treeSpots.filter((t) => t.level === 1)) {
    // 樹下掉落的橘子
    for (let i = 0; i < 3 + Math.floor(random() * 3); i += 1) {
      const a = random() * Math.PI * 2;
      const d = (1.1 + random() * 2.4) * tree.s;
      const fx = tree.x + Math.cos(a) * d;
      const fz = tree.z + Math.sin(a) * d;
      if (!ctx.allowed(1, fx, fz)) continue;
      batch.add(STONE, pickOne(FRUIT), [fx, ground + 0.11, fz], [0.17, 0.15, 0.17],
        [random() * 3, random() * 3, random() * 3], undefined, false);
    }
    // 落葉堆：三團壓扁的葉球疊在一起
    for (let pile = 0; pile < 2; pile += 1) {
      const a = random() * Math.PI * 2;
      const d = (1.6 + random() * 2.6) * tree.s;
      const px = tree.x + Math.cos(a) * d;
      const pz = tree.z + Math.sin(a) * d;
      if (!ctx.allowed(1, px, pz, { pad: 0.4 })) continue;
      for (let k = 0; k < 3; k += 1) {
        const r = 0.5 + random() * 0.45;
        batch.add(LEAVES, pickOne(LEAF_COLORS), [px + (random() - 0.5) * 0.7, ground + 0.03, pz + (random() - 0.5) * 0.7],
          [r, 0.13 + random() * 0.07, r * 0.85], [0, random() * 6, 0], undefined, false);
      }
    }
    // 樹下散落的單片葉子
    for (let i = 0; i < 16; i += 1) {
      const a = random() * Math.PI * 2;
      const d = (0.8 + random() * 4) * tree.s;
      const lx = tree.x + Math.cos(a) * d;
      const lz = tree.z + Math.sin(a) * d;
      if (!ctx.allowed(1, lx, lz)) continue;
      const size = 0.8 + random() * 0.7;
      batch.add(FALLEN, pickOne(LEAF_COLORS), [lx, ground + 0.025 + random() * 0.03, lz], [size, 1, size],
        [0, random() * 6.28, (random() - 0.5) * 0.3], litter, false);
    }
  }
}

// ───────────── 飄落的葉子：第一、二層才有，只用 1 個物件 ─────────────
function createFallingLeaves(ctx) {
  const { root } = ctx;
  const COUNT = 16;
  const material = toonMaterial({ side: THREE.DoubleSide, vertexColors: true });
  const mesh = new THREE.InstancedMesh(FALLEN, material, COUNT);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.name = '飄落的葉子';
  root.add(mesh);
  const rand = makeRandom(8128);
  const seeds = Array.from({ length: COUNT }, (_, i) => {
    mesh.setColorAt(i, new THREE.Color(LEAF_COLORS[i % LEAF_COLORS.length]));
    return { x: rand() * 20, z: rand() * 20, start: rand() * 7, speed: 0.55 + rand() * 0.4, phase: rand() * 6.28, size: 1.1 + rand() * 0.7 };
  });
  const dummy = new THREE.Object3D();
  let baseY = 0;
  return (dt, position, elapsed, tier) => {
    mesh.visible = tier <= 1;
    if (!mesh.visible) return;
    baseY = THREE.MathUtils.damp(baseY, position.y, 2, dt);
    seeds.forEach((seed, i) => {
      const dx = ((seed.x - position.x) % 20 + 30) % 20 - 10;
      const dz = ((seed.z - position.z) % 20 + 30) % 20 - 10;
      const fall = (seed.start + elapsed * seed.speed) % 7;
      dummy.position.set(position.x + dx + Math.sin(elapsed * 0.9 + seed.phase) * 0.8,
        baseY + 7 - fall, position.z + dz + Math.cos(elapsed * 0.7 + seed.phase) * 0.8);
      dummy.rotation.set(Math.sin(elapsed * 2 + seed.phase) * 0.9, elapsed * 1.3 + seed.phase, Math.cos(elapsed * 1.7 + seed.phase) * 0.9);
      dummy.scale.setScalar(seed.size * Math.min(1, fall * 2, (7 - fall) * 2));
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
  };
}

// ───────────── 飄浮的小光點：每層顏色不同；山頂是往上飄的火星 ─────────────
function createMotes(ctx) {
  const { root, geo: { STONE }, zones } = ctx;
  const COUNT = 40;
  const palettes = [
    [0xfff2a8, 0xffc0e0, 0xd2ffa0], // 草地：花粉和螢光
    [0xffc060, 0xff9a40, 0xffe090], // 橘樹林：暖橘光點
    [0x9ff0ff, 0xd0b0ff, 0xb8ffe0], // 遺跡：幽藍幽紫
    [0xff7a30, 0xffb060, 0xff4a20], // 山頂：火星
  ];
  const mesh = new THREE.InstancedMesh(STONE, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), COUNT);
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.name = '飄浮光點';
  root.add(mesh);
  const rand = makeRandom(555);
  const seeds = Array.from({ length: COUNT }, () => ({
    x: rand() * 18, z: rand() * 18, rise: rand(), speed: 0.6 + rand() * 0.8, phase: rand() * 6.28, size: 0.022 + rand() * 0.022,
  }));
  const dummy = new THREE.Object3D();
  const colour = new THREE.Color();
  let shownTier = -1;
  let baseY = zones[0].center.y;
  return (dt, position, elapsed) => {
    const tier = position.y < 3 ? 0 : position.y < 9 ? 1 : position.y < 16 ? 2 : 3;
    if (tier !== shownTier) {
      shownTier = tier;
      seeds.forEach((_, i) => mesh.setColorAt(i, colour.set(palettes[tier][i % 3])));
      mesh.instanceColor.needsUpdate = true;
    }
    baseY = THREE.MathUtils.damp(baseY, position.y, 2, dt);
    seeds.forEach((seed, i) => {
      // 光點固定在世界裡，只是繞著主角附近 18 公尺的範圍循環出現
      const dx = ((seed.x - position.x) % 18 + 27) % 18 - 9;
      const dz = ((seed.z - position.z) % 18 + 27) % 18 - 9;
      let height;
      let life = 1;
      if (tier === 3) {
        const cycle = (seed.rise * 6 + elapsed * 1.1 * seed.speed) % 6;
        height = cycle;
        life = 1 - cycle / 6;
      } else {
        height = 0.5 + 1.6 * (0.5 + 0.5 * Math.sin(elapsed * 0.5 * seed.speed + seed.phase)) + seed.rise * 0.8;
        life = 0.7 + 0.3 * Math.sin(elapsed * 2 + seed.phase);
      }
      dummy.position.set(position.x + dx + Math.sin(elapsed * 0.7 + seed.phase) * 0.4, baseY + height,
        position.z + dz + Math.cos(elapsed * 0.6 + seed.phase) * 0.4);
      dummy.scale.setScalar(seed.size * Math.max(0.05, life) * (tier === 3 ? 1.3 : 1));
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
}

// ───────────── 對外：建立全部細節 ─────────────
export function buildDecor(layout) {
  const ctx = {
    ...layout,
    random: makeRandom(20261206),
    allowed: makeRules(layout),
  };
  addVegetation(ctx, 0, {
    groundCover: 46, cover: [0x4f8a28, 0x5f9c30, 0x447a24],
    clumps: 190, greens: [0x5c9a2b, 0x78b53a, 0x93c944, 0x4a8528],
    ferns: 46, ferns2: [0x3f7d2a, 0x4c8f30, 0x5da238],
    reeds: 46, reedStem: 0x9aa84a, reedHead: 0xefe0a8,
    patches: 30, petals: [0xf2608f, 0xfff1d6, 0xffd23c, 0xb48cff, 0xff8a3d, 0xf2608f], stem: 0x4e8c2a, center: 0xffc928,
    blooms: 26, glowCenter: 0xffe27a,
    bloomColors: [[0xff2f7a, 0xffb4d2], [0xff7b12, 0xffd88a], [0x7a4cff, 0xd8c6ff], [0x1fb8ff, 0xc2f1ff], [0xffd21f, 0xfff4b0]],
    spikes: 28, spikeColors: [[0x6a3cff, 0xe0cdff], [0xff3d8b, 0xffd0e4], [0x2a8cff, 0xc8e4ff]],
    bulbs: 22, bulbColors: [0x59f4ff, 0xff6ad8, 0xb6ff5a, 0xffe45a],
    mushrooms: 14, capColors: [0xe8483a, 0xff9a2a, 0xb04fd8],
    bushes: 36, bush: [0x4d8c2c, 0x62a236, 0x75b53f],
  });
  addVegetation(ctx, 1, {
    groundCover: 36, cover: [0x9a8a2e, 0xa8962f, 0x8a7d2a],
    clumps: 150, greens: [0xb8a83a, 0xd0b445, 0x9ca032, 0xc9a53a],
    ferns: 36, ferns2: [0x7d8f2e, 0x96a336, 0x6b8428],
    reeds: 30, reedStem: 0xc9a54a, reedHead: 0xffe2a0,
    patches: 22, petals: [0xff9a2a, 0xffd23c, 0xfff1d6, 0xff5a3a, 0xffb347], stem: 0x7a8a2a, center: 0xb8441a,
    blooms: 16, glowCenter: 0xffd27a,
    bloomColors: [[0xff6a14, 0xffd08a], [0xe8382a, 0xffb090], [0xffb01f, 0xfff0a8], [0xb83cff, 0xe8c4ff]],
    spikes: 16, spikeColors: [[0xff7a2a, 0xffd8b0], [0xe0402a, 0xffb8a0], [0xffa01f, 0xfff0b0]],
    bulbs: 16, bulbColors: [0xffb347, 0xff6a3a, 0xffe45a, 0xff9ad0],
    mushrooms: 12, capColors: [0xd65a1a, 0xe8a030, 0x9a4a28],
    bushes: 26, bush: [0x7d8a2c, 0x97a336, 0xb0b43f],
  });
  addOrchard(ctx);
  const updateRuins = addRuinsDecor(ctx, 2);
  addBridgeDecor(ctx);
  const updateArena = addArenaDecor(ctx);
  const updateHalo = createRuneHalo(ctx);
  addCliffsAndIslets(ctx);
  const updateBackdrop = createBackdrop(ctx);
  const updateMotes = createMotes(ctx);
  const updateLeaves = createFallingLeaves(ctx);
  return {
    update(dt, position, elapsed) {
      swayTime.value = elapsed;
      updateRuins(elapsed);
      updateArena(elapsed);
      updateHalo(elapsed, position);
      updateBackdrop(dt, position, elapsed);
      updateMotes(dt, position, elapsed);
      updateLeaves(dt, position, elapsed, position.y < 3 ? 0 : position.y < 9 ? 1 : position.y < 16 ? 2 : 3);
    },
  };
}
