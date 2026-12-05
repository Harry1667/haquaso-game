// 乙：一般與魔王擊殺共用完整分鏡及展示時間。
// 兩種演出共用死亡、倒地與崩解進度，展示強度不影響勝利判定。
import * as THREE from 'three';
import { burst, ring, shake, hitstop, elementColor, skillFx, acquireCinematicPause } from './fx.js';
import { createFinisher, NORMAL_FINISHER_DURATION, BOSS_FINISHER_DURATION } from './finisher.js';

const FREEZE = 0.09; // 一般擊殺只短暫停頓，避免打斷連續操作
const FREEZE_LAST = 0.7; // 最後一隻的定格秒數
const SLOWMO_SPEED = 0.35; // 死亡動作慢動作的速度
const SLOWMO_TIME = 1.0; // 慢動作持續多久（遊戲秒數）
const LYING_TIME = 0.45; // 倒地後躺多久才開始發光
const DISSOLVE_TIME = 1.1; // 化成光點花多久
const DUST_COLOR = 0xcbb08a;

let game;
let root;
let bossFinisher = null;
let bossTarget = null;
let bossWeapon = null;
let bossAudioStarted = false;
let normalFinisher = null;
let normalTarget = null;
let normalRelease = null;
let normalFrame = null;
const localFinishers = [];
const overlays = new Map();
let subscriptions = [];
let terminated = false;

function clearNormalPresentation() {
  const active = normalFinisher;
  if (normalFrame != null) cancelAnimationFrame(normalFrame);
  normalFrame = null;
  normalFinisher?.dispose(); normalFinisher = null;
  const caption = normalTarget?.kill?.caption;
  if (caption) { caption.remove(); overlays.delete(caption); normalTarget.kill.caption = null; }
  normalTarget = null;
  const release = normalRelease; normalRelease = null;
  release?.();
  if (active) game.events?.emit('combat:finisher:end', {});
}

function updateCaption(k, time) {
  if (!k?.caption) return;
  const fade = Math.max(0, Math.min(1, (time - 1.5) / 0.22));
  k.caption.style.opacity = String(fade);
  k.caption.style.transform = `translateY(${k.reducedMotion ? 0 : (1 - fade) * 8}px)`;
}

function startNormalClock() {
  const active = normalFinisher;
  let last = performance.now();
  const started = last;
  function frame(now) {
    normalFrame = null;
    if (normalFinisher !== active) return;
    if (document.hidden || terminated || now - started > (NORMAL_FINISHER_DURATION + 1.2) * 1000) { clearNormalPresentation(); return; }
    const dt = Math.max(0, (now - last) / 1000); last = now;
    const done = active.update(dt);
    updateCaption(normalTarget?.kill, active.time);
    if (done) { clearNormalPresentation(); return; }
    normalFrame = requestAnimationFrame(frame);
  }
  normalFrame = requestAnimationFrame(frame);
}

function clearPresentation() {
  clearNormalPresentation();
  if (bossAudioStarted) game.events?.emit('combat:finisher:end', { boss: true });
  bossAudioStarted = false; bossWeapon = null;
  bossFinisher?.dispose(); bossFinisher = null; bossTarget = null;
  for (const entry of localFinishers) entry.fx?.dispose();
  localFinishers.length = 0;
  for (const [element, timer] of overlays) { clearTimeout(timer); element.remove(); }
  overlays.clear();
}

export function initKillcam(g, rootEl) {
  clearPresentation();
  for (const unsubscribe of subscriptions) unsubscribe();
  subscriptions = [];
  game = g;
  root = rootEl;
  terminated = false;
  for (const event of ['game:won', 'game:lost', 'player:died']) {
    const off = game.events?.on(event, () => { terminated = true; clearPresentation(); });
    if (typeof off === 'function') subscriptions.push(off);
  }
  const off = game.events?.on('forge:open', clearPresentation);
  if (typeof off === 'function') subscriptions.push(off);
  if (document.addEventListener) {
    const onVisibility = () => { if (document.hidden) clearPresentation(); };
    document.addEventListener('visibilitychange', onVisibility);
    subscriptions.push(() => document.removeEventListener('visibilitychange', onVisibility));
  }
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
  const timer = setTimeout(() => { el.remove(); overlays.delete(el); }, seconds * 1000);
  overlays.set(el, timer);
  return el;
}

const hex = (c) => `#${c.getHexString()}`;

// 擊殺的瞬間呼叫。isLast 由戰鬥模組傳入，目前只有魔王是最終擊殺。
export function playKill(m, weapon, isLast) {
  if (m.kill || terminated) return;
  const reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cinematic = Boolean(isLast);
  // 魔王優先；同格多殺沿第一場普通分鏡，不排一串打斷操作的電影。
  if (cinematic) clearNormalPresentation();
  const releaseLease = !cinematic && !reducedMotion && !bossFinisher && !normalFinisher
    && typeof requestAnimationFrame === 'function' ? acquireCinematicPause() : null;
  const freeze = cinematic ? FREEZE_LAST : FREEZE;
  const color = elementColor(weapon?.element);
  const center = centerOf(m);
  const s = toScreen(center);

  // ---------- 1. 定格 ----------
  if (!releaseLease && !normalFinisher) hitstop(freeze);
  if (!reducedMotion) shake(cinematic ? 0.7 : 0.18);
  // 一般擊殺只保留短促火花與局部光圈；完整粒子爆發留給魔王。
  burst(center, color, { count: reducedMotion ? 8 : cinematic ? 70 : 18, speed: reducedMotion ? 1.5 : cinematic ? 10 : 4, up: 1 });
  if (!reducedMotion) burst(center, 0xffffff, { count: cinematic ? 30 : 6, speed: cinematic ? 7 : 3, up: 1 });
  ring(center, color, { from: 0.2, to: reducedMotion ? 0.8 : cinematic ? 3.5 : 1.2, lifeTime: 0.35, flat: false, opacity: reducedMotion ? 0.35 : 0.75 });
  if (cinematic) skillFx(m.position, weapon?.element || '光', { kind: 'finish', scale: 1.2 });

  const total = freeze + (cinematic ? BOSS_FINISHER_DURATION : 0.6);
  const vars = (el) => {
    el.style.setProperty('--x', `${s.x}px`);
    el.style.setProperty('--y', `${s.y}px`);
    el.style.setProperty('--c', hex(color));
    el.style.setProperty('--freeze', `${freeze}s`);
    el.style.setProperty('--total', `${total}s`);
  };
  let caption = null;
  if (cinematic || releaseLease) {
    caption = document.createElement('div');
    caption.className = 'c-finisher-caption';
    caption.style.cssText = 'position:absolute;left:8%;right:8%;bottom:11vh;pointer-events:none;text-align:center;opacity:0;z-index:18;color:#f5f7ff;text-shadow:0 2px 8px #03050b;font-weight:800;font-size:clamp(18px,3vw,30px);';
    caption.style.opacity = '0';
    caption.innerHTML = '<div class="c-finisher-title"></div><div class="c-finisher-subtitle"></div>';
    caption.querySelector('.c-finisher-title').textContent = cinematic ? '全部擊破！' : '擊破！';
    const subtitle = caption.querySelector('.c-finisher-subtitle');
    subtitle.style.cssText = 'font-size:clamp(11px,1.5vw,15px);font-weight:500;margin-top:5px;opacity:.8;';
    const by = weapon && weapon.name && weapon.id !== 'fist' ? `以「${weapon.name}」終結 ` : '';
    subtitle.textContent = `${by}${m.name}`;
    root.appendChild(caption);
    overlays.set(caption, null);
  } else if (!normalFinisher && !bossFinisher) {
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
    caption,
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
  // 同時只持有一個完整舞台；次要死者仍保留世界中的爆發與既有死亡流程。
  if (cinematic) { bossFinisher?.dispose(); bossFinisher = null; bossTarget = null; }
  if (!cinematic && normalFinisher) {
    const count = normalFinisher.stage.userData.kills = (normalFinisher.stage.userData.kills || 1) + 1;
    const title = normalTarget?.kill?.caption?.querySelector('.c-finisher-title');
    if (title) title.textContent = `連續擊破 ×${count}`;
    return;
  }
  if (!cinematic && bossFinisher) return;
  const fx = createFinisher({ game, root, monster: m, weapon, color, boss: cinematic,
    full: cinematic || Boolean(releaseLease), reducedMotion });
  if (cinematic) {
    bossFinisher = fx; bossTarget = m;
    bossWeapon = weapon; bossAudioStarted = false;
  } else if (releaseLease && fx) {
    normalFinisher = fx; normalTarget = m; normalRelease = releaseLease;
    fx.stage.userData.kills = 1;
    game.events.emit('combat:finisher:start', { monster: m, weapon, duration: NORMAL_FINISHER_DURATION });
    startNormalClock();
  } else if (fx) {
    if (localFinishers.length >= 4) localFinishers.shift().fx.dispose();
    localFinishers.push({ m, fx });
  }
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
  // 收尾字幕沿死亡的遊戲時計淡入；停頓或鍛造暫停不會提早蓋住近景。
  if (m !== normalTarget) updateCaption(k, bossTarget === m && bossFinisher
    ? bossFinisher.time * NORMAL_FINISHER_DURATION / bossFinisher.duration : k.t);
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
      skillFx(m.position, '光', { kind: 'burst', scale: 1.4 });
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
    // 原模型可能和舞台快照共用幾何；完整Boss演出結束前不回報gone，也不重複噴消散粒子。
    if (p >= 1 && bossTarget === m && bossFinisher && !bossFinisher.disposed) return false;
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
      if (k.caption) { k.caption.remove(); overlays.delete(k.caption); }
      m.kill = null;
      if (bossTarget === m) { bossFinisher?.dispose(); bossFinisher = null; bossTarget = null; }
      for (let i = localFinishers.length - 1; i >= 0; i -= 1) {
        if (localFinishers[i].m === m) { localFinishers[i].fx.dispose(); localFinishers.splice(i, 1); }
      }
      return true;
    }
  }
  return false;
}

// world 每格先擺一般鏡頭，再由演出疊加；全程只使用遊戲 dt，暫停時不偷偷追時間。
export function updateKillCamera(dt) {
  // combat當幀可能在投射物／狀態傷害中擊殺Boss並開啟hitstop，之後仍走到這裡。
  // 不能只看正值dt：真正解除凍結後才一起啟動聲段與推進舞台；普通演出另由RAF管理。
  if (!game.paused) {
    if (bossFinisher && !bossAudioStarted && !bossTarget?.kill?.reducedMotion && dt > 0) {
      bossAudioStarted = true;
      game.events.emit('combat:finisher:start', { boss: true, monster: bossTarget, weapon: bossWeapon, duration: bossFinisher.duration });
    }
    if (bossFinisher?.update(dt)) {
      if (bossAudioStarted) game.events.emit('combat:finisher:end', { boss: true });
      bossAudioStarted = false; bossWeapon = null; bossFinisher = null; bossTarget = null;
    }
  }
  for (let i = localFinishers.length - 1; i >= 0; i -= 1) {
    if (localFinishers[i].fx.update(dt)) localFinishers.splice(i, 1);
  }
}

export function isFinalPresentationActive() {
  return Boolean(bossFinisher && !bossFinisher.disposed);
}
