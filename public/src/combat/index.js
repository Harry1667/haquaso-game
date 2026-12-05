// 乙：戰鬥與怪物。這個檔案是「起始版本」：用色塊代替怪物模型，讓全隊第一天就能跑。
// 乙的工作是把這裡換成真的怪物模型、動作、追擊和攻擊、特效和輸贏流程。
// 對外的介面（game.monsters、事件）要維持不變，定義在 docs/CONTRACT.md。
import * as THREE from 'three';
import { calcDamage, MELEE_STYLES, STYLE_LABEL } from '../core/rules.js';
import { MODEL_DEFS, preloadModels, createMonsterModel } from './models.js';

// 三隻怪，弱點各不相同。模型檔在 public/assets/models/monsters/。
const MONSTER_DEFS = [
  { type: 'skeleton', name: '骷髏兵', hp: 30, weak: 'smash', resist: 'slash', hover: 0, pos: [7, -5], hint: '骨頭怕被敲碎，刀劍砍不太動' },
  { type: 'flyer', name: '吵死人飛蟲', hp: 36, weak: 'shoot', resist: 'smash', hover: 2.0, pos: [-8, -7], hint: '飛得很高，敲不太到，要用射的' },
  { type: 'ghost', name: '期末考幽靈', hp: 42, weak: 'magic', resist: 'shoot', hover: 0.4, pos: [0, -14], hint: '沒有實體，射什麼都會穿過去，要用魔法' },
];

const MELEE_RANGE = 2.6; // 近戰打得到的距離
const MELEE_HALF_ANGLE = (70 * Math.PI) / 180; // 近戰的左右範圍
const RANGED_RANGE = 14;
const RANGED_HALF_ANGLE = (25 * Math.PI) / 180;
const CHASE_RANGE = 9; // 主角進到這個距離內，怪物開始追
const TOUCH_RANGE = 1.7; // 怪物打得到主角的距離
const MONSTER_SPEED = 1.6;
const MONSTER_DAMAGE = 6;
const MONSTER_COOLDOWN = 1.2;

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
  game.events.on('player:died', () => endGame(false));
}

export function update(dt) {
  for (const m of game.monsters) {
    m.model.mixer.update(dt);
    if (m.alive) updateMonster(m, dt);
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

  return {
    id: `m${i}`,
    type: def.type,
    name: def.name,
    hint: def.hint,
    object3D,
    position: object3D.position, // 腳底的位置（飛行怪也是地面上的投影點）
    radius: 0.8,
    height: MODEL_DEFS[def.type].targetHeight + def.hover, // 頭頂大約多高（名牌、鎖定鏡頭用）
    hp: def.hp,
    maxHp: def.hp,
    weak: def.weak,
    resist: def.resist,
    alive: true,
    cooldown: 0,
    label,
    model, // { root, mixer, play, materials }
    body, // 模型的外層，用來做飛行怪的上下浮動
    hover: def.hover,
    bobPhase: Math.random() * Math.PI * 2,
  };
}

function updateMonster(m, dt) {
  const p = game.player;
  if (!p.alive) {
    m.model.play('idle');
    return;
  }
  const dx = p.position.x - m.position.x;
  const dz = p.position.z - m.position.z;
  const dist = Math.hypot(dx, dz);
  m.cooldown = Math.max(0, m.cooldown - dt);
  // 飛行怪上下浮動
  if (m.hover > 0) m.body.position.y = m.hover + Math.sin(game.time * 2.2 + m.bobPhase) * 0.15;
  let moving = false;
  if (dist < CHASE_RANGE && dist > TOUCH_RANGE) {
    m.position.x += (dx / dist) * MONSTER_SPEED * dt;
    m.position.z += (dz / dist) * MONSTER_SPEED * dt;
    m.object3D.rotation.y = Math.atan2(dx, dz);
    moving = true;
  } else if (dist <= TOUCH_RANGE && m.cooldown === 0) {
    m.cooldown = MONSTER_COOLDOWN;
    m.object3D.rotation.y = Math.atan2(dx, dz);
    p.takeDamage(MONSTER_DAMAGE);
  }
  m.model.play(moving ? 'move' : 'idle');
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
  const { damage, multiplier } = calcDamage(weapon, m);
  m.hp = Math.max(0, m.hp - damage);
  showDamage(m, damage, multiplier);
  game.events.emit('monster:hit', { monster: m, damage, multiplier, weapon });
  if (m.hp <= 0) {
    m.alive = false;
    m.object3D.visible = false;
    m.label.remove();
    game.events.emit('monster:died', { monster: m });
    if (game.monsters.every((x) => !x.alive)) endGame(true);
  }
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
