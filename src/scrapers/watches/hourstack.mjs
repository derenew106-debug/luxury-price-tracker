import * as cheerio from 'cheerio';
import { fetchHtml, cleanText, parsePrice, absUrl } from '../../utils.mjs';
import { runWatchStoreCrawl } from './common.mjs';

const BASE = 'https://www.hourstack.com.tw/';

// 鐘點站名錶 ROLEX / PP / AP / 朗格 分類
const CATS = [
  { cat: 47, brand: 'ROLEX' },
  { cat: 41, brand: 'PATEK PHILIPPE' },
  { cat: 2, brand: 'AUDEMARS PIGUET' },
  { cat: 133, brand: 'A. LANGE & SOHNE' },
];

const EXCLUDE_IMG_RE = /spacer|logo|icon|btn|banner|product_open\.png|台北|台中|S__|facebook|line\.(?:png|jpg|gif)/i;

/**
 * 鐘點站名錶 (https://www.hourstack.com.tw/)
 * 精準抓取 ROLEX / PP / AP / A. Lange & Söhne，解析貨號、售價、錶況、面盤、錶徑、材質與原廠盒單附件
 */
export async function crawlHourstack(crawlDate, ratesMap) {
  return runWatchStoreCrawl({
    storeKey: 'hourstack',
    storeName: '鐘點站',
    baseUrl: BASE,
    crawlDate,
    ratesMap,
    detailConcurrency: 4,
    alwaysFetchDetail: false,
    maxNewDetailsPerRun: 500,
    listFn: async () => {
      const items = [];
      const seen = new Set();

      for (const { cat, brand } of CATS) {
        let prevSig = '';
        for (let page = 1; page <= 40; page++) {
          const url = `${BASE}product.asp?cat=${cat}&page=${page}`;
          const { text: html } = await fetchHtml(url, { delayMs: 300 });
          const $ = cheerio.load(html);

          const pageIds = [];
          const imgById = new Map();
          $('a[href*="product_open.asp?ID="]').each((_, el) => {
            const href = $(el).attr('href') || '';
            const id = href.match(/ID=(\d+)/i)?.[1];
            const src = $(el).find('img').first().attr('src');
            if (id && src && !EXCLUDE_IMG_RE.test(src)) {
              imgById.set(id, src);
            }
          });

          $('a[href*="product_open.asp?ID="]').each((_, el) => {
            const href = $(el).attr('href') || '';
            const id = href.match(/ID=(\d+)/i)?.[1];
            if (!id) return;
            pageIds.push(id);
            if (seen.has(id)) return;

            const title = cleanText($(el).text());
            if (!title || title.length < 4) return;
            if (/快拆膠帶|橡膠錶帶|保護膜|保護貼|錶帶配件|錶盒/i.test(title) && !/\b(?:\d{5,6}|\d{3}\.\d{3})/.test(title)) {
              return;
            }
            seen.add(id);

            let box = $(el).closest('table, td, li, div');
            for (let depth = 0; depth < 3 && box.length && !/售價|電洽|詢價|面議|NT\$|NT\s*\d/.test(box.text()); depth++) {
              const parent = box.parent().closest('table, td, li, div');
              if (parent.length && parent.find('a[href*="product_open.asp?ID="]').length <= 3) {
                box = parent;
              } else {
                break;
              }
            }

            const imgSrc =
              imgById.get(id) ||
              box
                .find('img')
                .map((__, i) => $(i).attr('src'))
                .get()
                .find((s) => s && /product_picture|product_big|product\//i.test(s) && !EXCLUDE_IMG_RE.test(s));

            const boxText = cleanText(box.text());
            const { price, note } = parsePrice(boxText);

            items.push({
              external_id: id,
              serial_no: `HS-${id}`,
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
      const { text: html } = await fetchHtml(row.url, { delayMs: 250 });
      const $ = cheerio.load(html);
      const rawSpecs = {};

      $('table tr').each((_, tr) => {
        const tds = $(tr).find('td');
        if (tds.length >= 2) {
          const k = cleanText($(tds[0]).text()).replace(/[：:\s]/g, '');
          const v = cleanText($(tds[1]).text());
          if (k && v && k.length <= 12) {
            if (/編號|貨號/.test(k)) rawSpecs['編號'] = v;
            else if (/售價|價格|現金價/.test(k)) rawSpecs['售價'] = v;
            else if (/錶況|品項|狀態|新舊/.test(k)) rawSpecs['錶況'] = v;
            else if (/款式|型號|系列/.test(k)) rawSpecs['款式'] = v;
            else if (/材質/.test(k)) rawSpecs['材質'] = v;
            else if (/錶徑|尺寸|尺吋/.test(k)) rawSpecs['錶徑'] = v;
            else if (/功能/.test(k)) rawSpecs['功能'] = v;
            else if (/面盤|字面/.test(k)) rawSpecs['面盤'] = v;
            else if (/附件|配件/.test(k)) rawSpecs['附件'] = v;
            else if (/備註|說明/.test(k)) rawSpecs['備註'] = v;
          }
        }
      });

      const { price, note } = parsePrice(rawSpecs['售價'] || '');
      const imgSrc = $('img')
        .map((_, img) => $(img).attr('src'))
        .get()
        .find((s) => s && /product_picture|product_big|upload|product\//i.test(s) && !EXCLUDE_IMG_RE.test(s));

      const specsText = [
        row.title,
        rawSpecs['款式'],
        rawSpecs['錶況'],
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
        price_note: price ? null : (note || row.price_note || '電洽'),
        dial: rawSpecs['面盤'] || null,
        case_size: rawSpecs['錶徑'] || null,
        condition: rawSpecs['錶況'] || null,
        accessories: rawSpecs['附件'] || null,
        image_url: absUrl(imgSrc, BASE) || row.image_url,
        specsText,
        raw_specs: rawSpecs,
      };
    },
  });
}
