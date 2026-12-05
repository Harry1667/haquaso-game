// 乙：遠程攻擊的飛行物。shoot 飛出旋轉的武器圖，magic 飛出發光的球。
// 碰到怪物才算傷害，飛到最遠距離就消失。
import * as THREE from 'three';
import { burst, elementColor, getGlowTexture } from './fx.js';

const SPEED = { shoot: 20, magic: 13 }; // 每秒幾公尺
const MAX_DISTANCE = 18; // 最遠飛多遠
const HOMING = 7; // 追蹤目標的轉向速度，越大轉得越快
const AUTO_AIM_RANGE = 15; // 沒有鎖定時，自動瞄準這個範圍內的怪
const AUTO_AIM_HALF_ANGLE = (28 * Math.PI) / 180;
const LAUNCH_HEIGHT = 1.25; // 從主角胸口的高度飛出去
const MAGIC_FALLBACK_COLOR = 0xb45cff; // 魔法球屬性對不到時用紫色

let game;
let onHit;
const flying = [];
const textureCache = new Map(); // imageUrl → Promise<Texture>
const loader = new THREE.TextureLoader();
let fallbackTexture = null;

// onHitFn(monster, weapon, hitPoint, direction)：飛行物打到怪物時呼叫
export function initProjectiles(g, onHitFn) {
  game = g;
  onHit = onHitFn;
}

// 怪物身體中間的高度（飛蟲會上下飛，所以用 height 往下算）
export function centerOf(m, out = new THREE.Vector3()) {
  return out.set(m.position.x, m.position.y + m.height - (m.size || 1.5) * 0.5, m.position.z);
}

// 有鎖定就打鎖定的；沒有就挑主角面前最近的一隻；都沒有就直直飛
function pickTarget(origin, facing) {
  const lock = game.player?.lockTarget;
  const zone = game.player.zone;
  if (lock && lock.alive && lock.zone === zone) return lock;
  let best = null;
  let bestDist = Infinity;
  for (const m of game.monsters) {
    if (!m.alive || m.zone !== zone) continue;
    const dx = m.position.x - origin.x;
    const dz = m.position.z - origin.z;
    const dist = Math.hypot(dx, dz);
    if (dist > AUTO_AIM_RANGE + m.radius) continue;
    const angle = dist < 0.001 ? 0 : Math.acos(Math.min(1, Math.max(-1, (dx * facing.x + dz * facing.z) / dist)));
    if (angle > AUTO_AIM_HALF_ANGLE) continue;
    if (dist < bestDist) {
      bestDist = dist;
      best = m;
    }
  }
  return best;
}

// 沒有武器圖或圖載不到時，用一個簡單的星形代替
function getFallbackTexture() {
  if (fallbackTexture) return fallbackTexture;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  ctx.translate(32, 32);
  ctx.fillStyle = '#e6ecf5';
  ctx.strokeStyle = '#2b2f3a';
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const r = i % 2 === 0 ? 28 : 9;
    const a = (i / 8) * Math.PI * 2;
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  fallbackTexture = new THREE.CanvasTexture(c);
  fallbackTexture.colorSpace = THREE.SRGBColorSpace;
  return fallbackTexture;
}

function loadWeaponTexture(url) {
  if (!textureCache.has(url)) {
    const p = loader.loadAsync(url).then((tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }).catch((err) => {
      console.warn(`[combat] 武器圖載入失敗，改用預設圖：${url}`, err);
      textureCache.delete(url);
      return getFallbackTexture();
    });
    textureCache.set(url, p);
  }
  return textureCache.get(url);
}

// 發射一個飛行物
export function fire(weapon, origin, facing) {
  const style = weapon.attackStyle === 'magic' ? 'magic' : 'shoot';
  const start = new THREE.Vector3(origin.x + facing.x * 0.7, origin.y + LAUNCH_HEIGHT, origin.z + facing.z * 0.7);
  const target = pickTarget(origin, facing);
  const dir = new THREE.Vector3(facing.x, 0, facing.z).normalize();
  if (target) dir.copy(centerOf(target)).sub(start).normalize();

  const group = new THREE.Group();
  group.position.copy(start);
  let color;
  let spin = null;
  if (style === 'shoot') {
    // 旋轉的武器圖。圖還沒載好先用預設圖，載好再換。
    color = elementColor(weapon.element);
    const mat = new THREE.SpriteMaterial({ map: getFallbackTexture(), transparent: true, depthWrite: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.setScalar(0.85);
    group.add(sprite);
    if (weapon.imageUrl) {
      loadWeaponTexture(weapon.imageUrl).then((tex) => {
        mat.map = tex;
        mat.needsUpdate = true;
      });
    }
    spin = mat;
  } else {
    // 發光的魔法球：外面一層屬性色的光暈，裡面一顆白色的核心
    const el = String(weapon.element || '');
    color = el && el !== '無' ? elementColor(el) : new THREE.Color(MAGIC_FALLBACK_COLOR);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: getGlowTexture(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    glow.scale.setScalar(1.3);
    const core = new THREE.Sprite(new THREE.SpriteMaterial({
      map: getGlowTexture(), color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    core.scale.setScalar(0.45);
    group.add(glow, core);
    group.userData.glow = glow;
  }
  game.scene.add(group);
  flying.push({
    style, weapon, target, group, dir, color, spin,
    zone: game.player.zone, // 飛行物只屬於發射時的那層，不能隔山打到其他層
    speed: SPEED[style], traveled: 0, age: 0,
  });
}

function removeAt(i) {
  const p = flying[i];
  game.scene.remove(p.group);
  p.group.traverse((o) => {
    if (o.material) o.material.dispose();
  });
  flying.splice(i, 1);
}

const want = new THREE.Vector3();
const center = new THREE.Vector3();

export function updateProjectiles(dt) {
  for (let i = flying.length - 1; i >= 0; i -= 1) {
    const p = flying[i];
    if (game.player.zone !== p.zone || !game.player.alive) {
      removeAt(i);
      continue;
    }
    p.age += dt;
    const pos = p.group.position;

    // 追蹤目標：方向慢慢轉向目標身體中間
    if (p.target && p.target.alive && p.target.zone === p.zone) {
      want.copy(centerOf(p.target, center)).sub(pos).normalize();
      p.dir.lerp(want, Math.min(1, HOMING * dt)).normalize();
    }
    const step = p.speed * dt;
    pos.addScaledVector(p.dir, step);
    p.traveled += step;

    // 外觀：武器圖旋轉、魔法球脈動，後面拖一點粒子
    if (p.spin) p.spin.rotation -= dt * 16;
    if (p.group.userData.glow) p.group.userData.glow.scale.setScalar(1.2 + Math.sin(p.age * 30) * 0.15);
    burst(pos, p.color, { count: p.style === 'magic' ? 3 : 1, speed: 0.6, up: 0.2, grav: 0, lifeTime: 0.3 });

    // 碰撞：打到第一隻碰到的活著的怪
    let hit = null;
    for (const m of game.monsters) {
      if (!m.alive || m.zone !== p.zone) continue;
      centerOf(m, center);
      const horiz = Math.hypot(pos.x - center.x, pos.z - center.z);
      const half = (m.size || 1.5) * 0.5 + 0.4;
      if (horiz < m.radius + 0.35 && Math.abs(pos.y - center.y) < half) {
        hit = m;
        break;
      }
    }
    if (hit) {
      onHit(hit, p.weapon, pos.clone(), p.dir.clone());
      removeAt(i);
      continue;
    }
    // 飛太遠或撞到地面就消失
    const ground = game.world.groundHeight(pos.x, pos.z);
    if (p.traveled > MAX_DISTANCE || (Number.isFinite(ground) && pos.y < ground + 0.05)) {
      burst(pos, p.color, { count: 8, speed: 1.5, up: 0.5, lifeTime: 0.3 });
      removeAt(i);
    }
  }
}
