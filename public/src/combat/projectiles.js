// 乙：遠程攻擊的飛行物。shoot 飛出旋轉的武器圖，magic 飛出發光的球。
// 碰到怪物才算傷害，飛到最遠距離就消失。
import * as THREE from 'three';
import { burst, elementBurst, elementProfile, getGlowTexture, beginProjectileTrail, moveProjectileTrail } from './fx.js';
import { LOBBED_EFFECTS } from './effects.js';
import { createProjectileSpectacle, projectileVisualKind } from './projectile-spectacle.js';

const SPEED = { shoot: 20, magic: 13 }; // 每秒幾公尺
const MAX_DISTANCE = 18; // 最遠飛多遠
const PULL_DISTANCE = 7; // 黑洞飛這麼遠就原地張開
const LOB_SPEED = 11; // 用丟的東西（爆裂彈、陷阱…）水平速度
const LOB_GRAVITY = 18;
const LOB_REACH = 6; // 前面沒有怪的時候丟多遠
const HOMING = 7; // 追蹤目標的轉向速度，越大轉得越快
const AUTO_AIM_RANGE = 15; // 沒有鎖定時，自動瞄準這個範圍內的怪
const AUTO_AIM_HALF_ANGLE = (28 * Math.PI) / 180;
const LAUNCH_HEIGHT = 1.25; // 從主角胸口的高度飛出去
const MAGIC_FALLBACK_COLOR = 0xb45cff; // 沒有屬性的魔法球維持原本紫色
const POOL_SIZE = 16;
const TRAIL_INTERVAL = 0.04;
const TRAIL_OPTIONS = {
  shoot: { count: 2, speed: 0.6, up: 0.2, grav: 0, lifeTime: 0.3 },
  magic: { count: 4, speed: 0.6, up: 0.2, grav: 0, lifeTime: 0.3 },
};
const END_OPTIONS = { count: 8, speed: 1.5, up: 0.5, lifeTime: 0.3 };
const plainShootColor = new THREE.Color(0xfff4d6);
const plainMagicColor = new THREE.Color(MAGIC_FALLBACK_COLOR);

let game;
let onHit;
let onLand;
let spectacle;
const flying = [];
const pool = [];
const textureCache = new Map(); // imageUrl → Promise<Texture>
const loader = new THREE.TextureLoader();
let fallbackTexture = null;

// onHitFn(monster, weapon, hitPoint, direction)：飛行物打到怪物時呼叫
// onLandFn(weapon, point)：有特殊效果的東西沒打到怪、落地或飛到最遠時呼叫
export function initProjectiles(g, onHitFn, onLandFn) {
  game = g;
  onHit = onHitFn;
  onLand = onLandFn;
  // 正常攻速下同時最多約三發；預先保留十六組，發射和飛行皆重用外觀。
  for (let i = 0; i < POOL_SIZE; i += 1) pool.push(createProjectile(true));
  spectacle = createProjectileSpectacle(game);
}

function createProjectile(pooled) {
  const group = new THREE.Group();
  group.name = 'c-projectile';
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: getFallbackTexture(), transparent: true, depthWrite: false }));
  sprite.scale.setScalar(0.85);
  sprite.renderOrder = 13; // 風壓輪廓中央仍保留原武器的辨識。
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: getGlowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  const core = new THREE.Sprite(new THREE.SpriteMaterial({
    map: getGlowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  core.scale.setScalar(0.45);
  group.add(sprite, glow, core);
  group.visible = false;
  game.scene.add(group);
  return { group, sprite, glow, core, dir: new THREE.Vector3(), vel: new THREE.Vector3(), pooled, active: false, generation: 0 };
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

// 箭矢的圖：一顆發亮的菱形箭頭（畫面上是對稱的，不用管飛行方向）
let boltTexture = null;
function getBoltTexture() {
  if (boltTexture) return boltTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const glow = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  glow.addColorStop(0, 'rgba(255,255,255,1)');
  glow.addColorStop(0.35, 'rgba(255,255,255,.55)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.moveTo(32, 12); ctx.lineTo(40, 32); ctx.lineTo(32, 52); ctx.lineTo(24, 32);
  ctx.closePath();
  ctx.fill();
  boltTexture = new THREE.CanvasTexture(c);
  boltTexture.colorSpace = THREE.SRGBColorSpace;
  return boltTexture;
}

// 發射一個飛行物
export function fire(weapon, origin, facing) {
  const style = weapon.attackStyle === 'magic' ? 'magic' : 'shoot';
  // 外部測試若超量發射，暫時配置並於消失時釋放，不能為了池滿而漏掉傷害。
  const p = pool.find((slot) => !slot.active) || createProjectile(false);
  p.active = true;
  p.generation += 1;
  const generation = p.generation;
  const start = p.group.position.set(origin.x + facing.x * 0.7, origin.y + LAUNCH_HEIGHT, origin.z + facing.z * 0.7);
  const target = pickTarget(origin, facing);
  p.dir.set(facing.x, 0, facing.z).normalize();
  if (target) p.dir.copy(centerOf(target, center)).sub(start).normalize();
  const element = String(weapon.element || '').trim();
  const elemental = weapon.id !== 'fist' && element !== '' && element !== '無';
  const profile = elemental ? elementProfile(element) : null;
  const color = profile?.primary || (style === 'magic' ? plainMagicColor : plainShootColor);
  p.group.visible = true;
  p.sprite.visible = style === 'shoot';
  p.glow.visible = p.core.visible = style === 'magic';
  p.sprite.material.rotation = 0;
  // 弓、弩、槍：武器留在手上，飛出去的是一發箭矢（不旋轉）
  const visualKind = projectileVisualKind(weapon);
  p.launched = style === 'shoot' && (visualKind === 'bow' || visualKind === 'gun');
  if (p.launched) {
    const mat = p.sprite.material;
    mat.map = getBoltTexture();
    mat.color.set(profile?.primary || 0xfff2c4);
    mat.needsUpdate = true;
  } else if (style === 'shoot') {
    // 旋轉的武器圖。圖還沒載好先用預設圖，載好再換。
    const mat = p.sprite.material;
    mat.map = getFallbackTexture();
    mat.color.set(profile?.primary || 0xffffff);
    mat.needsUpdate = true;
    if (weapon.imageUrl) {
      loadWeaponTexture(weapon.imageUrl).then((tex) => {
        // 貼圖可能晚於飛行物消失；不讓舊請求覆寫已重用的那一格。
        if (!p.active || p.generation !== generation) return;
        mat.map = tex;
        mat.needsUpdate = true;
      });
    }
  } else {
    // 光暈與核心分別用主、副色；無屬性仍保留紫球白芯。
    p.glow.material.color.copy(color);
    p.core.material.color.set(profile?.secondary || 0xffffff);
    p.glow.scale.setScalar(1.3);
  }
  p.style = style; p.weapon = weapon; p.target = target; p.color = color;
  p.element = element; p.elemental = elemental;
  p.zone = game.player.zone; // 飛行物只屬於發射時的那層，不能隔山打到其他層
  p.speed = SPEED[style]; p.traveled = 0; p.age = 0; p.trailTime = 0;
  p.maxDistance = weapon.effect === 'pull' ? PULL_DISTANCE : MAX_DISTANCE;
  // 爆裂彈、燃燒瓶、垃圾、陷阱是用丟的：走拋物線，落在目標腳邊（沒有目標就丟到前面幾公尺），不追蹤
  p.lob = LOBBED_EFFECTS.includes(weapon.effect);
  if (p.lob) {
    const aim = target ? centerOf(target, center) : center.set(origin.x + facing.x * LOB_REACH, origin.y, origin.z + facing.z * LOB_REACH);
    const dx = aim.x - start.x;
    const dz = aim.z - start.z;
    const time = Math.min(1.1, Math.max(0.35, Math.hypot(dx, dz) / LOB_SPEED));
    p.vel.set(dx / time, (aim.y - start.y + 0.5 * LOB_GRAVITY * time * time) / time, dz / time);
    p.target = null;
  }
  p.fxTrail = beginProjectileTrail(start, element, style === 'magic');
  p.spectacle = spectacle.begin(weapon, start, p.lob ? p.vel : p.dir, color, profile?.secondary || 0xffffff);
  flying.push(p);
}

function removeAt(i) {
  const p = flying[i];
  moveProjectileTrail(p.fxTrail, p.group.position, true);
  spectacle.end(p.spectacle);
  p.active = false;
  p.group.visible = false;
  p.weapon = null; p.target = null;
  if (!p.pooled) {
    game.scene.remove(p.group);
    p.sprite.material.dispose(); p.glow.material.dispose(); p.core.material.dispose();
  }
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
    if (p.lob) {
      p.vel.y -= LOB_GRAVITY * dt;
      pos.addScaledVector(p.vel, dt);
      p.traveled += p.vel.length() * dt;
      if (p.vel.x || p.vel.z) p.dir.set(p.vel.x, 0, p.vel.z).normalize();
    } else {
      if (p.target && p.target.alive && p.target.zone === p.zone) {
        want.copy(centerOf(p.target, center)).sub(pos).normalize();
        p.dir.lerp(want, Math.min(1, HOMING * dt)).normalize();
      }
      const step = p.speed * dt;
      pos.addScaledVector(p.dir, step);
      p.traveled += step;
    }

    // 光帶的歷史點與粒子都只改外觀；原本的追蹤、碰撞與傷害時點不變。
    moveProjectileTrail(p.fxTrail, pos);
    spectacle.move(p.spectacle, pos, p.lob ? p.vel : p.dir);
    // 外觀：武器圖旋轉、魔法球脈動，後面拖一點粒子
    if (p.style === 'shoot') { if (!p.launched && !spectacle.reducedMotion) p.sprite.material.rotation -= dt * 16; }
    else p.glow.scale.setScalar(spectacle.reducedMotion ? 1.1 : 1.2 + Math.sin(p.age * 30) * 0.15);
    p.trailTime += dt;
    while (p.trailTime >= TRAIL_INTERVAL) {
      p.trailTime -= TRAIL_INTERVAL;
      if (p.elemental) elementBurst(pos, p.element, TRAIL_OPTIONS[p.style]);
      else burst(pos, p.color, TRAIL_OPTIONS[p.style]);
    }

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
    const landed = Number.isFinite(ground) && pos.y < ground + 0.05;
    // 丟出去的東西掉出場外：沒有地面可以落，往下掉一段就算了
    if (p.traveled > p.maxDistance || landed || (p.lob && pos.y < game.player.position.y - 12)) {
      if (p.weapon.effect && onLand) {
        if (landed) pos.y = ground;
        onLand(p.weapon, pos.clone());
      } else if (p.elemental) elementBurst(pos, p.element, END_OPTIONS);
      else burst(pos, p.color, END_OPTIONS);
      removeAt(i);
    }
  }
  spectacle.update(dt);
}
