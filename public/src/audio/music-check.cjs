// 本機驗證：node public/src/audio/music-check.cjs
// 測真正配樂指揮器的遭遇判斷與音符排程，不代替 Web Audio 渲染或試聽。
const assert = require('node:assert/strict');

async function run() {
  const { createMusicDirector } = await import('./music.js');
  function harness() {
    let now = 0;
    const sounds = [], stops = [];
    const zone = { id: 'tier1' };
    const game = { paused: false, player: { alive: true, position: { x: 0, y: 0, z: 0 }, zone }, monsters: [] };
    const director = createMusicDirector({
      game,
      sound(options) { sounds.push({ ...options, start: now + options.delay, endTime: now + options.delay + options.duration + 0.015 }); },
      stopMusic() {
        stops.push(now);
        for (const sound of sounds) if (sound.endTime > now) sound.endTime = Math.min(sound.endTime, now + 0.018);
      },
    });
    return { game, zone, director, sounds, stops,
      update(time) { now = time; director.update(time); },
      play(seconds, from = 0) { for (let time = from; time < from + seconds; time += 0.01) this.update(time); },
      enemy(options = {}) { return { id: 'monster', alive: true, state: 'idle', type: 'skeleton', position: { x: 5, y: 0, z: 0 }, zone, ...options }; },
    };
  }
  function maxOverlap(sounds) {
    const edges = [];
    for (const sound of sounds) {
      if (sound.endTime <= sound.start) continue;
      edges.push([sound.start, 1], [sound.endTime, -1]);
    }
    edges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let active = 0, maximum = 0;
    for (const [, delta] of edges) { active += delta; maximum = Math.max(active, maximum); }
    return maximum;
  }

  const encounter = harness();
  encounter.update(0);
  assert.equal(encounter.director.mode, 'explore');
  encounter.game.monsters = [encounter.enemy({ state: 'chase', zone: { id: 'tier2' } })];
  encounter.update(0.1);
  assert.equal(encounter.director.mode, 'explore', '不同山層的活怪不能觸發戰鬥');
  encounter.game.monsters = [encounter.enemy({ alive: false })];
  encounter.update(0.2);
  assert.equal(encounter.director.mode, 'explore', '屍體不是遭遇');
  encounter.game.monsters = [encounter.enemy({ state: 'chase', position: { x: 12, y: 0, z: 0 } })];
  encounter.update(0.3);
  assert.equal(encounter.director.mode, 'combat', '追擊中的怪物進戰鬥曲');
  encounter.game.monsters[0].state = 'return';
  encounter.update(4.2);
  assert.equal(encounter.director.mode, 'combat', '離開遭遇後保留四秒，避免來回抖動');
  encounter.update(4.31);
  assert.equal(encounter.director.mode, 'explore');

  encounter.game.player.zone = { id: 'tier4' };
  encounter.game.monsters = [];
  encounter.update(4.4);
  assert.equal(encounter.director.mode, 'explore', '只進山頂不能自動播魔王曲');
  const boss = encounter.enemy({ type: 'boss', zone: encounter.game.player.zone, position: { x: 18, y: 0, z: 0 } });
  encounter.game.monsters = [boss];
  encounter.update(4.5);
  assert.equal(encounter.director.mode, 'explore', '遠處未接戰的魔王不先播');
  boss.state = 'windup';
  encounter.update(4.6);
  assert.equal(encounter.director.mode, 'boss', '魔王開始攻擊即進獨立主題');
  boss.alive = false;
  encounter.game.paused = true;
  encounter.update(20);
  assert.equal(encounter.director.mode, 'boss', '暫停不消耗遭遇遲滯');
  encounter.game.paused = false;
  encounter.update(23.9);
  assert.equal(encounter.director.mode, 'boss');
  encounter.update(24.01);
  assert.equal(encounter.director.mode, 'explore');
  assert.ok(maxOverlap(encounter.sounds) <= 4, '切曲的淡出與新曲不可超過四個同時聲部');

  const fingerprints = new Set();
  const arrangements = new Map();
  const report = [];
  for (const mode of ['explore', 'combat', 'boss']) {
    const h = harness();
    if (mode !== 'explore') h.game.monsters = [h.enemy({ type: mode === 'boss' ? 'boss' : 'skeleton' })];
    const before = JSON.stringify(h.game);
    h.play(30);
    assert.equal(h.director.mode, mode);
    assert.equal(JSON.stringify(h.game), before, '配樂只能觀察，不可改怪物或玩家');
    assert.ok(h.sounds.length > 150, '探索與戰鬥都應持續有節拍與旋律');
    assert.ok(h.sounds.some((sound) => sound.noise), '每種情境都含打擊節奏');
    assert.ok(h.sounds.some((sound) => sound.frequency < 200 && !sound.noise), '每種情境都有低音');
    const pitched = h.sounds.filter((sound) => !sound.noise && Number.isFinite(sound.frequency) && sound.end == null);
    assert.ok(new Set(pitched.map((sound) => sound.frequency)).size >= 5, '每種情境都有多個有調性音高，低音魔王主題也要有旋律發展');
    assert.ok(h.sounds.every((sound) => sound.music === true && sound.duration >= 0.025 && sound.duration <= 0.95));
    assert.ok(h.sounds.every((sound) => sound.delay >= 0 && sound.delay <= 0.055 + 1e-8));
    assert.ok(h.sounds.every((sound) => Number.isFinite(sound.volume) && sound.volume > 0 && sound.volume <= 0.18),
      '配樂音量有效且不超過sound管線的單聲部上限，避免配器增益遭到截平');
    const peak = maxOverlap(h.sounds);
    assert.ok(peak <= 4, `${mode} 聲部預算不可超過四個，包含停止餘量`);
    fingerprints.add(JSON.stringify(h.sounds.slice(0, 30).map(({ frequency, noise, type }) => [frequency, noise, type])));
    arrangements.set(mode, { pitched, drums: h.sounds.filter((sound) => !sound.noise && sound.end < sound.frequency) });
    report.push({ 情境: mode, 三十秒音符數: h.sounds.length, 最高同時聲部: peak });
  }
  assert.equal(fingerprints.size, 3, '三情境不能只有換速度，要有不同音符與配器');

  const quantile = (values, fraction) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) * fraction)];
  const explore = arrangements.get('explore'), bossArrangement = arrangements.get('boss');
  for (const fraction of [0.5, 0.9]) {
    assert.ok(quantile(bossArrangement.pitched.map((sound) => sound.frequency), fraction)
      < quantile(explore.pitched.map((sound) => sound.frequency), fraction),
    '魔王配樂的中段與主要高音域均須低於探索曲，不可只降低一顆低音或改速度');
  }
  assert.ok(explore.drums.length > 0 && bossArrangement.drums.length > 0, '探索與魔王都有實際低鼓打擊');
  assert.ok(quantile(bossArrangement.drums.map((sound) => sound.frequency), 0.5)
    < quantile(explore.drums.map((sound) => sound.frequency), 0.5), '魔王低鼓的主要音域需比探索更低沉');
  const rhythm = (drums) => {
    const intervals = drums.slice(1, 18).map((sound, index) => sound.start - drums[index].start);
    const shortest = Math.min(...intervals.filter((interval) => interval > 0));
    // 消除速度差，只比較相鄰鼓點的長短節奏；不固定拍號、音符或BPM。
    return intervals.map((interval) => Math.round(interval / shortest * 20) / 20);
  };
  assert.notDeepEqual(rhythm(bossArrangement.drums), rhythm(explore.drums), '魔王須有獨立低鼓節奏，不能把探索曲單純放慢');

  const restore = harness();
  restore.play(0.5);
  let count = restore.sounds.length;
  restore.update(100);
  assert.ok(restore.sounds.length - count <= 4, '卡頓後只排一格，不能追補過期音符');
  assert.ok(restore.sounds.slice(count).every((sound) => sound.start >= 100));
  restore.director.reset();
  const stopCount = restore.stops.length;
  restore.director.reset();
  assert.equal(restore.stops.length, stopCount, '靜音或隱藏時重複 reset 不重送停止');
  count = restore.sounds.length;
  restore.update(200);
  assert.ok(restore.sounds.length - count <= 4);
  assert.ok(restore.sounds.slice(count).every((sound) => sound.start >= 200));
  restore.game.player.alive = false;
  count = restore.sounds.length;
  restore.update(201);
  assert.equal(restore.sounds.length, count, '死亡後不再產生配樂');

  const incomplete = harness();
  incomplete.game.monsters = [null, { alive: true, type: 'boss' }, incomplete.enemy({ position: { x: NaN, z: 0 } })];
  assert.doesNotThrow(() => incomplete.update(0));
  assert.equal(incomplete.director.mode, 'explore');
  incomplete.game.player.position = null;
  assert.doesNotThrow(() => incomplete.update(0.1));
  const trackChecks = await require('./music-tracks-check.cjs').checkMusicTracks();
  console.log(JSON.stringify({ 通過: true, 排程: report, 驗證: ['同層遭遇', '魔王真接戰', '四秒遲滯', '暫停', '四聲部預算', '三套主題', '魔王較低音域與獨立低鼓節奏', '不追補音符', '恢復與清理', '不修改遊戲狀態'],
    音檔控制: trackChecks, 限制: '音檔控制使用fake buffer；真素材解碼、循環接點與Web Audio輸出另驗。' }, null, 2));
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
