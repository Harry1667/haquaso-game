// Boss 的三種近戰／投刃分鏡。所有形體只建立一次，姿態取絕對時間，不動來源角色。
import * as THREE from 'three';

const TAU = Math.PI * 2;
const clamp = (v) => Math.max(0, Math.min(1, v));
const ease = (v) => { const x = clamp(v); return x * x * (3 - 2 * x); };
const pulse = (t, at, life) => t >= at && t < at + life ? Math.sin((t - at) / life * Math.PI) : 0;
export const BOSS_MELEE_IMPACTS = Object.freeze({ slash: 4.25, smash: 4.3, throw: 4.4 });

function crescentGeometry(radius, width, start = -2.4, end = 2.4) {
  const vertices = [], indices = [];
  for (let i = 0; i <= 64; i++) {
    const u = i / 64, a = start + (end - start) * u, w = Math.sin(u * Math.PI) * width;
    for (const r of [radius - w, radius + w]) vertices.push(Math.cos(a) * r, Math.sin(a) * r, 0);
    if (i < 64) { const n = i * 2; indices.push(n, n + 1, n + 2, n + 1, n + 3, n + 2); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3)); g.setIndex(indices); return g;
}
function bladeGeometry() {
  const shape = new THREE.Shape(); shape.moveTo(0.25, 0.16); shape.lineTo(1.1, 0.62);
  shape.quadraticCurveTo(2.65, 0.76, 3.25, -0.4); shape.lineTo(1.24, 0.06); shape.lineTo(0.4, -0.18); shape.closePath();
  return new THREE.ShapeGeometry(shape, 12);
}
function fractureGeometry() {
  const p = [];
  for (let i = 0; i < 18; i++) {
    const a = i * 2.399963, r = 3.4 + i % 5 * 0.62, w = 0.07 + i % 3 * 0.035;
    p.push(Math.cos(a) * 0.4, Math.sin(a) * 0.4, 0,
      Math.cos(a + w) * r, Math.sin(a + w) * r, 0,
      Math.cos(a - w) * r * 0.76, Math.sin(a - w) * r * 0.76, 0);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); return g;
}
function jaggedFissureGeometry() {
  const points = [], index = [];
  for (let i = 0; i <= 12; i++) {
    const u = i / 12, x = Math.sin(i * 2.3) * 0.24, width = Math.sin(u * Math.PI) * (0.08 + i % 3 * 0.07);
    points.push(x - width, (u - 0.5) * 6, 0, x + width, (u - 0.5) * 6, 0);
    if (i < 12) { const n = i * 2; index.push(n, n + 1, n + 2, n + 1, n + 3, n + 2); }
  }
  const result = new THREE.BufferGeometry(); result.setAttribute('position', new THREE.Float32BufferAttribute(points, 3)); result.setIndex(index); return result;
}
function taperedCutGeometry() {
  const shape = new THREE.Shape(); shape.moveTo(-8, 0); shape.lineTo(-1.2, 0.11); shape.lineTo(2, 0.08);
  shape.lineTo(8, 0); shape.lineTo(1, -0.13); shape.lineTo(-2, -0.08); shape.closePath(); return new THREE.ShapeGeometry(shape);
}
function hammerFaceGeometry() {
  const shape = new THREE.Shape(); shape.moveTo(-1.8, -0.58); shape.lineTo(-1.48, -0.9); shape.lineTo(1.48, -0.9);
  shape.lineTo(1.8, -0.58); shape.lineTo(1.8, 0.58); shape.lineTo(1.48, 0.9); shape.lineTo(-1.48, 0.9); shape.lineTo(-1.8, 0.58); shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 1.1, bevelEnabled: true, bevelSize: 0.13, bevelThickness: 0.13, bevelSegments: 1, steps: 1 }); geo.translate(0, 0, -0.55); return geo;
}

function poseBones(hero) {
  const bones = new Map(), rotation = new THREE.Quaternion(), euler = new THREE.Euler();
  hero?.traverse((node) => { if (node.isBone) bones.set(node.name, { node, base: node.quaternion.clone() }); });
  return {
    reset() { for (const b of bones.values()) b.node.quaternion.copy(b.base); },
    turn(name, x = 0, y = 0, z = 0) {
      const b = bones.get(name); if (!b) return;
      rotation.setFromEuler(euler.set(x, y, z)); b.node.quaternion.copy(b.base).multiply(rotation);
    },
  };
}

export function createBossMeleeFinisher({ kind, stage, foe, hero, weaponClose, focus, geometry, material, setEnvironment }) {
  const group = new THREE.Group(); group.name = `c-boss-${kind}-scene`; stage.add(group);
  const nodes = [], bones = poseBones(hero);
  let portraitLayout = false;
  const color = kind === 'slash' ? 0xff526b : kind === 'smash' ? 0xffc56d : 0x8effe5;
  function make(name, geo, tint = color, opacity = 1, additive = true, parent = group) {
    const mat = material(new THREE.MeshBasicMaterial({ color: tint, opacity, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, side: THREE.DoubleSide, fog: false, toneMapped: false }));
    const mesh = new THREE.Mesh(geo, mat); mesh.name = `c-boss-${kind}-${name}`; mesh.frustumCulled = false; parent.add(mesh); nodes.push(mesh); return mesh;
  }
  const box = geometry(new THREE.BoxGeometry(1, 1, 1));
  const arcGeo = geometry(crescentGeometry(2.4, 0.26));
  const arc = [], edges = [], shapes = [], speedCuts = [];
  let giant, rotor, fracture, seam, seamEdge, shadow, floorCut;
  if (kind === 'slash') {
    const edgeGeo = geometry(crescentGeometry(2.4, 0.07));
    for (let i = 0; i < 3; i++) {
      const mesh = make(`crossing-cut-${i}`, arcGeo, i === 1 ? 0xeefaff : color); mesh.position.copy(focus); arc.push(mesh);
      const edge = make(`crossing-bright-edge-${i}`, edgeGeo, 0xf7e9f4); edge.position.copy(focus); edge.position.z += 0.015; edges.push(edge);
    }
    fracture = make('long-black-fractures', geometry(fractureGeometry()), 0x07070c, 1, false); fracture.position.copy(focus); fracture.position.z += 0.2;
    const cutGeometry = geometry(taperedCutGeometry());
    seam = make('horizon-sever', cutGeometry, color); seam.position.copy(focus);
    seamEdge = make('horizon-bright-edge', cutGeometry, 0xffedf5); seamEdge.position.copy(focus); seamEdge.position.z += 0.025;
    floorCut = make('ground-sever', box, color); floorCut.position.set(focus.x, 0.035, focus.z); floorCut.scale.set(15, 0.02, 0.08);
    const fissureGeo = geometry(jaggedFissureGeometry());
    for (let i = 0; i < 8; i++) {
      const pane = make(`jagged-world-fissure-${i}`, fissureGeo, i % 2 ? 0x14121c : 0x39323d, 1, false);
      pane.position.set((i % 4 - 1.5) * 3.7, 1 + Math.floor(i / 4) * 3.7, -3.9 - i % 3);
      pane.rotation.z = (i % 2 ? -1 : 1) * 0.32; pane.scale.set(0.55 + i % 3 * 0.3, 0.7 + i % 3 * 0.3, 1); shapes.push(pane);
    }
    for (let i = 0; i < 3; i++) speedCuts.push(make(`foreground-speed-cut-${i}`, cutGeometry, 0xffb3c5));
  } else if (kind === 'smash') {
    giant = new THREE.Group(); giant.name = 'c-boss-smash-colossal-hammer'; group.add(giant);
    const faceGeo = geometry(hammerFaceGeometry());
    make('hammer-face', faceGeo, 0x354858, 1, false, giant);
    const dark = make('hammer-face-inset', faceGeo, 0x182536, 1, false, giant); dark.scale.set(0.78, 0.72, 0.08); dark.position.z = 0.66;
    const handle = make('hammer-haft', box, 0x91806b, 1, false, giant); handle.scale.set(0.22, 4.5, 0.22); handle.position.y = -2.2;
    for (let i = 0; i < 4; i++) {
      const brace = make(`hammer-metal-clamp-${i}`, box, 0xbca470, 1, false, giant);
      brace.scale.set(0.17, 1.28, 0.18); brace.position.set((i < 2 ? -1 : 1) * 1.5, 0, i % 2 ? 0.68 : -0.68); brace.rotation.z = (i < 2 ? -1 : 1) * 0.08;
    }
    const bolt = new THREE.Shape(); bolt.moveTo(-0.25, 0.65); bolt.lineTo(0.34, 0.65); bolt.lineTo(0.02, 0.12); bolt.lineTo(0.37, 0.12); bolt.lineTo(-0.25, -0.68); bolt.lineTo(-0.04, -0.06); bolt.lineTo(-0.37, -0.06); bolt.closePath();
    const rune = make('hammer-thunder-inlay', geometry(new THREE.ShapeGeometry(bolt)), 0x5cd7ec, 0.7, true, giant); rune.position.z = 0.75;
    shadow = make('falling-hammer-shadow', box, 0x06070b, 0.8, false); shadow.rotation.x = -Math.PI / 2;
    for (let i = 0; i < 8; i++) shapes.push(make(`split-floor-plate-${i}`, box, i % 2 ? 0x594630 : 0xa17d40, 1, false));
    for (let i = 0; i < 3; i++) { const a = make(`compression-front-${i}`, geometry(crescentGeometry(2.8, 0.24, 0, TAU)), color); a.rotation.x = -Math.PI / 2; arc.push(a); }
  } else {
    rotor = new THREE.Group(); rotor.name = 'c-boss-throw-four-blade-rotor'; group.add(rotor);
    const blade = geometry(bladeGeometry());
    for (let i = 0; i < 4; i++) {
      const b = make(`wind-blade-${i}`, blade, i % 2 ? 0xe5fff4 : color, 0.88, true, rotor); b.rotation.z = i * Math.PI / 2;
    }
    const hoopGeo = geometry(new THREE.RingGeometry(2.62, 2.69, 80, 1, 0, Math.PI * 1.65));
    for (let i = 0; i < 2; i++) { const hoop = make(`counter-orbit-${i}`, hoopGeo, i ? 0xf3fff4 : color); arc.push(hoop); }
    for (let i = 0; i < 8; i++) {
      const a = make(`wind-corridor-${i}`, geometry(crescentGeometry(3 + i * 0.22, 0.08, -2.5, 2.5)), 0x5fb3a8, 0.7);
      a.position.set(0, 1.8, -i * 1.2); a.rotation.z = i * 0.55; shapes.push(a);
    }
    for (let i = 0; i < 4; i++) { const e = make(`curved-return-trail-${i}`, arcGeo, color); e.position.copy(focus); arc.push(e); }
  }
  const visible = (node, opacity = 1) => { node.visible = opacity > 0.002; if (node.material) node.material.opacity = opacity; };
  function phase(t) { return t < 0.95 ? 'portrait' : t < 2.45 ? 'domain' : t < 4.25 ? 'execution' : t < 4.95 ? 'weapon-impact' : t < 5.05 ? 'weapon-hold' : 'afterglow'; }
  function poseCamera(t, at, aim, aspect) {
    if (t >= 5.05) return undefined;
    const narrow = aspect < 0.8;
    portraitLayout = narrow;
    let fov = 48;
    if (t < 0.95) {
      const u = ease(t / 0.95); at.set(-1.15 + u * 0.3, 1.5 + u * 0.12, 3.9 - u * 0.45); aim.set(-1.0, 1.2, 1.0); fov = 35;
      if (kind === 'smash') { at.set(-2.5, 0.85, 3.9); aim.set(-1.0, 1.65, 0.9); fov = 42; }
      if (kind === 'throw') { at.set(-0.4, 1.9, 3.8); aim.set(-1.0, 1.4, 1.1); fov = 38; }
    } else if (kind === 'slash') {
      if (t < 2.45) { at.set(-0.6, 1.4, 8.4); aim.set(0.45, 1.55, 0); fov = 49; }
      else if (t < 3.55) { at.set(-3.3 + ease((t - 2.45) / 1.1) * 2.1, 2.0, 7.2); aim.set(0.7, 1.5, 0); fov = 47; }
      else { at.set(0.8, 2.65, 7.3); aim.set(1.0, 1.5, 0); fov = 46; }
    } else if (kind === 'smash') {
      if (t < 2.45) { at.set(-1.0, 0.65, 10.2); aim.set(0.25, 2.5, 0); fov = 53; }
      else if (t < 3.55) { at.set(-2.0, 2.6, 9.4); aim.set(0.8, 3.3, 0); fov = 53; }
      else { at.set(0.7, 3.8, 7.6); aim.set(1.0, 1.3, 0); fov = 46; }
    } else {
      if (t < 2.45) { at.set(-2.1, 2.5, 9.2); aim.set(0.45, 1.8, -0.2); fov = 53; }
      else if (t < 3.65) { const a = -0.4 + ease((t - 2.45) / 1.2) * 0.75; at.set(Math.sin(a) * 7.4, 3.0, Math.cos(a) * 7.4); aim.set(0.8, 1.6, 0); fov = 47; }
      else { at.set(0.8, 3.3, 7.4); aim.set(1.0, 1.5, 0); fov = 46; }
    }
    if (narrow) { at.z += t < 0.95 ? 1.5 : 3.8 + (kind === 'throw' && t >= 2.45 ? 1.8 : 0); if (t >= 0.95) aim.x += 0.4; }
    return fov;
  }
  function update(t) {
    group.visible = t < 6.4;
    if (!group.visible) return;
    const tail = 1 - ease((t - 5.05) / 1.25);
    for (const node of nodes) node.visible = false;
    if (giant) giant.visible = false;
    if (rotor) rotor.visible = false;
    if (t < 5.05) {
      bones.reset();
      if (hero) { hero.position.set(-1.45, 0, 1.2); hero.rotation.set(0, 0.25, 0); }
      if (foe) { foe.position.set(1.45, 0, -0.25); foe.rotation.set(0, -0.2, 0); }
      if (weaponClose) { weaponClose.visible = t < 0.95; weaponClose.position.set(-0.9, 0.65, 1.8); weaponClose.rotation.set(0, 0, -0.35); }
    }
    if (kind === 'slash') {
      if (t < 5.05) {
        setEnvironment(t < 0.95 ? 'night' : t < 4.25 ? 'white' : 'white', t >= 4.25 ? 0.82 : t >= 0.95 ? 0.25 : 0);
        const charge = ease((t - 0.95) / 1.1), dash = ease((t - 2.45) / 0.35);
        bones.turn('upperarmr', -0.75 - charge * 0.8, 0.1, -0.45 + dash * 1.2);
        bones.turn('lowerarmr', -0.7 + dash * 0.55, 0, 0.2); bones.turn('upperarml', -0.55, 0, 0.65);
        bones.turn('chest', charge * 0.2, -0.35 + dash * 1.1, -charge * 0.14);
        if (hero) { hero.position.x = -1.45 + dash * 5.0; hero.position.z = 1.2 - dash * 1.0; hero.rotation.y = 0.25 + dash * 1.7; hero.position.y = Math.sin(dash * Math.PI) * 0.3; }
      }
      for (let i = 0; i < shapes.length; i++) { visible(shapes[i], t >= 0.95 ? (1 - ease((t - 4.8) / 0.8)) * 0.75 : 0); shapes[i].rotation.z = (i % 2 ? -1 : 1) * (0.32 + ease((t - 4.25) / 0.55) * 0.2); }
      for (let i = 0; i < arc.length; i++) {
        const p = pulse(t, 2.53 + i * 0.37, 0.46); arc[i].rotation.set(i * 0.32, i * 0.22, -0.85 + i * 1.05);
        arc[i].scale.setScalar(0.85 + p * 0.8); visible(arc[i], p * 0.9);
        edges[i].rotation.copy(arc[i].rotation); edges[i].scale.copy(arc[i].scale).multiplyScalar(1.015); visible(edges[i], p * 0.95);
        const sweep = ease((t - 2.53 - i * 0.37) / 0.14);
        speedCuts[i].position.set(-5 + sweep * 10, 1 + i * 0.8, 3.2); speedCuts[i].rotation.z = -0.4 + i * 0.35; speedCuts[i].scale.set(0.35, 0.32, 1);
        visible(speedCuts[i], pulse(t, 2.53 + i * 0.37, 0.16) * 0.65);
      }
      const cut = ease((t - 4.25) / 0.09), spread = ease((t - 4.37) / 0.5);
      seam.scale.set(cut, 1.5 - spread * 0.6, 1); seam.rotation.z = -0.16; visible(seam, t >= 4.25 ? tail * 0.85 : 0);
      seamEdge.scale.set(cut * 0.98, 0.24, 1); seamEdge.rotation.z = -0.16; visible(seamEdge, t >= 4.25 ? tail : 0);
      fracture.scale.set(0.35 + spread * 0.8, 0.35 + spread * 0.8, 1); fracture.rotation.z = -0.16;
      visible(fracture, t >= 4.37 ? tail : 0); visible(floorCut, t >= 4.4 ? tail * 0.7 : 0);
    } else if (kind === 'smash') {
      const lift = ease((t - 2.45) / 0.75), strike = ease((t - 3.65) / 0.65), impact = ease((t - 4.3) / 0.17);
      if (t < 5.05) {
        setEnvironment(t < 0.95 ? 'night' : t < 2.45 ? 'gold' : 'storm', t >= 2.45 && t < 3.55 ? 0.3 : 0);
        bones.turn('upperarmr', -1.75 - lift * 0.65 + strike * 1.8, 0, -0.3); bones.turn('upperarml', -1.75 - lift * 0.65 + strike * 1.8, 0, 0.3);
        bones.turn('lowerarmr', -0.45, 0, 0); bones.turn('lowerarml', -0.45, 0, 0);
        bones.turn('chest', -lift * 0.3 + strike * 0.9, 0, 0); bones.turn('upperlegr', lift * 0.65, 0, 0);
        if (hero) { hero.position.set(-1.45 + strike * 0.9, lift * (1 - strike) * 2.7, 1.2); hero.rotation.z = -lift * (1 - strike) * 0.18; }
      }
      giant.visible = t >= 0.95 && t < 5.45;
      giant.position.set(0.1 + strike * 1.35, 4.3 + lift * 1.6 - strike * 5.2, -1.1 + strike * 1.2);
      giant.rotation.set(-0.08 + strike * 0.08, -0.2, -0.2 * (1 - strike)); giant.scale.setScalar(0.7 + ease((t - 0.95) / 0.8) * 0.5);
      for (const child of giant.children) visible(child, (t < 5.05 ? 1 : 1 - ease((t - 5.05) / 0.4)) * (child.name.includes('rim') ? 0.8 : 1));
      shadow.position.set(1.45, 0.04, -0.25); shadow.scale.set(2 + strike * 2.4, 1.2 + strike * 1.5, 1); visible(shadow, t >= 2.45 && t < 4.6 ? 0.8 : 0);
      for (let i = 0; i < shapes.length; i++) {
        const a = i / shapes.length * TAU, r = 1.8 + impact * 1.0;
        shapes[i].position.set(focus.x + Math.cos(a) * r, 0.1 + impact * (0.4 + i % 3 * 0.3), focus.z + Math.sin(a) * r);
        shapes[i].rotation.set(impact * Math.sin(a) * 0.55, a, impact * Math.cos(a) * 0.55); shapes[i].scale.set(1.9, 0.25, 1.0); visible(shapes[i], t >= 4.3 ? tail : 0);
      }
      for (let i = 0; i < arc.length; i++) { const age = Math.max(0, t - 4.3 - i * 0.12); arc[i].position.set(focus.x, 0.1 + i * 0.12, focus.z); arc[i].scale.setScalar(0.3 + age * 1.7); visible(arc[i], t >= 4.3 + i * 0.12 ? (1 - ease(age / 0.8)) * 0.7 : 0); }
    } else {
      const wind = ease((t - 0.95) / 0.9), fling = ease((t - 2.45) / 0.28), orbit = ease((t - 2.73) / 1.35), close = ease((t - 4.08) / 0.32);
      if (t < 5.05) {
        setEnvironment(t < 0.95 ? 'night' : 'storm', t >= 4.4 ? 0.45 : 0);
        bones.turn('upperarmr', -0.75, -wind * 0.9 + fling * 1.8, -0.4 + fling * 1.2); bones.turn('lowerarmr', -0.75 + fling * 0.7, 0, 0);
        bones.turn('chest', 0.12, -wind * 0.6 + fling * 1.5, 0); bones.turn('upperarml', -0.4, 0, 0.8);
        if (hero) { hero.position.x += fling * (portraitLayout ? 0.35 : -0.35); hero.position.z += fling * 0.3; hero.rotation.y = 0.25 + fling * 1.4; }
      }
      const a = -1.3 + orbit * TAU * 1.25, r = 3.8 * (1 - close);
      rotor.visible = t >= 1.0 && t < 5.8; rotor.rotation.z = t * (t < 2.45 ? 2.2 : 8);
      rotor.position.set(t < 2.45 ? -1.1 : focus.x + Math.cos(a) * r, t < 2.45 ? 2.4 : focus.y + Math.sin(a * 1.5) * 0.6, t < 2.45 ? -1.0 : focus.z + Math.sin(a) * r * 0.75);
      rotor.scale.setScalar(t < 2.45 ? 0.7 + wind * 0.2 : 1.1 - close * 0.2 + ease((t - 4.65) / 0.4) * 0.8);
      for (const b of rotor.children) visible(b, t >= 1.0 ? tail * 0.8 : 0);
      for (let i = 0; i < shapes.length; i++) { shapes[i].rotation.z = i * 0.55 + t * 0.22; visible(shapes[i], t >= 0.95 && t < 4.9 ? wind * 0.45 : 0); }
      for (let i = 0; i < arc.length; i++) {
        const node = arc[i]; node.position.copy(focus); node.rotation.set(i < 2 ? i * 0.7 : 0.2, i < 2 ? i * 0.25 : i * 0.45, t * (i % 2 ? -1.8 : 1.6) + i);
        node.scale.setScalar(i < 2 ? 1 + close * 0.25 + ease((t - 4.65) / 0.7) * 0.65 : 1.1 + i * 0.1);
        visible(node, t >= (i < 2 ? 2.45 : 3.15) ? tail * (i < 2 ? 0.65 : 0.25) : 0);
      }
    }
  }
  return { group, instanced: [], phase, poseCamera, update, impactAt: BOSS_MELEE_IMPACTS[kind],
    impactBackground: 'linear-gradient(145deg,transparent 46%,rgba(220,245,255,.3) 48%,transparent 50%),rgba(0,0,0,.72)' };
}
