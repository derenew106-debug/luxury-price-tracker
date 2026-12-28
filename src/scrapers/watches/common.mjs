import { getExistingItem, upsertItemAndHistory, markDelistedItems, logCrawlRun } from '../../db.mjs';
import { parseWatchMetadata, isNonWatchItem } from '../../normalizer.mjs';
import { downloadCoverImage } from '../../image-cache.mjs';
import { mapConcurrent } from '../../utils.mjs';

/**
 * 共通手錶店家抓取管線：
 * 1. 先由各店 listFn 掃描所有 PP / AP / Rolex 清單頁
 * 2. 針對「尚未抓過詳細頁」或「價格在清單頁沒有顯示」的商品呼叫 detailFn
 * 3. 下載壓縮商品主圖，寫入 SQLite 與每日價格歷史
 * 4. 若完整掃描成功，執行下架偵測（前日還在架上、今日未出現者標記 delisted）
 */
export async function runWatchStoreCrawl({
  storeKey,
  storeName,
  baseUrl,
  crawlDate,
  ratesMap,
  listFn,
  detailFn,
  detailConcurrency = 3,
  alwaysFetchDetail = false,
  maxNewDetailsPerRun = 200,
}) {
  const startedAt = new Date().toISOString();
  let newItems = 0;
  let priceChanged = 0;
  let delistedItems = 0;

  try {
    const { items: rawList, complete = true } = await listFn();
    // 去重（以 external_id 為準）
    const dedupMap = new Map();
    for (const r of rawList) {
      if (!r.external_id) continue;
      if (!dedupMap.has(String(r.external_id))) {
        dedupMap.set(String(r.external_id), r);
      }
    }
    const list = [...dedupMap.values()];

    let detailBudget = Number(process.env.MAX_NEW_DETAILS || maxNewDetailsPerRun);
    let imageBudget = Number(process.env.MAX_NEW_IMAGES || 2000);
    const tasks = list.map((row) => {
      const existing = getExistingItem(storeKey, row.external_id);
      const needsDetail =
        detailFn &&
        (alwaysFetchDetail ||
          !existing ||
          !existing.detail_fetched ||
          (row.price == null && existing.latest_price == null && !row.price_note));
      const doDetail = needsDetail && detailBudget > 0;
      if (doDetail) detailBudget--;
      const doImage = !existing?.local_image && imageBudget > 0;
      if (doImage) imageBudget--;
      return { row, existing, doDetail, doImage };
    });

    await mapConcurrent(tasks, Math.max(detailConcurrency, 5), async ({ row, existing, doDetail, doImage }) => {
      let detail = {};
      if (doDetail) {
        try {
          detail = (await detailFn(row)) || {};
        } catch (err) {
          console.warn(`[${storeKey}] detail failed for ${row.external_id}: ${err.message}`);
        }
      }

      const mergedTitle = detail.title || row.title || '';
      const specsText = detail.specsText || row.specsText || '';
      const brand = detail.brand || row.brand;
      const meta = parseWatchMetadata(brand, mergedTitle, specsText);

      // 強制只保留 PP / AP / Rolex / A. Lange & Söhne 整隻手錶（排除鑽框/鑽圈改裝件、錶節、錶盒等配件）
      if (!['ROLEX', 'PATEK PHILIPPE', 'AUDEMARS PIGUET', 'A. LANGE & SOHNE'].includes(meta.brand)) {
        return;
      }
      const checkPrice = detail.price !== undefined ? detail.price : row.price;
      if (isNonWatchItem(mergedTitle, specsText, checkPrice)) {
        return;
      }

      const imageUrl = detail.image_url || row.image_url || existing?.image_url || null;
      const imageUrlChanged = Boolean(imageUrl && existing?.image_url && imageUrl !== existing.image_url);
      let localImage = existing?.local_image || null;
      if (imageUrl && ((!localImage && doImage) || imageUrlChanged)) {
        const downloaded = await downloadCoverImage(storeKey, row.external_id, imageUrl, baseUrl, {
          force: imageUrlChanged,
        });
        if (downloaded) localImage = downloaded;
      }

      const finalPrice = detail.price !== undefined ? detail.price : row.price;
      const finalNote = detail.price_note || row.price_note || null;

      const itemPayload = {
        category: 'watch',
        store_key: storeKey,
        store_name: storeName,
        external_id: String(row.external_id),
        serial_no: detail.serial_no || row.serial_no || null,
        brand: meta.brand,
        title: mergedTitle,
        url: row.url,
        image_url: imageUrl,
        local_image: localImage,
        model_ref: detail.model_ref || meta.model_ref,
        model_base: detail.model_base || meta.model_base,
        series: detail.series || meta.series,
        dial: detail.dial || meta.dial,
        watch_year: detail.watch_year || meta.watch_year,
        case_size: detail.case_size || meta.case_size,
        material: detail.material || meta.material,
        condition: detail.condition || meta.condition,
        accessories: detail.accessories || meta.accessories,
        compare_key: meta.compare_key,
        currency: 'TWD',
        latest_price: finalPrice ?? null,
        price_note: finalNote,
        status: detail.sold || row.sold ? 'sold' : 'active',
        detail_fetched: doDetail || !detailFn || existing?.detail_fetched ? 1 : 0,
        raw_specs: detail.raw_specs || row.raw_specs || null,
      };

      const res = upsertItemAndHistory(itemPayload, crawlDate, ratesMap);
      if (res.isNew) newItems++;
      if (res.priceChanged) priceChanged++;
    });

    const seenIds = list.map((r) => String(r.external_id));
    if (complete && seenIds.length > 0) {
      delistedItems = markDelistedItems(storeKey, seenIds, crawlDate);
    }

    logCrawlRun({
      crawl_date: crawlDate,
      started_at: startedAt,
      store_key: storeKey,
      store_name: storeName,
      category: 'watch',
      status: seenIds.length > 0 ? 'ok' : 'partial',
      total_seen: seenIds.length,
      new_items: newItems,
      delisted_items: delistedItems,
      price_changed: priceChanged,
    });

    console.log(
      `[watch:${storeKey}] ${storeName}: 掃描 ${seenIds.length} 隻 | 新增 ${newItems} | 調價 ${priceChanged} | 下架 ${delistedItems}`
    );
    return { ok: true, total: seenIds.length, newItems, priceChanged, delistedItems };
  } catch (err) {
    logCrawlRun({
      crawl_date: crawlDate,
      started_at: startedAt,
      store_key: storeKey,
      store_name: storeName,
      category: 'watch',
      status: 'error',
      error_message: err.message,
    });
    console.error(`[watch:${storeKey}] ${storeName} 失敗:`, err.message);
    return { ok: false, error: err.message };
  }
}
