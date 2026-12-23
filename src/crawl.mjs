import { getTaipeiDate } from './utils.mjs';
import { getDb, getLatestRatesMap } from './db.mjs';
import { crawlExchangeRates } from './scrapers/rates.mjs';
import { crawlAllGold } from './scrapers/gold.mjs';
import { crawlHoroguidesMsrp } from './scrapers/horoguides.mjs';
import { crawlAllWatches } from './scrapers/watches/index.mjs';
import { crawlAllBags } from './scrapers/bags/index.mjs';

function parseArgs(argv) {
  const opts = { only: null, stores: null, date: null };
  for (const arg of argv.slice(2)) {
    if (arg.startsWith('--only=')) opts.only = arg.slice(7);
    else if (arg.startsWith('--stores=')) opts.stores = arg.slice(9).split(',').map((s) => s.trim()).filter(Boolean);
    else if (arg.startsWith('--date=')) opts.date = arg.slice(7);
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv);
  const crawlDate = opts.date || getTaipeiDate();
  const started = Date.now();

  console.log(`==================================================`);
  console.log(`每日價格追蹤任務啟動｜日期：${crawlDate} (台北時間)`);
  console.log(`==================================================`);

  // 初始化 SQLite
  getDb();

  // 1. 更新每日匯率
  console.log('\n[1/4] 取得每日即時匯率...');
  const ratesMap = await crawlExchangeRates(crawlDate);
  console.log('匯率 (對 TWD):', ratesMap);

  const summary = { crawlDate, gold: null, msrp: null, watches: null, bags: null };

  // 2. 黃金
  if (!opts.only || opts.only === 'gold') {
    console.log('\n[2/5] 開始抓取黃金價格（展寬、詮美）...');
    summary.gold = await crawlAllGold(crawlDate);
    console.log('黃金完成:', summary.gold);
  }

  // 3. 新錶原廠公價基準線 (Horoguides: PP / AP / Rolex / A. Lange & Söhne)
  // 原廠公價變動頻率低，每日排程改為「每月僅更新一次」（當月已成功更新過則自動沿用）；手動指定 --only=msrp 則強制執行
  if (!opts.only || opts.only === 'msrp') {
    const db = getDb();
    const msrpMeta = db.prepare(`SELECT COUNT(*) as total, MAX(last_seen_date) as last_date FROM watch_msrp`).get();
    const curMonth = crawlDate.slice(0, 7);
    const lastMonth = msrpMeta?.last_date ? String(msrpMeta.last_date).slice(0, 7) : null;
    if (opts.only !== 'msrp' && msrpMeta?.total > 0 && lastMonth === curMonth) {
      console.log(
        `\n[3/5] Horoguides 原廠公價改為每月更新一次：本月 (${curMonth}) 已於 ${msrpMeta.last_date} 更新完成（共 ${msrpMeta.total} 款），今日略過沿用。`
      );
      summary.msrp = { ok: true, skipped: true, total: msrpMeta.total, lastDate: msrpMeta.last_date };
    } else {
      console.log('\n[3/5] 開始抓取 Horoguides 新錶官方公價基準線（Rolex / PP / AP / 朗格）...');
      summary.msrp = await crawlHoroguidesMsrp(crawlDate);
    }
  }

  // 4. 名錶 (PP / AP / Rolex / A. Lange & Söhne)
  if (!opts.only || opts.only === 'watch') {
    console.log('\n[4/5] 開始抓取 8 家名錶（永生、玩錶舍、名錶窩、名錶雷達站、玩錶人生、王永昌、好時計、鐘點站）...');
    summary.watches = await crawlAllWatches(crawlDate, ratesMap, opts.stores);
  }

  // 5. 精品包 (Hermès / Chanel)
  if (!opts.only || opts.only === 'bag') {
    console.log('\n[5/5] 開始抓取 6 個精品包站點（BRAND OFF 台灣/日本、GINZA XIAOMA、楓月、KOMEHYO、LECRIN）...');
    summary.bags = await crawlAllBags(crawlDate, ratesMap, opts.stores);
  }

  // 輸出資料庫總覽統計
  const db = getDb();
  const stats = db.prepare(`
    SELECT category, store_name, status, COUNT(*) as cnt
    FROM items
    GROUP BY category, store_name, status
    ORDER BY category, store_name, status
  `).all();

  const sec = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`\n==================================================`);
  console.log(`任務完成！耗時 ${sec} 秒`);
  console.log(`資料庫最新統計：`);
  console.table(stats);
}

main().catch((err) => {
  console.error('主程式發生未預期錯誤:', err);
  process.exit(1);
});
