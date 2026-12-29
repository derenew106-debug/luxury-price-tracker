const $ = (id) => document.getElementById(id);

const PLACEHOLDER_IMG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="220" viewBox="0 0 300 220"><rect fill="#0b1220" width="300" height="220"/><text x="50%" y="50%" fill="#475569" font-family="sans-serif" font-size="14" text-anchor="middle" dy=".3em">無預覽圖片</text></svg>'
  );

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtTwd(n, note) {
  if (n == null) return note || '電洽';
  return `NT$ ${Number(n).toLocaleString('en-US')}`;
}

function fmtNative(price, currency, note) {
  if (price == null) return note || '電洽';
  const sym = currency === 'JPY' ? '¥' : currency === 'TWD' ? 'NT$' : `${currency} `;
  return `${sym}${Number(price).toLocaleString('en-US')}`;
}

const HERMES_MODERN_STAMP_YEAR = {
  T: 2015, X: 2016, A: 2017, C: 2018, D: 2019, Y: 2020,
  Z: 2021, U: 2022, B: 2023, W: 2024, K: 2025, G: 2026,
};

const HERMES_YEAR_TO_STAMP = (() => {
  const m = {};
  for (const [k, y] of Object.entries(HERMES_MODERN_STAMP_YEAR)) m[String(y)] = `${k}刻`;
  for (let i = 0; i <= 17; i++) m[String(1997 + i)] = `□${String.fromCharCode(65 + i)}刻`;
  for (let i = 0; i <= 25; i++) m[String(1971 + i)] = `○${String.fromCharCode(65 + i)}刻`;
  return m;
})();

function formatBagYearOption(year, selectedBrand = 'all') {
  const y = String(year || '').trim();
  if (!y) return '';
  if (y === '2021+ (晶片款)') {
    return selectedBrand === 'CHANEL' ? '2021年+ (晶片款)' : '2021年+ (Chanel 晶片款)';
  }
  if (/^\d{4}$/.test(y)) {
    if (selectedBrand !== 'CHANEL' && HERMES_YEAR_TO_STAMP[y]) {
      return `${y}年 (${HERMES_YEAR_TO_STAMP[y]})`;
    }
    return `${y}年`;
  }
  return y;
}

function formatHermesStamp(stamp, brand, bagYear = null) {
  const s = stamp ? String(stamp).trim() : '';
  if (!s) return bagYear ? (/^\d{4}$/.test(String(bagYear)) ? `${bagYear}年` : String(bagYear)) : '';
  if (brand === 'CHANEL') {
    if (/晶片|ランダム|隨機|RFID|MICROCHIP/i.test(s) || (/^[A-Z0-9]{8}$/i.test(s) && /[A-Z]/i.test(s) && /\d/.test(s))) {
      return s === '晶片款' ? '晶片款 (2021年+)' : `晶片款 ${s} (2021年+)`;
    }
    if (bagYear && /^\d{4}$/.test(String(bagYear))) {
      return `${s} (約${bagYear}年)`;
    }
    return s;
  }
  if (brand && brand !== 'HERMES') return s;
  const existYear = s.match(/([□○]?\s*[A-Z])\s*刻印?[^\d]*((?:19|20)\d{2})\s*年/i);
  if (existYear) return `${existYear[1].replace(/\s+/g, '').toUpperCase()}刻 (${existYear[2]}年)`;
  const sq = s.match(/[□口]\s*([A-R])/i);
  if (sq) {
    const ch = sq[1].toUpperCase();
    return `□${ch}刻 (${1997 + (ch.charCodeAt(0) - 65)}年)`;
  }
  const ci = s.match(/○\s*([A-Z])/i);
  if (ci) {
    const ch = ci[1].toUpperCase();
    return `○${ch}刻 (${1971 + (ch.charCodeAt(0) - 65)}年)`;
  }
  const plain = s.match(/^([A-Z])\s*刻印?$/i);
  if (plain) {
    const ch = plain[1].toUpperCase();
    if (HERMES_MODERN_STAMP_YEAR[ch]) return `${ch}刻 (${HERMES_MODERN_STAMP_YEAR[ch]}年)`;
    const code = ch.charCodeAt(0);
    if (code >= 65 && code <= 82) return `□${ch}刻 (${1997 + (code - 65)}年)`;
  }
  const craft = s.match(/^([TXACDYZUBWKG])[A-Z]{1,2}\d{3,4}[A-Z]{2}$/i);
  if (craft) {
    const ch = craft[1].toUpperCase();
    if (HERMES_MODERN_STAMP_YEAR[ch]) return `${ch}刻 (${HERMES_MODERN_STAMP_YEAR[ch]}年)`;
  }
  return bagYear && /^\d{4}$/.test(String(bagYear)) ? `${s} (${bagYear}年)` : s;
}

function imgSrc(item) {
  if (item.local_image) return './' + item.local_image.replace(/^\/+/, '');
  if (item.image_url && !/loading_trans|spacer|NowPrinting/i.test(item.image_url)) return item.image_url;
  return PLACEHOLDER_IMG;
}

function statusTag(status, delistedDate) {
  if (status === 'active') return '<span class="tag tag-active">在架中</span>';
  if (status === 'sold') return `<span class="tag tag-sold">已售出 ${esc(delistedDate || '')}</span>`;
  return `<span class="tag tag-delisted">已下架 ${esc(delistedDate || '')}</span>`;
}

function premiumTag(pct, spread = null) {
  if (pct == null) return '<span class="tag tag-muted">無公價對照</span>';
  const sign = pct > 0 ? '+' : '';
  const diffStr = spread != null ? ` (${spread > 0 ? '+' : ''}${Number(spread).toLocaleString()})` : '';
  if (pct >= 20) return `<span class="tag tag-delisted">超定價 ${sign}${pct}%${diffStr}</span>`;
  if (pct > 0) return `<span class="tag tag-gold">超定價 ${sign}${pct}%${diffStr}</span>`;
  if (pct === 0) return `<span class="tag tag-muted">平公價 0%</span>`;
  return `<span class="tag tag-active">低於公價 ${pct}%${diffStr}</span>`;
}

function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.style.display = 'block';
  setTimeout(() => (el.style.display = 'none'), 3500);
}

async function api(url, opts) {
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// ==================== 分頁切換 ====================
let loadedTabs = new Set();
$('mainTabs').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-tab]');
  if (!btn) return;
  const tab = btn.dataset.tab;
  document.querySelectorAll('#mainTabs button').forEach((b) => b.classList.toggle('active', b === btn));
  document.querySelectorAll('main .section').forEach((s) => s.classList.toggle('active', s.id === `sec-${tab}`));
  loadTab(tab);
});

async function loadTab(tab) {
  if (tab === 'overview') return loadOverview();
  if (tab === 'gold') return loadGold();
  if (tab === 'msrp') return loadMsrp();
  if (tab === 'compare-watch') {
    await syncCompareWatchFilters();
    return loadCompareWatches(selectedWatchModel);
  }
  if (tab === 'compare-bag') {
    await syncCompareBagFilters();
    return loadCompareBags(selectedBagKey?.bagModel, selectedBagKey?.bagSize, selectedBagKey ? selectedBagKey.bagColor : null);
  }
  if (tab === 'watches') {
    await syncWatchListFilters();
    return loadWatches(1);
  }
  if (tab === 'bags') {
    await syncBagListFilters();
    return loadBags(1);
  }
}

// ==================== 1. 總覽與異動 ====================
async function loadOverview() {
  const data = await api('/api/overview');
  const getCnt = (cat, st) => data.counts.find((c) => c.category === cat && c.status === st)?.cnt || 0;
  const wActive = getCnt('watch', 'active');
  const wGone = getCnt('watch', 'delisted') + getCnt('watch', 'sold');
  const bActive = getCnt('bag', 'active');
  const bGone = getCnt('bag', 'delisted') + getCnt('bag', 'sold');
  const evtCnt = (t) => data.todayEvents.find((e) => e.event_type === t)?.cnt || 0;

  $('overviewKpis').innerHTML = `
    <div class="kpi"><div class="label">名錶在架數量 (PP/AP/Rolex/朗格)</div><div class="value">${wActive.toLocaleString()}</div><div class="sub">累計下架/售出：${wGone.toLocaleString()} 隻</div></div>
    <div class="kpi"><div class="label">新錶公價基準 (Horoguides)</div><div class="value" style="color:var(--blue)">${(data.msrpStats?.total || 0).toLocaleString()}</div><div class="sub">有標價 ${(data.msrpStats?.priced || 0).toLocaleString()} 款 ｜ 現行 ${(data.msrpStats?.current_cnt || 0).toLocaleString()} 款</div></div>
    <div class="kpi"><div class="label">精品包在架數量 (Hermès/Chanel)</div><div class="value">${bActive.toLocaleString()}</div><div class="sub">累計下架/售出：${bGone.toLocaleString()} 個</div></div>
    <div class="kpi"><div class="label">最近一日異動 (${esc(data.latestEventDate)})</div><div class="value" style="color:var(--gold)">+${evtCnt('new')} / -${evtCnt('delisted')}</div><div class="sub">降價 ${evtCnt('price_drop')} ｜ 漲價 ${evtCnt('price_up')}</div></div>
  `;

  $('ratesBadge').textContent = `匯率參考：1 JPY = ${data.rates.JPY?.toFixed(4)} TWD ｜ 1 USD = ${data.rates.USD?.toFixed(2)} TWD`;

  const runMap = new Map(data.recentRuns.map((r) => [r.store_key, r]));
  const catLabel = { gold: '黃金', msrp: '公價基準', watch: '名錶', bag: '精品包' };

  const allStores = new Map();
  for (const r of data.recentRuns) {
    allStores.set(r.store_key, { category: r.category, store_key: r.store_key, store_name: r.store_name, active_cnt: 0, delisted_cnt: 0, total_cnt: r.total_seen || 0 });
  }
  for (const s of data.storeStats) {
    allStores.set(s.store_key, s);
  }

  $('storeStatsBody').innerHTML = [...allStores.values()]
    .map((s) => {
      const run = runMap.get(s.store_key);
      const stBadge = !run
        ? '<span class="tag tag-muted">尚未執行</span>'
        : run.status === 'ok'
          ? '<span class="tag tag-active">成功</span>'
          : run.status === 'blocked'
            ? `<span class="tag tag-delisted">無法查詢 (遭阻擋)</span>`
            : `<span class="tag tag-delisted">${esc(run.status)}</span>`;
      const errNote =
        run && run.status !== 'ok' && run.error_message
          ? `<div style="font-size:11px; color:var(--red,#dc2626); margin-top:4px; max-width:300px; white-space:normal; line-height:1.4;">${esc(run.error_message)}</div>`
          : '';
      const finishTime = run?.finished_at ? new Date(run.finished_at).toLocaleString('zh-TW') : '-';
      return `<tr>
        <td>${catLabel[s.category] || s.category}</td>
        <td><strong>${esc(s.store_name)}</strong></td>
        <td>${s.category === 'gold' || s.category === 'msrp' ? '-' : s.active_cnt}</td>
        <td>${s.category === 'gold' || s.category === 'msrp' ? '-' : s.delisted_cnt}</td>
        <td>${s.total_cnt}</td>
        <td>${stBadge}${errNote}</td>
        <td style="color:var(--muted)">${esc(finishTime)}</td>
      </tr>`;
    })
    .join('');

  await Promise.all([loadOverviewTurnover(), loadEvents()]);
}

let ovColSortKey = null; // 'active' | 'delisted' | 'rate' | 'days' | null
let ovColSortDir = 'desc'; // 'asc' | 'desc'

function updateOvSortButtons() {
  document.querySelectorAll('.ov-sort-btn').forEach((btn) => {
    const key = btn.dataset.ovSort;
    const icon = btn.querySelector('.ov-sort-icon');
    const isActive = key === ovColSortKey;
    btn.classList.toggle('is-active', isActive);
    if (icon) {
      icon.textContent = isActive ? (ovColSortDir === 'asc' ? '↑' : '↓') : '⇅';
    }
  });
}

async function loadOverviewTurnover() {
  const tbody = $('ovTurnoverBody');
  if (!tbody) return;
  const brand = $('ovTurnoverBrand')?.value || 'all';
  const sort = $('ovTurnoverSort')?.value || 'total';
  const qs = new URLSearchParams({ brand, status: 'all', sort: 'default' });
  const data = await api(`/api/compare/watches?${qs}`);

  const badge = $('ovTurnoverWindowBadge');
  if (badge && data.baselineDate) {
    badge.textContent = `${data.baselineDate} 起（共 ${data.trackingDays} 天）`;
  }
  const noteEl = $('ovTurnoverNote');
  if (noteEl && data.baselineDate) {
    noteEl.innerHTML = `公式：<strong>去化率 ＝ 已下架 ÷（在架 ＋ 已下架）</strong>，預設依<strong>「在架＋下架總數」由多到少</strong>排序（僅列已下架 ≥ 2 隻之型號）；可直接點擊下方欄位標題快速切換升降冪。`;
  }

  const allGroups = data.groups || [];
  const allDelisted = allGroups.filter((g) => g.delisted_cnt > 0);
  const multiDelisted = allDelisted.filter((g) => g.delisted_cnt >= 2);
  let rows = (multiDelisted.length >= 5 ? multiDelisted : allDelisted).slice();

  const dirMul = ovColSortDir === 'asc' ? 1 : -1;
  rows.sort((a, b) => {
    if (ovColSortKey === 'active') {
      return dirMul * (a.active_cnt - b.active_cnt) || (b.delisted_cnt - a.delisted_cnt);
    }
    if (ovColSortKey === 'delisted') {
      return dirMul * (a.delisted_cnt - b.delisted_cnt) || (b.sell_through_pct - a.sell_through_pct);
    }
    if (ovColSortKey === 'rate') {
      return dirMul * (a.sell_through_pct - b.sell_through_pct) || ((b.active_cnt + b.delisted_cnt) - (a.active_cnt + a.delisted_cnt));
    }
    if (ovColSortKey === 'days') {
      const ad = a.true_new_avg_days ?? a.avg_delist_days;
      const bd = b.true_new_avg_days ?? b.avg_delist_days;
      if (ad == null && bd == null) return 0;
      if (ad == null) return 1;
      if (bd == null) return -1;
      return dirMul * (ad - bd) || (b.delisted_cnt - a.delisted_cnt);
    }
    if (sort === 'total') {
      const ta = a.active_cnt + a.delisted_cnt;
      const tb = b.active_cnt + b.delisted_cnt;
      return (tb - ta) || (b.sell_through_pct - a.sell_through_pct) || (b.delisted_cnt - a.delisted_cnt);
    }
    if (sort === 'fastest') {
      const ad = a.true_new_avg_days ?? a.avg_delist_days ?? 9999;
      const bd = b.true_new_avg_days ?? b.avg_delist_days ?? 9999;
      return (ad - bd) || (b.delisted_cnt - a.delisted_cnt);
    }
    if (sort === 'delisted') {
      return (b.delisted_cnt - a.delisted_cnt) || (b.sell_through_pct - a.sell_through_pct);
    }
    return (b.sell_through_pct - a.sell_through_pct) || ((b.active_cnt + b.delisted_cnt) - (a.active_cnt + a.delisted_cnt));
  });
  rows = rows.slice(0, 15);
  updateOvSortButtons();

  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="8" class="empty">目前沒有符合條件的已下架手錶紀錄</td></tr>';
    return;
  }

  tbody.innerHTML = rows
    .map((g) => {
      const heatCls = g.heat_score >= 3 ? 'tag-up' : g.heat_score >= 2 ? 'tag-gold' : 'tag-muted';
      const heatHtml = g.heat_label ? `<span class="tag ${heatCls}">${esc(g.heat_label)}</span>` : '-';
      const daysHtml =
        g.true_new_avg_days != null
          ? `<strong>${g.true_new_avg_days} 天</strong><div class="event-item-meta">新上架 n=${g.true_new_delist_cnt}</div>`
          : (g.avg_delist_days != null
            ? `<strong>約 ${g.avg_delist_days} 天</strong><div class="event-item-meta">含首日庫存</div>`
            : '-');
      const thumb = g.sample_image ? './' + esc(g.sample_image.replace(/^\/+/, '')) : PLACEHOLDER_IMG;
      const priceHtml = g.min_price ? `<span style="color:var(--price-main);font-weight:700">${fmtTwd(g.min_price)}</span>` : '<span style="color:var(--muted)">電洽</span>';
      return `<tr style="cursor:pointer" onclick="jumpToWatchCompare('${esc(g.model_base)}')">
        <td>${heatHtml}</td>
        <td><strong>${esc(g.brand)}</strong></td>
        <td>
          <div class="event-item-cell">
            <img class="event-thumb" src="${thumb}" loading="lazy" alt="" onerror="this.src='${PLACEHOLDER_IMG}'" />
            <div>
              <strong>${esc(g.model_base)}</strong>
              <div class="event-item-meta">${esc(g.series || '')}</div>
            </div>
          </div>
        </td>
        <td><strong>${g.active_cnt}</strong></td>
        <td><strong>${g.delisted_cnt}</strong></td>
        <td><strong style="color:var(--green)">${g.sell_through_pct}%</strong><div class="event-item-meta">${g.delisted_cnt}/${g.active_cnt + g.delisted_cnt}</div></td>
        <td>${daysHtml}</td>
        <td>${priceHtml}</td>
      </tr>`;
    })
    .join('');
}
document.querySelectorAll('.ov-sort-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const key = btn.dataset.ovSort;
    if (ovColSortKey === key) {
      ovColSortDir = ovColSortDir === 'asc' ? 'desc' : 'asc';
    } else {
      ovColSortKey = key;
      ovColSortDir = key === 'days' ? 'asc' : 'desc';
    }
    loadOverviewTurnover();
  });
});
if ($('ovTurnoverBrand')) $('ovTurnoverBrand').addEventListener('change', loadOverviewTurnover);
if ($('ovTurnoverSort')) {
  $('ovTurnoverSort').addEventListener('change', () => {
    ovColSortKey = null;
    loadOverviewTurnover();
  });
}

async function loadEvents() {
  const category = $('eventCategoryFilter').value;
  const type = $('eventTypeFilter').value;
  const qs = new URLSearchParams({ category, type, limit: '80' });
  const data = await api(`/api/events?${qs}`);
  const evtLabel = {
    new: '<span class="tag tag-blue">新上架</span>',
    price_drop: '<span class="tag tag-active">降價</span>',
    price_up: '<span class="tag tag-gold">漲價</span>',
    delisted: '<span class="tag tag-delisted">已下架</span>',
    relisted: '<span class="tag tag-active">重新上架</span>',
  };
  if (!data.events.length) {
    $('eventsBody').innerHTML = '<tr><td colspan="7" class="empty">目前沒有異動紀錄</td></tr>';
    return;
  }
  $('eventsBody').innerHTML = data.events
    .map((e) => {
      const subParts =
        e.category === 'watch'
          ? [e.model_base, e.dial].filter(Boolean)
          : [e.bag_model, e.bag_size, e.color_norm].filter(Boolean);
      const subHtml = subParts.length ? `<div class="event-item-meta">${esc(subParts.join(' · '))}</div>` : '';
      return `<tr style="cursor:pointer" onclick="openItemModal(${e.item_id})">
        <td>${esc(e.event_date)}</td>
        <td>${evtLabel[e.event_type] || esc(e.event_type)}</td>
        <td>${esc(e.store_name)}</td>
        <td>${esc(e.brand)}</td>
        <td style="color:var(--muted)">${esc(e.serial_no || '-')}</td>
        <td>
          <div class="event-item-cell">
            <img class="event-thumb" src="${esc(imgSrc(e))}" loading="lazy" alt="" onerror="this.src='${PLACEHOLDER_IMG}'" />
            <div>
              <div>${esc(e.title)}</div>
              ${subHtml}
            </div>
          </div>
        </td>
        <td>${e.old_value ? `${esc(e.old_value)} → ` : ''}<strong>${esc(e.new_value || '')}</strong> <span style="color:var(--muted)">${esc(e.note || '')}</span></td>
      </tr>`;
    })
    .join('');
}
$('eventCategoryFilter').addEventListener('change', loadEvents);
$('eventTypeFilter').addEventListener('change', loadEvents);

// ==================== 2. 黃金對比 ====================
let goldChartInst = null;
async function loadGold() {
  const data = await api('/api/gold');
  $('goldDateBadge').textContent = data.latestDate ? `最新紀錄日期：${data.latestDate}` : '尚無資料';

  const fmtDiff = (a, b, higherIsBetter) => {
    if (a == null || b == null) return '-';
    const d = Number((a - b).toFixed(2));
    if (d === 0) return '<span class="tag tag-muted">相同 (0)</span>';
    const good = higherIsBetter ? d > 0 : d < 0;
    const sign = d > 0 ? '+' : '';
    const who = d > 0 ? '展寬較高' : '詮美較高';
    return `<span class="tag ${good ? 'tag-active' : 'tag-gold'}">${sign}${d} (${who})</span>`;
  };

  $('goldCompareBody').innerHTML = data.comparison
    .map(
      (r) => `<tr>
        <td><strong>${esc(r.metal_label)}</strong></td>
        <td>${esc(r.unit)}</td>
        <td>${r.gck99?.sell_price != null ? r.gck99.sell_price.toLocaleString() : '-'}</td>
        <td style="color:var(--price-main);font-weight:700">${r.gck99?.buy_price != null ? r.gck99.buy_price.toLocaleString() : '-'}</td>
        <td>${r.allbeauty?.sell_price != null ? r.allbeauty.sell_price.toLocaleString() : '-'}</td>
        <td style="color:var(--price-main);font-weight:700">${r.allbeauty?.buy_price != null ? r.allbeauty.buy_price.toLocaleString() : '-'}</td>
        <td>${fmtDiff(r.gck99?.sell_price, r.allbeauty?.sell_price, false)}</td>
        <td>${fmtDiff(r.gck99?.buy_price, r.allbeauty?.buy_price, true)}</td>
      </tr>`
    )
    .join('');

  // 繪製黃金條塊 & 飾金回收價歷史走勢圖
  if (typeof Chart !== 'undefined' && data.history.length) {
    const dates = [...new Set(data.history.map((h) => h.crawl_date))];
    const getSeries = (storeKey, metalType, field) =>
      dates.map((d) => data.history.find((h) => h.crawl_date === d && h.store_key === storeKey && h.metal_type === metalType)?.[field] ?? null);

    if (goldChartInst) goldChartInst.destroy();
    goldChartInst = new Chart($('goldChart'), {
      type: 'line',
      data: {
        labels: dates,
        datasets: [
          { label: '展寬・條塊回收', data: getSeries('gck99', 'gold_bar', 'buy_price'), borderColor: '#eab308', tension: 0.25 },
          { label: '詮美・條塊回收', data: getSeries('allbeauty', 'gold_bar', 'buy_price'), borderColor: '#38bdf8', tension: 0.25 },
          { label: '展寬・飾金回收', data: getSeries('gck99', 'gold_jewelry', 'buy_price'), borderColor: '#f97316', borderDash: [5, 5], tension: 0.25 },
          { label: '詮美・飾金回收', data: getSeries('allbeauty', 'gold_jewelry', 'buy_price'), borderColor: '#a78bfa', borderDash: [5, 5], tension: 0.25 },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: '#cbd5e1' } } },
        scales: {
          x: { ticks: { color: '#94a3b8' }, grid: { color: 'rgba(51,65,85,0.4)' } },
          y: { ticks: { color: '#94a3b8' }, grid: { color: 'rgba(51,65,85,0.4)' } },
        },
      },
    });
  }
}

// ==================== 篩選下拉初始化 ====================
const BRAND_LABELS = {
  ROLEX: 'ROLEX 勞力士',
  'PATEK PHILIPPE': 'PATEK PHILIPPE 百達翡麗',
  'AUDEMARS PIGUET': 'AUDEMARS PIGUET 愛彼',
  'A. LANGE & SOHNE': 'A. LANGE & SÖHNE 朗格',
  HERMES: 'HERMES 愛馬仕',
  CHANEL: 'CHANEL 香奈兒',
};

const WATCH_SERIES_LABELS = {
  Submariner: 'Submariner 水鬼',
  Daytona: 'Daytona 迪通拿',
  Datejust: 'Datejust 日志型',
  'GMT-Master II': 'GMT-Master II 格林威治',
  'Lange 1': 'Lange 1 朗格一號',
  'Grand Lange 1': 'Grand Lange 1',
  Zeitwerk: 'Zeitwerk 貓頭鷹',
  Datograph: 'Datograph',
  Odysseus: 'Odysseus 奧德修斯',
  Saxonia: 'Saxonia 薩克森',
  '1815': '1815',
  'Richard Lange': 'Richard Lange 理查朗格',
  'Yacht-Master': 'Yacht-Master 遊艇名仕',
  'Yacht-Master II': 'Yacht-Master II 遊艇二號',
  'Day-Date': 'Day-Date 星期日曆',
  'Oyster Perpetual': 'Oyster Perpetual 蠔式恒動',
  'Sky-Dweller': 'Sky-Dweller 天行者',
  'Sea-Dweller': 'Sea-Dweller 海使',
  'Land-Dweller': 'Land-Dweller 陸使',
  Explorer: 'Explorer 探險家',
  'Explorer II': 'Explorer II 探險家二號',
  'Air-King': 'Air-King 空中霸王',
  Milgauss: 'Milgauss 閃電針',
  Deepsea: 'Deepsea 深潛鬼王',
  '1908 / Cellini': '1908 / Cellini 切利尼',
  'Royal Oak': 'Royal Oak 皇家橡樹',
  'Royal Oak Offshore': 'Royal Oak Offshore 離岸型',
  'Royal Oak Concept': 'Royal Oak Concept 概念型',
  'Code 11.59': 'Code 11.59',
  Millenary: 'Millenary 千禧',
  Nautilus: 'Nautilus 金鷹',
  Aquanaut: 'Aquanaut 海底探險家/手雷',
  Calatrava: 'Calatrava 卡拉卓華',
  Complications: 'Complications 複雜功能',
  'Grand Complications': 'Grand Complications 超級複雜',
  Cubitus: 'Cubitus',
};

function fillSelect(el, items, defaultLabel, opts = {}) {
  const prev = el.value || 'all';
  const { isStore = false, labelFn = null } = opts;
  const normalized = (items || []).map((x) => {
    if (isStore) {
      return { value: x.store_key, label: x.cnt != null ? `${x.store_name} (${x.cnt})` : x.store_name };
    }
    if (typeof x === 'object' && x !== null) {
      const base = labelFn ? labelFn(x.value) : x.value;
      return { value: x.value, label: x.cnt != null ? `${base} (${x.cnt})` : base };
    }
    const base = labelFn ? labelFn(x) : x;
    return { value: x, label: base };
  });

  el.innerHTML =
    `<option value="all">${defaultLabel}</option>` +
    normalized.map((x) => `<option value="${esc(x.value)}">${esc(x.label)}</option>`).join('');

  const stillValid = normalized.some((x) => String(x.value) === String(prev));
  el.value = stillValid ? prev : 'all';
  return el.value !== prev;
}

async function syncCompareWatchFilters() {
  const fetchF = () =>
    api(
      `/api/filters?${new URLSearchParams({
        category: 'watch',
        mode: 'compare',
        brand: $('cwBrand').value,
        series: $('cwSeries').value,
        dial: $('cwDial').value,
        year: $('cwYear').value,
        status: $('cwStatus').value,
      })}`
    );
  const f = await fetchF();
  const r0 = fillSelect($('cwSeries'), f.series, '全部款式', { labelFn: (v) => WATCH_SERIES_LABELS[v] || v });
  const r1 = fillSelect($('cwDial'), f.dials, '全部面盤');
  const r2 = fillSelect($('cwYear'), f.years, '全部年份', { labelFn: (v) => `${v}年` });
  if (r0 || r1 || r2) {
    const f2 = await fetchF();
    fillSelect($('cwSeries'), f2.series, '全部款式', { labelFn: (v) => WATCH_SERIES_LABELS[v] || v });
    fillSelect($('cwDial'), f2.dials, '全部面盤');
    fillSelect($('cwYear'), f2.years, '全部年份', { labelFn: (v) => `${v}年` });
  }
}

async function syncWatchListFilters() {
  const fetchF = () =>
    api(
      `/api/filters?${new URLSearchParams({
        category: 'watch',
        store: $('wStore').value,
        brand: $('wBrand').value,
        series: $('wSeries').value,
        dial: $('wDial').value,
        year: $('wYear').value,
        status: $('wStatus').value,
      })}`
    );
  const f = await fetchF();
  const r1 = fillSelect($('wStore'), f.stores, '全部錶店', { isStore: true });
  const r2 = fillSelect($('wBrand'), f.brands, '全部品牌', { labelFn: (v) => BRAND_LABELS[v] || v });
  const r3 = fillSelect($('wSeries'), f.series, '全部款式', { labelFn: (v) => WATCH_SERIES_LABELS[v] || v });
  const r4 = fillSelect($('wDial'), f.dials, '全部面盤');
  const r5 = fillSelect($('wYear'), f.years, '全部年份', { labelFn: (v) => `${v}年` });
  if (r1 || r2 || r3 || r4 || r5) {
    const f2 = await fetchF();
    fillSelect($('wStore'), f2.stores, '全部錶店', { isStore: true });
    fillSelect($('wBrand'), f2.brands, '全部品牌', { labelFn: (v) => BRAND_LABELS[v] || v });
    fillSelect($('wSeries'), f2.series, '全部款式', { labelFn: (v) => WATCH_SERIES_LABELS[v] || v });
    fillSelect($('wDial'), f2.dials, '全部面盤');
    fillSelect($('wYear'), f2.years, '全部年份', { labelFn: (v) => `${v}年` });
  }
}

async function syncCompareBagFilters() {
  const fetchF = () =>
    api(
      `/api/filters?${new URLSearchParams({
        category: 'bag',
        mode: 'compare',
        brand: $('cbBrand').value,
        bag_model: $('cbModel').value,
        bag_size: $('cbSize').value,
        color_norm: $('cbColor').value,
        leather: $('cbLeather').value,
        hardware: $('cbHardware').value,
        year: $('cbYear').value,
        status: $('cbStatus').value,
      })}`
    );
  const yearLabelFn = (v) => formatBagYearOption(v, $('cbBrand').value);
  const f = await fetchF();
  const r0 = fillSelect($('cbModel'), f.bag_models || [], '全部款式');
  const r0b = fillSelect($('cbSize'), f.bag_sizes || [], '全部尺寸');
  const r1 = fillSelect($('cbColor'), f.colors || [], '全部顏色');
  const r2 = fillSelect($('cbLeather'), f.leathers || [], '全部皮革');
  const r3 = fillSelect($('cbHardware'), f.hardwares || [], '全部五金');
  const r4 = fillSelect($('cbYear'), f.years || [], '全部年份', { labelFn: yearLabelFn });
  if (r0 || r0b || r1 || r2 || r3 || r4) {
    const f2 = await fetchF();
    fillSelect($('cbModel'), f2.bag_models || [], '全部款式');
    fillSelect($('cbSize'), f2.bag_sizes || [], '全部尺寸');
    fillSelect($('cbColor'), f2.colors || [], '全部顏色');
    fillSelect($('cbLeather'), f2.leathers || [], '全部皮革');
    fillSelect($('cbHardware'), f2.hardwares || [], '全部五金');
    fillSelect($('cbYear'), f2.years || [], '全部年份', { labelFn: yearLabelFn });
  }
}

async function syncBagListFilters() {
  const fetchF = () =>
    api(
      `/api/filters?${new URLSearchParams({
        category: 'bag',
        store: $('bStore').value,
        brand: $('bBrand').value,
        bag_model: $('bModel').value,
        bag_size: $('bSize').value,
        color_norm: $('bColor').value,
        leather: $('bLeather').value,
        hardware: $('bHardware').value,
        year: $('bYear').value,
        status: $('bStatus').value,
      })}`
    );
  const yearLabelFn = (v) => formatBagYearOption(v, $('bBrand').value);
  const f = await fetchF();
  const r1 = fillSelect($('bStore'), f.stores, '全部精品店', { isStore: true });
  const r2 = fillSelect($('bBrand'), f.brands, '全部品牌', { labelFn: (v) => BRAND_LABELS[v] || v });
  const r3 = fillSelect($('bModel'), f.bag_models, '全部款式');
  const r4 = fillSelect($('bSize'), f.bag_sizes, '全部尺寸');
  const r5 = fillSelect($('bColor'), f.colors, '全部顏色');
  const r6 = fillSelect($('bLeather'), f.leathers || [], '全部皮革');
  const r7 = fillSelect($('bHardware'), f.hardwares || [], '全部五金');
  const r8 = fillSelect($('bYear'), f.years || [], '全部年份', { labelFn: yearLabelFn });
  if (r1 || r2 || r3 || r4 || r5 || r6 || r7 || r8) {
    const f2 = await fetchF();
    const yearLabelFn2 = (v) => formatBagYearOption(v, $('bBrand').value);
    fillSelect($('bStore'), f2.stores, '全部精品店', { isStore: true });
    fillSelect($('bBrand'), f2.brands, '全部品牌', { labelFn: (v) => BRAND_LABELS[v] || v });
    fillSelect($('bModel'), f2.bag_models, '全部款式');
    fillSelect($('bSize'), f2.bag_sizes, '全部尺寸');
    fillSelect($('bColor'), f2.colors, '全部顏色');
    fillSelect($('bLeather'), f2.leathers || [], '全部皮革');
    fillSelect($('bHardware'), f2.hardwares || [], '全部五金');
    fillSelect($('bYear'), f2.years || [], '全部年份', { labelFn: yearLabelFn2 });
  }
}

// ==================== 2.5 新錶公價基準 (Horoguides) ====================
async function loadMsrp() {
  const qs = new URLSearchParams({
    brand: $('msrpBrand').value,
    market: $('msrpMarket').value,
    discontinued: $('msrpDisc').value,
    sort: $('msrpSort').value,
    q: $('msrpSearch').value.trim(),
    limit: 150,
  });
  const data = await api(`/api/msrp?${qs}`);
  $('msrpSummaryBadge').textContent = `符合條件共 ${data.total.toLocaleString()} 個基礎型號（顯示前 ${data.items.length} 筆）`;

  if (!data.items.length) {
    $('msrpTableBody').innerHTML = '<tr><td colspan="9" class="empty">找不到符合條件的公價基準紀錄</td></tr>';
  } else {
    $('msrpTableBody').innerHTML = data.items
      .map((r) => {
        const msrpRange =
          r.msrp_min != null
            ? r.msrp_min === r.msrp_max
              ? fmtTwd(r.msrp_min)
              : `${fmtTwd(r.msrp_min)} ～ ${fmtTwd(r.msrp_max)}`
            : '電洽 / 無公價';
        const prodBadge = r.is_discontinued
          ? '<span class="tag tag-muted">已停產</span>'
          : '<span class="tag tag-blue">現行款</span>';
        const actionBtn =
          r.item_count > 0
            ? `<button class="btn btn-sm btn-gold" onclick="jumpToWatchCompare('${esc(r.model_base)}')">比對 ${r.store_count} 店</button>`
            : `<a class="btn btn-sm" href="${esc(r.horo_url || '#')}" target="_blank" rel="noopener">Horoguides ↗</a>`;

        return `<tr>
          <td>
            <div style="display:flex; align-items:center; gap:10px;">
              <img src="${esc(r.image || PLACEHOLDER_IMG)}" loading="lazy" onerror="this.src='${PLACEHOLDER_IMG}'" style="width:42px;height:42px;object-fit:cover;border-radius:6px;background:#0b1220;" />
              <div>
                <div style="font-size:11px;color:var(--gold);font-weight:700;">${esc(r.brand)}</div>
                <div style="font-size:14px;font-weight:800;">${esc(r.model_base)}</div>
              </div>
            </div>
          </td>
          <td><div>${esc(r.series || '-')}</div><div style="margin-top:2px;">${prodBadge} <span style="font-size:11px;color:var(--muted);">${r.variant_count} 款子型號</span></div></td>
          <td><strong style="color:#38bdf8;">${msrpRange}</strong></td>
          <td style="color:var(--muted);">${esc(r.price_date || '-')}</td>
          <td>${r.item_count > 0 ? `<span class="tag tag-active">${r.store_count} 家店 / ${r.item_count} 隻</span>` : '<span class="tag tag-muted">無現貨</span>'}</td>
          <td style="font-weight:700;color:var(--price-main);">${r.market_min != null ? fmtTwd(r.market_min) : '-'}</td>
          <td>${r.market_avg != null ? fmtTwd(r.market_avg) : '-'}</td>
          <td>${premiumTag(r.premium_avg_pct, r.spread_avg)}</td>
          <td>${actionBtn}</td>
        </tr>`;
      })
      .join('');
  }

  if (data.events && data.events.length) {
    $('msrpEventsPanel').style.display = 'block';
    $('msrpEventsBody').innerHTML = data.events
      .map(
        (e) => `<tr>
          <td>${esc(e.event_date)}</td>
          <td>${esc(e.brand)}</td>
          <td><strong>${esc(e.model_ref)}</strong></td>
          <td>${esc(e.old_value || '-')}</td>
          <td><strong>${esc(e.new_value || '-')}</strong></td>
          <td>${esc(e.note || '')}</td>
        </tr>`
      )
      .join('');
  } else {
    $('msrpEventsPanel').style.display = 'none';
  }
}

window.jumpToWatchCompare = async function (modelBase) {
  document.querySelectorAll('#mainTabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === 'compare-watch'));
  document.querySelectorAll('main .section').forEach((s) => s.classList.toggle('active', s.id === 'sec-compare-watch'));
  $('cwBrand').value = 'all';
  $('cwSeries').value = 'all';
  $('cwDial').value = 'all';
  $('cwYear').value = 'all';
  await syncCompareWatchFilters();
  await loadCompareWatches(modelBase);
};

$('msrpBtn').addEventListener('click', loadMsrp);
$('msrpBrand').addEventListener('change', loadMsrp);
$('msrpMarket').addEventListener('change', loadMsrp);
$('msrpDisc').addEventListener('change', loadMsrp);
$('msrpSort').addEventListener('change', loadMsrp);
$('msrpSearch').addEventListener('keydown', (e) => { if (e.key === 'Enter') loadMsrp(); });

// ==================== 3. 手錶跨店橫向對比 ====================
let selectedWatchModel = null;

async function loadCompareWatches(modelBase = null) {
  selectedWatchModel = modelBase;
  $('cwBackBtn').style.display = modelBase ? 'inline-flex' : 'none';

  const qs = new URLSearchParams({
    brand: $('cwBrand').value,
    series: $('cwSeries').value,
    dial: $('cwDial').value,
    year: $('cwYear').value,
    status: $('cwStatus').value,
    sort: $('cwSort') ? $('cwSort').value : 'default',
    q: $('cwSearch').value.trim(),
  });
  if (modelBase) qs.set('model_base', modelBase);

  const data = await api(`/api/compare/watches?${qs}`);
  const box = $('cwContent');

  const heatBadgeHtml = (g) => {
    if (!g || !g.heat_label) return '';
    const cls = g.heat_score >= 3 ? 'tag-up' : g.heat_score >= 2 ? 'tag-gold' : 'tag-muted';
    return `<span class="tag ${cls}" style="font-size:11px;">${esc(g.heat_label)}</span>`;
  };
  const turnoverLineHtml = (g) => {
    if (!g) return '';
    if (!g.delisted_cnt) {
      return `<div style="font-size:11px; color:var(--muted); margin-top:3px;">去化：尚無下架紀錄${g.avg_active_days != null ? `（在架均 ${g.avg_active_days} 天）` : ''}</div>`;
    }
    const dayPart =
      g.true_new_avg_days != null
        ? `新上架均 <strong>${g.true_new_avg_days} 天</strong> (n=${g.true_new_delist_cnt})`
        : `含首日庫存均 <strong>${g.avg_delist_days} 天</strong>`;
    return `<div style="font-size:11px; color:var(--text); margin-top:4px; display:flex; flex-wrap:wrap; align-items:center; gap:5px;">
      ${heatBadgeHtml(g)}
      <span>去化 <strong>${g.sell_through_pct}%</strong>｜下架 ${g.delisted_cnt} 隻｜${dayPart}</span>
    </div>`;
  };

  if (data.mode === 'summary') {
    if (!data.groups.length) {
      box.innerHTML = '<div class="empty">找不到符合條件的手錶型號</div>';
      return;
    }
    const windowNote = data.baselineDate
      ? `｜追蹤區間：${esc(data.baselineDate)} 起（共 ${data.trackingDays} 天），去化率不受天數限制，下架天數隨每日累積更準確`
      : '';
    box.innerHTML = `
      <div style="font-size:13px; color:var(--muted); margin-bottom:12px;">
        共找到 ${data.groups.length} 個型號（點擊任一型號展開各店並排對比${windowNote}）
      </div>
      <div class="compare-summary-grid">
        ${data.groups
          .map(
            (g) => `<div class="compare-group-card" onclick="loadCompareWatches('${esc(g.model_base)}')">
              <img src="${g.sample_image ? './' + esc(g.sample_image.replace(/^\/+/, '')) : PLACEHOLDER_IMG}" onerror="this.src='${PLACEHOLDER_IMG}'" />
              <div style="flex:1; min-width:0;">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
                  <span style="font-size:11px; color:var(--gold); font-weight:700;">${esc(g.brand)}</span>
                  <span class="tag ${g.store_count > 1 ? 'tag-active' : 'tag-muted'}">${g.store_count} 家店 / ${g.item_count} 隻</span>
                </div>
                <div style="font-size:16px; font-weight:800; margin:2px 0;">${esc(g.model_base)} <span style="font-size:12px;color:var(--muted);font-weight:500;">${esc(g.series || '')}</span></div>
                <div style="font-size:13px; color:var(--price-main); font-weight:700;">
                  ${g.min_price ? `${fmtTwd(g.min_price)}${g.max_price && g.max_price !== g.min_price ? ' ～ ' + fmtTwd(g.max_price) : ''}` : '多數電洽'}
                </div>
                ${g.msrp_twd ? `<div style="font-size:11px; margin-top:3px; display:flex; flex-wrap:wrap; align-items:center; gap:5px;"><span style="color:var(--blue);">公價 ${fmtTwd(g.msrp_twd)}</span> ${premiumTag(g.premium_min_pct)}</div>` : ''}
                ${turnoverLineHtml(g)}
                <div style="font-size:11px; color:var(--muted); margin-top:3px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
                  店家：${esc(g.store_names || '-')}
                </div>
                ${g.dials ? `<div style="font-size:11px; color:var(--blue); margin-top:2px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">面盤：${esc(g.dials)}</div>` : ''}
              </div>
            </div>`
          )
          .join('')}
      </div>`;
  } else {
    const spread = data.minPrice && data.maxPrice ? data.maxPrice - data.minPrice : null;
    const msrp = data.msrp;
    const msrpText = msrp?.msrp_twd
      ? msrp.msrp_min !== msrp.msrp_max
        ? `${fmtTwd(msrp.msrp_min)} ～ ${fmtTwd(msrp.msrp_max)}`
        : fmtTwd(msrp.msrp_twd)
      : '無公價資料';
    const msrpVariantsHtml =
      msrp?.variants?.length
        ? `<div style="margin-bottom:14px; padding:10px 14px; background:var(--surface); border:1px solid rgba(56,189,248,0.35); border-radius:10px; font-size:12px;">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:6px;">
              <strong style="color:var(--blue);">🏷️ Horoguides 原廠公價基準參考（${esc(msrp.price_date || '最新')}｜共 ${msrp.variant_count} 款官方子型號）</strong>
              ${msrp.url ? `<a href="${esc(msrp.url)}" target="_blank" rel="noopener">前往 Horoguides 查看原廠規格 ↗</a>` : ''}
            </div>
            <div style="display:flex; flex-wrap:wrap; gap:6px;">
              ${msrp.variants
                .map(
                  (v) => `<a href="${esc(v.url || '#')}" target="_blank" rel="noopener" class="tag ${v.is_discontinued ? 'tag-muted' : 'tag-blue'}" style="text-decoration:none;">
                    ${esc(v.model_ref)}：${v.msrp_twd ? fmtTwd(v.msrp_twd) : '電洽'}${v.is_discontinued ? ' (停產)' : ''}
                  </a>`
                )
                .join('')}
            </div>
          </div>`
        : '';

    const to = data.turnover;
    const turnoverKpiHtml = to
      ? `<div class="kpi">
          <div class="label">上架 → 下架去化速度 ${to.heat_label ? `<span style="margin-left:4px;">${esc(to.heat_label)}</span>` : ''}</div>
          <div class="value" style="font-size:21px; color:var(--gold);">
            ${to.delisted_cnt ? (to.true_new_avg_days != null ? `${to.true_new_avg_days} 天` : `${to.avg_delist_days} 天*`) : '暫無下架'}
          </div>
          <div class="sub">
            去化率 <strong>${to.sell_through_pct}%</strong>（已下架 ${to.delisted_cnt} / 在架 ${to.active_cnt}）
            ${to.true_new_delist_cnt ? `｜新上架實測 n=${to.true_new_delist_cnt}` : (to.delisted_cnt ? '｜*含首日庫存' : '')}
            ${to.avg_active_days != null ? `｜在架均 ${to.avg_active_days} 天` : ''}
          </div>
        </div>`
      : '';

    box.innerHTML = `
      <div class="kpi-grid">
        <div class="kpi"><div class="label">對比型號</div><div class="value">${esc(data.model_base)}</div><div class="sub">共 ${data.storeCount} 家店、${data.total} 隻實錶</div></div>
        <div class="kpi"><div class="label">Horoguides 原廠公價基準</div><div class="value" style="color:var(--blue);font-size:21px;">${msrpText}</div><div class="sub">${msrp ? `基準月 ${esc(msrp.price_date || '-')}${msrp.is_discontinued ? '（已停產）' : '（現行款）'}` : '未收錄或古董停產款'}</div></div>
        <div class="kpi"><div class="label">二手市場最低 / 均價</div><div class="value" style="color:var(--green);font-size:21px;">${fmtTwd(data.minPrice)}</div><div class="sub">均價 ${fmtTwd(data.avgPrice)} ｜ 最高 ${fmtTwd(data.maxPrice)}</div></div>
        <div class="kpi"><div class="label">二手均價 vs 原廠公價</div><div class="value" style="font-size:20px;margin-top:4px;">${premiumTag(data.premiumAvgPct)}</div><div class="sub">最低價對公價：${data.premiumMinPct != null ? (data.premiumMinPct > 0 ? '+' : '') + data.premiumMinPct + '%' : '-'} ｜ 店間價差 ${spread != null ? fmtTwd(spread) : '-'}</div></div>
        ${turnoverKpiHtml}
      </div>
      ${msrpVariantsHtml}
      <div class="compare-matrix">
        ${data.stores
          .map(
            (st) => `<div class="store-column">
              <div class="store-column-head">
                <strong>${esc(st.store_name)}</strong>
                <span class="tag tag-gold">${st.items.length} 隻</span>
              </div>
              <div class="store-column-body">
                ${st.items
                  .map(
                    (it) => `<div class="mini-item" onclick="openItemModal(${it.id})">
                      <img src="${esc(imgSrc(it))}" onerror="this.src='${PLACEHOLDER_IMG}'" />
                      <div class="mini-item-info">
                        <div style="display:flex; justify-content:space-between; gap:4px; align-items:center;">
                          <span style="color:var(--price-main); font-size:14px; font-weight:800;">${fmtTwd(it.latest_price_twd, it.price_note)}</span>
                          ${statusTag(it.status, it.delisted_date)}
                        </div>
                        <div style="margin:3px 0; font-weight:600; color:var(--text); display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                          <span>${esc(it.model_ref || it.model_base)}</span>
                          ${it.premium_pct != null ? premiumTag(it.premium_pct) : ''}
                        </div>
                        <div style="display:flex; flex-wrap:wrap; gap:4px; margin:4px 0;">
                          ${it.dial ? `<span class="tag tag-blue">${esc(it.dial)}</span>` : ''}
                          ${it.watch_year ? `<span class="tag tag-gold">${esc(it.watch_year)}年</span>` : ''}
                          ${it.condition ? `<span class="tag tag-muted">${esc(it.condition)}</span>` : ''}
                        </div>
                        <div style="color:var(--muted); font-size:11px;">配件：${esc(it.accessories || '見詳情')} ｜ 貨號：${esc(it.serial_no || it.external_id)}</div>
                      </div>
                    </div>`
                  )
                  .join('')}
              </div>
            </div>`
          )
          .join('')}
      </div>`;
  }
}
window.loadCompareWatches = loadCompareWatches;
$('cwBtn').addEventListener('click', () => loadCompareWatches(selectedWatchModel));
$('cwBackBtn').addEventListener('click', () => loadCompareWatches(null));
$('cwSearch').addEventListener('keydown', (e) => { if (e.key === 'Enter') loadCompareWatches(null); });
if ($('cwSort')) $('cwSort').addEventListener('change', () => loadCompareWatches(null));
for (const id of ['cwBrand', 'cwSeries', 'cwDial', 'cwYear', 'cwStatus']) {
  $(id).addEventListener('change', async () => {
    await syncCompareWatchFilters();
    loadCompareWatches(id === 'cwBrand' || id === 'cwSeries' ? null : selectedWatchModel);
  });
}

// ==================== 4. 精品包跨店橫向對比 ====================
let selectedBagKey = null;

async function loadCompareBags(bagModel = null, bagSize = null, bagColor = null) {
  selectedBagKey = bagModel ? { bagModel, bagSize, bagColor } : null;
  $('cbBackBtn').style.display = bagModel ? 'inline-flex' : 'none';

  const splitMode = 'bk';
  const effectiveColor = bagModel
    ? (bagColor !== null ? bagColor : $('cbColor').value)
    : $('cbColor').value;

  const qs = new URLSearchParams({
    brand: $('cbBrand').value,
    split_color: splitMode,
    color_norm: effectiveColor || 'all',
    leather: $('cbLeather').value || 'all',
    hardware: $('cbHardware').value || 'all',
    year: $('cbYear').value || 'all',
    status: $('cbStatus').value,
    q: $('cbSearch').value.trim(),
  });
  if (bagModel) {
    qs.set('view', 'detail');
    qs.set('bag_model', bagModel);
    if (bagSize) qs.set('bag_size', bagSize);
  } else {
    qs.set('view', 'summary');
    if ($('cbModel').value && $('cbModel').value !== 'all') qs.set('bag_model', $('cbModel').value);
    if ($('cbSize').value && $('cbSize').value !== 'all') qs.set('bag_size', $('cbSize').value);
  }

  const box = $('cbContent');
  try {
    const data = await api(`/api/compare/bags?${qs}`);

    if (data.mode === 'summary') {
      if (!data.groups.length) {
        box.innerHTML = '<div class="empty">找不到符合條件的精品包款式</div>';
        return;
      }
      const modeDesc =
        splitMode === 'bk'
          ? '愛馬仕柏金 (Birkin) 與凱莉 (Kelly) 系列已依「尺寸 × 顏色」單獨拆出，點擊任一卡片展開 5 站並排比價'
          : splitMode === 'all'
            ? '全部包款皆已依「款式 × 尺寸 × 顏色」單獨拆出，點擊任一卡片展開 5 站並排比價'
            : '全部包款依「款式 × 尺寸」合併，點擊任一卡片展開 5 站並排比價';

      box.innerHTML = `
        <div style="font-size:13px; color:var(--muted); margin-bottom:12px;">
          共找到 ${data.groups.length} 組（${modeDesc}）
        </div>
        <div class="compare-summary-grid">
          ${data.groups
            .map((g) => {
              const thumb = g.sample_image
                ? './' + g.sample_image.replace(/^\/+/, '')
                : g.sample_image_url || PLACEHOLDER_IMG;
              const isBK = g.brand === 'HERMES' && /Birkin|Kelly/i.test(g.bag_model);
              const colorBadge = g.group_color
                ? `<span class="tag tag-gold" style="margin-left:4px;">${esc(g.group_color)}</span>`
                : '';
              return `<div class="compare-group-card js-bag-group"
                  data-model="${esc(g.bag_model)}"
                  data-size="${esc(g.bag_size)}"
                  data-color="${esc(g.group_color || '')}"
                  style="${isBK ? 'border-color: rgba(234,179,8,0.45);' : ''}">
                <img src="${esc(thumb)}" loading="lazy" onerror="this.src='${PLACEHOLDER_IMG}'" />
                <div style="flex:1; min-width:0;">
                  <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
                    <span style="font-size:11px; color:var(--gold); font-weight:700;">${esc(g.brand)}${isBK ? ' ★' : ''}</span>
                    <span class="tag ${g.store_count > 1 ? 'tag-active' : 'tag-muted'}">${g.store_count} 站 / ${g.item_count} 個</span>
                  </div>
                  <div style="font-size:15px; font-weight:800; margin:3px 0; display:flex; flex-wrap:wrap; align-items:center; gap:4px;">
                    <span>${esc(g.bag_model)}</span>
                    <span class="tag tag-blue">${esc(g.bag_size)}</span>
                    ${colorBadge}
                  </div>
                  <div style="font-size:13px; color:var(--price-main); font-weight:700;">
                    ${g.min_price_twd ? `${fmtTwd(g.min_price_twd)}${g.max_price_twd && g.max_price_twd !== g.min_price_twd ? ' ～ ' + fmtTwd(g.max_price_twd) : ''}` : '無報價'}
                  </div>
                  <div style="font-size:11px; color:var(--muted); margin-top:3px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
                    店家：${esc(g.store_names || '-')}
                  </div>
                  ${!g.group_color && g.colors ? `<div style="font-size:11px; color:#cbd5e1; margin-top:2px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">色系：${esc(g.colors)}</div>` : ''}
                </div>
              </div>`;
            })
            .join('')}
        </div>`;
    } else {
      const spread = data.minPriceTwd && data.maxPriceTwd ? data.maxPriceTwd - data.minPriceTwd : null;
      const activeColor = data.color_norm || 'all';
      const colorTabsHtml =
        data.availableColors && data.availableColors.length > 0
          ? `<div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center; margin-bottom:14px; padding:10px 12px; background:var(--surface); border:1px solid var(--border); border-radius:10px;">
              <span style="font-size:12px; color:var(--muted); margin-right:4px;">快速切換此尺寸顏色：</span>
              <button class="btn btn-sm js-bag-color-tab ${activeColor === 'all' ? 'btn-gold' : ''}" data-color="all">全部顏色 (${data.availableColors.reduce((a, c) => a + c.cnt, 0)})</button>
              ${data.availableColors
                .map(
                  (c) => `<button class="btn btn-sm js-bag-color-tab ${activeColor === c.color_label ? 'btn-gold' : ''}" data-color="${esc(c.color_label)}">${esc(c.color_label)} (${c.cnt})</button>`
                )
                .join('')}
            </div>`
          : '';

      box.innerHTML = `
        ${colorTabsHtml}
        <div class="kpi-grid">
          <div class="kpi"><div class="label">對比包款・尺寸・顏色</div><div class="value" style="font-size:20px;">${esc(data.bag_model)} (${esc(data.bag_size)})${data.color_norm ? `<br><span style="color:var(--gold);font-size:16px;">${esc(data.color_norm)}</span>` : ''}</div><div class="sub">共 ${data.storeCount} 站、${data.total} 個實包</div></div>
          <div class="kpi"><div class="label">換算台幣最低價</div><div class="value" style="color:var(--green)">${fmtTwd(data.minPriceTwd)}</div><div class="sub">跨台日站點含匯率換算</div></div>
          <div class="kpi"><div class="label">換算台幣均價</div><div class="value" style="color:var(--gold)">${fmtTwd(data.avgPriceTwd)}</div><div class="sub">最高：${fmtTwd(data.maxPriceTwd)}</div></div>
          <div class="kpi"><div class="label">跨站價差</div><div class="value">${spread != null ? fmtTwd(spread) : '-'}</div><div class="sub">請留意皮革、五金、刻印與品相</div></div>
        </div>
        ${
          !data.stores.length
            ? '<div class="empty">此條件下目前沒有商品</div>'
            : `<div class="compare-matrix">
          ${data.stores
            .map(
              (st) => `<div class="store-column">
                <div class="store-column-head">
                  <strong>${esc(st.store_name)}</strong>
                  <span class="tag tag-gold">${st.items.length} 個</span>
                </div>
                <div class="store-column-body">
                  ${st.items
                    .map(
                      (it) => `<div class="mini-item" onclick="openItemModal(${it.id})">
                        <img src="${esc(imgSrc(it))}" loading="lazy" onerror="this.src='${PLACEHOLDER_IMG}'" />
                        <div class="mini-item-info">
                          <div style="display:flex; justify-content:space-between; gap:4px; align-items:center;">
                            <span style="color:var(--price-main); font-size:14px; font-weight:800;">${fmtTwd(it.latest_price_twd, it.price_note)}</span>
                            ${statusTag(it.status, it.delisted_date)}
                          </div>
                          ${it.currency !== 'TWD' && it.latest_price ? `<div style="font-size:11px; color:var(--muted);">原價：${fmtNative(it.latest_price, it.currency)} ${esc(it.price_note || '')}</div>` : ''}
                          <div style="display:flex; flex-wrap:wrap; gap:4px; margin:4px 0;">
                            ${it.color_norm ? `<span class="tag tag-blue">${esc(it.color_norm)}</span>` : ''}
                            ${it.leather ? `<span class="tag tag-muted">${esc(it.leather)}</span>` : ''}
                            ${it.hardware ? `<span class="tag tag-gold">${esc(it.hardware)}</span>` : ''}
                            ${(it.stamp || it.bag_year) ? `<span class="tag tag-muted">${esc(formatHermesStamp(it.stamp, it.brand, it.bag_year))}</span>` : ''}
                            ${it.condition ? `<span class="tag tag-muted">${esc(it.condition)}</span>` : ''}
                          </div>
                          <div style="color:var(--muted); font-size:11px;">原色：${esc(it.color || '-')} ｜ 貨號：${esc(it.serial_no || it.external_id)}</div>
                        </div>
                      </div>`
                    )
                    .join('')}
                </div>
              </div>`
            )
            .join('')}
        </div>`
        }`;
    }
  } catch (err) {
    console.error('loadCompareBags error:', err);
    toast('載入精品包橫向對比失敗：' + err.message);
    box.innerHTML = `<div class="empty">載入失敗：${esc(err.message)}</div>`;
  }
}

// 事件委派：點擊精品包對比卡片或顏色快切按鈕
$('cbContent').addEventListener('click', (e) => {
  const card = e.target.closest('.js-bag-group');
  if (card) {
    loadCompareBags(card.dataset.model, card.dataset.size, card.dataset.color || 'all');
    return;
  }
  const colorBtn = e.target.closest('.js-bag-color-tab');
  if (colorBtn && selectedBagKey) {
    loadCompareBags(selectedBagKey.bagModel, selectedBagKey.bagSize, colorBtn.dataset.color);
  }
});

window.loadCompareBags = loadCompareBags;
$('cbBtn').addEventListener('click', () =>
  loadCompareBags(selectedBagKey?.bagModel, selectedBagKey?.bagSize, selectedBagKey ? selectedBagKey.bagColor : null)
);
$('cbBackBtn').addEventListener('click', () => loadCompareBags(null, null, null));
$('cbSearch').addEventListener('keydown', (e) => { if (e.key === 'Enter') loadCompareBags(null, null, null); });
for (const id of ['cbBrand', 'cbModel', 'cbSize', 'cbColor', 'cbLeather', 'cbHardware', 'cbYear', 'cbStatus']) {
  $(id).addEventListener('change', async () => {
    await syncCompareBagFilters();
    const resetDetail = id === 'cbBrand' || id === 'cbModel' || id === 'cbSize';
    loadCompareBags(
      resetDetail ? null : selectedBagKey?.bagModel,
      resetDetail ? null : selectedBagKey?.bagSize,
      resetDetail ? null : (selectedBagKey ? selectedBagKey.bagColor : null)
    );
  });
}

// ==================== 5. 手錶完整清單 ====================
async function loadWatches(page = 1) {
  const qs = new URLSearchParams({
    category: 'watch',
    store: $('wStore').value,
    brand: $('wBrand').value,
    series: $('wSeries').value,
    dial: $('wDial').value,
    year: $('wYear').value,
    status: $('wStatus').value,
    sort: $('wSort').value,
    q: $('wQuery').value.trim(),
    page,
    limit: 48,
  });
  const data = await api(`/api/items?${qs}`);
  $('wCount').textContent = `共 ${data.total.toLocaleString()} 隻手錶（第 ${data.page} / ${Math.max(1, Math.ceil(data.total / data.limit))} 頁）`;

  if (!data.items.length) {
    $('wGrid').innerHTML = '<div class="empty">找不到符合條件的手錶</div>';
    $('wPager').innerHTML = '';
    return;
  }

  $('wGrid').innerHTML = data.items
    .map(
      (it) => `<div class="card" onclick="openItemModal(${it.id})">
        <div class="card-img-wrap">
          <img src="${esc(imgSrc(it))}" loading="lazy" onerror="this.src='${PLACEHOLDER_IMG}'" />
          <span class="store-pill">${esc(it.store_name)}</span>
          <span class="status-pill">${statusTag(it.status, it.delisted_date)}</span>
        </div>
        <div class="card-body">
          <div class="card-brand">${esc(it.brand)} ${it.model_base ? '・' + esc(it.model_base) : ''}</div>
          <div class="card-title">${esc(it.title)}</div>
          <div class="card-specs">
            ${it.dial ? `<span class="tag tag-blue">${esc(it.dial)}</span>` : ''}
            ${it.watch_year ? `<span class="tag tag-gold">${esc(it.watch_year)}年</span>` : ''}
            ${it.condition ? `<span class="tag tag-muted">${esc(it.condition)}</span>` : ''}
            ${it.accessories ? `<span class="tag tag-muted">${esc(it.accessories.slice(0, 14))}</span>` : ''}
          </div>
          <div class="card-price">
            <div>
              <div class="price-main">${fmtTwd(it.latest_price_twd, it.price_note)}</div>
              ${it.msrp_twd ? `<div class="price-sub" style="margin-top:2px;">公價 ${fmtTwd(it.msrp_twd)} ${it.premium_pct != null ? `(${it.premium_pct > 0 ? '+' : ''}${it.premium_pct}%)` : ''}</div>` : ''}
            </div>
            <span class="price-sub">貨號 ${esc(it.serial_no || it.external_id)}</span>
          </div>
        </div>
      </div>`
    )
    .join('');

  renderPager($('wPager'), data.page, Math.ceil(data.total / data.limit), loadWatches);
}
$('wSearchBtn').addEventListener('click', () => loadWatches(1));
$('wQuery').addEventListener('keydown', (e) => { if (e.key === 'Enter') loadWatches(1); });
for (const id of ['wStore', 'wBrand', 'wSeries', 'wDial', 'wYear', 'wStatus']) {
  $(id).addEventListener('change', async () => {
    await syncWatchListFilters();
    loadWatches(1);
  });
}
$('wSort').addEventListener('change', () => loadWatches(1));

// ==================== 6. 精品包完整清單 ====================
async function loadBags(page = 1) {
  const qs = new URLSearchParams({
    category: 'bag',
    store: $('bStore').value,
    brand: $('bBrand').value,
    bag_model: $('bModel').value,
    bag_size: $('bSize').value,
    color_norm: $('bColor').value,
    leather: $('bLeather').value,
    hardware: $('bHardware').value,
    year: $('bYear').value,
    status: $('bStatus').value,
    sort: $('bSort').value,
    q: $('bQuery').value.trim(),
    page,
    limit: 48,
  });
  const data = await api(`/api/items?${qs}`);
  $('bCount').textContent = `共 ${data.total.toLocaleString()} 個精品包（第 ${data.page} / ${Math.max(1, Math.ceil(data.total / data.limit))} 頁）`;

  if (!data.items.length) {
    $('bGrid').innerHTML = '<div class="empty">找不到符合條件的精品包</div>';
    $('bPager').innerHTML = '';
    return;
  }

  $('bGrid').innerHTML = data.items
    .map(
      (it) => `<div class="card" onclick="openItemModal(${it.id})">
        <div class="card-img-wrap">
          <img src="${esc(imgSrc(it))}" loading="lazy" onerror="this.src='${PLACEHOLDER_IMG}'" />
          <span class="store-pill">${esc(it.store_name)}</span>
          <span class="status-pill">${statusTag(it.status, it.delisted_date)}</span>
        </div>
        <div class="card-body">
          <div class="card-brand">${esc(it.brand)} ${it.bag_model ? '・' + esc(it.bag_model) : ''} ${it.bag_size ? '(' + esc(it.bag_size) + ')' : ''}</div>
          <div class="card-title">${esc(it.title)}</div>
          <div class="card-specs">
            ${it.color_norm ? `<span class="tag tag-blue">${esc(it.color_norm)}</span>` : ''}
            ${it.leather ? `<span class="tag tag-muted">${esc(it.leather)}</span>` : ''}
            ${it.hardware ? `<span class="tag tag-gold">${esc(it.hardware)}</span>` : ''}
            ${(it.stamp || it.bag_year) ? `<span class="tag tag-muted">${esc(formatHermesStamp(it.stamp, it.brand, it.bag_year))}</span>` : ''}
            ${it.condition ? `<span class="tag tag-muted">${esc(it.condition)}</span>` : ''}
          </div>
          <div class="card-price">
            <div>
              <div class="price-main">${fmtTwd(it.latest_price_twd, it.price_note)}</div>
              ${it.currency !== 'TWD' && it.latest_price ? `<div class="price-sub">${fmtNative(it.latest_price, it.currency)}</div>` : ''}
            </div>
            <span class="price-sub">貨號 ${esc(it.serial_no || it.external_id)}</span>
          </div>
        </div>
      </div>`
    )
    .join('');

  renderPager($('bPager'), data.page, Math.ceil(data.total / data.limit), loadBags);
}
$('bSearchBtn').addEventListener('click', () => loadBags(1));
$('bQuery').addEventListener('keydown', (e) => { if (e.key === 'Enter') loadBags(1); });
for (const id of ['bStore', 'bBrand', 'bModel', 'bSize', 'bColor', 'bLeather', 'bHardware', 'bYear', 'bStatus']) {
  $(id).addEventListener('change', async () => {
    await syncBagListFilters();
    loadBags(1);
  });
}
$('bSort').addEventListener('change', () => loadBags(1));

function renderPager(el, cur, totalPages, fn) {
  if (totalPages <= 1) { el.innerHTML = ''; return; }
  el.innerHTML = `
    <button class="btn btn-sm" ${cur <= 1 ? 'disabled' : ''} id="pgPrev">上一頁</button>
    <span style="font-size:13px; color:var(--muted);">第 ${cur} / ${totalPages} 頁</span>
    <button class="btn btn-sm" ${cur >= totalPages ? 'disabled' : ''} id="pgNext">下一頁</button>
  `;
  el.querySelector('#pgPrev')?.addEventListener('click', () => fn(cur - 1));
  el.querySelector('#pgNext')?.addEventListener('click', () => fn(cur + 1));
}

// ==================== 商品詳細與價格走勢彈窗 ====================
let modalChartInst = null;

async function openItemModal(id) {
  const it = await api(`/api/items/${id}`);
  $('mMeta').textContent = `${it.store_name} ｜ ${it.brand} ｜ 序號/貨號：${it.serial_no || it.external_id}`;
  $('mTitle').textContent = it.title;
  $('mImg').src = imgSrc(it);
  $('mImg').onerror = () => ($('mImg').src = PLACEHOLDER_IMG);
  $('mLink').href = it.url;

  const msrpLineHtml =
    it.category === 'watch' && it.msrp?.msrp_twd
      ? `<div style="margin-top:8px; padding-top:8px; border-top:1px dashed var(--border); font-size:12px;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
            <span style="color:var(--blue); font-weight:700;">原廠公價：${fmtTwd(it.msrp.msrp_twd)}</span>
            ${premiumTag(it.premium_pct)}
          </div>
          <div style="font-size:11px; color:var(--muted); margin-top:2px;">
            來源：Horoguides (${esc(it.msrp.price_date || '最新')})
            ${it.msrp.url ? `｜ <a href="${esc(it.msrp.url)}" target="_blank" rel="noopener">查看原廠資料 ↗</a>` : ''}
          </div>
        </div>`
      : '';

  $('mPriceBox').innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center;">
      <span style="font-size:12px; color:var(--muted);">最新價格</span>
      ${statusTag(it.status, it.delisted_date)}
    </div>
    <div style="font-size:22px; font-weight:800; color:var(--price-main); margin-top:4px;">${fmtTwd(it.latest_price_twd, it.price_note)}</div>
    ${it.currency !== 'TWD' && it.latest_price ? `<div style="font-size:12px; color:var(--muted);">原幣價格：${fmtNative(it.latest_price, it.currency)} ${esc(it.price_note || '')}</div>` : ''}
    ${msrpLineHtml}
    <div style="font-size:11px; color:var(--muted); margin-top:6px;">首次記錄：${esc(it.first_seen_date)} ｜ 最後在架：${esc(it.last_seen_date)}${it.delisted_date ? ` ｜ 下架日：${esc(it.delisted_date)}` : ''}</div>
  `;

  const specs =
    it.category === 'watch'
      ? [
          ['基礎型號', it.model_base],
          ['完整型號', it.model_ref],
          ['系列', it.series],
          ['面盤款式', it.dial],
          ['年份', it.watch_year],
          ['錶徑', it.case_size],
          ['材質', it.material],
          ['使用狀況', it.condition],
          ['配件狀況', it.accessories],
          ['店家貨號', it.serial_no],
        ]
      : [
          ['款式', it.bag_model],
          ['尺寸', it.bag_size],
          ['標準色系', it.color_norm],
          ['原色描述', it.color],
          ['皮革 / 材質', it.leather],
          ['五金', it.hardware],
          ['刻印 / 年份', formatHermesStamp(it.stamp, it.brand, it.bag_year)],
          ['使用狀況', it.condition],
          ['配件狀況', it.accessories],
          ['店家貨號', it.serial_no],
        ];

  $('mSpecs').innerHTML = specs
    .map(([k, v]) => `<div class="spec-row"><div class="spec-k">${esc(k)}</div><div class="spec-v">${esc(v || '-')}</div></div>`)
    .join('');

  $('mHistBody').innerHTML = (it.history || [])
    .slice()
    .reverse()
    .map(
      (h) => `<tr>
        <td>${esc(h.crawl_date)}</td>
        <td>${fmtNative(h.price, h.currency)}</td>
        <td>${fmtTwd(h.price_twd)}</td>
        <td>${statusTag(h.status)}</td>
      </tr>`
    )
    .join('');

  if (typeof Chart !== 'undefined' && it.history?.length) {
    if (modalChartInst) modalChartInst.destroy();
    const labels = it.history.map((h) => h.crawl_date);
    const datasets = [
      {
        label: '二手／店家報價 (TWD)',
        data: it.history.map((h) => h.price_twd),
        borderColor: '#eab308',
        backgroundColor: 'rgba(234,179,8,0.15)',
        fill: true,
        tension: 0.2,
      },
    ];
    // 若為手錶且有 Horoguides 原廠公價，疊加原廠公價基準線（支援歷史公價調漲！）
    if (it.category === 'watch' && it.msrp?.msrp_twd) {
      const msrpByDate = new Map((it.msrp_history || []).map((m) => [m.crawl_date, m.msrp_twd]));
      datasets.push({
        label: 'Horoguides 原廠公價基準線 (TWD)',
        data: labels.map((d) => msrpByDate.get(d) ?? it.msrp.msrp_twd),
        borderColor: '#38bdf8',
        borderDash: [6, 4],
        pointRadius: 2,
        fill: false,
        tension: 0,
      });
    }
    modalChartInst = new Chart($('mChart'), {
      type: 'line',
      data: { labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: datasets.length > 1, labels: { color: '#cbd5e1', font: { size: 11 } } } },
        scales: {
          x: { ticks: { color: '#94a3b8' }, grid: { color: 'rgba(51,65,85,0.4)' } },
          y: { ticks: { color: '#94a3b8' }, grid: { color: 'rgba(51,65,85,0.4)' } },
        },
      },
    });
  }

  $('itemModal').classList.add('open');
}
window.openItemModal = openItemModal;

$('mClose').addEventListener('click', () => $('itemModal').classList.remove('open'));
$('itemModal').addEventListener('click', (e) => { if (e.target === $('itemModal')) $('itemModal').classList.remove('open'); });

// 一鍵同步雲端資料 (git pull)
$('btnSync').addEventListener('click', async () => {
  toast('正在同步 GitHub 最新每日抓取資料...');
  try {
    const r = await api('/api/sync', { method: 'POST' });
    if (r.ok) {
      toast('同步完成！正在重新整理畫面...');
      loadOverview();
    } else {
      toast('同步提示：' + (r.error || '請確認已綁定 GitHub 遠端倉庫'));
    }
  } catch (err) {
    toast('同步失敗：' + err.message);
  }
});

// ==================== 無縫內嵌 (?embed=1) 與雙主題同步 ====================
(function initEmbedAndTheme() {
  const qs = new URLSearchParams(window.location.search);
  if (qs.get('embed') === '1') {
    document.body.classList.add('embed-mode');
  }

  function applyTrackerTheme(theme, persist = true) {
    const clean = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', clean);
    if (persist) {
      try { localStorage.setItem('APP_THEME', clean); } catch (_) {}
    }
    const btn = $('btnThemeToggle');
    if (btn) btn.textContent = clean === 'dark' ? '象牙白模式' : '深色模式';
  }

  const paramTheme = qs.get('theme');
  let initialTheme = 'light';
  if (paramTheme === 'dark' || paramTheme === 'light') {
    initialTheme = paramTheme;
  } else {
    try { initialTheme = localStorage.getItem('APP_THEME') || 'light'; } catch (_) {}
  }
  applyTrackerTheme(initialTheme, !paramTheme);

  const toggleBtn = $('btnThemeToggle');
  if (toggleBtn) {
    toggleBtn.addEventListener('click', () => {
      const cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
      applyTrackerTheme(cur === 'dark' ? 'light' : 'dark', true);
    });
  }

  window.addEventListener('message', (ev) => {
    if (ev.data && ev.data.type === 'APP_THEME_SYNC') {
      applyTrackerTheme(ev.data.theme, false);
    }
  });

  // 內嵌於主站時，往下滑通知父視窗收合上方標題橫幅
  if (qs.get('embed') === '1' || window.self !== window.top) {
    let lastY = window.scrollY || 0;
    let lastSent = null;
    let raf = 0;
    const send = (collapsed) => {
      if (lastSent === collapsed) return;
      lastSent = collapsed;
      try { window.parent.postMessage({ type: 'EMBED_SCROLL_STATE', collapsed }, '*'); } catch (_) {}
    };
    window.addEventListener('scroll', () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const y = window.scrollY || 0;
        const delta = y - lastY;
        if (y > 32 && delta > 4) send(true);
        else if (y <= 16 || delta < -20) send(false);
        lastY = y;
      });
    }, { passive: true });
  }
})();

// ==================== 全站「重設篩選」按鈕 ====================
if ($('ovTurnoverResetBtn')) {
  $('ovTurnoverResetBtn').addEventListener('click', () => {
    ovColSortKey = null;
    ovColSortDir = 'desc';
    $('ovTurnoverBrand').value = 'all';
    $('ovTurnoverSort').value = 'total';
    loadOverviewTurnover();
  });
}
if ($('eventResetBtn')) {
  $('eventResetBtn').addEventListener('click', () => {
    $('eventCategoryFilter').value = 'all';
    $('eventTypeFilter').value = 'all';
    loadEvents();
  });
}
if ($('msrpResetBtn')) {
  $('msrpResetBtn').addEventListener('click', () => {
    $('msrpBrand').value = 'all';
    $('msrpMarket').value = 'matched';
    $('msrpDisc').value = 'all';
    $('msrpSort').value = 'stores_desc';
    $('msrpSearch').value = '';
    loadMsrp();
  });
}
if ($('cwResetBtn')) {
  $('cwResetBtn').addEventListener('click', async () => {
    $('cwBrand').value = 'all';
    $('cwSeries').value = 'all';
    $('cwDial').value = 'all';
    $('cwYear').value = 'all';
    $('cwStatus').value = 'active';
    if ($('cwSort')) $('cwSort').value = 'default';
    $('cwSearch').value = '';
    await syncCompareWatchFilters();
    loadCompareWatches(null);
  });
}
if ($('cbResetBtn')) {
  $('cbResetBtn').addEventListener('click', async () => {
    $('cbBrand').value = 'all';
    $('cbModel').value = 'all';
    $('cbSize').value = 'all';
    $('cbColor').value = 'all';
    $('cbLeather').value = 'all';
    $('cbHardware').value = 'all';
    $('cbYear').value = 'all';
    $('cbStatus').value = 'active';
    $('cbSearch').value = '';
    await syncCompareBagFilters();
    loadCompareBags(null, null, null);
  });
}
if ($('wResetBtn')) {
  $('wResetBtn').addEventListener('click', async () => {
    $('wStore').value = 'all';
    $('wBrand').value = 'all';
    $('wSeries').value = 'all';
    $('wDial').value = 'all';
    $('wYear').value = 'all';
    $('wStatus').value = 'active';
    $('wSort').value = 'newest';
    $('wQuery').value = '';
    await syncWatchListFilters();
    loadWatches(1);
  });
}
if ($('bResetBtn')) {
  $('bResetBtn').addEventListener('click', async () => {
    $('bStore').value = 'all';
    $('bBrand').value = 'all';
    $('bModel').value = 'all';
    $('bSize').value = 'all';
    $('bColor').value = 'all';
    $('bLeather').value = 'all';
    $('bHardware').value = 'all';
    $('bYear').value = 'all';
    $('bStatus').value = 'active';
    $('bSort').value = 'newest';
    $('bQuery').value = '';
    await syncBagListFilters();
    loadBags(1);
  });
}

// 啟動預設頁籤
loadOverview();
