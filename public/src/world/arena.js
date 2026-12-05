import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { applyToonMaterial } from './toon.js';

const SCENE_MODEL_DIR = '/assets/models/scene/';
// 原始尺寸可用 inspect-scene.cjs 重測，這裡的高度使用遊戲公尺。
const SCENE_MODELS = {
  tree: { file: 'tree_single_A.gltf', height: 3.8 },
  rock: { file: 'rock_single_A.gltf', height: 0.36 },
  fence: { file: 'fence_wood_straight.gltf', height: 1.12, yaw: Math.PI / 2 },
  wall: { file: 'wall_straight.gltf', height: 1.45 },
  chest: { file: 'chest.glb', height: 0.7 },
};
const SCENE_SEED = 7;
const SCATTER_COUNTS = { tree: 12, rock: 12 };
const SCATTER_GAP = 1.7;
const PLAYER_CLEAR_RADIUS = 6;
const MONSTER_CLEAR_RADIUS = 2.5;
const MONSTER_SPAWNS = [[7, -5], [-8, -7], [0, -14]];
const CHEST_PLACEMENT = { x: -4.5, z: -10.5, yaw: 0.34 };
const BOUNDARY_SEGMENTS = 64;
const BOUNDARY_OFFSET = 1.08;
const BOUNDARY_OVERLAP = 0.09;
const SKY_COLOR = 0xa9d5ed;
const GROUND_CENTER_COLOR = 0x8dba67;
const GROUND_EDGE_COLOR = 0x668755;
const HEMISPHERE_INTENSITY = 1.1;
const SUN_INTENSITY = 1.6;

export async function buildArena(scene, arenaRadius) {
  const loader = new GLTFLoader();
  const models = Object.fromEntries(await Promise.all(Object.entries(SCENE_MODELS).map(async ([name, spec]) => (
    [name, await loadProp(loader, spec)]
  ))));
  const arena = new THREE.Group();
  arena.name = '競技場';
  const obstacles = placeProps(arena, models, arenaRadius);
  buildBoundary(arena, models, arenaRadius);
  addGround(arena, arenaRadius);
  applyToonMaterial(arena);
  addLights(scene);
  scene.add(arena);
  return obstacles;
}

async function loadProp(loader, { file, height, yaw = 0 }) {
  const url = SCENE_MODEL_DIR + file;
  let model;
  try {
    ({ scene: model } = await loader.loadAsync(url));
  } catch (cause) {
    throw new Error(`載入場景模型失敗（${url}）：${cause.message || cause}`, { cause });
  }

  const alignment = new THREE.Group();
  alignment.rotation.y = yaw;
  alignment.add(model);
  const bounds = new THREE.Box3().setFromObject(alignment, true);
  const size = bounds.getSize(new THREE.Vector3());
  if (!Number.isFinite(size.y) || size.y <= 0) throw new Error(`場景模型沒有可用的尺寸：${url}`);
  const center = bounds.getCenter(new THREE.Vector3());
  const scale = height / size.y;
  alignment.scale.setScalar(scale);
  alignment.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);

  const object = new THREE.Group();
  object.name = file;
  object.add(alignment);
  object.updateMatrixWorld(true);
  const vertex = new THREE.Vector3();
  let radiusSq = 0;
  object.traverse((part) => {
    if (!part.isMesh) return;
    part.castShadow = true;
    part.receiveShadow = true;
    const positions = part.geometry.getAttribute('position');
    for (let i = 0; i < positions.count; i += 1) {
      vertex.fromBufferAttribute(positions, i).applyMatrix4(part.matrixWorld);
      radiusSq = Math.max(radiusSq, vertex.x * vertex.x + vertex.z * vertex.z);
    }
  });
  return { object, width: size.x * scale, radius: Math.sqrt(radiusSq) };
}

function placeProps(arena, models, arenaRadius) {
  const obstacles = [];
  const reserved = [{ x: 0, z: 0, r: PLAYER_CLEAR_RADIUS },
    ...MONSTER_SPAWNS.map(([x, z]) => ({ x, z, r: MONSTER_CLEAR_RADIUS }))];
  let seed = SCENE_SEED;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const intersects = (areas, x, z, r) => areas.some((area) => Math.hypot(x - area.x, z - area.z) < r + area.r);

  function place({ object, radius }, x, z, yaw) {
    const prop = object.clone(true);
    prop.position.set(x, 0, z);
    prop.rotation.y = yaw;
    arena.add(prop);
    obstacles.push({ x, z, r: radius });
  }

  place(models.chest, CHEST_PLACEMENT.x, CHEST_PLACEMENT.z, CHEST_PLACEMENT.yaw);
  for (const [name, count] of Object.entries(SCATTER_COUNTS)) {
    const prop = models[name];
    const outerRadius = arenaRadius - prop.radius - SCATTER_GAP;
    let placed = 0;
    for (let attempt = 0; placed < count && attempt < count * 60; attempt += 1) {
      const angle = random() * Math.PI * 2;
      const distance = Math.sqrt(THREE.MathUtils.lerp(PLAYER_CLEAR_RADIUS ** 2, outerRadius ** 2, random()));
      const x = Math.cos(angle) * distance;
      const z = Math.sin(angle) * distance;
      if (intersects(reserved, x, z, prop.radius) || intersects(obstacles, x, z, prop.radius + SCATTER_GAP)) continue;
      place(prop, x, z, random() * Math.PI * 2);
      placed += 1;
    }
    if (placed !== count) throw new Error(`場地空間不足，無法放置 ${count} 個 ${name} 模型`);
  }
  return obstacles;
}

function buildBoundary(arena, models, arenaRadius) {
  const apothem = arenaRadius + BOUNDARY_OFFSET;
  const angleStep = Math.PI * 2 / BOUNDARY_SEGMENTS;
  const span = 2 * apothem * Math.tan(angleStep / 2) + BOUNDARY_OVERLAP;
  const angles = { fence: [], wall: [] };
  for (let i = 0; i < BOUNDARY_SEGMENTS; i += 1) {
    // 四個方位各用三段石牆，其餘以木柵欄連接。
    const name = (i + 1) % (BOUNDARY_SEGMENTS / 4) < 3 ? 'wall' : 'fence';
    angles[name].push(i * angleStep);
  }

  const transform = new THREE.Object3D();
  const matrix = new THREE.Matrix4();
  for (const [name, placements] of Object.entries(angles)) {
    const { object, width } = models[name];
    transform.scale.set(span / width, 1, 1);
    object.traverse((part) => {
      if (!part.isMesh) return;
      const instances = new THREE.InstancedMesh(part.geometry, part.material, placements.length);
      instances.name = object.name;
      instances.castShadow = true;
      instances.receiveShadow = true;
      placements.forEach((angle, index) => {
        transform.position.set(Math.sin(angle) * apothem, 0, Math.cos(angle) * apothem);
        transform.rotation.y = angle;
        transform.updateMatrix();
        instances.setMatrixAt(index, matrix.multiplyMatrices(transform.matrix, part.matrixWorld));
      });
      instances.instanceMatrix.needsUpdate = true;
      instances.computeBoundingSphere();
      arena.add(instances);
    });
  }
}

function addGround(arena, arenaRadius) {
  const geometry = new THREE.RingGeometry(0, arenaRadius + 24, 96, 8);
  const positions = geometry.getAttribute('position');
  const colors = new Float32Array(positions.count * 3);
  const center = new THREE.Color(GROUND_CENTER_COLOR);
  const edge = new THREE.Color(GROUND_EDGE_COLOR);
  const color = new THREE.Color();
  for (let i = 0; i < positions.count; i += 1) {
    const distance = Math.hypot(positions.getX(i), positions.getY(i));
    const blend = THREE.MathUtils.smoothstep(distance, arenaRadius * 0.3, arenaRadius * 1.15);
    color.copy(center).lerp(edge, blend).toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const ground = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }));
  ground.name = '草地';
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  arena.add(ground);
}

function addLights(scene) {
  scene.background = new THREE.Color(SKY_COLOR);
  scene.fog = new THREE.Fog(SKY_COLOR, 40, 90);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x6b8f5a, HEMISPHERE_INTENSITY));
  const sun = new THREE.DirectionalLight(0xfff2d6, SUN_INTENSITY);
  sun.position.set(12, 20, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -35, right: 35, top: 35, bottom: -35, near: 1, far: 60 });
  sun.shadow.camera.updateProjectionMatrix();
  scene.add(sun);
}
