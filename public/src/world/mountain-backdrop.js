import * as THREE from 'three';
import { FLAME_GLOW, makeRng } from './mountain-ruins.js';
import { createSway } from './mountain-decor.js';

// ───────────── 遠景：海上的島、山、帆船、浮空島、雲、海鳥 ─────────────
// 島、山、船全部走批次畫法（跟著霧一起淡出）；遠方的山脈環是一個物件，永遠在地平線上；
// 雲和海鳥各一個物件。獨立物件共 3 個，沒有新增光源。
// 這些都離主山很遠（山的軸線兩側至少 40 公尺），不會影響任何地形和碰撞。

const CYL = new THREE.CylinderGeometry(1, 1, 1, 12);
const FOG_DAY = new THREE.Color(0x588abe);
const FOG_NIGHT = new THREE.Color(0x684681);

const ROCK = [0x6a6070, 0x5a5262, 0x7a6a62, 0x6e6a7a];
const GRASS = [0x6fa83a, 0x5f9a34, 0x7fb645, 0x4f8a30];

// 繞著一圈、首尾相接的一維雜訊（頻率要是整數才接得起來）
function ringNoise(random, frequency) {
  const values = Array.from({ length: frequency }, () => random());
  return (t) => {
    const u = ((t % 1) + 1) % 1 * frequency;
    const i = Math.floor(u);
    const f = u - i;
    const s = f * f * (3 - 2 * f);
    return values[i % frequency] * (1 - s) + values[(i + 1) % frequency] * s;
  };
}

// 遠山：三層山脈圍成一圈，近的深、遠的淡，山腳染成和霧一樣的顏色，接在海平線上看不出縫
function createRanges(seaY, random) {
  const layers = [
    { radius: 345, amp: 74, deep: 0.26, freq: [17, 43, 111] },
    { radius: 305, amp: 50, deep: 0.5, freq: [23, 59, 131] },
    { radius: 268, amp: 31, deep: 0.74, freq: [29, 71, 149] },
  ];
  const positions = [];
  const colors = [];
  const indices = [];
  const dark = new THREE.Color(0x2c466e);
  const snow = new THREE.Color(0xe4ecf8);
  const tmp = new THREE.Color();
  for (const { radius, amp, deep, freq } of layers) {
    const noises = freq.map((f) => ringNoise(random, f));
    const n = 300;
    const start = positions.length / 3;
    for (let i = 0; i <= n; i += 1) {
      const t = i / n;
      const a = t * Math.PI * 2;
      const v = noises[0](t) * 0.55 + noises[1](t) * 0.3 + noises[2](t) * 0.15;
      const ridge = 1 - Math.abs(2 * v - 1);
      const h = amp * (0.12 + 0.88 * ridge ** 1.5);
      const x = Math.cos(a) * radius;
      const z = Math.sin(a) * radius;
      positions.push(x, seaY + h, z, x, seaY - 30, z);
      tmp.copy(FOG_DAY).lerp(dark, deep);
      if (h > amp * 0.72 && deep < 0.6) tmp.lerp(snow, 0.55);
      colors.push(tmp.r, tmp.g, tmp.b, FOG_DAY.r, FOG_DAY.g, FOG_DAY.b);
      if (i < n) {
        const k = start + i * 2;
        indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.name = '遠山';
  return mesh;
}

export function createBackdrop(ctx) {
  const { batch, root, geo: { BOX, STONE, TRUNK, SPIRE } } = ctx;
  const seaY = ctx.seaY ?? -5.5;
  const random = makeRng(8675309);
  const pickOne = (list) => list[Math.floor(random() * list.length)];
  const add = (geometry, color, position, scale, rotation = [0, 0, 0], material) => batch.add(geometry, color, position, scale, rotation, material, false);
  const mix = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();
  // 在 (x, z) 為原點、朝向 yaw 的局部座標裡放東西
  const local = (x, z, yaw) => (lx, lz) => [x + lx * Math.cos(yaw) + lz * Math.sin(yaw), z - lx * Math.sin(yaw) + lz * Math.cos(yaw)];

  // 避開主山：以山的軸線（x=0，z 從 +20 到 -130）為中心，兩側至少 42 公尺
  const farFromMountain = (x, z) => {
    const zc = Math.min(20, Math.max(-130, z));
    return Math.hypot(x, z - zc) > 42;
  };
  const taken = [];
  const place = (rMin, rMax, spacing, tries = 200) => {
    for (let i = 0; i < tries; i += 1) {
      const a = random() * Math.PI * 2;
      const r = rMin + random() * (rMax - rMin);
      const x = Math.cos(a) * r;
      const z = -54 + Math.sin(a) * r;
      if (!farFromMountain(x, z)) continue;
      if (taken.some((o) => Math.hypot(o.x - x, o.z - z) < spacing + o.r)) continue;
      return [x, z];
    }
    return null;
  };
  const reserve = (x, z, r) => taken.push({ x, z, r });

  // ── 水面：淺水圈和浪花圈 ──
  const lagoon = (x, z, R) => {
    add(CYL, 0x3fb8c8, [x, seaY + 0.02, z], [R * 1.8, 0.03, R * 1.8]);
    add(CYL, 0xe4f8ff, [x, seaY + 0.05, z], [R * 1.55, 0.04, R * 1.55]);
    add(CYL, 0xe8d9a0, [x, seaY + 0.12, z], [R * 1.25, 0.35, R * 1.25]);
    // 水裡冒出來的幾塊小礁石
    for (let k = 0; k < 3; k += 1) {
      const a = random() * 6.28;
      const s = 0.5 + random() * 0.9;
      add(STONE, pickOne(ROCK), [x + Math.cos(a) * R * 1.45, seaY + s * 0.25, z + Math.sin(a) * R * 1.45], [s, s * 0.7, s], [random() * 3, random() * 6, 0]);
    }
  };
  const sailMaterial = createSway(BOX, { amp: 0.14, speed: 1.4 });
  const flagMaterial = createSway(BOX, { amp: 0.2, speed: 3.2 });
  // 碼頭：木板一路伸進水裡，兩側有樁，盡頭繫著一艘小艇
  const pier = (x, z, R, yaw) => {
    const at = local(x, z, yaw);
    const len = R * 1.7;
    for (let k = 0; k < 9; k += 1) {
      const [px, pz] = at(0, R * 0.6 + k * (len / 9));
      add(BOX, pickOne([0x8a6a4a, 0x75583c, 0x9a7a56]), [px, seaY + 0.7, pz], [1.5, 0.12, len / 9 * 0.9], [0, yaw, 0]);
    }
    for (let k = 0; k < 4; k += 1) {
      for (const side of [-1, 1]) {
        const [px, pz] = at(side * 0.8, R * 0.6 + k * (len / 3.2));
        add(TRUNK, 0x4a3a2e, [px, seaY + 0.5, pz], [0.14, 1.6, 0.14]);
      }
    }
    const [bx, bz] = at(1.9, R * 0.6 + len);
    add(BOX, 0x8a5a3a, [bx, seaY + 0.25, bz], [1.0, 0.45, 2.6], [0, yaw + 0.15, 0]);
    add(BOX, 0xe8dcc0, [bx, seaY + 0.5, bz], [0.8, 0.08, 2.2], [0, yaw + 0.15, 0]);
    add(BOX, 0xffc060, [at(0, R * 0.6 + len)[0], seaY + 1.4, at(0, R * 0.6 + len)[1]], [0.2, 0.3, 0.2], [0, 0, 0], FLAME_GLOW);
  };
  // 煙囪的煙：往上越來越淡的幾團
  const smoke = (x, y, z) => {
    for (let k = 0; k < 4; k += 1) {
      add(STONE, mix(0xf0f0f4, 0x9aa0b0, k / 5), [x + k * 0.5 + (random() - 0.5) * 0.3, y + k * 1.2, z + (random() - 0.5) * 0.3], [0.5 + k * 0.28, 0.4 + k * 0.2, 0.5 + k * 0.28]);
    }
  };
  const flowers = (x, y, z, R, count) => {
    for (let k = 0; k < count; k += 1) {
      const a = random() * 6.28;
      const d = random() * R * 0.6;
      add(STONE, pickOne([0xffd23c, 0xff8ab0, 0xffffff, 0xb48cff]), [x + Math.cos(a) * d, y + R * 0.2, z + Math.sin(a) * d], [0.28, 0.18, 0.28]);
    }
  };
  const PINE = (x, y, z, s) => {
    add(TRUNK, 0x5a4636, [x, y + s * 0.4, z], [s * 0.18, s * 0.8, s * 0.18]);
    const green = pickOne([0x2f6a3a, 0x3a7a3e, 0x2a5a36]);
    add(SPIRE, green, [x, y + s * 1.2, z], [s * 0.9, s * 1.5, s * 0.9]);
    add(SPIRE, mix(green, 0xffffff, 0.12), [x, y + s * 1.9, z], [s * 0.65, s * 1.2, s * 0.65]);
  };
  const rocks = (x, z, R, count = 4) => {
    for (let k = 0; k < count; k += 1) {
      const a = random() * 6.28;
      const d = k === 0 ? 0 : R * 0.45;
      const s = R * (0.55 + random() * 0.5);
      add(STONE, pickOne(ROCK), [x + Math.cos(a) * d, seaY + s * 0.28, z + Math.sin(a) * d], [s, s * 0.7, s],
        [random() * 3, random() * 6, random() * 3]);
    }
  };
  const cap = (x, z, R, y) => {
    add(STONE, pickOne(GRASS), [x, y, z], [R * 0.85, R * 0.32, R * 0.85], [0, random() * 6, 0]);
    add(STONE, mix(pickOne(GRASS), 0xffffff, 0.12), [x + R * 0.1, y + R * 0.1, z], [R * 0.5, R * 0.2, R * 0.5], [0, random() * 6, 0]);
  };
  const tree = (x, y, z, s) => {
    add(TRUNK, 0x6a4a32, [x, y + s * 0.9, z], [s * 0.2, s * 1.8, s * 0.2]);
    const color = pickOne(GRASS);
    add(STONE, color, [x, y + s * 2.2, z], [s * 0.95, s * 0.8, s * 0.95], [0, random() * 6, 0]);
  };

  // ── 各種島 ──
  const GRASSY = (x, z, R) => {
    rocks(x, z, R);
    const top = seaY + R * 0.5;
    cap(x, z, R, top);
    for (let k = 0; k < 3 + Math.floor(R / 4); k += 1) {
      const a = random() * 6.28;
      const d = random() * R * 0.55;
      tree(x + Math.cos(a) * d, top + R * 0.12, z + Math.sin(a) * d, 1.4 + random() * 1.2);
    }
    // 一間小屋
    const [hx, hz] = [x + R * 0.1, z - R * 0.15];
    add(BOX, 0xe8dcc0, [hx, top + R * 0.28, hz], [2.4, 1.8, 2.0], [0, random() * 3, 0]);
    add(SPIRE, 0xb0503a, [hx, top + R * 0.28 + 1.7, hz], [2.0, 1.5, 1.8], [0, 0.78, 0]);
    add(BOX, 0x6a4a3a, [hx + 0.7, top + R * 0.28 + 2.4, hz - 0.3], [0.45, 1.0, 0.45]);
    smoke(hx + 0.7, top + R * 0.28 + 3.1, hz - 0.3);
    add(BOX, 0xffc060, [hx, top + R * 0.28 + 0.2, hz + 1.02], [0.5, 0.5, 0.06], [0, 0, 0], FLAME_GLOW);
    flowers(x, top + R * 0.1, z, R, 9);
    for (let k = 0; k < 3; k += 1) {
      const a = random() * 6.28;
      PINE(x + Math.cos(a) * R * 0.45, top + R * 0.1, z + Math.sin(a) * R * 0.45, 1.6 + random());
    }
    pier(x, z, R, random() * 6.28);
  };
  const LIGHTHOUSE = (x, z, R) => {
    rocks(x, z, R);
    const top = seaY + R * 0.5;
    cap(x, z, R, top);
    const base = top + R * 0.2;
    add(BOX, 0xe8dcc8, [x, base + 5.5, z], [2.6, 11, 2.6]);
    for (const h of [2.2, 5.6, 9.0]) add(BOX, 0xc0504a, [x, base + h, z], [2.7, 1.3, 2.7]);
    add(BOX, 0x4a3a46, [x, base + 11.2, z], [3.6, 0.45, 3.6]);
    add(BOX, 0xffe090, [x, base + 12.2, z], [1.5, 1.6, 1.5], [0, 0, 0], FLAME_GLOW);
    add(SPIRE, 0xb0503a, [x, base + 13.9, z], [1.5, 1.8, 1.5], [0, 0.78, 0]);
    for (let k = 0; k < 3; k += 1) {
      const a = k * 2.1 + random();
      tree(x + Math.cos(a) * R * 0.5, top + R * 0.1, z + Math.sin(a) * R * 0.5, 1.2 + random());
    }
    flowers(x, top + R * 0.1, z, R, 6);
    pier(x, z, R, random() * 6.28);
  };
  const RUINED = (x, z, R) => {
    rocks(x, z, R);
    const top = seaY + R * 0.5;
    cap(x, z, R, top);
    const base = top + R * 0.2;
    const tone = [0x9a8a9e, 0x8a7a92];
    const arch = random() * 3;
    const at = local(x, z, arch);
    for (const side of [-1, 1]) {
      const [px, pz] = at(side * 2.2, 0);
      add(BOX, tone[0], [px, base + (side < 0 ? 3.2 : 2.0), pz], [1.1, side < 0 ? 6.4 : 4.0, 1.1], [0, arch, 0]);
    }
    const [lx, lz] = at(-1.1, 0);
    add(BOX, tone[1], [lx, base + 6.6, lz], [3.6, 0.9, 1.2], [0, arch, 0.05]);
    for (let k = 0; k < 4; k += 1) {
      const [cx, cz] = at(-5 + k * 1.1, 3 + random());
      add(BOX, pickOne(tone), [cx, base + 0.7 + random() * 1.3, cz], [0.9, 1.4 + random() * 2.2, 0.9], [0, random() * 3, (random() - 0.5) * 0.2]);
    }
    tree(x + R * 0.4, top + R * 0.1, z + R * 0.3, 1.5);
  };
  const ATOLL = (x, z, R) => {
    lagoon(x, z, R * 1.1);
    add(CYL, 0xe8d9a0, [x, seaY + 0.5, z], [R, 1.2, R]);
    add(CYL, 0xf2e6b4, [x, seaY + 1.1, z], [R * 0.78, 0.3, R * 0.78]);
    for (let k = 0; k < 4; k += 1) {
      const a = k * 1.7 + random();
      const px = x + Math.cos(a) * R * 0.45;
      const pz = z + Math.sin(a) * R * 0.45;
      const lean = 0.18 + random() * 0.15;
      add(TRUNK, 0x7a5a3c, [px, seaY + 1.2 + 2.3, pz], [0.28, 4.6, 0.28], [Math.sin(a) * lean, 0, -Math.cos(a) * lean]);
      for (let f = 0; f < 6; f += 1) {
        const fa = (f / 6) * Math.PI * 2;
        add(SPIRE, 0x4f9a40, [px + Math.cos(fa) * 0.9, seaY + 1.2 + 4.5, pz + Math.sin(fa) * 0.9], [0.32, 2.4, 0.32],
          [Math.sin(fa) * 1.25, fa, -Math.cos(fa) * 1.25]);
      }
    }
  };
  const NEEDLES = (x, z, R) => {
    rocks(x, z, R * 0.7, 3);
    for (let k = 0; k < 6; k += 1) {
      const a = random() * 6.28;
      const d = k === 0 ? 0 : R * (0.3 + random() * 0.5);
      const h = (k === 0 ? 30 : 10 + random() * 16);
      const r = (k === 0 ? 4.6 : 2 + random() * 2);
      const px = x + Math.cos(a) * d;
      const pz = z + Math.sin(a) * d;
      add(SPIRE, pickOne(ROCK), [px, seaY + h / 2, pz], [r, h, r], [0, random() * 6, (random() - 0.5) * 0.12]);
      if (k === 0) add(SPIRE, 0xe8eef8, [px, seaY + h - 4, pz], [r * 0.5, 8, r * 0.5], [0, 0, 0]);
    }
  };

  // 小島：十三座，大小和種類輪流
  const kinds = [LIGHTHOUSE, GRASSY, GRASSY, RUINED, ATOLL, NEEDLES, GRASSY, LIGHTHOUSE, RUINED, ATOLL, NEEDLES, GRASSY, GRASSY];
  for (const [index, make] of kinds.entries()) {
    const R = make === NEEDLES ? 9 : make === ATOLL ? 7 + random() * 3 : 6 + random() * 4;
    const spot = place(58 + index * 7, 120 + index * 11, R * 2.4 + 8);
    if (!spot) continue;
    reserve(spot[0], spot[1], R * 2.4);
    if (make !== ATOLL) lagoon(spot[0], spot[1], R);
    make(spot[0], spot[1], R);
  }

  // ── 遠處的大山：帶雪頂的山島，山腳有一圈綠 ──
  for (const [x, z, r, h] of [[-165, -20, 34, 72], [185, -95, 40, 92], [-120, -190, 38, 80], [120, -210, 30, 62], [-210, -95, 30, 56]]) {
    reserve(x, z, r * 1.2);
    add(CYL, 0x3fb8c8, [x, seaY + 0.02, z], [r * 1.3, 0.03, r * 1.3]);
    add(SPIRE, 0x6e6672, [x, seaY + h / 2, z], [r, h, r], [0, random() * 3, 0]);
    add(SPIRE, 0x5e5864, [x + r * 0.55, seaY + h * 0.3, z + r * 0.25], [r * 0.6, h * 0.6, r * 0.6], [0, random() * 3, 0]);
    add(SPIRE, 0x7a7280, [x - r * 0.5, seaY + h * 0.26, z - r * 0.3], [r * 0.55, h * 0.52, r * 0.55], [0, random() * 3, 0]);
    add(SPIRE, 0xf2f6ff, [x, seaY + h * 0.82, z], [r * 0.4, h * 0.36, r * 0.4], [0, 0, 0]);
    add(STONE, 0x4f8a30, [x, seaY + 2, z], [r * 1.05, 5, r * 1.05], [0, 0, 0]);
    add(STONE, 0x3f7a2a, [x + r * 0.4, seaY + 4, z - r * 0.2], [r * 0.7, 6, r * 0.7], [0, 1, 0]);
    // 山腳的松林
    for (let k = 0; k < 22; k += 1) {
      const a = random() * 6.28;
      const d = r * (0.55 + random() * 0.35);
      PINE(x + Math.cos(a) * d, seaY + 3.6 - d * 0.04, z + Math.sin(a) * d, 2.4 + random() * 1.6);
    }
    // 山腰的雲帶和山肩的小雪峰
    for (let k = 0; k < 4; k += 1) {
      const a = random() * 6.28;
      add(STONE, 0xf4f8ff, [x + Math.cos(a) * r * 0.5, seaY + h * (0.42 + random() * 0.12), z + Math.sin(a) * r * 0.5],
        [r * 0.7, 2.2, r * 0.45], [0, a, 0]);
    }
    add(SPIRE, 0xf2f6ff, [x + r * 0.55, seaY + h * 0.52, z + r * 0.25], [r * 0.2, h * 0.2, r * 0.2]);
    // 山壁上的一道瀑布
    const wa = random() * 6.28;
    add(BOX, 0xd8f4ff, [x + Math.cos(wa) * r * 0.38, seaY + h * 0.3, z + Math.sin(wa) * r * 0.38], [1.4, h * 0.45, 0.6], [0.35, wa, 0]);
  }

  // ── 浮空島：底下是倒過來的岩錐，頂上有草、樹或遺跡，邊緣有瀑布 ──
  const sky = [[-95, 24, -30, 9], [105, 34, -70, 11], [-110, 40, -125, 10], [88, 22, 10, 7], [-70, 52, -170, 12], [130, 48, -150, 9]];
  for (const [x, y, z, R] of sky) {
    reserve(x, z, R * 1.6);
    // 垂下來的藤蔓和島底的發光水晶
    for (let k = 0; k < 7; k += 1) {
      const a = random() * 6.28;
      const len = 3 + random() * 6;
      add(BOX, pickOne(GRASS), [x + Math.cos(a) * R * 0.8, y - len / 2, z + Math.sin(a) * R * 0.8], [0.14, len, 0.14], [0, a, (random() - 0.5) * 0.1]);
    }
    for (let k = 0; k < 3; k += 1) {
      const a = random() * 6.28;
      add(SPIRE, pickOne([0x7ff0ff, 0xc59bff]), [x + Math.cos(a) * R * 0.4, y - R * 1.3 - 1, z + Math.sin(a) * R * 0.4], [0.5, 2 + random() * 1.5, 0.5], [Math.PI, a, 0], FLAME_GLOW);
    }
    add(SPIRE, 0x5a5262, [x, y - R * 0.9, z], [R * 0.95, R * 1.8, R * 0.95], [Math.PI, random() * 3, 0]);
    add(SPIRE, 0x6a6070, [x + R * 0.35, y - R * 0.6, z + R * 0.2], [R * 0.5, R * 1.2, R * 0.5], [Math.PI, random() * 3, 0]);
    add(CYL, 0x6a6070, [x, y - 0.3, z], [R, 0.8, R]);
    cap(x, z, R, y + 0.2);
    for (let k = 0; k < 4; k += 1) {
      const a = random() * 6.28;
      tree(x + Math.cos(a) * R * 0.5, y + 0.4, z + Math.sin(a) * R * 0.5, 1.5 + random());
    }
    // 瀑布和水霧
    const wa = random() * 6.28;
    const wx = x + Math.cos(wa) * R * 0.92;
    const wz = z + Math.sin(wa) * R * 0.92;
    add(BOX, 0xd8f4ff, [wx, y - 14, wz], [1.6, 28, 0.35], [0, wa, 0]);
    add(STONE, 0xeaf9ff, [wx, y - 28, wz], [1.6, 0.8, 1.6]);
    // 島上的遺跡小塔
    if (R > 9) {
      add(BOX, 0x9a8a9e, [x - R * 0.2, y + 3, z], [1.8, 6, 1.8]);
      add(SPIRE, 0x7a6a82, [x - R * 0.2, y + 7.2, z], [2.1, 2.6, 2.1], [0, 0.78, 0]);
      add(BOX, 0x7ff0ff, [x - R * 0.2, y + 5.2, z + 0.92], [0.35, 1.0, 0.05], [0, 0, 0], FLAME_GLOW);
    }
  }

  // ── 帆船：船身、船頭、桅杆、帆、尾燈和白色的浪痕 ──
  for (let i = 0; i < 7; i += 1) {
    const spot = place(55, 190, 24);
    if (!spot) continue;
    reserve(spot[0], spot[1], 14);
    const [x, z] = spot;
    const yaw = random() * 6.28;
    const at = local(x, z, yaw);
    const big = i % 3 === 0;
    const scale = big ? 1.5 : 1;
    const wood = pickOne([0x7a5236, 0x6a4630, 0x8a6240]);
    const place3 = (lx, ly, lz) => {
      const [wx, wz] = at(lx * scale, lz * scale);
      return [wx, seaY + ly * scale, wz];
    };
    add(BOX, wood, place3(0, 0.45, 0), [1.7 * scale, 0.9 * scale, 5 * scale], [0, yaw, 0]);
    add(BOX, mix(wood, 0x000000, 0.25), place3(0, 0.96, 0), [1.55 * scale, 0.1 * scale, 4.6 * scale], [0, yaw, 0]);
    add(SPIRE, wood, place3(0, 0.45, 2.9), [0.85 * scale, 1.6 * scale, 0.85 * scale], [Math.PI / 2, yaw, 0]);
    add(BOX, 0xd8f4ff, place3(0, 0.03, -3.4), [1.3 * scale, 0.04, 4.8 * scale], [0, yaw, 0]);
    add(BOX, 0xe4f8ff, place3(0, 0.04, 3.4), [1.4 * scale, 0.04, 1.4 * scale], [0, yaw, 0]);
    const masts = big ? [[0, 1.2], [0, -1.2]] : [[0, 0.3]];
    for (const [mx, mz] of masts) {
      add(TRUNK, 0x5a4636, place3(mx, 3.4, mz), [0.12 * scale, 5.4 * scale, 0.12 * scale], [0, yaw, 0]);
      add(BOX, pickOne([0xf4ecd8, 0xe8dcc0, 0xf2e0c8]), place3(mx, 3.8, mz - 0.2), [0.06, 3.6 * scale, 2.4 * scale], [0, yaw, 0.04], sailMaterial);
      add(BOX, 0xc0504a, place3(mx, 6.3, mz + 0.35), [0.04, 0.4 * scale, 0.9 * scale], [0, yaw, 0], flagMaterial);
    }
    add(BOX, 0xffc060, place3(0.5, 1.5, -2.3), [0.3, 0.4, 0.3], [0, yaw, 0], FLAME_GLOW);
  }

  // ── 鯨魚：露出半個背和尾鰭，噴出水柱 ──
  for (let i = 0; i < 2; i += 1) {
    const spot = place(70, 180, 30);
    if (!spot) continue;
    reserve(spot[0], spot[1], 16);
    const [x, z] = spot;
    const yaw = random() * 6.28;
    const at = local(x, z, yaw);
    add(STONE, 0x3a4a64, [x, seaY + 0.2, z], [2.2, 1.3, 5.6], [0, yaw, 0]);
    add(STONE, 0x8a9ab4, [x, seaY - 0.1, z], [1.9, 0.9, 5.0], [0, yaw, 0]);
    const [tx, tz] = at(0, -5.4);
    add(BOX, 0x3a4a64, [tx, seaY + 1.0, tz], [3.6, 0.2, 1.2], [0.5, yaw, 0]);
    add(BOX, 0xe4f8ff, [x, seaY + 0.1, z], [3.0, 0.04, 8.0], [0, yaw, 0]);
    const [sx, sz] = at(0, 2.2);
    add(SPIRE, 0xe4f8ff, [sx, seaY + 2.4, sz], [0.35, 3.6, 0.35]);
    add(STONE, 0xeaf9ff, [sx, seaY + 4.4, sz], [1.0, 0.5, 1.0]);
  }

  // ── 熱氣球飛船：氣球加船艙，吊在雲層下 ──
  for (const [x, y, z] of [[-60, 36, -75], [75, 42, -120], [-90, 30, 25]]) {
    reserve(x, z, 12);
    const color = pickOne([0xc0504a, 0xd8963a, 0x4a78b0, 0x8a4a9a]);
    add(STONE, color, [x, y + 5.5, z], [3.6, 4.4, 3.6]);
    add(STONE, 0xf4ecd8, [x, y + 7.2, z], [2.4, 1.6, 2.4]);
    add(STONE, mix(color, 0xffffff, 0.35), [x, y + 5.2, z], [3.7, 0.7, 3.7]);
    for (const [ox, oz] of [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]]) {
      add(BOX, 0x4a3a2e, [x + ox * 0.9, y + 2.2, z + oz * 0.9], [0.06, 3.0, 0.06]);
    }
    add(BOX, 0x8a5a3a, [x, y + 0.5, z], [2.0, 1.0, 2.0]);
    add(BOX, 0xffc060, [x, y + 1.2, z], [0.3, 0.3, 0.3], [0, 0, 0], FLAME_GLOW);
  }

  // ── 浮空島之間的繩橋：一格一格的木板，中間下垂 ──
  for (const [a, b] of [[0, 3], [1, 5], [2, 4]]) {
    const [x1, y1, z1, R1] = sky[a];
    const [x2, y2, z2, R2] = sky[b];
    const dx = x2 - x1;
    const dz = z2 - z1;
    const length = Math.hypot(dx, dz);
    if (length > 130) continue;
    const yaw = Math.atan2(dx, dz);
    const planks = Math.floor((length - R1 - R2) / 1.6);
    for (let k = 0; k <= planks; k += 1) {
      const f = k / planks;
      const d = R1 * 0.9 + f * (length - R1 * 0.9 - R2 * 0.9);
      const t = d / length;
      const sag = Math.sin(f * Math.PI) * 4;
      add(BOX, pickOne([0x8a6a4a, 0x75583c]), [x1 + dx * t, y1 + (y2 - y1) * f - sag + 0.3, z1 + dz * t], [1.8, 0.12, 1.1], [0, yaw, 0]);
      if (k % 3 === 0) {
        for (const side of [-1, 1]) {
          add(BOX, 0xb09a72, [x1 + dx * t + Math.cos(yaw) * side * 0.95, y1 + (y2 - y1) * f - sag + 1.1, z1 + dz * t - Math.sin(yaw) * side * 0.95], [0.06, 1.6, 0.06]);
        }
      }
    }
  }

  // 遠山環（一個物件）、雲（一個物件）、海鳥（一個物件）
  const ranges = createRanges(seaY, random);
  root.add(ranges);
  // 地平線上的一圈薄霧：由下往上漸漸透明，讓遠山、海、天空之間有層次
  const hazePositions = [];
  const hazeColors = [];
  for (let i = 0; i <= 120; i += 1) {
    const a = (i / 120) * Math.PI * 2;
    const x = Math.cos(a) * 235;
    const z = Math.sin(a) * 235;
    hazePositions.push(x, seaY, z, x, seaY + 26, z, x, seaY + 60, z);
    hazeColors.push(FOG_DAY.r, FOG_DAY.g, FOG_DAY.b, 0.7, FOG_DAY.r, FOG_DAY.g, FOG_DAY.b, 0.32, FOG_DAY.r, FOG_DAY.g, FOG_DAY.b, 0);
  }
  const hazeIndex = [];
  for (let i = 0; i < 120; i += 1) {
    const k = i * 3;
    hazeIndex.push(k, k + 1, k + 3, k + 1, k + 4, k + 3, k + 1, k + 2, k + 4, k + 2, k + 5, k + 4);
  }
  const hazeGeometry = new THREE.BufferGeometry();
  hazeGeometry.setAttribute('position', new THREE.Float32BufferAttribute(hazePositions, 3));
  hazeGeometry.setAttribute('color', new THREE.Float32BufferAttribute(hazeColors, 4));
  hazeGeometry.setIndex(hazeIndex);
  const haze = new THREE.Mesh(hazeGeometry, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }));
  haze.frustumCulled = false;
  haze.renderOrder = 2;
  haze.name = '地平線薄霧';
  root.add(haze);

  // ── 陽光光束：從太陽方向斜斜打下來的幾道光柱（只在白天出現，微微呼吸） ──
  const sunDir = new THREE.Vector3(-11, 22, 13).normalize();
  const shaftPositions = [];
  const shaftColors = [];
  const shaftIndex = [];
  const shaftRandom = makeRng(5577);
  const sideVector = new THREE.Vector3().crossVectors(sunDir, new THREE.Vector3(0, 1, 0)).normalize();
  for (let i = 0; i < 9; i += 1) {
    const angle = shaftRandom() * 6.28;
    const dist = 22 + shaftRandom() * 60;
    const ox = Math.cos(angle) * dist;
    const oz = Math.sin(angle) * dist;
    const width = 2.5 + shaftRandom() * 4.5;
    const strength = 0.03 + shaftRandom() * 0.04;
    // 兩片交叉的長條，從高空一路斜到地面下方
    for (const cross of [0, 1]) {
      const side = cross ? new THREE.Vector3(0, 0, 1) : sideVector;
      const base = shaftPositions.length / 3;
      for (const [along, w, alpha] of [[85, 0.2, 0], [45, 0.65, strength * 0.7], [10, 1, strength], [-14, 1, 0]]) {
        for (const sign of [-1, 1]) {
          shaftPositions.push(ox + sunDir.x * along + side.x * width * w * sign, sunDir.y * along, oz + sunDir.z * along + side.z * width * w * sign);
          shaftColors.push(1, 0.9, 0.62, alpha);
        }
      }
      for (let s = 0; s < 3; s += 1) {
        const k = base + s * 2;
        shaftIndex.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
  }
  const shaftGeometry = new THREE.BufferGeometry();
  shaftGeometry.setAttribute('position', new THREE.Float32BufferAttribute(shaftPositions, 3));
  shaftGeometry.setAttribute('color', new THREE.Float32BufferAttribute(shaftColors, 4));
  shaftGeometry.setIndex(shaftIndex);
  const shafts = new THREE.Mesh(shaftGeometry, new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  }));
  shafts.frustumCulled = false;
  shafts.renderOrder = 3;
  shafts.name = '陽光光束';
  root.add(shafts);

  // ── 雲：二十四朵，每朵三團，緩緩往 +x 飄；避開山頂漩渦那一帶 ──
  const cloudMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const cloudSeeds = [];
  while (cloudSeeds.length < 32) {
    const a = random() * Math.PI * 2;
    const r = 110 + random() * 190;
    const z = -54 + Math.sin(a) * r;
    if (Math.abs(z + 112) < 70 && Math.abs(Math.cos(a) * r) < 130) continue;
    const cirrus = cloudSeeds.length >= 24; // 後八朵是高處又長又薄的捲雲
    cloudSeeds.push({ x0: Math.cos(a) * r, z, y: seaY + (cirrus ? 95 + random() * 30 : 46 + random() * 36), speed: (cirrus ? 1.6 : 0.5) + random() * 0.8,
      size: cirrus ? 2.2 + random() : 0.8 + random() * 0.9, tilt: random() * 3, thin: cirrus ? 0.3 : 1 });
  }
  const clouds = new THREE.InstancedMesh(STONE, cloudMaterial, cloudSeeds.length * 3);
  clouds.frustumCulled = false;
  clouds.name = '雲';
  clouds.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  root.add(clouds);
  const puffs = [[0, 0, 0, 1], [-0.9, -0.12, 0.2, 0.72], [0.95, -0.08, -0.15, 0.8]];
  const dummy = new THREE.Object3D();

  // ── 海鳥：十四隻，繞著主山盤旋；每隻兩片翅膀，一起拍動 ──
  const wing = new THREE.BufferGeometry();
  wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.18, 0, 0, -0.18, 1.1, 0.04, -0.05], 3));
  wing.computeVertexNormals();
  const birds = new THREE.InstancedMesh(wing, new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }), 28);
  birds.frustumCulled = false;
  birds.name = '海鳥';
  birds.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  root.add(birds);
  const flock = Array.from({ length: 14 }, () => ({
    r: 28 + random() * 46, y: seaY + 14 + random() * 22, a0: random() * 6.28, speed: (0.12 + random() * 0.1) * (random() < 0.5 ? -1 : 1),
    phase: random() * 6.28, size: 0.9 + random() * 0.7, cx: -8 + random() * 16, cz: -50 + random() * 30,
  }));

  const night = new THREE.Color(FOG_NIGHT.r / FOG_DAY.r, FOG_NIGHT.g / FOG_DAY.g, FOG_NIGHT.b / FOG_DAY.b);
  const white = new THREE.Color(1, 1, 1);
  return (dt, position, elapsed) => {
    // 遠山環跟著主角水平移動（永遠在地平線上），顏色從白天的藍灰漸變成山頂的紫
    ranges.position.set(position.x, 0, position.z);
    const shade = THREE.MathUtils.smoothstep(position.y, 1, 20);
    ranges.material.color.copy(white).lerp(night, shade);
    haze.position.copy(ranges.position);
    shafts.position.set(position.x, position.y, position.z);
    shafts.material.opacity = (1 - shade) * (0.85 + 0.15 * Math.sin(elapsed * 0.5));
    shafts.visible = shade < 0.95;
    haze.material.color.copy(ranges.material.color);
    cloudMaterial.color.copy(white).lerp(new THREE.Color(0xc8b4e0), shade * 0.6);
    cloudSeeds.forEach((cloud, i) => {
      const x = ((cloud.x0 + elapsed * cloud.speed + 330) % 660) - 330;
      puffs.forEach(([ox, oy, oz, s], k) => {
        dummy.position.set(x + ox * 11 * cloud.size, cloud.y + oy * 6, cloud.z + oz * 8 * cloud.size);
        dummy.rotation.set(0, cloud.tilt, 0);
        dummy.scale.set(12 * s * cloud.size, 3.6 * s * cloud.size * cloud.thin, 7.5 * s * cloud.size * cloud.thin);
        dummy.updateMatrix();
        clouds.setMatrixAt(i * 3 + k, dummy.matrix);
      });
    });
    clouds.instanceMatrix.needsUpdate = true;
    flock.forEach((bird, i) => {
      const a = bird.a0 + elapsed * bird.speed;
      const px = bird.cx + Math.cos(a) * bird.r;
      const pz = bird.cz + Math.sin(a) * bird.r;
      const dir = Math.sign(bird.speed);
      const heading = Math.atan2(-Math.sin(a) * dir, Math.cos(a) * dir);
      const flap = Math.sin(elapsed * 7 + bird.phase) * 0.55;
      for (const side of [1, -1]) {
        dummy.position.set(px, bird.y + Math.sin(elapsed * 0.7 + bird.phase) * 0.8, pz);
        dummy.rotation.set(0, heading, flap * side);
        dummy.scale.set(side * bird.size, bird.size, bird.size);
        dummy.updateMatrix();
        birds.setMatrixAt(i * 2 + (side > 0 ? 0 : 1), dummy.matrix);
      }
    });
    birds.instanceMatrix.needsUpdate = true;
  };
}
