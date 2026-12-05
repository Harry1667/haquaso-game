// 道具只跟隨真正使用事件與公開動作狀態，不攔截按鍵、不猜測燃料或修改世界。
export function createUtilityAudio({ game, sound, isAudible, now, stop, stopLaunch = () => {}, playSpring, duck = () => {} }) {
  const last = new Map();
  let previous = null, ready = false, rocket = false, rocketNext = 0, thrustStep = 0;
  let rungDistance = 0, rungStep = 0, ladderWeapon = null;
  let glideWeapon = null, gliding = false, windNext = 0;
  const voice = (options) => sound({ category: 'utility', priority: 1, ...options });
  const noise = (filter, duration, volume, options = {}) => voice({ noise: true, filter,
    filterEnd: filter * 0.6, duration, volume, attack: 0.004, variation: 0.025, ...options });
  function cue(key, play, gap = 0.18) {
    const time = now();
    if (time - (last.get(key) ?? -Infinity) < gap) return false;
    last.set(key, time);
    if (!isAudible()) return false;
    play(); return true;
  }
  const launchVoice = (options) => sound({ category: 'launch', priority: 2, ...options });
  function springFallback(kind) {
    const pad = kind === 'pad';
    launchVoice({ frequency: pad ? 105 : 145, duration: 0.39, volume: 0.085, type: 'triangle',
      filter: 2400, filterEnd: 850, attack: 0.003,
      pitchBend: [[0.035, pad ? 360 : 450], [0.105, 205], [0.19, 310], [0.3, 245]] });
    launchVoice({ frequency: pad ? 710 : 880, duration: 0.22, volume: 0.026,
      filter: 3400, filterEnd: 1400, delay: 0.025 });
    noise(780, 0.055, 0.04, { filterEnd: 1900 });
  }
  function launch(kind) {
    if (!['jump', 'spring', 'pad'].includes(kind)) return;
    cue('launch', () => {
      duck('launch');
      if (kind !== 'jump') {
        if (playSpring) playSpring(kind);
        else springFallback(kind);
        return;
      }
      // 普通起跳是短促向上推力；彈簧另有預壓縮和回彈尾韻。
      launchVoice({ frequency: 190, duration: 0.18, volume: 0.155, type: 'triangle',
        filter: 2600, attack: 0.004, hold: 0.022, pitchBend: [[0.095, 620], [0.16, 710]] });
      launchVoice({ frequency: 1425, end: 1900, duration: 0.065, volume: 0.034,
        filter: 3200, attack: 0.002, hold: 0.008, delay: 0.012 });
    }, 0.12);
  }
  function ignition() {
    const ignited = cue('rocket', () => {
      noise(1800, 0.09, 0.07, { filterEnd: 600 });
      voice({ frequency: 125, end: 95, duration: 0.25, volume: 0.07,
        type: 'triangle', filter: 900, hold: 0.035, delay: 0.018 });
      noise(520, 0.3, 0.065, { attack: 0.035, filterEnd: 1500, delay: 0.035, q: 0.5 });
    }, 0.14);
    // 同格重送只去重，不得取消已點燃的推進狀態。
    if (ignited) { rocket = true; rocketNext = now() + 0.26; }
    else if (!isAudible()) rocket = false;
  }
  function used(weapon) {
    if (weapon?.use === 'glide') {
      glideWeapon = weapon;
      cue('glide', () => {
      noise(1100, 0.095, 0.06, { filterEnd: 2400 });
      noise(2300, 0.36, 0.05, { attack: 0.045, hold: 0.025, filterEnd: 750, delay: 0.035, q: 0.45 });
      voice({ frequency: 480, duration: 0.075, volume: 0.02, type: 'triangle', filter: 1700, delay: 0.015 });
      }, 0.25);
    }
    else if (weapon?.use === 'bounce') {
      if (weapon.mode === 'back') ignition();
      else if (weapon.mode === 'climb') {
        ladderWeapon = weapon;
        cue('ladder-place', () => {
        voice({ frequency: 235, end: 210, duration: 0.12, volume: 0.06, type: 'triangle', filter: 1600 });
        noise(1600, 0.075, 0.045, { delay: 0.055, filterEnd: 600 });
        });
      }
      else launch(weapon.mode === 'place' ? 'pad' : 'spring');
    }
  }
  function reset(keepLaunch = false) {
    stop(); rocket = gliding = false; ready = false; previous = null; rungDistance = 0;
    if (!keepLaunch) stopLaunch();
  }
  function placed(weapon) {
    // 梯子成功架設已有item:used提示；彈跳墊放下和踩上彈起是不同動作。
    if (weapon?.use !== 'bounce' || weapon.mode !== 'place') return;
    cue('pad-place', () => {
      voice({ frequency: 170, end: 120, duration: 0.15, volume: 0.07, type: 'triangle', filter: 1200 });
      noise(1500, 0.09, 0.05, { delay: 0.018, filterEnd: 500 });
      voice({ frequency: 580, duration: 0.18, volume: 0.035, filter: 2400, delay: 0.04 });
    }, 0.12);
  }
  function closeGlider() {
    stop();
    cue('glide-close', () => {
      noise(1450, 0.11, 0.045, { filterEnd: 420 });
      voice({ frequency: 360, duration: 0.065, volume: 0.025, type: 'triangle', filter: 1400, delay: 0.018 });
    }, 0.2);
  }
  function cutEngine() {
    stop();
    cue('rocket-off', () => {
      noise(950, 0.14, 0.06, { filterEnd: 280 });
      voice({ frequency: 95, end: 70, duration: 0.1, volume: 0.035, type: 'triangle', filter: 650 });
    }, 0.2);
  }
  function thrust() {
    duck();
    noise(1850, 0.3, 0.105, { attack: 0.022, hold: 0.12, filterEnd: 1100, q: 0.55 });
    if (thrustStep++ % 2 === 0) voice({ frequency: 108, end: 96, duration: 0.32,
      volume: 0.045, type: 'sawtooth', filter: 780, filterEnd: 500, attack: 0.03, hold: 0.09 });
  }
  function rung() {
    const equipment = game.inventory?.current;
    const material = equipment?.mode === 'climb' ? equipment : ladderWeapon;
    const metal = /鋼|鐵|金屬|鋁/.test(`${material?.kind || ''}${material?.element || ''}`);
    const pitch = rungStep++ % 2 ? 0.94 : 1.04;
    cue('ladder-rung', () => {
      duck();
      voice({ frequency: (metal ? 740 : 260) * pitch, end: (metal ? 710 : 225) * pitch,
        duration: metal ? 0.18 : 0.15, volume: metal ? 0.075 : 0.11,
        type: metal ? 'sine' : 'triangle', filter: metal ? 4100 : 2100, hold: 0.018, delay: 0.018 });
      noise(metal ? 3300 : 1800, 0.065, 0.055, { filterEnd: metal ? 1100 : 650 });
      voice({ frequency: metal ? 180 : 135, end: metal ? 95 : 66, duration: 0.055,
        volume: 0.05, filter: 550, attack: 0.002, delay: 0.018 });
    }, 0.11);
  }
  function update(dt) {
    const player = game.player;
    const sample = player?.position && { action: player.currentAction,
      x: player.position.x, y: player.position.y, z: player.position.z };
    const before = previous; previous = sample;
    if (!sample || ![sample.x, sample.y, sample.z, dt].every(Number.isFinite) || !isAudible() || dt <= 0) {
      if (rocket || gliding) stop(); stopLaunch(); rocket = gliding = false; ready = false; rungDistance = 0; return;
    }
    const equipment = game.inventory?.current;
    const flying = sample.action === 'fly' && player.grounded === false
      && equipment?.use === 'bounce' && equipment.mode === 'back'
      && (!game.input?.held || game.input.held('Space'));
    const sameGlider = glideWeapon && (equipment === glideWeapon
      || equipment?.id != null && equipment.id === glideWeapon.id);
    const glideActive = equipment?.use === 'glide' && player.grounded === false
      && (!game.input?.held || game.input.held('Space'))
      && (sample.action === 'glide' || equipment.mode === 'back' && sameGlider && sample.action === 'fall');
    if (!glideActive && gliding) { closeGlider(); gliding = false; }
    if (glideActive && !gliding) { gliding = true; windNext = now() + 0.08; }
    if (gliding && now() >= windNext) {
      windNext = now() + 0.28; duck();
      noise(1900, 0.36, 0.075, { attack: 0.04, hold: 0.14, filterEnd: 1050, q: 0.4 });
    }
    // 飛行是持續狀態；短暫暫停、音訊剛解鎖或首次取樣不能讓引擎永遠失聲。
    // 恢復時只接回當下推力，沒有補播先前的一次點火。
    if (flying && !rocket) {
      if (ready && before && before.action !== 'fly' && now() - (last.get('rocket') ?? -Infinity) >= 0.14) ignition();
      else { rocket = true; rocketNext = now(); thrustStep = 0; }
    }
    if (!flying && rocket) { cutEngine(); rocket = false; }
    if (flying && now() >= rocketNext) { rocketNext = now() + 0.19; thrust(); }
    if (!ready || !before) { ready = true; return; }
    const moved = Math.hypot(sample.x - before.x, sample.y - before.y, sample.z - before.z);
    if (moved > 1.8) { reset(); previous = sample; return; }
    if (sample.action !== before.action) {
      if (sample.action !== 'climb') rungDistance = 0;
    }
    if (sample.action === 'climb' && moved > 0.00001) {
      rungDistance += moved;
      if (rungDistance >= (rungStep ? 0.34 : 0.17)) {
        rungDistance %= 0.34;
        rung();
      }
    }
  }
  return { used, placed, launch, springFallback, update, reset };
}
