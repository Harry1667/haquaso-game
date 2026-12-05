// 所有聲音都在使用者操作後即時合成；不讀取音檔、不呼叫外部服務。
import { createMusicDirector } from './music.js';

const STORAGE_KEY = 'handy-arsenal-muted';
const VOLUME_KEYS = { music: 'handy-arsenal-music-volume', effects: 'handy-arsenal-effects-volume' };
const MAX_VOICES = 24;
const MASTER_LEVEL = 0.60;
let game;
let context;
let master;
let musicBus;
let effectsBus;
let noiseBuffer;
let button;
let muteButton;
let panel;
let panelStatus;
let musicVolume = 100;
let effectsVolume = 100;
let lastMusicLevel;
let lastEffectsLevel;
let muted = false;
let ended = false;
let musicDirector;
let resuming = false;
let audioHud;
let startingGameTime = 0;
let gameplayGesture = false;
let startHandled = false;
let startWait = 0.25;
let selectedWeapon;
let currentZone;
let forgeOpened = false;
let forgeStage = null;
let motionSample = null;
let motionReady = false;
let motionSuppressedUntil = 0;
let itemMotionUntil = 0;
let stepDistance = 0;
let stepElapsed = 0;
let stepParity = 0;
let stepStarted = false;
let airTime = 0;
let airPeak = 0;
const voices = new Set();
const cooldowns = new Map();
const bossWeaknesses = new Map();
const upgradedWeapons = new Set();
const weaponKey = (weapon) => weapon?.id ?? weapon;

const hz = (note) => 440 * 2 ** ((note - 69) / 12);

function refreshButton() {
  button.textContent = muted ? '🔇' : '🔊';
  button.setAttribute('aria-label', muted ? '聲音設定，目前已靜音' : '聲音設定');
  button.title = muted ? '聲音設定（已靜音）' : '聲音設定';
  muteButton.setAttribute('aria-pressed', String(muted));
  muteButton.textContent = muted ? '已靜音' : '全部靜音';
  if (panelStatus) panelStatus.textContent = muted ? '目前已靜音；開啟聲音後套用音量。' : '音量會自動儲存。調整時遊戲持續進行。';
}

function readVolume(kind) {
  try {
    const saved = localStorage.getItem(VOLUME_KEYS[kind]);
    if (saved == null || String(saved).trim() === '') return 100;
    const value = Number(saved);
    return Number.isFinite(value) ? Math.round(Math.max(0, Math.min(100, value))) : 100;
  } catch (error) {
    console.warn('[音效] 無法讀取音量偏好，使用預設音量：', error);
    return 100;
  }
}

function mixVolumes() {
  if (!context) return;
  const level = (game.paused ? 0.18 : 0.45) * musicVolume / 100;
  // 只有音量或暫停狀態改變才排淡變，不在每幀堆疊自動化事件。
  if (level !== lastMusicLevel) {
    if (level === 0 && lastMusicLevel > 0) stopVoices(true);
    musicBus.gain.cancelScheduledValues(context.currentTime);
    musicBus.gain.setTargetAtTime(level, context.currentTime, 0.2);
    lastMusicLevel = level;
  }
  const effectsLevel = 0.8 * effectsVolume / 100;
  if (effectsLevel !== lastEffectsLevel) {
    if (effectsLevel === 0 && lastEffectsLevel > 0) stopVoices(false, true);
    effectsBus.gain.cancelScheduledValues(context.currentTime);
    effectsBus.gain.setTargetAtTime(effectsLevel, context.currentTime, 0.025);
    lastEffectsLevel = effectsLevel;
  }
}

function releaseInput() {
  const input = game.input;
  if (!input) return;
  input.endFrame();
  for (const code of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyJ', 'KeyF', 'KeyR', 'KeyC',
    'Space', 'ShiftLeft', 'ShiftRight', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab',
    'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8']) input.setHeld(code, false);
  input.mouse.left = input.mouse.right = false;
  input.stick.x = input.stick.y = 0;
}

function closeSettings(restoreFocus = false, feedback = false) {
  if (!panel || panel.hidden) return;
  panel.hidden = true;
  if (feedback) interaction('ui-close');
  button.setAttribute('aria-expanded', 'false');
  if (restoreFocus && !button.hidden) button.focus({ preventScroll: true });
  else if (panel.contains(document.activeElement)) document.activeElement.blur();
}

function initSettings(hud) {
  button.setAttribute('aria-controls', 'c-audio-panel');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-haspopup', 'dialog');
  panel = document.createElement('section');
  panel.id = 'c-audio-panel';
  panel.className = 'c-audio-panel';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'false');
  panel.setAttribute('aria-labelledby', 'c-audio-heading');
  const heading = document.createElement('h2');
  heading.id = 'c-audio-heading';
  heading.textContent = '聲音設定';
  panel.appendChild(heading);
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'c-audio-close';
  close.textContent = '關閉';
  close.setAttribute('aria-label', '關閉聲音設定');
  close.addEventListener('click', () => closeSettings(true, true));
  panel.appendChild(close);
  muteButton = document.createElement('button');
  muteButton.type = 'button';
  muteButton.className = 'c-audio-mute';
  muteButton.setAttribute('aria-label', '全部靜音');
  muteButton.addEventListener('click', async () => {
    muted = !muted;
    refreshButton();
    try { localStorage.setItem(STORAGE_KEY, muted ? '1' : '0'); }
    catch (error) {
      console.warn('[音效] 無法儲存靜音偏好：', error);
      panelStatus.textContent = '無法儲存靜音偏好；本次遊戲仍會套用。';
    }
    if (muted) stopVoices();
    await unlock();
    setVolume();
    if (!muted && !panel.hidden) interaction('ui-confirm');
  });
  panel.appendChild(muteButton);
  const ranges = [];
  for (const [kind, title] of [['music', '音樂'], ['effects', '音效']]) {
    const row = document.createElement('div');
    row.className = 'c-audio-channel';
    const label = document.createElement('label');
    label.htmlFor = `c-audio-${kind}`;
    label.textContent = title;
    const output = document.createElement('output');
    output.setAttribute('for', label.htmlFor);
    output.setAttribute('aria-hidden', 'true');
    const range = document.createElement('input');
    range.id = label.htmlFor;
    range.type = 'range'; range.min = '0'; range.max = '100'; range.step = '1';
    range.value = String(kind === 'music' ? musicVolume : effectsVolume);
    const showValue = () => {
      output.textContent = `${range.value}%`;
      range.setAttribute('aria-valuetext', `${range.value}%`);
    };
    showValue();
    range.addEventListener('input', () => {
      const volume = Number(range.value);
      if (kind === 'music') musicVolume = volume;
      else effectsVolume = volume;
      showValue(); mixVolumes();
      try { localStorage.setItem(VOLUME_KEYS[kind], String(volume)); }
      catch (error) {
        console.warn('[音效] 無法儲存音量偏好：', error);
        panelStatus.textContent = '無法儲存音量；本次遊戲仍會套用。';
      }
    });
    row.appendChild(label); row.appendChild(output); row.appendChild(range);
    panel.appendChild(row); ranges.push(range);
  }
  panelStatus = document.createElement('p');
  panelStatus.className = 'c-audio-note';
  panelStatus.setAttribute('role', 'status');
  panel.appendChild(panelStatus);
  hud.appendChild(panel);
  button.addEventListener('click', async () => {
    if (button.hidden) return;
    if (!panel.hidden) { closeSettings(true, true); return; }
    releaseInput();
    if (document.pointerLockElement) document.exitPointerLock();
    panel.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    muteButton.focus({ preventScroll: true });
    await unlock();
    if (!panel.hidden) interaction('ui-open');
  });
  hud.addEventListener('focusin', releaseInput);
  hud.addEventListener('focusout', (event) => {
    if (!hud.contains(event.relatedTarget)) closeSettings();
  });
  hud.addEventListener('pointerdown', releaseInput);
  hud.addEventListener('pointermove', (event) => event.stopPropagation());
  window.addEventListener('pointerdown', (event) => {
    if (!hud.contains(event.target)) closeSettings();
  }, true);
  window.addEventListener('blur', () => closeSettings());
  window.addEventListener('keydown', (event) => {
    if (!hud.contains(document.activeElement)) return;
    // 面板關閉時，開場仍管理喇叭的 Tab；開啟時由音效自己管理焦點。
    if (panel.hidden && game.paused && document.activeElement === button && event.code === 'Tab') return;
    event.stopImmediatePropagation();
    if (!panel.hidden && event.code === 'Tab') {
      event.preventDefault();
      const focusable = [button, close, muteButton, ...ranges];
      const index = focusable.indexOf(document.activeElement);
      focusable[(index + (event.shiftKey ? -1 : 1) + focusable.length) % focusable.length].focus();
      return;
    }
    if (event.code === 'Escape') {
      event.preventDefault();
      if (!panel.hidden) closeSettings(true, true);
      else button.blur();
    }
  }, true);
}

function setVolume() {
  if (!context) return;
  master.gain.cancelScheduledValues(context.currentTime);
  master.gain.setTargetAtTime(muted || document.hidden ? 0 : MASTER_LEVEL, context.currentTime, 0.025);
}

async function unlock(event) {
  // 手勢只解除播放限制；真正開始仍由遊戲時間前進確認，調音量不算開始。
  // pointerdown 的預設焦點轉移還沒發生，不能用上一個喇叭焦點擋掉「開始」點擊。
  if (event && !audioHud.contains(event.target)
    && (event.type !== 'keydown' || !audioHud.contains(document.activeElement))
    && !event.metaKey && !event.ctrlKey && !event.altKey
    && !['Tab', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight'].includes(event.code)) gameplayGesture = true;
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
      effectsBus.gain.value = 0.8 * effectsVolume / 100;
      musicBus.gain.value = (game.paused ? 0.18 : 0.45) * musicVolume / 100;
      lastMusicLevel = musicBus.gain.value;
      lastEffectsLevel = effectsBus.gain.value;
      effectsBus.connect(limiter);
      musicBus.connect(limiter);
      limiter.connect(master);
      master.connect(context.destination);
      noiseBuffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    }
    if (context.state !== 'running') await context.resume();
    setVolume();
    updateStart(0);
  } catch (error) {
    console.error('[音效] 無法啟用聲音，可再點擊聲音按鈕重試：', error);
    button.title = '聲音啟動失敗，點擊重試';
  } finally {
    resuming = false;
  }
}

function stopVoices(musicOnly = false, effectsOnly = false) {
  for (const voice of voices) {
    if (musicOnly && !voice.music || effectsOnly && voice.music) continue;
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

// 乾聲直接混音，不用長殘響累積聲部；日常提示先讓出重要命中與受傷的空間。
function sound({ frequency = 220, end = frequency, duration = 0.2, volume = 0.1,
  type = 'sine', noise = false, filter = 1500, filterEnd = filter, q = noise ? 0.7 : 0.3,
  delay = 0, music = false, attack = 0.004, hold = 0, variation = 0, priority = 1 } = {}) {
  if (!context || context.state !== 'running' || muted || document.hidden) return;
  if ((music ? musicVolume : effectsVolume) === 0) return;
  const limit = music ? MAX_VOICES : priority >= 2 ? MAX_VOICES - 4 : priority >= 1 ? 17 : 14;
  if (voices.size >= limit) return;
  const at = context.currentTime + Math.max(0, delay);
  const length = Math.max(0.025, Math.min(0.95, duration));
  const rise = Math.max(0.001, Math.min(attack, length * 0.4));
  const heldUntil = at + rise + Math.max(0, Math.min(hold, length - rise - 0.008));
  const varied = Math.max(0, Math.min(0.04, variation));
  const pitch = 1 + (Math.random() * 2 - 1) * varied;
  const level = Math.min(0.18, volume * (1 + (Math.random() * 2 - 1) * Math.min(0.06, varied * 2)));
  const source = noise ? context.createBufferSource() : context.createOscillator();
  if (noise) source.buffer = noiseBuffer;
  else {
    source.type = type;
    source.frequency.setValueAtTime(Math.max(20, frequency * pitch), at);
    // 撞擊的音高只在起音短促鬆開；其餘尾韻保持共鳴，不拉成電子滑音。
    if (end !== frequency) source.frequency.exponentialRampToValueAtTime(Math.max(20, end * pitch), at + Math.min(length * 0.4, 0.06));
  }
  const envelope = context.createGain();
  const tone = context.createBiquadFilter();
  tone.type = noise ? 'bandpass' : 'lowpass';
  const cutoff = (value) => Math.max(40, Math.min(context.sampleRate * 0.45, value * pitch));
  tone.frequency.setValueAtTime(cutoff(filter), at);
  if (filterEnd !== filter) tone.frequency.exponentialRampToValueAtTime(cutoff(filterEnd), at + length);
  tone.Q.value = Math.max(0.1, Math.min(8, q));
  envelope.gain.setValueAtTime(0, at);
  envelope.gain.linearRampToValueAtTime(level, at + rise);
  if (heldUntil > at + rise) envelope.gain.setValueAtTime(level, heldUntil);
  envelope.gain.exponentialRampToValueAtTime(0.0001, at + length);
  source.connect(tone);
  tone.connect(envelope);
  envelope.connect(music ? musicBus : effectsBus);
  const voice = { source, envelope, music, priority, cleanup() {
    source.disconnect(); tone.disconnect(); envelope.disconnect(); voices.delete(voice);
  } };
  voices.add(voice);
  source.onended = voice.cleanup;
  if (noise) source.start(at, Math.random() * Math.max(0, 1 - length - 0.02));
  else source.start(at);
  source.stop(at + length + 0.015);
}

function cue(key, play, gap = 0.07) {
  if (!context || context.state !== 'running' || muted || document.hidden) return;
  const now = context.currentTime;
  if (now - (cooldowns.get(key) ?? -Infinity) < gap) return;
  cooldowns.set(key, now);
  play();
}

// 同一材質使用固定泛音關係；每次只改一點點力道與噪聲切片。
function grain(filter = 900, duration = 0.12, volume = 0.04, options = {}) {
  sound({ noise: true, filter, filterEnd: filter * 0.62, duration, volume,
    attack: 0.002, variation: 0.035, ...options });
}

function thud(frequency = 105, volume = 0.07, duration = 0.18, options = {}) {
  sound({ frequency, end: frequency * 0.78, duration, volume, filter: 650,
    attack: 0.003, variation: 0.035, ...options });
}

function metal(frequency = 640, volume = 0.055, duration = 0.28, options = {}) {
  sound({ frequency, volume, duration, filter: 5200, filterEnd: 1800,
    attack: 0.002, variation: 0.018, ...options });
  sound({ frequency: frequency * 2.756, volume: volume * 0.27, duration: duration * 0.62,
    filter: 7500, filterEnd: 2800, attack: 0.001, variation: 0.018, ...options });
}

function notes(pitches, step = 0.11, volume = 0.06, type = 'sine', priority = 1) {
  pitches.forEach((pitch, i) => sound({ frequency: hz(pitch), duration: 0.32,
    delay: i * step, volume, type, filter: 1900, filterEnd: 750, attack: 0.006, hold: 0.009, priority }));
}

// D–A–D 是鍛造學徒的辨識動機：啟程溫暖、成品明亮、治癒輕柔。
function motif(kind) {
  const heal = kind === 'heal';
  const acquired = kind === 'acquired';
  const timing = heal ? [0, 0.17, 0.36] : acquired ? [0, 0.08, 0.2] : [0, 0.12, 0.29];
  const pitches = heal ? [74, 81, 86] : [62, 69, 74];
  const level = heal ? 0.055 : acquired ? 0.065 : 0.06;
  const priority = heal ? 2 : 1;
  pitches.forEach((note, i) => sound({ frequency: hz(note), delay: timing[i],
    volume: level * (i === 2 ? 0.9 : 1), duration: heal ? 0.42 : 0.33,
    filter: acquired ? 3200 : 1600, filterEnd: 900, attack: heal ? 0.022 : 0.004,
    hold: heal ? 0.035 : 0.012, priority }));
  sound({ frequency: hz(pitches[2]) * (acquired ? 2.756 : 2), delay: timing[2],
    volume: level * 0.18, duration: 0.22, filter: 6200, filterEnd: 1800, priority });
  if (heal) grain(2100, 0.3, 0.025, { attack: 0.06, filterEnd: 900, priority });
  else if (acquired) grain(2400, 0.045, 0.04, { priority });
  else thud(hz(50), 0.045, 0.24, { variation: 0, priority });
}

function swing(weapon) {
  const style = weapon.attackStyle;
  cue('swing', () => {
    if (style === 'smash') {
      grain(530, 0.19, 0.075, { attack: 0.025, filterEnd: 180, q: 0.5 });
      thud(96, 0.045, 0.16, { delay: 0.025 });
    } else if (style === 'slash') {
      grain(2700, 0.16, 0.085, { attack: 0.016, filterEnd: 750, q: 0.55 });
      grain(5300, 0.055, 0.025, { delay: 0.025, filterEnd: 3100 });
    } else if (style === 'shoot') {
      if (weapon.hold === 'bow') {
        sound({ frequency: 270, end: 235, duration: 0.13, volume: 0.065, type: 'triangle', filter: 2200, filterEnd: 650, variation: 0.025 });
        grain(2400, 0.065, 0.045, { filterEnd: 900, delay: 0.008 });
      } else if (weapon.hold === 'gun') {
        grain(3200, 0.045, 0.085, { filterEnd: 700, q: 0.5 });
        thud(130, 0.085, 0.11, { delay: 0.004 });
      } else {
        grain(1800, 0.12, 0.065, { attack: 0.012, filterEnd: 650, q: 0.55 });
        grain(3500, 0.04, 0.022, { delay: 0.025, filterEnd: 1600 });
      }
    } else {
      sound({ frequency: hz(74), duration: 0.23, volume: 0.055, hold: 0.018, filter: 1800, filterEnd: 750 });
      grain(1600, 0.19, 0.032, { attack: 0.035, filterEnd: 3200, q: 1.5 });
    }
  });
}

// 特效的瞬態、本體、短尾韻各有分工，不把每次施放都變成一串音階。
const EFFECT_CUES = {
  explode: () => {
    grain(2100, 0.065, 0.1, { filterEnd: 800, priority: 2 });
    thud(72, 0.15, 0.38, { priority: 2 });
    grain(420, 0.55, 0.095, { delay: 0.018, attack: 0.012, filterEnd: 95, q: 0.5, priority: 2 });
  },
  burn: () => {
    grain(3100, 0.07, 0.065, { filterEnd: 1600 });
    grain(1150, 0.42, 0.07, { delay: 0.03, attack: 0.035, hold: 0.025, filterEnd: 340, q: 0.5 });
  },
  pull: () => {
    sound({ frequency: 142, end: 134, duration: 0.58, volume: 0.07, attack: 0.055, hold: 0.04, filter: 500 });
    sound({ frequency: 214, duration: 0.46, volume: 0.027, attack: 0.08, filter: 850 });
    grain(550, 0.48, 0.05, { attack: 0.09, filterEnd: 1700, q: 2.2 });
  },
  'pull-end': () => {
    thud(78, 0.095, 0.22, { priority: 2 });
    grain(1400, 0.13, 0.065, { filterEnd: 260, q: 1.2, priority: 2 });
  },
  trap: () => {
    grain(1800, 0.04, 0.045, { filterEnd: 900 });
    thud(235, 0.045, 0.08, { delay: 0.018 });
  },
  'trap-trigger': () => {
    grain(2700, 0.2, 0.075, { attack: 0.012, filterEnd: 500, priority: 2 });
    thud(115, 0.065, 0.14, { delay: 0.055, priority: 2 });
  },
  heal: () => motif('heal'),
  dud: () => {
    thud(190, 0.035, 0.075, { priority: 0 });
    grain(1050, 0.05, 0.022, { delay: 0.012, priority: 0 });
  },
};
function playEffect(effect) {
  if (Object.hasOwn(EFFECT_CUES, effect)) cue(`effect:${effect}`, EFFECT_CUES[effect], effect === 'burn' || effect === 'pull' ? 0.2 : 0.09);
}

// 介面用短木質觸點；移動是鞋底與布料，重要提示才出現旋律。
const INTERACTION_CUES = {
  start: () => motif('start'),
  equip: () => {
    grain(1500, 0.055, 0.035, { priority: 0 });
    sound({ frequency: 760, duration: 0.11, volume: 0.022, filter: 2800, variation: 0.025, delay: 0.012, priority: 0 });
  },
  upgrade: () => { metal(hz(74), 0.045, 0.3); notes([81], 0, 0.033); },
  'forge-open': () => {
    thud(172, 0.04, 0.1, { priority: 0 });
    metal(480, 0.025, 0.17, { delay: 0.02, priority: 0 });
  },
  'forge-close': () => {
    grain(1100, 0.055, 0.035, { priority: 0 });
    thud(145, 0.03, 0.09, { delay: 0.015, priority: 0 });
  },
  reading: () => {
    grain(2200, 0.17, 0.025, { attack: 0.018, filterEnd: 1100, priority: 0 });
    sound({ frequency: hz(69), duration: 0.19, volume: 0.03, attack: 0.018, filter: 1400, priority: 0 });
  },
  drawing: () => {
    grain(2600, 0.038, 0.04);
    metal(590, 0.035, 0.24, { delay: 0.008 });
  },
  failed: () => {
    thud(135, 0.04, 0.14);
    notes([62, 60], 0.13, 0.035);
  },
  fell: () => {
    grain(850, 0.3, 0.05, { attack: 0.02, filterEnd: 260 });
    notes([57, 50], 0.13, 0.04);
  },
  'gate-hit': () => {
    grain(1500, 0.075, 0.06, { priority: 2 });
    thud(85, 0.075, 0.19, { priority: 2 });
  },
  jump: () => {
    grain(1050, 0.13, 0.04, { attack: 0.009, filterEnd: 2200, priority: 0 });
    thud(132, 0.027, 0.075, { priority: 0 });
  },
  roll: () => {
    grain(700, 0.22, 0.05, { attack: 0.016, hold: 0.018, filterEnd: 330, priority: 0 });
    grain(1500, 0.08, 0.022, { delay: 0.11, filterEnd: 700, priority: 0 });
  },
  land: () => {
    thud(88, 0.06, 0.15, { priority: 0 });
    grain(1400, 0.085, 0.045, { delay: 0.008, filterEnd: 450, priority: 0 });
  },
  'ui-open': () => {
    thud(410, 0.024, 0.045, { variation: 0, priority: 0 });
    sound({ frequency: 1230, duration: 0.07, volume: 0.009, filter: 1900, delay: 0.008, priority: 0 });
  },
  'ui-close': () => thud(320, 0.023, 0.045, { variation: 0, priority: 0 }),
  'ui-confirm': () => notes([74, 81], 0.075, 0.027, 'sine', 0),
};

function interaction(name, gap = 0.1) {
  if (ended || game.player?.alive === false) return;
  if (Object.hasOwn(INTERACTION_CUES, name)) cue(`interaction:${name}`, INTERACTION_CUES[name], gap);
}

function resetMotion() {
  motionSample = null;
  motionReady = false;
  stepDistance = stepElapsed = airTime = 0;
  stepStarted = false;
}

// 中頻鞋底摩擦加上短促踩地聲，讓筆電喇叭也能辨認左右腳的節奏。
function footstep() {
  cue('footstep', () => {
    const right = stepParity++ % 2;
    grain(right ? 1450 : 1250, 0.055, 0.028, { filterEnd: 450, priority: 0 });
    thud(right ? 158 : 145, 0.018, 0.065, { delay: 0.006, priority: 0 });
  }, 0.22);
}

function updateStart(dt) {
  if (startHandled || !gameplayGesture || !(game.time > startingGameTime)) return;
  // 靜音、切走或已離開開始情境就消費掉，不等日後恢復再補播。
  if (muted || effectsVolume === 0 || document.hidden || ended || game.player?.alive === false
    || game.paused || !panel.hidden) { startHandled = true; return; }
  // 首次 resume 有時晚一幀完成；只為這次手勢保留最多四分之一秒。
  if (context?.state !== 'running' && resuming && startWait > 0) {
    startWait = Math.max(0, startWait - dt);
    if (startWait > 0) return;
  }
  startHandled = true;
  interaction('start', 1);
}

function updateInteractions(dt) {
  const player = game.player;
  const now = Number.isFinite(game.time) ? game.time : 0;
  updateStart(dt);
  if (!player?.position) { resetMotion(); return; }
  const { x, y, z } = player.position;
  if (![x, y, z].every(Number.isFinite)) { resetMotion(); return; }
  const sample = { x, y, z, grounded: player.grounded, action: player.currentAction };
  const previous = motionSample;
  motionSample = sample;
  const active = context?.state === 'running' && !game.paused && !document.hidden && !muted
    && effectsVolume > 0 && !ended && player.alive !== false && dt > 0 && dt <= 0.05;
  if (!active || !previous || !motionReady || now < motionSuppressedUntil) {
    motionReady = Boolean(active);
    stepDistance = stepElapsed = airTime = 0;
    stepStarted = false;
    airPeak = y;
    return;
  }
  const distance = Math.hypot(x - previous.x, z - previous.z);
  // 傳送、回紀錄點或大幅定位改變都只更新基準，不製造假腳步或假落地。
  if (distance > Math.max(1, dt * 18) || Math.abs(y - previous.y) > Math.max(1.8, dt * 45)) {
    stepDistance = stepElapsed = airTime = 0;
    stepStarted = false;
    airPeak = y;
    return;
  }
  if (sample.action !== previous.action) {
    if (sample.action === 'jump' && !sample.grounded && now >= itemMotionUntil) interaction('jump', 0.18);
    if (sample.action === 'roll') interaction('roll', 0.2);
  }
  if (!sample.grounded) {
    airTime += dt;
    airPeak = Math.max(airPeak, previous.y, y);
  } else {
    if (previous.grounded === false && airTime >= 0.08 && airPeak - y >= 0.12
      && previous.action !== 'climb' && sample.action !== 'climb') interaction('land', 0.18);
    airTime = 0; airPeak = y;
  }
  if (sample.grounded && previous.grounded && sample.action === 'run' && distance > dt * 0.2) {
    stepDistance += distance;
    stepElapsed += dt;
    // 起步先給一次回饋，之後隨實際移動速度調整步幅；慢推搖桿也有腳步。
    const stride = stepStarted ? Math.max(0.18, Math.min(1.25, distance / dt * 0.36)) : 0.2;
    if (stepDistance >= stride && stepElapsed >= (stepStarted ? 0.26 : 0.10)) {
      footstep();
      stepStarted = true;
      stepDistance = stepElapsed = 0;
    }
  } else {
    stepDistance = stepElapsed = 0;
    stepStarted = false;
  }
}

function checkWeakness(monster) {
  if (monster?.type !== 'boss' || !monster.alive) return;
  const before = bossWeaknesses.get(monster.id);
  bossWeaknesses.set(monster.id, monster.weak);
  if (before && before !== monster.weak) cue('weakness', () => {
    grain(780, 0.24, 0.05, { attack: 0.035, filterEnd: 1900, priority: 2 });
    notes([62, { smash: 69, slash: 71, shoot: 74, magic: 77 }[monster.weak] || 69], 0.11, 0.07, 'sine', 2);
  }, 0.3);
}

export async function init(g) {
  game = g;
  musicDirector = createMusicDirector({ game, sound, stopMusic: () => stopVoices(true) });
  startingGameTime = Number.isFinite(game.time) ? game.time : 0;
  selectedWeapon = weaponKey(game.inventory?.current);
  for (const weapon of game.inventory?.weapons || []) upgradedWeapons.add(weaponKey(weapon));
  if (selectedWeapon != null) upgradedWeapons.add(selectedWeapon);
  currentZone = game.player?.zone?.id;
  try { muted = localStorage.getItem(STORAGE_KEY) === '1'; }
  catch (error) { console.warn('[音效] 無法讀取靜音偏好，使用本次工作階段設定：', error); }
  musicVolume = readVolume('music');
  effectsVolume = readVolume('effects');
  button = document.createElement('button');
  button.type = 'button';
  button.className = 'c-audio-toggle';
  const hud = document.getElementById('hud-audio');
  audioHud = hud;
  hud.appendChild(button);
  initSettings(hud);
  // 開場沿用 toggleButton 取得喇叭入口；面板內再調整靜音和通道音量。
  game.audio = { toggleButton: button, playEffect, playForgeHammer(element) {
    cue('forge-hammer', () => {
      const bright = /雷|電|鋼|鐵|冰/.test(element);
      grain(bright ? 3300 : 2300, 0.04, 0.07, { filterEnd: 1200 });
      metal(bright ? 780 : 560, 0.08, 0.27, { delay: 0.003 });
      thud(118, 0.055, 0.1, { delay: 0.005 });
    }, 0.3);
  } };
  // 窄螢幕的鍛造面板可能頂到右上角，暫時收起聲音鈕以讓出關閉按鈕。
  game.events.on('forge:open', () => {
    if (!forgeOpened) interaction('forge-open');
    forgeOpened = true;
    closeSettings();
    button.hidden = true;
    if (hud.contains(document.activeElement)) document.activeElement.blur();
  });
  game.events.on('forge:close', () => {
    if (forgeOpened) interaction('forge-close');
    forgeOpened = false;
    button.hidden = ended;
  });
  game.events.on('forge:stage', ({ stage }) => {
    if (stage === forgeStage) return;
    forgeStage = stage;
    if (['reading', 'drawing', 'failed'].includes(stage)) interaction(stage, 0.15);
    // 成功沿用 weapon:added；同一次鍛造不再疊第二段完成旋律。
  });
  refreshButton();
  window.addEventListener('pointerdown', unlock, true);
  window.addEventListener('keydown', unlock, true);
  document.addEventListener('visibilitychange', async () => {
    resetMotion();
    musicDirector.reset();
    if (document.hidden) updateStart(0);
    if (!context) return;
    setVolume();
    if (document.hidden) {
      stopVoices();
      try { await context.suspend(); }
      catch (error) { console.warn('[音效] 暫停聲音失敗：', error); }
    } else {
      await unlock();
    }
  });
  game.events.on('player:attack', ({ weapon }) => swing(weapon));
  game.events.on('monster:hit', ({ monster, multiplier, weapon }) => {
    checkWeakness(monster);
    const kind = multiplier > 1 ? 'weak' : multiplier < 1 ? 'resist' : 'normal';
    cue(`hit:${kind}`, () => {
      if (multiplier < 1) {
        grain(2100, 0.045, 0.055, { filterEnd: 700 });
        metal(460, 0.07, 0.15, { filter: 2400, filterEnd: 900 });
      } else {
        const priority = multiplier > 1 ? 2 : 1;
        // 同一揮擊先中一般怪，也不能吞掉弱點；先保留雙音與破裂瞬態的三個聲部。
        if (multiplier > 1) {
          notes([86, 93], 0.055, 0.07, 'sine', 2);
          grain(5100, 0.032, 0.09, { filterEnd: 2800, priority: 2 });
        }
        if (weapon.attackStyle === 'smash') {
          thud(82, 0.14, 0.23, { priority });
          grain(1050, 0.095, 0.09, { filterEnd: 320, priority });
        } else if (weapon.attackStyle === 'slash') {
          grain(3400, 0.1, 0.09, { filterEnd: 1500, q: 0.55, priority });
          thud(185, 0.09, 0.085, { priority });
          sound({ frequency: 1120, duration: 0.095, volume: 0.026, filter: 3200, variation: 0.025, priority });
        } else if (weapon.attackStyle === 'shoot') {
          grain(4200, 0.035, 0.075, { filterEnd: 1800, priority });
          thud(210, 0.09, 0.085, { delay: 0.005, priority });
        } else {
          sound({ frequency: hz(67), duration: 0.25, volume: 0.08, hold: 0.018, filter: 1700, filterEnd: 650, variation: 0.015, priority });
          grain(1300, 0.14, 0.05, { attack: 0.012, filterEnd: 2300, q: 2.5, priority });
        }
        if (multiplier <= 1) {
          if (/火|炎/.test(weapon.element || '')) grain(1900, 0.16, 0.025, { delay: 0.015, filterEnd: 580 });
          else if (/雷|電|鋼|鐵|冰/.test(weapon.element || '')) sound({ frequency: 1780, duration: 0.14, volume: 0.021, filter: 5000, variation: 0.025, delay: 0.01 });
          else if (/水|風|草/.test(weapon.element || '')) grain(1100, 0.16, 0.025, { delay: 0.015, attack: 0.025, filterEnd: 2100 });
        }
      }
    });
  });
  game.events.on('monster:died', ({ monster }) => {
    if (monster.type === 'boss') { ended = true; stopVoices(true); }
    cue('death', () => {
    if (monster.type === 'boss') {
      thud(55, 0.14, 0.5, { priority: 2 });
      grain(460, 0.7, 0.11, { attack: 0.018, filterEnd: 100, priority: 2 });
      metal(225, 0.045, 0.4, { delay: 0.05, priority: 2 });
    } else {
      thud(125, 0.07, 0.2);
      grain(1700, 0.23, 0.055, { filterEnd: 380, delay: 0.02 });
      sound({ frequency: 350, duration: 0.18, volume: 0.024, filter: 1400, delay: 0.025 });
    }
    });
  });
  game.events.on('player:hurt', () => cue('hurt', () => {
    thud(74, 0.13, 0.2, { priority: 2 });
    grain(850, 0.115, 0.09, { filterEnd: 220, priority: 2 });
  }, 0.15));
  game.events.on('player:blocked', () => cue('blocked', () => {
    grain(3700, 0.045, 0.075, { filterEnd: 1700, priority: 2 });
    metal(740, 0.10, 0.3, { priority: 2 });
  }, 0.09));
  game.events.on('player:died', () => {
    ended = true; stopVoices(true);
    closeSettings(); button.hidden = true;
    cue('lost', () => {
      notes([62, 57, 50], 0.19, 0.065, 'sine', 2);
      grain(580, 0.38, 0.032, { attack: 0.06, filterEnd: 180, priority: 2 });
    }, 1);
  });
  game.events.on('weapon:added', () => cue('forge', () => motif('acquired'), 0.3));
  game.events.on('weapon:changed', ({ weapon }) => {
    const next = weaponKey(weapon);
    if (next == null || next === selectedWeapon) return;
    selectedWeapon = next;
    interaction('equip', 0.08);
  });
  game.events.on('weapon:upgraded', ({ weapon }) => {
    const key = weaponKey(weapon);
    if (key == null || upgradedWeapons.has(key)) return;
    upgradedWeapons.add(key);
    // 預載武器不報喜；已丟棄或用壞的武器背景載完，也不打斷現在的操作。
    if (Array.isArray(game.inventory?.weapons)
      && !game.inventory.weapons.some((item) => weaponKey(item) === key)) return;
    interaction('upgrade', 0.15);
  });
  game.events.on('weapon:broken', () => cue('break', () => {
    grain(3900, 0.065, 0.085, { filterEnd: 1900, priority: 2 });
    metal(1250, 0.04, 0.16, { priority: 2 });
    grain(1600, 0.13, 0.045, { delay: 0.07, filterEnd: 400, priority: 2 });
  }));
  game.events.on('gate:opened', () => cue('gate', () => {
    thud(70, 0.1, 0.33);
    grain(1000, 0.43, 0.085, { filterEnd: 180, delay: 0.025 });
    notes([62, 69], 0.15, 0.045);
  }, 0.3));
  game.events.on('gate:hit', () => interaction('gate-hit', 0.12));
  game.events.on('player:fell', () => {
    resetMotion();
    motionSuppressedUntil = (game.time || 0) + 0.2;
    interaction('fell', 0.3);
  });
  game.events.on('zone:entered', ({ zone }) => {
    if (zone.id === currentZone) return;
    currentZone = zone.id;
    cue('zone', () => notes(zone.id === 'tier4' ? [38, 45, 50] : [62, 69, 78], 0.18, 0.055), 0.5);
  });
  game.events.on('item:used', ({ weapon }) => {
    itemMotionUntil = (game.time || 0) + 0.18;
    cue('item', () => {
      if (weapon.use === 'glide') grain(1600, 0.4, 0.055, { attack: 0.07, hold: 0.03, filterEnd: 650, q: 0.5 });
      else {
        thud(165, 0.05, 0.15);
        grain(1100, 0.18, 0.045, { attack: 0.015, filterEnd: 2300 });
      }
    }, 0.15);
  });
  game.events.on('game:won', () => {
    ended = true; stopVoices(true);
    closeSettings(); button.hidden = true;
    cue('won', () => {
      notes([62, 69, 74, 78, 81], 0.14, 0.075, 'sine', 2);
      sound({ frequency: hz(50), duration: 0.55, volume: 0.045, filter: 900, attack: 0.02, priority: 2 });
    }, 2);
  });
}

export function update(dt) {
  if (!game) return;
  updateInteractions(dt);
  // 打擊停頓不影響面板；只有鍛造與結算明確收起聲音設定。
  if (ended) { closeSettings(); button.hidden = true; }
  // 不增加跨模組事件；也涵蓋主控台直接調血量的測試情境。
  for (const monster of game.monsters) checkWeakness(monster);
  if (!context || context.state !== 'running' || muted || document.hidden || ended) {
    musicDirector.reset();
    return;
  }
  mixVolumes();
  if (musicVolume === 0) { musicDirector.reset(); return; }
  musicDirector.update(context.currentTime);
}
