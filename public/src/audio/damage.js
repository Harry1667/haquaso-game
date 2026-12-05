// 同一音檔收錄三次短反應；每次受擊只取一段，不把整串人聲一起播放。
const DAMAGE_URL = '/src/audio/assets/player-hurt.mp3';
const REACTIONS = [
  { offset: 0.42, duration: 0.52 },
  { offset: 1.07, duration: 0.41 },
  { offset: 1.59, duration: 0.51 },
];

export function createDamagePlayer({ isAudible, playBuffer, fallback }) {
  let fetching;
  let decoding;
  let buffer;
  let nextReaction = 0;

  function preload() {
    if (!fetching) fetching = Promise.resolve().then(async () => {
      const response = await fetch(DAMAGE_URL);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.arrayBuffer();
    }).catch((error) => {
      console.warn('[音效] 受擊音檔載入失敗，改用合成音效：', error);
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
        const last = REACTIONS[REACTIONS.length - 1];
        if (!decoded || !Number.isFinite(decoded.duration)
          || decoded.duration < last.offset + last.duration) throw new Error('音檔未包含完整受擊片段');
        buffer = decoded;
      } catch (error) {
        console.warn('[音效] 受擊音檔解碼失敗，改用合成音效：', error);
      }
    });
    return decoding;
  }

  function play() {
    if (!isAudible()) return false;
    // 不等待非同步載入；當下先給回饋，準備完成後只服務新的受擊事件。
    if (!buffer) {
      fallback();
      return false;
    }
    try {
      const played = playBuffer(buffer, {
        ...REACTIONS[nextReaction],
        playbackRate: 0.97 + Math.random() * 0.06,
      });
      // 聲部忙碌由共用播放器限制；不再疊合成音，也不消耗下一段變化。
      if (played) nextReaction = (nextReaction + 1) % REACTIONS.length;
      return Boolean(played);
    } catch (error) {
      console.warn('[音效] 受擊音檔無法播放，改用合成音效：', error);
      fallback();
      return false;
    }
  }

  return { preload, prepare, play };
}
