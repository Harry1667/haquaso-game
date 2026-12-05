// 共用檔案：只有隊長（丙）可以改。遊戲規則的數字集中在這裡，三個模組都從這裡讀。

// 四種攻擊方式。武器的外觀由 AI 自由決定，規則只看這四種。
export const ATTACK_STYLES = ['smash', 'slash', 'shoot', 'magic'];
export const STYLE_LABEL = { smash: '敲擊', slash: '斬擊', shoot: '射擊', magic: '魔法' };
export const STYLE_ICON = { smash: '🔨', slash: '🗡️', shoot: '🎯', magic: '✨' };
// 近戰要靠近才打得到；遠程可以隔一段距離
export const MELEE_STYLES = ['smash', 'slash'];

export const WEAK_MULTIPLIER = 2; // 打中弱點
export const RESIST_MULTIPLIER = 0.5; // 被抵抗
export const DEFAULT_DURABILITY = 20; // 一把武器能打中幾下（揮空不算）
export const MAX_WEAPONS = 8; // 身上最多帶幾把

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
