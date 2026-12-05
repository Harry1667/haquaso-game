// 山的場景細節（花、果子、遺跡碎片、餘燼、外緣岩塊……）。
// 全部走 mountain-art.js 的批次畫法（batch.add / batch.solid），不另外建一個一個的 Mesh。
// 位置用自己的固定亂數，每次重新整理都一樣；不影響 mountain-art.js 原本那串亂數。
import * as THREE from 'three';
import { toonMaterial } from './toon.js';

// ───────────── 搖動材質（花、草、垂藤共用，全部在顯示卡上算，不花 CPU） ─────────────
const swayTime = { value: 0 };

// 回傳一個會隨風擺動的卡通材質。越靠近形狀頂端擺得越多；whole 是整顆一起晃（花朵的花瓣）。
export function createSway(geometry, { amp = 0.08, speed = 2, whole = false } = {}) {
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const material = toonMaterial();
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
        void main() {`)
      .replace('#include <project_vertex>', `
        vec4 mvPosition = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
          vec3 swayOrigin = instanceMatrix[3].xyz;
        #else
          vec3 swayOrigin = vec3(0.0);
        #endif
        float swayWeight = ${whole ? '1.0' : 'pow(clamp((position.y - uSwayRange.x) / uSwayRange.y, 0.0, 1.0), 1.6)'};
        float swayPhase = uSwayTime * uSwaySpeed + swayOrigin.x * 0.45 + swayOrigin.z * 0.37;
        // 主要的來回擺動，加一點快一點的陣風
        mvPosition.x += (sin(swayPhase) + 0.3 * sin(swayPhase * 2.3 + 1.7)) * uSwayAmp * swayWeight;
        mvPosition.z += cos(swayPhase * 0.8) * uSwayAmp * 0.6 * swayWeight;
        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;`);
  };
  material.customProgramCacheKey = () => `sway-${whole ? 'whole' : 'blade'}`;
  return material;
}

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

// ───────────── 植被：越靠平台邊緣越茂密、越高 ─────────────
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

function addVegetation(ctx, tier, style) {
  const { batch, geo: { STONE, LEAVES, STEM, SPIRE }, random } = ctx;
  const pickOne = (list) => list[Math.floor(random() * list.length)];
  const flowerStalk = createSway(STEM, { amp: 0.07, speed: 2.1 });
  const flowerHead = createSway(STONE, { amp: 0.07, speed: 2.1, whole: true });
  const bladeMat = createSway(SPIRE, { amp: 0.11, speed: 2.4 });
  const fernMat = createSway(SPIRE, { amp: 0.05, speed: 1.6 });
  const reedStalk = createSway(STEM, { amp: 0.17, speed: 1.5 });
  const reedHead = createSway(STONE, { amp: 0.17, speed: 1.5, whole: true });
  const bushMat = createSway(LEAVES, { amp: 0.035, speed: 1.3 });

  // 貼地的深綠草皮：先鋪在邊緣，讓地面本身也有深淺
  for (let i = 0; i < style.groundCover; i += 1) {
    const spot = pickEdgeBiased(ctx, tier, 3);
    if (!spot) continue;
    const [x, y, z, , edge] = spot;
    const r = 0.8 + random() * 1.4 + edge;
    batch.add(LEAVES, pickOne(style.cover), [x, y + 0.01, z], [r, 0.06, r * 0.8], [0, random() * 6, 0],
      undefined, false);
  }

  // 草叢：每叢 4 到 7 片葉，邊緣的叢又高又密
  for (let i = 0; i < style.clumps; i += 1) {
    const spot = pickEdgeBiased(ctx, tier, 2.2);
    if (!spot) continue;
    const [x, y, z, , edge] = spot;
    const height = 0.28 + 0.5 * random() + 1.15 * edge ** 2 * (0.6 + 0.7 * random());
    const blades = 4 + Math.floor(random() * 3 + edge * 2);
    for (let b = 0; b < blades; b += 1) {
      const a = random() * Math.PI * 2;
      const spread = 0.08 + random() * 0.2;
      const h = height * (0.7 + random() * 0.55);
      batch.add(SPIRE, pickOne(style.greens),
        [x + spread * Math.cos(a), y + h * 0.47, z + spread * Math.sin(a)],
        [0.1 + 0.05 * random(), h, 0.07], [0, a, (random() - 0.5) * 0.5], bladeMat, false);
    }
  }

  // 蕨葉：一把扁長的葉片，從中心向外斜著散開，中外圈才有
  for (let i = 0; i < style.ferns; i += 1) {
    const spot = pickEdgeBiased(ctx, tier, 2.5);
    if (!spot || spot[4] < 0.45) continue;
    const [x, y, z, , edge] = spot;
    const len = 0.55 + 0.4 * random() + 0.35 * edge;
    const fronds = 5 + Math.floor(random() * 3);
    for (let f = 0; f < fronds; f += 1) {
      const a = f * Math.PI * 2 / fronds + random() * 0.4;
      const lean = 0.95 + random() * 0.25;
      batch.add(SPIRE, pickOne(style.ferns2), [x + Math.cos(a) * len * 0.26, y + len * 0.33, z + Math.sin(a) * len * 0.26],
        [0.2, len, 0.03], [0, -a + Math.PI / 2, -lean], fernMat, false);
    }
  }

  // 芒草穗：細細的高桿，頂端一顆淺色穗，只長在最外圈
  for (let i = 0; i < style.reeds; i += 1) {
    const spot = pickEdgeBiased(ctx, tier, 4);
    if (!spot || spot[4] < 0.7) continue;
    const [x, y, z, , edge] = spot;
    for (let k = 0; k < 3 + Math.floor(random() * 3); k += 1) {
      const rx = x + (random() - 0.5) * 0.7;
      const rz = z + (random() - 0.5) * 0.7;
      const h = 1.2 + random() * 0.9 + edge * 0.3;
      batch.add(STEM, style.reedStem, [rx, y + h / 2, rz], [0.022, h, 0.022], [0, 0, 0], reedStalk, false);
      batch.add(STONE, style.reedHead, [rx, y + h, rz], [0.085, 0.3, 0.085], [0, 0, 0], reedHead, false);
    }
  }

  // 花叢：越往外越多，外圈的花桿也比較高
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
      const h = 0.35 + random() * 0.3 + edge * 0.45 * random();
      batch.add(STEM, style.stem, [fx, y + h / 2, fz], [0.026, h, 0.026], [0, 0, 0], flowerStalk, false);
      batch.add(STONE, style.center, [fx, y + h + 0.02, fz], [0.065, 0.05, 0.065], [0, 0, 0], flowerHead, false);
      for (let p = 0; p < 5; p += 1) {
        const pa = p * Math.PI * 2 / 5 + i;
        batch.add(STONE, color, [fx + 0.105 * Math.cos(pa), y + h, fz + 0.105 * Math.sin(pa)],
          [0.085, 0.04, 0.085], [0, pa, 0], flowerHead, false);
      }
    }
  }

  // 灌木：中間只有零星小的，邊緣又大又多，三顆球疊成一叢
  for (let i = 0; i < style.bushes; i += 1) {
    const spot = pickEdgeBiased(ctx, tier, 2, { pad: 0.5 });
    if (!spot) continue;
    const [bx, y, bz, , edge] = spot;
    const size = 0.4 + random() * 0.35 + 0.95 * edge ** 1.5 * random();
    for (const [dx, dz, k, color] of [[0, 0, 1, style.bush[0]], [0.5, 0.2, 0.72, style.bush[1]],
      [-0.38, 0.32, 0.66, style.bush[2]]]) {
      batch.add(LEAVES, color, [bx + dx * size, y + size * k * 0.52, bz + dz * size],
        [size * k, size * k * 0.74, size * k * 0.9], [0.1, random() * 6, 0.05], bushMat, false);
    }
  }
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
    bushes: 36, bush: [0x4d8c2c, 0x62a236, 0x75b53f],
  });
  return {
    update(dt, position, elapsed) {
      swayTime.value = elapsed;
    },
  };
}
