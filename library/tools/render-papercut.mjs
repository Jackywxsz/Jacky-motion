#!/usr/bin/env node
// 全画布风格（retro-papercut / surreal-collage 等）正式渲染、音频混音与质检 CLI（零外部 npm 依赖，复用本机 Chrome + ffmpeg）。
// 借鉴 dashi-animationstyle/pipeline/render.mjs 的无头 Chrome CDP 逐帧渲染设计，并统一接入 music.mjs 避让铺底、SFX 卡点与 -12 LUFS 标准化。
//
// 用法：
//   node tools/render-papercut.mjs <index.html|http://127.0.0.1:.../index.html> --stills t1,t2,t3 --outdir <dir> [--character none|neutral|custom|yazai] [--nosub] [--prefix <名>]
//   node tools/render-papercut.mjs <index.html|http://127.0.0.1:.../index.html> --check-determinism [auto|t1,t2,t3] [--character none|neutral|custom|yazai] [--nosub]
//   node tools/render-papercut.mjs <index.html|http://127.0.0.1:.../index.html> --audio <wav> -o <out.mp4> [--character none|neutral|custom|yazai] [--motion-log <out.json>] [--music none|<文件>] [--music-gain <dB>] [--sfx auto|none|<sfx.json>] [--no-loudnorm] [--nosub] [--skip-richness] [--format png|jpeg] [--fps 30] [--crf 18]
import {spawn, execFileSync, spawnSync} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {buildMobileSheet} from './mobile-check.mjs';
import {checkRichness, formatRichnessSummary} from './richness.mjs';
import {
  DEFAULT_RATIO,
  detectPresetBySize,
  getFormatPreset,
  resolveRatio,
} from './format-presets.mjs';
import {
  loadMediaSpecFile,
  prepareMediaFrames,
  resolveSourcePath,
} from './media-prep.mjs';
import {ROOT, isMain} from './talk/common.mjs';
import {DEFAULT_MUSIC, DEFAULT_STYLE, MIX, loudness, makeMusicBed} from './talk/music.mjs';

const DEFAULT_W = 1920;
const DEFAULT_H = 1080;

/** 各类 SFX 相对人声的克制默认增益（dB，宁轻勿吵，支持单事件 gainDb 微调）。 */
export const SFX_DEFAULT_GAIN_DB = Object.freeze({
  pop: -14,
  'paper-tear': -13,
  brush: -16,
  thud: -12,
  ding: -15,
  whoosh: -14,
  swish: -14,
  tick: -14,
});

/** 2-pass 响度标准化目标口径（与 finish.mjs 一致：-12 LUFS，真峰值 <= -1.5 dBTP）。 */
export const LOUDNORM_TARGET = Object.freeze({I: -12, TP: -1.5, LRA: 11});

export const USAGE = `用法：
  1) 静帧 + 480 宽手机可读性检查图：
     node tools/render-papercut.mjs <index.html|url> --stills t1,t2,t3 --outdir <dir> [--ratio h|h43|v34] [--character none|neutral|custom|yazai] [--nosub] [--prefix <名>]
  2) 3 时刻跨序 seek 逐像素确定性校验：
     node tools/render-papercut.mjs <index.html|url> --check-determinism [auto|t1,t2,t3] [--ratio h|h43|v34] [--character none|neutral|custom|yazai] [--nosub]
  3) 渲染成片（默认按页面或 --ratio 决定分辨率，结束后自动跑 richness.mjs）：
     node tools/render-papercut.mjs <index.html|url> --audio <wav> -o <out.mp4> [--ratio h|h43|v34] [--character none|neutral|custom|yazai] [--motion-log <out.json>] [--nosub] [--skip-richness]

选项：
  --ratio <h|h43|v34>           画幅预设：h (16:9, 1920×1080) / h43 (4:3, 1440×1080) / v34 (3:4, 1080×1440)；也支持 16:9 / 4:3 / 3:4；未传时自动读页面 CANVAS_W/H/RATIO，均无则默认 h
  --character <mode>            角色模式：none（纯图形）/ neutral（原创几何平替）/ custom（自有 IP）/ yazai（内部演示）；自动追加 ?character=<mode>
  --motion-log <out.json>       渲染结束时自动抓取页面运动日志（window.__exportMotionLog / window.exportMotionLog / window.MOTION_SCENE_GRAPH.exportMotionLog）并落盘 JSON
  --stills <t1,t2,...>          导出指定秒数的 PNG 静帧，并自动联动 mobile-check.mjs 生成 *_480宽检查.png
  --outdir <目录>               静帧或 richness 报告输出目录
  --prefix <名>                 静帧与检查图文件名前缀（默认取页面目录名）
  --check-determinism [值]      3 时刻跨序 seek 逐像素确定性校验（默认 auto = 25% / 50% / 75% 片长，也可传 t1,t2,t3）
  --audio <文件>                口播音频文件（wav / mp3 / m4a）
  --no-audio                    渲染无声成片
  --music <文件|default|none>   背景配乐（默认 default：优先找 library/music/<style>/default.mp3，无则回退 paper-blue/default.mp3；none 关闭）
  --music-gain <dB>             配乐铺底电平微调（dB，默认 0，范围 [-20, 12]）
  --sfx <sfx.json|auto|none>    卡点音效（默认 auto：读取页面 window.TL.sfx；可传 JSON 文件或 none 关闭）
  --media <media.json>          外置混合媒体声明 JSON（可选；未传时自动探测页面 window.TL.media 并确定性抽帧缓存）
  --no-loudnorm                 关闭成片 2-pass -12 LUFS / -1.5 dBTP 响度标准化
  -o, --out <out.mp4>           输出成片路径（默认 <页面目录>/<目录名>.mp4）
  --nosub, --no-subtitle        给页面追加 ?nosub=1（隐藏字幕与字幕底带）
  --skip-richness               成片完成后跳过 richness.mjs 自动丰富度检查
  --strict                      若 richness 检查未达标则返回非 0 退出码
  --fps <n>                     帧率（默认 30；2.0 动画推荐 24）
  --crf <n>                     H.264 CRF 质量参数（默认 18）
  --format <png|jpeg>           成片逐帧抓取格式（默认 png；带纸纹颗粒海报可传 jpeg 提速）
  --duration <秒>               手动指定片长（默认依次取 window.DURATION → window.TL.duration → 音频时长）
  --from <秒> --to <秒>         只渲染局部时间段
  --chrome <路径>               指定 Chrome / Chromium 可执行文件路径（也支持 CHROME_PATH 环境变量）
  --gpu                         允许 Chrome 使用 GPU（默认关闭以保证并行稳定性）
  -h, --help                    显示本帮助信息`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round = (n, digits = 3) => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

/** 解析命令行参数，便于单测直接调用。 */
export function parseArgs(argv) {
  const opts = {
    html: null,
    stills: null,
    outdir: null,
    prefix: null,
    checkDeterminism: false,
    determinismSpec: 'auto',
    audio: null,
    noAudio: false,
    music: 'default',
    musicGain: 0,
    sfx: 'auto',
    media: null,
    noLoudnorm: false,
    out: null,
    nosub: false,
    skipRichness: false,
    strict: false,
    fps: 30,
    crf: 18,
    format: 'png',
    ratio: null,
    character: null,
    motionLog: null,
    duration: null,
    from: null,
    to: null,
    chrome: null,
    gpu: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const nextVal = () => {
      if (i + 1 >= argv.length) throw new Error(`参数 ${a} 缺少值`);
      return argv[++i];
    };
    switch (a) {
      case '-h':
      case '--help':
        opts.help = true;
        break;
      case '--stills': {
        const raw = nextVal();
        const times = raw.split(',').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n) && n >= 0);
        if (!times.length) throw new Error(`--stills 至少需要一个有效秒数：${raw}`);
        opts.stills = times;
        break;
      }
      case '--outdir':
        opts.outdir = nextVal();
        break;
      case '--prefix':
        opts.prefix = nextVal();
        break;
      case '--check-determinism': {
        opts.checkDeterminism = true;
        const peek = argv[i + 1];
        if (peek && !peek.startsWith('-') && (peek === 'auto' || /^[\d.,\s]+$/.test(peek))) {
          opts.determinismSpec = argv[++i];
        }
        break;
      }
      case '--audio':
        opts.audio = nextVal();
        break;
      case '--no-audio':
        opts.noAudio = true;
        break;
      case '--music':
        opts.music = nextVal();
        break;
      case '--music-gain': {
        const v = Number(nextVal());
        if (!Number.isFinite(v) || v < MIX.gainRange[0] || v > MIX.gainRange[1]) {
          throw new Error(`--music-gain 必须在 [${MIX.gainRange[0]}, ${MIX.gainRange[1]}] dB 之间：${v}`);
        }
        opts.musicGain = v;
        break;
      }
      case '--sfx':
        opts.sfx = nextVal();
        break;
      case '--media':
        opts.media = nextVal();
        break;
      case '--no-loudnorm':
        opts.noLoudnorm = true;
        break;
      case '-o':
      case '--out':
        opts.out = nextVal();
        break;
      case '--nosub':
      case '--no-subtitle':
        opts.nosub = true;
        break;
      case '--skip-richness':
        opts.skipRichness = true;
        break;
      case '--strict':
        opts.strict = true;
        break;
      case '--fps': {
        const v = Number(nextVal());
        if (!(v > 0 && v <= 120)) throw new Error(`--fps 必须在 (0, 120] 之间：${v}`);
        opts.fps = v;
        break;
      }
      case '--crf': {
        const v = Number(nextVal());
        if (!(v >= 0 && v <= 51)) throw new Error(`--crf 必须在 [0, 51] 之间：${v}`);
        opts.crf = v;
        break;
      }
      case '--format': {
        const fmt = String(nextVal()).toLowerCase();
        if (fmt !== 'png' && fmt !== 'jpeg') throw new Error(`--format 仅支持 png 或 jpeg：${fmt}`);
        opts.format = fmt;
        break;
      }
      case '--ratio': {
        opts.ratio = resolveRatio(nextVal());
        break;
      }
      case '--character': {
        const ch = String(nextVal()).trim().toLowerCase();
        if (!['none', 'neutral', 'custom', 'yazai'].includes(ch)) {
          throw new Error(`不支持的 --character 值 "${ch}"，可选：none、neutral、custom、yazai`);
        }
        opts.character = ch;
        break;
      }
      case '--motion-log':
        opts.motionLog = nextVal();
        break;
      case '--duration': {
        const v = Number(nextVal());
        if (!(v > 0)) throw new Error(`--duration 必须大于 0：${v}`);
        opts.duration = v;
        break;
      }
      case '--from': {
        const v = Number(nextVal());
        if (!(v >= 0)) throw new Error(`--from 必须 >= 0：${v}`);
        opts.from = v;
        break;
      }
      case '--to': {
        const v = Number(nextVal());
        if (!(v > 0)) throw new Error(`--to 必须 > 0：${v}`);
        opts.to = v;
        break;
      }
      case '--chrome':
        opts.chrome = nextVal();
        break;
      case '--gpu':
        opts.gpu = true;
        break;
      default:
        if (a.startsWith('-')) throw new Error(`未知参数：${a}`);
        if (!opts.html) opts.html = a;
        else throw new Error(`多余的位置参数：${a}`);
    }
  }
  return opts;
}

function isHttpUrl(input) {
  return /^https?:\/\//i.test(String(input || '').trim());
}

/** 构造页面 URL（支持本地路径转 file:// 以及 http://127.0.0.1 本地服务 URL，并附加 ?nosub=1 / ?ratio= / ?character=）。 */
export function buildPageUrl(htmlPath, {nosub = false, ratio = null, character = null} = {}) {
  const u = isHttpUrl(htmlPath)
    ? new URL(String(htmlPath).trim())
    : pathToFileURL(path.resolve(htmlPath));
  if (nosub) u.searchParams.set('nosub', '1');
  if (ratio) u.searchParams.set('ratio', resolveRatio(ratio));
  if (character) u.searchParams.set('character', String(character).trim().toLowerCase());
  return u.href;
}

/** 综合 CLI --ratio 与页面导出的 CANVAS_W/H/RATIO/TL.ratio 解析最终渲染画幅。 */
export function resolveRenderViewport(explicitRatio = null, pageInfo = null) {
  if (explicitRatio) {
    const preset = getFormatPreset(explicitRatio);
    return {ratio: preset.id, width: preset.w, height: preset.h, preset};
  }
  const cw = Number(pageInfo?.canvasW);
  const ch = Number(pageInfo?.canvasH);
  if (Number.isFinite(cw) && cw >= 64 && Number.isFinite(ch) && ch >= 64) {
    const detected = detectPresetBySize(cw, ch);
    let ratioId = detected?.id || null;
    if (!ratioId && pageInfo?.ratio) {
      try { ratioId = resolveRatio(pageInfo.ratio); } catch { /* ignore */ }
    }
    return {ratio: ratioId || DEFAULT_RATIO, width: Math.round(cw), height: Math.round(ch), preset: detected};
  }
  const pageRatio = pageInfo?.ratio || pageInfo?.tlRatio || null;
  if (pageRatio) {
    const preset = getFormatPreset(pageRatio);
    return {ratio: preset.id, width: preset.w, height: preset.h, preset};
  }
  const fallback = getFormatPreset(DEFAULT_RATIO);
  return {ratio: fallback.id, width: fallback.w, height: fallback.h, preset: fallback};
}

/** 根据片长或用户输入生成 3 时刻跨序校验时间点。 */
export function pickDeterminismTimes(duration, spec = 'auto') {
  const maxT = Math.max(0, (Number(duration) || 0) - 0.05);
  if (!spec || spec === 'auto' || spec === true) {
    if (!(duration > 0)) return [0.5, 1.5, 2.5];
    return [0.25, 0.5, 0.75].map((r) => round(Math.min(maxT, duration * r), 3));
  }
  const raw = Array.isArray(spec) ? spec : String(spec).split(',');
  const nums = raw.map((s) => Number(String(s).trim())).filter((n) => Number.isFinite(n) && n >= 0);
  if (!nums.length) throw new Error(`无效的 --check-determinism 时间点：${spec}`);
  return nums.map((t) => round(duration > 0 ? Math.min(maxT, t) : t, 3));
}

/** 自动查找本机 Chrome / Chromium 可执行文件。 */
export function findChrome(explicit) {
  if (explicit) return fs.existsSync(explicit) ? explicit : null;
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const home = os.homedir();
  const macApps = [
    'Google Chrome.app/Contents/MacOS/Google Chrome',
    'Chromium.app/Contents/MacOS/Chromium',
    'Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
    'Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    'Brave Browser.app/Contents/MacOS/Brave Browser',
  ];
  for (const rel of macApps) {
    for (const root of ['/Applications', path.join(home, 'Applications')]) {
      const p = path.join(root, rel);
      if (fs.existsSync(p)) return p;
    }
  }
  for (const cmd of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
    try {
      const p = execFileSync('which', [cmd], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}).trim();
      if (p) return p;
    } catch { /* ignore */ }
  }
  return null;
}

/** 按风格查找默认配乐或校验显式配乐文件路径。返回 null（禁用）或 {src, style, fallback}。 */
export function resolveMusicPath(musicOpt = 'default', style = DEFAULT_STYLE, libRoot = ROOT) {
  if (!musicOpt || musicOpt === 'none' || musicOpt === false) return null;
  if (musicOpt === 'default' || musicOpt === true) {
    const slug = typeof style === 'string' && /^[a-z0-9-]+$/i.test(style.trim()) ? style.trim() : DEFAULT_STYLE;
    const styled = path.join(libRoot, 'music', slug, 'default.mp3');
    if (fs.existsSync(styled) && fs.statSync(styled).isFile()) {
      return {src: styled, style: slug, fallback: false};
    }
    const fallbackFile = path.join(libRoot, DEFAULT_MUSIC[DEFAULT_STYLE]);
    if (fs.existsSync(fallbackFile) && fs.statSync(fallbackFile).isFile()) {
      return {src: fallbackFile, style: DEFAULT_STYLE, fallback: slug !== DEFAULT_STYLE};
    }
    throw new Error(`找不到默认配乐文件：${styled}（回退 ${fallbackFile} 亦不存在）；如不要配乐请传 --music none`);
  }
  const abs = path.resolve(String(musicOpt));
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    throw new Error(`找不到配乐文件：${abs}`);
  }
  return {src: abs, style: null, fallback: false};
}

/** 从页面导出的 TL（words / chars / cues）提取说话区间输入 [{s, e}]，供 music.mjs 句间避让铺底。 */
export function extractSpeechWords(tl) {
  if (!tl || typeof tl !== 'object') return [];
  if (Array.isArray(tl.words) && tl.words.length) {
    return tl.words
      .map((w) => ({s: Number(w.s ?? w.start), e: Number(w.e ?? w.end)}))
      .filter((w) => Number.isFinite(w.s) && Number.isFinite(w.e) && w.e > w.s);
  }
  if (Array.isArray(tl.chars) && tl.chars.length) {
    const cueEnds = new Map();
    if (Array.isArray(tl.cues)) {
      for (const c of tl.cues) {
        if (c && c.id !== undefined && Number.isFinite(Number(c.hide ?? c.end))) {
          cueEnds.set(c.id, Number(c.hide ?? c.end));
        }
      }
    }
    const sorted = tl.chars
      .filter((c) => c && Number.isFinite(Number(c.start)) && String(c.text ?? '').trim().length > 0)
      .map((c) => ({s: Number(c.start), cue: c.cue}))
      .sort((a, b) => a.s - b.s);
    const out = [];
    for (let i = 0; i < sorted.length; i++) {
      const cur = sorted[i];
      const nextS = i + 1 < sorted.length ? sorted[i + 1].s : cur.s + 0.18;
      const cueEnd = cueEnds.has(cur.cue) ? cueEnds.get(cur.cue) : cur.s + 0.22;
      const rawEnd = Math.min(nextS, cueEnd, cur.s + 0.22);
      const e = Math.max(cur.s + 0.04, rawEnd);
      out.push({s: cur.s, e});
    }
    return out;
  }
  if (Array.isArray(tl.cues) && tl.cues.length) {
    return tl.cues
      .map((c) => ({s: Number(c.show ?? c.start), e: Number(c.hide ?? c.end)}))
      .filter((w) => Number.isFinite(w.s) && Number.isFinite(w.e) && w.e > w.s);
  }
  return [];
}

/** 列出 sfxDir 下所有可用合法 SFX kind 名称。 */
export function listValidSfxKinds(sfxDir = path.join(ROOT, 'public/sfx')) {
  if (!sfxDir || !fs.existsSync(sfxDir)) return Object.keys(SFX_DEFAULT_GAIN_DB).sort();
  return fs.readdirSync(sfxDir)
    .filter((f) => f.endsWith('.wav'))
    .map((f) => f.replace(/\.wav$/, ''))
    .sort();
}

/** 加载并校验 SFX 触发列表，按 [from, to) 局部区间过滤并平移时间戳（offsetSec = at - from），非法 kind 精确定位索引、时间戳与合法清单。 */
export function loadSfxEvents(sfxOpt = 'auto', pageSfx = [], {from = 0, to = Infinity, sfxDir = path.join(ROOT, 'public/sfx')} = {}) {
  if (!sfxOpt || sfxOpt === 'none' || sfxOpt === false) return [];
  let raw = [];
  if (sfxOpt === 'auto' || sfxOpt === true) {
    raw = Array.isArray(pageSfx) ? pageSfx : [];
  } else if (Array.isArray(sfxOpt)) {
    raw = sfxOpt;
  } else {
    const abs = path.resolve(String(sfxOpt));
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
      throw new Error(`找不到 SFX 配置文件：${abs}`);
    }
    const parsed = JSON.parse(fs.readFileSync(abs, 'utf8'));
    if (Array.isArray(parsed)) raw = parsed;
    else if (Array.isArray(parsed?.sfx)) raw = parsed.sfx;
    else if (Array.isArray(parsed?.events)) raw = parsed.events;
    else throw new Error(`SFX 配置文件格式无效（需为数组或含 sfx/events 数组的对象）：${abs}`);
  }

  const availKinds = listValidSfxKinds(sfxDir);
  const availText = availKinds.join(' / ') || '无';
  const events = [];
  for (let idx = 0; idx < raw.length; idx++) {
    const ev = raw[idx];
    if (!ev || typeof ev !== 'object') continue;
    const at = Number(ev.at);
    if (!Number.isFinite(at) || at < from || at >= to) continue;
    const kind = String(ev.kind ?? '').trim();
    if (!kind || !/^[a-z0-9-]+$/i.test(kind)) {
      throw new Error(`SFX 非法 kind（索引 #${idx}，时间戳 at=${round(at, 3)}s，非法 kind=${JSON.stringify(ev.kind)}）；可用合法 kind：${availText}`);
    }
    const file = path.join(sfxDir, `${kind}.wav`);
    if (!fs.existsSync(file)) {
      throw new Error(`SFX 找不到对应音效（索引 #${idx}，时间戳 at=${round(at, 3)}s，非法 kind="${kind}"，路径 ${file}）；可用合法 kind：${availText}`);
    }
    const trimDb = ev.gainDb === undefined ? 0 : Number(ev.gainDb);
    if (!Number.isFinite(trimDb) || trimDb < -24 || trimDb > 12) {
      throw new Error(`SFX gainDb 微调需在 [-24, 12] 之间（索引 #${idx}，at=${round(at, 3)}s）：${JSON.stringify(ev)}`);
    }
    events.push({
      index: idx,
      at: round(at, 3),
      offsetSec: round(at - from, 3),
      kind,
      file,
      defaultGainDb: SFX_DEFAULT_GAIN_DB[kind] ?? -14,
      trimDb,
    });
  }
  events.sort((a, b) => a.at - b.at);
  return events;
}

/**
 * 透明广播级响度标准化（目标 I=-12 LUFS，真峰值 <= -1.5 dBTP）：
 * - 先测量 EBU R128 综合响度与真峰值；遇全静音安全跳过。
 * - 使用恒定线性增益 + 4× 超采样前瞻真峰值限幅器（soxr 192kHz → alimiter → 48kHz），
 *   彻底避免 ffmpeg loudnorm 在人声峰值余量不足时静默回退 Dynamic 多段泵浦导致的「电流麦/发毛/抽吸」失真。
 */
export function normalizeWavLoudness(inputWav, outputWav, target = LOUDNORM_TARGET) {
  const spec = `I=${target.I}:TP=${target.TP}:LRA=${target.LRA}`;
  const measureEbu = (wavPath) => {
    const res = spawnSync('ffmpeg', [
      '-hide_banner', '-nostats', '-nostdin', '-i', wavPath,
      '-af', 'ebur128=peak=true',
      '-f', 'null', '-',
    ], {encoding: 'utf8', maxBuffer: 32 * 1024 * 1024});
    if (res.status !== 0) {
      throw new Error(`ebur128 测量阶段失败：${(res.stderr || '').trim().slice(-600)}`);
    }
    const stderr = res.stderr || '';
    const summary = stderr.slice(stderr.lastIndexOf('Summary:'));
    const iMatch = summary.match(/Integrated loudness:\s+I:\s+(-?\d+(?:\.\d+)?)\s+LUFS/);
    const lraMatch = summary.match(/Loudness range:\s+LRA:\s+(-?\d+(?:\.\d+)?)\s+LU/);
    const tpMatch = summary.match(/True peak:\s+Peak:\s+(-?\d+(?:\.\d+)?)\s+dBFS/);
    return {
      inputI: iMatch ? Number(iMatch[1]) : NaN,
      inputTP: tpMatch ? Number(tpMatch[1]) : NaN,
      inputLRA: lraMatch ? Number(lraMatch[1]) : NaN,
    };
  };

  const m = measureEbu(inputWav);
  const {inputI, inputTP, inputLRA} = m;
  if (!Number.isFinite(inputI) || inputI <= -69.5 || !Number.isFinite(inputTP)) {
    // 全静音测试音轨：保持 48kHz stereo PCM 原样输出，不强拉静音噪声
    execFileSync('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-i', inputWav, '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', outputWav,
    ]);
    return {enabled: true, skipped: true, reason: 'silent', target: spec, measured: m};
  }

  const tpLimitDb = target.TP - 0.5; // 留 0.5 dB 余量（-2.0 dBTP）防短瞬态 SFX + 192kbps AAC 编码后真峰值越过 -1.5 dBTP
  const tpLimitLin = Math.pow(10, tpLimitDb / 20);
  const applyGain = (gainDb, useLimiter) => {
    const af = useLimiter
      ? `volume=${gainDb.toFixed(3)}dB,aresample=192000:resampler=soxr,alimiter=limit=${tpLimitLin.toFixed(5)}:attack=1:release=60:level=disabled:asc=1,aresample=48000:resampler=soxr`
      : `volume=${gainDb.toFixed(3)}dB`;
    const pass = spawnSync('ffmpeg', [
      '-hide_banner', '-nostats', '-nostdin', '-y',
      '-i', inputWav,
      '-af', af,
      '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
      outputWav,
    ], {encoding: 'utf8', maxBuffer: 32 * 1024 * 1024});
    if (pass.status !== 0) {
      throw new Error(`响度标准化应用阶段失败：${(pass.stderr || '').trim().slice(-600)}`);
    }
  };

  let gainDb = Math.max(-24, Math.min(30, target.I - inputI));
  const needsLimiter = inputTP + gainDb > tpLimitDb;
  applyGain(gainDb, needsLimiter);

  let mode = needsLimiter ? 'linear-limiter' : 'linear';
  if (needsLimiter) {
    // 若温和限幅略微拉低了综合响度（> 0.25 LU），再补一次小幅线性微调精准贴近目标响度
    const after = measureEbu(outputWav);
    if (Number.isFinite(after.inputI) && Math.abs(target.I - after.inputI) > 0.25) {
      const trimDb = Math.max(-4, Math.min(4, target.I - after.inputI));
      gainDb = Math.max(-24, Math.min(30, gainDb + trimDb));
      applyGain(gainDb, true);
    }
  }

  return {
    enabled: true,
    skipped: false,
    mode,
    target: spec,
    gainDb: round(gainDb, 2),
    measured: {
      inputLUFS: inputI,
      inputTruePeak: inputTP,
      inputLRA: Number.isFinite(inputLRA) ? inputLRA : 0,
      targetOffset: round(gainDb, 2),
    },
  };
}

/** 合成完整 48kHz 立体声音轨：口播 + music.mjs 避让铺底 + SFX 卡点 + 透明 -12 LUFS 标准化。 */
export function buildAudioMix({
  voiceAbs,
  from = 0,
  duration,
  style = DEFAULT_STYLE,
  speechWords = [],
  pageSfx = [],
  music = 'default',
  musicGain = 0,
  sfx = 'auto',
  noLoudnorm = false,
  workDir,
  libRoot = ROOT,
}) {
  if (!voiceAbs || !fs.existsSync(voiceAbs)) throw new Error(`找不到口播音频：${voiceAbs}`);
  if (!(duration > 0)) throw new Error(`混音时长无效：${duration}`);
  fs.mkdirSync(workDir, {recursive: true});

  const voiceLUFS = loudness(voiceAbs, from, duration);
  const voiceIsSilent = !Number.isFinite(voiceLUFS);
  const musicResolved = resolveMusicPath(music, style, libRoot);
  let musicBedPath = null;
  let musicInfo = null;
  if (musicResolved) {
    musicBedPath = path.join(workDir, 'music-bed.wav');
    const bed = makeMusicBed({
      src: musicResolved.src,
      dest: musicBedPath,
      duration,
      words: speechWords,
      base: from,
      gain: musicGain,
      voiceLUFS,
    });
    musicInfo = {...musicResolved, ...bed};
  }

  const sfxEvents = loadSfxEvents(sfx, pageSfx, {
    from,
    to: from + duration,
    sfxDir: path.join(libRoot, 'public/sfx'),
  });
  const voiceOffset = Number.isFinite(voiceLUFS)
    ? Math.max(-24, Math.min(6, voiceLUFS - LOUDNORM_TARGET.I))
    : 0;
  for (const ev of sfxEvents) {
    ev.gainDb = round(Math.max(-42, Math.min(-4, ev.defaultGainDb + ev.trimDb + voiceOffset)), 2);
  }

  const mixedWav = path.join(workDir, 'mixed.wav');
  const durStr = duration.toFixed(6);
  const ffArgs = ['-hide_banner', '-loglevel', 'error', '-y'];
  if (from > 0) ffArgs.push('-ss', String(from));
  ffArgs.push('-t', durStr, '-i', voiceAbs);

  let nextIdx = 1;
  const filterParts = [
    `[0:a]aresample=48000:resampler=soxr,aformat=sample_rates=48000:channel_layouts=stereo,apad=whole_dur=${durStr},atrim=0:${durStr},asetpts=PTS-STARTPTS[v0]`,
  ];
  const mixInputs = ['[v0]'];

  if (musicBedPath) {
    ffArgs.push('-i', musicBedPath);
    filterParts.push(`[${nextIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:${durStr},asetpts=PTS-STARTPTS[m0]`);
    mixInputs.push('[m0]');
    nextIdx++;
  }

  sfxEvents.forEach((ev, i) => {
    ffArgs.push('-i', ev.file);
    const delayMs = Math.max(0, Math.round(ev.offsetSec * 1000));
    // 每个 SFX 统一做 4ms 淡入 + 8ms 淡出（消掉非零尾切点击声）与 45Hz–11kHz 带宽柔化（消掉刺耳高频噪刺）
    filterParts.push(
      `[${nextIdx}:a]aresample=48000:resampler=soxr,aformat=sample_rates=48000:channel_layouts=stereo,highpass=f=45,lowpass=f=11000,afade=t=in:st=0:d=0.004,areverse,afade=t=in:st=0:d=0.008,areverse,volume=${ev.gainDb.toFixed(2)}dB,adelay=${delayMs}|${delayMs}[s${i}]`,
    );
    mixInputs.push(`[s${i}]`);
    nextIdx++;
  });

  if (mixInputs.length === 1) {
    filterParts.push('[v0]anull[mix]');
  } else {
    filterParts.push(
      `${mixInputs.join('')}amix=inputs=${mixInputs.length}:duration=first:dropout_transition=0:normalize=0,atrim=0:${durStr},asetpts=PTS-STARTPTS[mix]`,
    );
  }

  ffArgs.push(
    '-filter_complex', filterParts.join(';'),
    '-map', '[mix]',
    '-ar', '48000', '-ac', '2',
    '-c:a', 'pcm_f32le',
    mixedWav,
  );
  const mixRes = spawnSync('ffmpeg', ffArgs, {encoding: 'utf8', maxBuffer: 32 * 1024 * 1024});
  if (mixRes.status !== 0) {
    throw new Error(`音轨混音失败：${(mixRes.stderr || '').trim().slice(-600)}`);
  }

  let finalWav = mixedWav;
  let loudnormInfo = {enabled: false};
  if (!noLoudnorm && voiceIsSilent && (musicBedPath || sfxEvents.length > 0)) {
    // 保护：口播音轨全静音时绝不将 -34 dB 铺底配乐暴拉 +22 dB 至 -12 LUFS（避免底噪与失真爆炸）
    console.warn(`[render-papercut] WARN 口播音频为空/静音（${voiceAbs}），跳过响度拉升以保护铺底配乐与音效电平`);
    finalWav = path.join(workDir, 'final-audio.wav');
    execFileSync('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-i', mixedWav, '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', finalWav,
    ]);
    loudnormInfo = {
      enabled: true,
      skipped: true,
      reason: 'silent-voice',
      target: `I=${LOUDNORM_TARGET.I}:TP=${LOUDNORM_TARGET.TP}:LRA=${LOUDNORM_TARGET.LRA}`,
    };
  } else if (!noLoudnorm) {
    finalWav = path.join(workDir, 'final-audio.wav');
    loudnormInfo = normalizeWavLoudness(mixedWav, finalWav, LOUDNORM_TARGET);
  } else {
    finalWav = path.join(workDir, 'final-audio.wav');
    execFileSync('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-i', mixedWav, '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', finalWav,
    ]);
  }

  return {
    audioPath: finalWav,
    voice: voiceAbs,
    voiceLUFS,
    music: musicInfo,
    sfxCount: sfxEvents.length,
    sfx: sfxEvents.map(({at, offsetSec, kind, gainDb}) => ({at, offsetSec, kind, gainDb})),
    loudnorm: loudnormInfo,
  };
}

function probeAudioDuration(audioPath) {
  if (!audioPath || !fs.existsSync(audioPath)) return null;
  try {
    const out = execFileSync('ffprobe', [
      '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', audioPath,
    ], {encoding: 'utf8'}).trim();
    const d = Number(out);
    return Number.isFinite(d) && d > 0 ? d : null;
  } catch {
    return null;
  }
}

/* ---------------- 极简 CDP 客户端（Node 22 原生 WebSocket） ---------------- */
class CDPClient {
  constructor(url) {
    this.url = url;
    this.seq = 0;
    this.pending = new Map();
    this.listeners = [];
  }

  open() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url);
      this.ws = ws;
      ws.onopen = () => resolve();
      ws.onerror = (e) => reject(new Error(`连接 Chrome CDP 失败：${e.message || this.url}`));
      ws.onclose = () => {
        for (const p of this.pending.values()) p.reject(new Error('Chrome CDP 连接已断开'));
        this.pending.clear();
      };
      ws.onmessage = (ev) => {
        const m = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8'));
        if (m.id !== undefined) {
          const p = this.pending.get(m.id);
          if (!p) return;
          this.pending.delete(m.id);
          if (m.error) p.reject(new Error(`${p.method} 失败：${m.error.message}`));
          else p.resolve(m.result);
        } else if (m.method) {
          for (const l of this.listeners.slice()) {
            if (l.method === m.method && (!l.session || l.session === m.sessionId)) l.fn(m.params);
          }
        }
      };
    });
  }

  send(method, params = {}, sessionId, timeoutMs = 60000) {
    const id = ++this.seq;
    const msg = sessionId ? {id, method, params, sessionId} : {id, method, params};
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`等待 ${method} 超时（${timeoutMs / 1000}s）`));
      }, timeoutMs);
      this.pending.set(id, {
        method,
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      this.ws.send(JSON.stringify(msg));
    });
  }

  on(method, fn, session) {
    const entry = {method, fn, session};
    this.listeners.push(entry);
    return () => {
      const idx = this.listeners.indexOf(entry);
      if (idx >= 0) this.listeners.splice(idx, 1);
    };
  }

  once(method, session, timeoutMs = 60000) {
    return new Promise((resolve, reject) => {
      const off = this.on(method, (p) => {
        clearTimeout(timer);
        off();
        resolve(p);
      }, session);
      const timer = setTimeout(() => {
        off();
        reject(new Error(`等待 ${method} 超时（${timeoutMs / 1000}s）`));
      }, timeoutMs);
    });
  }

  close() {
    try { this.ws.close(); } catch { /* ignore */ }
  }
}

async function launchChrome({chrome, gpu = false, width = DEFAULT_W, height = DEFAULT_H} = {}) {
  const exe = findChrome(chrome);
  if (!exe) {
    throw new Error(chrome ? `--chrome 指定路径不存在：${chrome}` : '找不到本地 Chrome/Chromium，请安装 Google Chrome 或设置 CHROME_PATH / --chrome');
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-render-'));
  const userDir = path.join(tmpDir, 'chrome-profile');
  const args = [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-sync',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-default-apps',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--disable-features=Translate,MediaRouter,OptimizationHints',
    '--hide-scrollbars',
    '--mute-audio',
    '--allow-file-access-from-files',
    '--force-color-profile=srgb',
    '--force-device-scale-factor=1',
    `--window-size=${width},${height}`,
    ...(gpu ? [] : ['--disable-gpu']),
    'about:blank',
  ];
  const proc = spawn(exe, args, {stdio: ['ignore', 'ignore', 'pipe']});
  let errText = '';
  proc.stderr.on('data', (d) => { if (errText.length < 20000) errText += d; });
  proc.stderr.on('error', () => {});

  const portFile = path.join(userDir, 'DevToolsActivePort');
  const t0 = Date.now();
  try {
    while (true) {
      const m = errText.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) return {proc, ws: m[1], tmpDir, userDir};
      if (fs.existsSync(portFile)) {
        const [port, p] = fs.readFileSync(portFile, 'utf8').trim().split('\n');
        if (port && p) return {proc, ws: `ws://127.0.0.1:${port}${p}`, tmpDir, userDir};
      }
      if (proc.exitCode !== null || proc.signalCode !== null) {
        throw new Error(`Chrome 启动后立刻退出：\n${errText.slice(0, 1500)}`);
      }
      if (Date.now() - t0 > 30000) {
        throw new Error(`Chrome 30 秒内未返回 CDP 地址：\n${errText.slice(0, 1500)}`);
      }
      await sleep(25);
    }
  } catch (err) {
    await closeChrome({proc, tmpDir, userDir});
    throw err;
  }
}

async function closeChrome({proc, tmpDir, userDir} = {}) {
  if (proc && proc.exitCode === null && proc.signalCode === null) {
    proc.kill('SIGTERM');
    for (let i = 0; i < 40 && proc.exitCode === null && proc.signalCode === null; i++) await sleep(50);
    if (proc.exitCode === null && proc.signalCode === null) proc.kill('SIGKILL');
  }
  if (userDir) {
    try {
      const ps = execFileSync('ps', ['-axo', 'pid=,command='], {encoding: 'utf8', maxBuffer: 1 << 24});
      for (const line of ps.split('\n')) {
        if (!line.includes(userDir)) continue;
        const pid = parseInt(line, 10);
        if (pid && pid !== process.pid) {
          try { process.kill(pid, 'SIGKILL'); } catch { /* ignore */ }
        }
      }
    } catch { /* ignore */ }
  }
  if (proc) {
    try { proc.stderr?.destroy(); } catch { /* ignore */ }
    proc.unref();
  }
  if (tmpDir) {
    try { fs.rmSync(tmpDir, {recursive: true, force: true}); } catch { /* ignore */ }
  }
}

async function withChrome(opts, fn) {
  const browser = await launchChrome(opts);
  const cdp = new CDPClient(browser.ws);
  try {
    await cdp.open();
    return await fn(cdp);
  } finally {
    cdp.close();
    await closeChrome(browser);
  }
}

async function evalInSession(S, expression, timeoutMs = 30000) {
  const r = await S('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true}, timeoutMs);
  if (r.exceptionDetails) {
    const d = r.exceptionDetails;
    throw new Error(`页面脚本出错：${d.exception?.description || d.text}`);
  }
  return r.result.value;
}

async function openPage(cdp, pageUrl, {ratio = null} = {}) {
  const {targetId} = await cdp.send('Target.createTarget', {url: 'about:blank'});
  const {sessionId} = await cdp.send('Target.attachToTarget', {targetId, flatten: true});
  const S = (m, p, t) => cdp.send(m, p, sessionId, t);
  const errors = [];
  const offExc = cdp.on('Runtime.exceptionThrown', (p) => {
    const d = p.exceptionDetails || {};
    errors.push(`${d.exception?.description || d.text || '未知错误'}`);
  }, sessionId);

  const close = async () => {
    offExc();
    try { await cdp.send('Target.closeTarget', {targetId}, undefined, 10000); } catch { /* ignore */ }
  };

  try {
    const initPreset = ratio ? getFormatPreset(ratio) : getFormatPreset(DEFAULT_RATIO);
    let curW = initPreset.w;
    let curH = initPreset.h;

    await S('Page.enable');
    await S('Runtime.enable');
    await S('Emulation.setDeviceMetricsOverride', {width: curW, height: curH, deviceScaleFactor: 1, mobile: false});
    const loaded = cdp.once('Page.loadEventFired', sessionId, 60000);
    const nav = await S('Page.navigate', {url: pageUrl});
    if (nav.errorText) throw new Error(`页面打开失败：${nav.errorText}`);
    await loaded;

    const t0 = Date.now();
    while (true) {
      if (errors.length) throw new Error(`页面加载报错：\n  ${errors.join('\n  ')}`);
      const ok = await evalInSession(S, `typeof window.seek === 'function' && window.ready !== false`);
      if (ok) break;
      if (Date.now() - t0 > 20000) throw new Error('页面 20 秒内未就绪（需定义 window.seek(t) 且 window.ready !== false）');
      await sleep(80);
    }

    const info = await evalInSession(S, `(async () => {
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      const tl = window.TL || {};
      const cls = (document.body && document.body.className) || '';
      const m = cls.match(/\\bstyle-([a-z0-9-]+)\\b/i);
      const style = tl.style || (m ? m[1] : (window.PIXEL_RPG_QUEST ? 'pixel-rpg-quest' : (window.OS_POP_COLLAGE ? 'os-pop-collage' : (window.PAPER_BLUE_SKETCH ? 'paper-blue-sketch' : (window.SURREAL_COLLAGE ? 'surreal-collage' : (window.RETRO_PAPERCUT ? 'retro-papercut' : null))))));
      const stageEl = document.getElementById('stage') || document.querySelector('canvas');
      return {
        duration: typeof window.DURATION === 'number' ? window.DURATION : (typeof tl.duration === 'number' ? tl.duration : null),
        style,
        ratio: typeof window.RATIO === 'string' ? window.RATIO : null,
        tlRatio: typeof tl.ratio === 'string' ? tl.ratio : null,
        canvasW: typeof window.CANVAS_W === 'number' ? window.CANVAS_W : (stageEl && stageEl.width ? stageEl.width : null),
        canvasH: typeof window.CANVAS_H === 'number' ? window.CANVAS_H : (stageEl && stageEl.height ? stageEl.height : null),
        sfx: Array.isArray(tl.sfx) ? tl.sfx : [],
        media: Array.isArray(tl.media) ? tl.media : null,
        words: Array.isArray(tl.words) ? tl.words : null,
        chars: Array.isArray(tl.chars) ? tl.chars : null,
        cues: Array.isArray(tl.cues) ? tl.cues : null,
      };
    })()`, 30000);
    if (errors.length) throw new Error(`页面初始化报错：\n  ${errors.join('\n  ')}`);

    const viewport = resolveRenderViewport(ratio, info);
    if (viewport.width !== curW || viewport.height !== curH) {
      await S('Emulation.setDeviceMetricsOverride', {
        width: viewport.width,
        height: viewport.height,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await evalInSession(S, `(() => { window.dispatchEvent(new Event('resize')); return 1; })()`);
    }

    return {S, errors, info, viewport, close};
  } catch (err) {
    await close();
    throw err;
  }
}

/** 合并页面 window.TL.media 与 CLI --media，执行确定性抽帧与元数据准备（无媒体声明时返回 null）。 */
export function preparePageMedia(absHtml, pageMediaEntries = null, opts = {}) {
  const htmlDir = path.dirname(path.resolve(absHtml));
  const byId = new Map();

  if (Array.isArray(pageMediaEntries)) {
    for (const raw of pageMediaEntries) {
      if (!raw || typeof raw !== 'object' || !raw.id) continue;
      byId.set(String(raw.id), {
        ...raw,
        src: resolveSourcePath(raw.src, htmlDir),
      });
    }
  }

  if (opts.media) {
    const {entries: cliEntries, baseDir} = loadMediaSpecFile(opts.media);
    for (const raw of cliEntries) {
      if (!raw || typeof raw !== 'object' || !raw.id) continue;
      byId.set(String(raw.id), {
        ...raw,
        src: resolveSourcePath(raw.src, baseDir),
      });
    }
  }

  const merged = [...byId.values()];
  if (!merged.length) return null;

  const prepared = prepareMediaFrames(merged, {
    projectDir: htmlDir,
    cacheRoot: opts.mediaCache || path.join(htmlDir, '.media-cache'),
    defaultFps: opts.fps || 30,
  });

  if (opts.logProgress !== false) {
    const desc = prepared.entries
      .map((e) => (e.type === 'video' ? `${e.id}(${e.count}帧@${e.fps}fps${e.cached ? ',缓存' : ''})` : `${e.id}(图)`))
      .join('、');
    console.log(`[render-papercut] 混合媒体预准备完成 → ${desc}`);
  }
  return prepared;
}

/** 向浏览器页面注入 window.__MEDIA_MANIFEST__ 并触发首帧预加载。 */
async function injectMediaManifest(page, preparedMedia) {
  if (!preparedMedia) return;
  const payload = JSON.stringify({
    version: preparedMedia.version,
    items: preparedMedia.items,
  });
  await evalInSession(page.S, `(async () => {
    const manifest = ${payload};
    window.__MEDIA_MANIFEST__ = manifest;
    if (window.JACKY_HYBRID_MEDIA && typeof window.JACKY_HYBRID_MEDIA.setManifest === 'function') {
      window.JACKY_HYBRID_MEDIA.setManifest(manifest);
    }
    if (typeof window.__onMediaManifestReady === 'function') {
      await window.__onMediaManifestReady(manifest);
    } else if (window.JACKY_HYBRID_MEDIA && typeof window.JACKY_HYBRID_MEDIA.getDefaultStore === 'function') {
      await window.JACKY_HYBRID_MEDIA.getDefaultStore().preload();
    }
    return 1;
  })()`, 60000);
  if (page.errors.length) {
    throw new Error(`注入媒体清单后页面报错：\n  ${page.errors.join('\n  ')}`);
  }
}

/** 统一推进页面时间轴并等待异步解码（同时兼容同步与 async window.seek）。 */
async function seekPage(page, t) {
  await evalInSession(
    page.S,
    `(async () => { await window.seek(${Number(t).toFixed(6)}); return 1; })()`,
    60000,
  );
  if (page.errors.length) {
    throw new Error(`seek(${Number(t).toFixed(3)}) 页面报错：\n  ${page.errors.join('\n  ')}`);
  }
}

async function seekAndCapture(page, t, {format = 'png', quality = 92} = {}) {
  await seekPage(page, t);
  const w = page.viewport?.width || DEFAULT_W;
  const h = page.viewport?.height || DEFAULT_H;
  const params = {
    format,
    clip: {x: 0, y: 0, width: w, height: h, scale: 1},
    captureBeyondViewport: false,
    optimizeForSpeed: true,
  };
  if (format === 'jpeg') params.quality = quality;
  const {data} = await page.S('Page.captureScreenshot', params, 60000);
  return Buffer.from(data, 'base64');
}

function decodePngToRgb(pngBuf) {
  return execFileSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error',
    '-f', 'image2pipe', '-vcodec', 'png', '-i', '-',
    '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-',
  ], {input: pngBuf, maxBuffer: 32 * 1024 * 1024});
}

/** 逐像素比对两张 PNG Buffer（先比字节快路径，不同再解 RGB24 精确计数）。 */
export function comparePngPixels(bufA, bufB) {
  if (bufA.equals(bufB)) return {equal: true, diffPixels: 0, maxChannelDiff: 0};
  const rgbA = decodePngToRgb(bufA);
  const rgbB = decodePngToRgb(bufB);
  if (rgbA.length !== rgbB.length) {
    return {equal: false, diffPixels: Math.max(rgbA.length, rgbB.length) / 3, maxChannelDiff: 255};
  }
  let diffPixels = 0;
  let maxChannelDiff = 0;
  for (let i = 0; i < rgbA.length; i += 3) {
    const d0 = Math.abs(rgbA[i] - rgbB[i]);
    const d1 = Math.abs(rgbA[i + 1] - rgbB[i + 1]);
    const d2 = Math.abs(rgbA[i + 2] - rgbB[i + 2]);
    const m = Math.max(d0, d1, d2);
    if (m > 0) {
      diffPixels++;
      if (m > maxChannelDiff) maxChannelDiff = m;
    }
  }
  return {equal: diffPixels === 0, diffPixels, maxChannelDiff};
}

/** 渲染结束后抓取页面暴露的 MotionCool 2.0 运动日志导出钩子并落盘 JSON。 */
async function exportPageMotionLog(page, outPath) {
  const data = await evalInSession(page.S, `(async () => {
    if (typeof window.__exportMotionLog === 'function') return await window.__exportMotionLog();
    if (typeof window.exportMotionLog === 'function') return await window.exportMotionLog();
    if (window.MOTION_SCENE_GRAPH && typeof window.MOTION_SCENE_GRAPH.exportMotionLog === 'function') {
      return window.MOTION_SCENE_GRAPH.exportMotionLog();
    }
    if (window.SCENE_GRAPH && typeof window.SCENE_GRAPH.exportMotionLog === 'function') {
      return window.SCENE_GRAPH.exportMotionLog();
    }
    if (window.sg && typeof window.sg.exportMotionLog === 'function') {
      return window.sg.exportMotionLog();
    }
    return null;
  })()`, 30000);
  if (!data || typeof data !== 'object') return null;
  const abs = path.resolve(outPath);
  fs.mkdirSync(path.dirname(abs), {recursive: true});
  fs.writeFileSync(abs, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  return abs;
}

/** 模式 1：导出指定秒数静帧（按页面或 --ratio 决定分辨率）+ 自动调用 mobile-check.mjs 输出 *_480宽检查.png。 */
export async function renderStills(htmlPath, times, opts = {}) {
  const remote = isHttpUrl(htmlPath);
  const absHtml = remote ? null : path.resolve(htmlPath);
  if (!remote && !fs.existsSync(absHtml)) throw new Error(`找不到 HTML 页面：${absHtml}`);
  if (!Array.isArray(times) || !times.length) throw new Error('renderStills 需要至少 1 个秒数');

  const ratioOpt = opts.ratio ? resolveRatio(opts.ratio) : null;
  const initPreset = ratioOpt ? getFormatPreset(ratioOpt) : getFormatPreset(DEFAULT_RATIO);
  const baseDir = remote ? process.cwd() : path.dirname(absHtml);
  const outdir = path.resolve(opts.outdir || path.join(baseDir, 'review/stills'));
  fs.mkdirSync(outdir, {recursive: true});
  const basePrefix = opts.prefix || (remote ? 'page' : (path.basename(path.dirname(absHtml)) || 'papercut'));
  const prefix = opts.nosub ? `${basePrefix}_nosub` : basePrefix;
  const pageUrl = buildPageUrl(remote ? htmlPath : absHtml, {nosub: opts.nosub, ratio: ratioOpt, character: opts.character});

  const stills = [];
  let viewport = {ratio: initPreset.id, width: initPreset.w, height: initPreset.h};
  await withChrome({...opts, width: initPreset.w, height: initPreset.h}, async (cdp) => {
    const page = await openPage(cdp, pageUrl, {ratio: ratioOpt});
    viewport = page.viewport;
    try {
      const preparedMedia = remote && !opts.media ? null : preparePageMedia(absHtml || path.join(baseDir, 'index.html'), page.info.media, opts);
      await injectMediaManifest(page, preparedMedia);
      for (let i = 0; i < times.length; i++) {
        const t = times[i];
        const png = await seekAndCapture(page, t);
        const idx = String(i + 1).padStart(2, '0');
        const file = path.join(outdir, `${prefix}_${idx}_t${t.toFixed(2)}s.png`);
        fs.writeFileSync(file, png);
        stills.push({t, file});
      }
    } finally {
      await page.close();
    }
  });

  const mobileOut = path.join(outdir, `${prefix}_480宽检查.png`);
  const mobileSheet = buildMobileSheet(stills.map((s) => s.file), {out: mobileOut, width: 480});
  return {stills, mobileSheet, ratio: viewport.ratio, width: viewport.width, height: viewport.height};
}

/** 模式 2：3 时刻跨序 seek 逐像素确定性校验。 */
export async function checkDeterminism(htmlPath, opts = {}) {
  const remote = isHttpUrl(htmlPath);
  const absHtml = remote ? null : path.resolve(htmlPath);
  if (!remote && !fs.existsSync(absHtml)) throw new Error(`找不到 HTML 页面：${absHtml}`);
  const ratioOpt = opts.ratio ? resolveRatio(opts.ratio) : null;
  const initPreset = ratioOpt ? getFormatPreset(ratioOpt) : getFormatPreset(DEFAULT_RATIO);
  const pageUrl = buildPageUrl(remote ? htmlPath : absHtml, {nosub: opts.nosub, ratio: ratioOpt, character: opts.character});

  return withChrome({...opts, width: initPreset.w, height: initPreset.h}, async (cdp) => {
    const probe = await openPage(cdp, pageUrl, {ratio: ratioOpt});
    const duration = opts.duration || probe.info.duration || 0;
    const viewport = probe.viewport;
    const preparedMedia = remote && !opts.media ? null : preparePageMedia(absHtml || path.join(process.cwd(), 'index.html'), probe.info.media, opts);
    await probe.close();

    const times = pickDeterminismTimes(duration, opts.determinismSpec || 'auto');
    const checks = [];
    for (const t of times) {
      // 顺序 A：新页面直接 seek(t)
      const p1 = await openPage(cdp, pageUrl, {ratio: ratioOpt});
      let bufA;
      try {
        await injectMediaManifest(p1, preparedMedia);
        bufA = await seekAndCapture(p1, t);
      } finally {
        await p1.close();
      }

      // 顺序 B：新页面先跳片尾附近，再跳较早时刻，再回到 t
      const p2 = await openPage(cdp, pageUrl, {ratio: ratioOpt});
      let bufB;
      try {
        await injectMediaManifest(p2, preparedMedia);
        const tailT = duration > 0 ? Math.max(0, duration - 0.1) : t + 3;
        await seekPage(p2, tailT);
        await seekPage(p2, Math.max(0, t * 0.35));
        bufB = await seekAndCapture(p2, t);
      } finally {
        await p2.close();
      }

      const cmp = comparePngPixels(bufA, bufB);
      checks.push({t, ...cmp});
    }

    return {
      passed: checks.every((c) => c.equal),
      duration,
      ratio: viewport.ratio,
      width: viewport.width,
      height: viewport.height,
      checks,
    };
  });
}

/** 模式 3：渲染 30fps h264+aac 成片（支持 h / h43 / v34），默认结束后自动跑 richness.mjs。 */
export async function renderVideo(htmlPath, opts = {}) {
  const remote = isHttpUrl(htmlPath);
  const absHtml = remote ? null : path.resolve(htmlPath);
  if (!remote && !fs.existsSync(absHtml)) throw new Error(`找不到 HTML 页面：${absHtml}`);
  if (opts.audio && !opts.noAudio && !fs.existsSync(path.resolve(opts.audio))) {
    throw new Error(`找不到音频文件：${path.resolve(opts.audio)}`);
  }

  const ratioOpt = opts.ratio ? resolveRatio(opts.ratio) : null;
  const initPreset = ratioOpt ? getFormatPreset(ratioOpt) : getFormatPreset(DEFAULT_RATIO);
  const fps = opts.fps || 30;
  const crf = opts.crf ?? 18;
  const baseDir = remote ? process.cwd() : path.dirname(absHtml);
  const baseName = remote ? 'video' : (path.basename(path.dirname(absHtml)) || 'video');
  const defaultOut = path.join(baseDir, `${baseName}${opts.nosub ? '_nosub' : ''}.mp4`);
  const outPath = path.resolve(opts.out || defaultOut);
  fs.mkdirSync(path.dirname(outPath), {recursive: true});
  const pageUrl = buildPageUrl(remote ? htmlPath : absHtml, {nosub: opts.nosub, ratio: ratioOpt, character: opts.character});

  const renderInfo = await withChrome({...opts, width: initPreset.w, height: initPreset.h}, async (cdp) => {
    const page = await openPage(cdp, pageUrl, {ratio: ratioOpt});
    try {
      const preparedMedia = remote && !opts.media ? null : preparePageMedia(absHtml || path.join(baseDir, 'index.html'), page.info.media, opts);
      await injectMediaManifest(page, preparedMedia);
      const {width, height, ratio} = page.viewport;
      const audioAbs = opts.audio && !opts.noAudio ? path.resolve(opts.audio) : null;
      const totalDur = opts.duration || page.info.duration || probeAudioDuration(audioAbs);
      if (!(totalDur > 0)) {
        throw new Error('无法确定片长，请确保页面设置 window.DURATION / window.TL.duration，或传入 --duration / --audio');
      }
      const from = opts.from ?? 0;
      const to = opts.to ?? totalDur;
      if (!(to > from)) throw new Error(`时间范围无效：--from ${from} >= --to ${to}`);
      const clipDur = to - from;
      const totalFrames = Math.max(1, Math.round(clipDur * fps));

      let audioWorkDir = null;
      let audioMix = null;
      let muxAudioPath = null;
      try {
        if (audioAbs) {
          audioWorkDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-audio-'));
          const speechWords = extractSpeechWords(page.info);
          audioMix = buildAudioMix({
            voiceAbs: audioAbs,
            from,
            duration: clipDur,
            style: page.info.style || DEFAULT_STYLE,
            speechWords,
            pageSfx: page.info.sfx || [],
            music: opts.music ?? 'default',
            musicGain: opts.musicGain ?? 0,
            sfx: opts.sfx ?? 'auto',
            noLoudnorm: Boolean(opts.noLoudnorm),
            workDir: audioWorkDir,
          });
          muxAudioPath = audioMix.audioPath;
        }

        const frameFormat = opts.format === 'jpeg' ? 'jpeg' : 'png';
        const pipeCodec = frameFormat === 'jpeg' ? 'mjpeg' : 'png';
        const ffArgs = [
          '-hide_banner', '-loglevel', 'error', '-y',
          '-f', 'image2pipe', '-vcodec', pipeCodec, '-framerate', String(fps), '-i', '-',
        ];
        if (muxAudioPath) {
          ffArgs.push('-i', muxAudioPath);
        }
        // QuickTime / macOS 硬件零拷贝友好编码：
        // - 剥离 Chrome 截帧 PNG/JPEG 自带的 ICC Profile side_data，统一显式 sRGB → BT.709 limited-range；
        // - 2 秒 GOP（-g 2*fps）+ High@4.1 + 2 B-frames + VBV 峰值封顶 + 严格 CFR，避免打开卡顿与拖动停顿。
        const gop = Math.max(15, Math.round(fps * 2));
        const keyintMin = Math.max(10, Math.round(fps));
        const vf = `sidedata=mode=delete:type=ICC_PROFILE,scale=${width}:${height}:flags=lanczos:in_range=full:out_range=limited:out_color_matrix=bt709,format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv`;
        ffArgs.push(
          '-map', '0:v:0',
          ...(muxAudioPath ? ['-map', '1:a:0'] : []),
          '-vf', vf,
          '-c:v', 'libx264',
          '-profile:v', 'high',
          '-level:v', '4.1',
          '-pix_fmt', 'yuv420p',
          '-crf', String(crf),
          '-preset', 'medium',
          '-g', String(gop),
          '-keyint_min', String(keyintMin),
          '-bf', '2',
          '-maxrate', '12M',
          '-bufsize', '24M',
          '-fps_mode', 'cfr',
          '-r', String(fps),
          '-video_track_timescale', '30000',
          '-colorspace', 'bt709',
          '-color_primaries', 'bt709',
          '-color_trc', 'bt709',
          '-color_range', 'tv',
          '-movflags', '+faststart',
          ...(muxAudioPath ? ['-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k', '-shortest'] : ['-an']),
          outPath,
        );

        const ff = spawn('ffmpeg', ffArgs, {stdio: ['pipe', 'ignore', 'pipe']});
        let ffErr = '';
        ff.stderr.on('data', (d) => { ffErr += d; });
        const ffExit = once(ff, 'close');

        const logStep = Math.max(1, Math.floor(totalFrames / 10));
        for (let f = 0; f < totalFrames; f++) {
          const t = from + f / fps;
          const frameBuf = await seekAndCapture(page, t, {format: frameFormat});
          if (!ff.stdin.write(frameBuf)) await once(ff.stdin, 'drain');
          if (opts.logProgress !== false && ((f + 1) % logStep === 0 || f === totalFrames - 1)) {
            const pct = Math.round(((f + 1) / totalFrames) * 100);
            console.log(`[render-papercut] 帧 ${f + 1}/${totalFrames} (${pct}%) t=${t.toFixed(2)}s`);
          }
        }
        ff.stdin.end();
        const [code] = await ffExit;
        if (code !== 0) throw new Error(`ffmpeg 编码失败（退出码 ${code}）：${ffErr.trim()}`);

        let motionLogPath = null;
        if (opts.motionLog) {
          motionLogPath = await exportPageMotionLog(page, opts.motionLog);
          if (!motionLogPath && opts.logProgress !== false) {
            console.warn('[render-papercut] WARN 页面未暴露 window.__exportMotionLog / window.exportMotionLog / window.MOTION_SCENE_GRAPH，跳过 motion-log 导出');
          }
        }

        return {
          outPath,
          width,
          height,
          ratio,
          fps,
          format: frameFormat,
          duration: round(clipDur, 3),
          frames: totalFrames,
          nosub: Boolean(opts.nosub),
          audioMix,
          motionLogPath,
        };
      } finally {
        if (audioWorkDir) {
          try { fs.rmSync(audioWorkDir, {recursive: true, force: true}); } catch { /* ignore */ }
        }
      }
    } finally {
      await page.close();
    }
  });

  let richness = null;
  if (!opts.skipRichness) {
    const richDir = opts.outdir ? path.resolve(opts.outdir) : path.join(path.dirname(outPath), 'richness');
    richness = checkRichness(outPath, {outdir: richDir});
  }
  return {...renderInfo, richness};
}

if (isMain(import.meta.url)) {
  (async () => {
    try {
      const opts = parseArgs(process.argv.slice(2));
      if (opts.help || !opts.html) {
        console.log(USAGE);
        process.exit(opts.help ? 0 : 1);
      }

      if (opts.stills) {
        const res = await renderStills(opts.html, opts.stills, opts);
        console.log(`[render-papercut] 静帧导出完成（${res.stills.length} 张，${res.ratio} ${res.width}×${res.height}）：`);
        for (const s of res.stills) console.log(`  - t=${s.t.toFixed(2)}s → ${s.file}`);
        console.log(`  - 480 宽检查图 → ${res.mobileSheet.output} (${res.mobileSheet.width}×${res.mobileSheet.height})`);
      }

      if (opts.checkDeterminism) {
        const det = await checkDeterminism(opts.html, opts);
        console.log(`[render-papercut] 跨序确定性校验（${det.ratio} ${det.width}×${det.height}, duration=${det.duration.toFixed(2)}s）：`);
        for (const c of det.checks) {
          console.log(`  - t=${c.t.toFixed(3)}s: ${c.equal ? 'PASS (逐像素一致)' : `FAIL (差异像素 ${c.diffPixels}, maxDiff=${c.maxChannelDiff})`}`);
        }
        if (!det.passed) {
          console.error('[render-papercut] FAIL 确定性校验未通过：请检查每帧是否复位 Canvas 状态');
          process.exit(1);
        }
        console.log('[render-papercut] PASS 3 时刻跨序 seek 逐像素一致');
      }

      if (!opts.stills && !opts.checkDeterminism) {
        const res = await renderVideo(opts.html, opts);
        console.log(`[render-papercut] 成片完成 → ${res.outPath} (${res.ratio} ${res.width}×${res.height}, ${res.fps}fps, ${res.duration}s, ${res.frames} 帧${res.nosub ? ', 无字幕' : ''})`);
        if (res.audioMix) {
          const am = res.audioMix;
          const bgmDesc = am.music
            ? `${path.basename(am.music.src)} (${am.music.gainDB}dB, ${am.music.talkingSpans} 说话段${am.music.fallback ? ', 回退 paper-blue' : ''})`
            : '无';
          const lnDesc = !am.loudnorm?.enabled
            ? '关闭'
            : (am.loudnorm.skipped ? '跳过(静音)' : am.loudnorm.target);
          console.log(`[render-papercut] 音频混音 → BGM: ${bgmDesc} | SFX: ${am.sfxCount} 条 | loudnorm: ${lnDesc}`);
        }
        if (res.motionLogPath) {
          console.log(`[render-papercut] 运动日志导出 → ${res.motionLogPath}`);
        }
        if (res.richness) {
          console.log(formatRichnessSummary(res.richness));
          if (!res.richness.passed && opts.strict) process.exit(1);
        }
      }
    } catch (err) {
      console.error(`[render-papercut] ERROR ${err.message}`);
      process.exit(1);
    }
  })();
}
