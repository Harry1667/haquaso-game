// 在遊戲主控台執行：await (await import('/src/world/mountain-check.js')).runMountainChecks()
import * as THREE from 'three';

const DT = 1 / 60;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

export function checkTerrain(game) {
  const finishes = [];
  let rock;
  game.scene.traverse((mesh) => {
    if (mesh.userData.terrain === 'rock') rock = mesh;
    if (mesh.userData.terrain === 'finish') finishes.push(mesh);
  });
  assert(rock, '場景缺少岩體網格');
  game.scene.updateMatrixWorld(true);
  const seaY = game.scene.getObjectByName('海面').position.y;
  const { min, max } = new THREE.Box3().setFromObject(rock);
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  const groundMeshes = [rock, ...finishes];
  const section = (faceIndex) => rock.geometry.userData.rockEnds.findIndex((end) => faceIndex < end);
  const support = { samples: 0, maxGap: 0, minDepth: Infinity, issues: [] };
  const height = { samples: 0, maxError: 0, issues: [] };

  function sampleGrid(spacing, visit) {
    for (let x = Math.floor(min.x) + 0.125; x <= max.x; x += spacing) {
      for (let z = Math.floor(min.z) + 0.125; z <= max.z; z += spacing) {
        visit(x, z, game.world.groundHeight(x, z));
      }
    }
  }

  sampleGrid(0.5, (x, z, floor) => {
    ray.ray.origin.set(x, max.y + 1, z);
    if (!Number.isFinite(floor)) {
      const floating = ray.intersectObjects(finishes, false)[0];
      if (floating) height.issues.push({ x, z, meshHeight: floating.point.y, error: '飾面下方沒有可行走的地面' });
      return;
    }
    height.samples += 1;
    const hit = ray.intersectObjects(groundMeshes, false)[0];
    const error = hit ? Math.abs(hit.point.y - floor) : Infinity;
    height.maxError = Math.max(height.maxError, error);
    if (error > 0.08) height.issues.push({ x, z, groundHeight: floor, meshHeight: hit?.point.y, error });
  });

  // 由可見路面向下找岩頂，再找同一垂線下方的封底，薄板無法通過第二個條件。
  const originalSide = rock.material.side;
  rock.material.side = THREE.DoubleSide;
  try {
    sampleGrid(1, (x, z, floor) => {
      if (!Number.isFinite(floor)) return;
      support.samples += 1;
      ray.ray.origin.set(x, floor + 0.5, z);
      const visible = ray.intersectObjects(groundMeshes, false)[0];
      ray.ray.origin.y = (visible?.point.y ?? floor) + 0.001;
      const hits = ray.intersectObject(rock, false);
      const roof = hits.find(({ face }) => face.normal.y > 0);
      const roofSection = roof && section(roof.faceIndex);
      const bottom = hits.find(({ face, faceIndex }) => face.normal.y < -0.9 && section(faceIndex) === roofSection);
      const gap = roof ? Math.max(0, roof.distance - 0.001) : Infinity;
      const depth = bottom && roof ? roof.point.y - bottom.point.y : 0;
      support.maxGap = Math.max(support.maxGap, gap);
      support.minDepth = Math.min(support.minDepth, depth);
      if (gap > 0.5 || !bottom || bottom.point.y >= seaY) support.issues.push({ x, z, gap, depth });
    });
  } finally {
    rock.material.side = originalSide;
  }

  let gapSamples = 0;
  const bridge = game.world.gates.find(({ need }) => need === 'glide');
  const { x, z } = bridge.position;
  for (let distance = 0.5; distance < 10; distance += 0.5) {
    for (let offset = -3; offset <= 3; offset += 0.5) {
      const gapX = x + offset;
      const gapZ = z - distance;
      ray.ray.origin.set(gapX, max.y + 1, gapZ);
      const hit = ray.intersectObjects(groundMeshes, false)[0];
      if (game.world.groundHeight(gapX, gapZ) !== -Infinity || (hit && hit.point.y >= seaY)) {
        support.issues.push({ x: gapX, z: gapZ, error: '斷崖中間在水面上有岩體或飾面' });
      }
      gapSamples += 1;
    }
  }

  const wall = game.world.gates.find(({ need }) => need === 'bounce').position;
  ray.ray.direction.set(0, 0, -1);
  let wallSamples = 0;
  for (const offset of [-2.5, 0, 2.5]) {
    for (const rise of [0.25, 2, 3.75]) {
      ray.ray.origin.set(wall.x + offset, wall.y + rise, wall.z + 3);
      const hit = ray.intersectObjects(groundMeshes, false)[0];
      if (!hit || Math.abs(hit.point.z - wall.z) > 0.001 || hit.face.normal.z < 0.999) {
        support.issues.push({ x: wall.x + offset, y: wall.y + rise, error: '岩壁前緣不是垂直岩面' });
      }
      wallSamples += 1;
    }
  }
  return { height, support, gapSamples, wallSamples };
}

async function withTier(tier, check) {
  const frame = document.createElement('iframe');
  frame.title = `第 ${tier} 層自動檢查`;
  frame.style.cssText = 'position:fixed;left:-650px;top:0;width:640px;height:360px;border:0;pointer-events:none';
  frame.src = `/?tier=${tier}&dev=1`;
  const loaded = new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }));
  document.body.appendChild(frame);
  const errors = [];
  try {
    await loaded;
    const win = frame.contentWindow;
    win.addEventListener('error', (event) => errors.push(event.message));
    win.addEventListener('unhandledrejection', (event) => errors.push(String(event.reason)));
    const logError = win.console.error.bind(win.console);
    win.console.error = (...args) => {
      errors.push(args.map(String).join(' '));
      logError(...args);
    };

    const { game } = await win.eval('import("/src/core/game.js")');
    const worldModule = await win.eval('import("/src/world/index.js")');
    const entered = [];
    game.events.on('zone:entered', ({ zone }) => entered.push(zone.id));
    const deadline = performance.now() + 12000;
    while (!win.game && performance.now() < deadline && win.document.querySelector('#fatal').hidden) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert(win.game && win.document.querySelector('#fatal').hidden,
      `tier${tier} 載入失敗：${win.document.querySelector('#fatal').textContent}`);
    game.renderer.setAnimationLoop(null);

    function tick() {
      game.time += DT;
      worldModule.update(DT);
      game.input.endFrame();
    }
    function advance(seconds, observe = () => {}) {
      for (let i = 0; i < Math.ceil(seconds / DT); i += 1) {
        tick();
        observe();
      }
    }

    assert(game.player.zone.id === `tier${tier}` && game.player.grounded, `tier${tier} 入口或落地狀態錯誤`);
    const { x, y, z } = game.player.position;
    assert(game.world.groundHeight(x, z) === y, `tier${tier} 入口不在地面`);
    assert(game.world.gates.every((gate, index) => gate.open === (index < tier - 1)), `tier${tier} 前置關卡狀態錯誤`);
    tick();
    assert(entered.filter((id) => id === `tier${tier}`).length === 1, `tier${tier} 開場事件須發出一次`);
    game.renderer.render(game.scene, game.camera);

    try {
      const details = check?.({ game, tick, advance, entered }) ?? {};
      return { details, errors };
    } catch (error) {
      return { details: {}, errors, failedCheck: error.message };
    }
  } finally {
    frame.contentWindow?.game?.renderer.dispose();
    frame.remove();
  }
}

function checkStairs({ game, tick, advance, entered }) {
  const { input, player, world, inventory, events } = game;
  const gate = world.gates[0];
  const opened = [];
  events.on('gate:opened', ({ gate: openedGate }) => opened.push(openedGate.id));

  input.setHeld('KeyW', true);
  advance(6);
  input.setHeld('KeyW', false);
  assert(!gate.open && player.position.z > gate.position.z && player.zone.id === 'tier1', '裂石完好時應擋住上坡');

  function attackWith(slot) {
    inventory.select(slot);
    input.press('KeyJ');
    tick();
    assert(player.isAttacking, '主角應從按鍵開始揮擊');
    advance(1.55);
    assert(!player.isAttacking, '揮擊應正常收招');
  }
  attackWith(1);
  assert(!gate.open && game.renderer.domElement.ownerDocument.querySelector('.w-hint').textContent === '裂石要用敲的',
    '斬擊應彈開並提示玩家');
  for (let hit = 1; hit <= 3; hit += 1) {
    attackWith(0);
    assert(gate.open === (hit === 3), `裂石在第 ${hit} 下的狀態錯誤`);
  }
  assert(opened.join() === gate.id, '裂石只應發出一次開門事件');

  let last = world.groundHeight(gate.position.x, -14);
  let maxStep = 0;
  for (let i = 1; i <= 1200; i += 1) {
    const next = world.groundHeight(gate.position.x, -14 - i * 0.01);
    assert(Number.isFinite(next), '石階中央有缺口');
    maxStep = Math.max(maxStep, Math.abs(next - last));
    last = next;
  }
  assert(maxStep <= 0.5, '石階高度不連續');

  input.setHeld('KeyW', true);
  advance(3, () => {
    assert(player.grounded && player.position.y === world.groundHeight(player.position.x, player.position.z),
      '走石階時主角的腳應持續貼地');
  });
  input.setHeld('KeyW', false);
  assert(player.zone.id === 'tier2' && entered.filter((id) => id === 'tier2').length === 1,
    '裂石開門後應能走進第二層');
  input.setHeld('KeyS', true);
  let descentFrames = 0;
  advance(3.25, () => {
    assert(player.grounded && player.currentAction !== 'fall'
      && player.position.y === world.groundHeight(player.position.x, player.position.z), '下石階應持續貼地');
    if (player.position.y > 0 && player.position.y < 6) descentFrames += 1;
  });
  input.setHeld('KeyS', false);
  assert(descentFrames > 90 && player.zone.id === 'tier1', '應能步行回到第一層');
  return { stairMaxStep: Number(maxStep.toFixed(4)), rockOpenedOnHit: 3, descentFrames };
}

function checkWall({ game, tick, advance }) {
  const { input, player, world, inventory, events } = game;
  const wall = world.gates[1];
  const used = [];
  const opened = [];
  events.on('item:used', ({ weapon }) => used.push(weapon.use));
  events.on('gate:opened', ({ gate }) => opened.push(gate.id));
  const marker = game.scene.getObjectByName('彈跳起點');
  assert(marker, '岩壁腳下應有彈跳起點');
  const { x, z } = marker.position;
  const start = new THREE.Vector3(x, world.groundHeight(x, z), z);
  player.position.copy(start);
  tick();

  function jump(use, duration) {
    inventory.current.use = use;
    input.press('Space');
    input.setHeld('KeyW', true);
    let highest = start.y;
    advance(duration, () => {
      if (!player.grounded) highest = Math.max(highest, player.position.y);
    });
    input.setHeld('KeyW', false);
    return highest - start.y;
  }

  const normalHeight = jump('weapon', 1.05);
  assert(Math.abs(normalHeight - 1.3) < 0.05 && player.zone.id === 'tier2' && !wall.open && player.position.z > wall.position.z,
    '普通跳躍應約 1.3 公尺並被岩壁擋住');
  player.position.copy(start);
  tick();
  const bounceHeight = jump('bounce', 1.28);
  assert(Math.abs(bounceHeight - 5) < 0.08 && player.position.z < wall.position.z, '彈跳應約 5 公尺並越過岩壁');
  input.setHeld('KeyW', true);
  advance(1.55);
  input.setHeld('KeyW', false);
  assert(player.zone.id === 'tier3' && wall.open && opened[0] === wall.id, '彈跳過後須能走上第三層');
  assert(used.join() === 'bounce', '彈跳應發出一次道具使用事件');
  return { normalJump: Number(normalHeight.toFixed(2)), bounceJump: Number(bounceHeight.toFixed(2)) };
}

function checkGap({ game, tick, advance }) {
  const { input, player, world, inventory, events } = game;
  const bridge = world.gates[2];
  const start = bridge.position.clone().setZ(bridge.position.z + 0.63);
  start.y = world.groundHeight(start.x, start.z);
  assert(world.groundHeight(start.x, bridge.position.z - 5) === -Infinity, '斷崖中間應無地面');

  const originalHp = player.hp;
  let checkpoint = start.clone();
  let respawn = null;
  const used = [];
  const opened = [];
  events.on('player:fell', () => {
    respawn = player.position.clone();
    input.setHeld('KeyW', false);
  });
  events.on('item:used', ({ weapon }) => used.push(weapon.use));
  events.on('gate:opened', ({ gate }) => opened.push(gate.id));
  player.position.copy(start);
  tick();
  // 先走近邊緣，記住起跳前的最後一個落腳點。
  input.setHeld('KeyW', true);
  tick();
  checkpoint.copy(player.position);
  input.press('Space');
  advance(2);
  // 重生點是「離邊緣夠遠的最後落腳點」，會比起跳點往內退一點。
  assert(respawn && respawn.distanceTo(checkpoint) < 4 && Number.isFinite(world.groundHeight(respawn.x, respawn.z))
    && player.hp === originalHp - 10 && !bridge.open,
    '普通跳應墜崖、回到最後的安全落腳點並扣 10 HP');

  player.position.copy(start);
  tick();
  inventory.current.use = 'glide';
  input.setHeld('KeyW', true);
  input.setHeld('Space', true);
  input.press('Space');
  let glideFrames = 0;
  let previous = null;
  advance(3.4, () => {
    if (player.currentAction !== 'glide') return;
    if (previous) {
      assert(Math.abs((previous.y - player.position.y) / DT - 1.6) < 0.02, '滑翔下降速度應為 1.6 公尺／秒');
      assert(Math.abs((previous.z - player.position.z) / DT - 7) < 0.02, '滑翔前進速度應為 7 公尺／秒');
    }
    previous = player.position.clone();
    glideFrames += 1;
  });
  input.setHeld('KeyW', false);
  input.setHeld('Space', false);
  assert(glideFrames > 60 && player.grounded && player.zone.id === 'tier4' && bridge.open && opened[0] === bridge.id,
    '按住 Space 應滑過斷崖並落在第四層');
  assert(used.join() === 'glide' && player.hp === originalHp - 10, '一次滑翔應只發出一次道具使用事件');
  return { fallDamage: originalHp - player.hp, glideFrames, landed: player.zone.id };
}

function checkMovement({ game, tick }) {
  const { input, player } = game;
  const previous = player.position.clone();
  const start = previous.clone();
  function speed() {
    previous.copy(player.position);
    tick();
    return player.position.distanceTo(previous) / DT;
  }
  input.setHeld('KeyW', true);
  const acceleration = Array.from({ length: 6 }, speed);
  assert(acceleration[0] < 1 && Math.abs(acceleration[5] - 5) < 0.01 && player.currentAction === 'run',
    '起跑須平順達到 5 公尺／秒');
  input.setHeld('KeyS', true);
  input.setHeld('KeyW', false);
  const turns = Array.from({ length: 8 }, () => {
    tick();
    return player.facing.z;
  });
  const turnFrames = turns.findIndex((z) => z > 0.999) + 1;
  assert(turns[0] < -0.8 && turnFrames >= 7 && turnFrames <= 8, '反向轉身須約 0.12 秒');
  input.setHeld('KeyS', false);
  Array.from({ length: 6 }, speed);
  assert(speed() < 0.01 && player.currentAction === 'idle', '放開按鍵後須平順減速到待機');

  const reset = start.clone();
  player.position.copy(reset);
  input.press('Space');
  tick();
  const jumpFirstFrame = player.position.y - reset.y;
  assert(jumpFirstFrame > 0.1 && player.currentAction === 'jump', 'Space 第一格須離地並播 jump');
  let sawFall = false;
  for (let i = 0; i < 60 && !player.grounded; i += 1) {
    tick();
    sawFall ||= player.currentAction === 'fall';
  }
  assert(sawFall && player.grounded && player.currentAction === 'idle', '落地當格須由 fall 回到 idle');

  // 朝山頂腹地測量完整的前滾翻，避免測試本身撞到平台邊緣。
  player.position.set(0, reset.y, -111);
  player.object3D.rotation.y = Math.PI;
  player.facing.set(0, 0, -1);
  input.setHeld('KeyW', true);
  tick();
  input.setHeld('KeyW', false);
  previous.copy(player.position);
  input.press('ShiftLeft');
  const head = player.object3D.getObjectByName('head');
  const point = new THREE.Vector3();
  let lowestHead = Infinity;
  for (let i = 0; i < 33; i += 1) {
    tick();
    if (i < 32) assert(player.currentAction === 'roll', `第 ${i + 1} 格須在翻滾`);
    lowestHead = Math.min(lowestHead, head.getWorldPosition(point).y - player.position.y);
  }
  const rollDistance = player.position.distanceTo(previous);
  assert(Math.abs(rollDistance - 4) < 0.001 && player.currentAction === 'idle' && lowestHead < 0.35,
    '翻滾須在 0.55 秒完成 4 公尺、頭部實際前翻，並接回待機');
  return { firstSpeed: acceleration[0], fullSpeed: acceleration[5], turnFrames, jumpFirstFrame, rollDistance, lowestHead };
}

export async function runMountainChecks() {
  const result = { loadedTiers: 0, browserErrors: [], failedChecks: [], passed: false };
  const checks = [
    (context) => ({ ...checkStairs(context), terrain: checkTerrain(context.game) }),
    checkWall, checkGap, checkMovement,
  ];
  for (const [index, check] of checks.entries()) {
    const tier = index + 1;
    try {
      const { details, errors, failedCheck } = await withTier(tier, check);
      Object.assign(result, details);
      result.loadedTiers += 1;
      if (errors.length) result.browserErrors.push({ tier, errors });
      if (failedCheck) result.failedChecks.push({ tier, error: failedCheck });
    } catch (error) {
      result.failedChecks.push({ tier, error: error.message });
    }
  }
  if (result.terrain?.height.issues.length || result.terrain?.support.issues.length) {
    result.failedChecks.push({ error: '路面有高度或支撐錯誤，座標見 terrain' });
  }
  result.passed = result.loadedTiers === 4 && !result.failedChecks.length && !result.browserErrors.length;
  console.log('山路檢查結果', result);
  return result;
}
