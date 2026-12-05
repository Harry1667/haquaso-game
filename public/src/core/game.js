// 共用檔案：只有隊長（丙）可以改。約定的說明在 docs/CONTRACT.md。
// 全遊戲只有這一個 game 物件，三個模組都透過它互相溝通，不要直接 import 別人的檔案。

// 很小的事件匯流排：game.events.on('事件名', fn)、game.events.emit('事件名', 資料)
function createEvents() {
  const map = new Map();
  return {
    on(name, fn) {
      if (!map.has(name)) map.set(name, new Set());
      map.get(name).add(fn);
      return () => map.get(name).delete(fn);
    },
    emit(name, data) {
      const set = map.get(name);
      if (!set) return;
      for (const fn of [...set]) {
        try {
          fn(data);
        } catch (err) {
          // 某個監聽者出錯不能讓其他人收不到事件，但要印出來
          console.error(`事件 ${name} 的監聽者出錯：`, err);
        }
      }
    },
  };
}

export const game = {
  // main.js 建立
  renderer: null,
  scene: null,
  camera: null,
  input: null,
  events: createEvents(),
  time: 0, // 遊戲經過的秒數（暫停時不走）
  paused: false, // true 時 world 和 combat 的 update 不會被呼叫（例如鍛造面板開著）

  // 甲（world）提供
  player: null,
  world: null,
  customRender: null, // 選用：設成函式就會取代預設的 renderer.render（加描邊時用）

  // 乙（combat）提供
  monsters: [],

  // 丙（forge）提供
  inventory: null,
};
