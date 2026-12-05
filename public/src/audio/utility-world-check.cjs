// 真正 world.createPlayer、props、core.input 與 audio；只替換模型、地形和瀏覽器音訊邊界。
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('three');
const { makeAudioHarness, routedSources } = require('./audio-check.cjs');

async function createWorldHarness({ ladder = false, fps = 60, warmup = true, unlock = true, audioOptions = {} } = {}) {
  const h = await makeAudioHarness(new Map(), { random: () => 0.5, ...audioOptions });
  const { createProps, canPlace } = await import('../world/props.js');
  const { findBlocking, slideAlong } = await import('../world/slide.js');
  const game = h.game;
  game.scene = new THREE.Scene();
  const zone = { id: 'tier1', name: '測試區', center: new THREE.Vector3() };
  game.world = { zones: [zone], forges: [], groundHeight: (x, z) => ladder && z <= -2 ? 3 : 0 };
  const rockMass = new THREE.Mesh(new THREE.BoxGeometry(10, 3, 1), new THREE.MeshBasicMaterial());
  rockMass.position.set(0, 1.5, -2.5); rockMass.updateMatrixWorld(true);
  const mountain = { entries: [new THREE.Vector3()], rockMass, colliders: [], zoneAt: () => zone,
    openGate() {}, bounce() {}, rocketExhaust() {}, aimsAtGate: () => false };
  const props = createProps(game, rockMass, () => {});
  const model = new THREE.Group(), mixer = new THREE.AnimationMixer(model);
  const names = ['idle', 'run', 'jump', 'fall', 'glide', 'fly', 'climb', 'roll', 'hit', 'die',
    'attack_smash', 'attack_slash', 'attack_shoot', 'attack_magic', 'attack_bow'];
  const actions = new Map(names.map((name) => [name, { action: mixer.clipAction(new THREE.AnimationClip(name, 1, [])),
    ...(name.startsWith('attack_') ? { hitFraction: 0.35 } : {}) }]));
  const hero = { model, mixer, actions, handSlot: new THREE.Group(), backSlot: new THREE.Group(),
    bodyMaterials: [], poseEquipment() {} };
  // 不改產品exports；測試只移除匯入／匯出語法，原玩家函式全文保持原樣。
  const source = (await fs.readFile(path.join(__dirname, '../world/index.js'), 'utf8'))
    .replace(/^import .*;\n/gm, '').replace(/export /g, '');
  Object.assign(h.sandbox, { THREE, MELEE_STYLES: ['smash', 'slash'], JUMP_START_TIME: 0,
    RUN_REFERENCE_SPEED: 5, canPlace, createProps, findBlocking, slideAlong });
  vm.runInContext(`${source}\nglobalThis.makeWorldPlayer = (g, m, p, h) => {
    game=g; mountain=m; props=p; cameraRig={yaw:0,swallowClick:false}; fuel={};fuelBar={};
    return createPlayer(h,0);
  };`, h.sandbox);
  game.player = h.sandbox.makeWorldPlayer(game, mountain, props, hero);
  const weapon = { id: ladder ? 'ladder' : 'rocket', name: ladder ? '登天竹梯' : '衝天小火箭',
    kind: ladder ? '梯子' : '火箭', element: ladder ? '草' : '火', attackStyle: 'smash',
    use: 'bounce', mode: ladder ? 'climb' : 'back',
    makeProp: () => new THREE.Mesh(new THREE.BoxGeometry(0.5, 5, 0.1), new THREE.MeshBasicMaterial()) };
  game.inventory.current = weapon; game.inventory.weapons = [weapon];
  game.events.emit('weapon:changed', { weapon });
  const used = []; game.events.on('item:used', ({ weapon: item }) => used.push(item));
  if (unlock) await h.window.dispatch('pointerdown', { target: h.canvas });
  await h.assets.flush();
  const fx = () => h.contexts[0] ? routedSources(h.contexts[0], h.contexts[0].gains[1]) : [];
  function tick(realDt = 1 / fps, audioDt = Math.min(realDt, 0.05)) {
    const ctx = h.contexts[0];
    ctx?.advance(realDt);
    if (!game.paused) { game.time += Math.min(realDt, 0.05); props.update(Math.min(realDt, 0.05)); game.player.update(Math.min(realDt, 0.05)); }
    h.audio.update(audioDt); game.input.endFrame();
  }
  if (warmup) for (let i = 0; i < fps; i++) tick();
  return { ...h, get ctx() { return h.contexts[0]; }, tick, fx, used, props, weapon, mountain };
}

async function checkUtilityWorld() {
  const results = [];
  for (const fps of [60, 12]) {
    const h = await createWorldHarness({ fps });
    h.game.input.setHeld('Space', true); h.game.input.press('Space'); h.tick();
    assert.equal(h.game.player.currentAction, 'fly', '真正玩家物理進入飛行');
    assert.equal(h.used.length, 1, '地面點火真正只發一次item:used');
    const ignition = h.fx().length;
    for (let i = 0; i < fps / 2; i++) h.tick(1 / fps, 1 / fps);
    assert.ok(h.fx().length > ignition, `${fps}FPS持續飛行不得只有點火一下，也接受音訊dt超過50ms`);
    h.game.paused = true; h.tick(); h.ctx.advance(0.03);
    const quiet = h.fx().length;
    h.game.paused = false; h.tick();
    assert.ok(h.fx().length > quiet, '短暫暫停後真fly+held仍噴射，當下持續推力應接回');
    assert.equal(h.used.length, 1, '接回聲音不能改物理或重扣道具');
    const oldThrust = h.fx(); h.game.input.setHeld('Space', false); h.tick(); h.ctx.advance(0.03);
    assert.notEqual(h.game.player.currentAction, 'fly');
    assert.ok(oldThrust.every((source) => !source.active), '放開Space真正熄火就停止推進，另播一次短洩壓');
    h.ctx.advance(0.2);
    h.game.input.setHeld('Space', true); h.game.input.press('Space');
    const reignition = h.fx().length; h.tick();
    assert.equal(h.game.player.currentAction, 'fly');
    assert.equal(h.used.length, 1, '空中再點火沒有item事件，音效須由公開fly狀態補齊');
    assert.ok(h.fx().length > reignition);
    h.game.inventory.current = { id: 'sword', use: 'weapon', attackStyle: 'slash' };
    h.game.events.emit('weapon:changed', { weapon: h.game.inventory.current });
    h.ctx.advance(0.3); const switched = h.fx().length;
    for (let i = 0; i < 4; i++) h.tick();
    assert.equal(h.fx().length, switched, '已換下背包不能僅憑舊fly動畫續播噴射');
    assert.ok(h.ctx.maxActive <= 24);
  }
  results.push('真world玩家地面點火、持續飛行、放鍵熄火、空中再點火、換裝與短暫停；60／12FPS均有當下推進聲');

  for (const mode of ['overhead', 'back']) {
    const h = await createWorldHarness();
    h.game.inventory.current = { id: `glider-${mode}`, use: 'glide', mode, attackStyle: 'smash' };
    h.game.events.emit('weapon:changed', { weapon: h.game.inventory.current });
    h.game.player.position.y = 3; h.game.player.grounded = false;
    h.game.input.setHeld('Space', true); h.tick();
    assert.equal(h.game.player.currentAction, mode === 'back' ? 'fall' : 'glide');
    assert.equal(h.used.length, 1, '真世界只在有效展傘時發出一次item:used');
    const opened = h.fx().length;
    for (let i = 0; i < 40; i++) h.tick();
    assert.ok(h.fx().length > opened, `${mode}滑翔除了展傘還要有持續風體`);
    assert.equal(h.used.length, 1, '風體不反覆扣道具耐久');
    const music = h.ctx.gains[2], duck = h.ctx.gains[3];
    assert.equal(music.gain.value, 0.45, '輔助道具不能改使用者的BGM音量');
    assert.ok(duck.gain.values.some((event) => Math.abs(event.value - 10 ** (-2.5 / 20)) < 1e-8), '持續道具只輕壓BGM 2.5dB');
    const oldWind = h.fx(); h.game.input.setHeld('Space', false); h.tick(); h.ctx.advance(0.03);
    const closed = h.fx().length;
    assert.ok(oldWind.every((source) => !source.active), '收傘立即停止舊風體，另播一次布料合攏');
    for (let i = 0; i < 3; i++) h.tick();
    assert.equal(h.fx().length, closed, '普通fall不能繼續播滑翔風');
  }
  results.push('真world手持與背負滑翔皆有持續風體，背負fall需有效展傘授權；收傘停風且只輕壓BGM 2.5dB');

  for (const fps of [60, 360]) {
    const h = await createWorldHarness({ ladder: true, fps });
    const failures = []; h.game.events.on('item:placement-failed', (event) => failures.push(event));
    h.game.player.facing.set(0, 0, 1);
    h.props.place(h.weapon, h.game.player);
    assert.equal(h.used.length, 0, '沒有岩壁的無效架梯不發使用聲');
    assert.equal(failures.length, 1); assert.equal(failures[0].reason, 'wall');
    h.game.player.facing.set(0, 0, -1);
    h.props.place(h.weapon, h.game.player);
    assert.equal(h.used.length, 1, '真props成功放置才有架梯提示');
    h.game.player.position.set(0, 0, -1); h.ctx.advance(0.4);
    h.game.input.setHeld('KeyW', true);
    const before = h.fx().length;
    for (let i = 0; i < fps * 0.6; i++) h.tick();
    assert.equal(h.game.player.currentAction, 'climb');
    assert.ok(h.game.player.position.y > 1, '真玩家由props梯面向上移動');
    assert.ok(h.fx().length > before, `${fps}FPS攀梯要累積真路程，不能用單格位移門檻吞掉踏階`);
    const rungPitches = h.fx().slice(before).filter((source) => !source.noise)
      .flatMap((source) => source.frequency.values.map((event) => event.value));
    assert.ok(rungPitches.some((pitch) => pitch > 220 && pitch < 290), '竹梯是木階本體，不是普通走路聲');
    h.game.input.setHeld('KeyW', false); h.ctx.advance(0.3);
    const stopped = h.fx().length;
    for (let i = 0; i < fps / 4; i++) h.tick();
    assert.equal(h.fx().length, stopped, '真climb動畫停在梯上不能繼續踏階');
    assert.ok(routedSources(h.ctx, h.ctx.gains[2]).length > 0, '測試全程確實有BGM，梯子音不能被腳步規則關閉');
  }
  results.push('真props有效／無效架梯與world攀爬整合，竹梯有獨立踏階，360FPS微小位移也不漏，梯上靜止安靜且BGM不抑制');
  {
    const h = await createWorldHarness();
    const pad = { ...h.weapon, id: 'spring-pad', kind: '彈簧', mode: 'place' };
    const placed = [], failed = [];
    h.game.events.on('item:placed', ({ weapon }) => placed.push(weapon));
    h.game.events.on('item:placement-failed', (event) => failed.push(event));
    let before = h.fx().length;
    h.props.place(pad, h.game.player);
    assert.equal(placed.length, 1); assert.equal(placed[0], pad);
    assert.equal(h.used.length, 0, '放置是純觀察事件，不可沿item:used多扣耐久');
    assert.ok(h.fx().length > before, '成功放墊有安置與彈簧定位聲');
    h.game.world.groundHeight = () => -Infinity;
    // props持有建立時的groundHeight參考；使用新props驗證真正無地面失敗。
    const { createProps } = await import('../world/props.js');
    const invalid = createProps(h.game, new THREE.Group(), () => {});
    before = h.fx().length; invalid.place(pad, h.game.player);
    assert.equal(placed.length, 1); assert.ok(h.fx().length > before, '無地面放置應有失敗回饋而不是成功聲');
    assert.equal(failed.length, 1); assert.equal(failed[0].reason, 'ground'); assert.equal(h.used.length, 0);
  }
  results.push('真props成功／無地面失敗分別通知並播放定位／拒絕音，放置不重發item:used扣耐久');
  {
    const source = await fs.readFile(path.join(__dirname, '../world/mountain.js'), 'utf8');
    const from = source.indexOf("game.events.on('player:attack'");
    const handler = source.slice(from, source.indexOf('\n\n  function update', from));
    let attack; const emitted = [], hints = [];
    const gate = { id: 'rock' };
    const sandbox = vm.createContext({ THREE, rockHits: 0, shakeTime: 0, rockFoot: 0, BOULDER_Z: -2, STAIRS: { x: 0 },
      gates: [gate], boulder: { visible: true, userData: { cracks: [{ visible: false }] } },
      game: { events: { on(name, fn) { attack = fn; }, emit(name, payload) { emitted.push({ name, payload }); } } },
      fragments: { emit() {} }, showHint: (message) => hints.push(message), aimsAtGate: () => true, openGate() {} });
    vm.runInContext(handler, sandbox);
    attack({ weapon: { attackStyle: 'slash' }, origin: new THREE.Vector3(), facing: new THREE.Vector3(0, 0, -1) });
    assert.equal(emitted[0].name, 'gate:blocked'); assert.equal(sandbox.rockHits, 0);
    assert.ok(!emitted.some((event) => event.name === 'gate:hit'), '錯誤工具不能走扣耐久的gate:hit');
    attack({ weapon: { attackStyle: 'smash' }, origin: new THREE.Vector3(), facing: new THREE.Vector3(0, 0, -1) });
    assert.equal(sandbox.rockHits, 1); assert.equal(emitted.at(-1).name, 'gate:hit');
    const h = await createWorldHarness(); const before = h.fx().length;
    h.game.events.emit('gate:blocked', emitted[0].payload);
    assert.ok(h.fx().length > before, '錯工具敲石有材質彈開提示');
  }
  results.push('真mountain攻擊分支的錯工具只通知gate:blocked，正確敲擊仍只增加一次rockHits/gate:hit，不改耐久語義');
  const catalogSource = await fs.readFile(path.join(__dirname, '../forge/index.js'), 'utf8');
  const catalog = vm.runInNewContext(catalogSource.slice(catalogSource.indexOf('const DEV_WEAPONS'), catalogSource.indexOf('\nlet game;'))
    + '\n[...DEV_WEAPONS,...STARTER_WEAPONS,...DEV_SPECIALS,...DEV_SOFT,FIST]');
  const { softType } = await import('../forge/soft.js');
  const coverage = await createWorldHarness();
  let checked = 0;
  for (const [i, raw] of catalog.entries()) {
    const weapon = { ...raw, id: raw.id || `catalog-${i}`, use: raw.use || 'weapon', soft: softType(raw),
      mode: raw.mode || (raw.use === 'glide' ? 'overhead' : raw.effect ? 'palm' : 'grip') };
    coverage.ctx.advance(1); coverage.game.inventory.current = weapon;
    const before = coverage.fx().length;
    if (weapon.use === 'bounce' || weapon.use === 'glide') coverage.game.events.emit('item:used', { weapon });
    else if (weapon.effect === 'guard') coverage.game.events.emit('player:blocked', {});
    else if (weapon.effect) coverage.game.audio.playEffect(weapon.effect);
    else coverage.game.events.emit('player:attack', { weapon });
    assert.ok(coverage.fx().length > before, `${weapon.name}必須有對應的武器／道具／效果語彙`);
    checked++;
  }
  assert.equal(checked, catalog.length);
  results.push(`直接盤點forge現有${checked}筆開發／起始／特殊／軟武器／拳頭資料，每筆有效使用皆有聲音路由`);
  return results;
}

module.exports = { checkUtilityWorld, createWorldHarness };
if (require.main === module) {
  if (!vm.SourceTextModule) {
    const result = require('node:child_process').spawnSync(process.execPath, ['--experimental-vm-modules', __filename], { stdio: 'inherit' });
    process.exitCode = result.status ?? 1;
  } else checkUtilityWorld().then((result) => console.log(JSON.stringify(result, null, 2)))
    .catch((error) => { console.error(error); process.exitCode = 1; });
}
