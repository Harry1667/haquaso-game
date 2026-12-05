// 所有聲音都在使用者操作後即時合成；不讀取音檔、不呼叫外部服務。
const STORAGE_KEY = 'handy-arsenal-muted';
const VOLUME_KEYS = { music: 'handy-arsenal-music-volume', effects: 'handy-arsenal-effects-volume' };
const MAX_VOICES = 24;
const MASTER_LEVEL = 0.24;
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
let track = 'field';
let nextBeat = 0;
let beat = 0;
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
let airTime = 0;
let airPeak = 0;
const voices = new Set();
const cooldowns = new Map();
const bossWeaknesses = new Map();
const upgradedWeapons = new Set();
const weaponKey = (weapon) => weapon?.id ?? weapon;

// 自寫的兩段十六拍旋律，0 表示休止；以留白維持低干擾。
const MUSIC = {
  field: { step: 0.42, melody: [64, 0, 71, 67, 0, 62, 69, 0, 66, 0, 74, 71, 67, 0, 62, 0], bass: [40, 43, 38, 45] },
  boss: { step: 0.29, melody: [52, 0, 59, 58, 0, 55, 62, 0, 57, 52, 0, 60, 58, 0, 54, 0], bass: [28, 31, 30, 26] },
};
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
  const level = (game.paused ? 0.12 : 0.28) * musicVolume / 100;
  // 只有音量或暫停狀態改變才排淡變，不在每幀堆疊自動化事件。
  if (level !== lastMusicLevel) {
    musicBus.gain.cancelScheduledValues(context.currentTime);
    musicBus.gain.setTargetAtTime(level, context.currentTime, 0.2);
    lastMusicLevel = level;
  }
  const effectsLevel = 0.8 * effectsVolume / 100;
  if (effectsLevel !== lastEffectsLevel) {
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
      musicBus.gain.value = (game.paused ? 0.12 : 0.28) * musicVolume / 100;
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
    nextBeat = Math.max(nextBeat, context.currentTime + 0.04);
    setVolume();
    updateStart(0);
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
  if ((music ? musicVolume : effectsVolume) === 0) return;
  if (voices.size >= (music || musicVolume === 0 ? MAX_VOICES : MAX_VOICES - 4)) return;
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

// 特效在發生的那一刻呼叫；各自冷卻，不因同一顆炸彈打中多隻怪而疊音。
const EFFECT_CUES = {
    explode: () => {
      sound({ noise: true, filter: 380, duration: 0.55, volume: 0.14 });
      sound({ frequency: 120, end: 28, duration: 0.45, type: 'triangle', volume: 0.14 });
      sound({ noise: true, filter: 2200, duration: 0.09, volume: 0.055 });
    },
    burn: () => {
      sound({ noise: true, filter: 1700, duration: 0.6, volume: 0.085, attack: 0.04 });
      sound({ frequency: 210, end: 65, duration: 0.26, type: 'triangle', volume: 0.07 });
    },
    pull: () => {
      sound({ frequency: 90, end: 330, duration: 0.65, type: 'sine', volume: 0.09, attack: 0.06 });
      sound({ noise: true, filter: 720, duration: 0.6, volume: 0.065, attack: 0.12 });
    },
    'pull-end': () => {
      sound({ frequency: 390, end: 42, duration: 0.28, type: 'triangle', volume: 0.11 });
      sound({ noise: true, filter: 420, duration: 0.17, volume: 0.075 });
    },
    trap: () => {
      sound({ frequency: 540, end: 240, duration: 0.09, type: 'triangle', volume: 0.075 });
      sound({ noise: true, filter: 1800, duration: 0.055, volume: 0.05 });
    },
    'trap-trigger': () => {
      sound({ frequency: 720, end: 170, duration: 0.28, type: 'triangle', volume: 0.11 });
      sound({ noise: true, filter: 2600, duration: 0.18, volume: 0.075 });
    },
    heal: () => notes([72, 76, 79, 84], 0.08, 0.075),
    dud: () => sound({ frequency: 230, end: 82, duration: 0.13, type: 'triangle', volume: 0.075 }),
};
function playEffect(effect) {
  if (Object.hasOwn(EFFECT_CUES, effect)) cue(`effect:${effect}`, EFFECT_CUES[effect], effect === 'burn' || effect === 'pull' ? 0.2 : 0.09);
}

// 介面與移動提示比戰鬥音輕，避免遮住命中、受傷和弱點提示。
const INTERACTION_CUES = {
  start: () => notes([60, 67, 72], 0.075, 0.06),
  equip: () => sound({ frequency: 600, end: 900, duration: 0.075, volume: 0.045, type: 'triangle' }),
  upgrade: () => notes([76, 83], 0.07, 0.055),
  'forge-open': () => notes([55, 60], 0.06, 0.04, 'triangle'),
  'forge-close': () => sound({ frequency: 400, end: 260, duration: 0.09, volume: 0.04 }),
  reading: () => notes([67, 71], 0.065, 0.04),
  drawing: () => {
    sound({ frequency: 880, end: 440, duration: 0.14, volume: 0.055, type: 'triangle' });
    sound({ noise: true, filter: 2200, duration: 0.055, volume: 0.035 });
  },
  failed: () => notes([64, 58], 0.12, 0.055, 'triangle'),
  fell: () => notes([60, 48], 0.12, 0.065, 'triangle'),
  'gate-hit': () => {
    sound({ frequency: 105, end: 55, duration: 0.12, volume: 0.06, type: 'triangle' });
    sound({ noise: true, filter: 550, duration: 0.1, volume: 0.055 });
  },
  jump: () => sound({ frequency: 220, end: 520, duration: 0.16, volume: 0.065, type: 'triangle' }),
  roll: () => {
    sound({ noise: true, filter: 700, duration: 0.2, volume: 0.055 });
    sound({ frequency: 140, end: 75, duration: 0.16, volume: 0.04 });
  },
  land: () => {
    sound({ frequency: 90, end: 48, duration: 0.12, volume: 0.06 });
    sound({ noise: true, filter: 500, duration: 0.09, volume: 0.04 });
  },
  'ui-open': () => sound({ frequency: 620, end: 830, duration: 0.07, volume: 0.035 }),
  'ui-close': () => sound({ frequency: 620, end: 460, duration: 0.065, volume: 0.03 }),
  'ui-confirm': () => notes([76, 79], 0.065, 0.045),
};

function interaction(name, gap = 0.1) {
  if (ended || game.player?.alive === false) return;
  if (Object.hasOwn(INTERACTION_CUES, name)) cue(`interaction:${name}`, INTERACTION_CUES[name], gap);
}

function resetMotion() {
  motionSample = null;
  motionReady = false;
  stepDistance = stepElapsed = airTime = 0;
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
    airPeak = y;
    return;
  }
  const distance = Math.hypot(x - previous.x, z - previous.z);
  // 傳送、回紀錄點或大幅定位改變都只更新基準，不製造假腳步或假落地。
  if (distance > Math.max(1, dt * 18) || Math.abs(y - previous.y) > Math.max(1.8, dt * 45)) {
    stepDistance = stepElapsed = airTime = 0;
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
    if (stepDistance >= 1.25 && stepElapsed >= 0.28) {
      cue('footstep', () => sound({ noise: true, filter: stepParity++ % 2 ? 700 : 500, duration: 0.055, volume: 0.022 }), 0.28);
      stepDistance = stepElapsed = 0;
    }
  } else stepDistance = stepElapsed = 0;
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
  startingGameTime = Number.isFinite(game.time) ? game.time : 0;
  selectedWeapon = weaponKey(game.inventory?.current);
  for (const weapon of game.inventory?.weapons || []) upgradedWeapons.add(weaponKey(weapon));
  if (selectedWeapon != null) upgradedWeapons.add(selectedWeapon);
  currentZone = game.player?.zone?.id;
  track = currentZone === 'tier4' ? 'boss' : 'field';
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
      sound({ frequency: bright ? 1250 : 860, end: 320, duration: 0.16, type: 'triangle', volume: 0.085 });
      sound({ noise: true, filter: bright ? 3400 : 1900, duration: 0.06, volume: 0.07 });
      sound({ frequency: 125, end: 60, duration: 0.12, volume: 0.07 });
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
    if (document.hidden) updateStart(0);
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
  game.events.on('player:blocked', () => cue('blocked', () => {
    sound({ frequency: 1480, end: 720, duration: 0.19, type: 'triangle', volume: 0.10 });
    sound({ frequency: 970, end: 530, duration: 0.15, volume: 0.065 });
    sound({ noise: true, filter: 3600, duration: 0.065, volume: 0.075 });
  }, 0.09));
  game.events.on('player:died', () => {
    ended = true; stopVoices(true);
    closeSettings(); button.hidden = true;
    cue('lost', () => notes([59, 54, 47, 40], 0.22, 0.1, 'triangle'), 1);
  });
  game.events.on('weapon:added', () => cue('forge', () => notes([64, 71, 78, 83], 0.13, 0.11), 0.3));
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
    sound({ noise: true, filter: 3200, duration: 0.25, volume: 0.12 });
    notes([82, 69, 55], 0.055, 0.07, 'triangle');
  }));
  game.events.on('gate:opened', () => cue('gate', () => {
    sound({ noise: true, filter: 340, duration: 0.7, volume: 0.13 });
    notes([52, 59, 66], 0.16, 0.09);
  }, 0.3));
  game.events.on('gate:hit', () => interaction('gate-hit', 0.12));
  game.events.on('player:fell', () => {
    resetMotion();
    motionSuppressedUntil = (game.time || 0) + 0.2;
    interaction('fell', 0.3);
  });
  game.events.on('zone:entered', ({ zone }) => {
    const next = zone.id === 'tier4' ? 'boss' : 'field';
    if (next !== track) { track = next; beat = 0; stopVoices(true); nextBeat = 0; }
    if (zone.id === currentZone) return;
    currentZone = zone.id;
    cue('zone', () => notes(zone.id === 'tier4' ? [40, 41, 52] : [66, 71, 78], 0.18, 0.075), 0.5);
  });
  game.events.on('item:used', ({ weapon }) => {
    itemMotionUntil = (game.time || 0) + 0.18;
    cue('item', () => {
      if (weapon.use === 'glide') sound({ noise: true, filter: 1400, duration: 0.5, volume: 0.065, attack: 0.1 });
      else sound({ frequency: 150, end: 680, duration: 0.3, volume: 0.1, type: 'triangle' });
    }, 0.15);
  });
  game.events.on('game:won', () => {
    ended = true; stopVoices(true);
    closeSettings(); button.hidden = true;
    cue('won', () => notes([62, 69, 66, 74, 81, 78], 0.17, 0.12), 2);
  });
}

export function update(dt) {
  if (!game) return;
  updateInteractions(dt);
  // 打擊停頓不影響面板；只有鍛造與結算明確收起聲音設定。
  if (ended) { closeSettings(); button.hidden = true; }
  // 不增加跨模組事件；也涵蓋主控台直接調血量的測試情境。
  for (const monster of game.monsters) checkWeakness(monster);
  if (!context || context.state !== 'running' || muted || document.hidden || ended) return;
  const now = context.currentTime;
  mixVolumes();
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
