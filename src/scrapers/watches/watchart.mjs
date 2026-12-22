import * as cheerio from 'cheerio';
import { fetchHtml, cleanText, parsePrice, absUrl } from '../../utils.mjs';
import { runWatchStoreCrawl } from './common.mjs';

const BASE = 'https://www.watchart.com';

const BRANDS = [
  { id: 231, brand: 'ROLEX' },
  { id: 220, brand: 'PATEK PHILIPPE' },
  { id: 8, brand: 'AUDEMARS PIGUET' },
  { id: 5, brand: 'A. LANGE & SOHNE' },
];

/**
 * 王永昌鐘錶行 (https://www.watchart.com/)
 * 分頁參數為 offset：page=0, 60, 120...
 */
export async function crawlWatchart(crawlDate, ratesMap) {
  return runWatchStoreCrawl({
    storeKey: 'watchart',
    storeName: '王永昌',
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
        for (let offset = 0; offset <= 1200; offset += 60) {
          const url = `${BASE}/watches.html?brand=${brandId}&type=1&category=1${offset > 0 ? `&page=${offset}` : ''}`;
          const { text: html } = await fetchHtml(url, { delayMs: 350 });
          const $ = cheerio.load(html);

          const pageIds = [];
          $('a[href*="/product/"]').each((_, el) => {
            const href = $(el).attr('href') || '';
            const m = href.match(/\/product\/(\d+)\.html/);
            if (!m) return;
            const id = m[1];
            pageIds.push(id);
            if (seen.has(id)) return;

            const cardText = cleanText($(el).text());
            if (!cardText || cardText.length < 4) return;
            seen.add(id);

            const imgSrc = $(el).find('img').first().attr('src') || $(el).find('img').first().attr('data-src');
            const serialMatch = cardText.match(/^([A-Z]{2}\d{4,6})\b/);
            const { price, note } = parsePrice(cardText);

            items.push({
              external_id: id,
              serial_no: serialMatch ? serialMatch[1] : `WA-${id}`,
              brand,
              title: cardText,
              url: `${BASE}/product/${id}.html`,
              image_url: absUrl(imgSrc, BASE),
              price,
              price_note: note,
              specsText: cardText,
            });
          });

          const sig = [...new Set(pageIds)].join(',');
          if (!sig || sig === prevSig || pageIds.length < 1) break;
          prevSig = sig;
          if (!html.includes(`page=${offset + 60}`)) break;
        }
      }
      return { items, complete: true };
    },
    detailFn: async (row) => {
      const { text: html } = await fetchHtml(row.url, { delayMs: 300 });
      const $ = cheerio.load(html);
      const rawSpecs = {};

      $('table tr, li, .info-row').each((_, el) => {
        const tds = $(el).find('td, th');
        if (tds.length >= 2) {
          const k = cleanText($(tds[0]).text()).replace(/[：:]/g, '');
          const v = cleanText($(tds[1]).text());
          if (k && v && k.length <= 10) rawSpecs[k] = v;
        }
      });

      const bodyText = cleanText($('body').text());
      // 王永昌規格頁欄位常以 label + value 排佈
      const grab = (label, nextLabels) => {
        const re = new RegExp(`${label}\\s+([\\s\\S]{1,120}?)(?:\\s+(?:${nextLabels})\\b|$)`);
        return cleanText(bodyText.match(re)?.[1] || rawSpecs[label] || '');
      };

      const series = grab('系列', '款式|型號|機芯');
      const style = grab('款式', '型號|機芯|材質');
      const model = grab('型號', '機芯|材質|尺寸');
      const material = grab('材質', '尺寸|防水|品項狀況');
      const size = grab('尺寸', '防水|品項狀況|盒子');
      const cond = grab('品項狀況', '盒子|保單|原廠參考定價');
      const box = grab('盒子', '保單|原廠參考定價|商品介紹');
      const paper = grab('保單', '原廠參考定價|商品介紹|此機芯');
      const intro = bodyText.match(/商品介紹\s+([\s\S]{5,350}?)(?:Cal\.|此機芯|動力結構|$)/)?.[1] || '';

      const accParts = [];
      if (box && !/無/.test(box)) accParts.push(`盒:${box}`);
      if (paper && !/無/.test(paper)) accParts.push(`保單:${paper}`);

      const priceMatch = bodyText.match(/NT\$\s*([\d,]+|電洽)/);
      const { price, note } = priceMatch ? parsePrice(priceMatch[0]) : { price: row.price, note: row.price_note };

      const imgSrc = $('img')
        .map((_, i) => $(i).attr('src'))
        .get()
        .find((s) => s && /upload|product|watch/i.test(s) && !/logo|icon|cal|movement/i.test(s));

      const specsText = [row.title, series, style, model, material, size, cond, box, paper, intro].filter(Boolean).join(' | ');
      const fullTitle = `${row.brand} ${series || style} ${model ? 'Ref.' + model : ''}`.replace(/\s+/g, ' ').trim();

      return {
        title: fullTitle.length > 8 ? fullTitle : row.title,
        model_ref: model || null,
        case_size: size || null,
        material: material || null,
        condition: cond || null,
        accessories: accParts.length ? accParts.join(' / ') : null,
        price: price ?? row.price,
        price_note: note || row.price_note,
        image_url: absUrl(imgSrc, BASE) || row.image_url,
        specsText,
        raw_specs: { series, style, model, material, size, cond, box, paper, intro: cleanText(intro) },
      };
    },
  });
}
