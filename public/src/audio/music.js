// 原創配樂：探索用明亮切分、戰鬥用短促低音、魔王用十二拍的壓迫主題。
// 只讀公開遊戲狀態；音符由音效模組的同一個 sound 管線播放。
const hz = (note) => 440 * 2 ** ((note - 69) / 12);
const THREAT_STATES = new Set(['chase', 'windup', 'attack', 'recover', 'hurt', 'swoop', 'grounded', 'transition']);
const RELEASE_SECONDS = 4;
const LOOKAHEAD = 0.055;
const START_DELAY = 0.035;
const VOICE_RELEASE = 0.015; // 與 sound 的 source.stop 餘量一致

const SCORES = {
  explore: {
    bpm: 116, bar: 8, roots: [43, 40, 48, 50], thirds: [4, 3, 4, 4],
    lead: [67, 0, 71, 74, 0, 76, 74, 71, 69, 0, 67, 71, 0, 74, 71, 0,
      72, 0, 76, 79, 0, 76, 74, 72, 74, 71, 69, 0, 66, 69, 74, 0],
  },
  combat: {
    bpm: 136, bar: 8, roots: [45, 41, 43, 40], thirds: [3, 4, 4, 4],
    lead: [76, 0, 72, 74, 76, 0, 79, 76, 77, 0, 76, 72, 0, 69, 72, 0,
      74, 77, 0, 74, 71, 0, 74, 76, 71, 0, 68, 71, 76, 74, 71, 0],
  },
  boss: {
    bpm: 128, bar: 12, roots: [38, 39, 36, 37], thirds: [3, 4, 3, 4],
    lead: [62, 0, 65, 69, 0, 68, 65, 0, 62, 63, 0, 0,
      63, 0, 67, 70, 0, 67, 66, 0, 63, 62, 0, 0,
      60, 0, 63, 67, 0, 66, 63, 0, 60, 62, 0, 0,
      61, 0, 65, 68, 0, 65, 64, 0, 61, 62, 0, 0],
  },
};

function nearThreat(game) {
  const player = game.player;
  const position = player?.position;
  if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.z)) return 'explore';
  let combat = false;
  for (const monster of game.monsters || []) {
    const at = monster?.position;
    if (!monster?.alive || !at || !Number.isFinite(at.x) || !Number.isFinite(at.z)) continue;
    const playerZone = player.zone?.id, monsterZone = monster.zone?.id;
    if (playerZone != null && monsterZone != null && playerZone !== monsterZone) continue;
    if (Number.isFinite(at.y) && Number.isFinite(position.y) && Math.abs(at.y - position.y) > 8) continue;
    const distance = Math.hypot(at.x - position.x, at.z - position.z);
    const engaged = THREAT_STATES.has(monster.state);
    if (monster.type === 'boss') {
      if (distance <= 10.5 || (engaged && distance <= 24)) return 'boss';
    } else if (distance <= 6 || (engaged && distance <= 15)) combat = true;
  }
  return combat ? 'combat' : 'explore';
}

export function createMusicDirector({ game, sound, stopMusic }) {
  let mode = 'explore';
  let lastThreatAt = -Infinity;
  let nextStep = NaN;
  let lastNow = NaN;
  let step = 0;
  let scheduled = false;
  // 低音、旋律、和聲、打擊四條聲部各只留一個音，包含排程中的音與釋放尾端。
  const busyUntil = [-Infinity, -Infinity, -Infinity, -Infinity];

  function reset() {
    if (scheduled) stopMusic?.();
    scheduled = false;
    nextStep = lastNow = NaN;
    step = 0;
    mode = 'explore';
    lastThreatAt = -Infinity;
    busyUntil.fill(-Infinity);
  }

  function emit(lane, at, now, options) {
    if (busyUntil[lane] > at) return;
    const duration = Math.max(0.025, Math.min(0.95, options.duration));
    busyUntil[lane] = at + duration + VOICE_RELEASE;
    sound({ ...options, duration, delay: Math.max(0, at - now), music: true, priority: 0 });
    scheduled = true;
  }

  function drum(at, now, part, score) {
    const boss = mode === 'boss';
    const kick = boss ? part % 3 === 0 : part === 0 || part === 4 || (mode === 'combat' && part === 3);
    const snare = boss ? part === 5 || part === 11 : part === 2 || part === 6;
    if (kick) {
      emit(3, at, now, { frequency: boss ? 105 : 128, end: boss ? 43 : 51, duration: 0.14,
        volume: boss ? 0.105 : 0.085, filter: 700, filterEnd: 180, attack: 0.002, type: 'sine' });
    } else if (snare) {
      emit(3, at, now, { noise: true, filter: boss ? 1100 : 1800, filterEnd: 620, q: 0.65,
        duration: 0.11, volume: boss ? 0.075 : 0.065, attack: 0.002, hold: 0.006, variation: 0.015 });
    } else {
      emit(3, at, now, { noise: true, filter: mode === 'explore' ? 5600 : 6800, filterEnd: 3100,
        q: 0.4, duration: part === score.bar - 1 ? 0.08 : 0.045, volume: mode === 'explore' ? 0.025 : 0.032,
        attack: 0.001, variation: 0.018 });
    }
  }

  function playStep(at, now) {
    const score = SCORES[mode];
    const interval = 60 / score.bpm / 2;
    const part = step % score.bar;
    const bar = Math.floor(step / score.bar) % score.roots.length;
    const root = score.roots[bar];
    const boss = mode === 'boss';
    const bassOn = boss ? part % 3 !== 2 : mode === 'combat' ? [0, 3, 4, 6, 7].includes(part) : part % 2 === 0;
    if (bassOn) {
      const offset = boss && part % 3 === 1 ? 12 : part === score.bar - 1 ? 7 : 0;
      emit(0, at, now, { frequency: hz(root + offset), duration: interval * (mode === 'explore' ? 1.4 : 0.68),
        volume: boss ? 0.11 : 0.095, type: 'triangle', filter: boss ? 760 : 620, filterEnd: 300,
        attack: 0.006, hold: 0.035 });
    }
    let note = score.lead[step % score.lead.length];
    // 每第二輪換尾句，保留主題辨識又不把四小節原封不動地重播。
    if (Math.floor(step / score.lead.length) % 2 && bar === 3 && note) note += boss ? 7 : part >= score.bar - 3 ? -12 : 0;
    if (note) {
      emit(1, at, now, { frequency: hz(note), duration: interval * (boss ? 0.82 : 0.88),
        volume: boss ? 0.065 : mode === 'combat' ? 0.072 : 0.085,
        type: boss ? 'square' : mode === 'combat' ? 'sawtooth' : 'triangle',
        filter: boss ? 1900 : mode === 'combat' ? 2600 : 3400, filterEnd: boss ? 850 : 1300,
        attack: 0.007, hold: mode === 'explore' ? 0.06 : 0.04 });
    }
    // 單音分解和弦，不用長鋪底搶占戰鬥聲部；偶數強拍留白。
    if (boss ? part % 3 === 2 : part % 2 === 1) {
      const chordTone = part % 4 === 1 ? score.thirds[bar] : 7;
      emit(2, at, now, { frequency: hz(root + 24 + chordTone), duration: interval * 0.72,
        volume: boss ? 0.036 : 0.043, type: 'triangle', filter: boss ? 1500 : 2600, filterEnd: 800,
        attack: 0.012, hold: 0.025 });
    }
    drum(at, now, part, score);
    step += 1;
    nextStep = at + interval;
  }

  function update(now) {
    if (!Number.isFinite(now)) return;
    if (game.player?.alive === false) { reset(); return; }
    if (Number.isFinite(lastNow) && now < lastNow) reset();
    lastNow = now;
    let wanted = mode;
    if (game.paused) {
      if (mode !== 'explore') lastThreatAt = now;
    } else {
      const threat = nearThreat(game);
      if (threat === 'boss') { wanted = 'boss'; lastThreatAt = now; }
      else if (threat === 'combat' && mode !== 'boss') { wanted = 'combat'; lastThreatAt = now; }
      else if (now - lastThreatAt >= RELEASE_SECONDS) {
        wanted = threat;
        if (threat !== 'explore') lastThreatAt = now;
      }
    }
    if (wanted !== mode) {
      if (scheduled) stopMusic?.();
      scheduled = false;
      mode = wanted;
      step = 0;
      busyUntil.fill(-Infinity);
      nextStep = now + START_DELAY;
    }
    // 每次只排下一格；分頁恢復或卡頓後從現在接回，不追趕漏掉的鼓點。
    if (!Number.isFinite(nextStep) || nextStep < now - 0.08) nextStep = now + START_DELAY;
    if (nextStep <= now + LOOKAHEAD) playStep(Math.max(now, nextStep), now);
  }

  return { update, reset, get mode() { return mode; } };
}
