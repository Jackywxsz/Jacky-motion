#!/usr/bin/env node
// 手机可读性 480 宽拼图 + 关键词/节拍前后帧卡点对比图（借鉴 dashi-animationstyle/pipeline/render.mjs，MIT）。
//
// 模式 1：480px 宽手机竖屏可读性检查图
//   node tools/mobile-check.mjs <img1.png> [img2.png ...] [--out <输出.png>] [--width 480]
//   node tools/mobile-check.mjs <项目目录> [--out <输出.png>] [--width 480]
//
// 模式 2：--marks 关键词/节拍「前 0.1s vs 后 0.35s」并排对比图
//   node tools/mobile-check.mjs --marks <项目目录> [--video <成片.mp4>] [--plan <plan.json>] [--outdir <目录>] [--pre 0.1] [--post 0.35]
//   node tools/mobile-check.mjs --marks --video <成片.mp4> --plan <plan.json|beats.json|marks.json> [--outdir <目录>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {isMain} from './talk/common.mjs';
import {meanAbsDiff} from './richness.mjs';

const USAGE = [
  '用法：',
  '  1) 480 宽手机检查图：node tools/mobile-check.mjs <img1.png ... | 项目目录> [--out <mobile_480_check.png>] [--width 480]',
  '  2) 节拍/关键词卡点对比图：node tools/mobile-check.mjs --marks [<项目目录>] [--video <mp4>] [--plan <plan.json|beats.json|marks.json>] [--outdir <目录>] [--pre 0.1] [--post 0.35]',
].join('\n');

const GENERATED_SKIP = new Set(['mobile_480_check.png', 'marks_check.png', 'richness_scan.png']);
const IMG_EXT = /\.(png|jpe?g|webp)$/i;
const round = (n, digits = 3) => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};
const naturalSort = (a, b) => a.localeCompare(b, 'en', {numeric: true});

function listImages(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((f) => IMG_EXT.test(f) && !GENERATED_SKIP.has(f) && !f.endsWith('_480宽检查.png'))
    .sort(naturalSort)
    .map((f) => path.join(dir, f));
}

/**
 * 解析输入列表（1..N 张图或项目目录），返回有序图片绝对路径数组。
 * 目录自动查找顺序：review/board/cells/*.png → review/board/page-*.png → review/stills/*.png → 目录内图片。
 */
export function discoverStills(inputs) {
  const out = [];
  for (const raw of inputs) {
    const abs = path.resolve(raw);
    if (!fs.existsSync(abs)) throw new Error(`找不到输入路径：${abs}`);
    const st = fs.statSync(abs);
    if (st.isFile()) {
      if (!IMG_EXT.test(abs)) throw new Error(`不支持的图片格式：${abs}`);
      out.push(abs);
      continue;
    }
    if (st.isDirectory()) {
      const candidates = [
        path.join(abs, 'review/board/cells'),
        path.join(abs, 'review/board'),
        path.join(abs, 'review/stills'),
        abs,
      ];
      let found = [];
      for (const dir of candidates) {
        if (!fs.existsSync(dir)) continue;
        let imgs = listImages(dir);
        if (dir.endsWith(path.join('review', 'board'))) {
          const pages = imgs.filter((p) => /^page-\d+\.png$/i.test(path.basename(p)));
          if (pages.length) imgs = pages;
        }
        if (imgs.length) {
          found = imgs;
          break;
        }
      }
      if (!found.length) throw new Error(`目录里没找到可用静帧或九宫格图片：${abs}`);
      out.push(...found);
    }
  }
  if (!out.length) throw new Error('至少需要传入 1 张静帧图片或项目目录');
  return out;
}

function probeImageSize(imgPath) {
  const dim = execFileSync('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', imgPath,
  ], {encoding: 'utf8'}).trim();
  const [width, height] = dim.split(',').map(Number);
  return {width, height};
}

/**
 * 把 1–N 张静帧缩到指定宽度（默认 480px）后纵向拼成一张手机竖屏检查图。
 */
export function buildMobileSheet(inputs, {out, width = 480, gap = 4} = {}) {
  if (!(width >= 120)) throw new Error(`--width 不能小于 120，当前是 ${width}`);
  const files = discoverStills(inputs);
  const firstInput = path.resolve(inputs[0]);
  const defaultOut = fs.statSync(firstInput).isDirectory()
    ? path.join(firstInput, 'review', 'mobile_480_check.png')
    : path.join(path.dirname(files[0]), 'mobile_480_check.png');
  const outPath = path.resolve(out || defaultOut);
  fs.mkdirSync(path.dirname(outPath), {recursive: true});

  const ffInputs = files.flatMap((f) => ['-i', f]);
  let filter;
  if (files.length === 1) {
    filter = `[0:v]scale=${width}:-2:flags=area[out]`;
  } else {
    const parts = files.map((_, i) => {
      const addGap = i < files.length - 1 && gap > 0 ? `,pad=iw:ih+${gap}:0:0:color=#E5E5E5` : '';
      return `[${i}:v]scale=${width}:-2:flags=area${addGap}[s${i}]`;
    });
    filter = `${parts.join(';')};${files.map((_, i) => `[s${i}]`).join('')}vstack=inputs=${files.length}[out]`;
  }

  execFileSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y',
    ...ffInputs,
    '-filter_complex', filter,
    '-map', '[out]',
    '-frames:v', '1', '-update', '1',
    outPath,
  ]);

  const size = probeImageSize(outPath);
  return {
    tool: 'mobile-check',
    mode: 'mobile-sheet',
    output: outPath,
    width: size.width,
    height: size.height,
    count: files.length,
    inputs: files,
  };
}

function findWordStart(words, needle, segStart, segEnd) {
  if (!Array.isArray(words) || !words.length || !needle) return null;
  const target = String(needle).trim();
  if (!target) return null;
  const scoped = words.filter((w) => {
    const s = Number(w.s ?? w.start ?? w.t ?? 0);
    return (!Number.isFinite(segStart) || s >= segStart - 0.15) && (!Number.isFinite(segEnd) || s <= segEnd + 0.15);
  });
  const pool = scoped.length ? scoped : words;
  // 拼接连续词查找匹配
  let joined = '';
  const offsets = [];
  for (const w of pool) {
    const txt = String(w.w ?? w.word ?? w.text ?? '');
    const s = Number(w.s ?? w.start ?? w.t);
    offsets.push({pos: joined.length, len: txt.length, start: s});
    joined += txt;
  }
  const idx = joined.indexOf(target);
  if (idx < 0) return null;
  const hit = offsets.find((o) => idx >= o.pos && idx < o.pos + Math.max(1, o.len));
  return hit && Number.isFinite(hit.start) ? hit.start : null;
}

function loadWordsForPlan(plan, planPath) {
  const wordsRel = plan?.audio?.words;
  if (!wordsRel) return [];
  const planDir = path.dirname(path.resolve(planPath));
  const assetsRoot = path.resolve(planDir, plan.assetsRoot || '.');
  const wp = path.resolve(assetsRoot, wordsRel);
  if (!fs.existsSync(wp)) return [];
  try {
    const doc = JSON.parse(fs.readFileSync(wp, 'utf8'));
    return Array.isArray(doc.words) ? doc.words : (Array.isArray(doc) ? doc : []);
  } catch {
    return [];
  }
}

/**
 * 从 beats.json / plan.json / marks.json / 项目目录提取关键节拍或关键词时刻列表。
 * 兼容标准字段 start（推荐）、t / absolute，以及旧版/手写 marks.json 仅写 at 未写 start 的情况（打印清晰兼容提示）。
 * 返回按时间升序排列的 [{name, start, seg, source}]。
 */
export function extractMarks({planPath, beatsPath, projectDir, marks, onWarn} = {}) {
  const atFallbacks = [];
  const warnFn = typeof onWarn === 'function' ? onWarn : (msg) => console.warn(msg);
  const readTime = (obj, label, {allowAbsolute = false} = {}) => {
    if (typeof obj === 'number') return Number.isFinite(obj) ? obj : NaN;
    if (!obj || typeof obj !== 'object') return NaN;
    if (allowAbsolute && obj.absolute !== undefined && obj.absolute !== null) return Number(obj.absolute);
    if (obj.start !== undefined && obj.start !== null) return Number(obj.start);
    if (obj.t !== undefined && obj.t !== null) return Number(obj.t);
    if (obj.at !== undefined && obj.at !== null) {
      const v = Number(obj.at);
      if (Number.isFinite(v)) {
        atFallbacks.push(label || `${v}s`);
        return v;
      }
    }
    return NaN;
  };
  const flushAtWarning = () => {
    if (!atFallbacks.length) return;
    const sample = atFallbacks.slice(0, 3).join('、') + (atFallbacks.length > 3 ? ` 等 ${atFallbacks.length} 条` : '');
    warnFn(`[mobile-check] WARN 检测到 ${atFallbacks.length} 条 marks 仅写了 "at" 未写 "start"（${sample}），已兼容按 "at" 读取；推荐使用标准字段 "start"`);
  };

  if (Array.isArray(marks) && marks.length) {
    const res = marks
      .map((m) => {
        const name = String(m?.name || m?.word || '');
        const start = readTime(m, name);
        return {name, start, seg: m?.seg || null, source: 'inline'};
      })
      .filter((m) => m.name && Number.isFinite(m.start))
      .sort((a, b) => a.start - b.start);
    flushAtWarning();
    return res;
  }

  const absProj = projectDir ? path.resolve(projectDir) : null;
  const resolvedBeats = beatsPath
    ? path.resolve(beatsPath)
    : (absProj ? [path.join(absProj, 'build/beats.json'), path.join(absProj, 'build/stage/build/beats.json')].find((p) => fs.existsSync(p)) : null);
  const resolvedPlan = planPath
    ? path.resolve(planPath)
    : (absProj ? [path.join(absProj, 'plan.cards.json'), path.join(absProj, 'plan.json')].find((p) => fs.existsSync(p)) : null);

  const out = [];

  // 1) 如果显式传入 beats.json，或项目存在 build/beats.json 且未显式指定其他文件
  const beatsFile = (planPath && path.basename(planPath) === 'beats.json') ? path.resolve(planPath) : resolvedBeats;
  if (beatsFile && fs.existsSync(beatsFile) && (!planPath || path.resolve(planPath) === beatsFile)) {
    const doc = JSON.parse(fs.readFileSync(beatsFile, 'utf8'));
    if (doc.segments && typeof doc.segments === 'object' && !Array.isArray(doc.segments)) {
      for (const [segId, seg] of Object.entries(doc.segments)) {
        for (const [bName, bInfo] of Object.entries(seg.beats || {})) {
          const label = bInfo?.word ? `${segId}:${bInfo.word}` : `${segId}.${bName}`;
          const t = readTime(bInfo, label, {allowAbsolute: true});
          if (Number.isFinite(t)) {
            out.push({name: label, start: round(t, 3), seg: segId, source: 'beats.json'});
          }
        }
      }
      if (out.length) {
        flushAtWarning();
        return out.sort((a, b) => a.start - b.start);
      }
    }
  }

  // 2) 解析 plan.json / marks.json
  if (!resolvedPlan || !fs.existsSync(resolvedPlan)) {
    throw new Error('找不到可用于提取节拍的 plan.json / beats.json / marks.json');
  }
  const doc = JSON.parse(fs.readFileSync(resolvedPlan, 'utf8'));

  // 2a) 纯 marks 数组
  if (Array.isArray(doc)) {
    for (const item of doc) {
      const name = String(item?.name || item?.word || '');
      const t = readTime(item, name);
      if (name && Number.isFinite(t)) out.push({name, start: round(t, 3), seg: item.seg || null, source: 'marks'});
    }
    flushAtWarning();
    return out.sort((a, b) => a.start - b.start);
  }

  // 2b) 顶层 marks 对象（兼容 dashi timeline.marks）
  if (doc.marks && typeof doc.marks === 'object') {
    const entries = Array.isArray(doc.marks)
      ? doc.marks.map((m) => [m.name || m.word, m])
      : Object.entries(doc.marks);
    for (const [name, val] of entries) {
      const t = readTime(val, String(name || ''));
      if (name && Number.isFinite(t)) out.push({name: String(name), start: round(t, 3), seg: val?.seg || null, source: 'plan.marks'});
    }
  }

  // 2c) segments[].beats（支持绝对/局部数字秒，或配 words.json 的词匹配）
  if (!out.length && Array.isArray(doc.segments)) {
    const base = Number.isFinite(doc.segments[0]?.start) ? doc.segments[0].start : 0;
    const words = loadWordsForPlan(doc, resolvedPlan);
    for (const seg of doc.segments) {
      const segStart = Number.isFinite(seg.start) ? seg.start : 0;
      const segEnd = Number.isFinite(seg.end) ? seg.end : segStart + 5;
      for (const [bName, bVal] of Object.entries(seg.beats || {})) {
        if (typeof bVal === 'number' && Number.isFinite(bVal)) {
          const absT = bVal >= segStart && bVal <= segEnd ? bVal - base : (segStart - base) + bVal;
          out.push({name: `${seg.id}.${bName}`, start: round(absT, 3), seg: seg.id, source: 'plan.beats'});
        } else if (typeof bVal === 'string' && bVal.trim()) {
          const hit = findWordStart(words, bVal, segStart, segEnd);
          if (hit !== null) {
            out.push({name: `${seg.id}:${bVal.trim()}`, start: round(hit - base, 3), seg: seg.id, source: 'plan.words'});
          }
        }
      }
    }
  }

  // 2d) 若依然没有显式节拍，退回到段切点（非首段的 seg.start）
  if (!out.length && Array.isArray(doc.segments) && doc.segments.length > 1) {
    const base = Number.isFinite(doc.segments[0]?.start) ? doc.segments[0].start : 0;
    for (let i = 1; i < doc.segments.length; i++) {
      const seg = doc.segments[i];
      if (Number.isFinite(seg.start)) {
        out.push({name: `切点→${seg.id}`, start: round(seg.start - base, 3), seg: seg.id, source: 'segment.cut'});
      }
    }
  }

  flushAtWarning();
  return out.sort((a, b) => a.start - b.start);
}

function discoverVideoInProject(projectDir) {
  const abs = path.resolve(projectDir);
  const searchDirs = [path.join(abs, 'out'), path.join(abs, 'review'), abs];
  for (const dir of searchDirs) {
    if (!fs.existsSync(dir)) continue;
    const mp4s = fs.readdirSync(dir)
      .filter((f) => /\.mp4$/i.test(f) && !f.endsWith('.rendering.mp4'))
      .sort(naturalSort);
    if (mp4s.length) return path.join(dir, mp4s[0]);
  }
  return null;
}

function probeDuration(mp4Path) {
  const dur = Number(execFileSync('ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp4Path,
  ], {encoding: 'utf8'}).trim());
  if (!Number.isFinite(dur) || dur <= 0) throw new Error(`无法读取视频时长：${mp4Path}`);
  return dur;
}

function frameGrayBuffer(pngPath, w = 160, h = -2) {
  return execFileSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error',
    '-i', pngPath,
    '-vf', `scale=${w}:${h},format=gray`,
    '-f', 'rawvideo', '-',
  ]);
}

/**
 * 抽取每个关键节拍/关键词「前 pre 秒（默认 0.1s）vs 后 post 秒（默认 0.35s）」并排对比拼图 marks_check.png。
 */
export function buildMarksCheck({
  video,
  planPath,
  beatsPath,
  projectDir,
  marks: inlineMarks,
  outdir,
  pre = 0.1,
  post = 0.35,
  cellWidth = 480,
} = {}) {
  const absVideo = path.resolve(video || (projectDir ? discoverVideoInProject(projectDir) : '') || '');
  if (!absVideo || !fs.existsSync(absVideo)) {
    throw new Error(`--marks 需要渲染好的 MP4（可用 --video 指定）：${video || projectDir || '(未提供)'}`);
  }
  const marks = extractMarks({planPath, beatsPath, projectDir, marks: inlineMarks});
  if (!marks.length) throw new Error('没有提取到任何关键节拍/关键词时刻');

  const duration = probeDuration(absVideo);
  const clampT = (t) => Math.max(0, Math.min(Math.max(0, duration - 0.04), t));
  const targetDir = path.resolve(outdir || (projectDir ? path.join(path.resolve(projectDir), 'review') : path.dirname(absVideo)));
  fs.mkdirSync(targetDir, {recursive: true});

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-marks-'));
  try {
    const entries = [];
    let frameIdx = 0;
    const extractFrame = (t) => {
      frameIdx++;
      const p = path.join(tmp, `f_${String(frameIdx).padStart(4, '0')}.png`);
      execFileSync('ffmpeg', [
        '-hide_banner', '-loglevel', 'error', '-y',
        '-ss', t.toFixed(3),
        '-i', absVideo,
        '-frames:v', '1',
        '-vf', `scale=${cellWidth}:-2:flags=area`,
        p,
      ]);
      return p;
    };

    for (const m of marks) {
      const before = round(clampT(m.start - pre), 3);
      const after = round(clampT(m.start + post), 3);
      const beforePng = extractFrame(before);
      const afterPng = extractFrame(after);
      const diff = round(meanAbsDiff(frameGrayBuffer(beforePng), frameGrayBuffer(afterPng)), 2);
      entries.push({
        name: m.name,
        seg: m.seg,
        source: m.source,
        start: m.start,
        before,
        after,
        diff,
        changed: diff >= 1.5,
      });
    }

    const cols = marks.length === 1 ? 2 : 4;
    const rows = Math.ceil((marks.length * 2) / cols);
    const outPng = path.join(targetDir, 'marks_check.png');
    const outJson = path.join(targetDir, 'marks_check.json');
    const outTxt = path.join(targetDir, 'marks_check.txt');

    execFileSync('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-framerate', '1',
      '-i', path.join(tmp, 'f_%04d.png'),
      '-vf', `tile=${cols}x${rows}:padding=6:color=white`,
      '-frames:v', '1', '-update', '1',
      outPng,
    ]);

    const perRow = cols / 2;
    const lines = [
      `关键词/节拍卡点对比图（marks_check.png）：每格宽 ${cellWidth}px；每行 ${perRow} 组，顺序为「前(-${pre}s)、后(+${post}s)」。`,
      `视频：${absVideo}（${duration.toFixed(2)}s），共 ${entries.length} 个卡点。`,
      '',
    ];
    for (let r = 0; r * perRow < entries.length; r++) {
      const left = entries[r * perRow];
      const right = perRow === 2 ? entries[r * perRow + 1] : null;
      const fmt = (e) => `${e.name}（${e.start.toFixed(2)}s | 前 ${e.before.toFixed(2)}s / 后 ${e.after.toFixed(2)}s | 差 ${e.diff}）`;
      lines.push(`第 ${String(r + 1).padStart(2, ' ')} 行：左 ${fmt(left)}${right ? `　|　右 ${fmt(right)}` : ''}`);
    }

    const size = probeImageSize(outPng);
    const report = {
      tool: 'mobile-check',
      mode: 'marks',
      video: absVideo,
      duration: round(duration, 3),
      pre,
      post,
      grid: {cols, rows, cellWidth},
      count: entries.length,
      unchangedCount: entries.filter((e) => !e.changed).length,
      entries,
      artifacts: {
        sheet: outPng,
        reportFile: outJson,
        indexFile: outTxt,
      },
      size,
    };

    fs.writeFileSync(outJson, `${JSON.stringify(report, null, 2)}\n`);
    fs.writeFileSync(outTxt, `${lines.join('\n')}\n`);
    return report;
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
}

function parseArgs(argv) {
  const opts = {marks: false, width: 480, pre: 0.1, post: 0.35, json: false, inputs: []};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--marks') opts.marks = true;
    else if (a === '--out') opts.out = argv[++i];
    else if (a === '--outdir') opts.outdir = argv[++i];
    else if (a === '--width') opts.width = Number(argv[++i]);
    else if (a === '--video') opts.video = argv[++i];
    else if (a === '--plan') opts.planPath = argv[++i];
    else if (a === '--beats') opts.beatsPath = argv[++i];
    else if (a === '--pre') opts.pre = Number(argv[++i]);
    else if (a === '--post') opts.post = Number(argv[++i]);
    else if (a === '--json') opts.json = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else if (!a.startsWith('-')) opts.inputs.push(a);
    else throw new Error(`未知参数：${a}`);
  }
  return opts;
}

if (isMain(import.meta.url)) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help || (!opts.marks && !opts.inputs.length) || (opts.marks && !opts.inputs.length && !opts.video)) {
      console.log(USAGE);
      process.exit(opts.help ? 0 : 1);
    }
    if (opts.marks) {
      const projectDir = opts.inputs[0] && fs.existsSync(opts.inputs[0]) && fs.statSync(opts.inputs[0]).isDirectory()
        ? opts.inputs[0]
        : undefined;
      const res = buildMarksCheck({
        video: opts.video,
        planPath: opts.planPath,
        beatsPath: opts.beatsPath,
        projectDir,
        outdir: opts.outdir,
        pre: opts.pre,
        post: opts.post,
        cellWidth: opts.width,
      });
      if (opts.json) console.log(JSON.stringify(res, null, 2));
      else {
        console.log(`[mobile-check] marks PASS 共 ${res.count} 个卡点（前 -${res.pre}s vs 后 +${res.post}s），未明显变化 ${res.unchangedCount} 个`);
        console.log(`  拼图：${res.artifacts.sheet}（${res.size.width}×${res.size.height}）`);
        console.log(`  说明：${res.artifacts.indexFile}`);
      }
    } else {
      const res = buildMobileSheet(opts.inputs, {out: opts.out, width: opts.width});
      if (opts.json) console.log(JSON.stringify(res, null, 2));
      else {
        console.log(`[mobile-check] 480w PASS 合并 ${res.count} 张静帧 → ${res.output}（${res.width}×${res.height}）`);
      }
    }
  } catch (err) {
    console.error(`[mobile-check] ERROR ${err.message}`);
    process.exitCode = 1;
  }
}
