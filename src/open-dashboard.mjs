import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 3456);
const URL = `http://127.0.0.1:${PORT}`;

function findGitBin() {
  const candidates = [
    'git',
    'C:\\Program Files\\Git\\cmd\\git.exe',
    'C:\\Program Files (x86)\\Git\\cmd\\git.exe',
  ];
  for (const bin of candidates) {
    const res = spawnSync(bin, ['--version'], { stdio: 'ignore', windowsHide: true });
    if (res.status === 0) return bin;
  }
  return null;
}

function syncFromCloudIfConfigured() {
  if (process.env.SKIP_CLOUD_SYNC === '1') return;
  if (!fs.existsSync(path.join(ROOT_DIR, '.git'))) return;

  const git = findGitBin();
  if (!git) return;

  const remoteCheck = spawnSync(git, ['remote', 'get-url', 'origin'], {
    cwd: ROOT_DIR,
    encoding: 'utf8',
    windowsHide: true,
  });
  if (remoteCheck.status !== 0 || !remoteCheck.stdout.trim()) return;

  console.log('[雲端同步] 正在從 GitHub 拉取最新每日追蹤資料與縮圖...');
  const pull = spawnSync(git, ['pull', '--ff-only', 'origin', 'main'], {
    cwd: ROOT_DIR,
    encoding: 'utf8',
    timeout: 60000,
    windowsHide: true,
  });
  if (pull.status === 0) {
    const out = (pull.stdout || '').trim();
    if (/Already up to date/i.test(out)) {
      console.log('[雲端同步] 本機資料已是最新。');
    } else {
      console.log('[雲端同步] 已成功同步雲端最新價格資料！');
    }
    return;
  }

  // 若因本機曾手動跑過爬蟲造成 data/tracker.sqlite 分歧，改以雲端最新版本覆蓋資料檔（不影響程式碼）
  const errText = `${pull.stdout || ''} ${pull.stderr || ''}`;
  if (/would be overwritten|Not possible to fast-forward|divergent/i.test(errText)) {
    console.log('[雲端同步] 偵測到本機與雲端資料分歧，正在檢查雲端最新版本...');
    const fetchRes = spawnSync(git, ['fetch', 'origin', 'main'], {
      cwd: ROOT_DIR,
      encoding: 'utf8',
      timeout: 60000,
      windowsHide: true,
    });
    if (fetchRes.status === 0) {
      // 僅將追蹤資料與縮圖對齊雲端最新提交，避免遺失本機程式碼修改
      const chk = spawnSync(git, ['checkout', 'origin/main', '--', 'data/tracker.sqlite', 'data/images'], {
        cwd: ROOT_DIR,
        encoding: 'utf8',
        timeout: 60000,
        windowsHide: true,
      });
      if (chk.status === 0) {
        console.log('[雲端同步] 已以雲端最新資料庫與照片更新完成。');
        return;
      }
    }
  }
  console.log('[雲端同步] 略過（離線或尚無雲端更新），將直接使用本機資料庫啟動。');
}

async function isServerUp() {
  try {
    const res = await fetch(`${URL}/api/overview`, { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}

function openBrowser(targetUrl) {
  if (process.env.NO_BROWSER === '1') return;
  if (process.platform === 'win32') {
    spawn('cmd.exe', ['/c', 'start', '', targetUrl], { detached: true, stdio: 'ignore' }).unref();
  } else if (process.platform === 'darwin') {
    spawn('open', [targetUrl], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('xdg-open', [targetUrl], { detached: true, stdio: 'ignore' }).unref();
  }
}

async function main() {
  console.log('====================================================');
  console.log('  黃金・名錶・精品包 價格追蹤與跨店橫向對比儀表板');
  console.log('====================================================');

  if (!fs.existsSync(path.join(ROOT_DIR, 'node_modules'))) {
    console.log('[首次啟動] 偵測到尚未安裝套件，正在執行 npm install...');
    await new Promise((resolve, reject) => {
      const p = spawn('npm.cmd', ['install'], { cwd: ROOT_DIR, stdio: 'inherit', shell: true });
      p.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`npm install exited ${code}`))));
    });
  }

  const alreadyUp = await isServerUp();
  if (!alreadyUp) {
    // 伺服器尚未啟動前，先從 GitHub 雲端同步最新資料
    syncFromCloudIfConfigured();
  } else {
    console.log(`儀表板已在背景執行中，正在為您開啟瀏覽器：${URL}`);
    openBrowser(URL);
    return;
  }

  console.log(`正在啟動伺服器 (${URL})...`);
  const srv = spawn(process.execPath, [path.join(ROOT_DIR, 'src', 'server.mjs')], {
    cwd: ROOT_DIR,
    stdio: 'inherit',
  });

  // 等待伺服器真正就緒後再開瀏覽器，避免瀏覽器比伺服器早開而顯示無法連線
  let ready = false;
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 300));
    if (await isServerUp()) {
      ready = true;
      break;
    }
  }

  if (ready) {
    console.log(`伺服器已就緒！正在開啟瀏覽器：${URL}`);
    console.log('（請勿關閉此黑色視窗，關閉視窗即停止儀表板服務）');
    openBrowser(URL);
  } else {
    console.error(`無法在 ${URL} 啟動伺服器，請查看上方錯誤訊息。`);
  }

  await new Promise((resolve) => srv.on('exit', resolve));
}

main().catch((err) => {
  console.error('啟動失敗：', err);
  process.exit(1);
});
