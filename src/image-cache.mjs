import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { IMAGES_DIR } from './db.mjs';
import { DEFAULT_UA, safeFileId } from './utils.mjs';

/**
 * 下載並壓縮商品主圖為 400px 寬的 WebP（每張約 12~25 KB），
 * 已下載過則直接重用，避免重複下載或商品下架後圖片失效。
 */
export async function downloadCoverImage(storeKey, externalId, imageUrl, referer = null, { force = false } = {}) {
  if (!imageUrl) return null;
  const storeDir = path.join(IMAGES_DIR, storeKey);
  fs.mkdirSync(storeDir, { recursive: true });

  const fileName = `${safeFileId(externalId)}.webp`;
  const absPath = path.join(storeDir, fileName);
  const relPath = `images/${storeKey}/${fileName}`;

  if (!force && fs.existsSync(absPath) && fs.statSync(absPath).size > 500) {
    return relPath;
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const headers = {
      'User-Agent': DEFAULT_UA,
      Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
    };
    if (referer) headers.Referer = referer;

    const res = await fetch(imageUrl, { headers, redirect: 'follow', signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return null;

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 200) return null;

    try {
      await sharp(buf)
        .resize({ width: 420, height: 420, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 76 })
        .toFile(absPath);
      return relPath;
    } catch {
      // 萬一圖片格式 sharp 不支援，退回原檔副檔名存檔
      const fallbackName = `${safeFileId(externalId)}.jpg`;
      fs.writeFileSync(path.join(storeDir, fallbackName), buf);
      return `images/${storeKey}/${fallbackName}`;
    }
  } catch {
    clearTimeout(timer);
    return null;
  }
}
