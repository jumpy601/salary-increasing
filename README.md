# 研究賺錢

台灣可用、全球可申請、支援 PayPal 的**使用者研究有償平台**清單。
Instagram 風格的 PWA，可依難度、報酬、期望值排序，並標示特殊門檻。

## 功能

- **首頁**
  - **機會地圖**：橫軸難度、縱軸預估時薪、圓越大通過率越高。點圓圈看平台，按「看卡片」直接跳過去；上方篩選會讓不符合的圓變淡
  - 每個平台一張貼文卡：難度與通過率用分段條、時薪用共同刻度的範圍條、門檻用「圖示＋短字」標籤。任務說明、小撇步、來源收在「詳細資訊」，預設不展開
  - 限動圈快速篩選（新手友善、高報酬、有特殊門檻、中文可用），可切換三種排序
- **比較**：預估時薪範圍圖（可切換成表格），每列附難度與通過率
- **準備**：申請前檢查清單與進度環
- **我的**：記錄各平台狀態（未開始 → 已註冊 → 篩選中 → 已接案 → 已提領），以進度管線呈現，只存在本機

難度、通過率、時薪都是估計值，圖上已標註。地圖與範圍圖只用單一色系表達大小，不用顏色區分平台。

## 點卡片跳到原網站

點卡片的主視覺或藍色按鈕，會另開視窗前往該平台：

| 類型 | 平台 | 前往 |
|---|---|---|
| 公開任務頁（不用登入） | uTest、User Interviews、Respondent | 該平台的公開案源列表 |
| 需登入才有案源 | UserTesting、Userfeel、PlaybookUX、UserCrowd、Prolific | 註冊頁（PlaybookUX 另附登入連結） |

**無法深連結到單一案子**：這些平台的案子多在登入後才出現，每個人看到的也不同。
網址設定在 `data.json` 的 `tasks_url`（公開任務頁）、`signup_url`、`login_url`。有 `tasks_url` 就優先前往它。
每週檢查會逐一測試這些連結，失效時卡片底部會出現 ⚠ 警示。

## 如何看待資料（請先讀）

| 欄位 | 來源 | 可信度 |
|---|---|---|
| 報酬、任務類型、門檻 | 人工整理，來自網路搜尋資料 | **尚未逐一對官方頁面驗證** |
| `difficulty`、`pass_chance` | 主觀估計 | 非官方數據，只用來排序 |
| 期望值 | 預估時薪中位數 × 通過率／5 | 粗估，僅供比較 |
| `checks` | 自動檢查（每個連結可否連線、官網是否提及 PayPal） | 機器產生 |
| `unverified` | 尚未確認的說法，顯示在卡片底部「待查證」 | 逐項查證後再移除 |

**自動更新只做「檢查」，不改報酬數字。** 這些平台的案源多在登入後才看得到，爬取通常違反服務條款，網頁文字也不穩定，自動改寫容易寫錯。
`scripts/refresh.mjs` 只記錄公開頁面的連線狀態，被網站擋住（403/429/503）會標為 `blocked`，不代表網站失效。
報酬與門檻請你定期對照官方頁面，更新 `data.json`。

## 自動更新

`.github/workflows/refresh.yml` 每週一（台灣時間 11:17）執行檢查，有變動才提交 `data.json`。也可在 GitHub 的 Actions 頁手動執行。

本機執行：

```bash
node scripts/refresh.mjs          # Node 18+
```

## 部署

1. 合併到預設分支
2. GitHub → Settings → Pages → Source 選 `Deploy from a branch`，分支選 `main`、資料夾 `/ (root)`
3. 用手機開啟網址，加入主畫面即可當 App 使用

本機預覽：`python3 -m http.server 8801`，開 http://localhost:8801

## 結構

```
index.html / styles.css / app.js   介面
data.json                          平台資料（唯一資料來源）
manifest.webmanifest / sw.js       PWA（可離線）
icons/                             圖示
scripts/refresh.mjs                公開頁面檢查
.github/workflows/refresh.yml      每週排程
```

## 新增平台

在 `data.json` 的 `platforms` 加一筆即可，欄位照現有平台填寫。`thresholds` 的值要對應 `threshold_types`。

## App 圖示

原圖存放在 `docs/assets/app-icon-source.png`（滿版方形，不需補角、擦 logo 或調色）。
產生各尺寸（`icons/` 內四個檔案）的方式：

```bash
python3 make_icon.py sizes docs/assets/app-icon-source.png icons/
# 產生 apple-touch-icon.png(180)、icon-192.png、icon-512.png、icon-maskable-512.png
# 本專案的 maskable 檔名為 icons/maskable-512.png
```

換圖示後請遞增 `sw.js` 的 `VERSION`。iPhone 已加入主畫面的圖示通常不會自動更新，需刪除後從 Safari 重新「加入主畫面」。
