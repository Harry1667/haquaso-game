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

export function addRuinsDecor(ctx, tier) {
  const { batch, geo: { BOX, STONE, LEAVES }, zones, random, allowed, obstacles } = ctx;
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

  // 呼吸的光：符文亮度慢慢起伏，地面光圈跟著但更淡
  return (elapsed) => {
    RUNE_GLOW.color.setScalar(0.95 + 0.3 * Math.sin(elapsed * 1.5));
    RING_GLOW.color.setScalar(0.2 + 0.08 * Math.sin(elapsed * 1.5 + 0.6));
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
