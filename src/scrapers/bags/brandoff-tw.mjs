import * as cheerio from 'cheerio';
import { fetchHtml, cleanText, parsePrice, absUrl, mapConcurrent } from '../../utils.mjs';
import { runBagStoreCrawl } from './common.mjs';

const BASE = 'https://tokyotw.brandoff.tw';

// 僅抓愛馬仕 & 香奈兒包款分類（排除 Bearn 皮夾 brd001009 與 J12 手錶 brd002009）
const CATS = [
  { cat: 'brd001001', brand: 'HERMES', hint: 'Birkin' },
  { cat: 'brd001002', brand: 'HERMES', hint: 'Kelly' },
  { cat: 'brd001003', brand: 'HERMES', hint: 'Bolide' },
  { cat: 'brd001004', brand: 'HERMES', hint: 'Picotin' },
  { cat: 'brd001005', brand: 'HERMES', hint: 'Constance' },
  { cat: 'brd001006', brand: 'HERMES', hint: 'Garden Party' },
  { cat: 'brd001007', brand: 'HERMES', hint: 'Evelyne' },
  { cat: 'brd001008', brand: 'HERMES', hint: 'Lindy' },
  { cat: 'brd001010', brand: 'HERMES', hint: 'Other' },
  { cat: 'brd002001', brand: 'CHANEL', hint: 'Classic Flap' },
  { cat: 'brd002002', brand: 'CHANEL', hint: '2.55 Reissue' },
  { cat: 'brd002003', brand: 'CHANEL', hint: 'Boy Chanel' },
  { cat: 'brd002004', brand: 'CHANEL', hint: 'WOC' },
  { cat: 'brd002005', brand: 'CHANEL', hint: 'Tote' },
  { cat: 'brd002006', brand: 'CHANEL', hint: 'Cambon' },
  { cat: 'brd002007', brand: 'CHANEL', hint: 'Vintage' },
  { cat: 'brd002008', brand: 'CHANEL', hint: 'Gabrielle' },
  { cat: 'brd002010', brand: 'CHANEL', hint: 'Other' },
];

/**
 * BRAND OFF 台灣線上商店 (https://tokyotw.brandoff.tw/)
 */
export async function crawlBrandoffTw(crawlDate, ratesMap) {
  return runBagStoreCrawl({
    storeKey: 'brandoff_tw',
    storeName: 'BRAND OFF 台灣',
    baseUrl: BASE,
    currency: 'TWD',
    crawlDate,
    ratesMap,
    detailConcurrency: 3,
    maxNewDetailsPerRun: 120,
    listFn: async () => {
      const items = [];
      const seen = new Set();

      await mapConcurrent(CATS, 3, async ({ cat, brand, hint }) => {
        let prevSig = '';
        for (let pno = 1; pno <= 30; pno++) {
          const url = `${BASE}/Form/Product/ProductList.aspx?shop=0&cat=${cat}&dpcnt=60&img=2&sort=07&udns=1&fpfl=0&sfl=0&pno=${pno}`;
          const { text: html } = await fetchHtml(url, { delayMs: 250 });
          const $ = cheerio.load(html);

          const pagePids = [];
          $('ul.productItems > li').each((_, el) => {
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
            const cardText = cleanText(card.text());
            const title = altTitle || cleanText(linkEl.text()) || cardText.slice(0, 120);
            if (!title || title.length < 4) return;

            seen.add(pid);
            const priceElText = cleanText(
              card.find('.productPrice, .price, [class*="productPrice"]').first().text()
            );
            const priceMatch =
              priceElText.match(/NT\$\s*[\d,]{4,}/i) ||
              cardText.match(/售價\s*[:：]?\s*NT\$\s*[\d,]{4,}/i) ||
              cardText.match(/NT\$\s*[\d,]{4,}/i);
            const { price, note } = priceMatch ? parsePrice(priceMatch[0]) : { price: null, note: null };
            const sold = /SOLDOUT|已售出|售罄|缺貨/i.test(cardText);

            items.push({
              external_id: pid,
              serial_no: pid,
              brand,
              title,
              categoryHint: hint,
              url: `${BASE}/Form/Product/ProductDetail.aspx?shop=0&pid=${pid}&cat=${cat}`,
              image_url: absUrl(imgSrc, BASE) || `${BASE}/Contents/ProductImages/0/${pid}_L.jpg`,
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
      });

      return { items, complete: true };
    },
    detailFn: async (row) => {
      const { text: html } = await fetchHtml(row.url, { delayMs: 250 });
      const $ = cheerio.load(html);
      const rawSpecs = {};

      $('table tr').each((_, tr) => {
        const th = cleanText($(tr).find('th').first().text());
        const td = cleanText($(tr).find('td').first().text());
        if (th && td && th.length <= 16) {
          rawSpecs[th] = td;
        }
      });

      const bodyText = cleanText($('body').text());
      // 避開頁首搜尋欄「價格範圍 未指定 ～ NT$3,000」，優先從商品主區價格元素或「商品號碼 : xxx NT$...」抓取
      const detailPriceText = cleanText(
        $('.productPrice, .detailPrice, #divProductPrice, [class*="productPrice"], [class*="Price"]')
          .filter((_, el) => !$(el).closest('header, nav, .side, .search, #side, #header').length)
          .first()
          .text()
      );
      const priceMatch =
        detailPriceText.match(/NT\$\s*([\d,]{4,})/i) ||
        bodyText.match(/商品號碼\s*[:：]\s*\d+\s*NT\$\s*([\d,]{4,})/i) ||
        bodyText.match(/售價\s*[:：]\s*NT\$\s*([\d,]{4,})/i);
      const parsedDetailPrice = priceMatch ? Number(priceMatch[1].replace(/,/g, '')) : null;
      const price = parsedDetailPrice && parsedDetailPrice >= 5000 ? parsedDetailPrice : row.price;

      const specsText = Object.entries(rawSpecs)
        .map(([k, v]) => `${k}:${v}`)
        .join(' | ');

      return {
        price,
        color: rawSpecs['顏色'] || rawSpecs['カラー'] || null,
        bag_size: rawSpecs['尺寸'] || rawSpecs['サイズ'] || null,
        leather: rawSpecs['材質'] || rawSpecs['素材'] || null,
        condition: rawSpecs['等級'] || rawSpecs['狀態'] || rawSpecs['商品狀態'] || null,
        accessories: rawSpecs['配件'] || rawSpecs['附屬品'] || null,
        stamp: rawSpecs['製造編號/刻印'] || rawSpecs['刻印'] || null,
        sold: /已售出|售罄|SOLDOUT|目前無庫存/i.test(bodyText),
        specsText: `${row.title} ${specsText}`,
        raw_specs: rawSpecs,
      };
    },
  });
}
