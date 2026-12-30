// GitHub Pages 靜態儀表板生成器：匯出清洗後的名錶／精品包／金價／公價 JSON、縮圖與每日 Excel 報表
import fs from 'node:fs';
import path from 'node:path';
import { getDb, ROOT_DIR, IMAGES_DIR, getLatestRatesMap } from './db.mjs';
import { buildExcelWorkbook } from './export-excel.mjs';
import { getTaipeiDate } from './utils.mjs';

const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const OUT_DIR = path.join(ROOT_DIR, 'dist-pages');
const DATA_OUT = path.join(OUT_DIR, 'static-data');
const IMAGES_OUT = path.join(OUT_DIR, 'images');

function stripNulls(row) {
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    if (v !== null && v !== '') out[k] = v;
  }
  return out;
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data), 'utf8');
}

function copyDirRecursive(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(s, d);
    } else if (entry.isFile()) {
      try {
        fs.linkSync(s, d);
      } catch {
        fs.copyFileSync(s, d);
      }
    }
  }
}

async function buildPages() {
  const started = Date.now();
  const db = getDb();
  const today = getTaipeiDate();

  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(DATA_OUT, { recursive: true });

  // 1. 複製前端檔案，並在 index.html 注入 STATIC_MODE 旗標
  const indexHtml = fs
    .readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8')
    .replace(
      '<!-- STATIC_MODE_PLACEHOLDER -->',
      `<script>window.__STATIC_MODE__ = true; window.__BUILD_DATE__ = ${JSON.stringify(today)};</script>`
    );
  fs.writeFileSync(path.join(OUT_DIR, 'index.html'), indexHtml, 'utf8');
  fs.copyFileSync(path.join(PUBLIC_DIR, 'app.js'), path.join(OUT_DIR, 'app.js'));
  fs.copyFileSync(path.join(PUBLIC_DIR, 'static-api.js'), path.join(OUT_DIR, 'static-api.js'));
  fs.writeFileSync(path.join(OUT_DIR, '.nojekyll'), '', 'utf8');

  // 1B. 複製「大千AI百寶袋」無 Google 橫幅統一入口（/app/）
  const appSrcDir = path.join(PUBLIC_DIR, 'app');
  if (fs.existsSync(appSrcDir)) {
    copyDirRecursive(appSrcDir, path.join(OUT_DIR, 'app'));
  }

  // 1C. 複製水豚時鐘選單入口頁（/portal/）
  const portalSrcDir = path.join(PUBLIC_DIR, 'portal');
  if (fs.existsSync(portalSrcDir)) {
    copyDirRecursive(portalSrcDir, path.join(OUT_DIR, 'portal'));
  }

  // 2. 產出 overview.json
  const counts = db.prepare(`
    SELECT category, status, COUNT(*) as cnt FROM items GROUP BY category, status
  `).all();

  const storeStats = db.prepare(`
    SELECT category, store_key, store_name,
      SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as active_cnt,
      SUM(CASE WHEN status != 'active' THEN 1 ELSE 0 END) as delisted_cnt,
      COUNT(*) as total_cnt
    FROM items
    GROUP BY category, store_key, store_name
    ORDER BY category, store_name
  `).all();

  const recentRuns = db.prepare(`
    SELECT * FROM crawl_runs
    WHERE id IN (SELECT MAX(id) FROM crawl_runs GROUP BY store_key)
    ORDER BY category, store_name
  `).all();

  const latestEventDate = db.prepare(`SELECT MAX(event_date) as d FROM item_events`).get()?.d || today;
  const todayEvents = db.prepare(`
    SELECT event_type, COUNT(*) as cnt FROM item_events WHERE event_date = ? GROUP BY event_type
  `).all(latestEventDate);

  const msrpStats = db.prepare(`
    SELECT COUNT(*) as total,
           SUM(CASE WHEN msrp_twd IS NOT NULL THEN 1 ELSE 0 END) as priced,
           SUM(CASE WHEN is_discontinued = 0 THEN 1 ELSE 0 END) as current_cnt,
           MAX(last_seen_date) as last_date
    FROM watch_msrp
  `).get();

  writeJson(path.join(DATA_OUT, 'overview.json'), {
    today,
    latestEventDate,
    rates: getLatestRatesMap(),
    counts,
    storeStats,
    recentRuns,
    todayEvents,
    msrpStats,
  });

  // 3. 產出 gold.json
  const latestGoldDate = db.prepare(`SELECT MAX(crawl_date) as d FROM gold_prices`).get()?.d || null;
  const latestGold = latestGoldDate
    ? db.prepare(`SELECT * FROM gold_prices WHERE crawl_date = ? ORDER BY metal_type, unit, store_key`).all(latestGoldDate)
    : [];
  const compareMap = new Map();
  for (const r of latestGold) {
    const k = `${r.metal_type}|${r.unit}`;
    if (!compareMap.has(k)) {
      compareMap.set(k, {
        crawl_date: r.crawl_date,
        metal_type: r.metal_type,
        metal_label: r.metal_label,
        unit: r.unit,
        gck99: null,
        allbeauty: null,
      });
    }
    compareMap.get(k)[r.store_key] = {
      sell_price: r.sell_price,
      buy_price: r.buy_price,
      source_updated_at: r.source_updated_at,
      raw_note: r.raw_note,
    };
  }
  const goldHistory = db.prepare(`
    SELECT crawl_date, store_key, store_name, metal_type, unit, sell_price, buy_price
    FROM gold_prices
    WHERE unit = '台錢' AND metal_type IN ('gold_bar', 'gold_jewelry')
    ORDER BY crawl_date ASC
  `).all();

  writeJson(path.join(DATA_OUT, 'gold.json'), {
    latestDate: latestGoldDate,
    comparison: [...compareMap.values()],
    history: goldHistory,
  });

  // 4. 產出 events.json（均衡涵蓋手錶與精品包各自的各類最新異動，避免單一類別新上架洗版）
  const eventSelect = `
    SELECT e.*, i.category, i.store_key, i.store_name, i.brand, i.serial_no,
           i.title, i.url, i.image_url, i.local_image, i.model_base, i.dial, i.bag_model, i.bag_size, i.color_norm
    FROM item_events e
    JOIN items i ON i.id = e.item_id
  `;
  const eventBuckets = [
    db.prepare(`${eventSelect} ORDER BY e.id DESC LIMIT 200`).all(),
    db.prepare(`${eventSelect} WHERE i.category = 'watch' ORDER BY e.id DESC LIMIT 120`).all(),
    db.prepare(`${eventSelect} WHERE i.category = 'watch' AND e.event_type IN ('delisted','price_drop','price_up') ORDER BY e.id DESC LIMIT 120`).all(),
    db.prepare(`${eventSelect} WHERE i.category = 'bag' ORDER BY e.id DESC LIMIT 120`).all(),
    db.prepare(`${eventSelect} WHERE i.category = 'bag' AND e.event_type IN ('delisted','price_drop','price_up') ORDER BY e.id DESC LIMIT 180`).all(),
  ];
  const eventMap = new Map();
  for (const list of eventBuckets) {
    for (const row of list) eventMap.set(row.id, row);
  }
  const events = [...eventMap.values()].sort((a, b) => b.id - a.id);
  writeJson(path.join(DATA_OUT, 'events.json'), { events });

  // 5. 產出 msrp.json（Horoguides 聚合基準表 + 異動紀錄 + 歷史）
  const msrpGroups = db.prepare(`
    SELECT brand, UPPER(model_base) as model_base,
           MAX(series) as series,
           GROUP_CONCAT(DISTINCT model_ref) as model_refs,
           COUNT(*) as variant_count,
           MIN(CASE WHEN is_discontinued = 0 AND msrp_twd IS NOT NULL THEN msrp_twd END) as active_min,
           MAX(CASE WHEN is_discontinued = 0 AND msrp_twd IS NOT NULL THEN msrp_twd END) as active_max,
           ROUND(AVG(CASE WHEN is_discontinued = 0 AND msrp_twd IS NOT NULL THEN msrp_twd END)) as active_avg,
           MIN(CASE WHEN msrp_twd IS NOT NULL THEN msrp_twd END) as all_min,
           MAX(CASE WHEN msrp_twd IS NOT NULL THEN msrp_twd END) as all_max,
           ROUND(AVG(CASE WHEN msrp_twd IS NOT NULL THEN msrp_twd END)) as all_avg,
           MAX(price_date) as price_date,
           MAX(release_year) as latest_year,
           MIN(is_discontinued) as min_disc,
           MAX(url) as horo_url,
           MAX(image_url) as horo_image,
           MIN(id) as representative_id
    FROM watch_msrp
    GROUP BY brand, UPPER(model_base)
  `).all();

  const msrpEvents = db.prepare(`
    SELECT e.*, m.brand, m.model_ref, m.model_base, m.series, m.url
    FROM watch_msrp_events e
    JOIN watch_msrp m ON m.id = e.msrp_id
    ORDER BY e.id DESC
    LIMIT 50
  `).all();

  const repIds = new Set(msrpGroups.map((g) => g.representative_id));
  const msrpHistRows = db.prepare(`
    SELECT msrp_id, crawl_date, msrp_twd, price_date FROM watch_msrp_history ORDER BY crawl_date ASC
  `).all();
  const msrpHistoryById = {};
  for (const r of msrpHistRows) {
    if (!repIds.has(r.msrp_id)) continue;
    if (!msrpHistoryById[r.msrp_id]) msrpHistoryById[r.msrp_id] = [];
    msrpHistoryById[r.msrp_id].push({
      crawl_date: r.crawl_date,
      msrp_twd: r.msrp_twd,
      price_date: r.price_date,
    });
  }

  writeJson(path.join(DATA_OUT, 'msrp.json'), {
    groups: msrpGroups,
    events: msrpEvents,
    historyById: msrpHistoryById,
  });

  // 6. 產出 watches.json 與 bags.json（精簡不必要的大段原始字串，保留所有查詢與詳情欄位）
  const watchCols = `
    id, category, store_key, store_name, external_id, serial_no, brand, title, url,
    image_url, local_image, model_ref, model_base, series, dial, watch_year, case_size,
    material, condition, accessories, compare_key, currency, latest_price, latest_price_twd,
    price_note, status, first_seen_date, last_seen_date, delisted_date, updated_at
  `;
  const bagCols = `
    id, category, store_key, store_name, external_id, serial_no, brand, title, url,
    image_url, local_image, bag_model, bag_size, color, color_norm, leather, hardware,
    stamp, bag_year, condition, accessories, compare_key, currency, latest_price, latest_price_twd,
    price_note, status, first_seen_date, last_seen_date, delisted_date, updated_at
  `;
  const watches = db.prepare(`SELECT ${watchCols} FROM items WHERE category = 'watch' ORDER BY first_seen_date DESC, id DESC`).all();
  const bags = db.prepare(`SELECT ${bagCols} FROM items WHERE category = 'bag' ORDER BY first_seen_date DESC, id DESC`).all();

  writeJson(path.join(DATA_OUT, 'watches.json'), watches.map(stripNulls));
  writeJson(path.join(DATA_OUT, 'bags.json'), bags.map(stripNulls));

  // 7. 產出 history.json（精簡陣列格式：[crawl_date, price, price_twd, currency, status]）
  const histRows = db.prepare(`
    SELECT item_id, crawl_date, price, price_twd, currency, status
    FROM price_history
    ORDER BY item_id ASC, crawl_date ASC
  `).all();
  const historyMap = {};
  for (const r of histRows) {
    if (!historyMap[r.item_id]) historyMap[r.item_id] = [];
    historyMap[r.item_id].push([r.crawl_date, r.price, r.price_twd, r.currency, r.status]);
  }
  writeJson(path.join(DATA_OUT, 'history.json'), historyMap);

  // 8. 匯出最新 Excel 報表供靜態網頁一鍵下載
  const wb = await buildExcelWorkbook();
  await wb.xlsx.writeFile(path.join(OUT_DIR, 'latest-report.xlsx'));

  // 9. 連結/複製全部本地壓縮商品縮圖
  if (fs.existsSync(IMAGES_DIR)) {
    copyDirRecursive(IMAGES_DIR, IMAGES_OUT);
  }

  const sec = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`GitHub Pages 靜態儀表板建置完成！輸出目錄：${OUT_DIR}（耗時 ${sec} 秒）`);
  console.log(`  - 手錶：${watches.length} 筆 | 精品包：${bags.length} 筆 | Horoguides 公價組：${msrpGroups.length} 組`);
}

buildPages().catch((err) => {
  console.error('建置靜態儀表板失敗:', err);
  process.exit(1);
});
