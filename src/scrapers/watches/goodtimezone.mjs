import * as cheerio from 'cheerio';
import { DEFAULT_UA, fetchHtml, cleanText, parsePrice, absUrl, sleep } from '../../utils.mjs';
import { runWatchStoreCrawl } from './common.mjs';

const BASE = 'https://www.goodtimezone.com.tw/';

const CATS = [
  { cat: 47, brand: 'ROLEX' },
  { cat: 41, brand: 'PATEK PHILIPPE' },
  { cat: 2, brand: 'AUDEMARS PIGUET' },
  { cat: 1, brand: 'A. LANGE & SOHNE' },
];

/**
 * 好時計鐘錶 (https://www.goodtimezone.com.tw/)
 * 精準抓取 PP / AP / Rolex，解析貨號、售價、材質、狀況、錶徑、年份與保卡附件
 */
export async function crawlGoodtimezone(crawlDate, ratesMap) {
  return runWatchStoreCrawl({
    storeKey: 'goodtimezone',
    storeName: '好時計',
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
        let sessionCookie = '';

        for (let page = 1; page <= 40; page++) {
          let html;
          if (page === 1) {
            // 好時計使用 Classic ASP Session 記憶分類，先抓第 1 頁取得 ASPSESSIONID cookie
            const res = await fetch(`${BASE}product.asp?cat=${cat}`, {
              headers: { 'User-Agent': DEFAULT_UA, Accept: 'text/html,*/*' },
              redirect: 'follow',
            });
            if (!res.ok) throw new Error(`HTTP ${res.status} on goodtimezone cat=${cat}`);
            sessionCookie = res.headers.getSetCookie
              ? res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
              : '';
            html = await res.text();
            await sleep(250);
          } else {
            const url = `${BASE}product.asp?index=${page}`;
            const r = await fetchHtml(url, {
              delayMs: 250,
              headers: sessionCookie ? { Cookie: sessionCookie } : {},
            });
            html = r.text;
          }

          const $ = cheerio.load(html);

          const pageIds = [];
          const imgById = new Map();
          $('a[href*="product_open.asp"]').each((_, el) => {
            const href = $(el).attr('href') || '';
            const id = href.match(/id=(\d+)/i)?.[1];
            const src = $(el).find('img').first().attr('src');
            if (id && src && !/spacer|logo|icon|btn|images\/PRODUCT\.png/i.test(src)) {
              imgById.set(id, src);
            }
          });

          $('a[href*="product_open.asp"]').each((_, el) => {
            const href = $(el).attr('href') || '';
            const id = href.match(/id=(\d+)/i)?.[1];
            if (!id) return;
            pageIds.push(id);
            if (seen.has(id)) return;

            const box = $(el).closest('td, li, div');
            const title = cleanText($(el).text());
            if (!title || title.length < 4) return;
            if (/快拆膠帶|橡膠錶帶|保護膜|保護貼|錶帶配件|錶盒/i.test(title) && !/\b\d{5,6}/.test(title)) {
              return;
            }
            seen.add(id);

            const imgSrc =
              imgById.get(id) ||
              box
                .find('img')
                .map((__, i) => $(i).attr('src'))
                .get()
                .find((s) => s && /product_big|product_picture|product\//i.test(s) && !/spacer|logo|icon|btn|images\/PRODUCT\.png/i.test(s));

            const boxText = cleanText(box.text());
            const { price, note } = parsePrice(boxText);

            items.push({
              external_id: id,
              serial_no: `GTZ-${id}`,
              brand,
              title,
              url: `${BASE}product_open.asp?id=${id}`,
              image_url: absUrl(imgSrc, BASE),
              price,
              price_note: note,
              specsText: boxText,
            });
          });

          const sig = [...new Set(pageIds)].join(',');
          if (!sig || sig === prevSig) break;
          prevSig = sig;
          if (!html.includes(`index=${page + 1}`)) break;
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
          const k = cleanText($(tds[0]).text()).replace(/[\s：:]/g, '');
          const v = cleanText($(tds[1]).text());
          if (k && v && k.length <= 10) {
            if (/貨號|編號/.test(k)) rawSpecs['貨號'] = v;
            else if (/售價/.test(k)) rawSpecs['售價'] = v;
            else if (/狀況|錶況|品項/.test(k)) rawSpecs['狀況'] = v;
            else if (/款式/.test(k)) rawSpecs['款式'] = v;
            else if (/材質/.test(k)) rawSpecs['材質'] = v;
            else if (/錶徑|尺寸|尺吋/.test(k)) rawSpecs['錶徑'] = v;
            else if (/功能/.test(k)) rawSpecs['功能'] = v;
            else if (/面盤/.test(k)) rawSpecs['面盤'] = v;
            else if (/附件/.test(k)) rawSpecs['附件'] = v;
            else if (/備註/.test(k)) rawSpecs['備註'] = v;
          }
        }
      });

      const { price, note } = parsePrice(rawSpecs['售價'] || '');
      const imgSrc = $('img')
        .map((_, img) => $(img).attr('src'))
        .get()
        .find(
          (s) =>
            s &&
            /product_big|product_picture|upload/i.test(s) &&
            !/spacer|logo|btn|icon|banner|images\/PRODUCT\.png/i.test(s)
        );

      const specsText = [
        row.title,
        rawSpecs['款式'],
        rawSpecs['狀況'],
        rawSpecs['面盤'],
        rawSpecs['材質'],
        rawSpecs['錶徑'],
        rawSpecs['附件'],
        rawSpecs['備註'],
      ]
        .filter(Boolean)
        .join(' | ');

      return {
        serial_no: rawSpecs['貨號'] || row.serial_no,
        price: price ?? row.price,
        price_note: price ? null : (note || '電洽'),
        dial: rawSpecs['面盤'] || null,
        case_size: rawSpecs['錶徑'] || null,
        condition: rawSpecs['狀況'] || null,
        accessories: rawSpecs['附件'] || null,
        image_url: absUrl(imgSrc, BASE) || row.image_url,
        specsText,
        raw_specs: rawSpecs,
      };
    },
  });
}
