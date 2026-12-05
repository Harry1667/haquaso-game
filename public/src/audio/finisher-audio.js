import { weaponProfile } from './weapon.js';

// 音訊用演出傳來的時長排程，主遊戲暫停時仍對齊分鏡的終擊與收尾。
export function createFinisherAudio({ sound, weaponPlayer, isAudible, stop }) {
  let playing = false;
  let category = 'finisher';
  const voice = (options) => sound({ category, priority: 2, ...options });
  const noise = (filter, duration, volume, delay, options = {}) => voice({ noise: true,
    filter, filterEnd: filter * 0.55, duration, volume, delay, attack: 0.003, ...options });
  function end() { if (playing) stop(category); playing = false; }
  function start({ weapon, duration, boss = false }) {
    if (playing) return;
    playing = true;
    category = boss ? 'boss-finisher' : 'finisher';
    if (!isAudible(boss)) return;
    const span = Number.isFinite(duration) && duration > 0 ? duration : 2.65;
    const profile = weaponProfile(weapon);
    const kind = profile === 'blade' ? 'hit' : profile === 'flail' ? 'hammer' : profile;
    const bossScale = span / 7.3;
    const impact = boss ? ({ hit: 4.25, hammer: 4.3, bow: 4.3, gun: 4.62, throw: 4.4, magic: 4.45 }[kind] || 4.4) * bossScale : span * 0.389;
    const tail = boss ? 6.2 * bossScale : span * 0.694;
    const material = {
      hit: [2250, 4700], hammer: [85, 1000], bow: [430, 3200], gun: [135, 5100],
      throw: [2700, 6200], magic: [245, 1500], wood: [225, 1300], fist: [150, 750],
      whip: [1600, 5600], chain: [630, 2700], utility: [290, 1100],
    }[kind] || [245, 1600];
    // 先預留終擊本體，密集聲部時起勢與裝飾不能排擠主畫面接觸音。
    const fallback = () => voice({ frequency: material[0], end: material[0] * 0.8,
      duration: 0.19, volume: 0.12, type: kind === 'magic' ? 'sine' : 'triangle', filter: material[1], delay: impact });
    if (['hit', 'hammer', 'bow', 'gun', 'throw', 'magic'].includes(kind)) {
      weaponPlayer.play(kind, weapon, 2, { delay: impact, category, gainScale: boss ? 0.75 : 1, fallback });
    } else fallback();
    if (boss) {
      const at = (time) => time * bossScale;
      // 每類固定三個進攻層＋主擊＋岩甲裂解＋尾韻，最多六聲部；勝利素材保持獨立。
      if (kind === 'hit') {
        for (const [i, time] of [2.53, 2.9, 3.27].entries()) noise(4500 + i * 500, 0.13, 0.045 + i * 0.005, at(time), { filterEnd: 1800 });
      } else if (kind === 'throw') {
        for (const [i, time] of [2.45, 2.93, 3.52].entries()) noise(5100 - i * 600, 0.12, 0.045, at(time), { filterEnd: 2700 });
      } else if (kind === 'magic') {
        voice({ frequency: 174, end: 220, type: 'sine', duration: 0.85, volume: 0.045, filter: 1300, attack: 0.08, hold: 0.25, delay: at(1.15) });
        voice({ frequency: 260, end: 330, duration: 0.75, volume: 0.035, filter: 1900, attack: 0.06, hold: 0.2, delay: at(2.45) });
        noise(1100, 0.42, 0.055, at(3.4), { attack: 0.06, filterEnd: 4200 });
      } else if (kind === 'bow') {
        voice({ frequency: 270, end: 310, type: 'triangle', duration: 0.75, volume: 0.045, filter: 2100, attack: 0.03, hold: 0.3, delay: at(1.2) });
        noise(4100, 0.075, 0.065, at(2.45));
        noise(5200, 0.16, 0.04, at(3.7), { filterEnd: 2300 });
      } else {
        voice({ frequency: kind === 'hammer' ? 105 : 180, end: kind === 'hammer' ? 95 : 155,
          duration: 0.3, volume: 0.045, type: 'triangle', filter: 950, delay: at(1.05) });
        noise(kind === 'hammer' ? 520 : 2400, 0.24, 0.045, at(2.45), { attack: 0.025 });
        noise(kind === 'hammer' ? 850 : 4800, kind === 'hammer' ? 0.36 : 0.06, 0.06, at(kind === 'hammer' ? 3.65 : 3.8));
      }
      noise(850, 0.3, 0.065, at(5.05), { filterEnd: 280 });
      noise(kind === 'magic' ? 1600 : 1100, 0.4, 0.03, tail, { attack: 0.045, filterEnd: 380 });
      return;
    }
    noise(material[1], 0.075, 0.085, impact + 0.02);
    voice({ frequency: material[0] * (kind === 'hammer' ? 2.76 : 1.5), duration: 0.13,
      volume: 0.035, type: 'triangle', filter: material[1], delay: impact + 0.04 });
    // 起勢：錘有慣性，弓有弦張力，刀與投刃有破空，魔法為低共鳴。
    if (kind === 'hammer' || kind === 'magic' || kind === 'bow') {
      voice({ frequency: kind === 'hammer' ? 110 : kind === 'magic' ? 196 : 270,
        duration: 0.21, volume: 0.05, type: 'triangle', filter: 1400, attack: 0.025, hold: 0.025 });
      noise(kind === 'hammer' ? 650 : 2200, 0.16, 0.045, 0.08, { attack: 0.018 });
    } else {
      noise(kind === 'gun' ? 1800 : 4300, 0.11, 0.05, 0, { attack: 0.012 });
      noise(kind === 'gun' ? 2800 : 3500, 0.055, 0.035, kind === 'throw' ? 1 / 28 : 0.08);
    }
    if (kind === 'magic' || kind === 'bow') voice({ frequency: kind === 'magic' ? 294 : 480,
      duration: 0.24, volume: 0.03, filter: 1700, attack: 0.02, delay: tail });
    else noise(kind === 'hammer' ? 580 : 1500, 0.23, 0.035, tail, { attack: 0.02, filterEnd: 440 });
  }
  return { start, end, get playing() { return playing; } };
}
