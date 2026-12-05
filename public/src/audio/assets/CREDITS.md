# 音效來源與處理

以下音效由使用者提供，並明確指定用於本遊戲。來源檔名標示為 ElevenLabs；這些素材不屬於模型目錄的 CC0 聲明，也未在本專案中被重新標示為 CC0。

| 遊戲檔案 | 使用者提供的原始檔名 | 本次處理 |
|---|---|---|
| `boss-victory-extended.mp3` | `ElevenLabs_Level_completion_sound__A_triumphant_orchestral_swell_celebrating_victory.mp3` | 保留起奏、延展和弦本體與殘響、交叉淡接，8 秒；不改音高。 |
| `player-hurt.mp3` | `ElevenLabs_Damage_reaction_sound__A_painful_grunt_or_gasp_as_a_character_takes_a_hit.mp3` | 高低頻整理、輕壓縮與峰值調整；保留時間線，遊戲只輪替播放三段短反應。 |
| `player-defeat.mp3` | `ElevenLabs_Game_over_sound__A_somber,_echoing_tone_that_signifies_the_end_of_the_game.mp3` | 降 2 個半音、速度不變、柔和淡入淡出，約 3.06 秒。 |

原檔維持不變；遊戲使用的衍生檔為 44.1 kHz、立體聲、192 kbps MP3。程序備援背景旋律和其他 Web Audio 合成音效為本專案原創；生成配樂來源另列如下。

## Gemini／AI Studio 協作製作

### 原創彈跳起跳音效

`bounce-launch.mp3`：2026-12-06 依 Gemini 的彈性起跳聲設計建議，在 Google AI Studio 的 Gemini 4 Hydrogen 程式執行功能中設計並驗證 DSP 合成程式。Studio 介面無法匯出該 WAV，因此以其提供的 Python 標準函式庫程式在本機重現，峰值、RMS、DC 與尾端樣本均與 Studio 結果一致，再轉成 192 kbps MP3。這是原創程式合成音效，非 Lyria 音樂生成，也非 TTS 擬聲或取自既有遊戲。

原始 WAV 為單聲道 48 kHz、0.65 秒；峰值 −3.5 dBFS、RMS 約 −17 dBFS。內容包含橡膠壓縮瞬態、帶中高頻泛音的上升彈簧音、短促回彈及金屬／橡膠尾韻，末端 35 ms 淡出；遊戲播放再由音效音量及限幅器控制。

### 三種 Lyria 情境配樂

2026-12-06 依使用者指示，透過 Google Gemini 的「創作音樂」工具實際生成並匯出音訊，由 Lyria 產出。提示要求原創旋律、純器樂、無腳步聲，分別設計行進探索、急迫遇敵與低沉魔王戰。這些不是 CC0 錄音，也不是程式合成器的輸出，不將其重新標示為 CC0。

| 遊戲檔案 | 生成來源檔名 | 本次處理 |
|---|---|---|
| `music-explore.mp3` | `tiptoe_pursuit.mp4` | 擷取行進節奏段、整拍循環、80 ms 接點交叉淡接與響度整理。 |
| `music-combat.mp3` | `breach_point.mp4` | 擷取快節奏戰鬥段、整拍循環、80 ms 接點交叉淡接與響度整理。 |
| `music-boss.mp3` | `the_brass_colossus.mp4` | 擷取低沉魔王戰段、整拍循環、接點交叉淡接與響度整理。 |

使用同一混音匯流排控制音樂音量、受擊讓位與情境切換；檔案不可用時保留原創程序備援配樂。模型資訊：[Lyria](https://deepmind.google/models/lyria/)；生成工具：[Gemini 創作音樂說明](https://support.google.com/gemini/answer/16901237?hl=en)。

## 刀刃與金屬碰撞（CC0）

來源：[20 Sword Sound Effects (Attacks and Clashes)](https://opengameart.org/content/20-sword-sound-effects-attacks-and-clashes)，作者 [StarNinjas](https://opengameart.org/users/starninjas)，授權 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)。官方頁面說明素材由兩把刀相擦錄製，並明列下列兩個下載包；來源與授權於 2026-12-06 核對。

- [攻擊素材包 sword_-_starninjas_1.zip](https://opengameart.org/sites/default/files/sword_-_starninjas_1.zip)
- [碰撞素材包 sword_clash_-_starninjas_0.zip](https://opengameart.org/sites/default/files/sword_clash_-_starninjas_0.zip)

| 遊戲檔案 | 原始檔案 | 本次處理 |
|---|---|---|
| `blade-swing.mp3` | `sword - StarNinjas/sword.3.ogg`、`sword - StarNinjas/sword.1.ogg` | 截取短刃擦，650 Hz 高通與 3.2 kHz 提亮，低音量疊加延後約 50 ms 的高頻刀刃層，短淡入與 120 ms 淡出；解碼約 0.45 秒。 |
| `blade-hit.mp3` | `sword - StarNinjas/sword.6.ogg`、`sword_clash.3.ogg` | 截取金屬切入與短碰撞，900 Hz 高通與 3.6 kHz 提亮，12–15 ms 錯開疊層、輕量 24 / 47 ms 金屬短尾，淡入淡出；0.42 秒。 |
| `blade-block.mp3` | `sword_clash.1.ogg`、`sword_clash.9.ogg` | 兩段刀刃碰撞疊層，700 Hz 高通與 2.5 kHz 提亮，18–23 ms 錯開、31 / 67 ms 短尾，220 ms 淡出；0.60 秒。 |

以上三檔皆使用浮點中間檔處理，峰值依 MP3 解碼結果調整至約 −3 dBFS，輸出為 44.1 kHz、立體聲、192 kbps MP3；沒有加入肉體拍擊或低頻撞擊素材。CC0 素材與上方使用者提供素材的授權分別記錄。

## 怪物受擊（CC0）

以下來源的官方頁面與下載連結於 2026-12-06 核對，均標示 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)：

- [Bones 2](https://opengameart.org/content/bones-2)，作者 [AntumDeluge](https://opengameart.org/users/antumdeluge)。下載：[bones-2.wav](https://opengameart.org/sites/default/files/bones-2.wav)。
- [80 CC0 creature SFX](https://opengameart.org/content/80-cc0-creature-sfx)，作者 [rubberduck](https://opengameart.org/users/rubberduck)。下載：[80-CC0-creature-SFX_0.zip](https://opengameart.org/sites/default/files/80-CC0-creature-SFX_0.zip)。
- [80 CC0 creture SFX #2](https://opengameart.org/content/80-cc0-creture-sfx-2)，作者 [rubberduck](https://opengameart.org/users/rubberduck)。下載：[80-CC0-creature-sfx-2.zip](https://opengameart.org/sites/default/files/80-CC0-creature-sfx-2.zip)。

| 遊戲檔案 | 原始檔案 | 本次處理 |
|---|---|---|
| `monster-skeleton.mp3` | AntumDeluge：`bones-2.wav` | 截取乾脆骨響段，450 Hz 高通、2.1 kHz 提亮、輕壓縮與 21 / 45 ms 短回響，淡入淡出；0.46 秒。 |
| `monster-flyer.mp3` | rubberduck 第二包：`bug_05.ogg`、`bug_08.ogg` | 蟲聲分層，主層以 120% 速率升調，1.4 kHz 高通與 32 Hz 小幅振幅調變、約 65 ms 錯開副層，短淡入淡出；約 0.34 秒。 |
| `monster-ghost.mp3` | rubberduck 第一包：`breath.ogg`；第二包：`breath_02.ogg` | 兩段氣聲分層，分別以 84% / 80% 速率降調拉長，頻段分離與 37 / 79 ms 短回響，240 ms 淡出；0.62 秒。 |
| `monster-blob.mp3` | rubberduck 第二包：`slime_07.ogg`；第一包：`burble_02.ogg` | 黏液與冒泡分層，主層略降調、90 Hz 高通、2.8 kHz 低通及 700 Hz 共鳴提亮，短淡入淡出；0.43 秒。 |
| `monster-boss.mp3` | rubberduck 第二包：`roar_04.ogg`；第一包：`roar_01.ogg` | 兩段短吼分層，以 78% / 65% 速率降調拉長，55 Hz 高通、低通整理、180 Hz 提亮與輕壓縮，200 ms 淡出；約 0.68 秒。 |

五種怪物使用各自的來源與處理配方，未使用或變調上方玩家 ElevenLabs 受擊素材。成品經浮點處理並校正 MP3 解碼峰值至約 −3.5 dBFS，輸出為 44.1 kHz、立體聲、192 kbps MP3。

## 武器材質命中（CC0 錄音與本專案原創合成）

新增錄音來源的官方頁面、作者、[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) 授權與下載連結於 2026-12-06 核對：

- [100 CC0 metal and wood SFX](https://opengameart.org/content/100-cc0-metal-and-wood-sfx)，作者 [rubberduck](https://opengameart.org/users/rubberduck)。下載：[100-CC0-wood-metal-SFX.zip](https://opengameart.org/sites/default/files/100-CC0-wood-metal-SFX.zip)。
- [Metal Impact Sounds](https://opengameart.org/content/metal-impact-sounds)，作者 [BMacZero / Brian MacIntosh](https://opengameart.org/users/bmaczero)。使用檔案：[bong1.wav](https://opengameart.org/sites/default/files/bong1.wav)、[clink1_0.wav](https://opengameart.org/sites/default/files/clink1_0.wav)、[clink2.wav](https://opengameart.org/sites/default/files/clink2.wav)。
- 投擲刃另使用上方 StarNinjas 的 CC0 `sword.3.ogg`，來源與下載包見「刀刃與金屬碰撞」。

| 遊戲檔案 | 原始素材／原創層 | 本次處理 |
|---|---|---|
| `hammer-impact.mp3` | rubberduck：`hammer_01.ogg`；BMacZero：`bong1.wav`；本專案原創低頻重量層 | 真錘擊與硬金屬共鳴分別以 72% / 66% 速率降調，頻段整理、輕壓縮；疊加 74 / 112 / 187 Hz 短衰減模態與少量原創低頻噪聲，尾端 190 ms 淡出；0.65 秒。 |
| `bow-impact.mp3` | rubberduck：`wood_hit_04.ogg`、`wood_cracking_04.ogg`；本專案原創短弦層 | 木敲、木裂分頻並微量錯開；疊加 720 / 1440 / 2170 Hz 短弦共鳴，快速起音及 100 ms 淡出；0.32 秒。 |
| `gun-impact.mp3` | rubberduck：`metal_hit_01.ogg`；BMacZero：`clink2.wav` | 截取銳利金屬彈著，950 Hz 高通、3.8 kHz 提亮，6–8 ms 錯開高頻副層，短淡入淡出；0.29 秒。 |
| `throw-impact.mp3` | StarNinjas：`sword.3.ogg`；BMacZero：`clink1_0.wav` | 刀刃入點以 108% 速率略升調，疊加錯開的金屬碰撞與輕量 29 ms 短尾，頻段整理、淡入淡出；0.38 秒。 |
| `magic-impact.mp3` | 本專案原創玻璃能量層；BMacZero：`clink2.wav` | 使用 740 / 1187 / 2134 / 3475 / 5120 Hz 非整數倍共鳴與獨立衰減，疊少量高通金屬瞬態、37 / 73 ms 短尾及 200 ms 淡出；0.62 秒。 |

原創重量、短弦與玻璃能量層由數學振盪器、獨立包絡與固定種子噪聲合成，不取用既有遊戲音樂、角色語音或玩家受擊檔。上述五檔經浮點混音並依 MP3 解碼結果校正峰值至約 −3.2 dBFS，皆為 44.1 kHz、立體聲、192 kbps MP3。
