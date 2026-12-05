// 乙：特效。粒子、地面光圈、鏡頭震動、打擊停頓、屬性顏色。
import * as THREE from 'three';

const MAX_PARTICLES = 900;

let game;
let points;
let posAttr;
let colAttr;
let next = 0;
// 每顆粒子的狀態（用陣列存，避免每格產生新物件）
const vel = new Float32Array(MAX_PARTICLES * 3);
const base = new Float32Array(MAX_PARTICLES * 3); // 原本的顏色，淡出時乘上剩餘壽命
const life = new Float32Array(MAX_PARTICLES);
const maxLife = new Float32Array(MAX_PARTICLES);
const gravity = new Float32Array(MAX_PARTICLES);
const rings = []; // { mesh, t, life, from, to }
let trauma = 0; // 鏡頭震動的強度，會自己慢慢變小
let forgeOpen = false;
let stopTimer = null;

// 屬性 → 顏色。weapon.element 是 AI 自由產生的文字，用關鍵字比對，對不到就用預設色。
const ELEMENT_COLORS = [
  [['雷', '電', 'thunder', 'lightning', 'electric'], 0xffe14a],
  [['火', '炎', '焰', '熱', '爆', 'fire', 'flame'], 0xff5a1f],
  [['冰', '雪', '霜', '凍', 'ice', 'frost'], 0xa8e6ff],
  [['水', '海', '潮', 'water'], 0x3a8dff],
  [['風', '氣', 'wind', 'air'], 0x9dffb0],
  [['草', '木', '花', '葉', '植', 'grass', 'plant', 'wood'], 0x3fcf4a],
  [['鋼', '鐵', '金屬', '銀', 'steel', 'metal', 'iron'], 0xe6ecf5],
  [['光', '聖', '金', 'light', 'holy'], 0xfff1b8],
  [['魔', '暗', '影', '咒', '毒', '紫', 'magic', 'dark', 'shadow', 'poison'], 0xb45cff],
  [['土', '岩', '石', '沙', 'earth', 'rock', 'stone'], 0xc9935a],
];
const DEFAULT_ELEMENT_COLOR = 0xfff4d6; // 對不到的屬性：暖白色

export function elementColor(element) {
  const text = String(element || '').toLowerCase();
  for (const [keys, hex] of ELEMENT_COLORS) {
    if (keys.some((k) => text.includes(k))) return new THREE.Color(hex);
  }
  return new THREE.Color(DEFAULT_ELEMENT_COLOR);
}

// 畫一張中間亮、邊緣透明的圓形貼圖（粒子和魔法球共用）
let glowTexture = null;
export function getGlowTexture() {
  if (glowTexture) return glowTexture;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.8)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  glowTexture = new THREE.CanvasTexture(c);
  glowTexture.colorSpace = THREE.SRGBColorSpace;
  return glowTexture;
}

export function initFx(g) {
  game = g;
  const geo = new THREE.BufferGeometry();
  posAttr = new THREE.BufferAttribute(new Float32Array(MAX_PARTICLES * 3).fill(-1000), 3);
  colAttr = new THREE.BufferAttribute(new Float32Array(MAX_PARTICLES * 3), 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('color', colAttr);
  points = new THREE.Points(
    geo,
    new THREE.PointsMaterial({
      size: 0.28,
      map: getGlowTexture(),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  points.frustumCulled = false;
  points.renderOrder = 10;
  game.scene.add(points);
  game.events.on('forge:open', () => {
    forgeOpen = true;
  });
  game.events.on('forge:close', () => {
    forgeOpen = false;
  });
}

// 從某一點噴出一團粒子
export function burst(at, color, { count = 18, speed = 4, up = 1.5, spread = 1, grav = 9, lifeTime = 0.55, dir = null } = {}) {
  const c = color instanceof THREE.Color ? color : new THREE.Color(color);
  for (let n = 0; n < count; n += 1) {
    const i = next;
    next = (next + 1) % MAX_PARTICLES;
    // 隨機方向；有給 dir 的話偏向那個方向（被彈開的火花用）
    let x = Math.random() * 2 - 1;
    let y = Math.random() * 2 - 1;
    let z = Math.random() * 2 - 1;
    const len = Math.hypot(x, y, z) || 1;
    x /= len;
    y /= len;
    z /= len;
    if (dir) {
      x = dir.x + x * spread;
      y = dir.y + y * spread;
      z = dir.z + z * spread;
    }
    const s = speed * (0.4 + Math.random() * 0.8);
    vel[i * 3] = x * s;
    vel[i * 3 + 1] = y * s + up;
    vel[i * 3 + 2] = z * s;
    posAttr.setXYZ(i, at.x, at.y, at.z);
    // 顏色稍微亂一點，看起來比較自然
    const k = 0.75 + Math.random() * 0.4;
    base[i * 3] = c.r * k;
    base[i * 3 + 1] = c.g * k;
    base[i * 3 + 2] = c.b * k;
    maxLife[i] = lifeTime * (0.6 + Math.random() * 0.8);
    life[i] = maxLife[i];
    gravity[i] = grav;
  }
}

// 地上或空中一圈往外擴散的光環
export function ring(at, color, { from = 0.3, to = 2.2, lifeTime = 0.35, flat = true, opacity = 0.9 } = {}) {
  const mesh = new THREE.Mesh(
    new THREE.RingGeometry(0.82, 1, 40),
    new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    }),
  );
  mesh.position.copy(at);
  if (flat) mesh.rotation.x = -Math.PI / 2;
  else mesh.lookAt(game.camera.position);
  mesh.scale.setScalar(from);
  mesh.renderOrder = 11;
  game.scene.add(mesh);
  rings.push({ mesh, t: 0, life: lifeTime, from, to, opacity });
}

// 鏡頭震動。amount 大約 0.2（輕）到 0.6（重）
export function shake(amount) {
  trauma = Math.min(1, Math.max(trauma, amount));
}

// 打擊停頓：讓整個遊戲停一下下。用 game.paused（鍛造台開著時不動它）。
// 已經在停頓中又叫一次（例如打中弱點同時打死），就延長到比較晚結束的那個。
let stopUntil = 0;
export function hitstop(seconds) {
  if (forgeOpen) return;
  const now = performance.now();
  const stoppedByUs = stopUntil > now;
  if (game.paused && !stoppedByUs) return; // 別人暫停的（例如鍛造台），不要碰
  const until = Math.max(stopUntil, now + seconds * 1000);
  if (until === stopUntil) return;
  stopUntil = until;
  game.paused = true;
  clearTimeout(stopTimer);
  stopTimer = setTimeout(() => {
    stopUntil = 0;
    // 停頓期間如果玩家打開了鍛造台，就不要幫它解除暫停
    if (!forgeOpen) game.paused = false;
  }, until - now);
}

export function updateFx(dt) {
  // 粒子
  for (let i = 0; i < MAX_PARTICLES; i += 1) {
    if (life[i] <= 0) continue;
    life[i] -= dt;
    if (life[i] <= 0) {
      posAttr.setXYZ(i, 0, -1000, 0);
      colAttr.setXYZ(i, 0, 0, 0);
      continue;
    }
    vel[i * 3 + 1] -= gravity[i] * dt;
    // 一點空氣阻力
    const drag = 1 - Math.min(1, 2.2 * dt);
    vel[i * 3] *= drag;
    vel[i * 3 + 2] *= drag;
    const x = posAttr.getX(i) + vel[i * 3] * dt;
    const z = posAttr.getZ(i) + vel[i * 3 + 2] * dt;
    let y = posAttr.getY(i) + vel[i * 3 + 1] * dt;
    const ground = game.world.groundHeight(x, z);
    if (Number.isFinite(ground) && y < ground + 0.03) {
      // 碰到所在平台或石階的地面彈一下；懸崖外繼續掉落
      y = ground + 0.03;
      vel[i * 3 + 1] *= -0.35;
    }
    posAttr.setXYZ(i, x, y, z);
    const k = life[i] / maxLife[i];
    colAttr.setXYZ(i, base[i * 3] * k, base[i * 3 + 1] * k, base[i * 3 + 2] * k);
  }
  posAttr.needsUpdate = true;
  colAttr.needsUpdate = true;

  // 光環
  for (let i = rings.length - 1; i >= 0; i -= 1) {
    const r = rings[i];
    r.t += dt;
    const k = Math.min(1, r.t / r.life);
    r.mesh.scale.setScalar(r.from + (r.to - r.from) * (1 - (1 - k) * (1 - k)));
    r.mesh.material.opacity = r.opacity * (1 - k);
    if (k >= 1) {
      game.scene.remove(r.mesh);
      r.mesh.geometry.dispose();
      r.mesh.material.dispose();
      rings.splice(i, 1);
    }
  }

  // 鏡頭震動：甲每一格都會重新設定鏡頭位置，所以這裡直接加上偏移就好，不會累積
  if (trauma > 0) {
    const s = trauma * trauma * 0.35;
    game.camera.position.x += (Math.random() * 2 - 1) * s;
    game.camera.position.y += (Math.random() * 2 - 1) * s;
    game.camera.position.z += (Math.random() * 2 - 1) * s;
    trauma = Math.max(0, trauma - dt * 2.2);
  }
}
