#!/usr/bin/env node
/**
 * MotionCool 2.0 反幻灯片双层动效门禁（library/tools/motion-audit.mjs）
 *
 * 第 1 层（权威层 — 场景图日志 8 项指标 + 静态规则 R6/R10）：
 *   - M1 独立运动体数     : 0.25s 窗口内（排除 bg/fx/camera），位移 > 2px 或状态变化演员数；镜头平均 >= 3，非停顿时刻 >= 1
 *   - M2 词拍事件率       : 关键词绑定命中率 100%（对齐 -3..+1 帧），最大相邻间隔 <= 1.2s（扣停顿），全片 >= 1.0 次/秒
 *   - M3 状态变化占比     : stateChange === true 事件占比 >= 40%
 *   - M4 镜头内阶段数     : > 2.0s 镜头离散状态 >= 2，> 3.5s 镜头 >= 3
 *   - M5 因果链           : 每 8–10 秒至少一条 >= 3 环因果链
 *   - M6 纯镜头运动占比   : 仅 camera/bg/fx 在变的非停顿帧占比 <= 10%
 *   - M7 连续转场率       : 有动机转场（非 hard-cut / curtain-wipe）占比 >= 60%
 *   - M8 单焦点守卫       : 同一时刻 primary 级事件数 <= 1
 *   - R6 缓动静态守卫     : 除非声明 monotonic: true，禁止 linear 出入场缓动
 *   - R10 停顿声明守卫    : 单次停顿 <= 0.5s，每 15s 最多 1 次
 *
 * 第 2 层（像素兜底层 — 扣除仿射镜头运动后的真实局部运动）：
 *   - 调用本地 Python3 + OpenCV，先用 LK 光流 + RANSAC 估计全局相似变换并对齐，再计算 16×9 网格局部运动残差：
 *     - 每镜局部运动格平均占比 >= 8%
 *     - 无局部运动帧占比 <= 10%
 *     - 镜头首尾内容变化占比 >= 20%
 *     - 精准揪出仅靠底板推拉的 Ken Burns 幻灯片镜头
 *
 * 用法：
 *   node library/tools/motion-audit.mjs --log <motion-log.json> [--video <out.mp4>] [--shots <shots.json>] [--strict] [--json [<report.json>]]
 *   node library/tools/motion-audit.mjs --video <out.mp4> [--shots <shots.json>] [--strict] [--json [<report.json>]]
 */
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {isMain} from './talk/common.mjs';

export const FOREGROUND_ROLES = Object.freeze(['character', 'prop', 'type', 'data']);
export const BACKGROUND_ROLES = Object.freeze(['bg', 'fx', 'camera']);
export const MOTIVATED_TRANSITIONS = Object.freeze([
  'match-cut',
  'through-panel',
  'object-wipe',
  'panel-squeeze',
  'whip-pan',
  'page-tear',
  'page-curl',
]);
export const UNMOTIVATED_TRANSITIONS = Object.freeze(['hard-cut', 'curtain-wipe']);

export const LAYER1_THRESHOLDS = Object.freeze({
  M1_MIN_SHOT_AVG_ACTORS: 3.0,
  M1_MIN_NON_HOLD_ACTORS: 1,
  M1_WINDOW_SEC: 0.25,
  M1_MOVE_PX: 2.0,
  M2_MIN_WORD_HIT_RATE: 1.0,
  M2_WORD_OFFSET_MIN_FRAMES: -3,
  M2_WORD_OFFSET_MAX_FRAMES: 1,
  M2_MAX_EVENT_GAP_SEC: 1.2,
  M2_MIN_EVENTS_PER_SEC: 1.0,
  M3_MIN_STATE_CHANGE_RATIO: 0.4,
  M4_MIN_PHASES_OVER_2S: 2,
  M4_MIN_PHASES_OVER_3_5S: 3,
  M5_MIN_CHAIN_DEPTH: 3,
  M5_MAX_INTERVAL_SEC: 10.0,
  M6_MAX_CAMERA_ONLY_RATIO: 0.1,
  M7_MIN_MOTIVATED_TRANSITION_RATIO: 0.6,
  M8_MAX_CONCURRENT_PRIMARY: 1,
  R10_MAX_HOLD_SEC: 0.5,
  R10_HOLD_WINDOW_SEC: 15.0,
  R10_MAX_HOLDS_PER_WINDOW: 1,
});

export const LAYER2_THRESHOLDS = Object.freeze({
  MIN_LOCAL_CELLS_MEAN_PCT: 8.0,
  MAX_ZERO_LOCAL_FRAMES_PCT: 10.0,
  MIN_START_END_CHANGED_PCT: 20.0,
  KEN_BURNS_MAX_LOCAL_PCT: 1.5,
  KEN_BURNS_MIN_ZERO_PCT: 70.0,
  KEN_BURNS_MAX_START_END_PCT: 5.0,
});

const USAGE = '用法：node library/tools/motion-audit.mjs [--log <motion-log.json>] [--video <out.mp4>] [--shots <shots.json>] [--strict] [--warn-only] [--json [<report.json>]]';

function round(n, digits = 3) {
  const f = 10 ** digits;
  return Math.round((Number(n) || 0) * f) / f;
}

function isInsideHolds(t, holds) {
  for (const h of holds) {
    if (t >= h.start - 1e-6 && t <= h.end + 1e-6) return true;
  }
  return false;
}

function holdOverlapSec(a, b, holds) {
  if (!(b > a) || !holds.length) return 0;
  let total = 0;
  for (const h of holds) {
    const lo = Math.max(a, h.start);
    const hi = Math.min(b, h.end);
    if (hi > lo) total += hi - lo;
  }
  return total;
}

function actorChanged(snapA, snapB, movePx = 2.0) {
  if (!snapA && !snapB) return false;
  if (!snapA || !snapB) return true;
  const dx = (Number(snapB.x) || 0) - (Number(snapA.x) || 0);
  const dy = (Number(snapB.y) || 0) - (Number(snapA.y) || 0);
  if (Math.hypot(dx, dy) > movePx) return true;
  if (snapA.state !== snapB.state) return true;
  if (snapA.phase !== snapB.phase) return true;
  if (snapA.display !== snapB.display) return true;
  if (snapA.text !== snapB.text) return true;
  if (
    Number.isFinite(Number(snapA.value))
    && Number.isFinite(Number(snapB.value))
    && Math.abs(Number(snapB.value) - Number(snapA.value)) > 1e-3
  ) {
    return true;
  }
  if (Math.abs((Number(snapB.rot) || 0) - (Number(snapA.rot) || 0)) > 0.02) return true;
  if (Math.abs((Number(snapB.scaleX ?? 1)) - (Number(snapA.scaleX ?? 1))) > 0.02) return true;
  if (Math.abs((Number(snapB.scaleY ?? 1)) - (Number(snapA.scaleY ?? 1))) > 0.02) return true;
  if (Math.abs((Number(snapB.alpha ?? 1)) - (Number(snapA.alpha ?? 1))) > 0.05) return true;
  return false;
}

function getActorRole(actorId, snap, actorRoleMap) {
  if (snap && snap.role) return snap.role;
  if (actorRoleMap.has(actorId)) return actorRoleMap.get(actorId);
  if (actorId === 'camera') return 'camera';
  return null;
}

function normalizeFrames(rawFrames) {
  if (!Array.isArray(rawFrames)) return [];
  return [...rawFrames]
    .filter((f) => f && typeof f === 'object')
    .sort((a, b) => (Number(a.frameIndex) || 0) - (Number(b.frameIndex) || 0));
}

function computeChainsFromEvents(events, precomputedChains) {
  if (Array.isArray(events) && events.length > 0) {
    const byChain = new Map();
    for (const ev of events) {
      const cid = ev.chainId || ev.id || 'chain_unknown';
      if (!byChain.has(cid)) byChain.set(cid, []);
      byChain.get(cid).push(ev);
    }
    const out = [];
    for (const [chainId, list] of byChain.entries()) {
      const maxDepth = list.reduce((m, e) => Math.max(m, Number(e.chainDepth) || 1), 1);
      const times = list.map((e) => e.at).filter((v) => typeof v === 'number' && Number.isFinite(v));
      const ends = list.map((e) => e.end).filter((v) => typeof v === 'number' && Number.isFinite(v));
      out.push({
        chainId,
        startAt: times.length ? Math.min(...times) : null,
        endAt: ends.length ? Math.max(...ends) : null,
        maxDepth,
        eventCount: list.length,
        targets: [...new Set(list.map((e) => e.target).filter(Boolean))],
      });
    }
    out.sort((a, b) => (a.startAt ?? Infinity) - (b.startAt ?? Infinity));
    return out;
  }
  return Array.isArray(precomputedChains) ? precomputedChains : [];
}

/**
 * 第 1 层（权威层）：审计场景图导出日志（M1–M8 + 静态规则 R6/R10）。
 */
export function auditMotionLog(log, overrides = {}) {
  if (!log || typeof log !== 'object') {
    throw new Error('auditMotionLog 需要有效的 motion-log 对象');
  }
  const th = {...LAYER1_THRESHOLDS, ...overrides};
  const fps = Math.max(1, Number(log.fps) || 24);
  const frames = normalizeFrames(log.frames);
  const events = Array.isArray(log.events) ? log.events : [];
  const holds = Array.isArray(log.holds) ? [...log.holds].sort((a, b) => Number(a.start) - Number(b.start)) : [];
  const transitions = Array.isArray(log.transitions) ? log.transitions : [];
  const rawShots = Array.isArray(log.shots) ? [...log.shots].sort((a, b) => Number(a.start) - Number(b.start)) : [];
  const actors = Array.isArray(log.actors) ? log.actors : [];

  const actorRoleMap = new Map();
  for (const a of actors) {
    if (a && a.id && a.role) actorRoleMap.set(a.id, a.role);
  }

  let duration = Number(log.duration) || 0;
  if (frames.length) {
    const lastFrameT = Number(frames[frames.length - 1].t) || 0;
    if (lastFrameT + 1 / fps > duration) duration = lastFrameT + 1 / fps;
  }
  for (const s of rawShots) {
    if (Number(s.end) > duration) duration = Number(s.end);
  }
  for (const e of events) {
    if (Number(e.end) > duration) duration = Number(e.end);
  }
  duration = round(Math.max(0, duration), 4);

  const effectiveShots = rawShots.length > 0
    ? rawShots.map((s, i) => ({
      id: s.id || `shot_${i + 1}`,
      start: Number(s.start) || 0,
      end: Number(s.end) || duration,
    }))
    : (duration > 0 ? [{id: 'full', start: 0, end: duration}] : []);

  // ---- R10：声明停顿合规性（单次 <= 0.5s，每 15s <= 1 次）----
  const r10Violations = [];
  const validHolds = [];
  let lastValidHoldStart = -Infinity;
  for (let i = 0; i < holds.length; i++) {
    const h = holds[i];
    const start = Number(h.start);
    const end = Number(h.end);
    const dur = Number.isFinite(start) && Number.isFinite(end) ? round(end - start, 4) : NaN;
    let ok = true;
    if (!Number.isFinite(dur) || dur <= 0 || dur > th.R10_MAX_HOLD_SEC + 1e-6) {
      ok = false;
      r10Violations.push({
        holdId: h.id || `hold_${i + 1}`,
        start,
        end,
        duration: dur,
        reason: `停顿时长 ${dur}s 超过上限 ${th.R10_MAX_HOLD_SEC}s`,
      });
    }
    if (Number.isFinite(start) && start - lastValidHoldStart < th.R10_HOLD_WINDOW_SEC - 1e-6) {
      ok = false;
      r10Violations.push({
        holdId: h.id || `hold_${i + 1}`,
        start,
        end,
        duration: dur,
        reason: `距上次停顿仅 ${round(start - lastValidHoldStart, 3)}s，违反每 ${th.R10_HOLD_WINDOW_SEC}s 最多 ${th.R10_MAX_HOLDS_PER_WINDOW} 次`,
      });
    }
    if (ok) {
      validHolds.push({id: h.id || `hold_${i + 1}`, start, end, duration: dur, reason: h.reason || 'suspense'});
      lastValidHoldStart = start;
    }
  }
  const r10Passed = r10Violations.length === 0;
  const totalValidHoldSec = validHolds.reduce((sum, h) => sum + h.duration, 0);

  // ---- R6：缓动静态守卫（禁止非 monotonic 的 linear 出入场）----
  const r6Violations = [];
  for (const ev of events) {
    if (String(ev.easing || '').toLowerCase() === 'linear' && !ev.monotonic) {
      r6Violations.push({
        eventId: ev.id,
        target: ev.target,
        action: ev.action,
        at: ev.at,
        easing: ev.easing,
      });
    }
  }
  const r6Passed = r6Violations.length === 0;

  // ---- M1：独立运动体数（0.25s 窗口，排除 bg/fx/camera）----
  const halfWin = Math.max(1, Math.round((th.M1_WINDOW_SEC * fps) / 2));
  const frameMovingCounts = [];
  const shotStatsM1 = effectiveShots.map((s) => ({
    id: s.id,
    start: s.start,
    end: s.end,
    sum: 0,
    count: 0,
    min: Infinity,
  }));

  let minMovingNonHold = Infinity;
  let zeroMovingFrames = 0;

  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const t = Number(f.t) || 0;
    if (isInsideHolds(t, validHolds)) continue;

    const iLo = Math.max(0, i - halfWin);
    const iHi = Math.min(frames.length - 1, i + halfWin);
    const baseActors = frames[iLo].actors || {};
    const fgIds = new Set();
    for (let k = iLo; k <= iHi; k++) {
      const aMap = frames[k].actors || {};
      for (const [aid, snap] of Object.entries(aMap)) {
        const role = getActorRole(aid, snap, actorRoleMap);
        if (FOREGROUND_ROLES.includes(role)) fgIds.add(aid);
      }
    }

    let movingCount = 0;
    for (const aid of fgIds) {
      const baseSnap = baseActors[aid] || null;
      let changed = false;
      for (let k = iLo + 1; k <= iHi; k++) {
        const curSnap = (frames[k].actors || {})[aid] || null;
        if (actorChanged(baseSnap, curSnap, th.M1_MOVE_PX)) {
          changed = true;
          break;
        }
      }
      if (changed) movingCount += 1;
    }

    frameMovingCounts.push({frameIndex: f.frameIndex, t, count: movingCount});
    if (movingCount < minMovingNonHold) minMovingNonHold = movingCount;
    if (movingCount < th.M1_MIN_NON_HOLD_ACTORS) zeroMovingFrames += 1;

    for (const ss of shotStatsM1) {
      if (t >= ss.start - 1e-6 && t <= ss.end + 1e-6) {
        ss.sum += movingCount;
        ss.count += 1;
        if (movingCount < ss.min) ss.min = movingCount;
      }
    }
  }

  const m1OverallAvg = frameMovingCounts.length
    ? frameMovingCounts.reduce((s, r) => s + r.count, 0) / frameMovingCounts.length
    : 0;
  const m1ShotSummaries = shotStatsM1
    .filter((ss) => ss.count > 0)
    .map((ss) => ({
      shot: ss.id,
      avgMovingActors: round(ss.sum / ss.count, 2),
      minMovingActors: ss.min === Infinity ? 0 : ss.min,
      passed: ss.sum / ss.count >= th.M1_MIN_SHOT_AVG_ACTORS && ss.min >= th.M1_MIN_NON_HOLD_ACTORS,
    }));
  const m1FailedShots = m1ShotSummaries.filter((s) => !s.passed);
  const m1MinActual = minMovingNonHold === Infinity ? 0 : minMovingNonHold;
  const m1Passed = frames.length >= 2
    && m1OverallAvg >= th.M1_MIN_SHOT_AVG_ACTORS
    && m1MinActual >= th.M1_MIN_NON_HOLD_ACTORS
    && m1FailedShots.length === 0;

  // ---- M2：词拍事件率 ----
  const wordBoundEvents = events.filter((e) => e && e.wordBinding);
  const wordMisses = [];
  let wordHits = 0;
  for (const ev of wordBoundEvents) {
    const wb = ev.wordBinding;
    const offset = wb.offsetFrames;
    const offsetOk = offset === null || offset === undefined
      ? true
      : (offset >= th.M2_WORD_OFFSET_MIN_FRAMES - 1e-6 && offset <= th.M2_WORD_OFFSET_MAX_FRAMES + 1e-6);
    if (wb.matched && offsetOk) {
      wordHits += 1;
    } else {
      wordMisses.push({
        eventId: ev.id,
        raw: wb.raw,
        matched: Boolean(wb.matched),
        offsetFrames: offset,
      });
    }
  }
  const wordHitRate = wordBoundEvents.length > 0 ? wordHits / wordBoundEvents.length : 1.0;

  const timedEvents = events
    .filter((e) => typeof e.at === 'number' && Number.isFinite(e.at))
    .sort((a, b) => a.at - b.at);

  let maxGapSec = 0;
  let maxGapSpan = null;
  if (timedEvents.length === 0) {
    maxGapSec = Math.max(0, duration - totalValidHoldSec);
    maxGapSpan = {from: 0, to: duration};
  } else {
    // 检查首段间隔、相邻事件间隔、尾段间隔（均扣除合法停顿）
    const points = [
      {at: 0, edge: true},
      ...timedEvents.map((e) => ({at: e.at, id: e.id})),
      ...(duration > timedEvents[timedEvents.length - 1].at ? [{at: duration, edge: true}] : []),
    ];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1].at;
      const b = points[i].at;
      const gap = Math.max(0, (b - a) - holdOverlapSec(a, b, validHolds));
      if (gap > maxGapSec) {
        maxGapSec = gap;
        maxGapSpan = {from: round(a, 3), to: round(b, 3)};
      }
    }
  }

  const effectiveDuration = Math.max(0.1, duration - totalValidHoldSec);
  const eventsPerSec = timedEvents.length / effectiveDuration;
  const m2Passed = wordHitRate >= th.M2_MIN_WORD_HIT_RATE - 1e-9
    && maxGapSec <= th.M2_MAX_EVENT_GAP_SEC + 1e-6
    && eventsPerSec >= th.M2_MIN_EVENTS_PER_SEC - 1e-9;

  // ---- M3：状态变化占比 ----
  const stateChangeEvents = events.filter((e) => e && e.stateChange === true);
  const stateChangeRatio = events.length > 0 ? stateChangeEvents.length / events.length : 0;
  const m3Passed = events.length > 0 && stateChangeRatio >= th.M3_MIN_STATE_CHANGE_RATIO - 1e-9;

  // ---- M4：镜头内阶段数 ----
  const m4Shots = [];
  for (const s of effectiveShots) {
    const shotDur = round(s.end - s.start, 4);
    const required = shotDur > 3.5
      ? th.M4_MIN_PHASES_OVER_3_5S
      : (shotDur > 2.0 ? th.M4_MIN_PHASES_OVER_2S : 1);

    // 方式 A：帧级前景状态签名去重
    const stateSigs = new Set();
    let hasExplicitState = false;
    for (const f of frames) {
      const t = Number(f.t) || 0;
      if (t < s.start - 1e-6 || t > s.end + 1e-6) continue;
      const aMap = f.actors || {};
      const parts = [];
      for (const aid of Object.keys(aMap).sort()) {
        const snap = aMap[aid];
        const role = getActorRole(aid, snap, actorRoleMap);
        if (!FOREGROUND_ROLES.includes(role)) continue;
        if (snap.state !== undefined || snap.phase !== undefined) {
          hasExplicitState = true;
          parts.push(`${aid}:${snap.state ?? ''}/${snap.phase ?? ''}`);
        }
      }
      if (parts.length) stateSigs.add(parts.join('|'));
    }
    const framePhases = hasExplicitState ? stateSigs.size : 0;

    // 方式 B：镜头内部状态变化事件按 0.18s 聚簇计数（初态 = 1 + 内部切换簇数）
    const innerStateEvs = timedEvents
      .filter((e) => e.stateChange === true && e.at > s.start + 0.04 && e.at < s.end - 0.04)
      .sort((a, b) => a.at - b.at);
    let clusters = 0;
    let lastClusterT = -Infinity;
    for (const ev of innerStateEvs) {
      if (ev.at - lastClusterT >= 0.18) {
        clusters += 1;
        lastClusterT = ev.at;
      }
    }
    const eventPhases = 1 + clusters;
    const actualPhases = Math.max(1, framePhases, eventPhases);
    m4Shots.push({
      shot: s.id,
      duration: shotDur,
      phases: actualPhases,
      required,
      passed: actualPhases >= required,
    });
  }
  const m4FailedShots = m4Shots.filter((s) => !s.passed);
  const m4Passed = m4Shots.length > 0 && m4FailedShots.length === 0;

  // ---- M5：因果链（每 8–10 秒至少一条 >= 3 环因果链）----
  const chains = computeChainsFromEvents(events, log.chains);
  const qualifyingChains = chains
    .filter((c) => c.maxDepth >= th.M5_MIN_CHAIN_DEPTH && typeof c.startAt === 'number' && Number.isFinite(c.startAt))
    .sort((a, b) => a.startAt - b.startAt);
  const minRequiredChains = duration > 0 ? Math.max(1, Math.ceil(duration / th.M5_MAX_INTERVAL_SEC)) : 1;
  let maxChainGapSec = 0;
  if (qualifyingChains.length === 0) {
    maxChainGapSec = duration;
  } else {
    const chainTimes = [0, ...qualifyingChains.map((c) => c.startAt), duration];
    for (let i = 1; i < chainTimes.length; i++) {
      const g = Math.max(0, chainTimes[i] - chainTimes[i - 1]);
      if (g > maxChainGapSec) maxChainGapSec = g;
    }
  }
  const m5Passed = qualifyingChains.length >= minRequiredChains
    && (duration <= th.M5_MAX_INTERVAL_SEC || maxChainGapSec <= th.M5_MAX_INTERVAL_SEC + 1e-6);

  // ---- M6：纯镜头/环境运动帧占比 <= 10% ----
  const lagM6 = Math.max(1, Math.round(fps / 12));
  let nonHoldFrameTotal = 0;
  let cameraOnlyFrames = 0;
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const t = Number(f.t) || 0;
    if (isInsideHolds(t, validHolds)) continue;
    nonHoldFrameTotal += 1;

    const iLo = Math.max(0, i - lagM6);
    const iHi = Math.min(frames.length - 1, i + lagM6);
    const baseActors = frames[iLo].actors || {};
    let anyForegroundChanged = false;
    const fgIds = new Set();
    for (let k = iLo; k <= iHi; k++) {
      const aMap = frames[k].actors || {};
      for (const [aid, snap] of Object.entries(aMap)) {
        const role = getActorRole(aid, snap, actorRoleMap);
        if (FOREGROUND_ROLES.includes(role)) fgIds.add(aid);
      }
    }
    for (const aid of fgIds) {
      const baseSnap = baseActors[aid] || null;
      for (let k = iLo + 1; k <= iHi; k++) {
        const curSnap = (frames[k].actors || {})[aid] || null;
        if (actorChanged(baseSnap, curSnap, th.M1_MOVE_PX)) {
          anyForegroundChanged = true;
          break;
        }
      }
      if (anyForegroundChanged) break;
    }
    if (!anyForegroundChanged) cameraOnlyFrames += 1;
  }
  const cameraOnlyRatio = nonHoldFrameTotal > 0 ? cameraOnlyFrames / nonHoldFrameTotal : 1.0;
  const m6Passed = frames.length >= 2 && cameraOnlyRatio <= th.M6_MAX_CAMERA_ONLY_RATIO + 1e-9;

  // ---- M7：连续转场率（有动机转场 >= 60%）----
  const expectedBoundaries = Math.max(transitions.length, Math.max(0, effectiveShots.length - 1));
  let motivatedCount = 0;
  const unmotivatedTransitions = [];
  for (const tr of transitions) {
    const type = String(tr.type || '').trim();
    const isUnmotivated = UNMOTIVATED_TRANSITIONS.includes(type);
    const isMotivated = !isUnmotivated && (Boolean(tr.motivated) || MOTIVATED_TRANSITIONS.includes(type));
    if (isMotivated) motivatedCount += 1;
    else unmotivatedTransitions.push({id: tr.id, at: tr.at, type});
  }
  const m7Applicable = expectedBoundaries > 0;
  const motivatedRatio = m7Applicable ? motivatedCount / expectedBoundaries : 1.0;
  const m7Passed = !m7Applicable || motivatedRatio >= th.M7_MIN_MOTIVATED_TRANSITION_RATIO - 1e-9;

  // ---- M8：单焦点守卫（同一时刻 primary 事件数 <= 1）----
  const primaryEvents = timedEvents.filter((e) => e.priority === 'primary' && typeof e.end === 'number' && e.end > e.at);
  const sweep = [];
  for (const ev of primaryEvents) {
    sweep.push({t: ev.at, delta: 1, id: ev.id});
    sweep.push({t: ev.end - 1e-6, delta: -1, id: ev.id});
  }
  // 同一时刻先出后进，允许严丝合缝的相邻 primary 事件
  sweep.sort((a, b) => a.t - b.t || a.delta - b.delta);
  let activePrimary = 0;
  let maxConcurrentPrimary = 0;
  const activeSet = new Set();
  const primaryConflicts = [];
  for (const pt of sweep) {
    if (pt.delta > 0) {
      activePrimary += 1;
      activeSet.add(pt.id);
      if (activePrimary > maxConcurrentPrimary) maxConcurrentPrimary = activePrimary;
      if (activePrimary > th.M8_MAX_CONCURRENT_PRIMARY) {
        primaryConflicts.push({at: round(pt.t, 4), concurrent: activePrimary, events: [...activeSet]});
      }
    } else {
      activePrimary = Math.max(0, activePrimary - 1);
      activeSet.delete(pt.id);
    }
  }
  const m8Passed = maxConcurrentPrimary <= th.M8_MAX_CONCURRENT_PRIMARY;

  const checks = {
    M1: {
      name: '独立运动体数',
      passed: m1Passed,
      overallAvgActors: round(m1OverallAvg, 2),
      minNonHoldActors: m1MinActual,
      zeroMovingFrames,
      minAvgRequired: th.M1_MIN_SHOT_AVG_ACTORS,
      minInstantRequired: th.M1_MIN_NON_HOLD_ACTORS,
      shots: m1ShotSummaries,
      failedShots: m1FailedShots,
    },
    M2: {
      name: '词拍事件率',
      passed: m2Passed,
      wordBoundTotal: wordBoundEvents.length,
      wordHits,
      wordHitRate: round(wordHitRate, 4),
      wordMisses,
      maxGapSec: round(maxGapSec, 3),
      maxGapSpan,
      maxGapAllowedSec: th.M2_MAX_EVENT_GAP_SEC,
      eventsPerSec: round(eventsPerSec, 3),
      minEventsPerSec: th.M2_MIN_EVENTS_PER_SEC,
    },
    M3: {
      name: '状态变化占比',
      passed: m3Passed,
      stateChangeEvents: stateChangeEvents.length,
      totalEvents: events.length,
      ratio: round(stateChangeRatio, 4),
      minRatio: th.M3_MIN_STATE_CHANGE_RATIO,
    },
    M4: {
      name: '镜头内阶段数',
      passed: m4Passed,
      shots: m4Shots,
      failedShots: m4FailedShots,
    },
    M5: {
      name: '因果链',
      passed: m5Passed,
      qualifyingCount: qualifyingChains.length,
      minRequired: minRequiredChains,
      minDepth: th.M5_MIN_CHAIN_DEPTH,
      maxGapSec: round(maxChainGapSec, 3),
      maxAllowedGapSec: th.M5_MAX_INTERVAL_SEC,
      chains: qualifyingChains,
    },
    M6: {
      name: '纯镜头运动占比',
      passed: m6Passed,
      cameraOnlyFrames,
      nonHoldFrames: nonHoldFrameTotal,
      ratio: round(cameraOnlyRatio, 4),
      maxRatio: th.M6_MAX_CAMERA_ONLY_RATIO,
    },
    M7: {
      name: '连续转场率',
      passed: m7Passed,
      applicable: m7Applicable,
      motivatedCount,
      totalBoundaries: expectedBoundaries,
      ratio: round(motivatedRatio, 4),
      minRatio: th.M7_MIN_MOTIVATED_TRANSITION_RATIO,
      unmotivatedTransitions,
    },
    M8: {
      name: '单焦点守卫',
      passed: m8Passed,
      maxConcurrentPrimary,
      maxAllowed: th.M8_MAX_CONCURRENT_PRIMARY,
      conflicts: primaryConflicts,
    },
    R6: {
      name: '缓动静态守卫（禁用非单调 linear）',
      passed: r6Passed,
      violations: r6Violations,
    },
    R10: {
      name: '停顿声明合规守卫',
      passed: r10Passed,
      declaredHolds: holds.length,
      validHolds: validHolds.length,
      violations: r10Violations,
    },
  };

  const reasons = [];
  if (!checks.M1.passed) {
    reasons.push(`M1 独立运动体数不达标（均值 ${checks.M1.overallAvgActors} < ${th.M1_MIN_SHOT_AVG_ACTORS} 或非停顿最低 ${checks.M1.minNonHoldActors} < ${th.M1_MIN_NON_HOLD_ACTORS}）`);
  }
  if (!checks.M2.passed) {
    reasons.push(`M2 词拍事件率不达标（命中率 ${(wordHitRate * 100).toFixed(1)}%，最大间隔 ${round(maxGapSec, 2)}s，速率 ${round(eventsPerSec, 2)}/s）`);
  }
  if (!checks.M3.passed) {
    reasons.push(`M3 状态变化占比 ${(stateChangeRatio * 100).toFixed(1)}% < ${(th.M3_MIN_STATE_CHANGE_RATIO * 100).toFixed(0)}%`);
  }
  if (!checks.M4.passed) {
    const bad = m4FailedShots.map((s) => `${s.shot}(${s.duration}s:${s.phases}<${s.required})`).join('、');
    reasons.push(`M4 镜头内阶段数不足：${bad}`);
  }
  if (!checks.M5.passed) {
    reasons.push(`M5 因果链不足（>=${th.M5_MIN_CHAIN_DEPTH} 环共 ${qualifyingChains.length}/${minRequiredChains} 条，最大空窗 ${round(maxChainGapSec, 2)}s）`);
  }
  if (!checks.M6.passed) {
    reasons.push(`M6 纯镜头/环境运动帧占比 ${(cameraOnlyRatio * 100).toFixed(1)}% > ${(th.M6_MAX_CAMERA_ONLY_RATIO * 100).toFixed(0)}%`);
  }
  if (!checks.M7.passed) {
    reasons.push(`M7 连续转场率 ${(motivatedRatio * 100).toFixed(1)}% < ${(th.M7_MIN_MOTIVATED_TRANSITION_RATIO * 100).toFixed(0)}%`);
  }
  if (!checks.M8.passed) {
    reasons.push(`M8 单焦点冲突：同一时刻出现 ${maxConcurrentPrimary} 个并发 primary 事件`);
  }
  if (!checks.R6.passed) {
    reasons.push(`R6 存在 ${r6Violations.length} 个未声明 monotonic 的 linear 缓动事件`);
  }
  if (!checks.R10.passed) {
    reasons.push(`R10 存在 ${r10Violations.length} 处停顿声明违规`);
  }

  return {
    layer: 'scene-graph-log',
    passed: reasons.length === 0,
    style: log.style || 'unknown',
    fps,
    duration,
    frameCount: frames.length,
    eventCount: events.length,
    shotCount: effectiveShots.length,
    thresholds: th,
    checks,
    reasons,
  };
}

/* ============================================================================
 * 第 2 层（像素兜底层 — 内嵌 Python3 + OpenCV 仿射光流补偿残差）
 * ============================================================================ */
const LAYER2_PYTHON_SCRIPT = String.raw`
import json, subprocess, sys
import numpy as np
import cv2

video_path = sys.argv[1]
shots_json = sys.argv[2]
sub_override = float(sys.argv[3])

# 探测分辨率与时长
probe_cmd = [
    'ffprobe', '-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height', '-show_entries', 'format=duration',
    '-of', 'json', video_path
]
probe_out = json.loads(subprocess.run(probe_cmd, capture_output=True, text=True, check=True).stdout)
stream = probe_out['streams'][0]
src_w, src_h = int(stream['width']), int(stream['height'])
duration = float(probe_out['format']['duration'])

W = 480
H = max(120, int(round(W * src_h / src_w)))
H = H - (H % 2)
if sub_override >= 0:
    SUB = int(round(sub_override / src_h * H))
elif src_h > src_w:
    SUB = int(round(204.0 / 1440.0 * H))
else:
    SUB = int(round(172.0 / 1080.0 * H))
KH = max(64, H - SUB)
FPS = 24

cmd = [
    'ffmpeg', '-v', 'error', '-i', video_path,
    '-vf', f'scale={W}:{H},format=gray', '-r', str(FPS),
    '-f', 'rawvideo', '-'
]
raw = subprocess.run(cmd, capture_output=True, check=True).stdout
n = len(raw) // (W * H)
if n < 6:
    print(json.dumps({'error': '视频有效帧数不足', 'frameCount': n}, ensure_ascii=False))
    sys.exit(0)

fr = np.frombuffer(raw[: n * W * H], np.uint8).reshape(n, H, W)[:, :KH, :]

def global_align(prev, cur):
    pts = cv2.goodFeaturesToTrack(prev, 400, 0.01, 6)
    if pts is None or len(pts) < 12:
        return np.eye(2, 3, dtype=np.float32)
    nxt, st, _ = cv2.calcOpticalFlowPyrLK(prev, cur, pts, None, winSize=(21, 21), maxLevel=3)
    good = st.reshape(-1) == 1
    if good.sum() < 12:
        return np.eye(2, 3, dtype=np.float32)
    M, _ = cv2.estimateAffinePartial2D(pts[good], nxt[good], method=cv2.RANSAC, ransacReprojThreshold=1.5)
    return M if M is not None else np.eye(2, 3, dtype=np.float32)

GX, GY = 16, 9
def local_cells(prev, cur, thr=22, frac=0.03):
    M = global_align(prev, cur)
    warped = cv2.warpAffine(prev, M, (W, KH), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
    valid = cv2.warpAffine(np.full_like(prev, 255), M, (W, KH), flags=cv2.INTER_NEAREST, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
    valid = cv2.erode(valid, np.ones((7, 7), np.uint8))
    a = cv2.GaussianBlur(warped, (5, 5), 0).astype(np.int16)
    b = cv2.GaussianBlur(cur, (5, 5), 0).astype(np.int16)
    res = np.abs(a - b)
    res[valid == 0] = 0
    mask = (res > thr).astype(np.uint8)
    cw, ch = max(1, W // GX), max(1, KH // GY)
    moving = 0
    for gy in range(GY):
        for gx in range(GX):
            c = mask[gy * ch:(gy + 1) * ch, gx * cw:(gx + 1) * cw]
            if c.size > 0 and c.mean() > frac:
                moving += 1
    raw_mad = float(np.abs(prev.astype(np.int16) - cur.astype(np.int16)).mean())
    res_mad = float(res[valid > 0].mean()) if (valid > 0).any() else 0.0
    scale = float(np.sqrt(M[0, 0] ** 2 + M[1, 0] ** 2))
    return raw_mad, res_mad, moving / float(GX * GY), scale

def detect_shots(frames):
    total_s = len(frames) / float(FPS)
    if len(frames) < FPS * 2:
        return [('SHOT_01', 0.0, round(total_s, 3))]
    gap = 10
    mad_gap = np.array([
        np.abs(frames[i].astype(np.int16) - frames[i - gap].astype(np.int16)).mean()
        for i in range(gap, len(frames))
    ])
    thr = max(22.0, float(np.percentile(mad_gap, 75) * 1.6))
    peaks = []
    for i in range(1, len(mad_gap) - 1):
        if mad_gap[i] > thr and mad_gap[i] >= mad_gap[i - 1] and mad_gap[i] >= mad_gap[i + 1]:
            t_center = (i + gap * 0.5) / float(FPS)
            if t_center < 0.8 or total_s - t_center < 0.8:
                continue
            if not peaks or t_center - peaks[-1][0] >= 1.0:
                peaks.append((t_center, float(mad_gap[i])))
            elif mad_gap[i] > peaks[-1][1]:
                peaks[-1] = (t_center, float(mad_gap[i]))
    if not peaks:
        return [('SHOT_01', 0.0, round(total_s, 3))]
    bounds = [0.0] + [round(p[0], 3) for p in peaks] + [round(total_s, 3)]
    return [(f'SHOT_{idx + 1:02d}', bounds[idx], bounds[idx + 1]) for idx in range(len(bounds) - 1)]

explicit_shots = json.loads(shots_json) if shots_json else None
auto_detected = False
if explicit_shots and len(explicit_shots) > 0:
    shots = [(str(s.get('id', f'SHOT_{i+1:02d}')), float(s['start']), float(s['end'])) for i, s in enumerate(explicit_shots)]
else:
    shots = detect_shots(fr)
    auto_detected = True

rows = []
all_cells = []
for sid, s, e in shots:
    dur = e - s
    trim = min(0.30 if auto_detected else 0.25, dur * 0.20)
    i0 = max(0, int((s + trim) * FPS))
    i1 = min(n, int((e - trim) * FPS))
    if i1 - i0 < 6:
        continue
    lag = 3
    raws, ress, cells = [], [], []
    for i in range(i0 + lag, i1, 2):
        r, rr, c, _ = local_cells(fr[i - lag], fr[i])
        raws.append(r)
        ress.append(rr)
        cells.append(c)
        all_cells.append(c)
    if not cells:
        continue
    _, _, prog, sc = local_cells(fr[i0], fr[i1 - 1])
    arr = np.array(cells)
    rows.append({
        'shot': sid,
        'start': round(s, 3),
        'end': round(e, 3),
        'duration': round(dur, 3),
        'rawMad': round(float(np.mean(raws)), 2),
        'residualMad': round(float(np.mean(ress)), 2),
        'localCellsMeanPct': round(float(arr.mean()) * 100.0, 2),
        'localCellsP90Pct': round(float(np.percentile(arr, 90)) * 100.0, 2),
        'framesWithZeroLocalPct': round(float((arr == 0).mean()) * 100.0, 2),
        'startVsEndChangedCellsPct': round(float(prog) * 100.0, 2),
        'startEndScale': round(float(sc), 3),
    })

overall_arr = np.array(all_cells) if all_cells else np.array([0.0])
result = {
    'width': src_w,
    'height': src_h,
    'analysisGrid': {'width': W, 'height': KH, 'subtitleExcludePx': SUB, 'cellsX': GX, 'cellsY': GY},
    'duration': round(duration, 3),
    'frameCount': n,
    'fps': FPS,
    'autoDetectedShots': auto_detected,
    'shotCount': len(rows),
    'overallLocalCellsMeanPct': round(float(overall_arr.mean()) * 100.0, 2),
    'overallZeroLocalFramesPct': round(float((overall_arr == 0).mean()) * 100.0, 2),
    'overallStartEndChangedMeanPct': round(float(np.mean([r['startVsEndChangedCellsPct'] for r in rows])), 2) if rows else 0.0,
    'shots': rows,
}
print(json.dumps(result, ensure_ascii=False))
`;

/**
 * 第 2 层（像素兜底层）：对任意 MP4 执行仿射镜头补偿后的真实局部运动审计。
 */
export function auditVideoPixels(videoPath, {
  shots = null,
  sub = -1,
  thresholds = LAYER2_THRESHOLDS,
} = {}) {
  const absVideo = path.resolve(videoPath);
  if (!fs.existsSync(absVideo)) {
    throw new Error(`找不到视频文件：${absVideo}`);
  }
  const th = {...LAYER2_THRESHOLDS, ...thresholds};
  const shotsArg = Array.isArray(shots) && shots.length > 0 ? JSON.stringify(shots) : '';

  let rawOut;
  try {
    rawOut = execFileSync(
      'python3',
      ['-c', LAYER2_PYTHON_SCRIPT, absVideo, shotsArg, String(sub)],
      {encoding: 'utf8', maxBuffer: 64 * 1024 * 1024},
    );
  } catch (err) {
    const detail = err.stderr?.toString().trim() || err.message;
    throw new Error(`第 2 层像素审计执行失败（请确认 python3 + opencv-python + ffmpeg 可用）：${detail}`);
  }

  const data = JSON.parse(rawOut);
  if (data.error) {
    throw new Error(`第 2 层像素审计失败：${data.error}`);
  }

  const annotatedShots = (data.shots || []).map((s) => {
    const localOk = s.localCellsMeanPct >= th.MIN_LOCAL_CELLS_MEAN_PCT;
    const zeroOk = s.framesWithZeroLocalPct <= th.MAX_ZERO_LOCAL_FRAMES_PCT;
    const progOk = s.startVsEndChangedCellsPct >= th.MIN_START_END_CHANGED_PCT;
    const isKenBurnsSlideshow = s.localCellsMeanPct < th.KEN_BURNS_MAX_LOCAL_PCT
      && s.framesWithZeroLocalPct >= th.KEN_BURNS_MIN_ZERO_PCT
      && s.startVsEndChangedCellsPct < th.KEN_BURNS_MAX_START_END_PCT;
    return {
      ...s,
      isKenBurnsSlideshow,
      passed: localOk && zeroOk && progOk && !isKenBurnsSlideshow,
      checks: {localOk, zeroOk, progOk},
    };
  });

  const slideshowShots = annotatedShots.filter((s) => s.isKenBurnsSlideshow);
  const failedShots = annotatedShots.filter((s) => !s.passed);
  const overallLocalOk = data.overallLocalCellsMeanPct >= th.MIN_LOCAL_CELLS_MEAN_PCT;
  const overallZeroOk = data.overallZeroLocalFramesPct <= th.MAX_ZERO_LOCAL_FRAMES_PCT;
  const overallProgOk = data.overallStartEndChangedMeanPct >= th.MIN_START_END_CHANGED_PCT;

  const reasons = [];
  if (slideshowShots.length > 0) {
    const list = slideshowShots
      .map((s) => `${s.shot}(${s.start.toFixed(1)}–${s.end.toFixed(1)}s: 局部 ${s.localCellsMeanPct}% / 无动帧 ${s.framesWithZeroLocalPct}% / 首尾变 ${s.startVsEndChangedCellsPct}%)`)
      .join('；');
    reasons.push(`检出 ${slideshowShots.length} 个底板推拉 Ken Burns 幻灯片镜头：${list}`);
  }
  if (!overallLocalOk) {
    reasons.push(`全片补偿后局部运动格均值 ${data.overallLocalCellsMeanPct}% < ${th.MIN_LOCAL_CELLS_MEAN_PCT}%`);
  }
  if (!overallZeroOk) {
    reasons.push(`全片无局部运动帧占比 ${data.overallZeroLocalFramesPct}% > ${th.MAX_ZERO_LOCAL_FRAMES_PCT}%`);
  }
  if (!overallProgOk) {
    reasons.push(`镜头首尾内容变化均值 ${data.overallStartEndChangedMeanPct}% < ${th.MIN_START_END_CHANGED_PCT}%`);
  }
  if (failedShots.length > 0 && slideshowShots.length === 0) {
    reasons.push(`${failedShots.length}/${annotatedShots.length} 个镜头未通过像素局部运动门槛`);
  }

  return {
    layer: 'pixel-fallback',
    video: absVideo,
    passed: reasons.length === 0 && failedShots.length === 0,
    thresholds: th,
    meta: {
      width: data.width,
      height: data.height,
      duration: data.duration,
      frameCount: data.frameCount,
      fps: data.fps,
      analysisGrid: data.analysisGrid,
      autoDetectedShots: data.autoDetectedShots,
    },
    metrics: {
      shotCount: annotatedShots.length,
      overallLocalCellsMeanPct: data.overallLocalCellsMeanPct,
      overallZeroLocalFramesPct: data.overallZeroLocalFramesPct,
      overallStartEndChangedMeanPct: data.overallStartEndChangedMeanPct,
      slideshowShotCount: slideshowShots.length,
      failedShotCount: failedShots.length,
    },
    slideshowShots,
    failedShots,
    shots: annotatedShots,
    reasons,
  };
}

/** 综合运行双层审计（可仅日志、仅视频或双层同跑）。 */
export function runMotionAudit({
  log = null,
  logPath = null,
  videoPath = null,
  shots = null,
  sub = -1,
  layer1Thresholds = {},
  layer2Thresholds = {},
} = {}) {
  let loadedLog = log;
  if (!loadedLog && logPath) {
    loadedLog = JSON.parse(fs.readFileSync(path.resolve(logPath), 'utf8'));
  }
  if (!loadedLog && !videoPath) {
    throw new Error('至少需要提供 --log <motion-log.json> 或 --video <out.mp4>');
  }

  const layer1 = loadedLog ? auditMotionLog(loadedLog, layer1Thresholds) : null;
  const resolvedShots = shots || (loadedLog && Array.isArray(loadedLog.shots) && loadedLog.shots.length ? loadedLog.shots : null);
  const layer2 = videoPath ? auditVideoPixels(videoPath, {shots: resolvedShots, sub, thresholds: layer2Thresholds}) : null;

  const reasons = [
    ...(layer1 ? layer1.reasons.map((r) => `[L1] ${r}`) : []),
    ...(layer2 ? layer2.reasons.map((r) => `[L2] ${r}`) : []),
  ];

  return {
    tool: 'motion-audit',
    schemaVersion: 1,
    passed: (!layer1 || layer1.passed) && (!layer2 || layer2.passed),
    layer1,
    layer2,
    reasons,
  };
}

export function formatAuditSummary(report) {
  const lines = [];
  if (report.layer1) {
    const l1 = report.layer1;
    const c = l1.checks;
    lines.push(`[motion-audit][L1 场景图日志] style=${l1.style} | ${l1.duration}s (${l1.frameCount} 帧 @ ${l1.fps}fps, ${l1.eventCount} 事件, ${l1.shotCount} 镜)`);
    lines.push(`  M1 独立运动体数 : ${c.M1.passed ? 'PASS' : 'FAIL'} (均值 ${c.M1.overallAvgActors} >= ${c.M1.minAvgRequired}, 最低 ${c.M1.minNonHoldActors} >= ${c.M1.minInstantRequired})`);
    lines.push(`  M2 词拍事件率   : ${c.M2.passed ? 'PASS' : 'FAIL'} (词命中 ${(c.M2.wordHitRate * 100).toFixed(1)}%, 最大间隔 ${c.M2.maxGapSec}s <= ${c.M2.maxGapAllowedSec}s, ${c.M2.eventsPerSec}/s >= ${c.M2.minEventsPerSec}/s)`);
    lines.push(`  M3 状态变化占比 : ${c.M3.passed ? 'PASS' : 'FAIL'} (${(c.M3.ratio * 100).toFixed(1)}% >= ${(c.M3.minRatio * 100).toFixed(0)}%)`);
    lines.push(`  M4 镜头内阶段数 : ${c.M4.passed ? 'PASS' : 'FAIL'} (不合格镜头 ${c.M4.failedShots.length}/${c.M4.shots.length})`);
    lines.push(`  M5 因果链       : ${c.M5.passed ? 'PASS' : 'FAIL'} (>=${c.M5.minDepth} 环 ${c.M5.qualifyingCount}/${c.M5.minRequired} 条, 最大空窗 ${c.M5.maxGapSec}s <= ${c.M5.maxAllowedGapSec}s)`);
    lines.push(`  M6 纯镜头帧占比 : ${c.M6.passed ? 'PASS' : 'FAIL'} (${(c.M6.ratio * 100).toFixed(1)}% <= ${(c.M6.maxRatio * 100).toFixed(0)}%)`);
    lines.push(`  M7 连续转场率   : ${c.M7.passed ? 'PASS' : 'FAIL'} (${c.M7.applicable ? `${(c.M7.ratio * 100).toFixed(1)}% >= ${(c.M7.minRatio * 100).toFixed(0)}%` : '单镜无切点'})`);
    lines.push(`  M8 单焦点守卫   : ${c.M8.passed ? 'PASS' : 'FAIL'} (最大并发 primary=${c.M8.maxConcurrentPrimary} <= ${c.M8.maxAllowed})`);
    lines.push(`  R6 缓动静态守卫 : ${c.R6.passed ? 'PASS' : 'FAIL'} (违规 ${c.R6.violations.length} 处)`);
    lines.push(`  R10 停顿合规性  : ${c.R10.passed ? 'PASS' : 'FAIL'} (违规 ${c.R10.violations.length} 处)`);
  }
  if (report.layer2) {
    const l2 = report.layer2;
    const m = l2.metrics;
    lines.push(`[motion-audit][L2 像素兜底] ${path.basename(l2.video)} | ${l2.meta.width}×${l2.meta.height} | ${l2.meta.duration}s (${m.shotCount} 镜${l2.meta.autoDetectedShots ? ', 自动切镜' : ''})`);
    lines.push(`  全片均值: 局部运动格 ${m.overallLocalCellsMeanPct}% (要求 >= ${l2.thresholds.MIN_LOCAL_CELLS_MEAN_PCT}%) | 无局部运动帧 ${m.overallZeroLocalFramesPct}% (要求 <= ${l2.thresholds.MAX_ZERO_LOCAL_FRAMES_PCT}%) | 首尾变化 ${m.overallStartEndChangedMeanPct}% (要求 >= ${l2.thresholds.MIN_START_END_CHANGED_PCT}%)`);
    lines.push(`  幻灯片底板镜头: ${m.slideshowShotCount} 个 | 未达标镜头: ${m.failedShotCount}/${m.shotCount}`);
    for (const s of l2.shots) {
      const tag = s.isKenBurnsSlideshow ? 'SLIDESHOW!' : (s.passed ? 'PASS' : 'FAIL');
      lines.push(`    ${s.shot.padEnd(9)} ${s.start.toFixed(2)}–${s.end.toFixed(2)}s (${s.duration.toFixed(2)}s) | 局部 ${String(s.localCellsMeanPct).padStart(5)}% | 无动帧 ${String(s.framesWithZeroLocalPct).padStart(5)}% | 首尾变 ${String(s.startVsEndChangedCellsPct).padStart(5)}% | ${tag}`);
    }
  }
  lines.push(report.passed ? '[motion-audit] PASS 反幻灯片双层门禁通过' : `[motion-audit] FAIL ${report.reasons.join(' | ')}`);
  return lines.join('\n');
}

function parseArgs(argv) {
  const opts = {
    logPath: null,
    videoPath: null,
    shotsPath: null,
    sub: -1,
    strict: false,
    warnOnly: false,
    jsonOut: null,
    jsonStdout: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--log') opts.logPath = argv[++i];
    else if (a === '--video') opts.videoPath = argv[++i];
    else if (a === '--shots') opts.shotsPath = argv[++i];
    else if (a === '--sub') opts.sub = Number(argv[++i]);
    else if (a === '--strict') opts.strict = true;
    else if (a === '--warn-only') opts.warnOnly = true;
    else if (a === '--json') {
      const next = argv[i + 1];
      if (next && !next.startsWith('-')) {
        opts.jsonOut = argv[++i];
      } else {
        opts.jsonStdout = true;
      }
    } else if (a === '-h' || a === '--help') opts.help = true;
    else throw new Error(`未知参数：${a}`);
  }
  return opts;
}

if (isMain(import.meta.url)) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help || (!opts.logPath && !opts.videoPath)) {
      console.log(USAGE);
      process.exit(opts.help ? 0 : 1);
    }
    const shots = opts.shotsPath ? JSON.parse(fs.readFileSync(path.resolve(opts.shotsPath), 'utf8')) : null;
    const report = runMotionAudit({
      logPath: opts.logPath,
      videoPath: opts.videoPath,
      shots,
      sub: opts.sub,
    });
    if (opts.jsonOut) {
      const absOut = path.resolve(opts.jsonOut);
      fs.mkdirSync(path.dirname(absOut), {recursive: true});
      fs.writeFileSync(absOut, `${JSON.stringify(report, null, 2)}\n`);
    }
    if (opts.jsonStdout) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(formatAuditSummary(report));
      if (opts.jsonOut) console.log(`  JSON 报告: ${path.resolve(opts.jsonOut)}`);
    }
    const shouldFail = !report.passed && (!opts.warnOnly || opts.strict);
    process.exitCode = shouldFail ? 1 : 0;
  } catch (err) {
    console.error(`[motion-audit] ERROR ${err.message}`);
    process.exitCode = 1;
  }
}
