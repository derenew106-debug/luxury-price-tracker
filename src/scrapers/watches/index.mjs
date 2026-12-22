import { crawlEgps } from './egps.mjs';
import { crawlPlaywatch } from './playwatch.mjs';
import { crawlWatchstore } from './watchstore.mjs';
import { crawlRdwatch } from './rdwatch.mjs';
import { crawlWatchlife } from './watchlife.mjs';
import { crawlWatchart } from './watchart.mjs';
import { crawlGoodtimezone } from './goodtimezone.mjs';
import { crawlHourstack } from './hourstack.mjs';

export const WATCH_SCRAPERS = {
  egps: crawlEgps,
  playwatch: crawlPlaywatch,
  watchstore: crawlWatchstore,
  rdwatch: crawlRdwatch,
  watchlife: crawlWatchlife,
  watchart: crawlWatchart,
  goodtimezone: crawlGoodtimezone,
  hourstack: crawlHourstack,
};

export async function crawlAllWatches(crawlDate, ratesMap, onlyStores = null) {
  const keys = onlyStores
    ? Object.keys(WATCH_SCRAPERS).filter((k) => onlyStores.includes(k))
    : Object.keys(WATCH_SCRAPERS);

  const results = {};
  // 兩家並行，既快又穩定
  for (let i = 0; i < keys.length; i += 2) {
    const batch = keys.slice(i, i + 2);
    const settled = await Promise.all(batch.map((k) => WATCH_SCRAPERS[k](crawlDate, ratesMap)));
    batch.forEach((k, idx) => {
      results[k] = settled[idx];
    });
  }
  return results;
}
