import * as cheerio from 'cheerio';
import { fetchHtml, cleanText, parsePrice, absUrl } from '../../utils.mjs';
import { runWatchStoreCrawl } from './common.mjs';

const BASE = 'https://www.egps.com.tw/';

// 永生名錶 PP / AP / Rolex 分類（男錶 + 女錶）
const SUBCATS = [
  { subcat: 350, brand: 'ROLEX' },
  { subcat: 351, brand: 'ROLEX' },
  { subcat: 55, brand: 'PATEK PHILIPPE' },
  { subcat: 106, brand: 'PATEK PHILIPPE' },
  { subcat: 28, brand: 'AUDEMARS PIGUET' },
  { subcat: 134, brand: 'AUDEMARS PIGUET' },
];

/**
 * 永生名錶 (https://www.egps.com.tw/) - Big5 編碼 ASP
 */
export async function crawlEgps(crawlDate, ratesMap) {
  return runWatchStoreCrawl({
    storeKey: 'egps',
    storeName: '永生',
    baseUrl: BASE,
    crawlDate,
    ratesMap,
    detailConcurrency: 3,
    alwaysFetchDetail: false,
    maxNewDetailsPerRun: 300,
    listFn: async () => {
      const items = [];
      const seen = new Set();

      for (const { subcat, brand } of SUBCATS) {
        let prevPageSig = '';
        for (let page = 1; page <= 25; page++) {
          const url = `${BASE}products.asp?subcat=${subcat}&type=open&page=${page}`;
          const { text: html } = await fetchHtml(url, { encoding: 'big5', delayMs: 350 });
          const $ = cheerio.load(html);

          const pageIds = [];
          const imgById = new Map();
          $('a[href*="products_open.asp?ID="]').each((_, el) => {
            const href = $(el).attr('href') || '';
            const id = href.match(/ID=(\d+)/i)?.[1];
            const src = $(el).find('img').first().attr('src');
            if (id && src && !/btn|icon|logo/i.test(src)) imgById.set(id, src);
          });

          $('a[href*="products_open.asp?ID="]').each((_, el) => {
            const href = $(el).attr('href') || '';
            const id = href.match(/ID=(\d+)/i)?.[1];
            if (!id) return;
            pageIds.push(id);
            if (seen.has(id)) return;

            // 列表頁每件商品由外層 <table> 包住圖片、標題與「售價 : xxx元」，不可只取內層 <td>
            let box = $(el).closest('table');
            for (let depth = 0; depth < 3 && box.length && !/售價|電洽|詢價|面議/.test(box.text()); depth++) {
              const parentTbl = box.parent().closest('table');
              if (!parentTbl.length) break;
              // 避免爬到包含多件商品的整頁大表格
              if (parentTbl.find('a[href*="products_open.asp?ID="]').length > 4) break;
              box = parentTbl;
            }
            const title = cleanText($(el).text()) || cleanText(box.find('a[href*="products_open.asp"]').last().text());
            if (!title) return;

            seen.add(id);
            const imgSrc =
              imgById.get(id) ||
              box
                .find('img')
                .map((__, img) => $(img).attr('src'))
                .get()
                .find((s) => s && /product_big|product\/|upload|prod/i.test(s) && !/btn|icon|logo|category|title|menu|banner/i.test(s));
            const boxText = cleanText(box.text());
            // 優先只從明確的「售價 : ...」欄位抓取，避免誤抓標題中的新錶定價
            const priceFieldMatch = boxText.match(/售價\s*[:：]\s*([^\s]{1,28})/);
            const { price, note } = priceFieldMatch
              ? parsePrice(`售價：${priceFieldMatch[1]}`)
              : /電洽|詢價|面議/.test(boxText)
                ? { price: null, note: '電洽' }
                : { price: null, note: null };

            items.push({
              external_id: id,
              serial_no: `EGPS-${id}`,
              brand,
              title,
              url: `${BASE}products_open.asp?ID=${id}`,
              image_url: absUrl(imgSrc, BASE),
              price,
              price_note: note,
              specsText: boxText,
            });
          });

          const sig = [...new Set(pageIds)].join(',');
          if (!sig || sig === prevPageSig) break;
          prevPageSig = sig;

          // 確認是否有下一頁連結
          const hasNext = html.includes(`page=${page + 1}`);
          if (!hasNext) break;
        }
      }

      return { items, complete: true };
    },
    detailFn: async (row) => {
      const { text: html } = await fetchHtml(row.url, { encoding: 'big5', delayMs: 300 });
      const $ = cheerio.load(html);
      const rawSpecs = {};

      $('table tr').each((_, tr) => {
        const tds = $(tr).find('td');
        if (tds.length >= 2) {
          const k = cleanText($(tds[0]).text()).replace(/[：:]/g, '');
          const v = cleanText($(tds[1]).text());
          if (k && v && k.length <= 10 && /^(售價|錶況|型式|材質|尺吋|尺寸|功能|附件|備註|編號|面盤)$/.test(k)) {
            rawSpecs[k] = v;
          }
        }
      });

      const bodyText = cleanText($('body').text());
      const priceStr = rawSpecs['售價'] || bodyText.match(/售價[：:]\s*([^\s]{1,25})/)?.[1] || '';
      const { price, note } = parsePrice(priceStr);

      // 抓商品大圖（優先抓 product_big / product/ 下的商品實拍，排除側邊欄「商品分類」圖）
      const allImgs = $('img')
        .map((_, img) => $(img).attr('src'))
        .get()
        .filter(Boolean);
      const detailImg =
        allImgs.find((s) => /product_big|product\//i.test(s) && !/logo|btn|menu|icon|banner|category|title|class/i.test(s)) ||
        allImgs.find((s) => /upload|prod|pic/i.test(s) && !/logo|btn|menu|icon|banner|category|title|class|left|top/i.test(s));

      const specsText = [
        row.title,
        rawSpecs['型式'],
        rawSpecs['錶況'],
        rawSpecs['材質'],
        rawSpecs['尺吋'] || rawSpecs['尺寸'],
        rawSpecs['功能'],
        rawSpecs['附件'],
        rawSpecs['備註'],
      ]
        .filter(Boolean)
        .join(' | ');

      return {
        price: price ?? row.price,
        price_note: note || row.price_note,
        condition: rawSpecs['錶況'] || null,
        accessories: rawSpecs['附件'] || null,
        case_size: rawSpecs['尺吋'] || rawSpecs['尺寸'] || null,
        image_url: absUrl(detailImg, BASE) || row.image_url,
        specsText,
        raw_specs: rawSpecs,
      };
    },
  });
}
