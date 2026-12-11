import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const round = (n) => Math.round(n * 1000) / 1000;
export const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
export function writeJson(p, data) {
  fs.mkdirSync(path.dirname(p), {recursive: true});
  fs.writeFileSync(p, JSON.stringify(data, null, 2) + '\n');
}
export function run(command, args, options = {}) {
  try {
    return execFileSync(command, args, {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024, ...options});
  } catch (err) {
    throw new Error(`${command} 失败：${err.stderr?.toString().trim() || err.message}`);
  }
}
export const probe = (p) => JSON.parse(run('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', p]));
export const slugOf = (plan, planPath) => (plan.slug || path.basename(planPath).replace(/\.cards\.json$|\.json$/g, '')).replace(/[^a-zA-Z0-9_-]/g, '-');
export function stampOf(p, extra = '') {
  const st = fs.statSync(p);
  return crypto.createHash('md5').update(`${p}|${st.size}|${st.mtimeMs}|${extra}`).digest('hex').slice(0, 10);
}
// 与 build 的缓存约定一致；先产出临时文件，失败不会留下新 key 或半个成品。
export function cached(dest, key, make) {
  const keyFile = `${dest}.key`;
  if (fs.existsSync(dest) && fs.existsSync(keyFile) && fs.readFileSync(keyFile, 'utf8') === key) return true;
  fs.mkdirSync(path.dirname(dest), {recursive: true});
  const temp = `${dest}.${process.pid}.tmp${path.extname(dest)}`;
  try {
    make(temp);
    fs.renameSync(temp, dest);
    fs.writeFileSync(keyFile, key);
  } finally {
    fs.rmSync(temp, {force: true});
  }
  return false;
}
export function validateSegments(segments) {
  if (!Array.isArray(segments) || !segments.length) throw new Error('plan 没有 segments');
  const ids = new Set();
  for (const s of segments) {
    if (!/^[a-zA-Z0-9_-]+$/.test(s.id || '') || ids.has(s.id)) throw new Error(`段 id 非法或重复：${s.id}`);
    ids.add(s.id);
    if (!Number.isFinite(s.start) || !Number.isFinite(s.end) || s.start < 0 || s.end <= s.start) throw new Error(`${s.id} 的 start/end 不对`);
    if (!['aroll', 'broll', 'screen'].includes(s.type || 'aroll')) throw new Error(`${s.id} 的 type 不支持：${s.type}`);
  }
}
export function findScreen(project, id) {
  const candidates = ['mp4', 'mov'].map((ext) => path.join(project, 'input/screens', `${id}.${ext}`)).filter((p) => fs.existsSync(p));
  if (candidates.length > 1) throw new Error(`${id} 同时存在 mp4 和 mov，请只保留一个录屏源文件`);
  return candidates[0] || null;
}
/** 这个模块是不是被 node 直接运行的（而不是被 import）。两边都取真实路径再比：路径里有软链（如 macOS 的 /tmp）时也认得出。 */
export function isMain(url) {
  if (!process.argv[1]) return false;
  const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
  return real(process.argv[1]) === real(fileURLToPath(url));
}
export function cli(main) {
  try { main(); } catch (err) { console.error(`[talk] ${err.message}`); process.exitCode = 1; }
}
