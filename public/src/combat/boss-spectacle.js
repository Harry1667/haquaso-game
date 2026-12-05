// 熔渣魔的演出只讀攻擊位置；固定池不參與預警、碰撞、傷害或招式時間。
import * as THREE from 'three';

export const BOSS_SPECTACLE_LIMITS = Object.freeze({ bombs: 3, impacts: 6, trailPoints: 14, embers: 18, ridges: 32 });
const FORWARD = new THREE.Vector3(0, 0, 1);
const TAU = Math.PI * 2;

function ribbon(strips, steps, point) {
  const positions = [], indices = [];
  for (let s = 0; s < strips; s += 1) {
    const first = positions.length / 3;
    for (let n = 0; n <= steps; n += 1) {
      positions.push(...point(s, n / steps, 0), ...point(s, n / steps, 1));
      if (n < steps) {
        const i = first + n * 2;
        indices.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices); geometry.computeBoundingSphere();
  return geometry;
}

function material(color, opacity = 1) {
  return new THREE.MeshBasicMaterial({ color, opacity, transparent: true, depthWrite: false,
    side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false });
}

function makeGeometry() {
  const flames = ribbon(5, 12, (s, t, edge) => {
    const angle = s / 5 * TAU + Math.sin(t * 9 + s) * 0.2 + (edge ? 1 : -1) * (1 - t) * 0.2;
    const radius = Math.sin(Math.PI * (0.2 + t * 0.8)) * (0.38 + t * 0.5);
    return [Math.cos(angle) * radius, Math.sin(angle) * radius, 0.2 - t * 2.8];
  });
  const cracks = ribbon(10, 4, (s, t, edge) => {
    const angle = s / 10 * TAU + Math.sin(t * 18 + s) * 0.08;
    const r = 0.2 + t * 2.15, width = (edge ? 1 : -1) * 0.055 * (1 - t * 0.7);
    return [Math.sin(angle) * r + Math.cos(angle) * width, 0.035, Math.cos(angle) * r - Math.sin(angle) * width];
  });
  const column = ribbon(7, 8, (s, t, edge) => {
    // 寬火舌保留中空輪廓；細線在遊戲視角下會縮成幾根看不見的針。
    const angle = s / 7 * TAU + t * 0.65 + (edge ? 1 : -1) * 0.34 * (1 - t);
    const radius = (0.3 + Math.sin(Math.PI * t) * 0.95) * (1 - t * 0.55);
    return [Math.sin(angle) * radius, t * (s % 2 ? 2.7 : 3.8), Math.cos(angle) * radius];
  });
  const sweep = ribbon(1, 48, (_, t, edge) => {
    const angle = -Math.PI / 3 + t * Math.PI * 2 / 3;
    const radius = edge ? 7 : 5.65 + Math.sin(Math.PI * t) * 0.6;
    return [Math.sin(angle) * radius, Math.sin(Math.PI * t) * 0.14, Math.cos(angle) * radius];
  });
  return { flames, cracks, column, sweep, ring: new THREE.RingGeometry(0.86, 1, 64),
    core: new THREE.IcosahedronGeometry(0.42, 1), ridge: new THREE.OctahedronGeometry(1, 0) };
}

// 距離採真正落點／環前緣；跨層與空中遠離地面時不傳遞震動。
export function bossImpactShakeAmount(game, at, zone, strength, reach = 14, waveRadius = 0) {
  const p = game.player;
  if (!p?.alive || !p.position || p.zone !== zone || Math.abs(p.position.y - zone.center.y) > 4) return 0;
  const distance = Math.abs(Math.hypot(p.position.x - at.x, p.position.z - at.z) - waveRadius);
  return Math.min(0.75, strength) * Math.max(0, 1 - distance / reach) ** 1.6;
}

export function createBossSpectacle(game, { shake = () => {} } = {}) {
  const preference = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const reduced = () => Boolean(preference?.matches);
  const geometry = makeGeometry(), bombs = [], impacts = [];
  const root = new THREE.Group(); root.name = 'c-boss-spectacle'; game.scene.add(root);
  const dummy = new THREE.Object3D(), direction = new THREE.Vector3(), impactAt = new THREE.Vector3();
  let nextBomb = 0, nextImpact = 0;

  function mesh(geo, mat, parent, name) {
    const node = new THREE.Mesh(geo, mat); node.name = name; node.renderOrder = 5;
    parent.add(node); return node;
  }
  for (let i = 0; i < BOSS_SPECTACLE_LIMITS.bombs; i += 1) {
    const head = new THREE.Group(); head.name = 'c-boss-fireball'; head.visible = false; root.add(head);
    const white = material(0xffe7a2), orange = material(0xff6a0a, 0.68), red = material(0xe83207, 0.65);
    const core = mesh(geometry.core, white, head, 'c-boss-fireball-core'); core.scale.setScalar(0.75);
    const shell = mesh(geometry.core, orange, head, 'c-boss-fireball-shell'); shell.scale.set(1.55, 1.55, 1.8);
    const flame = mesh(geometry.flames, red, head, 'c-boss-fireball-flames');
    const inner = mesh(geometry.flames, orange, head, 'c-boss-fireball-inner-flames'); inner.scale.set(0.6, 0.6, 0.8);
    const trailGeometry = ribbon(2, BOSS_SPECTACLE_LIMITS.trailPoints - 1, () => [0, 0, 0]);
    trailGeometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
    const trail = mesh(trailGeometry, material(0xff6c16, 0.42), root, 'c-boss-fireball-tail');
    trail.visible = false; trail.frustumCulled = false;
    bombs.push({ head, core, shell, flame, inner, trail, white, orange, red,
      points: new Float32Array(BOSS_SPECTACLE_LIMITS.trailPoints * 3), generation: 0, active: false,
      age: 0, fade: 0, zone: null });
  }
  for (let i = 0; i < BOSS_SPECTACLE_LIMITS.impacts; i += 1) {
    const group = new THREE.Group(); group.name = 'c-boss-ground-impact'; group.visible = false; root.add(group);
    const rim = mesh(geometry.ring, material(0xffb044), group, 'c-boss-impact-ring'); rim.rotation.x = -Math.PI / 2;
    const cracks = mesh(geometry.cracks, material(0xff4f13, 0.8), group, 'c-boss-impact-cracks');
    const pillar = mesh(geometry.column, material(0xff6b16, 0.8), group, 'c-boss-impact-flame-column');
    // 橙色火舌作實體色面，亮邊／餘燼仍加色，避免整團被地板洗成細黃線。
    pillar.material.blending = THREE.NormalBlending;
    const embers = new THREE.InstancedMesh(geometry.ridge, material(0xffbb59), BOSS_SPECTACLE_LIMITS.embers);
    embers.name = 'c-boss-impact-embers'; embers.frustumCulled = false; group.add(embers);
    impacts.push({ group, rim, cracks, pillar, embers, age: 1, life: 0.7, scale: 1, zone: null });
  }
  const slapRoot = new THREE.Group(); slapRoot.name = 'c-boss-slap-sweep'; slapRoot.visible = false; root.add(slapRoot);
  const slapArc = mesh(geometry.sweep, material(0xff6618, 0.75), slapRoot, 'c-boss-slap-wide-arc');
  const slapEdge = mesh(geometry.sweep, material(0xffd17d, 0.85), slapRoot, 'c-boss-slap-hot-edge');
  slapEdge.scale.set(0.97, 1, 0.97); slapEdge.position.y = 0.04;
  const slapState = { age: 1, zone: null, yaw: 0 };

  const waveRoot = new THREE.Group(); waveRoot.name = 'c-boss-wave-spectacle'; waveRoot.visible = false; root.add(waveRoot);
  // 前緣維持固定寬度／低於可跳過的高度，熔渣在危險環後面，避免擋住預警。
  const waveGeometry = ribbon(1, 96, (_, t, edge) => [Math.cos(t * TAU), edge * 0.28, Math.sin(t * TAU)]);
  waveGeometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
  const crest = mesh(waveGeometry, material(0xffa934, 0.55), waveRoot, 'c-boss-wave-crest'); crest.frustumCulled = false;
  const cracks = mesh(geometry.cracks, material(0xff541b, 0.6), waveRoot, 'c-boss-wave-ground-cracks');
  const ridges = new THREE.InstancedMesh(geometry.ridge, material(0xc94b18, 0.8), BOSS_SPECTACLE_LIMITS.ridges);
  ridges.name = 'c-boss-wave-slag-ridges'; ridges.frustumCulled = false; waveRoot.add(ridges);
  const wave = { radius: 0, age: 0, fade: 0, active: false, zone: null, shook: false };

  function shakeAt(at, zone, strength, reach = 14, radius = 0) {
    if (reduced()) return;
    const amount = bossImpactShakeAmount(game, at, zone, strength, reach, radius);
    if (amount < 0.015) return;
    direction.set(game.player.position.x - at.x, 0.25, game.player.position.z - at.z).normalize();
    shake(amount, direction);
  }
  function bombSlot(handle) {
    if (!Number.isInteger(handle) || handle < 0) return null;
    const slot = bombs[handle % bombs.length];
    return slot.generation === Math.floor(handle / bombs.length) ? slot : null;
  }
  function updateTrail(slot) {
    const p = slot.points, attr = slot.trail.geometry.attributes.position;
    const count = BOSS_SPECTACLE_LIMITS.trailPoints;
    for (let plane = 0; plane < 2; plane += 1) for (let n = 0; n < count; n += 1) {
      const at = n * 3, next = Math.min(count - 1, n + 1) * 3;
      const dx = p[at] - p[next], dz = p[at + 2] - p[next + 2];
      const length = Math.hypot(dx, dz) || 1;
      const width = (1 - n / (count - 1)) * 0.3;
      for (let side = 0; side < 2; side += 1) {
        const sign = side ? 1 : -1;
        attr.setXYZ((plane * count + n) * 2 + side,
          p[at] + (plane ? 0 : dz / length * width * sign),
          p[at + 1] + (plane ? width * sign : 0),
          p[at + 2] - (plane ? 0 : dx / length * width * sign));
      }
    }
    attr.needsUpdate = true;
  }
  function beginBomb(at, flightDirection, zone) {
    const slot = bombs[nextBomb], index = nextBomb;
    nextBomb = (nextBomb + 1) % bombs.length; slot.generation += 1;
    slot.active = true; slot.age = 0; slot.fade = 0; slot.zone = zone;
    slot.head.position.copy(at); slot.head.visible = true;
    direction.copy(flightDirection).normalize();
    if (direction.lengthSq() < 0.001) direction.copy(FORWARD);
    slot.head.quaternion.setFromUnitVectors(FORWARD, direction);
    for (let n = 0; n < slot.points.length; n += 3) {
      slot.points[n] = at.x; slot.points[n + 1] = at.y; slot.points[n + 2] = at.z;
    }
    slot.trail.visible = !reduced(); slot.trail.material.opacity = 0.42; updateTrail(slot);
    update(0);
    return slot.generation * bombs.length + index;
  }
  function moveBomb(handle, at, flightDirection) {
    const slot = bombSlot(handle); if (!slot?.active) return;
    slot.head.position.copy(at); direction.copy(flightDirection).normalize();
    if (direction.lengthSq() > 0.001) slot.head.quaternion.setFromUnitVectors(FORWARD, direction);
    slot.points.copyWithin(3, 0, slot.points.length - 3);
    slot.points[0] = at.x; slot.points[1] = at.y; slot.points[2] = at.z;
    updateTrail(slot);
  }
  function groundImpact(at, zone, scale) {
    const slot = impacts[nextImpact]; nextImpact = (nextImpact + 1) % impacts.length;
    slot.age = 0; slot.zone = zone; slot.scale = scale;
    slot.group.position.set(at.x, zone.center.y + 0.09, at.z); slot.group.visible = true;
    slot.group.rotation.y = nextImpact * 0.73;
    updateImpact(slot);
  }
  function impactBomb(handle, at, zone) {
    const slot = bombSlot(handle); if (!slot?.active) return;
    slot.active = false; slot.head.visible = false; slot.fade = 0.24;
    groundImpact(at, zone, 1); shakeAt(at, zone, 0.74);
  }
  function slap(at, yaw, zone) {
    slapState.age = 0; slapState.yaw = yaw; slapState.zone = zone;
    slapRoot.position.set(at.x, zone.center.y + 1.1, at.z); slapRoot.rotation.set(0, yaw, 0);
    slapRoot.visible = !reduced(); slapRoot.scale.setScalar(0.78);
    slapArc.material.opacity = 0.75; slapEdge.material.opacity = 0.85;
    impactAt.set(at.x + Math.sin(yaw) * 4, zone.center.y + 0.1, at.z + Math.cos(yaw) * 4);
    groundImpact(impactAt, zone, 1.35); shakeAt(impactAt, zone, 0.64);
  }
  function beginWave(at, radius, zone) {
    wave.age = 0; wave.fade = 0; wave.active = true; wave.zone = zone; wave.shook = false;
    waveRoot.position.set(at.x, zone.center.y + 0.065, at.z); waveRoot.visible = true;
    moveWave(radius); shakeAt(at, zone, 0.34, 10); update(0);
  }
  function moveWave(radius) {
    if (!wave.active) return;
    wave.radius = radius;
    const attr = crest.geometry.attributes.position;
    for (let n = 0; n <= 96; n += 1) {
      const angle = n / 96 * TAU;
      const height = reduced() ? 0.1 : 0.28 + Math.sin(n * 1.7) * 0.09;
      attr.setXYZ(n * 2, Math.cos(angle) * (radius - 0.18), 0, Math.sin(angle) * (radius - 0.18));
      attr.setXYZ(n * 2 + 1, Math.cos(angle) * (radius - 0.1), height, Math.sin(angle) * (radius - 0.1));
    }
    attr.needsUpdate = true;
    // 玩家真正接近環前緣才給一次定向震動，遠方持續擴張不搖整個畫面。
    if (!wave.shook && bossImpactShakeAmount(game, waveRoot.position, wave.zone, 1, 1.4, radius) > 0.15) {
      wave.shook = true; shakeAt(waveRoot.position, wave.zone, 0.32, 2, radius);
    }
  }
  function updateImpact(slot) {
    const t = Math.min(1, slot.age / slot.life), calm = reduced();
    const scale = slot.scale * (calm ? 0.75 : 1);
    slot.rim.scale.setScalar((0.32 + Math.min(1, t / 0.48) * 1.85) * scale);
    slot.rim.material.opacity = (1 - t) ** 2 * (calm ? 0.32 : 0.85);
    slot.cracks.visible = !calm; slot.cracks.scale.setScalar(scale);
    slot.cracks.material.opacity = Math.sin(Math.PI * Math.min(1, t + 0.15)) * 0.7;
    slot.pillar.visible = !calm;
    slot.pillar.scale.set(scale * (0.6 + t * 0.7), scale * (0.15 + Math.sin(Math.PI * Math.min(1, t / 0.75))), scale * (0.6 + t * 0.7));
    slot.pillar.material.opacity = Math.max(0, 1 - t / 0.78) * 0.9;
    slot.embers.visible = !calm; slot.embers.material.opacity = (1 - t) * 0.85;
    if (!calm) {
      for (let n = 0; n < BOSS_SPECTACLE_LIMITS.embers; n += 1) {
        const angle = n / BOSS_SPECTACLE_LIMITS.embers * TAU;
        const distance = t * (0.8 + n % 4 * 0.23) * scale;
        dummy.position.set(Math.sin(angle) * distance, Math.max(0.02, slot.age * (4 + n % 5) - 7 * slot.age ** 2), Math.cos(angle) * distance);
        dummy.rotation.set(n + t * 5, angle, t * 3);
        dummy.scale.set(0.055 * (1 - t), 0.22 * (1 - t), 0.055 * (1 - t));
        dummy.updateMatrix(); slot.embers.setMatrixAt(n, dummy.matrix);
      }
      slot.embers.instanceMatrix.needsUpdate = true;
    }
  }
  function update(dt) {
    if (!Number.isFinite(dt) || dt < 0 || game.paused) return;
    const calm = reduced();
    for (const slot of bombs) {
      if (!slot.active && slot.fade <= 0) continue;
      if (!game.player?.alive || game.player.zone !== slot.zone) { slot.active = false; slot.fade = 0; slot.head.visible = slot.trail.visible = false; continue; }
      slot.age += dt;
      slot.flame.visible = slot.inner.visible = !calm;
      slot.head.scale.setScalar(calm ? 0.85 : 1);
      slot.shell.scale.setScalar(calm ? 1.25 : 1.5 + Math.sin(slot.age * 15) * 0.1);
      if (!calm) { slot.flame.rotation.z = slot.age * 2.5; slot.inner.rotation.z = -slot.age * 3.5; }
      slot.fade = Math.max(0, slot.fade - dt);
      slot.trail.visible = !calm && (slot.active || slot.fade > 0);
      slot.trail.material.opacity = (slot.active ? 0.42 : slot.fade / 0.24 * 0.42);
    }
    for (const slot of impacts) {
      if (!slot.group.visible) continue;
      slot.age += dt;
      if (slot.age >= slot.life || !game.player?.alive || game.player.zone !== slot.zone) { slot.group.visible = false; continue; }
      updateImpact(slot);
    }
    if (slapRoot.visible) {
      slapState.age += dt;
      const t = Math.min(1, slapState.age / 0.46);
      slapRoot.visible = !calm && t < 1 && game.player?.alive && game.player.zone === slapState.zone;
      slapRoot.scale.setScalar(0.78 + Math.min(1, t * 3) * 0.22);
      slapRoot.rotation.y = slapState.yaw + (t - 0.5) * 0.26;
      slapArc.material.opacity = (1 - t) * 0.7; slapEdge.material.opacity = (1 - t) ** 2 * 0.85;
    }
    if (waveRoot.visible) {
      wave.age += dt;
      if (!wave.active) wave.fade = Math.max(0, wave.fade - dt);
      const opacity = wave.active ? 1 : wave.fade / 0.3;
      waveRoot.visible = opacity > 0 && game.player?.alive && game.player.zone === wave.zone;
      crest.material.opacity = opacity * (calm ? 0.28 : 0.55);
      cracks.visible = ridges.visible = !calm;
      cracks.scale.setScalar(wave.radius / 1.9); cracks.material.opacity = opacity * 0.4;
      ridges.material.opacity = opacity * 0.8;
      if (!calm) {
        for (let n = 0; n < BOSS_SPECTACLE_LIMITS.ridges; n += 1) {
          const angle = n / BOSS_SPECTACLE_LIMITS.ridges * TAU;
          const r = Math.max(0, wave.radius - 0.4 - n % 3 * 0.13);
          const height = 0.18 + (n % 5) * 0.035;
          dummy.position.set(Math.cos(angle) * r, height * 0.45, Math.sin(angle) * r);
          dummy.rotation.set(0.1, -angle, 0.25);
          dummy.scale.set(0.12 + n % 3 * 0.035, height, 0.15);
          dummy.updateMatrix(); ridges.setMatrixAt(n, dummy.matrix);
        }
        ridges.instanceMatrix.needsUpdate = true;
      }
    }
  }
  function clear({ tails = false } = {}) {
    for (const slot of bombs) {
      slot.active = false; slot.head.visible = false;
      if (!tails) { slot.fade = 0; slot.trail.visible = false; }
    }
    wave.active = false; wave.fade = tails && waveRoot.visible ? 0.3 : 0;
    if (!tails) {
      waveRoot.visible = false; slapRoot.visible = false;
      for (const slot of impacts) slot.group.visible = false;
    }
  }
  for (const event of ['player:died', 'game:lost', 'game:won']) game.events?.on(event, () => clear());
  return { beginBomb, moveBomb, impactBomb, slap, beginWave, moveWave, update, clear, root,
    get reducedMotion() { return reduced(); } };
}
