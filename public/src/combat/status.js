// 屬性的命中效果：武器的屬性（AI 自由寫的兩三個字）對應到一種效果，命中時套在怪物身上。
// 傷害的基本規則仍然在 core/rules.js（只看攻擊方式）；這裡只做「額外」的部分。
// 對不到任何一種的屬性會落到保底的「衝擊」，所以不管 AI 寫什麼都有效果。
import * as THREE from 'three';
import { elementBurst } from './fx.js';

const COOLDOWN = 4; // 同一把武器對同一隻怪，多久才能再套一次狀態（不然雷會把怪永遠定住）
const PUFF_EVERY = 0.35; // 身上有狀態時，每隔多久冒一次屬性粒子

// 由上往下比對，先對到的算數，所以比較特定的字要放前面（冰在水前面、毒和暗在魔法前面）。
// kind：效果的機制；其餘是那個機制的數字。魔王身上時間減半、減速減半，見 forBoss()。
export const EFFECTS = [
  { key: '冰', match: /冰|雪|霜|凍|ice|frost/i, kind: 'stun', label: '冰凍', time: 1.2, shatter: 1.5 },
  { key: '火', match: /火|炎|焰|熱|爆|fire|flame/i, kind: 'dot', label: '燃燒', time: 3, every: 1, damage: 2 },
  { key: '毒', match: /毒|poison|toxic/i, kind: 'dot', label: '中毒', time: 6, every: 1.5, damage: 1, stack: 3 },
  { key: '酸', match: /酸|蝕|acid/i, kind: 'weaken', label: '腐蝕', time: 4, amp: 1.3 },
  { key: '雷', match: /雷|電|thunder|lightning|electric/i, kind: 'stun', label: '麻痺', time: 0.8 },
  { key: '音', match: /音|聲|響|sound|sonic/i, kind: 'stun', label: '震盪', time: 0.5, area: 4 },
  { key: '土', match: /土|岩|石|沙|砂|earth|rock|sand/i, kind: 'stun', label: '打趴', time: 1 },
  { key: '時', match: /時間|時空|鐘|錶|time/i, kind: 'slow', label: '緩時', time: 2, scale: 0.25 },
  { key: '黏', match: /甜|糖|黏|膠|蜜|sweet|sticky/i, kind: 'slow', label: '黏住', time: 3, scale: 0.3 },
  { key: '水', match: /水|海|潮|water/i, kind: 'slow', label: '減速', time: 3, scale: 0.5 },
  { key: '草', match: /草|木|花|葉|植|藤|grass|plant|wood/i, kind: 'root', label: '纏住', time: 2 },
  { key: '風', match: /風|氣|wind|air/i, kind: 'knock', label: '吹飛', speed: 13 },
  { key: '光', match: /光|閃耀|聖|light|holy/i, kind: 'blind', label: '致盲', time: 4 },
  { key: '暗', match: /暗|影|夜|dark|shadow/i, kind: 'fear', label: '恐懼', time: 2 },
  { key: '星', match: /星|宇宙|隕|銀河|star|cosmic/i, kind: 'meteor', label: '流星', damage: 4, delay: 0.45, area: 2.2 },
  { key: '幸運', match: /幸運|好運|財|錢|幣|luck|fortune/i, kind: 'crit', label: '暴擊', chance: 0.3, amp: 2 },
  { key: '愛', match: /愛|療|癒|暖心|love|heal/i, kind: 'leech', label: '吸血', share: 0.3 },
  { key: '輕巧', match: /輕|巧|swift|nimble/i, kind: 'combo', label: '連擊', delay: 0.18, share: 0.5 },
  { key: '鋼', match: /鋼|鐵|金屬|銀|steel|metal|iron/i, kind: 'pierce', label: '破甲' },
  { key: '魔法', match: /魔|咒|magic/i, kind: 'mark', label: '魔力標記', time: 6, amp: 1.5 },
];
const FALLBACK = { key: '衝擊', kind: 'knock', label: '衝擊', speed: 6 };

// 這把武器的屬性效果；拳頭和沒有屬性的武器回傳 null
export function effectOf(weapon) {
  const text = String(weapon?.element || '');
  if (!weapon || weapon.id === 'fist' || !text || text === '無') return null;
  return EFFECTS.find((e) => e.key === text) || EFFECTS.find((e) => e.match.test(text)) || FALLBACK;
}

// index.js 提供的功能：{ showText(m, text, cls), damage(m, amount, weapon, text), healPlayer(amount), monsters() }
let host = null;
let clock = 0;
const pending = []; // 延後發生的事（流星、連擊的第二下）：{ at, run }

export function initStatus(api) {
  host = api;
  clock = 0;
  pending.length = 0;
}

const chest = (m) => new THREE.Vector3(m.position.x, m.position.y + m.height - m.size * 0.5, m.position.z);
const isBoss = (m) => m.type === 'boss';
// 魔王：時間減半、減速只剩一半力道，不然魔王戰會太簡單
function forBoss(m, e) {
  if (!isBoss(m)) return e;
  return { ...e, time: e.time && e.time * 0.5, scale: e.scale && 1 - (1 - e.scale) * 0.5 };
}

// ---------- 命中前：會改這一下傷害的效果 ----------
// 回傳 { damage, multiplier, notes }；notes 是要跳在怪物身上的字
export function beforeHit(m, weapon, base) {
  let { damage, multiplier } = base;
  const notes = [];
  const e = effectOf(weapon);
  const s = m.status || {};
  // 破甲：被抵抗的攻擊照樣打得進去（魔王只補回一半）
  if (e?.kind === 'pierce' && multiplier < 1) {
    multiplier = isBoss(m) ? (1 + multiplier) / 2 : 1;
    damage = Math.max(1, Math.round(weapon.attack * multiplier));
    notes.push('破甲！');
  }
  let amp = 1;
  if (e?.kind === 'crit' && Math.random() < e.chance) {
    amp *= e.amp;
    notes.push('暴擊！');
  }
  // 身上已經有的狀態：冰凍中被打會碎開、魔力標記會引爆、被腐蝕時受傷變多
  if (s.stun?.shatter) {
    amp *= s.stun.shatter;
    delete s.stun;
    notes.push('碎冰！');
  }
  if (s.mark) {
    amp *= s.mark.amp;
    delete s.mark;
    notes.push('標記引爆！');
  }
  if (s.weaken) amp *= s.weaken.amp;
  if (amp !== 1) damage = Math.max(1, Math.round(damage * amp));
  return { damage, multiplier, notes };
}

// ---------- 命中後：把狀態套上去 ----------
// dir：攻擊的水平方向。怪物這一下已經死掉就不用套。
export function afterHit(m, weapon, damage, dir) {
  const e = effectOf(weapon);
  if (!e || !m.alive) return;
  // 吸血每一下都有，不受冷卻限制
  if (e.kind === 'leech') {
    const heal = Math.max(1, Math.round(damage * e.share));
    host.healPlayer(heal);
    host.showText(m, `吸血 +${heal}`, 'c-status');
    return;
  }
  if (['pierce', 'crit'].includes(e.kind)) return; // 已經在 beforeHit 處理
  m.statusCd ||= {};
  if ((m.statusCd[weapon.id] || 0) > clock) return;
  m.statusCd[weapon.id] = clock + COOLDOWN;

  if (e.kind === 'meteor') {
    const target = m;
    pending.push({ at: clock + e.delay, run: () => strikeArea(target, weapon, e) });
    host.showText(m, '流星！', 'c-status');
    return;
  }
  if (e.kind === 'combo') {
    const extra = Math.max(1, Math.round(damage * e.share));
    pending.push({ at: clock + e.delay, run: () => m.alive && (elementBurst(chest(m), weapon.element, { count: 14, speed: 5 }), host.damage(m, extra, weapon, '連擊')) });
    return;
  }
  // 範圍效果（音波）：附近同一層的怪一起中
  const targets = e.area ? host.monsters().filter((o) => o.alive && o.zone === m.zone && Math.hypot(o.position.x - m.position.x, o.position.z - m.position.z) <= e.area) : [m];
  for (const t of targets) applyStatus(t, weapon, e, dir);
}

function applyStatus(m, weapon, effect, dir) {
  let e = forBoss(m, effect);
  // 魔王推不動也嚇不跑：吹飛沒有效果，恐懼改成短暫減速
  if (isBoss(m) && e.kind === 'knock') return;
  if (isBoss(m) && e.kind === 'fear') e = { ...e, kind: 'slow', label: '動搖', time: 1, scale: 0.75 };
  m.status ||= {};
  if (e.kind === 'knock') {
    m.knock = { x: dir.x * e.speed, z: dir.z * e.speed };
  } else if (e.kind === 'dot') {
    const old = m.status[`dot:${e.key}`];
    const stacks = Math.min(e.stack || 1, (old?.stacks || 0) + 1);
    m.status[`dot:${e.key}`] = { t: e.time, every: e.every, next: e.every, damage: e.damage, stacks, label: e.label, element: weapon.element, weapon };
  } else {
    m.status[e.kind] = { t: e.time, scale: e.scale, amp: e.amp, shatter: e.shatter, label: e.label, element: weapon.element };
  }
  host.showText(m, `${e.label}！`, 'c-status');
  elementBurst(chest(m), weapon.element, { count: 22, speed: 4, up: 1.5 });
}

// 流星：落在目標身上，附近的怪也吃到
function strikeArea(m, weapon, e) {
  const at = chest(m);
  elementBurst(at, weapon.element, { count: 46, speed: 8, up: 2 });
  for (const o of host.monsters()) {
    if (!o.alive || o.zone !== m.zone) continue;
    if (Math.hypot(o.position.x - m.position.x, o.position.z - m.position.z) <= e.area) host.damage(o, e.damage, weapon, '流星');
  }
}

// ---------- 每一格 ----------
// 全部怪物共用的時鐘和延後事件，每格呼叫一次
export function updateStatusClock(dt) {
  clock += dt;
  for (let i = pending.length - 1; i >= 0; i -= 1) {
    if (pending[i].at > clock) continue;
    const [job] = pending.splice(i, 1);
    job.run();
  }
}

// 一隻怪身上的狀態：倒數、持續扣血、冒粒子。用真實時間，不受減速影響。
export function updateStatus(m, dt) {
  const s = m.status;
  if (!s) return;
  let any = false;
  for (const [name, st] of Object.entries(s)) {
    st.t -= dt;
    if (st.every) {
      st.next -= dt;
      if (st.next <= 0 && m.alive) {
        st.next += st.every;
        host.damage(m, st.damage * st.stacks, st.weapon, st.label);
      }
    }
    if (st.t <= 0 || !m.alive) delete s[name];
    else any = true;
  }
  if (!any) return;
  m.statusPuff = (m.statusPuff || 0) - dt;
  if (m.statusPuff <= 0) {
    m.statusPuff = PUFF_EVERY;
    for (const st of Object.values(s)) elementBurst(chest(m), st.element, { count: 4, speed: 1.6, up: 1.2, lifeTime: 0.5 });
  }
}

// 這隻怪的時間流速：定身是 0（整隻停住），減速取最慢的那一個
export function statusTimeScale(m) {
  const s = m.status;
  if (!s) return 1;
  if (s.stun) return 0;
  return s.slow ? s.slow.scale : 1;
}
export const isRooted = (m) => !!m.status?.root;
export const isFeared = (m) => !!m.status?.fear;
// 致盲：下一次攻擊打空。回傳 true 表示這一下不算。
export function takeBlind(m) {
  if (!m.status?.blind) return false;
  delete m.status.blind;
  host?.showText(m, '打空了！', 'c-miss');
  return true;
}
