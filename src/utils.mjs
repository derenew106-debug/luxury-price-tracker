export const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/**
 * 取得台北時區 (UTC+8) 的日期字串 YYYY-MM-DD
 */
export function getTaipeiDate(date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(date);
}

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * 帶重試、逾時、自動處理 429 與 Big5 解碼的 HTTP GET 工具
 */
export async function fetchHtml(url, options = {}) {
  const {
    encoding = 'utf-8',
    timeoutMs = 20000,
    retries = 3,
    delayMs = 300,
    headers = {},
  } = options;

  let lastErr;
  for (let attempt = 1; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': DEFAULT_UA,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'zh-TW,zh;q=0.9,ja;q=0.8,en;q=0.7',
          ...headers,
        },
        redirect: 'follow',
        signal: ctrl.signal,
      });
      clearTimeout(timer);

      if (res.status === 429 || res.status === 503) {
        const wait = Math.min(12000, 2000 * attempt * attempt);
        await sleep(wait);
        lastErr = new Error(`HTTP ${res.status} on ${url}`);
        continue;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} on ${url}`);
      }
      const buf = await res.arrayBuffer();
      const text = new TextDecoder(encoding).decode(buf);
      if (delayMs > 0) await sleep(delayMs);
      return { text, finalUrl: res.url, status: res.status };
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (attempt < retries) {
        await sleep(1000 * attempt);
      }
    }
  }
  throw lastErr;
}

export async function fetchJson(url, options = {}) {
  const { text } = await fetchHtml(url, {
    ...options,
    headers: { Accept: 'application/json,*/*', ...(options.headers || {}) },
  });
  return JSON.parse(text);
}

/**
 * 簡易並發控制執行器
 */
export async function mapConcurrent(items, limit, fn) {
  const results = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const current = idx++;
      results[current] = await fn(items[current], current);
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

/**
 * 從文字中擷取整數金額（嚴格要求有幣別或價格標記，絕不誤抓手錶型號如 126500LN / 15210CR）
 */
export function parsePrice(text) {
  if (text == null) return { price: null, note: null };
  // 先移除「新錶定價 / 官方定價 / 建議售價 / 專櫃價 / 公價 / 定価」等非二手售價字樣與其後金額，避免誤抓原廠公價
  const rawStr = String(text).replace(/\s+/g, ' ').trim();
  const s = rawStr
    .replace(
      /(?:新錶(?:參考)?[定訂]價|原廠(?:參考)?[定訂]價|官方(?:參考)?[定訂]價|參考[定訂]價|建議售價|台灣[定訂]價|專櫃[定訂]?價|原廠公價|公價|参考定価|定価)\s*[:：]?\s*(?:NT\$?|TWD|JPY|￥|¥|\$)?\s*(?:\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?\s*萬|\d{4,9})\s*(?:元|円)?/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return { price: null, note: null };

  // 1. 優先抓明確幣別前綴（NT$ 388,000 / $728,000 / ¥3,400,000 / JPY 3,998,000）
  const tagged = s.match(/(?:NT\$?|TWD|JPY|￥|¥|\$|USD|HKD|SGD)\s*[:：]?\s*(\d{1,3}(?:,\d{3})+|\d{4,9})(?![A-Za-z])/i);
  if (tagged) {
    const num = Number(tagged[1].replace(/,/g, ''));
    if (num >= 1000) return { price: num, note: null };
  }

  // 2. 明確價格欄位標籤（售價：1388000 元 / 價格：388,000）
  const labeled = s.match(/(?:售價|價格|特價|直購價|現金價)\s*[:：]?\s*(?:NT\$?|TWD|\$)?\s*(\d{1,3}(?:,\d{3})+|\d{4,9})\s*(?:元|円)?/i);
  if (labeled) {
    const num = Number(labeled[1].replace(/,/g, ''));
    if (num >= 1000) return { price: num, note: null };
  }

  // 3. 明確金額單位後綴（388,000 元 / 380000円 / 38.8萬）
  const suffixed = s.match(/(?<![A-Za-z0-9.])(\d{1,3}(?:,\d{3})+|\d{5,9})\s*(?:元|円)/);
  if (suffixed) {
    const num = Number(suffixed[1].replace(/,/g, ''));
    if (num >= 1000) return { price: num, note: null };
  }
  const wan = s.match(/(\d+(?:\.\d+)?)\s*萬/);
  if (wan) {
    const num = Math.round(parseFloat(wan[1]) * 10000);
    if (num >= 1000) return { price: num, note: null };
  }

  if (/電洽|詢價|面議|私訊|來電|洽詢|ASK|INQUIRE/i.test(s)) {
    return { price: null, note: '電洽' };
  }

  // 若傳入字串本身「純粹只有數字與逗號」（例如從專屬價格欄位取出），才直接解析
  const pure = s.match(/^(\d{1,3}(?:,\d{3})+|\d{4,9})$/);
  if (pure) {
    const num = Number(pure[1].replace(/,/g, ''));
    if (num >= 1000) return { price: num, note: null };
  }

  return { price: null, note: null };
}

export function cleanText(str) {
  if (!str) return '';
  return String(str)
    .replace(/\u00a0/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function absUrl(href, base) {
  if (!href) return null;
  try {
    return new URL(href.replace(/&amp;/g, '&').trim(), base).href;
  } catch {
    return null;
  }
}

export function safeFileId(id) {
  return String(id).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
}
