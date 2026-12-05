// 原創配樂：探索用行進低音與問答句，遭遇加重切分，魔王改用半速低銅管與工業重拍。
// 只讀公開遊戲狀態；音符由音效模組的同一個 sound 管線播放。
const hz = (note) => 440 * 2 ** ((note - 69) / 12);
const THREAT_STATES = new Set(['chase', 'windup', 'attack', 'recover', 'hurt', 'swoop', 'grounded', 'transition']);
const RELEASE_SECONDS = 4;
const LOOKAHEAD = 0.055;
const START_DELAY = 0.035;
const VOICE_RELEASE = 0.015; // 與 sound 的 source.stop 餘量一致

const SCORES = {
  explore: {
    bpm: 128, bar: 8, roots: [43, 40, 48, 50], thirds: [4, 3, 4, 4],
    // 大跳的長句接短促回答；空拍讓低音與鼓帶著玩家向前，不鋪滿提示音。
    lead: [67, 0, 0, 0, 74, 0, 71, 0, 69, 0, 71, 72, 0, 0, 71, 0,
      67, 0, 0, 0, 76, 0, 74, 0, 71, 0, 69, 0, 67, 0, 0, 0],
    answer: [71, 0, 74, 0, 79, 0, 76, 74, 72, 0, 71, 69, 0, 0, 67, 0,
      72, 0, 76, 0, 79, 0, 76, 74, 69, 0, 71, 74, 0, 69, 67, 0],
    // 每個四分拍都有一步：根音、五度與向下一和弦靠近的經過音。
    bass: [43, 0, 50, 0, 47, 0, 42, 0, 40, 0, 47, 0, 43, 0, 47, 0,
      48, 0, 55, 0, 52, 0, 49, 0, 50, 0, 45, 0, 47, 0, 42, 0],
  },
  combat: {
    bpm: 152, bar: 8, roots: [45, 41, 43, 40], thirds: [3, 4, 4, 4],
    lead: [69, 0, 76, 0, 72, 69, 0, 72, 71, 0, 72, 74, 0, 71, 69, 0,
      69, 0, 77, 0, 76, 72, 74, 0, 72, 0, 71, 69, 0, 68, 69, 0],
    bass: [45, 0, 52, 57, 45, 0, 52, 57, 41, 0, 48, 53, 41, 0, 48, 52,
      43, 0, 50, 55, 43, 0, 50, 54, 40, 0, 47, 52, 40, 47, 52, 0],
  },
  boss: {
    bpm: 104, bar: 8, roots: [33, 34, 29, 32], thirds: [1, 1, 1, 1],
    // A1 半音陰影和三全音低銅管，長音留到重拍後；不把探索旋律整段移調。
    lead: [45, 0, 0, 46, 0, 0, 39, 0, 46, 0, 0, 45, 0, 0, 40, 0,
      41, 0, 0, 42, 0, 0, 47, 0, 44, 0, 0, 45, 0, 0, 38, 0],
    // 第一拍和提前半拍的第二次落地形成半速壓迫，中段空拍讓重擊呼吸。
    bass: [33, 0, 0, 33, 0, 0, 34, 0, 34, 0, 0, 34, 0, 0, 33, 0,
      29, 0, 0, 29, 0, 0, 30, 0, 32, 0, 0, 32, 0, 0, 33, 0],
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

export function createMusicDirector({ game, sound, stopMusic, playTrack }) {
  let mode = 'explore';
  let lastThreatAt = -Infinity;
  let nextStep = NaN;
  let lastNow = NaN;
  let step = 0;
  let scheduled = false;
  let usingTrack = false;
  // 低音、旋律、和聲、打擊四條聲部各只留一個音，包含排程中的音與釋放尾端。
  const busyUntil = [-Infinity, -Infinity, -Infinity, -Infinity];

  function reset() {
    if (scheduled) stopMusic?.();
    scheduled = false;
    usingTrack = false;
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
    if (boss) {
      // 同一打擊聲部交替低鼓與鐵砧，厚度來自中低頻起音，不堆更多振盪器。
      if (part === 0 || part === 3 || part === 7) {
        const heavy = part === 0;
        emit(3, at, now, { frequency: heavy ? 108 : 92, end: heavy ? 38 : 45,
          duration: heavy ? 0.28 : 0.16, volume: heavy ? 0.17 : 0.105,
          type: heavy ? 'triangle' : 'sine', filter: heavy ? 850 : 500, filterEnd: 170,
          attack: 0.002, hold: heavy ? 0.028 : 0.012 });
      } else if (part === 4) {
        emit(3, at, now, { noise: true, filter: 1050, filterEnd: 330, q: 1.8,
          duration: 0.22, volume: 0.11, attack: 0.003, hold: 0.018 });
      } else if (part === 2 || part === 6) {
        emit(3, at, now, { noise: true, filter: 1600, filterEnd: 700, q: 1.3,
          duration: 0.055, volume: 0.035, attack: 0.002 });
      }
      return;
    }
    const kick = part === 0 || part === 4 || (mode === 'combat' && part === 3);
    const snare = part === 2 || part === 6;
    if (kick) {
      emit(3, at, now, { frequency: boss ? 105 : 128, end: boss ? 43 : 51, duration: 0.14,
        volume: boss ? 0.105 : 0.085, filter: 700, filterEnd: 180, attack: 0.002, type: 'sine' });
    } else if (snare) {
      emit(3, at, now, { noise: true, filter: mode === 'combat' ? 1250 : 1800, filterEnd: 620, q: mode === 'combat' ? 1.2 : 0.65,
        duration: mode === 'combat' ? 0.15 : 0.09, volume: mode === 'combat' ? 0.09 : 0.055,
        attack: 0.002, hold: mode === 'combat' ? 0.018 : 0.006, variation: 0.015 });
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
    const bassNote = score.bass[step % score.bass.length];
    const bassOn = bassNote !== 0;
    if (bassOn) {
      const nextBass = !boss && score.bass[(step + 1) % score.bass.length];
      emit(0, at, now, { frequency: hz(bassNote), duration: interval * (boss ? 1.8 : mode === 'explore' && !nextBass ? 1.35 : 0.68),
        volume: boss ? 0.095 : 0.09, type: boss ? 'sawtooth' : 'triangle', filter: boss ? 520 : 1050, filterEnd: boss ? 280 : 380,
        q: boss ? 0.85 : 0.3, attack: boss ? 0.006 : 0.006, hold: boss ? 0.14 : 0.035 });
    }
    const phrase = score.answer && Math.floor(step / score.lead.length) % 2 ? score.answer : score.lead;
    const note = phrase[step % phrase.length];
    if (note) {
      const breathAfter = !phrase[(step + 1) % phrase.length];
      let phraseLength = 1;
      if (mode === 'explore' || boss) {
        while (phraseLength < (boss ? 3 : 4) && !phrase[(step + phraseLength) % phrase.length]) phraseLength += 1;
      }
      const accent = part === 2 || part === 5;
      emit(1, at, now, { frequency: hz(note), duration: interval * (boss ? phraseLength - 0.18 : mode === 'explore' ? phraseLength - 0.15 : 0.68),
        volume: boss ? 0.085 : mode === 'combat' ? 0.07 : accent ? 0.07 : 0.062,
        type: mode === 'combat' || boss ? 'sawtooth' : 'square',
        filter: boss ? 1250 : mode === 'combat' ? 2700 : 1850, filterEnd: boss ? 550 : mode === 'combat' ? 1350 : 1100,
        q: boss ? 0.9 : 0.3, attack: boss ? 0.055 : 0.006,
        hold: boss ? Math.min(0.36, interval * (phraseLength - 0.7)) : mode === 'explore' && breathAfter ? 0.10 : 0.035 });
    }
    // 單音分解和弦，不用長鋪底搶占戰鬥聲部；偶數強拍留白。
    if (boss) {
      // 單聲部中低頻銅管回應，與低鼓錯拍，在戰鬥音效下仍有可聽見的粗糙質感。
      if (part === 1 || part === 5) emit(2, at, now, {
        frequency: hz(root + (part === 1 ? 19 : 18)), duration: interval * 2.3,
        volume: 0.055, type: 'square', filter: part === 1 ? 880 : 1120, filterEnd: 430,
        q: 0.8, attack: 0.065, hold: 0.18,
      });
    } else if (mode === 'combat' ? part % 2 === 1 : [1, 5, 7].includes(part)) {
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
    // 先取得真正的最新遭遇，再交給錄製音檔；缺檔、未解碼或聲部忙碌仍沿用原配器。
    // stopMusic 只收程序音符，不能收 music-track，否則會切斷剛開始的交叉淡入。
    if (playTrack?.(mode)) {
      if (scheduled) stopMusic?.();
      scheduled = false;
      if (!usingTrack) { nextStep = NaN; step = 0; busyUntil.fill(-Infinity); }
      usingTrack = true;
      return;
    }
    if (usingTrack) { nextStep = now + START_DELAY; step = 0; busyUntil.fill(-Infinity); }
    usingTrack = false;
    // 每次只排下一格；分頁恢復或卡頓後從現在接回，不追趕漏掉的鼓點。
    if (!Number.isFinite(nextStep) || nextStep < now - 0.08) nextStep = now + START_DELAY;
    if (nextStep <= now + LOOKAHEAD) playStep(Math.max(now, nextStep), now);
  }

  return { update, reset, get mode() { return mode; } };
}
