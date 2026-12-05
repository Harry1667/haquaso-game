import * as THREE from 'three';
import { FLAME_GLOW, makeRng } from './mountain-ruins.js';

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
  }

  // ── 浮空島：底下是倒過來的岩錐，頂上有草、樹或遺跡，邊緣有瀑布 ──
  for (const [x, y, z, R] of [[-95, 24, -30, 9], [105, 34, -70, 11], [-110, 40, -125, 10], [88, 22, 10, 7], [-70, 52, -170, 12], [130, 48, -150, 9]]) {
    reserve(x, z, R * 1.6);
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
      add(BOX, pickOne([0xf4ecd8, 0xe8dcc0, 0xf2e0c8]), place3(mx, 3.8, mz - 0.2), [0.06, 3.6 * scale, 2.4 * scale], [0, yaw, 0.04]);
      add(BOX, 0xc0504a, place3(mx, 6.3, mz + 0.35), [0.04, 0.4 * scale, 0.9 * scale], [0, yaw, 0]);
    }
    add(BOX, 0xffc060, place3(0.5, 1.5, -2.3), [0.3, 0.4, 0.3], [0, yaw, 0], FLAME_GLOW);
  }

  // 遠山環（一個物件）、雲（一個物件）、海鳥（一個物件）
  const ranges = createRanges(seaY, random);
  root.add(ranges);

  // ── 雲：二十四朵，每朵三團，緩緩往 +x 飄；避開山頂漩渦那一帶 ──
  const cloudMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const cloudSeeds = [];
  while (cloudSeeds.length < 24) {
    const a = random() * Math.PI * 2;
    const r = 110 + random() * 190;
    const z = -54 + Math.sin(a) * r;
    if (Math.abs(z + 112) < 70 && Math.abs(Math.cos(a) * r) < 130) continue;
    cloudSeeds.push({ x0: Math.cos(a) * r, z, y: seaY + 46 + random() * 36, speed: 0.5 + random() * 0.8, size: 0.8 + random() * 0.9, tilt: random() * 3 });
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
    cloudMaterial.color.copy(white).lerp(new THREE.Color(0xc8b4e0), shade * 0.6);
    cloudSeeds.forEach((cloud, i) => {
      const x = ((cloud.x0 + elapsed * cloud.speed + 330) % 660) - 330;
      puffs.forEach(([ox, oy, oz, s], k) => {
        dummy.position.set(x + ox * 11 * cloud.size, cloud.y + oy * 6, cloud.z + oz * 8 * cloud.size);
        dummy.rotation.set(0, cloud.tilt, 0);
        dummy.scale.set(12 * s * cloud.size, 3.6 * s * cloud.size, 7.5 * s * cloud.size);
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
