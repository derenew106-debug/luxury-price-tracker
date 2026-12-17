import * as cheerio from 'cheerio';
import { fetchHtml, cleanText, parsePrice, absUrl } from '../../utils.mjs';
import { runWatchStoreCrawl } from './common.mjs';

const BASE = 'https://www.watchstore.tw/';

const BRAND_URLS = [
  { brand: 'ROLEX', larCode: 'ROLEX+%E5%8B%9E%E5%8A%9B%E5%A3%AB' },
  { brand: 'PATEK PHILIPPE', larCode: 'PP+%E7%99%BE%E9%81%94%E7%BF%A1%E9%BA%97' },
  { brand: 'AUDEMARS PIGUET', larCode: 'AP+%E6%84%9B%E5%BD%BC' },
];

/**
 * 名錶窩 (https://www.watchstore.tw/)
 */
export async function crawlWatchstore(crawlDate, ratesMap) {
  return runWatchStoreCrawl({
    storeKey: 'watchstore',
    storeName: '名錶窩',
    baseUrl: BASE,
    crawlDate,
    ratesMap,
    detailConcurrency: 3,
    alwaysFetchDetail: false,
    maxNewDetailsPerRun: 300,
    listFn: async () => {
      const items = [];
      const seen = new Set();

      for (const { brand, larCode } of BRAND_URLS) {
        let prevSig = '';
        for (let page = 1; page <= 25; page++) {
          const url = `${BASE}sublist.asp?larcode_e=&LarCode=${larCode}${page > 1 ? `&page=${page}` : ''}`;
          const { text: html } = await fetchHtml(url, { delayMs: 350 });
          const $ = cheerio.load(html);

          const pageIds = [];
          $('a[href*="prod_detail.asp?prodnum="]').each((_, el) => {
            const href = $(el).attr('href') || '';
            const id = href.match(/prodnum=(\d+)/i)?.[1];
            if (!id) return;
            pageIds.push(id);
            if (seen.has(id)) return;
            seen.add(id);

            const box = $(el).closest('table, td');
            const imgSrc = box.find('img[src*="product/"]').first().attr('src');
            const boxText = cleanText(box.text());
            const { price, note } = parsePrice(boxText);
            const title = cleanText($(el).text()) || boxText.slice(0, 100);

            items.push({
              external_id: id,
              serial_no: `WS-${id}`,
              brand,
              title,
              url: `${BASE}prod_detail.asp?prodnum=${id}`,
              image_url: absUrl(imgSrc, BASE),
              price,
              price_note: note,
              specsText: boxText,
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

      $('table tr').each((_, tr) => {
        const tds = $(tr).find('td');
        if (tds.length >= 2) {
          const k = cleanText($(tds[0]).text()).replace(/[：:]/g, '');
          const v = cleanText($(tds[1]).text());
          if (k && v && k.length <= 12) {
            rawSpecs[k] = v;
          }
        }
      });

      const bodyText = cleanText($('body').text());
      const prodCode = bodyText.match(/產品編號[：:]\s*([A-Za-z0-9_-]+)/)?.[1] || row.serial_no;
      const priceRaw = bodyText.match(/價格[：:]\s*([^\s]{1,20})/)?.[1] || rawSpecs['價格'] || '';
      const { price, note } = parsePrice(priceRaw);

      // 擷取標題區塊（「產品說明」到「產品編號」之間）
      const titleMatch = bodyText.match(/產品說明\s+([\s\S]{5,240}?)\s+產品編號[：:]/);
      const fullTitle = cleanText(titleMatch?.[1] || rawSpecs['款式'] || row.title);

      const imgSrc = $('img[src*="product/"]').first().attr('src');
      const specsText = [
        fullTitle,
        rawSpecs['款式'],
        rawSpecs['材質'],
        rawSpecs['錶殼'],
        rawSpecs['面盤'],
        rawSpecs['原廠保單/錶盒'],
        rawSpecs['錶況'],
        rawSpecs['功能'],
      ]
        .filter(Boolean)
        .join(' | ');

      return {
        title: fullTitle,
        serial_no: prodCode,
        price: price ?? row.price,
        price_note: note || row.price_note,
        dial: rawSpecs['面盤'] || null,
        condition: rawSpecs['錶況'] || null,
        accessories: rawSpecs['原廠保單/錶盒'] || null,
        image_url: absUrl(imgSrc, BASE) || row.image_url,
        specsText,
        raw_specs: rawSpecs,
      };
    },
  });
}
