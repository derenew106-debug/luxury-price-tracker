import * as cheerio from 'cheerio';
import { fetchHtml, cleanText, parsePrice, absUrl } from '../../utils.mjs';
import { runBagStoreCrawl } from './common.mjs';

const BASE = 'https://komehyo.jp';

const QUERIES = [
  { brand: 'HERMES', path: '/brandbag/hermes/' },
  { brand: 'CHANEL', path: '/brandbag/chanel/' },
];

const MAX_PAGES = Number(process.env.KOMEHYO_MAX_PAGES || 45);

/**
 * KOMEHYO 日本官方線上商城 (https://komehyo.jp/)
 * 日圓含稅價，精準只抓 /brandbag/hermes/ 與 /brandbag/chanel/
 */
export async function crawlKomehyo(crawlDate, ratesMap) {
  return runBagStoreCrawl({
    storeKey: 'komehyo',
    storeName: 'KOMEHYO',
    baseUrl: BASE,
    currency: 'JPY',
    crawlDate,
    ratesMap,
    detailConcurrency: 2,
    maxNewDetailsPerRun: 120,
    listFn: async () => {
      const items = [];
      const seen = new Set();
      let complete = true;

      for (const { brand, path } of QUERIES) {
        let prevSig = '';
        let reachedEnd = false;

        for (let page = 1; page <= MAX_PAGES; page++) {
          const url = `${BASE}${path}?page=${page}`;
          const { text: html } = await fetchHtml(url, { delayMs: 280 });
          const $ = cheerio.load(html);

          const pagePids = [];
          $('a[href*="/product/"]').each((_, el) => {
            const href = $(el).attr('href') || '';
            const m = href.match(/\/product\/([0-9-]+)\//);
            if (!m) return;
            const pid = m[1];
            pagePids.push(pid);
            if (seen.has(pid)) return;

            const txt = cleanText($(el).text());
            if (!txt || txt.length < 10) return;

            seen.add(pid);
            const imgEl = $(el).find('img').first();
            const rawDataSrc = imgEl.attr('data-src') || imgEl.attr('data-original');
            const rawSrc = imgEl.attr('src');
            const pickedImg =
              (rawDataSrc && !/loading_trans|spacer|blank/i.test(rawDataSrc) ? rawDataSrc : null) ||
              (rawSrc && !/loading_trans|spacer|blank/i.test(rawSrc) ? rawSrc : null);
            const imgSrc = pickedImg;

            // 從卡片擷取實際販售價格（避開「参考上代:￥...」）
            const withoutMsrp = txt.replace(/参考上代[:：]?\s*[￥¥][\d,]+/g, '');
            const priceMatch = withoutMsrp.match(/[￥¥]\s*([\d,]{4,})/);
            const price = priceMatch ? Number(priceMatch[1].replace(/,/g, '')) : null;

            const rankMatch = txt.match(/ランク[:：]?\s*(未使用品|新品|中古品[SABC][+-]?)/);
            const titleClean = cleanText(
              txt
                .replace(/^新入荷\s*/, '')
                .replace(/\d+月\d+日入荷.*$/, '')
                .replace(/HERMES|CHANEL/g, '')
            );

            items.push({
              external_id: pid,
              serial_no: pid,
              brand,
              title: titleClean || txt.slice(0, 100),
              categoryHint: 'ブランドバッグ',
              url: `${BASE}/product/${pid}/`,
              image_url: absUrl(imgSrc, BASE),
              price,
              price_note: '含稅',
              condition: rankMatch ? rankMatch[1] : null,
              specsText: txt,
            });
          });

          const sig = [...new Set(pagePids)].join(',');
          if (!sig || sig === prevSig) {
            reachedEnd = true;
            break;
          }
          prevSig = sig;
          if (!html.includes(`page=${page + 1}`)) {
            reachedEnd = true;
            break;
          }
        }
        if (!reachedEnd) complete = false;
      }

      return { items, complete };
    },
    detailFn: async (row) => {
      const { text: html } = await fetchHtml(row.url, { delayMs: 250 });
      const $ = cheerio.load(html);
      const rawSpecs = {};

      $('table tr').each((_, tr) => {
        const th = cleanText($(tr).find('th').first().text());
        const td = cleanText($(tr).find('td').first().text());
        if (th && td && th.length <= 16) rawSpecs[th] = td;
      });
      $('dl').each((_, dl) => {
        const dts = $(dl).find('dt');
        const dds = $(dl).find('dd');
        dts.each((i, dt) => {
          const k = cleanText($(dt).text());
          const v = cleanText($(dds[i]).text());
          if (k && v && k.length <= 16) rawSpecs[k] = v;
        });
      });

      const bodyText = cleanText($('body').text());
      const priceMatch = bodyText.match(/販売価格[^￥¥]{0,15}[￥¥]\s*([\d,]{4,})/);
      const price = priceMatch ? Number(priceMatch[1].replace(/,/g, '')) : row.price;

      const color = [rawSpecs['カラー'], rawSpecs['メインカラー']].filter(Boolean).join(' / ') || null;
      const detailDesc = rawSpecs['詳細説明'] || '';
      const specsText = [
        row.title,
        rawSpecs['通称'],
        rawSpecs['品番'],
        rawSpecs['素材'],
        rawSpecs['サイズ'],
        color,
        detailDesc,
      ]
        .filter(Boolean)
        .join(' | ');

      const detailImg =
        $('img[src*="img.komehyo.jp/contents/images/goods/"]').first().attr('src') ||
        $('img[data-src*="img.komehyo.jp/contents/images/goods/"]').first().attr('data-src') ||
        null;

      return {
        price,
        image_url: absUrl(detailImg, BASE) || row.image_url,
        bag_model: rawSpecs['通称'] || null,
        leather: rawSpecs['素材'] || null,
        color,
        bag_size: rawSpecs['サイズ'] || null,
        condition: rawSpecs['商品ランク']?.split(/\s/)[0] || row.condition,
        accessories: detailDesc.match(/(?:保存袋付|箱付|鍵付|カデナ付|クロシェット付|ストラップ付|ギャランティ[^\s■]*)/g)?.join('、') || null,
        sold: /売り切れ|SOLD\s*OUT|在庫なし/i.test(bodyText),
        specsText,
        raw_specs: rawSpecs,
      };
    },
  });
}
