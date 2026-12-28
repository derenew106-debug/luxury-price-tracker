import * as cheerio from 'cheerio';
import { fetchHtml, cleanText, parsePrice, absUrl } from '../../utils.mjs';
import { runWatchStoreCrawl } from './common.mjs';

const BASE = 'https://www.rdwatch.com.tw/';

const CATS = [
  { cat: 47, brand: 'ROLEX' },
  { cat: 41, brand: 'PATEK PHILIPPE' },
  { cat: 2, brand: 'AUDEMARS PIGUET' },
  { cat: 132, brand: 'A. LANGE & SOHNE' },
];

/**
 * 名錶雷達站 (https://www.rdwatch.com.tw/)
 */
export async function crawlRdwatch(crawlDate, ratesMap) {
  return runWatchStoreCrawl({
    storeKey: 'rdwatch',
    storeName: '名錶雷達站',
    baseUrl: BASE,
    crawlDate,
    ratesMap,
    detailConcurrency: 3,
    alwaysFetchDetail: false,
    maxNewDetailsPerRun: 300,
    listFn: async () => {
      const items = [];
      const seen = new Set();

      for (const { cat, brand } of CATS) {
        let prevSig = '';
        for (let page = 1; page <= 30; page++) {
          const url = `${BASE}product.asp?cat=${cat}&page=${page}`;
          const { text: html } = await fetchHtml(url, { delayMs: 350 });
          const $ = cheerio.load(html);

          const pageIds = [];
          const imgById = new Map();
          $('a[href*="product_open.asp?ID="]').each((_, el) => {
            const href = $(el).attr('href') || '';
            const id = href.match(/ID=(\d+)/i)?.[1];
            const src = $(el)
              .find('img')
              .map((__, i) => $(i).attr('src'))
              .get()
              .find((s) => s && /product\/(?:product_big|product_picture)\//i.test(s));
            if (id && src) imgById.set(id, src);
          });

          $('a[href*="product_open.asp?ID="]').each((_, el) => {
            const href = $(el).attr('href') || '';
            const id = href.match(/ID=(\d+)/i)?.[1];
            if (!id) return;
            pageIds.push(id);
            if (seen.has(id)) return;

            const box = $(el).closest('td, li, div');
            const title = cleanText($(el).text());
            if (!title || title.length < 4) return;
            seen.add(id);

            const imgSrc =
              imgById.get(id) ||
              box
                .find('img')
                .map((__, i) => $(i).attr('src'))
                .get()
                .find((s) => s && /product\/(?:product_big|product_picture)\//i.test(s));
            const boxText = cleanText(box.text());
            const { price, note } = parsePrice(boxText);

            items.push({
              external_id: id,
              serial_no: `RD-${id}`,
              brand,
              title,
              url: `${BASE}product_open.asp?ID=${id}`,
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
          if (k && v && k.length <= 8 && /^(編號|售價|品項|款式|材質|錶徑|功能|面盤|附件|備註)$/.test(k)) {
            rawSpecs[k] = v;
          }
        }
      });

      const { price, note } = parsePrice(rawSpecs['售價'] || '');
      const allImgs = $('img')
        .map((_, img) => $(img).attr('src'))
        .get()
        .filter(Boolean);
      // 優先取該商品實拍照 (product/product_picture/)，其次商品大圖 (product/product_big/)，避免誤抓 images/ 下的 spacer 或橫幅
      const imgSrc =
        allImgs.find((s) => /product\/product_picture\//i.test(s)) ||
        allImgs.find((s) => /product\/product_big\//i.test(s)) ||
        null;

      const specsText = [
        row.title,
        rawSpecs['款式'],
        rawSpecs['品項'],
        rawSpecs['面盤'],
        rawSpecs['材質'],
        rawSpecs['錶徑'],
        rawSpecs['附件'],
        rawSpecs['備註'],
      ]
        .filter(Boolean)
        .join(' | ');

      return {
        serial_no: rawSpecs['編號'] || row.serial_no,
        price: price ?? row.price,
        price_note: note || row.price_note,
        dial: rawSpecs['面盤'] || null,
        case_size: rawSpecs['錶徑'] || null,
        condition: rawSpecs['品項'] || null,
        accessories: rawSpecs['附件'] || null,
        image_url: absUrl(imgSrc, BASE) || row.image_url,
        specsText,
        raw_specs: rawSpecs,
      };
    },
  });
}
