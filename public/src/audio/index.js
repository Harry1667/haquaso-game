// 所有聲音都在使用者操作後即時合成；不讀取音檔、不呼叫外部服務。
const STORAGE_KEY = 'handy-arsenal-muted';
const MAX_VOICES = 24;
const MASTER_LEVEL = 0.24;
let game;
let context;
let master;
let musicBus;
let effectsBus;
let noiseBuffer;
let button;
let muted = false;
let ended = false;
let track = 'field';
let nextBeat = 0;
let beat = 0;
let resuming = false;
const voices = new Set();
const cooldowns = new Map();
const bossWeaknesses = new Map();

// 自寫的兩段十六拍旋律，0 表示休止；以留白維持低干擾。
const MUSIC = {
  field: { step: 0.42, melody: [64, 0, 71, 67, 0, 62, 69, 0, 66, 0, 74, 71, 67, 0, 62, 0], bass: [40, 43, 38, 45] },
  boss: { step: 0.29, melody: [52, 0, 59, 58, 0, 55, 62, 0, 57, 52, 0, 60, 58, 0, 54, 0], bass: [28, 31, 30, 26] },
};
const hz = (note) => 440 * 2 ** ((note - 69) / 12);

function refreshButton() {
  button.textContent = muted ? '🔇' : '🔊';
  button.setAttribute('aria-label', muted ? '開啟音效與音樂' : '靜音音效與音樂');
  button.setAttribute('aria-pressed', String(muted));
  button.title = muted ? '開啟聲音' : '靜音';
}

function setVolume() {
  if (!context) return;
  master.gain.cancelScheduledValues(context.currentTime);
  master.gain.setTargetAtTime(muted || document.hidden ? 0 : MASTER_LEVEL, context.currentTime, 0.025);
}

async function unlock() {
  if (resuming) return;
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) {
    button.disabled = true;
    button.title = '這個瀏覽器不支援 Web Audio';
    console.warn('[音效] 這個瀏覽器不支援 Web Audio。');
    window.removeEventListener('pointerdown', unlock, true);
    window.removeEventListener('keydown', unlock, true);
    return;
  }
  resuming = true;
  try {
    if (!context) {
      context = new Audio();
      master = context.createGain();
      master.gain.value = 0;
      const limiter = context.createDynamicsCompressor();
      limiter.threshold.value = -14;
      limiter.knee.value = 8;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.18;
      effectsBus = context.createGain();
      musicBus = context.createGain();
      effectsBus.gain.value = 0.8;
      musicBus.gain.value = 0.28;
      effectsBus.connect(limiter);
      musicBus.connect(limiter);
      limiter.connect(master);
      master.connect(context.destination);
      noiseBuffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    }
    if (context.state !== 'running') await context.resume();
    nextBeat = Math.max(nextBeat, context.currentTime + 0.04);
    setVolume();
  } catch (error) {
    console.error('[音效] 無法啟用聲音，可再點擊聲音按鈕重試：', error);
    button.title = '聲音啟動失敗，點擊重試';
  } finally {
    resuming = false;
  }
}

function stopVoices(musicOnly = false) {
  for (const voice of voices) {
    if (musicOnly && !voice.music) continue;
    // 切曲和靜音也走短淡出，避免直接切斷非零振幅而產生喀聲。
    const now = context.currentTime;
    const gain = voice.envelope.gain;
    if (gain.cancelAndHoldAtTime) gain.cancelAndHoldAtTime(now);
    else {
      const value = gain.value;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(value, now);
    }
    gain.linearRampToValueAtTime(0, now + 0.012);
    voice.source.stop(now + 0.018);
  }
}

// 每個聲部都有短起音、指數衰減與結束斷線；音效保留四個聲部給配樂。
function sound({ frequency = 220, end = frequency, duration = 0.2, volume = 0.1,
  type = 'sine', noise = false, filter = 1500, delay = 0, music = false, attack = 0.008 } = {}) {
  if (!context || context.state !== 'running' || muted || document.hidden) return;
  if (voices.size >= (music ? MAX_VOICES : MAX_VOICES - 4)) return;
  const at = context.currentTime + Math.max(0, delay);
  const source = noise ? context.createBufferSource() : context.createOscillator();
  if (noise) source.buffer = noiseBuffer;
  else {
    source.type = type;
    source.frequency.setValueAtTime(frequency, at);
    source.frequency.exponentialRampToValueAtTime(Math.max(20, end), at + duration);
  }
  const envelope = context.createGain();
  const tone = context.createBiquadFilter();
  tone.type = noise ? 'bandpass' : 'lowpass';
  tone.frequency.value = filter;
  tone.Q.value = noise ? 0.7 : 0.3;
  envelope.gain.setValueAtTime(0, at);
  envelope.gain.linearRampToValueAtTime(Math.min(0.18, volume), at + attack);
  envelope.gain.exponentialRampToValueAtTime(0.0001, at + duration);
  source.connect(tone);
  tone.connect(envelope);
  envelope.connect(music ? musicBus : effectsBus);
  const voice = { source, envelope, music, cleanup() {
    source.disconnect(); tone.disconnect(); envelope.disconnect(); voices.delete(voice);
  } };
  voices.add(voice);
  source.onended = voice.cleanup;
  source.start(at);
  source.stop(at + duration + 0.015);
}

function cue(key, play, gap = 0.07) {
  if (!context || context.state !== 'running' || muted || document.hidden) return;
  const now = context.currentTime;
  if (now - (cooldowns.get(key) ?? -Infinity) < gap) return;
  cooldowns.set(key, now);
  play();
}

function notes(pitches, step = 0.11, volume = 0.1, type = 'sine') {
  pitches.forEach((pitch, i) => sound({ frequency: hz(pitch), duration: 0.24, delay: i * step, volume, type }));
}

function swing(style) {
  cue('swing', () => {
    if (style === 'smash') {
      sound({ frequency: 155, end: 48, duration: 0.2, type: 'triangle' });
      sound({ noise: true, filter: 360, duration: 0.16, volume: 0.08 });
    } else if (style === 'slash') {
      sound({ noise: true, filter: 2600, duration: 0.19, volume: 0.12 });
      sound({ frequency: 700, end: 240, duration: 0.12, volume: 0.04, type: 'triangle' });
    } else if (style === 'shoot') {
      sound({ frequency: 980, end: 170, duration: 0.09, type: 'triangle', volume: 0.08 });
      sound({ noise: true, filter: 4200, duration: 0.06, volume: 0.05 });
    } else notes([73, 80, 85], 0.045, 0.07);
  });
}

function checkWeakness(monster) {
  if (monster?.type !== 'boss' || !monster.alive) return;
  const before = bossWeaknesses.get(monster.id);
  bossWeaknesses.set(monster.id, monster.weak);
  if (before && before !== monster.weak) cue('weakness', () => {
    sound({ noise: true, filter: 620, duration: 0.5, volume: 0.1 });
    notes([50, 62, { smash: 69, slash: 71, shoot: 74, magic: 77 }[monster.weak] || 69], 0.14);
  }, 0.3);
}

export async function init(g) {
  game = g;
  try { muted = localStorage.getItem(STORAGE_KEY) === '1'; }
  catch (error) { console.warn('[音效] 無法讀取靜音偏好，使用本次工作階段設定：', error); }
  button = document.createElement('button');
  button.type = 'button';
  button.className = 'c-audio-toggle';
  document.getElementById('hud-audio').appendChild(button);
  // 開場透過 game 取得音效控制，讓對話框的鍵盤焦點也能到達靜音按鈕。
  game.audio = { toggleButton: button, playForgeHammer(element) {
    cue('forge-hammer', () => {
      const bright = /雷|電|鋼|鐵|冰/.test(element);
      sound({ frequency: bright ? 1250 : 860, end: 320, duration: 0.16, type: 'triangle', volume: 0.085 });
      sound({ noise: true, filter: bright ? 3400 : 1900, duration: 0.06, volume: 0.07 });
      sound({ frequency: 125, end: 60, duration: 0.12, volume: 0.07 });
    }, 0.3);
  } };
  // 窄螢幕的鍛造面板可能頂到右上角，暫時收起聲音鈕以讓出關閉按鈕。
  game.events.on('forge:open', () => { button.hidden = true; });
  game.events.on('forge:close', () => { button.hidden = false; });
  refreshButton();
  button.addEventListener('click', async () => {
    muted = !muted;
    try { localStorage.setItem(STORAGE_KEY, muted ? '1' : '0'); }
    catch (error) { console.warn('[音效] 無法儲存靜音偏好：', error); }
    refreshButton();
    if (muted) stopVoices();
    await unlock();
    setVolume();
  });
  window.addEventListener('pointerdown', unlock, true);
  window.addEventListener('keydown', unlock, true);
  document.addEventListener('visibilitychange', async () => {
    if (!context) return;
    setVolume();
    if (document.hidden) {
      stopVoices();
      try { await context.suspend(); }
      catch (error) { console.warn('[音效] 暫停聲音失敗：', error); }
    } else {
      nextBeat = context.currentTime + 0.05;
      await unlock();
    }
  });
  game.events.on('player:attack', ({ weapon }) => swing(weapon.attackStyle));
  game.events.on('monster:hit', ({ monster, multiplier, weapon }) => {
    checkWeakness(monster);
    cue('hit', () => {
      if (multiplier < 1) sound({ frequency: 1200, end: 850, duration: 0.1, volume: 0.1, type: 'triangle' });
      else {
        sound({ frequency: weapon.attackStyle === 'smash' ? 95 : 190, end: 45, duration: 0.16, volume: 0.15 });
        sound({ noise: true, filter: 1100, duration: 0.11, volume: 0.1 });
        if (multiplier > 1) notes([81, 88], 0.045, 0.07);
      }
    });
  });
  game.events.on('monster:died', ({ monster }) => {
    if (monster.type === 'boss') { ended = true; stopVoices(true); }
    cue('death', () => {
    if (monster.type === 'boss') {
      sound({ noise: true, filter: 280, duration: 0.9, volume: 0.16 });
      notes([45, 40, 33], 0.2, 0.13, 'triangle');
    } else {
      sound({ frequency: 260, end: 60, duration: 0.4, volume: 0.12, type: 'triangle' });
      sound({ noise: true, filter: 900, duration: 0.25, volume: 0.07 });
    }
    });
  });
  game.events.on('player:hurt', () => cue('hurt', () => {
    sound({ frequency: 185, end: 76, duration: 0.24, type: 'sawtooth', filter: 650, volume: 0.12 });
  }, 0.15));
  game.events.on('player:died', () => {
    ended = true; stopVoices(true);
    cue('lost', () => notes([59, 54, 47, 40], 0.22, 0.1, 'triangle'), 1);
  });
  game.events.on('weapon:added', () => cue('forge', () => notes([64, 71, 78, 83], 0.13, 0.11), 0.3));
  game.events.on('weapon:broken', () => cue('break', () => {
    sound({ noise: true, filter: 3200, duration: 0.25, volume: 0.12 });
    notes([82, 69, 55], 0.055, 0.07, 'triangle');
  }));
  game.events.on('gate:opened', () => cue('gate', () => {
    sound({ noise: true, filter: 340, duration: 0.7, volume: 0.13 });
    notes([52, 59, 66], 0.16, 0.09);
  }, 0.3));
  game.events.on('zone:entered', ({ zone }) => {
    const next = zone.id === 'tier4' ? 'boss' : 'field';
    if (next !== track) { track = next; beat = 0; stopVoices(true); nextBeat = 0; }
    cue('zone', () => notes(zone.id === 'tier4' ? [40, 41, 52] : [66, 71, 78], 0.18, 0.075), 0.5);
  });
  game.events.on('item:used', ({ weapon }) => cue('item', () => {
    if (weapon.use === 'glide') sound({ noise: true, filter: 1400, duration: 0.5, volume: 0.065, attack: 0.1 });
    else sound({ frequency: 150, end: 680, duration: 0.3, volume: 0.1, type: 'triangle' });
  }, 0.15));
  game.events.on('game:won', () => {
    ended = true; stopVoices(true);
    cue('won', () => notes([62, 69, 66, 74, 81, 78], 0.17, 0.12), 2);
  });
}

export function update(dt) {
  if (!game) return;
  // 不增加跨模組事件；也涵蓋主控台直接調血量的測試情境。
  for (const monster of game.monsters) checkWeakness(monster);
  if (!context || context.state !== 'running' || muted || document.hidden || ended) return;
  const now = context.currentTime;
  musicBus.gain.setTargetAtTime(game.paused ? 0.12 : 0.28, now, 0.2);
  const score = MUSIC[track];
  if (nextBeat < now - score.step) nextBeat = now + 0.03;
  // 只預排極短片段，切換分頁或掉幀時不追補積欠的音符。
  if (nextBeat > now + 0.1) return;
  const delay = Math.max(0, nextBeat - now);
  const note = score.melody[beat % 16];
  if (note) sound({ frequency: hz(note), duration: score.step * 0.8, volume: 0.055, type: 'triangle', music: true, delay });
  if (beat % 4 === 0) sound({ frequency: hz(score.bass[(beat / 4) % 4]), duration: score.step * 2.8, volume: 0.07, music: true, delay });
  if (track === 'boss' && beat % 2 === 0) sound({ noise: true, filter: 250, duration: 0.09, volume: 0.045, music: true, delay });
  beat = (beat + 1) % 16;
  nextBeat += score.step;
}
