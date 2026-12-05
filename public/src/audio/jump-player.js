// 真正上拋才播放；下載／解碼只準備下一次，不把錯過的彈跳延後補播。
const BOUNCE_URL = '/src/audio/assets/bounce-launch.mp3';

export function createJumpPlayer({ isAudible, playBuffer, fallback }) {
  let fetching, decoding, buffer;
  function preload() {
    if (!fetching) fetching = Promise.resolve().then(async () => {
      const response = await fetch(BOUNCE_URL);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.arrayBuffer();
    }).catch((error) => {
      console.warn('[音效] 彈跳音檔載入失敗，改用合成回彈：', error);
      return null;
    });
    return fetching;
  }
  function prepare(context) {
    if (!context || decoding) return decoding;
    decoding = preload().then(async (bytes) => {
      if (!bytes) return;
      try {
        const decoded = await context.decodeAudioData(bytes);
        if (!decoded || !Number.isFinite(decoded.duration) || decoded.duration <= 0) throw new Error('彈跳音檔沒有有效長度');
        buffer = decoded;
      } catch (error) { console.warn('[音效] 彈跳音檔解碼失敗，改用合成回彈：', error); }
    });
    return decoding;
  }
  function play(kind) {
    if (!isAudible() || !['spring', 'pad'].includes(kind)) return false;
    if (!buffer) { fallback(kind); return false; }
    try {
      return Boolean(playBuffer(buffer, { category: 'launch', priority: 2,
        gain: kind === 'pad' ? 0.36 : 0.35, playbackRate: kind === 'pad' ? 0.94 : 1.04,
        attack: 0.003, release: 0.045, highpass: 100 }));
    } catch (error) {
      console.warn('[音效] 彈跳音檔播放失敗，改用合成回彈：', error);
      fallback(kind); return false;
    }
  }
  return { preload, prepare, play };
}
