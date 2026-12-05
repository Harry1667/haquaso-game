import * as THREE from 'three';
import { createSway } from './mountain-decor.js';
import { BANNER, FLAME_GLOW, RING_GLOW, RUNE_GLOW, makeRng } from './mountain-ruins.js';

// ───────────── 往山頂的橋（第三層到山頂的斜坡）細節 ─────────────
// 木板、繩欄杆、提燈、旗、兩道拱門、發光的符文線、斷口垂下的繩索和木板。
// 全部是裝飾（沒有碰撞），不動斜坡本身的位置和形狀。

const ROPE = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0); // 頂端在原點，往 +y 長；放的時候倒過來垂掛

const WOOD = [0x8a6a4a, 0x9a7a56, 0x75583c, 0xa08460, 0x6a4f38];
const BANNERS = [0x6a3a8c, 0x2f7f86, 0x8c3a58, 0x4b4f9a];

export function addBridgeDecor(ctx) {
  const { batch, launch, landingZ, zones, geo: { BOX, STONE, SPIRE } } = ctx;
  const random = makeRng(5150);
  const pickOne = (list) => list[Math.floor(random() * list.length)];
  const cx = launch.x;
  const [farY, farZ] = launch.far;
  const [nearY, nearZ] = launch.near;
  const rise = (farY - nearY) / (nearZ - farZ);
  const slope = Math.atan(rise);
  const yAt = (z) => nearY + (nearZ - z) * rise;
  const landingY = zones[3].center.y;
  const rope = createSway(ROPE, { amp: 0.12, speed: 1.6 });
  const flag = createSway(BANNER, { amp: 0.14, speed: 2.0, leaf: true });
  const zStart = nearZ - 0.4;
  const zEnd = farZ + 0.4;

  // 1. 橫鋪的木板：沿著坡每 0.62 公尺一塊，有的缺了、有的歪了；底下兩條縱樑
  const mid = (zStart + zEnd) / 2;
  const length = (zStart - zEnd) / Math.cos(slope);
  for (const side of [-1, 1]) {
    batch.add(BOX, 0x4a3a2e, [cx + side * 0.8, yAt(mid) + 0.025, mid], [0.14, 0.05, length], [slope, 0, 0], undefined, false);
  }
  for (let z = zStart - 0.2; z > zEnd + 0.2; z -= 0.62) {
    if (random() < 0.16) continue; // 缺一塊
    const y = yAt(z) + 0.045 + random() * 0.012;
    const wood = pickOne(WOOD);
    const yaw = (random() - 0.5) * 0.1;
    const x = cx + (random() - 0.5) * 0.12;
    const width = 2.2 + random() * 0.3;
    batch.add(BOX, wood, [x, y, z], [width, 0.07, 0.5 + random() * 0.06], [slope, yaw, (random() - 0.5) * 0.04], undefined, false);
    // 木紋：一條深色細線；兩端各一顆釘子
    batch.add(BOX, 0x4a3a2e, [x, y + 0.038, z], [width * 0.9, 0.006, 0.02], [slope, yaw, 0], undefined, false);
    for (const side of [-1, 1]) {
      batch.add(BOX, 0x2e2a30, [x + side * (width / 2 - 0.12), y + 0.04, z], [0.05, 0.015, 0.05], [slope, yaw, 0], undefined, false);
    }
  }

  // 2. 繩欄杆：兩側各一排木柱，柱子之間拉兩條繩；有的柱子斷了、繩子垂下來
  const postZs = [];
  for (let z = nearZ - 1.2; z > farZ + 0.5; z -= 1.85) postZs.push(z);
  for (const side of [-1, 1]) {
    const x = cx + side * 3.05;
    let previous = null;
    postZs.forEach((z, i) => {
      const broken = random() < 0.18;
      const h = broken ? 0.4 + random() * 0.3 : 1.15;
      const y = yAt(z);
      batch.add(BOX, pickOne(WOOD), [x, y + h / 2, z], [0.17, h, 0.17], [0, (random() - 0.5) * 0.2, (random() - 0.5) * 0.06], undefined, true);
      batch.add(BOX, 0x4a3a2e, [x, y + 0.12, z], [0.24, 0.1, 0.24], [0, 0, 0], undefined, false);
      if (!broken) {
        batch.add(BOX, 0x5a4636, [x, y + h + 0.04, z], [0.25, 0.07, 0.25], [0, 0, 0], undefined, false);
        // 提燈（每三根一盞）或旗（每三根的另一根）
        if (i % 3 === 0) {
          batch.add(BOX, 0x2e2638, [x, y + h + 0.12, z], [0.16, 0.05, 0.16], [0, 0, 0], undefined, false);
          batch.add(BOX, 0xffc060, [x, y + h + 0.27, z], [0.13, 0.2, 0.13], [0, 0, 0], FLAME_GLOW, false);
          batch.add(BOX, 0x2e2638, [x, y + h + 0.42, z], [0.17, 0.04, 0.17], [0, 0, 0], undefined, false);
        } else if (i % 3 === 1) {
          batch.add(BANNER, pickOne(BANNERS), [x - side * 0.14, y + h - 0.05, z], [0.3, 0.55 + random() * 0.25, 1], [0, Math.PI / 2, Math.PI], flag, false);
        }
        if (previous) {
          for (const hh of [0.5, 1.0]) {
            const length2 = Math.hypot(previous.z - z, (yAt(previous.z) - y));
            batch.add(BOX, 0xb09a72, [x, (yAt(previous.z) + y) / 2 + hh, (previous.z + z) / 2], [0.05, 0.05, length2],
              [slope, 0, 0], undefined, false);
          }
        }
        previous = { z };
      } else {
        // 斷掉的柱子：旁邊掉一截、繩子斷頭垂下
        batch.add(BOX, pickOne(WOOD), [x + side * 0.35, y + 0.09, z + 0.15], [0.17, 0.5, 0.17], [Math.PI / 2 - 0.2, random() * 3, 0.1], undefined, false);
        batch.add(ROPE, 0xb09a72, [x, y + 0.9, z], [0.05, 0.7, 0.05], [0, 0, Math.PI], rope, false);
        previous = null;
      }
    });
  }

  // 3. 發光的符文線：沿著步道兩側的虛線，中間穿插菱形符文
  let tone = 0;
  for (let z = zStart - 0.3; z > zEnd + 0.8; z -= 1.5) {
    for (const side of [-1, 1]) {
      const color = tone % 2 ? 0xc59bff : 0x7ff0ff;
      batch.add(BOX, color, [cx + side * 1.5, yAt(z - 0.45) + 0.06, z - 0.45], [0.05, 0.012, 0.9], [slope, 0, 0], RING_GLOW, false);
      batch.add(BOX, color, [cx + side * 1.5, yAt(z) + 0.065, z], [0.16, 0.014, 0.16], [slope, 0.78, 0], RUNE_GLOW, false);
    }
    tone += 1;
  }

  // 4. 兩道拱門：近的完整，遠的一邊斷了；頂樑下掛旗和提燈，樑上有一條發光的符文
  const arches = [[-75.1, true], [-80.7, false]];
  for (const [z, whole] of arches) {
    const y = yAt(z);
    for (const side of [-1, 1]) {
      const h = whole ? 3.6 : side < 0 ? 3.7 : 2.3;
      const x = cx + side * 3.2;
      batch.add(BOX, 0x4a3d58, [x, y + 0.15, z], [0.85, 0.3, 0.85], [0, 0, 0], undefined, true);
      batch.add(BOX, 0x6a5876, [x, y + 0.3 + (h - 0.3) / 2, z], [0.55, h - 0.3, 0.55], [0, 0, 0], undefined, true);
      for (let k = 1; k * 0.75 < h - 0.4; k += 1) {
        batch.add(BOX, 0x4a3d58, [x, y + 0.3 + k * 0.75, z], [0.6, 0.04, 0.6], [0, 0, 0], undefined, false);
      }
      batch.add(BOX, 0x84708f, [x, y + h + 0.06, z], [0.7, 0.12, 0.7], [0, 0, 0], undefined, true);
    }
    if (whole) {
      batch.add(BOX, 0x75627f, [cx, y + 3.82, z], [7.2, 0.4, 0.66], [0, 0, 0], undefined, true);
      batch.add(BOX, 0x5a4b66, [cx, y + 3.5, z], [6.2, 0.2, 0.5], [0, 0, 0], undefined, false);
      batch.add(BOX, 0x7ff0ff, [cx, y + 3.82, z + 0.34], [3.4, 0.07, 0.03], [0, 0, 0], RUNE_GLOW, false);
      batch.add(BOX, 0x7ff0ff, [cx, y + 3.82, z - 0.34], [3.4, 0.07, 0.03], [0, 0, 0], RUNE_GLOW, false);
      for (const bx of [-1.7, 1.7]) {
        batch.add(BANNER, pickOne(BANNERS), [cx + bx, y + 3.4, z], [0.75, 1.3, 1], [0, 0, Math.PI], flag, false);
      }
      batch.add(BOX, 0x3a3042, [cx, y + 3.2, z], [0.025, 0.5, 0.025], [0, 0, 0], undefined, false);
      batch.add(BOX, 0xffc060, [cx, y + 2.85, z], [0.18, 0.24, 0.18], [0, 0, 0], FLAME_GLOW, false);
    } else {
      // 只剩半截橫樑，另一半斜斜塌在地上
      batch.add(BOX, 0x75627f, [cx - 1.5, y + 3.95, z], [4.0, 0.4, 0.66], [0, 0, -0.03], undefined, true);
      batch.add(BOX, 0x6a5876, [cx + 2.1, y + 0.4, z - 0.4], [1.8, 0.4, 0.6], [0.2, 0.5, 0.45], undefined, false);
      for (const bx of [-2.0, -0.6]) {
        batch.add(BANNER, pickOne(BANNERS), [cx + bx, y + 3.75, z], [0.6, 1.0 + random() * 0.4, 1], [0, 0, Math.PI], flag, false);
      }
    }
  }

  // 5. 斷口：木板一截一截往下歪，繩索垂下去
  for (let i = 0; i < 4; i += 1) {
    batch.add(BOX, pickOne(WOOD), [cx + (random() - 0.5) * 1.2, farY - 0.12 - i * 0.42, farZ - 0.3 - i * 0.42], [2.0 - i * 0.25, 0.07, 0.5],
      [-0.55 - i * 0.14, (random() - 0.5) * 0.25, (random() - 0.5) * 0.3], undefined, false);
  }
  for (let i = 0; i < 9; i += 1) {
    const x = cx + (random() - 0.5) * 6;
    batch.add(ROPE, 0xb09a72, [x, farY - 0.08, farZ + 0.05 + random() * 0.15], [0.05 + random() * 0.03, 1.4 + random() * 3.2, 0.05],
      [0, 0, Math.PI], rope, false);
  }
  // 落地端也垂著斷繩和歪掉的木板
  for (let i = 0; i < 3; i += 1) {
    batch.add(BOX, pickOne(WOOD), [cx + (random() - 0.5) * 2.5, landingY - 0.1 - i * 0.38, landingZ + 0.2 + i * 0.38],
      [1.9 - i * 0.3, 0.07, 0.5], [0.5 + i * 0.12, (random() - 0.5) * 0.3, (random() - 0.5) * 0.3], undefined, false);
  }
  for (let i = 0; i < 8; i += 1) {
    const x = cx + (random() - 0.5) * 6;
    batch.add(ROPE, 0xb09a72, [x, landingY - 0.08, landingZ + 0.15], [0.05 + random() * 0.03, 1.2 + random() * 3.0, 0.05],
      [0, 0, Math.PI], rope, false);
  }

  // 6. 四根斷口石柱頂上點火
  for (const [fy, fz] of [[farY - 0.75 * rise, farZ + 0.75], [landingY, landingZ - 0.75]]) {
    for (const side of [-1, 1]) {
      const x = cx + side * 2.65;
      batch.add(SPIRE, 0xff8a3c, [x + side * 0.12, fy + 2.5, fz], [0.2, 0.62, 0.2], [0, 0, 0], FLAME_GLOW, false);
      batch.add(SPIRE, 0xffd27a, [x + side * 0.12, fy + 2.42, fz], [0.11, 0.38, 0.11], [0, 0, 0], FLAME_GLOW, false);
    }
  }

  // 7. 坡面上的碎石和黑色裂縫
  for (let i = 0; i < 26; i += 1) {
    const z = nearZ - 0.8 - random() * (nearZ - farZ - 1.6);
    const side = random() < 0.5 ? -1 : 1;
    const x = cx + side * (1.6 + random() * 1.5);
    const size = 0.07 + random() * 0.12;
    batch.add(STONE, pickOne([0x6d5b78, 0x7a6785, 0x5e4f6b]), [x, yAt(z) + size * 0.4, z], [size, size * 0.7, size],
      [random() * 3, random() * 6, random() * 3], undefined, false);
  }
  for (let i = 0; i < 10; i += 1) {
    const z = nearZ - 1 - random() * (nearZ - farZ - 2);
    const side = random() < 0.5 ? -1 : 1;
    batch.add(BOX, 0x3a2f46, [cx + side * (1.9 + random() * 1.2), yAt(z) + 0.015, z], [0.5 + random() * 0.6, 0.01, 0.035],
      [slope, (random() - 0.5) * 1.2, 0], undefined, false);
  }
}
