# 甲：世界與操作

你負責玩家「在哪裡、怎麼動」：場景、主角、鏡頭。

- 你的資料夾：`public/src/world/`
- 你的畫面容器：`#hud-world`，CSS class 用 `w-` 開頭
- 你的分支：`a-world`
- 先讀：`AGENTS.md`、`docs/CONTRACT.md`

## 現況

`public/src/world/index.js` 是起始版本，已經能跑：一個橘色膠囊當主角，WASD 移動、Q 和 E 轉鏡頭、J 攻擊，樹和石頭是圓錐和石塊。你的工作是把它換成真的。

你可以把 `world/` 裡面整個重寫、拆成多個檔案，但 `docs/CONTRACT.md` 裡 `game.player` 和 `game.world` 的屬性、方法、事件都要維持。

## 任務（照順序做，每做完一項就確認遊戲還能玩，然後 commit）

### 1. 主角換成模型，會待機和跑步

- 模型：`/assets/models/hero/Knight.glb`，用 `GLTFLoader` 載入（`import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'`）。
- 模型原本高 2.47，縮放到約 1.7。
- 用 `THREE.AnimationMixer` 播動作。站著播 `Idle`，移動時播 `Running_A`，切換時用 `crossFadeTo` 讓動作銜接平順。
- 動作的確切名稱請用模型檢視器確認：http://localhost:5180/tools/model-viewer.html

### 2. 接上攻擊、受傷、死亡的動作

`playAction(name)` 的名稱對應到模型的動作，建議這樣對：

| 約定的名稱 | 模型的動作 |
|---|---|
| `idle` | `Idle` |
| `run` | `Running_A` |
| `attack_smash` | `2H_Melee_Attack_Chop` |
| `attack_slash` | `1H_Melee_Attack_Slice_Horizontal` |
| `attack_shoot` | `Throw` |
| `attack_magic` | `Spellcast_Shoot` |
| `hit` | `Hit_A` |
| `die` | `Death_A` |

- `player:attack` 事件要在動作「揮到」的那一刻發出，不是按下按鍵的那一刻。每個攻擊動作各自調一個時間點。
- 攻擊動作播完要回到待機或跑步。死亡動作播完停在最後一格。

### 3. 武器掛到右手

- 把 `player.handSlot` 改成掛在右手骨頭底下。Three.js 載入後骨頭名稱是 `handslotr`（原本的 `handslot.r` 被去掉了點），用 `model.getObjectByName('handslotr')` 取得。
- 約定：`handSlot` 的原點在手掌心，+Y 是武器指向的方向。丙做的武器握柄在原點、本體往 +Y 延伸。掛上去後如果方向不對，在 `handSlot` 上調整旋轉，直到測試武器看起來是握在手上。
- 注意模型有縮放，`handSlot` 底下的武器大小會跟著變。需要的話在 `handSlot` 上用反向的縮放抵銷。

### 4. 鏡頭

- 自動跟在主角背後，移動時平滑跟上，不要瞬間跳。
- Tab 鎖定最近的一隻活著的怪（從 `game.monsters` 找），設定 `player.lockTarget`。再按一次 Tab 換下一隻或解除。鎖定的怪死掉時自動解除。
- 鎖定時主角面向目標，鏡頭把主角和目標都放進畫面。
- 沒有鎖定時，Q、E 或滑鼠右鍵拖曳可以轉鏡頭。
- 鏡頭不要鑽到地面下。

攤位上的評審不一定常玩遊戲，鏡頭要做到「不用管它也能玩」。

### 5. 場景

- 用 `/assets/models/scene/` 的模型擺場景：樹、石頭、木柵欄、石牆、寶箱。
- 這些模型原本很小（樹高 1.2、石頭高 0.07），要放大到合理的大小。
- 樹和石頭要更新到 `game.world.obstacles`（`{ x, z, r }`），主角和怪物才不會穿過去。
- 場地邊緣用柵欄或石牆圍起來，讓玩家看得出邊界。
- 地面可以用純色或簡單的顏色變化，不需要貼圖。

### 6. 卡通風格

- 把模型的材質換成 `THREE.MeshToonMaterial`（保留原本的貼圖和顏色）。
- 描邊可以用 `three/addons/effects/OutlineEffect.js`。要用它來畫畫面時，設定 `game.customRender = () => effect.render(game.scene, game.camera)`，不需要改 `main.js`。
- 描邊如果讓畫面變卡或變醜就不要用，只留卡通材質。

### 7. 有時間再做

- Space 跳、Shift 閃避（模型有 `Jump_*`、`Dodge_*` 動作）。
- 主角被打時閃一下紅色。
- 腳步揚起的小煙塵。

## 保底

時間不夠時，砍的順序是：7 → 6 → 5 的圍牆 → 4 的鎖定。第 1、2、3 項一定要完成。

## 完成的定義

- 主角是模型，會待機、跑步，四種攻擊各有不同動作。
- 手上看得到目前的武器，按 1 到 5 換武器時手上的武器會跟著換。
- 鏡頭不用手動控制也能玩完一場。
- `docs/CONTRACT.md` 的介面都還在，乙和丙的功能沒有壞。
