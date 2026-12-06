# 給 AI 助手的工作說明

你正在幫一位隊員開發黑客松作品。**動手之前，先做這三件事：**

1. 問使用者：「你負責哪一塊？甲（世界與操作）、乙（戰鬥與怪物）、還是丙（鍛造與武器）？」使用者已經說了就不用再問。
2. 讀 `docs/CONTRACT.md`（三塊之間的約定，全部讀完）。
3. 讀你那一塊的任務單：甲讀 `docs/ROLE-A-world.md`，乙讀 `docs/ROLE-B-combat.md`，丙讀 `docs/ROLE-C-forge.md`。

然後照任務單的順序，從第一項開始做。

## 隊長的決定（2026-12-06 04:20，跟下面的任務單衝突時以這裡為準）

- **處決分鏡（finisher）已經拿掉，這是 Harry 的決定。** 擊殺畫面回到原本那一套（定格、速度線、斬擊線、「擊破！」大字），在 main 的 `df17fbb`。
  - `public/src/combat/killcam.js` 以 main 的版本為準。合併有衝突時，這個檔一律用 main 的。
  - `finisher.js`、`finisher-profiles.js`、`boss-finisher.js`、`boss-melee-finisher.js`、`boss-ranged-finisher.js` 留在 repo 但不再被載入。不要再改它們，也不要把它們接回 killcam。
  - 專門驗處決分鏡的檢查腳本會失敗，這是預期的。可以略過或刪掉，不要為了讓它通過把分鏡接回來。
- **Esc 暫停已經做好**（`public/src/core/pause.js`），不要另外再做一套。`game.paused` 照舊讀寫即可：它現在是「別的模組設的值，或玩家按了暫停」。玩家暫停時 `game.userPaused` 是 true，並會發出 `game:paused`、`game:resumed` 事件。
- 開工前先 `git fetch origin && git merge origin/main`，手上有還沒提交的處決分鏡改動就丟掉（`git checkout -- <檔案>`），其他改動先提交再合併。


### 06:35 追加（隊長 Harry 決定）
- **復活不限次數**：致命傷一律在這一層的紀錄點復活、血量回滿，發 `player:revived`（已寫進 CONTRACT）；平常不會再發 `player:died`，失敗結算畫面等於停用。
- **鍛造面板要在一個畫面看完**：`forge/forge.css` 最後一段壓縮了間距，畫布高度跟著視窗縮；結果卡片在寬螢幕改成左圖右文兩欄。
- **第一層的關卡提示不再把道具硬做成鈍器**：`server.js` 的 `NEED_TEXT.smash` 加了例外，梯子、彈簧、降落傘這類東西照樣做成道具。
- Ethan 的遺跡、橋、山頂場地（a-world 到 `ccfff25`）已合併。

### 06:40 追加（隊長 Harry 決定）
- **`b-combat` 上 04:18 之後的三個提交不合進 main**（彈簧音效 `5e5e0df`、`66ce302`、暫停時音訊淡出 `6907b9c`）。要繼續做請從最新的 origin/main 開新分支，不要把這三個提交再帶回來；舊分支留著不用刪。
- 鍛造武器預設耐久 20 → 45，特殊道具大致加倍（`core/rules.js`）。
- 掉下山的大叫聲試過、效果不好，已拿掉，隊長決定不做。`world/index.js` 仍會發 `player:falling`（已寫進 CONTRACT），目前沒有人接。
- 進入某一層時，下一層的怪會先生成（`combat/index.js` 的 zone:entered），不在同一層的怪只待機。
- 命中再疊中頻敲裂聲、擊殺疊碎裂聲；鍛造完成的粒子加倍、閃光與衝擊波加強（`forge/panel.js`）。

### 打擊感加重（06:10 追加，隊長 Harry 要求）
- 畫面（`combat/index.js` 的 playHitFx、screenFlash）：一般命中也有 0.035 秒停頓、光環、白色火花與命中閃光；弱點命中停頓 0.07 → 0.11 秒，粒子、震動、光環都放大。
- 聲音（新檔 `audio/impact.js` 加三個 `assets/impact-*.mp3`）：一般命中疊重拳、弱點疊暴擊、擊殺疊爆裂。合併時這幾段請保留。

### 配樂（05:30 追加，隊長 Harry 決定）
- 戰鬥曲不用了（太激昂、切換突兀）：`audio/music-manifest.js` 只留 explore 與 boss；遇到小怪照播探索曲（`audio/index.js` 的 playTrack 把 combat 對應到 explore）。不要把戰鬥曲加回去。
- 探索曲改用 `assets/music-explore-slow.mp3`（原曲放慢成 0.85 倍、音高不變，ffmpeg atempo）。
- 換曲淡入淡出 0.25 → 2 秒；配樂預設音量 100 → 60（玩家調過滑桿的照他存的值）。
- 因此 `audio-check`、`music-check`、`music-loop-check`、`music-tracks-check`、`utility-world-check` 五支檢查會卡在舊數字（0.25 秒、0.45、三首曲目），是預期的；有空請把檢查裡的期望值改成新的，不要把程式改回去。

### 08:10 追加（隊長 Harry 決定）
- **甲（Ethan 這邊）改程式的範圍全部打開**：下面鐵則 1「只改自己的資料夾」、鐵則 2「不要改共用檔案」對甲不再適用，甲可以改整個專案（含 `combat/`、`audio/`、`forge/`、`core/`、`server.js`、`public/index.html`、`main.js`）。乙、丙看到甲改了自己的檔案是預期中的事；甲改了 `world/` 以外的檔案會在「給隊長.md」寫一行。

## 這個專案是什麼

一款網頁上的第三人稱 3D 動作遊戲。玩家用鏡頭拍一樣現實物品，或在螢幕上畫一把武器，AI 把它鍛造成遊戲裡的武器。怪物各有弱點，玩家要造出對的武器才打得贏。

- 比賽：主要主題是「網頁遊戲」，附加主題是 Picture This（影像 AI）。
- 交件時間：2026-12-06 15:30。時間很緊，**先做出能跑的，再做好看的**。
- 技術：瀏覽器端用 Three.js（ES modules，沒有打包工具），後端是一個 Node.js 檔案。

## 怎麼跑

```bash
npm install
node server.js
```

打開 http://localhost:5180 。需要 Node.js 18 以上。

- 沒有 `.env` 也能跑。只有鍛造（呼叫 AI）需要金鑰，那是丙的工作。
- 模型檢視器：http://localhost:5180/tools/model-viewer.html ，可以看每個模型的樣子、大小和動作名稱。

## 鐵則（違反會讓三個人的程式合不起來）

1. **只改自己資料夾裡的檔案。**
   - 甲：`public/src/world/`
   - 乙：`public/src/combat/`
   - 丙：`public/src/forge/`、`server.js`
2. **不要改共用檔案**：`public/index.html`、`public/src/main.js`、`public/src/core/`、`docs/CONTRACT.md`、`package.json`。需要改的話，停下來告訴使用者，請他找隊長（丙）。
3. **不要 import 別人資料夾的檔案。** 三塊之間只透過 `game` 物件和事件溝通，寫法都在 `docs/CONTRACT.md`。可以 import `../core/` 裡的檔案。
4. **對外介面不能變。** 你可以把自己那塊的內部整個重寫，但 `docs/CONTRACT.md` 寫的屬性、方法、事件，名稱和意義都要維持。
5. **畫面元素放在自己的容器裡**：甲用 `#hud-world`，乙用 `#hud-combat`，丙用 `#hud-forge`。CSS 的 class 名稱加上自己的開頭（`w-`、`c-`、`f-`）。
6. **金鑰絕對不能進 git。** `.env` 已經被忽略，不要把任何金鑰寫進程式碼、文件或提交訊息。
7. **不要加打包工具或框架**（不要 Vite、Webpack、React、TypeScript）。需要 Three.js 的附加功能，用 `three/addons/...` 匯入，已經設定好了。需要新的 npm 套件時先問隊長。
8. **程式碼註解用繁體中文。** 錯誤要印出來或顯示出來，不要悄悄吞掉。用 async/await，不用 callback。
9. **素材只用 CC0 或確定可商用的**，並在 `public/assets/models/CREDITS.md` 補上來源。
10. **不要模仿任何一款特定遊戲的角色、名稱、美術或音樂。** 借用玩法機制可以。

## 怎麼交回程式

每個人在自己的分支上工作，隊長負責合併到 `main`：

```bash
git checkout -b a-world      # 甲用 a-world，乙用 b-combat，丙用 c-forge
# ……改程式……
git add -A && git commit -m "說明這次改了什麼"
git push -u origin a-world
```

合併時間（到時間前把能跑的版本推上去，就算沒做完）：

| 時間 | 要達成 |
|---|---|
| 12/5 20:00 | 第一次合併：主角能走、場上有怪、能拿武器打 |
| 12/6 10:00 | 第二次合併，之後不再加新功能 |
| 12/6 12:30 | 全部凍結，只修錯 |

每次合併後，先把 `main` 的新內容拉回自己的分支再繼續：

```bash
git pull origin main
```

## 每次推上去之前要確認

1. `node server.js` 啟動後，http://localhost:5180 能進到遊戲，沒有出現紅色的錯誤畫面。
2. 瀏覽器主控台沒有錯誤。
3. 基本流程還能玩：走路、換武器（1 到 5）、攻擊（J）、打到怪會扣血、按 F 開關鍛造台。
4. `git status` 裡沒有自己資料夾以外的改動。
