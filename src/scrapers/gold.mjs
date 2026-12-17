import * as cheerio from 'cheerio';
import { fetchHtml, cleanText } from '../utils.mjs';
import { upsertGoldPrice, logCrawlRun } from '../db.mjs';

function parseNum(str) {
  if (!str) return null;
  const m = String(str).replace(/,/g, '').match(/\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

/**
 * 1. 展寬珠寶 (https://www.gck99.com.tw/)
 */
export async function crawlGck99(crawlDate) {
  const startedAt = new Date().toISOString();
  const storeKey = 'gck99';
  const storeName = '展寬';
  let count = 0;

  try {
    const { text: html } = await fetchHtml('https://www.gck99.com.tw/');
    const $ = cheerio.load(html);
    const bodyText = cleanText($.text());
    const now = new Date().toISOString();

    const updatedMatch = bodyText.match(/(\d{4}\.\d{2}\.\d{2})\s*展寬回收價\s*\(([^)]+)\)/);
    const sourceUpdated = updatedMatch ? `${updatedMatch[1]} ${updatedMatch[2]}` : null;

    // 抓取主黃金區塊數字
    const sellGold = parseNum(bodyText.match(/黃金賣出牌價[^0-9]{0,30}([\d,]+)\s*\/\s*每錢/)?.[1]);
    const buyGoldBar = parseNum(bodyText.match(/黃金條塊\(4N\)回收價[\s\S]{0,60}?\)\s*([\d,]+)\s*\/\s*每錢/)?.[1]
      || bodyText.match(/黃金條塊\(4N\)回收價[^0-9]*?([\d,]{4,6})\s*\/\s*每錢/)?.[1]);
    const buyGoldJewelry = parseNum(bodyText.match(/飾金回收價[\s\S]{0,60}?\)\s*([\d,]+)\s*\/\s*每錢/)?.[1]
      || bodyText.match(/飾金回收價[^0-9]*?([\d,]{4,6})\s*\/\s*每錢/)?.[1]);
    const buyPlatinum = parseNum(bodyText.match(/999白金條塊回收價[^0-9]{0,20}([\d,]+)\s*\/\s*每錢/)?.[1]);
    const buySilver = parseNum(bodyText.match(/999\+白銀條塊回收價[^0-9/]{0,12}([\d,.]+)\s*\/\s*每錢/)?.[1]);

    // 展寬頁面上也附有公會牌價加價公式說明
    const barNote = bodyText.match(/黃金條塊\(4N\)回收價[\s\S]{0,90}(\(牌價[^)]+\))/)?.[1] || null;
    const jewNote = bodyText.match(/飾金回收價[\s\S]{0,90}(\(牌價[^)]+\))/)?.[1] || null;

    const rows = [
      {
        metal_type: 'gold_bar',
        metal_label: '黃金條塊 (9999)',
        unit: '台錢',
        sell_price: sellGold,
        buy_price: buyGoldBar,
        raw_note: barNote,
      },
      {
        metal_type: 'gold_jewelry',
        metal_label: '黃金飾金',
        unit: '台錢',
        sell_price: sellGold,
        buy_price: buyGoldJewelry,
        raw_note: jewNote,
      },
    ];

    if (buyPlatinum != null) {
      rows.push({
        metal_type: 'platinum_bar',
        metal_label: '白金條塊 (999)',
        unit: '台錢',
        sell_price: null,
        buy_price: buyPlatinum,
        raw_note: null,
      });
    }
    if (buySilver != null) {
      rows.push({
        metal_type: 'silver_bar',
        metal_label: '白銀條塊 (999+)',
        unit: '台錢',
        sell_price: null,
        buy_price: buySilver,
        raw_note: null,
      });
    }

    // K金回收價 (依序多為 18K, 14K, 10K, 9K；從 DOM 精準抓對應標籤)
    const kSection = bodyText.match(/K金回收價([\s\S]{0,600}?)回收說明/)?.[1] || '';
    const kNums = [...kSection.matchAll(/([\d,]{3,6})\s*\/\s*每錢/g)].map((m) => parseNum(m[1]));
    const kLabels = [
      ['k18', '18K 金 (750)'],
      ['k14', '14K 金 (585)'],
      ['k10', '10K 金 (417)'],
      ['k9', '9K 金 (375)'],
    ];
    for (let i = 0; i < Math.min(kNums.length, kLabels.length); i++) {
      rows.push({
        metal_type: kLabels[i][0],
        metal_label: kLabels[i][1],
        unit: '台錢',
        sell_price: null,
        buy_price: kNums[i],
        raw_note: '無扣耗損',
      });
    }

    for (const r of rows) {
      if (r.sell_price == null && r.buy_price == null) continue;
      upsertGoldPrice({
        crawl_date: crawlDate,
        crawled_at: now,
        store_key: storeKey,
        store_name: storeName,
        source_updated_at: sourceUpdated,
        ...r,
      });
      count++;
    }

    logCrawlRun({
      crawl_date: crawlDate,
      started_at: startedAt,
      store_key: storeKey,
      store_name: storeName,
      category: 'gold',
      status: count > 0 ? 'ok' : 'error',
      total_seen: count,
      error_message: count > 0 ? null : '未解析到金價數值',
    });
    return { ok: count > 0, count };
  } catch (err) {
    logCrawlRun({
      crawl_date: crawlDate,
      started_at: startedAt,
      store_key: storeKey,
      store_name: storeName,
      category: 'gold',
      status: 'error',
      error_message: err.message,
    });
    return { ok: false, count: 0, error: err.message };
  }
}

/**
 * 2. 詮美珠寶 / 白美 (https://www.allbeauty.com.tw/GoldPrice/)
 */
export async function crawlAllbeauty(crawlDate) {
  const startedAt = new Date().toISOString();
  const storeKey = 'allbeauty';
  const storeName = '詮美(白美)';
  let count = 0;

  try {
    const { text: html } = await fetchHtml('https://www.allbeauty.com.tw/GoldPrice/');
    const $ = cheerio.load(html);
    const now = new Date().toISOString();
    const bodyText = cleanText($.text());

    const tsMatch = bodyText.match(/☆?\s*(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})/);
    const sourceUpdated = tsMatch ? tsMatch[1] : null;

    const rows = [];

    // 解析條塊價格表（黃金條塊、白金條塊、鈀金條塊、白銀條塊｜台錢 & 公克）
    $('table tr').each((_, tr) => {
      const cells = $(tr)
        .find('td, th')
        .map((__, td) => cleanText($(td).text()))
        .get()
        .filter(Boolean);

      // 範例：[ '☆2026-12-16 16:38:57', '台錢', '14,874', '14,624', '5,470', '4,580', '3,680', '3,155', '186.54', '154.61' ]
      // 或：[ '公克', '3,966', '3,900', '1,459', '1,221', '981', '841', '49.74', '41.23' ]
      const unitIdx = cells.findIndex((c) => c === '台錢' || c === '公克');
      if (unitIdx !== -1 && cells.length >= unitIdx + 9) {
        const unit = cells[unitIdx];
        const nums = cells.slice(unitIdx + 1, unitIdx + 9).map(parseNum);
        rows.push(
          { metal_type: 'gold_bar', metal_label: '黃金條塊 (9999)', unit, sell_price: nums[0], buy_price: nums[1] },
          { metal_type: 'platinum_bar', metal_label: '白金條塊', unit, sell_price: nums[2], buy_price: nums[3] },
          { metal_type: 'palladium_bar', metal_label: '鈀金條塊', unit, sell_price: nums[4], buy_price: nums[5] },
          { metal_type: 'silver_bar', metal_label: '白銀條塊', unit, sell_price: nums[6], buy_price: nums[7] }
        );
      }

      // 飾金牌告價 (台錢): ['黃金飾金', '15,390', '14,250'] / ['白金 Pt950', '5,600', '4,340']
      if (cells.length >= 3 && cells[0].includes('黃金飾金')) {
        rows.push({
          metal_type: 'gold_jewelry',
          metal_label: '黃金飾金',
          unit: '台錢',
          sell_price: parseNum(cells[1]),
          buy_price: parseNum(cells[2]),
        });
      } else if (cells.length >= 3 && /白金.*Pt950/i.test(cells[0])) {
        rows.push({
          metal_type: 'platinum_jewelry',
          metal_label: '白金 Pt950 飾金',
          unit: '台錢',
          sell_price: parseNum(cells[1]),
          buy_price: parseNum(cells[2]),
        });
      }
    });

    for (const r of rows) {
      if (r.sell_price == null && r.buy_price == null) continue;
      upsertGoldPrice({
        crawl_date: crawlDate,
        crawled_at: now,
        store_key: storeKey,
        store_name: storeName,
        source_updated_at: sourceUpdated,
        raw_note: null,
        ...r,
      });
      count++;
    }

    logCrawlRun({
      crawl_date: crawlDate,
      started_at: startedAt,
      store_key: storeKey,
      store_name: storeName,
      category: 'gold',
      status: count > 0 ? 'ok' : 'error',
      total_seen: count,
      error_message: count > 0 ? null : '未解析到金價數值',
    });
    return { ok: count > 0, count };
  } catch (err) {
    logCrawlRun({
      crawl_date: crawlDate,
      started_at: startedAt,
      store_key: storeKey,
      store_name: storeName,
      category: 'gold',
      status: 'error',
      error_message: err.message,
    });
    return { ok: false, count: 0, error: err.message };
  }
}

export async function crawlAllGold(crawlDate) {
  const [gck, ab] = await Promise.all([crawlGck99(crawlDate), crawlAllbeauty(crawlDate)]);
  return { gck99: gck, allbeauty: ab };
}
