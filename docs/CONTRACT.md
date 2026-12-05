# 三塊之間的約定

這份文件定義甲、乙、丙三塊程式怎麼接在一起。**只有隊長（丙）可以改這份文件。** 需要新增或修改約定時，告訴隊長，由隊長改完通知所有人。

## 整體結構

```
public/
  index.html            共用，不要改
  src/
    main.js             共用：啟動、主迴圈
    core/
      game.js           共用：全遊戲唯一的 game 物件、事件
      rules.js          共用：規則的數字、傷害算法
      input.js          共用：鍵盤與滑鼠
    world/              甲：場景、主角、鏡頭
    combat/             乙：怪物、戰鬥、輸贏
    forge/              丙：鍛造、武器、武器欄
  assets/
    models/             模型（來源見 CREDITS.md）
    weapons/            開發用的測試武器圖
  tools/model-viewer.html   模型檢視器
server.js               丙：後端
```

## 每一塊要匯出的東西

每一塊的 `index.js` 匯出兩個函式，`main.js` 會呼叫：

```js
export async function init(game) {}  // 啟動時呼叫一次。順序：world → forge → combat
export function update(dt) {}        // 每一格呼叫。dt 是秒，最大 0.05
```

- `game.paused` 是 `true` 時（例如鍛造台開著），world 和 combat 的 `update` 不會被呼叫，forge 的照常呼叫。
- 每一格的順序：world → combat → forge → 畫出畫面。

## 座標與單位

- 1 單位是 1 公尺。主角身高約 1.7。
- Y 軸朝上，地面是 Y = 0。
- 模型的正面朝 +Z。轉向用 `object3D.rotation.y = Math.atan2(方向.x, 方向.z)`。
- 場地是以原點為中心、半徑 28 的圓。

## game 物件

```js
game.renderer   // THREE.WebGLRenderer（已開啟陰影）
game.scene      // THREE.Scene
game.camera     // THREE.PerspectiveCamera，由甲控制位置
game.input      // 輸入，見下方
game.events     // 事件，見下方
game.time       // 遊戲經過的秒數（暫停時不走）
game.paused     // 暫停中
game.customRender // 選用。甲設成函式就會取代預設的畫法（加描邊時用）

game.player     // 甲提供
game.world      // 甲提供
game.monsters   // 乙提供（陣列）
game.inventory  // 丙提供
```

### game.input

```js
game.input.held('KeyW')     // 按著
game.input.pressed('KeyJ')  // 這一格剛按下
game.input.mouse            // { dx, dy, left, right, clicked }

// 觸控用（手機、平板）：畫面上的按鈕和虛擬搖桿透過這三個送出操作
game.input.press('KeyJ')          // 模擬「剛按下」一次
game.input.setHeld('KeyW', true)  // 模擬按著／放開
game.input.stick                  // { x, y }，虛擬搖桿，各 -1 到 1；x 右為正、y 前為正
```

手指觸控不會被當成滑鼠（`mouse.clicked` 不會變成 true）。觸控的攻擊、鎖定由甲在 `#hud-world` 放按鈕，呼叫 `press`；換武器和鍛造由丙的武器欄負責。

按鍵名稱用 `KeyboardEvent.code`。目前的按鍵分配，新增按鍵前先看有沒有衝突：

| 按鍵 | 用途 | 誰負責 |
|---|---|---|
| W A S D、方向鍵上下 | 移動 | 甲 |
| Q、E、方向鍵左右、滑鼠右鍵拖曳 | 轉鏡頭 | 甲 |
| J、滑鼠左鍵 | 攻擊 | 甲 |
| Tab | 鎖定怪物 | 甲 |
| Space、Shift | 保留給甲（跳、閃避） | 甲 |
| 1 到 5 | 換武器 | 丙 |
| F | 開關鍛造台 | 丙 |
| R | 保留給乙 | 乙 |

## game.player（甲提供）

```js
player.object3D     // THREE.Object3D，主角的根節點
player.position     // THREE.Vector3，腳底的位置（就是 object3D.position）
player.facing       // THREE.Vector3，XZ 平面上的單位向量，主角面朝的方向
player.radius       // 碰撞半徑
player.handSlot     // THREE.Object3D，手上掛武器的節點。丙會把武器加在它底下
player.hp           // 目前血量
player.maxHp        // 100
player.alive        // 是否活著
player.isAttacking  // 是否正在攻擊動作中
player.currentAction // 目前的動作名稱
player.lockTarget   // 鎖定的怪物物件，沒有就是 null
player.playAction(name)   // 播動作，回傳動作長度（秒）
player.takeDamage(amount) // 扣血。乙的怪物打到主角時呼叫
```

`playAction` 要支援的名稱（定義在 `core/rules.js` 的 `PLAYER_ACTIONS`）：

`idle`、`run`、`attack_smash`、`attack_slash`、`attack_shoot`、`attack_magic`、`hit`、`die`

手上武器的擺放約定：武器的握柄在原點，武器本體沿著 +Y 往上延伸。甲要讓 `handSlot` 的原點在手掌心，+Y 是武器指向的方向。

## game.world（甲提供）

```js
game.world.radius     // 場地半徑
game.world.obstacles  // [{ x, z, r }]，樹和石頭。乙的怪物移動時要避開
```

## game.monsters（乙提供）

陣列，每一隻怪：

```js
monster.id        // 字串
monster.type      // 'skeleton' | 'flyer' | 'ghost' | 'boss'
monster.name      // 顯示的名字
monster.object3D  // THREE.Object3D
monster.position  // THREE.Vector3，地面上的位置（飛行怪也是地面上的投影點）
monster.radius    // 碰撞半徑
monster.height    // 頭頂大約多高（鎖定鏡頭和名牌會用到）
monster.hp
monster.maxHp
monster.weak      // 弱點的攻擊方式，傷害 2 倍
monster.resist    // 抵抗的攻擊方式，傷害 0.5 倍
monster.alive
```

死掉的怪留在陣列裡，`alive` 是 `false`。

## game.inventory 與武器（丙提供）

```js
inventory.weapons    // 武器陣列，最多 5 把
inventory.index      // 目前選的是第幾把
inventory.current    // 目前的武器。身上沒有武器時是「拳頭」，永遠不會是 null
inventory.add(weapon)   // 加一把，滿了回傳 false
inventory.select(i)     // 換成第 i 把
inventory.use(weapon)   // 扣一點耐久，歸零就壞掉。丙自己會在 player:attack 時呼叫，別人不用呼叫
```

武器物件：

```js
weapon.id
weapon.name          // 例如「酸雷爆擊錘」
weapon.kind          // 例如「戰錘」，AI 自由決定的文字
weapon.element       // 例如「雷」「火」「水」，AI 自由決定的文字，可能出現沒看過的字
weapon.attackStyle   // 'smash' | 'slash' | 'shoot' | 'magic'，規則只看這個
weapon.attack        // 1 到 10
weapon.durability    // 剩幾下
weapon.maxDurability
weapon.skillName
weapon.imageUrl      // 武器圖（透明背景的 PNG）
weapon.modelUrl      // 立體模型的網址，沒有就是空字串
weapon.is3D          // 立體模型是否已經載入（鍛造後要等二三十秒才會變成 true）
weapon.object3D      // 拿在手上的模型。先是一片貼圖的平面，立體模型好了會自動換上
```

## 規則（core/rules.js）

```js
import { calcDamage, ATTACK_STYLES, STYLE_LABEL, MELEE_STYLES } from '../core/rules.js';
const { damage, multiplier } = calcDamage(weapon, monster);
```

- 傷害 = 武器攻擊力 × 倍率。打中弱點 2 倍，被抵抗 0.5 倍，其他 1 倍。
- `smash`、`slash` 是近戰，`shoot`、`magic` 是遠程。
- 一把武器預設能用 6 下。

## 事件

用法：

```js
const off = game.events.on('monster:died', ({ monster }) => {});
game.events.emit('player:attack', { weapon, origin, facing });
```

| 事件 | 誰發出 | 資料 | 什麼時候 |
|---|---|---|---|
| `player:attack` | 甲 | `{ weapon, origin, facing }` | 攻擊動作「揮到」的那一刻。`origin` 和 `facing` 是複製出來的 Vector3 |
| `player:hurt` | 甲 | `{ amount, hp }` | 主角被打 |
| `player:died` | 甲 | `{}` | 主角血量歸零 |
| `monster:hit` | 乙 | `{ monster, damage, multiplier, weapon }` | 怪物被打中 |
| `monster:died` | 乙 | `{ monster }` | 怪物死掉 |
| `game:won` | 乙 | `{}` | 全部怪物打倒 |
| `game:lost` | 乙 | `{}` | 主角死掉後 |
| `weapon:added` | 丙 | `{ weapon }` | 身上多了一把武器 |
| `weapon:changed` | 丙 | `{ weapon }` | 手上的武器換了 |
| `weapon:broken` | 丙 | `{ weapon }` | 武器用壞了 |
| `weapon:upgraded` | 丙 | `{ weapon }` | 武器從平面圖變成立體模型 |
| `forge:open`、`forge:close` | 丙 | `{}` | 鍛造台開關 |

## 一次攻擊的完整流程

1. 玩家按 J。甲檢查主角沒有在攻擊中，取得 `game.inventory.current`，呼叫 `playAction('attack_' + weapon.attackStyle)`。
2. 動作揮到的那一刻，甲發出 `player:attack`。
3. 乙收到後判斷打到哪些怪，用 `calcDamage` 算傷害、扣血，發出 `monster:hit`，怪死了發出 `monster:died`。
4. 丙收到 `player:attack` 後扣武器的耐久，壞了就發出 `weapon:broken` 並換下一把。

怪物打主角：乙判斷打到時呼叫 `game.player.takeDamage(amount)`，其餘由甲處理。

## 沒有對方的東西時怎麼測

現在的起始版本三塊都能跑，所以直接跑整個遊戲就能測。在瀏覽器主控台可以用 `game` 查看和修改狀態，例如：

```js
game.monsters[0].hp
game.player.position.set(5, 0, -3)
game.inventory.select(2)
```
