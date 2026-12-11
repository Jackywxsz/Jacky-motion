// 配乐：plan.audio.music = {file, gain?}；不写用风格默认曲，写 null 不要配乐。
// build 时把配乐预混成一条和成片等长的铺底 WAV（public/media/<片>/music-bed.wav），作为一条 <audio> 交给 HyperFrames 和人声相加；
// finish 照常对整条混音做 -12 LUFS。所以只要过 build，真人原声片和 TTS 配音片的配乐规则完全一样。
//
// 铺底的做法（沿用旧版 Remotion 的标准）：
//   - 响度：把配乐的平均电平拉到 -34 dB（旧版 -38 dB，11-25 Jacky 听后要求稍响）；同时保证比人声整体低至少 16 LU（人声本来就小时跟着再压）。
//     plan 的 gain 是在这个自动值上再加减的 dB（+3 更响、-3 更轻）。
//   - 句间空档：按逐字时间，说话区间前后各留 0.2 秒；空档里配乐抬 3 dB，0.25 秒渐变。
//   - 首尾：开头 1 秒淡入、结尾 1.5 秒淡出（平方曲线，前后 0.5 秒几乎听不到）。
//   - 循环：先裁掉曲子首尾的静音和衰减尾巴，成片比曲子长就接着循环，接缝做 1.5 秒等功率交叉淡化，听不到硬切和断档。
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync, spawnSync} from 'node:child_process';
import {ROOT} from './common.mjs';

// 每个风格一首默认配乐（相对 library/）。新增风格：建 music/<风格>/ 放曲子和来源说明，在这里登记。
export const DEFAULT_STYLE = 'paper-blue';
export const DEFAULT_MUSIC = {'paper-blue': 'music/paper-blue/default.mp3'};
export const MIX = {
  targetDB: -34, // 配乐平均电平（dBFS，volumedetect 的 mean_volume 口径）
  underVoiceLU: 16, // 至少比人声低这么多 LU
  liftDB: 3, // 句间空档抬多少
  pad: 0.2, // 说话区间前后各留多少秒算“在说话”
  ramp: 0.25, // 抬升 / 回落的渐变秒数
  fadeIn: 1,
  fadeOut: 1.5,
  crossfade: 1.5,
  autoRange: [-30, 6], // 自动增益的上下限
  gainRange: [-20, 12], // plan 里 gain 允许的范围
  sampleRate: 48000,
};
const KEYS = ['file', 'gain'];
const SHAPE = '要写成 {"file": "input/music.mp3"}（可加 "gain": -3 这类 dB 值），不要配乐写 "music": null';

/** 这条片用哪首配乐。返回 null（不要配乐 / 还没定声音）或 {file 绝对路径, shown 显示用, gain 用户加减 dB, isDefault}。写错就抛错，信息里写明是 plan 的哪一项、哪个路径。 */
export function musicSpec(plan, assetsRoot) {
  const audio = plan && plan.audio;
  if (!audio || typeof audio !== 'object') return null; // 分镜阶段还没定声音
  if (!('music' in audio)) {
    const rel = DEFAULT_MUSIC[DEFAULT_STYLE];
    const file = path.join(ROOT, rel);
    if (!fs.existsSync(file)) throw new Error(`默认配乐不见了：${file}（Skill 不完整，library/${rel}）。不要配乐就在 plan.audio 里写 "music": null`);
    return {file, shown: `默认配乐 library/${rel}`, gain: 0, isDefault: true};
  }
  const m = audio.music;
  if (m === null) return null;
  if (!m || typeof m !== 'object' || Array.isArray(m)) throw new Error(`plan.audio.music ${SHAPE}；现在是 ${JSON.stringify(m)}`);
  const extra = Object.keys(m).filter((k) => !KEYS.includes(k));
  if (extra.length) throw new Error(`plan.audio.music 只认 file、gain，多了 ${extra.join('、')}`);
  if (typeof m.file !== 'string' || !m.file.trim()) throw new Error(`plan.audio.music.file 没写：${SHAPE}`);
  if (m.gain !== undefined && !(typeof m.gain === 'number' && m.gain >= MIX.gainRange[0] && m.gain <= MIX.gainRange[1])) {
    throw new Error(`plan.audio.music.gain 要写 ${MIX.gainRange[0]} 到 ${MIX.gainRange[1]} 的数字（dB，在自动铺底电平上加减；+3 更响、-3 更轻），现在是 ${JSON.stringify(m.gain)}`);
  }
  const file = path.resolve(assetsRoot, m.file);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    throw new Error(`plan.audio.music.file 找不到配乐文件：${file}（plan 里写的是 "${m.file}"，相对 ${assetsRoot}）。改成存在的文件；不要配乐写 "music": null`);
  }
  return {file, shown: m.file, gain: m.gain || 0, isDefault: false};
}

/** check-plan 用：返回错误列表。 */
export function checkMusic(plan, dir) {
  try {
    musicSpec(plan, path.resolve(dir, plan.assetsRoot || '.'));
    return [];
  } catch (err) {
    return [err.message];
  }
}

/** 说话区间（成片时间，秒）：逐字时间减去起点 base，前后各留 pad，重叠的合并。 */
export function talkingSpans(words, base, duration, pad = MIX.pad) {
  const spans = [];
  for (const w of [...(words || [])].sort((a, b) => a.s - b.s)) {
    if (!Number.isFinite(w.s) || !Number.isFinite(w.e)) continue;
    const s = Math.max(0, w.s - base - pad), e = Math.min(duration, w.e - base + pad);
    if (e <= s) continue;
    const last = spans.at(-1);
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else spans.push([s, e]);
  }
  return spans;
}

const dB = (x) => (x > 0 ? 20 * Math.log10(x) : -Infinity);
const amp = (d) => Math.pow(10, d / 20);

/** 曲子能循环的部分：50ms 窗，比中位电平低 15 dB 以上的首尾（静音、衰减尾巴）裁掉。mono 是单声道样本。 */
export function loopRegion(mono, sr) {
  const win = Math.max(1, Math.round(sr * 0.05));
  const levels = [];
  for (let i = 0; i + win <= mono.length; i += win) {
    let sum = 0;
    for (let j = i; j < i + win; j++) sum += mono[j] * mono[j];
    levels.push(dB(Math.sqrt(sum / win)));
  }
  if (!levels.length) return {start: 0, end: mono.length};
  const sorted = levels.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return {start: 0, end: mono.length};
  const threshold = sorted[Math.floor(sorted.length / 2)] - 15;
  const first = levels.findIndex((l) => l >= threshold);
  let last = levels.length - 1;
  while (last > first && !(levels[last] >= threshold)) last--;
  return {start: first * win, end: Math.min(mono.length, (last + 1) * win)};
}

/** 循环取样：第 n 个输出样本来自曲子 [start, end) 的哪里；接缝处返回两个来源和等功率权重。 */
export function loopTap(n, {start, end}, xfade) {
  const L = end - start;
  const X = Math.max(0, Math.min(xfade, Math.floor(L / 4)));
  const P = L - X;
  const k = Math.floor(n / P), off = n - k * P;
  if (k === 0 || off >= X) return [[start + off, 1]];
  const t = (off + 0.5) / X;
  return [[start + off, Math.sin((Math.PI / 2) * t)], [start + off + P, Math.cos((Math.PI / 2) * t)]];
}

/** 每个样本的增益（线性）：基础 dB + 空档抬升（0.25 秒渐变）× 首尾淡入淡出。按 10ms 控制点算，样本间线性插值。 */
export function envelope(duration, spans, gainDB, {sr = MIX.sampleRate, liftDB = MIX.liftDB, ramp = MIX.ramp, fadeIn = MIX.fadeIn, fadeOut = MIX.fadeOut} = {}) {
  const step = 0.01;
  const nCtl = Math.ceil(duration / step) + 2;
  const target = new Float64Array(nCtl);
  let si = 0;
  for (let i = 0; i < nCtl; i++) {
    const t = i * step;
    while (si < spans.length && spans[si][1] <= t) si++;
    const talking = si < spans.length && spans[si][0] <= t;
    target[i] = talking ? 0 : liftDB;
  }
  // 抬升做成渐变：对目标值做 ramp 宽的滑动平均。
  const half = Math.max(0, Math.round(ramp / step / 2));
  const prefix = new Float64Array(nCtl + 1);
  for (let i = 0; i < nCtl; i++) prefix[i + 1] = prefix[i] + target[i];
  const ctl = new Float64Array(nCtl);
  for (let i = 0; i < nCtl; i++) {
    const a = Math.max(0, i - half), b = Math.min(nCtl, i + half + 1);
    ctl[i] = gainDB + (prefix[b] - prefix[a]) / (b - a);
  }
  const total = Math.round(duration * sr);
  const out = new Float32Array(total);
  const fin = Math.min(fadeIn, duration / 3), fout = Math.min(fadeOut, duration / 3);
  for (let n = 0; n < total; n++) {
    const t = n / sr;
    const x = t / step, i = Math.floor(x), f = x - i;
    const d = ctl[i] + (ctl[Math.min(i + 1, nCtl - 1)] - ctl[i]) * f;
    let g = amp(d);
    if (t < fin) g *= (t / fin) ** 2;
    const left = duration - t;
    if (left < fout) g *= Math.max(0, left / fout) ** 2;
    out[n] = g;
  }
  return out;
}

function decode(file, sr) {
  const buf = execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-i', file, '-map', '0:a:0', '-vn', '-ac', '2', '-ar', String(sr), '-f', 'f32le', '-'], {maxBuffer: 2 * 1024 * 1024 * 1024});
  return new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 4));
}

/** 整体响度（LUFS，ebur128）：只量 [start, start+duration) 这一截。全静音或量不出返回 null。 */
export function loudness(file, start, duration) {
  if (!file || !fs.existsSync(file)) return null;
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-nostdin', '-ss', String(start), '-t', String(duration), '-i', file, '-map', '0:a:0', '-vn', '-af', 'ebur128', '-f', 'null', '-'], {encoding: 'utf8', maxBuffer: 64 * 1024 * 1024});
  if (r.status !== 0) return null;
  const stderr = r.stderr || '';
  const m = stderr.slice(stderr.lastIndexOf('Summary:')).match(/I:\s+(-?\d+(?:\.\d+)?)\s+LUFS/);
  const v = m ? Number(m[1]) : NaN;
  return Number.isFinite(v) && v > -70 ? v : null;
}

/** 平均电平（dBFS，两声道合起来的 RMS，和 volumedetect 的 mean_volume 同口径）。 */
const rmsDB = (stereo, from, to) => {
  let sum = 0, n = 0;
  for (let i = from * 2; i < to * 2; i++) { sum += stereo[i] * stereo[i]; n++; }
  return dB(Math.sqrt(sum / Math.max(1, n)));
};

function writeWav(file, interleaved, sr) {
  const data = Buffer.alloc(interleaved.length * 2);
  for (let i = 0; i < interleaved.length; i++) {
    const v = Math.max(-1, Math.min(1, interleaved[i]));
    data.writeInt16LE(Math.round(v * 32767), i * 2);
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22);
  h.writeUInt32LE(sr, 24); h.writeUInt32LE(sr * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(data.length, 40);
  fs.writeFileSync(file, Buffer.concat([h, data]));
}

/**
 * 生成铺底 WAV。
 * @param {object} o
 * @param {string} o.src 配乐文件
 * @param {string} o.dest 输出 WAV
 * @param {number} o.duration 成片秒数
 * @param {Array<{s:number,e:number}>} o.words 逐字时间（人声原始时间）
 * @param {number} [o.base] 成片 0 秒对应人声的第几秒
 * @param {number} [o.gain] 用户在自动电平上加减的 dB
 * @param {number|null} [o.voiceLUFS] 人声整体响度；null 表示量不出（不做“低于人声”保护）
 */
export function makeMusicBed({src, dest, duration, words, base = 0, gain = 0, voiceLUFS = null}) {
  const sr = MIX.sampleRate;
  const stereo = decode(src, sr);
  const frames = Math.floor(stereo.length / 2);
  if (frames < sr) throw new Error(`配乐太短或读不出声音：${src}（不到 1 秒）`);
  const mono = new Float32Array(frames);
  for (let i = 0; i < frames; i++) mono[i] = (stereo[2 * i] + stereo[2 * i + 1]) / 2;
  const region = loopRegion(mono, sr);
  const meanDB = rmsDB(stereo, region.start, region.end);
  if (!Number.isFinite(meanDB)) throw new Error(`配乐是全静音：${src}`);
  let autoDB = Math.max(MIX.autoRange[0], Math.min(MIX.autoRange[1], MIX.targetDB - meanDB));
  // 和人声比要同口径：配乐也用 ebur128 量 LUFS（量不出时按 RMS + 2.3 估，立体声 LUFS 通常比单声道 RMS 高 2–3）。
  const musicLUFS = loudness(src, region.start / sr, (region.end - region.start) / sr) ?? meanDB + 2.3;
  let limitedByVoice = false;
  if (Number.isFinite(voiceLUFS) && musicLUFS + autoDB > voiceLUFS - MIX.underVoiceLU) {
    autoDB = voiceLUFS - MIX.underVoiceLU - musicLUFS;
    limitedByVoice = true;
  }
  const gainDB = autoDB + gain;
  const spans = talkingSpans(words, base, duration);
  const env = envelope(duration, spans, gainDB, {sr});
  const xfade = Math.round(MIX.crossfade * sr);
  const out = new Float32Array(env.length * 2);
  for (let n = 0; n < env.length; n++) {
    let l = 0, r = 0;
    for (const [i, w] of loopTap(n, region, xfade)) { l += stereo[2 * i] * w; r += stereo[2 * i + 1] * w; }
    out[2 * n] = l * env[n];
    out[2 * n + 1] = r * env[n];
  }
  writeWav(dest, out, sr);
  const L = region.end - region.start;
  const X = Math.max(0, Math.min(xfade, Math.floor(L / 4)));
  const loopSeconds = L / sr, period = (L - X) / sr;
  const seams = [];
  for (let t = period; t < duration; t += period) seams.push(Math.round(t * 1000) / 1000);
  return {
    meanDB: +meanDB.toFixed(1), musicLUFS: +musicLUFS.toFixed(1), autoDB: +autoDB.toFixed(1), gainDB: +gainDB.toFixed(1), userGain: gain, voiceLUFS, limitedByVoice,
    loop: {startSeconds: +(region.start / sr).toFixed(3), endSeconds: +(region.end / sr).toFixed(3), seconds: +loopSeconds.toFixed(3), crossfadeSeconds: X / sr, seams},
    talkingSpans: spans.length,
  };
}
