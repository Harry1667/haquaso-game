// 丙：鍛造面板內建的現成圖。玩家手邊沒東西、也不想畫的時候，點一張就等同於拍了那張照片。
// 圖全部用畫布現畫（日常物品的簡單插圖），沒有用任何外部素材。
// 四張剛好對得上三道關卡：鐵鎚（敲裂石）、彈簧（上岩壁）、雨傘（過斷崖），再加一把鍋鏟當一般武器。

const SIZE = 480; // 送給 AI 的圖邊長（像素）
const PAPER = '#fdfdf8';
const INK = '#1d1d1f';

function outline(g, fill, width = 10) {
  g.fillStyle = fill;
  g.fill();
  g.lineWidth = width;
  g.strokeStyle = INK;
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.stroke();
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

const DRAW = {
  // 鐵鎚：木柄加一塊鐵頭
  hammer(g) {
    roundRect(g, 216, 150, 48, 290, 14);
    outline(g, '#b07a3c');
    roundRect(g, 96, 60, 288, 124, 18);
    outline(g, '#8d97a6');
    g.beginPath();
    g.moveTo(130, 86);
    g.lineTo(350, 86);
    g.lineWidth = 8;
    g.strokeStyle = '#dfe5ee';
    g.stroke();
  },
  // 彈簧：上下兩片板子，中間一圈一圈的鋼絲
  spring(g) {
    g.beginPath();
    const top = 96;
    const bottom = 392;
    const turns = 5;
    for (let i = 0; i <= turns * 40; i += 1) {
      const t = i / (turns * 40);
      const x = 240 + Math.cos(t * turns * Math.PI * 2) * 104;
      const y = top + t * (bottom - top) + Math.sin(t * turns * Math.PI * 2) * 16;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.lineWidth = 26;
    g.strokeStyle = INK;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.stroke();
    g.lineWidth = 12;
    g.strokeStyle = '#9fb2c8';
    g.stroke();
    roundRect(g, 104, 50, 272, 40, 12);
    outline(g, '#e2574c');
    roundRect(g, 104, 398, 272, 40, 12);
    outline(g, '#e2574c');
  },
  // 雨傘：撐開的傘面、傘骨、彎彎的握把
  umbrella(g) {
    g.beginPath();
    g.moveTo(240, 226);
    g.lineTo(240, 396);
    g.arc(206, 396, 34, 0, Math.PI);
    g.lineWidth = 24;
    g.strokeStyle = INK;
    g.lineCap = 'round';
    g.stroke();
    g.lineWidth = 10;
    g.strokeStyle = '#b07a3c';
    g.stroke();
    g.beginPath();
    g.moveTo(40, 236);
    g.arc(240, 236, 200, Math.PI, 0);
    for (let i = 3; i >= 0; i -= 1) g.quadraticCurveTo(40 + i * 100 + 50, 196, 40 + i * 100, 236);
    g.closePath();
    outline(g, '#2b62d9');
    g.lineWidth = 6;
    g.strokeStyle = INK;
    for (const x of [140, 240, 340]) {
      g.beginPath();
      g.moveTo(240, 38);
      g.quadraticCurveTo((x + 240) / 2 + (x - 240) * 0.25, 110, x, 232);
      g.stroke();
    }
    g.beginPath();
    g.moveTo(240, 40);
    g.lineTo(240, 16);
    g.lineWidth = 12;
    g.stroke();
  },
  // 鍋鏟：長柄加一片有開槽的鏟面
  spatula(g) {
    roundRect(g, 218, 216, 44, 228, 16);
    outline(g, '#2e9e4f');
    g.beginPath();
    g.moveTo(232, 150);
    g.lineTo(248, 150);
    g.lineTo(248, 222);
    g.lineTo(232, 222);
    g.closePath();
    outline(g, '#8d97a6', 8);
    roundRect(g, 150, 36, 180, 140, 22);
    outline(g, '#c3ccd8');
    g.lineWidth = 12;
    g.strokeStyle = INK;
    g.lineCap = 'round';
    for (const x of [200, 240, 280]) {
      g.beginPath();
      g.moveTo(x, 70);
      g.lineTo(x, 136);
      g.stroke();
    }
  },
};

// need：這張圖最適合過哪一種關卡（對應 game.world.forges 的 need），沒有就是空字串
export const PRESETS = [
  { id: 'hammer', label: '鐵鎚', hint: '鐵鎚', need: 'smash' },
  { id: 'spring', label: '彈簧', hint: '彈簧', need: 'bounce' },
  { id: 'umbrella', label: '雨傘', hint: '雨傘', need: 'glide' },
  { id: 'spatula', label: '鍋鏟', hint: '鍋鏟', need: '' },
];

// 把某一張現成圖畫出來，回傳 JPEG 的 data URL（跟拍照、畫圖送出去的格式一樣）
const cache = {};
export function presetDataUrl(id) {
  if (cache[id]) return cache[id];
  if (!DRAW[id]) throw new Error(`沒有這張現成圖：${id}`);
  const c = document.createElement('canvas');
  c.width = SIZE;
  c.height = SIZE;
  const g = c.getContext('2d');
  g.fillStyle = PAPER;
  g.fillRect(0, 0, SIZE, SIZE);
  DRAW[id](g);
  cache[id] = c.toDataURL('image/jpeg', 0.85);
  return cache[id];
}

// 做出那一排按鈕。
//   getNeed()            目前這一關需要什麼（'smash' | 'bounce' | 'glide' | ''）
//   onPick(dataUrl, preset)  玩家點了一張
// 回傳 { el, refresh }：refresh() 依目前的關卡重新排順序，面板每次打開時呼叫。
export function createPresetRow({ getNeed, onPick }) {
  const el = document.createElement('div');
  el.className = 'f-presets';
  const label = document.createElement('span');
  label.className = 'f-presetlabel';
  label.textContent = '手邊沒東西？點一張：';
  const buttons = PRESETS.map((preset) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'f-preset';
    b.dataset.preset = preset.id;
    b.title = `用「${preset.label}」去鍛造`;
    const img = document.createElement('img');
    img.alt = preset.label;
    img.src = presetDataUrl(preset.id);
    const name = document.createElement('span');
    name.textContent = preset.label;
    b.append(img, name);
    // 自己處理點擊並擋掉冒泡：面板的總點擊處理不用認得這顆按鈕
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (b.disabled) return;
      onPick(presetDataUrl(preset.id), preset);
    });
    return b;
  });
  function refresh() {
    const need = getNeed?.() || '';
    el.replaceChildren(label);
    // 最適合這一關的那張排最前面，其餘照原本的順序
    const order = [...buttons].sort((a, b) => {
      const pa = PRESETS.find((p) => p.id === a.dataset.preset);
      const pb = PRESETS.find((p) => p.id === b.dataset.preset);
      return Number(Boolean(need) && pb.need === need) - Number(Boolean(need) && pa.need === need);
    });
    for (const b of order) {
      const best = Boolean(need) && PRESETS.find((p) => p.id === b.dataset.preset).need === need;
      b.classList.toggle('f-presetbest', best);
      b.querySelector('.f-presettag')?.remove();
      if (best) {
        const tag = document.createElement('i');
        tag.className = 'f-presettag';
        tag.textContent = '這關適合';
        b.appendChild(tag);
      }
      el.appendChild(b);
    }
  }
  refresh();
  return {
    el,
    refresh,
    setDisabled(off) { for (const b of buttons) b.disabled = off; },
  };
}
