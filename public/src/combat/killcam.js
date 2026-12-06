// 乙：擊殺特效。擊殺的瞬間：
//   1. 定格：畫面閃白、轉黑白高對比、從怪物噴出速度線、兩道斬擊線劃過、上下黑邊、「擊破！」大字砸下來
//   2. 慢動作特寫：定格結束後鏡頭推近怪物，死亡動作慢慢播
//   3. 倒地：碰到地面時塵土飛起、地面衝擊波、鏡頭震一下
//   4. 化成光點：身體越來越亮，變成光點往上飄，最後「啵」一聲消失
// 最後一隻怪會停更久，字變成「全部擊破！」。
import * as THREE from 'three';
import { burst, ring, shake, hitstop, elementColor } from './fx.js';

const FREEZE = 0.2; // 定格秒數（原本 0.38，擊殺後停太久會覺得特效拖）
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

// 擊殺的瞬間呼叫。weapon：最後一擊的武器；isLast：是不是最後一隻
export function playKill(m, weapon, isLast) {
  const freeze = isLast ? FREEZE_LAST : FREEZE;
  const color = elementColor(weapon?.element);
  const center = centerOf(m);
  const s = toScreen(center);

  // ---------- 1. 定格 ----------
  hitstop(freeze);
  shake(0.7);
  // 定格的時候粒子也會停在半空中，看起來像時間凍結
  burst(center, color, { count: 70, speed: 10, up: 1 });
  burst(center, 0xffffff, { count: 30, speed: 7, up: 1 });
  ring(center, color, { from: 0.2, to: 3.5, lifeTime: 0.5, flat: false });

  const total = freeze + CAM_TIME; // 黑邊和大字要撐到慢動作結束
  const vars = (el) => {
    el.style.setProperty('--x', `${s.x}px`);
    el.style.setProperty('--y', `${s.y}px`);
    el.style.setProperty('--c', hex(color));
    el.style.setProperty('--freeze', `${freeze}s`);
    el.style.setProperty('--total', `${total}s`);
  };
  overlay('c-kill-freeze', freeze + 0.4, vars); // 黑白高對比
  overlay('c-kill-flash', 0.4, vars); // 第一瞬間的負片＋閃白
  overlay('c-kill-lines', freeze + 0.4, vars); // 速度線
  // 兩道交叉的斬擊線，角度帶一點隨機
  const a = -20 - Math.random() * 15;
  overlay('c-kill-slash', freeze + 0.5, (el) => {
    vars(el);
    el.style.setProperty('--a', `${a}deg`);
  });
  overlay('c-kill-slash c-kill-slash2', freeze + 0.5, (el) => {
    vars(el);
    el.style.setProperty('--a', `${a + 70 + Math.random() * 20}deg`);
  });
  overlay('c-kill-bars', total + 0.5, vars); // 電影黑邊
  overlay(`c-kill-text${isLast ? ' c-kill-last' : ''}`, total + 0.3, (el) => {
    vars(el);
    el.innerHTML = '<div class="c-kill-big"></div><div class="c-kill-sub"></div>';
    el.querySelector('.c-kill-big').textContent = isLast ? '全部擊破！' : '擊破！';
    const by = weapon && weapon.name && weapon.id !== 'fist' ? `以「${weapon.name}」終結 ` : '';
    el.querySelector('.c-kill-sub').textContent = `${by}${m.name}`;
  });

  // ---------- 2. 慢動作，交給 updateKill 處理 ----------
  m.kill = {
    t: 0,
    color,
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
  // 一般的怪不動鏡頭：每殺一隻視角就被拉到側邊再彈回來，玩家會暈，也會打斷操作
  cam = isLast ? { m, t: 0, shot, aim } : null;
}

const dissolveWhite = new THREE.Color(0xffffff);
const dissolveSpot = new THREE.Vector3();
const DISSOLVE_PARTICLES = { count: 4, speed: 0.6, up: 1.2, grav: -2.5, lifeTime: 1.2 };
const DISSOLVE_SPARK = { count: 1, speed: 0.3, up: 1.5, grav: -2, lifeTime: 1 };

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
    burst(ground, DUST_COLOR, { count: 45, speed: 5, up: 0.6, grav: 4, lifeTime: 0.9 });
    burst(ground, 0xffffff, { count: 15, speed: 3, up: 0.3, grav: 2, lifeTime: 0.5 });
    ring(new THREE.Vector3(m.position.x, m.position.y + 0.06, m.position.z), 0xffffff, { from: 0.4, to: 4, lifeTime: 0.5 });
    ring(new THREE.Vector3(m.position.x, m.position.y + 0.08, m.position.z), k.color, { from: 0.2, to: 2.6, lifeTime: 0.6 });
    shake(0.45);
    hitstop(0.05);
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
        mat.emissiveIntensity = p * 3;
      }
      mat.opacity = mat.userData.startOpacity * (1 - p * p);
    }
    // 從身體各處冒出光點往上飄（重力是負的）
    k.lastEmit += dt;
    if (k.lastEmit > 0.03) {
      k.lastEmit = 0;
      const spot = dissolveSpot.set(
        m.position.x + (Math.random() - 0.5) * m.size * 0.8,
        m.position.y + Math.random() * m.size * 0.5,
        m.position.z + (Math.random() - 0.5) * m.size * 0.8,
      );
      burst(spot, k.color, DISSOLVE_PARTICLES);
      burst(spot, 0xffffff, DISSOLVE_SPARK);
    }
    if (p >= 1) {
      const c = new THREE.Vector3(m.position.x, m.position.y + 0.5, m.position.z);
      burst(c, k.color, { count: 40, speed: 4, up: 3, grav: -1, lifeTime: 1 });
      ring(c, k.color, { from: 0.3, to: 2.4, lifeTime: 0.4, flat: false });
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

// 處決分鏡（finisher）已拿掉，回到上面這套擊殺特效。
// combat/index.js 用這個判斷「魔王的演出播完沒」；現在沒有獨立的分鏡，屍體化成光點就算播完。
export function isFinalPresentationActive() {
  return false;
}
