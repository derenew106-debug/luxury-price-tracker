import { crawlBrandoffTw } from './brandoff-tw.mjs';
import { crawlBrandoffJp } from './brandoff-jp.mjs';
import { crawlXiaoma } from './xiaoma.mjs';
import { crawlFugetsu } from './fugetsu.mjs';
import { crawlKomehyo } from './komehyo.mjs';
import { crawlLecrin } from './lecrin.mjs';

export const BAG_SCRAPERS = {
  brandoff_tw: crawlBrandoffTw,
  brandoff_jp: crawlBrandoffJp,
  xiaoma: crawlXiaoma,
  fugetsu: crawlFugetsu,
  komehyo: crawlKomehyo,
  lecrin: crawlLecrin,
};

export async function crawlAllBags(crawlDate, ratesMap, onlyStores = null) {
  const keys = onlyStores
    ? Object.keys(BAG_SCRAPERS).filter((k) => onlyStores.includes(k))
    : Object.keys(BAG_SCRAPERS);

  const results = {};
  for (let i = 0; i < keys.length; i += 2) {
    const batch = keys.slice(i, i + 2);
    const settled = await Promise.all(batch.map((k) => BAG_SCRAPERS[k](crawlDate, ratesMap)));
    batch.forEach((k, idx) => {
      results[k] = settled[idx];
    });
  }
  return results;
}
