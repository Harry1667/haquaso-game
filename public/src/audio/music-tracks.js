// 三種情境的錄製配樂。載入／解碼只準備資料，只有目前情境的 play 呼叫能啟動聲音。
export const MUSIC_TRACK_URLS = Object.freeze({
  explore: '/src/audio/assets/music-explore-slow.mp3', // 原曲放慢成 0.85 倍、音高不變（原檔 music-explore.mp3 留著）
  combat: '/src/audio/assets/music-combat.mp3',
  boss: '/src/audio/assets/music-boss.mp3',
});
export const MUSIC_CROSSFADE_SECONDS = 2; // 原本 0.25 秒，換曲太突然

// playBuffer 由 audio/index 提供：接既有 musicBus、duck 與 limiter，並登記在全域 voices。
// 回傳 { stop(fadeSeconds), get ended() }；stop(0) 必須立即回收，供快速連續切曲保持最多兩個 loop。
export function createMusicTrackPlayer({ isAudible, playBuffer, enabled = [] }) {
  // 素材交付前不探測不存在的 URL；只載入明確列入清單的曲目，其餘安靜保留程序配樂。
  const allowed = new Set(Array.isArray(enabled) ? enabled : []);
  const assets = Object.fromEntries(Object.entries(MUSIC_TRACK_URLS)
    .filter(([mode]) => allowed.has(mode)).map(([mode, url]) => [mode, { url }]));
  let current = null, retiring = null;

  function preload() {
    return Promise.all(Object.entries(assets).map(([mode, asset]) => {
      if (!asset.fetching) asset.fetching = Promise.resolve().then(async () => {
        const response = await fetch(asset.url);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return await response.arrayBuffer();
      }).catch((error) => {
        console.warn(`[配樂] ${mode} 音檔載入失敗，保留程序配樂：`, error);
        return null;
      });
      return asset.fetching;
    }));
  }

  function prepare(context) {
    if (!context?.decodeAudioData) return Promise.resolve();
    void preload();
    return Promise.all(Object.entries(assets).map(([mode, asset]) => {
      if (!asset.decoding) asset.decoding = asset.fetching.then(async (bytes) => {
        if (!bytes) return;
        try {
          const buffer = await context.decodeAudioData(bytes);
          if (!buffer || !Number.isFinite(buffer.duration) || buffer.duration <= 0) throw new Error('音檔沒有有效長度');
          asset.buffer = buffer;
        } catch (error) {
          console.warn(`[配樂] ${mode} 音檔解碼失敗，保留程序配樂：`, error);
        }
      });
      return asset.decoding;
    }));
  }

  function ready(mode) {
    return Object.hasOwn(assets, mode) && Boolean(assets[mode].buffer) && !assets[mode].unplayable;
  }
  function prune() {
    if (current?.handle.ended) current = null;
    if (retiring?.handle.ended) retiring = null;
  }
  function silenceRetiring() {
    retiring?.handle.stop(0); retiring = null;
  }
  function retireCurrent() {
    if (!current) return;
    silenceRetiring();
    current.handle.stop(MUSIC_CROSSFADE_SECONDS);
    retiring = current; current = null;
  }
  function stop(fadeSeconds = 0) {
    prune();
    // 重複 stop 不會重新延長已在退場的音檔。
    if (Number.isFinite(fadeSeconds) && fadeSeconds > 0) {
      if (current) {
        silenceRetiring(); current.handle.stop(Math.min(MUSIC_CROSSFADE_SECONDS, fadeSeconds));
        retiring = current; current = null;
      }
    } else {
      current?.handle.stop(0); current = null; silenceRetiring();
    }
  }
  function play(mode) {
    prune();
    if (!isAudible()) { stop(); return false; }
    if (!ready(mode)) { retireCurrent(); return false; }
    if (current?.mode === mode) return true;
    // 新情境先收掉上上首的淡出尾端；新舊兩首之間仍保留 0.25 秒交叉淡入淡出。
    silenceRetiring();
    const asset = assets[mode];
    let handle;
    try {
      handle = playBuffer(asset.buffer, {
        music: true, loop: true, category: 'music-track', fadeIn: MUSIC_CROSSFADE_SECONDS,
      });
      if (handle && typeof handle.stop !== 'function') throw new Error('播放介面缺少聲部停止方法');
    } catch (error) {
      handle = null;
      asset.unplayable = true;
      console.warn(`[配樂] ${mode} 音檔無法播放，保留程序配樂：`, error);
    }
    if (!handle || handle.ended) { retireCurrent(); return false; }
    retireCurrent();
    current = { mode, handle };
    return true;
  }
  return { preload, prepare, ready, play, stop, get mode() { prune(); return current?.mode || null; } };
}
