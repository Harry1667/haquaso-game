// 怪物自身的材質反應和武器接觸聲分層；不共用玩家的人聲素材。
const REACTIONS = {
  skeleton: { gap: 0.14, gain: 0.25 },
  flyer: { gap: 0.12, gain: 0.25 },
  ghost: { gap: 0.2, gain: 0.22 },
  blob: { gap: 0.14, gain: 0.22 },
  boss: { gap: 0.3, gain: 0.14 },
};

export function createMonsterPlayer({ isAudible, getTime, playBuffer, fallback }) {
  const assets = Object.fromEntries(Object.entries(REACTIONS).map(([type, settings]) =>
    [type, { ...settings, url: `/src/audio/assets/monster-${type}.mp3`, last: -Infinity }]));

  function preload() {
    return Promise.all(Object.entries(assets).map(([type, asset]) => {
      if (!asset.fetching) asset.fetching = Promise.resolve().then(async () => {
        const response = await fetch(asset.url);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return await response.arrayBuffer();
      }).catch((error) => {
        console.warn(`[音效] ${type} 怪物反應載入失敗，改用材質合成音：`, error);
        return null;
      });
      return asset.fetching;
    }));
  }

  function prepare(context) {
    if (!context) return;
    void preload();
    return Promise.all(Object.entries(assets).map(([type, asset]) => {
      if (!asset.decoding) asset.decoding = asset.fetching.then(async (bytes) => {
        if (!bytes) return;
        try {
          const buffer = await context.decodeAudioData(bytes);
          if (!buffer || !Number.isFinite(buffer.duration) || buffer.duration <= 0) throw new Error('音檔沒有有效長度');
          asset.buffer = buffer;
        } catch (error) {
          console.warn(`[音效] ${type} 怪物反應解碼失敗，改用材質合成音：`, error);
        }
      });
      return asset.decoding;
    }));
  }

  function play(monster) {
    const type = monster?.type;
    if (!Object.hasOwn(assets, type) || !isAudible()) return false;
    const asset = assets[type];
    const now = getTime();
    if (now - asset.last < asset.gap) return false;
    asset.last = now;
    // 此次受擊當下就回應；晚完成的下載只能用於下一次事件。
    if (!asset.buffer) { fallback(type); return false; }
    try {
      return Boolean(playBuffer(asset.buffer, {
        gain: asset.gain, playbackRate: 0.98 + Math.random() * 0.04,
        delay: 0.028, highpass: { skeleton: 450, flyer: 900, ghost: 220, blob: 200, boss: 140 }[type],
        attack: type === 'ghost' ? 0.016 : 0.003,
        release: type === 'boss' || type === 'ghost' ? 0.07 : 0.035,
      }));
    } catch (error) {
      console.warn(`[音效] ${type} 怪物反應無法播放，改用材質合成音：`, error);
      fallback(type);
      return false;
    }
  }

  return { preload, prepare, play };
}
