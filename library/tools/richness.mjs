#!/usr/bin/env node
// 画面丰富度量化检查（借鉴 dashi-animationstyle/pipeline/丰富度检查.mjs，MIT）。
// 只读任意 MP4，自动排除底部字幕安全区（默认按 1080p 排除底部 170px）：
//   1. 每 every 秒（默认 2.5s）抽 1 帧，算相邻格灰度像素平均绝对差
//   2. 去掉首对后的平均差 >= 10（若总对数 < 2 则按全对平均判断）
//   3. 无 < 4 的死板相邻对
//   4. 最长连续近似静止时长 <= 2.0 秒（与 0.1s 前相比灰度差 <= 0.3 视作近似静止）
//
// 用法：
//   node tools/richness.mjs <video.mp4> [--every 2.5] [--sub 170] [--outdir <目录>] [--strict] [--warn-only] [--json]
//
// 产出：
//   <outdir>/richness_scan.png       每 2.5 秒一格的 5 列扫片拼图
//   <outdir>/richness_report.json    机器可读量化报告
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {defaultSubtitleHeightForSize, detectPresetBySize} from './format-presets.mjs';
import {isMain} from './talk/common.mjs';

export const THRESHOLDS = Object.freeze({
  MOVE: 0.3,
  FLAT: 4,
  RICH: 10,
  MAX_STILL_SECONDS: 2.0,
});

const USAGE = '用法：node tools/richness.mjs <video.mp4> [--every 2.5] [--sub 170] [--outdir <目录>] [--strict] [--warn-only] [--json]';

const round = (n, digits = 3) => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

/** 计算两帧等长灰度 Buffer 的平均像素绝对差（0–255）。 */
export function meanAbsDiff(a, b) {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let sum = 0;
  for (let i = 0; i < len; i++) sum += Math.abs(a[i] - b[i]);
  return sum / len;
}

/**
 * 纯计算内核：对灰度帧序列评估丰富度指标。
 * 既可由 checkRichness() 传入真实 ffmpeg 帧，也可由单元测试直接传入合成帧。
 */
export function evaluateRichness({
  frames,
  fps,
  duration,
  every = 2.5,
  thresholds = THRESHOLDS,
} = {}) {
  const th = {...THRESHOLDS, ...thresholds};
  const n = frames.length;
  if (n < 2 || !(duration > 0) || !(fps > 0)) {
    return {
      passed: false,
      reasons: ['有效视频帧数不足，无法计算画面丰富度'],
      thresholds: th,
      metrics: {
        frameCount: n,
        fps: round(fps || 0, 2),
        duration: round(duration || 0, 3),
        every,
        cellCount: 0,
        pairCount: 0,
        avgDiff: 0,
        avgDiffWithoutFirst: 0,
        firstPairExcluded: false,
        flatPairs: 0,
        movingRatio: 0,
        longestStillSeconds: round(duration || 0, 3),
        longestStillAt: 0,
      },
      cells: [],
      pairs: [],
      checks: {
        avgDiffWithoutFirst: {passed: false, actual: 0, min: th.RICH},
        flatPairs: {passed: false, actual: 0, max: 0, threshold: th.FLAT},
        longestStill: {passed: false, actual: round(duration || 0, 3), max: th.MAX_STILL_SECONDS},
      },
    };
  }

  // 1) 逐帧运动检测（与 0.1 秒前相比，兼顾 15fps 一拍二定格动画）
  const lag = Math.max(1, Math.round(fps / 10));
  let moving = 0;
  let run = 0;
  let longest = 0;
  let longestAtFrame = 0;
  const compared = Math.max(1, n - lag);
  for (let i = lag; i < n; i++) {
    if (meanAbsDiff(frames[i], frames[i - lag]) > th.MOVE) {
      moving++;
      run = 0;
    } else {
      run++;
      if (run > longest) {
        longest = run;
        longestAtFrame = i - run;
      }
    }
  }
  const movingRatio = moving / compared;
  const longestStillSeconds = longest / fps;
  const longestStillAt = Math.max(0, longestAtFrame / fps);

  // 2) 每 every 秒一格，计算相邻格灰度像素差
  const cells = [];
  for (let t = 0; t < duration - 0.05; t += every) {
    cells.push(round(t, 3));
  }
  if (cells.length === 0) cells.push(0);

  const pairs = [];
  let flatPairs = 0;
  for (let k = 1; k < cells.length; k++) {
    const idxCur = Math.min(n - 1, Math.round(cells[k] * fps));
    const idxPrev = Math.min(n - 1, Math.round(cells[k - 1] * fps));
    const d = meanAbsDiff(frames[idxCur], frames[idxPrev]);
    const isFlat = d < th.FLAT;
    if (isFlat) flatPairs++;
    pairs.push({
      index: k,
      from: cells[k - 1],
      to: cells[k],
      diff: round(d, 2),
      flat: isFlat,
    });
  }

  const avgDiff = pairs.length
    ? pairs.reduce((s, p) => s + p.diff, 0) / pairs.length
    : 0;
  const firstPairExcluded = pairs.length >= 2;
  const avgDiffWithoutFirst = firstPairExcluded
    ? pairs.slice(1).reduce((s, p) => s + p.diff, 0) / (pairs.length - 1)
    : avgDiff;

  const avgOk = pairs.length > 0 && avgDiffWithoutFirst >= th.RICH;
  const flatOk = pairs.length > 0 && flatPairs === 0;
  const stillOk = longestStillSeconds <= th.MAX_STILL_SECONDS;

  const reasons = [];
  if (pairs.length === 0) {
    reasons.push(`视频时长 ${duration.toFixed(2)}s 短于采样间隔 ${every}s，不足以形成相邻对比格`);
  } else {
    if (!avgOk) {
      reasons.push(
        `${firstPairExcluded ? '去掉首对后的平均差' : '相邻格平均差'} ${avgDiffWithoutFirst.toFixed(2)} < ${th.RICH}`,
      );
    }
    if (!flatOk) {
      const flatList = pairs.filter((p) => p.flat).map((p) => `${p.from.toFixed(1)}→${p.to.toFixed(1)}s(${p.diff})`).join('、');
      reasons.push(`存在 ${flatPairs} 对死板相邻格（像素差 < ${th.FLAT}）：${flatList}`);
    }
  }
  if (!stillOk) {
    reasons.push(`最长连续近似静止 ${longestStillSeconds.toFixed(2)}s > ${th.MAX_STILL_SECONDS.toFixed(1)}s（始于 ${longestStillAt.toFixed(2)}s）`);
  }

  const passed = reasons.length === 0;
  return {
    passed,
    reasons,
    thresholds: th,
    metrics: {
      frameCount: n,
      fps: round(fps, 2),
      duration: round(duration, 3),
      every,
      cellCount: cells.length,
      pairCount: pairs.length,
      avgDiff: round(avgDiff, 2),
      avgDiffWithoutFirst: round(avgDiffWithoutFirst, 2),
      firstPairExcluded,
      flatPairs,
      movingRatio: round(movingRatio, 4),
      longestStillSeconds: round(longestStillSeconds, 3),
      longestStillAt: round(longestStillAt, 3),
    },
    cells,
    pairs,
    checks: {
      avgDiffWithoutFirst: {passed: avgOk, actual: round(avgDiffWithoutFirst, 2), min: th.RICH},
      flatPairs: {passed: flatOk, actual: flatPairs, max: 0, threshold: th.FLAT},
      longestStill: {passed: stillOk, actual: round(longestStillSeconds, 3), max: th.MAX_STILL_SECONDS},
    },
  };
}

function probeVideo(mp4Path) {
  const durRaw = execFileSync('ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp4Path,
  ], {encoding: 'utf8'}).trim();
  const dimRaw = execFileSync('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', mp4Path,
  ], {encoding: 'utf8'}).trim();
  const duration = Number(durRaw);
  const [width, height] = dimRaw.split(',').map(Number);
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error(`ffprobe 无法读取有效视频信息：${mp4Path}`);
  }
  return {duration, width, height};
}

/**
 * 检查单个 MP4 的视觉丰富度，写出 richness_scan.png 与 richness_report.json。
 */
export function checkRichness(mp4Path, {
  every = 2.5,
  sub,
  outdir,
  thresholds = THRESHOLDS,
  writeFiles = true,
} = {}) {
  const absMp4 = path.resolve(mp4Path);
  if (!fs.existsSync(absMp4)) throw new Error(`找不到视频文件：${absMp4}`);
  if (!(every > 0)) throw new Error(`--every 必须大于 0，当前是 ${every}`);
  const hasExplicitSub = sub !== undefined && sub !== null;
  if (hasExplicitSub && !(sub >= 0)) throw new Error(`--sub 不能为负数，当前是 ${sub}`);

  const {duration, width, height} = probeVideo(absMp4);
  const preset = detectPresetBySize(width, height);
  const subScaled = hasExplicitSub
    ? Math.round((sub * height) / 1080)
    : defaultSubtitleHeightForSize(width, height, 170);
  const subRef1080 = hasExplicitSub ? sub : (preset ? preset.subH : 170);
  const keepH = Math.max(16, Math.min(height, height - subScaled));
  const gw = 192;
  const gh = Math.max(8, Math.round((gw * keepH) / width));

  const raw = execFileSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error',
    '-i', absMp4,
    '-vf', `crop=${width}:${keepH}:0:0,scale=${gw}:${gh},format=gray`,
    '-f', 'rawvideo', '-',
  ], {maxBuffer: 1024 * 1024 * 512});

  const frameSize = gw * gh;
  const n = Math.floor(raw.length / frameSize);
  const fps = n / duration;
  const frames = new Array(n);
  for (let i = 0; i < n; i++) {
    frames[i] = raw.subarray(i * frameSize, (i + 1) * frameSize);
  }

  const evalRes = evaluateRichness({frames, fps, duration, every, thresholds});
  const targetDir = path.resolve(outdir || path.join(path.dirname(absMp4), 'richness-check'));
  const scanImage = path.join(targetDir, 'richness_scan.png');
  const reportFile = path.join(targetDir, 'richness_report.json');

  const report = {
    tool: 'richness',
    video: absMp4,
    videoMeta: {
      width,
      height,
      ratio: preset?.id || (height > width ? 'portrait' : 'landscape'),
      duration: round(duration, 3),
      subtitleExclude1080Px: subRef1080,
      subtitleExcludeScaledPx: subScaled,
      analyzedHeight: keepH,
      sampleGrid: {width: gw, height: gh},
    },
    ...evalRes,
    artifacts: {
      scanImage: writeFiles ? scanImage : null,
      reportFile: writeFiles ? reportFile : null,
    },
  };

  if (writeFiles) {
    fs.mkdirSync(targetDir, {recursive: true});
    const cols = Math.min(5, Math.max(1, evalRes.cells.length));
    const rows = Math.max(1, Math.ceil(evalRes.cells.length / cols));
    execFileSync('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-i', absMp4,
      '-vf', `fps=1/${every}:round=near,scale=384:-2,tile=${cols}x${rows}:padding=6:color=white`,
      '-frames:v', '1', '-update', '1',
      scanImage,
    ]);
    fs.writeFileSync(reportFile, `${JSON.stringify(report, null, 2)}\n`);
  }

  return report;
}

export function formatRichnessSummary(report) {
  const m = report.metrics;
  const vm = report.videoMeta;
  const lines = [
    `[richness] ${path.basename(report.video)} | ${vm.width}×${vm.height} | ${m.duration.toFixed(2)}s (${m.frameCount} 帧, ${m.fps.toFixed(1)} fps) | 每 ${m.every}s 一格，排除底部 ${vm.subtitleExcludeScaledPx}px 字幕区`,
  ];
  for (const p of report.pairs) {
    lines.push(`  格 ${p.index} → ${p.index + 1} (${p.from.toFixed(1)}s → ${p.to.toFixed(1)}s): ${p.diff.toFixed(2)}${p.flat ? `  ← 死板 (<${report.thresholds.FLAT})` : ''}`);
  }
  lines.push(
    `  相邻格平均差: ${m.avgDiff.toFixed(2)} | 去首对平均差: ${m.avgDiffWithoutFirst.toFixed(2)} (要求 >= ${report.thresholds.RICH}) | 死板对: ${m.flatPairs}/${m.pairCount}`,
  );
  lines.push(
    `  在动帧占比: ${(m.movingRatio * 100).toFixed(0)}% | 最长连续静止: ${m.longestStillSeconds.toFixed(2)}s (始于 ${m.longestStillAt.toFixed(2)}s, 要求 <= ${report.thresholds.MAX_STILL_SECONDS.toFixed(1)}s)`,
  );
  if (report.passed) {
    lines.push('[richness] PASS 画面丰富度达标');
  } else {
    lines.push(`[richness] FAIL ${report.reasons.join('；')}`);
  }
  if (report.artifacts?.scanImage) {
    lines.push(`  拼图: ${report.artifacts.scanImage}`);
  }
  if (report.artifacts?.reportFile) {
    lines.push(`  报告: ${report.artifacts.reportFile}`);
  }
  return lines.join('\n');
}

function parseArgs(argv) {
  const opts = {every: 2.5, sub: undefined, strict: false, warnOnly: false, json: false};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--every') opts.every = Number(argv[++i]);
    else if (a === '--sub') opts.sub = Number(argv[++i]);
    else if (a === '--outdir') opts.outdir = argv[++i];
    else if (a === '--strict') opts.strict = true;
    else if (a === '--warn-only') opts.warnOnly = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else if (!a.startsWith('-')) opts.mp4 = a;
    else throw new Error(`未知参数：${a}`);
  }
  return opts;
}

if (isMain(import.meta.url)) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help || !opts.mp4) {
      console.log(USAGE);
      process.exit(opts.help ? 0 : 1);
    }
    const report = checkRichness(opts.mp4, opts);
    if (opts.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(formatRichnessSummary(report));
    }
    const shouldFail = !report.passed && (!opts.warnOnly || opts.strict);
    process.exitCode = shouldFail ? 1 : 0;
  } catch (err) {
    console.error(`[richness] ERROR ${err.message}`);
    process.exitCode = 1;
  }
}
