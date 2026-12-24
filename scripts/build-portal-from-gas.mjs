// 將 GAS整合版（Index.html + ExcelTemplates.html + PhotoFormModule.html）無縫打包為純靜態 GitHub Pages 無藍條主站（public/app/index.html）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const trackerRoot = path.resolve(__dirname, '..');
const gasDir = path.resolve(trackerRoot, '..', 'GAS整合版');
const outHtmlPath = path.join(trackerRoot, 'public', 'app', 'index.html');

const GAS_API_URL =
  'https://script.google.com/macros/s/AKfycbzwmPoHMP8dgoFhWlyeBaOiQraWcIGInzVE8HKGidp9tHwnEkPhq3YIsW72FYB3401wWQ/exec';

let html = fs.readFileSync(path.join(gasDir, 'Index.html'), 'utf8');
const excelTpl = fs.readFileSync(path.join(gasDir, 'ExcelTemplates.html'), 'utf8');
const photoMod = fs.readFileSync(path.join(gasDir, 'PhotoFormModule.html'), 'utf8');

// 1. 加上完整 PWA manifest、PNG 桌面圖示與手機全螢幕設定（完整相容 iOS Safari 與 Android Chrome）
const pwaHeadTags = `  <link rel="manifest" href="./manifest.webmanifest">
  <link rel="icon" type="image/png" sizes="192x192" href="./icon-192.png">
  <link rel="icon" type="image/svg+xml" href="./icon.svg">
  <link rel="apple-touch-icon" sizes="180x180" href="./apple-touch-icon.png">
  <meta name="theme-color" content="#FAF9F7">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="default">
  <meta name="apple-mobile-web-app-title" content="大千AI百寶袋">`;

html = html.replace(
  '<meta name="viewport" content="width=device-width, initial-scale=1">',
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n' + pwaHeadTags
);

// 2. 靜態分店預設清單（載入後會自動呼叫 GAS ?api=bootstrap 同步最新 Branches 分頁）
const defaultBranchOptions = [
  '<option value="營業部">營業部</option>',
  '<option value="延吉店">延吉店</option>',
  '<option value="吉林店">吉林店</option>',
  '<option value="台中店">台中店</option>',
].join('\n            ');

html = html.replace(
  /<\?\s*for\s*\(var i = 0; i < branchList\.length; i\+\+\)\s*\{\s*\?>[\s\S]*?<\?\s*\}\s*\?>/,
  defaultBranchOptions
);

// 3. 移除 cidInput 伺服器端模板值（改由前端 URLSearchParams 填入）
html = html.replace('value="<?= cid ?>"', 'value=""');

// 4. 展開內嵌 ExcelTemplates 與 PhotoFormModule
html = html.replace("<?!= include('ExcelTemplates'); ?>", () => excelTpl);
html = html.replace("<?!= include('PhotoFormModule'); ?>", () => photoMod);

// 5. 同源內嵌每日行情 (../) 與珠寶鑑定法典 (../codex/)，並注入免藍條 GAS JSON API Proxy + URL 參數初始化
const gasBridgeScript = `<script>
  (function initGitHubPagesPortalBridge() {
    var GAS_API_URL = ${JSON.stringify(GAS_API_URL)};
    var qs = new URLSearchParams(window.location.search);
    window.__PORTAL_PARAMS__ = {
      cid: (qs.get('cid') || '').trim(),
      role: (qs.get('role') || '').trim().toUpperCase(),
      branch: (qs.get('branch') || '').trim(),
      view: (qs.get('view') || '').trim().toLowerCase()
    };

    if (typeof window.google === 'undefined' || !window.google.script || !window.google.script.run) {
      function makeRunner(onOk, onErr) {
        return new Proxy({}, {
          get: function(_target, prop) {
            if (prop === 'withSuccessHandler') {
              return function(fn) { return makeRunner(fn, onErr); };
            }
            if (prop === 'withFailureHandler') {
              return function(fn) { return makeRunner(onOk, fn); };
            }
            return function() {
              var args = Array.prototype.slice.call(arguments);
              fetch(GAS_API_URL, {
                method: 'POST',
                redirect: 'follow',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: JSON.stringify({ action: String(prop), args: args })
              })
                .then(function(r) {
                  if (!r.ok) throw new Error('HTTP ' + r.status);
                  return r.json();
                })
                .then(function(res) {
                  if (res && res.ok) {
                    if (onOk) onOk(res.data);
                  } else {
                    var err = new Error((res && res.error) || '伺服器處理失敗');
                    if (onErr) onErr(err);
                  }
                })
                .catch(function(err) {
                  if (onErr) onErr(err);
                });
            };
          }
        });
      }
      window.google = { script: { run: makeRunner(null, null) } };
    }

    // 啟動後自動從試算表同步最新啟用分店名單，並填入 URL 指定的 cid
    document.addEventListener('DOMContentLoaded', function() {
      var cidEl = document.getElementById('cidInput');
      if (cidEl && window.__PORTAL_PARAMS__.cid) {
        cidEl.value = window.__PORTAL_PARAMS__.cid;
      }
      fetch(GAS_API_URL + '?api=bootstrap', { redirect: 'follow' })
        .then(function(r) { return r.ok ? r.json() : null; })
        .then(function(res) {
          if (!res || !res.ok || !Array.isArray(res.branchList) || res.branchList.length === 0) return;
          var sel = document.getElementById('branchSelect');
          if (!sel) return;
          var curVal = sel.value || window.__PORTAL_PARAMS__.branch || localStorage.getItem('SCAN_USER_BRANCH') || '';
          sel.innerHTML = '<option value="">-- 請選擇您所在的分店 --</option>';
          res.branchList.forEach(function(b) {
            var opt = document.createElement('option');
            opt.value = b;
            opt.textContent = b;
            sel.appendChild(opt);
          });
          if (curVal && res.branchList.indexOf(curVal) !== -1) {
            sel.value = curVal;
          }
        })
        .catch(function() {});
    });
  })();
  </script>`;

html = html.replace('</head>', gasBridgeScript + '\n</head>');

// 6. 將 GAS 伺服器變數替換成從 window.__PORTAL_PARAMS__ 讀取，並改用同源相對路徑 ../ 與 ../codex/
html = html.replace(
  "const PRICE_TRACKER_BASE = HTTPS_PROTO + 'derenew106-debug.github.io/luxury-price-tracker/';",
  "const PRICE_TRACKER_BASE = '../';"
);
html = html.replace(
  "const JEWELRY_CODEX_BASE = HTTPS_PROTO + 'derenew106-debug.github.io/luxury-price-tracker/codex/';",
  "const JEWELRY_CODEX_BASE = '../codex/';"
);
html = html.replace(
  "const lockedRole = '<?= lockedRole ?>';",
  "const lockedRole = (window.__PORTAL_PARAMS__ && window.__PORTAL_PARAMS__.role) || '';"
);
html = html.replace(
  "const lockedBranch = '<?= lockedBranch ?>';",
  "const lockedBranch = (window.__PORTAL_PARAMS__ && window.__PORTAL_PARAMS__.branch) || '';"
);
html = html.replace(
  "const startView = '<?= startView ?>';",
  "const startView = (window.__PORTAL_PARAMS__ && window.__PORTAL_PARAMS__.view) || '';"
);

// 確認完全沒有殘留任何 GAS 模板標籤
const leftover = html.match(/<\?[!=]?[\s\S]*?\?>/g);
if (leftover) {
  throw new Error('仍有未替換的 GAS 模板標籤：' + leftover.join(', '));
}

// 驗證所有內嵌 <script> 語法 100% 合法
const scripts = html.match(/<script>([\s\S]*?)<\/script>/g) || [];
scripts.forEach((blk, idx) => {
  const code = blk.replace(/^<script>|<\/script>$/g, '');
  new Function(code);
  console.log(`  portal script #${idx + 1}: SYNTAX OK (${code.length} chars)`);
});

fs.mkdirSync(path.dirname(outHtmlPath), { recursive: true });
fs.writeFileSync(outHtmlPath, html, 'utf8');
console.log(`✅ 已產出無 Google 藍條「大千AI百寶袋」純靜態主站：${outHtmlPath} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)`);
