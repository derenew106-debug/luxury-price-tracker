import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { getDb, ROOT_DIR, IMAGES_DIR, getLatestRatesMap, lookupWatchMsrp } from './db.mjs';
import { buildExcelWorkbook } from './export-excel.mjs';
import { getTaipeiDate } from './utils.mjs';

const execFileAsync = promisify(execFile);
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const PORT = Number(process.env.PORT || 3456);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function sendJson(res, data, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function serveStaticFile(res, filePath) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404);
    res.end('Not Found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
  });
  fs.createReadStream(filePath).pipe(res);
}

function handleOverview() {
  const db = getDb();
  const counts = db.prepare(`
    SELECT category, status, COUNT(*) as cnt
    FROM items
    GROUP BY category, status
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
    WHERE id IN (
      SELECT MAX(id) FROM crawl_runs GROUP BY store_key
    )
    ORDER BY category, store_name
  `).all();

  const latestEventDate = db.prepare(`SELECT MAX(event_date) as d FROM item_events`).get()?.d || getTaipeiDate();
  const todayEvents = db.prepare(`
    SELECT event_type, COUNT(*) as cnt
    FROM item_events
    WHERE event_date = ?
    GROUP BY event_type
  `).all(latestEventDate);

  const msrpStats = db.prepare(`
    SELECT COUNT(*) as total,
           SUM(CASE WHEN msrp_twd IS NOT NULL THEN 1 ELSE 0 END) as priced,
           SUM(CASE WHEN is_discontinued = 0 THEN 1 ELSE 0 END) as current_cnt,
           MAX(last_seen_date) as last_date
    FROM watch_msrp
  `).get();

  return {
    today: getTaipeiDate(),
    latestEventDate,
    rates: getLatestRatesMap(),
    counts,
    storeStats,
    recentRuns,
    todayEvents,
    msrpStats,
  };
}

/**
 * 批次取得每個 (brand, model_base) 的 Horoguides 公價摘要 Map，供列表與跨店對比快速查表
 */
function buildMsrpBaseMap() {
  const db = getDb();
  const rows = db.prepare(`
    SELECT brand, UPPER(model_base) as model_base,
           MIN(CASE WHEN is_discontinued = 0 AND msrp_twd IS NOT NULL THEN msrp_twd END) as active_min,
           MAX(CASE WHEN is_discontinued = 0 AND msrp_twd IS NOT NULL THEN msrp_twd END) as active_max,
           ROUND(AVG(CASE WHEN is_discontinued = 0 AND msrp_twd IS NOT NULL THEN msrp_twd END)) as active_avg,
           MIN(CASE WHEN msrp_twd IS NOT NULL THEN msrp_twd END) as all_min,
           MAX(CASE WHEN msrp_twd IS NOT NULL THEN msrp_twd END) as all_max,
           ROUND(AVG(CASE WHEN msrp_twd IS NOT NULL THEN msrp_twd END)) as all_avg,
           MAX(price_date) as price_date,
           MIN(is_discontinued) as min_disc,
           MAX(url) as url
    FROM watch_msrp
    GROUP BY brand, UPPER(model_base)
  `).all();

  const map = new Map();
  for (const r of rows) {
    const msrpMin = r.active_min ?? r.all_min ?? null;
    const msrpMax = r.active_max ?? r.all_max ?? null;
    const msrpAvg = r.active_avg ?? r.all_avg ?? null;
    map.set(`${r.brand}|${r.model_base}`, {
      msrp_twd: msrpAvg,
      msrp_min: msrpMin,
      msrp_max: msrpMax,
      price_date: r.price_date,
      is_discontinued: r.min_disc === 1,
      url: r.url,
    });
  }
  return map;
}

function calcPremiumPct(marketPrice, msrp) {
  if (marketPrice == null || msrp == null || msrp <= 0) return null;
  return Number((((marketPrice - msrp) / msrp) * 100).toFixed(1));
}

/**
 * Horoguides 新錶原廠公價 vs 二手市場價格對照 API
 */
function handleMsrp(url) {
  const db = getDb();
  const p = url.searchParams;
  const brand = p.get('brand');
  const q = (p.get('q') || '').trim();
  const disc = p.get('discontinued') || 'all';
  const market = p.get('market') || 'matched';
  const sort = p.get('sort') || 'stores_desc';
  const limit = Math.min(300, Math.max(1, Number(p.get('limit') || 120)));

  const where = ['1=1'];
  const args = [];
  if (brand && brand !== 'all') {
    where.push('brand = ?');
    args.push(brand);
  }
  if (disc === 'active') where.push('is_discontinued = 0');
  else if (disc === 'discontinued') where.push('is_discontinued = 1');

  if (q) {
    where.push('(model_base LIKE ? OR model_ref LIKE ? OR series LIKE ?)');
    const like = `%${q}%`;
    args.push(like, like, like);
  }

  // 聚合 Horoguides 公價（按 brand + model_base）
  const msrpGroups = db.prepare(`
    SELECT brand, UPPER(model_base) as model_base,
           MAX(series) as series,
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
           MAX(image_url) as horo_image
    FROM watch_msrp
    WHERE ${where.join(' AND ')}
    GROUP BY brand, UPPER(model_base)
  `).all(...args);

  // 聚合目前二手在架市場價格（按 brand + model_base）
  const marketRows = db.prepare(`
    SELECT brand, UPPER(model_base) as model_base,
           COUNT(*) as item_count,
           COUNT(DISTINCT store_key) as store_count,
           MIN(CASE WHEN latest_price_twd IS NOT NULL AND latest_price_twd > 0 THEN latest_price_twd END) as market_min,
           MAX(CASE WHEN latest_price_twd IS NOT NULL AND latest_price_twd > 0 THEN latest_price_twd END) as market_max,
           ROUND(AVG(CASE WHEN latest_price_twd IS NOT NULL AND latest_price_twd > 0 THEN latest_price_twd END)) as market_avg,
           MAX(local_image) as local_image
    FROM items
    WHERE category = 'watch' AND status = 'active' AND model_base IS NOT NULL AND model_base != ''
    GROUP BY brand, UPPER(model_base)
  `).all();

  const marketMap = new Map(marketRows.map((r) => [`${r.brand}|${r.model_base}`, r]));

  let combined = [];
  for (const g of msrpGroups) {
    const mk = marketMap.get(`${g.brand}|${g.model_base}`) || null;
    if (market === 'matched' && !mk) continue;

    const msrpAvg = g.active_avg ?? g.all_avg ?? null;
    const msrpMin = g.active_min ?? g.all_min ?? null;
    const msrpMax = g.active_max ?? g.all_max ?? null;
    const marketAvg = mk?.market_avg ?? null;
    const marketMin = mk?.market_min ?? null;
    const premiumAvgPct = calcPremiumPct(marketAvg, msrpAvg);
    const premiumMinPct = calcPremiumPct(marketMin, msrpAvg);
    const spreadAvg = marketAvg != null && msrpAvg != null ? Math.round(marketAvg - msrpAvg) : null;

    combined.push({
      brand: g.brand,
      model_base: g.model_base,
      series: g.series,
      variant_count: g.variant_count,
      msrp_twd: msrpAvg,
      msrp_min: msrpMin,
      msrp_max: msrpMax,
      price_date: g.price_date,
      latest_year: g.latest_year,
      is_discontinued: g.min_disc === 1,
      horo_url: g.horo_url,
      image: mk?.local_image ? './' + mk.local_image.replace(/^\/+/, '') : g.horo_image,
      store_count: mk?.store_count || 0,
      item_count: mk?.item_count || 0,
      market_min: marketMin,
      market_avg: marketAvg,
      market_max: mk?.market_max ?? null,
      spread_avg: spreadAvg,
      premium_avg_pct: premiumAvgPct,
      premium_min_pct: premiumMinPct,
    });
  }

  const sorters = {
    stores_desc: (a, b) => (b.store_count - a.store_count) || (b.item_count - a.item_count) || ((b.msrp_twd || 0) - (a.msrp_twd || 0)),
    premium_desc: (a, b) => (b.premium_avg_pct ?? -9999) - (a.premium_avg_pct ?? -9999),
    premium_asc: (a, b) => (a.premium_avg_pct ?? 9999) - (b.premium_avg_pct ?? 9999),
    msrp_desc: (a, b) => (b.msrp_twd ?? -1) - (a.msrp_twd ?? -1),
    msrp_asc: (a, b) => (a.msrp_twd ?? 999999999) - (b.msrp_twd ?? 999999999),
  };
  combined.sort(sorters[sort] || sorters.stores_desc);

  const msrpEvents = db.prepare(`
    SELECT e.*, m.brand, m.model_ref, m.model_base, m.series, m.url
    FROM watch_msrp_events e
    JOIN watch_msrp m ON m.id = e.msrp_id
    ORDER BY e.id DESC
    LIMIT 30
  `).all();

  return {
    total: combined.length,
    items: combined.slice(0, limit),
    events: msrpEvents,
  };
}

function handleGold() {
  const db = getDb();
  const latestDate = db.prepare(`SELECT MAX(crawl_date) as d FROM gold_prices`).get()?.d || null;
  const latest = latestDate
    ? db.prepare(`SELECT * FROM gold_prices WHERE crawl_date = ? ORDER BY metal_type, unit, store_key`).all(latestDate)
    : [];

  // 橫向對比（同日同品項同單位：展寬 vs 詮美）
  const compareMap = new Map();
  for (const r of latest) {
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

  // 歷史走勢（最近 90 天，黃金條塊 & 黃金飾金，台錢）
  const history = db.prepare(`
    SELECT crawl_date, store_key, store_name, metal_type, unit, sell_price, buy_price
    FROM gold_prices
    WHERE unit = '台錢' AND metal_type IN ('gold_bar', 'gold_jewelry')
    ORDER BY crawl_date ASC
  `).all();

  return {
    latestDate,
    comparison: [...compareMap.values()],
    history,
  };
}

function handleFilters(url) {
  const db = getDb();
  const p = url.searchParams;
  const cat = p.get('category') || 'watch';
  const mode = p.get('mode') || 'list';
  const status = p.get('status') || 'all';
  const store = p.get('store') || 'all';
  const brand = p.get('brand') || 'all';

  const buildWhere = (omit = new Set()) => {
    const where = ['category = ?'];
    const args = [cat];
    if (mode === 'compare') {
      if (cat === 'watch') where.push(`model_base IS NOT NULL AND model_base != ''`);
      else where.push(`bag_model IS NOT NULL AND bag_model != ''`);
    }
    if (status && status !== 'all') {
      if (status === 'gone') where.push(`status IN ('delisted', 'sold')`);
      else {
        where.push('status = ?');
        args.push(status);
      }
    }
    const addEq = (key, col, val) => {
      if (!omit.has(key) && val && val !== 'all') {
        where.push(`${col} = ?`);
        args.push(val);
      }
    };
    addEq('store', 'store_key', store);
    addEq('brand', 'brand', brand);

    if (cat === 'watch') {
      addEq('series', 'series', p.get('series'));
      addEq('dial', 'dial', p.get('dial'));
      addEq('year', 'watch_year', p.get('year'));
    } else {
      addEq('bag_model', 'bag_model', p.get('bag_model'));
      addEq('bag_size', 'bag_size', p.get('bag_size'));
      addEq('color_norm', 'color_norm', p.get('color_norm'));
      addEq('leather', 'leather', p.get('leather'));
      addEq('hardware', 'hardware', p.get('hardware'));
      addEq('year', 'bag_year', p.get('year'));
    }
    return { sql: where.join(' AND '), args };
  };

  const facet = (col, omitKeys = [], orderDesc = false) => {
    const { sql, args } = buildWhere(new Set(omitKeys));
    return db
      .prepare(`
        SELECT ${col} as value, COUNT(*) as cnt
        FROM items
        WHERE ${sql} AND ${col} IS NOT NULL AND ${col} != ''
        GROUP BY ${col}
        ORDER BY ${orderDesc ? `${col} DESC` : `cnt DESC, ${col} ASC`}
      `)
      .all(...args);
  };

  const storesWhere = buildWhere(new Set(['store']));
  const stores = db
    .prepare(`
      SELECT store_key, store_name, COUNT(*) as cnt
      FROM items
      WHERE ${storesWhere.sql}
      GROUP BY store_key, store_name
      ORDER BY cnt DESC, store_name ASC
    `)
    .all(...storesWhere.args);

  if (cat === 'watch') {
    return {
      stores,
      brands: facet('brand', ['brand', 'series', 'dial', 'year']),
      series: facet('series', ['series', 'dial', 'year']),
      dials: facet('dial', ['dial']),
      years: facet('watch_year', ['year'], true),
      models: facet('model_base', ['model_base']),
    };
  }
  return {
    stores,
    brands: facet('brand', ['brand', 'bag_model', 'bag_size', 'color_norm', 'leather', 'hardware', 'year']),
    bag_models: facet('bag_model', ['bag_model', 'bag_size', 'color_norm', 'leather', 'hardware', 'year']),
    bag_sizes: facet('bag_size', ['bag_size']),
    colors: facet('color_norm', ['color_norm']),
    leathers: facet('leather', ['leather']),
    hardwares: facet('hardware', ['hardware']),
    years: facet('bag_year', ['year'], true),
  };
}

function handleItems(url) {
  const db = getDb();
  const p = url.searchParams;
  const where = ['1=1'];
  const args = [];

  const eq = (param, col) => {
    const v = p.get(param);
    if (v && v !== 'all') {
      where.push(`${col} = ?`);
      args.push(v);
    }
  };

  eq('category', 'category');
  eq('store', 'store_key');
  eq('brand', 'brand');
  eq('dial', 'dial');
  const yearParam = p.get('year');
  if (yearParam && yearParam !== 'all') {
    where.push(p.get('category') === 'bag' ? 'bag_year = ?' : 'watch_year = ?');
    args.push(yearParam);
  }
  eq('series', 'series');
  eq('model_base', 'model_base');
  eq('bag_model', 'bag_model');
  eq('bag_size', 'bag_size');
  eq('color_norm', 'color_norm');
  eq('leather', 'leather');
  eq('hardware', 'hardware');

  const status = p.get('status');
  if (status && status !== 'all') {
    if (status === 'gone') {
      where.push(`status IN ('delisted', 'sold')`);
    } else {
      where.push(`status = ?`);
      args.push(status);
    }
  }

  const q = (p.get('q') || '').trim();
  if (q) {
    where.push(`(
      title LIKE ? OR model_ref LIKE ? OR model_base LIKE ? OR serial_no LIKE ?
      OR dial LIKE ? OR bag_model LIKE ? OR color LIKE ? OR color_norm LIKE ? OR leather LIKE ?
      OR stamp LIKE ? OR bag_year LIKE ?
    )`);
    const like = `%${q}%`;
    for (let i = 0; i < 11; i++) args.push(like);
  }

  const sortMap = {
    price_asc: 'CASE WHEN latest_price_twd IS NULL THEN 1 ELSE 0 END, latest_price_twd ASC',
    price_desc: 'CASE WHEN latest_price_twd IS NULL THEN 1 ELSE 0 END, latest_price_twd DESC',
    newest: 'first_seen_date DESC, id DESC',
    delisted: 'CASE WHEN delisted_date IS NULL THEN 1 ELSE 0 END, delisted_date DESC, id DESC',
    updated: 'updated_at DESC',
  };
  const orderBy = sortMap[p.get('sort')] || sortMap.newest;

  const limit = Math.min(200, Math.max(1, Number(p.get('limit') || 60)));
  const page = Math.max(1, Number(p.get('page') || 1));
  const offset = (page - 1) * limit;

  const whereSql = where.join(' AND ');
  const total = db.prepare(`SELECT COUNT(*) as c FROM items WHERE ${whereSql}`).get(...args).c;
  const rows = db
    .prepare(`SELECT * FROM items WHERE ${whereSql} ORDER BY ${orderBy} LIMIT ? OFFSET ?`)
    .all(...args, limit, offset);

  if (p.get('category') === 'watch' && rows.length) {
    const msrpMap = buildMsrpBaseMap();
    for (const r of rows) {
      const m = r.model_base ? msrpMap.get(`${r.brand}|${String(r.model_base).toUpperCase()}`) : null;
      r.msrp_twd = m?.msrp_twd ?? null;
      r.msrp_min = m?.msrp_min ?? null;
      r.msrp_max = m?.msrp_max ?? null;
      r.premium_pct = calcPremiumPct(r.latest_price_twd, r.msrp_twd);
    }
  }

  return { total, page, limit, items: rows };
}

function handleItemDetail(id) {
  const db = getDb();
  const item = db.prepare(`SELECT * FROM items WHERE id = ?`).get(Number(id));
  if (!item) return null;
  const history = db
    .prepare(`SELECT * FROM price_history WHERE item_id = ? ORDER BY crawl_date ASC`)
    .all(item.id);
  const events = db
    .prepare(`SELECT * FROM item_events WHERE item_id = ? ORDER BY id DESC LIMIT 50`)
    .all(item.id);

  let msrp = null;
  let msrpHistory = [];
  if (item.category === 'watch') {
    msrp = lookupWatchMsrp(item.brand, item.model_ref, item.model_base);
    if (msrp?.representative_id) {
      msrpHistory = db
        .prepare(`SELECT crawl_date, msrp_twd, price_date FROM watch_msrp_history WHERE msrp_id = ? ORDER BY crawl_date ASC`)
        .all(msrp.representative_id);
    }
  }

  return {
    ...item,
    raw_specs: item.raw_specs ? JSON.parse(item.raw_specs) : null,
    history,
    events,
    msrp,
    msrp_history: msrpHistory,
    premium_pct: calcPremiumPct(item.latest_price_twd, msrp?.msrp_twd),
  };
}

/**
 * 手錶跨店橫向對比 API
 */
function handleCompareWatches(url) {
  const db = getDb();
  const p = url.searchParams;
  const brand = p.get('brand');
  const series = p.get('series');
  const modelBase = (p.get('model_base') || '').trim();
  const dial = p.get('dial');
  const year = p.get('year');
  const status = p.get('status') || 'active';
  const q = (p.get('q') || '').trim();

  const where = [`category = 'watch'`, `model_base IS NOT NULL`, `model_base != ''`];
  const args = [];
  if (brand && brand !== 'all') {
    where.push('brand = ?');
    args.push(brand);
  }
  if (series && series !== 'all') {
    where.push('series = ?');
    args.push(series);
  }
  if (status === 'active') where.push(`status = 'active'`);
  else if (status === 'gone') where.push(`status != 'active'`);

  if (dial && dial !== 'all') {
    where.push('dial = ?');
    args.push(dial);
  }
  if (year && year !== 'all') {
    where.push('watch_year = ?');
    args.push(year);
  }
  if (q) {
    where.push(`(model_base LIKE ? OR model_ref LIKE ? OR title LIKE ? OR series LIKE ?)`);
    const like = `%${q}%`;
    args.push(like, like, like, like);
  }

  // 若指定單一型號 -> 回傳完整 6 家店橫向並排矩陣
  if (modelBase) {
    where.push('model_base = ?');
    args.push(modelBase);
    const items = db
      .prepare(`
        SELECT * FROM items
        WHERE ${where.join(' AND ')}
        ORDER BY CASE WHEN latest_price_twd IS NULL THEN 1 ELSE 0 END, latest_price_twd ASC
      `)
      .all(...args);

    const byStore = {};
    const primaryBrand = items[0]?.brand || (brand && brand !== 'all' ? brand : null);
    const msrp = primaryBrand ? lookupWatchMsrp(primaryBrand, null, modelBase) : null;

    for (const it of items) {
      it.msrp_twd = msrp?.msrp_twd ?? null;
      it.premium_pct = calcPremiumPct(it.latest_price_twd, msrp?.msrp_twd);
      if (!byStore[it.store_key]) {
        byStore[it.store_key] = { store_key: it.store_key, store_name: it.store_name, items: [] };
      }
      byStore[it.store_key].items.push(it);
    }

    const priced = items.filter((i) => i.latest_price_twd != null && i.latest_price_twd > 0).map((i) => i.latest_price_twd);
    const avgPrice = priced.length ? Math.round(priced.reduce((a, b) => a + b, 0) / priced.length) : null;
    const minPrice = priced.length ? Math.min(...priced) : null;
    return {
      mode: 'detail',
      model_base: modelBase,
      total: items.length,
      storeCount: Object.keys(byStore).length,
      minPrice,
      maxPrice: priced.length ? Math.max(...priced) : null,
      avgPrice,
      msrp,
      premiumAvgPct: calcPremiumPct(avgPrice, msrp?.msrp_twd),
      premiumMinPct: calcPremiumPct(minPrice, msrp?.msrp_twd),
      stores: Object.values(byStore),
      items,
    };
  }

  // 否則回傳所有型號的跨店總覽對比表（優先列出多家店皆有庫存的型號，並附上 Horoguides 公價與溢價率！）
  const groups = db
    .prepare(`
      SELECT
        brand,
        model_base,
        MAX(series) as series,
        COUNT(*) as item_count,
        COUNT(DISTINCT store_key) as store_count,
        GROUP_CONCAT(DISTINCT store_name) as store_names,
        GROUP_CONCAT(DISTINCT dial) as dials,
        MIN(CASE WHEN latest_price_twd IS NOT NULL AND latest_price_twd > 0 THEN latest_price_twd END) as min_price,
        MAX(CASE WHEN latest_price_twd IS NOT NULL AND latest_price_twd > 0 THEN latest_price_twd END) as max_price,
        ROUND(AVG(CASE WHEN latest_price_twd IS NOT NULL AND latest_price_twd > 0 THEN latest_price_twd END)) as avg_price,
        MAX(local_image) as sample_image
      FROM items
      WHERE ${where.join(' AND ')}
      GROUP BY brand, model_base
      ORDER BY store_count DESC, item_count DESC, brand, model_base
      LIMIT 150
    `)
    .all(...args);

  const msrpMap = buildMsrpBaseMap();
  for (const g of groups) {
    const m = msrpMap.get(`${g.brand}|${String(g.model_base).toUpperCase()}`);
    g.msrp_twd = m?.msrp_twd ?? null;
    g.msrp_min = m?.msrp_min ?? null;
    g.msrp_max = m?.msrp_max ?? null;
    g.msrp_date = m?.price_date ?? null;
    g.premium_avg_pct = calcPremiumPct(g.avg_price, g.msrp_twd);
    g.premium_min_pct = calcPremiumPct(g.min_price, g.msrp_twd);
  }

  return { mode: 'summary', groups };
}

/**
 * 精品包跨店橫向對比 API（自動換算 TWD 並保留原幣別價格）
 * 支援 split_color:
 *   - 'bk' (預設): 愛馬仕 柏金 (Birkin) 與 凱莉 (Kelly) 系列皆按「款式 × 尺寸 × 顏色」獨立拆出
 *   - 'all': 全部精品包皆按「款式 × 尺寸 × 顏色」獨立拆出
 *   - 'none': 全部包款依「款式 × 尺寸」合併
 */
function handleCompareBags(url) {
  const db = getDb();
  const p = url.searchParams;
  const brand = p.get('brand');
  const bagModel = (p.get('bag_model') || '').trim();
  const bagSize = (p.get('bag_size') || '').trim();
  const view = (p.get('view') || '').trim();
  const colorNorm = p.get('color_norm');
  const leather = p.get('leather');
  const hardware = p.get('hardware');
  const year = p.get('year');
  const splitColor = p.get('split_color') || 'bk';
  const status = p.get('status') || 'active';
  const q = (p.get('q') || '').trim();

  const where = [`category = 'bag'`, `bag_model IS NOT NULL`, `bag_model != ''`];
  const args = [];
  if (brand && brand !== 'all') {
    where.push('brand = ?');
    args.push(brand);
  }
  if (status === 'active') where.push(`status = 'active'`);
  else if (status === 'gone') where.push(`status != 'active'`);

  if (leather && leather !== 'all') {
    where.push('leather = ?');
    args.push(leather);
  }
  if (hardware && hardware !== 'all') {
    where.push('hardware = ?');
    args.push(hardware);
  }
  if (year && year !== 'all') {
    where.push('bag_year = ?');
    args.push(year);
  }
  if (q) {
    where.push(`(bag_model LIKE ? OR bag_size LIKE ? OR color LIKE ? OR color_norm LIKE ? OR leather LIKE ? OR stamp LIKE ? OR bag_year LIKE ? OR title LIKE ?)`);
    const like = `%${q}%`;
    args.push(like, like, like, like, like, like, like, like);
  }

  // 指定單一包款進入並排矩陣（view=detail，或未指定 view 且傳入具體 bag_model 時向下相容）
  const isDetail = view === 'detail' || (view !== 'summary' && bagModel && bagModel !== 'all');
  if (isDetail && bagModel && bagModel !== 'all') {
    const baseWhere = [...where, 'bag_model = ?'];
    const baseArgs = [...args, bagModel];

    if (bagSize && bagSize !== 'all' && bagSize !== '__ANY__') {
      baseWhere.push(`COALESCE(bag_size, '') = ?`);
      baseArgs.push(bagSize === 'STD' ? '' : bagSize);
    }

    // 先查該「款式 × 尺寸」所有可選顏色清單，方便前端一鍵切換顏色
    const availableColors = db
      .prepare(`
        SELECT COALESCE(color_norm, '未標示顏色') as color_label, COUNT(*) as cnt
        FROM items
        WHERE ${baseWhere.join(' AND ')}
        GROUP BY COALESCE(color_norm, '未標示顏色')
        ORDER BY cnt DESC, color_label ASC
      `)
      .all(...baseArgs);

    const detailWhere = [...baseWhere];
    const detailArgs = [...baseArgs];
    if (colorNorm && colorNorm !== 'all' && colorNorm !== '__ANY__') {
      if (colorNorm === '未標示顏色') {
        detailWhere.push(`(color_norm IS NULL OR color_norm = '')`);
      } else {
        detailWhere.push('color_norm = ?');
        detailArgs.push(colorNorm);
      }
    }

    const items = db
      .prepare(`
        SELECT * FROM items
        WHERE ${detailWhere.join(' AND ')}
        ORDER BY CASE WHEN latest_price_twd IS NULL THEN 1 ELSE 0 END, latest_price_twd ASC
      `)
      .all(...detailArgs);

    const byStore = {};
    for (const it of items) {
      if (!byStore[it.store_key]) {
        byStore[it.store_key] = { store_key: it.store_key, store_name: it.store_name, items: [] };
      }
      byStore[it.store_key].items.push(it);
    }

    const priced = items.filter((i) => i.latest_price_twd != null && i.latest_price_twd > 0).map((i) => i.latest_price_twd);
    return {
      mode: 'detail',
      bag_model: bagModel,
      bag_size: bagSize || '全部尺寸',
      color_norm: colorNorm && colorNorm !== 'all' ? colorNorm : null,
      availableColors,
      total: items.length,
      storeCount: Object.keys(byStore).length,
      minPriceTwd: priced.length ? Math.min(...priced) : null,
      maxPriceTwd: priced.length ? Math.max(...priced) : null,
      avgPriceTwd: priced.length ? Math.round(priced.reduce((a, b) => a + b, 0) / priced.length) : null,
      stores: Object.values(byStore),
      items,
    };
  }

  // 摘要列表模式：若篩選特定款式、尺寸、顏色先套用
  if (bagModel && bagModel !== 'all') {
    where.push('bag_model = ?');
    args.push(bagModel);
  }
  if (bagSize && bagSize !== 'all' && bagSize !== '__ANY__') {
    where.push(`COALESCE(bag_size, '') = ?`);
    args.push(bagSize === 'STD' ? '' : bagSize);
  }
  if (colorNorm && colorNorm !== 'all') {
    if (colorNorm === '未標示顏色') where.push(`(color_norm IS NULL OR color_norm = '')`);
    else {
      where.push('color_norm = ?');
      args.push(colorNorm);
    }
  }

  // 決定分組 SQL：
  // bk 模式 -> 愛馬仕 Birkin / Kelly 全系列強制依「款式 × 尺寸 × 顏色」拆開，其餘依「款式 × 尺寸」
  // all 模式 -> 全部包款依「款式 × 尺寸 × 顏色」拆開
  // none 模式 -> 全部依「款式 × 尺寸」
  let colorGroupExpr = `''`;
  if (splitColor === 'all') {
    colorGroupExpr = `COALESCE(NULLIF(color_norm, ''), '未標示顏色')`;
  } else if (splitColor === 'bk') {
    colorGroupExpr = `CASE
      WHEN brand = 'HERMES' AND (bag_model LIKE '%Birkin%' OR bag_model LIKE '%Kelly%')
      THEN COALESCE(NULLIF(color_norm, ''), '未標示顏色')
      ELSE ''
    END`;
  }

  const groups = db
    .prepare(`
      SELECT
        brand,
        bag_model,
        COALESCE(NULLIF(bag_size, ''), 'STD') as bag_size,
        ${colorGroupExpr} as group_color,
        COUNT(*) as item_count,
        COUNT(DISTINCT store_key) as store_count,
        GROUP_CONCAT(DISTINCT store_name) as store_names,
        GROUP_CONCAT(DISTINCT color_norm) as colors,
        MIN(CASE WHEN latest_price_twd IS NOT NULL THEN latest_price_twd END) as min_price_twd,
        MAX(CASE WHEN latest_price_twd IS NOT NULL THEN latest_price_twd END) as max_price_twd,
        ROUND(AVG(CASE WHEN latest_price_twd IS NOT NULL THEN latest_price_twd END)) as avg_price_twd,
        MAX(CASE WHEN local_image IS NOT NULL THEN local_image END) as sample_image,
        MAX(CASE WHEN image_url IS NOT NULL AND image_url NOT LIKE '%loading_trans%' THEN image_url END) as sample_image_url
      FROM items
      WHERE ${where.join(' AND ')}
      GROUP BY brand, bag_model, COALESCE(NULLIF(bag_size, ''), 'STD'), ${colorGroupExpr}
      ORDER BY
        CASE WHEN brand = 'HERMES' AND (bag_model LIKE '%Birkin%' OR bag_model LIKE '%Kelly%') THEN 0 ELSE 1 END,
        store_count DESC, item_count DESC, brand, bag_model, bag_size, group_color
      LIMIT 300
    `)
    .all(...args);

  return { mode: 'summary', split_color: splitColor, groups };
}

function handleEvents(url) {
  const db = getDb();
  const type = url.searchParams.get('type');
  const category = url.searchParams.get('category');
  const limit = Math.min(200, Number(url.searchParams.get('limit') || 80));
  const conds = [];
  const args = [];
  if (category && category !== 'all') {
    conds.push('i.category = ?');
    args.push(category);
  }
  if (type && type !== 'all') {
    conds.push('e.event_type = ?');
    args.push(type);
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  args.push(limit);

  const rows = db
    .prepare(`
      SELECT e.*, i.category, i.store_key, i.store_name, i.brand, i.serial_no,
             i.title, i.url, i.image_url, i.local_image, i.model_base, i.dial, i.bag_model, i.bag_size, i.color_norm
      FROM item_events e
      JOIN items i ON i.id = e.item_id
      ${where}
      ORDER BY e.id DESC
      LIMIT ?
    `)
    .all(...args);

  return { events: rows };
}

// 初始化資料庫
getDb();

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
    const pathname = decodeURIComponent(url.pathname);

    if (pathname === '/api/overview') return sendJson(res, handleOverview());
    if (pathname === '/api/gold') return sendJson(res, handleGold());
    if (pathname === '/api/msrp') return sendJson(res, handleMsrp(url));
    if (pathname === '/api/filters') return sendJson(res, handleFilters(url));
    if (pathname === '/api/items') return sendJson(res, handleItems(url));
    if (pathname === '/api/compare/watches') return sendJson(res, handleCompareWatches(url));
    if (pathname === '/api/compare/bags') return sendJson(res, handleCompareBags(url));
    if (pathname === '/api/events') return sendJson(res, handleEvents(url));

    const itemMatch = pathname.match(/^\/api\/items\/(\d+)$/);
    if (itemMatch) {
      const detail = handleItemDetail(itemMatch[1]);
      if (!detail) return sendJson(res, { error: 'Not found' }, 404);
      return sendJson(res, detail);
    }

    if (pathname === '/api/export/excel') {
      const wb = await buildExcelWorkbook();
      const buf = await wb.xlsx.writeBuffer();
      const filename = encodeURIComponent(`價格追蹤報表_${getTaipeiDate()}.xlsx`);
      res.writeHead(200, {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename*=UTF-8''${filename}`,
      });
      res.end(Buffer.from(buf));
      return;
    }

    if (pathname === '/api/sync' && req.method === 'POST') {
      try {
        const { stdout, stderr } = await execFileAsync('git', ['pull', '--ff-only'], { cwd: ROOT_DIR });
        return sendJson(res, { ok: true, output: (stdout + '\n' + stderr).trim() });
      } catch (err) {
        return sendJson(res, { ok: false, error: err.message }, 200);
      }
    }

    // 圖片靜態路由：/images/<store_key>/<file>
    if (pathname.startsWith('/images/')) {
      const rel = pathname.slice('/images/'.length);
      const safePath = path.resolve(IMAGES_DIR, rel);
      if (!safePath.startsWith(IMAGES_DIR)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      return serveStaticFile(res, safePath);
    }

    // 前端靜態檔案
    const staticRel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const staticFile = path.resolve(PUBLIC_DIR, staticRel);
    if (staticFile.startsWith(PUBLIC_DIR) && fs.existsSync(staticFile) && fs.statSync(staticFile).isFile()) {
      return serveStaticFile(res, staticFile);
    }

    serveStaticFile(res, path.join(PUBLIC_DIR, 'index.html'));
  } catch (err) {
    console.error('Server error:', err);
    sendJson(res, { error: err.message }, 500);
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`價格追蹤儀表板已啟動：http://127.0.0.1:${PORT}`);
});
