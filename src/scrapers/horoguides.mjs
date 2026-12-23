import { DEFAULT_UA, sleep, cleanText } from '../utils.mjs';
import { getDb, upsertWatchMsrpBatch, logCrawlRun } from '../db.mjs';

const BASE = 'https://horoguides.com';

const BRANDS = [
  { brand: 'ROLEX', slug: 'rolex' },
  { brand: 'PATEK PHILIPPE', slug: 'patek-philippe' },
  { brand: 'AUDEMARS PIGUET', slug: 'audemars-piguet' },
  { brand: 'A. LANGE & SOHNE', slug: 'a-lange-s%C3%96hne' },
];

function decodeHtmlEntities(s) {
  return String(s || '')
    .replace(/&dollar;/gi, '$')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .trim();
}

function parseHoroPrice(raw) {
  const text = decodeHtmlEntities(raw);
  if (!text || /電洽|詢價|未定|N\/A/i.test(text)) return { msrp: null, text: text || '電洽' };
  const m = text.match(/NT\$\s*([\d,]+)/i) || text.match(/([\d,]{5,9})/);
  if (!m) return { msrp: null, text };
  const num = Number(m[1].replace(/,/g, ''));
  return { msrp: num >= 10000 ? num : null, text };
}

/**
 * 將 Horoguides 的完整原廠型號正規化為跨店對比基礎型號 model_base
 * 例：
 *   ROLEX: 126334-0033 -> 126334, M124060-0001 -> 124060, 126711CHNR-0002 -> 126711CHNR
 *   PP:    5711/1A-010 -> 5711/1A, 5167A-001 -> 5167A, 5610/1P-001 -> 5610/1P
 *   AP:    15510ST.OO.1320ST.10 -> 15510ST, 26450ST.OO.1356ST.01-B -> 26450ST
 */
function deriveModelBase(brand, rawName) {
  const s = cleanText(rawName).toUpperCase().replace(/^M(?=\d{5,6})/, '');
  if (brand === 'AUDEMARS PIGUET') {
    const m = s.match(/^(\d{5}[A-Z]{2})/);
    if (m) return m[1];
    return s.split('.')[0].split('-')[0];
  }
  if (brand === 'PATEK PHILIPPE') {
    const m = s.match(/^(\d{4}(?:\/\d{1,3})?[A-Z]{0,2})/);
    if (m) return m[1];
    return s.replace(/-\d{3}$/, '');
  }
  if (brand === 'A. LANGE & SOHNE') {
    const m = s.match(/(\d{3}\.\d{3})/);
    if (m) return m[1];
    return s.split('/')[0].split(' ')[0];
  }
  // ROLEX
  const m = s.match(/^(\d{4,6}[A-Z]{0,5})/);
  if (m) return m[1];
  return s.split('-')[0];
}

async function fetchHoroPage(cookies, pageUrl, page, limit = 100) {
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    try {
      const fd = new FormData();
      fd.append('url', '/tw/ajaj/watch/watch_finder');
      fd.append('act', 'watch_finder');
      fd.append('ajaxID', 'watch_finder');
      fd.append('page_url', pageUrl);
      fd.append('page', String(page));
      fd.append('limit', String(limit));

      const res = await fetch(`${BASE}/tw/ajaj/watch/watch_finder`, {
        method: 'POST',
        headers: {
          'User-Agent': DEFAULT_UA,
          Cookie: cookies,
          Referer: pageUrl,
          Origin: BASE,
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: fd,
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (json.status !== 'success') {
        throw new Error(`API status=${json.status}`);
      }
      return json;
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      await sleep(800 * attempt);
    }
  }
  throw lastErr;
}

/**
 * 抓取 Horoguides 名錶指南（https://horoguides.com/tw/）所有 ROLEX / PP / AP 官方新錶公價
 */
export async function crawlHoroguidesMsrp(crawlDate) {
  const startedAt = new Date().toISOString();
  const storeKey = 'horoguides';
  const storeName = 'Horoguides 公價基準';

  try {
    // 先取得 session cookie
    const initRes = await fetch(`${BASE}/tw/watch_finder`, {
      headers: { 'User-Agent': DEFAULT_UA, Accept: 'text/html,*/*' },
    });
    const cookies = initRes.headers.getSetCookie
      ? initRes.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
      : '';

    const allRecords = [];
    const seenIds = new Set();
    const limit = 100;

    for (const { brand, slug } of BRANDS) {
      const pageUrl = `${BASE}/tw/w/${slug}`;
      let totalExpected = Infinity;
      let brandCount = 0;

      for (let page = 1; page <= 50; page++) {
        const j = await fetchHoroPage(cookies, pageUrl, page, limit);
        const rows = j.getData || [];
        if (page === 1) {
          totalExpected = Number(j.message?.total || j.total || 0) || rows.length;
        }
        if (!rows.length) break;

        for (const row of rows) {
          const id = String(row.id || '');
          if (!id || seenIds.has(id)) continue;
          seenIds.add(id);

          const modelRef = cleanText(row.name || '').replace(/^M(?=\d{5,6})/i, '');
          if (!modelRef) continue;
          const modelBase = deriveModelBase(brand, modelRef);
          const { msrp, text: priceRaw } = parseHoroPrice(row.price);
          const seriesSlug = row.w_series_urlname || '';
          const urlName = row.url_name || '';
          const url = seriesSlug && urlName ? `${BASE}/tw/w/${slug}/${seriesSlug}/${urlName}` : pageUrl;
          const pic = row.picture || row.img_S || null;
          const imageUrl = pic ? `${BASE}/tw/${String(pic).replace(/^\/+/, '')}` : null;

          allRecords.push({
            horo_id: id,
            brand,
            model_ref: modelRef,
            model_base: modelBase,
            series: cleanText(row.w_series_name || row.w_series_localname || '') || null,
            msrp_twd: msrp,
            price_raw: priceRaw,
            price_date: row.s_date || null,
            release_year: row.establish ? String(row.establish).replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)) : null,
            is_discontinued: row.if_stop_produce === 'Y',
            url,
            image_url: imageUrl,
          });
          brandCount++;
        }

        if (rows.length < limit || page * limit >= totalExpected) break;
        await sleep(180);
      }

      console.log(`[msrp:horoguides] ${brand}: 取得 ${brandCount} 款官方公價紀錄`);
    }

    const res = upsertWatchMsrpBatch(allRecords, crawlDate);

    logCrawlRun({
      crawl_date: crawlDate,
      started_at: startedAt,
      store_key: storeKey,
      store_name: storeName,
      category: 'msrp',
      status: res.total > 0 ? 'ok' : 'error',
      total_seen: res.total,
      new_items: res.newCount,
      price_changed: res.priceChanged,
    });

    console.log(
      `[msrp:horoguides] 完成！共 ${res.total} 款 | 新增 ${res.newCount} | 公價異動 ${res.priceChanged}`
    );
    return { ok: true, ...res };
  } catch (err) {
    const db = getDb();
    const existing = db.prepare(`SELECT COUNT(*) as total, MAX(last_seen_date) as last_date FROM watch_msrp`).get();
    const isBlocked = /HTTP 403/i.test(err.message);
    const detailMsg = isBlocked
      ? `HTTP 403：雲端IP遭 Cloudflare 阻擋（暫沿用 ${existing?.last_date || '先前'} 基準 ${existing?.total || 0} 筆，請改由台灣本機執行更新）`
      : err.message;
    logCrawlRun({
      crawl_date: crawlDate,
      started_at: startedAt,
      store_key: storeKey,
      store_name: storeName,
      category: 'msrp',
      status: isBlocked ? 'blocked' : 'error',
      total_seen: 0,
      error_message: detailMsg,
    });
    console.error('[msrp:horoguides] 失敗:', detailMsg);
    return { ok: false, status: isBlocked ? 'blocked' : 'error', error: detailMsg };
  }
}
