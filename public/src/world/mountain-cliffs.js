import * as THREE from 'three';
import { createSway, FALLEN, BLADE } from './mountain-decor.js';
import { BANNER, FLAME_GLOW, RUNE_GLOW, makeRng } from './mountain-ruins.js';
import { ARCANE_GLOW, LAVA_GLOW, segment } from './mountain-arena.js';

// ───────────── 每一層的岩壁和附屬小島 ─────────────
// 岩壁：照著平台岩體的真實形狀（同一套環形公式）把細節貼在上面——岩層、裂縫、苔蘚、藤蔓／鎖鏈、
// 瀑布（第四層是熔岩瀑布）、突出的水晶、壁上的陽台與門、刻在岩壁上的符文。
// 附屬小島：每層在左右兩側各有幾座漂浮的小島，帶著各自的主題。
// 全部是裝飾，沒有碰撞，也不動平台本身。

const CYL = new THREE.CylinderGeometry(1, 1, 1, 12);
const SIDE_STONE = [[0xa16a42, 0xc28658], [0x85593f, 0xa97c51], [0x40354e, 0x59506a], [0x241a32, 0x47334e]];
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();

// 讓一個「軸向 +y」的形狀（錐、柱）指向某個方向，回傳 [x, y, z] 旋轉
function pointAt(x, y, z) {
  _quat.setFromUnitVectors(_up, _dir.set(x, y, z).normalize());
  _euler.setFromQuaternion(_quat);
  return [_euler.x, _euler.y, _euler.z];
}

export function addCliffsAndIslets(ctx) {
  const { batch, platforms, zones, groundHeight, entries, geo: { BOX, STONE, SPIRE, TRUNK } } = ctx;
  const seaY = ctx.seaY ?? -5.5;
  const baseY = seaY - 3;
  const random = makeRng(1357);
  const r2 = makeRng(8642); // 第二批新增的細節用獨立亂數，不動前面已定好的排列
  const pick2 = (list) => list[Math.floor(r2() * list.length)];
  const pickOne = (list) => list[Math.floor(random() * list.length)];
  const mix = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();
  const add = (geometry, color, position, scale, rotation = [0, 0, 0], material) => batch.add(geometry, color, position, scale, rotation, material, false);
  const ivyMat = createSway(FALLEN, { amp: 0.05, speed: 1.5, leaf: true });
  const bladeMat = createSway(BLADE, { amp: 0.1, speed: 2.2, gradient: [[0.6, 0.66, 0.5], [1.18, 1.14, 0.8]], leaf: true });
  const flag = createSway(BANNER, { amp: 0.14, speed: 1.8, leaf: true });
  const IVY = [[0x4f8f62, 0x68a874, 0x3f7a55], [0x8a9a3a, 0xb0a840, 0x6f8a30], [0x3f7a7a, 0x5fa0a0, 0x4a8a90], [0x6a3a58, 0x8a4a68, 0x4a2a48]];

  // ───────────── 岩壁 ─────────────
  function makeCliff(k) {
    const surface = platforms[k];
    const pts = surface.points;
    const count = pts.length;
    const [cx, cz] = pts.reduce(([x, z], p) => [x + p[0] / count, z + p[1] / count], [0, 0]);
    const y0 = surface.heightAt(cx, cz);
    const minZ = surface.minZ ?? -Infinity;
    const maxZ = surface.maxZ ?? Infinity;
    const top = pts.map(([x, z]) => [x, y0, z]);
    const rim = top.map(([x, y, z]) => [x, y - Math.min(1, (y - baseY) / 4), z]);
    const ring = (depth, spread) => top.map(([x, y, z], i) => {
      const jag = 0.72 + 0.28 * Math.sin(i * 2.8 + k) ** 2;
      return [x + (x - cx) * spread * jag * surface.flare, THREE.MathUtils.lerp(y, baseY, depth),
        THREE.MathUtils.clamp(z + (z - cz) * spread * jag * 0.27, minZ, maxZ)];
    });
    const layers = [top, rim, ring(0.46, 0.58), ring(1, 1)];
    const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    // 岩壁上的一點：第 i 段邊、沿邊 t（0~1）、往下 d（0 頂面、1 邊緣、2 中段、3 岩腳）
    const point = (i, t, d) => {
      const next = (i + 1) % count;
      const layer = Math.min(2, Math.floor(d));
      const f = d - layer;
      return lerp3(lerp3(layers[layer][i], layers[layer][next], t), lerp3(layers[layer + 1][i], layers[layer + 1][next], t), f);
    };
    const normal = (p) => {
      const x = p[0] - cx;
      const z = p[2] - cz;
      const length = Math.hypot(x, z) || 1;
      return [x / length, z / length];
    };
    // 水面剛好在第幾個 d
    let seaD = 3;
    for (let d = 1; d <= 3; d += 0.02) {
      if (point(0, 0, d)[1] <= seaY) { seaD = d; break; }
    }
    // 這一段岩壁外面是不是空的（沒有別的平台或斜坡）
    const open = (i, t) => {
      const p = point(i, t, 1);
      const [nx, nz] = normal(p);
      return groundHeight(p[0] + nx * 1.6, p[2] + nz * 1.6) === -Infinity && groundHeight(p[0] + nx * 3, p[2] + nz * 3) === -Infinity;
    };
    return { count, point, normal, seaD, open, y0, cx, cz };
  }

  const stoneOf = (k, light) => mix(SIDE_STONE[k][light ? 1 : 0], light ? 0xffffff : 0x000000, light ? 0.18 : 0.22);

  for (let k = 0; k < 4; k += 1) {
    const cliff = makeCliff(k);
    const { count, point, normal, seaD, open } = cliff;
    const ivyColors = IVY[k];

    // 1. 岩層：一條一條突出的岩帶，深淺交錯
    for (let i = 0; i < count; i += 1) {
      if (!open(i, 0.5)) continue;
      for (let b = 0; b < 4; b += 1) {
        const t0 = random() * 0.5;
        const t1 = t0 + 0.3 + random() * 0.5;
        const d = 1.15 + random() * (seaD - 1.4);
        const a = point(i, Math.min(1, t0), d);
        const c = point(i, Math.min(1, t1), d);
        const [nx, nz] = normal(a);
        const length = Math.hypot(c[0] - a[0], c[2] - a[2]);
        if (length < 0.4) continue;
        add(BOX, random() < 0.5 ? stoneOf(k, true) : stoneOf(k, false),
          [(a[0] + c[0]) / 2 + nx * 0.07, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2 + nz * 0.07],
          [length, 0.1 + random() * 0.16, 0.26], [0, Math.atan2(-(c[2] - a[2]), c[0] - a[0]), 0]);
      }
      // 直向的裂縫和一小塊青苔（第四層是發光的裂縫）
      for (let c = 0; c < 2; c += 1) {
        const t = random();
        const d = 1.2 + random() * (seaD - 2);
        const p = point(i, t, d);
        const [nx, nz] = normal(p);
        const len = 0.8 + random() * 1.8;
        if (k === 3 && random() < 0.6) {
          add(BOX, 0xff5a1a, [p[0] + nx * 0.06, p[1] - len / 2, p[2] + nz * 0.06], [0.07, len, 0.1], [0, Math.atan2(nx, nz), (random() - 0.5) * 0.3], LAVA_GLOW);
        } else {
          add(BOX, stoneOf(k, false), [p[0] + nx * 0.05, p[1] - len / 2, p[2] + nz * 0.05], [0.05, len, 0.1], [0, Math.atan2(nx, nz), (random() - 0.5) * 0.3]);
        }
      }
      if (k < 3 && random() < 0.7) {
        const p = point(i, random(), 1.1 + random() * 1.6);
        const [nx, nz] = normal(p);
        add(STONE, pickOne(ivyColors), [p[0] + nx * 0.12, p[1], p[2] + nz * 0.12], [0.5 + random() * 0.5, 0.25, 0.5 + random() * 0.4], [0, random() * 6, 0]);
      }
    }

    // 2. 垂下的東西：第一到三層是藤蔓（長著單片葉子），第四層是鎖鏈，沿岩壁形狀往下垂
    const hangers = k === 3 ? 7 : 6 + k;
    for (let n = 0; n < hangers; n += 1) {
      const i = Math.floor(random() * count);
      if (!open(i, 0.5)) continue;
      const t = random();
      const dEnd = Math.min(seaD - 0.1, 1.5 + random() * 1.6);
      let previous = point(i, t, 1);
      for (let s = 1; s <= 8; s += 1) {
        const p = point(i, t, 1 + (dEnd - 1) * s / 8);
        const [nx, nz] = normal(p);
        const q = [p[0] + nx * 0.14, p[1], p[2] + nz * 0.14];
        const from = [previous[0] + normal(previous)[0] * 0.14, previous[1], previous[2] + normal(previous)[1] * 0.14];
        if (k === 3) {
          segment(batch, BOX, 0x3e3650, from, q, 0.08, undefined, false);
          if (s % 3 === 0) add(SPIRE, 0xff2d9a, [q[0] + nx * 0.1, q[1] - 0.15, q[2] + nz * 0.1], [0.1, 0.28, 0.1], [Math.PI, 0, 0], ARCANE_GLOW);
        } else {
          segment(batch, BOX, mix(ivyColors[2], 0x000000, 0.2), from, q, 0.06, undefined, false);
          if (s % 2 === 0) {
            const size = 1.0 + random() * 0.9;
            add(FALLEN, pickOne(ivyColors), [q[0] + nx * 0.06, q[1], q[2] + nz * 0.06], [size, size, size],
              [0, Math.atan2(nx, nz) + (random() - 0.5), Math.PI / 2 + (random() - 0.5) * 1.1], ivyMat);
          }
        }
        previous = p;
      }
    }

    // 3. 瀑布：水（第三層是發光的魔法水、第四層是熔岩）從邊緣沿著岩壁流到水面，腳下有水霧
    let falls = 0;
    for (let attempt = 0; attempt < 40 && falls < (k === 3 ? 3 : 2); attempt += 1) {
      const i = Math.floor(random() * count);
      const t = random();
      if (!open(i, t) || !open(i, 0.5)) continue;
      falls += 1;
      const water = k === 3 ? 0xff5a1a : k === 2 ? 0x8af0ff : 0xd8f4ff;
      const material = k === 3 ? LAVA_GLOW : k === 2 ? RUNE_GLOW : undefined;
      const steps = 10;
      let previous = point(i, t, 1);
      for (let s = 1; s <= steps; s += 1) {
        const d = 1 + (seaD - 1) * s / steps;
        const p = point(i, t, d);
        const [nx, nz] = normal(p);
        const from = [previous[0] + normal(previous)[0] * 0.2, previous[1], previous[2] + normal(previous)[1] * 0.2];
        const to = [p[0] + nx * 0.2, p[1], p[2] + nz * 0.2];
        // 一段接一段的粗光柱，順著岩壁的斜度，越往下越細
        segment(batch, BOX, water, from, to, 0.62 - s * 0.025, material, false);
        previous = p;
      }
      const base = point(i, t, seaD);
      const [bx, bz] = normal(base);
      if (k < 3) {
        for (let m = 0; m < 3; m += 1) {
          add(STONE, k === 2 ? 0xc8f8ff : 0xf4fbff, [base[0] + bx * (0.6 + m * 0.4) + (random() - 0.5) * 0.6, seaY + 0.3 + m * 0.35, base[2] + bz * (0.6 + m * 0.4)],
            [0.9 - m * 0.15, 0.5, 0.9 - m * 0.15], [random() * 3, random() * 6, 0]);
        }
      } else {
        add(CYL, 0xff7a2a, [base[0] + bx * 0.7, seaY + 0.06, base[2] + bz * 0.7], [1.6, 0.06, 1.6], [0, 0, 0], LAVA_GLOW);
        add(STONE, 0x3a3046, [base[0] + bx * 1.1, seaY + 0.5, base[2] + bz * 1.1], [1.0, 0.8, 1.0], [random() * 3, random() * 6, 0]);
      }
    }

    // 4. 從岩壁長出來的水晶（第二層琥珀、第三層青紫、第四層洋紅加黑曜石）
    if (k >= 1) {
      const crystalColors = k === 1 ? [0xffb347, 0xff8a2a] : k === 2 ? [0x7ff0ff, 0xc59bff, 0x8affd0] : [0xff2d9a, 0xb0207a, 0x7a2cff];
      const material = k === 1 ? FLAME_GLOW : k === 2 ? RUNE_GLOW : ARCANE_GLOW;
      for (let n = 0; n < 5 + k * 2; n += 1) {
        const i = Math.floor(random() * count);
        if (!open(i, 0.5)) continue;
        const p = point(i, random(), 1.3 + random() * (seaD - 1.8));
        const [nx, nz] = normal(p);
        const color = pickOne(crystalColors);
        for (let c = 0; c < 3 + Math.floor(random() * 3); c += 1) {
          const h = 0.5 + random() * 1.2;
          const r = 0.09 + random() * 0.1;
          const rot = pointAt(nx + (random() - 0.5) * 0.7, 0.45 + (random() - 0.5) * 0.5, nz + (random() - 0.5) * 0.7);
          add(SPIRE, color, [p[0] + nx * 0.12 + (random() - 0.5) * 0.3, p[1] + (random() - 0.5) * 0.3, p[2] + nz * 0.12 + (random() - 0.5) * 0.3], [r, h, r], rot, material);
        }
        if (k === 3) {
          const rot = pointAt(nx, -0.2, nz);
          add(SPIRE, 0x1c1426, [p[0] + nx * 0.5, p[1] - 0.2, p[2] + nz * 0.5], [0.22, 1.3, 0.22], rot);
        }
      }
    }

    // 5. 刻在岩壁上的發光符文（第三、四層）
    if (k >= 2) {
      for (let n = 0; n < 5; n += 1) {
        const i = Math.floor(random() * count);
        if (!open(i, 0.5)) continue;
        const p = point(i, 0.3 + random() * 0.4, 1.4 + random() * Math.max(0.2, seaD - 2.2));
        const [nx, nz] = normal(p);
        const yaw = Math.atan2(nx, nz);
        const color = k === 2 ? pickOne([0x7ff0ff, 0xc59bff]) : pickOne([0xff2d9a, 0xff7a2a]);
        const material = k === 2 ? RUNE_GLOW : (color === 0xff2d9a ? ARCANE_GLOW : LAVA_GLOW);
        const at = (lx, ly) => [p[0] + Math.cos(yaw) * lx + nx * 0.13, p[1] + ly, p[2] - Math.sin(yaw) * lx + nz * 0.13];
        add(BOX, color, at(0, 0), [0.09, 1.4, 0.05], [0, yaw, 0], material);
        add(BOX, color, at(0, 0.7), [0.7, 0.09, 0.05], [0, yaw, 0], material);
        add(BOX, color, at(0.28, 0.2), [0.07, 0.6, 0.05], [0, yaw, 0.7], material);
        add(BOX, color, at(-0.28, -0.1), [0.07, 0.5, 0.05], [0, yaw, -0.7], material);
        add(BOX, color, at(0, -0.8), [0.2, 0.2, 0.05], [0, yaw, Math.PI / 4], material);
      }
    }

    // 6. 壁上的陽台（第二、三層）：伸出一塊石板，上面兩根柱子、提燈和欄杆；第三層再加一扇發光的門
    if (k === 1 || k === 2) {
      let balconies = 0;
      for (let attempt = 0; attempt < 30 && balconies < 3; attempt += 1) {
        const i = Math.floor(random() * count);
        if (!open(i, 0.5)) continue;
        const p = point(i, 0.5, 1.5 + random() * 0.5);
        const [nx, nz] = normal(p);
        const yaw = Math.atan2(nx, nz);
        balconies += 1;
        const out = (d) => [p[0] + nx * d, p[2] + nz * d];
        const [sx, sz] = out(0.7);
        add(BOX, mix(SIDE_STONE[k][1], 0x000000, 0.1), [sx, p[1], sz], [1.7, 0.16, 1.6], [0, yaw, 0]);
        add(BOX, mix(SIDE_STONE[k][0], 0x000000, 0.15), [sx, p[1] - 0.35, sz], [0.9, 0.6, 0.9], [0, yaw, 0]);
        for (const side of [-1, 1]) {
          const px = sx + Math.cos(yaw) * side * 0.75 + nx * 0.5;
          const pz = sz - Math.sin(yaw) * side * 0.75 + nz * 0.5;
          add(BOX, 0x6a5a4a, [px, p[1] + 0.55, pz], [0.1, 1.0, 0.1]);
          add(BOX, 0xffc060, [px, p[1] + 1.15, pz], [0.14, 0.22, 0.14], [0, 0, 0], FLAME_GLOW);
        }
        add(BOX, 0x6a5a4a, [sx + nx * 0.5, p[1] + 0.8, sz + nz * 0.5], [1.5, 0.07, 0.07], [0, yaw + Math.PI / 2, 0]);
        if (k === 2) {
          const dp = point(i, 0.5, 1.5 + random() * 0.5);
          void dp;
          const [dx, dz] = out(0.1);
          add(BOX, 0x1a1424, [dx, p[1] + 1.0, dz], [1.1, 1.9, 0.18], [0, yaw, 0]);
          add(BOX, 0x7ff0ff, [dx + nx * 0.1, p[1] + 2.0, dz + nz * 0.1], [1.3, 0.1, 0.06], [0, yaw, 0], RUNE_GLOW);
          add(BOX, 0xc59bff, [dx + nx * 0.1, p[1] + 1.0, dz + nz * 0.1], [0.07, 1.7, 0.05], [0, yaw, 0], RUNE_GLOW);
        }
      }
    }

    // ── 第二批岩壁細節 ──
    // 7. 水線：一圈白色浪花沫、貼著岩壁的藤壺／珊瑚小石（第四層是冒著蒸氣的黑石）
    for (let i = 0; i < count; i += 1) {
      if (!open(i, 0.5)) continue;
      for (let n = 0; n < 3; n += 1) {
        const t = r2();
        const p = point(i, t, seaD);
        const [nx, nz] = normal(p);
        const yaw = Math.atan2(nx, nz);
        add(BOX, k === 3 ? 0x6a5a7a : 0xeafaff, [p[0] + nx * 0.5, seaY + 0.04, p[2] + nz * 0.5], [1.4 + r2() * 1.2, 0.04, 0.6], [0, yaw + 1.57, 0]);
        const s = 0.25 + r2() * 0.4;
        add(STONE, k === 3 ? pick2([0x2a2133, 0x3a2f48]) : pick2([0x9a8a78, 0xc8b8a0, 0xe08a7a, 0xd8a8c0]), [p[0] + nx * 0.2, seaY + s * 0.2, p[2] + nz * 0.2], [s * 1.3, s * 0.6, s], [0, r2() * 6, 0]);
        if (k === 3 && r2() < 0.5) add(STONE, 0xd8d0e0, [p[0] + nx * 0.4, seaY + 1.2 + r2(), p[2] + nz * 0.4], [0.5, 0.4, 0.5]);
      }
    }
    // 8. 石壁上的小平台：長著草（第四層是枯骨尖刺）
    for (let n = 0; n < 6 + k; n += 1) {
      const i = Math.floor(r2() * count);
      if (!open(i, 0.5)) continue;
      const p = point(i, r2(), 1.3 + r2() * Math.max(0.3, seaD - 1.9));
      const [nx, nz] = normal(p);
      const yaw = Math.atan2(nx, nz);
      const w = 0.7 + r2() * 0.9;
      add(BOX, stoneOf(k, true), [p[0] + nx * 0.35, p[1], p[2] + nz * 0.35], [w, 0.14, 0.8], [0, yaw, 0]);
      for (let g = 0; g < 4; g += 1) {
        const ox = (r2() - 0.5) * w;
        if (k === 3) add(SPIRE, 0x1c1426, [p[0] + nx * 0.4 + Math.cos(yaw) * ox, p[1] + 0.3, p[2] + nz * 0.4 - Math.sin(yaw) * ox], [0.07, 0.6, 0.07], [(r2() - 0.5) * 0.4, 0, (r2() - 0.5) * 0.4]);
        else add(BLADE, pick2(IVY[k]), [p[0] + nx * 0.4 + Math.cos(yaw) * ox, p[1] + 0.07, p[2] + nz * 0.4 - Math.sin(yaw) * ox], [0.12, 0.4 + r2() * 0.4, 0.3], [0, r2() * 6, 0], bladeMat);
      }
      if (k < 3 && r2() < 0.5) add(STONE, pick2([0xff8ab0, 0xffd23c, 0xffffff, 0xb48cff]), [p[0] + nx * 0.5, p[1] + 0.2, p[2] + nz * 0.5], [0.15, 0.12, 0.15]);
    }
    // 9. 洞口：一個黑洞，石框，裡面透出火光（第四層透出熔岩光）
    let caves = 0;
    for (let attempt = 0; attempt < 30 && caves < 2; attempt += 1) {
      const i = Math.floor(r2() * count);
      if (!open(i, 0.5)) continue;
      const p = point(i, 0.2 + r2() * 0.6, Math.min(seaD - 0.35, 2.0 + r2() * 0.5));
      const [nx, nz] = normal(p);
      const yaw = Math.atan2(nx, nz);
      caves += 1;
      const at = (lx, d, y) => [p[0] + Math.cos(yaw) * lx + nx * d, p[1] + y, p[2] - Math.sin(yaw) * lx + nz * d];
      add(BOX, 0x0d0a14, at(0, 0.1, 0), [1.3, 1.5, 0.2], [0, yaw, 0]);
      add(BOX, 0x0d0a14, at(0, 0.1, 0.9), [0.9, 0.5, 0.2], [0, yaw, 0]);
      add(BOX, stoneOf(k, true), at(-0.75, 0.2, 0), [0.22, 1.7, 0.3], [0, yaw, 0]);
      add(BOX, stoneOf(k, true), at(0.75, 0.2, 0), [0.22, 1.7, 0.3], [0, yaw, 0]);
      add(BOX, stoneOf(k, true), at(0, 0.2, 1.0), [1.9, 0.24, 0.3], [0, yaw, 0]);
      add(BOX, k === 3 ? 0xff5a1a : 0xffc060, at(0, 0.18, -0.55), [0.5, 0.18, 0.05], [0, yaw, 0], k === 3 ? LAVA_GLOW : FLAME_GLOW);
      add(BOX, stoneOf(k, false), at(0, 0.7, -0.78), [1.7, 0.1, 0.9], [0, yaw, 0]);
    }
    // 10. 邊緣下面倒掛的石筍（鐘乳石）
    for (let n = 0; n < 14; n += 1) {
      const i = Math.floor(r2() * count);
      if (!open(i, 0.5)) continue;
      const p = point(i, r2(), 1.08 + r2() * 0.35);
      const [nx, nz] = normal(p);
      const h = 0.5 + r2() * 1.1;
      add(SPIRE, stoneOf(k, r2() < 0.5), [p[0] + nx * 0.25, p[1] - h / 2, p[2] + nz * 0.25], [0.14 + r2() * 0.1, h, 0.14 + r2() * 0.1], [Math.PI, 0, 0]);
    }
    // 11. 垂直的岩柱稜線（像柱狀節理）
    for (let n = 0; n < 6; n += 1) {
      const i = Math.floor(r2() * count);
      if (!open(i, 0.5)) continue;
      const t = r2();
      const a = point(i, t, 1.15);
      const b = point(i, t, Math.max(1.6, seaD - 0.1));
      const [nx, nz] = normal(a);
      segment(batch, BOX, stoneOf(k, r2() < 0.5), [a[0] + nx * 0.18, a[1], a[2] + nz * 0.18], [b[0] + nx * 0.18, b[1], b[2] + nz * 0.18], 0.28, undefined, false);
    }
    // 12. 繩梯（第四層是鐵鍊梯）：兩條邊加一格格橫木，從邊緣垂下
    if (k !== 2 || r2() < 2) {
      for (let attempt = 0; attempt < 20; attempt += 1) {
        const i = Math.floor(r2() * count);
        if (!open(i, 0.5)) continue;
        const t = 0.35 + r2() * 0.3;
        const dEnd = Math.min(seaD - 0.4, 2.3);
        const a = point(i, t, 1.0);
        const [nx0] = normal(a);
        void nx0;
        const yaw = Math.atan2(normal(a)[0], normal(a)[1]);
        const side = (d, off) => {
          const p = point(i, t, d);
          const [nx, nz] = normal(p);
          return [p[0] + nx * 0.22 + Math.cos(yaw) * off, p[1], p[2] + nz * 0.22 - Math.sin(yaw) * off];
        };
        const steps = 9;
        const rope = k === 3 ? 0x4a4258 : 0xb09a72;
        for (const off of [-0.32, 0.32]) {
          let prev = side(1.0, off);
          for (let s = 1; s <= steps; s += 1) {
            const cur = side(1.0 + (dEnd - 1.0) * s / steps, off);
            segment(batch, BOX, rope, prev, cur, 0.045, undefined, false);
            prev = cur;
          }
        }
        for (let s = 1; s <= steps; s += 1) {
          const l = side(1.0 + (dEnd - 1.0) * s / steps, -0.32);
          const r = side(1.0 + (dEnd - 1.0) * s / steps, 0.32);
          segment(batch, BOX, k === 3 ? 0x6a5a7a : 0x8a6a4a, l, r, 0.06, undefined, false);
        }
        break;
      }
    }
    // 13. 提燈串（第四層是懸掛的小火盆）：沿邊緣下方一排
    {
      const i = Math.floor(r2() * count);
      for (let attempt = 0; attempt < 12 && !open(i, 0.5); attempt += 1) void attempt;
      if (open(i, 0.5)) {
        for (let s = 0; s <= 6; s += 1) {
          const p = point(i, 0.05 + s * 0.15, 1.06 + Math.sin(s / 6 * Math.PI) * 0.1);
          const [nx, nz] = normal(p);
          add(BOX, 0x4a3a2e, [p[0] + nx * 0.14, p[1] + 0.1, p[2] + nz * 0.14], [0.03, 0.2, 0.03]);
          add(k === 3 ? SPIRE : BOX, k === 3 ? 0xff6a1a : pick2([0xffc060, 0xff8a5a, 0xffe08a]), [p[0] + nx * 0.14, p[1] - 0.12, p[2] + nz * 0.14], k === 3 ? [0.14, 0.34, 0.14] : [0.17, 0.22, 0.17], [k === 3 ? Math.PI : 0, 0, 0], FLAME_GLOW);
        }
      }
    }
  }

  // ───────────── 平台外緣的圍欄：第一、二層是木樁繩欄，第四層是黑曜石尖刺牆 ─────────────
  for (let k = 0; k < 4; k += 1) {
    if (k === 2) continue;
    const surface = platforms[k];
    const pts = surface.points;
    const y0 = surface.heightAt();
    const entry = entries[k];
    const { x: cxz, z: czz } = zones[k].center;
    for (let i = 0; i < pts.length; i += 1) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const nx0 = (a[0] + b[0]) / 2 - cxz;
      const nz0 = (a[1] + b[1]) / 2 - czz;
      const nl = Math.hypot(nx0, nz0) || 1;
      const inward = (x, z) => [x - nx0 / nl * 0.45, z - nz0 / nl * 0.45];
      const [mx, mz] = inward((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      // 只裝在真的有地面、周圍也沒有入口和斜坡的邊上
      if (groundHeight(mx, mz) !== y0 || Math.hypot(mx - entry.x, mz - entry.z) < 4.5) continue;
      if (groundHeight(a[0] + nx0 / nl * 1.6, a[1] + nz0 / nl * 1.6) !== -Infinity) continue;
      if (random() < 0.25) continue; // 留幾個缺口
      const yaw = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
      if (k === 3) {
        for (let s = 0; s < Math.floor(length / 0.55); s += 1) {
          const t = (s + 0.5) / Math.floor(length / 0.55);
          const [px, pz] = inward(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
          const h = 0.6 + random() * 1.1;
          add(SPIRE, 0x1c1426, [px, y0 + h / 2, pz], [0.14 + random() * 0.08, h, 0.14 + random() * 0.08], [(random() - 0.5) * 0.25 - nz0 / nl * 0.12, random() * 6, (random() - 0.5) * 0.25 + nx0 / nl * 0.12]);
          if (s % 5 === 2) add(BOX, 0xff5a1a, [px, y0 + 0.08, pz], [0.5, 0.05, 0.1], [0, yaw, 0], LAVA_GLOW);
        }
      } else {
        const posts = Math.max(1, Math.round(length / 1.5));
        for (let s = 0; s <= posts; s += 1) {
          const t = s / posts;
          const [px, pz] = inward(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
          const h = random() < 0.12 ? 0.45 : 0.95;
          add(TRUNK, k === 0 ? 0x8a6a4a : 0x6a4a32, [px, y0 + h / 2, pz], [0.12, h, 0.12], [(random() - 0.5) * 0.08, 0, (random() - 0.5) * 0.08]);
          if (s < posts && h > 0.9) {
            const [qx, qz] = inward(a[0] + (b[0] - a[0]) * (s + 1) / posts, a[1] + (b[1] - a[1]) * (s + 1) / posts);
            for (const hh of [0.45, 0.8]) {
              add(BOX, k === 0 ? 0xd8c090 : 0xb09a72, [(px + qx) / 2, y0 + hh, (pz + qz) / 2], [Math.hypot(qx - px, qz - pz), 0.05, 0.05], [0, Math.atan2(-(qz - pz), qx - px), 0]);
            }
          }
          // 邊緣垂出去的草
          if (random() < 0.5) add(BLADE, 0x78b53a, [px - nx0 / nl * 0.5, y0, pz - nz0 / nl * 0.5], [0.2, 0.7, 0.4], [0, random() * 6, 0.5], bladeMat);
        }
      }
    }
  }

  // ───────────── 附屬小島 ─────────────
  const placed = [];
  const ISLET_THEMES = [
    // 第一層：花、灌木、小樹、野餐毯
    (x, y, z, R) => {
      for (let n = 0; n < 7; n += 1) {
        const a = random() * 6.28;
        const d = random() * R * 0.6;
        add(STONE, pickOne([0xffd23c, 0xff8ab0, 0xffffff, 0xb48cff]), [x + Math.cos(a) * d, y + 0.5, z + Math.sin(a) * d], [0.22, 0.15, 0.22]);
      }
      add(TRUNK, 0x6a4a32, [x + R * 0.2, y + 1.3, z], [0.28, 2.4, 0.28]);
      add(STONE, 0x78b53a, [x + R * 0.2, y + 3.0, z], [1.7, 1.4, 1.7], [0, 1, 0]);
      add(STONE, 0xa9ba44, [x + R * 0.3, y + 3.6, z + 0.2], [1.0, 0.8, 1.0], [0, 2, 0]);
      add(BOX, 0xe05a4a, [x - R * 0.3, y + 0.42, z + R * 0.1], [1.4, 0.04, 1.1], [0, 0.4, 0]);
      add(STONE, 0x4d8c2c, [x - R * 0.55, y + 0.7, z - R * 0.2], [0.7, 0.5, 0.7]);
    },
    // 第二層：橘子樹、落葉、小燈
    (x, y, z, R) => {
      add(TRUNK, 0x6a4a32, [x, y + 1.5, z], [0.34, 2.8, 0.34]);
      add(STONE, 0xe8760f, [x, y + 3.5, z], [2.1, 1.6, 2.1], [0, 1, 0]);
      add(STONE, 0xf79a1c, [x + 0.6, y + 4.1, z - 0.3], [1.3, 1.0, 1.3], [0, 2, 0]);
      for (let n = 0; n < 6; n += 1) {
        const a = n * 1.05;
        add(STONE, 0xff7a12, [x + Math.cos(a) * 1.5, y + 3.1 + Math.sin(a * 2) * 0.3, z + Math.sin(a) * 1.5], [0.2, 0.18, 0.2]);
      }
      for (let n = 0; n < 10; n += 1) {
        const a = random() * 6.28;
        add(STONE, pickOne([0xe8760f, 0xd65a0e, 0xffc23d]), [x + Math.cos(a) * R * 0.6, y + 0.45, z + Math.sin(a) * R * 0.6], [0.3, 0.05, 0.22], [0, random() * 6, 0]);
      }
      add(BOX, 0x6a4a32, [x + R * 0.5, y + 0.8, z + R * 0.2], [0.1, 1.2, 0.1]);
      add(BOX, 0xffc060, [x + R * 0.5, y + 1.5, z + R * 0.2], [0.2, 0.28, 0.2], [0, 0, 0], FLAME_GLOW);
    },
    // 第三層：小遺跡——斷柱、拱、符文石、水晶
    (x, y, z, R) => {
      add(BOX, 0x7a6785, [x - 1.4, y + 1.8, z], [0.9, 3.6, 0.9]);
      add(BOX, 0x6d5b78, [x + 1.4, y + 1.2, z], [0.9, 2.4, 0.9]);
      add(BOX, 0x84708f, [x - 0.2, y + 3.75, z], [3.4, 0.5, 0.9], [0, 0, 0.04]);
      add(BOX, 0x4a3d58, [x + R * 0.35, y + 0.9, z + R * 0.4], [0.9, 1.8, 0.35], [0, 0.5, 0]);
      add(BOX, 0x7ff0ff, [x + R * 0.35 + 0.1, y + 1.2, z + R * 0.4 + 0.12], [0.08, 0.9, 0.04], [0, 0.5, 0], RUNE_GLOW);
      for (let n = 0; n < 4; n += 1) {
        const a = random() * 6.28;
        add(SPIRE, pickOne([0x7ff0ff, 0xc59bff]), [x + Math.cos(a) * R * 0.5, y + 0.6, z + Math.sin(a) * R * 0.5], [0.16, 1.0 + random(), 0.16], [(random() - 0.5) * 0.4, 0, (random() - 0.5) * 0.4], RUNE_GLOW);
      }
      add(BOX, 0xffc060, [x, y + 1.6, z + 0.6], [0.18, 0.24, 0.18], [0, 0, 0], FLAME_GLOW);
    },
    // 第四層：焦黑的岩石、火盆、黑曜石尖、熔岩縫
    (x, y, z, R) => {
      for (let n = 0; n < 4; n += 1) {
        const a = random() * 6.28;
        const s = 0.5 + random() * 0.8;
        add(STONE, 0x1a1222, [x + Math.cos(a) * R * 0.4, y + s * 0.5, z + Math.sin(a) * R * 0.4], [s, s * 0.9, s], [random() * 3, random() * 6, 0]);
      }
      for (let n = 0; n < 5; n += 1) {
        const a = n * 1.3;
        const h = 1 + random() * 2.2;
        add(SPIRE, 0x1c1426, [x + Math.cos(a) * R * 0.55, y + h / 2, z + Math.sin(a) * R * 0.55], [0.3, h, 0.3], [(random() - 0.5) * 0.3, 0, (random() - 0.5) * 0.3]);
      }
      add(BOX, 0x30263c, [x, y + 0.7, z], [0.5, 1.4, 0.5]);
      add(SPIRE, 0xff6a1a, [x, y + 1.9, z], [0.5, 1.4, 0.5], [0, 0, 0], FLAME_GLOW);
      add(SPIRE, 0xffd27a, [x, y + 1.75, z], [0.28, 0.8, 0.28], [0, 0, 0], FLAME_GLOW);
      for (let n = 0; n < 3; n += 1) {
        const a = random() * 6.28;
        add(BOX, 0xff5a1a, [x + Math.cos(a) * R * 0.5, y + 0.45, z + Math.sin(a) * R * 0.5], [0.08, 0.04, 1.2], [0, a, 0], LAVA_GLOW);
      }
    },
  ];


  // 第二批小島建物：每層一種
  const ISLET_EXTRA = [
    // 第一層：小木屋（斜頂）、煙囪、籬笆
    (x, y, z, R) => {
      const hx = x - R * 0.2;
      const hz = z + R * 0.35;
      add(BOX, 0xc8a070, [hx, y + 0.6, hz], [1.5, 1.2, 1.3]);
      add(SPIRE, 0xb0503a, [hx, y + 1.7, hz], [1.35, 1.0, 1.2], [0, 0.78, 0]);
      add(BOX, 0x6a4a3a, [hx + 0.5, y + 1.8, hz - 0.2], [0.25, 0.7, 0.25]);
      add(BOX, 0xffc060, [hx, y + 0.65, hz + 0.66], [0.3, 0.3, 0.05], [0, 0, 0], FLAME_GLOW);
      for (let n = 0; n < 5; n += 1) add(TRUNK, 0x8a6a4a, [x + R * 0.55 + (n - 2) * 0.3 * 0, y + 0.35, z - R * 0.4 + n * 0.45], [0.06, 0.7, 0.06]);
    },
    // 第二層：水井、長椅、木桶
    (x, y, z, R) => {
      add(CYL, 0x9a8a78, [x - R * 0.35, y + 0.35, z + R * 0.3], [0.55, 0.7, 0.55]);
      add(CYL, 0x1a4a6a, [x - R * 0.35, y + 0.72, z + R * 0.3], [0.38, 0.02, 0.38]);
      add(BOX, 0x6a4a32, [x - R * 0.35 - 0.5, y + 1.0, z + R * 0.3], [0.08, 1.2, 0.08]);
      add(BOX, 0x6a4a32, [x - R * 0.35 + 0.5, y + 1.0, z + R * 0.3], [0.08, 1.2, 0.08]);
      add(BOX, 0xb0503a, [x - R * 0.35, y + 1.65, z + R * 0.3], [1.4, 0.12, 0.7], [0, 0, 0.1]);
      add(BOX, 0x8a5a3a, [x + R * 0.3, y + 0.28, z - R * 0.35], [1.2, 0.1, 0.4]);
      add(CYL, 0x7a4a2a, [x + R * 0.5, y + 0.3, z + R * 0.2], [0.28, 0.6, 0.28]);
    },
    // 第三層：半塌的小拱門加火盆、符文方尖碑
    (x, y, z, R) => {
      add(BOX, 0x7a6785, [x + R * 0.3 - 0.8, y + 1.1, z - R * 0.35], [0.5, 2.2, 0.5]);
      add(BOX, 0x7a6785, [x + R * 0.3 + 0.8, y + 0.7, z - R * 0.35], [0.5, 1.4, 0.5]);
      add(BOX, 0x84708f, [x + R * 0.3 - 0.4, y + 2.35, z - R * 0.35], [1.4, 0.3, 0.5], [0, 0, 0.12]);
      add(SPIRE, 0x5a4a68, [x - R * 0.4, y + 1.1, z - R * 0.2], [0.45, 2.2, 0.45]);
      add(BOX, 0x7ff0ff, [x - R * 0.4, y + 1.4, z - R * 0.2 + 0.2], [0.07, 0.7, 0.04], [0, 0, 0], RUNE_GLOW);
      add(BOX, 0x4a3d58, [x + R * 0.1, y + 0.3, z + R * 0.5], [0.5, 0.6, 0.5]);
      add(SPIRE, 0xffb040, [x + R * 0.1, y + 0.85, z + R * 0.5], [0.3, 0.6, 0.3], [0, 0, 0], FLAME_GLOW);
    },
    // 第四層：迷你魔塔——黑塔身、橘色尖頂、洋紅環
    (x, y, z, R) => {
      const tx = x + R * 0.25;
      const tz = z - R * 0.25;
      add(BOX, 0x241a32, [tx, y + 1.2, tz], [0.9, 2.4, 0.9]);
      add(SPIRE, 0xff6a1a, [tx, y + 3.0, tz], [0.9, 1.2, 0.9], [0, 0.78, 0], FLAME_GLOW);
      add(BOX, 0xff2d9a, [tx, y + 1.0, tz], [1.0, 0.07, 1.0], [0, 0, 0], ARCANE_GLOW);
      add(BOX, 0xff2d9a, [tx, y + 1.9, tz], [1.0, 0.07, 1.0], [0, 0.4, 0], ARCANE_GLOW);
      add(BOX, 0x120c18, [tx, y + 0.5, tz + 0.46], [0.3, 0.7, 0.05]);
      for (let n = 0; n < 3; n += 1) add(SPIRE, 0x1c1426, [x - R * 0.5 + n * 0.35, y + 0.6, z + R * 0.3], [0.15, 1.2 - n * 0.2, 0.15], [0.1 * n, 0, 0]);
    },
  ];

  for (let k = 0; k < 4; k += 1) {
    const { x: cx, y: cy, z: cz } = zones[k].center;
    const R = zones[k].radius;
    let made = 0;
    for (let attempt = 0; attempt < 300 && made < 5; attempt += 1) {
      const side = made % 2 ? 1 : -1;
      const x = cx + side * (R + 6 + random() * 14);
      const z = cz + (random() - 0.5) * 30;
      const y = cy + (random() - 0.4) * 5;
      const r = 2 + random() * 2.8;
      if (Math.abs(x) > 46) continue;
      if (placed.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + r + 3 && Math.abs(o.y - y) < 10)) continue;
      // 小島周圍一圈都不能壓到任何平台或斜坡
      let clear = true;
      for (let a = 0; a < 12 && clear; a += 1) {
        for (const extra of [0.6, 1.4]) {
          if (groundHeight(x + Math.cos(a * 0.5236) * (r + extra * 2), z + Math.sin(a * 0.5236) * (r + extra * 2)) !== -Infinity) clear = false;
        }
      }
      if (!clear) continue;
      placed.push({ x, y, z, r });
      made += 1;
      // 島體：倒過來的岩錐、岩盤、草（或焦土）
      const soil = [0x6fa83a, 0xb19a33, 0x5a4b66, 0x2e2438][k];
      add(SPIRE, mix(SIDE_STONE[k][0], 0x000000, 0.1), [x, y - r * 0.9, z], [r * 0.95, r * 1.8, r * 0.95], [Math.PI, random() * 3, 0]);
      add(SPIRE, SIDE_STONE[k][1], [x + r * 0.35, y - r * 0.6, z + r * 0.2], [r * 0.5, r * 1.1, r * 0.5], [Math.PI, random() * 3, 0]);
      add(CYL, SIDE_STONE[k][1], [x, y - 0.3, z], [r, 0.7, r]);
      add(STONE, soil, [x, y + 0.1, z], [r * 0.92, 0.55, r * 0.92], [0, random() * 6, 0]);
      ISLET_THEMES[k](x, y + 0.3, z, r);
      // 小瀑布：邊緣掛下一條水（第四層是熔岩）
      const wa = random() * 6.28;
      const wx = x + Math.cos(wa) * r * 0.88;
      const wz = z + Math.sin(wa) * r * 0.88;
      add(BOX, k === 3 ? 0xff5a1a : k === 2 ? 0x8af0ff : 0xd8f4ff, [wx, y - 3.2, wz], [0.8, 6.4, 0.3], [0, wa, 0], k === 3 ? LAVA_GLOW : k === 2 ? RUNE_GLOW : undefined);
      add(STONE, k === 3 ? 0xff9a4a : 0xf4fbff, [wx, y - 6.6, wz], [0.9, 0.35, 0.9]);
      // 垂下的根或鎖鏈
      for (let n = 0; n < 4; n += 1) {
        const a = random() * 6.28;
        const len = 2 + random() * 4;
        add(BOX, k === 3 ? 0x3e3650 : 0x4a3a2e, [x + Math.cos(a) * r * 0.7, y - len / 2, z + Math.sin(a) * r * 0.7], [0.08, len, 0.08]);
      }
      // 一條連回主平台的鎖鏈（裝飾，不能走）
      const rimX = cx + Math.sign(x - cx) * (R - 1);
      let previous = [x - Math.sign(x - cx) * r * 0.9, y, z];
      for (let s = 1; s <= 10; s += 1) {
        const f = s / 10;
        const p = [THREE.MathUtils.lerp(previous[0], rimX, f * 0 + 0) + (rimX - (x - Math.sign(x - cx) * r * 0.9)) * 0, 0, 0];
        void p;
        const px = (x - Math.sign(x - cx) * r * 0.9) + (rimX - (x - Math.sign(x - cx) * r * 0.9)) * f;
        const pz = z + (cz - z) * f * 0.3;
        const py = y + (cy - y) * f - Math.sin(f * Math.PI) * 1.6 + 0.4;
        segment(batch, BOX, k === 3 ? 0x3e3650 : 0x6a5a4a, previous, [px, py, pz], 0.07, undefined, false);
        if (s % 3 === 0) {
          add(SPIRE, k === 3 ? 0xff2d9a : 0xffc060, [px, py - 0.2, pz], [0.1, 0.25, 0.1], [Math.PI, 0, 0], k === 3 ? ARCANE_GLOW : FLAME_GLOW);
        }
        previous = [px, py, pz];
      }
      // 旗
      add(BOX, 0x4a3a2e, [x - r * 0.4, y + 1.6, z - r * 0.4], [0.08, 2.6, 0.08]);
      add(BANNER, pickOne([0x6a3a8c, 0x2f7f86, 0x8c3a58, 0xc0504a]), [x - r * 0.4 + 0.3, y + 2.7, z - r * 0.4], [0.7, 1.1, 1], [0, Math.PI / 2, Math.PI], flag);
      // 第二批：每座小島再加一組小建物、環繞的小浮石和垂下的發光點
      ISLET_EXTRA[k](x, y + 0.3, z, r);
      for (let n = 0; n < 3; n += 1) {
        const a = r2() * 6.28;
        const d = r + 1.2 + r2() * 1.6;
        const s = 0.3 + r2() * 0.5;
        add(STONE, mix(SIDE_STONE[k][0], 0x000000, 0.1), [x + Math.cos(a) * d, y + (r2() - 0.5) * 2.5, z + Math.sin(a) * d], [s, s * 0.8, s], [r2() * 3, r2() * 6, 0]);
        if (r2() < 0.5) add(STONE, soil, [x + Math.cos(a) * d, y + s * 0.5 + (r2() - 0.5) * 0.0, z + Math.sin(a) * d], [s * 0.7, 0.12, s * 0.7]);
      }
    }
  }
  addTierDetails(ctx, { add, pickOne, random, mix });
  addMoreGround(ctx, { add, mix });
}

// ───────────── 第三、四層地面的更多細節（都不擋路、沒有碰撞）─────────────
function addTierDetails(ctx, { add, pickOne, random, mix }) {
  const { allowed, zones, groundHeight, geo: { BOX, STONE, SPIRE, TRUNK } } = ctx;
  const sway = createSway(BLADE, { amp: 0.08, speed: 2, gradient: [[0.6, 0.66, 0.5], [1.18, 1.14, 0.8]], leaf: true });
  // 在某一層的平台上隨機找 count 個合法的點
  const scatter = (tier, count, pad, make, rMax = 0) => {
    const { x: cx, z: cz } = zones[tier].center;
    const R = zones[tier].radius;
    let made = 0;
    for (let attempt = 0; attempt < count * 14 && made < count; attempt += 1) {
      const a = random() * 6.28;
      const r = (rMax || R) * Math.sqrt(random());
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      if (!allowed(tier, x, z, { pad })) continue;
      made += 1;
      make(x, groundHeight(x, z), z);
    }
  };

  // ── 第三層（遺跡）──
  // 發光蘑菇：細柄加青紫色的傘
  scatter(2, 34, 0.1, (x, y, z) => {
    const h = 0.25 + random() * 0.4;
    const glow = pickOne([0x7ff0ff, 0xc59bff, 0x8affd0]);
    add(TRUNK, 0xd8d0e8, [x, y + h / 2, z], [0.05, h, 0.05]);
    add(STONE, glow, [x, y + h + 0.03, z], [0.2 + random() * 0.12, 0.1, 0.2 + random() * 0.12], [0, 0, 0], RUNE_GLOW);
  });
  // 掉在地上的書卷、散落的碎磚、石頭小徑上的發光踏石
  scatter(2, 20, 0.2, (x, y, z) => {
    const yaw = random() * 6.28;
    add(BOX, 0xe8dcc0, [x, y + 0.03, z], [0.32, 0.05, 0.22], [0, yaw, 0]);
    add(BOX, 0x8a4a58, [x, y + 0.02, z], [0.36, 0.03, 0.26], [0, yaw + 0.2, 0]);
  });
  scatter(2, 26, 0.1, (x, y, z) => {
    const s = 0.12 + random() * 0.2;
    add(BOX, pickOne([0x7a6785, 0x6d5b78, 0x84708f]), [x, y + s * 0.4, z], [s * 1.4, s, s], [random(), random() * 6, random()]);
  });
  scatter(2, 12, 0.3, (x, y, z) => {
    add(BOX, 0x3a2f48, [x, y + 0.04, z], [0.9, 0.08, 0.9], [0, random() * 1.5, 0]);
    add(BOX, 0x7ff0ff, [x, y + 0.09, z], [0.6, 0.02, 0.06], [0, random() * 1.5, 0], RUNE_GLOW);
  });
  // 蛛網：兩片薄三角掛在角落（只是幾片半透明感的灰白小板）
  scatter(2, 8, 0.4, (x, y, z) => {
    const yaw = random() * 6.28;
    add(BOX, 0xd8d4e0, [x, y + 0.5, z], [0.6, 0.02, 0.5], [0.9, yaw, 0]);
    add(BOX, 0xd8d4e0, [x, y + 0.5, z], [0.5, 0.02, 0.6], [0.9, yaw + 1.1, 0]);
  });
  // 垂在地上的長草和藤蔓叢
  scatter(2, 40, 0.1, (x, y, z) => {
    add(BLADE, pickOne([0x5fa07a, 0x4a8a6a, 0x7ab88a]), [x, y, z], [0.12, 0.5 + random() * 0.5, 0.3], [0, random() * 6, 0], sway);
  });

  // ── 第四層（山頂）──
  // 灰燼堆與餘燼：深色小丘加一點會發光的碎火
  scatter(3, 30, 0.1, (x, y, z) => {
    const s = 0.25 + random() * 0.35;
    add(STONE, 0x2a2133, [x, y + s * 0.2, z], [s * 1.5, s * 0.4, s * 1.2], [0, random() * 6, 0]);
    if (random() < 0.7) add(STONE, pickOne([0xff7a2a, 0xff4a1a, 0xffc060]), [x + (random() - 0.5) * s, y + s * 0.45, z + (random() - 0.5) * s], [0.07, 0.07, 0.07], [0, 0, 0], FLAME_GLOW);
  });
  // 骷髏頭堆
  scatter(3, 10, 0.3, (x, y, z) => {
    for (let k = 0; k < 3; k += 1) {
      const px = x + (random() - 0.5) * 0.5;
      const pz = z + (random() - 0.5) * 0.5;
      const py = y + 0.12 + (k === 2 ? 0.2 : 0);
      add(STONE, 0xd8d0c0, [px, py, pz], [0.14, 0.12, 0.14]);
      add(BOX, 0x120c18, [px + 0.05, py + 0.02, pz + 0.1], [0.04, 0.04, 0.03]);
      add(BOX, 0x120c18, [px - 0.05, py + 0.02, pz + 0.1], [0.04, 0.04, 0.03]);
    }
  });
  // 倒插的黑色尖樁、地上的小熔岩池
  scatter(3, 16, 0.3, (x, y, z) => {
    const h = 0.4 + random() * 0.7;
    add(SPIRE, 0x1c1426, [x, y + h / 2, z], [0.1, h, 0.1], [(random() - 0.5) * 0.4, 0, (random() - 0.5) * 0.4]);
  });
  scatter(3, 9, 0.5, (x, y, z) => {
    const r = 0.3 + random() * 0.4;
    add(STONE, 0x2a2133, [x, y + 0.02, z], [r * 1.35, 0.03, r * 1.35]);
    add(STONE, 0xff5a1a, [x, y + 0.05, z], [r, 0.02, r], [0, random() * 6, 0], LAVA_GLOW);
  });
  // 發光洋紅小水晶碎片
  scatter(3, 22, 0.2, (x, y, z) => {
    const h = 0.2 + random() * 0.35;
    add(SPIRE, pickOne([0xff2d9a, 0xb0207a, 0x7a2cff]), [x, y + h / 2, z], [0.07, h, 0.07], [(random() - 0.5) * 0.5, 0, (random() - 0.5) * 0.5], ARCANE_GLOW);
  });
  void mix;
}

// ───────────── 所有層地面的更多細節 + 第三層加碼 ─────────────
function addMoreGround(ctx, { add, mix }) {
  const { allowed, zones, groundHeight, geo: { BOX, STONE, SPIRE, TRUNK } } = ctx;
  const random = makeRng(97531);
  const pickOne = (list) => list[Math.floor(random() * list.length)];
  const sway = createSway(BLADE, { amp: 0.09, speed: 2.1, gradient: [[0.6, 0.66, 0.5], [1.18, 1.14, 0.8]], leaf: true });
  const scatter = (tier, count, pad, make) => {
    const { x: cx, z: cz } = zones[tier].center;
    const R = zones[tier].radius;
    let made = 0;
    for (let attempt = 0; attempt < count * 14 && made < count; attempt += 1) {
      const a = random() * 6.28;
      const r = R * Math.sqrt(random());
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      if (!allowed(tier, x, z, { pad })) continue;
      made += 1;
      make(x, groundHeight(x, z), z);
    }
  };
  // ── 第一層：紅蘑菇、踏腳石、倒木、花圈、長草、野莓叢 ──
  scatter(0, 26, 0.1, (x, y, z) => {
    const h = 0.12 + random() * 0.18;
    add(TRUNK, 0xf2ead8, [x, y + h / 2, z], [0.04, h, 0.04]);
    add(STONE, 0xd8402a, [x, y + h + 0.02, z], [0.14, 0.08, 0.14]);
    add(STONE, 0xffffff, [x + 0.04, y + h + 0.07, z], [0.03, 0.02, 0.03]);
  });
  scatter(0, 16, 0.2, (x, y, z) => {
    add(CYL, pickOne([0x9a9a8a, 0x8a8a7a, 0xaaa898]), [x, y + 0.03, z], [0.3 + random() * 0.15, 0.06, 0.3 + random() * 0.15]);
  });
  scatter(0, 4, 0.8, (x, y, z) => {
    const yaw = random() * 6.28;
    add(TRUNK, 0x6a4a32, [x, y + 0.2, z], [0.2, 1.8, 0.2], [0, yaw, Math.PI / 2]);
    add(STONE, 0x4f8c3a, [x, y + 0.34, z], [0.5, 0.15, 0.3], [0, yaw, 0]);
  });
  scatter(0, 8, 0.4, (x, y, z) => {
    const c = pickOne([0xffd23c, 0xff8ab0, 0xffffff, 0xb48cff]);
    for (let n = 0; n < 7; n += 1) add(STONE, c, [x + Math.cos(n * 0.9) * 0.4, y + 0.1, z + Math.sin(n * 0.9) * 0.4], [0.1, 0.08, 0.1]);
    add(STONE, 0xffe27a, [x, y + 0.1, z], [0.12, 0.09, 0.12]);
  });
  scatter(0, 20, 0.2, (x, y, z) => {
    add(BLADE, pickOne([0x5c9a2b, 0x78b53a, 0x93c944]), [x, y, z], [0.12, 0.45 + random() * 0.4, 0.3], [0, random() * 6, 0], sway);
  });
  scatter(0, 6, 0.4, (x, y, z) => {
    add(STONE, 0x3f7a2a, [x, y + 0.22, z], [0.4, 0.3, 0.4], [0, random() * 6, 0]);
    for (let n = 0; n < 5; n += 1) add(STONE, 0xc02a3a, [x + (random() - 0.5) * 0.5, y + 0.3 + random() * 0.15, z + (random() - 0.5) * 0.5], [0.06, 0.06, 0.06]);
  });
  // ── 第二層：橘子籃、樹墩、橘色蘑菇、乾草堆、小燈柱 ──
  scatter(1, 8, 0.4, (x, y, z) => {
    add(BOX, 0x8a5a3a, [x, y + 0.14, z], [0.5, 0.28, 0.4], [0, random() * 6, 0]);
    for (let n = 0; n < 5; n += 1) add(STONE, 0xff7a12, [x + (random() - 0.5) * 0.3, y + 0.3, z + (random() - 0.5) * 0.25], [0.11, 0.1, 0.11]);
  });
  scatter(1, 6, 0.5, (x, y, z) => {
    const r = 0.22 + random() * 0.15;
    add(TRUNK, 0x6a4a32, [x, y + 0.14, z], [r, 0.28, r]);
    add(CYL, 0xc89a6a, [x, y + 0.29, z], [r * 0.95, 0.03, r * 0.95]);
  });
  scatter(1, 24, 0.1, (x, y, z) => {
    const h = 0.1 + random() * 0.2;
    add(TRUNK, 0xf2e0c8, [x, y + h / 2, z], [0.04, h, 0.04]);
    add(STONE, pickOne([0xff8a2a, 0xe8760f, 0xffb347]), [x, y + h + 0.02, z], [0.15, 0.08, 0.15]);
  });
  scatter(1, 4, 0.6, (x, y, z) => {
    add(STONE, 0xe0c060, [x, y + 0.3, z], [0.7, 0.6, 0.6], [0, random() * 6, 0]);
    add(BOX, 0x6a4a32, [x + 0.1, y + 0.6, z], [0.04, 0.9, 0.04], [0, 0, 0.3]);
  });
  scatter(1, 6, 0.4, (x, y, z) => {
    add(BOX, 0x6a4a32, [x, y + 0.5, z], [0.07, 1.0, 0.07]);
    add(BOX, 0xffc060, [x, y + 1.08, z], [0.17, 0.22, 0.17], [0, 0, 0], FLAME_GLOW);
  });
  scatter(1, 20, 0.15, (x, y, z) => {
    add(BLADE, pickOne([0xb0a840, 0x8a9a3a, 0xc9b44a]), [x, y, z], [0.1, 0.4 + random() * 0.4, 0.3], [0, random() * 6, 0], sway);
  });
  // ── 第三層加碼：斷像、燭台群、符文沙圈、鎖鏈、傾倒的石棺、地裂 ──
  scatter(2, 6, 0.6, (x, y, z) => {
    add(BOX, 0x7a6785, [x, y + 0.2, z], [0.7, 0.4, 0.7]);
    add(BOX, 0x84708f, [x, y + 0.6, z], [0.4, 0.5, 0.3], [0.2, random() * 6, 0.1]);
    add(STONE, 0x8a7a98, [x + 0.3, y + 0.15, z + 0.3], [0.22, 0.2, 0.2], [random(), random() * 6, 0]);
  });
  scatter(2, 9, 0.4, (x, y, z) => {
    for (let n = 0; n < 4; n += 1) {
      const px = x + (random() - 0.5) * 0.6;
      const pz = z + (random() - 0.5) * 0.6;
      const h = 0.1 + random() * 0.2;
      add(CYL, 0xe8dcc0, [px, y + h / 2, pz], [0.05, h, 0.05]);
      add(STONE, 0xffc060, [px, y + h + 0.05, pz], [0.04, 0.07, 0.04], [0, 0, 0], FLAME_GLOW);
    }
  });
  scatter(2, 6, 0.8, (x, y, z) => {
    const r = 0.7 + random() * 0.4;
    add(CYL, 0x3a2f48, [x, y + 0.02, z], [r, 0.03, r]);
    add(CYL, 0x7ff0ff, [x, y + 0.045, z], [r * 0.92, 0.01, r * 0.92], [0, 0, 0], RUNE_GLOW);
    add(CYL, 0x3a2f48, [x, y + 0.06, z], [r * 0.84, 0.02, r * 0.84]);
    add(BOX, 0xc59bff, [x, y + 0.075, z], [r * 1.4, 0.01, 0.05], [0, random() * 3, 0], RUNE_GLOW);
  });
  scatter(2, 5, 0.5, (x, y, z) => {
    const yaw = random() * 6.28;
    add(BOX, 0x6a5a7a, [x, y + 0.2, z], [1.4, 0.4, 0.6], [0, yaw, 0.05]);
    add(BOX, 0x84708f, [x + Math.cos(yaw) * 0.9, y + 0.3, z - Math.sin(yaw) * 0.9], [0.7, 0.1, 0.55], [0.2, yaw + 0.4, 0.3]);
  });
  scatter(2, 10, 0.2, (x, y, z) => {
    const yaw = random() * 6.28;
    add(BOX, 0x0d0a14, [x, y + 0.012, z], [0.07, 0.02, 0.8 + random() * 1.0], [0, yaw, 0]);
    add(BOX, 0x7ff0ff, [x, y + 0.025, z], [0.025, 0.01, 0.5], [0, yaw, 0], RUNE_GLOW);
  });
  scatter(2, 8, 0.3, (x, y, z) => {
    const yaw = random() * 6.28;
    for (let n = 0; n < 5; n += 1) add(STONE, 0x6a6a74, [x + Math.cos(yaw) * n * 0.18, y + 0.04, z - Math.sin(yaw) * n * 0.18], [0.1, 0.04, 0.07], [0, yaw + n, 0]);
  });
  scatter(2, 8, 0.3, (x, y, z) => {
    add(BOX, 0x9a9aa8, [x, y + 0.03, z], [0.5, 0.05, 0.32], [0, random() * 6, 0.05]);
    add(BOX, 0x3a2f48, [x + 0.12, y + 0.06, z], [0.03, 0.03, 0.3], [0, random() * 6, 0]);
  });
  // ── 第四層加碼：斷旗杆、碎盔甲、焦黑樹根、發光地縫 ──
  scatter(3, 8, 0.4, (x, y, z) => {
    const yaw = random() * 6.28;
    add(BOX, 0x3a3046, [x, y + 0.05, z], [0.06, 0.06, 1.2], [0.1, yaw, 0]);
    add(BOX, 0x8c1a3a, [x, y + 0.04, z], [0.5, 0.02, 0.4], [0, yaw + 0.3, 0]);
  });
  scatter(3, 8, 0.3, (x, y, z) => {
    add(STONE, 0x6a6a78, [x, y + 0.12, z], [0.22, 0.16, 0.22], [0.3, random() * 6, 0.2]);
    add(BOX, 0xff5a1a, [x, y + 0.2, z + 0.08], [0.12, 0.02, 0.03], [0, 0, 0], LAVA_GLOW);
  });
  scatter(3, 8, 0.3, (x, y, z) => {
    const yaw = random() * 6.28;
    for (let n = 0; n < 4; n += 1) add(SPIRE, 0x1a1222, [x + Math.cos(yaw + n) * 0.2, y + 0.15, z + Math.sin(yaw + n) * 0.2], [0.07, 0.5 + random() * 0.3, 0.07], [Math.cos(yaw + n) * 0.9, 0, Math.sin(yaw + n) * 0.9]);
  });
  scatter(3, 10, 0.2, (x, y, z) => {
    const yaw = random() * 6.28;
    add(BOX, 0xff5a1a, [x, y + 0.015, z], [0.05, 0.015, 0.9 + random() * 0.8], [0, yaw, 0], LAVA_GLOW);
    add(BOX, 0xffc060, [x, y + 0.025, z], [0.02, 0.01, 0.5], [0, yaw, 0], LAVA_GLOW);
  });
  void mix;
}
