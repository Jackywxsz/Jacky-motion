/* MotionCool 2.0 公共动效核心引擎（library/styles/_shared/motion-core.js）
 *
 * 全 10 套风格共用的确定性动效内核，实现「演员化场景图 + 词拍编排 + 因果链解析 + 闭式物理原语 + 连续世界镜头」。
 * 清晰整合仓库既有物理与表演模块：
 *   - style-physics.js    （10 套风格专属运动物理原语）
 *   - mechanisms.js       （6 大物理机制可视化组件）
 *   - character-acting.js （8 叙事动作与舞台因果联动）
 *
 * 工程红线：
 *   - 100% MIT 自研、零外部运行时依赖
 *   - 浏览器挂载 window.JACKY_MOTION_CORE，兼容 Node CommonJS / ESM 导入
 *   - 零 Math.random()、零 ctx.strokeText()
 *   - 所有物理公式采用闭式确定性解析解，任意时刻正序/乱序 seek(t) 逐字段完全一致
 */
(function (root) {
  'use strict';

  const TAU = Math.PI * 2;
  const EPS = 1e-9;

  const ACTOR_ROLES = Object.freeze([
    'character',
    'prop',
    'type',
    'data',
    'bg',
    'fx',
    'camera',
  ]);

  const FOREGROUND_ROLES = Object.freeze([
    'character',
    'prop',
    'type',
    'data',
  ]);

  const EVENT_PRIORITIES = Object.freeze([
    'primary',
    'secondary',
    'ambient',
  ]);

  const MOTIVATED_TRANSITIONS = Object.freeze([
    'match-cut',
    'through-panel',
    'object-wipe',
    'panel-squeeze',
    'whip-pan',
    'page-tear',
    'page-curl',
  ]);

  const UNMOTIVATED_TRANSITIONS = Object.freeze([
    'hard-cut',
    'curtain-wipe',
  ]);

  const KINETIC_WORD_STYLES = Object.freeze([
    'slam',
    'slice-split',
    'bounce-drop',
    'rocket-pop',
    'deflate',
  ]);

  /* ============================================================================
   * 0. 整合既有共享库（仅只读挂载，不依赖外部包）
   * ============================================================================ */
  function loadSharedModule(globalKey, relPath) {
    if (root && root[globalKey]) return root[globalKey];
    if (typeof require === 'function') {
      try {
        return require(relPath);
      } catch {
        return null;
      }
    }
    return null;
  }

  function getStylePhysics() {
    return loadSharedModule('JACKY_STYLE_PHYSICS', './style-physics.js');
  }

  function getMechanisms() {
    return loadSharedModule('JACKY_MECHANISMS', './mechanisms.js');
  }

  function getCharacterActing() {
    return loadSharedModule('JACKY_CHARACTER_ACTING', './character-acting.js');
  }

  /* ============================================================================
   * 1. 基础确定性数学与缓动工具（零 Math.random）
   * ============================================================================ */
  function clamp(v, lo = 0, hi = 1) {
    const n = Number(v);
    if (!Number.isFinite(n)) return lo;
    return Math.max(lo, Math.min(hi, n));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function round(n, digits = 4) {
    const f = Math.pow(10, digits);
    return Math.round((Number(n) || 0) * f) / f;
  }

  function detHash(seed) {
    const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
    return x - Math.floor(x);
  }

  const EASINGS = Object.freeze({
    linear: (t) => clamp(t),
    inQuad: (t) => {
      const k = clamp(t);
      return k * k;
    },
    outQuad: (t) => {
      const k = clamp(t);
      return 1 - (1 - k) * (1 - k);
    },
    inOutQuad: (t) => {
      const k = clamp(t);
      return k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    },
    inCubic: (t) => {
      const k = clamp(t);
      return k * k * k;
    },
    outCubic: (t) => {
      const k = clamp(t);
      return 1 - Math.pow(1 - k, 3);
    },
    inOutCubic: (t) => {
      const k = clamp(t);
      return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    },
    outQuart: (t) => {
      const k = clamp(t);
      return 1 - Math.pow(1 - k, 4);
    },
    inExpo: (t) => {
      const k = clamp(t);
      return k <= 0 ? 0 : Math.pow(2, 10 * k - 10);
    },
    outExpo: (t) => {
      const k = clamp(t);
      return k >= 1 ? 1 : 1 - Math.pow(2, -10 * k);
    },
    inBack: (t, s = 1.70158) => {
      const k = clamp(t);
      return (s + 1) * k * k * k - s * k * k;
    },
    outBack: (t, s = 1.55) => {
      const k = clamp(t) - 1;
      return 1 + (s + 1) * k * k * k + s * k * k;
    },
    inOutBack: (t, s = 1.55) => {
      const k = clamp(t);
      const c2 = s * 1.525;
      return k < 0.5
        ? (Math.pow(2 * k, 2) * ((c2 + 1) * 2 * k - c2)) / 2
        : (Math.pow(2 * k - 2, 2) * ((c2 + 1) * (k * 2 - 2) + c2) + 2) / 2;
    },
    outElastic: (t) => {
      const k = clamp(t);
      if (k <= 0) return 0;
      if (k >= 1) return 1;
      const c4 = TAU / 3;
      return Math.pow(2, -10 * k) * Math.sin((k * 10 - 0.75) * c4) + 1;
    },
    outBounce: (t) => {
      let k = clamp(t);
      const n1 = 7.5625;
      const d1 = 2.75;
      if (k < 1 / d1) return n1 * k * k;
      if (k < 2 / d1) {
        k -= 1.5 / d1;
        return n1 * k * k + 0.75;
      }
      if (k < 2.5 / d1) {
        k -= 2.25 / d1;
        return n1 * k * k + 0.9375;
      }
      k -= 2.625 / d1;
      return n1 * k * k + 0.984375;
    },
  });

  function evalEasing(name = 'outCubic', t = 0) {
    if (typeof name === 'function') return name(clamp(t));
    const fn = EASINGS[String(name || 'outCubic')] || EASINGS.outCubic;
    return fn(clamp(t));
  }

  /* ============================================================================
   * 2. 词拍解析器（支持 words.json [{w, s, e}] 或 {words: [...]}）
   * ============================================================================ */
  function normalizeWordsInput(wordsInput) {
    if (Array.isArray(wordsInput)) {
      return wordsInput
        .filter((item) => item && typeof item.w === 'string' && Number.isFinite(Number(item.s)))
        .map((item) => ({
          w: String(item.w),
          s: Number(item.s),
          e: Number.isFinite(Number(item.e)) ? Number(item.e) : Number(item.s),
        }));
    }
    if (wordsInput && Array.isArray(wordsInput.words)) {
      return normalizeWordsInput(wordsInput.words);
    }
    return [];
  }

  function buildWordIndex(wordsList) {
    const chars = [];
    let stream = '';
    for (let wi = 0; wi < wordsList.length; wi++) {
      const entry = wordsList[wi];
      const text = entry.w;
      const units = [...text];
      const count = Math.max(1, units.length);
      const span = Math.max(0, entry.e - entry.s);
      for (let ci = 0; ci < units.length; ci++) {
        const ch = units[ci];
        // 忽略纯空白与常见中英文标点，保证词拍匹配稳健
        if (/[\s，。！？、；：,.!?;:'"“”‘’（）()【】[\]—\-·]/.test(ch)) continue;
        const cStart = entry.s + (span * ci) / count;
        const cEnd = entry.s + (span * (ci + 1)) / count;
        chars.push({
          ch,
          wordIndex: wi,
          s: round(cStart, 6),
          e: round(cEnd, 6),
        });
        stream += ch.toLowerCase();
      }
    }
    return {stream, chars, words: wordsList};
  }

  function resolveWordSpec(wordIndex, spec) {
    const raw = String(spec || '').trim();
    const match = raw.match(/^word:([^#]+?)(?:#(\d+))?$/);
    if (!match) {
      throw new Error(`无效的词拍语法 "${raw}"，应为 "word:<关键词>" 或 "word:<关键词>#<序号>"`);
    }
    const keyword = match[1].trim();
    const occurrence = match[2] ? Math.max(1, Number.parseInt(match[2], 10)) : 1;
    const cleanNeedle = keyword
      .replace(/[\s，。！？、；：,.!?;:'"“”‘’（）()【】[\]—\-·]/g, '')
      .toLowerCase();

    if (!cleanNeedle || !wordIndex || !wordIndex.stream) {
      return {
        raw,
        keyword,
        occurrence,
        matched: false,
        wordStart: null,
        wordEnd: null,
        totalOccurrences: 0,
      };
    }

    const hits = [];
    let pos = 0;
    while (pos <= wordIndex.stream.length - cleanNeedle.length) {
      const found = wordIndex.stream.indexOf(cleanNeedle, pos);
      if (found < 0) break;
      const firstChar = wordIndex.chars[found];
      const lastChar = wordIndex.chars[found + cleanNeedle.length - 1];
      hits.push({
        charStart: found,
        charEnd: found + cleanNeedle.length - 1,
        wordStart: firstChar.s,
        wordEnd: lastChar.e,
      });
      pos = found + cleanNeedle.length;
    }

    const chosen = hits[occurrence - 1] || null;
    if (!chosen) {
      return {
        raw,
        keyword,
        occurrence,
        matched: false,
        wordStart: null,
        wordEnd: null,
        totalOccurrences: hits.length,
      };
    }

    return {
      raw,
      keyword,
      occurrence,
      matched: true,
      wordStart: chosen.wordStart,
      wordEnd: chosen.wordEnd,
      totalOccurrences: hits.length,
    };
  }

  /* ============================================================================
   * 3. 演员化场景图（Actorized Scene Graph + 因果链解析器）
   * ============================================================================ */
  function createSceneGraph({
    fps = 24,
    duration = 0,
    words = [],
    style = 'paper-blue-sketch',
    shots = [],
    strictWords = false,
  } = {}) {
    const safeFps = Math.max(1, Number(fps) || 24);
    const wordsList = normalizeWordsInput(words);
    const wordIndex = buildWordIndex(wordsList);
    const inferredDur = (!Number(duration) && words && Number.isFinite(Number(words.end)))
      ? Number(words.end)
      : (Number(duration) || (wordsList.length ? wordsList[wordsList.length - 1].e : 0));
    let totalDuration = Math.max(0, Number(inferredDur) || 0);

    const actors = new Map();
    const events = [];
    const holds = [];
    const transitions = [];
    const shotList = [];
    const frameMap = new Map();

    let cueCounter = 0;
    let eventSeq = 0;
    let holdCounter = 0;
    let transitionCounter = 0;

    function addShot(spec) {
      if (!spec || typeof spec !== 'object') {
        throw new Error('addShot 需要对象参数 { id, start, end }');
      }
      const id = String(spec.id || `shot_${shotList.length + 1}`).trim();
      const start = Number(spec.start);
      const end = Number(spec.end);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || start < 0) {
        throw new Error(`镜头 "${id}" 的起止时间非法：start=${spec.start}, end=${spec.end}`);
      }
      const shot = {
        id,
        start: round(start, 4),
        end: round(end, 4),
        duration: round(end - start, 4),
        label: spec.label ? String(spec.label) : id,
        meta: spec.meta ? {...spec.meta} : {},
      };
      shotList.push(shot);
      if (end > totalDuration) totalDuration = round(end, 4);
      return shot;
    }

    if (Array.isArray(shots)) {
      for (const s of shots) addShot(s);
    }

    function registerActor({id, role, initialState = {}, meta = {}} = {}) {
      const cleanId = String(id || '').trim();
      if (!cleanId) {
        throw new Error('registerActor 必须提供非空 id');
      }
      if (!ACTOR_ROLES.includes(role)) {
        throw new Error(
          `演员 "${cleanId}" 的 role="${role}" 非法，仅允许：${ACTOR_ROLES.join(' | ')}`,
        );
      }
      if (actors.has(cleanId)) {
        throw new Error(`演员 id 重复注册："${cleanId}"`);
      }
      const actor = {
        id: cleanId,
        role,
        initialState: initialState && typeof initialState === 'object' ? {...initialState} : {},
        meta: meta && typeof meta === 'object' ? {...meta} : {},
      };
      actors.set(cleanId, actor);
      return actor;
    }

    function resolveCueTime(at) {
      if (typeof at === 'number' && Number.isFinite(at)) {
        return {time: round(at, 4), wordBinding: null};
      }
      if (typeof at === 'string') {
        const trimmed = at.trim();
        if (trimmed.startsWith('word:')) {
          const wb = resolveWordSpec(wordIndex, trimmed);
          if (!wb.matched && strictWords) {
            throw new Error(`词拍绑定失败：在 words 中找不到 "${trimmed}"`);
          }
          return {
            time: wb.matched ? round(wb.wordStart, 4) : null,
            wordBinding: wb,
          };
        }
        const parsed = Number(trimmed);
        if (Number.isFinite(parsed)) {
          return {time: round(parsed, 4), wordBinding: null};
        }
      }
      throw new Error(`无效的 cue 触发时间 at=${JSON.stringify(at)}`);
    }

    function addCue({
      at,
      target,
      action,
      duration: cueDur = 0.25,
      priority = 'primary',
      stateChange = true,
      easing = 'outBack',
      anticipationFrames,
      monotonic = false,
      causes = [],
      meta = {},
      fallbackAt = null,
    } = {}) {
      const cleanTarget = String(target || '').trim();
      const cleanAction = String(action || '').trim();
      if (!cleanTarget) throw new Error('addCue 必须提供 target');
      if (!cleanAction) throw new Error('addCue 必须提供 action');
      if (!EVENT_PRIORITIES.includes(priority)) {
        throw new Error(`addCue priority="${priority}" 非法，仅允许：${EVENT_PRIORITIES.join(' | ')}`);
      }

      const resolved = resolveCueTime(at);
      const isWordBound = Boolean(resolved.wordBinding);
      let triggerTime = resolved.time;
      if (triggerTime === null && fallbackAt !== null && Number.isFinite(Number(fallbackAt))) {
        triggerTime = round(Number(fallbackAt), 4);
      }

      // 词拍 cue 默认提前 -3 帧预备动作，数值 cue 默认 0 帧（均可由 anticipationFrames 覆写）
      const rawAnt = anticipationFrames !== undefined
        ? Number(anticipationFrames)
        : (isWordBound ? -3 : 0);
      const antAbsFrames = Math.max(0, Math.abs(Math.round(Number.isFinite(rawAnt) ? rawAnt : 0)));
      const normalizedAntFrames = antAbsFrames > 0 ? -antAbsFrames : 0;

      cueCounter += 1;
      const chainId = `chain_${cueCounter}`;
      const rootId = `evt_${cueCounter}`;
      const expanded = [];

      function pushEvent({
        id,
        parentEventId,
        chainDepth,
        targetId,
        actionName,
        atTime,
        dur,
        prio,
        isStateChange,
        easeName,
        antFrames,
        isMonotonic,
        wordBinding,
        eventMeta,
        childCauses,
      }) {
        const safeDur = Math.max(0.01, Number(dur) || 0.25);
        const antAbs = Math.max(0, Math.abs(Math.round(Number(antFrames) || 0)));
        const antStart = atTime !== null
          ? round(Math.max(0, atTime - antAbs / safeFps), 4)
          : null;
        const endTime = atTime !== null ? round(atTime + safeDur, 4) : null;
        const registered = actors.get(targetId);
        const targetRole = registered
          ? registered.role
          : (targetId === 'camera' ? 'camera' : null);

        let wbOut = null;
        if (wordBinding) {
          const offsetFrames = (wordBinding.matched && atTime !== null && wordBinding.wordStart !== null)
            ? round((atTime - wordBinding.wordStart) * safeFps, 3)
            : null;
          wbOut = {
            ...wordBinding,
            offsetFrames,
          };
        }

        eventSeq += 1;
        const ev = {
          id,
          seq: eventSeq,
          parentEventId,
          chainId,
          chainDepth,
          target: targetId,
          targetRole,
          action: actionName,
          at: atTime,
          anticipationFrames: antAbs > 0 ? -antAbs : 0,
          anticipationStart: antStart,
          duration: round(safeDur, 4),
          end: endTime,
          priority: prio,
          stateChange: Boolean(isStateChange),
          easing: String(easeName || 'outBack'),
          monotonic: Boolean(isMonotonic),
          wordBinding: wbOut,
          meta: eventMeta && typeof eventMeta === 'object' ? {...eventMeta} : {},
        };

        events.push(ev);
        expanded.push(ev);
        if (endTime !== null && endTime > totalDuration) {
          totalDuration = endTime;
        }

        if (Array.isArray(childCauses) && childCauses.length > 0) {
          for (let ci = 0; ci < childCauses.length; ci++) {
            const c = childCauses[ci];
            if (!c || typeof c !== 'object') continue;
            const cTarget = String(c.target || '').trim();
            const cAction = String(c.action || '').trim();
            if (!cTarget || !cAction) {
              throw new Error(`因果子事件 ${id}_c${ci + 1} 必须提供 target 与 action`);
            }
            const cPriority = c.priority || 'secondary';
            if (!EVENT_PRIORITIES.includes(cPriority)) {
              throw new Error(`因果子事件 priority="${cPriority}" 非法`);
            }
            const delay = Number(c.delay) || 0;
            const childAt = atTime !== null ? round(atTime + delay, 4) : null;
            pushEvent({
              id: `${id}_c${ci + 1}`,
              parentEventId: id,
              chainDepth: chainDepth + 1,
              targetId: cTarget,
              actionName: cAction,
              atTime: childAt,
              dur: c.duration !== undefined ? c.duration : 0.25,
              prio: cPriority,
              isStateChange: c.stateChange !== undefined ? c.stateChange : true,
              easeName: c.easing || 'outBack',
              antFrames: c.anticipationFrames !== undefined ? c.anticipationFrames : 0,
              isMonotonic: Boolean(c.monotonic),
              wordBinding: null,
              eventMeta: c.meta || {},
              childCauses: c.causes || [],
            });
          }
        }
      }

      pushEvent({
        id: rootId,
        parentEventId: null,
        chainDepth: 1,
        targetId: cleanTarget,
        actionName: cleanAction,
        atTime: triggerTime,
        dur: cueDur,
        prio: priority,
        isStateChange: stateChange,
        easeName: easing,
        antFrames: normalizedAntFrames,
        isMonotonic: monotonic,
        wordBinding: resolved.wordBinding,
        eventMeta: meta,
        childCauses: causes,
      });

      const maxDepth = expanded.reduce((m, e) => Math.max(m, e.chainDepth), 1);
      return {
        rootEvent: expanded[0],
        events: expanded,
        chainId,
        maxDepth,
      };
    }

    function declareHold({start, end, reason = 'suspense'} = {}) {
      const s = Number(start);
      const e = Number(end);
      if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s || s < 0) {
        throw new Error(`declareHold 时间区间非法：start=${start}, end=${end}`);
      }
      holdCounter += 1;
      const hold = {
        id: `hold_${holdCounter}`,
        start: round(s, 4),
        end: round(e, 4),
        duration: round(e - s, 4),
        reason: String(reason || 'suspense'),
      };
      holds.push(hold);
      if (e > totalDuration) totalDuration = round(e, 4);
      return hold;
    }

    function addTransition({
      at,
      type,
      duration: transDur = 0.3,
      fromShot = null,
      toShot = null,
      meta = {},
    } = {}) {
      const t = Number(at);
      const cleanType = String(type || '').trim();
      if (!Number.isFinite(t) || t < 0) {
        throw new Error(`addTransition 时刻非法：at=${at}`);
      }
      if (!cleanType) {
        throw new Error('addTransition 必须提供 type');
      }
      const motivated = MOTIVATED_TRANSITIONS.includes(cleanType)
        ? true
        : (UNMOTIVATED_TRANSITIONS.includes(cleanType) ? false : Boolean(meta && meta.motivated));
      transitionCounter += 1;
      const tr = {
        id: `tr_${transitionCounter}`,
        at: round(t, 4),
        type: cleanType,
        duration: round(Math.max(0, Number(transDur) || 0), 4),
        fromShot: fromShot !== null ? String(fromShot) : null,
        toShot: toShot !== null ? String(toShot) : null,
        motivated,
        meta: meta && typeof meta === 'object' ? {...meta} : {},
      };
      transitions.push(tr);
      return tr;
    }

    function recordFrame(frameIndex, t, actorSnapshots = {}) {
      const idx = Math.round(Number(frameIndex));
      if (!Number.isFinite(idx) || idx < 0) {
        throw new Error(`recordFrame frameIndex 非法：${frameIndex}`);
      }
      const time = Number.isFinite(Number(t)) ? round(Number(t), 4) : round(idx / safeFps, 4);
      const normalized = {};

      if (Array.isArray(actorSnapshots)) {
        for (const snap of actorSnapshots) {
          if (!snap || !snap.id) continue;
          const reg = actors.get(snap.id);
          normalized[snap.id] = {
            ...snap,
            role: snap.role || (reg ? reg.role : null),
          };
        }
      } else if (actorSnapshots && typeof actorSnapshots === 'object') {
        const keys = Object.keys(actorSnapshots).sort();
        for (const id of keys) {
          const snap = actorSnapshots[id];
          if (!snap || typeof snap !== 'object') continue;
          const reg = actors.get(id);
          normalized[id] = {
            id,
            role: snap.role || (reg ? reg.role : null),
            ...snap,
          };
        }
      }

      const entry = {
        frameIndex: idx,
        t: time,
        actors: normalized,
      };
      frameMap.set(idx, entry);
      if (time > totalDuration) totalDuration = time;
      return entry;
    }

    function summarizeChains(sortedEvents) {
      const byChain = new Map();
      for (const ev of sortedEvents) {
        if (!byChain.has(ev.chainId)) byChain.set(ev.chainId, []);
        byChain.get(ev.chainId).push(ev);
      }
      const out = [];
      for (const [chainId, list] of byChain.entries()) {
        const maxDepth = list.reduce((m, e) => Math.max(m, e.chainDepth), 1);
        const times = list.map((e) => e.at).filter((v) => v !== null);
        const ends = list.map((e) => e.end).filter((v) => v !== null);
        const rootEv = list.find((e) => e.parentEventId === null) || list[0];
        const targets = [...new Set(list.map((e) => e.target))];
        out.push({
          chainId,
          rootEventId: rootEv.id,
          startAt: times.length ? Math.min(...times) : null,
          endAt: ends.length ? Math.max(...ends) : null,
          maxDepth,
          eventCount: list.length,
          targets,
        });
      }
      out.sort((a, b) => (a.startAt ?? Infinity) - (b.startAt ?? Infinity) || a.chainId.localeCompare(b.chainId));
      return out;
    }

    function getEvents() {
      return [...events].sort((a, b) => {
        const ta = a.at === null ? Infinity : a.at;
        const tb = b.at === null ? Infinity : b.at;
        return ta - tb || a.seq - b.seq;
      });
    }

    function getActiveEvents(t) {
      const time = Number(t) || 0;
      return getEvents().filter((e) => e.at !== null && e.end !== null && time >= e.at && time < e.end);
    }

    function getChains() {
      return summarizeChains(getEvents());
    }

    function exportMotionLog() {
      const sortedEvents = getEvents();
      const sortedFrames = [...frameMap.values()].sort((a, b) => a.frameIndex - b.frameIndex);
      const sortedHolds = [...holds].sort((a, b) => a.start - b.start);
      const sortedTransitions = [...transitions].sort((a, b) => a.at - b.at);
      const sortedShots = [...shotList].sort((a, b) => a.start - b.start);
      const sortedActors = [...actors.values()].sort((a, b) => a.id.localeCompare(b.id));

      return {
        schemaVersion: 1,
        style: String(style || 'paper-blue-sketch'),
        fps: safeFps,
        duration: round(totalDuration, 4),
        wordsCount: wordsList.length,
        shots: sortedShots,
        actors: sortedActors,
        events: sortedEvents,
        chains: summarizeChains(sortedEvents),
        holds: sortedHolds,
        transitions: sortedTransitions,
        frames: sortedFrames,
      };
    }

    return {
      fps: safeFps,
      style: String(style || 'paper-blue-sketch'),
      registerActor,
      addShot,
      resolveWord: (spec) => resolveWordSpec(wordIndex, spec),
      resolveCueTime,
      addCue,
      declareHold,
      addTransition,
      recordFrame,
      getEvents,
      getActiveEvents,
      getChains,
      getActors: () => [...actors.values()],
      exportMotionLog,
    };
  }

  /* ============================================================================
   * 4. 闭式确定性物理原语库（任意 seek(t) 逐字段一致，零 Math.random）
   * ============================================================================ */

  /**
   * 闭式阻尼弹簧解析解：支持欠阻尼（zeta < 1）、临界阻尼（zeta === 1）、过阻尼（zeta > 1）。
   * m * x'' + c * x' + k * x = 0，x(t) = y(t) - to，x(0) = from - to，x'(0) = v0。
   */
  function evalDampedSpring(dt = 0, {
    k = 220,
    c = 14,
    m = 1,
    from = 0,
    to = 1,
    v0 = 0,
    settleEps = 1e-4,
  } = {}) {
    const t = Number(dt) || 0;
    const stiffness = Math.max(1e-4, Number(k) || 220);
    const damping = Math.max(0, Number(c) || 0);
    const mass = Math.max(1e-4, Number(m) || 1);
    const yFrom = Number(from);
    const yTo = Number(to);
    const vel0 = Number(v0) || 0;

    const omega0 = Math.sqrt(stiffness / mass);
    const zeta = damping / (2 * Math.sqrt(stiffness * mass));
    const regime = zeta < 1 - 1e-6 ? 'underdamped' : (zeta > 1 + 1e-6 ? 'overdamped' : 'critical');

    if (t <= 0) {
      return {
        value: yFrom,
        velocity: vel0,
        progress: 0,
        settled: false,
        zeta: round(zeta, 6),
        regime,
      };
    }

    const x0 = yFrom - yTo;
    let x = 0;
    let dx = 0;

    if (regime === 'underdamped') {
      const omegaD = omega0 * Math.sqrt(Math.max(0, 1 - zeta * zeta));
      const env = Math.exp(-zeta * omega0 * t);
      const A = x0;
      const B = (vel0 + zeta * omega0 * x0) / omegaD;
      const cosT = Math.cos(omegaD * t);
      const sinT = Math.sin(omegaD * t);
      x = env * (A * cosT + B * sinT);
      dx = env * (
        (-zeta * omega0 * A + omegaD * B) * cosT
        + (-zeta * omega0 * B - omegaD * A) * sinT
      );
    } else if (regime === 'critical') {
      const env = Math.exp(-omega0 * t);
      const A = x0;
      const B = vel0 + omega0 * x0;
      x = env * (A + B * t);
      dx = env * (B - omega0 * (A + B * t));
    } else {
      const gamma = omega0 * Math.sqrt(Math.max(0, zeta * zeta - 1));
      const r1 = -zeta * omega0 + gamma;
      const r2 = -zeta * omega0 - gamma;
      const denom = r1 - r2;
      const C1 = Math.abs(denom) > EPS ? (vel0 - r2 * x0) / denom : x0 * 0.5;
      const C2 = x0 - C1;
      const e1 = Math.exp(r1 * t);
      const e2 = Math.exp(r2 * t);
      x = C1 * e1 + C2 * e2;
      dx = C1 * r1 * e1 + C2 * r2 * e2;
    }

    const span = yTo - yFrom;
    const scaleRef = Math.max(1, Math.abs(span));
    const settled = Math.abs(x) < settleEps * scaleRef && Math.abs(dx) < settleEps * 10 * scaleRef;
    const value = settled ? yTo : yTo + x;
    const velocity = settled ? 0 : dx;
    const progress = Math.abs(span) > EPS ? (value - yFrom) / span : 1;

    return {
      value,
      velocity,
      progress: settled ? 1 : progress,
      settled,
      zeta: round(zeta, 6),
      regime,
    };
  }

  /**
   * 速度推导保体积挤压拉伸：严格满足 sx * sy === 1。
   */
  function evalSquashFromVelocity(vx = 0, vy = 0, {
    maxSquash = 0.18,
    refSpeed = 900,
  } = {}) {
    const ux = Number(vx) || 0;
    const uy = Number(vy) || 0;
    const maxS = clamp(Number(maxSquash), 0, 0.45);
    const ref = Math.max(1, Number(refSpeed) || 900);
    const speedSq = ux * ux + uy * uy;
    const speed = Math.sqrt(speedSq);
    if (speed <= EPS || maxS <= EPS) {
      return {
        sx: 1,
        sy: 1,
        scaleX: 1,
        scaleY: 1,
        alongScale: 1,
        perpScale: 1,
        angleRad: 0,
        speed: 0,
      };
    }

    const norm = clamp(speed / ref, 0, 1);
    const cos2 = (ux * ux - uy * uy) / speedSq; // 水平运动 +1，垂直运动 -1
    const sx = Math.pow(1 + maxS, norm * cos2);
    const sy = 1 / sx;
    const alongScale = 1 + maxS * norm;
    const perpScale = 1 / alongScale;

    return {
      sx,
      sy,
      scaleX: sx,
      scaleY: sy,
      alongScale,
      perpScale,
      angleRad: Math.atan2(uy, ux),
      speed,
    };
  }

  /**
   * 闭式落体与多次弹跳（含落地体积守恒挤压拉伸 squashX * squashY === 1）。
   * 坐标系：地面 y = 0，上方为负 y（dt = 0 时位于 y = -height，向下加速落至 y = 0）。
   */
  function evalDropBounce(dt = 0, {
    height = 240,
    gravity = 2800,
    restitution = 0.35,
    maxBounces = 4,
    squashAmp = 0.22,
  } = {}) {
    const t = Number(dt) || 0;
    const h = Math.max(0, Number(height) || 0);
    const g = Math.max(1, Number(gravity) || 2800);
    const e = clamp(Number(restitution), 0, 0.92);
    const maxB = Math.max(0, Math.round(Number(maxBounces) || 0));
    const sqMax = clamp(Number(squashAmp), 0, 0.35);

    if (t <= 0 || h <= EPS) {
      return {
        y: -h,
        vy: 0,
        impactStrength: 0,
        bounceCount: 0,
        squashX: 1,
        squashY: 1,
        settled: h <= EPS,
      };
    }

    const tFall = Math.sqrt((2 * h) / g);
    const vImpact0 = Math.sqrt(2 * g * h);

    if (t < tFall) {
      const y = -h + 0.5 * g * t * t;
      const vy = g * t;
      const stretch = 1 + clamp((vy / Math.max(400, vImpact0)) * sqMax * 0.55, 0, 0.22);
      const squashY = stretch;
      const squashX = 1 / squashY;
      return {
        y,
        vy,
        impactStrength: 0,
        bounceCount: 0,
        squashX,
        squashY,
        settled: false,
      };
    }

    // 落地后逐次闭式弹跳段
    let elapsed = t - tFall;
    let bounceCount = 1;
    let vLaunch = vImpact0 * e;

    if (e <= EPS || maxB === 0) {
      const decay = Math.exp(-24 * elapsed);
      const impactStrength = decay;
      const squashX = 1 + sqMax * decay;
      const squashY = 1 / squashX;
      const settled = elapsed > 0.16;
      return {
        y: 0,
        vy: 0,
        impactStrength: settled ? 0 : impactStrength,
        bounceCount: 1,
        squashX: settled ? 1 : squashX,
        squashY: settled ? 1 : squashY,
        settled,
      };
    }

    for (let k = 1; k <= maxB; k++) {
      const flightDur = (2 * vLaunch) / g;
      if (elapsed < flightDur) {
        const tau = elapsed;
        const y = -(vLaunch * tau - 0.5 * g * tau * tau);
        const vy = -vLaunch + g * tau;
        const energyScale = Math.pow(e, k - 1);
        const impactEnv = Math.exp(-26 * tau);
        const impactStrength = energyScale * impactEnv;
        // 刚撞地瞬间水平压扁、竖直压缩，飞起后平滑回到速度拉伸，严格保体积 squashX * squashY === 1
        const impactSquash = sqMax * impactStrength;
        const airStretch = clamp((Math.abs(vy) / Math.max(400, vImpact0)) * sqMax * 0.4, 0, 0.16) * (1 - impactEnv);
        const squashX = (1 + impactSquash) / (1 + airStretch);
        const squashY = 1 / squashX;
        return {
          y: Math.min(0, y),
          vy,
          impactStrength,
          bounceCount: k,
          squashX,
          squashY,
          settled: false,
        };
      }
      elapsed -= flightDur;
      bounceCount = k + 1;
      vLaunch *= e;
    }

    // 全部弹跳完成，落地余震衰减归位
    const tailScale = Math.pow(e, maxB);
    const tailDecay = Math.exp(-24 * elapsed);
    const impactStrength = tailScale * tailDecay;
    const settled = elapsed > 0.14 || impactStrength < 1e-3;
    const squashX = settled ? 1 : 1 + sqMax * impactStrength;
    const squashY = 1 / squashX;

    return {
      y: 0,
      vy: 0,
      impactStrength: settled ? 0 : impactStrength,
      bounceCount: Math.min(maxB, bounceCount),
      squashX,
      squashY,
      settled,
    };
  }

  /** 通用 n 帧跟随滞后包装器（确定性闭式采样）。 */
  function evalFollowLag(evalFn, t = 0, {lagFrames = 2, fps = 12, minT = 0} = {}) {
    if (typeof evalFn !== 'function') {
      throw new Error('evalFollowLag 需要函数参数 evalFn');
    }
    const safeFps = Math.max(1, Number(fps) || 12);
    const lagSec = Math.max(0, Number(lagFrames) || 0) / safeFps;
    const laggedT = Math.max(Number(minT) || 0, (Number(t) || 0) - lagSec);
    return evalFn(laggedT);
  }

  /** 通用错峰计算器。 */
  function evalStagger(t = 0, index = 0, {
    start = 0,
    step = 0.05,
    duration = 0.25,
    ease = 'outCubic',
  } = {}) {
    const time = Number(t) || 0;
    const idx = Math.max(0, Number(index) || 0);
    const startAt = (Number(start) || 0) + idx * (Number(step) || 0);
    const dur = Math.max(1e-4, Number(duration) || 0.25);
    const raw = clamp((time - startAt) / dur, 0, 1);
    const eased = evalEasing(ease, raw);
    return {
      progress: raw,
      eased,
      started: time >= startAt,
      active: time >= startAt && time <= startAt + dur,
      finished: raw >= 1,
      startAt: round(startAt, 4),
      endAt: round(startAt + dur, 4),
    };
  }

  /** 数字滚动 / 翻牌挤压替换。 */
  function evalDigitRoll(t = 0, {
    from = 5,
    to = 1,
    start = 0,
    duration = 0.22,
    mode = 'flip',
    decimals = 0,
  } = {}) {
    const time = Number(t) || 0;
    const t0 = Number(start) || 0;
    const dur = Math.max(1e-4, Number(duration) || 0.22);
    const raw = clamp((time - t0) / dur, 0, 1);
    const a = Number(from);
    const b = Number(to);
    const dec = Math.max(0, Math.round(Number(decimals) || 0));
    const fmt = (v) => (dec > 0 ? v.toFixed(dec) : String(Math.round(v)));

    if (mode === 'roll') {
      const eased = evalEasing('outBack', raw);
      const val = lerp(a, b, clamp(eased, -0.2, 1.2));
      const velProxy = raw > 0 && raw < 1 ? Math.sin(raw * Math.PI) : 0;
      const offsetY = (1 - raw) * (b >= a ? -1 : 1) * 18 * velProxy;
      const scaleY = 1 + velProxy * 0.14;
      const scaleX = 1 / scaleY;
      return {
        mode: 'roll',
        value: raw >= 1 ? b : val,
        display: raw >= 1 ? fmt(b) : fmt(val),
        swapped: raw >= 0.5,
        progress: raw,
        scaleX,
        scaleY,
        offsetY,
        settled: raw >= 1,
      };
    }

    // 默认 flip：前半段挤压旧字至 0.08，中点换新字，后半段过冲弹回 1.08 → 1.0
    const swapped = raw >= 0.5;
    let scaleY = 1;
    let scaleX = 1;
    if (raw <= 0) {
      scaleX = 1;
      scaleY = 1;
    } else if (raw < 0.5) {
      const k = raw / 0.5;
      scaleY = lerp(1, 0.08, evalEasing('inCubic', k));
      scaleX = 1 + (1 - scaleY) * 0.16;
    } else if (raw < 1) {
      const k = (raw - 0.5) / 0.5;
      scaleY = lerp(0.08, 1, evalEasing('outBack', k));
      scaleX = 1 + (1 - Math.min(1, scaleY)) * 0.12;
    }

    const currentVal = swapped ? b : a;
    return {
      mode: 'flip',
      value: currentVal,
      display: fmt(currentVal),
      swapped,
      progress: raw,
      scaleX,
      scaleY,
      offsetY: 0,
      settled: raw >= 1,
    };
  }

  /** 闭式笔画生长进度。 */
  function evalStrokeProgress(t = 0, {
    start = 0,
    duration = 0.3,
    ease = 'outCubic',
  } = {}) {
    const time = Number(t) || 0;
    const t0 = Number(start) || 0;
    const dur = Math.max(1e-4, Number(duration) || 0.3);
    const raw = clamp((time - t0) / dur, 0, 1);
    const progress = evalEasing(ease, raw);
    return {
      raw,
      progress,
      active: time >= t0 && time <= t0 + dur,
      settled: raw >= 1,
      evalPath: (pts) => {
        const sp = getStylePhysics();
        if (sp && typeof sp.evalStrokeDrawOn === 'function') {
          return sp.evalStrokeDrawOn(pts, progress);
        }
        return {visiblePts: Array.isArray(pts) ? pts : [], progress};
      },
    };
  }

  /**
   * 动态排版通用物理：
   *   - slam        : 砸入 + 过冲余震（带 2 帧冲击标记）
   *   - slice-split : 斜切分裂（返回上下两半偏移与旋转 + 斩痕进度）
   *   - bounce-drop : 弹跳落定（闭式重力 + 体积守恒挤压）
   *   - rocket-pop  : 拉伸冲出 + 挤压定格（含尾迹路径生长进度）
   *   - deflate     : 泄气下滑（纵向压扁 + 滑落暗化）
   */
  function evalKineticWord(t = 0, cue = {}) {
    const time = Number(t) || 0;
    const style = String(cue.style || cue.action || cue.kind || 'slam').trim().toLowerCase();
    const start = Number(cue.at ?? cue.start ?? 0);
    const duration = Math.max(0.05, Number(cue.duration ?? 0.32));
    const dt = time - start;
    const raw = clamp(dt / duration, 0, 1);

    const base = {
      style,
      dx: 0,
      dy: 0,
      scaleX: 1,
      scaleY: 1,
      rot: 0,
      alpha: 1,
      phase: dt < 0 ? 'before' : (dt >= duration ? 'settled' : 'active'),
      impactFrame: false,
      shakeX: 0,
      shakeY: 0,
      split: null,
      trailProgress: 0,
      settled: dt >= duration,
    };

    if (dt < 0) {
      if (style === 'deflate') {
        return {...base, alpha: 1, phase: 'before', settled: false};
      }
      return {...base, alpha: 0, phase: 'before', settled: false};
    }

    if (style === 'slam') {
      const hitRatio = 0.35;
      const hitDur = duration * hitRatio;
      if (dt < hitDur) {
        const p = dt / hitDur;
        const k = evalEasing('inQuad', p);
        const s = lerp(2.15, 0.92, k);
        return {
          ...base,
          dy: lerp(-46, 0, k),
          scaleX: s,
          scaleY: s,
          alpha: clamp(p * 3.5, 0, 1),
          phase: 'incoming',
          settled: false,
        };
      }
      const postDt = dt - hitDur;
      const sp = evalDampedSpring(postDt, {k: 340, c: 18, m: 1, from: 0.92, to: 1.0, v0: 3.4});
      const aftershock = Math.exp(-18 * postDt);
      const impactFrame = postDt <= 2 / 24;
      const sq = clamp((sp.value - 1) * 0.9, -0.18, 0.18);
      const sx = 1 + sq;
      const sy = 1 / sx;
      return {
        ...base,
        scaleX: sp.settled ? 1 : sx,
        scaleY: sp.settled ? 1 : sy,
        alpha: 1,
        impactFrame,
        shakeX: Math.sin(postDt * 85) * 6.5 * aftershock,
        shakeY: Math.cos(postDt * 72) * 4.5 * aftershock,
        phase: sp.settled ? 'settled' : 'aftershock',
        settled: sp.settled && postDt >= duration * (1 - hitRatio),
      };
    }

    if (style === 'slice-split') {
      const angle = Number(cue.sliceAngle ?? -0.35);
      const spread = Number(cue.spread ?? 42);
      const slashEnd = 0.28;
      const slashProgress = clamp(raw / slashEnd, 0, 1);
      const splitRaw = clamp((raw - slashEnd * 0.5) / (1 - slashEnd * 0.5), 0, 1);
      const sp = evalDampedSpring(Math.max(0, dt - duration * slashEnd * 0.5), {
        k: 260,
        c: 17,
        m: 1,
        from: 0,
        to: 1,
      });
      const sep = clamp(sp.value, 0, 1.12) * spread;
      const nx = Math.cos(angle);
      const ny = Math.sin(angle);
      const px = -ny;
      const py = nx;
      return {
        ...base,
        alpha: 1,
        impactFrame: raw >= 0.12 && raw <= 0.28,
        phase: sp.settled && raw >= 1 ? 'settled' : 'splitting',
        settled: sp.settled && raw >= 1,
        split: {
          sliceAngle: angle,
          slashProgress,
          separation: sep,
          topHalf: {
            dx: round(-nx * sep * 0.35 - px * sep * 0.55, 3),
            dy: round(-ny * sep * 0.35 - py * sep * 0.55, 3),
            rot: round(-0.08 * clamp(splitRaw, 0, 1), 4),
          },
          bottomHalf: {
            dx: round(nx * sep * 0.35 + px * sep * 0.55, 3),
            dy: round(ny * sep * 0.35 + py * sep * 0.55, 3),
            rot: round(0.08 * clamp(splitRaw, 0, 1), 4),
          },
        },
      };
    }

    if (style === 'bounce-drop') {
      const db = evalDropBounce(dt, {
        height: Number(cue.height ?? 180),
        gravity: Number(cue.gravity ?? 2800),
        restitution: Number(cue.restitution ?? 0.38),
        maxBounces: Number(cue.maxBounces ?? 3),
        squashAmp: Number(cue.squashAmp ?? 0.2),
      });
      return {
        ...base,
        dy: db.y,
        scaleX: db.squashX,
        scaleY: db.squashY,
        alpha: clamp(dt / 0.06, 0, 1),
        impactFrame: db.impactStrength > 0.75,
        phase: db.settled ? 'settled' : (db.bounceCount === 0 ? 'falling' : 'bouncing'),
        settled: db.settled,
        bounceCount: db.bounceCount,
        impactStrength: db.impactStrength,
      };
    }

    if (style === 'rocket-pop') {
      const launchH = Number(cue.launchHeight ?? 150);
      const apexFrac = 0.52;
      const apexT = duration * apexFrac;
      if (dt < apexT) {
        const p = clamp(dt / apexT, 0, 1);
        const rise = evalEasing('outExpo', p);
        const stretch = 1 + Math.sin(p * Math.PI) * 0.22;
        return {
          ...base,
          dy: lerp(launchH, -12, rise),
          scaleY: stretch,
          scaleX: 1 / stretch,
          alpha: clamp(p * 4, 0, 1),
          trailProgress: rise,
          phase: 'launch',
          settled: false,
        };
      }
      const postDt = dt - apexT;
      const spY = evalDampedSpring(postDt, {k: 300, c: 16, m: 1, from: -12, to: 0});
      const sqWave = Math.exp(-16 * postDt) * Math.cos(postDt * 28) * 0.18;
      const sx = 1 + sqWave;
      const sy = 1 / sx;
      return {
        ...base,
        dy: spY.value,
        scaleX: spY.settled ? 1 : sx,
        scaleY: spY.settled ? 1 : sy,
        alpha: 1,
        impactFrame: postDt <= 2 / 24,
        trailProgress: 1,
        phase: spY.settled ? 'settled' : 'settle',
        settled: spY.settled && dt >= duration,
      };
    }

    if (style === 'deflate') {
      const k = evalEasing('inCubic', raw);
      const dropDist = Number(cue.dropDistance ?? 95);
      const scaleY = lerp(1, 0.58, clamp(raw * 1.35, 0, 1));
      const scaleX = lerp(1, 1.18, clamp(raw * 1.2, 0, 1));
      return {
        ...base,
        dy: dropDist * k,
        rot: lerp(0, Number(cue.tiltRad ?? -0.14), k),
        scaleX,
        scaleY,
        alpha: lerp(1, Number(cue.endAlpha ?? 0.35), k),
        phase: raw >= 1 ? 'settled' : 'deflating',
        settled: raw >= 1,
      };
    }

    // 默认回退为带弹簧过冲的入场
    const sp = evalDampedSpring(dt, {k: 240, c: 16, m: 1, from: 0, to: 1});
    return {
      ...base,
      scaleX: clamp(sp.value, 0.01, 1.3),
      scaleY: clamp(sp.value, 0.01, 1.3),
      alpha: clamp(raw * 4, 0, 1),
      phase: sp.settled ? 'settled' : 'active',
      settled: sp.settled,
    };
  }

  /* ============================================================================
   * 5. 连续世界坐标摄像机（Continuous World Camera）
   * ============================================================================ */
  function createWorldCamera(keyframes = [], opts = {}) {
    if (!Array.isArray(keyframes) || keyframes.length === 0) {
      throw new Error('createWorldCamera 至少需要 1 个关键帧');
    }
    const normalized = keyframes
      .map((kf, idx) => {
        if (!kf || !Number.isFinite(Number(kf.t))) {
          throw new Error(`摄像机关键帧 #${idx} 缺少有效时间 t`);
        }
        return {
          t: Number(kf.t),
          x: Number(kf.x) || 0,
          y: Number(kf.y) || 0,
          zoom: Math.max(0.05, Number(kf.zoom ?? 1)),
          rot: Number(kf.rot) || 0,
          ease: String(kf.ease || opts.defaultEase || 'inOutCubic'),
          shot: kf.shot !== undefined && kf.shot !== null ? String(kf.shot) : null,
        };
      })
      .sort((a, b) => a.t - b.t);

    return Object.freeze({
      keyframes: Object.freeze(normalized.map((k) => Object.freeze(k))),
      worldWidth: Number(opts.worldWidth) || 5760,
      worldHeight: Number(opts.worldHeight) || 1080,
      defaultEase: String(opts.defaultEase || 'inOutCubic'),
    });
  }

  function evalWorldCamera(camera, t = 0) {
    if (!camera || !Array.isArray(camera.keyframes) || camera.keyframes.length === 0) {
      return {x: 0, y: 0, zoom: 1, rot: 0, segmentIndex: 0, segmentProgress: 0, shot: null};
    }
    const time = Number(t) || 0;
    const kfs = camera.keyframes;

    if (kfs.length === 1 || time <= kfs[0].t) {
      const k = kfs[0];
      return {
        x: k.x,
        y: k.y,
        zoom: k.zoom,
        rot: k.rot,
        segmentIndex: 0,
        segmentProgress: 0,
        shot: k.shot,
      };
    }
    const last = kfs[kfs.length - 1];
    if (time >= last.t) {
      return {
        x: last.x,
        y: last.y,
        zoom: last.zoom,
        rot: last.rot,
        segmentIndex: kfs.length - 2,
        segmentProgress: 1,
        shot: last.shot,
      };
    }

    let seg = 0;
    for (let i = 0; i < kfs.length - 1; i++) {
      if (time >= kfs[i].t && time <= kfs[i + 1].t) {
        seg = i;
        break;
      }
    }
    const a = kfs[seg];
    const b = kfs[seg + 1];
    const span = Math.max(EPS, b.t - a.t);
    const u = clamp((time - a.t) / span, 0, 1);
    const p = evalEasing(b.ease || camera.defaultEase, u);

    return {
      x: lerp(a.x, b.x, p),
      y: lerp(a.y, b.y, p),
      zoom: lerp(a.zoom, b.zoom, p),
      rot: lerp(a.rot, b.rot, p),
      segmentIndex: seg,
      segmentProgress: u,
      shot: u < 0.999 ? a.shot : b.shot,
    };
  }

  /** 确定性冲击衰减屏震（叠加全部活跃震动事件，零 Math.random）。 */
  function evalCameraShake(t = 0, shakeEvents = []) {
    const time = Number(t) || 0;
    if (!Array.isArray(shakeEvents) || shakeEvents.length === 0) {
      return {dx: 0, dy: 0, rot: 0, intensity: 0};
    }
    let dx = 0;
    let dy = 0;
    let rot = 0;
    let intensity = 0;

    for (let i = 0; i < shakeEvents.length; i++) {
      const ev = shakeEvents[i];
      if (!ev) continue;
      const at = Number(ev.at);
      const dur = Math.max(0.02, Number(ev.duration ?? 0.25));
      if (!Number.isFinite(at) || time < at || time > at + dur) continue;
      const dt = time - at;
      const norm = dt / dur;
      const decay = Math.exp(-5.5 * norm) * (1 - norm);
      const amp = Number(ev.amp ?? 6);
      const freq = Number(ev.freq ?? 42);
      const rotAmp = Number(ev.rotAmp ?? 0.008);
      const seed = Number(ev.seed ?? (i + 1) * 13.7);
      const phaseX = detHash(seed * 1.3) * TAU;
      const phaseY = detHash(seed * 2.9 + 5.1) * TAU;
      const phaseR = detHash(seed * 4.7 + 9.3) * TAU;

      dx += Math.sin(dt * freq + phaseX) * amp * decay;
      dy += Math.cos(dt * (freq * 0.87) + phaseY) * amp * 0.85 * decay;
      rot += Math.sin(dt * (freq * 0.65) + phaseR) * rotAmp * decay;
      intensity = Math.max(intensity, decay);
    }

    return {
      dx: round(dx, 4),
      dy: round(dy, 4),
      rot: round(rot, 6),
      intensity: round(intensity, 4),
    };
  }

  /** 匹配剪辑（Match Cut）无缝位姿融合，消除 PPT 翻页感。 */
  function evalMatchCutBlend(fromPose = {}, toPose = {}, progress = 0, opts = {}) {
    const raw = clamp(progress, 0, 1);
    const ease = String(opts.ease || 'inOutCubic');
    const p = evalEasing(ease, raw);
    const cutAt = clamp(Number(opts.cutAt ?? 0.5), 0.1, 0.9);
    const whipPeak = Math.sin(raw * Math.PI);
    const zoomKick = Number(opts.zoomKick ?? 0.08) * whipPeak;

    const fx = Number(fromPose.x) || 0;
    const fy = Number(fromPose.y) || 0;
    const fz = Math.max(0.05, Number(fromPose.zoom ?? 1));
    const fr = Number(fromPose.rot) || 0;

    const tx = Number(toPose.x) || 0;
    const ty = Number(toPose.y) || 0;
    const tz = Math.max(0.05, Number(toPose.zoom ?? 1));
    const tr = Number(toPose.rot) || 0;

    return {
      x: lerp(fx, tx, p),
      y: lerp(fy, ty, p),
      zoom: lerp(fz, tz, p) + zoomKick,
      rot: lerp(fr, tr, p),
      activeShot: raw < cutAt ? 'from' : 'to',
      blurStrength: round(whipPeak, 4),
      flashAlpha: round(Math.pow(whipPeak, 2) * (Number(opts.flashPeak) || 0.35), 4),
      progress: raw,
      eased: p,
    };
  }

  /* ============================================================================
   * 6. 统一导出 API（同时桥接既有物理、机制与表演原语）
   * ============================================================================ */
  const sp = getStylePhysics();
  const mech = getMechanisms();
  const acting = getCharacterActing();

  const api = Object.freeze({
    VERSION: '2.0.0',
    ACTOR_ROLES,
    FOREGROUND_ROLES,
    EVENT_PRIORITIES,
    MOTIVATED_TRANSITIONS,
    UNMOTIVATED_TRANSITIONS,
    KINETIC_WORD_STYLES,
    EASINGS,

    // 基础工具与词拍
    clamp,
    lerp,
    round,
    detHash,
    evalEasing,
    normalizeWordsInput,
    buildWordIndex,
    resolveWordSpec,

    // 演员化场景图 + 因果链
    createSceneGraph,

    // 闭式确定性物理原语
    evalDampedSpring,
    evalDropBounce,
    evalSquashFromVelocity,
    evalFollowLag,
    evalStagger,
    evalDigitRoll,
    evalStrokeProgress,
    evalKineticWord,

    // 连续世界坐标摄像机
    createWorldCamera,
    evalWorldCamera,
    evalCameraShake,
    evalMatchCutBlend,

    // 既有共享库整合入口
    stylePhysics: sp,
    mechanisms: mech,
    characterActing: acting,
    getPhysicsForStyle: sp ? sp.getPhysicsForStyle : null,
    evalSpring: sp ? sp.evalSpring : null,
    evalSquashPop: sp ? sp.evalSquashPop : null,
    evalHitStop: sp ? sp.evalHitStop : null,
    evalStrokeDrawOn: sp ? sp.evalStrokeDrawOn : null,
    drawStrokeDrawOn: sp ? sp.drawStrokeDrawOn : null,
    evalClayLand: sp ? sp.evalClayLand : null,
    drawInkBleedReveal: sp ? sp.drawInkBleedReveal : null,
    evalStopMotion: sp ? sp.evalStopMotion : null,
    evalGridSnap: sp ? sp.evalGridSnap : null,
    evalActorStageLink: acting ? acting.evalActorStageLink : null,
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.JACKY_MOTION_CORE = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
