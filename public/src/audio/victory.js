// 音檔在背景預載與解碼；勝利當下若還沒準備好，立即用合成音，不晚到補播。
const VICTORY_URL = '/src/audio/assets/boss-victory-extended.mp3';

export function createVictoryPlayer({ url = VICTORY_URL, label = '勝利', isAudible, playBuffer, fallback }) {
  let fetching;
  let decoding;
  let buffer;
  let consumed = false;

  function preload() {
    if (!fetching) fetching = Promise.resolve().then(async () => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.arrayBuffer();
    }).catch((error) => {
      console.warn(`[音效] ${label}音檔載入失敗，結算時改用合成音效：`, error);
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
        if (!decoded || !Number.isFinite(decoded.duration) || decoded.duration <= 0) throw new Error('音檔沒有有效長度');
        buffer = decoded;
      } catch (error) {
        console.warn(`[音效] ${label}音檔解碼失敗，結算時改用合成音效：`, error);
      }
    });
    return decoding;
  }

  function playOnce() {
    if (consumed) return;
    consumed = true;
    // 靜音、音效為零或分頁隱藏時也消費這次勝利，恢復後不突兀重播。
    if (!isAudible()) return;
    if (buffer) {
      try {
        if (playBuffer(buffer)) return;
      } catch (error) {
        console.warn(`[音效] ${label}音檔無法播放，改用合成音效：`, error);
      }
    }
    fallback();
  }

  return { preload, prepare, playOnce };
}
