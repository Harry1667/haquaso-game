import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toonMaterial } from './toon.js';
import { makeRng } from './mountain-ruins.js';

// ───────────── 熔爐的精細外觀 ─────────────
// 原本的實心方塊（碰撞和鏡頭遮擋）完全不動，這裡在外面蓋一層略大的貼圖外殼：
// 磚石砌面（隅石、飛簷、拱圈楔石）、鐵框爐口、煤床、煙囪帽、工具架、風箱、水桶、鐵砧。
// 貼圖都是用程式現畫的（磚、鐵、木、發光的餘燼），不下載任何素材；
// 用頂點色上色，所以同一張磚紋可以變成砂岩色（第一、二層）或紫灰色（第三、四層）。
// 所有零件合併成四個網格，不增加碰撞。

const TILE = 256;

function makeTexture(draw, repeat = true) {
  const canvas = document.createElement('canvas');
  canvas.width = TILE;
  canvas.height = TILE;
  const ctx = canvas.getContext('2d');
  draw(ctx);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

function speckle(ctx, random, count, light, dark, size = 2) {
  for (let i = 0; i < count; i += 1) {
    ctx.fillStyle = random() < 0.5 ? light : dark;
    ctx.fillRect(random() * TILE, random() * TILE, size * (0.5 + random()), size * (0.5 + random()));
  }
}

// 磚牆：每塊磚深淺不同、有灰縫、邊緣陰影、細碎斑點和偶爾一條裂縫（偏白，方便用頂點色染色）
function brickTexture() {
  const random = makeRng(4141);
  return makeTexture((ctx) => {
    ctx.fillStyle = '#8f8c88';
    ctx.fillRect(0, 0, TILE, TILE);
    const rows = 4;
    const bw = TILE / 2;
    const bh = TILE / rows;
    for (let r = 0; r < rows; r += 1) {
      const offset = r % 2 ? bw / 2 : 0;
      for (let c = -1; c < 3; c += 1) {
        const x = c * bw + offset;
        const y = r * bh;
        const g = 196 + random() * 52;
        ctx.fillStyle = `rgb(${g},${g * 0.985},${g * 0.95})`;
        ctx.fillRect(x + 3, y + 3, bw - 6, bh - 6);
        // 上緣亮、下緣暗，磚看起來是凸出來的
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.fillRect(x + 3, y + 3, bw - 6, 3);
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.fillRect(x + 3, y + bh - 7, bw - 6, 4);
        ctx.fillRect(x + bw - 7, y + 3, 4, bh - 6);
        for (let n = 0; n < 26; n += 1) {
          ctx.fillStyle = random() < 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.14)';
          ctx.fillRect(x + 5 + random() * (bw - 12), y + 5 + random() * (bh - 12), 1 + random() * 2.5, 1 + random() * 2.5);
        }
        if (random() < 0.18) {
          ctx.strokeStyle = 'rgba(40,30,30,0.45)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          let px = x + 10 + random() * (bw - 20);
          let py = y + 5;
          ctx.moveTo(px, py);
          for (let k = 0; k < 4; k += 1) {
            px += (random() - 0.5) * 12;
            py += (bh - 12) / 4;
            ctx.lineTo(px, py);
          }
          ctx.stroke();
        }
      }
    }
  });
}

// 鍛鐵：拉絲橫紋、刮痕、淡淡的鏽斑
function ironTexture() {
  const random = makeRng(5252);
  return makeTexture((ctx) => {
    ctx.fillStyle = '#9a9aa4';
    ctx.fillRect(0, 0, TILE, TILE);
    for (let y = 0; y < TILE; y += 2) {
      ctx.fillStyle = `rgba(${random() < 0.5 ? '255,255,255' : '0,0,0'},${0.04 + random() * 0.09})`;
      ctx.fillRect(0, y, TILE, 1 + random() * 2);
    }
    for (let i = 0; i < 90; i += 1) {
      ctx.strokeStyle = random() < 0.5 ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 0.6 + random() * 0.8;
      const x = random() * TILE;
      const y = random() * TILE;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (random() - 0.5) * 40, y + (random() - 0.5) * 8);
      ctx.stroke();
    }
    for (let i = 0; i < 14; i += 1) {
      const gradient = ctx.createRadialGradient(0, 0, 1, 0, 0, 14 + random() * 14);
      gradient.addColorStop(0, 'rgba(150,80,40,0.35)');
      gradient.addColorStop(1, 'rgba(150,80,40,0)');
      ctx.save();
      ctx.translate(random() * TILE, random() * TILE);
      ctx.fillStyle = gradient;
      ctx.fillRect(-30, -30, 60, 60);
      ctx.restore();
    }
  });
}

// 木紋：縱向的木理、幾個節疤
function woodTexture() {
  const random = makeRng(6363);
  return makeTexture((ctx) => {
    ctx.fillStyle = '#b98a58';
    ctx.fillRect(0, 0, TILE, TILE);
    for (let x = 0; x < TILE; x += 2) {
      const shade = random();
      ctx.fillStyle = shade < 0.5 ? `rgba(60,30,10,${0.05 + random() * 0.14})` : `rgba(255,220,170,${0.04 + random() * 0.1})`;
      ctx.fillRect(x, 0, 1 + random() * 2, TILE);
    }
    for (let i = 0; i < 5; i += 1) {
      const kx = random() * TILE;
      const ky = random() * TILE;
      for (let ring = 4; ring > 0; ring -= 1) {
        ctx.strokeStyle = `rgba(70,40,15,${0.16 + ring * 0.06})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(kx, ky, ring * 3, ring * 7, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    for (const y of [0, TILE - 4]) {
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.fillRect(0, y, TILE, 4);
    }
  });
}

// 煤與餘燼：黑色的煤塊，縫裡透出橘黃的火光（用在會自己發亮的材質上）
function coalTexture() {
  const random = makeRng(7474);
  return makeTexture((ctx) => {
    ctx.fillStyle = '#2a1613';
    ctx.fillRect(0, 0, TILE, TILE);
    speckle(ctx, random, 500, '#3d2420', '#150a08', 5);
    ctx.lineCap = 'round';
    for (let i = 0; i < 26; i += 1) {
      let x = random() * TILE;
      let y = random() * TILE;
      const points = [[x, y]];
      for (let k = 0; k < 5; k += 1) {
        x += (random() - 0.5) * 50;
        y += (random() - 0.5) * 50;
        points.push([x, y]);
      }
      for (const [width, color] of [[7, 'rgba(255,90,20,0.35)'], [4, 'rgba(255,140,40,0.8)'], [1.6, 'rgba(255,230,140,1)']]) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        points.forEach(([px, py], index) => (index ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
        ctx.stroke();
      }
    }
  });
}

// 方盒，UV 依實際尺寸換算（每 tile 公尺一張貼圖），這樣大小不同的磚牆磚塊一樣大
function texturedBox(w, h, d, tile, random) {
  const geometry = new THREE.BoxGeometry(w, h, d);
  const uv = geometry.attributes.uv;
  const faces = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  const ou = random();
  const ov = random();
  for (let f = 0; f < 6; f += 1) {
    for (let v = 0; v < 4; v += 1) {
      const i = f * 4 + v;
      uv.setXY(i, uv.getX(i) * faces[f][0] / tile + ou, uv.getY(i) * faces[f][1] / tile + ov);
    }
  }
  return geometry;
}

export function addForgeDetail(root, forges) {
  const random = makeRng(8585);
  const stoneMap = brickTexture();
  const ironMap = ironTexture();
  const woodMap = woodTexture();
  const coalMap = coalTexture();
  const materials = {
    stone: toonMaterial({ map: stoneMap, bumpMap: stoneMap, bumpScale: 1.6, vertexColors: true }),
    iron: toonMaterial({ map: ironMap, vertexColors: true }),
    wood: toonMaterial({ map: woodMap, bumpMap: woodMap, bumpScale: 1.0, vertexColors: true }),
    coal: new THREE.MeshBasicMaterial({ map: coalMap, vertexColors: true, toneMapped: false }),
  };
  const parts = { stone: [], iron: [], wood: [], coal: [] };
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const one = new THREE.Vector3(1, 1, 1);

  // 放一個零件：種類（決定材質）、形狀、顏色、世界座標、旋轉
  function piece(kind, geometry, color, position, rotation = [0, 0, 0]) {
    const copy = geometry.toNonIndexed();
    copy.applyMatrix4(matrix.compose(new THREE.Vector3(...position), quaternion.setFromEuler(euler.set(...rotation)), one));
    const tint = new THREE.Color(color);
    const count = copy.attributes.position.count;
    copy.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [tint.r, tint.g, tint.b]).flat(), 3));
    parts[kind].push(copy);
  }
  const box = (kind, w, h, d, color, position, rotation, tile = 0.8) => piece(kind, texturedBox(w, h, d, tile, random), color, position, rotation);
  const cylinder = (kind, r1, r2, h, color, position, rotation, segments = 14) => piece(kind, new THREE.CylinderGeometry(r1, r2, h, segments), color, position, rotation);

  for (const forge of forges) {
    const { x, y, z } = forge;
    const warm = y < 10;
    // 磚的底色：偏白的貼圖乘上這個顏色
    const stone = warm ? 0xd9b384 : 0x9484b4;
    const edge = warm ? 0xf0d3a0 : 0xbfb0d8;
    const dark = warm ? 0x8f6a46 : 0x625478;
    const e = 0.022; // 外殼比原本的碰撞方塊大一點點，蓋住原本的方塊

    // ── 底座、主體、飛簷 ──
    box('stone', 2.25 + e * 2, 0.3 + e, 1.75 + e * 2, edge, [x, y + 0.15, z]);
    box('stone', 2.0, 0.07, 1.5, dark, [x, y + 0.325, z], [0, 0, 0]);
    box('stone', 1.92 + e * 2, 1.3 + e, 1.05 + e * 2, stone, [x, y + 0.91, z - 0.28]);
    box('stone', 1.96 + e * 2, 0.38 + e, 1.16 + e * 2, stone, [x, y + 1.68, z - 0.31]);
    box('stone', 2.12, 0.1, 1.34, edge, [x, y + 1.92, z - 0.31]);
    box('stone', 2.04, 0.05, 1.26, dark, [x, y + 1.84, z - 0.31]);
    // 四個角的隅石：一塊深一塊淺、一塊凸一塊凹地交錯
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        for (let i = 0; i < 5; i += 1) {
          const bulge = i % 2 ? 0.07 : 0.03;
          box('stone', 0.26 + bulge, 0.22, 0.26 + bulge, i % 2 ? edge : stone,
            [x + sx * (0.96 + bulge * 0.2), y + 0.43 + i * 0.25, z - 0.28 + sz * 0.52]);
        }
      }
    }
    // 主體正面兩片凹進去的壁龕（放小東西）和一條鐵箍
    for (const sx of [-1, 1]) {
      box('stone', 0.34, 0.56, 0.05, dark, [x + sx * 0.7, y + 1.0, z + 0.255]);
      box('stone', 0.4, 0.05, 0.1, edge, [x + sx * 0.7, y + 1.3, z + 0.26]);
      box('stone', 0.4, 0.05, 0.1, edge, [x + sx * 0.7, y + 0.7, z + 0.26]);
    }
    for (const yy of [0.62, 1.4]) box('iron', 1.98, 0.06, 1.12, 0x55555e, [x, y + yy, z - 0.28]);

    // ── 煙囪：磚面、兩道帽簷、角柱、煙囪口 ──
    box('stone', 0.69 + e * 2, 1.28 + e, 0.63 + e * 2, stone, [x, y + 2.43, z - 0.37], [0, 0, 0], 0.6);
    box('stone', 0.75 + e * 2, 0.11 + e, 0.69 + e * 2, edge, [x, y + 2.59, z - 0.37], [0, 0, 0], 0.6);
    box('stone', 0.84 + e * 2, 0.2 + e, 0.77 + e * 2, edge, [x, y + 3.12, z - 0.37], [0, 0, 0], 0.6);
    box('stone', 0.92, 0.07, 0.85, dark, [x, y + 3.25, z - 0.37], [0, 0, 0], 0.6);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) box('stone', 0.12, 0.2, 0.12, edge, [x + sx * 0.38, y + 3.4, z - 0.37 + sz * 0.34], [0, 0, 0], 0.4);
    }
    box('iron', 0.56, 0.04, 0.5, 0x2a2a30, [x, y + 3.3, z - 0.37]);
    // 煙囪口裡面的一點餘燼
    for (let n = 0; n < 5; n += 1) {
      piece('coal', new THREE.SphereGeometry(0.035 + random() * 0.03, 6, 5), 0xff9a3a,
        [x + (random() - 0.5) * 0.3, y + 3.36 + random() * 0.03, z - 0.37 + (random() - 0.5) * 0.28]);
    }

    // ── 爐口：七塊拱圈楔石、拱頂石、鐵框、鉚釘 ──
    for (let i = 0; i <= 6; i += 1) {
      const a = i * Math.PI / 6;
      const keystone = i === 3;
      box('stone', 0.33 + e * 2 + (keystone ? 0.07 : 0), 0.32 + e * 2 + (keystone ? 0.09 : 0), 0.52 + e * 2 + (keystone ? 0.06 : 0),
        keystone ? edge : (i % 2 ? stone : edge),
        [x + 0.75 * Math.cos(a), y + 0.93 + 0.75 * Math.sin(a), z + 0.49], [0, 0, a], 0.5);
    }
    // 拱頂石上刻的發光菱形標記
    piece('coal', new THREE.OctahedronGeometry(0.06, 0), 0xffb347, [x, y + 1.7, z + 0.775]);
    // 鐵框：半圓拱加兩根立柱、底橫桿，沿著拱圈內緣
    piece('iron', new THREE.TorusGeometry(0.64, 0.045, 8, 22, Math.PI), 0x3c3c44, [x, y + 0.91, z + 0.4]);
    for (const sx of [-1, 1]) {
      box('iron', 0.08, 0.64, 0.09, 0x3c3c44, [x + sx * 0.64, y + 0.6, z + 0.4]);
      for (let n = 0; n < 4; n += 1) {
        const a = Math.PI / 2 + sx * (0.25 + n * 0.3);
        piece('iron', new THREE.SphereGeometry(0.03, 6, 5), 0xb0b0b8, [x + 0.64 * Math.cos(a), y + 0.91 + 0.64 * Math.sin(a), z + 0.45]);
      }
    }
    box('iron', 1.36, 0.07, 0.1, 0x3c3c44, [x, y + 0.3, z + 0.42]);
    // 爐床：煤床（會發光）、散落的煤塊、兩邊的柴架
    box('coal', 1.08, 0.13, 0.42, 0xffffff, [x, y + 0.37, z + 0.58], [0, 0, 0], 0.5);
    for (let n = 0; n < 9; n += 1) {
      piece('coal', new THREE.DodecahedronGeometry(0.06 + random() * 0.05, 0), n % 3 ? 0xffd2a0 : 0xff9a50,
        [x - 0.45 + n * 0.11, y + 0.46 + random() * 0.04, z + 0.5 + random() * 0.18], [random() * 3, random() * 3, 0]);
    }
    for (const sx of [-1, 1]) {
      box('iron', 0.05, 0.28, 0.05, 0x3c3c44, [x + sx * 0.5, y + 0.44, z + 0.72]);
      box('iron', 0.05, 0.05, 0.3, 0x3c3c44, [x + sx * 0.5, y + 0.57, z + 0.58]);
    }

    // ── 兩側的階台：磚面加鐵箍，右邊放夾鉗，左邊堆煤 ──
    for (const sign of [-1, 1]) {
      for (let i = 0; i < 2; i += 1) {
        box('stone', 0.39 + e * 2, 0.28 + e, 0.56 + e * 2, i ? stone : edge, [x + sign * 0.76, y + 0.48 + i * 0.31, z + 0.46], [0, 0, 0], 0.5);
      }
      box('iron', 0.43, 0.04, 0.6, 0x55555e, [x + sign * 0.76, y + 0.64, z + 0.46]);
    }
    box('iron', 0.04, 0.04, 0.46, 0x4a4a52, [x + 0.7, y + 0.66, z + 0.46], [0, 0.35, 0]);
    box('iron', 0.04, 0.04, 0.46, 0x4a4a52, [x + 0.76, y + 0.66, z + 0.46], [0, -0.1, 0]);
    for (let n = 0; n < 6; n += 1) {
      piece('iron', new THREE.DodecahedronGeometry(0.05 + random() * 0.03, 0), 0x2a2020,
        [x - 0.76 + (random() - 0.5) * 0.24, y + 0.68 + random() * 0.05, z + 0.46 + (random() - 0.5) * 0.3], [random() * 3, random() * 3, 0]);
    }

    // ── 煙囪正面的工具架：鐵軌、木柄鎚、夾鉗、長柄勺 ──
    box('iron', 0.62, 0.04, 0.05, 0x3c3c44, [x, y + 2.18, z - 0.03]);
    box('iron', 0.62, 0.04, 0.05, 0x3c3c44, [x, y + 2.78, z - 0.03]);
    for (const dx of [-0.26, -0.05, 0.16, 0.27]) {
      cylinder('iron', 0.02, 0.02, 0.07, 0xb0b0b8, [x + dx, y + 2.18, z - 0.01], [Math.PI / 2, 0, 0], 8);
    }
    box('wood', 0.045, 0.4, 0.045, 0xffffff, [x - 0.26, y + 1.94, z - 0.0], [0, 0, 0.05], 0.4);
    box('iron', 0.17, 0.1, 0.09, 0x4a4a52, [x - 0.255, y + 2.17, z - 0.0], [0, 0, 0.05], 0.4);
    box('iron', 0.025, 0.46, 0.025, 0x4a4a52, [x - 0.02, y + 1.96, z - 0.0], [0, 0, 0.22], 0.4);
    box('iron', 0.025, 0.46, 0.025, 0x4a4a52, [x + 0.12, y + 1.96, z - 0.0], [0, 0, -0.2], 0.4);
    box('wood', 0.035, 0.42, 0.035, 0xffffff, [x + 0.27, y + 2.58, z - 0.0], [0, 0, 0], 0.4);
    cylinder('iron', 0.07, 0.05, 0.06, 0x4a4a52, [x + 0.27, y + 2.36, z - 0.0], [Math.PI / 2, 0, 0], 10);

    // ── 後面兩個角落：水桶（加鐵箍、水面）、鐵砧（加木墩、尖角） ──
    {
      const bx = x - 1.3;
      const bz = z - 0.55;
      cylinder('wood', 0.28, 0.25, 0.66, 0xffffff, [bx, y + 0.33, bz], [0, 0, 0], 16);
      for (const yy of [0.12, 0.33, 0.54]) cylinder('iron', 0.285 - (yy - 0.12) * 0.07, 0.285 - (yy - 0.12) * 0.07, 0.04, 0x3c3c44, [bx, y + yy, bz], [0, 0, 0], 16);
      cylinder('iron', 0.24, 0.24, 0.02, 0x3a82b8, [bx, y + 0.6, bz], [0, 0, 0], 16);
      box('wood', 0.5, 0.04, 0.08, 0xffffff, [bx + 0.05, y + 0.68, bz + 0.1], [0, 0.6, 0.15], 0.4);
    }
    {
      const ax = x + 1.3;
      const az = z - 0.55;
      cylinder('wood', 0.3, 0.33, 0.5, 0xffffff, [ax, y + 0.25, az], [0, 0, 0], 12);
      box('iron', 0.34, 0.07, 0.24, 0x4a4a54, [ax, y + 0.535, az], [0, 0.4, 0], 0.4);
      box('iron', 0.17, 0.14, 0.15, 0x4a4a54, [ax, y + 0.64, az], [0, 0.4, 0], 0.4);
      box('iron', 0.58, 0.1, 0.22, 0x5a5a64, [ax, y + 0.76, az], [0, 0.4, 0], 0.4);
      cylinder('iron', 0.0, 0.1, 0.28, 0x5a5a64, [ax - 0.4, y + 0.76, az + 0.17], [0, 0.4, Math.PI / 2], 8);
      piece('coal', new THREE.SphereGeometry(0.025, 6, 5), 0xff7a2a, [ax + 0.1, y + 0.82, az - 0.05]);
    }

    // ── 左側前方的風箱：兩片木板夾著皮褶，噴嘴伸向爐口 ──
    {
      const wx = x - 1.18;
      const wz = z + 0.4;
      box('wood', 0.5, 0.045, 0.36, 0xffffff, [wx, y + 0.3, wz], [0, 0, 0.0], 0.4);
      box('wood', 0.5, 0.045, 0.36, 0xffffff, [wx - 0.0, y + 0.52, wz], [0, 0, -0.16], 0.4);
      for (let n = 0; n < 4; n += 1) {
        box('wood', 0.5 - n * 0.02, 0.05, 0.38, n % 2 ? 0x7a4a30 : 0x5a3524, [wx + n * 0.0, y + 0.34 + n * 0.05, wz], [0, 0, -0.16 * (n / 3)], 0.4);
      }
      cylinder('iron', 0.03, 0.035, 0.34, 0x3c3c44, [wx + 0.32, y + 0.38, wz], [0, 0, Math.PI / 2 + 0.18], 8);
      box('iron', 0.04, 0.2, 0.04, 0x3c3c44, [wx - 0.26, y + 0.7, wz], [0, 0, 0.4], 0.4);
    }
  }

  // ── 合併成四個網格 ──
  const meshes = [];
  for (const [kind, geometries] of Object.entries(parts)) {
    if (!geometries.length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(geometries, false), materials[kind]);
    mesh.name = `熔爐細節-${kind}`;
    mesh.castShadow = kind !== 'coal';
    mesh.receiveShadow = kind !== 'coal';
    root.add(mesh);
    meshes.push(mesh);
  }

  // 煤床的火光輕輕呼吸
  return (elapsed) => {
    const glow = 0.82 + 0.18 * Math.sin(elapsed * 4.3) + 0.08 * Math.sin(elapsed * 11.7);
    materials.coal.color.setScalar(glow);
  };
}
