// 共用檔案：只有隊長（丙）可以改。遊戲規則的數字集中在這裡，三個模組都從這裡讀。

// 四種攻擊方式。武器的外觀由 AI 自由決定，規則只看這四種。
export const ATTACK_STYLES = ['smash', 'slash', 'shoot', 'magic'];
export const STYLE_LABEL = { smash: '敲擊', slash: '斬擊', shoot: '射擊', magic: '魔法' };
export const STYLE_ICON = { smash: '🔨', slash: '🗡️', shoot: '🎯', magic: '✨' };
// 近戰要靠近才打得到；遠程可以隔一段距離
export const MELEE_STYLES = ['smash', 'slash'];

export const WEAK_MULTIPLIER = 2; // 打中弱點
export const RESIST_MULTIPLIER = 0.5; // 被抵抗
export const DEFAULT_DURABILITY = 45; // 原本 20，展示時太容易壞 // 一把武器能打中幾下（揮空不算）
export const MAX_WEAPONS = 8; // 身上最多帶幾把
// 12/6 隊長決定：鍛造出來的武器和道具不會壞（評審只玩幾分鐘，壞了不會想重做）。
// false＝耐久不再減少；唯一的例外是開場那把刻意做成會碎的石鎚（有 breakTip 的武器）。改回 true 就恢復原本會壞的規則。
export const WEAPONS_BREAK = false;

// 主角可以播的動作名稱。甲負責讓這些名稱都播得出來。
export const PLAYER_ACTIONS = ['idle', 'run', 'attack_smash', 'attack_slash', 'attack_shoot', 'attack_magic', 'hit', 'die', 'roll', 'jump', 'fall', 'glide', 'climb', 'fly', 'attack_bow'];

// 算傷害：武器的攻擊力乘上弱點或抵抗的倍率
export function calcDamage(weapon, monster) {
  let multiplier = 1;
  if (monster.weak === weapon.attackStyle) multiplier = WEAK_MULTIPLIER;
  else if (monster.resist === weapon.attackStyle) multiplier = RESIST_MULTIPLIER;
  const damage = Math.max(1, Math.round(weapon.attack * multiplier));
  return { damage, multiplier };
}

// 特殊效果（weapon.effect）。有填的東西不是一般的武器，行為由乙的 combat/effects.js 負責。
// 圖示和名稱給武器欄、鍛造卡片、圖鑑共用。
export const EFFECT_ICON = { explode: '💣', burn: '🔥', pull: '⚫', dud: '🗑️', trap: '🍌', heal: '🍱', guard: '🛡️' };
export const EFFECT_LABEL = { explode: '爆裂彈', burn: '燃燒瓶', pull: '黑洞', dud: '垃圾', trap: '陷阱', heal: '補給品', guard: '盾牌' };
// 每一種能用幾次（盾牌是能擋幾下）
export const EFFECT_DURABILITY = { explode: 8, burn: 8, pull: 6, dud: 6, trap: 6, heal: 3, guard: 16 }; // 12/6 大致加倍
// 一句話的用法，鍛造完成時告訴玩家
export const EFFECT_TIP = {
  explode: '💣 爆裂彈：按攻擊鍵丟出去，落地爆炸，附近的怪一起受傷',
  burn: '🔥 燃燒瓶：按攻擊鍵丟出去，在地上燒一片火，站在裡面的怪會一直扣血',
  pull: '⚫ 黑洞：按攻擊鍵放出去，把附近的怪全部吸到一起',
  dud: '🗑️ 這真的只是垃圾：可以丟，但沒有傷害',
  trap: '🍌 陷阱：按攻擊鍵丟在地上，怪踩到會滑倒',
  heal: '🍱 補給品：按攻擊鍵吃掉，回復血量',
  guard: '🛡️ 盾牌：拿在手上、面對敵人，就會自動擋下攻擊',
};
// 補給品吃一次補多少血：攻擊力那一欄在補給品上代表「有多豐盛」
export const healAmount = (weapon) => 10 + Math.round(Number(weapon.attack) || 0) * 4;
// 盾牌擋下正面的攻擊後，只受這個比例的傷害
export const GUARD_RATIO = 0.2;
