// 乙：畫面上的資訊。怪物名牌、提示訊息、勝利和失敗畫面。全部放在 #hud-combat 裡，class 用 c- 開頭。
import { STYLE_ICON, STYLE_LABEL, EFFECT_LABEL } from '../core/rules.js';

let root;
let tipEl = null;
let tipTimer = null;
let bossAnnouncement = null;
let bossAnnouncementTimer = null;

export function initHud(rootEl) {
  root = rootEl;
}

const styleText = (style) => `${STYLE_ICON[style] || ''}${STYLE_LABEL[style] || style}`;

// 怪物頭上的名牌：名字、血條、怕什麼／擋什麼，靠近時多一行理由
export function createLabel(m) {
  const el = document.createElement('div');
  el.className = m.type === 'boss' ? 'c-label c-boss-label' : 'c-label';
  el.innerHTML = `
    <div class="c-name"></div>
    <div class="c-bar"><div class="c-fill"></div></div>
    <div class="c-tags"><span class="c-tag c-tag-weak"></span><span class="c-tag c-tag-resist"></span></div>
    <div class="c-why"></div>`;
  el.querySelector('.c-name').textContent = m.name;
  el.querySelector('.c-tag-weak').textContent = `怕 ${styleText(m.weak)}`;
  el.querySelector('.c-tag-resist').textContent = m.type === 'boss' ? '其餘攻擊減半' : `擋 ${styleText(m.resist)}`;
  el.querySelector('.c-why').textContent = m.hint || '';
  root.appendChild(el);
  return {
    el,
    fill: el.querySelector('.c-fill'),
    weakTag: el.querySelector('.c-tag-weak'),
    resistTag: el.querySelector('.c-tag-resist'),
    why: el.querySelector('.c-why'),
    lastKey: '',
  };
}

// 每格更新名牌。focus：是不是玩家正在看的那隻（顯示理由）；style：玩家手上武器的攻擊方式
export function updateLabel(m, label, screen, focus, style) {
  const { el } = label;
  if (!screen.visible) {
    el.style.display = 'none';
    return;
  }
  el.style.display = '';
  if (m.type === 'boss') {
    // 魔王血條不隨頭頂投影跑出畫面，手機也能一直讀到血量與弱點。
    el.style.transform = '';
    el.querySelector('.c-name').textContent = `${m.name} · ${Math.ceil(m.hp)} / ${m.maxHp}`;
  } else {
    const half = Math.min(150, (innerWidth - 24) / 2);
    const x = Math.max(half + 12, Math.min(innerWidth - half - 12, screen.x));
    el.style.transform = `translate(-50%, -100%) translate(${x}px, ${screen.y}px)`;
  }
  label.fill.style.width = `${(m.hp / m.maxHp) * 100}%`;
  // 手上的武器打這隻有沒有效：有效亮綠色、會被擋亮紅色。只在狀態改變時才動 class。
  const match = style === m.weak ? 'good' : style && (m.type === 'boss' || style === m.resist) ? 'bad' : '';
  const key = `${match}|${focus}|${m.weak}|${m.resist}|${m.hint}`;
  if (key === label.lastKey) return;
  label.lastKey = key;
  el.classList.toggle('c-good', match === 'good');
  el.classList.toggle('c-bad', match === 'bad');
  el.classList.toggle('c-focus', focus);
  // 魔王的弱點會換，文字要跟著更新
  label.weakTag.textContent = `怕 ${styleText(m.weak)}`;
  label.resistTag.textContent = m.type === 'boss' ? '其餘攻擊減半' : `擋 ${styleText(m.resist)}`;
  label.why.textContent = m.hint || '';
}

// 魔王換外殼時用大字提醒，文字與裂縫顏色一起說明新的弱點。
export function showBossAnnouncement(text) {
  if (!bossAnnouncement) {
    bossAnnouncement = document.createElement('div');
    bossAnnouncement.className = 'c-boss-announcement';
    bossAnnouncement.setAttribute('role', 'status');
    bossAnnouncement.setAttribute('aria-live', 'assertive');
    root.appendChild(bossAnnouncement);
  }
  bossAnnouncement.textContent = text;
  bossAnnouncement.classList.remove('c-announcement-show');
  void bossAnnouncement.offsetWidth; // 同一句提示再次出現也要重新播放。
  bossAnnouncement.classList.add('c-announcement-show');
  clearTimeout(bossAnnouncementTimer);
  bossAnnouncementTimer = setTimeout(() => bossAnnouncement.classList.remove('c-announcement-show'), 4000);
}

// 畫面上方的提示，幾秒後自己消失
export function showTip(html, seconds = 3.5) {
  if (!tipEl) {
    tipEl = document.createElement('div');
    tipEl.className = 'c-tip';
    root.appendChild(tipEl);
  }
  tipEl.innerHTML = html;
  tipEl.classList.remove('c-tip-show');
  void tipEl.offsetWidth; // 重新觸發動畫
  tipEl.classList.add('c-tip-show');
  clearTimeout(tipTimer);
  tipTimer = setTimeout(() => tipEl.classList.remove('c-tip-show'), seconds * 1000);
}

export function hideTip() {
  if (tipEl) tipEl.classList.remove('c-tip-show');
}

function formatTime(seconds) {
  const s = Math.max(0, Math.round(seconds));
  const min = Math.floor(s / 60);
  return min > 0 ? `${min} 分 ${s % 60} 秒` : `${s} 秒`;
}

const USE_LABEL = { weapon: '武器', glide: '滑翔道具', bounce: '彈跳道具' };

// 鍛造名稱、原物品與屬性都可能由玩家提供，逐一填入文字，不拼進 HTML。
function createForgedCard(weapon) {
  const card = document.createElement('article');
  card.className = 'c-forged-card';
  const picture = document.createElement('div');
  picture.className = 'c-forged-picture';
  const fallback = document.createElement('span');
  fallback.className = 'c-forged-no-image';
  fallback.textContent = weapon.imageUrl ? '圖片暫時無法載入' : '沒有武器圖片';
  fallback.hidden = Boolean(weapon.imageUrl);
  picture.appendChild(fallback);
  if (weapon.imageUrl) {
    const img = document.createElement('img');
    img.alt = `${weapon.name || '未命名神兵'}的武器圖`;
    img.width = 240;
    img.height = 180;
    img.loading = 'lazy';
    img.addEventListener('error', () => {
      img.hidden = true;
      fallback.hidden = false;
    }, { once: true });
    img.src = weapon.imageUrl;
    picture.appendChild(img);
  }
  const name = document.createElement('h2');
  name.textContent = weapon.name || '未命名神兵';
  const item = document.createElement('p');
  item.className = 'c-forged-origin';
  item.textContent = weapon.item?.trim() ? `原本是：${weapon.item}` : '原本的物品：未記錄';
  const kind = document.createElement('p');
  kind.className = 'c-forged-kind';
  kind.textContent = `種類：${weapon.kind || '未記錄'} · 屬性：${weapon.element || '無'}`;
  const use = document.createElement('p');
  use.className = 'c-forged-use';
  use.textContent = `用途：${EFFECT_LABEL[weapon.effect] || USE_LABEL[weapon.use] || '武器'}`;
  card.append(picture, name, item, kind, use);
  return card;
}

// 勝利展示這一場的全部鍛造紀錄；失敗保留剩餘怪物的弱點提示。
export function showEndScreen({ won, seconds, remaining = [], forged = [], killed = 0 }, onRetry) {
  hideTip();
  if (bossAnnouncement) bossAnnouncement.classList.remove('c-announcement-show');
  const el = document.createElement('div');
  el.className = `c-end ${won ? 'c-won' : 'c-lost'}`;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', 'c-end-title');
  el.innerHTML = `
    <h1 id="c-end-title"></h1>
    <div class="c-stats"></div>
    <button type="button"></button>
    <div class="c-key">或按 R</div>`;
  el.querySelector('h1').textContent = won ? '你的神兵圖鑑' : '你倒下了…';
  const stats = el.querySelector('.c-stats');
  if (won) {
    const collection = document.createElement('div');
    collection.className = 'c-forged-grid';
    collection.setAttribute('aria-label', '這一場鍛造的武器與道具');
    for (const weapon of forged) collection.appendChild(createForgedCard(weapon));
    if (!forged.length) {
      const empty = document.createElement('p');
      empty.className = 'c-forged-empty';
      empty.textContent = '這一場沒有鍛造紀錄。下一趟，把身邊的物品鍛造成神兵吧！';
      collection.appendChild(empty);
    }
    el.insertBefore(collection, stats);
    stats.classList.add('c-collection-stats');
    stats.textContent = `鍛造了 ${forged.length} 樣 · 打倒 ${killed} 隻怪 · 花了 ${formatTime(seconds)}`;
  }
  const rows = won ? [] : remaining.map((m) => [m.name, `怕 ${styleText(m.weak)}`]);
  if (!won && rows.length) {
    const p = document.createElement('p');
    p.textContent = '還沒打倒的怪物，下次帶對武器：';
    stats.appendChild(p);
  }
  for (const [k, v] of rows) {
    const row = document.createElement('div');
    row.className = 'c-row';
    row.innerHTML = '<span></span><b></b>';
    row.querySelector('span').textContent = k;
    row.querySelector('b').textContent = v;
    stats.appendChild(row);
  }
  const btn = el.querySelector('button');
  btn.textContent = won ? '再玩一次' : '再試一次';
  btn.addEventListener('click', onRetry);
  root.appendChild(el);
  btn.focus({ preventScroll: true });
  return el;
}

export { styleText };
