// 乙：特殊效果的東西（weapon.effect）。這些不是一般的武器，各有自己的行為：
//   explode 爆裂彈：落地爆炸，範圍傷害        burn 燃燒瓶：落地留一片火
//   pull    黑洞：把附近的怪吸到一起          dud  垃圾：丟得出去，沒有傷害
//   trap    陷阱：丟在地上，怪踩到會滑倒      heal 補給品：吃掉補血
//   guard   盾牌：拿在手上，擋下正面的攻擊
// 丟出去的那一段在 projectiles.js（拋物線），落地或打到怪之後交給這裡。
import * as THREE from 'three';
import { healAmount, GUARD_RATIO } from '../core/rules.js';
import { burst, elementBurst, ring, shake, getGlowTexture, skillFx } from './fx.js';

const EXPLODE_RADIUS = 3.2;
const FIRE_RADIUS = 2.4;
const FIRE_TIME = 4.5; // 一片火燒多久
const FIRE_EVERY = 1; // 每隔多久燙一次
const FIRE_DAMAGE = 2;
const FIRE_MAX_Y = 1.3; // 飛得比這個高的怪燒不到
const VORTEX_RADIUS = 6;
const VORTEX_TIME = 2.6;
const VORTEX_SPEED = 5.5; // 把怪往中心拉的速度（公尺/秒）
const VORTEX_CORE = 0.9; // 拉到離中心這麼近就停
const VORTEX_HEIGHT = 1.1;
const TRAP_MAX = 3; // 場上最多幾個陷阱，多的把最舊的收掉
const TRAP_TIME = 45; // 沒人踩的話多久後消失
const TRAP_SIZE = 0.8;
const TRAP_REACH = 0.45; // 怪的身體邊緣離陷阱中心這麼近算踩到
const SLIP_TIME = 1.8; // 滑倒後躺多久（魔王減半）
const GUARD_HALF_ANGLE = (80 * Math.PI) / 180; // 盾牌擋得到的左右範圍
const DUD_LINES = ['？', '……', '就這樣？', '好髒', '這什麼'];
// 這幾種是「丟出去」的，飛行由 projectiles.js 負責，結果交回這裡
export const THROWN_EFFECTS = ['explode', 'burn', 'pull', 'dud', 'trap'];
export const LOBBED_EFFECTS = ['explode', 'burn', 'dud', 'trap'];

let game;
// index.js 提供：{ showText(m, text, cls), damage(m, amount, weapon, text), hit(m, weapon, dir), monsters(), keepInBounds(m) }
let host;
const fires = []; // { at, zone, t, next, puff, weapon, mesh }
const vortexes = []; // { at, zone, t, next, puff, weapon, group }
const traps = []; // { at, zone, t, weapon, object }
const slips = []; // { m, t }：滑倒的怪，時間到要扶正
const loader = new THREE.TextureLoader();
const tmp = new THREE.Vector3();

export function initEffects(g, api) {
  game = g;
  host = api;
}

const playerAnchor = () => ({ position: game.player.position, height: 1.9, size: 1.2 });
const groundAt = (at) => {
  const y = game.world.groundHeight(at.x, at.z);
  return Number.isFinite(y) ? y : null;
};
const flatDist = (m, at) => Math.hypot(m.position.x - at.x, m.position.z - at.z);
const inZone = (zone) => host.monsters().filter((m) => m.alive && m.zone === zone);
const isHigh = (m) => m.type === 'flyer' && m.body.position.y > FIRE_MAX_Y;

// ---------- 主角按下攻擊 ----------
// 回傳 true 表示這一下已經處理完，不用再當成一般攻擊。
export function useEffect({ weapon }) {
  if (weapon.effect !== 'heal') return false;
  const p = game.player;
  const amount = healAmount(weapon);
  const gained = Math.min(amount, p.maxHp - p.hp);
  p.hp = Math.min(p.maxHp, p.hp + amount);
  if (gained > 0) game.audio?.playEffect?.('heal');
  tmp.set(p.position.x, p.position.y + 1.1, p.position.z);
  burst(tmp, 0x7dffa0, { count: 34, speed: 2.4, up: 3, grav: -1.5, lifeTime: 0.8 });
  ring(new THREE.Vector3(p.position.x, p.position.y + 0.08, p.position.z), 0x7dffa0, { from: 0.3, to: 1.8, lifeTime: 0.5 });
  host.showText(playerAnchor(), gained > 0 ? `好吃！+${gained}` : '吃飽了（血是滿的）', 'c-status');
  return true;
}

// ---------- 丟出去的東西直接打到怪 ----------
export function impactEffect(m, weapon, point, dir) {
  const at = point || new THREE.Vector3(m.position.x, m.position.y + m.height * 0.5, m.position.z);
  switch (weapon.effect) {
    case 'explode': explode(weapon, at); break;
    case 'burn':
      host.hit(m, weapon, dir);
      startFire(weapon, new THREE.Vector3(m.position.x, m.position.y, m.position.z), m.zone);
      break;
    case 'pull': openVortex(weapon, new THREE.Vector3(m.position.x, m.position.y, m.position.z), m.zone); break;
    case 'trap': slip(m, weapon); break;
    case 'dud':
    default:
      if (weapon.effect === 'dud') game.audio?.playEffect?.('dud');
      host.showText(m, DUD_LINES[Math.floor(Math.random() * DUD_LINES.length)], 'c-miss');
      burst(at, 0xb9c2d6, { count: 6, speed: 1.6, up: 1, lifeTime: 0.4 });
  }
}

// ---------- 丟出去的東西沒打到怪：落地，或飛到最遠 ----------
export function landEffect(weapon, at) {
  const zone = game.player.zone;
  const y = groundAt(at);
  const onGround = y === null ? null : new THREE.Vector3(at.x, y, at.z);
  switch (weapon.effect) {
    case 'explode': explode(weapon, at); break;
    case 'burn':
      if (onGround) startFire(weapon, onGround, zone);
      else {
        game.audio?.playEffect?.('burn');
        burst(at, 0xff7a2a, { count: 14, speed: 3 });
      }
      break;
    case 'pull': openVortex(weapon, onGround || new THREE.Vector3(at.x, game.player.position.y, at.z), zone); break;
    case 'trap':
      if (onGround) placeTrap(weapon, onGround, zone);
      break;
    case 'dud':
    default:
      if (weapon.effect === 'dud') game.audio?.playEffect?.('dud');
      burst(at, 0xb9c2d6, { count: 5, speed: 1.2, up: 0.8, lifeTime: 0.35 });
  }
}

// ---------- 爆裂彈 ----------
function explode(weapon, at) {
  // 音效跟落地／命中時點一致，範圍內沒有怪物也要有爆炸聲。
  game.audio?.playEffect?.('explode');
  skillFx(at, weapon.element || '火', { kind: 'burst', scale: 1.25 });
  burst(at, 0xff8a2a, { count: 60, speed: 9, up: 3 });
  burst(at, 0xffe27a, { count: 26, speed: 5, up: 2 });
  const y = groundAt(at);
  ring(new THREE.Vector3(at.x, (y ?? at.y) + 0.08, at.z), 0xffb347, { from: 0.4, to: EXPLODE_RADIUS, lifeTime: 0.4 });
  ring(at, 0xffffff, { from: 0.2, to: 2, lifeTime: 0.25, flat: false, opacity: 0.7 });
  shake(0.7);
  for (const m of inZone(game.player.zone)) {
    const d = flatDist(m, at);
    if (d > EXPLODE_RADIUS + m.radius) continue;
    const dir = d < 0.01 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3((m.position.x - at.x) / d, 0, (m.position.z - at.z) / d);
    host.hit(m, weapon, dir);
  }
}

// ---------- 燃燒瓶：地上一片火 ----------
function startFire(weapon, at, zone) {
  game.audio?.playEffect?.('burn');
  skillFx(at, weapon.element || '火', { kind: 'burst' });
  const mesh = new THREE.Mesh(
    new THREE.CircleGeometry(FIRE_RADIUS, 28),
    new THREE.MeshBasicMaterial({ color: 0xff6a1a, transparent: true, opacity: 0.38, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(at.x, at.y + 0.06, at.z);
  mesh.renderOrder = 10;
  game.scene.add(mesh);
  burst(tmp.set(at.x, at.y + 0.4, at.z), 0xff7a2a, { count: 30, speed: 4, up: 3 });
  ring(mesh.position, 0xff9a3a, { from: 0.3, to: FIRE_RADIUS, lifeTime: 0.35 });
  fires.push({ at: at.clone(), zone, t: FIRE_TIME, next: 0.15, puff: 0, weapon, mesh });
}

function updateFires(dt) {
  for (let i = fires.length - 1; i >= 0; i -= 1) {
    const f = fires[i];
    f.t -= dt;
    if (f.t <= 0) {
      game.scene.remove(f.mesh);
      f.mesh.geometry.dispose();
      f.mesh.material.dispose();
      fires.splice(i, 1);
      continue;
    }
    // 快燒完時慢慢變淡；平常微微閃動
    f.mesh.material.opacity = Math.min(1, f.t / 0.8) * (0.3 + Math.sin(f.t * 18) * 0.08);
    f.puff -= dt;
    if (f.puff <= 0) {
      f.puff = 0.09;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * FIRE_RADIUS;
      elementBurst(tmp.set(f.at.x + Math.cos(a) * r, f.at.y + 0.15, f.at.z + Math.sin(a) * r), '火', { count: 3, speed: 0.8, up: 2.6, grav: -2, lifeTime: 0.55 });
      f.column = (f.column || 0) + 1;
      if (f.column % 6 === 0) skillFx(tmp, '火', { kind: 'impact', scale: 0.5 });
    }
    f.next -= dt;
    if (f.next > 0) continue;
    f.next += FIRE_EVERY;
    for (const m of inZone(f.zone)) {
      if (isHigh(m) || flatDist(m, f.at) > FIRE_RADIUS + m.radius) continue;
      host.damage(m, FIRE_DAMAGE, f.weapon, '燃燒');
    }
  }
}

// ---------- 黑洞：把怪吸到一起 ----------
function openVortex(weapon, at, zone) {
  game.audio?.playEffect?.('pull');
  skillFx(at, weapon.element || '暗', { kind: 'vortex', scale: 1.2 });
  const group = new THREE.Group();
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.45, 20, 14), new THREE.MeshBasicMaterial({ color: 0x05020a }));
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: getGlowTexture(), color: 0x9a4dff, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.scale.setScalar(2.4);
  const disk = new THREE.Mesh(
    new THREE.RingGeometry(0.55, 1.15, 40),
    new THREE.MeshBasicMaterial({ color: 0xc58bff, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  disk.rotation.x = -Math.PI / 2 + 0.35;
  group.add(glow, disk, core);
  group.position.set(at.x, at.y + VORTEX_HEIGHT, at.z);
  group.userData.disk = disk;
  game.scene.add(group);
  host.showText({ position: at, height: 2.2, size: 1.2 }, '通通過來！', 'c-status');
  shake(0.3);
  vortexes.push({ at: at.clone(), zone, t: VORTEX_TIME, next: 0.4, puff: 0, weapon, group });
}

function updateVortexes(dt) {
  for (let i = vortexes.length - 1; i >= 0; i -= 1) {
    const v = vortexes[i];
    v.t -= dt;
    const center = v.group.position;
    if (v.t <= 0) {
      // 收束：最後往內一縮，貼在中心的怪吃一下
      game.audio?.playEffect?.('pull-end');
      skillFx(v.at, v.weapon.element || '暗', { kind: 'burst', scale: 1.3 });
      burst(center, 0xc58bff, { count: 40, speed: 7, up: 1 });
      ring(center, 0xffffff, { from: 0.2, to: 2.4, lifeTime: 0.3, flat: false, opacity: 0.8 });
      shake(0.5);
      for (const m of inZone(v.zone)) {
        const d = flatDist(m, v.at);
        if (d > VORTEX_CORE + 1.2 + m.radius) continue;
        const dir = d < 0.01 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3((m.position.x - v.at.x) / d, 0, (m.position.z - v.at.z) / d);
        host.hit(m, v.weapon, dir);
      }
      game.scene.remove(v.group);
      v.group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
      vortexes.splice(i, 1);
      continue;
    }
    const pulse = 1 + Math.sin(v.t * 14) * 0.08;
    v.group.scale.setScalar(Math.min(1, (VORTEX_TIME - v.t) / 0.25) * pulse);
    v.group.userData.disk.rotation.z += dt * 6;
    v.puff -= dt;
    if (v.puff <= 0) {
      v.puff = 0.22;
      ring(new THREE.Vector3(v.at.x, v.at.y + 0.08, v.at.z), 0x9a4dff, { from: VORTEX_RADIUS * 0.6, to: 0.4, lifeTime: 0.4, opacity: 0.55 });
      v.swirl = (v.swirl || 0) + 1;
      if (v.swirl % 2 === 0) skillFx(v.at, v.weapon.element || '暗', { kind: 'vortex', scale: 1.2 });
    }
    // 拉過去：魔王拉不動
    for (const m of inZone(v.zone)) {
      if (m.type === 'boss') continue;
      const d = flatDist(m, v.at);
      if (d > VORTEX_RADIUS + m.radius || d <= VORTEX_CORE) continue;
      const step = Math.min(d - VORTEX_CORE, VORTEX_SPEED * dt);
      m.position.x += ((v.at.x - m.position.x) / d) * step;
      m.position.z += ((v.at.z - m.position.z) / d) * step;
      host.keepInBounds(m);
    }
  }
}

// ---------- 陷阱 ----------
function placeTrap(weapon, at, zone) {
  if (traps.length >= TRAP_MAX) removeTrap(0);
  let object;
  if (weapon.is3D && weapon.makeProp) {
    // 立體模型：丙提供「立在地上」的樣子（最寬 1.8 公尺），縮成陷阱的大小
    object = weapon.makeProp();
    object.scale.multiplyScalar(TRAP_SIZE / 1.8);
  } else {
    // 還是平面圖：平貼在地上
    const tex = loader.load(weapon.imageUrl, undefined, undefined, () => console.error(`[combat] 陷阱的圖載入失敗：${weapon.name}`));
    tex.colorSpace = THREE.SRGBColorSpace;
    object = new THREE.Mesh(
      new THREE.PlaneGeometry(TRAP_SIZE, TRAP_SIZE),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.2, side: THREE.DoubleSide }),
    );
    object.rotation.x = -Math.PI / 2;
    object.position.y = 0.05;
  }
  const holder = new THREE.Group();
  holder.add(object);
  holder.position.copy(at);
  holder.rotation.y = Math.random() * Math.PI * 2;
  game.scene.add(holder);
  burst(tmp.set(at.x, at.y + 0.2, at.z), 0xffe27a, { count: 8, speed: 1.6, up: 1.2, lifeTime: 0.35 });
  traps.push({ at: at.clone(), zone, t: TRAP_TIME, weapon, object: holder });
  game.audio?.playEffect?.('trap');
}

function removeTrap(i) {
  const [trap] = traps.splice(i, 1);
  game.scene.remove(trap.object);
}

function updateTraps(dt) {
  for (let i = traps.length - 1; i >= 0; i -= 1) {
    const trap = traps[i];
    trap.t -= dt;
    if (trap.t <= 0) {
      removeTrap(i);
      continue;
    }
    const victim = inZone(trap.zone).find((m) => !isHigh(m) && flatDist(m, trap.at) <= m.radius + TRAP_REACH);
    if (!victim) continue;
    slip(victim, trap.weapon);
    removeTrap(i);
  }
}

// 滑倒：定住一下、躺平、扣一點血
function slip(m, weapon) {
  game.audio?.playEffect?.('trap-trigger');
  const boss = m.type === 'boss';
  const time = boss ? SLIP_TIME * 0.5 : SLIP_TIME;
  m.status ||= {};
  m.status.stun = { t: time, label: '滑倒', element: weapon.element };
  host.showText(m, '滑倒！', 'c-status');
  burst(tmp.set(m.position.x, m.position.y + 0.3, m.position.z), 0xffe27a, { count: 22, speed: 4, up: 2.5 });
  shake(boss ? 0.5 : 0.3);
  // 魔王太大，躺平會穿進地裡，只定住不躺
  if (!boss && !slips.some((s) => s.m === m)) {
    m.object3D.rotation.x = -1.25;
    slips.push({ m, t: time });
  }
  host.damage(m, Math.max(1, Math.round(Number(weapon.attack) || 1)), weapon, '摔了一跤');
}

function updateSlips(dt) {
  for (let i = slips.length - 1; i >= 0; i -= 1) {
    const s = slips[i];
    s.t -= dt;
    if (s.t > 0 && s.m.alive) continue;
    s.m.object3D.rotation.x = 0;
    slips.splice(i, 1);
  }
}

// ---------- 盾牌 ----------
// 怪物要打主角時先問這裡。手上拿著盾、而且面對著打過來的方向，就只受一部分傷害。
// source：打人的怪。回傳實際要扣的血。
export function guardDamage(source, amount) {
  const p = game.player;
  const weapon = game.inventory?.current;
  if (!p.alive || weapon?.effect !== 'guard') return amount;
  const dx = source.position.x - p.position.x;
  const dz = source.position.z - p.position.z;
  const dist = Math.hypot(dx, dz);
  const angle = dist < 0.001 ? 0 : Math.acos(Math.min(1, Math.max(-1, (dx * p.facing.x + dz * p.facing.z) / dist)));
  if (angle > GUARD_HALF_ANGLE) {
    host.showText(playerAnchor(), '盾沒對準！', 'c-miss');
    return amount;
  }
  const reduced = Math.max(1, Math.round(amount * GUARD_RATIO));
  const at = new THREE.Vector3(p.position.x + p.facing.x * 0.6, p.position.y + 1.1, p.position.z + p.facing.z * 0.6);
  burst(at, 0xdfe8ff, { count: 20, speed: 6, up: 1.2, dir: new THREE.Vector3(p.facing.x, 0.5, p.facing.z).normalize(), spread: 0.7, grav: 14, lifeTime: 0.4 });
  if (weapon.element && weapon.element !== '無') elementBurst(at, weapon.element, { count: 10, speed: 3, lifeTime: 0.3 });
  ring(at, 0xffffff, { from: 0.2, to: 1.3, lifeTime: 0.22, flat: false, opacity: 0.8 });
  shake(0.2);
  host.showText(playerAnchor(), `擋住！-${reduced}`, 'c-status');
  game.events.emit('player:blocked', { weapon, monster: source, amount, reduced });
  return reduced;
}

// ---------- 每一格 ----------
export function updateEffects(dt) {
  updateFires(dt);
  updateVortexes(dt);
  updateTraps(dt);
  updateSlips(dt);
}

// 給檢查用：場上現在各有幾個
export const effectCounts = () => ({ fires: fires.length, vortexes: vortexes.length, traps: traps.length, slips: slips.length });
