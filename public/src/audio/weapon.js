// 武器使用各自的實體材質錄音；載入未完成時即時備援，不把過期揮擊排到稍後。
const WEAPONS = {
  swing: { url: '/src/audio/assets/blade-swing.mp3', label: '刀刃揮擊' },
  hit: { url: '/src/audio/assets/blade-hit.mp3', label: '刀刃命中' },
  block: { url: '/src/audio/assets/blade-block.mp3', label: '刀刃格擋' },
  hammer: { url: '/src/audio/assets/hammer-impact.mp3', label: '重錘命中', gain: 0.36, filter: 5200, filterEnd: 2400 },
  bow: { url: '/src/audio/assets/bow-impact.mp3', label: '箭鏃命中', gain: 0.4, filter: 6200, filterEnd: 2800 },
  gun: { url: '/src/audio/assets/gun-impact.mp3', label: '彈著', gain: 0.36, filter: 8200, filterEnd: 3200 },
  throw: { url: '/src/audio/assets/throw-impact.mp3', label: '投刃命中', gain: 0.34, filter: 7800, filterEnd: 3600 },
  magic: { url: '/src/audio/assets/magic-impact.mp3', label: '魔法命中', gain: 0.27, filter: 4800, filterEnd: 1800 },
};

export function weaponProfile(weapon) {
  if (weapon?.use === 'glide' || weapon?.use === 'bounce') return 'utility';
  if (weapon?.mode === 'palm' && ['explode', 'burn', 'pull', 'dud', 'trap', 'heal', 'guard'].includes(weapon.effect)) return 'utility';
  if (weapon?.id === 'fist' || weapon?.kind === '拳頭') return 'fist';
  if (['whip', 'chain', 'flail'].includes(weapon?.soft)) return weapon.soft;
  const style = weapon?.attackStyle;
  if ((style === 'slash' || style === 'smash') && /(?:木|竹).*(?:棒|棍|劍|刀|槌|鎚)|棒球棍|棍棒/.test(weapon.kind || '')) return 'wood';
  if (style === 'slash') return 'blade';
  if (style === 'smash') return 'hammer';
  if (style === 'shoot') return weapon.hold === 'bow' ? 'bow' : weapon.hold === 'gun' ? 'gun' : 'throw';
  return 'magic';
}

// 同把武器保持材質個性；短刃、厚刃與輕刃也有不同濾波及起落，不只移調。
export function weaponMaterial(weapon) {
  let hash = 0;
  for (const char of String(weapon?.id ?? '')) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash % 3;
}

export function createWeaponPlayer({ isAudible, playBuffer, fallback }) {
  const assets = Object.fromEntries(Object.entries(WEAPONS).map(([key, asset]) => [key, { ...asset }]));

  function preload() {
    return Promise.all(Object.values(assets).map((asset) => {
      if (!asset.fetching) asset.fetching = Promise.resolve().then(async () => {
        const response = await fetch(asset.url);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return await response.arrayBuffer();
      }).catch((error) => {
        console.warn(`[音效] ${asset.label}載入失敗，改用材質合成音：`, error);
        return null;
      });
      return asset.fetching;
    }));
  }

  function prepare(context) {
    if (!context) return;
    void preload();
    return Promise.all(Object.values(assets).map((asset) => {
      if (!asset.decoding) asset.decoding = asset.fetching.then(async (bytes) => {
        if (!bytes) return;
        try {
          const buffer = await context.decodeAudioData(bytes);
          if (!buffer || !Number.isFinite(buffer.duration) || buffer.duration <= 0) throw new Error('音檔沒有有效長度');
          asset.buffer = buffer;
        } catch (error) {
          console.warn(`[音效] ${asset.label}解碼失敗，改用材質合成音：`, error);
        }
      });
      return asset.decoding;
    }));
  }

  function play(kind, weapon, priority = 1, options = {}) {
    if (!Object.hasOwn(assets, kind) || !isAudible(options)) return false;
    const asset = assets[kind];
    const backup = options.fallback || fallback;
    if (!asset.buffer) { backup(kind, weapon, priority); return false; }
    const material = weaponMaterial(weapon);
    try {
      return Boolean(playBuffer(asset.buffer, {
        priority,
        delay: options.delay || 0,
        category: options.category,
        gain: (asset.gain ?? (kind === 'swing' ? 0.25 : kind === 'block' ? 0.28 : 0.32))
          * (Number.isFinite(options.gainScale) ? Math.max(0, Math.min(1, options.gainScale)) : 1),
        playbackRate: 0.98 + material * 0.01 + (Math.random() - 0.5) * 0.02,
        highpass: ['swing', 'hit', 'block'].includes(kind) ? 450 : kind === 'throw' ? 850 : undefined,
        filter: asset.filter ? asset.filter * [1, 0.8, 1.15][material] : [6800, 4100, 9000][material],
        filterEnd: asset.filterEnd ? asset.filterEnd * [1, 0.8, 1.15][material] : [3900, 2400, 5800][material],
        attack: kind === 'swing' ? [0.007, 0.013, 0.004][material] : 0.002,
        release: kind === 'block' ? 0.065 : [0.045, 0.07, 0.025][material],
      }));
    } catch (error) {
      console.warn(`[音效] ${asset.label}無法播放，改用材質合成音：`, error);
      backup(kind, weapon, priority);
      return false;
    }
  }

  return { preload, prepare, play };
}
