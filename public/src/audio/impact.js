// 打擊加重層：疊在各武器原本的命中聲上，補低頻的重量。
// 三個音檔用 earshot（github.com/Leonxlnx/earshot）產生：hit/punch、hit/crit、explosion/small。
const SOUNDS = {
  punch: { url: '/src/audio/assets/impact-punch.mp3', gap: 0.06 }, // 一般命中
  crit: { url: '/src/audio/assets/impact-crit.mp3', gap: 0.06 }, // 打中弱點、擊殺
  burst: { url: '/src/audio/assets/impact-burst.mp3', gap: 0.1 }, // 擊殺
  crack: { url: '/src/audio/assets/impact-crack.mp3', gap: 0.06 }, // 打中弱點：中頻的敲裂聲，筆電喇叭也聽得到
  shatter: { url: '/src/audio/assets/impact-shatter.mp3', gap: 0.1 }, // 擊殺：碎裂散落
  scream: { url: '/src/audio/assets/player-fall-scream.mp3', gap: 1.5 }, // 主角掉下山的大叫
};

export function createImpactPlayer({ isAudible, getTime, playBuffer }) {
  const assets = Object.fromEntries(Object.entries(SOUNDS).map(([name, s]) => [name, { ...s, last: -Infinity }]));

  function preload() {
    return Promise.all(Object.entries(assets).map(([name, asset]) => {
      if (!asset.fetching) asset.fetching = Promise.resolve().then(async () => {
        const response = await fetch(asset.url);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return await response.arrayBuffer();
      }).catch((error) => {
        console.warn(`[音效] 打擊加重層 ${name} 載入失敗，這一層不播：`, error);
        return null;
      });
      return asset.fetching;
    }));
  }

  function prepare(context) {
    if (!context) return;
    void preload();
    return Promise.all(Object.entries(assets).map(([name, asset]) => {
      if (!asset.decoding) asset.decoding = asset.fetching.then(async (bytes) => {
        if (!bytes) return;
        try {
          asset.buffer = await context.decodeAudioData(bytes);
        } catch (error) {
          console.warn(`[音效] 打擊加重層 ${name} 解碼失敗，這一層不播：`, error);
        }
      });
      return asset.decoding;
    }));
  }

  // 沒載到就安靜略過：原本的武器命中聲還在，不需要替代音。
  function play(name, { gain = 0.25, playbackRate = 1, delay = 0 } = {}) {
    const asset = assets[name];
    if (!asset?.buffer || !isAudible()) return false;
    const now = getTime();
    if (now - asset.last < asset.gap) return false;
    asset.last = now;
    try {
      return Boolean(playBuffer(asset.buffer, { gain, delay, playbackRate: playbackRate * (0.97 + Math.random() * 0.06), attack: 0.002, release: 0.05 }));
    } catch (error) {
      console.warn(`[音效] 打擊加重層 ${name} 無法播放：`, error);
      return false;
    }
  }

  return { preload, prepare, play };
}
