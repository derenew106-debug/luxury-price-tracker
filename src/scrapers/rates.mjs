import { fetchJson, fetchHtml } from '../utils.mjs';
import { upsertExchangeRate, getLatestRatesMap } from '../db.mjs';

const TARGET_CURRENCIES = ['JPY', 'USD', 'HKD', 'SGD', 'AED', 'EUR'];

/**
 * 抓取每日外幣對新台幣 (TWD) 匯率，用於日本／香港／新加坡等跨國精品店橫向比價
 */
export async function crawlExchangeRates(crawlDate) {
  try {
    const data = await fetchJson('https://open.er-api.com/v6/latest/TWD', {
      timeoutMs: 12000,
      retries: 2,
      delayMs: 0,
    });
    if (data?.result === 'success' && data.rates) {
      upsertExchangeRate(crawlDate, 'TWD', 1, 'open.er-api.com');
      for (const cur of TARGET_CURRENCIES) {
        const perTwd = data.rates[cur];
        if (perTwd && perTwd > 0) {
          const toTwd = Number((1 / perTwd).toFixed(6));
          upsertExchangeRate(crawlDate, cur, toTwd, 'open.er-api.com');
        }
      }
      return getLatestRatesMap();
    }
  } catch {
    // Fallback to Bank of Taiwan CSV
  }

  try {
    const { text } = await fetchHtml('https://rate.bot.com.tw/xrt/flcsv/0/day', {
      timeoutMs: 12000,
      retries: 2,
      delayMs: 0,
    });
    upsertExchangeRate(crawlDate, 'TWD', 1, 'BOT');
    for (const line of text.split(/\r?\n/)) {
      const cols = line.split(',');
      const cur = cols[0]?.trim();
      if (!TARGET_CURRENCIES.includes(cur)) continue;
      // col[12] 為即期賣出，col[2] 為現金買入；取即期或現金中間價
      const spotBuy = parseFloat(cols[3]);
      const spotSell = parseFloat(cols[13]);
      const cashSell = parseFloat(cols[12]);
      const rate = spotBuy > 0 && spotSell > 0 ? (spotBuy + spotSell) / 2 : cashSell;
      if (rate > 0) {
        upsertExchangeRate(crawlDate, cur, Number(rate.toFixed(6)), 'BOT');
      }
    }
  } catch (err) {
    console.warn('[rates] 無法抓取即時匯率，改用最近期或預設匯率:', err.message);
  }

  return getLatestRatesMap();
}
