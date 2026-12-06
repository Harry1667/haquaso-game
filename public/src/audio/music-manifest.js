// 音檔完成並放入 assets 後才加入曲名；未啟用曲目不下載，沿用程序配樂。
export const ENABLED_MUSIC_TRACKS = Object.freeze(['explore', 'boss']);
// 隊長 12/6 決定：戰鬥曲太激昂、切換突兀，不用了。遇到小怪照播探索曲（見 index.js 的 playTrack），只有魔王戰換曲。
