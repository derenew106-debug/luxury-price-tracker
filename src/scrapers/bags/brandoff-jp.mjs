import * as cheerio from 'cheerio';
import { fetchHtml, cleanText, absUrl } from '../../utils.mjs';
import { runBagStoreCrawl } from './common.mjs';

const BASE = 'https://www.brandoff-store.com';

const QUERIES = [
  { brand: 'HERMES', jpName: 'エルメス' },
  { brand: 'CHANEL', jpName: 'シャネル' },
];

const MAX_PAGES = Number(process.env.BRANDOFF_JP_MAX_PAGES || 45);

/**
 * BRAND OFF 日本官方線上商店 (https://www.brandoff-store.com/)
 * 日圓計價，直接篩選「バッグ」(包包) + エルメス / シャネル
 */
export async function crawlBrandoffJp(crawlDate, ratesMap) {
  return runBagStoreCrawl({
    storeKey: 'brandoff_jp',
    storeName: 'BRAND OFF 日本',
    baseUrl: BASE,
    currency: 'JPY',
    crawlDate,
    ratesMap,
    detailConcurrency: 3,
    maxNewDetailsPerRun: 100,
    listFn: async () => {
      const items = [];
      const seen = new Set();
      let complete = true;

      for (const { brand, jpName } of QUERIES) {
        let prevSig = '';
        let reachedEnd = false;
        const pageSize = 90;

        for (let pno = 1; pno <= MAX_PAGES; pno++) {
          const offset = (pno - 1) * pageSize;
          const url = `${BASE}/Form/Product/ProductList.aspx?limit=${pageSize}&o=${offset}&path=${encodeURIComponent('バッグ')}&s8[]=${encodeURIComponent(jpName)}&sort=Number1&style=0`;
          const { text: html } = await fetchHtml(url, { delayMs: 280 });
          const $ = cheerio.load(html);

          const pagePids = [];
          $('.product__item').each((_, el) => {
            const card = $(el);
            const linkEl = card.find('a[href*="ProductDetail.aspx"]').first();
            const href = linkEl.attr('href') || '';
            const pid = href.match(/pid=(\d+)/i)?.[1];
            if (!pid) return;
            pagePids.push(pid);
            if (seen.has(pid)) return;

            const imgEl = card.find('img#picture, img[src*="ProductImages"]').first();
            const imgSrc = imgEl.attr('src');
            const altTitle = cleanText(imgEl.attr('alt') || '');
            // 移除隱藏的 SOLDOUT / COMING SOON 標籤文字避免干擾
            const clone = card.clone();
            clone.find('.product__item--soldout, .product__item--comingsoon').remove();
            const cardText = cleanText(clone.text());

            const title = altTitle || cleanText(card.find('.product__item--name, .productName').text()) || cardText.slice(0, 100);
            if (!title || title.length < 4) return;

            seen.add(pid);
            const priceMatch = cardText.match(/[¥￥]\s*([\d,]{4,})|([\d,]{5,})\s*円/);
            const price = priceMatch ? Number((priceMatch[1] || priceMatch[2]).replace(/,/g, '')) : null;
            const isNowPrinting = imgSrc && /NowPrinting/i.test(imgSrc);

            items.push({
              external_id: pid,
              serial_no: pid,
              brand,
              title,
              categoryHint: 'バッグ',
              url: `${BASE}/Form/Product/ProductDetail.aspx?shop=0&pid=${pid}`,
              image_url: isNowPrinting ? null : absUrl(imgSrc, BASE),
              price,
              price_note: '含稅',
              sold: false,
              specsText: `${title} ${cardText}`,
            });
          });

          const sig = [...new Set(pagePids)].join(',');
          if (!sig || sig === prevSig) {
            reachedEnd = true;
            break;
          }
          prevSig = sig;
          const hasNext = $('.c-pager__button--next[href]').length > 0;
          if (!hasNext) {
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
      const priceMatch = bodyText.match(/[¥￥]\s*([\d,]{4,})|([\d,]{5,})\s*円\s*\(税込\)/);
      const price = priceMatch ? Number((priceMatch[1] || priceMatch[2]).replace(/,/g, '')) : row.price;

      const specsText = Object.entries(rawSpecs)
        .map(([k, v]) => `${k}:${v}`)
        .join(' | ');

      return {
        price,
        color: rawSpecs['カラー'] || null,
        bag_size: rawSpecs['サイズ'] || null,
        leather: rawSpecs['素材'] || null,
        condition: rawSpecs['状態'] || rawSpecs['ランク'] || null,
        accessories: rawSpecs['付属品'] || null,
        stamp: rawSpecs['刻印'] || rawSpecs['製造番号/シリアル'] || null,
        sold: /現在在庫切れ|売り切れました/i.test(bodyText),
        specsText: `${row.title} ${specsText}`,
        raw_specs: rawSpecs,
      };
    },
  });
}
