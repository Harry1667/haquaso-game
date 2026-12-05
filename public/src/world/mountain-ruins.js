import * as THREE from 'three';
import { BLADE, FALLEN, createSway } from './mountain-decor.js';

// ───────────── 第三層：遺跡的細節 ─────────────
// 斷柱、倒下的柱子、殘破拱門、碎磚、鋪石、苔蘚、發光符文石。
// 全部走批次繪製，沒有新增任何獨立物件、沒有新增光源。
// 會擋人的（斷柱、符文石、拱門柱）都用 batch.solid，碰撞盒跟著實際形狀；純裝飾沒有碰撞。

const COLUMN = new THREE.CylinderGeometry(0.84, 1, 1, 9);
const DISC = new THREE.CylinderGeometry(1, 1, 1, 14);

const STONE_TONES = [0x6d5b78, 0x7a6785, 0x5e4f6b, 0x84708f];
const MOSS = [0x436d58, 0x4e7c62, 0x365d4c, 0x5a8a69];
const RUNE_COLORS = [0x7ff0ff, 0xc59bff, 0x8affd0];

// 兩種發光材質：符文（亮）和地面光圈（暗），update 時一起慢慢呼吸。
const RUNE_GLOW = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
const RING_GLOW = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
// 火把、火盆、提燈的火光：忽明忽暗
const FLAME_GLOW = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });

export function addRuinsDecor(ctx, tier) {
  const { batch, geo: { BOX, STONE, LEAVES }, zones, random, allowed, obstacles } = ctx;
  // 先蓋大型建築（有自己的亂數），柱子和符文石再填進剩下的空地
  const structures = addStructures(ctx, tier);
  const ground = zones[tier].center.y;
  const pickOne = (list) => list[Math.floor(random() * list.length)];
  // 圓盤周圍的一個位置：離中心 min~max 公尺
  const around = (cx, cz, min, max) => {
    const a = random() * Math.PI * 2;
    const d = min + random() * (max - min);
    return [cx + Math.cos(a) * d, cz + Math.sin(a) * d, a];
  };
  // 在這一層找一個能放「擋人的東西」的位置（只放外圈，留出中間的主要路線）
  const findSolid = (rMin, rMax, pad) => {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const [x, z, a] = around(zones[tier].center.x, zones[tier].center.z,
        zones[tier].radius * rMin, zones[tier].radius * rMax);
      if (allowed(tier, x, z, { solid: true, pad })) return [x, z, a];
    }
    return null;
  };
  // 這個位置在既有的柱子或大石附近嗎（碎磚堆會圍著它們）
  const anchors = obstacles.filter((o) => o.r > 0.3 && o.r < 1.3
    && Math.hypot(o.x - zones[tier].center.x, o.z - zones[tier].center.z) < zones[tier].radius);

  // 1. 斷柱：柱身分成幾節，節與節之間有一圈凸環；頂端有的完整、有的斷成斜口
  const columns = [];
  for (let i = 0; i < 9; i += 1) {
    const spot = findSolid(0.5, 1.0, 0.3);
    if (!spot) continue;
    const [x, z] = spot;
    const radius = 0.5 + random() * 0.22;
    const height = 1.3 + random() * 3.2;
    const tone = pickOne(STONE_TONES);
    const yaw = random() * 6;
    obstacles.push({ x, z, r: radius * 1.25 });
    columns.push({ x, z, radius, height, tone, yaw, intact: i % 3 === 0 });
    // 底座
    batch.solid(BOX, mix(tone, 0.82), [x, ground + 0.14, z], [radius * 2.7, 0.28, radius * 2.7], [0, yaw, 0]);
    const shaft = height - 0.28;
    batch.solid(COLUMN, tone, [x, ground + 0.28 + shaft / 2, z], [radius, shaft, radius], [0, yaw, 0]);
    // 節與節之間的凸環
    for (let k = 1; k < Math.floor(shaft / 0.95) + 1; k += 1) {
      batch.add(COLUMN, mix(tone, 1.12), [x, ground + 0.28 + k * 0.95, z], [radius * 1.16, 0.1, radius * 1.16], [0, yaw, 0]);
    }
    const top = ground + height;
    if (i % 3 === 0) {
      // 完整的柱頭
      batch.solid(BOX, mix(tone, 1.15), [x, top + 0.14, z], [radius * 2.8, 0.3, radius * 2.8], [0, yaw, 0]);
    } else {
      // 斷口：斜削的一塊碎片留在頂端，另一半掉在旁邊
      batch.add(BOX, mix(tone, 1.08), [x + radius * 0.2, top + 0.08, z], [radius * 1.1, 0.26, radius * 1.3],
        [0.35, yaw, 0.28]);
      const [fx, fz] = around(x, z, radius + 0.7, radius + 1.5);
      if (allowed(tier, fx, fz)) {
        batch.add(COLUMN, tone, [fx, ground + 0.22, fz], [radius * 0.95, 0.6 + random() * 0.4, radius * 0.95],
          [1.2 + random() * 0.4, random() * 6, 0]);
      }
    }
    // 垂在柱身上的藤蔓和苔蘚
    for (let v = 0; v < 3; v += 1) {
      const a = random() * 6.28;
      const len = 0.5 + random() * Math.min(1.4, height * 0.5);
      batch.add(BOX, pickOne(MOSS), [x + Math.cos(a) * radius * 0.95, top - len / 2 - 0.1, z + Math.sin(a) * radius * 0.95],
        [0.07, len, 0.07], [0, a, 0]);
    }
    for (let m = 0; m < 3; m += 1) {
      const a = random() * 6.28;
      batch.add(LEAVES, pickOne(MOSS), [x + Math.cos(a) * radius * 0.9, ground + 0.12 + random() * 0.5, z + Math.sin(a) * radius * 0.9],
        [0.2 + random() * 0.16, 0.12 + random() * 0.1, 0.2 + random() * 0.16], [0, a, 0], undefined, false);
    }
  }

  // 2. 倒下的柱子（躺在地上，比膝蓋稍高；主角可以跳過去）
  for (let i = 0; i < 4; i += 1) {
    const spot = findSolid(0.55, 1.0, 0.7);
    if (!spot) continue;
    const [x, z] = spot;
    const radius = 0.3 + random() * 0.1;
    const length = 2.2 + random() * 1.8;
    const tone = pickOne(STONE_TONES);
    const yaw = random() * Math.PI;
    obstacles.push({ x, z, r: Math.min(1.2, length * 0.4) });
    batch.solid(COLUMN, tone, [x, ground + radius * 0.92, z], [radius, length, radius], [0, yaw, Math.PI / 2]);
    // 躺著的柱子上的凸環和苔蘚
    for (const t of [-0.3, 0.12, 0.38]) {
      batch.add(COLUMN, mix(tone, 1.12), [x + Math.cos(yaw) * t * length, ground + radius * 0.92, z - Math.sin(yaw) * t * length],
        [radius * 1.14, 0.09, radius * 1.14], [0, yaw, Math.PI / 2]);
    }
    batch.add(LEAVES, pickOne(MOSS), [x, ground + radius * 1.75, z], [length * 0.34, 0.1, radius * 0.9], [0, yaw, 0],
      undefined, false);
  }

  const archPosts = [];
  // 3. 殘破的拱門：兩根柱子加一根橫梁。橫梁離地 3 公尺以上，主角從下面走得過去
  for (let i = 0; i < 2; i += 1) {
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const centre = findSolid(0.55, 0.95, 1.5);
      if (!centre) break;
      const [cx, cz] = centre;
      const yaw = random() * Math.PI;
      const dx = Math.cos(yaw) * 1.75;
      const dz = -Math.sin(yaw) * 1.75;
      const left = [cx + dx, cz + dz];
      const right = [cx - dx, cz - dz];
      if (!allowed(tier, left[0], left[1], { solid: true, pad: 0.3 }) || !allowed(tier, right[0], right[1], { solid: true, pad: 0.3 })) continue;
      const tone = pickOne(STONE_TONES);
      const heights = [3.6 + random() * 0.6, 2.3 + random() * 0.9];
      [left, right].forEach(([px, pz], side) => {
        const h = heights[side];
        obstacles.push({ x: px, z: pz, r: 0.75 });
        batch.solid(BOX, mix(tone, 0.85), [px, ground + 0.16, pz], [1.5, 0.32, 1.5], [0, yaw, 0]);
        batch.solid(BOX, tone, [px, ground + 0.32 + (h - 0.32) / 2, pz], [1.0, h - 0.32, 1.0], [0, yaw, 0]);
        for (let k = 1; k < Math.floor(h / 0.8); k += 1) {
          batch.add(BOX, mix(tone, 1.1), [px, ground + k * 0.8, pz], [1.08, 0.07, 1.08], [0, yaw, 0]);
        }
        batch.add(LEAVES, pickOne(MOSS), [px, ground + 0.4, pz + 0.3], [0.5, 0.2, 0.4], [0, yaw, 0], undefined, false);
      });
      // 橫梁只搭在較高的那根柱子上，另一頭斷掉，塌下來的一截落在地上
      archPosts.push({ x: left[0], z: left[1], h: heights[0], yaw, tone }, { x: right[0], z: right[1], h: heights[1], yaw, tone });
      const high = heights[0] >= heights[1] ? left : right;
      const low = high === left ? right : left;
      const beamY = ground + Math.max(heights[0], heights[1]) + 0.25;
      batch.solid(BOX, mix(tone, 1.1), [(high[0] * 2 + low[0]) / 3, beamY, (high[1] * 2 + low[1]) / 3],
        [2.4, 0.5, 0.95], [0, yaw, 0]);
      const [fx, fz] = around(low[0], low[1], 1.4, 2.2);
      if (allowed(tier, fx, fz)) {
        batch.add(BOX, mix(tone, 0.9), [fx, ground + 0.2, fz], [1.0, 0.4, 0.8], [0.1, random() * 6, 0.22]);
      }
      break;
    }
  }

  // 4. 發光符文石：直立的石板，兩面刻著會呼吸的符文，腳下有一圈淡淡的光
  const runes = [];
  for (let i = 0; i < 8; i += 1) {
    const spot = findSolid(0.4, 0.97, 0.3);
    if (!spot) continue;
    const [x, z] = spot;
    const yaw = random() * Math.PI * 2;
    const width = 0.95 + random() * 0.35;
    const height = 1.7 + random() * 1.1;
    const tone = pickOne(STONE_TONES);
    const color = pickOne(RUNE_COLORS);
    const lean = (random() - 0.5) * 0.08;
    runes.push({ x, z, width, height, yaw, color });
    obstacles.push({ x, z, r: width * 0.6 });
    batch.solid(BOX, mix(tone, 0.8), [x, ground + 0.12, z], [width * 1.4, 0.24, 0.95], [0, yaw, 0]);
    batch.solid(BOX, tone, [x, ground + 0.24 + height / 2, z], [width, height, 0.42], [0, yaw, lean]);
    // 石板頂端削出一個斜角
    batch.add(BOX, mix(tone, 1.15), [x, ground + 0.24 + height + 0.06, z], [width * 0.9, 0.16, 0.4], [0, yaw, lean + 0.18]);
    // 地面光圈
    batch.add(DISC, color, [x, ground + 0.035, z], [width * 1.05, 0.02, width * 1.05], [0, 0, 0], RING_GLOW, false);
    // 符文：一條中軸加幾筆隨機的橫、斜、點，兩面都刻
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const glyph = [];
    glyph.push([0, 0.2, 0.07, height * 0.5, 0]); // 中軸 [x, y, 寬, 高, 轉角]
    const strokes = 3 + Math.floor(random() * 3);
    for (let s = 0; s < strokes; s += 1) {
      const side = random() < 0.5 ? -1 : 1;
      const level = (random() - 0.35) * height * 0.55;
      const kind = Math.floor(random() * 3);
      if (kind === 0) glyph.push([side * width * 0.2, level, width * 0.3, 0.07, 0]);
      else if (kind === 1) glyph.push([side * width * 0.18, level, 0.07, width * 0.32, side * 0.7]);
      else glyph.push([side * width * 0.24, level, 0.09, 0.09, 0]);
    }
    glyph.push([0, height * 0.42, width * 0.34, 0.07, 0]); // 頂端的橫線
    for (const face of [-1, 1]) {
      for (const [gx, gy, gw, gh, tilt] of glyph) {
        const lz = face * 0.262;
        batch.add(BOX, color, [x + gx * cos + lz * sin, ground + 0.24 + height / 2 + gy, z - gx * sin + lz * cos],
          [gw, gh, 0.03], [0, yaw, lean + face * tilt], RUNE_GLOW, false);
      }
    }
  }

  // 5. 碎磚：圍著柱子和大石堆，大小、顏色、傾斜都不同；磚頭上有苔蘚
  for (const anchor of anchors) {
    const count = 4 + Math.floor(random() * 5);
    for (let i = 0; i < count; i += 1) {
      const [bx, bz] = around(anchor.x, anchor.z, anchor.r + 0.35, anchor.r + 2.0);
      if (!allowed(tier, bx, bz)) continue;
      const size = 0.16 + random() * 0.3;
      const tone = pickOne(STONE_TONES);
      batch.add(BOX, tone, [bx, ground + size * 0.3, bz], [size * 1.6, size * 0.7, size * 1.1],
        [(random() - 0.5) * 0.6, random() * 6, (random() - 0.5) * 0.6], undefined, false);
      if (random() < 0.3) {
        batch.add(LEAVES, pickOne(MOSS), [bx, ground + size * 0.62, bz], [size * 0.9, size * 0.22, size * 0.7],
          [0, random() * 6, 0], undefined, false);
      }
    }
  }
  for (const column of columns) {
    for (let i = 0; i < 6; i += 1) {
      const [bx, bz] = around(column.x, column.z, column.radius + 0.5, column.radius + 2.6);
      if (!allowed(tier, bx, bz)) continue;
      const size = 0.14 + random() * 0.26;
      batch.add(STONE, pickOne(STONE_TONES), [bx, ground + size * 0.4, bz], [size, size * 0.7, size * 0.85],
        [random() * 3, random() * 6, random() * 3], undefined, false);
    }
  }

  // 6. 鋪石：龜裂的地板石片，沿著步道兩側和柱子四周成片出現，中間缺幾塊、有的歪掉
  const plaza = [...columns, ...runes];
  for (const spot of plaza) {
    for (let i = 0; i < 7; i += 1) {
      const [sx, sz, a] = around(spot.x, spot.z, 0.9, 2.9);
      if (!allowed(tier, sx, sz)) continue;
      const w = 0.55 + random() * 0.45;
      batch.add(BOX, mix(pickOne(STONE_TONES), 0.78), [sx, ground + 0.02 + random() * 0.025, sz],
        [w, 0.05, w * (0.7 + random() * 0.4)], [(random() - 0.5) * 0.06, a + random(), (random() - 0.5) * 0.06], undefined, false);
    }
  }

  // 7. 苔蘚地毯和一叢叢青藍色的草：集中在平台外圈，會隨風輕輕搖
  const mossBlade = createSway(BLADE, { amp: 0.08, speed: 1.8, gradient: [[0.55, 0.65, 0.6], [1.15, 1.2, 1.1]], leaf: true });
  const { x: zx, z: zz } = zones[tier].center;
  for (let i = 0; i < 80; i += 1) {
    const a = random() * Math.PI * 2;
    const r = zones[tier].radius * Math.min(1.04, 0.35 + 0.75 * random() ** 0.55);
    const px = zx + Math.cos(a) * r;
    const pz = zz + Math.sin(a) * r;
    if (!allowed(tier, px, pz)) continue;
    const edge = r / zones[tier].radius;
    const colour = pickOne(MOSS);
    if (random() < 0.45) {
      batch.add(LEAVES, colour, [px, ground + 0.025, pz], [0.2 + random() * 0.32, 0.05, 0.18 + random() * 0.3],
        [0, random() * 6, 0], undefined, false);
    } else {
      const tall = 0.35 + random() * 0.45 + edge * 0.35;
      for (let k = 0; k < 3; k += 1) {
        batch.add(BLADE, k === 1 ? mix(colour, 1.25) : colour, [px + (random() - 0.5) * 0.25, ground, pz + (random() - 0.5) * 0.25],
          [0.2, tall * (0.7 + random() * 0.6), tall * 0.55], [0, random() * 6, (random() - 0.5) * 0.7], mossBlade, false);
      }
    }
  }

  addFineDetails(ctx, tier, { columns, runes, archPosts });
  addProps(ctx, tier, structures);

  // 呼吸的光：符文亮度慢慢起伏，地面光圈跟著但更淡
  return (elapsed) => {
    RUNE_GLOW.color.setScalar(0.95 + 0.3 * Math.sin(elapsed * 1.5));
    RING_GLOW.color.setScalar(0.2 + 0.08 * Math.sin(elapsed * 1.5 + 0.6));
    FLAME_GLOW.color.setScalar(0.9 + 0.22 * Math.sin(elapsed * 9) + 0.12 * Math.sin(elapsed * 14.3 + 1.7));
  };
}

function mix(color, factor) {
  return new THREE.Color(color).multiplyScalar(factor).getHex();
}

// ───────────── 細節：凹槽、裂縫、垂藤葉、旗幟、水晶、發光菇、碎石 ─────────────
// 用自己的一串固定亂數，不會動到上面已經排好的柱子和符文石的位置。
function makeRng(seed) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

// 一面兩尾燕尾的旗：頂邊在 y=0（不動），往 +y 長 1 公尺；放的時候轉 180 度倒掛下來
const BANNER = (() => {
  const points = [
    [-0.5, 0, 0], [0.5, 0, 0], [0.5, 0.5, 0], [-0.5, 0, 0], [0.5, 0.5, 0], [-0.5, 0.5, 0],
    [-0.5, 0.5, 0], [0.5, 0.5, 0], [0, 0.78, 0],
    [-0.5, 0.5, 0], [0, 0.78, 0], [-0.5, 1, 0],
    [0.5, 0.5, 0], [0.5, 1, 0], [0, 0.78, 0],
  ];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(points.flatMap(() => [1, 1, 1]), 3));
  geometry.computeVertexNormals();
  return geometry;
})();

function addFineDetails(ctx, tier, { columns, runes, archPosts }) {
  const { batch, geo: { BOX, STONE, SPIRE }, zones, allowed } = ctx;
  const random = makeRng(90210);
  const pickOne = (list) => list[Math.floor(random() * list.length)];
  const ground = zones[tier].center.y;
  const around = (cx, cz, min, max) => {
    const a = random() * Math.PI * 2;
    const d = min + random() * (max - min);
    return [cx + Math.cos(a) * d, cz + Math.sin(a) * d, a];
  };
  const ivy = createSway(FALLEN, { amp: 0.05, speed: 1.5, leaf: true });
  const flag = createSway(BANNER, { amp: 0.13, speed: 1.9, leaf: true });
  const IVY = [0x4f8f62, 0x68a874, 0x3f7a55, 0x7ab986];
  const BANNERS = [0x6a3a8c, 0x2f7f86, 0x8c3a58, 0x4b4f9a];

  for (const { x, z, radius, height, tone, yaw, intact } of columns) {
    const shaft = height - 0.28;
    const base = ground + 0.28;
    // 柱身的直條凹槽感：九個稜角上各立一條細長的稜
    for (let k = 0; k < 9; k += 1) {
      const psi = yaw + (k * Math.PI * 2) / 9;
      batch.add(BOX, mix(tone, k % 2 ? 0.88 : 1.1), [x + Math.sin(psi) * radius * 0.93, base + shaft / 2, z + Math.cos(psi) * radius * 0.93],
        [0.07, shaft * 0.96, 0.07], [0, psi, 0], undefined, false);
    }
    // 底座再加一層台階，柱腳染上一圈深色的污垢
    batch.add(BOX, mix(tone, 0.9), [x, base + 0.07, z], [radius * 2.25, 0.14, radius * 2.25], [0, yaw, 0]);
    batch.add(COLUMN, mix(tone, 0.55), [x, base + 0.3, z], [radius * 1.04, 0.6, radius * 1.04], [0, yaw, 0], undefined, false);
    // 裂縫：深色的細條斜貼在柱身
    for (let c = 0; c < 3; c += 1) {
      const psi = random() * 6.28;
      const len = 0.3 + random() * 0.55;
      batch.add(BOX, mix(tone, 0.4), [x + Math.sin(psi) * radius * 0.95, base + 0.4 + random() * Math.max(0.1, shaft - 0.9), z + Math.cos(psi) * radius * 0.95],
        [0.035, len, 0.05], [0, psi, (random() - 0.5) * 0.9], undefined, false);
    }
    // 完整柱頭：下面一圈收口，邊上一圈小齒，頂上長青苔；再掛一面旗
    if (intact) {
      const top = ground + height;
      batch.add(COLUMN, mix(tone, 1.05), [x, top - 0.12, z], [radius * 1.18, 0.24, radius * 1.18], [0, yaw, 0]);
      for (let k = 0; k < 8; k += 1) {
        const psi = yaw + (k * Math.PI * 2) / 8 + Math.PI / 8;
        batch.add(BOX, mix(tone, 0.9), [x + Math.sin(psi) * radius * 1.38, top + 0.14, z + Math.cos(psi) * radius * 1.38],
          [0.16, 0.12, 0.12], [0, psi, 0], undefined, false);
      }
      batch.add(ctx.geo.LEAVES, pickOne(MOSS), [x + radius * 0.4, top + 0.3, z - radius * 0.2],
        [radius * 0.8, 0.05, radius * 0.6], [0, random() * 6, 0], undefined, false);
      const face = random() * 6.28;
      batch.add(BANNER, pickOne(BANNERS), [x + Math.sin(face) * radius * 1.0, top - 0.25, z + Math.cos(face) * radius * 1.0],
        [0.5, 0.9 + random() * 0.8, 1], [0, face, Math.PI], flag, false);
    }
    // 藤蔓上的葉子：沿著柱身往下一路長出單片葉子
    for (let v = 0; v < 8; v += 1) {
      const psi = random() * 6.28;
      const drop = random() * Math.min(shaft, 2.2);
      const size = 1.1 + random() * 0.9;
      batch.add(FALLEN, pickOne(IVY), [x + Math.sin(psi) * radius * 1.0, ground + height - 0.2 - drop, z + Math.cos(psi) * radius * 1.0],
        [size, size, size], [0, psi + (random() - 0.5), Math.PI / 2 + (random() - 0.5) * 1.2], ivy, false);
    }
    // 柱腳邊的小葉叢
    for (let v = 0; v < 5; v += 1) {
      const [lx, lz, a] = around(x, z, radius * 0.9, radius * 1.5);
      const size = 1.1 + random() * 0.9;
      batch.add(FALLEN, pickOne(IVY), [lx, ground + 0.1, lz], [size, size, size], [0, a, 0.6 + random() * 0.6], ivy, false);
    }
  }

  // 拱門的柱子：直稜、裂縫和一面破旗
  for (const { x, z, h, yaw, tone } of archPosts) {
    for (const side of [-1, 1]) {
      for (const lx of [-0.5, 0.5]) {
        batch.add(BOX, mix(tone, 1.12), [x + Math.cos(yaw) * lx + Math.sin(yaw) * side * 0.5, ground + 0.32 + (h - 0.4) / 2, z - Math.sin(yaw) * lx + Math.cos(yaw) * side * 0.5],
          [0.07, h - 0.45, 0.07], [0, yaw, 0], undefined, false);
      }
    }
    for (let c = 0; c < 3; c += 1) {
      const side = random() < 0.5 ? -1 : 1;
      batch.add(BOX, mix(tone, 0.4), [x + Math.sin(yaw) * side * 0.51 + Math.cos(yaw) * (random() - 0.5) * 0.7, ground + 0.5 + random() * (h - 1.1), z + Math.cos(yaw) * side * 0.51 - Math.sin(yaw) * (random() - 0.5) * 0.7],
        [0.05, 0.3 + random() * 0.5, 0.035], [0, yaw, (random() - 0.5) * 0.9], undefined, false);
    }
    if (h > 3) {
      batch.add(BANNER, pickOne(BANNERS), [x + Math.sin(yaw) * 0.56, ground + h - 0.3, z + Math.cos(yaw) * 0.56],
        [0.55, 1.2, 1], [0, yaw, Math.PI], flag, false);
    }
  }

  // 水晶：符文石和柱子旁邊長出一小簇發光的結晶
  for (const spot of [...runes, ...columns]) {
    if (random() < 0.35) continue;
    const color = spot.color ?? pickOne(RUNE_COLORS);
    const [cx, cz] = around(spot.x, spot.z, 1.0, 1.9);
    if (!allowed(tier, cx, cz)) continue;
    for (let k = 0; k < 3 + Math.floor(random() * 2); k += 1) {
      const h = 0.25 + random() * 0.5;
      const r = 0.05 + random() * 0.06;
      batch.add(SPIRE, color, [cx + (random() - 0.5) * 0.35, ground + h * 0.45, cz + (random() - 0.5) * 0.35],
        [r, h, r], [(random() - 0.5) * 0.7, random() * 6, (random() - 0.5) * 0.7], RUNE_GLOW, false);
    }
  }

  // 符文石：凸起的石板面、頂端飄一顆菱形寶石
  for (const { x, z, width, height, yaw, color } of runes) {
    for (const face of [-1, 1]) {
      const lz = face * 0.218;
      batch.add(BOX, 0x6f5f7d, [x + lz * Math.sin(yaw), ground + 0.24 + height / 2, z + lz * Math.cos(yaw)],
        [width * 0.82, height * 0.88, 0.05], [0, yaw, 0], undefined, false);
    }
    const gy = ground + 0.24 + height + 0.55 + 0.05 * Math.sin(x * 7);
    batch.add(SPIRE, color, [x, gy, z], [0.1, 0.22, 0.1], [0, yaw, 0], RUNE_GLOW, false);
    batch.add(SPIRE, color, [x, gy - 0.22, z], [0.1, 0.22, 0.1], [Math.PI, yaw, 0], RUNE_GLOW, false);
  }

  // 發光的小菇和零碎的小石子，撒在苔蘚和碎磚之間
  for (let i = 0; i < 40; i += 1) {
    const a = random() * Math.PI * 2;
    const r = zones[tier].radius * (0.35 + random() * 0.68);
    const px = zones[tier].center.x + Math.cos(a) * r;
    const pz = zones[tier].center.z + Math.sin(a) * r;
    if (!allowed(tier, px, pz)) continue;
    if (i % 2) {
      const color = pickOne(RUNE_COLORS);
      for (let k = 0; k < 3; k += 1) {
        const dx = (random() - 0.5) * 0.3;
        const dz = (random() - 0.5) * 0.3;
        const h = 0.08 + random() * 0.12;
        batch.add(BOX, 0xb9b0c8, [px + dx, ground + h / 2, pz + dz], [0.025, h, 0.025], [0, 0, 0], undefined, false);
        batch.add(STONE, color, [px + dx, ground + h, pz + dz], [0.07 + random() * 0.04, 0.04, 0.07 + random() * 0.04], [0, 0, 0], RUNE_GLOW, false);
      }
    } else {
      for (let k = 0; k < 4; k += 1) {
        const size = 0.03 + random() * 0.06;
        batch.add(STONE, pickOne(STONE_TONES), [px + (random() - 0.5) * 0.5, ground + size * 0.4, pz + (random() - 0.5) * 0.5],
          [size, size * 0.7, size], [random() * 3, random() * 6, 0], undefined, false);
      }
    }
  }
}

// ───────────── 建築：斷牆、神殿、欄杆、方尖碑、魔法陣 ─────────────
// 全部在這裡先排好位置（用自己的固定亂數），擋人的部分用 batch.solid，裝飾線條不擋人。
function addStructures(ctx, tier) {
  const { batch, geo: { BOX, STONE, SPIRE, LEAVES }, zones, allowed, obstacles } = ctx;
  const random = makeRng(424242);
  const pickOne = (list) => list[Math.floor(random() * list.length)];
  const { x: zx, z: zz } = zones[tier].center;
  const R = zones[tier].radius;
  const ground = zones[tier].center.y;
  const flag = createSway(BANNER, { amp: 0.12, speed: 1.9, leaf: true });
  const ivy = createSway(FALLEN, { amp: 0.05, speed: 1.5, leaf: true });
  const BANNERS = [0x6a3a8c, 0x2f7f86, 0x8c3a58, 0x4b4f9a];
  const IVY = [0x4f8f62, 0x68a874, 0x3f7a55, 0x7ab986];
  const detail = makeRng(777); // 牆面細節用另一串亂數，不影響建築本身的位置
  const info = { circle: null, obelisks: [], doors: [], hall: null };
  const free = (x, z, pad = 0) => allowed(tier, x, z, { solid: true, pad });
  // 較寬鬆的判斷：給大型建築用，和 free 一樣躲開出生點、爐子、通道，但不要求離每個障礙 1.2 公尺
  const { wall, launch } = ctx;
  const spawns = zones[tier].spawns;
  const roomy = (x, z) => allowed(tier, x, z, { pad: 0.1 })
    && !spawns.some((sp) => Math.hypot(sp.x - x, sp.z - z) < 1.9)
    && !(z > -58.5 && Math.abs(x - wall.x) < wall.width / 2 + 2.2)
    && !(z < -66 && Math.abs(x - launch.x) < launch.width / 2 + 2.4);
  const COURSE = 0.34; // 一層磚的高度

  // 一段牆：從 a 到 b，分成約 1.2 公尺一節，每節高度不同（越破越矮）。每節各有自己的碰撞盒。
  function wallRun(a, b, hMax, hMin, thick, tone, { windows = true, collapse = 0.2 } = {}) {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const count = Math.max(1, Math.round(length / 1.2));
    const secLen = length / count;
    const dx = (b[0] - a[0]) / length;
    const dz = (b[1] - a[1]) / length;
    const yaw = Math.atan2(-dz, dx);
    const phase = random() * 6;
    for (let i = 0; i < count; i += 1) {
      const t = (i + 0.5) / count;
      const cx = a[0] + (b[0] - a[0]) * t;
      const cz = a[1] + (b[1] - a[1]) * t;
      const wave = 0.5 + 0.5 * Math.sin(i * 1.9 + phase);
      let h = hMin + (hMax - hMin) * wave ** 1.1;
      if (random() < collapse) h = 0.35 + random() * 0.25;
      const shade = mix(tone, 0.92 + random() * 0.18);
      obstacles.push({ x: cx, z: cz, r: secLen * 0.5 + thick * 0.3 });
      batch.solid(BOX, shade, [cx, ground + h / 2, cz], [secLen * 0.995, h, thick], [0, yaw, 0]);
      // 磚縫：每一層一條橫線，再加一條錯開的直縫
      for (let k = 1; k * COURSE < h; k += 1) {
        batch.add(BOX, mix(tone, 0.55), [cx, ground + k * COURSE, cz], [secLen * 1.002, 0.022, thick + 0.03], [0, yaw, 0], undefined, false);
        if (k * COURSE + COURSE <= h + 0.05) {
          const off = ((k % 2) ? 0.25 : -0.25) * secLen;
          batch.add(BOX, mix(tone, 0.6), [cx + dx * off, ground + k * COURSE - COURSE / 2, cz + dz * off],
            [0.022, COURSE, thick + 0.03], [0, yaw, 0], undefined, false);
        }
      }
      if (h > 0.6) {
        batch.add(BOX, mix(tone, 1.18), [cx, ground + h + 0.05, cz], [secLen * 1.04, 0.1, thick * 1.28], [0, yaw, 0], undefined, false);
      }
      if (random() < 0.45) {
        batch.add(LEAVES, pickOne(MOSS), [cx + dx * (random() - 0.5) * secLen * 0.6, ground + h + 0.13, cz + dz * (random() - 0.5) * secLen * 0.6],
          [0.3 + random() * 0.3, 0.07, thick * 0.6], [0, yaw, 0], undefined, false);
      }
      // 窗洞：高的牆面上嵌一塊很暗的長方形
      if (windows && h > 2 && i % 3 === 1) {
        batch.add(BOX, 0x241d2e, [cx, ground + h * 0.58, cz], [secLen * 0.38, 0.75, thick + 0.05], [0, yaw, 0], undefined, false);
        batch.add(BOX, mix(tone, 1.2), [cx, ground + h * 0.58 + 0.42, cz], [secLen * 0.5, 0.1, thick + 0.1], [0, yaw, 0], undefined, false);
      }
      // ── 牆面的紋路細節（全部用 detail 這串亂數） ──
      const half = secLen / 2;
      const face = thick / 2 + 0.012;
      // 磚塊色差：幾塊顏色深淺不同的磚貼在牆面上，兩面都看得到
      for (let k = 0; k < Math.min(4, Math.floor(h / COURSE)); k += 1) {
        if (detail() < 0.45) continue;
        const along = (detail() - 0.5) * (secLen - 0.5);
        const bw = 0.3 + detail() * 0.35;
        batch.add(BOX, mix(tone, 0.72 + detail() * 0.55), [cx + dx * along, ground + (Math.floor(detail() * (h / COURSE - 0.5)) + 0.5) * COURSE + 0.01, cz + dz * along],
          [bw, COURSE * 0.88, thick + 0.024], [0, yaw, 0], undefined, false);
      }
      // 突出的磚頭和被風化掉的缺口
      if (detail() < 0.7) {
        const along = (detail() - 0.5) * (secLen - 0.4);
        batch.add(BOX, mix(tone, 1.1 + detail() * 0.2), [cx + dx * along, ground + Math.max(0.2, detail() * h), cz + dz * along],
          [0.34, 0.2, thick + 0.1], [0, yaw, 0], undefined, false);
      }
      // 雨水留下的黑色水痕，從牆頂往下垂
      for (let k = 0; k < 2; k += 1) {
        if (detail() < 0.5 || h < 0.8) continue;
        const along = (detail() - 0.5) * (secLen - 0.3);
        const len = h * (0.3 + detail() * 0.45);
        batch.add(BOX, mix(tone, 0.5), [cx + dx * along, ground + h - len / 2, cz + dz * along],
          [0.05 + detail() * 0.07, len, thick + 0.022], [0, yaw, 0], undefined, false);
      }
      // 斜裂縫
      if (detail() < 0.6 && h > 0.7) {
        const along = (detail() - 0.5) * (secLen - 0.4);
        batch.add(BOX, mix(tone, 0.35), [cx + dx * along, ground + h * (0.3 + detail() * 0.4), cz + dz * along],
          [0.035, 0.4 + detail() * 0.5, thick + 0.03], [0, yaw, (detail() - 0.5) * 1.3], undefined, false);
      }
      // 牆腳的青苔帶（兩面）和藤蔓葉
      if (detail() < 0.65) {
        const along = (detail() - 0.5) * (secLen - 0.3);
        batch.add(BOX, pickOne(MOSS), [cx + dx * along, ground + 0.17, cz + dz * along], [0.5 + detail() * 0.5, 0.3 + detail() * 0.2, thick + 0.03],
          [0, yaw, 0], undefined, false);
      }
      for (let k = 0; k < 3; k += 1) {
        if (detail() < 0.4 || h < 0.9) continue;
        const side = detail() < 0.5 ? -1 : 1;
        const along = (detail() - 0.5) * secLen;
        const size = 1.1 + detail() * 0.9;
        batch.add(FALLEN, pickOne(IVY), [cx + dx * along - dz * side * face, ground + 0.15 + detail() * h * 0.7, cz + dz * along + dx * side * face],
          [size, size, size], [0, yaw + (side > 0 ? 0 : Math.PI) + (detail() - 0.5) * 0.8, Math.PI / 2 + (detail() - 0.5)], ivy, false);
      }
      // 牆頂橫帶和小齒（高牆才有）
      if (h > 2) {
        batch.add(BOX, mix(tone, 1.14), [cx, ground + h - 0.38, cz], [secLen, 0.16, thick + 0.07], [0, yaw, 0], undefined, false);
        for (let k = 0; k < 4; k += 1) {
          const along = (k + 0.5) / 4 * secLen - half;
          batch.add(BOX, mix(tone, 0.95), [cx + dx * along, ground + h - 0.5, cz + dz * along], [0.12, 0.1, thick + 0.13],
            [0, yaw, 0], undefined, false);
        }
      }
      // 壁龕：牆上凹進去的一格，下面有小檯面
      if (h > 2.2 && i % 3 === 0) {
        batch.add(BOX, 0x261e30, [cx, ground + h * 0.5, cz], [0.5, 0.85, thick + 0.045], [0, yaw, 0], undefined, false);
        batch.add(BOX, mix(tone, 1.25), [cx, ground + h * 0.5 - 0.47, cz], [0.62, 0.07, thick + 0.16], [0, yaw, 0], undefined, false);
        batch.add(BOX, mix(tone, 1.2), [cx, ground + h * 0.5 + 0.47, cz], [0.62, 0.09, thick + 0.1], [0, yaw, 0], undefined, false);
        batch.add(SPIRE, 0x7ff0ff, [cx, ground + h * 0.5 - 0.3, cz], [0.07, 0.24, 0.07], [0, 0, 0], RUNE_GLOW, false);
      }
      // 壁上火把：托架加上跳動的火光
      if (h > 1.8 && i % 4 === 2) {
        const side = detail() < 0.5 ? -1 : 1;
        const tx = cx - dz * side * (thick / 2 + 0.14);
        const tz = cz + dx * side * (thick / 2 + 0.14);
        batch.add(BOX, 0x2e2638, [tx, ground + h * 0.55, tz], [0.1, 0.1, 0.3], [0, yaw + Math.PI / 2, 0], undefined, false);
        batch.add(BOX, 0x4a3b3b, [tx, ground + h * 0.55 + 0.13, tz], [0.11, 0.24, 0.11], [0, yaw, 0], undefined, false);
        batch.add(SPIRE, 0xff8a3c, [tx, ground + h * 0.55 + 0.42, tz], [0.12, 0.34, 0.12], [0, yaw, 0], FLAME_GLOW, false);
        batch.add(SPIRE, 0xffd27a, [tx, ground + h * 0.55 + 0.36, tz], [0.06, 0.2, 0.06], [0, yaw, 0], FLAME_GLOW, false);
      }
      // 牆頂崩掉的碎塊
      if (detail() < 0.65 && h > 0.6) {
        const along = (detail() - 0.5) * (secLen - 0.3);
        batch.add(BOX, mix(tone, 0.9 + detail() * 0.3), [cx + dx * along, ground + h + 0.14, cz + dz * along],
          [0.3 + detail() * 0.3, 0.22, thick * 0.75], [0, yaw + detail() * 0.4, (detail() - 0.5) * 0.7], undefined, false);
      }
      // 每隔一節立一根壁柱，讓牆面有凹凸
      if (h > 1.8 && i % 2 === 0 && i > 0) {
        const px = cx - dx * half;
        const pz = cz - dz * half;
        batch.add(BOX, mix(tone, 1.12), [px, ground + (h - 0.1) / 2, pz], [0.22, h - 0.1, thick + 0.16], [0, yaw, 0], undefined, false);
        batch.add(BOX, mix(tone, 1.25), [px, ground + h - 0.05, pz], [0.3, 0.1, thick + 0.22], [0, yaw, 0], undefined, false);
      }
      // 牆腳的碎磚
      for (const side of [-1, 1]) {
        if (random() < 0.7) {
          const o = side * (thick / 2 + 0.2 + random() * 0.5);
          const size = 0.14 + random() * 0.2;
          batch.add(BOX, shade, [cx - dz * o + dx * (random() - 0.5), ground + size * 0.35, cz + dx * o + dz * (random() - 0.5)],
            [size * 1.5, size * 0.7, size], [(random() - 0.5) * 0.5, random() * 6, (random() - 0.5) * 0.5], undefined, false);
        }
      }
    }
    return yaw;
  }

  // 這條線上每隔 0.9 公尺的點都放得下嗎
  function lineFree(a, b, pad) {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(1, Math.ceil(length / 0.9));
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      if (!roomy(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)) return false;
    }
    return true;
  }

  // 牆端的方柱
  function stub(x, z, h, yaw, tone) {
    obstacles.push({ x, z, r: 0.6 });
    batch.solid(BOX, mix(tone, 0.85), [x, ground + 0.15, z], [1.15, 0.3, 1.15], [0, yaw, 0]);
    batch.solid(BOX, mix(tone, 1.05), [x, ground + 0.3 + (h - 0.3) / 2, z], [0.82, h - 0.3, 0.82], [0, yaw, 0]);
    batch.add(BOX, mix(tone, 1.2), [x, ground + h + 0.07, z], [1.0, 0.14, 1.0], [0, yaw, 0], undefined, false);
    for (let k = 1; k * 0.8 < h - 0.3; k += 1) {
      batch.add(BOX, mix(tone, 0.6), [x, ground + 0.3 + k * 0.8, z], [0.85, 0.03, 0.85], [0, yaw, 0], undefined, false);
    }
  }

  // ① 神殿：後牆、左牆、半邊右牆，前面敞開；地上鋪石板，中間有祭壇，屋梁斷了一半
  const hall = { width: 4.2, depth: 3.4 };
  for (let attempt = 0; attempt < 400; attempt += 1) {
    const a = random() * Math.PI * 2;
    const r = R * (0.3 + random() * 0.65);
    const cx = zx + Math.cos(a) * r;
    const cz = zz + Math.sin(a) * r;
    const yaw = attempt < 200 ? Math.atan2(zx - cx, zz - cz) + (random() - 0.5) * 0.5 : random() * 6.28; // 正面大致朝向平台中央
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const W = (lx, lz) => [cx + lx * cos + lz * sin, cz - lx * sin + lz * cos];
    let ok = true;
    for (let lx = -hall.width / 2 - 0.5; lx <= hall.width / 2 + 0.5 && ok; lx += 0.9) {
      for (let lz = -hall.depth / 2 - 0.5; lz <= hall.depth / 2 + 0.9 && ok; lz += 0.9) {
        const [wx, wz] = W(lx, lz);
        if (!roomy(wx, wz)) ok = false;
      }
    }
    if (!ok) continue;
    const tone = pickOne(STONE_TONES);
    const hw = hall.width / 2;
    const hd = hall.depth / 2;
    // 地板和台階（只是畫面，沒有碰撞）
    const [fx, fz] = W(0, 0.2);
    batch.add(BOX, 0x4f4259, [fx, ground + 0.03, fz], [hall.width + 0.5, 0.06, hall.depth + 0.9], [0, yaw, 0], undefined, false);
    for (let i = 0; i < 6; i += 1) {
      for (let j = 0; j < 5; j += 1) {
        if (random() < 0.22) continue;
        const [px, pz] = W(-hw + 0.5 + i * 0.92, -hd + 0.5 + j * 0.9);
        batch.add(BOX, mix(pickOne(STONE_TONES), 0.85), [px, ground + 0.075, pz], [0.82, 0.03, 0.8],
          [0, yaw + (random() - 0.5) * 0.05, 0], undefined, false);
      }
    }
    const [sx, sz] = W(0, hd + 0.9);
    batch.add(BOX, mix(tone, 0.9), [sx, ground + 0.04, sz], [hall.width * 0.6, 0.08, 0.6], [0, yaw, 0], undefined, false);
    // 牆：後牆最高，左牆往前越來越矮，右牆只剩後半
    wallRun(W(-hw, -hd), W(hw, -hd), 3.3, 2.0, 0.55, tone);
    wallRun(W(-hw, -hd), W(-hw, hd - 0.6), 3.2, 1.0, 0.5, tone);
    wallRun(W(hw, -hd), W(hw, 0.4), 2.6, 0.7, 0.5, tone, { collapse: 0.3 });
    // 前面兩根門柱，一高一矮
    const [p1x, p1z] = W(-hw, hd);
    const [p2x, p2z] = W(hw, hd);
    stub(p1x, p1z, 3.5, yaw, tone);
    stub(p2x, p2z, 2.1, yaw, tone);
    // 屋梁：左邊一整根從後牆搭到左前柱，右邊只剩一截
    const [b1x, b1z] = W(-hw + 0.1, 0.1);
    batch.add(BOX, mix(tone, 0.75), [b1x, ground + 3.38, b1z], [0.42, 0.3, hall.depth + 0.4], [0, yaw, 0], undefined, false);
    const [b2x, b2z] = W(hw - 0.1, -hd + 1.0);
    batch.add(BOX, mix(tone, 0.75), [b2x, ground + 3.1, b2z], [0.4, 0.3, 2.2], [0, yaw, 0.04], undefined, false);
    const [b3x, b3z] = W(0, -hd + 0.3);
    batch.add(BOX, mix(tone, 0.8), [b3x, ground + 3.52, b3z], [hall.width + 0.4, 0.3, 0.42], [0, yaw, 0], undefined, false);
    // 祭壇和發光的符文板、水晶
    const [ax, az] = W(0, -hd + 1.3);
    obstacles.push({ x: ax, z: az, r: 0.8 });
    batch.solid(BOX, mix(tone, 0.85), [ax, ground + 0.2, az], [1.9, 0.4, 1.0], [0, yaw, 0]);
    batch.solid(BOX, mix(tone, 1.0), [ax, ground + 0.6, az], [1.5, 0.45, 0.75], [0, yaw, 0]);
    batch.add(BOX, 0x7ff0ff, [ax, ground + 0.835, az], [1.1, 0.03, 0.4], [0, yaw, 0], RUNE_GLOW, false);
    for (const dxl of [-0.45, 0.4]) {
      const [kx, kz] = W(dxl, -hd + 1.3);
      batch.add(SPIRE, 0xc59bff, [kx, ground + 1.05, kz], [0.1, 0.45, 0.1], [(random() - 0.5) * 0.3, 0, (random() - 0.5) * 0.3], RUNE_GLOW, false);
    }
    info.hall = { x: cx, z: cz, yaw, hw, hd };
    // 後牆上掛一面大旗
    const [gx, gz] = W(0, -hd + 0.31);
    batch.add(BANNER, 0x6a3a8c, [gx, ground + 3.0, gz], [1.2, 1.7, 1], [0, yaw, Math.PI], flag, false);
    break;
  }

  // ② 獨立的斷牆：有的長有的短、有窗洞，其中兩道中間開一個門洞，門洞上有石梁
  let walls = 0;
  for (let attempt = 0; attempt < 500 && walls < 6; attempt += 1) {
    const a = random() * Math.PI * 2;
    const r = R * (0.45 + random() * 0.55);
    const start = [zx + Math.cos(a) * r, zz + Math.sin(a) * r];
    const dir = random() * Math.PI;
    const length = 3.6 + random() * 3.4;
    const end = [start[0] + Math.cos(dir) * length, start[1] + Math.sin(dir) * length];
    if (!lineFree(start, end, 0.2)) continue;
    const tone = pickOne(STONE_TONES);
    const tall = walls % 2 === 0;
    const yaw = Math.atan2(-(end[1] - start[1]), end[0] - start[0]);
    if (walls < 2) {
      // 帶門洞的牆：左右各一段，中間空 2 公尺，兩端與門洞邊緣立方柱，上面橫一根石梁
      const mid = [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2];
      const ux = Math.cos(dir);
      const uz = Math.sin(dir);
      const g1 = [mid[0] - ux * 1.0, mid[1] - uz * 1.0];
      const g2 = [mid[0] + ux * 1.0, mid[1] + uz * 1.0];
      wallRun(start, g1, 2.8, 1.6, 0.5, tone, { collapse: 0.1 });
      wallRun(g2, end, 2.4, 0.9, 0.5, tone, { collapse: 0.3 });
      stub(g1[0], g1[1], 3.3, yaw, tone);
      stub(g2[0], g2[1], 3.0, yaw, tone);
      batch.add(BOX, mix(tone, 1.1), [mid[0], ground + 3.15, mid[1]], [2.6, 0.38, 0.8], [0, yaw, 0.015], undefined, false);
      batch.add(BOX, mix(tone, 0.7), [mid[0], ground + 2.8, mid[1]], [1.2, 0.22, 0.5], [0, yaw, 0], undefined, false);
      info.doors.push({ x: mid[0], z: mid[1], y: ground + 2.8 });
    } else {
      wallRun(start, end, tall ? 2.7 : 1.5, tall ? 1.1 : 0.6, tall ? 0.55 : 0.45, tone);
    }
    walls += 1;
  }

  // ③ 欄杆：沿著平台外緣，幾根方柱加一條橫欄；有的柱子斷了
  for (let arc = 0; arc < 3; arc += 1) {
    const centre = random() * Math.PI * 2;
    for (let i = -5; i <= 5; i += 1) {
      const ang = centre + i * 0.105;
      const r = R * 0.9;
      const px = zx + Math.cos(ang) * r;
      const pz = zz + Math.sin(ang) * r;
      if (!free(px, pz, -0.4) || random() < 0.12) continue;
      const h = random() < 0.2 ? 0.45 : 0.95;
      const yaw = -ang;
      batch.solid(BOX, 0x7a6785, [px, ground + h / 2, pz], [0.26, h, 0.26], [0, yaw, 0]);
      batch.add(BOX, 0x8e7a99, [px, ground + h + 0.04, pz], [0.36, 0.08, 0.36], [0, yaw, 0], undefined, false);
      // 兩根柱子之間的欄杆（下一根在不在都沒關係，就像斷掉的）
      const nx = zx + Math.cos(ang + 0.105) * r;
      const nz = zz + Math.sin(ang + 0.105) * r;
      if (h > 0.9 && free(nx, nz, -0.4)) {
        const len = Math.hypot(nx - px, nz - pz);
        batch.add(BOX, 0x6a5876, [(px + nx) / 2, ground + 0.62, (pz + nz) / 2], [len, 0.1, 0.12],
          [0, Math.atan2(-(nz - pz), nx - px), 0], undefined, false);
        batch.add(BOX, 0x5a4a66, [(px + nx) / 2, ground + 0.3, (pz + nz) / 2], [len, 0.07, 0.1],
          [0, Math.atan2(-(nz - pz), nx - px), 0], undefined, false);
      }
    }
  }

  // ④ 方尖碑：兩根尖頂的石碑，帶一圈發光的符文帶
  let obelisks = 0;
  for (let attempt = 0; attempt < 80 && obelisks < 2; attempt += 1) {
    const a = random() * Math.PI * 2;
    const r = R * (0.55 + random() * 0.4);
    const px = zx + Math.cos(a) * r;
    const pz = zz + Math.sin(a) * r;
    if (!free(px, pz, 0.6)) continue;
    const h = 3.6 + random() * 1.6;
    const yaw = random() * 6;
    const color = obelisks ? 0xc59bff : 0x7ff0ff;
    obstacles.push({ x: px, z: pz, r: 0.85 });
    batch.solid(BOX, 0x5a4b66, [px, ground + 0.2, pz], [1.7, 0.4, 1.7], [0, yaw, 0]);
    batch.solid(BOX, 0x6a5876, [px, ground + 0.55, pz], [1.3, 0.3, 1.3], [0, yaw, 0]);
    batch.solid(BOX, 0x75627f, [px, ground + 0.7 + h / 2, pz], [0.85, h, 0.85], [0, yaw, 0]);
    batch.add(SPIRE, 0x84708f, [px, ground + 0.7 + h + 0.55, pz], [0.6, 1.1, 0.6], [0, yaw + Math.PI / 4, 0], undefined, true);
    for (const frac of [0.3, 0.55, 0.8]) {
      batch.add(BOX, color, [px, ground + 0.7 + h * frac, pz], [0.9, 0.07, 0.9], [0, yaw, 0], RUNE_GLOW, false);
    }
    info.obelisks.push({ x: px, z: pz, color });
    obelisks += 1;
  }

  // ⑤ 魔法陣：地上的兩圈發光環加八條放射線，圈外刻著幾個符文點
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const a = random() * Math.PI * 2;
    const r = R * (0.2 + random() * 0.4);
    const px = zx + Math.cos(a) * r;
    const pz = zz + Math.sin(a) * r;
    if (!allowed(tier, px, pz, { pad: 2.6 })) continue;
    batch.add(DISC, 0x7ff0ff, [px, ground + 0.03, pz], [2.5, 0.02, 2.5], [0, 0, 0], RING_GLOW, false);
    batch.add(DISC, 0x4a3d58, [px, ground + 0.036, pz], [2.34, 0.02, 2.34], [0, 0, 0], undefined, false);
    batch.add(DISC, 0xc59bff, [px, ground + 0.042, pz], [1.55, 0.02, 1.55], [0, 0, 0], RING_GLOW, false);
    batch.add(DISC, 0x4a3d58, [px, ground + 0.048, pz], [1.42, 0.02, 1.42], [0, 0, 0], undefined, false);
    for (let k = 0; k < 8; k += 1) {
      const ang = (k * Math.PI) / 4;
      batch.add(BOX, 0x7ff0ff, [px + Math.cos(ang) * 0.98, ground + 0.06, pz + Math.sin(ang) * 0.98], [0.9, 0.02, 0.06],
        [0, -ang, 0], RUNE_GLOW, false);
      batch.add(BOX, 0xc59bff, [px + Math.cos(ang + 0.39) * 2.05, ground + 0.06, pz + Math.sin(ang + 0.39) * 2.05], [0.12, 0.02, 0.12],
        [0, -ang, 0], RUNE_GLOW, false);
    }
    batch.add(DISC, 0x7ff0ff, [px, ground + 0.06, pz], [0.18, 0.02, 0.18], [0, 0, 0], RUNE_GLOW, false);
    info.circle = { x: px, z: pz };
    break;
  }
  return info;
}

// ───────────── 擺設：陶罐、雕像、乾涸的噴泉、火盆、石椅、提燈、浮空碎片、地上的符文線 ─────────────
function addProps(ctx, tier, info) {
  const { batch, geo: { BOX, STONE, SPIRE, LEAVES }, zones, allowed, obstacles, wall, launch } = ctx;
  const random = makeRng(31415);
  const pickOne = (list) => list[Math.floor(random() * list.length)];
  const { x: zx, z: zz } = zones[tier].center;
  const R = zones[tier].radius;
  const ground = zones[tier].center.y;
  const spawns = zones[tier].spawns;
  // 和建築用同一套放置條件：避開步道、出生點、爐子、通道
  const roomy = (x, z, pad = 0.1) => allowed(tier, x, z, { pad })
    && !spawns.some((sp) => Math.hypot(sp.x - x, sp.z - z) < 1.9)
    && !(z > -58.5 && Math.abs(x - wall.x) < wall.width / 2 + 2.2)
    && !(z < -66 && Math.abs(x - launch.x) < launch.width / 2 + 2.4);
  const find = (rMin, rMax, pad, tries = 80) => {
    for (let i = 0; i < tries; i += 1) {
      const a = random() * Math.PI * 2;
      const r = R * (rMin + random() * (rMax - rMin));
      const x = zx + Math.cos(a) * r;
      const z = zz + Math.sin(a) * r;
      if (roomy(x, z, pad)) return [x, z, a];
    }
    return null;
  };
  const URN = [0x8a5f6a, 0x7a5a78, 0x6a4f6e, 0x94707a];

  // 1. 陶罐：底、肚、頸、口；有的倒了、有的碎成幾片
  for (let i = 0; i < 14; i += 1) {
    const spot = find(0.3, 1.0, 0.0);
    if (!spot) continue;
    const [x, z] = spot;
    const color = pickOne(URN);
    const size = 0.8 + random() * 0.6;
    const broken = random() < 0.3;
    if (random() < 0.3) {
      // 倒在地上的罐子
      batch.add(STONE, color, [x, ground + 0.2 * size, z], [0.3 * size, 0.28 * size, 0.28 * size], [0, random() * 6, 0.2], undefined, true);
      batch.add(COLUMN, color, [x + 0.3 * size, ground + 0.16 * size, z], [0.12 * size, 0.2 * size, 0.12 * size], [0, 0, Math.PI / 2], undefined, true);
    } else {
      batch.add(COLUMN, mix(color, 0.8), [x, ground + 0.05 * size, z], [0.16 * size, 0.1 * size, 0.16 * size], [0, 0, 0], undefined, true);
      batch.solid(STONE, color, [x, ground + 0.3 * size, z], [0.3 * size, broken ? 0.2 * size : 0.32 * size, 0.3 * size], [0, random() * 6, 0]);
      if (!broken) {
        batch.add(COLUMN, color, [x, ground + 0.6 * size, z], [0.12 * size, 0.16 * size, 0.12 * size], [0, 0, 0], undefined, true);
        batch.add(COLUMN, mix(color, 1.15), [x, ground + 0.69 * size, z], [0.18 * size, 0.04 * size, 0.18 * size], [0, 0, 0], undefined, true);
        batch.add(BOX, 0x6a4f6e, [x, ground + 0.4 * size, z], [0.62 * size, 0.03, 0.62 * size], [0, random() * 6, 0], undefined, false);
      }
      obstacles.push({ x, z, r: 0.3 * size });
    }
    // 碎片
    for (let k = 0; k < 4; k += 1) {
      const s2 = 0.05 + random() * 0.07;
      batch.add(BOX, color, [x + (random() - 0.5) * 0.9, ground + s2 * 0.3, z + (random() - 0.5) * 0.9], [s2 * 1.6, s2 * 0.4, s2],
        [random() * 0.5, random() * 6, random() * 0.5], undefined, false);
    }
  }

  // 2. 雕像：基座、長袍身、肩、頭，一手舉著發光的珠子；有的頭掉了
  for (let i = 0; i < 3; i += 1) {
    const spot = find(0.55, 0.95, 0.4);
    if (!spot) continue;
    const [x, z] = spot;
    const yaw = Math.atan2(zx - x, zz - z); // 面向平台中央
    const headless = i === 1;
    const tone = pickOne(STONE_TONES);
    obstacles.push({ x, z, r: 0.75 });
    batch.solid(BOX, mix(tone, 0.85), [x, ground + 0.2, z], [1.1, 0.4, 1.1], [0, yaw, 0]);
    batch.solid(BOX, mix(tone, 1.0), [x, ground + 0.55, z], [0.8, 0.3, 0.8], [0, yaw, 0]);
    batch.solid(COLUMN, tone, [x, ground + 0.7 + 0.65, z], [0.36, 1.3, 0.3], [0, yaw, 0]);
    // 長袍的皺褶
    for (let k = 0; k < 6; k += 1) {
      const psi = yaw + (k * Math.PI * 2) / 6;
      batch.add(BOX, mix(tone, k % 2 ? 0.85 : 1.1), [x + Math.sin(psi) * 0.3, ground + 1.3, z + Math.cos(psi) * 0.26], [0.05, 1.0, 0.05], [0, psi, 0], undefined, false);
    }
    batch.add(BOX, mix(tone, 1.1), [x, ground + 1.95, z], [0.7, 0.18, 0.34], [0, yaw, 0], undefined, true);
    if (headless) {
      batch.add(STONE, tone, [x + Math.sin(yaw + 1) * 1.0, ground + 0.16, z + Math.cos(yaw + 1) * 1.0], [0.17, 0.19, 0.17], [0.4, 0, 0.3], undefined, true);
    } else {
      batch.add(STONE, mix(tone, 1.08), [x, ground + 2.2, z], [0.17, 0.2, 0.17], [0, yaw, 0], undefined, true);
      batch.add(BOX, mix(tone, 0.9), [x, ground + 2.4, z], [0.34, 0.07, 0.34], [0, yaw, 0], undefined, true);
    }
    // 舉起的手臂和發光的珠子
    const rx = x + Math.cos(yaw) * 0.42;
    const rz = z - Math.sin(yaw) * 0.42;
    batch.add(BOX, tone, [rx, ground + 2.15, rz], [0.14, 0.5, 0.14], [0, yaw, -0.25], undefined, true);
    batch.add(STONE, i === 2 ? 0xc59bff : 0x7ff0ff, [rx + 0.1, ground + 2.5, rz], [0.11, 0.11, 0.11], [0, 0, 0], RUNE_GLOW, false);
    batch.add(LEAVES, pickOne(MOSS), [x, ground + 0.78, z + 0.1], [0.5, 0.1, 0.4], [0, yaw, 0], undefined, false);
  }

  // 3. 乾涸的噴泉：兩層水盆加中柱，盆底有一層微微發光的水
  const fountain = find(0.45, 0.85, 1.4, 120);
  if (fountain) {
    const [x, z] = fountain;
    obstacles.push({ x, z, r: 1.45 });
    batch.solid(COLUMN, 0x6a5876, [x, ground + 0.22, z], [1.5, 0.44, 1.5], [0, 0, 0]);
    batch.add(COLUMN, 0x84708f, [x, ground + 0.46, z], [1.5, 0.06, 1.5], [0, 0, 0], undefined, true);
    batch.add(DISC, 0x2f6f7a, [x, ground + 0.455, z], [1.22, 0.04, 1.22], [0, 0, 0], RING_GLOW, false);
    batch.solid(COLUMN, 0x75627f, [x, ground + 0.95, z], [0.24, 1.0, 0.24], [0, 0, 0]);
    batch.add(COLUMN, 0x84708f, [x, ground + 1.5, z], [0.6, 0.14, 0.6], [0, 0, 0], undefined, true);
    batch.add(DISC, 0x2f6f7a, [x, ground + 1.58, z], [0.46, 0.03, 0.46], [0, 0, 0], RING_GLOW, false);
    batch.add(SPIRE, 0x7ff0ff, [x, ground + 1.86, z], [0.09, 0.3, 0.09], [0, 0, 0], RUNE_GLOW, false);
    for (let k = 0; k < 8; k += 1) {
      const psi = (k * Math.PI) / 4;
      batch.add(BOX, 0x8e7a99, [x + Math.cos(psi) * 1.5, ground + 0.5, z + Math.sin(psi) * 1.5], [0.14, 0.14, 0.3], [0, -psi, 0], undefined, true);
    }
    batch.add(LEAVES, pickOne(MOSS), [x + 1.2, ground + 0.5, z + 0.3], [0.4, 0.08, 0.3], [0, 0.4, 0], undefined, false);
  }

  // 4. 火盆：魔法陣四周各一座，火光跳動
  const brazier = (x, z) => {
    obstacles.push({ x, z, r: 0.3 });
    batch.solid(COLUMN, 0x4a3d58, [x, ground + 0.45, z], [0.12, 0.9, 0.12], [0, 0, 0]);
    batch.add(COLUMN, 0x5a4a66, [x, ground + 0.12, z], [0.26, 0.24, 0.26], [0, 0, 0], undefined, true);
    batch.add(COLUMN, 0x6a5876, [x, ground + 0.95, z], [0.34, 0.2, 0.34], [0, 0, 0], undefined, true);
    batch.add(DISC, 0x2a2233, [x, ground + 1.06, z], [0.3, 0.02, 0.3], [0, 0, 0], undefined, false);
    batch.add(SPIRE, 0xff8a3c, [x, ground + 1.35, z], [0.2, 0.55, 0.2], [0, 0, 0], FLAME_GLOW, false);
    batch.add(SPIRE, 0xffd27a, [x, ground + 1.25, z], [0.11, 0.34, 0.11], [0, 0, 0], FLAME_GLOW, false);
  };
  if (info.circle) {
    for (let k = 0; k < 4; k += 1) {
      const ang = Math.PI / 4 + (k * Math.PI) / 2;
      const bx = info.circle.x + Math.cos(ang) * 3.05;
      const bz = info.circle.z + Math.sin(ang) * 3.05;
      if (roomy(bx, bz, 0)) brazier(bx, bz);
    }
    // 浮在魔法陣上方的碎片，緩緩圍成一圈（靜止的，只是擺好）
    for (let k = 0; k < 9; k += 1) {
      const ang = (k * Math.PI * 2) / 9 + random() * 0.3;
      const rad = 0.6 + random() * 1.6;
      const y = 1.2 + random() * 1.5;
      batch.add(BOX, pickOne(STONE_TONES), [info.circle.x + Math.cos(ang) * rad, ground + y, info.circle.z + Math.sin(ang) * rad],
        [0.16 + random() * 0.2, 0.1 + random() * 0.12, 0.14 + random() * 0.14], [random() * 3, random() * 6, random() * 3], undefined, true);
      if (k % 3 === 0) {
        batch.add(STONE, 0x7ff0ff, [info.circle.x + Math.cos(ang) * rad * 0.5, ground + y + 0.45, info.circle.z + Math.sin(ang) * rad * 0.5],
          [0.05, 0.05, 0.05], [0, 0, 0], RUNE_GLOW, false);
      }
    }
    // 地上的符文線：從魔法陣中心連到每一座方尖碑，沿線有幾個發光節點
    for (const ob of info.obelisks) {
      const dx = ob.x - info.circle.x;
      const dz = ob.z - info.circle.z;
      const length = Math.hypot(dx, dz);
      const ux = dx / length;
      const uz = dz / length;
      const from = 2.6;
      const to = length - 1.1;
      if (to <= from) continue;
      batch.add(BOX, ob.color, [info.circle.x + ux * (from + to) / 2, ground + 0.045, info.circle.z + uz * (from + to) / 2],
        [to - from, 0.012, 0.05], [0, Math.atan2(-uz, ux), 0], RING_GLOW, false);
      for (let t = from + 0.7; t < to - 0.3; t += 1.6) {
        batch.add(BOX, ob.color, [info.circle.x + ux * t, ground + 0.06, info.circle.z + uz * t], [0.2, 0.02, 0.2],
          [0, Math.atan2(-uz, ux) + 0.78, 0], RUNE_GLOW, false);
      }
    }
  }

  // 5. 石椅：兩個石墩加一塊長板，有的板子斷了、斜在地上
  for (let i = 0; i < 4; i += 1) {
    const spot = find(0.4, 0.95, 0.2);
    if (!spot) continue;
    const [x, z, a] = spot;
    const yaw = a + Math.PI / 2;
    const tone = pickOne(STONE_TONES);
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    obstacles.push({ x, z, r: 0.8 });
    for (const side of [-1, 1]) {
      batch.solid(BOX, mix(tone, 0.85), [x + cos * side * 0.6, ground + 0.2, z - sin * side * 0.6], [0.3, 0.4, 0.5], [0, yaw, 0]);
    }
    if (i % 2) {
      batch.solid(BOX, tone, [x, ground + 0.47, z], [1.6, 0.14, 0.46], [0, yaw, 0]);
    } else {
      batch.add(BOX, tone, [x + sin * 0.2, ground + 0.22, z + cos * 0.2], [1.4, 0.14, 0.46], [0.5, yaw + 0.3, 0.1], undefined, false);
    }
    batch.add(BOX, mix(tone, 1.15), [x, ground + 0.55, z], [1.7, 0.03, 0.5], [0, yaw, 0], undefined, false);
  }

  // 6. 提燈：吊在門洞石梁下面，鏈子加一盞暖黃的燈
  for (const door of info.doors) {
    for (const off of [-0.8, 0.8]) {
      const lx = door.x;
      const lz = door.z;
      batch.add(BOX, 0x3a3042, [lx, door.y - 0.2, lz], [0.025, 0.4, 0.025], [0, 0, 0], undefined, false);
      batch.add(BOX, 0x2e2638, [lx, door.y - 0.5, lz], [0.2, 0.05, 0.2], [0, 0, 0], undefined, false);
      batch.add(BOX, 0xffc060, [lx, door.y - 0.65, lz], [0.15, 0.2, 0.15], [0, 0, 0], FLAME_GLOW, false);
      batch.add(BOX, 0x2e2638, [lx, door.y - 0.8, lz], [0.2, 0.04, 0.2], [0, 0, 0], undefined, false);
      break;
    }
  }
  // 神殿前也掛兩盞
  if (info.hall) {
    const { x, z, yaw, hw, hd } = info.hall;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    for (const side of [-1, 1]) {
      const lx = x + cos * side * (hw - 0.8) + sin * (hd - 0.4);
      const lz = z - sin * side * (hw - 0.8) + cos * (hd - 0.4);
      batch.add(BOX, 0x3a3042, [lx, ground + 2.6, lz], [0.025, 0.6, 0.025], [0, 0, 0], undefined, false);
      batch.add(BOX, 0xffc060, [lx, ground + 2.2, lz], [0.15, 0.22, 0.15], [0, yaw, 0], FLAME_GLOW, false);
      batch.add(BOX, 0x2e2638, [lx, ground + 2.07, lz], [0.2, 0.04, 0.2], [0, yaw, 0], undefined, false);
    }
  }
}
