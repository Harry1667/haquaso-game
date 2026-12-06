import * as THREE from 'three';
import { toonMaterial, toonLight } from './toon.js';
import { addForgeDetail } from './mountain-forge.js';
import { BLADE, buildDecor, buildTree, createSway } from './mountain-decor.js';

const BOX = new THREE.BoxGeometry();
const STONE = new THREE.IcosahedronGeometry(1, 0);
const LEAVES = new THREE.IcosahedronGeometry(1, 1);
const TRUNK = new THREE.CylinderGeometry(0.58, 1, 1, 6);
const SPIRE = new THREE.ConeGeometry(1, 1, 5);
const FLAT = new THREE.PlaneGeometry();
const STEM = new THREE.CylinderGeometry(0.6, 1, 1, 4);
const GLOW = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });

// 擋人的方盒：用每個頂點轉過去之後的實際範圍，而不是把整個外框轉過去（那樣歪斜的石頭會多出一大圈空氣牆）。
// 圓形的東西（石頭、圓柱）水平方向再縮一點，因為方盒的四個角本來就是空的。
const _corner = new THREE.Vector3();
function tightBounds(geometry, matrix) {
  const box = new THREE.Box3();
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i += 1) {
    box.expandByPoint(_corner.fromBufferAttribute(position, i).applyMatrix4(matrix));
  }
  if (geometry.type !== 'BoxGeometry') {
    const cx = (box.min.x + box.max.x) / 2;
    const cz = (box.min.z + box.max.z) / 2;
    const hx = (box.max.x - box.min.x) / 2 * 0.88;
    const hz = (box.max.z - box.min.z) / 2 * 0.88;
    box.min.x = cx - hx;
    box.max.x = cx + hx;
    box.min.z = cz - hz;
    box.max.z = cz + hz;
  }
  return box;
}

function createBatches(root) {
  const groups = new Map();
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  function add(geometry, color, position, scale, rotation = [0, 0, 0], material = toon, shadow = true, kind = '') {
    const key = `${geometry.id}/${material.id}/${shadow}/${kind}`;
    if (!groups.has(key)) groups.set(key, { geometry, material, shadow, kind, items: [] });
    dummy.position.set(...position);
    dummy.scale.set(...scale);
    dummy.rotation.set(...rotation);
    dummy.updateMatrix();
    groups.get(key).items.push({ matrix: dummy.matrix.clone(), color: tint.set(color).clone() });
  }
  const toon = toonMaterial();
  // 只擋人、不畫的碰撞盒：斜放的長形東西用一串小方盒貼住，避免整根的外框變成空氣牆
  const blocks = [];
  function block(position, scale, rotation = [0, 0, 0]) {
    dummy.position.set(...position);
    dummy.scale.set(...scale);
    dummy.rotation.set(...rotation);
    dummy.updateMatrix();
    blocks.push(dummy.matrix.clone());
  }
  function finish() {
    const cameraSolids = [];
    const colliders = [];
    for (const { geometry, material, shadow, kind, items } of groups.values()) {
      const mesh = new THREE.InstancedMesh(geometry, material, items.length);
      items.forEach(({ matrix, color }, i) => {
        mesh.setMatrixAt(i, matrix);
        mesh.setColorAt(i, color);
        if (kind === 'solid') {
          if (!geometry.boundingBox) geometry.computeBoundingBox();
          colliders.push({ bounds: tightBounds(geometry, matrix) });
        }
      });
      mesh.castShadow = shadow;
      mesh.receiveShadow = material === toon || material.userData.receiveShadow === true;
      // 'camera'：只讓鏡頭會被擋住，碰撞另外用 block 貼合
      if (kind === 'solid' || kind === 'camera') cameraSolids.push(mesh);
      if (kind === 'ground') mesh.userData.terrain = 'finish';
      root.add(mesh);
    }
    for (const matrix of blocks) colliders.push({ bounds: tightBounds(BOX, matrix) });
    return { cameraSolids, colliders };
  }
  return {
    add, finish, block,
    visualSolid(geometry, color, position, scale, rotation) {
      add(geometry, color, position, scale, rotation, toon, true, 'camera');
    },
    solid(geometry, color, position, scale, rotation) {
      add(geometry, color, position, scale, rotation, toon, true, 'solid');
    },
    ground(geometry, color, position, scale) {
      add(geometry, color, position, scale, undefined, toon, true, 'ground');
    },
  };
}

export function buildScenery(scene, root, layout) {
  const { platforms, zones, forges, entries, stairs, wall, launch, landingZ,
    boulderPosition, seaY, groundHeight, obstacles } = layout;
  const batch = createBatches(root);
  const environment = createEnvironment(scene, root, zones[3], seaY);
  const updateForgeDetail = addForgeDetail(root, forges);
  const markers = forges.map((forge) => {
    obstacles.push({ x: forge.x, z: forge.z, r: 1.43 });
    return addForge(root, batch, forge);
  });

  // 步道：[所在層, 折線點, 半寬, 顏色, 終點高度]。裝飾的擺放規則也靠這份清單避開步道。
  const trails = [
    { tier: 0, points: [[0, 14], [0, 9], [0.8, 4], [2.4, -2], [1.1, -8], [stairs.x, stairs.near[1]]],
      y: zones[0].center.y, half: 1.1, color: 0xb0a14c },
    // 岩壁腳下用平台高度，牆頂與後方坡道由岩體網格繪製。
    { tier: 1, points: [[stairs.x, stairs.far[1]], [2, -26], [0.2, -31], [1.1, -38], [wall.x, wall.near[1] + 0.12]],
      y: zones[1].center.y, half: 1.2, color: 0xb49352 },
    { tier: 2, points: [[wall.x, wall.far[1]], [1.5, -55], [-1.8, -61], [-3.6, -67], [launch.x, launch.near[1]]],
      y: zones[2].center.y, half: 1.15, color: 0x897984 },
    { tier: 2, points: [[launch.x, launch.near[1]], [launch.x, launch.far[1]]],
      y: launch.near[0], half: 1.15, color: 0x897984, endY: launch.far[0] },
    { tier: 3, points: [[launch.x, landingZ], [launch.x, -101], [-1, -104]],
      y: zones[3].center.y, half: 1.15, color: 0x54445b },
  ];
  for (const trail of trails) addTrail(root, trail.points, trail.y, trail.half, trail.color, trail.endY);

  addStairs(batch, stairs, obstacles);
  addBounceMarker(root, wall, zones[1].center.y);
  addCliffMarkers(batch, launch, landingZ, zones[3].center.y, obstacles);
  addRuins(batch, groundHeight, obstacles);
  addSummit(batch, zones[3], obstacles);

  const geo = { BOX, STONE, LEAVES, TRUNK, SPIRE, STEM, GLOW };
  const trees = [
    [[-10.8, 6], [10, 7], [-12, -5], [11.8, -4], [-8.4, -10.9], [7.5, -10.6]],
    [[-4, -28.8], [9, -27.8], [-7, -32.5], [14.7, -32.5], [-8.2, -38], [15, -38.5],
      [-6, -41.8], [11.4, -43.2], [-1.8, -43.5], [6.9, -35], [9, -40]],
  ];
  const canopies = [];
  const treeSpots = [];
  trees.forEach((grove, level) => {
    grove.forEach(([x, z], i) => {
      const scale = 0.85 + 0.44 * Math.sin((i + 2) * 2.2) ** 2;
      const tree = buildTree(root, batch, geo, x, zones[level].center.y, z, scale, i, level);
      canopies.push(tree);
      treeSpots.push({ x, z, level, s: scale });
      obstacles.push({ x, z, r: tree.trunkRadius });
    });
  });

  const swayBlade = createSway(BLADE, { amp: 0.1, speed: 2.4, gradient: [[0.6, 0.66, 0.5], [1.18, 1.14, 0.8]], leaf: true });
  let seed = 4927;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (const [index, surface] of platforms.slice(0, 3).entries()) {
    const { x, y, z } = surface.zone.center;
    for (let i = 0; i < 80; i += 1) {
      const angle = random() * Math.PI * 2;
      const radius = surface.zone.radius * (0.57 + random() * 0.54);
      const px = x + radius * Math.cos(angle);
      const pz = z + radius * Math.sin(angle);
      if (groundHeight(px, pz) !== y || Math.abs(px - entries[index].x) < 3.7) continue;
      const scale = 0.22 + random() * 0.46;
      if (i % 9 === 0) {
        const tooClose = surface.zone.spawns.some((spawn) => Math.hypot(spawn.x - px, spawn.z - pz) < 1.5);
        if (tooClose) continue;
        batch.solid(STONE, index === 2 ? 0x51455d : 0xb89160, [px, y + scale * 0.22, pz],
          [scale * 1.4, scale, scale], [0.35, angle, 0.4]);
        obstacles.push({ x: px, z: pz, r: scale * 1.4 });
      } else if (index < 2) {
        const shade = i % 3 ? 0x739631 : 0xa9ba44;
        batch.add(BLADE, shade, [px, y, pz], [0.18, scale * 1.1, scale * 0.6], [0, angle, -0.32], swayBlade, false);
        batch.add(BLADE, shade, [px + 0.13, y, pz], [0.15, scale * 0.85, scale * 0.5], [0, angle + 2, 0.36], swayBlade, false);
      }
    }
  }

  const decor = buildDecor({
    batch, root, platforms, zones, forges, entries, trails, groundHeight, obstacles, stairs, wall, launch, landingZ,
    geo, treeSpots, seaY,
  });
  const { cameraSolids, colliders } = batch.finish();
  const boulder = addBoulder(root, boulderPosition);
  boulder.updateWorldMatrix(true, true);
  // 裂石的碰撞要貼合看得到的石頭：每一顆（橢球）沿高度切成薄層，每層各用一個剛好包住的方盒。
  // 整顆只用一個方盒會把歪斜的橢球包得太鬆，主角還沒踏上石階就被擋住，像隱形牆。
  colliders.push(...boulder.children.filter((part) => part.isMesh && part.geometry === LEAVES)
    .flatMap((part) => sliceEllipsoid(part, boulder)));
  const sight = new THREE.Line3();
  const nearest = new THREE.Vector3();
  function fadeCanopies(eye, camera, dt) {
    sight.set(eye, camera);
    for (const { mesh, center, radius } of canopies) {
      sight.closestPointToPoint(center, true, nearest);
      const distance = nearest.distanceTo(center);
      const opacity = THREE.MathUtils.smoothstep(distance, radius * 0.5, radius + 0.6);
      mesh.material.opacity = Math.min(opacity, THREE.MathUtils.damp(mesh.material.opacity, opacity, 8, dt));
      // 完全不透明時走不透明的繪製（葉片很多，透明混色會很吃效能）
      const fading = mesh.material.opacity < 0.995;
      mesh.material.transparent = fading;
      mesh.material.depthWrite = !fading;
      mesh.visible = mesh.material.opacity > 0.02;
    }
  }
  let elapsed = 0;
  function update(dt, position) {
    elapsed += dt;
    environment(elapsed, position);
    decor.update(dt, position, elapsed);
    updateForgeDetail(elapsed);
    markers.forEach(({ icon, flame, light, forge }, index) => {
      const near = Math.hypot(position.x - forge.x, position.y - forge.y, position.z - forge.z) <= 3.5;
      icon.position.y = forge.y + 3.59 + 0.10 * Math.sin(elapsed * 2.8 + index);
      icon.rotation.y = Math.atan2(position.x - forge.x, position.z - forge.z);
      icon.scale.setScalar(near ? 0.77 : 0.65);
      icon.material.color.set(near ? 0xfff2a0 : 0xd59441);
      flame.scale.y = 0.62 + 0.11 * Math.sin(elapsed * 9 + index * 2);
      light.intensity = 8 + 1.4 * Math.sin(elapsed * 7 + index);
    });
  }
  return { boulder, update, cameraSolids, colliders, fadeCanopies };
}

function addTrail(root, points, startY, width, color, endY = startY) {
  const positions = [];
  const indices = [];
  const startZ = points[0][1];
  const endZ = points.at(-1)[1];
  for (let i = 0; i < points.length; i += 1) {
    const [x, z] = points[i];
    const y = THREE.MathUtils.lerp(startY, endY, (z - startZ) / (endZ - startZ));
    const w = i === 0 || i === points.length - 1 ? width : width * (1 + 0.22 * Math.sin(i * 4.2));
    positions.push(x - w, y + 0.018, z, x + w, y + 0.018, z);
  }
  for (let i = 0; i < positions.length / 3 - 2; i += 2) indices.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const trail = new THREE.Mesh(geometry, toonMaterial({ color }));
  trail.userData.terrain = 'finish';
  trail.receiveShadow = true;
  root.add(trail);
}

function addStairs(batch, { x, width, near, far }, obstacles) {
  const steps = 40;
  const run = (near[1] - far[1]) / steps;
  const rise = (far[0] - near[0]) / steps;
  for (let step = 0; step < steps; step += 1) {
    const z = near[1] - (step + 0.5) * run;
    // 石階以連續的岩面為底，踏面在坡線上下各不超過 0.075 公尺。
    for (let tile = 0; tile < 3; tile += 1) {
      batch.ground(BOX, (step + tile) % 4 === 0 ? 0xb98e64 : 0xc7a076,
        [x + (tile - 1) * (width / 3), near[0] + (step + 0.5) * rise - 0.105, z],
        [width / 3 - 0.045, 0.212, run - 0.018]);
    }
  }
  for (const side of [-1, 1]) {
    for (let i = 3; i < steps; i += 7) {
      const edgeX = x + width / 2 * side;
      const z = near[1] - i * run;
      obstacles.push({ x: edgeX, z, r: 0.49 });
      batch.solid(BOX, 0x9a785b, [edgeX, near[0] + i * rise + 0.16, z],
        [0.55, 0.65, 0.8], [0, side * 0.06, 0]);
    }
  }
}

function addForge(root, batch, forge) {
  const { x, y, z } = forge;
  const stone = y < 10 ? 0xa47a54 : 0x776177;
  const edge = y < 10 ? 0xc49e72 : 0xae8a98;
  batch.solid(BOX, edge, [x, y + 0.15, z], [2.25, 0.3, 1.75]);
  batch.solid(BOX, stone, [x, y + 0.91, z - 0.28], [1.92, 1.3, 1.05]);
  batch.solid(BOX, stone, [x, y + 1.68, z - 0.31], [1.96, 0.38, 1.16]);
  batch.solid(BOX, stone, [x, y + 2.43, z - 0.37], [0.69, 1.28, 0.63]);
  batch.solid(BOX, edge, [x, y + 3.12, z - 0.37], [0.84, 0.2, 0.77]);
  batch.solid(BOX, edge, [x, y + 2.59, z - 0.37], [0.75, 0.11, 0.69]);
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 2; i += 1) {
      batch.solid(BOX, i ? stone : edge, [x + sign * 0.76, y + 0.48 + i * 0.31, z + 0.46], [0.39, 0.28, 0.56]);
    }
  }
  const arch = new THREE.Shape();
  arch.moveTo(-0.62, 0.29);
  arch.lineTo(0.62, 0.29);
  arch.lineTo(0.62, 0.91);
  arch.absarc(0, 0.91, 0.62, 0, Math.PI, false);
  arch.closePath();
  const mouth = new THREE.Mesh(new THREE.ShapeGeometry(arch, 10), new THREE.MeshBasicMaterial({ color: 0x301216 }));
  mouth.position.set(x, y, z + 0.37);
  root.add(mouth);
  for (let i = 0; i <= 6; i += 1) {
    const a = i * Math.PI / 6;
    batch.solid(BOX, i % 2 ? stone : edge, [x + 0.75 * Math.cos(a), y + 0.93 + 0.75 * Math.sin(a), z + 0.49],
      [0.33, 0.32, 0.52], [0, 0, a]);
  }
  const flame = new THREE.Mesh(STONE, new THREE.MeshBasicMaterial({ color: 0xffa527, toneMapped: false }));
  flame.position.set(x, y + 0.61, z + 0.52);
  flame.scale.set(0.52, 0.66, 0.17);
  for (const sign of [-1, 1]) {
    batch.add(STONE, sign > 0 ? 0xff751d : 0xffd34a, [x + sign * 0.22, y + 0.49, z + 0.62],
      [0.25, 0.32, 0.14], [0.1, 0, sign * 0.42], GLOW, false);
  }
  const light = new THREE.PointLight(0xff6c2e, 8, 6, 2);
  light.position.set(x, y + 1.03, z + 1.22);
  const icon = new THREE.Mesh(anvilGeometry, new THREE.MeshBasicMaterial({
    color: 0xd59441, side: THREE.DoubleSide, toneMapped: false,
  }));
  icon.position.set(x, y + 3.59, z);
  root.add(flame, light, icon);
  return { icon, flame, light, forge };
}

const anvilGeometry = (() => {
  const shape = new THREE.Shape();
  const points = [[-0.55, 0.26], [0.29, 0.26], [0.29, 0.15], [0.52, 0.15], [0.26, -0.03],
    [0.08, -0.08], [0.13, -0.19], [0.26, -0.19], [0.26, -0.33], [-0.38, -0.33],
    [-0.38, -0.19], [-0.23, -0.19], [-0.18, -0.04], [-0.42, -0.04]];
  shape.moveTo(...points[0]);
  for (const point of points.slice(1)) shape.lineTo(...point);
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
})();

// 把一顆半徑 1 的球（已縮放、旋轉成橢球）沿高度切層，回傳每層的方形障礙。
// 取樣點在外接球面上，所以碰撞範圍只會比看得到的多面體大一點點，不會讓主角卡進石頭。
const SLICE_HEIGHT = 0.4;
function sliceEllipsoid(part, gate) {
  const slices = new Map();
  const point = new THREE.Vector3();
  const samples = 1500;
  for (let i = 0; i < samples; i += 1) {
    // 黃金角螺旋：球面上均勻分布的點。
    const y = 1 - 2 * (i + 0.5) / samples;
    const ring = Math.sqrt(1 - y * y);
    const angle = i * Math.PI * (3 - Math.sqrt(5));
    point.set(ring * Math.cos(angle), y, ring * Math.sin(angle)).applyMatrix4(part.matrixWorld);
    const layer = Math.floor(point.y / SLICE_HEIGHT);
    if (!slices.has(layer)) slices.set(layer, new THREE.Box3());
    slices.get(layer).expandByPoint(point);
  }
  const layers = [...slices.keys()].sort((a, b) => a - b);
  return layers.map((layer) => {
    const bounds = slices.get(layer);
    // 橢球在一層裡最寬的地方可能落在層的上下緣：把相鄰兩層的水平範圍也併進來，寧可略大不要有縫。
    for (const near of [layer - 1, layer + 1]) {
      const other = slices.get(near);
      if (!other) continue;
      bounds.min.x = Math.min(bounds.min.x, other.min.x);
      bounds.max.x = Math.max(bounds.max.x, other.max.x);
      bounds.min.z = Math.min(bounds.min.z, other.min.z);
      bounds.max.z = Math.max(bounds.max.z, other.max.z);
    }
    return bounds;
  }).map((bounds, index) => {
    const box = bounds.clone();
    box.min.y = layers[index] * SLICE_HEIGHT;
    box.max.y = (layers[index] + 1) * SLICE_HEIGHT;
    return { bounds: box, gate };
  });
}

function addBoulder(root, position) {
  const boulder = new THREE.Group();
  boulder.position.copy(position);
  const material = toonMaterial({ color: 0x907358 });
  const accent = toonMaterial({ color: 0xb28e69 });
  for (const [x, y, z, sx, sy, sz, angle] of [
    [-2.35, 1.38, 0, 1.58, 2.09, 1.34, 0.25],
    [-0.59, 1.96, -0.25, 1.85, 3.1, 1.5, -0.1],
    [1.8, 1.68, -0.43, 1.82, 2.67, 1.36, 0.4],
    [2.83, 0.75, 0.27, 1.13, 1.83, 1.28, -0.3],
  ]) {
    const body = new THREE.Mesh(LEAVES, x > 2 ? accent : material);
    body.position.set(x, y, z);
    body.scale.set(sx, sy, sz);
    body.rotation.set(0.12, x, angle);
    body.castShadow = true;
    body.receiveShadow = true;
    boulder.add(body);
  }
  const crackMaterial = new THREE.MeshBasicMaterial({ color: 0xffb447, toneMapped: false });
  const seams = new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints([
      [-1.27, 3.46, 0.93], [-1.02, 2.96, 1.21], [-1.02, 2.96, 1.21], [-1.26, 2.51, 1.44],
      [-1.26, 2.51, 1.44], [-0.84, 1.95, 1.48], [-0.84, 1.95, 1.48], [-1.12, 1.37, 1.45],
    ].map((point) => new THREE.Vector3(...point))),
    new THREE.LineBasicMaterial({ color: 0x342521 }),
  );
  boulder.add(seams);
  boulder.userData.cracks = [
    [[-1.3, 3.1, 0.91], [-0.9, 2.35, 1.12], [-1.08, 1.55, 1.2]],
    [[0.3, 1.02, 1.09], [0.49, 1.88, 1.13], [0.22, 2.52, 1.02]],
  ].map((points) => {
    const crack = new THREE.Group();
    for (let i = 1; i < points.length; i += 1) {
      const a = new THREE.Vector3(...points[i - 1]);
      const b = new THREE.Vector3(...points[i]);
      const piece = new THREE.Mesh(BOX, crackMaterial);
      piece.position.copy(a).lerp(b, 0.5);
      piece.scale.set(0.075, a.distanceTo(b), 0.07);
      piece.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.sub(a).normalize());
      crack.add(piece);
    }
    crack.visible = false;
    boulder.add(crack);
    return crack;
  });
  root.add(boulder);
  return boulder;
}

function addBounceMarker(root, { x, near }, y) {
  const marker = new THREE.Group();
  marker.name = '彈跳起點';
  marker.position.set(x, y + 0.024, near[1] + 1.25);
  marker.rotation.x = -Math.PI / 2;
  const base = new THREE.Mesh(new THREE.CircleGeometry(1.04, 24), toonMaterial({ color: 0x4d382e }));
  base.userData.terrain = 'finish';
  marker.add(base);

  const glow = new THREE.MeshBasicMaterial({ color: 0xffdc80, toneMapped: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.79, 0.93, 24), glow);
  ring.position.z = 0.002;
  marker.add(ring);

  const chevron = new THREE.Shape();
  chevron.moveTo(-0.44, -0.15);
  chevron.lineTo(0, 0.21);
  chevron.lineTo(0.44, -0.15);
  chevron.lineTo(0.44, -0.37);
  chevron.lineTo(0, -0.01);
  chevron.lineTo(-0.44, -0.37);
  chevron.closePath();
  const arrow = new THREE.ShapeGeometry(chevron);
  for (const offset of [0, 0.38]) {
    const symbol = new THREE.Mesh(arrow, glow);
    symbol.position.set(0, offset, 0.002);
    marker.add(symbol);
  }
  root.add(marker);
}

function addCliffMarkers(batch, launch, landingZ, landingY, obstacles) {
  const [launchY, launchZ] = launch.far;
  const launchRise = (launchY - launch.near[0]) / (launch.near[1] - launchZ);
  const inset = 0.75;
  for (const [y, z, slope] of [
    [launchY - inset * launchRise, launchZ + inset, Math.atan(launchRise)],
    [landingY, landingZ - inset, 0],
  ]) {
    for (const sign of [-1, 1]) {
      const x = launch.x + sign * 2.65;
      obstacles.push({ x, z, r: 0.79 });
      batch.solid(BOX, 0x685570, [x, y + 0.03, z], [1.06, 0.49, 1.22], [slope, 0, 0]);
      batch.solid(BOX, 0x5a4961, [x, y + 1.08, z], [0.72, 1.92, 0.75], [0.08, -0.12 * sign, -0.12 * sign]);
      batch.solid(STONE, 0x9b778d, [x + sign * 0.12, y + 1.98, z], [0.52, 0.37, 0.52]);
    }
  }
  for (let i = 0; i < 6; i += 1) {
    const z = launch.far[1] + 1.35 + i * 2.05;
    const y = THREE.MathUtils.lerp(launch.far[0], launch.near[0],
      (z - launch.far[1]) / (launch.near[1] - launch.far[1]));
    for (const sign of [-1, 1]) {
      const x = launch.x + sign * 2.4;
      obstacles.push({ x, z, r: 0.59 });
      batch.solid(BOX, 0x9d7888, [x, y + 0.16, z],
        [0.48, 0.4, 1.18], [0.63, 0, 0]);
    }
  }
}

function addRuins(batch, groundHeight, obstacles) {
  for (const [x, z, height, yaw] of [[-9, -55.5, 4.1, -0.11], [5.8, -57, 3.7, 0.31], [-13, -63, 5.8, 0.16],
    [-10.7, -65.1, 4.8, 0.22], [5.9, -67, 2.5, -0.3], [3.9, -70.3, 3.35, 0.18]]) {
    const y = groundHeight(x, z);
    if (!Number.isFinite(y)) continue;
    obstacles.push({ x, z, r: 1.15 });
    batch.solid(BOX, 0x7c687f, [x, y + 0.16, z], [1.68, 0.32, 1.54], [0, yaw, 0]);
    const count = Math.floor(height / 0.52);
    for (let i = 0; i < count; i += 1) {
      batch.solid(BOX, i % 3 ? 0x64546e : 0x74617b,
        [x + i * yaw * 0.058, y + 0.52 + i * 0.52, z], [1.18, 0.49, 1.15], [0, yaw + 0.028 * Math.sin(i * 3), 0]);
    }
    batch.solid(BOX, 0x806b87, [x + count * yaw * 0.058, y + height, z], [1.54, 0.35, 1.47], [0, yaw, 0]);
  }
  batch.solid(BOX, 0x61506d, [-11.8, 17.55, -64.1], [3.32, 0.61, 1.15], [0, 0.68, -0.28]);
}

function addSummit(batch, { center: { x, y, z } }, obstacles) {
  for (let i = 0; i < 42; i += 1) {
    const angle = i * Math.PI * 2 / 42;
    const radius = 8.8;
    batch.add(BOX, i % 3 ? 0x49394e : 0x584158,
      [x + Math.cos(angle) * radius, y + 0.04, z + Math.sin(angle) * radius],
      [0.62, 0.07, 1.24], [0, -angle, 0], undefined, true, 'ground');
  }
  for (let i = 0; i < 24; i += 1) {
    const angle = i * 2.399;
    const radius = 3.4 + 4.8 * Math.sin(i * 3.8) ** 2;
    const color = i % 4 ? 0xe14726 : 0xff9c52;
    batch.add(BOX, color, [x + radius * Math.cos(angle), y + 0.027, z + radius * Math.sin(angle)],
      [0.065, 0.05, 1.4 + 1.45 * Math.sin(i * 7.8) ** 2], [0, angle * 1.7, 0], GLOW, false, 'ground');
  }
  for (const [dx, dz, h, tilt, width] of [[-8, -5, 6.2, 0.13, 1.5], [-4.5, -9, 8.4, -0.12, 1.8],
    [0.7, -11.4, 10.1, 0.076, 2.27], [5.7, -9.4, 8, 0.14, 1.72], [9, -5, 6.1, -0.14, 1.52]]) {
    const tx = x + dx;
    const tz = z + dz;
    obstacles.push({ x: tx, z: tz, r: width / Math.SQRT2 });
    const s = Math.sin(tilt);
    const c = Math.cos(tilt);
    batch.solid(BOX, 0x2e2238, [tx - s * h * 0.5, y + c * h * 0.5, tz], [width, h, width], [0, 0, tilt]);
    batch.solid(BOX, 0x52304d, [tx - s * h, y + c * h, tz], [width * 1.25, 0.48, width * 1.25], [0, 0, tilt]);
    batch.solid(SPIRE, 0x2a1c36, [tx - s * (h + 1.6), y + c * (h + 1.6), tz],
      [width * 0.83, 3.25, width * 0.83], [0, 0, tilt]);
    for (const wh of [h * 0.52, h * 0.83]) {
      batch.add(BOX, 0xff267d, [tx - s * wh, y + c * wh, tz + width * 0.503],
        [0.23, 0.95, 0.035], [0, 0, tilt], GLOW, false);
    }
  }
}

// 打光：環境光壓低、太陽光加強，亮面和暗面才分得開；白天的霧加濃一點，遠處會退成霧色
const HEMI_DAY = 1.0;
const SUN_DAY = 2.4;
const FOG_DAY = 0.011;

function createEnvironment(scene, root, summit, seaY) {
  const skyLow = new THREE.Color(0x6f95bf);
  const skyHigh = new THREE.Color(0x2c4a8c);
  const skyDuskLow = new THREE.Color(0x5b407c);
  const skyDuskHigh = new THREE.Color(0x201039);
  const fogDay = new THREE.Color(0x9fb3c4);
  const fogNight = new THREE.Color(0x684681);
  scene.fog = new THREE.FogExp2(fogDay, FOG_DAY);

  const sky = new THREE.Mesh(new THREE.SphereGeometry(230, 24, 12),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { horizon: { value: skyLow.clone() }, zenith: { value: skyHigh.clone() }, dusk: { value: 0 }, sunDir: { value: sunDirection.clone().normalize() }, time: { value: 0 } },
      vertexShader: `
        varying vec3 vSky;
        void main() {
          vSky = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        varying vec3 vSky;
        uniform vec3 horizon;
        uniform vec3 zenith;
        uniform float dusk;
        uniform vec3 sunDir;
        uniform float time;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x),
            mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), f.x), f.y);
        }
        void main() {
          vec3 dir = normalize(vSky);
          vec3 sky = mix(horizon, zenith, smoothstep(-0.05, 0.72, dir.y));
          vec3 stormDirection = normalize(vec3(0.0, 0.32, -1.0));
          float storm = smoothstep(0.77, 1.0, dot(dir, stormDirection)) * smoothstep(0.0, .29, dir.y);
          vec2 p = dir.xz * 9.0 + vec2(dir.y * 7.0, dir.y * 13.0);
          float clouds = noise(p) * .68 + noise(p * 2.31) * .32;
          sky = mix(sky, vec3(.16, .035, .28), storm * (.38 + clouds * .54));
          float bright = smoothstep(.59, .82, clouds) * smoothstep(.025, .13, dir.y)
            * (1.0 - smoothstep(.20, .43, dir.y)) * (1.0 - storm);
          sky = mix(sky, vec3(.45, .65, .89), bright * .54);
          // 白天的太陽：亮盤加一圈暖光；越往山頂越暗淡
          float sd = max(dot(dir, sunDir), 0.0);
          sky += vec3(1.0, 0.86, 0.55) * (pow(sd, 700.0) * 2.0 + pow(sd, 60.0) * 0.34 + pow(sd, 9.0) * 0.12 + pow(sd, 3.0) * 0.04) * (1.0 - dusk * 0.85);
          // 山頂的夜空：一閃一閃的星星
          vec3 cell = floor(dir * 190.0);
          float starHash = hash(cell.xy + cell.z * 17.0);
          float twinkle = 0.55 + 0.45 * sin(time * 2.0 + starHash * 60.0);
          float stars = step(0.9962, starHash) * twinkle * smoothstep(0.08, 0.4, dir.y) * dusk * (1.0 - storm);
          sky += vec3(0.85, 0.8, 1.0) * stars;
          // 山頂的月亮：一個亮盤加一圈柔光
          vec3 moonDir = normalize(vec3(-0.62, 0.52, -0.45));
          float md = max(dot(dir, moonDir), 0.0);
          sky += vec3(0.92, 0.9, 1.0) * (smoothstep(0.9985, 0.9993, md) * 0.95 + pow(md, 90.0) * 0.22) * dusk * (1.0 - storm * 0.8);
          // 極光：高空一條緩緩扭動的青綠色光帶
          float bandY = dir.y - 0.5 - 0.07 * sin(dir.x * 5.5 + time * 0.25) - 0.04 * sin(dir.z * 9.0 - time * 0.4);
          float aurora = exp(-bandY * bandY * 70.0) * (0.55 + 0.45 * sin(dir.x * 16.0 + dir.z * 8.0 + time * 0.6))
            * dusk * (1.0 - storm) * smoothstep(0.25, 0.5, dir.y);
          sky += mix(vec3(0.1, 0.95, 0.65), vec3(0.6, 0.3, 1.0), smoothstep(0.4, 0.62, dir.y)) * aurora * 0.3;
          gl_FragColor = vec4(sky, 1.0);
          #include <colorspace_fragment>
        }`,
    }));
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  root.add(sky);

  const waves = new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { time: { value: 0 } }]),
    vertexShader: `
      #include <fog_pars_vertex>
      varying vec2 vSea;
      void main() {
        vSea = (modelMatrix * vec4(position, 1.0)).xz;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform float time;
      varying vec2 vSea;
      void main() {
        vec2 p = vSea;
        float wave = sin(p.y * 1.47 + sin(p.x * .55) * .7 + time * 1.6);
        float wave2 = sin(p.x * .76 - p.y * .7 - time * .9);
        float crest = smoothstep(.84, 1., wave) * smoothstep(.48, .94, wave2);
        float island = 1. - smoothstep(15., 30., length(p * vec2(1.0, .73)));
        vec3 base = mix(vec3(.012, .10, .31), vec3(.015, .34, .52), island);
        // 水面的碎光：隨機的小格子一閃一閃
        vec2 cell = floor(p * 3.4);
        float h = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
        float glint = step(0.955, h) * (.5 + .5 * sin(time * 3.0 + h * 40.0));
        gl_FragColor = vec4(base + vec3(.08, .2, .25) * (wave * .07 + crest * .3) + vec3(.55, .7, .8) * glint * .35, 1.);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const ocean = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), waves);
  ocean.position.set(0, seaY, -54);
  ocean.rotation.x = -Math.PI / 2;
  ocean.name = '海面';
  root.add(ocean);

  const storm = new THREE.Group();
  storm.position.set(summit.center.x, 36.8, summit.center.z - 3);
  storm.rotation.x = -0.95;
  const vortex = new THREE.Mesh(FLAT, new THREE.ShaderMaterial({
    depthWrite: false,
    transparent: true,
    side: THREE.DoubleSide,
    uniforms: { time: { value: 0 } },
    vertexShader: `
      varying vec2 vDisc;
      void main() {
        vDisc = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec2 vDisc;
      uniform float time;
      void main() {
        float r = length(vDisc);
        float angle = atan(vDisc.y, vDisc.x);
        float arms = pow(.5 + .5 * cos(angle * 3. + r * 16. + time), 3.5);
        float glow = arms * (1. - smoothstep(.28, 1., r));
        float center = 1. - smoothstep(.02, .34, r);
        vec3 color = mix(vec3(.48, .01, .65), vec3(1., .075, .52), glow + center * .63);
        color = mix(color, vec3(1., .61, .84), center * center);
        gl_FragColor = vec4(color, clamp(glow * .79 + center + (1. - smoothstep(.25, 1., r)) * .19, 0., 1.));
        #include <colorspace_fragment>
      }`,
  }));
  vortex.scale.set(28, 23, 1);
  storm.add(vortex);
  root.add(storm);

  const floats = new THREE.InstancedMesh(LEAVES, toonMaterial({ color: 0x31263e }), 8);
  floats.frustumCulled = false;
  root.add(floats);
  const floating = new THREE.Object3D();

  const hemi = new THREE.HemisphereLight(0xc9d8f2, 0x6f5a52, HEMI_DAY);
  const sun = new THREE.DirectionalLight(0xffd9a0, SUN_DAY);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.normalBias = 0.05;
  sun.shadow.bias = -0.0003;
  Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20, near: 1, far: 63 });
  sun.shadow.camera.updateProjectionMatrix();
  scene.add(hemi, sun, sun.target);

  return (elapsed, position) => {
    const shade = THREE.MathUtils.smoothstep(position.y, 1, 20);
    sky.position.copy(position);
    sky.material.uniforms.horizon.value.copy(skyLow).lerp(skyDuskLow, shade);
    sky.material.uniforms.zenith.value.copy(skyHigh).lerp(skyDuskHigh, shade);
    sky.material.uniforms.dusk.value = shade;
    sky.material.uniforms.time.value = elapsed;
    scene.fog.color.copy(fogDay).lerp(fogNight, shade);
    scene.fog.density = THREE.MathUtils.lerp(FOG_DAY, 0.023, shade);
    hemi.intensity = THREE.MathUtils.lerp(HEMI_DAY, 1.0, shade);
    sun.intensity = THREE.MathUtils.lerp(SUN_DAY, 1.5, shade);
    sun.color.setHex(0xffd9a0).lerp(rimDusk, shade * 0.6);
    // 邊緣光：白天暖白、山頂變洋紅紫
    toonLight.rimColor.value.setHex(0xfff0cf).lerp(rimDusk, shade);
    toonLight.rimStrength.value = THREE.MathUtils.lerp(0.3, 0.42, shade);
    toonLight.warmShadow.value.setHex(0x7a5a9a).lerp(rimDusk, shade * 0.4);
    waves.uniforms.time.value = elapsed;
    vortex.material.uniforms.time.value = elapsed * 0.88;
    for (let i = 0; i < floats.count; i += 1) {
      const a = i * 2.399;
      const r = 12 + i % 3 * 3;
      const s = 0.85 + i % 4 * 0.38;
      floating.position.set(summit.center.x + r * Math.cos(a), 27 + i % 4 * 2.25 + Math.sin(elapsed * 0.8 + i) * 0.65,
        summit.center.z + r * Math.sin(a));
      floating.rotation.set(i * 0.9, i + elapsed * 0.2, i * 1.19);
      floating.scale.set(s, s * 1.33, s * 0.84);
      floating.updateMatrix();
      floats.setMatrixAt(i, floating.matrix);
    }
    floats.instanceMatrix.needsUpdate = true;
    // 讓陰影跟著當前平台，保留玩家附近的解析度。
    sun.target.position.set(Math.round(position.x / 2) * 2, Math.round(position.y / 2) * 2, Math.round(position.z / 2) * 2);
    sun.position.copy(sun.target.position).add(sunDirection);
  };
}

const sunDirection = new THREE.Vector3(-11, 22, 13);
const rimDusk = new THREE.Color(0xd96bff);

export function createFragments(root) {
  const particles = [];
  const mesh = new THREE.InstancedMesh(STONE, toonMaterial(), 96);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  root.add(mesh);
  const dummy = new THREE.Object3D();

  function emit(origin, color, count, speed, sparks = false, lift = 1) {
    for (let i = 0; i < count && particles.length < 96; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const vx = Math.cos(angle) * speed * (0.35 + Math.random() * 0.65);
      const vz = Math.sin(angle) * speed * (0.35 + Math.random() * 0.65);
      particles.push({
        position: origin.clone(), velocity: new THREE.Vector3(vx, lift * speed * (0.24 + Math.random() * 0.68), vz),
        life: sparks ? 0.42 : 0.9, size: sparks ? 0.08 : 0.09 + Math.random() * 0.29,
        color: new THREE.Color(color), angle,
      });
    }
  }

  function update(dt) {
    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      p.velocity.y -= 12 * dt;
      p.position.addScaledVector(p.velocity, dt);
    }
    mesh.count = particles.length;
    particles.forEach((p, i) => {
      dummy.position.copy(p.position);
      dummy.rotation.set(p.angle, p.life * 7, p.life * 5);
      dummy.scale.setScalar(p.size * Math.min(1, p.life * 5));
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, p.color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
  return { emit, update };
}
