import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const IMAGES_DIR = path.join(DATA_DIR, 'images');
export const DB_PATH = path.join(DATA_DIR, 'tracker.sqlite');

let _db = null;

export function getDb() {
  if (_db) return _db;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(IMAGES_DIR, { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  _db = db;
  return db;
}

function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS gold_prices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      crawl_date TEXT NOT NULL,
      crawled_at TEXT NOT NULL,
      store_key TEXT NOT NULL,
      store_name TEXT NOT NULL,
      metal_type TEXT NOT NULL,
      metal_label TEXT NOT NULL,
      unit TEXT NOT NULL,
      sell_price REAL,
      buy_price REAL,
      source_updated_at TEXT,
      raw_note TEXT,
      UNIQUE(crawl_date, store_key, metal_type, unit)
    );

    CREATE TABLE IF NOT EXISTS exchange_rates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      crawl_date TEXT NOT NULL,
      currency TEXT NOT NULL,
      rate_to_twd REAL NOT NULL,
      source TEXT,
      updated_at TEXT NOT NULL,
      UNIQUE(crawl_date, currency)
    );

    CREATE TABLE IF NOT EXISTS items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL,
      store_key TEXT NOT NULL,
      store_name TEXT NOT NULL,
      external_id TEXT NOT NULL,
      serial_no TEXT,
      brand TEXT NOT NULL,
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      image_url TEXT,
      local_image TEXT,
      -- Watch specs
      model_ref TEXT,
      model_base TEXT,
      series TEXT,
      dial TEXT,
      watch_year TEXT,
      case_size TEXT,
      material TEXT,
      -- Bag specs
      bag_model TEXT,
      bag_size TEXT,
      color TEXT,
      color_norm TEXT,
      leather TEXT,
      hardware TEXT,
      stamp TEXT,
      bag_year TEXT,
      -- Common condition & pricing
      condition TEXT,
      accessories TEXT,
      compare_key TEXT,
      currency TEXT NOT NULL DEFAULT 'TWD',
      latest_price REAL,
      latest_price_twd REAL,
      price_note TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      first_seen_date TEXT NOT NULL,
      last_seen_date TEXT NOT NULL,
      delisted_date TEXT,
      detail_fetched INTEGER NOT NULL DEFAULT 0,
      raw_specs TEXT,
      updated_at TEXT NOT NULL,
      UNIQUE(store_key, external_id)
    );

    CREATE TABLE IF NOT EXISTS price_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER NOT NULL,
      crawl_date TEXT NOT NULL,
      price REAL,
      price_twd REAL,
      currency TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      UNIQUE(item_id, crawl_date),
      FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS item_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER NOT NULL,
      event_date TEXT NOT NULL,
      event_type TEXT NOT NULL,
      old_value TEXT,
      new_value TEXT,
      note TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS crawl_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      crawl_date TEXT NOT NULL,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      store_key TEXT NOT NULL,
      store_name TEXT NOT NULL,
      category TEXT NOT NULL,
      status TEXT NOT NULL,
      total_seen INTEGER DEFAULT 0,
      new_items INTEGER DEFAULT 0,
      delisted_items INTEGER DEFAULT 0,
      price_changed INTEGER DEFAULT 0,
      error_message TEXT
    );

    CREATE TABLE IF NOT EXISTS watch_msrp (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      horo_id TEXT NOT NULL UNIQUE,
      brand TEXT NOT NULL,
      model_ref TEXT NOT NULL,
      model_base TEXT NOT NULL,
      series TEXT,
      msrp_twd REAL,
      price_raw TEXT,
      price_date TEXT,
      release_year TEXT,
      is_discontinued INTEGER NOT NULL DEFAULT 0,
      url TEXT,
      image_url TEXT,
      first_seen_date TEXT NOT NULL,
      last_seen_date TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS watch_msrp_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      msrp_id INTEGER NOT NULL,
      crawl_date TEXT NOT NULL,
      msrp_twd REAL,
      price_date TEXT,
      UNIQUE(msrp_id, crawl_date),
      FOREIGN KEY (msrp_id) REFERENCES watch_msrp(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS watch_msrp_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      msrp_id INTEGER NOT NULL,
      event_date TEXT NOT NULL,
      event_type TEXT NOT NULL,
      old_value TEXT,
      new_value TEXT,
      note TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (msrp_id) REFERENCES watch_msrp(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_items_cat_brand ON items(category, brand);
    CREATE INDEX IF NOT EXISTS idx_items_store_status ON items(store_key, status);
    CREATE INDEX IF NOT EXISTS idx_items_compare ON items(category, compare_key);
    CREATE INDEX IF NOT EXISTS idx_items_model ON items(model_base, dial);
    CREATE INDEX IF NOT EXISTS idx_items_bag ON items(bag_model, bag_size, color_norm);
    CREATE INDEX IF NOT EXISTS idx_price_history_item ON price_history(item_id, crawl_date);
    CREATE INDEX IF NOT EXISTS idx_events_date ON item_events(event_date, event_type);
    CREATE INDEX IF NOT EXISTS idx_gold_date ON gold_prices(crawl_date, store_key);
    CREATE INDEX IF NOT EXISTS idx_msrp_brand_base ON watch_msrp(brand, model_base);
    CREATE INDEX IF NOT EXISTS idx_msrp_brand_ref ON watch_msrp(brand, model_ref);
    CREATE INDEX IF NOT EXISTS idx_msrp_hist ON watch_msrp_history(msrp_id, crawl_date);
  `);

  // 既有資料庫自動遷移：補上 bag_year 欄位與索引
  const itemCols = db.prepare(`PRAGMA table_info(items)`).all().map((c) => c.name);
  if (!itemCols.includes('bag_year')) {
    db.exec(`ALTER TABLE items ADD COLUMN bag_year TEXT;`);
  }
  db.exec(`CREATE INDEX IF NOT EXISTS idx_items_bag_year ON items(category, bag_year);`);
}

export function upsertGoldPrice(row) {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO gold_prices (
      crawl_date, crawled_at, store_key, store_name,
      metal_type, metal_label, unit, sell_price, buy_price,
      source_updated_at, raw_note
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(crawl_date, store_key, metal_type, unit) DO UPDATE SET
      crawled_at = excluded.crawled_at,
      metal_label = excluded.metal_label,
      sell_price = excluded.sell_price,
      buy_price = excluded.buy_price,
      source_updated_at = excluded.source_updated_at,
      raw_note = excluded.raw_note
  `);
  stmt.run(
    row.crawl_date,
    row.crawled_at,
    row.store_key,
    row.store_name,
    row.metal_type,
    row.metal_label,
    row.unit,
    row.sell_price ?? null,
    row.buy_price ?? null,
    row.source_updated_at ?? null,
    row.raw_note ?? null
  );
}

export function upsertExchangeRate(crawlDate, currency, rateToTwd, source = 'api') {
  const db = getDb();
  db.prepare(`
    INSERT INTO exchange_rates (crawl_date, currency, rate_to_twd, source, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(crawl_date, currency) DO UPDATE SET
      rate_to_twd = excluded.rate_to_twd,
      source = excluded.source,
      updated_at = excluded.updated_at
  `).run(crawlDate, currency, rateToTwd, source, new Date().toISOString());
}

export function getLatestRatesMap() {
  const db = getDb();
  const rows = db.prepare(`
    SELECT currency, rate_to_twd
    FROM exchange_rates e1
    WHERE crawl_date = (
      SELECT MAX(crawl_date) FROM exchange_rates e2 WHERE e2.currency = e1.currency
    )
  `).all();
  const map = { TWD: 1, JPY: 0.215, USD: 32.2, HKD: 4.14, SGD: 24.0, AED: 8.77 };
  for (const r of rows) map[r.currency] = r.rate_to_twd;
  return map;
}

export function getExistingItem(storeKey, externalId) {
  const db = getDb();
  return db.prepare(`SELECT * FROM items WHERE store_key = ? AND external_id = ?`).get(storeKey, String(externalId));
}

export function upsertItemAndHistory(item, crawlDate, ratesMap) {
  const db = getDb();
  const now = new Date().toISOString();
  const existing = getExistingItem(item.store_key, item.external_id);
  const rate = ratesMap[item.currency || 'TWD'] || 1;
  const priceTwd = item.latest_price != null ? Math.round(item.latest_price * rate) : null;
  const status = item.status || 'active';

  let itemId;
  let isNew = false;
  let priceChanged = false;

  if (!existing) {
    isNew = true;
    const res = db.prepare(`
      INSERT INTO items (
        category, store_key, store_name, external_id, serial_no, brand, title, url,
        image_url, local_image,
        model_ref, model_base, series, dial, watch_year, case_size, material,
        bag_model, bag_size, color, color_norm, leather, hardware, stamp, bag_year,
        condition, accessories, compare_key,
        currency, latest_price, latest_price_twd, price_note,
        status, first_seen_date, last_seen_date, delisted_date, detail_fetched, raw_specs, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?,
        ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?
      )
    `).run(
      item.category, item.store_key, item.store_name, String(item.external_id), item.serial_no || null,
      item.brand, item.title, item.url,
      item.image_url || null, item.local_image || null,
      item.model_ref || null, item.model_base || null, item.series || null, item.dial || null,
      item.watch_year || null, item.case_size || null, item.material || null,
      item.bag_model || null, item.bag_size || null, item.color || null, item.color_norm || null,
      item.leather || null, item.hardware || null, item.stamp || null, item.bag_year || null,
      item.condition || null, item.accessories || null, item.compare_key || null,
      item.currency || 'TWD', item.latest_price ?? null, priceTwd, item.price_note || null,
      status, crawlDate, crawlDate, status === 'sold' ? crawlDate : null,
      item.detail_fetched ? 1 : 0,
      item.raw_specs ? JSON.stringify(item.raw_specs) : null,
      now
    );
    itemId = Number(res.lastInsertRowid);

    db.prepare(`
      INSERT INTO item_events (item_id, event_date, event_type, old_value, new_value, note, created_at)
      VALUES (?, ?, 'new', NULL, ?, ?, ?)
    `).run(
      itemId,
      crawlDate,
      item.latest_price != null ? `${item.currency} ${item.latest_price}` : (item.price_note || '電洽'),
      `${item.store_name} 新上架`,
      now
    );
  } else {
    itemId = existing.id;
    const isInquiryNote = (n) => Boolean(n && /電洽|洽詢|詢價|面議|議價|請來電|ASK/i.test(String(n)));
    const oldPrice = existing.latest_price;
    const incomingValidPrice = item.latest_price != null && Number(item.latest_price) > 0 ? Number(item.latest_price) : null;
    const incomingValidPriceTwd = incomingValidPrice != null ? priceTwd : null;

    let newPrice;
    let newPriceTwd;
    let newPriceNote;
    if (incomingValidPrice != null) {
      newPrice = incomingValidPrice;
      newPriceTwd = incomingValidPriceTwd;
      newPriceNote = item.price_note || (isInquiryNote(existing.price_note) ? null : existing.price_note);
    } else if (isInquiryNote(item.price_note)) {
      // 店家明確改為電洽／議價時，清空既有公開價格，避免殘留過期或誤抓售價
      newPrice = null;
      newPriceTwd = null;
      newPriceNote = item.price_note;
    } else {
      newPrice = existing.latest_price;
      newPriceTwd = existing.latest_price_twd;
      newPriceNote = item.price_note || existing.price_note || null;
    }

    if (oldPrice != null && incomingValidPrice != null && oldPrice !== incomingValidPrice) {
      priceChanged = true;
      const evtType = incomingValidPrice < oldPrice ? 'price_drop' : 'price_up';
      db.prepare(`
        INSERT INTO item_events (item_id, event_date, event_type, old_value, new_value, note, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        itemId,
        crawlDate,
        evtType,
        `${existing.currency} ${oldPrice}`,
        `${item.currency || existing.currency} ${incomingValidPrice}`,
        `價差 ${incomingValidPrice - oldPrice}`,
        now
      );
    }

    if (existing.status !== 'active' && status === 'active') {
      db.prepare(`
        INSERT INTO item_events (item_id, event_date, event_type, old_value, new_value, note, created_at)
        VALUES (?, ?, 'relisted', ?, 'active', ?, ?)
      `).run(itemId, crawlDate, existing.status, '商品重新上架', now);
    }

    // Merge fields: keep previously fetched detail fields if this pass didn't re-fetch detail
    const pick = (a, b) => (a != null && a !== '' ? a : b);
    db.prepare(`
      UPDATE items SET
        serial_no = ?, brand = ?, title = ?, url = ?,
        image_url = ?, local_image = ?,
        model_ref = ?, model_base = ?, series = ?, dial = ?, watch_year = ?, case_size = ?, material = ?,
        bag_model = ?, bag_size = ?, color = ?, color_norm = ?, leather = ?, hardware = ?, stamp = ?, bag_year = ?,
        condition = ?, accessories = ?, compare_key = ?,
        currency = ?, latest_price = ?, latest_price_twd = ?, price_note = ?,
        status = ?, last_seen_date = ?, delisted_date = ?, detail_fetched = ?, raw_specs = ?, updated_at = ?
      WHERE id = ?
    `).run(
      pick(item.serial_no, existing.serial_no),
      pick(item.brand, existing.brand),
      pick(item.title, existing.title),
      pick(item.url, existing.url),
      pick(item.image_url, existing.image_url),
      pick(item.local_image, existing.local_image),
      pick(item.model_ref, existing.model_ref),
      pick(item.model_base, existing.model_base),
      pick(item.series, existing.series),
      pick(item.dial, existing.dial),
      pick(item.watch_year, existing.watch_year),
      pick(item.case_size, existing.case_size),
      pick(item.material, existing.material),
      pick(item.bag_model, existing.bag_model),
      pick(item.bag_size, existing.bag_size),
      pick(item.color, existing.color),
      pick(item.color_norm, existing.color_norm),
      pick(item.leather, existing.leather),
      pick(item.hardware, existing.hardware),
      pick(item.stamp, existing.stamp),
      pick(item.bag_year, existing.bag_year),
      pick(item.condition, existing.condition),
      pick(item.accessories, existing.accessories),
      pick(item.compare_key, existing.compare_key),
      item.currency || existing.currency,
      newPrice,
      newPriceTwd,
      newPriceNote,
      status,
      crawlDate,
      status === 'active' ? null : (existing.delisted_date || crawlDate),
      item.detail_fetched ? 1 : existing.detail_fetched,
      item.raw_specs ? JSON.stringify(item.raw_specs) : existing.raw_specs,
      now,
      itemId
    );
  }

  db.prepare(`
    INSERT INTO price_history (item_id, crawl_date, price, price_twd, currency, status)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(item_id, crawl_date) DO UPDATE SET
      price = excluded.price,
      price_twd = excluded.price_twd,
      currency = excluded.currency,
      status = excluded.status
  `).run(itemId, crawlDate, item.latest_price ?? null, priceTwd, item.currency || 'TWD', status);

  return { itemId, isNew, priceChanged };
}

/**
 * 標記該店家昨天還在架上、今天完整掃描卻沒找到的商品為「已下架 (delisted)」
 */
export function markDelistedItems(storeKey, seenExternalIds, crawlDate) {
  const db = getDb();
  const now = new Date().toISOString();
  const activeRows = db.prepare(`
    SELECT id, external_id, currency, latest_price, latest_price_twd
    FROM items
    WHERE store_key = ? AND status = 'active'
  `).all(storeKey);

  const seenSet = new Set(seenExternalIds.map(String));
  let delistedCount = 0;

  const updStmt = db.prepare(`
    UPDATE items SET status = 'delisted', delisted_date = ?, updated_at = ? WHERE id = ?
  `);
  const histStmt = db.prepare(`
    INSERT INTO price_history (item_id, crawl_date, price, price_twd, currency, status)
    VALUES (?, ?, ?, ?, ?, 'delisted')
    ON CONFLICT(item_id, crawl_date) DO UPDATE SET status = 'delisted'
  `);
  const evtStmt = db.prepare(`
    INSERT INTO item_events (item_id, event_date, event_type, old_value, new_value, note, created_at)
    VALUES (?, ?, 'delisted', 'active', 'delisted', ?, ?)
  `);

  for (const row of activeRows) {
    if (!seenSet.has(String(row.external_id))) {
      updStmt.run(crawlDate, now, row.id);
      histStmt.run(row.id, crawlDate, row.latest_price, row.latest_price_twd, row.currency);
      evtStmt.run(
        row.id,
        crawlDate,
        `今日未在網站上找到，最後報價 ${row.currency} ${row.latest_price ?? '電洽'}`,
        now
      );
      delistedCount++;
    }
  }
  return delistedCount;
}

export function logCrawlRun(run) {
  const db = getDb();
  db.prepare(`
    INSERT INTO crawl_runs (
      crawl_date, started_at, finished_at, store_key, store_name, category,
      status, total_seen, new_items, delisted_items, price_changed, error_message
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    run.crawl_date,
    run.started_at,
    run.finished_at || new Date().toISOString(),
    run.store_key,
    run.store_name,
    run.category,
    run.status,
    run.total_seen || 0,
    run.new_items || 0,
    run.delisted_items || 0,
    run.price_changed || 0,
    run.error_message || null
  );
}

/**
 * 批次寫入 Horoguides 官方公價基準資料（包在 Transaction 內，數千筆只需不到 1 秒）
 */
export function upsertWatchMsrpBatch(records, crawlDate) {
  const db = getDb();
  const now = new Date().toISOString();

  const selStmt = db.prepare(`SELECT * FROM watch_msrp WHERE horo_id = ?`);
  const insStmt = db.prepare(`
    INSERT INTO watch_msrp (
      horo_id, brand, model_ref, model_base, series,
      msrp_twd, price_raw, price_date, release_year, is_discontinued,
      url, image_url, first_seen_date, last_seen_date, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const updStmt = db.prepare(`
    UPDATE watch_msrp SET
      brand = ?, model_ref = ?, model_base = ?, series = ?,
      msrp_twd = ?, price_raw = ?, price_date = ?, release_year = ?, is_discontinued = ?,
      url = ?, image_url = ?, last_seen_date = ?, updated_at = ?
    WHERE id = ?
  `);
  const histStmt = db.prepare(`
    INSERT INTO watch_msrp_history (msrp_id, crawl_date, msrp_twd, price_date)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(msrp_id, crawl_date) DO UPDATE SET
      msrp_twd = excluded.msrp_twd,
      price_date = excluded.price_date
  `);
  const evtStmt = db.prepare(`
    INSERT INTO watch_msrp_events (msrp_id, event_date, event_type, old_value, new_value, note, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  let newCount = 0;
  let priceChanged = 0;

  db.exec('BEGIN');
  try {
    for (const r of records) {
      const existing = selStmt.get(String(r.horo_id));
      let msrpId;

      if (!existing) {
        const res = insStmt.run(
          String(r.horo_id), r.brand, r.model_ref, r.model_base, r.series || null,
          r.msrp_twd ?? null, r.price_raw || null, r.price_date || null,
          r.release_year || null, r.is_discontinued ? 1 : 0,
          r.url || null, r.image_url || null,
          crawlDate, crawlDate, now
        );
        msrpId = Number(res.lastInsertRowid);
        newCount++;
      } else {
        msrpId = existing.id;
        if (existing.msrp_twd != null && r.msrp_twd != null && existing.msrp_twd !== r.msrp_twd) {
          priceChanged++;
          const diff = r.msrp_twd - existing.msrp_twd;
          const pct = ((diff / existing.msrp_twd) * 100).toFixed(1);
          evtStmt.run(
            msrpId,
            crawlDate,
            diff > 0 ? 'msrp_up' : 'msrp_down',
            `NT$ ${existing.msrp_twd}`,
            `NT$ ${r.msrp_twd}`,
            `原廠公價${diff > 0 ? '調漲' : '調降'} ${diff > 0 ? '+' : ''}${diff} (${diff > 0 ? '+' : ''}${pct}%)`,
            now
          );
        }
        if (existing.is_discontinued === 0 && r.is_discontinued) {
          evtStmt.run(msrpId, crawlDate, 'discontinued', '現行款', '已停產', 'Horoguides 標記停產', now);
        }
        updStmt.run(
          r.brand, r.model_ref, r.model_base, r.series || existing.series,
          r.msrp_twd ?? existing.msrp_twd, r.price_raw || existing.price_raw,
          r.price_date || existing.price_date, r.release_year || existing.release_year,
          r.is_discontinued ? 1 : 0,
          r.url || existing.url, r.image_url || existing.image_url,
          crawlDate, now, msrpId
        );
      }

      histStmt.run(msrpId, crawlDate, r.msrp_twd ?? null, r.price_date || null);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return { total: records.length, newCount, priceChanged };
}

/**
 * 查詢某品牌 + 型號對應的 Horoguides 官方公價基準線
 * 優先精準比對 model_ref，其次比對 model_base（現行款優先於停產款）
 */
export function lookupWatchMsrp(brand, modelRef, modelBase) {
  const db = getDb();
  const refNorm = modelRef ? String(modelRef).trim().toUpperCase().replace(/^M(?=\d{5,6})/, '') : null;
  const baseNorm = modelBase ? String(modelBase).trim().toUpperCase().replace(/^M(?=\d{5,6})/, '') : null;

  // 1. 精準型號比對
  if (refNorm) {
    const exact = db
      .prepare(`
        SELECT * FROM watch_msrp
        WHERE brand = ? AND (UPPER(model_ref) = ? OR UPPER(model_ref) LIKE ?)
        ORDER BY is_discontinued ASC, CASE WHEN msrp_twd IS NOT NULL THEN 0 ELSE 1 END, price_date DESC
        LIMIT 10
      `)
      .all(brand, refNorm, `${refNorm}-%`);
    if (exact.length) {
      return summarizeMsrpMatches(exact, 'exact');
    }
  }

  // 2. 基礎型號比對
  if (baseNorm) {
    const rows = db
      .prepare(`
        SELECT * FROM watch_msrp
        WHERE brand = ? AND UPPER(model_base) = ?
        ORDER BY is_discontinued ASC, CASE WHEN msrp_twd IS NOT NULL THEN 0 ELSE 1 END, price_date DESC
        LIMIT 30
      `)
      .all(brand, baseNorm);
    if (rows.length) {
      return summarizeMsrpMatches(rows, 'base');
    }
  }

  return null;
}

function summarizeMsrpMatches(rows, matchType) {
  const activePriced = rows.filter((r) => !r.is_discontinued && r.msrp_twd != null);
  const priced = activePriced.length ? activePriced : rows.filter((r) => r.msrp_twd != null);
  const vals = priced.map((r) => r.msrp_twd).sort((a, b) => a - b);
  const rep = priced[0] || rows[0];
  const median = vals.length ? vals[Math.floor(vals.length / 2)] : null;
  return {
    match_type: matchType,
    representative_id: rep.id,
    model_ref: rep.model_ref,
    series: rep.series,
    msrp_twd: median,
    msrp_min: vals.length ? vals[0] : null,
    msrp_max: vals.length ? vals[vals.length - 1] : null,
    price_date: rep.price_date,
    is_discontinued: rep.is_discontinued === 1,
    variant_count: rows.length,
    url: rep.url,
    variants: rows.slice(0, 12).map((r) => ({
      id: r.id,
      model_ref: r.model_ref,
      msrp_twd: r.msrp_twd,
      price_raw: r.price_raw,
      price_date: r.price_date,
      release_year: r.release_year,
      is_discontinued: r.is_discontinued === 1,
      url: r.url,
    })),
  };
}
