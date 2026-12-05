import * as THREE from 'three';

// 一般怪的攻擊演出只讀取狀態；傷害、命中角度與前搖仍由 combat/index 決定。
export const MONSTER_ATTACK_FX_LIMITS = Object.freeze({ attacks: 12, contacts: 8 });
const COLORS = Object.freeze({ skeleton: 0xff6837, flyer: 0x9be9ff, ghost: 0xb884ff, blob: 0x85d936 });
const SEGMENTS = 24, TAIL_POINTS = 10;
const vertexShader = `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`;
const fragmentShader = `uniform vec3 tint; uniform float opacity; varying vec2 vUv;
void main(){
  float edge=smoothstep(0.,.16,vUv.y)*(1.-smoothstep(.8,1.,vUv.y));
  float tip=smoothstep(0.,.05,vUv.x)*(1.-smoothstep(.88,1.,vUv.x));
  float core=pow(max(0.,1.-abs(vUv.y-.45)*2.),4.);
  gl_FragColor=vec4(mix(tint,vec3(1.),core*.36),opacity*edge*tip);
}`;

function material() {
  return new THREE.ShaderMaterial({ uniforms: { tint: { value: new THREE.Color() }, opacity: { value: 0 } },
    vertexShader, fragmentShader, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.NormalBlending, toneMapped: false });
}

function strip(name, segments = SEGMENTS) {
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array((segments + 1) * 6), uv = new Float32Array((segments + 1) * 4);
  const indices = new Uint16Array(segments * 6);
  for (let i = 0; i <= segments; i++) {
    uv.set([i / segments, 0, i / segments, 1], i * 4);
    if (i < segments) indices.set([i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3], i * 6);
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  const mesh = new THREE.Mesh(geometry, material());
  mesh.name = name; mesh.frustumCulled = false; mesh.visible = false;
  return mesh;
}

function paint(mesh, color, opacity) {
  mesh.visible = opacity > 0.003;
  mesh.material.uniforms.tint.value.setHex(color);
  mesh.material.uniforms.opacity.value = Math.max(0, opacity);
}

function pair(mesh, i, x, y, z, dx, dy, dz) {
  const p = mesh.geometry.attributes.position.array, at = i * 6;
  p[at] = x - dx; p[at + 1] = y - dy; p[at + 2] = z - dz;
  p[at + 3] = x + dx; p[at + 4] = y + dy; p[at + 5] = z + dz;
}
function upload(mesh) { mesh.geometry.attributes.position.needsUpdate = true; }

// 同一組固定頂點可畫斜刃、翼緣與環，不在攻擊或 update 裡建立幾何。
function arc(mesh, radius, width, begin, span, height, bank = 0, teeth = 0, stretch = 1) {
  for (let i = 0; i <= SEGMENTS; i++) {
    const u = i / SEGMENTS, a = begin + u * span;
    const taper = Math.pow(Math.sin(Math.PI * u), 0.6);
    const w = width * taper * (1 + teeth * (i % 3 === 0 ? 1 : -0.2));
    const x = Math.sin(a), z = Math.cos(a), rise = Math.sin(bank);
    pair(mesh, i, x * radius, height + x * radius * rise, z * radius * stretch,
      x * w * Math.cos(bank), x * w * rise, z * w * stretch);
  }
  upload(mesh);
}

function claw(mesh, lane, reach, phase, height) {
  for (let i = 0; i <= SEGMENTS; i++) {
    const u = i / SEGMENTS, bend = Math.sin(u * Math.PI), w = 0.10 * bend;
    const x = lane * (0.25 + u * 0.24) + bend * (0.36 - phase * 0.5);
    pair(mesh, i, x, height + 0.7 - u * 0.9 + bend * 0.12, 0.24 + u * reach,
      w, w * (lane * 0.24 + 0.3), 0);
  }
  upload(mesh);
}

export function createMonsterAttackFx(game, { reducedMotion } = {}) {
  const media = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  const reduced = reducedMotion || (() => media?.matches === true);
  const root = new THREE.Group(); root.name = 'c-monster-attack-fx'; game.scene.add(root);
  const dotGeometry = new THREE.IcosahedronGeometry(1, 0), scratch = new THREE.Object3D();
  let attackCursor = 0, contactCursor = 0, terminal = false;
  const attacks = Array.from({ length: MONSTER_ATTACK_FX_LIMITS.attacks }, () => {
    const group = new THREE.Group(); group.name = 'c-monster-attack'; group.visible = false; root.add(group);
    const strokes = [strip('c-monster-stroke'), strip('c-monster-stroke'), strip('c-monster-stroke')];
    const ring = strip('c-monster-wave'), tail = strip('c-monster-dive-tail', TAIL_POINTS - 1);
    const drops = new THREE.InstancedMesh(dotGeometry, new THREE.MeshBasicMaterial({ color: 0xffffff,
      transparent: true, opacity: 0, depthWrite: false, toneMapped: false }), 6);
    drops.name = 'c-monster-splinters'; drops.frustumCulled = false; drops.visible = false;
    group.add(...strokes, ring, tail, drops);
    return { group, strokes, ring, tail, drops, monster: null, phase: '', age: 0, duration: 0,
      history: new Float32Array(TAIL_POINTS * 3), historyTime: 0, historyCount: 0, reduced: false };
  });
  const contacts = Array.from({ length: MONSTER_ATTACK_FX_LIMITS.contacts }, () => {
    const group = new THREE.Group(); group.name = 'c-monster-contact'; group.visible = false; root.add(group);
    const rays = strip('c-monster-contact-rays'), ring = strip('c-monster-contact-wave'); group.add(rays, ring);
    return { group, rays, ring, monster: null, age: 0, reduced: false };
  });

  function valid(m) {
    const p = game.player;
    return !terminal && m && Object.hasOwn(COLORS, m.type) && m.alive && !m.gone && p?.alive
      && m.zone === p.zone && Number.isFinite(m.position.x + m.position.y + m.position.z)
      && Math.hypot(m.position.x - p.position.x, m.position.z - p.position.z) <= 18;
  }
  function hide(slot) { slot.group.visible = false; slot.monster = null; }
  function clear(m) {
    for (const slot of attacks) if (!m || slot.monster === m) hide(slot);
    for (const slot of contacts) if (!m || slot.monster === m) hide(slot);
  }
  function acquire(m, phase, duration = 0) {
    if (!valid(m)) return null;
    let slot = attacks.find((s) => s.monster === m);
    if (!slot) slot = attacks[attackCursor++ % attacks.length];
    slot.monster = m; slot.phase = phase; slot.age = 0; slot.duration = Math.max(0.01, duration);
    slot.reduced = reduced(); slot.group.visible = true; slot.historyCount = 0; slot.historyTime = 0;
    slot.group.userData.monsterType = m.type; slot.group.userData.phase = phase;
    for (const mesh of slot.group.children) {
      mesh.visible = false; mesh.position.set(0, 0, 0); mesh.rotation.set(0, 0, 0); mesh.scale.set(1, 1, 1);
    }
    follow(slot); draw(slot); return slot;
  }
  function follow(slot) {
    slot.group.position.copy(slot.monster.position);
    slot.group.rotation.y = slot.monster.object3D.rotation.y;
  }
  function splinters(slot, progress, height, count, distance) {
    const { drops, reduced: quiet } = slot;
    drops.visible = !quiet && progress > 0 && progress < 1;
    if (!drops.visible) return;
    drops.count = count; drops.material.color.setHex(COLORS[slot.monster.type]); drops.material.opacity = 0.60 * (1 - progress);
    const slime = slot.monster.type === 'blob';
    for (let i = 0; i < count; i++) {
      const a = -1.2 + i * 2.4 / Math.max(1, count - 1), d = 0.3 + progress * distance;
      scratch.position.set(Math.sin(a) * d, height + Math.sin(progress * Math.PI) * (slime ? 0.45 : 0.22), Math.cos(a) * d);
      scratch.rotation.set(i * 0.6, a, progress * 2);
      const size = (slime ? 0.12 : 0.055) * (1 - progress * 0.7);
      scratch.scale.set(size, size * (slime ? 1.5 : 3), size); scratch.updateMatrix(); drops.setMatrixAt(i, scratch.matrix);
    }
    drops.instanceMatrix.needsUpdate = true;
  }
  function draw(slot) {
    const m = slot.monster, color = COLORS[m.type], quiet = slot.reduced;
    const height = Math.max(0, m.body?.position.y || 0), windup = slot.phase === 'windup';
    const t = windup ? 1 - Math.max(0, Math.min(1, m.timer / slot.duration)) : Math.min(1, slot.age / slot.duration);
    const fade = windup ? 0.18 + t * 0.18 : Math.pow(1 - t, 0.65) * 0.78;
    const opacity = fade * (quiet ? 0.36 : 1), reach = Math.min(2.1, m.def?.attackRange || 1.6);
    for (const stroke of slot.strokes) stroke.visible = false;
    slot.ring.visible = false; slot.drops.visible = false;
    if (m.type === 'skeleton') {
      const progress = windup ? -0.45 + t * 0.15 : t * 1.05;
      arc(slot.strokes[0], reach * 0.76, windup ? 0.055 : 0.16, -1.35 + progress, 1.8,
        0.9, 0.40, windup ? 0 : 0.3);
      paint(slot.strokes[0], color, opacity);
      if (!windup && !quiet) {
        arc(slot.strokes[1], reach * 0.8, 0.055, -1.58 + progress, 1.7, 0.91, 0.25);
        paint(slot.strokes[1], 0xffce80, opacity * 0.55);
        splinters(slot, t, 0.85, 4, 0.8);
      }
    } else if (m.type === 'ghost') {
      for (let lane = -1; lane <= 1; lane++) {
        if (quiet && lane !== 0) continue;
        claw(slot.strokes[lane + 1], lane, windup ? 0.55 + t * 0.35 : reach * (0.72 + t * 0.28), t, height + 0.3);
        paint(slot.strokes[lane + 1], color, opacity * (windup ? 0.6 : 1));
      }
      const r = windup ? 0.9 - t * 0.55 : 0.4 + t * 0.8;
      arc(slot.ring, r, 0.065, 0, Math.PI * 2, height + 0.52, 0.75);
      slot.ring.position.z = windup ? 0.15 : t * 0.4; paint(slot.ring, color, opacity * 0.5);
    } else if (m.type === 'blob') {
      const stretch = windup ? 0.8 - t * 0.34 : 0.55 + Math.sin(t * Math.PI) * 0.85;
      arc(slot.ring, windup ? 0.75 - t * 0.18 : 0.72, 0.07 + t * 0.045, 0, Math.PI * 2,
        0.14 + (windup ? t * 0.18 : Math.sin(t * Math.PI) * 0.3), 0, 0.16, stretch);
      slot.ring.position.z = windup ? -0.1 * t : t * 0.65; paint(slot.ring, color, opacity);
      if (!windup) {
        arc(slot.strokes[0], 0.7, 0.09, -1.2, 2.4, 0.38 + Math.sin(t * Math.PI) * 0.23, 0.12, 0, stretch);
        slot.strokes[0].position.z = t * 0.6; paint(slot.strokes[0], color, opacity * 0.5);
        splinters(slot, t, 0.18, 6, 1.1);
      }
    } else if (slot.phase === 'landing') {
      arc(slot.ring, 0.25 + t * 0.85, 0.065 * (1 - t), 0, Math.PI * 2, 0.055);
      paint(slot.ring, color, opacity * 0.65);
      splinters(slot, t, 0.08, 3, 0.7);
    } else {
      // 雙翼是俯衝方向的 V 形風刃，中央留空，不蓋住怪物本體。
      for (let side = 0; side < 2; side++) {
        if (quiet && side) continue;
        arc(slot.strokes[side], 0.72, windup ? 0.04 : 0.11, side ? 0.32 : -1.62, 1.30,
          height + 0.42, side ? -0.35 : 0.35, 0, windup ? 0.65 : 1.25);
        paint(slot.strokes[side], color, windup ? opacity * 0.7 : (quiet ? 0.20 : 0.56));
      }
    }
  }

  function swoopMove(m, dt = 1 / 60) {
    const slot = attacks.find((s) => s.monster === m && s.phase === 'swoop');
    if (!slot || !valid(m)) return;
    slot.historyTime += Math.max(0, dt);
    // 固定時間間隔取樣，避免低幀率下一格排一整串殘像。
    if (slot.historyCount === 0 || slot.historyTime >= 0.025) {
      const h = slot.history;
      h.copyWithin(3, 0, h.length - 3);
      h[0] = m.position.x; h[1] = m.position.y + m.body.position.y + 0.38; h[2] = m.position.z;
      slot.historyCount = Math.min(TAIL_POINTS, slot.historyCount + 1); slot.historyTime = 0;
    }
  }
  function drawTail(slot) {
    const { tail, history: h, group } = slot;
    tail.visible = slot.phase === 'swoop' && !slot.reduced && slot.historyCount > 1;
    if (!tail.visible) return;
    const yaw = group.rotation.y, c = Math.cos(yaw), s = Math.sin(yaw);
    for (let i = 0; i < TAIL_POINTS; i++) {
      const at = Math.min(i, slot.historyCount - 1) * 3, dx = h[at] - group.position.x, dz = h[at + 2] - group.position.z;
      const w = (1 - i / (TAIL_POINTS - 1)) * 0.16;
      pair(tail, i, c * dx - s * dz, h[at + 1] - group.position.y, s * dx + c * dz, w, 0.04 * w, 0);
    }
    upload(tail); paint(tail, COLORS.flyer, 0.42);
  }
  function contact(m, at) {
    if (!valid(m) || !at || !Number.isFinite(at.x + at.y + at.z)) return;
    const slot = contacts[contactCursor++ % contacts.length];
    slot.monster = m; slot.age = 0; slot.reduced = reduced(); slot.group.visible = true;
    slot.group.userData.monsterType = m.type; slot.group.userData.phase = 'contact';
    slot.group.position.set(at.x, at.y + 0.82, at.z); slot.group.rotation.y = m.object3D.rotation.y;
    drawContact(slot);
  }
  function drawContact(slot) {
    const t = Math.min(1, slot.age / 0.22), color = COLORS[slot.monster.type], quiet = slot.reduced;
    const fade = (1 - t) * (quiet ? 0.20 : 0.72), radius = 0.10 + t * (quiet ? 0.16 : 0.38);
    arc(slot.ring, radius, 0.035 * (1 - t), 0, Math.PI * 2, 0);
    slot.ring.rotation.x = Math.PI / 2; paint(slot.ring, color, fade * 0.45);
    for (let i = 0; i <= SEGMENTS; i++) {
      const a = i / SEGMENTS * Math.PI * 2, outer = i % 3 === 0 ? radius * 1.5 : radius * 0.46;
      pair(slot.rays, i, Math.sin(a) * outer, Math.cos(a) * outer, 0, Math.sin(a) * 0.025, Math.cos(a) * 0.025, 0);
    }
    upload(slot.rays); paint(slot.rays, color, quiet ? 0 : fade);
  }
  function update(dt) {
    if (!Number.isFinite(dt) || dt < 0) return;
    for (const slot of attacks) {
      if (!slot.monster) continue;
      if (!valid(slot.monster) || (slot.phase === 'windup' && slot.monster.state !== 'windup')
        || (slot.phase === 'swoop' && slot.monster.state !== 'swoop')) { hide(slot); continue; }
      slot.age += dt;
      if (slot.phase !== 'windup' && slot.phase !== 'swoop' && slot.age >= slot.duration) { hide(slot); continue; }
      follow(slot); draw(slot); drawTail(slot);
    }
    for (const slot of contacts) {
      if (!slot.monster) continue;
      slot.age += dt;
      if (!valid(slot.monster) || slot.age >= 0.22) { hide(slot); continue; }
      drawContact(slot);
    }
  }
  return {
    windup: (m, duration) => acquire(m, 'windup', duration),
    swing: (m) => acquire(m, 'swing', m.type === 'ghost' ? 0.34 : 0.28),
    swoopStart(m) { const slot = acquire(m, 'swoop', 0.5); if (slot) swoopMove(m, 0); },
    swoopMove,
    swoopEnd: (m) => acquire(m, 'landing', 0.30),
    contact, update, clear,
    end() { terminal = true; clear(); },
  };
}
