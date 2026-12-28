import { getExistingItem, upsertItemAndHistory, markDelistedItems, logCrawlRun } from '../../db.mjs';
import { parseBagMetadata, isNonBagItem } from '../../normalizer.mjs';
import { downloadCoverImage } from '../../image-cache.mjs';
import { mapConcurrent } from '../../utils.mjs';

/**
 * 共通精品包店家抓取管線：
 * 1. 由 listFn 掃描該店 Hermès / Chanel 包款列表頁（多頁）
 * 2. 過濾非包款（絲巾/吊飾/衣服/純皮夾）
 * 3. 僅針對「新商品」或「尚未抓過詳細規格頁」的商品抓取詳細頁（控制單次最大詳細頁數量，避免超時或被封鎖）
 * 4. 下載壓縮商品主圖，寫入 SQLite 與每日價格歷史（含外幣自動換算 TWD）
 * 5. 若完整掃描成功，自動標記隔天沒找到的商品為「已下架 (delisted)」
 */
export async function runBagStoreCrawl({
  storeKey,
  storeName,
  baseUrl,
  currency = 'TWD',
  crawlDate,
  ratesMap,
  listFn,
  detailFn,
  detailConcurrency = 3,
  maxNewDetailsPerRun = 120,
}) {
  const startedAt = new Date().toISOString();
  let newItems = 0;
  let priceChanged = 0;
  let delistedItems = 0;

  try {
    const { items: rawList, complete = true } = await listFn();
    const dedupMap = new Map();
    for (const r of rawList) {
      if (!r.external_id) continue;
      if (!dedupMap.has(String(r.external_id))) {
        dedupMap.set(String(r.external_id), r);
      }
    }
    const list = [...dedupMap.values()].filter((r) => !isNonBagItem(r.title, r.categoryHint || ''));

    let detailBudget = Number(process.env.MAX_NEW_DETAILS || maxNewDetailsPerRun);
    let imageBudget = Number(process.env.MAX_NEW_IMAGES || 2000);

    // 優先排序：愛馬仕柏金 (Birkin) 與凱莉 (Kelly) 系列永遠優先抓取詳細頁（確保顏色、皮質、五金、刻印完整）與照片！
    const isPriorityBK = (r) =>
      r.brand === 'HERMES' &&
      /birkin|kelly|柏金|凱莉|バーキン|ケリー/i.test(`${r.title || ''} ${r.categoryHint || ''}`);
    list.sort((a, b) => (isPriorityBK(b) ? 1 : 0) - (isPriorityBK(a) ? 1 : 0));

    const tasks = list.map((row) => {
      const existing = getExistingItem(storeKey, row.external_id);
      const needsDetail = detailFn && (!existing || !existing.detail_fetched);
      const doDetail = needsDetail && detailBudget > 0;
      if (doDetail) detailBudget--;
      const doImage = !existing?.local_image && imageBudget > 0;
      if (doImage) imageBudget--;
      return { row, existing, doDetail, doImage };
    });

    // 詳情頁與圖片共用溫和並發，避免日本站點因高並發回傳 500
    await mapConcurrent(tasks, detailConcurrency, async ({ row, existing, doDetail, doImage }) => {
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
      const meta = parseBagMetadata(brand, mergedTitle, specsText, {
        bag_model: detail.bag_model || row.bag_model,
        bag_size: detail.bag_size || row.bag_size,
        color: detail.color || row.color,
        leather: detail.leather || row.leather,
        hardware: detail.hardware || row.hardware,
        stamp: detail.stamp || row.stamp,
        condition: detail.condition || row.condition,
        accessories: detail.accessories || row.accessories,
      });

      if (!['HERMES', 'CHANEL'].includes(meta.brand)) return;

      const rawImg = detail.image_url || row.image_url || existing?.image_url || null;
      const imageUrl = rawImg && !/loading_trans|spacer|NowPrinting/i.test(rawImg) ? rawImg : null;
      const imageUrlChanged = Boolean(imageUrl && existing?.image_url && imageUrl !== existing.image_url);
      let localImage = existing?.local_image || null;
      if (imageUrl && ((!localImage && doImage) || imageUrlChanged)) {
        const downloaded = await downloadCoverImage(storeKey, row.external_id, imageUrl, baseUrl, {
          force: imageUrlChanged,
        });
        if (downloaded) localImage = downloaded;
      }

      const finalCurrency = detail.currency || row.currency || currency;
      const finalPrice = detail.price !== undefined ? detail.price : row.price;
      const finalNote = detail.price_note || row.price_note || null;

      const itemPayload = {
        category: 'bag',
        store_key: storeKey,
        store_name: storeName,
        external_id: String(row.external_id),
        serial_no: detail.serial_no || row.serial_no || String(row.external_id),
        brand: meta.brand,
        title: mergedTitle,
        url: row.url,
        image_url: imageUrl,
        local_image: localImage,
        bag_model: meta.bag_model,
        bag_size: meta.bag_size,
        color: meta.color,
        color_norm: meta.color_norm,
        leather: meta.leather,
        hardware: meta.hardware,
        stamp: meta.stamp,
        bag_year: meta.bag_year,
        condition: meta.condition,
        accessories: meta.accessories,
        compare_key: meta.compare_key,
        currency: finalCurrency,
        latest_price: finalPrice ?? null,
        price_note: finalNote,
        status: detail.sold || row.sold ? 'sold' : 'active',
        detail_fetched: doDetail || existing?.detail_fetched ? 1 : 0,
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
      category: 'bag',
      status: seenIds.length > 0 ? 'ok' : 'partial',
      total_seen: seenIds.length,
      new_items: newItems,
      delisted_items: delistedItems,
      price_changed: priceChanged,
    });

    console.log(
      `[bag:${storeKey}] ${storeName}: 掃描 ${seenIds.length} 個包 | 新增 ${newItems} | 調價 ${priceChanged} | 下架 ${delistedItems}`
    );
    return { ok: true, total: seenIds.length, newItems, priceChanged, delistedItems };
  } catch (err) {
    logCrawlRun({
      crawl_date: crawlDate,
      started_at: startedAt,
      store_key: storeKey,
      store_name: storeName,
      category: 'bag',
      status: 'error',
      error_message: err.message,
    });
    console.error(`[bag:${storeKey}] ${storeName} 失敗:`, err.message);
    return { ok: false, error: err.message };
  }
}
