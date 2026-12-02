# 相遇｜本地前後端串接


## 開發人員 (Developers)

- [鄧宇馨](https://github.com/username1)
- [彭逸姍](https://github.com/CrystalPeng13)
- [吳思聯](https://github.com/username3)

## 啟動

在專案資料夾執行：

```powershell
npm.cmd start
```

如果 PowerShell 仍然擋住 npm，也可以直接執行：

```powershell
node server.js
```

然後開啟 <http://localhost:3000>。不要直接用 `file:///.../index.html`，因為前端需要透過 API 讀寫 JSON 與圖片。

## API

- `GET /api/animals`：讀取 `animal_data_150.json`，並依 `animal_subid` 找到 `animal_images` 中的圖片。
- `POST /api/animals`：新增寵物與 base64 圖片，圖片寫入 `animal_images`，資料追加到 JSON。
- `PUT /api/animals/:animal_subid`：編輯寵物；若有新圖片，會替換原本圖片。
- `DELETE /api/animals/:animal_subid`：刪除 JSON 資料及對應圖片。

管理者介面目前只保留新增、編輯、刪除；使用者介面會讀取同一個 API 資料池，並將新寵物加入 Top-K 配對。

## Matching V3 已合併內容

`matching_v3` 的飼主問卷與配對思路已合併到主頁的「我的飼養輪廓」：

- 認養偏好：物種、體型、年齡、親人、安靜、活動量
- 照護能力：離家時間、每日活動時間、飼養經驗、代照護、特殊照護、慢熟接受度
- 住宅與家庭：住宅類型、空間、房東允許、同住者、孩童、現有動物
- 預算與未來安排：每月預算、緊急醫療、旅行、搬家／外派
- 認養動機與長期照護規劃

配對會先依物種篩選，再依偏好、時間、活動量、家庭準備與照護條件計算分數；未知資料會保留為待確認，不會直接當成符合。

完整設計說明、資料欄位、限制與 V3 測試紀錄仍保留於 [matching_v3/README.md](matching_v3/README.md)、[matching_v3/regression.json](matching_v3/regression.json) 與 [matching_v3/v3_test_results.json](matching_v3/v3_test_results.json)。


## matching_v3 原始 README（整合參考）

# 相遇｜飼主 × 寵物智慧配對 V3

範圍僅限飼主問卷、寵物資料管理、特徵擷取、配對演算法及結果解釋。沒有遊戲、3D 或情境互動。

## Windows 快速啟動（不需 npm）

1. 解壓縮完整 ZIP，在 VS Code 開啟資料夾。
2. 安裝 Python 3.10+，終端機選 PowerShell，確認 `python --version`（亦可用 `py`）。
3. 離線使用可直接開啟 index.html。若需 Gemini，先在 https://aistudio.google.com/apikey 取得自己的 API key。不要把金鑰傳給他人、寫入 HTML 或提交 Git。
4. 在 PowerShell 設定本次終端機環境變數。以下命令的 Read-Host 會提示輸入金鑰，不直接將金鑰寫進命令歷史：

```powershell
$env:GEMINI_API_KEY = Read-Host "Gemini API key"
$env:GEMINI_MODEL = "gemini-3.5-flash-lite"
python server.py
```

5. 在 Chrome / Edge 開啟 http://127.0.0.1:8765/ （請用此確切位址，不能用 localhost）。終端機保持開啟。Ctrl+C 結束。
6. API 未設定仍可執行 `python server.py` 使用其他功能。實際模型可用性、免費額度與費用依 Google 帳戶為準。遇 404 確認 AI Studio 可用模型後調整 GEMINI_MODEL；遇 429 請檢查額度。程式不自動重試。

## V3 操作流程

- 飼主問卷 → 配對結果：與 V2 相同，物種篩選、照護限制、偏好及資料覆蓋率。
- 寵物資料 → 選取一筆有備註的動物 → 展開 AI 文字特徵擷取 → Gemini 擷取目前備註 → 核對原文，勾選確認的草稿 → 驗證並補入空白欄位 → 儲存並更新配對。
- 標準化觀察補登：日期、角色、情境均填寫，另在各特徵記錄具體觀察依據。新填或修改的人工特徵保留元資料。未觀察保持未知，不刻意安排有風險的行為測試。
- 批次擷取：選取最多五筆，逐筆執行，遇錯停止；完成的草稿可逐筆審核或匯出 JSON。未完成項目保留選取。停止按鈕不取消已送出的請求，只停止後續請求。
- AI 草稿不能直接改動配對結果。型別與逐字證據驗證並不等於語意正確，仍需收容單位確認。
- 僅傳送選定動物的備註文字，不傳飼主問卷、照片、其他欄位；備註本身仍可能含個資，傳送前須人工檢查。批次請求可能消耗額度或產生費用。

## 專案檔案

- `index.html`：已建置可直接操作的前端，含上傳的 150 筆動物與照片（配對範圍為 90 狗、59 貓）。
- `server.py`：Python 標準函式庫本機後端，僅綁定 127.0.0.1，API key 來自環境變數，拒絕跨來源請求。不是正式公開部署伺服器。
- `src/template.html`、`src/app.js`、`src/data.js`：可編輯的前端來源。編輯後執行 `python rebuild.py` 重建 index.html。
- `regression.json`、`v3_test_results.json`：本次回歸與新增測試結果。測試程式需要 Python Playwright 與 Chromium，瀏覽器執行路徑依環境調整；啟動產品不需要這些依賴。

## 驗證範圍與限制

V2 32/32 + V3 24/24 測試通過；前端採用 Chromium set_content + fetch mock，後端以本機 HTTP 驗證防護與模擬上游回應。因無實際 Gemini 金鑰，未做 Google live API 驗證。環境限制阻擋 Chromium 本機網址導航，因此未完成真實瀏覽器端到端連線測試。請在自己的電腦進行第一筆 API smoke test。資料與草稿只存在本次頁面工作階段，需自行匯出，尚無重新匯入或資料庫。權重、規則及實際媒合效度尚待專業驗證。資料為原始快照，實際認養狀態仍需向收容單位確認。

官方 API 格式參考：https://ai.google.dev/gemini-api/docs/generate-content/structured-output

