// 原創配樂：探索由穩定四拍推進長短問答、戰鬥收緊同一動機，魔王另用十二拍壓迫主題。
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
    bpm: 112, bar: 12, roots: [38, 38, 36, 37], thirds: [1, 1, 1, 1],
    // D3 的低聲威脅被半音與三全音打斷，和探索的明亮行進主題拉開距離。
    lead: [50, 0, 0, 51, 0, 50, 0, 0, 0, 44, 0, 0,
      50, 0, 0, 49, 0, 0, 51, 0, 50, 0, 0, 0,
      48, 0, 0, 49, 0, 48, 0, 0, 0, 42, 0, 0,
      49, 0, 0, 50, 0, 0, 44, 0, 49, 0, 0, 0],
    // 3+3+3+3 的低音壓力，不使用向上跳八度的輕快分解音。
    bass: [38, 0, 0, 39, 0, 0, 38, 0, 0, 37, 0, 0,
      38, 0, 0, 37, 0, 0, 38, 0, 0, 39, 0, 0,
      36, 0, 0, 37, 0, 0, 36, 0, 0, 35, 0, 0,
      37, 0, 0, 38, 0, 0, 37, 0, 0, 36, 0, 0],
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
    if (boss) {
      // 低沉雙重心跳：第一下沉重，第二下較短，再留空拍累積壓迫。
      if (part % 3 !== 2) {
        const first = part % 3 === 0;
        emit(3, at, now, { frequency: first ? 112 : 146, end: first ? 46 : 72,
          duration: first ? 0.20 : 0.105, volume: first ? 0.13 : 0.075,
          type: first ? 'sine' : 'triangle', filter: first ? 620 : 470, filterEnd: 180,
          attack: 0.003, hold: first ? 0.015 : 0.004 });
      } else if (part === 11) {
        emit(3, at, now, { noise: true, filter: 1150, filterEnd: 420, q: 0.6,
          duration: 0.075, volume: 0.035, attack: 0.006 });
      }
      return;
    }
    const kick = part === 0 || part === 4 || (mode === 'combat' && part === 3);
    const snare = part === 2 || part === 6;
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
    const bassNote = score.bass[step % score.bass.length];
    const bassOn = bassNote !== 0;
    if (bassOn) {
      const nextBass = !boss && score.bass[(step + 1) % score.bass.length];
      emit(0, at, now, { frequency: hz(bassNote), duration: interval * (boss ? 1.9 : mode === 'explore' && !nextBass ? 1.35 : 0.68),
        volume: boss ? 0.12 : 0.09, type: 'triangle', filter: boss ? 620 : 1050, filterEnd: boss ? 290 : 380,
        attack: boss ? 0.012 : 0.006, hold: boss ? 0.075 : 0.035 });
    }
    let note = score.lead[step % score.lead.length];
    // 每第二輪換尾句，保留主題辨識又不把四小節原封不動地重播。
    if (!boss && Math.floor(step / score.lead.length) % 2 && bar === 3 && note) note += part === 6 ? 12 : 0;
    if (note) {
      const breathAfter = !score.lead[(step + 1) % score.lead.length];
      let phraseLength = 1;
      if (mode === 'explore' || boss) {
        while (phraseLength < (boss ? 3 : 4) && !score.lead[(step + phraseLength) % score.lead.length]) phraseLength += 1;
      }
      const accent = part === 2 || part === 5;
      emit(1, at, now, { frequency: hz(note), duration: interval * (boss ? phraseLength - 0.18 : mode === 'explore' ? phraseLength - 0.15 : 0.68),
        volume: boss ? 0.075 : mode === 'combat' ? 0.07 : accent ? 0.075 : 0.065,
        type: mode === 'combat' || boss ? 'sawtooth' : 'square',
        filter: boss ? 850 : mode === 'combat' ? 2700 : 2300, filterEnd: boss ? 410 : 1350,
        attack: boss ? 0.022 : 0.006, hold: boss ? 0.10 : mode === 'explore' && breathAfter ? 0.10 : 0.035 });
    }
    // 單音分解和弦，不用長鋪底搶占戰鬥聲部；偶數強拍留白。
    if (boss) {
      // 單聲部低八度張力鋪底，不用亮音區琶音；半音陰影在兩次重拍之間浮現。
      if (part === 2 || part === 8) emit(2, at, now, {
        frequency: hz(root + (part === 2 ? 12 : 13)), duration: interval * 2.35,
        volume: 0.055, type: 'triangle', filter: 950, filterEnd: 430, attack: 0.04, hold: 0.13,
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
    // 每次只排下一格；分頁恢復或卡頓後從現在接回，不追趕漏掉的鼓點。
    if (!Number.isFinite(nextStep) || nextStep < now - 0.08) nextStep = now + START_DELAY;
    if (nextStep <= now + LOOKAHEAD) playStep(Math.max(now, nextStep), now);
  }

  return { update, reset, get mode() { return mode; } };
}
