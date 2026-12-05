// 六種武器各自的輪廓、飛行路徑與終擊。只建立一次幾何，更新只調整固定節點。
import * as THREE from 'three';

const TAU = Math.PI * 2, Z = new THREE.Vector3(0, 0, 1);
const clamp = (v) => Math.max(0, Math.min(1, v));
const ease = (v) => { const t = clamp(v); return t * t * (3 - 2 * t); };
const pulse = (t, start, length) => Math.sin(clamp((t - start) / length) * Math.PI);

export function finisherKind(weapon = {}) {
  if (weapon.attackStyle === 'magic') return 'magic';
  if (weapon.attackStyle === 'smash') return 'smash';
  if (weapon.attackStyle !== 'shoot') return 'slash';
  if (weapon.hold === 'gun') return 'gun';
  if (weapon.hold === 'bow' || weapon.attackAnim === 'attack_bow') return 'bow';
  return 'throw';
}

function ribbon(parts, steps, point) {
  const positions = [], indices = [];
  for (let part = 0; part < parts; part += 1) {
    const first = positions.length / 3;
    for (let n = 0; n <= steps; n += 1) {
      positions.push(...point(part, n / steps, 0), ...point(part, n / steps, 1));
      if (n < steps) { const i = first + n * 2; indices.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); }
    }
  }
  const result = new THREE.BufferGeometry();
  result.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  result.setIndex(indices); result.computeBoundingSphere(); return result;
}

export function createFinisherProfile({ stage, focus, kind, color, cinematic, geometry, material }) {
  const group = new THREE.Group(); group.name = `c-finisher-profile-${kind}`; group.position.copy(focus); stage.add(group);
  if (!cinematic) group.scale.setScalar(0.45);
  const glow = (tint = color, opacity = 1) => material(new THREE.MeshBasicMaterial({ color: tint, opacity,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false, toneMapped: false }));
  const solid = (tint) => material(new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: 1,
    depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false }));
  const box = geometry(new THREE.BoxGeometry(1, 1, 1));
  const delta = new THREE.Vector3(), middle = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  const meshes = [], instanced = [];
  function mesh(name, geo, mat, parent = group) {
    const node = new THREE.Mesh(geo, mat); node.name = `c-finisher-${name}`; parent.add(node); meshes.push(node); return node;
  }
  function line(node, from, to, width = 0.035) {
    delta.subVectors(to, from); const length = delta.length();
    middle.copy(from).add(to).multiplyScalar(0.5); node.position.copy(middle);
    if (length > 0.0001) node.quaternion.setFromUnitVectors(Z, delta.multiplyScalar(1 / length));
    node.scale.set(width, width, length);
  }
  function arc(radius, width, start = 0, span = TAU, segments = 72) {
    return geometry(ribbon(1, segments, (_, t, edge) => {
      const angle = start + t * span, r = radius + (edge ? width : -width);
      return [Math.cos(angle) * r, Math.sin(angle) * r, 0];
    }));
  }
  function set(node, opacity) { node.visible = opacity > 0.001; node.material.opacity = Math.max(0, opacity); }
  const direction = new THREE.Vector3(1, 0, -0.45).normalize();
  const entry = new THREE.Vector3(-2.9, -0.05, 1.45);
  let animate, impactBackground;

  if (kind === 'slash') {
    const bladeGeo = geometry(ribbon(1, 44, (_, t, edge) => {
      const angle = -1.1 + t * 2.2, radius = 3.4 + (edge ? Math.sin(Math.PI * t) * 0.65 : 0);
      return [Math.sin(angle) * radius, Math.cos(angle) * radius - 2.1, 0];
    }));
    const arcs = [0, 1].map((i) => {
      const node = mesh(`katana-crescent-${i}`, bladeGeo, glow()); node.rotation.z = i ? -0.78 : 0.66; return node;
    });
    const seam = mesh('katana-final-seam', box, glow(0xf6fbff)); seam.rotation.z = -0.16;
    const edge = mesh('katana-final-edge', box, glow()); edge.rotation.z = -0.16;
    const fractureGeo = geometry(ribbon(1, 5, (_, t, side) => {
      const x = 0.65 + t * 6.8, center = Math.sin(t * 17) * 0.15 * t;
      return [x, center + (side ? 1 : -1) * Math.sin(Math.PI * t) * (0.12 + t * 0.32), 0];
    }));
    const shards = [];
    for (let i = 0; i < 14; i += 1) {
      const backing = mesh(`katana-fracture-edge-${i}`, fractureGeo, glow());
      const blade = mesh(`katana-fracture-dark-${i}`, fractureGeo, solid(0x050710));
      const angle = i / 14 * TAU + Math.sin(i * 9) * 0.18;
      backing.rotation.z = blade.rotation.z = angle; backing.scale.y = 1.3;
      backing.position.z = -0.025; blade.position.z = 0.015;
      shards.push({ backing, blade, angle });
    }
    impactBackground = 'linear-gradient(171deg,transparent 48.8%,#fff 49.3%,#fff 50%,transparent 50.5%),rgba(2,3,8,.84)';
    animate = (t, charge, release, fade, camera) => {
      group.quaternion.copy(camera.quaternion);
      for (let i = 0; i < arcs.length; i += 1) {
        const p = (t - (0.67 + i * 0.13)) / 0.27;
        set(arcs[i], Math.sin(clamp(p) * Math.PI) * 0.85);
        arcs[i].scale.setScalar(0.7 + ease(p) * 0.5); arcs[i].position.x = -1.3 + ease(p) * 2.6;
      }
      const cut = t >= 1.03 ? (1 - ease(release / 0.8)) : 0;
      set(seam, cut); set(edge, cut * 0.8);
      seam.scale.set(17, 0.035 + cut * 0.02, 0.03); edge.scale.set(17.3, 0.14, 0.035);
      edge.position.z = -0.04;
      for (let i = 0; i < shards.length; i += 1) {
        const shard = shards[i], open = ease((release - 0.15) / 0.34);
        const split = t >= 1.18 ? (1 - ease((release - 0.6) / 0.48)) : 0;
        set(shard.blade, split * 0.98); set(shard.backing, split * 0.9);
        shard.blade.scale.x = shard.backing.scale.x = 0.15 + open * (0.65 + (i % 3) * 0.19);
        const distance = 0.55 + open * 0.45;
        shard.blade.position.x = shard.backing.position.x = Math.cos(shard.angle) * distance;
        shard.blade.position.y = shard.backing.position.y = Math.sin(shard.angle) * distance;
      }
    };
  } else if (kind === 'smash') {
    const hammer = new THREE.Group(); hammer.name = 'c-finisher-spectral-hammer'; group.add(hammer);
    const head = mesh('hammer-anvil-head', box, solid(0x202432), hammer); head.scale.set(2.3, 1, 1.3);
    const hot = mesh('hammer-head-hot-edge', box, glow(), hammer); hot.scale.set(2.4, 0.07, 1.38); hot.position.y = -0.48;
    const handle = mesh('hammer-handle', box, glow(0xeaf2ff), hammer); handle.position.y = 1.3; handle.scale.set(0.15, 2, 0.15);
    const fall = mesh('hammer-downstroke', box, glow()); fall.scale.set(0.15, 6, 0.15);
    const rings = [0, 1].map((i) => { const ring = mesh(`hammer-ground-ring-${i}`, arc(1, 0.055), glow()); ring.rotation.x = -Math.PI / 2; ring.position.y = -1.58 + i * 0.03; return ring; });
    const crackGeo = geometry(ribbon(8, 5, (i, t, side) => {
      const angle = i / 8 * TAU + Math.sin(t * 16 + i) * 0.12, r = 0.3 + t * 5.5;
      const width = (side ? 1 : -1) * (0.025 + t * 0.045);
      return [Math.cos(angle) * r - Math.sin(angle) * width, -1.55, Math.sin(angle) * r + Math.cos(angle) * width];
    }));
    const cracks = mesh('hammer-floor-fissures', crackGeo, glow());
    const slabGeo = geometry(new THREE.ConeGeometry(0.45, 2.6, 4));
    const slabs = Array.from({ length: 8 }, (_, i) => mesh(`hammer-raised-slab-${i}`, slabGeo, solid(i % 2 ? 0x532f24 : 0xa16637)));
    impactBackground = 'linear-gradient(90deg,transparent 47%,#fff5d6 49.7%,transparent 51%),linear-gradient(0deg,rgba(255,174,75,.3),transparent 60%),rgba(2,3,8,.8)';
    animate = (t, charge, release, fade) => {
      hammer.visible = t >= 0.34 && t < 1.26;
      hammer.position.set(0, t < 0.86 ? 2.5 + charge * 0.6 : 3.1 - ease((t - 0.86) / 0.17) * 4.15, 0);
      hammer.rotation.z = t < 0.86 ? -0.28 : -0.28 + ease((t - 0.86) / 0.17) * 0.28;
      set(fall, pulse(t, 0.87, 0.32) * 0.65); fall.position.y = 1.5;
      set(cracks, t >= 1.03 ? fade : 0);
      cracks.scale.setScalar(0.4 + ease(release / 0.32) * 0.6);
      for (let i = 0; i < rings.length; i += 1) {
        set(rings[i], t >= 1.03 ? (1 - ease((release - i * 0.08) / 0.8)) * 0.8 : 0);
        rings[i].scale.setScalar(0.5 + Math.max(0, release - i * 0.08) * 7);
      }
      for (let i = 0; i < slabs.length; i += 1) {
        const slab = slabs[i], angle = i / slabs.length * TAU, r = 1.15 + release * 2.1;
        set(slab, t >= 1.03 ? fade : 0); slab.position.set(Math.cos(angle) * r, -1.55 + Math.sin(clamp(release / 0.85) * Math.PI) * (1.5 + i % 3 * 0.35), Math.sin(angle) * r);
        slab.rotation.set(release * (i % 2 ? 1 : -1), angle, release * 0.7); slab.scale.setScalar(0.55 + i % 3 * 0.22);
      }
    };
  } else if (kind === 'throw') {
    const bladeGeo = geometry(ribbon(4, 20, (i, t, side) => {
      const angle = i * Math.PI / 2 + t * 0.85 + (side ? 1 : -1) * Math.sin(Math.PI * t) * 0.22;
      const radius = 0.3 + t * 2.2; return [Math.cos(angle) * radius, Math.sin(angle) * radius, 0];
    }));
    const rotor = mesh('throw-four-wind-blades', bladeGeo, glow());
    const rotorCore = mesh('throw-four-white-edges', bladeGeo, glow(0xe9fff2)); rotorCore.scale.setScalar(0.8);
    const trackGeo = arc(2.9, 0.055, -0.4, Math.PI * 1.65);
    const trackA = mesh('throw-orbit-path-a', trackGeo, glow()), trackB = mesh('throw-orbit-path-b', trackGeo, glow());
    trackA.rotation.x = 0.8; trackB.rotation.y = 1.1;
    const echoes = Array.from({ length: 4 }, (_, i) => mesh(`throw-rotor-echo-${i}`, bladeGeo, glow()));
    const finalRing = mesh('throw-cut-open-ring', arc(2.2, 0.12, 0.3, Math.PI * 1.7), glow());
    impactBackground = 'conic-gradient(from 35deg at 50% 50%,transparent 0deg 87deg,#effff4 89deg 91deg,transparent 93deg 177deg,#effff4 179deg 181deg,transparent 183deg 267deg,#effff4 269deg 271deg,transparent 273deg),rgba(2,5,8,.8)';
    animate = (t, charge, release, fade, camera) => {
      const orbit = ease((t - 0.67) / 0.36), angle = orbit * Math.PI * 3.4 - 1.8;
      const radius = t < 1.03 ? 2.6 - orbit * 1.9 : release * 5;
      rotor.position.set(Math.cos(angle) * radius, Math.sin(angle) * radius * 0.6, Math.sin(angle * 0.5) * 1.5);
      rotor.rotation.set(0.25, 0.3, t * 25); rotorCore.position.copy(rotor.position); rotorCore.quaternion.copy(rotor.quaternion);
      set(rotor, t >= 0.34 ? t < 1.03 ? 0.3 + charge * 0.6 : fade : 0); set(rotorCore, rotor.material.opacity * 0.7);
      for (let i = 0; i < echoes.length; i += 1) {
        const e = echoes[i], turn = angle - 0.28 * (i + 1);
        e.position.set(Math.cos(turn) * radius, Math.sin(turn) * radius * 0.6, Math.sin(turn * 0.5) * 1.5);
        e.rotation.set(0.25, 0.3, t * 25 - i * 0.35); e.scale.setScalar(1 - i * 0.09);
        set(e, t >= 0.67 && t < 1.55 ? (0.3 - i * 0.05) * fade : 0);
      }
      set(trackA, t >= 0.67 ? fade * 0.5 : charge * 0.1); set(trackB, t >= 0.8 ? fade * 0.45 : 0);
      trackA.rotation.z = t * 2; trackB.rotation.z = -t * 2.5;
      finalRing.quaternion.copy(camera.quaternion); finalRing.rotateZ(-release * 3);
      finalRing.scale.setScalar(0.5 + release * 2.7); set(finalRing, t >= 1.03 ? fade * 0.85 : 0);
    };
  } else if (kind === 'magic') {
    const glyphGeo = geometry(ribbon(6, 1, (i, t, side) => {
      const angle = (i + t) / 6 * TAU, r = side ? 2.3 : 2.25;
      return [Math.cos(angle) * r, Math.sin(angle) * r, 0];
    }));
    const glyphA = mesh('magic-hex-seal-a', glyphGeo, glow()), glyphB = mesh('magic-hex-seal-b', glyphGeo, glow());
    glyphA.rotation.x = 0.3; glyphB.rotation.y = 0.6;
    const ring = mesh('magic-sigil-orbit', arc(2.65, 0.035), glow(0xe9e5ff));
    const core = mesh('magic-collapse-core', geometry(new THREE.OctahedronGeometry(0.65, 0)), solid(0x0b0718));
    const crystalGeo = geometry(new THREE.OctahedronGeometry(0.28, 0));
    const crystals = Array.from({ length: 6 }, (_, i) => mesh(`magic-converging-crystal-${i}`, crystalGeo, glow()));
    const column = mesh('magic-vertical-verdict', geometry(new THREE.CylinderGeometry(0.18, 0.38, 9, 12, 1, true)), glow(0xf2eaff));
    const pillarEdge = mesh('magic-column-halo', geometry(new THREE.CylinderGeometry(0.48, 0.75, 8, 12, 1, true)), glow());
    const shards = Array.from({ length: 6 }, (_, i) => mesh(`magic-broken-sigil-${i}`, arc(2, 0.085, i / 6 * TAU, TAU / 9, 8), glow()));
    impactBackground = 'linear-gradient(90deg,transparent 48%,#f3ebff 49.5%,#f3ebff 50.5%,transparent 52%),rgba(4,2,10,.84)';
    animate = (t, charge, release, fade) => {
      const converge = t < 1.03 ? 1 - ease((t - 0.8) / 0.23) : 0;
      set(glyphA, t < 1.03 ? charge * 0.9 : 0); set(glyphB, t < 1.03 ? charge * 0.8 : 0);
      glyphA.rotation.z = t * 1.2; glyphB.rotation.z = -t * 1.6;
      glyphA.scale.setScalar(0.45 + converge * 0.55); glyphB.scale.setScalar(0.8 + converge * 0.55);
      ring.rotation.set(0.7, 0.3, t * 0.5); ring.scale.setScalar(0.4 + converge * 0.6); set(ring, t < 1.03 ? charge * 0.65 : 0);
      set(core, t >= 0.34 && t < 1.18 ? 0.95 : 0); core.scale.setScalar(t < 1.03 ? 0.2 + charge * 0.8 : Math.max(0, 1 - release * 7));
      for (let i = 0; i < crystals.length; i += 1) {
        const angle = i / 6 * TAU + t * 0.5;
        crystals[i].position.set(Math.cos(angle) * converge * 2.2, Math.sin(angle) * converge * 2.2, 0);
        crystals[i].rotation.set(t, t * 0.5, angle); crystals[i].scale.set(0.8, 2, 0.8);
        set(crystals[i], t < 1.03 ? charge : 0);
        const s = shards[i]; s.position.y = release * (i % 2 ? 2 : -2); s.rotation.y = release * 0.8; s.rotation.z = release * (i % 2 ? -1 : 1);
        s.scale.setScalar(1 + release * 1.8); set(s, t >= 1.03 ? fade * 0.85 : 0);
      }
      const beam = t >= 1.03 ? 1 - ease(release / 0.75) : 0;
      set(column, beam * 0.8); set(pillarEdge, beam * 0.3); column.position.y = pillarEdge.position.y = 1.1;
      column.scale.y = pillarEdge.scale.y = 0.1 + ease(release / 0.09) * 0.9;
    };
  } else if (kind === 'bow') {
    const limb = mesh('bow-full-draw-limbs', arc(1.6, 0.07, -Math.PI / 2, Math.PI), glow());
    limb.position.copy(entry); limb.rotation.y = -0.42;
    const strings = [0, 1].map((i) => mesh(`bow-taut-string-${i}`, box, glow(0xedfff2)));
    const shaftGeo = geometry(ribbon(2, 2, (plane, t, side) => {
      const width = (side ? 1 : -1) * Math.sin(Math.PI * t) * 0.18;
      return plane ? [0, width, -4 + t * 4] : [width, 0, -4 + t * 4];
    }));
    const arrow = mesh('bow-single-piercing-arrow', shaftGeo, glow(0xf1fff6)); arrow.quaternion.setFromUnitVectors(Z, direction);
    const ghosts = [-1, 1].map((i) => { const node = mesh(`bow-converging-arrow-${i}`, shaftGeo, glow()); node.quaternion.copy(arrow.quaternion); return node; });
    const tunnel = [0, 1, 2].map((i) => { const node = mesh(`bow-coaxial-pressure-ring-${i}`, arc(0.7, 0.035), glow()); node.quaternion.setFromUnitVectors(Z, direction); return node; });
    const puncture = mesh('bow-exit-cross', box, glow()); puncture.quaternion.setFromUnitVectors(Z, direction);
    impactBackground = 'linear-gradient(165deg,transparent 49%,#f4fff8 49.7%,#f4fff8 50.3%,transparent 51%),rgba(2,6,5,.8)';
    animate = (t, charge, release, fade) => {
      const travel = ease((t - 0.79) / 0.24), alive = t >= 0.34;
      set(limb, t < 1.03 ? charge * 0.9 : (1 - ease(release / 0.3)) * 0.5);
      for (let i = 0; i < 2; i += 1) {
        a.copy(entry); a.y += i ? 1.6 : -1.6;
        b.copy(entry); b.x -= charge * 0.75 * (t < 0.85 ? 1 : 1 - travel);
        line(strings[i], a, b, 0.027); set(strings[i], t < 1.08 ? charge * 0.9 : 0);
      }
      arrow.position.copy(entry).multiplyScalar(1 - travel);
      if (t >= 1.03) arrow.position.addScaledVector(direction, release * 10);
      set(arrow, alive && t < 1.65 ? t < 1.03 ? charge : fade : 0);
      arrow.scale.set(t < 1.03 ? 0.6 : 0.9, t < 1.03 ? 0.6 : 0.9, 0.6 + travel * 0.8);
      for (let i = 0; i < ghosts.length; i += 1) {
        ghosts[i].position.copy(arrow.position); ghosts[i].position.y += (i ? 1 : -1) * (1 - travel) * 0.8;
        ghosts[i].scale.setScalar(0.65); set(ghosts[i], t >= 0.55 && t < 1.03 ? (1 - travel) * 0.7 : 0);
      }
      for (let i = 0; i < tunnel.length; i += 1) {
        tunnel[i].position.copy(direction).multiplyScalar(-0.2 + i * 1.7 + release * 2);
        tunnel[i].scale.setScalar(0.5 + release * 1.5); set(tunnel[i], t >= 1.03 ? fade * (0.85 - i * 0.18) : 0);
      }
      puncture.scale.set(0.07, 0.07, 15); set(puncture, t >= 1.03 ? (1 - ease(release / 0.55)) * 0.75 : 0);
    };
  } else {
    const reticle = mesh('gun-converging-reticle', arc(1.15, 0.025), glow());
    const ticks = Array.from({ length: 4 }, (_, i) => mesh(`gun-reticle-tick-${i}`, box, glow()));
    const tracks = Array.from({ length: 3 }, (_, i) => mesh(`gun-precision-tracer-${i}`, box, glow(i === 2 ? 0xf8fcff : color)));
    const flashes = Array.from({ length: 3 }, (_, i) => mesh(`gun-impact-spark-${i}`, geometry(new THREE.ConeGeometry(0.24, 1.4, 4)), glow()));
    const hole = mesh('gun-final-puncture', geometry(new THREE.CircleGeometry(0.32, 24)), solid(0x03050b));
    const rim = mesh('gun-puncture-rim', arc(0.35, 0.035), glow(0xffe8ba));
    const casings = Array.from({ length: 5 }, (_, i) => mesh(`gun-ejected-casing-${i}`, box, solid(0xd0a76f)));
    impactBackground = 'radial-gradient(ellipse at 54% 49%,#020409 0 2%,#f6f2dc 2.2% 2.7%,transparent 3%),rgba(2,4,8,.78)';
    animate = (t, charge, release, fade, camera) => {
      reticle.quaternion.copy(camera.quaternion); reticle.scale.setScalar(2.1 - charge * 1.25); set(reticle, t >= 0.34 && t < 1.03 ? charge * 0.7 : 0);
      for (let i = 0; i < ticks.length; i += 1) {
        const angle = i / 4 * TAU;
        ticks[i].position.set(Math.cos(angle) * (2 - charge * 1.2), Math.sin(angle) * (2 - charge * 1.2), 0);
        ticks[i].rotation.z = angle; ticks[i].scale.set(0.4, 0.025, 0.025); set(ticks[i], reticle.material.opacity);
      }
      for (let i = 0; i < tracks.length; i += 1) {
        const start = [0.69, 0.84, 1.03][i], p = (t - start) / 0.16;
        a.copy(entry); a.y += (i - 1) * 0.24; b.copy(direction).multiplyScalar(i === 2 ? 8 : 4); b.y += (i - 1) * 0.24;
        line(tracks[i], a, b, i === 2 ? 0.085 : 0.038); set(tracks[i], p >= 0 && p < 1 ? 1 - p : 0);
        flashes[i].position.set(0, (i - 1) * 0.24, 0); flashes[i].rotation.z = 0.6 + i * 1.9;
        flashes[i].scale.setScalar(0.5 + clamp(p) * 0.8); set(flashes[i], p >= 0 && p < 1 ? 1 - p : 0);
      }
      hole.quaternion.copy(camera.quaternion); rim.quaternion.copy(camera.quaternion); rim.position.z = 0.02;
      set(hole, t >= 1.03 ? fade : 0); set(rim, t >= 1.03 ? fade * 0.9 : 0);
      for (let i = 0; i < casings.length; i += 1) {
        const age = Math.max(0, t - (0.7 + i * 0.07));
        casings[i].position.set(entry.x - age * (1 + i * 0.2), -0.3 + age * 2.5 - age * age * 4, entry.z + age * 1.8);
        casings[i].rotation.set(age * 5, age * 3, i); casings[i].scale.set(0.055, 0.12, 0.055);
        set(casings[i], t >= 0.7 + i * 0.07 ? fade : 0);
      }
    };
  }
  // 一般擊殺的局部降級仍使用同武器輪廓，只把時間映到相同的六段設計。
  return { group, impactBackground, instanced,
    update(t, camera) {
      const charge = clamp((t - 0.34) / 0.69), release = Math.max(0, t - 1.03);
      const fade = 1 - ease(release / 1.05);
      animate(t, charge, release, fade, camera);
    },
  };
}
