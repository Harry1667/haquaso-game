// 丙：卡關保險。玩家在某一層的關卡前待太久、身上又沒有能過這一關的東西時，鍛造師直接送他一個。
// 每一層最多送一次。只讀 game.world、game.player、game.inventory，不改別人的東西。
// 評審只玩幾分鐘：不知道這一關要做什麼、或做出來的東西不對，都不該卡死在這裡。
import { MAX_WEAPONS } from '../core/rules.js';

// 設定放在一個物件裡，測試時可以從主控台改（import('/src/forge/rescue.js') 之後改 RESCUE.seconds）
export const RESCUE = {
  seconds: 60, // 在還沒過的關卡那一層待超過幾秒才送
  given: new Set(), // 已經送過的那幾層（zone.id）
  waited: {}, // 每一層已經累計待了幾秒（暫停、鍛造面板開著的時候不算）
};

// 每一種關卡送什麼。資料格式跟 index.js 的測試武器一樣，交給 makeWeapon 做成 CONTRACT 的武器物件。
// 外觀沿用現成的測試武器圖與模型；沒有圖的會自動用符號代替。
const GIFTS = {
  smash: {
    data: { name: '鍛造師的備用鎚', kind: '戰錘', element: '鋼', attackStyle: 'smash', attack: 5, skillName: '先借你用', item: '鍛造師的鎚子',
      imageUrl: '/assets/weapons/dev-hammer.png', modelUrl: '/assets/weapons/dev-hammer.glb' },
    tip: '🎁 鍛造師送你一把鎚子',
  },
  bounce: {
    data: { name: '鍛造師的小火箭', kind: '火箭', element: '火', attackStyle: 'smash', attack: 1, skillName: '一飛沖天', use: 'bounce', mode: 'back', item: '鍛造師的火箭' },
    tip: '🎁 鍛造師送你火箭：按住空白鍵',
  },
  glide: {
    data: { name: '鍛造師的滑翔傘', kind: '滑翔傘', element: '風', attackStyle: 'smash', attack: 1, skillName: '御風而行', use: 'glide', item: '鍛造師的傘' },
    tip: '🎁 鍛造師送你滑翔傘：跳起來按住空白鍵',
  },
};

// 這樣東西能不能過這種關卡
export function canPass(weapon, need) {
  if (!weapon) return false;
  // 裂石：甲只看 attackStyle 是不是 smash，但放置型、攀爬型道具按攻擊鍵是「使用」不是敲，所以不算
  if (need === 'smash') return weapon.attackStyle === 'smash' && !(weapon.use === 'bounce' && ['place', 'climb'].includes(weapon.mode));
  if (need === 'bounce') return weapon.use === 'bounce';
  // 斷崖：滑翔道具，或背著飛的（飛完會自己飄過去）
  if (need === 'glide') return weapon.use === 'glide' || (weapon.use === 'bounce' && weapon.mode === 'back');
  return false;
}

// 主角目前被哪一道關卡擋著：他所在那一層往上的那一道，還沒開才算。沒有就回傳 null。
export function blockingGate(game) {
  const zones = game.world?.zones;
  const gates = game.world?.gates;
  const zone = game.player?.zone;
  if (!zones || !gates || !zone) return null;
  const gate = gates[zones.indexOf(zone)];
  return gate && !gate.open ? gate : null;
}

let game;
let makeWeapon;
let toast;

export function initRescue(g, tools) {
  game = g;
  makeWeapon = tools.makeWeapon;
  toast = tools.toast;
}

// 每一格呼叫（forge 的 update）。dt 是秒。
export function updateRescue(dt) {
  if (!game || game.paused || !game.player?.alive) return;
  const gate = blockingGate(game);
  if (!gate) return;
  const zoneId = game.player.zone.id;
  if (RESCUE.given.has(zoneId)) return;
  RESCUE.waited[zoneId] = (RESCUE.waited[zoneId] || 0) + dt;
  if (RESCUE.waited[zoneId] < RESCUE.seconds) return;
  const inv = game.inventory;
  if (inv.weapons.some((w) => canPass(w, gate.need))) return; // 已經有能過關的東西：不送（之後弄丟了還是會送）
  const gift = GIFTS[gate.need];
  if (!gift) return;
  RESCUE.given.add(zoneId);
  // 武器欄滿了：丟掉最弱的一把一般武器騰出位置
  if (inv.weapons.length >= MAX_WEAPONS) {
    const plain = inv.weapons.filter((w) => w.use === 'weapon' && !w.effect);
    inv.remove((plain.length ? plain : inv.weapons).reduce((a, b) => (b.attack < a.attack ? b : a)));
  }
  const weapon = makeWeapon(gift.data);
  if (!inv.add(weapon)) {
    console.error('卡關保險：道具放不進武器欄', weapon);
    return;
  }
  inv.select(inv.weapons.indexOf(weapon)); // 直接拿在手上，不用再找
  toast(gift.tip);
}
