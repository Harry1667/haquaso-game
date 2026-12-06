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
- Y 軸朝上。地面高度不再固定是 0：場景是一座山，四層平台一層比一層高，用 `game.world.groundHeight(x, z)` 查。
- 模型的正面朝 +Z。轉向用 `object3D.rotation.y = Math.atan2(方向.x, 方向.z)`。
- 每一層平台本身是平的（同一層裡高度都一樣），層與層之間用石階、坡道連接。詳見下面「山與關卡」。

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
| Space | 跳；在空中按住＝滑翔（手上拿滑翔道具時） | 甲 |
| Shift | 翻滾（閃避） | 甲 |
| 1 到 8 | 換武器 | 丙 |
| 滑鼠滾輪 | 換武器：往下＝下一把、往上＝上一把，頭尾循環（`world/wheel-select.js` 呼叫 `inventory.select`；暫停、鍛造面板開著、開場中不切） | 甲 |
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
player.grounded     // 是否站在地上（跳、掉落、滑翔時是 false）
player.zone         // 目前所在的那一層（game.world.zones 裡的物件），在石階上時是上一次所在的層
player.playAction(name)   // 播動作，回傳動作長度（秒）
player.takeDamage(amount) // 扣血。乙的怪物打到主角時呼叫
```

**自動鎖定（12/6 新增，`world/auto-lock.js`）**：同一層、9 公尺內、已經注意到主角（`monster.state` 不是 `idle`／`return`）的怪，world 會自動設成 `player.lockTarget`（發 `lock:auto`）；自動鎖定的目標離開 12 公尺、死亡、或主角換成彈跳／滑翔道具時自動解除。Tab 照舊可以換下一隻或解除；手動解除後，當時範圍內的怪在離開 10.5 公尺或死亡前不會再被自動鎖定。站在還沒過的岩壁、斷崖 6 公尺內不自動鎖定。`lockTarget` 的意義不變（鎖定的怪物物件或 null）。

`playAction` 要支援的名稱（定義在 `core/rules.js` 的 `PLAYER_ACTIONS`）：

`idle`、`run`、`attack_smash`、`attack_slash`、`attack_shoot`、`attack_magic`、`hit`、`die`、`roll`、`jump`、`fall`、`glide`、`climb`、`fly`

手上武器的擺放約定：武器的握柄在原點，武器本體沿著 +Y 往上延伸。甲要讓 `handSlot` 的原點在手掌心，+Y 是武器指向的方向。

## game.world（甲提供）：山與關卡

```js
game.world.groundHeight(x, z) // 那個位置的地面高度；沒有地面（懸崖外、斷崖中間）回傳 -Infinity
game.world.obstacles          // [{ x, z, r }]，樹和石頭。乙的怪物移動時要避開
game.world.zones              // 四層平台，由下到上，見下
game.world.forges             // 鍛造爐，見下
game.world.gates              // 擋路的關卡，見下
game.world.radius             // 舊欄位，保留相容：目前所在那一層的半徑
game.world.guideTarget        // 唯讀（12/6 新增）：目前光柱指的地方 { kind: 'forge' | 'gate' | 'entry' | 'boss' | null, position }
```

**四層平台 `zones`**（每一層是平的圓形或近似圓形平台）：

```js
zone.id       // 'tier1' | 'tier2' | 'tier3' | 'tier4'
zone.name     // '山腳草地' | '橘樹林' | '遺跡' | '山頂'
zone.center   // { x, y, z }，y 就是這一層的地面高度
zone.radius   // 怪物可以活動的半徑（已經扣掉邊緣，怪物待在裡面不會掉下去）
zone.spawns   // [{ x, z }]，至少 4 個，怪物的出生點，都在這一層上、離入口 6 公尺以上
```

**鍛造爐 `forges`**：`{ id, x, y, z, zone, need }`。`need` 是這座爐子旁邊的關卡需要的東西：`'smash' | 'bounce' | 'glide' | null`。丙只在主角離某座爐子 3.5 公尺內才讓鍛造台打開，並把 `need` 當成提示。

**關卡 `gates`**：`{ id, need, position, open }`。全部由甲負責做出來、擋路、打開：

| 位置 | 擋路的東西 | `need` | 怎麼過 |
|---|---|---|---|
| 第一層往第二層 | 裂開的大岩石擋住石階 | `smash` | 用敲擊武器打它（收到 `player:attack`、`weapon.attackStyle === 'smash'`、距離夠近），打 3 下碎掉。其他攻擊方式打上去要有「沒用」的回饋 |
| 第二層往第三層 | 一道 4 公尺高的岩壁，沒有階梯 | `bounce` | 手上拿彈跳道具時跳躍高度變成約 5 公尺 |
| 第三層往山頂 | 10 公尺寬的斷崖 | `glide` | 手上拿滑翔道具，跳出去後按住 Space 緩降飄過去 |

主角掉出平台或掉進斷崖：甲把他放回掉下去之前最後站的地方，扣 10 點血。

網址帶 `?tier=2`（或 3、4）時，甲讓主角直接從那一層的入口開始，前面的關卡視為已打開。測試用。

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
monster.zone      // 這隻怪屬於哪一層（zone 物件）。怪物只在自己那一層活動，position.y 等於 zone.center.y
```

怪物分層出現：收到 `zone:entered` 才生出那一層的怪，不要一開始全部放在場上。第一層骷髏兵、第二層飛蟲、第三層幽靈、山頂是魔王（`type: 'boss'`）。

死掉的怪留在陣列裡，`alive` 是 `false`。

## game.inventory 與武器（丙提供）

```js
inventory.weapons    // 武器陣列，最多 8 把
inventory.index      // 目前選的是第幾把
inventory.current    // 目前的武器。身上沒有武器時是「拳頭」，永遠不會是 null
inventory.add(weapon)   // 加一把，滿了回傳 false
inventory.select(i)     // 換成第 i 把
inventory.forged     // 這一場鍛造過的全部武器和道具（包含已經用壞的），結算的「神兵圖鑑」用
inventory.use(weapon)   // 用一下。12/6 起武器和道具不會壞：耐久不扣（只有開場送的石鎚 3 下、木棒 30 下會壞）。丙自己會呼叫，別人不用呼叫
```

武器物件：

```js
weapon.id
weapon.name          // 例如「酸雷爆擊錘」
weapon.kind          // 例如「戰錘」，AI 自由決定的文字
weapon.element       // 例如「雷」「火」「水」，AI 自由決定的文字，可能出現沒看過的字
weapon.attackStyle   // 'smash' | 'slash' | 'shoot' | 'magic'，規則只看這個
weapon.attack        // 1 到 10
weapon.durability    // 剩幾下。12/6 起不會減少（`core/rules.js` 的 `WEAPONS_BREAK` 是 false），開場送的石鎚和木棒例外
weapon.maxDurability
weapon.skillName
weapon.imageUrl      // 武器圖（透明背景的 PNG）
weapon.modelUrl      // 立體模型的網址，沒有就是空字串
weapon.is3D          // 立體模型是否已經載入（鍛造後要等二三十秒才會變成 true）
weapon.object3D      // 拿在手上的模型。先是一片貼圖的平面，立體模型好了會自動換上
weapon.use           // 'weapon'（武器）| 'glide'（滑翔道具，例如雨傘、降落傘）| 'bounce'（彈跳道具，例如彈簧、彈跳床）
weapon.mode          // 怎麼拿、怎麼用，見下面「六種用法」
weapon.makeProp()    // 丙提供。回傳一個新的 Object3D：這樣東西「立在地上」的樣子，底部在原點。放置型最寬 1.8 公尺，攀爬型高 5 公尺（userData.height 是實際高度）
weapon.item          // 原本的物品名稱，例如「折疊雨傘」。結算畫面用
weapon.effect        // 特殊效果，見下面「特殊效果」。一般武器是空字串
```

## 六種用法（weapon.mode）

玩家畫什麼都可以，但東西在遊戲裡的用法只有這六種。AI 讀圖時選一種，行為和動作都是事先做好的，生成的模型只是外觀。

| `use` | `mode` | 例子 | 放在哪裡（誰負責） | 怎麼運作（甲負責） |
|---|---|---|---|---|
| weapon | grip | 劍、錘、杖 | 手握底端（丙） | 攻擊 |
| weapon | palm | 手裡劍、書、球 | 手掌，東西露在手的外側（丙） | 攻擊 |
| glide | overhead | 雨傘、降落傘 | 手上，滑翔時舉在頭頂（甲） | 空中按住 Space 滑翔 |
| glide | back | 翅膀、披風 | `player.backSlot`（丙掛上去） | 同上 |
| bounce | grip | 彈簧鞋 | 手上（丙） | 拿著時跳躍高度約 5 公尺 |
| bounce | place | 跳床、彈簧墊 | 平常拿在手上；按攻擊鍵時甲用 `weapon.makeProp()` 放在主角前方 1.2 公尺的地上 | 踩上去被彈高約 6 公尺。一把道具同時只有一個放在場上，再按一次會移到新位置。每彈一次發 `item:used` |
| bounce | climb | 梯子、繩梯 | 平常拿在手上；面對岩壁 2.5 公尺內按攻擊鍵時，甲用 `weapon.makeProp()` 把它斜靠在岩壁上 | 走到梯子前按住前進就往上爬（播 `climb`），到頂自動站上去。架設時發一次 `item:used` |
| bounce | back | 火箭、氣球 | `player.backSlot`（丙掛上去） | 按住 Space 往上升（約 4 公尺/秒，最多 2.2 秒，落地後才能再用，播 `fly`），可以水平移動。每次起飛發 `item:used` |

- 放置型、攀爬型的道具被選取時，按攻擊鍵是「使用道具」，不發 `player:attack`。
- `player.backSlot`：甲提供，掛在主角上背部的節點，+Y 朝上、+Z 朝背後，一單位是一公尺。丙會把背負型道具的模型放在它底下。
- 主角動作多兩個：`climb`（攀爬，可循環）、`fly`（背著東西上升，可循環）。

## 特殊效果（weapon.effect，12/5 新增）

有填 `effect` 的東西不是一般的武器。`use` 一律是 `'weapon'`、`mode` 一律是 `'palm'`，所以甲不用改：照常播攻擊動作、發 `player:attack`，後面由乙的 `combat/effects.js` 接手。圖示、名稱、可用次數在 `core/rules.js`（`EFFECT_ICON`、`EFFECT_LABEL`、`EFFECT_DURABILITY`、`EFFECT_TIP`、`healAmount`、`GUARD_RATIO`）。

| `effect` | 例子 | `attackStyle`（決定主角動作） | 行為（乙負責） | 可用次數 |
|---|---|---|---|---|
| `explode` | 炸彈、鞭炮 | shoot（丟） | 拋物線丟出去，落地或打到怪就爆炸，半徑 3.2 公尺內的怪各吃一次傷害 | 4 |
| `burn` | 燃燒瓶、油燈 | shoot | 落地留一片半徑 2.4 公尺的火 4.5 秒，站在裡面的怪每秒扣 2 | 4 |
| `pull` | 黑洞、吸塵器 | magic（施法） | 飛 7 公尺或打到怪就張開，2.6 秒內把 6 公尺內的怪吸到中心（魔王吸不動），結束時中心的怪吃一次傷害 | 3 |
| `dud` | 紙團、瓶蓋 | shoot | 丟得出去，沒有傷害，怪頭上冒一句話。`attack` 是 0 | 6 |
| `trap` | 香蕉皮、圖釘 | shoot | 丟在地上，怪踩到會滑倒（定住 1.8 秒、魔王 0.9 秒）並扣 `attack` 的血。場上最多 3 個 | 3 |
| `heal` | 便當、飲料 | magic | 按攻擊鍵吃掉，回復 `healAmount(weapon)`（10 + attack × 4）。不發射、不打怪 | 2 |
| `guard` | 鍋蓋、盾 | smash（盾擊） | 拿在手上時，正面 80 度內來的攻擊只受 20% 傷害，每擋一次乙發 `player:blocked`，丙扣一點耐久。攻擊鍵是普通的敲擊 | 8 |

測試：網址帶 `?dev=2&skip=1` 會給七種特殊效果各一個加一把錘子。

## 軟的武器（weapon.soft，12/6 新增）

種類名稱裡有「鞭、鏈、流星錘、連枷、繩…」的握柄型武器，`weapon.soft` 會是 `'whip'`、`'chain'` 或 `'flail'`（其餘是空字串）。丙在 `forge/soft.js` 沿著長軸幫模型（或平面圖）長一串骨頭，每一格模擬甩動，甲、乙不用處理外觀。這類武器全長 1.9 公尺，`weapon.reach` 是 1.2：乙的近戰距離要加上 `weapon.reach || 0`。攻擊方式照舊（鞭子、鎖鏈是 slash，流星錘是 smash）。伺服器畫這類武器時會要求畫成拉直的。

測試：網址帶 `?dev=3&skip=1`。

## 規則（core/rules.js）

```js
import { calcDamage, ATTACK_STYLES, STYLE_LABEL, MELEE_STYLES } from '../core/rules.js';
const { damage, multiplier } = calcDamage(weapon, monster);
```

- 傷害 = 武器攻擊力 × 倍率。打中弱點 2 倍，被抵抗 0.5 倍，其他 1 倍。
- `smash`、`slash` 是近戰，`shoot`、`magic` 是遠程。
- **武器和道具不會壞**（12/6 隊長決定，`WEAPONS_BREAK = false`）：`durability` 欄位還在但不再減少，消耗品（爆裂彈、補給品…）也用不完，武器欄不顯示耐久條。例外只有開場送的兩把（`weapon.breakable` 是 true）：「快碎掉的石鎚」打中 3 下就碎（剛好敲得開第一層的裂石），「路邊撿的木棒」照原本打中 30 下會壞；壞掉時照舊發 `weapon:broken`。鍛造出來的都不會再發 `weapon:broken`。
- 道具（`use` 不是 `'weapon'`）也能拿來打，但攻擊力固定是 1。

- **卡關保險**（丙，`forge/rescue.js`，12/6）：主角在還沒過的關卡那一層累計待滿 60 秒（暫停不算）、而且身上沒有能過這一關的東西時，丙自動送一個（第一層鎚子、第二層背負型火箭、第三層滑翔傘），照常發 `weapon:added`、`weapon:changed`。每一層最多一次。只讀 `player.zone`、`world.zones`、`world.gates[i].open`。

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
| `monster:launched` | 乙 | `{ monster }` | 小怪被最後一擊轟飛（與 `monster:died` 同一格；魔王不會發） |
| `monster:landed` | 乙 | `{ monster }` | 被轟飛的小怪落地彈起（飛出平台外就不會發） |
| `monster:exploded` | 乙 | `{ monster }` | 被轟飛的小怪炸成碎塊，之後 `gone` 為 true、從場景移除 |
| `combat:combo` | 乙 | `{ count }` | 連擊數變了：每命中一下加一；約 2.5 秒沒命中或主角復活時歸零（count 為 0） |
| `combat:cleared` | 乙 | `{ zone }` | 這一層最後一隻小怪被打死（比同一擊的 `monster:died` 早發）；之後約 0.55 秒 `game.combatTimeScale` 是 0.25（只放慢乙的怪物與特效，主角與鏡頭照常），平常是 1 |
| `game:won` | 乙 | `{}` | 魔王被打倒 |
| `zone:entered` | 甲 | `{ zone }` | 主角第一次踏上某一層（每層只發一次；開場時第一層也會發） |
| `gate:opened` | 甲 | `{ gate }` | 關卡被打開（岩石碎掉）或被通過 |
| `gate:hit` | 甲 | `{ gate, weapon }` | 用對的武器敲了裂石一下（還沒碎也會發）。丙收到後扣耐久 |
| `item:used` | 甲 | `{ weapon }` | 主角用了一次道具（用滑翔道具飄了一次、用彈跳道具跳了一次）。丙收到後扣耐久 |
| `player:fell` | 甲 | `{}` | 主角掉下去被放回原處 |
| `player:revived` | 甲 | `{ zone }` | 主角受到致命傷，在這一層的紀錄點復活、血量回滿（不限次數，所以平常不會發 `player:died`） |
| `player:falling` | 甲 | `{}` | 主角確定會掉到底、開始往下掉的那一刻（每次墜落一次，音效用來播大叫） |
| `lock:auto` | 甲 | `{ monster }` | world 自動鎖定了一隻怪（玩家沒按 Tab） |
| `lesson:roll` | 甲 | `{ phase: 'start' \| 'rolled' \| 'timeout' }` | 翻滾教學（整場一次）：怪物第一次出招打得到主角時 world 把 `game.paused` 設成 true、亮出 Shift 鍵帽；玩家按翻滾或最多 4 秒後解除 |
| `player:blocked` | 乙 | `{ weapon, monster, amount, reduced }` | 盾牌擋下一次攻擊。丙收到後扣耐久 |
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
4. 丙收到後記一次使用；12/6 起一般武器不扣耐久、不會壞（只有開場送的石鎚、木棒會壞，壞了發 `weapon:broken` 並換下一把）。

怪物打主角：乙判斷打到時呼叫 `game.player.takeDamage(amount)`，其餘由甲處理。

## 沒有對方的東西時怎麼測

現在的起始版本三塊都能跑，所以直接跑整個遊戲就能測。在瀏覽器主控台可以用 `game` 查看和修改狀態，例如：

```js
game.monsters[0].hp
game.player.position.set(5, 0, -3)
game.inventory.select(2)
```


## 鍛造進度事件（給過場、音效用）

`forge:stage`，內容 `{ stage, info?, weapon? }`：

| stage | 什麼時候 | 附帶 |
|---|---|---|
| `reading` | 玩家送出照片或圖，AI 正在看（約 3–6 秒） | 無 |
| `drawing` | AI 已經決定是什麼，正在畫武器圖（約 10–25 秒） | `info`（`weapon_name`、`element`、`attack_style`、`use`、`mode`、`skill_name` 等） |
| `done` | 武器已放進武器欄 | `info`、`weapon` |
| `failed` | 失敗或畫面裡沒東西 | 無 |

武器的屬性在 `weapon.element`（中文字，例如 火、水、雷、風、草、鋼、冰、魔法，AI 也可能給別的字）。


## 鏡頭操作（world，12/5 重做）

移動永遠以當下鏡頭方向為準。點遊戲畫面會鎖定滑鼠指標，之後移動滑鼠轉鏡頭，Esc 放開；鎖定時點不到介面，用 1–8 換武器、F 鍛造。`C` 把鏡頭轉回主角背後（`R` 保留給乙的重新開始）。鍛造台打開、勝利、失敗、主角死亡、或暫停超過 0.5 秒時 world 會自動放開指標；新的需要游標但不暫停的介面要通知甲。手機：左搖桿移動，右半邊空白處拖曳轉鏡頭。
