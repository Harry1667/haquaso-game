// 乙：戰鬥與怪物。怪物模型、動作、命中判定、特效、輸贏流程。
// 對外的介面（game.monsters、事件）要維持不變，定義在 docs/CONTRACT.md。
import * as THREE from 'three';
import { calcDamage, MELEE_STYLES } from '../core/rules.js';
import { MODEL_DEFS, preloadModels, createMonsterModel } from './models.js';
import { initFx, updateFx, burst, ring, shake, hitstop, elementColor } from './fx.js';
import { initProjectiles, updateProjectiles, fire } from './projectiles.js';
import { initHud, createLabel, updateLabel as drawLabel, showTip, showEndScreen, styleText } from './hud.js';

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
const AGGRO_RANGE = 8; // 主角進到這個距離內，怪物開始追（出生點要在甲留的空地上，見 world/arena.js）
const DEAGGRO_RANGE = 14; // 主角跑到這麼遠，怪物就放棄
const LEASH_RANGE = 15; // 怪物離原位這麼遠，就放棄追、走回去
const FLYER_HIGH_EXTRA = 0.4; // 飛蟲準備俯衝時再往上飛一點
const FLYER_LOW = 0.35; // 飛蟲俯衝到底的高度
const FLYER_MELEE_MAX_Y = 1.3; // 飛蟲低於這個高度，近戰才打得到
const FLYER_ORBIT = 3.2; // 飛蟲平常在主角附近盤旋的距離
const FLYER_DIVE_RANGE = 6; // 主角在這個距離內，飛蟲才會俯衝
const SWOOP_TIME = 0.5; // 俯衝花多久
const GROUNDED_TIME = 1.7; // 俯衝後停在低處多久（這段時間近戰打得到）
const MONSTER_HIT_HALF_ANGLE = (75 * Math.PI) / 180; // 怪物攻擊判定的左右範圍
const HURT_TIME = 0.45; // 被打中後硬直多久
const FLASH_TIME = 0.14; // 被打中閃色多久
const CORPSE_TIME = 1.2; // 死亡動作播完後，屍體停留多久才沉下去消失
const TURN_SPEED = 8; // 轉身速度（弧度/秒）
const KNOCKBACK_WEAK = 7; // 打中弱點時把怪物打退的初速（公尺/秒）
const KNOCKBACK_NORMAL = 2.5;
const HITSTOP_WEAK = 0.07; // 打中弱點時畫面停頓幾秒
const RESIST_SPARK_COLOR = 0xcfd6e4; // 被擋住時彈開的火花顏色
const FOCUS_RANGE = 7; // 最近的怪在這個距離內，名牌多顯示一行「為什麼怕」
const RESIST_STREAK_TIP = 2; // 連續被擋幾下就提示換武器
const WIN_DELAY = 1.5; // 最後一隻倒下後，過多久顯示勝利畫面（秒）
const LOSE_DELAY = 1.8;

let game;
let root;
let outcome = ''; // '' | 'won' | 'lost'：勝負一決定就不再改
let endScreen = null;
const stats = { startAt: 0, broken: 0, weakHits: 0, resistStreak: 0 };
const tmp = new THREE.Vector3();

export async function init(g) {
  game = g;
  root = document.getElementById('hud-combat');
  initHud(root);
  initFx(game);
  initProjectiles(game, hitMonster);
  await preloadModels([...new Set(MONSTER_DEFS.map((d) => d.type))]);
  game.monsters = await Promise.all(MONSTER_DEFS.map(createMonster));
  game.events.on('player:attack', onPlayerAttack);
  game.events.on('player:died', () => decideOutcome('lost'));
  game.events.on('weapon:broken', () => {
    stats.broken += 1;
  });
  stats.startAt = performance.now();
  showTip('每隻怪都有弱點：看頭上名牌寫的<b>「怕什麼」</b>，用對的武器打！', 6);
}

export function update(dt) {
  for (const m of game.monsters) {
    if (m.gone) continue;
    m.model.mixer.update(dt);
    updateFlash(m, dt);
    updateKnockback(m, dt);
    if (m.alive) updateMonster(m, dt);
    else updateCorpse(m, dt);
  }
  separateMonsters();
  updateProjectiles(dt);
  updateLabels();
  updateFx(dt); // 放最後：鏡頭震動要加在甲設定好的鏡頭位置上
  // 結束畫面出現後，R 鍵重來（R 是保留給乙的按鍵）
  if (endScreen && game.input.pressed('KeyR')) restart();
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

  const size = MODEL_DEFS[def.type].targetHeight;
  const m = {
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
    state: 'idle', // idle | chase | return | windup | recover | hurt；飛蟲還有 swoop | grounded
    timer: 0,
    cooldown: 0,
    flash: null, // { t, color }
    deadTime: 0,
    gone: false, // 屍體已經消失
    label: null, // hud.js 的名牌
    model, // { root, mixer, play, materials }
    body, // 模型的外層，用來做飛行怪的上下浮動
    hover: def.hover,
    bobPhase: Math.random() * Math.PI * 2,
  };
  m.label = createLabel(m);
  return m;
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

  const dx = p.position.x - m.position.x;
  const dz = p.position.z - m.position.z;
  const dist = Math.hypot(dx, dz);
  const homeDist = Math.hypot(m.home.x - m.position.x, m.home.z - m.position.z);

  if (m.type === 'flyer') updateAltitude(m, dt);
  else if (m.hover > 0) m.body.position.y = m.hover + Math.sin(game.time * 1.8 + m.bobPhase) * 0.12; // 幽靈飄浮

  switch (m.state) {
    case 'hurt':
      if (m.timer <= 0) setState(m, 'chase');
      return;
    case 'windup':
      if (m.type === 'flyer') {
        // 飛蟲的前搖：在空中對準主角，時間到就俯衝
        turnToward(m, dx, dz, dt);
        if (m.timer <= 0) startSwoop(m);
        return;
      }
      // 前搖：動作已經在播，時間到才判定。主角這時已經走開就打不到。
      if (m.timer <= 0) {
        const reach = m.def.attackRange + p.radius;
        if (p.alive && dist <= reach && angleTo(m, dx, dz) <= MONSTER_HIT_HALF_ANGLE) {
          p.takeDamage(m.def.damage);
        }
        setState(m, 'recover', m.recoverTime);
      }
      return;
    case 'swoop':
      updateSwoop(m, dt);
      return;
    case 'grounded':
      // 俯衝完停在低處喘氣，這段時間近戰打得到
      m.model.play('idle');
      if (m.timer <= 0) {
        m.cooldown = m.def.cooldown;
        setState(m, 'chase');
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

  // 主角死了：怪物走回原位
  if (!p.alive && m.state === 'chase') setState(m, 'return');

  if (m.state === 'idle') {
    m.model.play('idle');
    if (p.alive && dist < AGGRO_RANGE) setState(m, 'chase');
    return;
  }

  if (m.state === 'return') {
    if (p.alive && dist < AGGRO_RANGE * 0.6 && homeDist < LEASH_RANGE * 0.5) {
      setState(m, 'chase');
      return;
    }
    const moved = moveToward(m, m.home.x, m.home.z, m.def.speed * 1.3, dt, 0.3);
    m.model.play(moved ? 'move' : 'idle');
    if (!moved) setState(m, 'idle');
    return;
  }

  // chase：追主角
  if (dist > DEAGGRO_RANGE || homeDist > LEASH_RANGE) {
    setState(m, 'return');
    return;
  }
  if (m.type === 'flyer') {
    chaseAsFlyer(m, dx, dz, dist, dt);
    return;
  }
  if (dist <= m.def.attackRange && m.cooldown === 0) {
    startAttack(m, dx, dz);
    return;
  }
  const moved = moveToward(m, p.position.x, p.position.z, m.def.speed, dt, m.def.attackRange * 0.8 + p.radius * 0.5);
  if (!moved) turnToward(m, dx, dz, dt);
  m.model.play(moved ? 'move' : 'idle');
}

// ---------- 移動 ----------
// 朝目標走一步，會繞開障礙物。走到 stopDist 以內就停，回傳這一格有沒有移動。
function moveToward(m, tx, tz, speed, dt, stopDist) {
  const dx = tx - m.position.x;
  const dz = tz - m.position.z;
  const d = Math.hypot(dx, dz);
  if (d <= stopDist) return false;
  let dirX = dx / d;
  let dirZ = dz / d;
  // 避開障礙物：前方有樹或石頭時，往旁邊繞（幽靈沒有實體，直接穿過去）
  if (m.type !== 'ghost') {
    let ax = 0;
    let az = 0;
    for (const o of game.world.obstacles) {
      const ox = m.position.x - o.x;
      const oz = m.position.z - o.z;
      const od = Math.hypot(ox, oz);
      const clear = o.r + m.radius + 1.0;
      if (od >= clear || od < 0.001) continue;
      const ahead = -(ox * dirX + oz * dirZ) / od; // > 0 表示障礙物在前面
      if (ahead < -0.2) continue;
      // 切線方向，選跟原本方向比較接近的那一邊
      let tX = -oz / od;
      let tZ = ox / od;
      if (tX * dirX + tZ * dirZ < 0) {
        tX = -tX;
        tZ = -tZ;
      }
      const w = ((clear - od) / clear) * 2.5;
      ax += (tX + (ox / od) * 0.5) * w;
      az += (tZ + (oz / od) * 0.5) * w;
    }
    dirX += ax;
    dirZ += az;
    const len = Math.hypot(dirX, dirZ) || 1;
    dirX /= len;
    dirZ /= len;
  }
  const step = Math.min(speed * dt, d - stopDist);
  m.position.x += dirX * step;
  m.position.z += dirZ * step;
  turnToward(m, dirX, dirZ, dt);
  keepInBounds(m);
  return true;
}

// 推出障礙物、限制在場地內
function keepInBounds(m) {
  if (m.type !== 'ghost') {
    for (const o of game.world.obstacles) {
      const ox = m.position.x - o.x;
      const oz = m.position.z - o.z;
      const od = Math.hypot(ox, oz);
      const min = o.r + m.radius;
      if (od < min && od > 0.0001) {
        m.position.x = o.x + (ox / od) * min;
        m.position.z = o.z + (oz / od) * min;
      }
    }
  }
  const limit = game.world.radius - m.radius;
  const r = Math.hypot(m.position.x, m.position.z);
  if (r > limit) {
    m.position.x *= limit / r;
    m.position.z *= limit / r;
  }
}

// 怪物之間不要疊在一起，也不要擠進主角身體裡
function separateMonsters() {
  const list = game.monsters.filter((m) => m.alive);
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const a = list[i];
      const b = list[j];
      const dx = b.position.x - a.position.x;
      const dz = b.position.z - a.position.z;
      const d = Math.hypot(dx, dz);
      const min = a.radius + b.radius;
      if (d >= min) continue;
      const nx = d > 0.0001 ? dx / d : 1;
      const nz = d > 0.0001 ? dz / d : 0;
      const push = (min - d) / 2;
      a.position.x -= nx * push;
      a.position.z -= nz * push;
      b.position.x += nx * push;
      b.position.z += nz * push;
    }
  }
  const p = game.player;
  for (const m of list) {
    // 飛在高處的飛蟲在主角頭上，不用推開
    if (m.type === 'flyer' && m.body.position.y > FLYER_MELEE_MAX_Y) continue;
    const dx = m.position.x - p.position.x;
    const dz = m.position.z - p.position.z;
    const d = Math.hypot(dx, dz);
    const min = m.radius + p.radius;
    if (d < min && d > 0.0001) {
      m.position.x = p.position.x + (dx / d) * min;
      m.position.z = p.position.z + (dz / d) * min;
    }
    keepInBounds(m);
  }
}

// ---------- 飛蟲 ----------
// 飛蟲的高度：俯衝以外的時候，慢慢飛向該有的高度，並且上下浮動
function updateAltitude(m, dt) {
  if (m.state === 'swoop') return;
  let target = m.hover + Math.sin(game.time * 2.2 + m.bobPhase) * 0.15;
  if (m.state === 'grounded') target = FLYER_LOW;
  else if (m.state === 'windup') target = m.hover + FLYER_HIGH_EXTRA;
  const y = m.body.position.y;
  const rate = m.state === 'grounded' ? 8 : 2.2;
  m.body.position.y = y + (target - y) * Math.min(1, rate * dt);
  m.height = m.body.position.y + m.size;
}

// 飛蟲平常在主角附近盤旋，冷卻好了就準備俯衝
function chaseAsFlyer(m, dx, dz, dist, dt) {
  const p = game.player;
  if (dist < FLYER_DIVE_RANGE && m.cooldown === 0) {
    // 前搖：先往上飛、播攻擊動作，再衝下來
    m.model.play('attack', { restart: true, timeScale: 0.6 });
    setState(m, 'windup', m.def.windup);
    return;
  }
  // 盤旋點：主角身邊 FLYER_ORBIT 公尺，隨時間慢慢繞圈
  const away = Math.atan2(-dx, -dz) + dt * 0.6;
  const tx = p.position.x + Math.sin(away) * FLYER_ORBIT;
  const tz = p.position.z + Math.cos(away) * FLYER_ORBIT;
  const moved = moveToward(m, tx, tz, m.def.speed, dt, 0.4);
  turnToward(m, dx, dz, dt); // 一直盯著主角
  m.model.play(moved ? 'move' : 'idle');
}

function startSwoop(m) {
  const p = game.player;
  const dx = p.position.x - m.position.x;
  const dz = p.position.z - m.position.z;
  const d = Math.hypot(dx, dz) || 1;
  // 衝向主角「現在」的位置，停在前面一點。主角之後走開就撲空。
  const stop = Math.max(0, d - 0.9);
  m.swoop = {
    fromX: m.position.x,
    fromZ: m.position.z,
    toX: m.position.x + (dx / d) * stop,
    toZ: m.position.z + (dz / d) * stop,
    fromY: m.body.position.y,
    t: 0,
  };
  m.object3D.rotation.y = Math.atan2(dx, dz);
  m.model.play('run');
  setState(m, 'swoop', SWOOP_TIME);
}

function updateSwoop(m, dt) {
  const s = m.swoop;
  s.t = Math.min(1, s.t + dt / SWOOP_TIME);
  const e = s.t * s.t * (3 - 2 * s.t); // 頭尾慢、中間快
  m.position.x = s.fromX + (s.toX - s.fromX) * e;
  m.position.z = s.fromZ + (s.toZ - s.fromZ) * e;
  m.body.position.y = s.fromY + (FLYER_LOW - s.fromY) * e;
  m.height = m.body.position.y + m.size;
  keepInBounds(m);
  if (s.t < 1) return;
  // 衝到底才判定
  const p = game.player;
  const dist = Math.hypot(p.position.x - m.position.x, p.position.z - m.position.z);
  if (p.alive && dist <= m.def.attackRange + p.radius) p.takeDamage(m.def.damage);
  m.model.play('attack', { restart: true });
  setState(m, 'grounded', GROUNDED_TIME);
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
  const attacking = ['windup', 'recover', 'swoop'].includes(m.state);
  // 攻擊中只有打中弱點才會被打斷，普通命中硬吃
  if (attacking && multiplier <= 1) return;
  if (attacking) m.cooldown = m.def.cooldown;
  m.model.play('hit', { restart: true });
  // 飛蟲停在低處時被打，只播動作，不會提早飛走
  if (m.state === 'grounded') return;
  // 原本沒在追的怪被打，也會開始追
  setState(m, 'hurt', HURT_TIME);
}

// 被打退：有初速，慢慢減速停下來
function updateKnockback(m, dt) {
  if (!m.knock) return;
  m.position.x += m.knock.x * dt;
  m.position.z += m.knock.z * dt;
  const decay = Math.max(0, 1 - 9 * dt);
  m.knock.x *= decay;
  m.knock.z *= decay;
  keepInBounds(m);
  if (Math.hypot(m.knock.x, m.knock.z) < 0.1) m.knock = null;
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
  m.label.el.remove();
  game.events.emit('monster:died', { monster: m });
  if (game.monsters.every((x) => !x.alive)) decideOutcome('won');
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
// 近戰：揮到的那一刻判定範圍內的怪。遠程：發射飛行物，碰到才算（projectiles.js）。
function onPlayerAttack({ weapon, origin, facing }) {
  if (!MELEE_STYLES.includes(weapon.attackStyle)) {
    fire(weapon, origin, facing);
    return;
  }
  const inReach = [];
  for (const m of game.monsters) {
    if (!m.alive) continue;
    const dx = m.position.x - origin.x;
    const dz = m.position.z - origin.z;
    const dist = Math.hypot(dx, dz);
    if (dist > MELEE_RANGE + m.radius) continue;
    // 夾角：怪物的方向和主角面向的方向差多少
    const angle = dist < 0.001 ? 0 : Math.acos(Math.min(1, Math.max(-1, (dx * facing.x + dz * facing.z) / dist)));
    if (angle > MELEE_HALF_ANGLE) continue;
    if (m.type === 'flyer' && m.body.position.y > FLYER_MELEE_MAX_Y) {
      showText(m, '太高了！打不到', 'c-miss');
      continue;
    }
    inReach.push({ m, dist });
  }
  // 近戰打到範圍內的每一隻
  for (const { m } of inReach) {
    const dir = new THREE.Vector3(m.position.x - origin.x, 0, m.position.z - origin.z).normalize();
    hitMonster(m, weapon, null, dir);
  }
}

// 打中一隻怪。point：打到的位置（沒有就用怪物身體中間），dir：攻擊的方向（水平）
function hitMonster(m, weapon, point, dir) {
  if (!m.alive) return;
  const at = point || new THREE.Vector3(m.position.x, m.height - m.size * 0.5, m.position.z);
  const flat = new THREE.Vector3(dir ? dir.x : 0, 0, dir ? dir.z : 1);
  if (flat.lengthSq() < 0.0001) flat.set(0, 0, 1);
  flat.normalize();
  const { damage, multiplier } = calcDamage(weapon, m);
  m.hp = Math.max(0, m.hp - damage);
  playHitFx(m, weapon, multiplier, at, flat);
  showDamage(m, damage, multiplier);
  trackStreak(m, multiplier);
  game.events.emit('monster:hit', { monster: m, damage, multiplier, weapon });
  if (m.hp <= 0) killMonster(m);
  else reactToHit(m, multiplier);
}

// 連續被擋住兩下：提示玩家換武器，並告訴他這隻怕什麼
function trackStreak(m, multiplier) {
  if (multiplier > 1) stats.weakHits += 1;
  if (multiplier >= 1) {
    stats.resistStreak = 0;
    return;
  }
  stats.resistStreak += 1;
  if (stats.resistStreak >= RESIST_STREAK_TIP) {
    stats.resistStreak = 0;
    showTip(`換一種武器試試，或按 <b>F</b> 鍛造一把新的<br><small>${escapeHtml(m.name)} 怕 ${styleText(m.weak)}</small>`, 4);
  }
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

// 三種命中要一眼分得出來：弱點（大、亮、停頓、打退）、普通、被擋住（灰、彈開、怪物不痛不癢）
function playHitFx(m, weapon, multiplier, at, dir) {
  const color = elementColor(weapon.element);
  if (multiplier > 1) {
    burst(at, color, { count: 50, speed: 8, up: 2 });
    burst(at, 0xffe27a, { count: 20, speed: 5, up: 1 });
    ring(at, 0xffd23f, { from: 0.3, to: 2.6, lifeTime: 0.35, flat: false });
    ring(new THREE.Vector3(m.position.x, 0.06, m.position.z), color, { from: 0.5, to: 3.2, lifeTime: 0.45 });
    m.knock = { x: dir.x * KNOCKBACK_WEAK, z: dir.z * KNOCKBACK_WEAK };
    shake(0.55);
    hitstop(HITSTOP_WEAK);
  } else if (multiplier < 1) {
    // 彈開：灰色火花往攻擊的反方向、往上噴
    const back = new THREE.Vector3(-dir.x, 0.9, -dir.z).normalize();
    burst(at, RESIST_SPARK_COLOR, { count: 16, speed: 6, up: 1, dir: back, spread: 0.6, grav: 14, lifeTime: 0.45 });
    ring(at, 0x9aa4b8, { from: 0.2, to: 1.0, lifeTime: 0.2, flat: false, opacity: 0.6 });
    shake(0.12);
  } else {
    burst(at, color, { count: 24, speed: 5 });
    m.knock = { x: dir.x * KNOCKBACK_NORMAL, z: dir.z * KNOCKBACK_NORMAL };
    shake(0.25);
  }
}

// ---------- 畫面上的資訊 ----------
// 怪物頭上（名牌）或身上某個高度在螢幕上的位置。y 沒給就是頭頂上方。
function toScreen(m, y = m.height + 0.6) {
  tmp.set(m.position.x, y, m.position.z).project(game.camera);
  return { x: (tmp.x * 0.5 + 0.5) * innerWidth, y: (-tmp.y * 0.5 + 0.5) * innerHeight, visible: tmp.z < 1 };
}

// 名牌：玩家正在看的那隻（鎖定的，或最近的）多顯示一行「為什麼」
function updateLabels() {
  const p = game.player;
  let focus = p.lockTarget && p.lockTarget.alive ? p.lockTarget : null;
  if (!focus) {
    let best = FOCUS_RANGE;
    for (const m of game.monsters) {
      if (!m.alive) continue;
      const d = Math.hypot(m.position.x - p.position.x, m.position.z - p.position.z);
      if (d < best) {
        best = d;
        focus = m;
      }
    }
  }
  const style = game.inventory?.current?.attackStyle;
  for (const m of game.monsters) {
    if (m.alive) drawLabel(m, m.label, toScreen(m), m === focus, style);
  }
}

// 傷害數字出現在怪物胸口，不要蓋住頭上的名牌
const chestY = (m) => m.height - m.size * 0.35;

function showText(m, text, cls) {
  const s = toScreen(m, chestY(m));
  const el = document.createElement('div');
  el.className = `c-dmg ${cls}`;
  el.textContent = text;
  el.style.left = `${s.x}px`;
  el.style.top = `${s.y}px`;
  root.appendChild(el);
  setTimeout(() => el.remove(), 900);
}

function showDamage(m, damage, multiplier) {
  const s = toScreen(m, chestY(m));
  const el = document.createElement('div');
  // 左右錯開一點，連續打的時候數字才不會疊在一起
  el.style.left = `${s.x + (Math.random() * 2 - 1) * 24}px`;
  el.style.top = `${s.y}px`;
  if (multiplier > 1) {
    el.className = 'c-dmg c-weak';
    el.innerHTML = '<b>弱點！</b><span></span>';
  } else if (multiplier < 1) {
    el.className = 'c-dmg c-resist';
    el.innerHTML = '<b>被擋住</b><span></span>';
  } else {
    el.className = 'c-dmg';
    el.innerHTML = '<span></span>';
  }
  el.querySelector('span').textContent = `-${damage}`;
  root.appendChild(el);
  setTimeout(() => el.remove(), 1100);
}

// 勝負一決定就發事件，畫面晚一點出現（讓死亡動作播完）
function decideOutcome(result) {
  if (outcome) return;
  outcome = result;
  const seconds = (performance.now() - stats.startAt) / 1000;
  if (result === 'won') game.events.emit('game:won', {});
  setTimeout(() => {
    if (result === 'lost') game.events.emit('game:lost', {});
    endScreen = showEndScreen({
      won: result === 'won',
      seconds,
      broken: stats.broken,
      weakHits: stats.weakHits,
      remaining: game.monsters.filter((m) => m.alive),
    }, restart);
  }, (result === 'won' ? WIN_DELAY : LOSE_DELAY) * 1000);
}

// 重來：主角的復活由甲負責、武器欄由丙負責，目前最穩的做法是重新載入頁面
function restart() {
  location.reload();
}
