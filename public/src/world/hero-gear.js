import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toonMaterial } from './toon.js';

// ───────────── 鍛造學徒的裝備細節（原創設計）─────────────
// 模型本體是一個帶骨架的 GLB，沒辦法直接改網格，所以把護甲、髮束、寶石、披風做成小零件，
// 照站姿把位置算好之後掛到對應的骨頭上，之後會跟著所有動畫一起動。
// 同一根骨頭上的零件合併成一個網格（頂點色上色），整個主角只多約十個繪製呼叫。

const STEEL = 0x4a505e;
const STEEL_LIGHT = 0x6c7384;
const BRASS = 0xd19a3c;
const LEATHER = 0x5a3524;
const LEATHER_LIGHT = 0x7a4a30;
const HAIR = [0x9a3a22, 0xb4482a, 0x7e2e1c];
const CAPE = 0xa8321f;
const EMBER = 0xff8a2e;

const UP = new THREE.Vector3(0, 1, 0);
const DOME = new THREE.SphereGeometry(1, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2); // 極點朝 +y 的半球殼
const CYL = new THREE.CylinderGeometry(1, 1, 1, 16);
const CONE = new THREE.ConeGeometry(1, 1, 6);
const BOX = new THREE.BoxGeometry(1, 1, 1);
const SPHERE = new THREE.SphereGeometry(1, 10, 8);
const GEM = new THREE.OctahedronGeometry(1, 0);

export function addHeroGear(model, backSlot) {
  model.updateMatrixWorld(true);
  const bones = new Map();
  model.traverse((part) => { if (part.isBone) bones.set(part.name, part); });
  const at = (name) => {
    const bone = bones.get(name);
    if (!bone) throw new Error(`主角模型缺少骨頭：${name}`);
    return bone.getWorldPosition(new THREE.Vector3());
  };
  const lerp = (a, b, t) => a.clone().lerp(b, t);
  const quatOf = (dir) => new THREE.Quaternion().setFromUnitVectors(UP, dir.clone().normalize());

  const groups = new Map();
  const matrix = new THREE.Matrix4();
  const inverse = new THREE.Matrix4();
  // 一個零件：放在哪根骨頭、什麼形狀、什麼顏色、位置、朝向（四元數）、縮放
  function part(boneName, geometry, color, position, quaternion, scale, glow = false) {
    const bone = bones.get(boneName);
    if (!bone) throw new Error(`主角模型缺少骨頭：${boneName}`);
    const key = `${boneName}|${glow}`;
    if (!groups.has(key)) groups.set(key, { bone, glow, geometries: [] });
    const piece = geometry.clone().toNonIndexed();
    piece.deleteAttribute('uv');
    matrix.compose(position, quaternion, new THREE.Vector3(...scale));
    piece.applyMatrix4(matrix);
    // 從模型空間換成骨頭自己的座標，這樣之後骨頭怎麼動，零件都貼著
    piece.applyMatrix4(inverse.copy(bone.matrixWorld).invert());
    const tint = new THREE.Color(color);
    const count = piece.attributes.position.count;
    piece.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [tint.r, tint.g, tint.b]).flat(), 3));
    groups.get(key).geometries.push(piece);
  }
  const none = new THREE.Quaternion();

  // ── 左肩：三層疊片護肩（金邊、尖刺），右肩：皮護墊 ──
  const pauldron = (side, layers) => {
    const arm = at(side > 0 ? 'upperarml' : 'upperarmr');
    const boneName = side > 0 ? 'upperarml' : 'upperarmr';
    const d = new THREE.Vector3(side * 0.75, 0.62, 0).normalize();
    const q = quatOf(d);
    const shoulder = arm.clone().add(new THREE.Vector3(side * 0.03, 0.035, 0));
    for (let i = 0; i < layers; i += 1) {
      const r = 0.105 + 0.014 * i;
      const c = shoulder.clone().add(new THREE.Vector3(side * 0.024 * i, -0.05 * i, 0));
      part(boneName, DOME, i === 0 ? STEEL_LIGHT : STEEL, c, q, [r, r * 0.62, r * 1.1]);
      part(boneName, CYL, BRASS, c, q, [r * 1.02, 0.014, r * 1.12]);
    }
    part(boneName, CONE, BRASS, shoulder.clone().addScaledVector(d, 0.105), q, [0.022, 0.1, 0.022]);
  };
  pauldron(1, 3);
  {
    // 右肩：皮護墊加鉚釘、上臂金屬箍
    const arm = at('upperarmr');
    const d = new THREE.Vector3(-0.75, 0.62, 0).normalize();
    const c = arm.clone().add(new THREE.Vector3(-0.03, 0.04, 0));
    part('upperarmr', SPHERE, LEATHER_LIGHT, c, quatOf(d), [0.085, 0.045, 0.095]);
    for (let n = 0; n < 3; n += 1) {
      const a = (n - 1) * 0.5;
      part('upperarmr', SPHERE, BRASS, c.clone().add(new THREE.Vector3(-0.02 * Math.cos(a) - 0.01, 0.04, 0.05 * Math.sin(a))), none, [0.012, 0.012, 0.012]);
    }
    const lower = at('lowerarmr');
    part('upperarmr', CYL, STEEL, lerp(arm, lower, 0.42), quatOf(lower.clone().sub(arm)), [0.058, 0.03, 0.058]);
    part('upperarmr', CYL, BRASS, lerp(arm, lower, 0.42), quatOf(lower.clone().sub(arm)), [0.061, 0.008, 0.061]);
  }
  {
    // 左上臂皮帶和金屬扣
    const arm = at('upperarml');
    const lower = at('lowerarml');
    const q = quatOf(lower.clone().sub(arm));
    part('upperarml', CYL, LEATHER, lerp(arm, lower, 0.5), q, [0.062, 0.03, 0.062]);
    part('upperarml', BOX, BRASS, lerp(arm, lower, 0.5).add(new THREE.Vector3(0, 0, 0.058)), q, [0.03, 0.034, 0.012]);
  }

  // ── 護臂：鋼片加金邊，中間一圈發光的餘燼紋 ──
  for (const [lowerName, wristName] of [['lowerarml', 'wristl'], ['lowerarmr', 'wristr']]) {
    const a = at(lowerName);
    const b = at(wristName);
    const dir = b.clone().sub(a);
    const length = dir.length();
    const q = quatOf(dir);
    const mid = lerp(a, b, 0.5);
    const tall = length * 0.78;
    // 用兩段錐形拼出收尖的護臂
    part(lowerName, new THREE.CylinderGeometry(1, 0.84, 1, 16), STEEL, mid, q, [0.062, tall, 0.062]);
    for (const t of [0.12, 0.88]) {
      part(lowerName, CYL, BRASS, lerp(a, b, t), q, [0.066 - (t > 0.5 ? 0.008 : 0), 0.016, 0.066 - (t > 0.5 ? 0.008 : 0)]);
    }
    part(lowerName, CYL, EMBER, mid, q, [0.0665, 0.012, 0.0665], true);
    part(lowerName, BOX, STEEL_LIGHT, mid.clone().add(new THREE.Vector3(0, 0, 0.045)), q, [0.018, tall * 0.7, 0.03]);
  }

  // ── 腿：膝甲（半球加金邊）、脛甲（鋼片加金條） ──
  for (const side of ['l', 'r']) {
    const knee = at(`lowerleg${side}`);
    const ankle = at(`foot${side}`);
    const dir = ankle.clone().sub(knee);
    const name = `lowerleg${side}`;
    const forward = new THREE.Vector3(0, 0.25, 1).normalize();
    part(name, DOME, STEEL_LIGHT, knee.clone().add(new THREE.Vector3(0, 0.01, 0.07)), quatOf(forward), [0.07, 0.045, 0.078]);
    part(name, CYL, BRASS, knee.clone().add(new THREE.Vector3(0, 0.01, 0.07)), quatOf(forward), [0.074, 0.013, 0.082]);
    const q = quatOf(dir);
    const center = lerp(knee, ankle, 0.42).add(new THREE.Vector3(0, 0, 0.082));
    part(name, BOX, STEEL, center, q, [0.11, dir.length() * 0.66, 0.03]);
    part(name, BOX, BRASS, center.clone().add(new THREE.Vector3(0, 0, 0.018)), q, [0.034, dir.length() * 0.6, 0.014]);
    part(name, BOX, BRASS, lerp(knee, ankle, 0.08).add(new THREE.Vector3(0, 0, 0.082)), q, [0.12, 0.016, 0.036]);
  }

  // ── 頭髮：腦後與頭頂多幾束翹起的髮尖、後頸兩束長髮 ──
  {
    const head = at('head');
    const center = head.clone().add(new THREE.Vector3(0, 0.2, 0.01));
    const R = 0.145;
    const spikes = [
      [0, 0.8, -0.6], [0.45, 0.85, -0.3], [-0.45, 0.85, -0.3], [0.7, 0.55, -0.45], [-0.7, 0.55, -0.45],
      [0, 0.35, -0.93], [0.35, 0.3, -0.88], [-0.35, 0.3, -0.88],
    ];
    spikes.forEach((v, i) => {
      const dir = new THREE.Vector3(...v).normalize();
      const long = 0.12 + (i % 3) * 0.025;
      part('head', CONE, HAIR[i % 3], center.clone().addScaledVector(dir, R * 0.93 + long * 0.4), quatOf(dir), [0.028, long, 0.028]);
    });
    for (const sx of [-1, 1]) {
      const dir = new THREE.Vector3(sx * 0.25, -0.55, -0.8).normalize();
      part('head', CONE, HAIR[sx > 0 ? 1 : 2], center.clone().add(new THREE.Vector3(sx * 0.05, -0.1, -0.12)).addScaledVector(dir, 0.07), quatOf(dir.clone().negate()), [0.024, 0.15, 0.024]);
    }
    // 髮飾：腦後一個小黃銅環
    part('head', CYL, BRASS, center.clone().add(new THREE.Vector3(0.1, 0.02, -0.1)), quatOf(new THREE.Vector3(0.6, 0, -0.8)), [0.032, 0.012, 0.032]);
  }

  // ── 胸前火焰寶石、腰間餘燼吊飾 ──
  part('chest', GEM, BRASS, new THREE.Vector3(0, 1.07, 0.158), none, [0.05, 0.065, 0.024]);
  part('chest', GEM, EMBER, new THREE.Vector3(0, 1.07, 0.172), none, [0.033, 0.045, 0.02], true);
  {
    const anchor = new THREE.Vector3(0.175, 0.8, 0.105);
    const orb = new THREE.Vector3(0.205, 0.66, 0.125);
    for (let n = 0; n <= 4; n += 1) {
      const p = lerp(anchor, orb, n / 5);
      part('hips', BOX, BRASS, p, none, [0.011, 0.016, 0.011]);
    }
    part('hips', SPHERE, BRASS, orb.clone().add(new THREE.Vector3(0, 0.002, 0)), none, [0.034, 0.034, 0.034]);
    part('hips', SPHERE, EMBER, orb.clone().add(new THREE.Vector3(0, 0, 0.012)), none, [0.026, 0.026, 0.026], true);
  }

  // ── 第二批細節 ──
  // 靴子：鋼製護趾、腳踝的皮扣帶加黃銅扣
  for (const side of ['l', 'r']) {
    const toes = at(`toes${side}`);
    const foot = at(`foot${side}`);
    part(`foot${side}`, SPHERE, STEEL, toes.clone().add(new THREE.Vector3(0, 0.03, 0.025)), none, [0.058, 0.042, 0.085]);
    part(`foot${side}`, CYL, BRASS, toes.clone().add(new THREE.Vector3(0, 0.035, -0.035)), quatOf(new THREE.Vector3(0, 0.15, 1)), [0.062, 0.012, 0.07]);
    part(`foot${side}`, CYL, LEATHER, foot.clone().add(new THREE.Vector3(0, 0.05, 0)), none, [0.088, 0.03, 0.088]);
    part(`foot${side}`, BOX, BRASS, foot.clone().add(new THREE.Vector3(0, 0.05, 0.085)), none, [0.03, 0.036, 0.012]);
  }
  // 大腿的皮綁帶與黃銅扣
  for (const side of ['l', 'r']) {
    const hip = at(`upperleg${side}`);
    const knee = at(`lowerleg${side}`);
    const q = quatOf(knee.clone().sub(hip));
    const c = lerp(hip, knee, 0.42);
    part(`upperleg${side}`, CYL, LEATHER, c, q, [0.1, 0.034, 0.1]);
    part(`upperleg${side}`, BOX, BRASS, c.clone().add(new THREE.Vector3(0, 0, 0.098)), q, [0.034, 0.04, 0.012]);
  }
  // 手套：指節處一圈鋼環加三顆鉚釘
  for (const side of ['l', 'r']) {
    const wrist = at(`wrist${side}`);
    const hand = at(`hand${side}`);
    const dir = hand.clone().sub(wrist);
    const q = quatOf(dir);
    const c = hand.clone().addScaledVector(dir.clone().normalize(), 0.015);
    part(`hand${side}`, CYL, STEEL, c, q, [0.05, 0.03, 0.05]);
    for (let n = 0; n < 3; n += 1) {
      const a = (n - 1) * 0.7;
      part(`hand${side}`, SPHERE, BRASS, c.clone().add(new THREE.Vector3(Math.sin(a) * 0.05, 0.0, Math.cos(a) * 0.05)), none, [0.01, 0.01, 0.01]);
    }
  }
  // 腰後：左後方一個小皮袋、右後方一串鑰匙圈
  part('hips', BOX, LEATHER_LIGHT, new THREE.Vector3(0.15, 0.76, -0.1), none, [0.09, 0.1, 0.06]);
  part('hips', BOX, LEATHER, new THREE.Vector3(0.15, 0.805, -0.105), none, [0.095, 0.04, 0.066]);
  part('hips', SPHERE, BRASS, new THREE.Vector3(0.15, 0.79, -0.138), none, [0.014, 0.014, 0.008]);
  part('hips', new THREE.TorusGeometry(1, 0.2, 6, 14), BRASS, new THREE.Vector3(-0.15, 0.8, -0.095), none, [0.03, 0.03, 0.03]);
  for (let n = 0; n < 3; n += 1) {
    part('hips', BOX, STEEL_LIGHT, new THREE.Vector3(-0.15 + (n - 1) * 0.022, 0.745, -0.095), none, [0.012, 0.05, 0.006]);
  }
  // 圍巾別針
  part('chest', new THREE.TorusGeometry(1, 0.22, 6, 14), BRASS, new THREE.Vector3(0.02, 1.22, 0.128), none, [0.03, 0.03, 0.03]);
  part('chest', SPHERE, EMBER, new THREE.Vector3(0.02, 1.22, 0.135), none, [0.014, 0.014, 0.01], true);
  // 披風的黃銅搭扣：兩邊肩膀各一顆
  for (const sx of [-1, 1]) part('chest', CYL, BRASS, new THREE.Vector3(sx * 0.1, 1.2, -0.095), quatOf(new THREE.Vector3(0, 0, -1)), [0.03, 0.014, 0.03]);
  // 側髮：耳前垂下的兩小束
  {
    const center = at('head').add(new THREE.Vector3(0, 0.2, 0.01));
    for (const sx of [-1, 1]) {
      const dir = new THREE.Vector3(sx * 0.1, -1, 0.15).normalize();
      part('head', CONE, HAIR[sx > 0 ? 1 : 0], center.clone().add(new THREE.Vector3(sx * 0.128, -0.02, 0.04)).addScaledVector(dir, 0.045), quatOf(dir.clone().negate()), [0.022, 0.1, 0.022]);
    }
  }

  // ── 把合併好的零件掛上骨頭 ──
  const materials = [];
  const toon = toonMaterial({ vertexColors: true });
  materials.push(toon);
  const glow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  for (const { bone, glow: isGlow, geometries } of groups.values()) {
    const mesh = new THREE.Mesh(mergeGeometries(geometries, false), isGlow ? glow : toon);
    mesh.name = `主角裝備-${bone.name}${isGlow ? '-發光' : ''}`;
    mesh.castShadow = !isGlow;
    mesh.frustumCulled = false;
    bone.add(mesh);
  }

  // ── 披風：真正的布料模擬（verlet），會被身體和手臂擋住，不穿模 ──
  const cape = createCape(model, bones, backSlot, toon);

  return { materials, step: cape.step };
}

// ───────────── 披風的布料模擬 ─────────────
// 一塊 7×10 個點的布：最上面一排釘在胸骨上（跟著身體走），其餘的點受重力、空氣阻力和一點風，
// 相鄰的點用固定距離連在一起（含斜向和跨一格的彎曲限制，布才不會縮成一團）。
// 每次迭代都把點推出身體（軀幹、手臂、大腿）的膠囊碰撞體之外，所以披風不會穿進身體裡。
// 在世界座標裡算，所以主角跑、跳、轉身時，披風會因為慣性自然甩起來、落下。
const CAPE_COLS = 7;
const CAPE_ROWS = 10;
const CAPE_W = 0.36;
const CAPE_L = 0.56;
const CAPE_COLOR = 0xa8321f;
const CAPE_TRIM = 0xe0a43e;

function createCape(model, bones, backSlot, toon) {
  const count = CAPE_COLS * CAPE_ROWS;
  const index = (r, c) => r * CAPE_COLS + c;
  const rest = [];
  const colors = [];
  const color = new THREE.Color();
  for (let r = 0; r < CAPE_ROWS; r += 1) {
    for (let c = 0; c < CAPE_COLS; c += 1) {
      const u = c / (CAPE_COLS - 1) - 0.5;
      let v = r / (CAPE_ROWS - 1);
      // 下緣做成三個尖角
      if (r === CAPE_ROWS - 1) v -= [0.2, 0.02, 0.2, 0.02, 0.2, 0.02, 0.2][c];
      rest.push(new THREE.Vector3(u * CAPE_W, -v * CAPE_L, 0));
      const edge = Math.abs(u) > 0.43 || r === CAPE_ROWS - 1;
      color.set(edge ? CAPE_TRIM : CAPE_COLOR).multiplyScalar((1 - v * 0.35) * (1 + 0.12 * Math.sin(u * 17)));
      colors.push(color.r, color.g, color.b);
    }
  }
  const links = [];
  const link = (a, b) => links.push([a, b, rest[a].distanceTo(rest[b])]);
  for (let r = 0; r < CAPE_ROWS; r += 1) {
    for (let c = 0; c < CAPE_COLS; c += 1) {
      if (c + 1 < CAPE_COLS) link(index(r, c), index(r, c + 1));
      if (r + 1 < CAPE_ROWS) link(index(r, c), index(r + 1, c));
      if (r + 1 < CAPE_ROWS && c + 1 < CAPE_COLS) {
        link(index(r, c), index(r + 1, c + 1));
        link(index(r, c + 1), index(r + 1, c));
      }
      if (r + 2 < CAPE_ROWS) link(index(r, c), index(r + 2, c));
    }
  }
  const triangles = [];
  for (let r = 0; r < CAPE_ROWS - 1; r += 1) {
    for (let c = 0; c < CAPE_COLS - 1; c += 1) {
      const a = index(r, c);
      triangles.push(a, a + CAPE_COLS, a + 1, a + 1, a + CAPE_COLS, a + CAPE_COLS + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(triangles);
  const material = toonMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = '主角披風';
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  model.add(mesh);

  // 披風上緣釘在胸骨：用胸骨的局部座標記住（站姿下，在背中央、肩膀的高度）
  const chest = bones.get('chest');
  model.updateMatrixWorld(true);
  const shoulderY = bones.get('upperarml').getWorldPosition(new THREE.Vector3()).y + 0.05;
  const anchorsLocal = [];
  for (let c = 0; c < CAPE_COLS; c += 1) {
    const world = new THREE.Vector3(rest[c].x, shoulderY, -0.115 - 0.015 * Math.abs(rest[c].x / CAPE_W) * 2);
    anchorsLocal.push(chest.worldToLocal(world.clone()));
  }

  // 碰撞體：軀幹、兩隻手臂、兩條大腿（都是兩端點加半徑的膠囊）
  const joint = (name) => bones.get(name);
  const capsules = [
    { a: 'hips', b: 'chest', ra: 0.125, rb: 0.125, lift: [0, 0, 0], top: [0, 0.2, 0] },
    { a: 'upperarml', b: 'lowerarml', ra: 0.07, rb: 0.062 },
    { a: 'upperarmr', b: 'lowerarmr', ra: 0.07, rb: 0.062 },
    { a: 'upperlegl', b: 'lowerlegl', ra: 0.1, rb: 0.085 },
    { a: 'upperlegr', b: 'lowerlegr', ra: 0.1, rb: 0.085 },
  ].map((spec) => ({ ...spec, pa: new THREE.Vector3(), pb: new THREE.Vector3() }));

  const points = Array.from({ length: count }, () => new THREE.Vector3());
  const previous = Array.from({ length: count }, () => new THREE.Vector3());
  const anchorsWorld = anchorsLocal.map(() => new THREE.Vector3());
  let initialised = false;
  let lastTime = performance.now();
  let clock = 0;
  const gravity = new THREE.Vector3(0, -9.8, 0);
  const wind = new THREE.Vector3();
  const temp = new THREE.Vector3();
  const closest = new THREE.Vector3();
  const delta = new THREE.Vector3();
  const inverseModel = new THREE.Matrix4();
  const MARGIN = 0.016; // 布的厚度，離身體保持一點點距離

  function backItemEquipped() {
    let found = false;
    backSlot?.traverseVisible((object) => { if (object.isMesh || object.isInstancedMesh) found = true; });
    return found;
  }

  function pushOutOfCapsules(p) {
    for (const { pa, pb, ra, rb } of capsules) {
      delta.copy(pb).sub(pa);
      const length2 = delta.lengthSq() || 1e-6;
      const t = clamp(temp.copy(p).sub(pa).dot(delta) / length2, 0, 1);
      closest.copy(pa).addScaledVector(delta, t);
      const radius = ra + (rb - ra) * t + MARGIN;
      temp.copy(p).sub(closest);
      const distance = temp.length();
      if (distance < radius) {
        if (distance < 1e-5) temp.set(0, 0, -1);
        else temp.multiplyScalar(1 / distance);
        p.copy(closest).addScaledVector(temp, radius);
      }
    }
  }

  function step() {
    const now = performance.now();
    const dt = Math.min(0.033, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    clock += dt;
    mesh.visible = !backItemEquipped();
    if (!mesh.visible) return;
    // 目前這一格的錨點與碰撞體位置（世界座標）
    for (let c = 0; c < CAPE_COLS; c += 1) anchorsWorld[c].copy(anchorsLocal[c]).applyMatrix4(chest.matrixWorld);
    for (const cap of capsules) {
      joint(cap.a).getWorldPosition(cap.pa);
      joint(cap.b).getWorldPosition(cap.pb);
      if (cap.top) { cap.pa.y += 0.0; cap.pb.add(temp.set(...cap.top).applyQuaternion(model.getWorldQuaternion(new THREE.Quaternion()))); }
    }
    if (!initialised) {
      // 第一次：布整片直直垂下
      for (let r = 0; r < CAPE_ROWS; r += 1) {
        for (let c = 0; c < CAPE_COLS; c += 1) {
          const i = index(r, c);
          points[i].copy(anchorsWorld[c]).add(temp.set(0, rest[i].y, 0));
          previous[i].copy(points[i]);
        }
      }
      initialised = true;
    }
    // 風：很輕的緩慢擺動（左右、前後），讓靜止時也有點生氣
    wind.set(Math.sin(clock * 1.3) * 0.8 + Math.sin(clock * 3.1) * 0.3, 0, Math.cos(clock * 0.9) * 0.5);
    const damping = 0.975;
    for (let i = CAPE_COLS; i < count; i += 1) {
      const p = points[i];
      temp.copy(p).sub(previous[i]).multiplyScalar(damping);
      previous[i].copy(p);
      p.add(temp).addScaledVector(gravity, dt * dt).addScaledVector(wind, dt * dt);
    }
    for (let c = 0; c < CAPE_COLS; c += 1) {
      previous[c].copy(points[c]);
      points[c].copy(anchorsWorld[c]);
    }
    for (let iteration = 0; iteration < 5; iteration += 1) {
      for (const [a, b, length] of links) {
        const pa = points[a];
        const pb = points[b];
        delta.copy(pb).sub(pa);
        const distance = delta.length() || 1e-6;
        const diff = (distance - length) / distance;
        const wa = a < CAPE_COLS ? 0 : 1;
        const wb = b < CAPE_COLS ? 0 : 1;
        const total = wa + wb;
        if (!total) continue;
        pa.addScaledVector(delta, diff * wa / total);
        pb.addScaledVector(delta, -diff * wb / total);
      }
      for (let i = CAPE_COLS; i < count; i += 1) pushOutOfCapsules(points[i]);
    }
    // 寫回幾何（換成模型的局部座標）
    inverseModel.copy(model.matrixWorld).invert();
    for (let i = 0; i < count; i += 1) {
      temp.copy(points[i]).applyMatrix4(inverseModel);
      positions[i * 3] = temp.x;
      positions[i * 3 + 1] = temp.y;
      positions[i * 3 + 2] = temp.z;
    }
    geometry.attributes.position.needsUpdate = true;
    geometry.computeVertexNormals();
  }

  return { mesh, step };
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}
