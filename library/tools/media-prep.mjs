#!/usr/bin/env node
// 确定性视频帧缓存与媒体预准备管线（library/tools/media-prep.mjs）
//
// 目的：避免无头 Chrome 对原生 <video> 异步 seek 造成的黑帧、跳帧与跨序漂移。
// 在渲染前通过 ffmpeg 将声明的视频素材按固定 fps 确定性抽帧为 JPEG 序列存入
// <project>/.media-cache/<id>-<hash>/，并生成 manifest.json，供浏览器端 MediaStore
// 按精确帧号同步 decode() 后绘制到 Canvas，保证 --check-determinism 3/3 逐像素一致。
//
// CLI 用法：
//   node library/tools/media-prep.mjs <media.json> [--project <dir>] [--cache <dir>] [--fps 30] [--force]
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync, spawnSync} from 'node:child_process';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {isMain} from './talk/common.mjs';

export const DEFAULT_FPS = 30;
export const DEFAULT_MAX_WIDTH = 1280;
export const DEFAULT_JPEG_QUALITY = 3;
export const CACHE_VERSION = 1;

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.avif']);
const VIDEO_EXTS = new Set(['.mp4', '.mov', '.m4v', '.mkv', '.webm', '.avi']);

const round = (n, digits = 6) => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

/** 格式化 1-based 帧文件名（f_000001.jpg）。 */
export function formatFrameFilename(index) {
  const n = Math.max(1, Math.floor(Number(index) || 1));
  return `f_${String(n).padStart(6, '0')}.jpg`;
}

/**
 * 纯函数：根据视频 manifest 与局部秒数计算 1-based 确定性帧号（1..count）。
 * - t <= 0 或非法值 → 定格首帧 1
 * - loop: true → 取模循环（1..count）
 * - loop: false → 超过片长定格末帧 count
 */
export function frameIndexForTime(manifest, localSec) {
  const count = Math.floor(Number(manifest?.count) || 0);
  if (count <= 0) return 0;
  const fps = Number(manifest?.fps) > 0 ? Number(manifest.fps) : DEFAULT_FPS;
  const t = Number(localSec);
  if (!Number.isFinite(t) || t <= 0) return 1;
  // 加 1e-6 消除 k/fps * fps = k - 1e-15 的浮点下溢
  const raw = Math.floor(t * fps + 1e-6);
  if (manifest?.loop) {
    return (raw % count) + 1;
  }
  return Math.min(count, Math.max(1, raw + 1));
}

/** 根据 manifest 与局部秒数拼出该帧的 file:// URL（图像直接返回自身 URL）。 */
export function frameUrlForTime(manifest, localSec = 0) {
  if (!manifest) return null;
  if (manifest.type === 'image') return manifest.url || (manifest.src ? pathToFileURL(path.resolve(manifest.src)).href : null);
  const idx = frameIndexForTime(manifest, localSec);
  if (idx <= 0) return null;
  const base = manifest.framesDirUrl
    || (manifest.framesDir ? pathToFileURL(path.resolve(manifest.framesDir)).href : null);
  if (!base) return null;
  const sep = base.endsWith('/') ? '' : '/';
  return `${base}${sep}${formatFrameFilename(idx)}`;
}

/** 规范化源文件本地路径（兼容 file:// URL 与相对路径）。 */
export function resolveSourcePath(src, projectDir = process.cwd()) {
  if (!src || typeof src !== 'string') {
    throw new Error('媒体条目的 src 必须是非空字符串');
  }
  const trimmed = src.trim();
  if (/^file:\/\//i.test(trimmed)) {
    return fileURLToPath(trimmed);
  }
  if (/^https?:\/\//i.test(trimmed)) {
    throw new Error(`media-prep 仅支持本地文件路径，不支持远程 URL：${trimmed}`);
  }
  return path.isAbsolute(trimmed) ? path.normalize(trimmed) : path.resolve(projectDir, trimmed);
}

/** 推断媒体类型（未显式传 type 时按后缀推断）。 */
function inferType(entry, absSrc) {
  if (entry.type === 'video' || entry.type === 'image') return entry.type;
  if (entry.type) {
    throw new Error(`媒体条目 "${entry.id}" 的 type 无效：${entry.type}（仅支持 'video' 或 'image'）`);
  }
  const ext = path.extname(absSrc).toLowerCase();
  if (IMAGE_EXTS.has(ext)) return 'image';
  if (VIDEO_EXTS.has(ext)) return 'video';
  throw new Error(`无法根据后缀推断媒体条目 "${entry.id}" 的类型（${ext || '无后缀'}），请显式指定 type: 'video' | 'image'`);
}

/** 轻量读取 PNG / JPEG 头尺寸（零子进程快路径），不支持或失败时返回 null。 */
export function probeImageHeaderSize(filePath) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const head = Buffer.alloc(65536);
    const bytes = fs.readSync(fd, head, 0, head.length, 0);
    if (bytes < 24) return null;

    // PNG: 8-byte signature + IHDR chunk (width @16, height @20, big-endian uint32)
    if (
      head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47
      && head[4] === 0x0d && head[5] === 0x0a && head[6] === 0x1a && head[7] === 0x0a
    ) {
      const w = head.readUInt32BE(16);
      const h = head.readUInt32BE(20);
      if (w > 0 && h > 0) return {width: w, height: h};
    }

    // JPEG: SOI (FF D8) + scan SOF0..SOF3/SOF5..SOF7/SOF9..SOF11/SOF13..SOF15 markers
    if (head[0] === 0xff && head[1] === 0xd8) {
      let off = 2;
      while (off + 9 < bytes) {
        if (head[off] !== 0xff) break;
        while (off < bytes && head[off] === 0xff) off++;
        if (off >= bytes) break;
        const marker = head[off++];
        if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
          continue;
        }
        if (off + 2 > bytes) break;
        const len = head.readUInt16BE(off);
        if (len < 2 || off + len > bytes) break;
        const isSof = (marker >= 0xc0 && marker <= 0xc3)
          || (marker >= 0xc5 && marker <= 0xc7)
          || (marker >= 0xc9 && marker <= 0xcb)
          || (marker >= 0xcd && marker <= 0xcf);
        if (isSof && off + 7 <= bytes) {
          const h = head.readUInt16BE(off + 3);
          const w = head.readUInt16BE(off + 5);
          if (w > 0 && h > 0) return {width: w, height: h};
        }
        off += len;
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
  }
}

/** 用 ffprobe 读取视频/图片流尺寸与时长。 */
export function probeMediaStream(filePath) {
  const out = execFileSync('ffprobe', [
    '-v', 'error',
    '-print_format', 'json',
    '-show_streams',
    '-show_format',
    filePath,
  ], {encoding: 'utf8', maxBuffer: 16 * 1024 * 1024});
  const parsed = JSON.parse(out);
  const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
  const v = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic)
    || streams.find((s) => s.codec_type === 'video');
  if (!v || !(v.width > 0 && v.height > 0)) {
    throw new Error(`媒体文件缺少有效视频/图像流：${filePath}`);
  }
  const dur = Number(v.duration) || Number(parsed.format?.duration) || 0;
  return {
    width: Number(v.width),
    height: Number(v.height),
    duration: Number.isFinite(dur) && dur > 0 ? dur : 0,
  };
}

/** 校验并规范化裁切参数（兼容 library/tools/talk/shots.mjs 的 {x, y, w, h} 格式）。 */
export function normalizeCrop(crop, srcWidth, srcHeight, id = '') {
  if (!crop) return null;
  if (typeof crop !== 'object') {
    throw new Error(`媒体条目 "${id}" 的 crop 必须是 {x, y, w, h} 对象`);
  }
  const x = Math.round(Number(crop.x ?? 0));
  const y = Math.round(Number(crop.y ?? 0));
  const w = Math.round(Number(crop.w));
  const h = Math.round(Number(crop.h));
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(h)) {
    throw new Error(`媒体条目 "${id}" 的 crop 参数包含非数字值：${JSON.stringify(crop)}`);
  }
  if (x < 0 || y < 0 || w <= 0 || h <= 0) {
    throw new Error(`媒体条目 "${id}" 的 crop 参数无效（需 x>=0, y>=0, w>0, h>0）：${JSON.stringify(crop)}`);
  }
  if (srcWidth > 0 && srcHeight > 0 && (x + w > srcWidth || y + h > srcHeight)) {
    throw new Error(
      `媒体条目 "${id}" 的 crop (${x},${y},${w}×${h}) 超出源视频尺寸 (${srcWidth}×${srcHeight})`,
    );
  }
  return {x, y, w, h};
}

/** 按源文件大小、修改时间与抽帧参数计算确定性缓存哈希。 */
export function computeMediaCacheHash(stat, params) {
  const payload = JSON.stringify({
    v: CACHE_VERSION,
    size: stat.size,
    mtimeMs: Math.round(stat.mtimeMs),
    ...params,
  });
  return crypto.createHash('sha256').update(payload).digest('hex').slice(0, 12);
}

function sanitizeId(id) {
  const s = String(id || '').trim();
  if (!s) throw new Error('媒体条目缺少 id');
  return s.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 64) || 'media';
}

function validateCachedVideo(framesDir, expectedHash) {
  const manifestPath = path.join(framesDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) return null;
  try {
    const saved = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (!saved || saved.version !== CACHE_VERSION || saved.hash !== expectedHash) return null;
    if (!(saved.count > 0 && saved.fps > 0 && saved.width > 0 && saved.height > 0)) return null;
    const firstFrame = path.join(framesDir, formatFrameFilename(1));
    const lastFrame = path.join(framesDir, formatFrameFilename(saved.count));
    if (!fs.existsSync(firstFrame) || !fs.existsSync(lastFrame)) return null;
    return {
      ...saved,
      framesDir,
      framesDirUrl: pathToFileURL(framesDir).href,
      cached: true,
    };
  } catch {
    return null;
  }
}

/** 处理单条图像素材。 */
function prepareImageEntry(entry, absSrc) {
  const headerSize = probeImageHeaderSize(absSrc);
  const dims = headerSize || probeMediaStream(absSrc);
  return {
    version: CACHE_VERSION,
    id: entry.id,
    type: 'image',
    src: absSrc,
    url: pathToFileURL(absSrc).href,
    width: dims.width,
    height: dims.height,
    cached: true,
  };
}

/** 处理单条视频素材：检查缓存哈希，未命中则调用 ffmpeg 确定性抽帧。 */
function prepareVideoEntry(entry, absSrc, {cacheRoot, defaultFps, defaultMaxWidth, force}) {
  const stat = fs.statSync(absSrc);
  const fps = entry.fps === undefined || entry.fps === null ? defaultFps : Number(entry.fps);
  if (!Number.isFinite(fps) || fps <= 0 || fps > 120) {
    throw new Error(`媒体条目 "${entry.id}" 的 fps 必须在 (0, 120] 之间：${entry.fps}`);
  }
  const trimStart = entry.trimStart === undefined || entry.trimStart === null ? 0 : Number(entry.trimStart);
  if (!Number.isFinite(trimStart) || trimStart < 0) {
    throw new Error(`媒体条目 "${entry.id}" 的 trimStart 必须 >= 0：${entry.trimStart}`);
  }
  const trimEnd = entry.trimEnd === undefined || entry.trimEnd === null ? null : Number(entry.trimEnd);
  if (trimEnd !== null && (!Number.isFinite(trimEnd) || trimEnd <= trimStart)) {
    throw new Error(`媒体条目 "${entry.id}" 的 trimEnd (${trimEnd}) 必须大于 trimStart (${trimStart})`);
  }
  const maxWidth = entry.maxWidth === undefined ? defaultMaxWidth : (entry.maxWidth === null ? 0 : Number(entry.maxWidth));
  if (!Number.isFinite(maxWidth) || maxWidth < 0) {
    throw new Error(`媒体条目 "${entry.id}" 的 maxWidth 必须 >= 0 或 null：${entry.maxWidth}`);
  }
  const quality = entry.quality === undefined || entry.quality === null ? DEFAULT_JPEG_QUALITY : Number(entry.quality);
  if (!Number.isFinite(quality) || quality < 1 || quality > 31) {
    throw new Error(`媒体条目 "${entry.id}" 的 quality 必须在 [1, 31] 之间：${entry.quality}`);
  }
  const loop = Boolean(entry.loop);

  // 先用源参数估算哈希：为了在 crop 合法性校验前也能校验尺寸，若存在 crop 先做 ffprobe
  let srcMeta = null;
  const ensureProbe = () => {
    if (!srcMeta) srcMeta = probeMediaStream(absSrc);
    return srcMeta;
  };
  let crop = null;
  if (entry.crop) {
    const meta = ensureProbe();
    crop = normalizeCrop(entry.crop, meta.width, meta.height, entry.id);
  }

  const hash = computeMediaCacheHash(stat, {
    id: entry.id,
    fps,
    trimStart,
    trimEnd,
    crop,
    maxWidth,
    quality,
  });

  const safeId = sanitizeId(entry.id);
  const framesDir = path.join(cacheRoot, `${safeId}-${hash}`);

  if (!force) {
    const hit = validateCachedVideo(framesDir, hash);
    if (hit) {
      // loop 属于播放策略，不改变抽帧产物，但返回值应实时反映当前 entry.loop
      return {...hit, id: entry.id, src: absSrc, loop, cached: true};
    }
  }

  const meta = ensureProbe();
  if (meta.duration > 0 && trimStart >= meta.duration) {
    throw new Error(`媒体条目 "${entry.id}" 的 trimStart (${trimStart}s) 超出视频时长 (${meta.duration}s)`);
  }

  fs.mkdirSync(cacheRoot, {recursive: true});
  const tmpDir = path.join(cacheRoot, `.${safeId}-${hash}.tmp-${process.pid}-${Date.now()}`);
  fs.mkdirSync(tmpDir, {recursive: true});

  try {
    const vf = [];
    if (crop) {
      vf.push(`crop=${crop.w}:${crop.h}:${crop.x}:${crop.y}`);
    }
    if (maxWidth > 0) {
      vf.push(`scale='min(iw,${Math.round(maxWidth)})':-2:flags=lanczos`);
    }
    vf.push(`fps=${fps}`);
    vf.push('setsar=1');

    const ffArgs = ['-hide_banner', '-loglevel', 'error', '-y', '-i', absSrc];
    if (trimStart > 0) ffArgs.push('-ss', String(trimStart));
    if (trimEnd !== null) ffArgs.push('-t', String(round(trimEnd - trimStart, 6)));
    ffArgs.push(
      '-map', '0:v:0',
      '-an',
      '-vf', vf.join(','),
      '-start_number', '1',
      '-q:v', String(Math.round(quality)),
      path.join(tmpDir, 'f_%06d.jpg'),
    );

    const res = spawnSync('ffmpeg', ffArgs, {encoding: 'utf8', maxBuffer: 32 * 1024 * 1024});
    if (res.status !== 0) {
      throw new Error(`ffmpeg 抽帧失败（${entry.id}）：${(res.stderr || '').trim().slice(-600)}`);
    }

    const frameFiles = fs.readdirSync(tmpDir)
      .filter((f) => /^f_\d{6}\.jpg$/.test(f))
      .sort();
    const count = frameFiles.length;
    if (count === 0) {
      throw new Error(`ffmpeg 抽帧后未生成任何帧（${entry.id}，src=${absSrc}）`);
    }

    const firstFramePath = path.join(tmpDir, frameFiles[0]);
    const outDims = probeImageHeaderSize(firstFramePath) || probeMediaStream(firstFramePath);
    const duration = round(count / fps, 6);

    const manifest = {
      version: CACHE_VERSION,
      hash,
      id: entry.id,
      type: 'video',
      src: absSrc,
      fps,
      count,
      duration,
      width: outDims.width,
      height: outDims.height,
      sourceWidth: meta.width,
      sourceHeight: meta.height,
      loop,
      trimStart,
      trimEnd,
      crop,
      maxWidth,
      quality,
      framePattern: 'f_%06d.jpg',
      framesDir,
      framesDirUrl: pathToFileURL(framesDir).href,
    };

    fs.writeFileSync(path.join(tmpDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    if (fs.existsSync(framesDir)) {
      fs.rmSync(framesDir, {recursive: true, force: true});
    }
    fs.renameSync(tmpDir, framesDir);

    return {...manifest, cached: false};
  } catch (err) {
    try { fs.rmSync(tmpDir, {recursive: true, force: true}); } catch { /* ignore */ }
    throw err;
  }
}

/**
 * 批量预准备媒体素材（图片校验尺寸 + 视频确定性抽帧缓存）。
 *
 * @param {Array<object>} entries 媒体声明列表 [{id, type, src, fps?, trimStart?, trimEnd?, crop?, loop?, maxWidth?}]
 * @param {object} [opts]
 * @param {string} [opts.projectDir] 相对路径解析基准目录（默认 cwd）
 * @param {string} [opts.cacheRoot] 帧缓存根目录（默认 <projectDir>/.media-cache）
 * @param {number} [opts.defaultFps] 视频默认抽帧帧率（默认 30）
 * @param {number} [opts.defaultMaxWidth] 视频默认最大宽度（默认 1280，0 不缩放）
 * @param {boolean} [opts.force] 忽略已有缓存强制重抽
 */
export function prepareMediaFrames(entries, opts = {}) {
  if (!Array.isArray(entries)) {
    throw new Error('prepareMediaFrames 的 entries 必须是数组');
  }
  const projectDir = path.resolve(opts.projectDir || process.cwd());
  const cacheRoot = path.resolve(opts.cacheRoot || path.join(projectDir, '.media-cache'));
  const defaultFps = opts.defaultFps ?? DEFAULT_FPS;
  const defaultMaxWidth = opts.defaultMaxWidth ?? DEFAULT_MAX_WIDTH;
  const force = Boolean(opts.force);

  const items = {};
  const list = [];
  const seen = new Set();

  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') {
      throw new Error('媒体条目必须是对象');
    }
    const id = String(entry.id || '').trim();
    if (!id) throw new Error(`媒体条目缺少 id：${JSON.stringify(entry)}`);
    if (seen.has(id)) throw new Error(`媒体条目 id 重复：${id}`);
    seen.add(id);

    const absSrc = resolveSourcePath(entry.src, projectDir);
    if (!fs.existsSync(absSrc) || !fs.statSync(absSrc).isFile()) {
      throw new Error(`找不到媒体文件（${id}）：${absSrc}`);
    }

    const type = inferType({...entry, id}, absSrc);
    const prepared = type === 'image'
      ? prepareImageEntry({...entry, id}, absSrc)
      : prepareVideoEntry({...entry, id}, absSrc, {cacheRoot, defaultFps, defaultMaxWidth, force});

    items[id] = prepared;
    list.push(prepared);
  }

  return {
    version: CACHE_VERSION,
    projectDir,
    cacheRoot,
    items,
    entries: list,
  };
}

/** 从 JSON 文件读取媒体声明数组（支持直接数组或 {media: [...]} / {entries: [...]}）。 */
export function loadMediaSpecFile(specPath) {
  const abs = path.resolve(specPath);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    throw new Error(`找不到媒体声明文件：${abs}`);
  }
  const parsed = JSON.parse(fs.readFileSync(abs, 'utf8'));
  if (Array.isArray(parsed)) return {entries: parsed, baseDir: path.dirname(abs)};
  if (Array.isArray(parsed?.media)) return {entries: parsed.media, baseDir: path.dirname(abs)};
  if (Array.isArray(parsed?.entries)) return {entries: parsed.entries, baseDir: path.dirname(abs)};
  throw new Error(`媒体声明文件格式无效（需为数组或含 media/entries 数组的对象）：${abs}`);
}

if (isMain(import.meta.url)) {
  const argv = process.argv.slice(2);
  if (!argv.length || argv.includes('-h') || argv.includes('--help')) {
    console.log('用法：node library/tools/media-prep.mjs <media.json> [--project <dir>] [--cache <dir>] [--fps 30] [--force]');
    process.exit(argv.length ? 0 : 1);
  }
  let specFile = null;
  let projectDir = null;
  let cacheRoot = null;
  let defaultFps = DEFAULT_FPS;
  let force = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--project') projectDir = argv[++i];
    else if (a === '--cache') cacheRoot = argv[++i];
    else if (a === '--fps') defaultFps = Number(argv[++i]);
    else if (a === '--force') force = true;
    else if (!a.startsWith('-') && !specFile) specFile = a;
    else {
      console.error(`[media-prep] 未知参数：${a}`);
      process.exit(1);
    }
  }
  try {
    const {entries, baseDir} = loadMediaSpecFile(specFile);
    const res = prepareMediaFrames(entries, {
      projectDir: projectDir || baseDir,
      cacheRoot: cacheRoot || undefined,
      defaultFps,
      force,
    });
    console.log(`[media-prep] 完成 ${res.entries.length} 项媒体准备（缓存目录：${res.cacheRoot}）：`);
    for (const item of res.entries) {
      if (item.type === 'video') {
        console.log(`  - ${item.id} [video] ${item.width}×${item.height} ${item.fps}fps ${item.count}帧 (${item.duration}s) ${item.cached ? '命中缓存' : '已抽帧'}`);
      } else {
        console.log(`  - ${item.id} [image] ${item.width}×${item.height}`);
      }
    }
  } catch (err) {
    console.error(`[media-prep] ERROR ${err.message}`);
    process.exit(1);
  }
}
