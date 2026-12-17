import * as cheerio from 'cheerio';
import { fetchHtml, cleanText, absUrl } from '../../utils.mjs';
import { runBagStoreCrawl } from './common.mjs';

const BASE = 'https://www.lecrin.jp';

/**
 * 西麻布レクラン LECRIN Boutique Tokyo (https://www.lecrin.jp/)
 * 東京銀座知名愛馬仕新品專門店，透過 stock[]=1 一次掃描全站現貨（包含 Birkin / Kelly / Constance / Picotin / Lindy / Evelyne / Garden Party / Bolide 等全系列）
 */
export async function crawlLecrin(crawlDate, ratesMap) {
  return runBagStoreCrawl({
    storeKey: 'lecrin',
    storeName: 'LECRIN',
    baseUrl: BASE,
    currency: 'JPY',
    crawlDate,
    ratesMap,
    detailConcurrency: 3,
    maxNewDetailsPerRun: 300,
    listFn: async () => {
      const items = [];
      const seen = new Set();

      // stock[]=1 一次回傳全站所有現貨商品；補抓 birkin/kelly 專頁作為保險去重
      const urls = [
        `${BASE}/products/list?stock%5B%5D=1&mode=search`,
        `${BASE}/category_bags.html`,
        `${BASE}/category_birkin25.html`,
        `${BASE}/category_birkin30.html`,
        `${BASE}/category_birkin35.html`,
        `${BASE}/category_kelly25.html`,
        `${BASE}/category_kelly28.html`,
        `${BASE}/category_kellymini.html`,
      ];

      for (const listUrl of urls) {
        let html;
        try {
          const res = await fetchHtml(listUrl, { delayMs: 300 });
          html = res.text;
        } catch {
          continue;
        }

        const $ = cheerio.load(html);
        $('.product_item').each((_, el) => {
          const card = $(el);
          const linkEl = card.find('a[href*="/maison/"]').first();
          const href = linkEl.attr('href') || '';
          const m = href.match(/\/maison\/([a-z0-9_-]+)\.html/i);
          if (!m) return;
          const pid = m[1];
          if (seen.has(pid)) return;

          const cardText = cleanText(card.text());
          if (!cardText || /SOLD\s*OUT|売り切れ/i.test(cardText)) return;

          seen.add(pid);
          const imgEl = card.find('img').first();
          const imgSrc = imgEl.attr('data-src') || imgEl.attr('src');
          const title = cleanText(cardText.replace(/[\d,]+\s*円.*$/, ''));
          const priceMatch = cardText.match(/([\d,]{5,})\s*円\s*\(税込\)/) || cardText.match(/([\d,]{5,})\s*円/);
          const price = priceMatch ? Number(priceMatch[1].replace(/,/g, '')) : null;

          items.push({
            external_id: pid,
            serial_no: pid,
            brand: 'HERMES',
            title: title || cleanText(imgEl.attr('alt') || '') || pid,
            categoryHint: '',
            url: absUrl(href, BASE),
            image_url: absUrl(imgSrc, BASE),
            currency: 'JPY',
            price,
            price_note: '含稅・新品',
            condition: '新品',
            specsText: cardText,
          });
        });
      }

      return { items, complete: items.length > 0 };
    },
    detailFn: async (row) => {
      const { text: html } = await fetchHtml(row.url, { delayMs: 250 });
      const $ = cheerio.load(html);
      const bodyText = cleanText($('main, #contents, body').first().text());
      const h1 = cleanText($('h1').first().text());

      // LECRIN DESCRIPTION 結構：モデル :... 色 :... 素材 :... 金具 :... サイズ :... 付属品 :... 刻印 :... 商品 :新品
      const grab = (label, nextLabels) => {
        const re = new RegExp(`${label}\\s*[:：]\\s*([\\s\\S]{1,120}?)(?:\\s+(?:${nextLabels})\\s*[:：]|※|$)`);
        return cleanText(bodyText.match(re)?.[1] || '');
      };

      const modelText = grab('モデル', '色|素材|金具');
      const color = grab('色', '素材|金具|サイズ');
      const leather = grab('素材', '金具|サイズ|付属品');
      const hardware = grab('金具', 'サイズ|付属品|刻印');
      const sizeDim = grab('サイズ', '付属品|刻印|商品');
      const accessories = grab('付属品', '刻印|商品');
      const stampRaw = grab('刻印', '商品');
      const cond = grab('商品', 'サイズ|バーキン|ケリー') || '新品';

      const taxMatch = bodyText.match(/税込\s*([\d,]{5,})\s*円/) || bodyText.match(/([\d,]{5,})\s*円\s*\(税込\)/);
      const price = taxMatch ? Number(taxMatch[1].replace(/,/g, '')) : row.price;

      const stamp = stampRaw && /^[□○]?[A-Z]$/i.test(stampRaw) ? `${stampRaw.toUpperCase()}刻` : (stampRaw || null);
      const sold = /SOLD\s*OUT|売り切れました|在庫切れです/i.test(bodyText.slice(0, 800));

      const rawSpecs = {
        model: modelText,
        color,
        leather,
        hardware,
        dimensions: sizeDim,
        accessories,
        stamp,
        condition: cond,
      };

      return {
        title: h1 || row.title,
        price,
        price_note: '含稅・新品',
        bag_model: modelText || null,
        color: color || null,
        leather: leather || null,
        hardware: hardware || null,
        stamp,
        accessories: accessories || null,
        condition: cond || '新品',
        sold,
        specsText: `${h1 || row.title} ${Object.values(rawSpecs).filter(Boolean).join(' ')}`,
        raw_specs: rawSpecs,
      };
    },
  });
}
