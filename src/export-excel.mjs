import ExcelJS from 'exceljs';
import path from 'node:path';
import { getDb, DATA_DIR } from './db.mjs';
import { getTaipeiDate } from './utils.mjs';

const HERMES_MODERN_STAMP_YEAR = {
  T: 2015, X: 2016, A: 2017, C: 2018, D: 2019, Y: 2020,
  Z: 2021, U: 2022, B: 2023, W: 2024, K: 2025, G: 2026,
};

function formatHermesStamp(stamp, brand) {
  if (!stamp) return '';
  if (brand && brand !== 'HERMES') return stamp;
  const s = String(stamp).trim();
  const existYear = s.match(/([□○]?\s*[A-Z])\s*刻印?[^\d]*((?:19|20)\d{2})\s*年/i);
  if (existYear) return `${existYear[1].replace(/\s+/g, '').toUpperCase()}刻 (${existYear[2]}年)`;
  const sq = s.match(/□\s*([A-R])/i);
  if (sq) {
    const ch = sq[1].toUpperCase();
    return `□${ch}刻 (${1997 + (ch.charCodeAt(0) - 65)}年)`;
  }
  const ci = s.match(/○\s*([A-Z])/i);
  if (ci) {
    const ch = ci[1].toUpperCase();
    return `○${ch}刻 (${1971 + (ch.charCodeAt(0) - 65)}年)`;
  }
  const plain = s.match(/^([A-Z])\s*刻印?$/i);
  if (plain) {
    const ch = plain[1].toUpperCase();
    if (HERMES_MODERN_STAMP_YEAR[ch]) return `${ch}刻 (${HERMES_MODERN_STAMP_YEAR[ch]}年)`;
    const code = ch.charCodeAt(0);
    if (code >= 65 && code <= 82) return `□${ch}刻 (${1997 + (code - 65)}年)`;
  }
  const craft = s.match(/^([TXACDYZUBWKG])[A-Z]{1,2}\d{3,4}[A-Z]{2}$/i);
  if (craft) {
    const ch = craft[1].toUpperCase();
    if (HERMES_MODERN_STAMP_YEAR[ch]) return `${ch}刻 (${HERMES_MODERN_STAMP_YEAR[ch]}年)`;
  }
  return s;
}

function styleHeader(sheet) {
  const row = sheet.getRow(1);
  row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  row.alignment = { vertical: 'middle', horizontal: 'center' };
  row.height = 24;
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
}

export async function buildExcelWorkbook() {
  const db = getDb();
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Luxury Price Tracker';
  wb.created = new Date();

  // 1. 黃金跨店對比
  const goldSheet = wb.addWorksheet('黃金跨店對比');
  goldSheet.columns = [
    { header: '日期', key: 'crawl_date', width: 13 },
    { header: '品項', key: 'metal_label', width: 18 },
    { header: '單位', key: 'unit', width: 8 },
    { header: '展寬 賣出', key: 'gck_sell', width: 13 },
    { header: '展寬 回收', key: 'gck_buy', width: 13 },
    { header: '詮美 賣出', key: 'ab_sell', width: 13 },
    { header: '詮美 回收', key: 'ab_buy', width: 13 },
    { header: '回收價差(展寬-詮美)', key: 'buy_diff', width: 20 },
  ];
  const goldRows = db.prepare(`SELECT * FROM gold_prices ORDER BY crawl_date DESC, metal_type, unit`).all();
  const goldMap = new Map();
  for (const r of goldRows) {
    const key = `${r.crawl_date}|${r.metal_type}|${r.unit}`;
    if (!goldMap.has(key)) {
      goldMap.set(key, { crawl_date: r.crawl_date, metal_label: r.metal_label, unit: r.unit });
    }
    const g = goldMap.get(key);
    if (r.store_key === 'gck99') {
      g.gck_sell = r.sell_price;
      g.gck_buy = r.buy_price;
    } else if (r.store_key === 'allbeauty') {
      g.ab_sell = r.sell_price;
      g.ab_buy = r.buy_price;
    }
  }
  for (const g of goldMap.values()) {
    g.buy_diff = g.gck_buy != null && g.ab_buy != null ? Number((g.gck_buy - g.ab_buy).toFixed(2)) : null;
    goldSheet.addRow(g);
  }
  styleHeader(goldSheet);

  // 2. 新錶原廠公價 vs 二手市場對照 (Horoguides 基準線)
  const msrpSheet = wb.addWorksheet('新錶公價vs二手對照');
  msrpSheet.columns = [
    { header: '品牌', key: 'brand', width: 16 },
    { header: '基礎型號', key: 'model_base', width: 15 },
    { header: '系列', key: 'series', width: 18 },
    { header: '原廠公價均價(TWD)', key: 'msrp_twd', width: 18 },
    { header: '原廠公價區間', key: 'msrp_range', width: 22 },
    { header: '公價基準月', key: 'price_date', width: 12 },
    { header: '原廠狀態', key: 'prod_status', width: 10 },
    { header: '二手在架店數', key: 'store_count', width: 13 },
    { header: '二手在架隻數', key: 'item_count', width: 13 },
    { header: '二手最低價(TWD)', key: 'market_min', width: 16 },
    { header: '二手均價(TWD)', key: 'market_avg', width: 16 },
    { header: '平均溢價金額', key: 'spread_avg', width: 15 },
    { header: '平均溢價率(%)', key: 'premium_avg_pct', width: 14 },
    { header: 'Horoguides 連結', key: 'horo_url', width: 42 },
  ];

  const msrpRows = db.prepare(`
    SELECT brand, UPPER(model_base) as model_base, MAX(series) as series,
           MIN(CASE WHEN is_discontinued = 0 AND msrp_twd IS NOT NULL THEN msrp_twd END) as active_min,
           MAX(CASE WHEN is_discontinued = 0 AND msrp_twd IS NOT NULL THEN msrp_twd END) as active_max,
           ROUND(AVG(CASE WHEN is_discontinued = 0 AND msrp_twd IS NOT NULL THEN msrp_twd END)) as active_avg,
           MIN(CASE WHEN msrp_twd IS NOT NULL THEN msrp_twd END) as all_min,
           MAX(CASE WHEN msrp_twd IS NOT NULL THEN msrp_twd END) as all_max,
           ROUND(AVG(CASE WHEN msrp_twd IS NOT NULL THEN msrp_twd END)) as all_avg,
           MAX(price_date) as price_date, MIN(is_discontinued) as min_disc, MAX(url) as horo_url
    FROM watch_msrp
    GROUP BY brand, UPPER(model_base)
  `).all();
  const mkWatchRows = db.prepare(`
    SELECT brand, UPPER(model_base) as model_base,
           COUNT(*) as item_count, COUNT(DISTINCT store_key) as store_count,
           MIN(CASE WHEN latest_price_twd IS NOT NULL THEN latest_price_twd END) as market_min,
           ROUND(AVG(CASE WHEN latest_price_twd IS NOT NULL THEN latest_price_twd END)) as market_avg
    FROM items
    WHERE category = 'watch' AND status = 'active' AND model_base IS NOT NULL AND model_base != ''
    GROUP BY brand, UPPER(model_base)
  `).all();
  const mkWatchMap = new Map(mkWatchRows.map((r) => [`${r.brand}|${r.model_base}`, r]));
  const msrpLookupMap = new Map();

  for (const r of msrpRows) {
    const msrpAvg = r.active_avg ?? r.all_avg ?? null;
    const msrpMin = r.active_min ?? r.all_min ?? null;
    const msrpMax = r.active_max ?? r.all_max ?? null;
    msrpLookupMap.set(`${r.brand}|${r.model_base}`, msrpAvg);
    const mk = mkWatchMap.get(`${r.brand}|${r.model_base}`);
    if (!mk) continue;
    const spread = mk.market_avg != null && msrpAvg != null ? Math.round(mk.market_avg - msrpAvg) : null;
    const prem = mk.market_avg != null && msrpAvg > 0 ? Number((((mk.market_avg - msrpAvg) / msrpAvg) * 100).toFixed(1)) : null;
    msrpSheet.addRow({
      brand: r.brand,
      model_base: r.model_base,
      series: r.series,
      msrp_twd: msrpAvg,
      msrp_range: msrpMin != null ? (msrpMin === msrpMax ? `NT$ ${msrpMin.toLocaleString()}` : `NT$ ${msrpMin.toLocaleString()} ~ ${msrpMax.toLocaleString()}`) : '電洽',
      price_date: r.price_date,
      prod_status: r.min_disc === 1 ? '已停產' : '現行款',
      store_count: mk.store_count,
      item_count: mk.item_count,
      market_min: mk.market_min,
      market_avg: mk.market_avg,
      spread_avg: spread,
      premium_avg_pct: prem,
      horo_url: r.horo_url,
    });
  }
  styleHeader(msrpSheet);

  // 3. 手錶在架清單 & 4. 手錶已下架紀錄
  const watchCols = [
    { header: '店家', key: 'store_name', width: 12 },
    { header: '序號/貨號', key: 'serial_no', width: 15 },
    { header: '品牌', key: 'brand', width: 16 },
    { header: '基礎型號', key: 'model_base', width: 14 },
    { header: '完整型號', key: 'model_ref', width: 22 },
    { header: '系列', key: 'series', width: 16 },
    { header: '面盤款式', key: 'dial', width: 16 },
    { header: '年份', key: 'watch_year', width: 10 },
    { header: '錶徑', key: 'case_size', width: 9 },
    { header: '材質', key: 'material', width: 12 },
    { header: '使用狀況', key: 'condition', width: 16 },
    { header: '配件狀況', key: 'accessories', width: 20 },
    { header: '原廠公價(TWD)', key: 'msrp_twd', width: 15 },
    { header: '最新價格(TWD)', key: 'latest_price_twd', width: 15 },
    { header: '溢價率(%)', key: 'premium_pct', width: 12 },
    { header: '價格備註', key: 'price_note', width: 10 },
    { header: '狀態', key: 'status', width: 10 },
    { header: '首次記錄日', key: 'first_seen_date', width: 12 },
    { header: '最後在架日', key: 'last_seen_date', width: 12 },
    { header: '下架日期', key: 'delisted_date', width: 12 },
    { header: '商品標題', key: 'title', width: 45 },
    { header: '網址', key: 'url', width: 40 },
  ];

  const watchActiveSheet = wb.addWorksheet('手錶在架清單');
  watchActiveSheet.columns = watchCols;
  const watchDelistedSheet = wb.addWorksheet('手錶已下架紀錄');
  watchDelistedSheet.columns = watchCols;

  const watches = db
    .prepare(`SELECT * FROM items WHERE category = 'watch' ORDER BY brand, model_base, latest_price_twd ASC`)
    .all();
  for (const w of watches) {
    const msrp = w.model_base ? msrpLookupMap.get(`${w.brand}|${String(w.model_base).toUpperCase()}`) : null;
    const prem = w.latest_price_twd != null && msrp > 0 ? Number((((w.latest_price_twd - msrp) / msrp) * 100).toFixed(1)) : null;
    const enriched = { ...w, msrp_twd: msrp ?? null, premium_pct: prem };
    if (w.status === 'active') watchActiveSheet.addRow(enriched);
    else watchDelistedSheet.addRow(enriched);
  }
  styleHeader(watchActiveSheet);
  styleHeader(watchDelistedSheet);

  // 4. 精品包在架清單 & 5. 精品包已下架紀錄
  const bagCols = [
    { header: '店家', key: 'store_name', width: 16 },
    { header: '序號/貨號', key: 'serial_no', width: 18 },
    { header: '品牌', key: 'brand', width: 10 },
    { header: '款式', key: 'bag_model', width: 16 },
    { header: '尺寸', key: 'bag_size', width: 12 },
    { header: '顏色(標準)', key: 'color_norm', width: 14 },
    { header: '原色描述', key: 'color', width: 22 },
    { header: '皮革/材質', key: 'leather', width: 16 },
    { header: '五金', key: 'hardware', width: 14 },
    { header: '刻印/序號', key: 'stamp', width: 16 },
    { header: '年份', key: 'bag_year', width: 14 },
    { header: '使用狀況', key: 'condition', width: 14 },
    { header: '配件狀況', key: 'accessories', width: 22 },
    { header: '原幣別', key: 'currency', width: 8 },
    { header: '原幣價格', key: 'latest_price', width: 14 },
    { header: '換算台幣(TWD)', key: 'latest_price_twd', width: 15 },
    { header: '狀態', key: 'status', width: 10 },
    { header: '首次記錄日', key: 'first_seen_date', width: 12 },
    { header: '下架日期', key: 'delisted_date', width: 12 },
    { header: '商品標題', key: 'title', width: 45 },
    { header: '網址', key: 'url', width: 40 },
  ];

  const bagActiveSheet = wb.addWorksheet('精品包在架清單');
  bagActiveSheet.columns = bagCols;
  const bagDelistedSheet = wb.addWorksheet('精品包已下架紀錄');
  bagDelistedSheet.columns = bagCols;

  const bags = db
    .prepare(`SELECT * FROM items WHERE category = 'bag' ORDER BY brand, bag_model, bag_size, latest_price_twd ASC`)
    .all();
  for (const b of bags) {
    const row = b.brand === 'HERMES' && b.stamp ? { ...b, stamp: formatHermesStamp(b.stamp, b.brand) } : b;
    if (b.status === 'active') bagActiveSheet.addRow(row);
    else bagDelistedSheet.addRow(row);
  }
  styleHeader(bagActiveSheet);
  styleHeader(bagDelistedSheet);

  // 6. 異動紀錄
  const evtSheet = wb.addWorksheet('異動紀錄');
  evtSheet.columns = [
    { header: '日期', key: 'event_date', width: 12 },
    { header: '事件類型', key: 'event_type', width: 12 },
    { header: '分類', key: 'category', width: 8 },
    { header: '店家', key: 'store_name', width: 16 },
    { header: '品牌', key: 'brand', width: 15 },
    { header: '貨號', key: 'serial_no', width: 16 },
    { header: '商品標題', key: 'title', width: 42 },
    { header: '原值', key: 'old_value', width: 16 },
    { header: '新值', key: 'new_value', width: 16 },
    { header: '說明', key: 'note', width: 28 },
  ];
  const evts = db
    .prepare(`
      SELECT e.*, i.category, i.store_name, i.brand, i.serial_no, i.title
      FROM item_events e
      JOIN items i ON i.id = e.item_id
      ORDER BY e.id DESC
      LIMIT 2000
    `)
    .all();
  for (const e of evts) evtSheet.addRow(e);
  styleHeader(evtSheet);

  return wb;
}

// 支援 CLI 直接執行 npm run export
if (process.argv[1] && process.argv[1].endsWith('export-excel.mjs')) {
  const wb = await buildExcelWorkbook();
  const outPath = path.join(DATA_DIR, `價格追蹤報表_${getTaipeiDate()}.xlsx`);
  await wb.xlsx.writeFile(outPath);
  console.log('已匯出 Excel 報表:', outPath);
}
