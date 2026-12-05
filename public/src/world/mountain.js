import * as THREE from 'three';
import { toonMaterial } from './toon.js';
import { buildScenery, createFragments } from './mountain-art.js';

const LEVELS = [
  { name: '山腳草地', center: [0, 0, 0], rim: 16, radius: 14.7, edges: [-15, Infinity],
    entry: [0, 9], forge: [-3, 8, 'smash'], grass: [0x80b934, 0x92c644], stone: [0xa16a42, 0xc28658],
    spawns: [[7, -5], [-8, -7], [0, -14], [8, 2]] },
  { name: '橘樹林', center: [4, 6, -35], rim: 14, radius: 10.7, edges: [-46, -24],
    entry: [2, -26], forge: [5, -26, 'bounce'], grass: [0xb19a33, 0xc5a842], stone: [0x85593f, 0xa97c51],
    spawns: [[-6, -36], [5, -42], [11, -36], [-1, -40]] },
  { name: '遺跡', center: [-3, 12, -62.5], rim: 13, radius: 10.2, edges: [-73, -52],
    entry: [1.5, -55], forge: [-1.5, -55, 'glide'], grass: [0x5a4b66, 0x6f5d7a], stone: [0x40354e, 0x59506a],
    spawns: [[-10, -62], [4, -63], [-1, -70], [-8, -67]] },
  // 山頂的熔爐貼在魔王（站在 1, -110）背後，要繞過去才鍛造得到
  { name: '山頂', center: [1, 20, -109], rim: 14, radius: 10.7, edges: [-Infinity, -98],
    entry: [-3, -101], forge: [1, -113.6, null], grass: [0x292336, 0x3e3149], stone: [0x241a32, 0x47334e],
    spawns: [[-7, -110], [1, -110], [8, -109], [2, -116]] },
];

// near 和 far 都是 [高度, Z]。同一份資料產生岩體和碰撞地表。
const STAIRS = { x: 2, width: 7, near: [0, -15], far: [6, -24] };
const WALL = { x: 1.5, width: 6.4, near: [10, -46], far: [12, -52] };
const LAUNCH = { x: -3, width: 6.8, near: [12, -73], far: [23, -88] };
const LANDING_Z = -98;
const BOULDER_Z = -17.4;
const SEA_Y = -5.5;

export function buildMountain(game, startIndex, showHint) {
  const zones = LEVELS.map(({ name, center: [x, y, z], radius, spawns }, index) => ({
    id: `tier${index + 1}`, name, center: { x, y, z }, radius,
    spawns: spawns.map(([x, z]) => ({ x, z })),
  }));
  const forges = LEVELS.map(({ forge: [x, z, need] }, index) => ({
    id: `forge${index + 1}`, x, y: zones[index].center.y, z, zone: zones[index], need,
  }));
  const entries = LEVELS.map(({ entry: [x, z] }, index) => new THREE.Vector3(x, zones[index].center.y, z));
  const rockFoot = rampHeight(STAIRS, BOULDER_Z);
  const gates = [
    { id: 'cracked-rock', need: 'smash', position: new THREE.Vector3(STAIRS.x, rockFoot, BOULDER_Z) },
    { id: 'rock-wall', need: 'bounce', position: new THREE.Vector3(WALL.x, 6, WALL.near[1]) },
    { id: 'broken-bridge', need: 'glide', position: new THREE.Vector3(LAUNCH.x, ...LAUNCH.far) },
  ];
  gates.forEach((gate, index) => { gate.open = index < startIndex; });

  const platforms = LEVELS.map((level, index) => ({
    points: rimPoints(level),
    heightAt: () => level.center[1],
    colors: [level.grass, level.stone],
    flare: 0.34,
    maxZ: index === 3 ? LANDING_Z : undefined,
    zone: zones[index],
  }));
  const ramps = [STAIRS, WALL, LAUNCH].map((ramp, index) => ({
    points: rampPoints(ramp),
    heightAt: (_x, z) => rampHeight(ramp, z),
    colors: [
      [[0xc79765, 0xe4ba83], [0x876045, 0xbb8c65]],
      [[0x887e82, 0xa59694], [0x564559, 0x76617a]],
      [[0x63556a, 0x857187], [0x3f354f, 0x534161]],
    ][index],
    flare: 2.6,
    minZ: index === 2 ? LAUNCH.far[1] : undefined,
    maxZ: index === 1 ? WALL.near[1] : undefined,
    zone: null,
  }));
  const surfaces = [...platforms, ...ramps];
  for (const surface of surfaces) {
    const xs = surface.points.map(([x]) => x);
    const zs = surface.points.map(([, z]) => z);
    surface.bounds = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  }

  function groundHeight(x, z) {
    let y = -Infinity;
    for (const surface of surfaces) {
      if (contains(surface, x, z)) y = Math.max(y, surface.heightAt(x, z));
    }
    return y;
  }

  function zoneAt(x, z) {
    return platforms.find((surface) => contains(surface, x, z))?.zone ?? null;
  }

  const world = {
    groundHeight, zones, forges, gates, obstacles: [],
    get radius() { return game.player?.zone.radius ?? zones[startIndex].radius; },
  };
  const group = new THREE.Group();
  group.name = '海上山脈';
  game.scene.add(group);
  const foundation = { points: [[-17, 8], [-17, -114], [17, -114], [17, 8]], flare: 0,
    heightAt: () => SEA_Y - 0.5, colors: [[0x514051, 0x514051], [0x483c4b, 0x514051]] };
  const rockMass = buildRockMass([...surfaces, foundation]);
  group.add(rockMass);

  const { update: updateScenery, boulder, cameraSolids, colliders, fadeCanopies } = buildScenery(game.scene, group, {
    platforms, zones, forges, entries, stairs: STAIRS, wall: WALL, launch: LAUNCH, landingZ: LANDING_Z,
    boulderPosition: gates[0].position, seaY: SEA_Y, groundHeight, obstacles: world.obstacles,
  });
  boulder.visible = !gates[0].open;
  const fragments = createFragments(group);
  let rockHits = 0;
  let shakeTime = 0;
  let nearGate = null;

  function openGate(index) {
    const gate = gates[index];
    if (gate.open) return;
    gate.open = true;
    game.events.emit('gate:opened', { gate });
  }

  function aimsAtGate(origin, facing) {
    if (gates[0].open) return false;
    const dx = Math.max(0, Math.abs(origin.x - STAIRS.x) - STAIRS.width / 2);
    const dz = BOULDER_Z - origin.z;
    return Math.abs(origin.y - rockFoot) < 2.5
      && Math.hypot(dx, dz) < 3.45
      && (dz * facing.z > 0.15 || (Math.abs(dz) < 1.5 && (STAIRS.x - origin.x) * facing.x > 0));
  }

  game.events.on('player:attack', ({ weapon, origin, facing }) => {
    if (!aimsAtGate(origin, facing)) return;
    const impact = new THREE.Vector3(
      THREE.MathUtils.clamp(origin.x, STAIRS.x - 2.7, STAIRS.x + 2.7),
      rockFoot + 1.25,
      BOULDER_Z + Math.sign(origin.z - BOULDER_Z) * 1.15,
    );
    shakeTime = 0.18;
    if (weapon.attackStyle !== 'smash') {
      game.events.emit('gate:blocked', { gate: gates[0], weapon });
      fragments.emit(impact, 0xffdbaa, 7, 3.0, true);
      showHint('裂石要用敲的');
      return;
    }
    rockHits += 1;
    game.events.emit('gate:hit', { gate: gates[0], weapon }); // 丙收到後扣武器耐久
    fragments.emit(impact, 0xc78b61, rockHits === 3 ? 32 : 10, rockHits === 3 ? 7 : 3.5);
    if (rockHits === 3) {
      boulder.visible = false;
      openGate(0);
      showHint('裂石已碎，石階通了');
    } else {
      boulder.userData.cracks[rockHits - 1].visible = true;
      showHint(`再敲 ${3 - rockHits} 下`);
    }
  });

  function update(dt, player) {
    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
      boulder.position.x = STAIRS.x + Math.sin(shakeTime * 110) * shakeTime * 0.8;
    }
    const approach = gates.slice(1).find((gate) => !gate.open
      && player.position.distanceToSquared(gate.position) < 5 ** 2);
    if (approach && nearGate !== approach) {
      showHint(approach.need === 'bounce' ? '用上升道具越過岩壁' : '拿著滑翔道具，跳起後按住跳躍', true);
    }
    nearGate = approach;
    updateScenery(dt, player.position);
    fragments.update(dt);
  }

  return {
    world, entries, zoneAt, aimsAtGate, openGate, update, fadeCanopies,
    cameraSolids: [rockMass, ...cameraSolids], colliders, boulder, rockMass,
    bounce(position) { fragments.emit(position, 0xffd363, 15, 3.5, true); },
    rocketExhaust(position) { fragments.emit(position, 0xffa84c, 2, 1.6, true, -2); },
  };
}

function rampHeight({ near, far }, z) {
  return THREE.MathUtils.lerp(near[0], far[0], (z - near[1]) / (far[1] - near[1]));
}

function rampPoints({ x, width, near, far }) {
  return subdivideRim([[x - width / 2, near[1]], [x - width / 2, far[1]],
    [x + width / 2, far[1]], [x + width / 2, near[1]]]);
}

function rimPoints({ center: [x, , z], rim, edges }) {
  const points = Array.from({ length: 26 }, (_, index) => {
    const angle = index * Math.PI / 13;
    const r = rim * (1 + 0.042 * Math.sin(angle * 4 + x) + 0.027 * Math.cos(angle * 7 - z));
    return [x + r * Math.cos(angle), z + r * Math.sin(angle)];
  });
  return subdivideRim(clipRim(clipRim(points, edges[0], 1), edges[1], -1));
}

function subdivideRim(boundary) {
  return boundary.flatMap((a, index) => {
    const b = boundary[(index + 1) % boundary.length];
    const segments = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3.8);
    return Array.from({ length: segments }, (_, i) => [
      THREE.MathUtils.lerp(a[0], b[0], i / segments), THREE.MathUtils.lerp(a[1], b[1], i / segments),
    ]);
  });
}

function clipRim(points, edge, sign) {
  if (!Number.isFinite(edge)) return points;
  const clipped = [];
  points.forEach((a, index) => {
    const b = points[(index + 1) % points.length];
    const aIn = (a[1] - edge) * sign >= 0;
    const bIn = (b[1] - edge) * sign >= 0;
    if (aIn) clipped.push(a);
    if (aIn !== bIn) clipped.push([THREE.MathUtils.lerp(a[0], b[0], (edge - a[1]) / (b[1] - a[1])), edge]);
  });
  return clipped;
}

function contains({ points, bounds: [minX, maxX, minZ, maxZ] }, x, z) {
  if (x < minX || x > maxX || z < minZ || z > maxZ) return false;
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, az] = points[j];
    const [bx, bz] = points[i];
    if (x >= Math.min(ax, bx) && x <= Math.max(ax, bx) && z >= Math.min(az, bz) && z <= Math.max(az, bz)
      && Math.abs((bx - ax) * (z - az) - (bz - az) * (x - ax)) < 1e-7) return true;
    if ((az > z) !== (bz > z) && x < ax + (bx - ax) * (z - az) / (bz - az)) inside = !inside;
  }
  return inside;
}

function buildRockMass(surfaces) {
  const vertices = [];
  const colors = [];
  const rockEnds = [];
  const tint = new THREE.Color();
  function triangle(a, b, c, palette, shade) {
    vertices.push(...a, ...b, ...c);
    tint.set(palette[0]).lerp(new THREE.Color(palette[1]), THREE.MathUtils.clamp(shade, 0, 1));
    for (let i = 0; i < 3; i += 1) colors.push(tint.r, tint.g, tint.b);
  }

  surfaces.forEach(({ points, heightAt, colors: [topColors, rockColors], flare,
    minZ = -Infinity, maxZ = Infinity }, index) => {
    const count = points.length;
    const [cx, cz] = points.reduce(([x, z], point) => [x + point[0] / count, z + point[1] / count], [0, 0]);
    const center = [cx, heightAt(cx, cz), cz];
    const top = points.map(([x, z]) => [x, heightAt(x, z), z]);
    const baseY = SEA_Y - 3;
    const rim = top.map(([x, y, z]) => [x, y - Math.min(1, (y - baseY) / 4), z]);
    function rockRing(depth, spread) {
      return top.map(([x, y, z], i) => {
        const jag = 0.72 + 0.28 * Math.sin(i * 2.8 + index) ** 2;
        // 岩腳可以往兩側展開，斷崖兩面在水面上保持分離。
        const edgeZ = THREE.MathUtils.clamp(z + (z - cz) * spread * jag * 0.27, minZ, maxZ);
        return [x + (x - cx) * spread * jag * flare, THREE.MathUtils.lerp(y, baseY, depth), edgeZ];
      });
    }
    const rings = [top, rim, rockRing(0.46, 0.58), rockRing(1, 1)];
    const base = rings.at(-1);
    for (let i = 0; i < count; i += 1) {
      const next = (i + 1) % count;
      const shade = 0.5 + 0.5 * Math.sin(i * 2.174 + index);
      triangle(center, top[next], top[i], topColors, shade * 0.36 + 0.32);
      for (let layer = 1; layer < rings.length; layer += 1) {
        const upper = rings[layer - 1];
        const lower = rings[layer];
        const tint = shade * 0.56 + (3 - layer) * 0.14;
        triangle(upper[i], upper[next], lower[i], rockColors, tint + 0.11);
        triangle(upper[next], lower[next], lower[i], rockColors, tint);
      }
      triangle([cx, baseY, cz], base[i], base[next], rockColors, 0.1);
    }
    rockEnds.push(vertices.length / 9);
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  geometry.userData.rockEnds = rockEnds;
  const mountain = new THREE.Mesh(geometry, toonMaterial({ vertexColors: true }));
  mountain.name = '四層平台與岩壁';
  mountain.userData.terrain = 'rock';
  mountain.receiveShadow = true;
  mountain.castShadow = true;
  return mountain;
}
