// 在遊戲主控台執行：await (await import('/src/world/mountain-check.js')).runMountainChecks()
const DT = 1 / 60;

function assert(condition, message) {
  if (!condition) throw new Error(message);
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
  return { stairMaxStep: Number(maxStep.toFixed(4)), rockOpenedOnHit: 3 };
}

function checkWall({ game, tick, advance }) {
  const { input, player, world, inventory, events } = game;
  const wall = world.gates[1];
  const used = [];
  const opened = [];
  events.on('item:used', ({ weapon }) => used.push(weapon.use));
  events.on('gate:opened', ({ gate }) => opened.push(gate.id));
  const start = wall.position.clone().setZ(wall.position.z + 0.6);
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
  assert(respawn && respawn.distanceTo(checkpoint) < 0.001 && player.hp === originalHp - 10 && !bridge.open,
    '普通跳應墜崖、回到最後的落腳點並扣 10 HP');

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

export async function runMountainChecks() {
  const result = { loadedTiers: 0, browserErrors: [], failedChecks: [], passed: false };
  const checks = [checkStairs, checkWall, checkGap, null];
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
  result.passed = result.loadedTiers === 4 && !result.failedChecks.length && !result.browserErrors.length;
  console.log('山路檢查結果', result);
  return result;
}
