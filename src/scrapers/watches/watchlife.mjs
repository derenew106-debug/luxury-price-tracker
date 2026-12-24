import * as cheerio from 'cheerio';
import { fetchHtml, cleanText, parsePrice, absUrl } from '../../utils.mjs';
import { runWatchStoreCrawl } from './common.mjs';

const BASE = 'https://www.watchlife.com.tw';

const BRANDS = [
  { id: 1, brand: 'ROLEX' },
  { id: 2, brand: 'PATEK PHILIPPE' },
  { id: 3, brand: 'AUDEMARS PIGUET' },
];

/**
 * 玩錶人生 (https://www.watchlife.com.tw/)
 */
export async function crawlWatchlife(crawlDate, ratesMap) {
  return runWatchStoreCrawl({
    storeKey: 'watchlife',
    storeName: '玩錶人生',
    baseUrl: BASE,
    crawlDate,
    ratesMap,
    detailConcurrency: 3,
    alwaysFetchDetail: false,
    maxNewDetailsPerRun: 300,
    listFn: async () => {
      const items = [];
      const seen = new Set();

      for (const { id: brandId, brand } of BRANDS) {
        let prevSig = '';
        for (let page = 1; page <= 30; page++) {
          const url = `${BASE}/good?brand_id=${brandId}&page=${page}`;
          const { text: html } = await fetchHtml(url, { delayMs: 350 });
          const $ = cheerio.load(html);

          const pageIds = [];
          const imgById = new Map();
          $('a[href*="/good/"]').each((_, el) => {
            const href = $(el).attr('href') || '';
            const m = href.match(/\/good\/(\d+)$/);
            const src = $(el).find('img').first().attr('src') || $(el).find('img').first().attr('data-src');
            if (m && src) imgById.set(m[1], src);
          });

          $('a[href*="/good/"]').each((_, el) => {
            const href = $(el).attr('href') || '';
            const m = href.match(/\/good\/(\d+)$/);
            if (!m) return;
            const id = m[1];
            pageIds.push(id);
            if (seen.has(id)) return;

            const card = $(el).closest('article, .item, .product, .card, li');
            const title = cleanText($(el).text());
            if (!title || title.length < 4 || /查看更多/.test(title)) return;
            seen.add(id);

            const cardText = cleanText(card.text());
            const imgSrc = imgById.get(id) || card.find('img').first().attr('src') || card.find('img').first().attr('data-src');
            const priceMatch = cardText.match(/NT\$\s*[\d,]+/i);
            const { price, note } = priceMatch ? parsePrice(priceMatch[0]) : { price: null, note: '電洽' };

            items.push({
              external_id: id,
              serial_no: `WL-${id}`,
              brand,
              title,
              url: `${BASE}/good/${id}`,
              image_url: absUrl(imgSrc, BASE),
              price,
              price_note: note,
              specsText: cardText,
            });
          });

          const sig = [...new Set(pageIds)].join(',');
          if (!sig || sig === prevSig) break;
          prevSig = sig;
          if (!html.includes(`page=${page + 1}`)) break;
        }
      }

      return { items, complete: true };
    },
    detailFn: async (row) => {
      const { text: html } = await fetchHtml(row.url, { delayMs: 300 });
      const $ = cheerio.load(html);
      const rawSpecs = {};

      // 先移除頁尾「相關／推薦商品」卡片 (<article>) 與頁首尾雜訊，避免電洽錶誤抓到別隻推薦錶的價格！
      const $main = cheerio.load(html);
      $main('article, header, footer, nav, script, style').remove();

      $main('table tr, .spec-item, dl').each((_, el) => {
        const tds = $main(el).find('td, th');
        if (tds.length >= 2) {
          const k = cleanText($main(tds[0]).text()).replace(/[：:]/g, '');
          const v = cleanText($main(tds[1]).text());
          if (k && v && k.length <= 10) rawSpecs[k] = v;
        }
      });

      const mainText = cleanText($main('body').text());
      const desc = mainText.match(/商品說明\s+([\s\S]{5,300}?)(?:電話詢問|LINE|推薦商品|相關商品|$)/)?.[1] || '';

      // 僅從主商品區塊（已排除 <article> 推薦商品）抓取價格，沒標價一律視為電洽 (null)
      const mainPriceBlockText = cleanText($main('.text-gold').text());
      const priceMatch =
        mainPriceBlockText.match(/NT\$\s*([\d,]+)/i) ||
        mainText.match(/NT\$\s*([\d,]+)/i);
      const parsedPrice = priceMatch ? Number(priceMatch[1].replace(/,/g, '')) : null;
      const price = parsedPrice && parsedPrice > 0 ? parsedPrice : null;

      const imgSrc = $main('img[src*="/storage/"]').first().attr('src') || $('img[src*="/storage/"]').first().attr('src');
      const specsText = [
        row.title,
        rawSpecs['型號'],
        rawSpecs['材質'],
        rawSpecs['尺吋'] || rawSpecs['尺寸'],
        rawSpecs['功能'],
        rawSpecs['附件'],
        desc,
      ]
        .filter(Boolean)
        .join(' | ');

      return {
        price,
        price_note: price ? null : '電洽',
        case_size: rawSpecs['尺吋'] || rawSpecs['尺寸'] || null,
        accessories: rawSpecs['附件'] || null,
        image_url: absUrl(imgSrc, BASE) || row.image_url,
        specsText,
        raw_specs: { ...rawSpecs, description: cleanText(desc) },
      };
    },
  });
}
