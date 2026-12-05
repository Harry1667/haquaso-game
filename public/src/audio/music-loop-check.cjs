// node --experimental-vm-modules public/src/audio/music-loop-check.cjs
// 真index+music-tracks+director；只替換manifest、網路與WebAudio邊界。
const assert = require('node:assert/strict');

async function checkMusicLoops(makeAudioHarness) {
  const enabled = ['explore', 'combat', 'boss'], results = [];
  async function harness(options = {}) {
    const h = await makeAudioHarness(new Map(), { musicTracks: enabled, ...options });
    await h.assets.flush(); await h.window.dispatch('pointerdown', { target: h.canvas }); await h.assets.flush();
    h.ctx = h.contexts[0]; h.game.player.zone = { id: 'music-test' };
    h.loops = () => h.ctx.sources.filter((s) => s.loop);
    h.activeLoops = () => h.loops().filter((s) => s.active);
    h.mode = (mode) => {
      h.game.monsters = mode === 'explore' ? [] : [{ id: 'music-enemy', type: mode === 'boss' ? 'boss' : 'skeleton',
        alive: true, state: 'chase', weak: 'slash', zone: h.game.player.zone, position: { x: 4, y: 0, z: 0 } }];
      h.audio.update(0.016);
    };
    return h;
  }
  const cleanLoop = (source, envelope) => {
    assert.equal(source.active, false); assert.equal(source.disconnects, 1); assert.equal(envelope.disconnects, 1);
  };
  const h = await harness();
  assert.equal(h.assets.entries.length, 19);
  assert.ok(h.assets.entries.every((a) => a.fetchCalls.length === 1 && a.decodeCalls.length === 1));
  h.mode('explore'); const first = h.activeLoops()[0], envelope = first.connections[0];
  assert.ok(first && first.buffer === h.assets.musicExplore.decodedBuffers[0]);
  assert.ok(first.routeAtStart.has(h.ctx.gains[2]) && first.routeAtStart.has(h.ctx.gains[3]), 'loop走musicBus和duck');
  assert.ok(first.routeAtStart.has(h.ctx.compressors[0]) && first.routeAtStart.has(h.ctx.destination), 'loop沿原limiter/master到輸出');
  assert.equal(first.routeAtStart.has(h.ctx.gains[1]), false, 'loop不可走音效通道');
  assert.ok(envelope.gain.values.some((e) => e.method === 'linear' && e.value === 0.55 && Math.abs(e.at - first.startAt - 0.25) < 1e-8), '錄製配樂經獨立0.55混音校正，淡入不改使用者音量bus');
  assert.equal(h.ctx.gains[2].gain.value, 0.45);
  h.ctx.advance(first.buffer.duration * 3); h.audio.update(0.016);
  assert.equal(first.active, true, 'loop超過原始音檔長度仍持續，不自然onended'); assert.equal(h.loops().length, 1);
  h.mode('combat'); assert.equal(h.activeLoops().length, 2);
  assert.ok(Math.abs(first.stopAt - h.ctx.currentTime - 0.25) < 1e-8);
  h.ctx.advance(0.05); h.mode('boss'); assert.equal(h.activeLoops().length, 2);
  cleanLoop(first, envelope);
  h.ctx.advance(0.26); assert.equal(h.activeLoops().length, 1);
  const bossLoop = h.activeLoops()[0]; assert.equal(bossLoop.buffer, h.assets.musicBoss.decodedBuffers[0]);
  assert.ok(h.ctx.maxActive <= 2, '只有曲目切換的案例最多兩個voice');
  h.game.paused = true; h.audio.update(0.016); assert.equal(bossLoop.active, true, '一般暫停仍沿原musicBus降低音量');
  h.game.paused = false; h.audio.update(0.016);
  const count = h.loops().length; h.game.events.emit('player:hurt', {});
  assert.ok(h.ctx.gains[3].gain.values.some((e) => e.value < 1), '取樣BGM也接受受傷duck');
  assert.equal(h.loops().length, count); assert.equal(bossLoop.active, true);
  h.effects.value = '0'; await h.effects.dispatch('input'); h.ctx.advance(0.03); h.audio.update(0.016);
  assert.equal(bossLoop.active, true, '音效0%只關SFX，不能停止取樣BGM');
  h.music.value = '0'; await h.music.dispatch('input'); h.ctx.advance(0.03);
  assert.equal(h.activeLoops().length, 0);
  h.music.value = '80'; await h.music.dispatch('input'); assert.equal(h.activeLoops().length, 0);
  h.audio.update(0.016); assert.equal(h.activeLoops()[0].buffer, h.assets.musicBoss.decodedBuffers[0], '恢復時依現在Boss情境重新開始');
  results.push('真index的19URL各一次，loop通過musicBus→duck→limiter；不自然結束、同曲不重啟、切曲最多兩聲部');

  for (const quiet of ['muted', 'hidden', 'musicZero', 'won', 'lost']) {
    const q = await harness(); q.mode('explore'); q.mode('combat');
    const owned = q.activeLoops().map((source) => [source, source.connections[0]]);
    if (quiet === 'muted') await q.mute.dispatch('click');
    if (quiet === 'hidden') { q.document.hidden = true; await q.document.dispatch('visibilitychange'); }
    if (quiet === 'musicZero') { q.music.value = '0'; await q.music.dispatch('input'); }
    if (quiet === 'won' || quiet === 'lost') q.game.events.emit(`game:${quiet}`, {});
    q.ctx.advance(0.03); q.audio.update(0.016);
    assert.equal(q.activeLoops().length, 0, `${quiet}停止交叉淡出的兩條loop`);
    for (const [source, gain] of owned) cleanLoop(source, gain);
    const before = q.loops().length; q.ctx.advance(20); q.audio.update(0.016); assert.equal(q.loops().length, before);
    assert.equal(q.errors.length, 0);
  }
  results.push('靜音／隱藏／music0／勝敗會清理正在交叉淡出的兩軌且完整斷線；FX0與暫停保留配樂');

  const late = await harness({ assets: { musicExplore: { decode: 'deferred' } } });
  late.mode('explore'); assert.equal(late.activeLoops().length, 0);
  assert.ok(late.ctx.sources.some((s) => !s.loop && s.routeAtStart.has(late.ctx.gains[2])), '未解碼時程序配樂即時備援');
  late.mode('boss'); const activeBoss = late.activeLoops()[0];
  late.assets.musicExplore.finishDecode(); await late.assets.flush();
  assert.equal(late.activeLoops().length, 1); assert.equal(late.activeLoops()[0], activeBoss);
  late.audio.update(0.016); assert.equal(late.activeLoops()[0], activeBoss, '舊探索曲晚解碼不取代Boss曲');
  const failed = await harness({ assets: { musicExplore: { fetch: 'reject' }, musicCombat: { decode: 'reject' }, musicBoss: { fetch: 'http-error' } } });
  for (const mode of enabled) {
    const before = failed.ctx.sources.length; failed.mode(mode);
    assert.equal(failed.activeLoops().length, 0);
    assert.ok(failed.ctx.sources.slice(before).some((s) => s.routeAtStart.has(failed.ctx.gains[2])), `${mode}失敗仍有原配器`);
    failed.ctx.advance(1);
  }
  assert.equal(failed.warnings.length, 3); assert.equal(failed.errors.length, 0);
  results.push('真index在缺檔／解碼未完成時保留程序配樂；失敗隔離，舊情境晚載不插播');

  const stress = await harness(); stress.mode('explore'); stress.mode('combat');
  const weapon = { id: 'music-stress', attackStyle: 'slash', element: '火' };
  for (let i = 0; i < 70; i++) {
    stress.game.events.emit('monster:hit', { monster: { type: 'skeleton', id: 'stress', alive: true }, weapon, multiplier: i % 2 ? 2 : 1 });
    stress.game.events.emit('player:hurt', {}); stress.game.audio.playEffect(['explode', 'burn', 'guard'][i % 3]);
    stress.ctx.advance(0.02); stress.audio.update(0.02);
    assert.ok(stress.ctx.sources.filter((s) => s.active).length <= 24); assert.ok(stress.activeLoops().length <= 2);
  }
  stress.game.events.emit('game:won', {});
  assert.ok(stress.ctx.sources.some((s) => stress.assets.victory.decodedBuffers.includes(s.buffer)), '密集loop+SFX仍保留結算素材聲部');
  stress.ctx.advance(9); assert.ok(stress.ctx.sources.every((s) => !s.active));
  assert.ok(stress.ctx.maxActive <= 24); assert.equal(stress.errors.length, 0);
  results.push('取樣BGM與密集武器／受傷／效果共用24聲部預算，保留結算音檔並於結束完整回收');
  return results;
}
module.exports = { checkMusicLoops };
if (require.main === module) checkMusicLoops(require('./audio-check.cjs').makeAudioHarness)
  .then((checks) => console.log(JSON.stringify({ passed: true, checks }, null, 2)))
  .catch((error) => { console.error(error); process.exitCode = 1; });
