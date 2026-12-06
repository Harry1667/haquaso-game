// 丙：鍛造台的畫面。玩家用鏡頭拍一樣東西，或在畫布上畫，送給後端的 AI 變成武器。
// 流程：讀圖（約 5 秒）→ 畫武器圖（約 8 秒）→ 武器進武器欄 → 背景轉成立體模型（約 20 到 30 秒）。
// 這個檔案只管畫面和呼叫後端；武器物件和武器欄在 index.js。
import { STYLE_ICON, STYLE_LABEL, EFFECT_TIP } from '../core/rules.js';
import { createPresetRow } from './presets.js';

const PAPER = '#fdfdf8'; // 畫布的紙色
const COLORS = ['#1d1d1f', '#d63b2f', '#2b62d9', '#2e9e4f', '#f2b705', '#8a5a2b', '#8e44ad', '#9aa3ad'];
const SEND_SIZE = 640; // 送給 AI 的圖片長邊（像素）。縮小是為了讓 AI 回應快一點
const COUNTDOWN_STEP_MS = 650;
const isTouch = matchMedia('(pointer: coarse)').matches;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function postJson(url, payload) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  let data;
  try {
    data = await res.json();
  } catch (cause) {
    throw new Error(`伺服器回傳的不是 JSON（${res.status}）`, { cause });
  }
  if (!res.ok) throw new Error(data.error || `伺服器錯誤 ${res.status}`);
  return data;
}

// 等立體模型做完再下載。伺服器會把請求掛著，做好的瞬間就回；每次最多掛 25 秒，所以要重複問。
// 武器圖出現的那一瞬間：從武器框炸出一圈屬性顏色的火花、一道衝擊波、一下白光。
// 這是整個作品最該讓人「哇」的時刻，所以做得誇張一點。純 2D 畫布，蓋在整個畫面上，播完自己移除。
const BURST_COLORS = [
  [/雷|電/, ['#ffe24a', '#fff7b0']], [/火|炎|焰|熱|爆/, ['#ff6a2b', '#ffc24a']], [/冰|雪|霜|凍/, ['#9feaff', '#ffffff']],
  [/水|海|潮/, ['#3a9cff', '#a8dcff']], [/風|氣/, ['#a1ffd7', '#e8fff5']], [/草|木|花|葉|植|藤/, ['#67d951', '#d6ff8a']],
  [/毒|酸|蝕/, ['#b6f23c', '#7a3cf2']], [/暗|影|夜/, ['#8a5cff', '#2b1a55']], [/魔|咒|星|宇宙/, ['#c18aff', '#ffd0ff']],
  [/光|聖|愛/, ['#fff3a8', '#ff9ad1']],
];
function celebrate(box, element) {
  const r = box.getBoundingClientRect();
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  const c = document.createElement('canvas');
  c.className = 'f-burst';
  c.width = innerWidth;
  c.height = innerHeight;
  document.body.appendChild(c);
  box.classList.remove('f-pop');
  void box.offsetWidth; // 讓動畫可以重播
  box.classList.add('f-pop');
  const g = c.getContext('2d');
  const tints = [...(BURST_COLORS.find(([re]) => re.test(String(element || '')))?.[1] || ['#d9e5f5', '#ffffff']), '#ffd23f', '#ffffff'];
  const sparks = [];
  for (let i = 0; i < 340; i += 1) {
    const a = Math.random() * Math.PI * 2;
    const v = 260 + Math.random() * 760;
    sparks.push({ x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 160, life: 0.7 + Math.random() * 0.9, age: 0, size: 2 + Math.random() * 5, color: tints[i % tints.length], star: i % 6 === 0 });
  }
  const started = performance.now();
  let last = started;
  const frame = (nowMs) => {
    const dt = Math.min(0.05, (nowMs - last) / 1000);
    last = nowMs;
    const t = (nowMs - started) / 1000;
    g.clearRect(0, 0, c.width, c.height);
    // 白光：一開始整個畫面閃一下
    if (t < 0.35) {
      g.fillStyle = `rgba(255,255,255,${0.8 * (1 - t / 0.35)})`;
      g.fillRect(0, 0, c.width, c.height);
    }
    // 兩道衝擊波
    for (const delay of [0, 0.12, 0.26, 0.42]) {
      const k = (t - delay) / 0.6;
      if (k <= 0 || k >= 1) continue;
      g.strokeStyle = tints[0];
      g.globalAlpha = 1 - k;
      g.lineWidth = 10 * (1 - k) + 1;
      g.beginPath();
      g.arc(cx, cy, r.width * 0.4 + k * Math.max(c.width, c.height) * 0.45, 0, Math.PI * 2);
      g.stroke();
    }
    g.globalCompositeOperation = 'lighter';
    let alive = 0;
    for (const s of sparks) {
      s.age += dt;
      if (s.age >= s.life) continue;
      alive += 1;
      s.vx *= 1 - 2.2 * dt;
      s.vy = s.vy * (1 - 2.2 * dt) + 620 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      const fade = 1 - s.age / s.life;
      g.globalAlpha = fade;
      g.fillStyle = s.color;
      g.beginPath();
      if (s.star) {
        // 四角星
        const q = s.size * 2.4 * fade + 1;
        g.moveTo(s.x, s.y - q); g.lineTo(s.x + q * 0.28, s.y - q * 0.28); g.lineTo(s.x + q, s.y); g.lineTo(s.x + q * 0.28, s.y + q * 0.28);
        g.lineTo(s.x, s.y + q); g.lineTo(s.x - q * 0.28, s.y + q * 0.28); g.lineTo(s.x - q, s.y); g.lineTo(s.x - q * 0.28, s.y - q * 0.28);
      } else {
        g.arc(s.x, s.y, s.size * fade + 0.5, 0, Math.PI * 2);
      }
      g.fill();
    }
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    if (alive > 0 || t < 0.8) requestAnimationFrame(frame);
    else c.remove();
  };
  requestAnimationFrame(frame);
}

// 回傳 { model }：一個只在這個分頁有效的模型網址。
async function waitModelJob(id) {
  const deadline = Date.now() + 180000;
  while (Date.now() < deadline) {
    const res = await fetch(`/api/model3d/job/${id}?wait=1`);
    let data;
    try {
      data = await res.json();
    } catch (cause) {
      throw new Error(`伺服器回傳的不是 JSON（${res.status}）`, { cause });
    }
    if (!res.ok) throw new Error(data.error || `伺服器錯誤 ${res.status}`);
    if (data.status === 'failed') throw new Error(data.error || '雕刻失敗');
    if (data.status === 'done') {
      const file = await fetch(data.file);
      if (!file.ok) throw new Error(`模型下載失敗（${file.status}）`);
      return { model: URL.createObjectURL(await file.blob()) };
    }
  }
  throw new Error('等太久了');
}

// 把畫面或圖片縮小，轉成 JPEG
function toJpegDataUrl(source, w, h) {
  const scale = Math.min(1, SEND_SIZE / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * scale);
  c.height = Math.round(h * scale);
  c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}

// 武器圖畫不出來時的替代圖：攻擊方式的圖示
function fallbackIcon(style) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.font = '180px serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(STYLE_ICON[style] || '❓', 128, 140);
  return c.toDataURL('image/png');
}

// opts：
//   root            放面板的容器（#hud-forge）
//   canForge        後端有沒有讀圖和畫圖的金鑰
//   canModel3d      後端有沒有轉立體模型的金鑰
//   onWeapon(info, imageUrl)   武器圖完成時呼叫，要回傳加進武器欄的武器物件
//   onModel(weapon, modelUrl)  立體模型完成時呼叫（回傳 Promise）
//   onToggle(open)  面板開關時呼叫
//   toast(text)     在遊戲畫面上顯示一行訊息
//   devRefill       選用。有傳的話面板上會多一顆「補一組測試武器」
export function createForgePanel(opts) {
  const el = document.createElement('div');
  el.className = 'f-panel';
  el.hidden = true;
  el.innerHTML = `
    <div class="f-box">
      <div class="f-head">
        <h2>🔨 鍛造台</h2>
        <button type="button" class="f-sub" data-act="close">回到戰場${isTouch ? '' : '（F）'}</button>
      </div>

      <div class="f-view" data-view="input">
        <div class="f-tabs">
          <button type="button" data-tab="draw" class="f-on">✏️ 自己畫</button>
          <button type="button" data-tab="cam">📷 用鏡頭拍</button>
        </div>
        <div class="f-mode" data-mode="cam" hidden>
          <div class="f-camwrap">
            <video autoplay playsinline muted></video>
            <div class="f-count" hidden></div>
            <div class="f-camoff" hidden></div>
          </div>
          <div class="f-row">
            <button type="button" class="f-main" data-act="shoot">📸 拍照鍛造</button>
            <button type="button" class="f-sub" data-act="upload">${isTouch ? '用手機相機' : '選照片'}</button>
            <input type="file" accept="image/*" ${isTouch ? 'capture="environment"' : ''} hidden>
          </div>
        </div>
        <div class="f-mode" data-mode="draw">
          <div class="f-kinds"><span>不知道畫什麼？選一種：</span>
            <button type="button" class="f-kind" data-kind="刀劍">🗡️ 刀劍</button>
            <button type="button" class="f-kind" data-kind="鎚子">🔨 鎚子</button>
            <button type="button" class="f-kind" data-kind="炸彈">💣 炸彈</button>
            <button type="button" class="f-kind" data-kind="槍">🔫 槍</button>
          </div>
          <div class="f-drawwrap"><canvas width="800" height="600"></canvas></div>
          <div class="f-tools">
            <span class="f-swatches"></span>
            <button type="button" class="f-tool f-on" data-size="6">細</button>
            <button type="button" class="f-tool" data-size="16">粗</button>
            <button type="button" class="f-tool" data-act="eraser">橡皮擦</button>
            <span class="f-spacer"></span>
            <button type="button" class="f-tool" data-act="undo">復原</button>
            <button type="button" class="f-tool" data-act="clear">清除</button>
          </div>
          <div class="f-row"><button type="button" class="f-main" data-act="drawforge">🔨 拿這張畫去鍛造</button></div>
        </div>
        <label class="f-what">這是什麼？<span>（可不填，AI 認錯時再填）</span>
          <input type="text" maxlength="20" placeholder="例如：梯子、保溫瓶" autocomplete="off">
        </label>
        <p class="f-note">越大、越硬、越特別的東西越強；畫得用心、上色會加分。照片只用來生成武器，不會保存。</p>
        <div class="f-row f-dev" hidden><button type="button" class="f-sub" data-act="refill">補一組測試武器</button></div>
      </div>

      <div class="f-view f-wait" data-view="wait" hidden>
        <div class="f-scan"><img class="f-scanimg" alt="你拍的或畫的"><i></i></div>
        <div class="f-waittext">鍛造師正在端詳你的東西……</div>
      </div>

      <div class="f-view" data-view="card" hidden>
        <div class="f-transform">
          <img class="f-shot" alt="你拍的或畫的">
          <div class="f-arrow">➜</div>
          <div class="f-weaponbox">
            <div class="f-forging"></div>
            <img class="f-wimg" alt="鍛造出來的武器" hidden>
          </div>
        </div>
        <div class="f-seen"></div>
        <div class="f-wname"></div>
        <div class="f-chips"></div>
        <div class="f-attack">攻擊力 <span class="f-pips"></span> <b></b></div>
        <div class="f-skill"></div>
        <div class="f-reason"></div>
        <div class="f-status"></div>
        <div class="f-row">
          <button type="button" class="f-main" data-act="close">⚔️ 拿去打！</button>
          <button type="button" class="f-sub" data-act="again">再造一把</button>
        </div>
      </div>

      <div class="f-error"></div>
    </div>`;
  opts.root.appendChild(el);

  const $ = (sel) => el.querySelector(sel);
  const video = $('video');
  const fileInput = $('input[type=file]');
  const hintInput = $('.f-what input');
  const canvas = $('canvas');
  const ctx = canvas.getContext('2d');

  let busy = false; // 讀圖或畫圖進行中（轉立體模型在背景，不算）
  let stream = null;
  let mode = 'draw'; // 預設用畫的：手邊不一定有東西可以拍

  const showError = (msg) => {
    $('.f-error').textContent = msg || '';
  };
  const setView = (view) => {
    for (const v of el.querySelectorAll('.f-view')) v.hidden = v.dataset.view !== view;
  };
  const setStatus = (text) => {
    $('.f-status').textContent = text || '';
  };

  // 現成的圖（presets.js）：手邊沒東西也不想畫的人，點一張就等同於拍了那張照片
  let pickedPreset = '';
  const presets = createPresetRow({
    getNeed: () => opts.getNeed?.() || '',
    onPick: async (dataUrl, preset) => {
      if (busy) return;
      hintInput.value = preset.hint; // 順便告訴 AI 這是什麼，認錯的機會比較小
      pickedPreset = preset.id; // 告訴伺服器這是內建圖：做過一次就直接拿存好的結果，不用再等
      try { await forge(dataUrl); } finally { pickedPreset = ''; }
      if (hintInput.value === preset.hint) hintInput.value = ''; // 鍛造失敗時不要把這個字留在輸入框裡
    },
  });
  $('.f-tabs').after(presets.el);
  if (!opts.canForge) presets.setDisabled(true);

  if (opts.devRefill) $('.f-dev').hidden = false;
  if (!opts.canForge) {
    showError('這台電腦的伺服器沒有設定 AI 金鑰，拍照和畫圖的鍛造不能用。');
    for (const b of el.querySelectorAll('[data-act=shoot],[data-act=upload],[data-act=drawforge]')) b.disabled = true;
  }

  // ---------- 鏡頭 ----------
  async function startCamera() {
    if (stream || !opts.canForge) return;
    const off = $('.f-camoff');
    if (!navigator.mediaDevices?.getUserMedia) {
      off.hidden = false;
      off.textContent = '這個瀏覽器開不了鏡頭（網址要是 https）。可以改用下面的按鈕，或切到「自己畫」。';
      $('[data-act=shoot]').disabled = true;
      return;
    }
    try {
      // 手機優先用後鏡頭（拍東西），電腦只有前鏡頭
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
    } catch (err) {
      off.hidden = false;
      off.textContent = `開不了鏡頭（${err.message}）。可以改用下面的按鈕，或切到「自己畫」。`;
      $('[data-act=shoot]').disabled = true;
      return;
    }
    // 面板在等鏡頭的時候被關掉了：不要讓鏡頭繼續開著
    if (el.hidden || mode !== 'cam') {
      stopCamera();
      return;
    }
    off.hidden = true;
    $('[data-act=shoot]').disabled = false;
    video.srcObject = stream;
    // 前鏡頭像照鏡子，左右翻轉比較直覺；後鏡頭不翻
    const facing = stream.getVideoTracks()[0]?.getSettings().facingMode;
    video.classList.toggle('f-mirror', facing !== 'environment');
  }

  function stopCamera() {
    if (!stream) return;
    for (const track of stream.getTracks()) track.stop();
    stream = null;
    video.srcObject = null;
  }

  async function shoot() {
    if (busy) return;
    if (!video.videoWidth) {
      showError('鏡頭還沒準備好，等一下再按。');
      return;
    }
    showError('');
    // 用前鏡頭時玩家要把東西舉到鏡頭前，給三秒準備
    if (video.classList.contains('f-mirror')) {
      busy = true;
      const count = $('.f-count');
      count.hidden = false;
      for (let n = 3; n >= 1; n -= 1) {
        count.textContent = n;
        await sleep(COUNTDOWN_STEP_MS);
      }
      count.hidden = true;
      busy = false;
      if (el.hidden || !video.videoWidth) return; // 倒數時面板被關掉
    }
    await forge(toJpegDataUrl(video, video.videoWidth, video.videoHeight));
  }

  async function handleFile(file) {
    if (!file) return;
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch (err) {
      showError(`這張照片讀不了：${err.message}`);
      return;
    }
    await forge(toJpegDataUrl(bitmap, bitmap.width, bitmap.height));
  }

  // ---------- 鍛造 ----------
  async function forge(dataUrl) {
    if (busy) return;
    busy = true;
    showError('');
    setView('wait');
    // 等 AI 讀圖的幾秒：把玩家的圖放大掃描，文字一句一句換，台上才不會冷場
    $('.f-scanimg').src = dataUrl;
    const lines = ['鍛造師正在端詳你的東西……', '這個形狀……是什麼呢？', '在想它適合做成哪一種武器……', '感受它的屬性中……', '快好了，正在取名字……'];
    let lineAt = 0;
    $('.f-waittext').textContent = lines[0];
    const lineTimer = setInterval(() => {
      lineAt = Math.min(lineAt + 1, lines.length - 1);
      $('.f-waittext').textContent = lines[lineAt];
    }, 1500);
    opts.onStage?.('reading', {});
    try {
      const info = await postJson('/api/forge', { image: dataUrl, hint: hintInput.value.trim(), need: opts.getNeed?.() || '', preset: pickedPreset }).finally(() => clearInterval(lineTimer));
      // 畫面裡沒有東西：不要浪費一次畫圖，請玩家重來
      if (info.weapon_name === '空氣' || (info.source === '看不出來' && info.attack <= 1)) {
        showError(`鍛造師：「${info.reason || '我沒看到東西，拿近一點再試一次。'}」`);
        setView('input');
        opts.onStage?.('failed', {});
        return;
      }
      renderCard(info, dataUrl);
      setView('card');
      opts.onStage?.('drawing', { info });

      let imageUrl;
      let drawFailed = '';
      try {
        const r = await postJson('/api/draw', { image: dataUrl, source: info.source, item: info.item, weapon_kind: info.weapon_kind, element: info.element, design: info.design, attack_style: info.attack_style, use: info.use, mode: info.mode, effect: info.effect, ticket: info.ticket, style: 'cel' });
        imageUrl = r.image;
      } catch (err) {
        // 畫不出來不影響遊戲：改用攻擊方式的圖示，武器照樣能用
        console.error('武器圖畫不出來，改用圖示：', err);
        drawFailed = err.message;
        imageUrl = fallbackIcon(info.attack_style);
      }
      $('.f-wimg').src = imageUrl;
      $('.f-wimg').hidden = false;
      $('.f-forging').hidden = true;
      // 鍛造儀式（cutscene/）在世界裡演出現身時，面板是隱形的，就不要再在面板上炸一次
      if (!drawFailed && !document.body.classList.contains('c-ritual')) celebrate($('.f-weaponbox'), info.element);

      const weapon = opts.onWeapon(info, imageUrl);
      // 背景請 AI 看武器圖判斷怎麼拿（尖端朝哪、握在哪、弓弦在哪一側）；失敗就照預設的拿法
      if (!drawFailed) {
        postJson('/api/hold', { image: imageUrl, ticket: info.ticket, kind: info.weapon_kind })
          .then((hold) => opts.onHold?.(weapon, hold))
          .catch((err) => console.error(`武器「${weapon.name}」的握法判斷失敗，用預設拿法：`, err));
      }
      opts.onStage?.('done', { info, weapon });
      clearCanvas();
      hintInput.value = '';
      for (const k of el.querySelectorAll('.f-kind')) k.classList.remove('f-on');
      if (drawFailed) {
        setStatus(`已放進武器欄。武器圖畫不出來（${drawFailed}），先用圖示代替。`);
      } else if (opts.canModel3d) {
        setStatus('已放進武器欄，現在就能用。立體模型雕刻中，大約 20 到 30 秒後會自動換上。');
        upgrade(weapon, imageUrl, info.ticket); // 不等它，讓玩家先去打
      } else {
        setStatus('已放進武器欄，現在就能用。');
      }
    } catch (err) {
      console.error('鍛造失敗：', err);
      showError(`鍛造失敗：${err.message}`);
      setView('input');
      opts.onStage?.('failed', {});
    } finally {
      busy = false;
    }
  }

  // 背景把武器圖轉成立體模型
  async function upgrade(weapon, imageUrl, ticket) {
    weapon.modelPending = true;
    try {
      let r = await postJson('/api/model3d', { image: imageUrl, ticket });
      // 交給隊友電腦雕刻時，伺服器先回工作編號，要再去問結果
      if (r.job) r = await waitModelJob(r.job);
      await opts.onModel(weapon, r.model);
      if (weapon.is3D) {
        opts.toast(`「${weapon.name}」雕刻完成，變成立體的了！`);
        if ($('.f-wname').textContent === weapon.name) setStatus('立體模型完成了！');
      }
    } catch (err) {
      console.error(`武器「${weapon.name}」轉立體模型失敗，繼續用平面版本：`, err);
      opts.toast(`「${weapon.name}」的立體模型沒做成，先用平面的（${err.message}）`);
      if ($('.f-wname').textContent === weapon.name) setStatus(`立體模型沒做成（${err.message}），武器照常能用。`);
    } finally {
      weapon.modelPending = false;
      opts.onPendingChange?.();
    }
  }

  function renderCard(info, dataUrl) {
    $('.f-shot').src = dataUrl;
    $('.f-wimg').hidden = true;
    $('.f-wimg').removeAttribute('src');
    $('.f-forging').hidden = false;
    $('.f-forging').innerHTML = '<span class="f-anvil">🔨</span>繪製中……';
    // 一行一行揭曉：先說看出什麼，再說做成什麼，畫圖的那幾秒剛好演完
    $('.f-seen').innerHTML = `👀 看出來了：這是<b>「${esc(info.item)}」</b>　➜　決定做成<b>「${esc(info.weapon_kind)}」</b>`;
    const view = el.querySelector('[data-view=card]');
    view.classList.remove('f-stagger');
    void view.offsetWidth; // 讓動畫可以重播
    view.classList.add('f-stagger');
    $('.f-wname').textContent = info.weapon_name;
    $('.f-chips').innerHTML =
      `<span class="f-chip">${esc(info.weapon_kind)}</span>` +
      `<span class="f-chip">${esc(info.element)}屬性</span>` +
      (info.effect ? `<span class="f-chip f-chipstyle">${esc(EFFECT_TIP[info.effect] || '')}</span>`
        : info.use === 'glide' ? '<span class="f-chip f-chipstyle">🪂 滑翔道具：跳起來後按住空白鍵</span>'
        : info.use === 'bounce' ? `<span class="f-chip f-chipstyle">${{ place: '🛝 放置道具：按攻擊鍵放在地上，踩上去會彈起來', climb: '🪜 攀爬道具：面對岩壁按攻擊鍵架上去，往前走就能爬', back: '🚀 飛行道具：按住空白鍵往上飛' }[info.mode] || '🌀 彈跳道具：拿著它跳得特別高'}</span>`
        : `<span class="f-chip f-chipstyle">${STYLE_ICON[info.attack_style]} ${STYLE_LABEL[info.attack_style]}</span>`) +
      `<span class="f-from">原本是：${esc(info.item)}（${esc(info.source)}）</span>`;
    $('.f-pips').innerHTML = Array.from({ length: 10 }, (_, i) => `<i class="${i < info.attack ? 'f-on' : ''}" style="animation-delay:${(2.2 + i * 0.09).toFixed(2)}s"></i>`).join('');
    $('.f-attack b').textContent = info.attack;
    $('.f-skill').innerHTML = info.skill_name ? `技能 <b>${esc(info.skill_name)}</b>：${esc(info.skill_desc)}` : '';
    $('.f-reason').textContent = info.reason ? `鍛造師：「${info.reason}」` : '';
    setStatus('正在畫武器的樣子，大約 8 秒……');
  }

  // ---------- 畫布 ----------
  let penColor = COLORS[0];
  let penSize = 6;
  let erasing = false;
  let drawing = false;
  let strokeCount = 0; // 畫了幾筆，用來擋空白畫布
  let undoStack = []; // 每一筆之前的畫面，最多留 20 步

  function clearCanvas() {
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    strokeCount = 0;
    undoStack = [];
  }
  const canvasPoint = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * canvas.width) / r.width, y: ((e.clientY - r.top) * canvas.height) / r.height };
  };
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    showError('');
    undoStack.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
    if (undoStack.length > 20) undoStack.shift();
    drawing = true;
    strokeCount += 1;
    const p = canvasPoint(e);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = erasing ? PAPER : penColor;
    ctx.lineWidth = erasing ? 34 : penSize;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x + 0.01, p.y); // 只點一下也要留下一個點
    ctx.stroke();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drawing) return;
    const p = canvasPoint(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  });
  const endStroke = () => {
    drawing = false;
  };
  canvas.addEventListener('pointerup', endStroke);
  canvas.addEventListener('pointercancel', endStroke);

  $('.f-swatches').innerHTML = COLORS.map((c, i) => `<button type="button" class="f-swatch${i === 0 ? ' f-on' : ''}" data-color="${c}" style="background:${c}" aria-label="顏色"></button>`).join('');
  clearCanvas();

  // ---------- 按鈕 ----------
  function setMode(next) {
    mode = next;
    for (const m of el.querySelectorAll('.f-mode')) m.hidden = m.dataset.mode !== mode;
    for (const t of el.querySelectorAll('[data-tab]')) t.classList.toggle('f-on', t.dataset.tab === mode);
    showError(opts.canForge ? '' : $('.f-error').textContent);
    if (mode === 'cam') startCamera();
    else stopCamera();
  }

  el.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.kind) {
      // 類型按鈕只是幫忙填「這是什麼」，再按一次取消；想畫別的東西照樣可以
      const on = !b.classList.contains('f-on');
      for (const k of el.querySelectorAll('.f-kind')) k.classList.toggle('f-on', on && k === b);
      hintInput.value = on ? b.dataset.kind : '';
      return;
    }
    if (b.dataset.tab) {
      setMode(b.dataset.tab);
      return;
    }
    if (b.dataset.color) {
      penColor = b.dataset.color;
      erasing = false;
      $('[data-act=eraser]').classList.remove('f-on');
      for (const s of el.querySelectorAll('.f-swatch')) s.classList.toggle('f-on', s === b);
      return;
    }
    if (b.dataset.size) {
      penSize = Number(b.dataset.size);
      for (const s of el.querySelectorAll('.f-tool[data-size]')) s.classList.toggle('f-on', s === b);
      return;
    }
    switch (b.dataset.act) {
      case 'close': api.close(); break;
      case 'again': setView('input'); setMode(mode); break;
      case 'shoot': await shoot(); break;
      case 'upload': fileInput.click(); break;
      case 'eraser': erasing = !erasing; b.classList.toggle('f-on', erasing); break;
      case 'undo': {
        const prev = undoStack.pop();
        if (prev) {
          ctx.putImageData(prev, 0, 0);
          strokeCount = Math.max(0, strokeCount - 1);
        }
        break;
      }
      case 'clear': clearCanvas(); break;
      case 'drawforge':
        if (strokeCount === 0) showError('畫布還是空的，先畫一點東西。');
        else await forge(toJpegDataUrl(canvas, canvas.width, canvas.height));
        break;
      case 'refill': opts.devRefill(); api.close(); break;
      default:
    }
  });
  fileInput.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    await handleFile(file);
  });

  const api = {
    get isOpen() {
      return !el.hidden;
    },
    open() {
      if (!el.hidden) return;
      el.hidden = false;
      // 上一把已經做完就回到拍照畫面；還在做就留在卡片上讓玩家看進度
      if (!busy) setView('input');
      if (mode === 'cam') startCamera();
      opts.onToggle(true);
      presets.refresh(); // 依目前這一關，把最適合的那張現成圖排到最前面
    },
    close() {
      if (el.hidden) return;
      el.hidden = true;
      stopCamera(); // 面板關掉就關鏡頭
      opts.onToggle(false);
    },
    toggle() {
      if (el.hidden) api.open();
      else api.close();
    },
    // 測試用：直接拿一張圖去鍛造，不經過鏡頭
    forgeDataUrl: forge,
  };
  return api;
}
