// 乙：一般擊殺用局部回饋，魔王終結保留定格、特寫與「全部擊破！」。
// 兩種演出共用死亡、倒地與崩解進度，展示強度不影響勝利判定。
import * as THREE from 'three';
import { burst, ring, shake, hitstop, elementColor } from './fx.js';

const FREEZE = 0.09; // 一般擊殺只短暫停頓，避免打斷連續操作
const FREEZE_LAST = 0.7; // 最後一隻的定格秒數
const SLOWMO_SPEED = 0.35; // 死亡動作慢動作的速度
const SLOWMO_TIME = 1.0; // 慢動作持續多久（遊戲秒數）
const CAM_TIME = 1.5; // 鏡頭推近持續多久
const CAM_BLEND = 0.5; // 特寫鏡頭和原本鏡頭混合的比例（0～1）。只有打倒魔王才會動鏡頭
const CAM_SIDE = 4.2; // 特寫鏡頭在怪物側邊多遠
const CAM_BACK = 2.2; // 往主角那一側退多少，讓主角和怪物都入鏡
const CAM_UP = 1.3; // 比怪物身體中間高多少
const LYING_TIME = 0.45; // 倒地後躺多久才開始發光
const DISSOLVE_TIME = 1.1; // 化成光點花多久
const DUST_COLOR = 0xcbb08a;

let game;
let root;
let cam = null; // { m, t }：正在特寫的怪物

export function initKillcam(g, rootEl) {
  game = g;
  root = rootEl;
}

// 怪物身體中間
function centerOf(m, out = new THREE.Vector3()) {
  return out.set(m.position.x, m.position.y + m.height - m.size * 0.5, m.position.z);
}

function toScreen(v) {
  const p = v.clone().project(game.camera);
  return { x: (p.x * 0.5 + 0.5) * innerWidth, y: (-p.y * 0.5 + 0.5) * innerHeight };
}

// 加一個畫面元素，時間到自己移除
function overlay(className, seconds, setup) {
  const el = document.createElement('div');
  el.className = className;
  if (setup) setup(el);
  root.appendChild(el);
  setTimeout(() => el.remove(), seconds * 1000);
  return el;
}

const hex = (c) => `#${c.getHexString()}`;

// 擊殺的瞬間呼叫。isLast 由戰鬥模組傳入，目前只有魔王是最終擊殺。
export function playKill(m, weapon, isLast) {
  const reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cinematic = Boolean(isLast);
  const freeze = cinematic ? FREEZE_LAST : FREEZE;
  const color = elementColor(weapon?.element);
  const center = centerOf(m);
  const s = toScreen(center);

  // ---------- 1. 定格 ----------
  hitstop(freeze);
  if (!reducedMotion) shake(cinematic ? 0.7 : 0.18);
  // 一般擊殺只保留短促火花與局部光圈；完整粒子爆發留給魔王。
  burst(center, color, { count: reducedMotion ? 8 : cinematic ? 70 : 18, speed: reducedMotion ? 1.5 : cinematic ? 10 : 4, up: 1 });
  if (!reducedMotion) burst(center, 0xffffff, { count: cinematic ? 30 : 6, speed: cinematic ? 7 : 3, up: 1 });
  ring(center, color, { from: 0.2, to: reducedMotion ? 0.8 : cinematic ? 3.5 : 1.2, lifeTime: 0.35, flat: false, opacity: reducedMotion ? 0.35 : 0.75 });

  const total = freeze + CAM_TIME; // 黑邊和大字要撐到慢動作結束
  const vars = (el) => {
    el.style.setProperty('--x', `${s.x}px`);
    el.style.setProperty('--y', `${s.y}px`);
    el.style.setProperty('--c', hex(color));
    el.style.setProperty('--freeze', `${freeze}s`);
    el.style.setProperty('--total', `${total}s`);
  };
  if (cinematic) {
    if (!reducedMotion) {
      overlay('c-kill-freeze', freeze + 0.4, vars);
      overlay('c-kill-flash', 0.4, vars);
      overlay('c-kill-lines', freeze + 0.4, vars);
      const a = -20 - Math.random() * 15;
      overlay('c-kill-slash', freeze + 0.5, (el) => {
        vars(el);
        el.style.setProperty('--a', `${a}deg`);
      });
      overlay('c-kill-slash c-kill-slash2', freeze + 0.5, (el) => {
        vars(el);
        el.style.setProperty('--a', `${a + 70 + Math.random() * 20}deg`);
      });
      overlay('c-kill-bars', total + 0.5, vars);
    }
    overlay(`c-kill-text c-kill-last${reducedMotion ? ' c-kill-reduced' : ''}`, total + 0.3, (el) => {
      vars(el);
      el.innerHTML = '<div class="c-kill-big"></div><div class="c-kill-sub"></div>';
      el.querySelector('.c-kill-big').textContent = '全部擊破！';
      const by = weapon && weapon.name && weapon.id !== 'fist' ? `以「${weapon.name}」終結 ` : '';
      el.querySelector('.c-kill-sub').textContent = `${by}${m.name}`;
    });
  } else {
    overlay(`c-kill-pop${reducedMotion ? ' c-kill-reduced' : ''}`, 0.65, (el) => {
      vars(el);
      el.style.setProperty('--x', `${Math.max(48, Math.min(innerWidth - 48, s.x))}px`);
      el.style.setProperty('--y', `${Math.max(72, Math.min(innerHeight - 24, s.y))}px`);
      el.textContent = '擊破！';
    });
  }

  // ---------- 2. 慢動作，交給 updateKill 處理 ----------
  m.kill = {
    t: 0,
    color,
    cinematic,
    reducedMotion,
    impacted: false,
    impactAt: 0,
    dissolveAt: 0,
    lastEmit: 0,
  };
  m.model.setSpeed(SLOWMO_SPEED);
  // 被打中的閃色如果還沒結束，先還原，後面化成光點時再自己控制自發光
  m.flash = null;
  for (const mat of m.model.materials) {
    const b = mat.userData.baseEmissive;
    if (mat.emissive && b) {
      mat.emissive.copy(b.color);
      mat.emissiveIntensity = b.intensity;
    }
  }
  // 一般怪不改鏡頭；減少動態效果時保留魔王文字與崩解，省略推近。
  if (!cinematic || reducedMotion) {
    cam = null;
    return;
  }
  // 特寫鏡頭的位置：怪物側邊、偏主角那一側、高一點。選離原本鏡頭比較近的那一側，轉場比較順。
  const p = game.player.position;
  const toM = new THREE.Vector3(m.position.x - p.x, 0, m.position.z - p.z);
  if (toM.lengthSq() < 0.0001) toM.set(0, 0, -1);
  toM.normalize();
  const side = new THREE.Vector3(-toM.z, 0, toM.x);
  const camNow = game.camera.position;
  if ((camNow.x - m.position.x) * side.x + (camNow.z - m.position.z) * side.z < 0) side.negate();
  const shot = center.clone()
    .addScaledVector(side, CAM_SIDE)
    .addScaledVector(toM, -CAM_BACK)
    .add(new THREE.Vector3(0, CAM_UP, 0));
  const shotGround = game.world.groundHeight(shot.x, shot.z);
  if (Number.isFinite(shotGround)) shot.y = Math.max(shot.y, shotGround + 1.3);
  // 看的點：怪物和主角中間偏怪物
  const aim = center.clone().lerp(new THREE.Vector3(p.x, center.y, p.z), 0.3);
  cam = { m, t: 0, shot, aim };
}

const dissolveWhite = new THREE.Color(0xffffff);
const dissolveSpot = new THREE.Vector3();
const DISSOLVE_PARTICLES = { count: 4, speed: 0.6, up: 1.2, grav: -2.5, lifeTime: 1.2 };
const DISSOLVE_SPARK = { count: 1, speed: 0.3, up: 1.5, grav: -2, lifeTime: 1 };
const DISSOLVE_SMALL = { count: 1, speed: 0.25, up: 0.5, grav: -0.5, lifeTime: 0.6 };

// 每格更新屍體。回傳 true 表示已經完全消失。
export function updateKill(m, dt) {
  const k = m.kill;
  if (!k) return true;
  k.t += dt;
  // 慢動作結束，死亡動作恢復正常速度
  if (k.t >= SLOWMO_TIME && !k.speedRestored) {
    k.speedRestored = true;
    m.model.setSpeed(1);
  }
  const slow = k.speedRestored ? 1 : SLOWMO_SPEED;

  // 飛在空中的怪會掉下來（慢動作時也掉得慢）
  if (m.body.position.y > 0) {
    m.body.position.y = Math.max(0, m.body.position.y - dt * 5 * slow);
  }

  // ---------- 3. 倒地 ----------
  if (!k.impacted && m.model.progress() >= 0.85 && m.body.position.y <= 0.05) {
    k.impacted = true;
    k.impactAt = k.t;
    const ground = new THREE.Vector3(m.position.x, m.position.y + 0.1, m.position.z);
    burst(ground, DUST_COLOR, { count: k.reducedMotion ? 5 : k.cinematic ? 45 : 12, speed: k.reducedMotion ? 1 : k.cinematic ? 5 : 2, up: 0.6, grav: 4, lifeTime: 0.6 });
    if (k.cinematic && !k.reducedMotion) {
      burst(ground, 0xffffff, { count: 15, speed: 3, up: 0.3, grav: 2, lifeTime: 0.5 });
      ring(new THREE.Vector3(m.position.x, m.position.y + 0.06, m.position.z), 0xffffff, { from: 0.4, to: 4, lifeTime: 0.5 });
      shake(0.45);
      hitstop(0.05);
    }
    ring(new THREE.Vector3(m.position.x, m.position.y + 0.08, m.position.z), k.color, { from: 0.2, to: k.reducedMotion ? 0.7 : k.cinematic ? 2.6 : 1.1, lifeTime: 0.5, opacity: k.reducedMotion ? 0.3 : 0.6 });
  }

  // ---------- 4. 化成光點 ----------
  if (k.impacted && k.t > k.impactAt + LYING_TIME) {
    if (!k.dissolveAt) {
      k.dissolveAt = k.t;
      // 材質改成可以透明，才能淡出
      for (const mat of m.model.materials) {
        mat.transparent = true;
        mat.depthWrite = false;
        mat.needsUpdate = true;
        mat.userData.startOpacity = mat.opacity;
      }
    }
    const p = Math.min(1, (k.t - k.dissolveAt) / DISSOLVE_TIME);
    // 身體越來越亮、越來越透明
    for (const mat of m.model.materials) {
      if (mat.emissive) {
        mat.emissive.copy(k.color).lerp(dissolveWhite, 0.4);
        mat.emissiveIntensity = p * (k.reducedMotion ? 0.6 : k.cinematic ? 3 : 1.2);
      }
      mat.opacity = mat.userData.startOpacity * (1 - p * p);
    }
    // 從身體各處冒出光點往上飄（重力是負的）
    k.lastEmit += dt;
    if (k.lastEmit > (k.reducedMotion ? 0.14 : k.cinematic ? 0.03 : 0.09)) {
      k.lastEmit = 0;
      const spot = dissolveSpot.set(
        m.position.x + (Math.random() - 0.5) * m.size * 0.8,
        m.position.y + Math.random() * m.size * 0.5,
        m.position.z + (Math.random() - 0.5) * m.size * 0.8,
      );
      burst(spot, k.color, k.cinematic && !k.reducedMotion ? DISSOLVE_PARTICLES : DISSOLVE_SMALL);
      if (k.cinematic && !k.reducedMotion) burst(spot, 0xffffff, DISSOLVE_SPARK);
    }
    if (p >= 1) {
      const c = new THREE.Vector3(m.position.x, m.position.y + 0.5, m.position.z);
      burst(c, k.color, { count: k.reducedMotion ? 4 : k.cinematic ? 40 : 10, speed: k.reducedMotion ? 0.5 : k.cinematic ? 4 : 1.5, up: k.cinematic && !k.reducedMotion ? 3 : 0.7, grav: -1, lifeTime: 0.6 });
      ring(c, k.color, { from: 0.3, to: k.reducedMotion ? 0.7 : k.cinematic ? 2.4 : 1, lifeTime: 0.4, flat: false, opacity: k.reducedMotion ? 0.3 : 0.7 });
      m.kill = null;
      return true;
    }
  }
  return false;
}

const look = new THREE.Vector3();
const forward = new THREE.Vector3();

// 鏡頭特寫：甲每格會重新擺鏡頭，這裡在那之後把鏡頭移到怪物側邊、對準怪物
export function updateKillCamera(dt) {
  if (!cam) return;
  cam.t += dt;
  if (cam.t >= CAM_TIME) {
    cam = null;
    return;
  }
  // 進場 0.2 秒、出場 0.45 秒，中間維持
  const t = cam.t;
  const k = Math.min(1, t / 0.2, (CAM_TIME - t) / 0.45);
  const e = k * k * (3 - 2 * k) * CAM_BLEND;
  const camera = game.camera;
  // 原本鏡頭看的點：鏡頭前方，距離抓到主角那麼遠
  camera.getWorldDirection(forward);
  const dist = camera.position.distanceTo(game.player.position);
  look.copy(camera.position).addScaledVector(forward, dist);
  camera.position.lerp(cam.shot, e);
  look.lerp(cam.aim, e);
  camera.lookAt(look);
}
