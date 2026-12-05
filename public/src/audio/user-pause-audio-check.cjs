// 真core/pause與audio事件整合；只替換DOM、WebAudio及時計，不另造暫停狀態機。
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { makeAudioHarness, routedSources } = require('./audio-check.cjs');

async function pauseHarness(options = {}) {
  const h = await makeAudioHarness(new Map(), { musicTracks: ['explore', 'combat', 'boss'], ...options });
  let now = 1000;
  h.sandbox.performance = { now: () => now };
  h.sandbox.matchMedia = () => ({ matches: true });
  const timers = new Map(); let timerId = 1;
  h.sandbox.setInterval = (fn) => { const id = timerId++; timers.set(id, fn); return id; };
  h.sandbox.clearInterval = (id) => timers.delete(id);
  const root = new h.Element('div'); root.id = 'hud'; h.document.body.appendChild(root);
  const create = h.document.createElement;
  h.document.createElement = (tag) => {
    const element = create(tag);
    element.querySelector = (selector) => {
      assert.equal(selector, '.p-pause-resume');
      if (!element.resumeButton) { element.resumeButton = create('button'); element.appendChild(element.resumeButton); }
      return element.resumeButton;
    };
    return element;
  };
  h.game.renderer = { domElement: h.canvas };
  const { initPause } = await h.loadModule('../core/pause.js'); initPause(h.game);
  h.key = async (code) => { now += 350; await h.window.dispatch('keydown', { code, target: h.canvas }); };
  h.elapse = (seconds) => {
    now += seconds * 1000; h.contexts[0]?.advance(seconds);
    for (const fn of [...timers.values()]) fn();
  };
  h.fx = () => routedSources(h.contexts[0], h.contexts[0].gains[1]);
  h.musicSources = () => routedSources(h.contexts[0], h.contexts[0].gains[2]);
  h.root = root;
  return h;
}

async function checkUserPauseAudio() {
  const results = [];
  const h = await pauseHarness(); await h.key('KeyW'); await h.assets.flush();
  const ctx = h.contexts[0]; h.game.time = 1; h.audio.update(0.05); h.elapse(1);
  const rocket = { id: 'rocket', use: 'bounce', mode: 'back' };
  h.game.inventory.current = rocket; h.game.player.currentAction = 'fly'; h.game.player.grounded = false;
  h.game.input.setHeld('Space', true); h.game.events.emit('item:used', { weapon: rocket }); h.audio.update(0.05);
  h.game.audio.playEffect('explode');
  assert.ok(h.musicSources().some((source) => source.active)); assert.ok(h.fx().some((source) => source.active));
  await h.key('Escape');
  assert.equal(h.game.userPaused, true); assert.equal(h.game.paused, true);
  const stoppedAt = ctx.currentTime;
  assert.ok(ctx.sources.filter((source) => source.active).every((source) => source.stopAt <= stoppedAt + 0.04 + 1e-8));
  h.elapse(0.05); // 故意完全不audio.update，也必須停住聲源。
  assert.equal(ctx.sources.filter((source) => source.active).length, 0);
  assert.equal(ctx.gains[0].gain.value, 0);
  const pausedCount = ctx.sources.length;
  h.game.player.currentAction = 'jump';
  h.game.events.emit('player:jumped', { kind: 'spring', weapon: { use: 'bounce', mode: 'grip' } });
  h.game.events.emit('item:used', { weapon: { use: 'bounce', mode: 'grip' } });
  h.game.events.emit('player:hurt', {});
  h.game.events.emit('monster:hit', { monster: { type: 'skeleton' }, multiplier: 2, weapon: { attackStyle: 'smash' } });
  h.game.events.emit('player:attack', { weapon: { attackStyle: 'slash' } });
  h.game.audio.playEffect('explode'); await h.key('KeyJ'); h.audio.update(0.05);
  assert.equal(ctx.sources.length, pausedCount, '暫停中含鍵盤unlock、一次SFX、sample與道具事件都不能偷播');
  assert.equal(ctx.gains[0].gain.value, 0);
  results.push('真initPause Esc事件在40ms內淡停全部SFX／持續道具／BGM；不靠audio.update，暫停中各聲源與unlock入口均保持安靜');

  h.elapse(1); await h.key('Escape'); await h.assets.flush();
  assert.equal(h.game.userPaused, false); assert.equal(h.game.paused, false);
  const beforeResumeFx = h.fx().length;
  h.audio.update(0.05);
  assert.equal(h.fx().length, beforeResumeFx, '保留暫停時jump快照也不能在恢復首格補播');
  const loop = h.musicSources().filter((source) => source.active).at(-1);
  assert.ok(loop?.loop, '恢復當下配樂');
  const envelope = [...loop.routeAtStart].find((node) => node.kind === 'gain' && node !== ctx.gains[2] && node !== ctx.gains[3] && node !== ctx.gains[0]);
  assert.ok(envelope.gain.values.some((event) => event.method === 'linear' && Math.abs(event.at - loop.startAt - 0.25) < 1e-8));
  h.elapse(0.4); h.game.player.currentAction = 'idle'; h.game.player.grounded = true; h.audio.update(0.05);
  h.game.player.currentAction = 'jump'; h.game.player.grounded = false;
  h.game.events.emit('player:jumped', { kind: 'spring' });
  assert.equal(h.fx().filter((source) => h.assets.bounceLaunch.decodedBuffers.includes(source.buffer)).length, 1);
  h.audio.update(0.05); assert.ok(ctx.maxActive <= 24);
  results.push('真Esc恢復以250ms淡入當前BGM，跳躍快照與舊命中不補播；新的有效彈跳立刻只響一次');

  const hitstop = await pauseHarness(); await hitstop.key('KeyW'); await hitstop.assets.flush();
  hitstop.game.time = 1; hitstop.audio.update(0.05); hitstop.elapse(1);
  const normalLoop = hitstop.musicSources().find((source) => source.active);
  hitstop.game.paused = true; const beforeHit = hitstop.fx().length;
  hitstop.game.events.emit('monster:hit', { monster: {}, multiplier: 2, weapon: { attackStyle: 'smash' } });
  hitstop.audio.update(0.05);
  assert.ok(hitstop.fx().length > beforeHit, '一般hitstop不吞命中聲');
  assert.equal(normalLoop.active, true, '一般hitstop配樂保留原來的降音，不停掉');
  assert.equal(hitstop.contexts[0].gains[2].gain.value, 0.18);
  results.push('game.paused的短hitstop仍播放命中並保留原配樂；只有game.userPaused進行全面停音');

  const unlocked = await pauseHarness({ deferResume: true });
  const unlocking = unlocked.window.dispatch('keydown', { code: 'Space', target: unlocked.canvas });
  const suspended = await unlocked.resumeStarted;
  unlocked.game.player.grounded = false; unlocked.game.player.currentAction = 'jump'; unlocked.game.time = 0.016;
  unlocked.game.events.emit('player:jumped', { kind: 'jump' });
  await unlocked.key('Escape');
  suspended.finishResume(); await unlocking;
  assert.equal(suspended.sources.length, 0, '解鎖promise晚於Esc暫停也不得補跳躍／啟動音');
  assert.equal(suspended.gains[0].gain.value, 0);
  suspended.state = 'suspended'; await unlocked.key('KeyJ');
  assert.equal(suspended.state, 'suspended', '暫停中的按鍵不能再次resume AudioContext');
  results.push('首手勢resume尚未完成便按Esc：pending跳躍立即消費、master保持零、之後按鍵也不重開context');

  const pointer = await pauseHarness(); await pointer.key('KeyW'); await pointer.assets.flush();
  pointer.game.time = 1; pointer.audio.update(0.05);
  pointer.document.pointerLockElement = pointer.canvas; await pointer.document.dispatch('pointerlockchange');
  pointer.document.pointerLockElement = null; await pointer.document.dispatch('pointerlockchange');
  assert.equal(pointer.game.userPaused, true); pointer.elapse(0.05);
  assert.equal(pointer.contexts[0].sources.filter((source) => source.active).length, 0);
  await pointer.root.children[0].resumeButton.dispatch('click'); await pointer.assets.flush();
  assert.equal(pointer.game.userPaused, false); pointer.audio.update(0.05);
  assert.ok(pointer.musicSources().some((source) => source.active));
  results.push('真pointerlock釋放的暫停與真繼續遊戲按鈕共用同一音訊清理／恢復流程');
  for (const fixture of [h, hitstop, unlocked, pointer]) assert.deepEqual(fixture.errors, []);
  return results;
}

module.exports = { checkUserPauseAudio };
if (require.main === module) {
  if (!vm.SourceTextModule) {
    const result = require('node:child_process').spawnSync(process.execPath, ['--experimental-vm-modules', __filename], { stdio: 'inherit' });
    process.exitCode = result.status ?? 1;
  } else checkUserPauseAudio().then((checks) => console.log(JSON.stringify(checks, null, 2)))
    .catch((error) => { console.error(error); process.exitCode = 1; });
}
