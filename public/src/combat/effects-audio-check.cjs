// 驗證聲音跟實際生效時點一致，不呼叫 Web Audio 或外部服務。
// 執行：node --experimental-vm-modules public/src/combat/effects-audio-check.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const { createHarness } = require('./node-check.cjs');

async function run() {
  const h = await createHarness(1);
  const { game, THREE } = h;
  const effects = await h.loadModule(path.join(__dirname, 'effects.js'));
  const projectiles = await h.loadModule(path.join(__dirname, 'projectiles.js'));
  const sounds = [];
  game.audio = { playEffect: (name) => sounds.push(name) };
  const weapon = (effect) => ({ id: `test-${effect}`, name: effect, effect, attack: 6,
    attackStyle: 'shoot', element: '無', is3D: true, makeProp: () => new THREE.Group() });
  const at = game.player.position.clone();
  const tick = (seconds) => {
    for (let elapsed = 0; elapsed < seconds - 1e-9; elapsed += 0.05) effects.updateEffects(0.05);
  };

  // 沒打中怪物也要在落地時響一次，飛行中不能提前播爆炸聲。
  projectiles.fire(weapon('explode'), at, new THREE.Vector3(0, 0, 1));
  assert.deepEqual(sounds, []);
  projectiles.updateProjectiles(0.05);
  assert.deepEqual(sounds, []);
  for (let i = 0; i < 100; i += 1) projectiles.updateProjectiles(0.05);
  assert.deepEqual(sounds, ['explode']);

  // 持續效果只在起始／收束時播放，不在每一格或每次傷害重播。
  sounds.length = 0;
  effects.landEffect(weapon('burn'), at);
  tick(5);
  assert.deepEqual(sounds, ['burn']);
  assert.equal(effects.effectCounts().fires, 0);
  sounds.length = 0;
  effects.landEffect(weapon('pull'), at);
  tick(2.5);
  assert.deepEqual(sounds, ['pull']);
  tick(0.5);
  assert.deepEqual(sounds, ['pull', 'pull-end']);
  assert.equal(effects.effectCounts().vortexes, 0);

  // 補血成功才有治療完成音；滿血時保留既有吃飽提示。
  sounds.length = 0;
  game.player.hp = 20;
  assert.equal(effects.useEffect({ weapon: weapon('heal') }), true);
  assert.equal(game.player.hp, 54);
  assert.deepEqual(sounds, ['heal']);
  game.player.hp = game.player.maxHp;
  effects.useEffect({ weapon: weapon('heal') });
  assert.deepEqual(sounds, ['heal']);

  // 陷阱部署與被踩有不同聲音，且仍只觸發一次傷害與暈眩。
  const victim = { alive: true, type: 'skeleton', hp: 50, radius: 0.6, height: 1.8,
    size: 1.5, zone: game.player.zone, position: at.clone(), object3D: new THREE.Group() };
  effects.initEffects(game, {
    monsters: () => game.monsters,
    damage: (m, amount) => { m.hp -= amount; },
    hit: (m) => { m.hp -= 10; },
    showText() {}, keepInBounds() {},
  });
  sounds.length = 0;
  effects.landEffect(weapon('trap'), at);
  assert.deepEqual(sounds, ['trap']);
  game.monsters.push(victim);
  effects.updateEffects(0.05);
  assert.deepEqual(sounds, ['trap', 'trap-trigger']);
  assert.equal(victim.hp, 44);
  assert.equal(victim.status.stun.t, 1.8);
  tick(2);
  assert.deepEqual(sounds, ['trap', 'trap-trigger']);
  assert.equal(effects.effectCounts().traps, 0);

  sounds.length = 0;
  effects.impactEffect(victim, weapon('explode'), at, new THREE.Vector3(0, 0, 1));
  assert.deepEqual(sounds, ['explode']);
  assert.equal(victim.hp, 34);
  sounds.length = 0;
  effects.impactEffect(victim, weapon('dud'), at, new THREE.Vector3(0, 0, 1));
  effects.landEffect(weapon('dud'), at);
  assert.deepEqual(sounds, ['dud', 'dud']);
  assert.equal(victim.hp, 34, '垃圾不能因新增聲音而造成傷害');

  // 音效可選；其他隊員未載入音效模組也能使用特殊效果。
  delete game.audio;
  assert.doesNotThrow(() => effects.landEffect(weapon('explode'), at));
  game.player.hp = 20;
  assert.doesNotThrow(() => effects.useEffect({ weapon: weapon('heal') }));
  assert.equal(game.player.hp, 54);
  assert.equal(h.errors.length, 0);
  console.log('特殊效果音效接點通過：落地／命中、持續效果收束、補血、陷阱、無音效模組相容。');
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
