// 乙：戰鬥與怪物。怪物模型、動作、命中判定、特效、輸贏流程。
// 對外的介面（game.monsters、事件）要維持不變，定義在 docs/CONTRACT.md。
import * as THREE from 'three';
import { calcDamage, MELEE_STYLES, STYLE_LABEL } from '../core/rules.js';
import { MODEL_DEFS, preloadModels, createMonsterModel } from './models.js';

// 三隻怪，弱點各不相同。模型設定在 models.js。
// windup：攻擊前搖秒數（播攻擊動作後多久才判定打到），玩家可以趁這段時間走開
const MONSTER_DEFS = [
  {
    type: 'skeleton', name: '骷髏兵', hp: 30, weak: 'smash', resist: 'slash', hover: 0, pos: [7, -5],
    hint: '骨頭怕被敲碎，刀劍砍不太動',
    speed: 2.0, attackRange: 1.6, windup: 0.45, damage: 8, cooldown: 1.3, impactAt: 0.45,
  },
  {
    type: 'flyer', name: '吵死人飛蟲', hp: 36, weak: 'shoot', resist: 'smash', hover: 2.0, pos: [-8, -7],
    hint: '飛得很高，敲不太到，要用射的',
    speed: 2.4, attackRange: 1.7, windup: 0.5, damage: 7, cooldown: 1.6, impactAt: 0.5,
  },
  {
    type: 'ghost', name: '期末考幽靈', hp: 42, weak: 'magic', resist: 'shoot', hover: 0.4, pos: [0, -14],
    hint: '沒有實體，射什麼都會穿過去，要用魔法',
    speed: 1.5, attackRange: 1.9, windup: 0.55, damage: 10, cooldown: 1.8, impactAt: 0.45,
  },
];

const MELEE_RANGE = 2.6; // 近戰打得到的距離
const MELEE_HALF_ANGLE = (70 * Math.PI) / 180; // 近戰的左右範圍
const RANGED_RANGE = 14;
const RANGED_HALF_ANGLE = (25 * Math.PI) / 180;
const CHASE_RANGE = 9; // 主角進到這個距離內，怪物開始追
const MONSTER_HIT_HALF_ANGLE = (75 * Math.PI) / 180; // 怪物攻擊判定的左右範圍
const HURT_TIME = 0.45; // 被打中後硬直多久
const FLASH_TIME = 0.14; // 被打中閃色多久
const CORPSE_TIME = 1.2; // 死亡動作播完後，屍體停留多久才沉下去消失
const TURN_SPEED = 8; // 轉身速度（弧度/秒）

let game;
let root;
let ended = false;
const tmp = new THREE.Vector3();

export async function init(g) {
  game = g;
  root = document.getElementById('hud-combat');
  await preloadModels([...new Set(MONSTER_DEFS.map((d) => d.type))]);
  game.monsters = await Promise.all(MONSTER_DEFS.map(createMonster));
  game.events.on('player:attack', onPlayerAttack);
  game.events.on('player:died', () => setTimeout(() => endGame(false), 1800));
}

export function update(dt) {
  for (const m of game.monsters) {
    if (m.gone) continue;
    m.model.mixer.update(dt);
    updateFlash(m, dt);
    if (m.alive) updateMonster(m, dt);
    else updateCorpse(m, dt);
    updateLabel(m);
  }
}

// ---------- 怪物 ----------
async function createMonster(def, i) {
  const object3D = new THREE.Group();
  const model = await createMonsterModel(def.type);
  // 飛行怪的模型往上抬，object3D 本身留在地面（monster.position 是地面上的投影點）
  const body = new THREE.Group();
  body.position.y = def.hover;
  body.add(model.root);
  object3D.add(body);
  object3D.position.set(def.pos[0], 0, def.pos[1]);
  object3D.rotation.y = Math.random() * Math.PI * 2;
  game.scene.add(object3D);

  const label = document.createElement('div');
  label.className = 'c-label';
  label.innerHTML = `<div class="c-name"></div><div class="c-bar"><div class="c-fill"></div></div><div class="c-hint"></div>`;
  label.querySelector('.c-name').textContent = def.name;
  label.querySelector('.c-hint').textContent = `怕${STYLE_LABEL[def.weak]}｜擋${STYLE_LABEL[def.resist]}`;
  root.appendChild(label);

  const size = MODEL_DEFS[def.type].targetHeight;
  return {
    // ----- 對外介面（docs/CONTRACT.md）-----
    id: `m${i}`,
    type: def.type,
    name: def.name,
    object3D,
    position: object3D.position, // 腳底的位置（飛行怪也是地面上的投影點）
    radius: 0.8,
    height: size + def.hover, // 頭頂大約多高（名牌、鎖定鏡頭用）
    hp: def.hp,
    maxHp: def.hp,
    weak: def.weak,
    resist: def.resist,
    alive: true,
    // ----- 乙內部使用 -----
    def,
    hint: def.hint,
    size,
    home: object3D.position.clone(), // 原本的位置，追丟了會走回來
    state: 'idle', // idle | chase | windup | recover | hurt
    timer: 0,
    cooldown: 0,
    flash: null, // { t, color }
    deadTime: 0,
    gone: false, // 屍體已經消失
    label,
    model, // { root, mixer, play, materials }
    body, // 模型的外層，用來做飛行怪的上下浮動
    hover: def.hover,
    bobPhase: Math.random() * Math.PI * 2,
  };
}

function setState(m, state, timer = 0) {
  m.state = state;
  m.timer = timer;
}

// 慢慢轉向某個方向
function turnToward(m, dx, dz, dt) {
  const want = Math.atan2(dx, dz);
  let diff = want - m.object3D.rotation.y;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  const step = TURN_SPEED * dt;
  m.object3D.rotation.y += Math.abs(diff) <= step ? diff : Math.sign(diff) * step;
}

// 怪物面向的方向和某個方向差幾度（弧度）
function angleTo(m, dx, dz) {
  const yaw = m.object3D.rotation.y;
  const d = Math.hypot(dx, dz) || 1;
  const dot = (Math.sin(yaw) * dx + Math.cos(yaw) * dz) / d;
  return Math.acos(Math.min(1, Math.max(-1, dot)));
}

function updateMonster(m, dt) {
  const p = game.player;
  m.cooldown = Math.max(0, m.cooldown - dt);
  m.timer -= dt;
  // 飛行怪上下浮動
  if (m.hover > 0) m.body.position.y = m.hover + Math.sin(game.time * 2.2 + m.bobPhase) * 0.15;

  const dx = p.position.x - m.position.x;
  const dz = p.position.z - m.position.z;
  const dist = Math.hypot(dx, dz);

  switch (m.state) {
    case 'hurt':
      if (m.timer <= 0) setState(m, 'chase');
      return;
    case 'windup':
      // 前搖：動作已經在播，時間到才判定。主角這時已經走開就打不到。
      if (m.timer <= 0) {
        const reach = m.def.attackRange + p.radius;
        if (p.alive && dist <= reach && angleTo(m, dx, dz) <= MONSTER_HIT_HALF_ANGLE) {
          p.takeDamage(m.def.damage);
        }
        setState(m, 'recover', m.recoverTime);
      }
      return;
    case 'recover':
      if (m.timer <= 0) {
        m.cooldown = m.def.cooldown;
        setState(m, 'chase');
      }
      return;
    default:
      break;
  }

  if (!p.alive) {
    m.model.play('idle');
    return;
  }

  let moving = false;
  if (dist < CHASE_RANGE) {
    if (dist <= m.def.attackRange && m.cooldown === 0) {
      startAttack(m, dx, dz);
      return;
    }
    turnToward(m, dx, dz, dt);
    if (dist > m.def.attackRange * 0.85) {
      m.position.x += (dx / dist) * m.def.speed * dt;
      m.position.z += (dz / dist) * m.def.speed * dt;
      moving = true;
    }
  }
  m.model.play(moving ? 'move' : 'idle');
}

// 開始攻擊：先播動作，前搖結束才判定
function startAttack(m, dx, dz) {
  m.object3D.rotation.y = Math.atan2(dx, dz);
  const full = m.model.duration('attack') || 1;
  // 讓動作「打下去」的那一格剛好落在前搖結束的時候
  const timeScale = (full * m.def.impactAt) / m.def.windup;
  const length = m.model.play('attack', { restart: true, timeScale });
  m.recoverTime = Math.max(0.25, length - m.def.windup);
  setState(m, 'windup', m.def.windup);
}

// 被打中的反應。multiplier < 1（被抵抗）時不會硬直，攻擊也不會被打斷。
function reactToHit(m, multiplier) {
  if (multiplier < 1) {
    m.flash = { t: FLASH_TIME, color: new THREE.Color(0x8892a6) };
    return;
  }
  m.flash = { t: FLASH_TIME, color: new THREE.Color(multiplier > 1 ? 0xffd23f : 0xffffff) };
  // 攻擊中只有打中弱點才會被打斷，普通命中硬吃
  if ((m.state === 'windup' || m.state === 'recover') && multiplier <= 1) return;
  if (m.state === 'windup' || m.state === 'recover') m.cooldown = m.def.cooldown;
  m.model.play('hit', { restart: true });
  setState(m, 'hurt', HURT_TIME);
}

// 閃色：把每個材質的自發光暫時換成指定顏色，時間到就還原
function updateFlash(m, dt) {
  if (!m.flash) return;
  m.flash.t -= dt;
  const on = m.flash.t > 0;
  const k = on ? m.flash.t / FLASH_TIME : 0;
  for (const mat of m.model.materials) {
    if (!mat.emissive) continue;
    const base = mat.userData.baseEmissive;
    if (on) {
      mat.emissive.copy(m.flash.color);
      mat.emissiveIntensity = 0.4 + 1.2 * k;
    } else if (base) {
      mat.emissive.copy(base.color);
      mat.emissiveIntensity = base.intensity;
    }
  }
  if (!on) m.flash = null;
}

function killMonster(m) {
  m.alive = false; // 血量歸零立刻設成 false
  m.state = 'dead';
  m.deadTime = 0;
  m.dieLength = m.model.play('die', { restart: true });
  m.label.remove();
  game.events.emit('monster:died', { monster: m });
  if (game.monsters.every((x) => !x.alive)) setTimeout(() => endGame(true), 1500);
}

// 屍體：死亡動作播完，停一下，再沉到地下消失
function updateCorpse(m, dt) {
  m.deadTime += dt;
  const sinkStart = m.dieLength + CORPSE_TIME;
  if (m.deadTime > sinkStart) {
    m.body.position.y -= dt * 1.2;
    if (m.deadTime > sinkStart + 1.5) {
      m.object3D.visible = false;
      m.gone = true;
    }
  } else if (m.hover > 0 && m.body.position.y > 0) {
    // 飛行怪死掉會掉到地上
    m.body.position.y = Math.max(0, m.body.position.y - dt * 4);
  }
}

// ---------- 主角攻擊 ----------
function onPlayerAttack({ weapon, origin, facing }) {
  const melee = MELEE_STYLES.includes(weapon.attackStyle);
  const range = melee ? MELEE_RANGE : RANGED_RANGE;
  const halfAngle = melee ? MELEE_HALF_ANGLE : RANGED_HALF_ANGLE;
  const inReach = [];
  for (const m of game.monsters) {
    if (!m.alive) continue;
    const dx = m.position.x - origin.x;
    const dz = m.position.z - origin.z;
    const dist = Math.hypot(dx, dz);
    if (dist > range + m.radius) continue;
    // 夾角：怪物的方向和主角面向的方向差多少
    const angle = dist < 0.001 ? 0 : Math.acos(Math.min(1, Math.max(-1, (dx * facing.x + dz * facing.z) / dist)));
    if (angle > halfAngle) continue;
    inReach.push({ m, dist });
  }
  if (!inReach.length) return;
  // 近戰打到範圍內的每一隻；遠程只打最近的一隻
  inReach.sort((a, b) => a.dist - b.dist);
  const targets = melee ? inReach : inReach.slice(0, 1);
  for (const { m } of targets) hitMonster(m, weapon);
}

function hitMonster(m, weapon) {
  if (!m.alive) return;
  const { damage, multiplier } = calcDamage(weapon, m);
  m.hp = Math.max(0, m.hp - damage);
  showDamage(m, damage, multiplier);
  game.events.emit('monster:hit', { monster: m, damage, multiplier, weapon });
  if (m.hp <= 0) killMonster(m);
  else reactToHit(m, multiplier);
}

// ---------- 畫面上的資訊 ----------
function toScreen(m) {
  tmp.set(m.position.x, m.height + 0.6, m.position.z).project(game.camera);
  return { x: (tmp.x * 0.5 + 0.5) * innerWidth, y: (-tmp.y * 0.5 + 0.5) * innerHeight, visible: tmp.z < 1 };
}

function updateLabel(m) {
  if (!m.alive) return;
  const s = toScreen(m);
  m.label.style.display = s.visible ? '' : 'none';
  m.label.style.transform = `translate(-50%, -100%) translate(${s.x}px, ${s.y}px)`;
  m.label.querySelector('.c-fill').style.width = `${(m.hp / m.maxHp) * 100}%`;
}

function showDamage(m, damage, multiplier) {
  const s = toScreen(m);
  const el = document.createElement('div');
  el.className = `c-dmg ${multiplier > 1 ? 'c-weak' : multiplier < 1 ? 'c-resist' : ''}`;
  el.textContent = multiplier > 1 ? `弱點！-${damage}` : multiplier < 1 ? `被擋住 -${damage}` : `-${damage}`;
  el.style.left = `${s.x}px`;
  el.style.top = `${s.y}px`;
  root.appendChild(el);
  setTimeout(() => el.remove(), 900);
}

function endGame(won) {
  if (ended) return;
  ended = true;
  game.events.emit(won ? 'game:won' : 'game:lost', {});
  const el = document.createElement('div');
  el.className = 'c-end';
  el.innerHTML = `<h1></h1><button type="button">再玩一次</button>`;
  el.querySelector('h1').textContent = won ? '全部打倒了！' : '你倒下了…';
  el.querySelector('button').addEventListener('click', () => location.reload());
  root.appendChild(el);
}
