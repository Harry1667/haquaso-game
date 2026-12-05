// node public/src/audio/music-tracks-check.cjs；真非同步loader/選曲器，音訊聲部介面由替身記錄。
const assert = require('node:assert/strict');
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const flush = async () => { for (let i = 0; i < 2; i++) await new Promise(setImmediate); };

async function checkMusicTracks() {
  const { createMusicTrackPlayer, MUSIC_TRACK_URLS, MUSIC_CROSSFADE_SECONDS } = await import('./music-tracks.js');
  const { createMusicDirector } = await import('./music.js');
  const nativeFetch = globalThis.fetch, nativeWarn = console.warn;
  const warnings = [], results = [];
  console.warn = (...args) => warnings.push(args.map(String).join(' '));
  function harness(options = {}) {
    const assets = Object.fromEntries(Object.entries(MUSIC_TRACK_URLS).map(([mode, url]) => [mode, {
      mode, url, bytes: new ArrayBuffer(8), duration: mode === 'boss' ? 62 : 48, fetched: 0, decoded: 0,
      fetchGate: options.fetchGate?.[mode], decodeGate: options.decodeGate?.[mode],
    }]));
    const state = { audible: true, muted: false, hidden: false, ended: false, musicVolume: 60, effectsVolume: 80, busy: false,
      now: 0, peak: 0, attempts: 0, handles: [] };
    globalThis.fetch = async (url) => {
      const asset = Object.values(assets).find((a) => a.url === url); assert.ok(asset, '僅載入三條公開的配樂路徑'); asset.fetched++;
      if (asset.fetchGate) await asset.fetchGate.promise;
      if (options.fetchFail === asset.mode) throw new Error('離線');
      return { ok: options.httpFail !== asset.mode, status: options.httpFail === asset.mode ? 404 : 200, arrayBuffer: async () => asset.bytes };
    };
    const context = { async decodeAudioData(bytes) {
      const asset = Object.values(assets).find((a) => a.bytes === bytes); assert.ok(asset); asset.decoded++;
      if (asset.decodeGate) await asset.decodeGate.promise;
      if (options.decodeFail === asset.mode) throw new Error('格式錯誤');
      return { mode: asset.mode, duration: options.invalid === asset.mode ? NaN : asset.duration };
    } };
    const audible = () => state.audible && !state.muted && !state.hidden && !state.ended && state.musicVolume > 0;
    const player = createMusicTrackPlayer({ enabled: options.enabled ?? Object.keys(MUSIC_TRACK_URLS), isAudible: audible, playBuffer(buffer, settings) {
      state.attempts++;
      if (state.busy) return false;
      if (options.invalidHandle) return {};
      const handle = { buffer, settings, stops: [], deadline: Infinity, done: false,
        get ended() { return this.done; },
        stop(fade) { this.stops.push(fade); this.deadline = state.now + fade; if (fade === 0) this.done = true; },
      };
      state.handles.push(handle); state.peak = Math.max(state.peak, state.handles.filter((h) => !h.ended).length);
      return handle;
    } });
    return { assets, context, player, state, audible,
      async ready() { await Promise.all([player.preload(), player.preload(), player.prepare(context), player.prepare(context)]); },
      advance(dt) { state.now += dt; for (const h of state.handles) if (h.deadline <= state.now) h.done = true; },
      active() { return state.handles.filter((h) => !h.ended); },
    };
  }
  try {
    const disabled = harness({ enabled: [] }); await disabled.ready();
    assert.ok(Object.values(disabled.assets).every((a) => a.fetched === 0 && a.decoded === 0));
    assert.equal(disabled.player.play('explore'), false);
    const partial = harness({ enabled: ['explore', 'explore', 'unknown'] }); await partial.ready();
    assert.equal(partial.assets.explore.fetched, 1); assert.equal(partial.assets.combat.fetched, 0); assert.equal(partial.assets.boss.fetched, 0);
    assert.equal(partial.player.ready('explore'), true); assert.equal(partial.player.ready('combat'), false);
    results.push('只載入已交付清單中的曲目；空清單零網路請求，部分交付仍保留其他情境備援');
    const basic = harness();
    assert.equal(basic.player.play('explore'), false); await basic.ready();
    for (const [mode, a] of Object.entries(basic.assets)) { assert.equal(a.fetched, 1); assert.equal(a.decoded, 1); assert.equal(basic.player.ready(mode), true); }
    assert.equal(basic.state.handles.length, 0, '下載完成不能自己播放舊情境');
    assert.equal(basic.player.play('explore'), true);
    const first = basic.state.handles[0];
    assert.deepEqual(first.settings, { music: true, loop: true, category: 'music-track', fadeIn: MUSIC_CROSSFADE_SECONDS });
    for (let i = 0; i < 120; i++) assert.equal(basic.player.play('explore'), true);
    assert.equal(basic.state.handles.length, 1, '逐格update同一曲目不重播、不重設起點');
    basic.player.play('combat'); assert.deepEqual(first.stops, [0.25]); assert.equal(basic.active().length, 2);
    basic.advance(0.10); basic.player.play('boss');
    assert.deepEqual(first.stops, [0.25, 0], '快速再切曲先收掉上上首的退場尾音');
    assert.equal(basic.active().length, 2); assert.equal(basic.state.peak, 2);
    basic.advance(0.26); assert.equal(basic.active().length, 1); assert.equal(basic.player.mode, 'boss');
    const live = basic.active()[0]; live.stop(0); assert.equal(basic.player.mode, null);
    basic.player.play('boss'); assert.equal(basic.active().length, 1, '外部清理後新update可重建目前正確曲目');
    basic.player.stop(0.25); const retiring = basic.active()[0], calls = retiring.stops.length;
    basic.player.stop(0.25); assert.equal(retiring.stops.length, calls, '重複stop不能延長尾音');
    basic.player.stop(); assert.equal(basic.active().length, 0); assert.equal(basic.player.mode, null);
    results.push('三情境各預載／解碼一次；loop不逐格重啟，0.25秒交叉淡出且快速切曲最多兩首');

    const gate = deferred(), late = harness({ decodeGate: { explore: gate } });
    const prepare = late.player.prepare(late.context); await flush();
    assert.equal(late.player.play('explore'), false);
    assert.equal(late.player.play('boss'), true); gate.resolve(); await prepare;
    assert.equal(late.state.handles.length, 1); assert.equal(late.player.mode, 'boss', '較早探索曲晚解碼不能把已接戰Boss曲換回去');
    late.player.play('boss'); assert.equal(late.state.handles.length, 1);
    late.player.stop();
    const loadGate = deferred(), canceled = harness({ fetchGate: { combat: loadGate } });
    const waiting = canceled.player.prepare(canceled.context); await flush();
    canceled.player.play('combat'); canceled.player.stop(); loadGate.resolve(); await waiting;
    assert.equal(canceled.state.handles.length, 0, '停止後晚下載與晚解碼都不可補播');
    results.push('延遲下載／解碼不自動播放，過期情境不晚播，停止後沒有延遲回聲');

    const failing = harness({ fetchFail: 'explore', decodeFail: 'combat' }); await failing.ready();
    assert.equal(failing.player.ready('explore'), false); assert.equal(failing.player.ready('combat'), false); assert.equal(failing.player.ready('boss'), true);
    assert.equal(failing.player.play('explore'), false); assert.equal(failing.player.play('combat'), false); assert.equal(failing.player.play('boss'), true);
    assert.equal(failing.assets.explore.decoded, 0); assert.equal(failing.assets.combat.decoded, 1);
    await failing.ready(); assert.ok(Object.values(failing.assets).every((a) => a.fetched === 1)); failing.player.stop();
    const bad = harness({ httpFail: 'explore', invalid: 'combat' }); await bad.ready();
    assert.equal(bad.player.ready('explore'), false); assert.equal(bad.player.ready('combat'), false); assert.equal(bad.player.ready('boss'), true);
    const broken = harness({ invalidHandle: true }); await broken.ready();
    assert.equal(broken.player.play('explore'), false); assert.equal(broken.player.ready('explore'), false);
    broken.player.play('explore'); assert.equal(broken.state.attempts, 1, '壞播放介面只回報一次並維持備援');
    results.push('下載／HTTP／解碼／無效音檔各自失敗隔離，原程序配樂可接手且不重試洗畫面');

    const quiet = harness(); await quiet.ready();
    for (const flag of ['muted', 'hidden', 'ended', 'musicVolume']) {
      quiet.player.play('explore'); quiet.player.play('combat'); assert.equal(quiet.active().length, 2);
      quiet.state[flag] = flag === 'musicVolume' ? 0 : true;
      assert.equal(quiet.player.play('boss'), false); assert.equal(quiet.active().length, 0); assert.equal(quiet.player.mode, null);
      quiet.state[flag] = flag === 'musicVolume' ? 60 : false;
      assert.equal(quiet.active().length, 0, '恢復旗標本身不晚播，需最新update重新選情境');
    }
    quiet.player.play('boss'); const count = quiet.state.handles.length; quiet.state.effectsVolume = 0;
    assert.equal(quiet.player.play('boss'), true); assert.equal(quiet.state.handles.length, count); assert.equal(quiet.active().length, 1, 'FX0不影響BGM');
    quiet.state.busy = true; assert.equal(quiet.player.play('combat'), false);
    assert.equal(quiet.player.mode, null, '聲部滿時回false，讓程序配樂備援，不假裝新曲已經播放'); quiet.advance(0.3);
    assert.equal(quiet.active().length, 0); quiet.state.busy = false; quiet.player.play('combat'); quiet.player.stop();
    results.push('靜音／隱藏／音樂0／終局同步清理兩條loop；FX0保留BGM，滿聲部能安全退回備援');

    // 真director決定模式後才呼叫trackPlayer；原SCORES不改，聲部路由交index的stopMusic分開管理。
    const combatGate = deferred(), integrated = harness({ decodeGate: { combat: combatGate } });
    const loaded = integrated.player.prepare(integrated.context); await flush();
    const zone = { id: 'tier1' }, game = { paused: false, player: { alive: true, position: { x: 0, y: 0, z: 0 }, zone }, monsters: [] };
    const notes = [], modes = []; let synthStops = 0;
    const director = createMusicDirector({ game, sound: (note) => notes.push(note), stopMusic: () => synthStops++,
      playTrack(mode) { modes.push(mode); return integrated.player.play(mode); } });
    director.update(0); assert.equal(integrated.player.mode, 'explore'); assert.equal(notes.length, 0);
    game.monsters.push({ type: 'skeleton', alive: true, state: 'chase', zone, position: { x: 4, y: 0, z: 0 } });
    director.update(0.1); assert.equal(modes.at(-1), 'combat'); assert.equal(director.mode, 'combat'); assert.ok(notes.length > 0);
    const fallbackCount = notes.length; combatGate.resolve(); await loaded;
    assert.equal(notes.length, fallbackCount); assert.equal(integrated.player.mode, null, '載入不在Promise內偷啟動');
    director.update(0.2); assert.equal(integrated.player.mode, 'combat'); assert.equal(notes.length, fallbackCount); assert.equal(synthStops, 1);
    for (let t = 0.3; t < 1; t += 0.1) director.update(t);
    assert.equal(synthStops, 1, 'loop接手只收一次程序音符，不每格切斷loop');
    game.monsters[0].type = 'boss'; director.update(1); assert.equal(modes.at(-1), 'boss'); assert.equal(integrated.player.mode, 'boss');
    game.monsters[0].alive = false; director.update(4.9); assert.equal(director.mode, 'boss'); director.update(5.01); assert.equal(director.mode, 'explore');
    integrated.player.stop(); director.reset();
    assert.ok(integrated.state.peak <= 2);
    results.push('真遭遇指揮器保留Boss優先與四秒遲滯；未就緒即程序備援，就緒後單次接手且不截loop');
    return results;
  } finally { globalThis.fetch = nativeFetch; console.warn = nativeWarn; }
}
module.exports = { checkMusicTracks };
if (require.main === module) checkMusicTracks().then((checks) => console.log(JSON.stringify({ passed: true, checks,
  limitation: '三曲使用fake buffer驗證非同步與控制；待真素材完成再驗解碼、循環接點與實際Web Audio路由。' }, null, 2)))
  .catch((error) => { console.error(error); process.exitCode = 1; });
