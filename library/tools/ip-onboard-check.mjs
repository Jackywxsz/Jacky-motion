#!/usr/bin/env node
/**
 * MotionCool 2.0 自定义 IP 资产一键自检工具（library/tools/ip-onboard-check.mjs）
 *
 * 零外部 npm 依赖（Node 22+ 原生 zlib 解码 PNG），自动校验 custom IP 目录的：
 *   1. 模式与文件完整性（sprite / rig / clips）
 *   2. 清单 Schema 合规性（rig.json / clips-manifest.json）
 *   3. 真实透明通道（含 Alpha 且非实心不透明背景方块）
 *   4. 零脏 RGB（完全透明像素 alpha === 0 的非零 RGB 残留比例）
 *   5. 零紫边 / 品红残留（边缘像素品红溢出比例）
 *   6. 分辨率与裁剪紧凑度建议（WARN，--strict 时作为门禁拦错）
 *
 * 用法：
 *   node library/tools/ip-onboard-check.mjs [--dir] <ipDir> [--mode auto|sprite|rig|clips] [--strict] [--json [<report.json>]]
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {fileURLToPath} from 'node:url';

export const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export const DEFAULT_THRESHOLDS = Object.freeze({
  MIN_TRANSPARENT_RATIO: 0.01,
  MIN_OPAQUE_RATIO: 0.01,
  MAX_DIRTY_RGB_PCT: 0.5,
  MAX_MAGENTA_FRINGE_PCT: 1.5,
  MAGENTA_EXCESS_MIN: 35,
  MAGENTA_RB_MIN: 120,
  MAGENTA_B_TO_R_MIN: 0.65,
  MIN_RECOMMENDED_HEIGHT: 200,
  MIN_RECOMMENDED_FG_HEIGHT_RATIO: 0.4,
});

const USAGE = `用法：
  node library/tools/ip-onboard-check.mjs [--dir] <ipDir> [--mode auto|sprite|rig|clips] [--strict] [--json [<report.json>]]`;

function round(n, digits = 3) {
  const f = 10 ** digits;
  return Math.round((Number(n) || 0) * f) / f;
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * 纯 Node PNG 解码器（支持 8/16-bit、ColorType 0/2/3/4/6、tRNS 块与 Filter 0–4，输出 RGBA Uint8Array）。
 */
export function decodePng(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 33) {
    throw new Error('文件过小，不是合法 PNG');
  }
  if (!buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('PNG 文件头签名无效');
  }

  let offset = 8;
  let ihdr = null;
  let plte = null;
  let trns = null;
  const idatParts = [];

  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > buf.length) {
      throw new Error(`PNG 块 ${type} 长度越界`);
    }
    const chunk = buf.subarray(dataStart, dataEnd);
    if (type === 'IHDR') {
      if (length !== 13) throw new Error('IHDR 块长度异常');
      ihdr = {
        width: chunk.readUInt32BE(0),
        height: chunk.readUInt32BE(4),
        bitDepth: chunk[8],
        colorType: chunk[9],
        compression: chunk[10],
        filter: chunk[11],
        interlace: chunk[12],
      };
    } else if (type === 'PLTE') {
      plte = chunk;
    } else if (type === 'tRNS') {
      trns = chunk;
    } else if (type === 'IDAT') {
      idatParts.push(chunk);
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4;
  }

  if (!ihdr) throw new Error('缺少 IHDR 块');
  if (ihdr.width <= 0 || ihdr.height <= 0) throw new Error('PNG 宽高非法');
  if (ihdr.interlace !== 0) throw new Error('暂不支持隔行交错 PNG（请重新导出非隔行 PNG）');
  if (ihdr.bitDepth !== 8 && ihdr.bitDepth !== 16) {
    throw new Error(`暂不支持 ${ihdr.bitDepth}-bit PNG（请导出 8-bit RGBA PNG）`);
  }

  const channelsMap = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4};
  const channels = channelsMap[ihdr.colorType];
  if (!channels) throw new Error(`不支持的 PNG colorType=${ihdr.colorType}`);

  const bytesPerSample = ihdr.bitDepth === 16 ? 2 : 1;
  const bpp = channels * bytesPerSample;
  const stride = ihdr.width * bpp;
  const inflated = zlib.inflateSync(Buffer.concat(idatParts));
  const expectedLen = ihdr.height * (stride + 1);
  if (inflated.length < expectedLen) {
    throw new Error(`PNG 解压数据不足（期望 ${expectedLen}，实际 ${inflated.length}）`);
  }

  const raw = new Uint8Array(ihdr.height * stride);
  for (let y = 0; y < ihdr.height; y++) {
    const filterType = inflated[y * (stride + 1)];
    const srcOff = y * (stride + 1) + 1;
    const dstOff = y * stride;
    for (let x = 0; x < stride; x++) {
      const f = inflated[srcOff + x];
      const a = x >= bpp ? raw[dstOff + x - bpp] : 0;
      const b = y > 0 ? raw[dstOff - stride + x] : 0;
      const c = (x >= bpp && y > 0) ? raw[dstOff - stride + x - bpp] : 0;
      let val;
      if (filterType === 0) val = f;
      else if (filterType === 1) val = (f + a) & 0xff;
      else if (filterType === 2) val = (f + b) & 0xff;
      else if (filterType === 3) val = (f + ((a + b) >> 1)) & 0xff;
      else if (filterType === 4) val = (f + paethPredictor(a, b, c)) & 0xff;
      else throw new Error(`不支持的 PNG 行滤镜类型 ${filterType}`);
      raw[dstOff + x] = val;
    }
  }

  const rgba = new Uint8Array(ihdr.width * ihdr.height * 4);
  const hasAlphaChannel = ihdr.colorType === 4 || ihdr.colorType === 6 || Boolean(trns);
  const trnsGray = (ihdr.colorType === 0 && trns && trns.length >= 2) ? trns.readUInt16BE(0) : -1;
  const trnsRgb = (ihdr.colorType === 2 && trns && trns.length >= 6)
    ? [trns.readUInt16BE(0), trns.readUInt16BE(2), trns.readUInt16BE(4)]
    : null;

  for (let y = 0; y < ihdr.height; y++) {
    for (let x = 0; x < ihdr.width; x++) {
      const i = y * stride + x * bpp;
      const o = (y * ihdr.width + x) * 4;
      if (ihdr.colorType === 6) {
        rgba[o] = raw[i];
        rgba[o + 1] = raw[i + bytesPerSample];
        rgba[o + 2] = raw[i + bytesPerSample * 2];
        rgba[o + 3] = raw[i + bytesPerSample * 3];
      } else if (ihdr.colorType === 4) {
        const g = raw[i];
        rgba[o] = g;
        rgba[o + 1] = g;
        rgba[o + 2] = g;
        rgba[o + 3] = raw[i + bytesPerSample];
      } else if (ihdr.colorType === 2) {
        const r = raw[i];
        const g = raw[i + bytesPerSample];
        const b = raw[i + bytesPerSample * 2];
        rgba[o] = r;
        rgba[o + 1] = g;
        rgba[o + 2] = b;
        const hitTrns = trnsRgb && r === (trnsRgb[0] & 0xff) && g === (trnsRgb[1] & 0xff) && b === (trnsRgb[2] & 0xff);
        rgba[o + 3] = hitTrns ? 0 : 255;
      } else if (ihdr.colorType === 0) {
        const g = raw[i];
        rgba[o] = g;
        rgba[o + 1] = g;
        rgba[o + 2] = g;
        rgba[o + 3] = (trnsGray >= 0 && g === (trnsGray & 0xff)) ? 0 : 255;
      } else if (ihdr.colorType === 3) {
        const idx = raw[i];
        const pOff = idx * 3;
        rgba[o] = plte && pOff + 2 < plte.length ? plte[pOff] : 0;
        rgba[o + 1] = plte && pOff + 2 < plte.length ? plte[pOff + 1] : 0;
        rgba[o + 2] = plte && pOff + 2 < plte.length ? plte[pOff + 2] : 0;
        rgba[o + 3] = trns && idx < trns.length ? trns[idx] : 255;
      }
    }
  }

  return {
    width: ihdr.width,
    height: ihdr.height,
    bitDepth: ihdr.bitDepth,
    colorType: ihdr.colorType,
    hasAlphaChannel,
    rgba,
  };
}

/**
 * 审计单张 PNG 缓冲区的透明通道、脏 RGB、紫边品红残留与有效裁切比例。
 */
export function auditPngBuffer(buf, opts = {}) {
  const th = {...DEFAULT_THRESHOLDS, ...(opts.thresholds || {})};
  const img = decodePng(buf);
  const {width, height, rgba, hasAlphaChannel, bitDepth, colorType} = img;
  const totalPixels = width * height;

  let transparentCount = 0;
  let opaqueCount = 0;
  let dirtyRgbCount = 0;
  let edgePixelCount = 0;
  let magentaFringeCount = 0;

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  const isTransparent = (x, y) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return true;
    return rgba[(y * width + x) * 4 + 3] <= 2;
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const r = rgba[o];
      const g = rgba[o + 1];
      const b = rgba[o + 2];
      const a = rgba[o + 3];

      if (a <= 2) {
        transparentCount++;
        if (a === 0 && (r > 0 || g > 0 || b > 0)) dirtyRgbCount++;
        continue;
      }

      if (a >= 240) opaqueCount++;
      if (a >= 16) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }

      // 半透明边缘像素 或 与透明区相邻的 1px 外轮廓像素，检测品红/紫边色溢
      const isSemiEdge = a >= 8 && a <= 245;
      const isOutlineEdge = a > 245 && (
        isTransparent(x - 1, y) || isTransparent(x + 1, y)
        || isTransparent(x, y - 1) || isTransparent(x, y + 1)
      );
      if (isSemiEdge || isOutlineEdge) {
        edgePixelCount++;
        const magentaExcess = Math.min(r, b) - g;
        const bToR = b / Math.max(1, r);
        if (
          magentaExcess > th.MAGENTA_EXCESS_MIN
          && r > th.MAGENTA_RB_MIN
          && b > th.MAGENTA_RB_MIN
          && b >= g + th.MAGENTA_EXCESS_MIN
          && bToR > th.MAGENTA_B_TO_R_MIN
        ) {
          magentaFringeCount++;
        }
      }
    }
  }

  const transparentRatio = transparentCount / totalPixels;
  const opaqueRatio = opaqueCount / totalPixels;
  const dirtyRgbPct = transparentCount > 0 ? (dirtyRgbCount / transparentCount) * 100 : 0;
  const magentaFringePct = edgePixelCount > 0 ? (magentaFringeCount / edgePixelCount) * 100 : 0;
  const fgWidth = maxX >= minX ? maxX - minX + 1 : 0;
  const fgHeight = maxY >= minY ? maxY - minY + 1 : 0;
  const fgWidthRatio = fgWidth / width;
  const fgHeightRatio = fgHeight / height;

  const errors = [];
  const warnings = [];

  if (!hasAlphaChannel) {
    errors.push(`缺少 Alpha 透明通道（colorType=${colorType}，请导出 8-bit RGBA 透明底 PNG）`);
  } else if (transparentRatio < th.MIN_TRANSPARENT_RATIO) {
    errors.push(`透明像素占比仅 ${round(transparentRatio * 100, 2)}%（< ${round(th.MIN_TRANSPARENT_RATIO * 100, 1)}%），疑似未抠底的实心背景图`);
  }

  if (opaqueRatio < th.MIN_OPAQUE_RATIO && fgHeight === 0) {
    errors.push('有效前景像素为空（空白透明画布）');
  }

  if (dirtyRgbPct > th.MAX_DIRTY_RGB_PCT) {
    errors.push(`透明区脏 RGB 占比 ${round(dirtyRgbPct, 2)}% > ${th.MAX_DIRTY_RGB_PCT}%（alpha=0 处请将 RGB 归零防缩放毛边）`);
  }

  if (magentaFringePct > th.MAX_MAGENTA_FRINGE_PCT) {
    errors.push(`边缘紫边/品红残留 ${round(magentaFringePct, 2)}% > ${th.MAX_MAGENTA_FRINGE_PCT}%（请执行品红 despill 或改中性灰底 + BiRefNet-matting）`);
  }

  if (!opts.skipSizeWarnings) {
    if (height < th.MIN_RECOMMENDED_HEIGHT) {
      warnings.push(`分辨率偏低（${width}×${height}，建议角色高度 >= ${th.MIN_RECOMMENDED_HEIGHT}px）`);
    }
    if (fgHeight > 0 && fgHeightRatio < th.MIN_RECOMMENDED_FG_HEIGHT_RATIO) {
      warnings.push(`四周透明留白过大（前景高度占比仅 ${round(fgHeightRatio * 100, 1)}% < ${round(th.MIN_RECOMMENDED_FG_HEIGHT_RATIO * 100, 0)}%，建议紧贴轮廓留 4%–8% 边距）`);
    }
  }

  return {
    passed: errors.length === 0,
    width,
    height,
    bitDepth,
    colorType,
    hasAlphaChannel,
    metrics: {
      transparentRatio: round(transparentRatio, 4),
      opaqueRatio: round(opaqueRatio, 4),
      dirtyRgbCount,
      dirtyRgbPct: round(dirtyRgbPct, 3),
      edgePixelCount,
      magentaFringeCount,
      magentaFringePct: round(magentaFringePct, 3),
      fgWidthRatio: round(fgWidthRatio, 3),
      fgHeightRatio: round(fgHeightRatio, 3),
    },
    errors,
    warnings,
  };
}

export function auditPngFile(filePath, opts = {}) {
  const abs = path.resolve(filePath);
  if (!fs.existsSync(abs)) {
    return {
      file: abs,
      exists: false,
      passed: false,
      errors: [`文件不存在：${abs}`],
      warnings: [],
    };
  }
  try {
    const res = auditPngBuffer(fs.readFileSync(abs), opts);
    return {file: abs, exists: true, ...res};
  } catch (err) {
    return {
      file: abs,
      exists: true,
      passed: false,
      errors: [`PNG 解析失败：${err.message}`],
      warnings: [],
    };
  }
}

/** 校验 rig.json（兼容 v1 与 v2 橡皮管木偶）。 */
export function validateRigSchema(rig, ipDir) {
  const errors = [];
  const warnings = [];
  const pngTargets = [];

  if (!rig || typeof rig !== 'object') {
    return {errors: ['rig.json 根结构必须为 JSON 对象'], warnings, pngTargets};
  }

  if (rig.schema && rig.schema !== 'motioncool.puppet-2d/1') {
    warnings.push(`rig.json schema="${rig.schema}" 非标准 "motioncool.puppet-2d/1"`);
  }

  const sp = rig.space;
  if (!sp || !(Number(sp.w) > 0) || !(Number(sp.h) > 0)) {
    errors.push('rig.json 缺少合法的 space.w / space.h');
  }
  if (!sp || !Array.isArray(sp.foot) || sp.foot.length !== 2) {
    errors.push('rig.json 缺少 space.foot [x, y] 脚底锚点');
  }
  if (sp && sp.ref) {
    const refPath = path.join(ipDir, sp.ref);
    if (!fs.existsSync(refPath)) {
      errors.push(`rig.json space.ref 引用的立绘不存在：${sp.ref}`);
    } else {
      pngTargets.push({rel: sp.ref, abs: refPath, role: 'rig-ref', skipSizeWarnings: false});
    }
  }

  const isV2 = Number(rig.rigVersion) >= 2;
  if (isV2) {
    const jl = rig.jointLimits;
    if (!jl || typeof jl !== 'object') {
      errors.push('rigVersion>=2 缺少 jointLimits 关节极限约束');
    } else {
      for (const k of ['shoulder', 'elbow', 'hipFront', 'head']) {
        if (!Array.isArray(jl[k]) || jl[k].length !== 2 || !(jl[k][0] < jl[k][1])) {
          errors.push(`rig.json jointLimits.${k} 需为升序二元数组 [min, max]`);
        }
      }
    }
    const limbs = rig.limbs;
    if (!limbs || limbs.mode !== 'rubber-hose') {
      errors.push('rigVersion>=2 需配置 limbs.mode = "rubber-hose"');
    } else {
      if (!limbs.arm || !Array.isArray(limbs.arm.shoulderL) || !Array.isArray(limbs.arm.shoulderR)) {
        errors.push('rig.json limbs.arm 缺少 shoulderL / shoulderR 坐标');
      }
      if (!limbs.leg || !Array.isArray(limbs.leg.hipL) || !Array.isArray(limbs.leg.hipR)) {
        errors.push('rig.json limbs.leg 缺少 hipL / hipR 坐标');
      }
    }
  }

  if (!rig.parts || typeof rig.parts !== 'object' || Object.keys(rig.parts).length === 0) {
    errors.push('rig.json 缺少 parts 分件表');
  } else {
    for (const reqPart of ['torso', 'head']) {
      if (!rig.parts[reqPart]) errors.push(`rig.json parts 缺少必需分件 "${reqPart}"`);
    }
    for (const [name, p] of Object.entries(rig.parts)) {
      if (!p || typeof p !== 'object') {
        errors.push(`rig.json parts.${name} 结构非法`);
        continue;
      }
      if (!Number.isFinite(Number(p.z))) errors.push(`rig.json parts.${name} 缺少数字 z 序`);
      if (!Array.isArray(p.pivot) || p.pivot.length !== 2) {
        errors.push(`rig.json parts.${name} 缺少 pivot [x, y]`);
      }
      const isRubberLimb = isV2 && p.renderMode === 'rubber-hose';
      if (p.src) {
        const partAbs = path.join(ipDir, p.src);
        if (!fs.existsSync(partAbs)) {
          if (isRubberLimb) {
            warnings.push(`橡皮管部件 ${name} 的备用位图不存在（运行时走代码绘制）：${p.src}`);
          } else {
            errors.push(`rig.json parts.${name}.src 文件不存在：${p.src}`);
          }
        } else {
          // 单独分件（如头饰/躯干）高度可小于全身标准，跳过全身裁切高度警告
          pngTargets.push({rel: p.src, abs: partAbs, role: `part:${name}`, skipSizeWarnings: true});
        }
      } else if (!isRubberLimb) {
        errors.push(`rig.json parts.${name} 缺少 src 路径`);
      }
    }
  }

  return {errors, warnings, pngTargets};
}

/** 校验 clips-manifest.json（12fps 闭环序列帧动作库）。 */
export function validateClipsManifestSchema(manifest, ipDir, {maxFramesPerClip = Infinity} = {}) {
  const errors = [];
  const warnings = [];
  const pngTargets = [];

  if (!manifest || typeof manifest !== 'object') {
    return {errors: ['clips-manifest.json 根结构必须为 JSON 对象'], warnings, pngTargets};
  }
  if (!(Number(manifest.schemaVersion) >= 1)) {
    errors.push('clips-manifest.json 缺少 schemaVersion (>= 1)');
  }
  if (!(Number(manifest.fps) > 0)) {
    errors.push('clips-manifest.json 缺少有效 fps (> 0)');
  }
  if (!(Number(manifest.width) > 0) || !(Number(manifest.height) > 0)) {
    errors.push('clips-manifest.json 缺少有效 width / height');
  }
  const anc = manifest.anchor;
  if (!anc || typeof anc.x !== 'number' || typeof anc.y !== 'number' || anc.x < 0 || anc.x > 1 || anc.y < 0 || anc.y > 1) {
    errors.push('clips-manifest.json 缺少合法 anchor {x, y}（范围 0..1）');
  }

  if (!manifest.clips || typeof manifest.clips !== 'object' || Object.keys(manifest.clips).length === 0) {
    errors.push('clips-manifest.json 缺少非空 clips 动作字典');
  } else {
    for (const [actionName, clip] of Object.entries(manifest.clips)) {
      if (!clip || typeof clip !== 'object') {
        errors.push(`clips.${actionName} 结构非法`);
        continue;
      }
      if (!Array.isArray(clip.frames) || clip.frames.length === 0) {
        errors.push(`clips.${actionName} 缺少非空 frames 数组`);
        continue;
      }
      if (Number(clip.frameCount) !== clip.frames.length) {
        errors.push(`clips.${actionName} frameCount=${clip.frameCount} 与 frames.length=${clip.frames.length} 不一致`);
      }
      const total = clip.frames.length;
      const limit = Number.isFinite(maxFramesPerClip) && maxFramesPerClip > 0 ? Math.min(total, maxFramesPerClip) : total;
      for (let i = 0; i < total; i++) {
        const rel = clip.frames[i];
        const abs = path.join(ipDir, rel);
        if (!fs.existsSync(abs)) {
          errors.push(`clips.${actionName} 缺失帧文件：${rel}`);
          continue;
        }
        if (i < limit) {
          pngTargets.push({rel, abs, role: `clip:${actionName}#${i + 1}`, skipSizeWarnings: false});
        }
      }
    }
  }

  return {errors, warnings, pngTargets};
}

/**
 * 执行完整的自定义 IP 目录自检（支持 auto / sprite / rig / clips）。
 */
export function checkIpOnboardDir(ipDir, opts = {}) {
  const absDir = path.resolve(ipDir);
  if (!fs.existsSync(absDir) || !fs.statSync(absDir).isDirectory()) {
    throw new Error(`找不到有效的自定义 IP 目录：${absDir}`);
  }

  const requestedMode = String(opts.mode || 'auto').trim().toLowerCase();
  if (!['auto', 'sprite', 'rig', 'clips'].includes(requestedMode)) {
    throw new Error(`不支持的 --mode "${requestedMode}"，可选：auto | sprite | rig | clips`);
  }

  const rigPath = path.join(absDir, 'rig.json');
  const clipsPath = path.join(absDir, 'clips-manifest.json');
  const hasRig = fs.existsSync(rigPath);
  const hasClips = fs.existsSync(clipsPath);

  let detectedModes = [];
  if (requestedMode === 'auto') {
    if (hasRig) detectedModes.push('rig');
    if (hasClips) detectedModes.push('clips');
    if (detectedModes.length === 0) detectedModes.push('sprite');
  } else {
    detectedModes = [requestedMode];
  }

  const errors = [];
  const warnings = [];
  const targetMap = new Map();
  const addTarget = (t) => {
    const key = path.resolve(t.abs);
    if (!targetMap.has(key)) targetMap.set(key, t);
  };

  if (detectedModes.includes('rig')) {
    if (!hasRig) {
      errors.push('rig 模式缺少 rig.json');
    } else {
      try {
        const rig = JSON.parse(fs.readFileSync(rigPath, 'utf8'));
        const res = validateRigSchema(rig, absDir);
        errors.push(...res.errors);
        warnings.push(...res.warnings);
        for (const t of res.pngTargets) addTarget(t);
      } catch (err) {
        errors.push(`rig.json 解析失败：${err.message}`);
      }
    }
  }

  if (detectedModes.includes('clips')) {
    if (!hasClips) {
      errors.push('clips 模式缺少 clips-manifest.json');
    } else {
      try {
        const manifest = JSON.parse(fs.readFileSync(clipsPath, 'utf8'));
        const res = validateClipsManifestSchema(manifest, absDir, {maxFramesPerClip: opts.maxFramesPerClip});
        errors.push(...res.errors);
        warnings.push(...res.warnings);
        for (const t of res.pngTargets) addTarget(t);
      } catch (err) {
        errors.push(`clips-manifest.json 解析失败：${err.message}`);
      }
    }
  }

  if (detectedModes.includes('sprite')) {
    const standPath = path.join(absDir, 'stand.png');
    if (!fs.existsSync(standPath)) {
      errors.push('sprite 模式缺少必选基准站姿 stand.png');
    } else {
      addTarget({rel: 'stand.png', abs: standPath, role: 'stand', skipSizeWarnings: false});
    }
    for (const ent of fs.readdirSync(absDir, {withFileTypes: true})) {
      if (ent.isFile() && /\.png$/i.test(ent.name) && ent.name !== 'stand.png') {
        addTarget({rel: ent.name, abs: path.join(absDir, ent.name), role: 'pose', skipSizeWarnings: false});
      }
    }
  }

  const pngReports = [];
  for (const t of targetMap.values()) {
    const r = auditPngFile(t.abs, {
      thresholds: opts.thresholds,
      skipSizeWarnings: t.skipSizeWarnings,
    });
    const rel = t.rel || path.relative(absDir, t.abs);
    pngReports.push({
      rel,
      role: t.role,
      passed: r.passed,
      width: r.width || 0,
      height: r.height || 0,
      hasAlphaChannel: Boolean(r.hasAlphaChannel),
      metrics: r.metrics || null,
      errors: r.errors,
      warnings: r.warnings,
    });
    for (const e of r.errors) errors.push(`${rel}: ${e}`);
    for (const w of r.warnings) warnings.push(`${rel}: ${w}`);
  }

  const strict = Boolean(opts.strict);
  const passed = errors.length === 0 && (!strict || warnings.length === 0);

  return {
    tool: 'ip-onboard-check',
    schemaVersion: 1,
    dir: absDir,
    modes: detectedModes,
    strict,
    passed,
    checkedPngCount: pngReports.length,
    errorCount: errors.length,
    warningCount: warnings.length,
    errors,
    warnings,
    files: pngReports,
  };
}

export function formatCheckReport(report) {
  const lines = [];
  lines.push(`[ip-onboard-check] dir=${report.dir} | mode=${report.modes.join('+')} | PNG=${report.checkedPngCount}`);
  for (const f of report.files) {
    const tag = f.errors.length ? 'FAIL' : (f.warnings.length ? 'WARN' : 'PASS');
    const m = f.metrics;
    const stats = m
      ? `${f.width}×${f.height} alpha=${f.hasAlphaChannel ? 'yes' : 'no'} dirtyRGB=${m.dirtyRgbPct}% purple=${m.magentaFringePct}% fgH=${round(m.fgHeightRatio * 100, 1)}%`
      : 'unreadable';
    lines.push(`  [${tag}] ${f.rel} (${f.role}) | ${stats}`);
  }
  if (report.errors.length) {
    lines.push(`  待修复错误 (${report.errors.length}):`);
    for (const e of report.errors) lines.push(`    - ${e}`);
  }
  if (report.warnings.length) {
    lines.push(`  建议优化 (${report.warnings.length}):`);
    for (const w of report.warnings) lines.push(`    - ${w}`);
  }
  lines.push(report.passed ? '[ip-onboard-check] PASS 自定义 IP 资产校验通过' : '[ip-onboard-check] FAIL 自定义 IP 资产存在待修项');
  return lines.join('\n');
}

export function parseArgs(argv) {
  const opts = {
    dir: null,
    mode: 'auto',
    strict: false,
    jsonOut: null,
    jsonStdout: false,
    maxFramesPerClip: Infinity,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') opts.help = true;
    else if (a === '--dir') {
      if (i + 1 >= argv.length) throw new Error('参数 --dir 缺少值');
      opts.dir = argv[++i];
    } else if (a.startsWith('--dir=')) {
      opts.dir = a.slice('--dir='.length);
    } else if (a === '--mode') opts.mode = argv[++i];
    else if (a === '--strict') opts.strict = true;
    else if (a === '--max-frames-per-clip') opts.maxFramesPerClip = Number(argv[++i]) || Infinity;
    else if (a === '--json') {
      const next = argv[i + 1];
      if (next && !next.startsWith('-')) opts.jsonOut = argv[++i];
      else opts.jsonStdout = true;
    } else if (!a.startsWith('-') && !opts.dir) {
      opts.dir = a;
    } else {
      throw new Error(`未知参数：${a}`);
    }
  }
  return opts;
}

const isCliMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCliMain) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help || !opts.dir) {
      console.log(USAGE);
      process.exit(opts.help ? 0 : 1);
    }
    const report = checkIpOnboardDir(opts.dir, {
      mode: opts.mode,
      strict: opts.strict,
      maxFramesPerClip: opts.maxFramesPerClip,
    });
    if (opts.jsonOut) {
      const absOut = path.resolve(opts.jsonOut);
      fs.mkdirSync(path.dirname(absOut), {recursive: true});
      fs.writeFileSync(absOut, `${JSON.stringify(report, null, 2)}\n`);
    }
    if (opts.jsonStdout) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(formatCheckReport(report));
    }
    process.exitCode = report.passed ? 0 : 1;
  } catch (err) {
    console.error(`[ip-onboard-check] ERROR ${err.message}`);
    process.exitCode = 1;
  }
}
