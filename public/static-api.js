/**
 * GitHub Pages 靜態模式 API 適配器
 * 僅在 window.__STATIC_MODE__ === true 時啟用，攔截 /api/* 請求並以瀏覽器端靜態 JSON 即時運算回傳，
 * 讓手機與電腦在無後端伺服器的 GitHub Pages 上享有與本機 100% 相同的 7 分頁儀表板體驗。
 */
(function () {
  if (!window.__STATIC_MODE__) return;

  const origFetch = window.fetch.bind(window);
  const cache = new Map();

  async function loadJson(name) {
    if (!cache.has(name)) {
      cache.set(
        name,
        origFetch(`./static-data/${name}`).then((r) => {
          if (!r.ok) throw new Error(`Failed to load static-data/${name}: ${r.status}`);
          return r.json();
        })
      );
    }
    return cache.get(name);
  }

  function jsonResp(data, status = 200) {
    return new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  function calcPremiumPct(marketPrice, msrp) {
    if (marketPrice == null || msrp == null || msrp <= 0) return null;
    return Number((((marketPrice - msrp) / msrp) * 100).toFixed(1));
  }

  function buildMsrpBaseMap(msrpData) {
    const map = new Map();
    for (const g of msrpData.groups) {
      const msrpMin = g.active_min ?? g.all_min ?? null;
      const msrpMax = g.active_max ?? g.all_max ?? null;
      const msrpAvg = g.active_avg ?? g.all_avg ?? null;
      map.set(`${g.brand}|${String(g.model_base || '').toUpperCase()}`, {
        msrp_twd: msrpAvg,
        msrp_min: msrpMin,
        msrp_max: msrpMax,
        price_date: g.price_date,
        is_discontinued: g.min_disc === 1,
        url: g.horo_url,
        series: g.series,
        variant_count: g.variant_count,
        representative_id: g.representative_id,
      });
    }
    return map;
  }

  async function handleMsrp(p) {
    const [msrpData, watches] = await Promise.all([loadJson('msrp.json'), loadJson('watches.json')]);
    const brand = p.get('brand');
    const q = (p.get('q') || '').trim().toLowerCase();
    const disc = p.get('discontinued') || 'all';
    const market = p.get('market') || 'matched';
    const sort = p.get('sort') || 'stores_desc';
    const limit = Math.min(300, Math.max(1, Number(p.get('limit') || 120)));

    // 聚合在架二手市場價格
    const marketMap = new Map();
    for (const w of watches) {
      if (w.status !== 'active' || !w.model_base) continue;
      const key = `${w.brand}|${String(w.model_base).toUpperCase()}`;
      let m = marketMap.get(key);
      if (!m) {
        m = { item_count: 0, stores: new Set(), prices: [], local_image: null };
        marketMap.set(key, m);
      }
      m.item_count++;
      m.stores.add(w.store_key);
      if (w.latest_price_twd != null) m.prices.push(Number(w.latest_price_twd));
      if (!m.local_image && w.local_image) m.local_image = w.local_image;
    }

    const combined = [];
    for (const g of msrpData.groups) {
      if (brand && brand !== 'all' && g.brand !== brand) continue;
      if (disc === 'active' && g.min_disc !== 0) continue;
      if (disc === 'discontinued' && g.min_disc !== 1) continue;
      if (q) {
        const hay = `${g.model_base || ''} ${g.model_refs || ''} ${g.series || ''}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }

      const mk = marketMap.get(`${g.brand}|${String(g.model_base || '').toUpperCase()}`) || null;
      if (market === 'matched' && !mk) continue;

      const msrpAvg = g.active_avg ?? g.all_avg ?? null;
      const msrpMin = g.active_min ?? g.all_min ?? null;
      const msrpMax = g.active_max ?? g.all_max ?? null;
      const marketMin = mk && mk.prices.length ? Math.min(...mk.prices) : null;
      const marketMax = mk && mk.prices.length ? Math.max(...mk.prices) : null;
      const marketAvg = mk && mk.prices.length ? Math.round(mk.prices.reduce((a, b) => a + b, 0) / mk.prices.length) : null;

      combined.push({
        brand: g.brand,
        model_base: g.model_base,
        series: g.series,
        variant_count: g.variant_count,
        msrp_twd: msrpAvg,
        msrp_min: msrpMin,
        msrp_max: msrpMax,
        price_date: g.price_date,
        latest_year: g.latest_year,
        is_discontinued: g.min_disc === 1,
        horo_url: g.horo_url,
        image: mk?.local_image ? './' + mk.local_image.replace(/^\/+/, '') : g.horo_image,
        store_count: mk ? mk.stores.size : 0,
        item_count: mk ? mk.item_count : 0,
        market_min: marketMin,
        market_avg: marketAvg,
        market_max: marketMax,
        spread_avg: marketAvg != null && msrpAvg != null ? Math.round(marketAvg - msrpAvg) : null,
        premium_avg_pct: calcPremiumPct(marketAvg, msrpAvg),
        premium_min_pct: calcPremiumPct(marketMin, msrpAvg),
      });
    }

    const sorters = {
      stores_desc: (a, b) => (b.store_count - a.store_count) || (b.item_count - a.item_count) || ((b.msrp_twd || 0) - (a.msrp_twd || 0)),
      premium_desc: (a, b) => (b.premium_avg_pct ?? -9999) - (a.premium_avg_pct ?? -9999),
      premium_asc: (a, b) => (a.premium_avg_pct ?? 9999) - (b.premium_avg_pct ?? 9999),
      msrp_desc: (a, b) => (b.msrp_twd ?? -1) - (a.msrp_twd ?? -1),
      msrp_asc: (a, b) => (a.msrp_twd ?? 999999999) - (b.msrp_twd ?? 999999999),
    };
    combined.sort(sorters[sort] || sorters.stores_desc);

    return {
      total: combined.length,
      items: combined.slice(0, limit),
      events: msrpData.events || [],
    };
  }

  async function handleFilters(p) {
    const cat = p.get('category') || 'watch';
    const mode = p.get('mode') || 'list';
    const status = p.get('status') || 'all';
    const store = p.get('store') || 'all';
    const brand = p.get('brand') || 'all';
    const series = p.get('series') || 'all';
    const dial = p.get('dial') || 'all';
    const year = p.get('year') || 'all';
    const bagModel = p.get('bag_model') || 'all';
    const bagSize = p.get('bag_size') || 'all';
    const colorNorm = p.get('color_norm') || 'all';
    const leather = p.get('leather') || 'all';
    const hardware = p.get('hardware') || 'all';

    const rows = await loadJson(cat === 'watch' ? 'watches.json' : 'bags.json');

    const matches = (r, omit) => {
      if (mode === 'compare') {
        if (cat === 'watch' && !r.model_base) return false;
        if (cat !== 'watch' && !r.bag_model) return false;
      }
      if (status && status !== 'all') {
        if (status === 'gone') {
          if (r.status !== 'delisted' && r.status !== 'sold') return false;
        } else if (r.status !== status) return false;
      }
      if (!omit.has('store') && store !== 'all' && r.store_key !== store) return false;
      if (!omit.has('brand') && brand !== 'all' && r.brand !== brand) return false;
      if (cat === 'watch') {
        if (!omit.has('series') && series !== 'all' && r.series !== series) return false;
        if (!omit.has('dial') && dial !== 'all' && r.dial !== dial) return false;
        if (!omit.has('year') && year !== 'all' && r.watch_year !== year) return false;
      } else {
        if (!omit.has('bag_model') && bagModel !== 'all' && r.bag_model !== bagModel) return false;
        if (!omit.has('bag_size') && bagSize !== 'all' && r.bag_size !== bagSize) return false;
        if (!omit.has('color_norm') && colorNorm !== 'all' && r.color_norm !== colorNorm) return false;
        if (!omit.has('leather') && leather !== 'all' && r.leather !== leather) return false;
        if (!omit.has('hardware') && hardware !== 'all' && r.hardware !== hardware) return false;
        if (!omit.has('year') && year !== 'all' && r.bag_year !== year) return false;
      }
      return true;
    };

    const facet = (col, omitKeys = [], orderDesc = false) => {
      const omit = new Set(omitKeys);
      const counts = new Map();
      for (const r of rows) {
        if (!matches(r, omit)) continue;
        const v = r[col];
        if (!v) continue;
        counts.set(v, (counts.get(v) || 0) + 1);
      }
      return [...counts.entries()]
        .map(([value, cnt]) => ({ value, cnt }))
        .sort((a, b) =>
          orderDesc
            ? String(b.value).localeCompare(String(a.value), 'zh-Hant')
            : (b.cnt - a.cnt) || String(a.value).localeCompare(String(b.value), 'zh-Hant')
        );
    };

    const storeCounts = new Map();
    const storeNames = new Map();
    const omitStore = new Set(['store']);
    for (const r of rows) {
      if (!matches(r, omitStore)) continue;
      storeCounts.set(r.store_key, (storeCounts.get(r.store_key) || 0) + 1);
      storeNames.set(r.store_key, r.store_name);
    }
    const stores = [...storeCounts.entries()]
      .map(([store_key, cnt]) => ({ store_key, store_name: storeNames.get(store_key), cnt }))
      .sort((a, b) => (b.cnt - a.cnt) || a.store_name.localeCompare(b.store_name, 'zh-Hant'));

    if (cat === 'watch') {
      return {
        stores,
        brands: facet('brand', ['brand', 'series', 'dial', 'year']),
        series: facet('series', ['series', 'dial', 'year']),
        dials: facet('dial', ['dial']),
        years: facet('watch_year', ['year'], true),
        models: facet('model_base', ['model_base']),
      };
    }
    return {
      stores,
      brands: facet('brand', ['brand', 'bag_model', 'bag_size', 'color_norm', 'leather', 'hardware', 'year']),
      bag_models: facet('bag_model', ['bag_model', 'bag_size', 'color_norm', 'leather', 'hardware', 'year']),
      bag_sizes: facet('bag_size', ['bag_size']),
      colors: facet('color_norm', ['color_norm']),
      leathers: facet('leather', ['leather']),
      hardwares: facet('hardware', ['hardware']),
      years: facet('bag_year', ['year'], true),
    };
  }

  async function handleItems(p) {
    const cat = p.get('category') || 'watch';
    const rows = await loadJson(cat === 'watch' ? 'watches.json' : 'bags.json');
    const q = (p.get('q') || '').trim().toLowerCase();
    const status = p.get('status');

    const checkEq = (param, val) => {
      const target = p.get(param);
      return !target || target === 'all' || val === target;
    };

    const filtered = rows.filter((r) => {
      if (!checkEq('store', r.store_key)) return false;
      if (!checkEq('brand', r.brand)) return false;
      if (!checkEq('dial', r.dial)) return false;
      if (!checkEq('year', cat === 'bag' ? r.bag_year : r.watch_year)) return false;
      if (!checkEq('series', r.series)) return false;
      if (!checkEq('model_base', r.model_base)) return false;
      if (!checkEq('bag_model', r.bag_model)) return false;
      if (!checkEq('bag_size', r.bag_size)) return false;
      if (!checkEq('color_norm', r.color_norm)) return false;
      if (!checkEq('leather', r.leather)) return false;
      if (!checkEq('hardware', r.hardware)) return false;

      if (status && status !== 'all') {
        if (status === 'gone') {
          if (r.status !== 'delisted' && r.status !== 'sold') return false;
        } else if (r.status !== status) {
          return false;
        }
      }
      if (q) {
        const hay = `${r.title || ''} ${r.model_ref || ''} ${r.model_base || ''} ${r.serial_no || ''} ${r.dial || ''} ${r.bag_model || ''} ${r.color || ''} ${r.color_norm || ''} ${r.leather || ''} ${r.stamp || ''} ${r.bag_year || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sort = p.get('sort') || 'newest';
    filtered.sort((a, b) => {
      if (sort === 'price_asc') {
        if (a.latest_price_twd == null && b.latest_price_twd == null) return 0;
        if (a.latest_price_twd == null) return 1;
        if (b.latest_price_twd == null) return -1;
        return a.latest_price_twd - b.latest_price_twd;
      }
      if (sort === 'price_desc') {
        if (a.latest_price_twd == null && b.latest_price_twd == null) return 0;
        if (a.latest_price_twd == null) return 1;
        if (b.latest_price_twd == null) return -1;
        return b.latest_price_twd - a.latest_price_twd;
      }
      if (sort === 'delisted') {
        if (!a.delisted_date && !b.delisted_date) return b.id - a.id;
        if (!a.delisted_date) return 1;
        if (!b.delisted_date) return -1;
        return b.delisted_date.localeCompare(a.delisted_date) || (b.id - a.id);
      }
      if (sort === 'updated') {
        return String(b.updated_at || '').localeCompare(String(a.updated_at || ''));
      }
      return String(b.first_seen_date || '').localeCompare(String(a.first_seen_date || '')) || (b.id - a.id);
    });

    const limit = Math.min(200, Math.max(1, Number(p.get('limit') || 60)));
    const page = Math.max(1, Number(p.get('page') || 1));
    const offset = (page - 1) * limit;
    let slice = filtered.slice(offset, offset + limit);

    if (cat === 'watch' && slice.length) {
      const msrpData = await loadJson('msrp.json');
      const msrpMap = buildMsrpBaseMap(msrpData);
      slice = slice.map((r) => {
        const m = r.model_base ? msrpMap.get(`${r.brand}|${String(r.model_base).toUpperCase()}`) : null;
        return {
          ...r,
          msrp_twd: m?.msrp_twd ?? null,
          msrp_min: m?.msrp_min ?? null,
          msrp_max: m?.msrp_max ?? null,
          premium_pct: calcPremiumPct(r.latest_price_twd, m?.msrp_twd),
        };
      });
    }

    return { total: filtered.length, page, limit, items: slice };
  }

  async function handleItemDetail(id) {
    const numId = Number(id);
    const [watches, bags, histMap, eventsData] = await Promise.all([
      loadJson('watches.json'),
      loadJson('bags.json'),
      loadJson('history.json'),
      loadJson('events.json'),
    ]);
    const item = watches.find((x) => x.id === numId) || bags.find((x) => x.id === numId);
    if (!item) return null;

    const rawHist = histMap[String(numId)] || [];
    const history = rawHist.map(([crawl_date, price, price_twd, currency, status]) => ({
      crawl_date,
      price,
      price_twd,
      currency,
      status,
    }));
    const events = (eventsData.events || []).filter((e) => e.item_id === numId).slice(0, 50);

    let msrp = null;
    let msrpHistory = [];
    if (item.category === 'watch' && item.model_base) {
      const msrpData = await loadJson('msrp.json');
      const msrpMap = buildMsrpBaseMap(msrpData);
      msrp = msrpMap.get(`${item.brand}|${String(item.model_base).toUpperCase()}`) || null;
      if (msrp?.representative_id) {
        msrpHistory = (msrpData.historyById || {})[String(msrp.representative_id)] || [];
      }
    }

    return {
      ...item,
      raw_specs: null,
      history,
      events,
      msrp,
      msrp_history: msrpHistory,
      premium_pct: calcPremiumPct(item.latest_price_twd, msrp?.msrp_twd),
    };
  }

  async function handleCompareWatches(p) {
    const [watches, msrpData] = await Promise.all([loadJson('watches.json'), loadJson('msrp.json')]);
    const msrpMap = buildMsrpBaseMap(msrpData);

    const brand = p.get('brand');
    const series = p.get('series');
    const modelBase = (p.get('model_base') || '').trim();
    const dial = p.get('dial');
    const year = p.get('year');
    const status = p.get('status') || 'active';
    const q = (p.get('q') || '').trim().toLowerCase();

    const filtered = watches.filter((w) => {
      if (!w.model_base) return false;
      if (brand && brand !== 'all' && w.brand !== brand) return false;
      if (series && series !== 'all' && w.series !== series) return false;
      if (status === 'active' && w.status !== 'active') return false;
      if (status === 'gone' && w.status === 'active') return false;
      if (dial && dial !== 'all' && w.dial !== dial) return false;
      if (year && year !== 'all' && w.watch_year !== year) return false;
      if (q) {
        const hay = `${w.model_base || ''} ${w.model_ref || ''} ${w.title || ''} ${w.series || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sortBy = p.get('sort') || 'default';

    // 計算全庫各型號之「上架→下架天數」與「去化率」（不受 status 篩選影響）
    const DAY_MS = 86400000;
    const parseDayMs = (s) => {
      if (!s) return null;
      const t = Date.parse(`${String(s).slice(0, 10)}T00:00:00Z`);
      return Number.isFinite(t) ? t : null;
    };
    let baselineDate = null;
    let latestDate = null;
    for (const w of watches) {
      if (w.first_seen_date && (!baselineDate || w.first_seen_date < baselineDate)) baselineDate = w.first_seen_date;
      const d = w.last_seen_date || w.delisted_date;
      if (d && (!latestDate || d > latestDate)) latestDate = d;
    }
    const baselineMs = parseDayMs(baselineDate);
    const latestMs = parseDayMs(latestDate);
    const trackingDays = baselineMs != null && latestMs != null ? Math.max(1, Math.round((latestMs - baselineMs) / DAY_MS) + 1) : null;

    const lifeMap = new Map();
    for (const w of watches) {
      if (!w.model_base) continue;
      const k = `${w.brand}|${w.model_base}`;
      let l = lifeMap.get(k);
      if (!l) {
        l = {
          active_cnt: 0,
          delisted_cnt: 0,
          new_active_cnt: 0,
          new_delisted_cnt: 0,
          delistDaysAll: [],
          delistDaysNew: [],
          activeDays: [],
        };
        lifeMap.set(k, l);
      }
      const isNewAfterBaseline = Boolean(baselineDate && w.first_seen_date && w.first_seen_date > baselineDate);
      const fMs = parseDayMs(w.first_seen_date);
      if (w.status === 'active') {
        l.active_cnt++;
        if (isNewAfterBaseline) l.new_active_cnt++;
        if (fMs != null && latestMs != null && latestMs >= fMs) {
          l.activeDays.push(Math.round((latestMs - fMs) / DAY_MS));
        }
      } else {
        l.delisted_cnt++;
        if (isNewAfterBaseline) l.new_delisted_cnt++;
        const dMs = parseDayMs(w.delisted_date || w.last_seen_date);
        if (fMs != null && dMs != null && dMs >= fMs) {
          const days = Math.round((dMs - fMs) / DAY_MS);
          l.delistDaysAll.push(days);
          if (isNewAfterBaseline) l.delistDaysNew.push(days);
        }
      }
    }
    const avgOf = (arr) => (arr.length ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10 : null);
    const getLife = (brandKey, mb) => {
      const l = lifeMap.get(`${brandKey}|${mb}`);
      if (!l) {
        return {
          active_cnt: 0,
          delisted_cnt: 0,
          new_active_cnt: 0,
          new_delisted_cnt: 0,
          sell_through_pct: 0,
          new_sell_through_pct: null,
          avg_delist_days: null,
          true_new_avg_days: null,
          true_new_delist_cnt: 0,
          avg_active_days: null,
          heat_label: null,
          heat_score: 0,
        };
      }
      const total = l.active_cnt + l.delisted_cnt;
      const newTotal = l.new_active_cnt + l.new_delisted_cnt;
      const sell_through_pct = total > 0 ? Math.round((l.delisted_cnt / total) * 100) : 0;
      const new_sell_through_pct = newTotal > 0 ? Math.round((l.new_delisted_cnt / newTotal) * 100) : null;
      const avg_delist_days = avgOf(l.delistDaysAll);
      const true_new_avg_days = avgOf(l.delistDaysNew);
      const avg_active_days = avgOf(l.activeDays);
      let heat_label = null;
      let heat_score = 0;
      if ((new_sell_through_pct != null && new_sell_through_pct >= 25 && l.new_delisted_cnt >= 2) || (true_new_avg_days != null && true_new_avg_days <= 3 && l.delistDaysNew.length >= 2)) {
        heat_label = '🔥 極熱門';
        heat_score = 3;
      } else if ((sell_through_pct >= 15 && l.delisted_cnt >= 2) || (avg_delist_days != null && avg_delist_days <= 5 && l.delisted_cnt >= 3)) {
        heat_label = '⚡ 熱門';
        heat_score = 2;
      } else if (l.delisted_cnt >= 1) {
        heat_label = '● 穩定';
        heat_score = 1;
      }
      return {
        active_cnt: l.active_cnt,
        delisted_cnt: l.delisted_cnt,
        new_active_cnt: l.new_active_cnt,
        new_delisted_cnt: l.new_delisted_cnt,
        sell_through_pct,
        new_sell_through_pct,
        avg_delist_days,
        true_new_avg_days,
        true_new_delist_cnt: l.delistDaysNew.length,
        avg_active_days,
        heat_label,
        heat_score,
      };
    };

    if (modelBase) {
      const items = filtered
        .filter((w) => w.model_base === modelBase)
        .sort((a, b) => {
          if (a.latest_price_twd == null && b.latest_price_twd == null) return 0;
          if (a.latest_price_twd == null) return 1;
          if (b.latest_price_twd == null) return -1;
          return a.latest_price_twd - b.latest_price_twd;
        });

      const primaryBrand = items[0]?.brand || (brand && brand !== 'all' ? brand : null);
      const msrp = primaryBrand ? msrpMap.get(`${primaryBrand}|${modelBase.toUpperCase()}`) || null : null;
      const byStore = {};
      const enriched = items.map((it) => {
        const row = { ...it, msrp_twd: msrp?.msrp_twd ?? null, premium_pct: calcPremiumPct(it.latest_price_twd, msrp?.msrp_twd) };
        if (!byStore[row.store_key]) byStore[row.store_key] = { store_key: row.store_key, store_name: row.store_name, items: [] };
        byStore[row.store_key].items.push(row);
        return row;
      });
      const priced = enriched.filter((i) => i.latest_price_twd != null && Number(i.latest_price_twd) > 0).map((i) => Number(i.latest_price_twd));
      const avgPrice = priced.length ? Math.round(priced.reduce((a, b) => a + b, 0) / priced.length) : null;
      const minPrice = priced.length ? Math.min(...priced) : null;

      return {
        mode: 'detail',
        model_base: modelBase,
        total: enriched.length,
        storeCount: Object.keys(byStore).length,
        minPrice,
        maxPrice: priced.length ? Math.max(...priced) : null,
        avgPrice,
        msrp,
        premiumAvgPct: calcPremiumPct(avgPrice, msrp?.msrp_twd),
        premiumMinPct: calcPremiumPct(minPrice, msrp?.msrp_twd),
        turnover: primaryBrand ? getLife(primaryBrand, modelBase) : null,
        trackingDays,
        baselineDate,
        stores: Object.values(byStore),
        items: enriched,
      };
    }

    const gMap = new Map();
    for (const w of filtered) {
      const k = `${w.brand}|${w.model_base}`;
      let g = gMap.get(k);
      if (!g) {
        g = {
          brand: w.brand,
          model_base: w.model_base,
          series: w.series || null,
          item_count: 0,
          stores: new Set(),
          storeNames: new Set(),
          dials: new Set(),
          prices: [],
          sample_image: null,
        };
        gMap.set(k, g);
      }
      g.item_count++;
      if (!g.series && w.series) g.series = w.series;
      g.stores.add(w.store_key);
      g.storeNames.add(w.store_name);
      if (w.dial) g.dials.add(w.dial);
      if (w.latest_price_twd != null && Number(w.latest_price_twd) > 0) g.prices.push(Number(w.latest_price_twd));
      if (!g.sample_image && w.local_image) g.sample_image = w.local_image;
    }

    const groups = [...gMap.values()]
      .map((g) => {
        const min_price = g.prices.length ? Math.min(...g.prices) : null;
        const max_price = g.prices.length ? Math.max(...g.prices) : null;
        const avg_price = g.prices.length ? Math.round(g.prices.reduce((a, b) => a + b, 0) / g.prices.length) : null;
        const m = msrpMap.get(`${g.brand}|${String(g.model_base).toUpperCase()}`);
        const life = getLife(g.brand, g.model_base);
        return {
          brand: g.brand,
          model_base: g.model_base,
          series: g.series,
          item_count: g.item_count,
          store_count: g.stores.size,
          store_names: [...g.storeNames].join(','),
          dials: [...g.dials].join(','),
          min_price,
          max_price,
          avg_price,
          sample_image: g.sample_image,
          msrp_twd: m?.msrp_twd ?? null,
          msrp_min: m?.msrp_min ?? null,
          msrp_max: m?.msrp_max ?? null,
          msrp_date: m?.price_date ?? null,
          premium_avg_pct: calcPremiumPct(avg_price, m?.msrp_twd),
          premium_min_pct: calcPremiumPct(min_price, m?.msrp_twd),
          ...life,
        };
      })
      .sort((a, b) => {
        if (sortBy === 'hot') {
          return (b.sell_through_pct - a.sell_through_pct) || (b.delisted_cnt - a.delisted_cnt) || ((a.avg_delist_days ?? 999) - (b.avg_delist_days ?? 999));
        }
        if (sortBy === 'fastest') {
          const ad = a.true_new_avg_days ?? a.avg_delist_days ?? 9999;
          const bd = b.true_new_avg_days ?? b.avg_delist_days ?? 9999;
          return (ad - bd) || (b.delisted_cnt - a.delisted_cnt);
        }
        if (sortBy === 'delisted') {
          return (b.delisted_cnt - a.delisted_cnt) || (b.sell_through_pct - a.sell_through_pct);
        }
        return (b.store_count - a.store_count) || (b.item_count - a.item_count) || a.brand.localeCompare(b.brand) || a.model_base.localeCompare(b.model_base);
      })
      .slice(0, 150);

    return { mode: 'summary', groups, trackingDays, baselineDate };
  }

  async function handleCompareBags(p) {
    const bags = await loadJson('bags.json');
    const brand = p.get('brand');
    const bagModel = (p.get('bag_model') || '').trim();
    const bagSize = (p.get('bag_size') || '').trim();
    const view = (p.get('view') || '').trim();
    const colorNorm = p.get('color_norm');
    const leather = p.get('leather');
    const hardware = p.get('hardware');
    const year = p.get('year');
    const splitColor = p.get('split_color') || 'bk';
    const status = p.get('status') || 'active';
    const q = (p.get('q') || '').trim().toLowerCase();

    const filtered = bags.filter((b) => {
      if (!b.bag_model) return false;
      if (brand && brand !== 'all' && b.brand !== brand) return false;
      if (status === 'active' && b.status !== 'active') return false;
      if (status === 'gone' && b.status === 'active') return false;
      if (leather && leather !== 'all' && b.leather !== leather) return false;
      if (hardware && hardware !== 'all' && b.hardware !== hardware) return false;
      if (year && year !== 'all' && b.bag_year !== year) return false;
      if (q) {
        const hay = `${b.bag_model || ''} ${b.bag_size || ''} ${b.color || ''} ${b.color_norm || ''} ${b.leather || ''} ${b.stamp || ''} ${b.bag_year || ''} ${b.title || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const isDetail = view === 'detail' || (view !== 'summary' && bagModel && bagModel !== 'all');
    if (isDetail && bagModel && bagModel !== 'all') {
      const baseItems = filtered.filter((b) => {
        if (b.bag_model !== bagModel) return false;
        if (bagSize && bagSize !== 'all' && bagSize !== '__ANY__') {
          const targetSize = bagSize === 'STD' ? '' : bagSize;
          if ((b.bag_size || '') !== targetSize) return false;
        }
        return true;
      });

      const colorCounts = new Map();
      for (const b of baseItems) {
        const label = b.color_norm || '未標示顏色';
        colorCounts.set(label, (colorCounts.get(label) || 0) + 1);
      }
      const availableColors = [...colorCounts.entries()]
        .map(([color_label, cnt]) => ({ color_label, cnt }))
        .sort((a, b) => (b.cnt - a.cnt) || a.color_label.localeCompare(b.color_label, 'zh-Hant'));

      const items = baseItems
        .filter((b) => {
          if (!colorNorm || colorNorm === 'all' || colorNorm === '__ANY__') return true;
          if (colorNorm === '未標示顏色') return !b.color_norm;
          return b.color_norm === colorNorm;
        })
        .sort((a, b) => {
          if (a.latest_price_twd == null && b.latest_price_twd == null) return 0;
          if (a.latest_price_twd == null) return 1;
          if (b.latest_price_twd == null) return -1;
          return a.latest_price_twd - b.latest_price_twd;
        });

      const byStore = {};
      for (const it of items) {
        if (!byStore[it.store_key]) byStore[it.store_key] = { store_key: it.store_key, store_name: it.store_name, items: [] };
        byStore[it.store_key].items.push(it);
      }
      const priced = items.filter((i) => i.latest_price_twd != null).map((i) => i.latest_price_twd);
      return {
        mode: 'detail',
        bag_model: bagModel,
        bag_size: bagSize || '全部尺寸',
        color_norm: colorNorm && colorNorm !== 'all' ? colorNorm : null,
        availableColors,
        total: items.length,
        storeCount: Object.keys(byStore).length,
        minPriceTwd: priced.length ? Math.min(...priced) : null,
        maxPriceTwd: priced.length ? Math.max(...priced) : null,
        avgPriceTwd: priced.length ? Math.round(priced.reduce((a, b) => a + b, 0) / priced.length) : null,
        stores: Object.values(byStore),
        items,
      };
    }

    const summaryItems = filtered.filter((b) => {
      if (bagModel && bagModel !== 'all' && b.bag_model !== bagModel) return false;
      if (bagSize && bagSize !== 'all' && bagSize !== '__ANY__') {
        const targetSize = bagSize === 'STD' ? '' : bagSize;
        if ((b.bag_size || '') !== targetSize) return false;
      }
      if (!colorNorm || colorNorm === 'all') return true;
      if (colorNorm === '未標示顏色') return !b.color_norm;
      return b.color_norm === colorNorm;
    });

    const isBK = (b) => b.brand === 'HERMES' && /Birkin|Kelly/i.test(b.bag_model || '');
    const gMap = new Map();
    for (const b of summaryItems) {
      const sizeKey = b.bag_size || 'STD';
      let colorKey = '';
      if (splitColor === 'all' || (splitColor === 'bk' && isBK(b))) {
        colorKey = b.color_norm || '未標示顏色';
      }
      const k = `${b.brand}|${b.bag_model}|${sizeKey}|${colorKey}`;
      let g = gMap.get(k);
      if (!g) {
        g = {
          brand: b.brand,
          bag_model: b.bag_model,
          bag_size: sizeKey,
          group_color: colorKey,
          is_bk: isBK(b) ? 0 : 1,
          item_count: 0,
          stores: new Set(),
          storeNames: new Set(),
          colors: new Set(),
          prices: [],
          sample_image: null,
          sample_image_url: null,
        };
        gMap.set(k, g);
      }
      g.item_count++;
      g.stores.add(b.store_key);
      g.storeNames.add(b.store_name);
      if (b.color_norm) g.colors.add(b.color_norm);
      if (b.latest_price_twd != null) g.prices.push(Number(b.latest_price_twd));
      if (!g.sample_image && b.local_image) g.sample_image = b.local_image;
      if (!g.sample_image_url && b.image_url && !/loading_trans/i.test(b.image_url)) g.sample_image_url = b.image_url;
    }

    const groups = [...gMap.values()]
      .map((g) => ({
        brand: g.brand,
        bag_model: g.bag_model,
        bag_size: g.bag_size,
        group_color: g.group_color,
        item_count: g.item_count,
        store_count: g.stores.size,
        store_names: [...g.storeNames].join(','),
        colors: [...g.colors].join(','),
        min_price_twd: g.prices.length ? Math.min(...g.prices) : null,
        max_price_twd: g.prices.length ? Math.max(...g.prices) : null,
        avg_price_twd: g.prices.length ? Math.round(g.prices.reduce((a, b) => a + b, 0) / g.prices.length) : null,
        sample_image: g.sample_image,
        sample_image_url: g.sample_image_url,
        _is_bk: g.is_bk,
      }))
      .sort(
        (a, b) =>
          (a._is_bk - b._is_bk) ||
          (b.store_count - a.store_count) ||
          (b.item_count - a.item_count) ||
          a.brand.localeCompare(b.brand) ||
          a.bag_model.localeCompare(b.bag_model) ||
          a.bag_size.localeCompare(b.bag_size) ||
          a.group_color.localeCompare(b.group_color, 'zh-Hant')
      )
      .slice(0, 300);

    return { mode: 'summary', split_color: splitColor, groups };
  }

  async function handleEvents(p) {
    const data = await loadJson('events.json');
    const category = p.get('category');
    const type = p.get('type');
    const limit = Math.min(200, Number(p.get('limit') || 80));
    let list = data.events || [];
    if (category && category !== 'all') list = list.filter((e) => e.category === category);
    if (type && type !== 'all') list = list.filter((e) => e.event_type === type);
    return { events: list.slice(0, limit) };
  }

  window.fetch = async function (input, init) {
    const rawUrl = typeof input === 'string' ? input : input?.url || '';
    if (!rawUrl.startsWith('/api/')) {
      return origFetch(input, init);
    }
    const url = new URL(rawUrl, window.location.origin);
    const pathname = decodeURIComponent(url.pathname);
    const p = url.searchParams;

    try {
      if (pathname === '/api/overview') return jsonResp(await loadJson('overview.json'));
      if (pathname === '/api/gold') return jsonResp(await loadJson('gold.json'));
      if (pathname === '/api/msrp') return jsonResp(await handleMsrp(p));
      if (pathname === '/api/filters') return jsonResp(await handleFilters(p));
      if (pathname === '/api/items') return jsonResp(await handleItems(p));
      if (pathname === '/api/compare/watches') return jsonResp(await handleCompareWatches(p));
      if (pathname === '/api/compare/bags') return jsonResp(await handleCompareBags(p));
      if (pathname === '/api/events') return jsonResp(await handleEvents(p));

      const itemMatch = pathname.match(/^\/api\/items\/(\d+)$/);
      if (itemMatch) {
        const detail = await handleItemDetail(itemMatch[1]);
        if (!detail) return jsonResp({ error: 'Not found' }, 404);
        return jsonResp(detail);
      }

      if (pathname === '/api/sync') {
        cache.clear();
        setTimeout(() => window.location.reload(), 600);
        return jsonResp({ ok: true, output: '正在重新載入 GitHub Pages 最新每日價格資料...' });
      }

      return jsonResp({ error: 'Unknown endpoint' }, 404);
    } catch (err) {
      return jsonResp({ error: err.message }, 500);
    }
  };

  // 將匯出按鈕導向每日產出的靜態 Excel 檔案，並標示雲端靜態版
  window.addEventListener('DOMContentLoaded', () => {
    ['btnExport', 'btnExportEmbed'].forEach((id) => {
      const exportBtn = document.getElementById(id);
      if (exportBtn) {
        exportBtn.setAttribute('href', './latest-report.xlsx');
        exportBtn.setAttribute('download', `價格追蹤報表_${window.__BUILD_DATE__ || 'latest'}.xlsx`);
      }
    });
    const syncBtn = document.getElementById('btnSync');
    if (syncBtn) {
      syncBtn.textContent = '重新載入最新報價';
    }
  });
})();
