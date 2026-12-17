# 黃金・名錶・精品包 每日價格追蹤與跨店橫向對比系統

每天台灣時間 **中午 12:00** 透過 GitHub Actions 自動連線抓取指定店家的最新價格、獨立記錄每一隻實體手錶／每一個精品包的序號、規格與照片，並自動偵測隔日下架商品，提供本機網頁儀表板進行**跨店橫向對比**、**價格歷史走勢檢視**與 **Excel (.xlsx) 報表匯出**。

---

## 一、追蹤店家清單（共 13 個站點）

### 1. 黃金（2 家）
- **展寬珠寶**：https://www.gck99.com.tw/
- **詮美珠寶（白美）**：https://www.allbeauty.com.tw/GoldPrice/

### 2. 新錶原廠公價基準線（1 站｜PP、AP、Rolex 官方定價）
- **Horoguides 名錶指南**：https://horoguides.com/tw/（每日記錄全系列 6,300+ 款新錶原廠公價與調價歷史，自動比對各店二手行情計算溢價率／折價率）

### 3. 名錶（7 家｜僅追蹤 PP 百達翡麗、AP 愛彼、Rolex 勞力士）
- **永生名錶**：https://www.egps.com.tw/
- **玩錶舍**：https://www.playwatch.com.tw/
- **名錶窩**：https://www.watchstore.tw/
- **名錶雷達站**：https://www.rdwatch.com.tw/
- **玩錶人生**：https://www.watchlife.com.tw/
- **王永昌鐘錶行**：https://www.watchart.com/
- **好時計鐘錶**：https://www.goodtimezone.com.tw/

### 4. 精品包（6 站｜僅追蹤 Hermès 愛馬仕、Chanel 香奈兒）
- **BRAND OFF 台灣**：https://tokyotw.brandoff.tw/（TWD）
- **BRAND OFF 日本**：https://www.brandoff-store.com/（JPY，自動依當日匯率換算 TWD）
- **GINZA XIAOMA**：https://ginzaxiaoma.com/zh-TW（JPY，自動換算 TWD）
- **BRAND 楓月**：https://brandfugetsu.com/（TWD）
- **KOMEHYO**：https://komehyo.jp/（JPY，自動換算 TWD）
- **LECRIN 西麻布**：https://www.lecrin.jp/（JPY，東京銀座愛馬仕新品專門店，自動換算 TWD）

---

## 二、核心功能特色

1. **獨立個體追蹤（絕不搞混）**：
   - 每隻手錶與每顆包皆以「店家 + 專屬商品編號 / PID / 貨號」作為唯一鍵，並自動下載壓縮主圖至 `data/images/`，避免網站下架後照片遺失。
2. **細緻規格標準化**：
   - **手錶**：依品牌、基礎型號、完整型號、系列、**面盤款式**（明確區分不同面盤）、**年份**、錶徑、材質、**使用狀況**、**配件狀況**分類。
   - **精品包**：依品牌、**款式**、**尺寸**、**標準色系**（自動對齊中／日／英文色名，並保留原色描述）、皮革材質、五金、刻印／序號、品相、配件分類。
3. **自動下架與調價偵測**：
   - 每日完整掃描後比對前一日在架清單，若原本在架商品未再出現，自動標記為「已下架」並記錄下架日期與最後報價；調價亦會自動寫入異動紀錄與每日價格歷史表。
4. **跨店橫向對比**：
   - **黃金對比**：展寬 vs 詮美並排對比賣出／回收價差與歷史走勢圖。
   - **手錶橫向比價**：依型號將 6 家錶店實錶並排呈現，清楚對照面盤、年份、配件、品相與價差。
   - **精品包橫向比價**：依「款式 × 尺寸」跨 5 站並排比價，自動換算新台幣並同時顯示原幣價格。
5. **一鍵匯出 Excel（`.xlsx`）**：
   - 內建 6 張工作表（黃金跨店對比、手錶在架、手錶已下架、精品包在架、精品包已下架、異動紀錄）。

---

## 三、本機使用方式

### 1. 開啟網頁儀表板
直接雙擊資料夾內的 **`開啟價格追蹤儀表板.bat`**，或於終端機執行：

```powershell
npm.cmd run serve
```

接著在瀏覽器開啟：http://127.0.0.1:3456

### 2. 手動立即抓取資料（可選）
```powershell
# 抓取全部 13 個站點（含匯率、黃金、名錶、精品包）
npm.cmd run crawl

# 僅抓特定分類
npm.cmd run crawl:gold
npm.cmd run crawl:msrp
npm.cmd run crawl:watch
npm.cmd run crawl:bag

# 僅抓指定店家（逗號分隔）
node src/crawl.mjs --only=watch --stores=egps,rdwatch

# 產出 Excel 報表至 data/ 目錄
npm.cmd run export
```

---

## 四、啟用 GitHub Actions 每天中午 12:00 自動執行（關機也會跑）

本專案已內建 `.github/workflows/daily-track.yml`，排程設定為 `cron: '0 4 * * *'`（UTC 04:00 = **台灣時間每日中午 12:00**）。

### 啟用步驟（只需設定一次）：
1. 在 GitHub 建立一個新倉庫（建議設為 **Private 私人倉庫**）。
2. 在本專案資料夾內執行以下指令推上 GitHub：
   ```powershell
   git init
   git add .
   git commit -m "feat: 初始化價格追蹤與橫向對比系統"
   git branch -M main
   git remote add origin https://github.com/你的帳號/你的倉庫名稱.git
   git push -u origin main
   ```
3. 進入 GitHub 倉庫頁面 → 上方 **Actions** 分頁 → 確認工作流程「**每日中午12點自動價格追蹤**」已啟用（可點擊 **Run workflow** 立即手動試跑一次）。
4. 之後每天中午 12:00 雲端會自動抓完最新資料並 commit 回倉庫；您在本機開啟儀表板後，點擊右上角 **「🔄 同步最新雲端資料」** 即可即時看到最新價格、下架紀錄與圖片！
