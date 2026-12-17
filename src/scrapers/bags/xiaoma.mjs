import * as cheerio from 'cheerio';
import { fetchHtml, cleanText } from '../../utils.mjs';
import { runBagStoreCrawl } from './common.mjs';

const BASE = 'https://ginzaxiaoma.com';

const FALLBACK_ROUTES = [
  '/zh-TW/bags',
  '/zh-TW/bags/birkin',
  '/zh-TW/bags/kelly',
  '/zh-TW/bags/constance',
  '/zh-TW/bags/picotin',
  '/zh-TW/bags/lindy',
  '/zh-TW/bags/garden-party',
  '/zh-TW/bags/bolide',
  '/zh-TW/bags/herbag',
  '/zh-TW/bags/halzan',
  '/zh-TW/bags/roulis',
  '/zh-TW/bags/other',
];

function decodeNextImage(src) {
  if (!src) return null;
  if (src.startsWith('/_next/image')) {
    try {
      const u = new URL(src, BASE);
      const inner = u.searchParams.get('url');
      if (inner) return inner;
    } catch {}
  }
  if (src.startsWith('http')) return src;
  return `${BASE}${src.startsWith('/') ? '' : '/'}${src}`;
}

/**
 * GINZA XIAOMA 銀座曉馬 (https://ginzaxiaoma.com/zh-TW)
 * 專營愛馬仕 Hermès，支援繁中站點，並由 sitemap 動態發掘所有包袋分類頁
 */
export async function crawlXiaoma(crawlDate, ratesMap) {
  return runBagStoreCrawl({
    storeKey: 'xiaoma',
    storeName: 'GINZA XIAOMA',
    baseUrl: BASE,
    currency: 'JPY',
    crawlDate,
    ratesMap,
    detailConcurrency: 3,
    maxNewDetailsPerRun: 120,
    listFn: async () => {
      const routeSet = new Set(FALLBACK_ROUTES);

      // 嘗試從 sitemap 發現更多 /bags/... 分類路由
      try {
        const sm = await fetchHtml(`${BASE}/sitemap.xml`, { delayMs: 200, retries: 2 });
        for (const m of sm.text.matchAll(/<loc>(https:\/\/ginzaxiaoma\.com\/(?:zh-TW\/)?bags(?:\/[^<]+)?)<\/loc>/gi)) {
          const p = new URL(m[1]).pathname;
          routeSet.add(p.startsWith('/zh-TW') ? p : `/zh-TW${p}`);
        }
      } catch {
        // 忽略 sitemap 失敗，使用內建路由
      }

      const items = [];
      const seen = new Set();

      for (const route of routeSet) {
        let html;
        try {
          const res = await fetchHtml(`${BASE}${route}`, { delayMs: 300, retries: 2 });
          html = res.text;
        } catch {
          continue;
        }

        const $ = cheerio.load(html);
        $('a[href*="/product/"]').each((_, el) => {
          const href = $(el).attr('href') || '';
          const m = href.match(/\/product\/(\d+)/);
          if (!m) return;
          const pid = m[1];
          if (seen.has(pid)) return;

          const txt = cleanText($(el).text());
          if (!txt || txt.length < 6) return;

          seen.add(pid);
          const imgSrc = decodeNextImage(
            $(el).find('img').first().attr('src') || $(el).find('img').first().attr('data-src')
          );

          const jpyMatch = txt.match(/JPY\s*(\d{1,3}(?:,\d{3})+|\d{5,8})/i);
          const price = jpyMatch ? Number(jpyMatch[1].replace(/,/g, '')) : null;
          const locMatch = txt.match(/(銀座|香港|新加坡|迪拜|紐約|東京)/);
          const titleClean = cleanText(txt.replace(/JPY\s*[\d,]+.*$/i, ''));

          items.push({
            external_id: pid,
            serial_no: pid,
            brand: 'HERMES',
            title: titleClean || txt.slice(0, 120),
            categoryHint: '包袋',
            url: `${BASE}/zh-TW/product/${pid}`,
            image_url: imgSrc,
            currency: 'JPY',
            price,
            price_note: locMatch ? `庫存:${locMatch[1]}` : null,
            specsText: txt,
          });
        });
      }

      return { items, complete: items.length > 0 };
    },
    detailFn: async (row) => {
      const { text: html } = await fetchHtml(row.url, { delayMs: 250 });
      const $ = cheerio.load(html);
      const bodyText = cleanText($('body').text());

      // XIAOMA 詳情頁固定結構：顏色 / 材質 / 金屬件 / 刻印 / 配件 / 尺寸 / 款式 / 類別 / 商品编号 / 庫存地 / 成色描述
      const grab = (label, nextLabel) => {
        const re = new RegExp(`${label}\\s+([\\s\\S]{1,120}?)(?:\\s+(?:${nextLabel})\\b|$)`);
        return cleanText(bodyText.match(re)?.[1] || '');
      };

      const color = grab('颜色', '材質|金屬件|刻印');
      const leather = grab('材質', '金屬件|刻印|配件');
      const hardware = grab('金屬件', '刻印|配件|尺寸');
      const stamp = grab('刻印', '配件|尺寸|款式');
      const accessories = grab('配件', '尺寸|款式|類別');
      const sizeDim = grab('尺寸', '款式|類別|商品编号');
      const bagModel = grab('款式', '類別|商品编号|庫存地');
      const location = grab('庫存地', '成色描述|分享到|購物須知');
      const condDesc = grab('成色描述', '分享到|購物須知|猜你喜歡');

      const taxPrice = bodyText.match(/JPY\s*(\d{1,3}(?:,\d{3})+)\s*\(含稅價\)/i);
      const basePrice = bodyText.match(/JPY\s*(\d{1,3}(?:,\d{3})+)/i);
      const price = taxPrice
        ? Number(taxPrice[1].replace(/,/g, ''))
        : basePrice
          ? Number(basePrice[1].replace(/,/g, ''))
          : row.price;

      const h1 = cleanText($('h1').first().text());
      const sold = /已售出|SOLD\s*OUT|已售罄/i.test(bodyText.slice(0, 600));

      const rawSpecs = {
        color,
        leather,
        hardware,
        stamp,
        accessories,
        dimensions: sizeDim,
        bag_model: bagModel,
        location,
        condition: condDesc,
      };

      return {
        title: h1 || row.title,
        price,
        price_note: location ? `庫存:${location}${taxPrice ? ' (含稅)' : ''}` : row.price_note,
        bag_model: bagModel || null,
        color: color || null,
        leather: leather || null,
        hardware: hardware || null,
        stamp: stamp || null,
        accessories: accessories || null,
        condition: condDesc || null,
        sold,
        specsText: `${h1 || row.title} ${Object.values(rawSpecs).filter(Boolean).join(' ')}`,
        raw_specs: rawSpecs,
      };
    },
  });
}
