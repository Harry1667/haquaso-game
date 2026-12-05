// 近戰的主輪廓：寬刀光、錯時殘影、地面筆痕與重擊冠。只畫演出，不處理傷害。
import * as THREE from 'three';

export const MELEE_SPECTACLE_LIMIT = 8;
const ARC_STEPS = 40, CROWN_STEPS = 48, CRACK_RAYS = 9, CRACK_SEGMENTS = 3, ROCKS = 9;
const TAU = Math.PI * 2;
const clamp = (value) => Math.max(0, Math.min(1, value));
const ease = (value) => 1 - (1 - clamp(value)) ** 3;

function strip(steps) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array((steps + 1) * 6), 3).setUsage(THREE.DynamicDrawUsage));
  const uv = new Float32Array((steps + 1) * 4), indices = [];
  for (let i = 0; i <= steps; i++) {
    uv.set([i / steps, 0, i / steps, 1], i * 4);
    if (i < steps) { const n = i * 2; indices.push(n, n + 1, n + 2, n + 1, n + 3, n + 2); }
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geometry.setIndex(indices);
  return geometry;
}

function brushMaterial(ground = false) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: ground ? THREE.NormalBlending : THREE.AdditiveBlending,
    uniforms: { tint: { value: new THREE.Color() }, edge: { value: new THREE.Color() },
      opacity: { value: 0 }, shape: { value: 0 }, ground: { value: ground ? 1 : 0 } },
    vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform vec3 tint;uniform vec3 edge;uniform float opacity;uniform float shape;uniform float ground;varying vec2 vUv;
      void main(){float across=1.-abs(vUv.y*2.-1.);float taper=smoothstep(0.,.08,vUv.x)*(1.-smoothstep(.88,1.,vUv.x));
        float stroke=.68+.32*sin(vUv.x*63.+vUv.y*19.+sin(vUv.x*21.)*2.);
        float rim=smoothstep(.73,.96,vUv.y);float core=pow(across,7.);
        if(shape>2.5&&shape<3.5)stroke*=.65+.35*step(.22,fract(vUv.x*13.+vUv.y*2.));
        if(shape>6.5&&shape<7.5)stroke*=.6+.4*step(.18,fract(vUv.x*9.-vUv.y*3.));
        vec3 color=mix(tint,edge,rim*.9);float alpha=(.26+.74*pow(across,.55))*stroke*taper*opacity;
        if(ground>.5){color=mix(tint*.10,edge,core*.7);alpha=across*stroke*taper*opacity;}
        gl_FragColor=vec4(color,alpha);
        #include <colorspace_fragment>
      }`,
  });
}

function brushMesh(geometry, name, ground = false) {
  const mesh = new THREE.Mesh(geometry, brushMaterial(ground));
  mesh.name = name; mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = ground ? 7 : 10;
  return mesh;
}

export function createMeleeSpectacle({ parent, groundHeight, elementProfile, reducedMotion }) {
  const root = new THREE.Group(); root.name = 'c-melee-spectacle'; parent.add(root);
  const slots = [];
  let next = 0, sequence = 0;
  const ringGeometry = new THREE.RingGeometry(0.965, 1, 56);
  const rockGeometry = new THREE.TetrahedronGeometry(1, 0);
  const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), scale = new THREE.Vector3();
  const rotation = new THREE.Euler(), quaternion = new THREE.Quaternion();

  for (let i = 0; i < MELEE_SPECTACLE_LIMIT; i++) {
    const group = new THREE.Group(); group.name = 'c-melee-composition'; group.visible = false; root.add(group);
    const arcs = [];
    for (let j = 0; j < 3; j++) { const mesh = brushMesh(strip(ARC_STEPS), j ? 'c-blade-afterimage' : 'c-blade-crescent'); arcs.push(mesh); group.add(mesh); }
    const scar = brushMesh(strip(24), 'c-ground-brush', true);
    const crown = brushMesh(strip(CROWN_STEPS), 'c-smash-crown');
    const cracks = brushMesh(new THREE.BufferGeometry(), 'c-ground-fractures', true);
    cracks.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(CRACK_RAYS * CRACK_SEGMENTS * 18), 3).setUsage(THREE.DynamicDrawUsage));
    const uv = new Float32Array(CRACK_RAYS * CRACK_SEGMENTS * 12);
    for (let j = 0; j < CRACK_RAYS * CRACK_SEGMENTS; j++) uv.set([0, 0, 0, 1, 1, 0, 0, 1, 1, 1, 1, 0], j * 12);
    cracks.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const charge = new THREE.Mesh(ringGeometry, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    const wave = new THREE.Mesh(ringGeometry, charge.material.clone());
    charge.name = 'c-smash-charge'; wave.name = 'c-smash-wave'; charge.rotation.x = wave.rotation.x = -Math.PI / 2;
    charge.position.y = 0.05; wave.position.y = 0.045;
    const rocks = new THREE.InstancedMesh(rockGeometry, new THREE.MeshBasicMaterial({ color: 0x302b38, transparent: true, opacity: 0, depthWrite: false }), ROCKS);
    rocks.name = 'c-smash-silhouettes'; rocks.frustumCulled = false; rocks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(scar, crown, cracks, charge, wave, rocks);
    slots.push({ group, arcs, scar, crown, cracks, charge, wave, rocks, age: 0, life: 0, style: '', radius: 2.4, shape: 0, seed: 0, grounded: true, groundMarks: true });
  }

  function floorAt(slot, x, z) {
    const angle = slot.group.rotation.y, c = Math.cos(angle), s = Math.sin(angle);
    const y = groundHeight(slot.group.position.x + x * c + z * s, slot.group.position.z - x * s + z * c);
    if (!Number.isFinite(y)) { slot.groundMarks = false; return 0.025; }
    return y - slot.group.position.y + 0.035;
  }

  function groundBrush(slot) {
    const p = slot.scar.geometry.attributes.position;
    for (let i = 0; i <= 24; i++) {
      const u = i / 24, x = (u - 0.5) * 3.8, z = 1.45 + Math.sin(u * Math.PI) * 0.75;
      const width = 0.045 + Math.sin(u * Math.PI) * 0.055;
      p.setXYZ(i * 2, x, floorAt(slot, x, z - width), z - width);
      p.setXYZ(i * 2 + 1, x, floorAt(slot, x, z + width), z + width);
    }
    p.needsUpdate = true;
  }

  function groundCracks(slot) {
    const p = slot.cracks.geometry.attributes.position;
    let vertex = 0;
    for (let ray = 0; ray < CRACK_RAYS; ray++) {
      const angle = ray / CRACK_RAYS * TAU + Math.sin(ray * 4.3 + slot.seed) * 0.13;
      const dx = Math.sin(angle), dz = Math.cos(angle), reach = 2.2 + 0.65 * Math.sin(ray * 1.7 + slot.seed);
      for (let section = 0; section < CRACK_SEGMENTS; section++) {
        const t0 = section / CRACK_SEGMENTS, t1 = (section + 1) / CRACK_SEGMENTS;
        const r0 = 0.4 + t0 * reach, r1 = 0.4 + t1 * reach;
        const n0 = Math.sin(ray * 3 + section * 2.1) * 0.12, n1 = Math.sin(ray * 3 + (section + 1) * 2.1) * 0.12;
        const x0 = dx * r0 + dz * n0, z0 = dz * r0 - dx * n0;
        const x1 = dx * r1 + dz * n1, z1 = dz * r1 - dx * n1;
        const width = 0.065 * (1 - t0 * 0.55);
        // 每段裂線是原池中的兩個三角形，只有生成時寫入座標。
        for (let corner = 0; corner < 6; corner++) {
          const end = corner === 2 || corner === 4 || corner === 5;
          const side = corner === 1 || corner === 3 || corner === 4 ? 1 : -1;
          const x = (end ? x1 : x0) + dz * width * side, z = (end ? z1 : z0) - dx * width * side;
          p.setXYZ(vertex++, x, floorAt(slot, x, z), z);
        }
      }
    }
    p.needsUpdate = true;
  }

  function attack(weapon, origin, facing) {
    if (!origin || !facing || ![origin.x, origin.y, origin.z, facing.x, facing.z].every(Number.isFinite)) return;
    if (!['slash', 'smash'].includes(weapon?.attackStyle) || weapon.id === 'fist' || weapon.effect === 'heal') return;
    const slot = slots[next]; next = (next + 1) % slots.length;
    slot.style = weapon.attackStyle; slot.seed = ++sequence; slot.age = 0; slot.life = slot.style === 'slash' ? 0.68 : 0.76;
    slot.radius = 2.3 + Math.min(0.6, Math.max(0, weapon.reach || 0)); slot.grounded = true; slot.groundMarks = true;
    const entry = elementProfile(weapon.element); slot.shape = entry.shape;
    slot.group.position.copy(origin); slot.group.rotation.y = Math.atan2(facing.x, facing.z);
    if (slot.style === 'smash') {
      slot.group.position.x += Math.sin(slot.group.rotation.y) * 1.75;
      slot.group.position.z += Math.cos(slot.group.rotation.y) * 1.75;
      const floor = groundHeight(slot.group.position.x, slot.group.position.z);
      if (Number.isFinite(floor)) slot.group.position.y = floor;
      else { slot.grounded = false; slot.groundMarks = false; }
    }
    slot.group.visible = true; slot.group.userData.kind = slot.style; slot.group.userData.element = entry.key;
    for (const child of slot.group.children) child.visible = false;
    for (const mesh of [...slot.arcs, slot.scar, slot.crown, slot.cracks]) {
      mesh.material.uniforms.tint.value.copy(entry.primary); mesh.material.uniforms.edge.value.copy(entry.secondary);
      mesh.material.uniforms.shape.value = entry.shape; mesh.material.uniforms.opacity.value = 0;
    }
    slot.charge.material.color.copy(entry.secondary); slot.wave.material.color.copy(entry.primary);
    slot.rocks.material.color.copy(entry.primary).multiplyScalar(0.12);
    if (slot.style === 'slash') groundBrush(slot); else groundCracks(slot);
  }

  function slash(slot, reduced) {
    slot.group.userData.phase = slot.age < 0.18 ? 'sweep' : 'afterimage';
    for (let echo = 0; echo < slot.arcs.length; echo++) {
      const mesh = slot.arcs[echo], age = slot.age - echo * 0.055;
      mesh.visible = age > 0 && age < 0.42 && (!reduced || echo === 0);
      if (!mesh.visible) continue;
      const t = clamp(age / 0.42), head = reduced ? 0.68 : ease(age / 0.23);
      const span = (reduced ? 1.15 : 2.25) * Math.min(1, age / 0.045);
      // 沿刃寬傾斜，背後相機也看得到刀面；只改高度，不擴大水平攻擊範圍。
      const bank = reduced ? 0 : Math.tan((echo === 0 ? 25 : echo === 1 ? 18 : 31) * Math.PI / 180);
      const p = mesh.geometry.attributes.position;
      for (let i = 0; i <= ARC_STEPS; i++) {
        const u = i / ARC_STEPS, angle = -1.25 + head * 2.65 - (1 - u) * span - echo * 0.055;
        const taper = Math.sin(Math.PI * u) ** 0.65;
        let teeth = 0;
        if (slot.shape === 1) teeth = Math.sin(u * 27 + age * 4) * 0.11;
        else if (slot.shape === 2 || slot.shape === 4) teeth = Math.sin(u * 12 - age * 5) * 0.055;
        else if (slot.shape === 3) teeth = (Math.floor(u * 15) % 2 ? 0.09 : -0.09);
        else if (slot.shape === 5) teeth = Math.sin(u * 32) * 0.06;
        else if (slot.shape === 7) teeth = Math.abs((u * 12 % 1) * 2 - 1) * 0.13;
        const width = (reduced ? 0.22 : slot.shape === 6 ? 0.48 : 0.67) * taper;
        for (let edge = 0; edge < 2; edge++) {
          const r = slot.radius + (edge ? teeth : -width) + echo * 0.07;
          p.setXYZ(i * 2 + edge, Math.sin(angle) * r,
            1.12 + Math.sin(angle) * (reduced ? 0.38 : 0.55) + (r - slot.radius) * bank
              + (reduced ? edge * 0.10 : 0) - echo * 0.10, Math.cos(angle) * r);
        }
      }
      p.needsUpdate = true;
      mesh.material.uniforms.opacity.value = (1 - t) ** 0.65 * (reduced ? 0.30 : echo === 0 ? 0.76 : echo === 1 ? 0.32 : 0.17);
    }
    slot.scar.visible = slot.groundMarks && slot.age > 0.07;
    slot.scar.material.uniforms.opacity.value = (1 - slot.age / slot.life) * (reduced ? 0.25 : 0.72);
  }

  function smash(slot, reduced) {
    const anticipation = 0.065, t = clamp((slot.age - anticipation) / (slot.life - anticipation));
    const gathering = slot.age < anticipation;
    slot.group.userData.phase = gathering ? 'gather' : t < 0.36 ? 'impact' : 'settle';
    slot.charge.visible = gathering && slot.grounded;
    slot.charge.scale.setScalar(1.55 - clamp(slot.age / anticipation) * 0.95);
    slot.charge.material.opacity = reduced ? 0.22 : 0.6;
    slot.wave.visible = !gathering && slot.grounded;
    slot.wave.scale.setScalar(reduced ? 1.4 : 0.65 + ease(t) * 2.4);
    slot.wave.material.opacity = (1 - t) ** 2 * (reduced ? 0.24 : 0.7);
    slot.cracks.visible = !gathering && slot.groundMarks;
    slot.cracks.material.uniforms.opacity.value = (1 - t) ** 0.7 * (reduced ? 0.28 : 0.85);
    slot.crown.visible = !gathering && !reduced && slot.grounded;
    slot.rocks.visible = !gathering && !reduced && slot.grounded;
    if (gathering || reduced || !slot.grounded) return;
    const bloom = ease(t * 5), p = slot.crown.geometry.attributes.position;
    for (let i = 0; i <= CROWN_STEPS; i++) {
      const u = i / CROWN_STEPS, angle = u * TAU;
      const spike = Math.max(0, Math.cos(angle * (slot.shape === 7 ? 12 : 9))) ** 3;
      const radius = 0.7 + bloom * 1.05 + t * 0.45;
      p.setXYZ(i * 2, Math.sin(angle) * radius * 0.72, 0.035, Math.cos(angle) * radius * 0.72);
      p.setXYZ(i * 2 + 1, Math.sin(angle) * (radius + spike * 0.24),
        (0.18 + spike * (slot.shape === 1 ? 1.05 : 0.82)) * bloom * (1 - t), Math.cos(angle) * (radius + spike * 0.24));
    }
    p.needsUpdate = true; slot.crown.material.uniforms.opacity.value = (1 - t) ** 1.4 * 0.65;
    for (let i = 0; i < ROCKS; i++) {
      const angle = i / ROCKS * TAU + slot.seed * 0.27, distance = 0.45 + t * (1.3 + i % 3 * 0.3);
      position.set(Math.sin(angle) * distance, 0.06 + Math.sin(t * Math.PI) * (0.9 + i % 3 * 0.19) * (1 - t), Math.cos(angle) * distance);
      const size = (0.09 + i % 4 * 0.035) * (1 - t * 0.6);
      scale.set(size, size * (1.3 + i % 2 * 0.5), size * 0.8);
      rotation.set(t * (3 + i), angle + t * 2, i + t * 4); quaternion.setFromEuler(rotation);
      matrix.compose(position, quaternion, scale); slot.rocks.setMatrixAt(i, matrix);
    }
    slot.rocks.instanceMatrix.needsUpdate = true; slot.rocks.material.opacity = (1 - t) * 0.85;
  }

  function update(dt) {
    if (!Number.isFinite(dt) || dt < 0) return;
    const reduced = reducedMotion();
    for (const slot of slots) {
      if (!slot.group.visible) continue;
      slot.age += dt;
      if (slot.age >= slot.life) { slot.group.visible = false; continue; }
      if (slot.style === 'slash') slash(slot, reduced); else smash(slot, reduced);
    }
  }
  return { attack, update };
}
