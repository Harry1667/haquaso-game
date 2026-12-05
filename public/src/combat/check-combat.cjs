// 乙：執行 node --experimental-vm-modules public/src/combat/check-combat.cjs。
// 真實戰鬥、Three.js 與 GLTF；DOM、主角及地形查詢使用 node-check.cjs 的介面替身。
const assert = require('node:assert/strict');
const { createHarness } = require('./node-check.cjs');

const expected = [
  ['skeleton', 'skeleton'], ['flyer', 'flyer', 'blob'], ['ghost', 'ghost', 'flyer', 'blob'], ['boss'],
];
const results = [];
const harnesses = [];

async function enter(tier) {
  const h = await createHarness(tier);
  harnesses.push(h);
  assert.equal(h.game.monsters.length, 0, '進層事件以前不能生怪');
  h.game.events.emit('zone:entered', { zone: h.game.player.zone });
  await h.flush();
  return h;
}

function attack(h, monster, style, attackPower = 10, use = 'weapon') {
  const { game, THREE } = h;
  game.player.position.copy(monster.position).add(new THREE.Vector3(0, 0, 4));
  game.player.zone = monster.zone;
  game.player.lockTarget = monster;
  // 這裡只驗證攻擊方式倍率，使用無屬性以免燃燒等追加傷害混入。
  const weapon = { id: 'check', name: '驗證武器', attackStyle: style, attack: attackPower, use, element: '無', imageUrl: '' };
  game.events.emit('player:attack', { weapon, origin: game.player.position.clone(), facing: new THREE.Vector3(0, 0, -1) });
  h.advance(0.6);
  return weapon;
}

async function run() {
  for (let tier = 1; tier <= 4; tier += 1) {
    const h = await enter(tier);
    const { game } = h;
    assert.deepEqual(Array.from(game.monsters, (m) => m.type), expected[tier - 1]);
    for (const m of game.monsters) {
      assert.equal(m.zone, game.player.zone);
      assert.equal(m.position.y, [0, 6, 12, 20][tier - 1]);
      assert.ok(m.zone.spawns.some((p) => p.x === m.home.x && p.z === m.home.z));
    }
    game.events.emit('zone:entered', { zone: game.player.zone });
    for (const zone of game.world.zones.slice(0, tier - 1)) game.events.emit('zone:entered', { zone });
    await h.flush();
    assert.equal(game.monsters.length, expected[tier - 1].length, '不可重複生怪或生成跳過的低層');
    if (tier < 4) {
      const p = game.player;
      p.zone = game.world.zones[(tier + 1) % 4];
      for (const m of game.monsters) {
        m.position.x = m.home.x + 1;
        m.state = 'windup';
        m.timer = 0;
      }
      h.advance(2);
      assert.equal(p.hp, 100, '離層後不能攻擊主角');
      for (const m of game.monsters) {
        assert.ok(m.position.distanceTo(m.home) <= 0.31, '離層後須回出生點待機');
        m.position.x = m.zone.center.x + 100;
      }
      h.advance(0.05);
      for (const m of game.monsters) {
        assert.ok(Math.hypot(m.position.x - m.zone.center.x, m.position.z - m.zone.center.z) <= m.zone.radius + 1e-8);
        assert.equal(m.position.y, m.zone.center.y);
      }
    }
    results.push({ check: `tier${tier} 生怪、出生點、高度、重複事件與跳層`, passed: true });
  }

  const normal = await enter(1);
  normal.game.player.invulnerable = true;
  for (const m of normal.game.monsters) {
    // 一般怪的近戰距離較小，先移到主角前方再用事件打死。
    normal.game.player.position.copy(m.position).setZ(m.position.z + 2);
    const weapon = { name: '驗證錘', attackStyle: 'smash', attack: m.maxHp, use: 'weapon', element: '無' };
    normal.game.events.emit('player:attack', { weapon, origin: normal.game.player.position.clone(), facing: new normal.THREE.Vector3(0, 0, -1) });
  }
  normal.advance(6);
  assert.ok(normal.game.monsters.every((m) => !m.alive));
  assert.equal(normal.events.filter((event) => event.name === 'game:won').length, 0, '清完一般怪不能勝利');
  const nextZone = normal.game.world.zones[1];
  normal.game.player.zone = nextZone;
  normal.game.events.emit('zone:entered', { zone: nextZone });
  await normal.flush();
  assert.equal(normal.game.monsters.length, 5, '保留死怪並加入下一層三隻');
  results.push({ check: '一般怪死亡不結算、跨層繼續生成', passed: true });

  const high = await enter(3);
  high.game.player.invulnerable = true;
  const ghost = high.game.monsters[0];
  attack(high, ghost, 'magic', 10);
  assert.equal(ghost.hp, ghost.maxHp - 20, '高層魔法飛行物應命中幽靈弱點');
  const flyer = high.game.monsters[2];
  const hpBefore = flyer.hp;
  high.game.player.zone = high.game.world.zones[0];
  high.game.events.emit('player:attack', {
    weapon: { attackStyle: 'magic', attack: 10, element: '火' },
    origin: flyer.position.clone(), facing: new high.THREE.Vector3(0, 0, 1),
  });
  high.advance(1);
  assert.equal(flyer.hp, hpBefore, '不同層的飛行物不能命中');
  const tool = await enter(1);
  const skeleton = tool.game.monsters[0];
  tool.game.player.position.copy(skeleton.position).setZ(skeleton.position.z + 2);
  tool.game.events.emit('player:attack', {
    weapon: { attackStyle: 'slash', attack: 1, use: 'glide' },
    origin: tool.game.player.position.clone(), facing: new tool.THREE.Vector3(0, 0, -1),
  });
  assert.equal(skeleton.hp, skeleton.maxHp - 1, '道具傷害應沿用 rules.js 的最低 1 點規則');
  results.push({ check: '高層遠程命中、跨層隔離、道具傷害', passed: true });

  const bossFight = await enter(4);
  const { game, document } = bossFight;
  const boss = game.monsters[0];
  assert.equal(boss.hp, 260);
  game.player.invulnerable = true;
  const windups = [];
  let startedAt = 0;
  let previousPhase = 'idle';
  for (let i = 0; i < 400; i += 1) {
    bossFight.advance(0.05);
    const state = boss.boss;
    if (state.phase === 'windup' && previousPhase !== 'windup') startedAt = game.time;
    if (state.phase === 'active' && previousPhase === 'windup') {
      windups.push({ attack: state.attack, seconds: Number((game.time - startedAt).toFixed(2)) });
    }
    for (const mesh of state.telegraphs) assert.ok(Math.abs(mesh.position.y - 20.065) < 1e-8);
    previousPhase = state.phase;
  }
  assert.deepEqual(Array.from(boss.boss.history.slice(0, 3)), ['slap', 'bombs', 'shockwave']);
  assert.ok(windups.length >= 3 && windups.every((entry) => entry.seconds >= 0.8));
  game.player.position.copy(boss.position);
  bossFight.advance(0.05);
  assert.ok(game.player.position.distanceTo(boss.position) >= boss.radius + game.player.radius - 1e-8,
    '不可躲入魔王本體內避開全場震波');
  results.push({ check: '魔王血量、三招輪替、預告時長與高度、貼身碰撞', windups, passed: true });

  for (const airborne of [false, true]) {
    const waveTest = await enter(4);
    const enemy = waveTest.game.monsters[0];
    waveTest.advance(0.05);
    enemy.boss.nextAttack = 2;
    enemy.boss.timer = 0;
    waveTest.game.player.position.copy(enemy.position).add(new waveTest.THREE.Vector3(0, airborne ? 1.2 : 0, 6));
    waveTest.game.player.grounded = !airborne;
    waveTest.advance(3.4);
    assert.equal(waveTest.game.player.hp, airborne ? 100 : 82, '震波只傷害未跳過環帶的主角');
  }
  const lethal = await enter(4);
  const lethalBoss = lethal.game.monsters[0];
  lethal.advance(0.05);
  lethal.game.player.position.copy(lethalBoss.position).setZ(lethalBoss.position.z + 6);
  lethalBoss.boss.nextAttack = 1;
  lethalBoss.boss.timer = 0;
  lethal.advance(1.2);
  assert.equal(lethalBoss.boss.bombs.length, 3);
  lethal.game.player.hp = 1;
  lethal.game.player.position.copy(lethalBoss.boss.landings[1]).setY(lethalBoss.position.y);
  lethal.advance(1.5);
  assert.equal(lethal.game.player.alive, false);
  assert.equal(lethalBoss.boss.bombs.length, 0);
  assert.equal(lethalBoss.boss.telegraphs.length, 0);
  assert.deepEqual(lethal.errors, [], '熔渣彈致死後同步清理不得打斷迴圈或重複存取已刪彈體');
  results.push({ check: '震波地面傷害／跳躍避傷、熔渣彈致死同步清理', passed: true });

  const weakOrder = ['smash', 'slash', 'shoot', 'magic'];
  const colors = [];
  for (const [index, hp] of [260, 195, 130, 65].entries()) {
    boss.hp = hp;
    bossFight.advance(0.1);
    assert.equal(boss.weak, weakOrder[index]);
    colors.push(boss.model.materials[2].userData.baseEmissive.color.getHex());
    for (const style of weakOrder) {
      boss.hp = hp;
      const hitsBefore = bossFight.events.filter((e) => e.name === 'monster:hit').length;
      attack(bossFight, boss, style);
      const hits = bossFight.events.filter((e) => e.name === 'monster:hit');
      assert.equal(hits.length, hitsBefore + 1, `${style} 必須真的命中魔王`);
      assert.equal(hits.at(-1).payload.multiplier, style === weakOrder[index] ? 2 : 0.5);
      assert.equal(boss.hp, hp - (style === weakOrder[index] ? 20 : 5));
    }
  }
  assert.equal(new Set(colors).size, 4, '四階段裂縫顏色必須不同');
  for (const [hp, style, expectedWeak] of [[196, 'slash', 'slash'], [131, 'smash', 'shoot'], [66, 'slash', 'magic']]) {
    boss.hp = hp;
    bossFight.advance(0.1);
    attack(bossFight, boss, style, 2);
    assert.equal(boss.hp, hp - 1);
    assert.equal(boss.weak, expectedWeak, '由實際攻擊跨越四分之一門檻');
    assert.ok(document.querySelector('.c-boss-announcement').textContent.includes('現在怕'));
    assert.ok(boss.label.weakTag.textContent.includes({ slash: '斬擊', shoot: '射擊', magic: '魔法' }[expectedWeak]));
  }
  results.push({ check: '四階段、全部 16 組倍率、實際攻擊跨門檻、裂縫與名牌大字', passed: true });

  // 只有遊戲時間繼續前進，魔王死亡特效才會完成；牆上時間不能提前打開圖鑑。
  game.inventory.forged[0].name = '<測試神兵>';
  game.inventory.forged[0].imageUrl = '/assets/weapons/dev-hammer.png';
  game.inventory.weapons.splice(0, 1);
  boss.hp = 1;
  attack(bossFight, boss, 'magic', 10);
  assert.equal(boss.alive, false);
  bossFight.tickTimers(10000);
  assert.equal(document.querySelector('.c-won'), null, '只過實時間不能提前結算');
  const { BOSS_FINISHER_DURATION } = await bossFight.loadModule(require('node:path').join(__dirname, 'finisher.js'));
  bossFight.advance(BOSS_FINISHER_DURATION + 1);
  assert.ok(boss.gone);
  assert.equal(bossFight.events.filter((event) => event.name === 'game:won').length, 1);
  assert.equal(document.querySelector('.c-won h1').textContent, '你的神兵圖鑑');
  assert.equal(document.querySelectorAll('.c-forged-card').length, 6, '用壞或移除的神兵仍在圖鑑');
  assert.equal(document.querySelector('.c-forged-card h2').textContent, '<測試神兵>');
  assert.equal(document.querySelector('.c-forged-picture img').src, '/assets/weapons/dev-hammer.png');
  const text = document.querySelector('.c-won').textContent;
  assert.ok(text.includes('滑翔道具') && text.includes('彈跳道具') && text.includes('用途：武器'));
  assert.ok(text.includes('鍛造了 6 樣') && text.includes('打倒 1 隻怪') && text.includes('花了'));
  document.querySelector('.c-won button').click();
  assert.equal(bossFight.location.reloadCount, 1);
  results.push({ check: '擊殺特效完成才勝利、完整神兵圖鑑、統計與重玩', passed: true });

  const lost = await enter(4);
  lost.game.player.takeDamage(100);
  lost.advance(2);
  assert.equal(lost.events.filter((event) => event.name === 'game:lost').length, 1);
  assert.equal(lost.document.querySelector('.c-lost h1').textContent, '你倒下了…');
  assert.equal(lost.document.querySelector('.c-lost button').textContent, '再試一次');
  lost.game.input.press('KeyR');
  lost.advance(0.05);
  assert.equal(lost.location.reloadCount, 1);
  results.push({ check: '失敗流程與 R 重玩', passed: true });

  for (const h of harnesses) {
    assert.deepEqual(h.errors, [], '戰鬥模組不得輸出 console.error');
    assert.deepEqual(h.warnings, [], '真實模型與動畫載入不得有警告');
  }
  console.log(JSON.stringify({ passed: true, results, errors: 0, warnings: 0,
    limitation: harnesses[0].limitations }, null, 2));
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
