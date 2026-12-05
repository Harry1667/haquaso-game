// 乙：熔渣魔。外觀集中在 createBossAppearance，日後可只替換成無骨架的模型。
import * as THREE from 'three';
import { STYLE_LABEL } from '../core/rules.js';
import { burst, ring, shake } from './fx.js';
import { showTip, showBossAnnouncement } from './hud.js';

export const BOSS_DEF = {
  type: 'boss', name: '熔渣魔', hp: 260, weak: 'smash', resist: '', hover: 0,
  radius: 2.8, targetHeight: 4.5, speed: 0, cooldown: 1.8,
  hint: '外殼每失去四分之一血量就改變；只有當前弱點有效，其他方式都被擋住',
};

const WEAKNESSES = ['smash', 'slash', 'shoot', 'magic'];
const CRACK_COLORS = { smash: 0xff521a, slash: 0x71ff91, shoot: 0x59caff, magic: 0xce72ff };
const ATTACKS = ['slap', 'bombs', 'shockwave'];
const WINDUPS = { slap: 1.1, bombs: 1.1, shockwave: 1.35 };
const SLAP_RADIUS = 7;
const SLAP_ANGLE = Math.PI / 3;
const BOMB_RADIUS = 1.7;
const BOMB_FLIGHT = 1.15;
const WAVE_SPEED = 7;
const WAVE_HEIGHT = 0.65;
const WAVE_HALF_WIDTH = 0.42;

// 所有身體、裂縫、臉與半熔武器都在這一個外觀函式中，沒有載入外部素材。
export function createBossAppearance() {
  const root = new THREE.Group();
  root.name = '熔渣魔外觀';
  const iron = new THREE.MeshStandardMaterial({ color: 0x292c32, roughness: 0.72, metalness: 0.6 });
  const crust = new THREE.MeshStandardMaterial({ color: 0x191b20, roughness: 0.9, metalness: 0.35 });
  const glow = new THREE.MeshStandardMaterial({ color: 0xff6223, emissive: 0xff521a, emissiveIntensity: 2.2, roughness: 0.5 });
  const inner = new THREE.MeshStandardMaterial({ color: 0xffb23d, emissive: 0xff7b16, emissiveIntensity: 2.8 });
  const black = new THREE.MeshStandardMaterial({ color: 0x030406, roughness: 1 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x777b82, roughness: 0.48, metalness: 0.8 });
  const handle = new THREE.MeshStandardMaterial({ color: 0x392d26, roughness: 0.95 });
  const materials = [iron, crust, glow, inner, black, steel, handle];
  const moving = [];

  function mesh(geometry, material, position, scale = [1, 1, 1], parent = root) {
    const part = new THREE.Mesh(geometry, material);
    part.position.set(...position);
    part.scale.set(...scale);
    part.castShadow = true;
    part.receiveShadow = true;
    parent.add(part);
    return part;
  }

  // 球面頂點稍微扭曲，避免變成整齊、可愛的圓球堆。
  function slagGeometry(seed) {
    const geometry = new THREE.SphereGeometry(1, 19, 13);
    const positions = geometry.attributes.position;
    for (let i = 0; i < positions.count; i += 1) {
      const x = positions.getX(i), y = positions.getY(i), z = positions.getZ(i);
      const r = 1 + 0.085 * Math.sin(x * 7 + seed) * Math.cos(z * 9 - seed) + 0.035 * Math.sin(y * 12);
      positions.setXYZ(i, x * r, y * r, z * r);
    }
    geometry.computeVertexNormals();
    return geometry;
  }

  const lumps = [
    [[0, 0.34, 0], [2.86, 0.34, 2.35]],
    [[-0.38, 1.15, 0], [2.35, 1.14, 1.93]],
    [[0.22, 2.3, -0.12], [1.87, 1.45, 1.52]],
    [[-0.12, 3.3, -0.3], [1.28, 0.96, 1.08]],
    [[-2.0, 0.48, 0.55], [0.98, 0.48, 1.2]],
    [[2.03, 0.42, 0.4], [0.95, 0.42, 1.18]],
    [[0.7, 0.21, 2.0], [1.18, 0.21, 0.75]],
  ];
  lumps.forEach(([position, scale], index) => {
    const part = mesh(slagGeometry(index * 2.3), index % 3 === 0 ? crust : iron, position, scale);
    moving.push({ part, base: part.scale.clone(), phase: index * 1.4 });
  });

  // 不規則折線沿熔渣表面發亮，線段分開避免交叉的管線穿過體內。
  const cracks = [
    [[-1.45, 2.7, 1.03], [-1.05, 2.3, 1.45], [-1.23, 1.85, 1.64], [-0.85, 1.4, 1.85], [-1.12, 0.8, 1.96]],
    [[0.75, 3.85, 0.45], [0.9, 3.3, 0.92], [1.3, 2.9, 1.05], [1.18, 2.45, 1.25]],
    [[1.7, 1.8, 1.25], [1.96, 1.35, 1.34], [1.7, 0.95, 1.72], [2.2, 0.5, 1.63]],
    [[-0.1, 1.15, 1.98], [0.25, 0.74, 2.03], [0.03, 0.33, 2.32]],
    [[-1.1, 3.2, -0.5], [-1.64, 2.65, -0.72], [-1.8, 1.95, -0.81], [-2.05, 1.3, -0.5]],
    [[0.9, 2.95, -1.05], [0.6, 2.35, -1.53], [1.0, 1.8, -1.55], [0.7, 1.2, -1.86]],
  ];
  for (const points of cracks) {
    const curve = new THREE.CatmullRomCurve3(points.map((point) => new THREE.Vector3(...point)));
    mesh(new THREE.TubeGeometry(curve, 18, 0.055, 5, false), glow, [0, 0, 0]);
  }

  // 獨眼藏在銳利眉骨下，爐口保持深黑、內層熾亮。
  mesh(new THREE.SphereGeometry(1, 20, 12), black, [0.05, 3.13, 1.02], [0.88, 0.39, 0.25]);
  mesh(new THREE.SphereGeometry(1, 20, 12), inner, [0.05, 3.1, 1.23], [0.6, 0.25, 0.12]);
  mesh(new THREE.SphereGeometry(1, 12, 10), black, [0.05, 3.1, 1.35], [0.075, 0.23, 0.04]);
  const browLeft = mesh(new THREE.BoxGeometry(1.06, 0.25, 0.35), crust, [-0.42, 3.43, 1.15]);
  browLeft.rotation.z = -0.22;
  const browRight = mesh(new THREE.BoxGeometry(1.06, 0.25, 0.35), crust, [0.51, 3.43, 1.15]);
  browRight.rotation.z = 0.22;
  mesh(new THREE.SphereGeometry(1, 20, 12), black, [0.02, 1.94, 1.55], [0.91, 0.62, 0.22]);
  mesh(new THREE.SphereGeometry(1, 18, 12), glow, [0.02, 1.92, 1.72], [0.68, 0.43, 0.075]);
  mesh(new THREE.SphereGeometry(1, 14, 10), inner, [0.02, 1.78, 1.79], [0.48, 0.18, 0.045]);
  for (let i = 0; i < 5; i += 1) {
    const tooth = mesh(new THREE.ConeGeometry(0.13, 0.4, 4), crust, [-0.56 + i * 0.28, 2.25, 1.8]);
    tooth.rotation.z = Math.PI;
  }

  // 只露出被吞噬武器的一部分，柄和熔斷刃都傾斜插入身體。
  const weaponPlacements = [
    [-1.25, 2.72, -0.42, -0.55, 0.18], [1.18, 2.35, -0.45, 0.6, -0.35],
    [-1.78, 1.5, 0.1, -0.95, 0.3], [0.35, 3.6, -0.7, 0.28, -0.45],
  ];
  weaponPlacements.forEach(([x, y, z, tilt, lean], index) => {
    const weapon = new THREE.Group();
    weapon.position.set(x, y, z);
    weapon.rotation.set(lean, index * 1.8, tilt);
    root.add(weapon);
    mesh(new THREE.BoxGeometry(0.16, 1.0, 0.16), handle, [0, 0.3, 0], [1, 1, 1], weapon);
    if (index === 1) {
      mesh(new THREE.BoxGeometry(0.95, 0.4, 0.46), steel, [0, 0.94, 0], [1, 1, 1], weapon);
    } else {
      mesh(new THREE.BoxGeometry(0.62, 0.12, 0.18), steel, [0, 0.74, 0], [1, 1, 1], weapon);
      mesh(new THREE.BoxGeometry(0.27, 0.47, 0.09), steel, [0, 0.94, 0], [1, 1, 1], weapon);
      mesh(new THREE.BoxGeometry(0.28, 0.09, 0.1), glow, [0, 1.19, 0], [1, 1, 1], weapon);
    }
  });

  for (const material of materials) {
    material.userData.baseEmissive = { color: material.emissive.clone(), intensity: material.emissiveIntensity };
  }
  return {
    root, materials,
    animate(time, deathProgress) {
      for (const { part, base, phase } of moving) {
        const breath = Math.sin(time * 1.8 + phase) * 0.024;
        part.scale.set(base.x * (1 - breath), base.y * (1 + breath * 1.8), base.z * (1 - breath));
      }
      root.scale.set(1 + deathProgress * 0.18, 1 - deathProgress * 0.78, 1 + deathProgress * 0.18);
    },
    setWeakness(style) {
      const color = CRACK_COLORS[style];
      glow.color.setHex(color);
      glow.emissive.setHex(color);
      glow.userData.baseEmissive.color.setHex(color);
    },
  };
}

// 與一般怪物的動畫控制介面一致，擊殺慢動作不需要知道外觀有沒有骨架。
export function createBossModel() {
  const appearance = createBossAppearance();
  let time = 0;
  let action = 'idle';
  let actionTime = 0;
  let speed = 1;
  const duration = (key) => key === 'die' ? 0.6 : 1;
  function update(dt) {
    time += dt;
    actionTime += dt * speed;
    appearance.animate(time, action === 'die' ? Math.min(1, actionTime / duration('die')) : 0);
  }
  return {
    ...appearance,
    mixer: { update }, update,
    play(key, { restart = false, timeScale = 1 } = {}) {
      if (key !== action || restart) actionTime = 0;
      action = key;
      speed = timeScale;
      return duration(key) / timeScale;
    },
    duration,
    progress: () => Math.min(1, actionTime / duration(action)),
    setSpeed(value) { speed = value; },
    get currentKey() { return action; },
  };
}

// 直接從血量推導階段，大傷害跨越多個門檻時也會得到正確弱點。
export function syncBossWeakness(m) {
  if (!m.alive || m.hp <= 0) return false;
  const phase = Math.min(3, Math.floor((1 - m.hp / m.maxHp) * 4 + 1e-8));
  const weak = WEAKNESSES[phase];
  if (m.weak === weak) return false;
  m.weak = weak;
  m.resist = '';
  m.hint = `外殼已變成第 ${phase + 1} 階段：現在怕${STYLE_LABEL[weak]}，其他攻擊方式都被擋住`;
  m.model.setWeakness(weak);
  showBossAnnouncement(`熔渣魔的外殼變了！現在怕：${STYLE_LABEL[weak]}`);
  return true;
}

function disposeMesh(mesh) {
  mesh.removeFromParent();
  mesh.geometry.dispose();
  mesh.material.dispose();
}

export function clearBossAttack(m) {
  const state = m.boss;
  if (!state) return;
  for (const mesh of state.telegraphs) disposeMesh(mesh);
  for (const bomb of state.bombs) disposeMesh(bomb.mesh);
  if (state.wave) disposeMesh(state.wave.mesh);
  state.telegraphs = [];
  state.bombs = [];
  state.wave = null;
  state.attack = '';
  state.phase = 'idle';
  state.timer = 1.5;
  m.state = 'idle';
}

function marker(game, geometry, at, color = 0xff341d, opacity = 0.5) {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  mesh.position.copy(at);
  mesh.renderOrder = 4;
  game.scene.add(mesh);
  return mesh;
}

function circleMarker(game, at, radius) {
  const mesh = marker(game, new THREE.CircleGeometry(radius, 48), at);
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

function sectorGeometry(radius, halfAngle) {
  const vertices = [];
  const steps = 40;
  for (let i = 0; i < steps; i += 1) {
    const a = -halfAngle + i / steps * halfAngle * 2;
    const b = -halfAngle + (i + 1) / steps * halfAngle * 2;
    vertices.push(0, 0, 0, Math.sin(a) * radius, 0, Math.cos(a) * radius, Math.sin(b) * radius, 0, Math.cos(b) * radius);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  return geometry;
}

function clampLanding(at, zone) {
  const dx = at.x - zone.center.x, dz = at.z - zone.center.z;
  const length = Math.hypot(dx, dz);
  const limit = Math.max(0.5, zone.radius - BOMB_RADIUS);
  if (length > limit) {
    at.x = zone.center.x + dx / length * limit;
    at.z = zone.center.z + dz / length * limit;
  }
  at.y = zone.center.y + 0.065;
  return at;
}

function startAttack(m, game) {
  const state = m.boss;
  state.attack = ATTACKS[state.nextAttack];
  state.nextAttack = (state.nextAttack + 1) % ATTACKS.length;
  state.phase = 'windup';
  state.timer = WINDUPS[state.attack];
  state.history.push(state.attack);
  if (state.history.length > 24) state.history.shift();
  state.yaw = m.object3D.rotation.y;
  m.state = 'windup';
  m.model.play('attack', { restart: true });
  const ground = m.position.clone();
  ground.y = m.zone.center.y + 0.065;
  if (state.attack === 'slap') {
    const sector = marker(game, sectorGeometry(SLAP_RADIUS, SLAP_ANGLE), ground);
    sector.rotation.y = state.yaw;
    state.telegraphs.push(sector);
    showTip('熔岩拍擊！離開<b>紅色扇形</b>，或按 Shift 翻滾躲開', WINDUPS.slap);
  } else if (state.attack === 'bombs') {
    const p = game.player.position;
    const direction = new THREE.Vector3(p.x - m.position.x, 0, p.z - m.position.z).normalize();
    if (direction.lengthSq() === 0) direction.set(0, 0, 1);
    const side = new THREE.Vector3(direction.z, 0, -direction.x);
    state.landings = [-1, 0, 1].map((offset) => clampLanding(p.clone().addScaledVector(side, offset * 2.6), m.zone));
    for (const at of state.landings) state.telegraphs.push(circleMarker(game, at, BOMB_RADIUS));
    showTip('熔渣彈！即將落在<b>三個紅圈</b>，離開落點或按 Shift 翻滾', WINDUPS.bombs + BOMB_FLIGHT);
  } else {
    const warning = marker(game, new THREE.RingGeometry(m.radius + 0.15, m.radius + 0.55, 64), ground, 0xffbd48, 0.8);
    warning.rotation.x = -Math.PI / 2;
    state.telegraphs.push(warning);
    showTip('全場震波！光環靠近時按 <b>Space 跳過去</b>', WINDUPS.shockwave + 3);
  }
}

// 固定環帶寬度，視覺和碰撞都維持同一個厚度，不會隨半徑越變越粗。
function setWaveRadius(mesh, radius) {
  const positions = mesh.geometry.attributes.position;
  const split = positions.count / 2;
  for (let i = 0; i < positions.count; i += 1) {
    const x = positions.getX(i), y = positions.getY(i);
    const length = Math.hypot(x, y) || 1;
    const target = radius + (i < split ? -WAVE_HALF_WIDTH : WAVE_HALF_WIDTH);
    positions.setXYZ(i, x / length * target, y / length * target, 0);
  }
  positions.needsUpdate = true;
  mesh.geometry.computeBoundingSphere();
}

function releaseAttack(m, game) {
  const state = m.boss;
  state.phase = 'active';
  m.state = 'recover';
  const p = game.player;
  if (state.attack === 'slap') {
    const dx = p.position.x - m.position.x, dz = p.position.z - m.position.z;
    const distance = Math.hypot(dx, dz);
    const angle = Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - state.yaw), Math.cos(Math.atan2(dx, dz) - state.yaw)));
    const hit = distance <= SLAP_RADIUS + p.radius
      && angle <= SLAP_ANGLE + Math.asin(Math.min(1, p.radius / Math.max(distance, p.radius)))
      && p.position.y < m.position.y + 2.2;
    const impact = m.position.clone().add(new THREE.Vector3(Math.sin(state.yaw) * 4, 0.15, Math.cos(state.yaw) * 4));
    burst(impact, 0xff5c1b, { count: 42, speed: 5.5, up: 1.4 });
    shake(0.45);
    state.timer = 0.35;
    // 扣血可能同步觸發敗北與清理；本次攻擊的狀態必須先寫完。
    if (hit) p.takeDamage(20);
  } else if (state.attack === 'bombs') {
    const start = m.position.clone().add(new THREE.Vector3(Math.sin(state.yaw) * 1.7, 2.15, Math.cos(state.yaw) * 1.7));
    for (let i = 0; i < state.landings.length; i += 1) {
      const mesh = marker(game, new THREE.IcosahedronGeometry(0.42, 1), start, 0xff641c, 1);
      state.bombs.push({ mesh, from: start.clone(), to: state.landings[i], time: 0, duration: BOMB_FLIGHT + i * 0.1 });
    }
  } else {
    for (const mesh of state.telegraphs) disposeMesh(mesh);
    state.telegraphs = [];
    const at = m.position.clone();
    at.y += 0.2;
    const mesh = marker(game, new THREE.RingGeometry(1 - WAVE_HALF_WIDTH / 3, 1 + WAVE_HALF_WIDTH / 3, 96), at, 0xffb443, 0.95);
    mesh.rotation.x = -Math.PI / 2;
    const offset = Math.hypot(m.position.x - m.zone.center.x, m.position.z - m.zone.center.z);
    state.wave = { mesh, radius: m.radius, hit: false, max: m.zone.radius + offset + 1 };
    setWaveRadius(mesh, state.wave.radius);
    shake(0.2);
  }
}

function updateActiveAttack(m, dt, game) {
  const state = m.boss;
  const p = game.player;
  if (state.attack === 'slap') {
    state.timer -= dt;
    return state.timer <= 0;
  }
  if (state.attack === 'bombs') {
    for (let i = state.bombs.length - 1; i >= 0; i -= 1) {
      const bomb = state.bombs[i];
      bomb.time += dt;
      const t = Math.min(1, bomb.time / bomb.duration);
      bomb.mesh.position.lerpVectors(bomb.from, bomb.to, t);
      bomb.mesh.position.y += Math.sin(Math.PI * t) * 5;
      bomb.mesh.rotation.x += dt * 3;
      bomb.mesh.rotation.z += dt * 4;
      if (t < 1) continue;
      const distance = Math.hypot(p.position.x - bomb.to.x, p.position.z - bomb.to.z);
      const hit = distance <= BOMB_RADIUS + p.radius && p.position.y < m.position.y + 1.8;
      burst(bomb.to, 0xff711e, { count: 26, speed: 4, up: 2 });
      ring(bomb.to, 0xff7130, { from: 0.2, to: BOMB_RADIUS, lifeTime: 0.4 });
      disposeMesh(bomb.mesh);
      state.bombs.splice(i, 1);
      // 先移除落地彈，再扣血；死亡監聽者會同步清空其餘彈體。
      if (hit) p.takeDamage(13);
      if (!p.alive || state.phase !== 'active') return true;
    }
    return state.bombs.length === 0;
  }
  const wave = state.wave;
  const previous = wave.radius;
  wave.radius += dt * WAVE_SPEED;
  setWaveRadius(wave.mesh, wave.radius);
  // 使用前後半徑掃過的區間，避免低幀率時震波穿過玩家卻沒有判定。
  const distance = Math.hypot(p.position.x - m.position.x, p.position.z - m.position.z);
  if (!wave.hit && distance + p.radius >= previous - WAVE_HALF_WIDTH && distance - p.radius <= wave.radius + WAVE_HALF_WIDTH) {
    wave.hit = true;
    if (p.position.y - m.zone.center.y < WAVE_HEIGHT) p.takeDamage(18);
    if (!p.alive || state.phase !== 'active') return true;
  }
  return wave.radius > wave.max;
}

export function updateBoss(m, dt, game) {
  if (!m.boss) {
    m.boss = { phase: 'idle', attack: '', timer: 1.5, nextAttack: 0, telegraphs: [], bombs: [], wave: null, history: [] };
  }
  m.position.y = m.zone.center.y;
  const state = m.boss;
  if (!m.alive || !game.player.alive || game.player.zone !== m.zone) {
    if (state.phase !== 'idle') clearBossAttack(m);
    if (m.alive) m.model.play('idle');
    return;
  }
  syncBossWeakness(m);
  if (state.phase === 'idle') {
    const target = Math.atan2(game.player.position.x - m.position.x, game.player.position.z - m.position.z);
    const diff = Math.atan2(Math.sin(target - m.object3D.rotation.y), Math.cos(target - m.object3D.rotation.y));
    m.object3D.rotation.y += THREE.MathUtils.clamp(diff, -dt * 0.85, dt * 0.85);
    state.timer -= dt;
    m.model.play('idle');
    if (state.timer <= 0) startAttack(m, game);
    return;
  }
  for (const telegraph of state.telegraphs) telegraph.material.opacity = 0.42 + Math.sin(game.time * 11) * 0.16;
  if (state.phase === 'windup') {
    state.timer -= dt;
    if (state.timer <= 0) releaseAttack(m, game);
    return;
  }
  if (updateActiveAttack(m, dt, game)) {
    clearBossAttack(m);
    state.timer = m.def.cooldown;
  }
}
