// 乙：畫面上的資訊。怪物名牌、提示訊息、勝利和失敗畫面。全部放在 #hud-combat 裡，class 用 c- 開頭。
import { STYLE_ICON, STYLE_LABEL } from '../core/rules.js';

let root;
let tipEl = null;
let tipTimer = null;

export function initHud(rootEl) {
  root = rootEl;
}

const styleText = (style) => `${STYLE_ICON[style] || ''}${STYLE_LABEL[style] || style}`;

// 怪物頭上的名牌：名字、血條、怕什麼／擋什麼，靠近時多一行理由
export function createLabel(m) {
  const el = document.createElement('div');
  el.className = 'c-label';
  el.innerHTML = `
    <div class="c-name"></div>
    <div class="c-bar"><div class="c-fill"></div></div>
    <div class="c-tags"><span class="c-tag c-tag-weak"></span><span class="c-tag c-tag-resist"></span></div>
    <div class="c-why"></div>`;
  el.querySelector('.c-name').textContent = m.name;
  el.querySelector('.c-tag-weak').textContent = `怕 ${styleText(m.weak)}`;
  el.querySelector('.c-tag-resist').textContent = `擋 ${styleText(m.resist)}`;
  el.querySelector('.c-why').textContent = m.hint || '';
  root.appendChild(el);
  return {
    el,
    fill: el.querySelector('.c-fill'),
    weakTag: el.querySelector('.c-tag-weak'),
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
  el.style.transform = `translate(-50%, -100%) translate(${screen.x}px, ${screen.y}px)`;
  label.fill.style.width = `${(m.hp / m.maxHp) * 100}%`;
  // 手上的武器打這隻有沒有效：有效亮綠色、會被擋亮紅色。只在狀態改變時才動 class。
  const match = style === m.weak ? 'good' : style === m.resist ? 'bad' : '';
  const key = `${match}|${focus}|${m.weak}`;
  if (key === label.lastKey) return;
  label.lastKey = key;
  el.classList.toggle('c-good', match === 'good');
  el.classList.toggle('c-bad', match === 'bad');
  el.classList.toggle('c-focus', focus);
  // 魔王的弱點會換，文字要跟著更新
  label.weakTag.textContent = `怕 ${styleText(m.weak)}`;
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

// 勝利或失敗的畫面。onRetry：按鈕或 R 鍵要做的事
export function showEndScreen({ won, seconds, broken, weakHits, remaining }, onRetry) {
  hideTip();
  const el = document.createElement('div');
  el.className = `c-end ${won ? 'c-won' : 'c-lost'}`;
  el.innerHTML = `
    <h1></h1>
    <div class="c-stats"></div>
    <button type="button"></button>
    <div class="c-key">或按 R</div>`;
  el.querySelector('h1').textContent = won ? '全部打倒了！' : '你倒下了…';
  const stats = el.querySelector('.c-stats');
  const rows = won
    ? [['花了', formatTime(seconds)], ['用壞的武器', `${broken} 把`], ['打中弱點', `${weakHits} 次`]]
    : remaining.map((m) => [m.name, `怕 ${styleText(m.weak)}`]);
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
  return el;
}

export { styleText };
