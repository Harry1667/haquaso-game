// 投射物的大輪廓與殘像只讀飛行位置，不參與瞄準、碰撞、速度或傷害。
import * as THREE from 'three';

export const PROJECTILE_SPECTACLE_LIMITS = Object.freeze({ heads: 16, echoes: 32 });
const FORWARD = new THREE.Vector3(0, 0, 1);
const LOBBED = new Set(['explode', 'burn', 'dud', 'trap']);

export function projectileVisualKind(weapon) {
  if (LOBBED.has(weapon.effect)) return 'lob';
  if (weapon.attackStyle === 'magic') return 'magic';
  if (weapon.hold === 'gun') return 'gun';
  if (weapon.hold === 'bow' || weapon.attackAnim === 'attack_bow') return 'bow';
  return 'throw';
}

function ribbonGeometry(strips, steps, point) {
  const positions = [], uv = [], indices = [];
  for (let strip = 0; strip < strips; strip += 1) {
    const offset = positions.length / 3;
    for (let i = 0; i <= steps; i += 1) {
      for (let edge = 0; edge < 2; edge += 1) {
        positions.push(...point(strip, i / steps, edge));
        uv.push(i / steps, edge);
      }
      if (i < steps) {
        const n = offset + i * 2;
        indices.push(n, n + 1, n + 2, n + 1, n + 3, n + 2);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices); geometry.computeBoundingSphere();
  return geometry;
}

function makeGeometries() {
  // 四道向外彎出的刀翼，中間留洞讓原武器圖保持清楚。
  const blade = ribbonGeometry(4, 16, (blade, t, edge) => {
    const radius = 0.38 + t * 1.42;
    const width = Math.sin(Math.PI * t) * 0.24 + 0.008;
    const angle = blade * Math.PI / 2 + t * 0.78 + (edge ? width : -width);
    return [Math.cos(angle) * radius, Math.sin(angle) * radius, 0];
  });
  const arc = (radius, count, coverage) => ribbonGeometry(count, 12, (part, t, edge) => {
    const angle = (part + t * coverage) * Math.PI * 2 / count;
    const r = radius + (edge ? 0.026 : -0.026);
    return [Math.cos(angle) * r, Math.sin(angle) * r, 0];
  });
  const inner = arc(1.12, 4, 0.72), outer = arc(1.98, 8, 0.57);
  const streaks = ribbonGeometry(6, 1, (part, t, edge) => {
    const angle = part / 6 * Math.PI * 2 + (edge ? 0.015 : -0.015);
    const r = 0.72 + (1 - t) * 0.55;
    return [Math.cos(angle) * r, Math.sin(angle) * r, -0.25 - (1 - t) * 2.2];
  });
  const spear = ribbonGeometry(2, 2, (plane, t, edge) => {
    const width = Math.sin(Math.PI * t) * 0.07 * (edge ? 1 : -1);
    return plane ? [0, width, -1.5 + t * 2] : [width, 0, -1.5 + t * 2];
  });
  const points = [];
  for (let i = 0; i <= 48; i += 1) {
    const t = i / 48, angle = t * Math.PI * 3.2, radius = 0.24 + t * 0.44;
    points.push(new THREE.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, -0.18 - t * 2.5));
  }
  return { blade, inner, outer, streaks, spear,
    helix: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 64, 0.035, 4, false),
    core: new THREE.IcosahedronGeometry(0.24, 1) };
}

function glowMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { tint: { value: new THREE.Color() }, opacity: { value: 0 } },
    vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform vec3 tint;uniform float opacity;varying vec2 vUv;
      void main(){float edge=1.-abs(vUv.y*2.-1.);float tip=sin(vUv.x*3.14159);
      gl_FragColor=vec4(mix(tint,vec3(1.),pow(edge,8.)*.6),(.28+.72*edge)*(.25+.75*tip)*opacity);
      #include <colorspace_fragment>
      }`,
  });
}

const basic = () => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false,
  side: THREE.DoubleSide, blending: THREE.AdditiveBlending, opacity: 0 });

export function createProjectileSpectacle(game) {
  const preference = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const reduced = () => Boolean(preference?.matches);
  const root = new THREE.Group(); root.name = 'c-projectile-spectacle'; game.scene.add(root);
  const geometry = makeGeometries(), slots = [], echoes = [];
  let nextHead = 0, nextEcho = 0;
  const direction = new THREE.Vector3();

  for (let i = 0; i < PROJECTILE_SPECTACLE_LIMITS.heads; i += 1) {
    const head = new THREE.Group(); head.name = 'c-projectile-head'; head.visible = false; root.add(head);
    const wind = glowMaterial(), rim = basic(), coreMaterial = basic(), muzzleMaterial = basic();
    const blade = new THREE.Mesh(geometry.blade, wind); blade.name = 'c-wind-four-blade';
    const inner = new THREE.Mesh(geometry.inner, rim); inner.name = 'c-wind-inner-ring';
    const outer = new THREE.Mesh(geometry.outer, rim); outer.name = 'c-wind-outer-ring';
    const streaks = new THREE.Mesh(geometry.streaks, wind); streaks.name = 'c-flight-wind-cuts';
    const helixA = new THREE.Mesh(geometry.helix, rim); helixA.name = 'c-comet-helix-a';
    const helixB = new THREE.Mesh(geometry.helix, wind); helixB.name = 'c-comet-helix-b';
    const core = new THREE.Mesh(geometry.core, coreMaterial); core.name = 'c-comet-core';
    const spear = new THREE.Mesh(geometry.spear, coreMaterial); spear.name = 'c-flight-speed-tip';
    head.add(blade, inner, outer, streaks, helixA, helixB, core, spear);
    head.traverse((node) => { node.renderOrder = 10; });
    const muzzle = new THREE.Mesh(geometry.blade, muzzleMaterial);
    muzzle.name = 'c-flight-launch-flash'; muzzle.visible = false; muzzle.renderOrder = 10; root.add(muzzle);
    slots.push({ head, blade, inner, outer, streaks, helixA, helixB, core, spear, muzzle,
      wind, rim, coreMaterial, muzzleMaterial, generation: 0, active: false, fade: 0,
      age: 0, nextEcho: 0, kind: '', direction: new THREE.Vector3(0, 0, 1), primary: new THREE.Color() });
  }
  for (let i = 0; i < PROJECTILE_SPECTACLE_LIMITS.echoes; i += 1) {
    const mesh = new THREE.Mesh(geometry.blade, basic());
    mesh.name = 'c-flight-afterimage'; mesh.visible = false; mesh.renderOrder = 9; root.add(mesh);
    echoes.push({ mesh, age: 1, life: 0.24, scale: 1, aspect: 1, drift: new THREE.Vector3() });
  }

  function slotFor(handle) {
    if (!Number.isInteger(handle) || handle < 0) return null;
    const index = handle % slots.length, slot = slots[index];
    return slot.generation === Math.floor(handle / slots.length) ? slot : null;
  }

  function begin(weapon, at, flightDirection, primary, secondary = 0xffffff) {
    const index = nextHead; nextHead = (nextHead + 1) % slots.length;
    const slot = slots[index]; slot.generation += 1;
    slot.kind = projectileVisualKind(weapon); slot.head.userData.kind = slot.kind;
    slot.active = true; slot.fade = 1; slot.age = 0; slot.nextEcho = 0.045;
    slot.primary.set(primary); slot.wind.uniforms.tint.value.copy(slot.primary);
    slot.rim.color.set(secondary); slot.coreMaterial.color.set(secondary);
    slot.muzzleMaterial.color.copy(slot.primary);
    move(slot.generation * slots.length + index, at, flightDirection);
    slot.muzzle.position.copy(at); slot.muzzle.quaternion.copy(slot.head.quaternion);
    slot.muzzle.rotateZ(Math.PI / 4);
    slot.muzzle.visible = !reduced(); slot.head.visible = true;
    draw(slot);
    return slot.generation * slots.length + index;
  }

  function move(handle, at, flightDirection) {
    const slot = slotFor(handle); if (!slot || !slot.active) return;
    slot.head.position.copy(at);
    direction.copy(flightDirection);
    if (direction.lengthSq() > 0.00001) slot.direction.copy(direction).normalize();
    slot.head.quaternion.setFromUnitVectors(FORWARD, slot.direction);
  }

  function end(handle) {
    const slot = slotFor(handle); if (slot) slot.active = false;
  }

  function leaveEcho(slot) {
    const echo = echoes[nextEcho]; nextEcho = (nextEcho + 1) % echoes.length;
    echo.age = 0; echo.life = slot.kind === 'magic' ? 0.27 : 0.23;
    echo.mesh.geometry = slot.kind === 'throw' ? geometry.blade : geometry.outer;
    echo.mesh.position.copy(slot.head.position);
    echo.mesh.quaternion.copy(slot.head.quaternion); echo.mesh.rotateZ(slot.blade.rotation.z);
    echo.mesh.material.color.copy(slot.primary);
    echo.scale = slot.kind === 'throw' ? slot.head.scale.x * 0.92 : slot.kind === 'magic' ? 0.49 : 0.3;
    echo.aspect = slot.kind === 'throw' ? 0.56 : 1;
    echo.mesh.scale.set(echo.scale, echo.scale * echo.aspect, echo.scale); echo.mesh.visible = true;
    echo.drift.copy(slot.direction).multiplyScalar(-0.45);
  }

  function draw(slot) {
    const quiet = reduced(), throwing = slot.kind === 'throw', magic = slot.kind === 'magic';
    const gun = slot.kind === 'gun', bow = slot.kind === 'bow', lob = slot.kind === 'lob';
    const launch = Math.min(1, slot.age / 0.075);
    const open = 0.55 + launch * 0.45;
    const tail = slot.active ? 1 : 1 + (1 - slot.fade) * 0.18;
    const size = quiet ? throwing ? 0.52 : 0.65 : throwing ? 1.08 : magic ? 1.15 : 1;
    // 發射高度只有 1.25 公尺；風壓寬而扁，四刃仍完整露出地面，不抬高真正投射物。
    const scale = open * size * tail;
    slot.head.scale.set(scale, scale * (throwing ? 0.56 : 1), scale);
    slot.wind.uniforms.opacity.value = slot.fade * (quiet ? 0.22 : throwing ? 0.58 : magic ? 0.6 : 0.26);
    slot.rim.opacity = slot.fade * (quiet ? 0.22 : 0.7);
    slot.coreMaterial.opacity = slot.fade * (quiet ? 0.45 : 0.9);
    slot.blade.visible = throwing;
    slot.blade.rotation.z = quiet ? 0.15 : slot.age * 19;
    slot.inner.visible = throwing || magic || lob || bow;
    slot.outer.visible = !quiet && (throwing || magic || lob);
    slot.inner.rotation.z = quiet ? 0 : -slot.age * (magic ? 6 : 12);
    slot.outer.rotation.z = quiet ? 0 : slot.age * (magic ? 4 : 7);
    slot.inner.scale.setScalar(bow ? 0.22 : lob ? 0.52 : magic ? 0.64 : 1);
    slot.outer.scale.setScalar(lob ? 0.48 : magic ? 0.51 : 1);
    slot.inner.position.z = bow ? -0.55 : magic ? -0.08 : 0.04;
    slot.outer.position.z = magic ? -1.25 : -0.06;
    slot.streaks.visible = !quiet && !lob;
    slot.streaks.rotation.z = slot.age * (throwing ? -9 : 3);
    slot.streaks.scale.set(gun ? 0.21 : bow ? 0.33 : 1, gun ? 0.21 : bow ? 0.33 : 1, gun ? 0.55 : 1);
    slot.helixA.visible = slot.helixB.visible = magic && !quiet;
    slot.helixA.rotation.z = slot.age * 9; slot.helixB.rotation.z = slot.age * 9 + Math.PI;
    slot.core.visible = magic;
    slot.core.scale.set(1 + launch * 0.35, 1 + launch * 0.35, 1.8 + launch * 0.4);
    slot.core.rotation.z = quiet ? 0 : slot.age * 5;
    slot.spear.visible = gun || bow;
    slot.spear.scale.set(gun ? 1.35 : 1, gun ? 1.35 : 1, gun ? 0.65 : 1.2);
    const muzzleLife = gun ? 0.085 : 0.13;
    slot.muzzle.visible = !quiet && slot.age < muzzleLife && slot.active;
    slot.muzzle.scale.setScalar((gun ? 0.45 : magic ? 0.5 : 0.32) * (1 + slot.age * 3));
    slot.muzzleMaterial.opacity = Math.max(0, 1 - slot.age / muzzleLife) * (gun ? 0.7 : 0.4);
  }

  function update(dt) {
    for (const slot of slots) {
      if (slot.fade <= 0) continue;
      slot.age += dt;
      if (!slot.active) slot.fade = Math.max(0, slot.fade - dt / 0.18);
      slot.head.visible = slot.fade > 0;
      if (!slot.head.visible) { slot.muzzle.visible = false; continue; }
      draw(slot);
      if (slot.active && !reduced() && (slot.kind === 'throw' || slot.kind === 'magic' || slot.kind === 'lob') && slot.age >= slot.nextEcho) {
        leaveEcho(slot); slot.nextEcho = slot.age + (slot.kind === 'lob' ? 0.12 : 0.055);
      }
    }
    for (const echo of echoes) {
      if (!echo.mesh.visible) continue;
      echo.age += dt;
      if (reduced() || echo.age >= echo.life) { echo.mesh.visible = false; continue; }
      const fade = 1 - echo.age / echo.life;
      echo.mesh.material.opacity = fade * fade * 0.23;
      const scale = echo.scale * (1 + (1 - fade) * 0.14);
      echo.mesh.scale.set(scale, scale * echo.aspect, scale);
      echo.mesh.position.addScaledVector(echo.drift, dt);
    }
  }

  return { begin, move, end, update, root, get reducedMotion() { return reduced(); } };
}
