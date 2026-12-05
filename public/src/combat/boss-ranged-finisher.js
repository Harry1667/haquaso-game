// Boss 遠程終結的三種前段。所有幾何只建一次；主角與武器只操作舞台複本。
import * as THREE from 'three';

const TAU = Math.PI * 2;
const HANDOFF = 5.05;
const clamp = (v) => Math.max(0, Math.min(1, v));
const ease = (v) => { const t = clamp(v); return t * t * (3 - 2 * t); };
const pulse = (t, start, span) => Math.sin(clamp((t - start) / span) * Math.PI);
const Z = new THREE.Vector3(0, 0, 1);
export const BOSS_RANGED_IMPACTS = Object.freeze({ magic: 4.45, bow: 4.3, gun: 4.62 });

function ribbon(steps, point) {
  const positions = [], indices = [];
  for (let i = 0; i <= steps; i += 1) {
    positions.push(...point(i / steps, -1), ...point(i / steps, 1));
    if (i < steps) { const n = i * 2; indices.push(n, n + 1, n + 2, n + 1, n + 3, n + 2); }
  }
  const result = new THREE.BufferGeometry();
  result.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  result.setIndex(indices); result.computeBoundingSphere(); return result;
}

function actorPose(hero) {
  const joints = new Map(), euler = new THREE.Euler(), rotation = new THREE.Quaternion();
  hero?.traverse((node) => { if (node.isBone) joints.set(node.name.toLowerCase(), { node, base: node.quaternion.clone() }); });
  return {
    reset() { for (const { node, base } of joints.values()) node.quaternion.copy(base); },
    turn(name, x, y, z) {
      const joint = joints.get(name); if (!joint) return;
      rotation.setFromEuler(euler.set(x, y, z)); joint.node.quaternion.copy(joint.base).multiply(rotation);
    },
  };
}

export function createBossRangedFinisher({ kind, stage, foe, hero, weaponClose, focus, geometry, material, setEnvironment = () => {} }) {
  if (!Object.hasOwn(BOSS_RANGED_IMPACTS, kind)) throw new Error(`未知遠程 Boss 終結：${kind}`);
  const group = new THREE.Group(); group.name = `c-boss-ranged-${kind}`; stage.add(group);
  group.userData.kind = kind; group.userData.impactAt = BOSS_RANGED_IMPACTS[kind];
  const box = geometry(new THREE.BoxGeometry(1, 1, 1));
  const diamond = geometry(new THREE.OctahedronGeometry(1, 0));
  const a = new THREE.Vector3(), b = new THREE.Vector3(), delta = new THREE.Vector3();
  const entry = new THREE.Vector3(-2.05, 1.38, 1.35), target = focus.clone();
  const pose = actorPose(hero);
  const glow = (color, opacity = 1) => material(new THREE.MeshBasicMaterial({ color, transparent: true, opacity,
    side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false }));
  const solid = (color, opacity = 1) => material(new THREE.MeshBasicMaterial({ color, transparent: true, opacity,
    side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false }));
  function mesh(name, geo, mat, parent = group) {
    const node = new THREE.Mesh(geo, mat); node.name = `c-boss-${kind}-${name}`; node.visible = false; parent.add(node); return node;
  }
  function show(node, opacity) { node.visible = opacity > 0.001; node.material.opacity = Math.max(0, opacity); }
  function line(node, from, to, width, depth = width) {
    delta.subVectors(to, from); const length = delta.length();
    node.position.copy(from).add(to).multiplyScalar(0.5);
    if (length > 0.00001) node.quaternion.setFromUnitVectors(Z, delta.multiplyScalar(1 / length));
    node.scale.set(width, depth, length);
  }
  function setActors(t, lift = 0, lean = 0) {
    if (t >= HANDOFF) return;
    pose.reset();
    if (hero) { hero.position.set(-2.05, lift, 1.35); hero.rotation.set(0, 1.08, lean); }
    if (foe) { foe.position.set(1.45, 0, -0.25); foe.rotation.set(0, -0.2, 0); }
    if (weaponClose) {
      weaponClose.visible = t < 0.58;
      weaponClose.position.set(-1.1, 0.7, 1.8); weaponClose.rotation.set(0, t * 0.35, -0.28);
    }
  }
  const lateFade = (t) => 1 - ease((t - 5.05) / 1.3);
  let animate, camera, phase, impactBackground;

  if (kind === 'magic') {
    // 直立晶柱與斜向符頁，留下空的中央通道；不以不透明巨球遮住 Boss。
    const prism = mesh('descending-verdict', geometry(new THREE.OctahedronGeometry(1, 0)), glow(0xb28bff));
    const spine = mesh('verdict-white-spine', box, glow(0xf3eaff));
    const cage = mesh('crystal-open-cage', geometry(new THREE.IcosahedronGeometry(1.1, 0)),
      material(new THREE.MeshBasicMaterial({ color: 0xc6b0ff, transparent: true, wireframe: true, fog: false, toneMapped: false })));
    const facets = Array.from({ length: 8 }, (_, i) => mesh(`orbiting-prism-${i}`, diamond, glow(i % 2 ? 0x7958f0 : 0xc6a5ff)));
    const sealGeo = geometry(ribbon(80, (t, side) => {
      const angle = t * TAU, r = 1.8 + side * (.035 + Math.sin(angle * 3) ** 2 * .08);
      return [Math.cos(angle) * r, Math.sin(angle) * r, 0];
    }));
    const seals = [0, 1, 2].map(i => mesh(`broken-rune-orbit-${i}`, sealGeo, glow(i ? 0x9e78ff : 0xe4ceff)));
    const runeGeo = geometry(ribbon(3, (t, side) => [Math.sin(t * Math.PI) * .22, t * .48 - .24, side * .035]));
    const runes = Array.from({ length: 12 }, (_, i) => mesh(`orbit-rune-${i}`, runeGeo, glow(i % 3 ? 0xbda2ff : 0xf2eaff)));
    const crystalCore = mesh('faceted-white-heart', diamond, glow(0xf2dfff));
    const windGeo = geometry(ribbon(48, (t, side) => {
      const angle = t * TAU * 0.8, r = 1.15 + t * 0.85;
      return [Math.cos(angle) * r, (t - 0.5) * 4.3 + side * Math.sin(t * Math.PI) * (.28 + Math.sin(t * Math.PI * 2) ** 2 * .28), Math.sin(angle) * r];
    }));
    const winds = [0, 1, 2].map(i => mesh(`ascending-script-${i}`, windGeo, glow(i ? 0xd7c4ff : 0x785cff)));
    const cracksGeo = geometry(ribbon(9, (t, side) => [t * 6 - 3, side * (0.025 + Math.sin(t * 29) ** 2 * 0.045), Math.sin(t * 31) * 0.16]));
    const cracks = [0, 1, 2].map(i => mesh(`ink-ground-split-${i}`, cracksGeo, glow(0xa68aff)));
    const shards = Array.from({ length: 12 }, (_, i) => mesh(`verdict-shard-${i}`, diamond, glow(i % 3 ? 0x8d64ff : 0xe6ddff)));
    impactBackground = 'linear-gradient(90deg,transparent 46%,rgba(202,183,255,.45) 50%,transparent 54%),rgba(5,3,14,.68)';
    phase = t => t < .58 ? 'magic-portrait' : t < 1.65 ? 'magic-gather' : t < 3.15 ? 'magic-ascent'
      : t < 4.05 ? 'magic-apex' : t < 4.45 ? 'magic-downstroke' : t < HANDOFF ? 'magic-verdict' : 'magic-residue';
    animate = t => {
      const gather = ease((t - .58) / 1.07), rise = ease((t - 1.65) / 1.5), down = ease((t - 4.05) / .4);
      const age = Math.max(0, t - 4.45), fade = lateFade(t), lift = rise * (1 - down) * 2.65;
      setActors(t, lift, -0.13 * rise + down * .23);
      if (t < HANDOFF) {
        setEnvironment(t < .58 ? 'night' : t < 4.45 ? 'void' : 'storm', t >= 4.45 && t < 4.52 ? .45 : 0);
        pose.turn('chest', -.15 * rise + .48 * down, .15 * gather, 0);
        pose.turn('upperarmr', -1.05 * rise + .95 * down, 0, -.35 * gather);
        pose.turn('lowerarmr', -.5 * gather + .3 * down, 0, 0);
        pose.turn('upperarml', -.65 * rise + .6 * down, 0, .35 * gather);
        pose.turn('upperlegl', .32 * rise * (1 - down), 0, -.08); pose.turn('lowerlegl', -.48 * rise * (1 - down), 0, 0);
        pose.turn('upperlegr', -.15 * rise * (1 - down), 0, .08);
        if (hero) { hero.position.x += rise * .7; hero.position.z -= rise * .35; }
        if (foe) { foe.position.y = -down * .13; foe.rotation.z = -down * .07; }
      }
      prism.position.set(target.x, 5.3 - down * 3.75, target.z); prism.rotation.set(.08, t * .3, -.08);
      const bodyScale = .25 + gather * .75;
      prism.scale.set(bodyScale * .83, bodyScale * 1.65, bodyScale * .83); show(prism, t >= .8 && t < 4.95 ? (1 - ease(age / .5)) * .8 : 0);
      crystalCore.position.copy(prism.position); crystalCore.rotation.copy(prism.rotation); crystalCore.scale.set(.34, 1.45, .34);
      show(crystalCore, t >= .8 && t < 4.95 ? (1 - ease(age / .5)) * .85 : 0);
      a.set(target.x, 5.8 - down * 3.7, target.z); b.set(target.x, .2, target.z);
      line(spine, a, b, .13 + down * .08); show(spine, t >= 4.05 && age < .5 ? pulse(t, 4.05, .9) * .85 : 0);
      cage.position.copy(prism.position); cage.rotation.set(t * .23, t * .5, .2);
      cage.scale.set(1.05 + age * .7, 1.45 + age * .5, 1.05 + age * .7); show(cage, t >= .58 && t < 4.8 ? .65 * (1 - ease(age / .35)) : 0);
      for (let i = 0; i < facets.length; i += 1) {
        const angle = i / facets.length * TAU + t * .45, radius = 2.7 - gather * 1.8;
        facets[i].position.set(target.x + Math.cos(angle) * radius, 3.6 + Math.sin(angle * 2) * .55 + rise * 1.8, target.z + Math.sin(angle) * radius);
        facets[i].rotation.set(t * .3, angle, .3); facets[i].scale.set(.27, .82 - gather * .16, .27);
        show(facets[i], t >= .58 && t < 4.35 ? .7 * (1 - down) : 0);
      }
      for (let i = 0; i < seals.length; i += 1) {
        const node = seals[i]; node.position.set(target.x, .16 + i * 1.05 + rise * (1 - down) * .65, target.z);
        node.rotation.set(-Math.PI / 2 + (i - 1) * .3, (i - 1) * .12, t * (i % 2 ? -.3 : .24));
        node.scale.setScalar((i === 0 ? 1.35 : .9) * (.7 + gather * .3) + age * .5);
        show(node, t >= .58 ? (.65 + i * .08) * gather * fade : 0);
      }
      for (let i = 0; i < runes.length; i += 1) {
        const angle = i / runes.length * TAU + t * .18, radius = 2.4 + age * .6;
        runes[i].position.set(target.x + Math.cos(angle) * radius, .15 + i % 2 * .05, target.z + Math.sin(angle) * radius);
        runes[i].rotation.set(-Math.PI / 2, 0, -angle); runes[i].scale.setScalar(1.3);
        show(runes[i], t >= .58 ? gather * .85 * fade : 0);
      }
      for (let i = 0; i < winds.length; i += 1) {
        winds[i].position.set(t < 4.45 ? -.95 : target.x, t < 4.45 ? lift + 1.1 : 1.1, t < 4.45 ? .7 : target.z);
        winds[i].rotation.set(i * .15, t * .7 + i * TAU / 3, i * .14);
        winds[i].scale.setScalar(t < 4.45 ? 1 : 1 + age * .7);
        show(winds[i], t >= 1.65 ? (t < 4.45 ? .72 : .7 * (1 - ease(age / 1.0))) : 0);
      }
      for (let i = 0; i < cracks.length; i += 1) {
        cracks[i].position.set(target.x, .07 + i * .012, target.z); cracks[i].rotation.y = i * 2.1;
        cracks[i].scale.setScalar(.25 + ease(age / .3) * .75); show(cracks[i], t >= 4.45 ? .7 * fade : 0);
      }
      for (let i = 0; i < shards.length; i += 1) {
        const angle = i * 2.399963, speed = 1.1 + i % 4 * .45;
        shards[i].position.set(target.x + Math.cos(angle) * age * speed, Math.max(.15, 1.8 + age * (2.4 + i % 3) - age * age * 3.3), target.z + Math.sin(angle) * age * speed);
        shards[i].rotation.set(age + i, angle, age * 2); shards[i].scale.set(.08, .3 + i % 3 * .08, .07);
        show(shards[i], t >= 4.45 ? .72 * fade : 0);
      }
    };
    camera = (t, at, aim) => {
      if (t < .58) { at.set(-2.15, 1.7, 4.1); aim.set(-1.9, 1.25, 1.3); return 37; }
      if (t < 1.65) { const u = ease((t - .58) / 1.07); at.set(-3.8 + u, 2.1, 8.7); aim.set(.15, 2.3, -.15); return 49; }
      if (t < 3.15) { const u = ease((t - 1.65) / 1.5); at.set(-3.9 + u * 1.9, 2.2 + u * 1.8, 8.9 - u * 1.5); aim.set(.1, 2.35 + u * .05, .1); return 45; }
      if (t < 4.05) { at.set(-2, 4.15, 7.2); aim.set(.05, 2.35, .05); return 45; }
      const u = ease((t - 4.05) / .4); at.set(.6, 4.2 - u * 1.65, 7.4); aim.set(.35, 2.3 - u * .85, -.1); return 47;
    };
  } else if (kind === 'bow') {
    // 弓的空間是深遠星座；散列箭影沿不同曲線收成唯一的穿透軸。
    const bow = new THREE.Group(); bow.name = 'c-boss-bow-drawn-silhouette'; group.add(bow);
    const limb = mesh('spectral-bow-limbs', geometry(ribbon(40, (t, side) => {
      const angle = -.5 * Math.PI + t * Math.PI;
      return [side * .035, Math.sin(angle) * 1.2, Math.cos(angle) * .48];
    })), glow(0xffd58f), bow);
    const strings = [0, 1].map(i => mesh(`drawn-string-${i}`, box, glow(0xfff3cd), bow));
    const arrowGeo = geometry(new THREE.ConeGeometry(.27, .92, 4)); arrowGeo.rotateX(Math.PI / 2);
    const arrowTailGeo = geometry(ribbon(14, (t, side) => [side * Math.sin(t * Math.PI) * (.08 + .12 * t), 0, -.7 - t * 2.5]));
    const arrows = Array.from({ length: 9 }, (_, i) => {
      const node = new THREE.Group(); node.name = `c-boss-bow-constellation-arrow-${i}`; group.add(node);
      const shaft = mesh(`arrow-shaft-${i}`, box, glow(i % 2 ? 0x8fdbff : 0xffd48d), node); shaft.scale.set(.055, .055, 1.55); shaft.position.z = -.72; shaft.visible = true;
      const head = mesh(`arrow-tip-${i}`, arrowGeo, glow(0xf7f5dd), node); head.visible = true;
      const tail = mesh(`arrow-light-tail-${i}`, arrowTailGeo, glow(i % 2 ? 0x84dfff : 0xffdda1, .65), node); tail.visible = true;
      return node;
    });
    const starGeo = geometry(new THREE.OctahedronGeometry(.23, 0));
    const stars = Array.from({ length: 9 }, (_, i) => mesh(`star-anchor-${i}`, starGeo, glow(0xb0e6ff)));
    const links = Array.from({ length: 8 }, (_, i) => mesh(`constellation-link-${i}`, box, glow(0x6f97c4)));
    const coordinates = stars.map((_, i) => new THREE.Vector3(target.x + (i % 3 - 1) * 1.65,
      1.2 + Math.floor(i / 3) * 1.35 + (i % 2) * .25, target.z - 1.3 - i % 2 * .4));
    const piercing = mesh('single-piercing-shaft', box, glow(0xfff1bb));
    const piercingEdge = mesh('single-piercing-ribbon', box, glow(0x72d2ff));
    const horizon = [0, 1].map(i => mesh(`distant-horizon-${i}`, box, glow(i ? 0x49687e : 0xcca978)));
    const featherGeo = geometry(ribbon(6, (t, side) => [side * Math.sin(t * Math.PI) * .09, t * .6, 0]));
    const feathers = Array.from({ length: 8 }, (_, i) => mesh(`spent-feather-${i}`, featherGeo, glow(0xffda9a)));
    impactBackground = 'linear-gradient(155deg,transparent 49.2%,rgba(255,244,204,.6) 50%,transparent 50.8%),rgba(2,6,16,.62)';
    phase = t => t < .6 ? 'bow-portrait' : t < 1.7 ? 'bow-draw' : t < 3.15 ? 'bow-constellation'
      : t < 4.3 ? 'bow-convergence' : t < HANDOFF ? 'bow-pierce' : 'bow-feathers';
    animate = t => {
      const draw = ease((t - .6) / 1.1), collect = ease((t - 3.15) / 1.15), age = Math.max(0, t - 4.3), fade = lateFade(t);
      setActors(t, 0, -.05 * draw);
      if (t < HANDOFF) {
        setEnvironment(t < .6 ? 'night' : t < 4.3 ? 'gold' : 'void');
        pose.turn('chest', -.06, .35 * draw, 0); pose.turn('upperarml', -.25 * draw, 0, .85 * draw);
        pose.turn('lowerarml', -.22 * draw, 0, 0); pose.turn('upperarmr', -.22 * draw, -.55 * draw, -.7 * draw);
        pose.turn('lowerarmr', -1.08 * draw * (1 - ease(age / .2)), 0, -.2 * draw);
        pose.turn('head', 0, -.23 * draw, 0); pose.turn('upperlegl', -.13 * draw, 0, -.12 * draw);
        if (hero) { hero.position.x -= draw * .5 + ease(age / .25) * .18; hero.rotation.y = 1.13; }
        if (foe) { foe.position.x += ease(age / .45) * .18; foe.rotation.z = -ease(age / .25) * .07; }
      }
      bow.position.set(-2.15 - draw * .35, 1.35, .95); delta.subVectors(target, bow.position).normalize(); bow.quaternion.setFromUnitVectors(Z, delta);
      bow.visible = t >= .6 && t < 4.7; show(limb, .8);
      for (let i = 0; i < strings.length; i += 1) { a.set(0, i ? -1.2 : 1.2, 0); b.set(0, 0, -.55 * draw * (1 - ease(age / .12))); line(strings[i], a, b, .015); show(strings[i], .8); }
      for (let i = 0; i < arrows.length; i += 1) {
        const born = 1.7 + i * .1, spread = ease((t - born) / .55), node = arrows[i];
        a.copy(entry).lerp(coordinates[i], spread); a.y += Math.sin(spread * Math.PI) * (1.1 + i % 3 * .3);
        b.set(entry.x + .65, 1.4, entry.z - .2); node.position.copy(a).lerp(b, collect);
        delta.subVectors(target, node.position).normalize(); node.quaternion.setFromUnitVectors(Z, delta); node.scale.setScalar(.7 + collect * .3);
        node.visible = t >= born && t < 4.3;
        stars[i].position.copy(coordinates[i]); stars[i].rotation.set(t * .5, t * .3, 0); show(stars[i], t >= born ? (1 - ease(age / .45)) * .8 : 0);
        if (i < links.length) { line(links[i], coordinates[i], coordinates[i + 1], .026); show(links[i], t >= 1.9 + i * .1 && t < 4.6 ? .45 * (1 - collect * .7) : 0); }
      }
      // 箭飛過之後仍留下穿過 Boss 的軸線，不能整根光軸在兩格內離開畫面。
      const drift = Math.max(0, age - .42) * 13;
      a.copy(entry).addScaledVector(delta.subVectors(target, entry).normalize(), -.4 + drift);
      b.copy(target).addScaledVector(delta, 5 + drift); line(piercing, a, b, .095); line(piercingEdge, a, b, .36, .045);
      const trail = t >= 4.3 ? (1 - ease(age / 1.4)) : 0; show(piercing, trail); show(piercingEdge, trail * .65);
      for (let i = 0; i < horizon.length; i += 1) { horizon[i].position.set(0, .15 + i * .1, -5.6 - i * 2); horizon[i].scale.set(19, .028, .02); show(horizon[i], t >= .6 ? .33 * fade : 0); }
      for (let i = 0; i < feathers.length; i += 1) {
        const angle = i * 2.399963; feathers[i].position.set(target.x + Math.cos(angle) * (.4 + age), .5 + age * (1.3 + i % 3 * .15), target.z + Math.sin(angle) * (.6 + age * .5));
        feathers[i].rotation.set(.4, angle + age * .4, .4 + Math.sin(age * 2 + i) * .6); show(feathers[i], t >= 4.3 ? .65 * fade : 0);
      }
    };
    camera = (t, at, aim) => {
      if (t < .6) { at.set(-2.9, 1.7, 4.2); aim.set(-1.9, 1.25, 1.3); return 38; }
      if (t < 1.7) { const u = ease((t - .6) / 1.1); at.set(-5.2 - u * .5, 2.4, 7.7); aim.set(.1, 1.5, -.2); return 51; }
      if (t < 3.15) { const u = ease((t - 1.7) / 1.45); at.set(-4.8 + u * 1.4, 2.9, 7.5); aim.set(.15, 1.5, -.35); return 42; }
      if (t < 4.3) { const u = ease((t - 3.15) / 1.15); at.set(-3.2 + u * .8, 2.15, 7.2); aim.set(.1, 1.55, -.15); return 44; }
      at.set(1.1, 2.55, 7.3); aim.set(.1, 1.45, -.2); return 49;
    };
  } else {
    // 火器是斷續射線與矩形封鎖網：先三輪定位，角色停頓，再同時落下矩陣終擊。
    const grid = new THREE.Group(); grid.name = 'c-boss-gun-ballistic-matrix'; group.add(grid);
    const reticlePositions = [], reticleIndices = [];
    for (let arm = 0; arm < 4; arm += 1) {
      const first = reticlePositions.length / 3, angle = arm * Math.PI / 2;
      for (const [r, side] of [[.13, -1], [.13, 1], [.42, -1], [.42, 1]]) {
        reticlePositions.push(Math.cos(angle) * r - Math.sin(angle) * side * .025, Math.sin(angle) * r + Math.cos(angle) * side * .025, 0);
      }
      reticleIndices.push(first, first + 1, first + 2, first + 1, first + 3, first + 2);
    }
    const apertureGeo = geometry(new THREE.BufferGeometry());
    apertureGeo.setAttribute('position', new THREE.Float32BufferAttribute(reticlePositions, 3)); apertureGeo.setIndex(reticleIndices); apertureGeo.computeBoundingSphere();
    const tracerGeo = geometry(ribbon(16, (t, side) => [side * (.08 + Math.sin(t * Math.PI) ** 2 * .92), 0, t - .5]));
    const cells = Array.from({ length: 12 }, (_, i) => mesh(`matrix-aperture-${i}`, apertureGeo, glow(0xbbddf2), grid));
    const targets = cells.map((_, i) => { const angle = i / 12 * TAU, r = 1.8 + i % 3 * .35; return new THREE.Vector3(target.x + Math.cos(angle) * r, 1.9 + Math.sin(angle) * r * .63, target.z - 1.9 - i % 2 * .35); });
    const bullets = Array.from({ length: 12 }, (_, i) => mesh(`burst-tracer-${i}`, tracerGeo, glow(i % 3 ? 0xc2ebff : 0xffdba4)));
    const starShape = new THREE.Shape();
    for (let i = 0; i < 16; i += 1) {
      const angle = i / 16 * TAU, r = i % 2 ? .1 : i % 4 ? .48 : .85;
      if (i === 0) starShape.moveTo(Math.cos(angle) * r, Math.sin(angle) * r); else starShape.lineTo(Math.cos(angle) * r, Math.sin(angle) * r);
    }
    starShape.closePath(); const muzzleGeo = geometry(new THREE.ShapeGeometry(starShape));
    const muzzle = [0, 1].map(i => mesh(`muzzle-cut-${i}`, muzzleGeo, glow(i ? 0xe9f7ff : 0xffd59e)));
    const matrixFlares = cells.map((_, i) => mesh(`matrix-muzzle-star-${i}`, muzzleGeo, glow(i % 3 ? 0xc0e5ff : 0xffdab0)));
    const shell = geometry(new THREE.CylinderGeometry(.045, .045, .18, 6));
    const shells = Array.from({ length: 9 }, (_, i) => mesh(`ejected-case-${i}`, shell, solid(0xba975d)));
    const wallCuts = Array.from({ length: 6 }, (_, i) => mesh(`terminal-cut-${i}`, tracerGeo, glow(i % 2 ? 0xecf6ff : 0x5a8dc6)));
    const burstTimes = [1.0, 1.46, 1.92];
    impactBackground = 'linear-gradient(0deg,transparent 47%,rgba(220,240,255,.3) 49%,transparent 51%),rgba(1,3,6,.7)';
    phase = t => t < .58 ? 'gun-portrait' : t < 2.5 ? 'gun-bursts' : t < 3.9 ? 'gun-stillness'
      : t < 4.62 ? 'gun-matrix' : t < HANDOFF ? 'gun-execution' : 'gun-casings';
    animate = t => {
      const gather = ease((t - .58) / 1.2), ready = ease((t - 3.9) / .72), age = Math.max(0, t - 4.62), fade = lateFade(t);
      const recoil = burstTimes.reduce((sum, start) => sum + pulse(t, start, .21), 0);
      setActors(t, .08 * recoil, -.05 * recoil);
      if (t < HANDOFF) {
        setEnvironment(t >= 4.62 && t < 4.69 ? 'white' : t >= 2.5 && t < 3.9 ? 'void' : 'steel', t >= 4.62 && t < 4.69 ? .8 : 0);
        pose.turn('chest', -.13 * recoil, .23, 0); pose.turn('upperarmr', -.9 + recoil * .16, -.15, -.28);
        pose.turn('lowerarmr', -.22 - recoil * .1, 0, 0); pose.turn('upperarml', -.55, .2, .3); pose.turn('lowerarml', -.6, 0, 0);
        pose.turn('head', 0, -.25, 0); pose.turn('upperlegl', -.15, 0, -.12); pose.turn('upperlegr', .08, 0, .12);
        if (hero) { hero.position.x -= recoil * .13; hero.rotation.y = 1.06; }
        if (foe) { foe.rotation.z = -.045 * recoil - ease(age / .25) * .1; foe.position.z -= ease(age / .3) * .1; }
      }
      for (let i = 0; i < cells.length; i += 1) {
        cells[i].position.copy(targets[i]); cells[i].rotation.z = i % 3 * .2; cells[i].scale.setScalar(1.4 - ready * .5);
        show(cells[i], t >= .8 + i * .06 && t < 4.9 ? .6 * (1 - ease(age / .3)) : 0);
        const born = burstTimes[Math.floor(i / 4)] + i % 4 * .035;
        const shooting = pulse(t, born, .2), final = t >= 4.62 ? (1 - ease(age / .5)) : 0;
        a.copy(entry); a.x += i % 2 * .06; b.copy(targets[i]);
        if (final > 0) { a.copy(targets[i]); b.copy(target).addScaledVector(delta.subVectors(target, targets[i]).normalize(), 1.8); }
        line(bullets[i], a, b, final > 0 ? .1 + i % 3 * .05 : .05 + i % 3 * .02); show(bullets[i], Math.max(shooting, final) * .88);
        matrixFlares[i].position.copy(targets[i]); matrixFlares[i].rotation.z = i * .6;
        matrixFlares[i].scale.setScalar(.2 + final * (.35 + i % 3 * .12));
        show(matrixFlares[i], Math.max(shooting * .5, final) * .9);
      }
      for (let i = 0; i < muzzle.length; i += 1) {
        muzzle[i].position.copy(entry); muzzle[i].rotation.set(.1, .35, i * Math.PI / 4); muzzle[i].scale.setScalar(.25 + recoil * .65);
        show(muzzle[i], recoil * .85);
      }
      for (let i = 0; i < shells.length; i += 1) {
        const born = burstTimes[Math.floor(i / 3)] + i % 3 * .045, elapsed = Math.max(0, t - born);
        // 停頓期間彈殼也懸住；下個鏡頭才恢復下落，讓停頓有明確對比。
        const travel = t >= 2.5 && t < 3.9 ? Math.max(0, 2.5 - born) : t >= 3.9 ? elapsed - 1.4 : elapsed;
        shells[i].position.set(entry.x - travel * (.6 + i % 3 * .15), Math.max(.09, 1.4 + travel * 1.7 - travel * travel * 2.8), entry.z + travel * .4);
        shells[i].rotation.set(travel * 6, i, travel * 4); show(shells[i], t >= born ? .85 * fade : 0);
      }
      for (let i = 0; i < wallCuts.length; i += 1) {
        const angle = i * 2.399963;
        a.set(target.x + Math.cos(angle) * 2.8, target.y + Math.sin(angle) * 1.8, target.z - .5);
        b.copy(target); line(wallCuts[i], a, b, i % 2 ? .065 : .13);
        show(wallCuts[i], t >= 4.62 ? (1 - ease(age / .65)) * .8 : 0);
      }
    };
    camera = (t, at, aim) => {
      if (t < .58) { at.set(-2.6, 1.6, 4); aim.set(-1.9, 1.27, 1.25); return 37; }
      if (t < 2.5) { const u = ease((t - .58) / 1.92); at.set(-4.8 + u * 2, 2, 8.2); aim.set(.15, 1.55, -.3); return 50; }
      if (t < 3.9) { at.set(-2.15, 1.65, 4.1); aim.set(-1.95, 1.35, 1.25); return 39; }
      const u = ease((t - 3.9) / .72); at.set(.1 + u * .55, 2.3 + u * .2, 7.25); aim.set(.1, 1.55, -.2); return 49;
    };
  }

  function update(t) {
    t = Number.isFinite(t) ? Math.max(0, t) : 0;
    group.visible = t < 6.4;
    if (!group.visible) return;
    animate(t);
    group.userData.phase = phase(t);
  }
  function poseCamera(t, cameraAt, aim, aspect) {
    if (t >= HANDOFF) return undefined;
    const fov = camera(Math.max(0, t), cameraAt, aim);
    if (aspect < .8) {
      // 沿視線拉遠，而不是只改 Z；側面蓄弓與高空施法也保留完整輪廓。
      delta.subVectors(cameraAt, aim); cameraAt.copy(aim).addScaledVector(delta, t < .6 || kind === 'gun' && t >= 2.5 && t < 3.9 ? 1.35 : t >= 2.9 || kind === 'bow' && t >= 1.7 ? 2 : 1.6);
    }
    return fov;
  }
  update(0);
  return { group, instanced: [], update, poseCamera, phase, impactAt: BOSS_RANGED_IMPACTS[kind], impactBackground };
}
