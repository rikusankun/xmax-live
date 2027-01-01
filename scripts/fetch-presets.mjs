/**
 * 把官方内置角色图抓到本地 public/presets 目录，让站点不再依赖 XMAX 的 CDN。
 *
 * 用法：npm run presets
 * 读取 src/presets.ts 里的 makePreset(group, name, file) 行，逐张下载：
 *   - 原图：长边压到 1024，保持原来的文件名和格式（jpeg→jpeg、png→png）
 *   - 缩略图：中心裁 256×256 存 WebP，放在同目录的 thumb/ 下
 * 已经在本地存在且体积合理的图会跳过，重复执行安全。
 */
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const SOURCE_CDN = "https://cdn.22duck.cn/images/playground";
const OUT_DIR = path.join(ROOT, "public", "presets");
const MAX_EDGE = 1024;

const ENTRY = /makePreset\(\s*"([a-z]+)"\s*,\s*"[^"]*"\s*,\s*"([^"]+)"/g;

async function collectEntries() {
  const source = await readFile(path.join(ROOT, "src", "presets.ts"), "utf8");
  const seen = new Set();
  const entries = [];
  for (const match of source.matchAll(ENTRY)) {
    const [, group, file] = match;
    const key = `${group}/${file}`;
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({ group, file });
  }
  return entries;
}

async function exists(target) {
  try {
    const info = await stat(target);
    return info.size > 0;
  } catch {
    return false;
  }
}

async function download(url) {
  let lastError;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      if (!response.ok) throw new Error(`${response.status} ${response.statusText} ← ${url}`);
      const buffer = Buffer.from(await response.arrayBuffer());
      if (!buffer.length) throw new Error(`空响应 ← ${url}`);
      return buffer;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
    }
  }
  throw lastError;
}

async function ensureReference({ group, file }) {
  const dir = path.join(OUT_DIR, group);
  await mkdir(dir, { recursive: true });
  const target = path.join(dir, file);
  if (await exists(target)) return { target, skipped: true };

  const raw = await download(`${SOURCE_CDN}/${group}/${file}?v=32&presetVersion=20261030`);
  const image = sharp(raw, { failOn: "none" });
  const meta = await image.metadata();
  const longEdge = Math.max(meta.width ?? 0, meta.height ?? 0);
  let pipeline = image;
  if (longEdge > MAX_EDGE) {
    pipeline = pipeline.resize({ width: MAX_EDGE, height: MAX_EDGE, fit: "inside", withoutEnlargement: true });
  }
  // 保持原格式：png 保留透明通道，jpeg 直接重编码。
  const output = await (file.toLowerCase().endsWith(".png")
    ? pipeline.png({ compressionLevel: 9 })
    : pipeline.jpeg({ quality: 86, mozjpeg: true })).toBuffer();
  await writeFile(target, output);
  return { target, skipped: false };
}

async function ensureThumbnail({ group, file }) {
  const thumbDir = path.join(OUT_DIR, group, "thumb");
  await mkdir(thumbDir, { recursive: true });
  const target = path.join(thumbDir, `${path.parse(file).name}.webp`);
  if (await exists(target)) return { target, skipped: true };
  const output = await sharp(path.join(OUT_DIR, group, file))
    .resize(256, 256, { fit: "cover", position: "center" })
    .webp({ quality: 90 })
    .toBuffer();
  await writeFile(target, output);
  return { target, skipped: false };
}

const entries = await collectEntries();
console.log(`发现 ${entries.length} 张内置图，开始处理…`);

let downloaded = 0;
let totalBytes = 0;
const failed = [];
for (const entry of entries) {
  try {
    const reference = await ensureReference(entry);
    const thumbnail = await ensureThumbnail(entry);
    const size = (await stat(reference.target)).size + (await stat(thumbnail.target)).size;
    totalBytes += size;
    if (!reference.skipped || !thumbnail.skipped) downloaded += 1;
    console.log(`${entry.group}/${entry.file} → ${(size / 1024).toFixed(0)} KB${reference.skipped && thumbnail.skipped ? "（已存在，跳过）" : ""}`);
  } catch (error) {
    failed.push(`${entry.group}/${entry.file}: ${error instanceof Error ? error.message : error}`);
    console.log(`${entry.group}/${entry.file} ✗ 失败：${error instanceof Error ? error.message : error}`);
  }
}

console.log(`\n完成：${entries.length} 张，本次新处理 ${downloaded} 张，合计 ${(totalBytes / 1024 / 1024).toFixed(1)} MB`);
if (failed.length) {
  console.log(`失败 ${failed.length} 张，重跑一次本脚本即可补齐：`);
  failed.forEach((line) => console.log(`  ${line}`));
  process.exitCode = 1;
}

/* ---------- 自己的角色：public/presets/mine ---------- */

const IMAGE_EXT = /\.(jpe?g|png|webp|gif|avif)$/i;
const mineDir = path.join(OUT_DIR, "mine");

async function listMine() {
  try {
    const names = await readdir(mineDir, { withFileTypes: true });
    return names
      .filter((entry) => entry.isFile() && IMAGE_EXT.test(entry.name))
      .map((entry) => entry.name)
      .sort();
  } catch {
    return [];
  }
}

const mine = await listMine();
if (mine.length) {
  console.log(`\npublic/presets/mine 里有 ${mine.length} 张自己的图，生成缩略图：`);
  for (const file of mine) {
    await ensureThumbnail({ group: "mine", file });
    console.log(`  ${file} ✓`);
  }
  console.log("\n还没写进列表的话，在 src/presets.ts 的 MY_PRESETS 里加一行：");
  for (const file of mine) {
    console.log(`  makeMine("${path.parse(file).name}", "${file}"),`);
  }
} else {
  console.log("\n（自己的角色图放在 public/presets/mine/ 下，再跑一次本脚本就会生成缩略图并提示怎么写进列表）");
}
