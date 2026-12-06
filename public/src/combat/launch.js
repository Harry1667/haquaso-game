// 乙：小怪被最後一擊轟飛 → 拋物線翻滾 → 落地彈一下 → 炸成碎塊與粒子 → 消失。
// 魔王不走這裡（boss.js 與 killcam.js 有自己的崩落演出）。
// 碎塊用一個 InstancedMesh 池子重複使用，初始化時加進場景一次，之後不再新增物件或材質。
import * as THREE from 'three';
import { burst, ring, shake } from './fx.js';

const MAX_CHUNKS = 72; // 碎塊總上限（同時好幾隻怪炸開也不會超過）
const CHUNKS_PER_KILL = 16;
const GRAVITY = 24;
const LAUNCH_SPEED = 9.5; // 水平初速（公尺/秒）
const LAUNCH_UP = 6.5; // 向上的初速
const MAX_AIR_TIME = 1.25; // 飛出懸崖外沒有地面可落時，最久飛多久就在空中炸開
const AFTER_BOUNCE = 0.3; // 落地彈起後多久炸開
const DUST_COLOR = 0xcbb08a;
// 模型用貼圖上色時材質顏色是白的，拿不到代表色，改用這張表
const TYPE_COLORS = {
  skeleton: [0xe9e2cf, 0xbfb59a, 0x8f8672],
  flyer: [0xd9a441, 0x6b4a2a, 0xf2e3a0],
  ghost: [0x8a5cff, 0xcbb8ff, 0x4a2f9e],
  blob: [0x5fd35a, 0x2f8f3a, 0xb6f29a],
};

let game;
let mesh = null;
let nextChunk = 0;
const chunks = [];
const dummy = new THREE.Object3D();
const color = new THREE.Color();
const at = new THREE.Vector3();
const hsl = { h: 0, s: 0, l: 0 };

export function initLaunch(g) {
  game = g;
  chunks.length = 0;
  nextChunk = 0;
  mesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshLambertMaterial({ color: 0xffffff }),
    MAX_CHUNKS,
  );
  mesh.name = 'c-launch-chunks';
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  dummy.position.set(0, -1000, 0);
  dummy.scale.setScalar(0);
  dummy.updateMatrix();
  for (let i = 0; i < MAX_CHUNKS; i += 1) {
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, color.set(0xffffff));
    chunks.push({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, sx: 0, sy: 0, sz: 0, size: 0.2 });
  }
  mesh.visible = false;
  game.scene.add(mesh);
}

// 怪物的代表色：已知類型用對照表（貼圖上色的模型材質顏色偏暗或全白）；其他的讀材質本身的顏色
function paletteOf(m) {
  if (TYPE_COLORS[m.type]) return TYPE_COLORS[m.type];
  const list = [];
  for (const mat of m.model.materials) {
    if (!mat.color) continue;
    mat.color.getHSL(hsl);
    if (hsl.l > 0.92 && hsl.s < 0.15) continue;
    list.push(mat.color.getHex());
    if (list.length >= 4) break;
  }
  return list.length >= 2 ? list : (TYPE_COLORS[m.type] || [0xffffff, 0xcfd6e4, 0x8892a6]);
}

// 最後一擊：把怪物沿 dir（水平、已正規化）轟出去。power：1 是一般，弱點或清場可以更大
export function startLaunch(m, dir, power = 1) {
  const p = Math.min(1.5, Math.max(0.8, power));
  // 翻滾軸：水平面上垂直於飛行方向，換算到怪物自己的座標（object3D 有 yaw）
  const yaw = m.object3D.rotation.y;
  const lx = dir.x * Math.cos(yaw) - dir.z * Math.sin(yaw);
  const lz = dir.x * Math.sin(yaw) + dir.z * Math.cos(yaw);
  m.launch = {
    t: 0,
    vx: dir.x * LAUNCH_SPEED * p,
    vy: LAUNCH_UP * (0.85 + p * 0.15),
    vz: dir.z * LAUNCH_SPEED * p,
    y: 0, // 離地高度以外另外記：飛行怪的 body 本來就有高度，這裡只管 object3D
    spinX: lz * 11,
    spinZ: -lx * 11,
    bounced: false,
    afterBounce: 0,
    palette: paletteOf(m),
    big: p > 1.2,
  };
  game.events.emit('monster:launched', { monster: m });
}

// 每格更新被轟飛的怪。回傳 true 表示已經炸開、可以清掉。
export function updateLaunch(m, dt) {
  const l = m.launch;
  if (!l) return true;
  l.t += dt;
  l.vy -= GRAVITY * dt;
  const pos = m.object3D.position;
  pos.x += l.vx * dt;
  pos.z += l.vz * dt;
  pos.y += l.vy * dt;
  m.body.rotation.x += l.spinX * dt;
  m.body.rotation.z += l.spinZ * dt;

  const ground = game.world.groundHeight(pos.x, pos.z);
  // 只認「在腳下附近」的地面：飛出平台外時下面那層太遠，不算落地，讓它在空中炸
  const hasGround = Number.isFinite(ground) && ground <= pos.y + 1.2;
  if (hasGround && pos.y <= ground && l.vy < 0) {
    pos.y = ground;
    if (!l.bounced) {
      l.bounced = true;
      l.vy = Math.min(4.5, -l.vy * 0.38);
      l.vx *= 0.45;
      l.vz *= 0.45;
      l.spinX *= 0.5;
      l.spinZ *= 0.5;
      at.set(pos.x, ground + 0.1, pos.z);
      burst(at, DUST_COLOR, { count: 30, speed: 4.5, up: 0.8, grav: 5, lifeTime: 0.6 });
      ring(at, 0xffffff, { from: 0.3, to: 2.6, lifeTime: 0.3 });
      shake(0.45);
      game.events.emit('monster:landed', { monster: m });
    } else {
      explode(m);
      return true;
    }
  }
  if (l.bounced) {
    l.afterBounce += dt;
    if (l.afterBounce >= AFTER_BOUNCE) {
      explode(m);
      return true;
    }
  }
  if (l.t >= MAX_AIR_TIME) {
    explode(m);
    return true;
  }
  return false;
}

function explode(m) {
  const l = m.launch;
  const pos = m.object3D.position;
  at.set(pos.x, pos.y + m.body.position.y + m.size * 0.5, pos.z);
  const big = l.big;
  for (let n = 0; n < l.palette.length; n += 1) {
    burst(at, l.palette[n], { count: big ? 60 : 36, speed: big ? 11 : 8, up: 2.4, grav: 10, lifeTime: 0.8 });
  }
  burst(at, 0xffffff, { count: big ? 40 : 22, speed: big ? 14 : 11, up: 1.2, grav: 5, lifeTime: 0.35 });
  ring(at, l.palette[0], { from: 0.3, to: big ? 5.5 : 3.6, lifeTime: 0.4, flat: false });
  ring(at, 0xffffff, { from: 0.2, to: big ? 3.2 : 2.2, lifeTime: 0.22, flat: false });
  shake(big ? 0.9 : 0.7);
  const count = big ? CHUNKS_PER_KILL + 8 : CHUNKS_PER_KILL;
  for (let n = 0; n < count; n += 1) {
    const i = nextChunk;
    nextChunk = (nextChunk + 1) % MAX_CHUNKS;
    const c = chunks[i];
    const a = Math.random() * Math.PI * 2;
    const s = (big ? 4.5 : 3.2) * (0.5 + Math.random());
    c.x = at.x + (Math.random() - 0.5) * m.size * 0.4;
    c.y = at.y + (Math.random() - 0.5) * m.size * 0.4;
    c.z = at.z + (Math.random() - 0.5) * m.size * 0.4;
    c.vx = Math.cos(a) * s + l.vx * 0.3;
    c.vz = Math.sin(a) * s + l.vz * 0.3;
    c.vy = 3 + Math.random() * 5;
    c.rx = Math.random() * 6;
    c.ry = Math.random() * 6;
    c.rz = Math.random() * 6;
    c.sx = (Math.random() - 0.5) * 16;
    c.sy = (Math.random() - 0.5) * 16;
    c.sz = (Math.random() - 0.5) * 16;
    c.size = m.size * (0.07 + Math.random() * 0.11);
    c.max = 0.9 + Math.random() * 0.5;
    c.life = c.max;
    mesh.setColorAt(i, color.set(l.palette[n % l.palette.length]));
  }
  mesh.instanceColor.needsUpdate = true;
  mesh.visible = true;
  m.launch = null;
  game.events.emit('monster:exploded', { monster: m });
}

// 每格更新碎塊（沒有碎塊在飛時幾乎不花時間）
export function updateChunks(dt) {
  if (!mesh || !mesh.visible) return;
  let active = 0;
  for (let i = 0; i < MAX_CHUNKS; i += 1) {
    const c = chunks[i];
    if (c.life <= 0) continue;
    c.life -= dt;
    if (c.life <= 0) {
      dummy.position.set(0, -1000, 0);
      dummy.scale.setScalar(0);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      continue;
    }
    active += 1;
    c.vy -= GRAVITY * dt;
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    c.z += c.vz * dt;
    const ground = game.world.groundHeight(c.x, c.z);
    if (Number.isFinite(ground) && c.y < ground + c.size * 0.5 && c.y > ground - 1 && c.vy < 0) {
      c.y = ground + c.size * 0.5;
      c.vy *= -0.4;
      c.vx *= 0.6;
      c.vz *= 0.6;
      c.sx *= 0.6;
      c.sy *= 0.6;
      c.sz *= 0.6;
    }
    c.rx += c.sx * dt;
    c.ry += c.sy * dt;
    c.rz += c.sz * dt;
    // 最後三成壽命縮小到消失
    const k = Math.min(1, (c.life / c.max) / 0.3);
    dummy.position.set(c.x, c.y, c.z);
    dummy.rotation.set(c.rx, c.ry, c.rz);
    dummy.scale.setScalar(c.size * k);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (!active) mesh.visible = false;
}

export const activeChunks = () => chunks.reduce((n, c) => n + (c.life > 0 ? 1 : 0), 0);
