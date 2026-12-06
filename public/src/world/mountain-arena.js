import * as THREE from 'three';
import { BANNER, FLAME_GLOW, makeRng } from './mountain-ruins.js';
import { createSway } from './mountain-decor.js';

// ───────────── 山頂：打魔王的地方 ─────────────
// 地上的魔法陣和熔岩裂縫、熔岩外緣、火柱、黑曜水晶、插在地上的斷兵器、骸骨、焦黑的岩石、
// 塔與塔之間的鎖鏈和旗、從塔尖射向天空漩渦的光束、繞著場地轉的符文環。
// 擋人的東西只放在離平台中心 7.6 公尺以外（繞魔王的路線不能被擋）；其餘全是裝飾，沒有碰撞。

// 兩種發光材質：洋紅（魔法）和橘紅（熔岩），各自有不同節奏的明暗
export const ARCANE_GLOW = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
export const LAVA_GLOW = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
const BEAM_GLOW = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });

const DISC = new THREE.CylinderGeometry(1, 1, 1, 24);
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _forward = new THREE.Vector3(0, 0, 1);
const _dir = new THREE.Vector3();

// 兩點之間放一根細長的方盒（用來畫光束、鎖鏈）
export function segment(batch, BOX, color, a, b, thickness, material, shadow = false) {
  _dir.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const length = _dir.length();
  _quat.setFromUnitVectors(_forward, _dir.normalize());
  _euler.setFromQuaternion(_quat);
  batch.add(BOX, color, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], [thickness, thickness, length],
    [_euler.x, _euler.y, _euler.z], material, shadow);
}

export function addArenaDecor(ctx) {
  const { batch, zones, groundHeight, allowed, obstacles, geo: { BOX, STONE, SPIRE } } = ctx;
  const random = makeRng(666);
  const pickOne = (list) => list[Math.floor(random() * list.length)];
  const { x: cx, y, z: cz } = zones[3].center;
  const forge = ctx.forges[3];
  const entry = ctx.entries[3];
  const flag = createSway(BANNER, { amp: 0.14, speed: 1.7, leaf: true });

  // 平台邊緣離中心多遠（沿某個角度往外找第一個不是平台的點）
  const edgeAt = (angle) => {
    for (let r = 12.5; r > 6; r -= 0.1) {
      if (groundHeight(cx + Math.cos(angle) * r, cz + Math.sin(angle) * r) === y) return r;
    }
    return 0;
  };
  // 魔王腳下是不是有東西擋著（平台上的地面貼圖不用躲步道，只躲鍛造台）
  const decalOk = (x, zz) => groundHeight(x, zz) === y && Math.hypot(x - forge.x, zz - forge.z) > 1.5;
  const nearEntry = (x, zz, d) => Math.hypot(x - entry.x, zz - entry.z) < d;

  // ① 魔法陣：兩圈發光環、六芒星、環與環之間的符文、中心的光盤
  const ring = (radius, width, color, material, gaps = 0) => {
    const count = Math.max(24, Math.round(radius * 9));
    for (let i = 0; i < count; i += 1) {
      if (gaps && i % gaps === 0) continue;
      const a = (i / count) * Math.PI * 2;
      const px = cx + Math.cos(a) * radius;
      const pz = cz + Math.sin(a) * radius;
      if (!decalOk(px, pz)) continue;
      batch.add(BOX, color, [px, y + 0.034, pz], [(Math.PI * 2 * radius) / count * 1.03, 0.02, width], [0, -a - Math.PI / 2, 0], material, false);
    }
  };
  ring(3.3, 0.09, 0xff2d9a, ARCANE_GLOW);
  ring(5.5, 0.12, 0xff7a2a, LAVA_GLOW, 9);
  ring(7.3, 0.08, 0xff2d9a, ARCANE_GLOW);
  for (const [start, color, material] of [[Math.PI / 2, 0xff2d9a, ARCANE_GLOW], [Math.PI / 2 + Math.PI / 3, 0xff7a2a, LAVA_GLOW]]) {
    const radius = 7.3;
    const verts = [0, 1, 2].map((k) => {
      const a = start + (k * Math.PI * 2) / 3;
      return [cx + Math.cos(a) * radius, cz + Math.sin(a) * radius];
    });
    for (let k = 0; k < 3; k += 1) {
      const [ax, az] = verts[k];
      const [bx, bz] = verts[(k + 1) % 3];
      const length = Math.hypot(bx - ax, bz - az);
      // 一條邊切成 12 小段，被鍛造台擋住的段落自動跳過
      for (let s = 0; s < 12; s += 1) {
        const t = (s + 0.5) / 12;
        const px = ax + (bx - ax) * t;
        const pz = az + (bz - az) * t;
        if (!decalOk(px, pz)) continue;
        batch.add(BOX, color, [px, y + 0.032, pz], [length / 12 * 1.02, 0.02, 0.1], [0, Math.atan2(-(bz - az), bx - ax), 0], material, false);
      }
      batch.add(BOX, color, [ax, y + 0.038, az], [0.32, 0.03, 0.32], [0, Math.PI / 4, 0], material, false);
    }
  }
  // 環與環之間的符文：十二組，每組三筆
  for (let k = 0; k < 12; k += 1) {
    const a = (k / 12) * Math.PI * 2 + 0.13;
    const r = 4.4;
    const px = cx + Math.cos(a) * r;
    const pz = cz + Math.sin(a) * r;
    if (!decalOk(px, pz)) continue;
    const color = k % 2 ? 0xff7a2a : 0xff2d9a;
    const material = k % 2 ? LAVA_GLOW : ARCANE_GLOW;
    batch.add(BOX, color, [px, y + 0.036, pz], [0.07, 0.02, 0.55], [0, -a, 0], material, false);
    batch.add(BOX, color, [px + Math.cos(a) * 0.1, y + 0.036, pz + Math.sin(a) * 0.1], [0.34, 0.02, 0.07], [0, -a + Math.PI / 2 + 0.4, 0], material, false);
    batch.add(BOX, color, [px - Math.cos(a) * 0.2, y + 0.036, pz - Math.sin(a) * 0.2], [0.14, 0.02, 0.14], [0, -a + Math.PI / 4, 0], material, false);
  }
  // 魔王腳下的三層基座和中心光盤
  for (const [radius, height, tone] of [[3.0, 0.03, 0x2c2236], [2.55, 0.04, 0x352a40], [2.1, 0.05, 0x3e3249]]) {
    batch.add(DISC, tone, [cx, y + height / 2, cz], [radius, height, radius], [0, 0, 0], undefined, false);
  }
  batch.add(DISC, 0xff2d9a, [cx, y + 0.052, cz], [1.55, 0.02, 1.55], [0, 0, 0], ARCANE_GLOW, false);
  batch.add(DISC, 0x1c1426, [cx, y + 0.058, cz], [1.4, 0.02, 1.4], [0, 0, 0], undefined, false);
  batch.add(DISC, 0xff7a2a, [cx, y + 0.064, cz], [0.5, 0.02, 0.5], [0, 0, 0], LAVA_GLOW, false);

  // ② 熔岩裂縫：從中心往外爬的鋸齒狀光縫，越往外越細
  for (let c = 0; c < 14; c += 1) {
    let a = (c / 14) * Math.PI * 2 + random() * 0.3;
    let r = 2.2 + random();
    let px = cx + Math.cos(a) * r;
    let pz = cz + Math.sin(a) * r;
    for (let s = 0; s < 6; s += 1) {
      a += (random() - 0.5) * 0.5;
      const step = 0.9 + random() * 1.1;
      const nx = px + Math.cos(a) * step;
      const nz = pz + Math.sin(a) * step;
      if (decalOk(nx, nz) && Math.hypot(nx - cx, nz - cz) < 9.8) {
        const width = 0.2 - s * 0.022;
        batch.add(BOX, s < 2 ? 0xffb347 : 0xff5a1a, [(px + nx) / 2, y + 0.03, (pz + nz) / 2], [width, 0.025, step * 1.06],
          [0, Math.atan2(nx - px, nz - pz), 0], LAVA_GLOW, false);
        // 支岔
        if (s % 2 === 1 && random() < 0.8) {
          const fa = a + (random() < 0.5 ? -1 : 1) * (0.7 + random() * 0.5);
          const fl = 0.5 + random() * 0.7;
          batch.add(BOX, 0xff5a1a, [(px + nx) / 2 + Math.cos(fa) * fl / 2, y + 0.03, (pz + nz) / 2 + Math.sin(fa) * fl / 2],
            [0.07, 0.02, fl], [0, Math.atan2(Math.cos(fa), Math.sin(fa)), 0], LAVA_GLOW, false);
        }
      }
      px = nx;
      pz = nz;
    }
  }

  // ③ 熔岩外緣：沿著平台真正的邊緣鋪一圈發光的接縫，缺口留給入口
  for (let i = 0; i < 120; i += 1) {
    const a = (i / 120) * Math.PI * 2;
    const edge = edgeAt(a);
    if (!edge) continue;
    const px = cx + Math.cos(a) * (edge - 0.28);
    const pz = cz + Math.sin(a) * (edge - 0.28);
    if (nearEntry(px, pz, 2.6)) continue;
    batch.add(BOX, i % 3 ? 0xff5a1a : 0xffa040, [px, y + 0.03, pz], [0.2 + random() * 0.08, 0.03, (Math.PI * 2 * edge) / 120 * 1.1],
      [0, -a, 0], LAVA_GLOW, false);
    // 邊緣的碎岩，一塊一塊往外突出
    if (i % 4 === 0) {
      const size = 0.25 + random() * 0.35;
      batch.add(STONE, 0x1e1628, [cx + Math.cos(a) * (edge - 0.05), y + size * 0.3, cz + Math.sin(a) * (edge - 0.05)],
        [size, size * 0.8, size], [random() * 3, random() * 6, random() * 3], undefined, true);
    }
  }

  // ④ 火柱：沿著外圈立八根，頂上燃著大火，柱身有洋紅的符文帶
  let pillars = 0;
  const pillarSpots = [];
  for (let i = 0; i < 16 && pillars < 8; i += 1) {
    const a = (i / 16) * Math.PI * 2 + 0.2;
    const edge = edgeAt(a);
    if (!edge) continue;
    const px = cx + Math.cos(a) * (edge - 1.5);
    const pz = cz + Math.sin(a) * (edge - 1.5);
    if (!allowed(3, px, pz, { solid: true, pad: 0.3 })) continue;
    pillars += 1;
    pillarSpots.push([px, pz]);
    obstacles.push({ x: px, z: pz, r: 0.75 });
    batch.solid(BOX, 0x241c30, [px, y + 0.25, pz], [1.1, 0.5, 1.1]);
    batch.solid(BOX, 0x30263c, [px, y + 0.5 + 1.2, pz], [0.7, 2.4, 0.7]);
    batch.add(BOX, 0x3c3048, [px, y + 2.95, pz], [1.15, 0.22, 1.15], [0, 0, 0], undefined, true);
    batch.add(BOX, 0x241c30, [px, y + 3.18, pz], [1.0, 0.24, 1.0], [0, 0, 0], undefined, true);
    for (const frac of [0.35, 0.65, 0.9]) {
      batch.add(BOX, 0xff2d9a, [px, y + 0.5 + 2.4 * frac, pz], [0.74, 0.07, 0.74], [0, 0, 0], ARCANE_GLOW, false);
    }
    // 火焰：三層疊起來，外層橘紅、內層亮黃
    batch.add(SPIRE, 0xff5a1a, [px, y + 3.9, pz], [0.62, 1.7, 0.62], [0, a, 0], FLAME_GLOW, false);
    batch.add(SPIRE, 0xff9a2a, [px + 0.1, y + 3.75, pz - 0.08], [0.4, 1.25, 0.4], [0, a + 1, 0.12], FLAME_GLOW, false);
    batch.add(SPIRE, 0xffd27a, [px, y + 3.6, pz], [0.26, 0.9, 0.26], [0, a, 0], FLAME_GLOW, false);
  }

  // ⑤ 黑曜水晶叢：外圈長出的大水晶，通體發洋紅光，底下有一個擋人的底座
  let crystals = 0;
  for (let attempt = 0; attempt < 60 && crystals < 9; attempt += 1) {
    const a = random() * Math.PI * 2;
    const edge = edgeAt(a);
    if (!edge) continue;
    const px = cx + Math.cos(a) * (edge - 0.9 - random() * 0.6);
    const pz = cz + Math.sin(a) * (edge - 0.9 - random() * 0.6);
    if (!allowed(3, px, pz, { solid: true, pad: 0.2 })) continue;
    if (pillarSpots.some(([qx, qz]) => Math.hypot(qx - px, qz - pz) < 2.2)) continue;
    crystals += 1;
    const big = 1.5 + random() * 1.6;
    obstacles.push({ x: px, z: pz, r: 0.7 });
    batch.block([px, y + big * 0.3, pz], [0.8, big * 0.6, 0.8]);
    batch.visualSolid(BOX, 0x1c1426, [px, y + 0.18, pz], [1.0, 0.36, 1.0], [0, random() * 6, 0]);
    for (let k = 0; k < 5; k += 1) {
      const h = k === 0 ? big : big * (0.35 + random() * 0.45);
      const r = k === 0 ? 0.3 : 0.12 + random() * 0.12;
      const sa = random() * Math.PI * 2;
      const off = k === 0 ? 0 : 0.2 + random() * 0.3;
      const lean = k === 0 ? (random() - 0.5) * 0.15 : 0.25 + random() * 0.35;
      batch.add(SPIRE, k === 0 ? 0xff2d9a : pickOne([0xb0207a, 0xff2d9a, 0x7a2cff]),
        [px + Math.cos(sa) * off, y + h * 0.5 + 0.2, pz + Math.sin(sa) * off], [r, h, r], [Math.sin(sa) * lean, sa, -Math.cos(sa) * lean], ARCANE_GLOW, false);
    }
  }

  // ⑥ 插在地上的斷兵器：劍、長槍、斧、破盾，是前面倒下的勇者留下的
  const STEEL = [0xb9b4c4, 0x9a96a8, 0xcfc8d8];
  for (let i = 0; i < 22; i += 1) {
    const a = random() * Math.PI * 2;
    const r = 3.8 + random() * 5.4;
    const px = cx + Math.cos(a) * r;
    const pz = cz + Math.sin(a) * r;
    if (!allowed(3, px, pz, { pad: 0.2 })) continue;
    const yaw = random() * 6.28;
    const lean = (random() - 0.5) * 0.6;
    const kind = i % 4;
    if (kind === 0 || kind === 1) {
      // 劍：劍身、護手、握柄、劍首
      const len = kind ? 0.8 : 1.2;
      batch.add(BOX, pickOne(STEEL), [px, y + len * 0.5 - 0.08, pz], [0.09, len, 0.025], [lean * 0.5, yaw, lean], undefined, true);
      batch.add(BOX, 0x7a5a3a, [px + Math.sin(lean) * len * 0.5, y + len - 0.02, pz], [0.38, 0.05, 0.06], [0, yaw, lean], undefined, false);
      batch.add(BOX, 0x4a3a2e, [px + Math.sin(lean) * len * 0.58, y + len + 0.14, pz], [0.05, 0.28, 0.05], [0, yaw, lean], undefined, false);
      if (random() < 0.4) {
        batch.add(BOX, 0xff7a2a, [px, y + len * 0.4, pz], [0.1, len * 0.4, 0.03], [lean * 0.5, yaw, lean], LAVA_GLOW, false);
      }
    } else if (kind === 2) {
      // 長槍
      batch.add(BOX, 0x5a4636, [px, y + 1.2, pz], [0.06, 2.4, 0.06], [lean * 0.5, yaw, lean], undefined, true);
      batch.add(SPIRE, pickOne(STEEL), [px - Math.sin(lean) * 1.25, y + 2.55, pz], [0.12, 0.4, 0.04], [0, yaw, lean], undefined, true);
    } else {
      // 破盾：半埋在地上的圓盤
      batch.add(DISC, 0x7a6a8a, [px, y + 0.12, pz], [0.45, 0.06, 0.45], [lean + 0.9, yaw, 0], undefined, true);
      batch.add(DISC, 0xff7a2a, [px, y + 0.15, pz], [0.12, 0.04, 0.12], [lean + 0.9, yaw, 0], LAVA_GLOW, false);
    }
  }

  // ⑦ 骸骨堆和焦黑的岩石：骷髏、肋骨，旁邊的黑岩帶著發光的裂口
  for (let i = 0; i < 7; i += 1) {
    const a = random() * Math.PI * 2;
    const r = 4 + random() * 5.5;
    const px = cx + Math.cos(a) * r;
    const pz = cz + Math.sin(a) * r;
    if (!allowed(3, px, pz, { pad: 0.3 })) continue;
    batch.add(STONE, 0xd8d0c0, [px, y + 0.13, pz], [0.17, 0.15, 0.17], [0, random() * 6, 0], undefined, true);
    batch.add(BOX, 0x1c1426, [px + 0.06, y + 0.15, pz + 0.13], [0.05, 0.05, 0.04], [0, 0, 0], undefined, false);
    batch.add(BOX, 0x1c1426, [px - 0.06, y + 0.15, pz + 0.13], [0.05, 0.05, 0.04], [0, 0, 0], undefined, false);
    for (let k = 0; k < 5; k += 1) {
      batch.add(BOX, 0xd8d0c0, [px + (random() - 0.5) * 0.9, y + 0.04, pz + (random() - 0.5) * 0.9], [0.05, 0.04, 0.28 + random() * 0.2],
        [0, random() * 6, (random() - 0.5) * 0.4], undefined, false);
    }
  }
  for (let i = 0; i < 18; i += 1) {
    const a = random() * Math.PI * 2;
    const r = 4 + random() * 6.2;
    const px = cx + Math.cos(a) * r;
    const pz = cz + Math.sin(a) * r;
    const size = 0.25 + random() * 0.55;
    if (!allowed(3, px, pz, { pad: size })) continue;
    batch.add(STONE, 0x1a1222, [px, y + size * 0.4, pz], [size * 1.2, size * 0.9, size], [random() * 3, random() * 6, random() * 3], undefined, true);
    batch.add(BOX, random() < 0.5 ? 0xff5a1a : 0xff9a2a, [px, y + size * 0.62, pz], [size * 0.7, 0.03, 0.05], [0, random() * 6, 0], LAVA_GLOW, false);
    batch.add(BOX, 0xff5a1a, [px + size * 0.2, y + size * 0.5, pz], [0.04, size * 0.5, 0.04], [0, 0, 0.3], LAVA_GLOW, false);
    // 腳邊的焦痕
    batch.add(DISC, 0x120c18, [px, y + 0.02, pz], [size * 1.9, 0.02, size * 1.7], [0, 0, 0], undefined, false);
  }

  // ⑧ 五座尖塔之間：垂掛的鎖鏈、破旗，塔尖射向天空漩渦的光束
  const towers = [[-8, -5, 6.2, 0.13, 1.5], [-4.5, -9, 8.4, -0.12, 1.8], [0.7, -11.4, 10.1, 0.076, 2.27],
    [5.7, -9.4, 8, 0.14, 1.72], [9, -5, 6.1, -0.14, 1.52]];
  const at = ([dx, dz, h, tilt], f, lift = 0) => [cx + dx - Math.sin(tilt) * h * f, y + Math.cos(tilt) * h * f + lift, cz + dz];
  for (let t = 0; t < towers.length - 1; t += 1) {
    const from = at(towers[t], 0.78);
    const to = at(towers[t + 1], 0.78);
    const links = 16;
    let previous = from;
    for (let k = 1; k <= links; k += 1) {
      const f = k / links;
      const sag = Math.sin(f * Math.PI) * 1.5;
      const point = [from[0] + (to[0] - from[0]) * f, from[1] + (to[1] - from[1]) * f - sag, from[2] + (to[2] - from[2]) * f + Math.sin(f * Math.PI) * 0.8];
      segment(batch, BOX, 0x3e3650, previous, point, 0.1, undefined, true);
      if (k % 4 === 0 && k < links) batch.add(SPIRE, 0xff2d9a, [point[0], point[1] - 0.3, point[2]], [0.16, 0.4, 0.16], [Math.PI, 0, 0], ARCANE_GLOW, false);
      previous = point;
    }
  }
  const portal = [cx, 36.8, cz - 3];
  towers.forEach((tower, i) => {
    const [dx, dz, h, tilt, width] = tower;
    // 破旗：掛在塔面向場地的那一面
    batch.add(BANNER, i % 2 ? 0x5a0f3a : 0x2a1038, [cx + dx - Math.sin(tilt) * h * 0.74, y + Math.cos(tilt) * h * 0.74, cz + dz + width * 0.56],
      [width * 0.8, 2.1 + random(), 1], [0, 0, Math.PI], flag, false);
    // 光束：從塔尖歪歪扭扭射向天上的漩渦
    const tip = at(tower, 1, 3.1 * Math.cos(tilt));
    let previous = tip;
    for (let k = 1; k <= 5; k += 1) {
      const f = k / 5;
      const jitter = k === 5 ? 0 : 0.5;
      const point = [tip[0] + (portal[0] - tip[0]) * f + (random() - 0.5) * jitter, tip[1] + (portal[1] - tip[1]) * f,
        tip[2] + (portal[2] - tip[2]) * f + (random() - 0.5) * jitter];
      segment(batch, BOX, 0xff4fb0, previous, point, 0.13 - f * 0.05, BEAM_GLOW, false);
      previous = point;
    }
  });

  // ⑨ 通往鍛造台的方向：兩排小火盆，把視線引過去
  for (const side of [-1, 1]) {
    for (let k = 0; k < 2; k += 1) {
      const bx = forge.x + side * (1.9 + k * 0.4);
      const bz = forge.z + 1.7 + k * 1.4;
      if (!decalOk(bx, bz)) continue;
      batch.add(BOX, 0x30263c, [bx, y + 0.3, bz], [0.22, 0.6, 0.22], [0, 0, 0], undefined, true);
      batch.add(BOX, 0x241c30, [bx, y + 0.65, bz], [0.4, 0.14, 0.4], [0, 0, 0], undefined, true);
      batch.add(SPIRE, 0xff6a1a, [bx, y + 0.98, bz], [0.24, 0.6, 0.24], [0, 0, 0], FLAME_GLOW, false);
    }
  }

  // 明暗：魔法的洋紅比較慢、熔岩比較快，光束帶點閃爍
  return (elapsed) => {
    ARCANE_GLOW.color.setScalar(0.82 + 0.3 * Math.sin(elapsed * 1.7));
    LAVA_GLOW.color.setScalar(0.85 + 0.3 * Math.sin(elapsed * 2.6 + 1.2) + 0.1 * Math.sin(elapsed * 7.1));
    BEAM_GLOW.color.setScalar(0.8 + 0.35 * Math.sin(elapsed * 5.3) + 0.2 * Math.sin(elapsed * 11.7));
  };
}

// 繞著場地轉的符文環：一個物件、十八片發光石板，外圈慢、內圈反向快
export function createRuneHalo(ctx) {
  const { root, zones } = ctx;
  const COUNT = 18;
  const geometry = new THREE.BoxGeometry(0.62, 0.62, 0.07);
  const material = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const mesh = new THREE.InstancedMesh(geometry, material, COUNT);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.name = '魔王場地的符文環';
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const colour = new THREE.Color();
  for (let i = 0; i < COUNT; i += 1) mesh.setColorAt(i, colour.set(i % 3 === 0 ? 0xff7a2a : 0xff2d9a));
  root.add(mesh);
  const { x, y, z } = zones[3].center;
  const dummy = new THREE.Object3D();
  return (elapsed, position) => {
    mesh.visible = position.y > 16;
    if (!mesh.visible) return;
    for (let i = 0; i < COUNT; i += 1) {
      const outer = i < 11;
      const n = outer ? 11 : 7;
      const k = outer ? i : i - 11;
      const a = (k / n) * Math.PI * 2 + elapsed * (outer ? 0.22 : -0.38);
      const r = outer ? 9.2 : 6.0;
      dummy.position.set(x + Math.cos(a) * r, y + (outer ? 6.5 : 4.6) + Math.sin(elapsed * 1.3 + i) * 0.18, z + Math.sin(a) * r);
      dummy.rotation.set(0, -a + Math.PI / 2, 0.15 * Math.sin(elapsed + i));
      dummy.scale.setScalar(outer ? 1.2 : 0.9);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    material.color.setScalar(0.85 + 0.25 * Math.sin(elapsed * 2.2));
  };
}
