import * as cheerio from 'cheerio';
import { fetchHtml, cleanText, parsePrice, absUrl } from '../../utils.mjs';
import { runBagStoreCrawl } from './common.mjs';

const BASE = 'https://brandfugetsu.com';

const BRANDS = [
  { brand: 'HERMES', param: 'HERMES' },
  { brand: 'CHANEL', param: 'CHANEL' },
];

/**
 * BRAND 楓月台灣官方購物網站 (https://brandfugetsu.com/)
 * cat=1001 為「包包」，udns=1 僅抓有庫存在架商品
 */
export async function crawlFugetsu(crawlDate, ratesMap) {
  return runBagStoreCrawl({
    storeKey: 'fugetsu',
    storeName: '楓月',
    baseUrl: BASE,
    currency: 'TWD',
    crawlDate,
    ratesMap,
    detailConcurrency: 3,
    maxNewDetailsPerRun: 120,
    listFn: async () => {
      const items = [];
      const seen = new Set();

      for (const { brand, param } of BRANDS) {
        let prevSig = '';
        for (let pno = 1; pno <= 30; pno++) {
          const url = `${BASE}/Form/Product/ProductList.aspx?shop=0&cat=1001&udns=1&_brand=${encodeURIComponent(param)}&dpcnt=50&sort=07&pno=${pno}`;
          const { text: html } = await fetchHtml(url, { delayMs: 300 });
          const $ = cheerio.load(html);

          const pagePids = [];
          $('a[href*="ProductDetail.aspx"]').each((_, el) => {
            const href = $(el).attr('href') || '';
            const pid = href.match(/pid=([A-Za-z0-9_-]+)/i)?.[1];
            if (!pid) return;
            pagePids.push(pid);
            if (seen.has(pid)) return;

            const card = $(el).closest('li, div.item, div[class*="product"], article, td');
            const cardText = cleanText(card.text());
            if (!cardText || cardText.length < 8) return;

            // 確認屬於目標品牌（避免側邊欄推薦其他品牌混入）
            const isTarget =
              (brand === 'HERMES' && /HERMES|愛馬仕/i.test(cardText)) ||
              (brand === 'CHANEL' && /CHANEL|香奈兒/i.test(cardText));
            if (!isTarget) return;

            seen.add(pid);
            const imgSrc = card.find('img[src*="ProductImages"]').first().attr('src') || card.find('img').first().attr('src');
            const title = cleanText(cardText.replace(/NT\$\s*[\d,]+.*$/i, ''));
            const priceMatch = cardText.match(/NT\$\s*[\d,]+/i);
            const { price, note } = priceMatch ? parsePrice(priceMatch[0]) : { price: null, note: null };
            const sold = /商品已售罄|已售出|售罄/i.test(cardText);

            items.push({
              external_id: pid,
              serial_no: pid,
              brand,
              title,
              categoryHint: '包包',
              url: `${BASE}/Form/Product/ProductDetail.aspx?shop=0&pid=${pid}&cat=1001`,
              image_url: absUrl(imgSrc, BASE),
              price,
              price_note: note,
              sold,
              specsText: cardText,
            });
          });

          const sig = [...new Set(pagePids)].join(',');
          if (!sig || sig === prevSig) break;
          prevSig = sig;
          if (!html.includes(`pno=${pno + 1}`)) break;
        }
      }

      return { items, complete: true };
    },
    detailFn: async (row) => {
      const { text: html } = await fetchHtml(row.url, { delayMs: 250 });
      const $ = cheerio.load(html);
      const rawSpecs = {};

      $('table tr').each((_, tr) => {
        const th = cleanText($(tr).find('th').first().text()).replace(/[：:]/g, '');
        const td = cleanText($(tr).find('td').first().text());
        if (th && td && th.length <= 16) rawSpecs[th] = td;
      });

      const bodyText = cleanText($('body').text());
      const sold = /商品已售罄/.test(bodyText);
      const priceMatch = bodyText.match(/NT\$\s*([\d,]+)/);
      const price = priceMatch ? Number(priceMatch[1].replace(/,/g, '')) : row.price;

      const specsText = Object.entries(rawSpecs)
        .map(([k, v]) => `${k}:${v}`)
        .join(' | ');

      return {
        price,
        sold,
        bag_model: rawSpecs['系列'] || null,
        color: rawSpecs['顏色'] || null,
        bag_size: rawSpecs['尺寸'] || null,
        leather: rawSpecs['材質'] || null,
        condition: rawSpecs['商品保存狀態'] || rawSpecs['商品狀態'] || null,
        accessories: rawSpecs['配件'] || null,
        specsText: `${row.title} ${specsText}`,
        raw_specs: rawSpecs,
      };
    },
  });
}
