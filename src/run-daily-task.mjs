import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { getTaipeiDate } from './utils.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const LOG_DIR = path.join(ROOT_DIR, 'data', 'logs');
const LOCK_FILE = path.join(LOG_DIR, '.daily-crawl.lock');

fs.mkdirSync(LOG_DIR, { recursive: true });

// 避免同一時間重複執行兩個排程任務
if (fs.existsSync(LOCK_FILE)) {
  try {
    const stat = fs.statSync(LOCK_FILE);
    const ageMs = Date.now() - stat.mtimeMs;
    if (ageMs < 60 * 60 * 1000) {
      console.log('已有進行中的追蹤任務，略過本次重複觸發。');
      process.exit(0);
    }
  } catch {}
}

fs.writeFileSync(LOCK_FILE, `${process.pid}\n${new Date().toISOString()}\n`, 'utf8');

const today = getTaipeiDate();
const logPath = path.join(LOG_DIR, `daily-${today}.log`);
const logStream = fs.createWriteStream(logPath, { flags: 'a', encoding: 'utf8' });

function logLine(msg) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  logStream.write(line);
  process.stdout.write(line);
}

function runNodeScript(scriptRelPath, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    logLine(`開始執行: ${scriptRelPath}`);
    const child = spawn(process.execPath, [scriptRelPath], {
      cwd: ROOT_DIR,
      env: { ...process.env, ...extraEnv },
      windowsHide: true,
    });
    child.stdout.on('data', (chunk) => {
      logStream.write(chunk);
      process.stdout.write(chunk);
    });
    child.stderr.on('data', (chunk) => {
      logStream.write(chunk);
      process.stderr.write(chunk);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      logLine(`結束執行: ${scriptRelPath} (exit code=${code})`);
      if (code === 0) resolve();
      else reject(new Error(`${scriptRelPath} exited with code ${code}`));
    });
  });
}

function pruneOldLogs(keepDays = 30) {
  try {
    const cutoff = Date.now() - keepDays * 24 * 60 * 60 * 1000;
    for (const f of fs.readdirSync(LOG_DIR)) {
      if (!f.startsWith('daily-') || !f.endsWith('.log')) continue;
      const full = path.join(LOG_DIR, f);
      if (fs.statSync(full).mtimeMs < cutoff) {
        fs.unlinkSync(full);
      }
    }
  } catch {}
}

async function main() {
  logLine('==================================================');
  logLine(`Windows 每日自動追蹤啟動（日期：${today}）`);
  logLine('==================================================');
  try {
    await runNodeScript('src/crawl.mjs');
    await runNodeScript('src/export-excel.mjs');
    pruneOldLogs(30);
    logLine('每日自動追蹤與 Excel 報表匯出全部完成！');
  } finally {
    try { fs.unlinkSync(LOCK_FILE); } catch {}
    logStream.end();
  }
}

main().catch((err) => {
  logLine(`排程執行失敗：${err?.message || err}`);
  try { fs.unlinkSync(LOCK_FILE); } catch {}
  logStream.end();
  process.exit(1);
});
