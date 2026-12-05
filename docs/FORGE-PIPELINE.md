# 鍛造流程：拍照或畫圖 → 2D 武器圖 → 3D 模型

這份文件說明「玩家給一張圖，變成遊戲裡的武器」每一步在做什麼、程式在哪裡。行號是 2026-12-05 晚上的版本，之後會有小幅移動，用函式名稱搜尋最準。

## 誰負責哪一段（2026-12-05 晚上隊長決定）

- **第 3 步（2D 轉 3D）和第 4 步裡「模型放到手上」的部分由 Ethan 負責**：`server.js` 的 `makeModel3d()`、`/api/model3d` 路由，以及 `public/src/forge/index.js` 的 `setWeaponModel()`、`normalizeModel()`。可以換服務、改參數、改對齊方式。
- 第 0 到 2 步（拍照、讀圖、畫 2D 圖）、快取、限流、武器欄仍由隊長這邊負責。要改這些地方先跟隊長說。
- 對外的約定不能變：`/api/model3d` 收 `{ image, ticket }`、回 `{ model: GLB 的 data URL }`；握柄在原點、本體沿 +Y。
- Ethan 的電腦上已經有 `.env`（兩把金鑰），3D 轉換是打開的。**每轉一個模型 0.10 美元，花的是隊長的額度**，測試時請節制；同一張圖重複測可以先存下 GLB 重複使用。`.env` 不可以 commit、不可以貼到任何地方。
- 做完不要 push，跟隊長說，由隊長合併。

## 整體流程

```
玩家拍照／畫圖（前端）
   │  一張 JPEG 的 data URL
   ▼
① POST /api/forge   讀圖：這是什麼、變成什麼武器（約 6 秒）
   │  回傳武器資料（JSON）
   ▼
② POST /api/draw    畫 2D 武器圖（約 8 到 10 秒）
   │  回傳透明背景 PNG 的 data URL → 武器立刻進武器欄，先用平面圖拿在手上
   ▼
③ POST /api/model3d 把 2D 圖轉成 3D 模型（約 20 到 40 秒，在背景做）
   │  回傳 GLB 的 data URL
   ▼
前端把手上的平面圖換成立體模型
```

三支 API 都在 `server.js`（後端），金鑰只在後端讀取（`.env` 的 `OPENAI_API_KEY` 和 `FAL_KEY`），前端拿不到。前端的流程在 `public/src/forge/panel.js`。

## 第 0 步：取得玩家的圖（前端）

檔案：`public/src/forge/panel.js`

| 做什麼 | 位置 |
|---|---|
| 開鏡頭（優先後鏡頭） | 第 165 到 173 行，`getUserMedia` |
| 拍照 | `shoot()`，第 200 行 |
| 選照片上傳 | `shoot()` 後面的上傳處理，約第 220 行 |
| 手繪畫布送出 | `case 'drawforge'`，第 422 行；畫布本身在「畫布」那一段 |
| 把圖縮小並轉成 JPEG data URL | `toJpegDataUrl()`，第 28 行 |
| 整個鍛造流程（依序呼叫三支 API） | `forge(dataUrl)`，第 236 行 |

## 第 1 步：讀圖（OpenAI 視覺模型）

- 前端：`forge()` 裡 `postJson('/api/forge', { image, hint, need })`
  - `hint`：玩家填的「這是什麼」（可空）
  - `need`：玩家旁邊的鍛造爐需要什麼（`smash`／`bounce`／`glide`／空）
- 後端路由：`server.js` 第 448 行 `/api/forge`
- 核心函式：`forgeWeapon()`，`server.js` 第 133 行
  - 呼叫 `https://api.openai.com/v1/chat/completions`，模型 `VISION_MODEL`（第 18 行），圖片用 `detail: 'low'`，要求回 JSON
  - 規則全部寫在 `SYSTEM_PROMPT`（第 79 行）：怎麼決定武器種類、屬性、攻擊力、攻擊方式、用途
  - `NEED_TEXT`（第 23 行）：鍛造爐的提示換成給 AI 看的話
- 回傳的 JSON：
  ```json
  {"use":"weapon|glide|bounce","item":"折疊雨傘","source":"實物|手繪|看不出來",
   "weapon_name":"暴雨傘聖劍","weapon_kind":"長劍","element":"水",
   "attack_style":"smash|slash|shoot|magic","attack":6,
   "skill_name":"","skill_desc":"","reason":"","design":"給畫師看的設計說明",
   "ticket":"快取憑證，只有實物才有"}
  ```
- `design` 這個欄位很重要：它是下一步畫圖的依據。

## 第 2 步：畫 2D 武器圖（OpenAI 生圖）

- 前端：`forge()` 裡 `postJson('/api/draw', { image, source, item, weapon_kind, element, design, attack_style, use, ticket, style })`
  - 注意：玩家原本的照片（`image`）也一起送，因為是「看著照片重畫」
- 後端路由：`server.js` 第 474 行 `/api/draw`
- 核心函式：
  - `drawWeapon()`，第 252 行：先試「看著照片重畫」，被安全系統擋下時改用純文字畫
  - `requestRedraw()`，第 194 行：`https://api.openai.com/v1/images/edits`，模型 `IMAGE_MODEL`（第 19 行），1024x1024、`quality: 'low'`、`background: 'transparent'`、PNG
  - `requestFromText()`，第 214 行：備案，`/v1/images/generations`
  - `buildPrompt()`，第 230 行：組出畫圖的提示詞。實物和手繪是兩套不同的規則
  - `IMAGE_TAIL`（第 33 行）：構圖要求。**直立、握柄在正下方、置中留白、不畫特效**，這是為了下一步轉 3D
  - `IMAGE_STYLES`（第 37 行）：畫風，目前用 `cel`
- 回傳：`{ image: 'data:image/png;base64,…', ms, fallback }`

## 第 3 步：2D 轉 3D（fal.ai Rodin）

- 前端：`upgrade(weapon, imageUrl, ticket)`，`panel.js` 第 288 行，在背景呼叫 `postJson('/api/model3d', { image, ticket })`，不擋玩家
- 後端路由：`server.js` 第 408 行 `/api/model3d`
- 核心函式：`makeModel3d()`，`server.js` 第 61 行
  - 端點 `MODEL3D_ENDPOINT`（第 60 行）：`https://fal.run/fal-ai/hyper3d/rodin/v2.5/fast`
  - 送出 `{ image_urls: [第 2 步的 PNG], material: 'Shaded', geometry_file_format: 'glb' }`
  - 從回傳的 `model_mesh.url` 下載 GLB，轉成 data URL 回給前端
  - 每次 0.10 美元
- 回傳：`{ model: 'data:model/gltf-binary;base64,…', bytes, ms }`
- **目前是關閉的**：`.env` 裡有 `MODEL3D_OFF=1`（第 397 行讀取），關閉時 `/api/status` 回 `model3d: false`，前端就不會呼叫。要測試 3D 請把這行拿掉並重啟伺服器。

## 第 4 步：把圖和模型放到主角手上（前端）

檔案：`public/src/forge/index.js`

| 做什麼 | 位置 |
|---|---|
| 鍛造結果變成武器物件、放進武器欄 | `addForgedWeapon()`，第 75 行；`makeWeapon()`，第 115 行 |
| 先放一片貼著武器圖的平面 | `buildWeaponObject()`，第 188 行 |
| 載入 GLB、換掉平面 | `setWeaponModel()`，第 206 行 |
| 把模型縮放、對齊到手上 | `normalizeModel()`，第 222 行 |

擺放約定：握柄在原點、本體沿 +Y 往上。長形武器（高是寬的 1.3 倍以上）全長 1.15 公尺、握在離底端 12% 的位置；其他形狀置中、最大邊 0.6 公尺。常數在第 35 行附近。

## 其他會影響這條流程的東西

- **快取**（`server.js` 第 268 行起）：實物以「物品名稱＋武器種類」為索引，把 2D 圖和 3D 模型存在 `cache/`，下次同樣的東西直接拿出來用。手繪不存。`ticket` 就是用來讀寫快取的憑證。
- **限流**（`LIMITS`，第 311 行）：每個 IP 十分鐘 15 次鍛造、10 個模型；全站每天 1500 次鍛造、30 個模型。
- **省錢開關**：`.env` 的 `MODEL3D_OFF=1`（全站不轉 3D）；網址帶 `?flat=1`（這一次不轉 3D）。
- **沒有金鑰也能開發**：網址帶 `?dev=1` 會直接給測試武器，不呼叫任何 AI。

## 怎麼單獨測試

伺服器跑起來之後（`node server.js`，需要 `.env` 裡有金鑰）：

```bash
# ① 讀圖
curl -s localhost:5180/api/forge -H 'Content-Type: application/json' \
  -d "{\"image\":\"data:image/jpeg;base64,$(base64 -i photo.jpg)\"}"
```

②、③ 要把上一步的結果帶進去，用瀏覽器直接鍛造一次，再看伺服器的輸出（每一步都會印一行：花了幾秒、認成什麼、畫了什麼）最快。

## 目前已知可以改進的地方

- 2D 圖的品質是 `low`，為了速度和成本。
- 3D 模型拿在手上的角度和大小只做了通用的對齊，有些武器（例如很小的苦無）握起來不對。
- 3D 轉換要 20 到 40 秒，這段時間玩家拿的是平面圖。
- 滑翔傘這類「撐開」的道具，直立構圖轉成 3D 的效果還沒驗證。
