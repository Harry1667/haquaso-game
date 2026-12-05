// 真world／props／input配合真音訊模組，僅以fake Web Audio驗觸發與聲部，非聽感測試。
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { createWorldHarness } = require('./utility-world-check.cjs');

function equip(h, mode) {
  const weapon = { ...h.weapon, id: `bounce-${mode || 'ordinary'}`, use: mode ? 'bounce' : 'weapon', mode };
  h.game.inventory.current = weapon; h.game.inventory.weapons = [weapon];
  return weapon;
}
const samples = (h) => h.fx().filter((source) => h.assets.bounceLaunch.decodedBuffers.includes(source.buffer));
const jumps = (h) => h.fx().filter((source) => source.frequency.values.some((event) => event.value === 190)
  && source.frequency.values.some((event) => event.value === 710));
function press(h) { h.game.input.setHeld('Space', true); h.game.input.press('Space'); h.tick(); }
function settle(h) {
  h.game.input.setHeld('Space', false);
  for (let i = 0; i < 600 && !h.game.player.grounded; i++) h.tick();
  assert.equal(h.game.player.grounded, true, '真物理回到地面');
}

async function checkBounceWorld() {
  const results = [];
  for (const first of [true, false]) {
    const h = await createWorldHarness({ warmup: !first }); equip(h);
    const launches = []; h.game.events.on('player:jumped', (event) => launches.push(event));
    if (!first) { h.game.paused = true; h.tick(); h.game.paused = false; }
    const before = jumps(h).length; press(h);
    assert.equal(h.game.player.currentAction, 'jump'); assert.equal(h.game.player.grounded, false);
    assert.equal(jumps(h).length, before + 1, '首次或恢復首格真Space起跳都有獨立短音');
    assert.equal(launches.length, 1); assert.equal(launches[0].kind, 'jump'); assert.equal(h.used.length, 0);
    press(h); assert.equal(launches.length, 1, '空中無效Space不能假播跳躍');
    settle(h); press(h);
    assert.equal(launches.length, 2); assert.equal(jumps(h).length, before + 2, '落地後再跳再次發聲');
  }
  results.push('真world首次／恢復首格普通Space與落地再跳皆有聲；空中無效Space不響、不增加道具耐久使用');

  for (const kind of ['jump', 'spring']) {
    const h = await createWorldHarness({ warmup: false, unlock: false, audioOptions: { deferResume: true } });
    equip(h, kind === 'spring' ? 'grip' : undefined);
    // 真瀏覽器不等待async keydown listener，遊戲RAF仍可在resume promise未完成時先起跳。
    const unlocking = h.window.dispatch('keydown', { code: 'Space', target: h.canvas });
    await h.resumeStarted;
    press(h); assert.equal(h.ctx.state, 'suspended'); assert.equal(h.fx().length, 0);
    h.ctx.finishResume(); await unlocking; await h.assets.flush();
    const launch = kind === 'jump' ? jumps(h) : h.fx().filter((source) => source.frequency.values.length > 3);
    assert.equal(launch.length, 1, '首Space等待resume只保留當次短提示，不能永久失聲');
    const after = h.fx().length; h.tick();
    assert.equal(h.fx().length, after, 'unlock尾端與下一update不得重播');
  }
  for (const quiet of ['late', 'stalled', 'paused', 'hidden', 'mute', 'zero']) {
    const h = await createWorldHarness({ warmup: false, unlock: false, audioOptions: { deferResume: true } }); equip(h);
    let wallMs = 0;
    if (quiet === 'stalled') h.sandbox.performance = { now: () => wallMs };
    const unlocking = h.window.dispatch('keydown', { code: 'Space', target: h.canvas }); await h.resumeStarted;
    press(h);
    if (quiet === 'late') for (let i = 0; i < 12; i++) h.tick();
    if (quiet === 'stalled') wallMs = 500; // 主執行緒停住沒跑update，仍不能在半秒後補播。
    if (quiet === 'paused') { h.game.paused = true; h.tick(); }
    if (quiet === 'hidden') { h.document.hidden = true; h.tick(); }
    if (quiet === 'mute') { await h.mute.dispatch('click'); }
    if (quiet === 'zero') { h.effects.value = '0'; await h.effects.dispatch('input'); }
    h.ctx.finishResume(); await unlocking; await h.assets.flush();
    assert.equal(jumps(h).length, 0, `${quiet}不能在resume晚完成時補播舊起跳`);
  }
  results.push('真正首Space先起跳／AudioContext.resume晚完成仍只響一次；超過120ms或靜音／隱藏／暫停／0%立即消費、不補舊跳');

  for (const fps of [60, 12]) {
    const h = await createWorldHarness({ fps }); const weapon = equip(h, 'grip');
    const launches = []; h.game.events.on('player:jumped', (event) => launches.push(event));
    press(h); assert.equal(launches.length, 1); assert.equal(launches[0].kind, 'spring');
    assert.equal(h.used.length, 1); assert.equal(h.used[0], weapon); assert.equal(samples(h).length, 1);
    settle(h); press(h); assert.equal(samples(h).length, 2); assert.equal(h.used.length, 2);
    assert.equal(h.assets.bounceLaunch.fetchCalls.length, 1); assert.equal(h.assets.bounceLaunch.decodeCalls.length, 1);
  }
  {
    const h = await createWorldHarness(); const weapon = equip(h, 'place');
    press(h); assert.equal(samples(h).length, 0); assert.equal(jumps(h).length, 1);
    assert.equal(h.used.length, 0, '現有place靴拿著Space是普通跳，不擅改玩法為grip');
    settle(h);
    const launches = []; h.game.events.on('player:jumped', (event) => launches.push(event));
    h.props.place(weapon, h.game.player);
    h.game.player.position.copy(h.game.scene.getObjectByName('場上的彈跳道具').position);
    h.tick(); assert.equal(samples(h).length, 1, '放置的三個utility聲部仍在時，真正踩墊也有完整sample');
    assert.equal(h.used.length, 1); assert.equal(launches[0].kind, 'pad');
    for (let i = 0; i < 600 && launches.length < 3; i++) h.tick();
    assert.equal(launches.length, 3); assert.equal(samples(h).length, 3); assert.equal(h.used.length, 3);
  }
  results.push('真grip與place靴分流、放墊即踩及連續三次回彈逐次播一次sample，60／12FPS不漏且item:used扣次不變');

  {
    const h = await createWorldHarness(); equip(h, 'grip');
    h.game.events.emit('player:hurt', {});
    const hurt = h.fx().find((source) => h.assets.damage.decodedBuffers.includes(source.buffer));
    for (const effect of ['explode', 'burn', 'pull', 'trap', 'heal', 'dud']) h.game.audio.playEffect(effect);
    h.game.events.emit('player:blocked', {});
    assert.ok(h.ctx.sources.filter((source) => source.active).length >= 20);
    press(h); assert.equal(samples(h).length, 1, '滿載戰鬥也保留有效彈跳本體');
    assert.equal(hurt.active, true, '不能搶受傷素材聲部');
    const launch = samples(h)[0];
    h.game.events.emit('weapon:changed', { weapon: { id: 'changed', use: 'weapon' } });
    h.game.events.emit('zone:entered', { zone: { id: 'tier2' } }); h.ctx.advance(0.03);
    assert.equal(launch.active, true, '同幀耗盡換裝／進層不可截斷已真正起跳的本體');
    h.game.events.emit('forge:open', {}); h.ctx.advance(0.03);
    assert.equal(launch.active, false, '鍛造暫停確實取消起跳尾音');
    assert.ok(h.ctx.maxActive <= 24);
  }
  results.push('20聲部戰鬥仍有彈跳、只讓日常裝飾讓位；同幀換裝／進層保留本體，鍛造中止且全域不超24');

  for (const reason of ['mute', 'hidden', 'zero', 'paused', 'ended']) {
    const h = await createWorldHarness(); equip(h, 'grip');
    const musicLevel = h.ctx.gains[2].gain.value; press(h);
    const launch = samples(h)[0], started = h.ctx.currentTime;
    assert.ok(launch?.active);
    assert.equal(h.ctx.gains[2].gain.value, musicLevel, 'duck不改使用者音量');
    assert.ok(Math.abs(h.ctx.gains[3].gain.values.at(-1).at - started - 0.3) < 1e-8, '單次起跳duck限300ms');
    if (reason === 'mute') await h.mute.dispatch('click');
    if (reason === 'hidden') { h.document.hidden = true; await h.document.dispatch('visibilitychange'); }
    if (reason === 'zero') { h.effects.value = '0'; await h.effects.dispatch('input'); }
    if (reason === 'paused') { h.game.paused = true; h.tick(); }
    if (reason === 'ended') h.game.events.emit('game:lost', {});
    h.ctx.advance(0.03); assert.equal(launch.active, false, `${reason}取消彈跳尾音`);
    const before = samples(h).length; h.tick(); h.ctx.advance(1);
    assert.equal(samples(h).length, before);
  }

  for (const state of ['deferred', 'reject']) {
    const h = await createWorldHarness({ audioOptions: { assets: { bounceLaunch: { decode: state } } } }); equip(h, 'grip');
    press(h); assert.equal(samples(h).length, 0);
    assert.ok(h.fx().some((source) => source.frequency.values.length > 3), '素材未就緒當下有合成回彈');
    const before = h.fx().length; h.assets.bounceLaunch.finishDecode(); await h.assets.flush();
    assert.equal(h.fx().length, before, '素材晚到不補播已發生的跳躍');
    if (state === 'reject') assert.ok(h.warnings.some((warning) => warning.includes('彈跳')));
  }
  results.push('彈跳素材未就緒／解碼失敗即時合成fallback，載入完成不晚補、不重抓素材');
  return results;
}

module.exports = { checkBounceWorld };
if (require.main === module) {
  if (!vm.SourceTextModule) {
    const result = require('node:child_process').spawnSync(process.execPath, ['--experimental-vm-modules', __filename], { stdio: 'inherit' });
    process.exitCode = result.status ?? 1;
  } else checkBounceWorld().then((checks) => console.log(JSON.stringify(checks, null, 2)))
    .catch((error) => { console.error(error); process.exitCode = 1; });
}
