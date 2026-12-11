/* 全 10 套一等风格专属运动物理库（library/styles/_shared/style-physics.js）
 *
 * 彻底消除“10 套风格动画手感同质化”，为每套风格提供可复用、像素级确定性的物理运动原语：
 *   1. paper-blue-sketch        : evalStrokeDrawOn / drawStrokeDrawOn（真逐笔生长+笔尖跟随）/ drawHighlighterSweep
 *   2. os-pop-collage           : evalSpring（欠阻尼物理弹簧）/ drawCursorClick（贝塞尔指针飞入点击涟漪）
 *   3. pixel-rpg-quest          : evalGridSnap / evalGridPoint（强制离散像素格）/ drawFloatingStat / drawRpgCursor
 *   4. manga-halftone           : evalHitStop（3 帧打击顿帧 Hit-stop + 极速冲出）/ drawPanelShatterBurst
 *   5. plush-wool-felt          : evalStopMotion（12fps 手工定格）/ evalSquashPop（仅舞台道具/文字软体挤压回弹）
 *   6. clay-miniature           : evalStopMotion / evalClayLand（落地压痕柔弹）/ drawDepthFogBand（柔焦景深）
 *   7. neo-ink-editorial        : drawInkBleedReveal / clipInkBleed（宣纸多瓣洇墨扩散）/ evalScrollPan（长卷匀速平移）
 *   8. little-prince-watercolor : drawWatercolorWashReveal（湿画法多层渐染）/ evalOrbitCamera（小星球公转运镜）
 *   9. retro-papercut           : 12fps 折纸翻折 / 卡槽抽拉 / 火漆定格压印（统一映射登记）
 *  10. surreal-collage          : 丝网双色套印校准抖动 / 取景框推拉 / 百叶窗条纹切幕（统一映射登记）
 *
 * 工程红线：
 *   - 零外部依赖，挂载 window.JACKY_STYLE_PHYSICS 并兼容 Node require
 *   - 零 ctx.strokeText、零 Math.random()、严格跨序 seek(t) 像素级确定性
 *   - evalSquashPop / evalClayLand 仅用于舞台道具与文字块；芽仔精灵严守等比刚体 |scaleX| === |scaleY|
 */
(function (root) {
  'use strict';

  const TAU = Math.PI * 2;
  const DEFAULT_FONT = '"PingFang SC", "Hiragino Sans GB", "Noto Sans SC", sans-serif';

  const STYLE_IDS = Object.freeze([
    'paper-blue-sketch',
    'os-pop-collage',
    'pixel-rpg-quest',
    'manga-halftone',
    'plush-wool-felt',
    'clay-miniature',
    'neo-ink-editorial',
    'little-prince-watercolor',
    'retro-papercut',
    'surreal-collage',
  ]);

  function clamp(v, lo = 0, hi = 1) {
    return Math.max(lo, Math.min(hi, v));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function outCubic(t) {
    const k = clamp(t);
    return 1 - Math.pow(1 - k, 3);
  }

  function outBack(t, s = 1.45) {
    const k = clamp(t) - 1;
    return 1 + (s + 1) * k * k * k + s * k * k;
  }

  function hash(n) {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return x - Math.floor(x);
  }

  /* ============================================================================
   * 1. paper-blue-sketch：真逐笔路径描边生长 + 笔尖跟随 + 荧光笔斜角实刷
   * ============================================================================ */
  function evalStrokeDrawOn(pts = [], progress = 1) {
    if (!Array.isArray(pts) || pts.length === 0) {
      return {visiblePts: [], headPoint: null, headAngle: 0, drawnLength: 0, totalLength: 0, progress: 0};
    }
    const norm = pts.map((p) => (Array.isArray(p) ? {x: Number(p[0]) || 0, y: Number(p[1]) || 0} : {x: Number(p.x) || 0, y: Number(p.y) || 0}));
    if (norm.length === 1) {
      return {visiblePts: [norm[0]], headPoint: norm[0], headAngle: 0, drawnLength: 0, totalLength: 0, progress: clamp(progress)};
    }

    const segLens = [];
    let totalLength = 0;
    for (let i = 1; i < norm.length; i++) {
      const len = Math.hypot(norm[i].x - norm[i - 1].x, norm[i].y - norm[i - 1].y);
      segLens.push(len);
      totalLength += len;
    }

    const p = clamp(Number(progress) || 0, 0, 1);
    const targetLen = totalLength * p;
    if (targetLen <= 1e-6) {
      const ang = Math.atan2(norm[1].y - norm[0].y, norm[1].x - norm[0].x);
      return {visiblePts: [norm[0]], headPoint: norm[0], headAngle: ang, drawnLength: 0, totalLength, progress: p};
    }

    const visiblePts = [norm[0]];
    let acc = 0;
    let headPoint = norm[norm.length - 1];
    let headAngle = 0;
    for (let i = 0; i < segLens.length; i++) {
      const seg = segLens[i];
      const a = norm[i];
      const b = norm[i + 1];
      headAngle = Math.atan2(b.y - a.y, b.x - a.x);
      if (acc + seg <= targetLen) {
        visiblePts.push(b);
        acc += seg;
        headPoint = b;
      } else {
        const rem = seg > 1e-6 ? (targetLen - acc) / seg : 0;
        headPoint = {x: lerp(a.x, b.x, rem), y: lerp(a.y, b.y, rem)};
        visiblePts.push(headPoint);
        break;
      }
    }

    return {visiblePts, headPoint, headAngle, drawnLength: targetLen, totalLength, progress: p};
  }

  function drawStrokeDrawOn(ctx, pts, progress = 1, opts = {}) {
    if (!ctx) return null;
    const res = evalStrokeDrawOn(pts, progress);
    if (res.visiblePts.length < 2) return res;

    ctx.save();
    ctx.strokeStyle = opts.color || '#0138C4';
    ctx.lineWidth = Number(opts.lineWidth) || 3.8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(res.visiblePts[0].x, res.visiblePts[0].y);
    for (let i = 1; i < res.visiblePts.length; i++) {
      ctx.lineTo(res.visiblePts[i].x, res.visiblePts[i].y);
    }
    ctx.stroke();

    // 跟随钢笔尖指示点（绘制中显现，落笔完成后自然收起）
    if (opts.showNib !== false && res.progress > 0.01 && res.progress < 0.995 && res.headPoint) {
      const nibLen = Number(opts.nibSize) || 26;
      ctx.save();
      ctx.translate(res.headPoint.x, res.headPoint.y);
      ctx.rotate(-0.68);
      // 钢笔尖轮廓
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(nibLen * 0.42, -nibLen * 0.85);
      ctx.lineTo(nibLen * 0.88, -nibLen * 0.44);
      ctx.closePath();
      ctx.fillStyle = opts.nibFill || '#0138C4';
      ctx.fill();
      ctx.strokeStyle = '#111B33';
      ctx.lineWidth = 2;
      ctx.stroke();
      // 落墨亮点
      ctx.beginPath();
      ctx.arc(0, 0, 3.8, 0, TAU);
      ctx.fillStyle = opts.inkTipColor || '#F26419';
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
    return res;
  }

  function drawHighlighterSweep(ctx, x, y, w, h, progress = 1, opts = {}) {
    if (!ctx) return null;
    const p = outCubic(clamp(progress, 0, 1));
    if (p <= 0.01) return null;
    const curW = w * p;
    const skew = Number(opts.skew ?? h * 0.28);
    ctx.save();
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * (opts.alpha ?? 0.78);
    ctx.fillStyle = opts.color || '#FFE4CC';
    ctx.beginPath();
    ctx.moveTo(x + skew, y);
    ctx.lineTo(x + curW + skew, y);
    ctx.lineTo(x + curW, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    ctx.fill();
    if (opts.edgeAccent) {
      ctx.strokeStyle = opts.edgeAccent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, y + h);
      ctx.lineTo(x + curW, y + h);
      ctx.stroke();
    }
    ctx.restore();
    return {x, y, w: curW, h, progress: p};
  }

  /* ============================================================================
   * 2. os-pop-collage：欠阻尼物理弹簧 + 真实鼠标指针飞入点击涟漪
   * ============================================================================ */
  function evalSpring(t = 0, t0 = 0, opts = {}) {
    const dt = Math.max(0, (Number(t) || 0) - (Number(t0) || 0));
    const from = Number(opts.from ?? 0);
    const to = Number(opts.to ?? 1);
    const stiffness = Math.max(10, Number(opts.stiffness ?? 260));
    const damping = Math.max(1, Number(opts.damping ?? 16));
    const mass = Math.max(0.1, Number(opts.mass ?? 1));

    if (dt <= 0) return {value: from, velocity: 0, progress: 0, settled: false};

    const omega0 = Math.sqrt(stiffness / mass);
    const zeta = damping / (2 * Math.sqrt(stiffness * mass));
    const disp0 = from - to;
    let disp = 0;
    let vel = 0;

    if (zeta < 1) {
      const omegaD = omega0 * Math.sqrt(1 - zeta * zeta);
      const env = Math.exp(-zeta * omega0 * dt);
      const cosT = Math.cos(omegaD * dt);
      const sinT = Math.sin(omegaD * dt);
      const c2 = (zeta * omega0 * disp0) / omegaD;
      disp = env * (disp0 * cosT + c2 * sinT);
      vel = env * ((-zeta * omega0 * disp0 + omegaD * c2) * cosT + (-zeta * omega0 * c2 - omegaD * disp0) * sinT);
    } else {
      const env = Math.exp(-omega0 * dt);
      disp = env * disp0 * (1 + omega0 * dt);
      vel = -env * disp0 * omega0 * omega0 * dt;
    }

    const value = to + disp;
    const settled = Math.abs(disp) < 0.0015 && Math.abs(vel) < 0.01;
    const span = to - from;
    const progress = Math.abs(span) > 1e-6 ? (value - from) / span : 1;
    return {
      value: settled ? to : value,
      velocity: settled ? 0 : vel,
      progress: settled ? 1 : progress,
      settled,
    };
  }

  function drawCursorClick(ctx, pathPts = [], t = 0, opts = {}) {
    if (!ctx || !Array.isArray(pathPts) || pathPts.length < 2) return null;
    const t0 = Number(opts.t0 ?? 0);
    const moveDur = Math.max(0.1, Number(opts.moveDur ?? 0.65));
    const clickAt = Number(opts.clickAt ?? (t0 + moveDur + 0.08));
    const pMove = outCubic(clamp((t - t0) / moveDur, 0, 1));

    const p0 = pathPts[0];
    const pEnd = pathPts[pathPts.length - 1];
    const pCtrl = pathPts.length >= 3
      ? pathPts[1]
      : {x: (p0.x + pEnd.x) * 0.5, y: Math.min(p0.y, pEnd.y) - 64};

    const m = 1 - pMove;
    const cx = m * m * p0.x + 2 * m * pMove * pCtrl.x + pMove * pMove * pEnd.x;
    const cy = m * m * p0.y + 2 * m * pMove * pCtrl.y + pMove * pMove * pEnd.y;

    const clickAge = t - clickAt;
    const clicked = clickAge >= 0;
    const pressScale = clickAge >= 0 && clickAge < 0.16
      ? 1 - Math.sin((clickAge / 0.16) * Math.PI) * 0.18
      : 1;
    const rippleP = clicked ? clamp(clickAge / 0.45, 0, 1) : 0;
    const rippleR = clicked && rippleP < 1 ? lerp(8, Number(opts.rippleMaxR) || 44, outCubic(rippleP)) : 0;

    ctx.save();
    // 点击波纹涟漪
    if (rippleR > 0) {
      ctx.save();
      ctx.globalAlpha = (1 - rippleP) * 0.78;
      ctx.strokeStyle = opts.rippleColor || '#007AFF';
      ctx.lineWidth = 3.2 * (1 - rippleP * 0.5);
      ctx.beginPath();
      ctx.arc(cx, cy, rippleR, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }

    // 真实苹果风格指针箭头（黑心白边，纯矢量）
    const sz = Number(opts.size) || 28;
    ctx.translate(cx, cy);
    ctx.scale(pressScale, pressScale);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, sz * 1.18);
    ctx.lineTo(sz * 0.30, sz * 0.90);
    ctx.lineTo(sz * 0.54, sz * 1.32);
    ctx.lineTo(sz * 0.72, sz * 1.22);
    ctx.lineTo(sz * 0.48, sz * 0.80);
    ctx.lineTo(sz * 0.86, sz * 0.80);
    ctx.closePath();
    ctx.fillStyle = '#11141C';
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.6;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();

    return {x: cx, y: cy, clicked, clickProgress: rippleP, rippleRadius: rippleR, moveProgress: pMove};
  }

  /* ============================================================================
   * 3. pixel-rpg-quest：强制离散像素格步进 + 8-bit 飘字 + 闪烁菜单三角
   * ============================================================================ */
  function evalGridSnap(value, gridStep = 4) {
    const step = Math.max(1, Math.round(Number(gridStep) || 4));
    return Math.round((Number(value) || 0) / step) * step;
  }

  function evalGridPoint(x, y, gridStep = 4) {
    return {x: evalGridSnap(x, gridStep), y: evalGridSnap(y, gridStep)};
  }

  function evalSteppedProgress(t, t0 = 0, dur = 1, steps = 8) {
    const raw = clamp(((Number(t) || 0) - (Number(t0) || 0)) / Math.max(1e-4, Number(dur) || 1), 0, 1);
    const n = Math.max(2, Math.round(Number(steps) || 8));
    return Math.floor(raw * n) / n;
  }

  function drawFloatingStat(ctx, x, y, text, t = 0, opts = {}) {
    if (!ctx || !text) return null;
    const t0 = Number(opts.t0 ?? 0);
    const dur = Math.max(0.2, Number(opts.dur ?? 1.1));
    const p = evalSteppedProgress(t, t0, dur, opts.steps || 10);
    if (t < t0 || t > t0 + dur + 0.05) return null;

    const grid = Math.max(2, Number(opts.gridStep) || 4);
    const rise = evalGridSnap(p * (Number(opts.risePx) || 68), grid);
    const px = evalGridSnap(x, grid);
    const py = evalGridSnap(y - rise, grid);
    const fontSize = Math.max(16, Number(opts.fontSize) || 26);

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = p > 0.78 ? clamp(1 - (p - 0.78) / 0.22, 0, 1) : 1;
    ctx.font = `900 ${fontSize}px ${opts.fontFamily || DEFAULT_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // 硬像素投影（零 strokeText，纯双层 fillText）
    ctx.fillStyle = '#0D1326';
    ctx.fillText(String(text), px + grid, py + grid);
    ctx.fillStyle = opts.color || '#FFD15C';
    ctx.fillText(String(text), px, py);
    ctx.restore();
    return {x: px, y: py, progress: p};
  }

  function drawRpgCursor(ctx, x, y, t = 0, opts = {}) {
    if (!ctx) return null;
    const fps = Number(opts.fps) || 8;
    const tick = Math.floor((Number(t) || 0) * fps);
    const grid = Math.max(2, Number(opts.gridStep) || 4);
    const bob = (tick % 2) * grid;
    const px = evalGridSnap(x + bob, grid);
    const py = evalGridSnap(y, grid);
    const sz = evalGridSnap(opts.size || 20, grid);

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#0D1326';
    ctx.fillRect(px + grid, py - sz * 0.5 + grid, sz, sz);
    ctx.fillStyle = opts.color || '#FFD15C';
    ctx.beginPath();
    ctx.moveTo(px, py - sz * 0.5);
    ctx.lineTo(px + sz, py);
    ctx.lineTo(px, py + sz * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    return {x: px, y: py, tick};
  }

  /* ============================================================================
   * 4. manga-halftone：爆发 3 帧打击顿帧（Hit-stop）+ 漫画破框冲击速度线
   * ============================================================================ */
  function evalHitStop(t = 0, hitAt = 1.0, opts = {}) {
    const time = Number(t) || 0;
    const at = Number(hitAt) || 0;
    const fps = Math.max(10, Number(opts.fps) || 30);
    const freezeFrames = Math.max(1, Math.round(Number(opts.freezeFrames ?? 3)));
    const freezeDur = freezeFrames / fps;
    const burstDur = Math.max(0.08, Number(opts.burstDur ?? 0.28));

    if (time < at) {
      return {effectiveT: time, frozen: false, burstPhase: 0, boost: 1, jitterX: 0, jitterY: 0};
    }
    if (time < at + freezeDur) {
      // 打击顿帧窗口内：逻辑时间严格冻结在 hitAt，叠加高频短促震感
      const fIdx = Math.floor((time - at) * fps);
      const amp = Number(opts.shakeAmp ?? 7);
      return {
        effectiveT: at,
        frozen: true,
        freezeFrameIndex: fIdx,
        burstPhase: 0,
        boost: 0,
        jitterX: (fIdx % 2 === 0 ? 1 : -1) * amp,
        jitterY: (fIdx % 3 === 0 ? -0.7 : 0.7) * amp,
      };
    }
    const postT = time - (at + freezeDur);
    const burstPhase = clamp(postT / burstDur, 0, 1);
    const boost = 1 + (1 - outCubic(burstPhase)) * (Number(opts.burstMultiplier) || 1.8);
    return {
      effectiveT: at + postT * lerp(1.45, 1, burstPhase),
      frozen: false,
      burstPhase,
      boost,
      jitterX: 0,
      jitterY: 0,
    };
  }

  function drawPanelShatterBurst(ctx, rect, progress = 1, opts = {}) {
    if (!ctx || !rect) return null;
    const p = clamp(Number(progress) || 0, 0, 1);
    if (p <= 0.01) return null;
    const cx = rect.x + rect.w * 0.5;
    const cy = rect.y + rect.h * 0.5;
    const maxR = Math.hypot(rect.w, rect.h) * 0.62;
    const rays = Math.max(16, Number(opts.rays) || 32);

    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.w, rect.h);
    ctx.clip();

    // 放射集中速度线
    ctx.strokeStyle = opts.lineColor || '#111318';
    for (let i = 0; i < rays; i++) {
      const a = (i / rays) * TAU + (hash(i * 19.1) - 0.5) * 0.08;
      const inner = maxR * lerp(0.55, 0.24, outCubic(p)) * (0.85 + hash(i * 7.3) * 0.3);
      ctx.lineWidth = 1.5 + hash(i * 11.7) * 3.8;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
      ctx.lineTo(cx + Math.cos(a) * maxR, cy + Math.sin(a) * maxR);
      ctx.stroke();
    }

    // 漫画破框斜切高能冲击裂痕
    if (opts.shatterSlash !== false) {
      ctx.strokeStyle = opts.accent || '#E63946';
      ctx.lineWidth = 6 * (1 - p * 0.35);
      ctx.beginPath();
      ctx.moveTo(rect.x + rect.w * 0.08, rect.y + rect.h * 0.88);
      ctx.lineTo(cx, cy);
      ctx.lineTo(rect.x + rect.w * 0.92, rect.y + rect.h * 0.14);
      ctx.stroke();
    }
    ctx.restore();
    return {cx, cy, rays, progress: p};
  }

  /* ============================================================================
   * 5 & 6. plush-wool-felt & clay-miniature：12fps 定格 + 软体道具弹跳 + 软陶压痕景深
   * ============================================================================ */
  function evalStopMotion(t = 0, fps = 12, seed = 1, amp = 1.2) {
    const f = Math.max(1, Number(fps) || 12);
    const val = Math.max(0, Number(t) || 0);
    const tick = Math.floor(val * f);
    const stepT = tick / f;
    return {
      stepT,
      tick,
      dx: (hash(tick * 17.3 + seed * 31.1) - 0.5) * 2 * amp,
      dy: (hash(tick * 29.7 + seed * 47.9) - 0.5) * 2 * amp,
      rotRad: (hash(tick * 43.1 + seed * 13.7) - 0.5) * 0.018 * amp,
    };
  }

  /**
   * 软体道具/植绒字块落地挤压回弹（注意：严格仅限舞台道具与文字块，芽仔精灵严禁非等比缩放！）。
   */
  function evalSquashPop(t = 0, t0 = 0, opts = {}) {
    const fps = Number(opts.fps ?? 12);
    const st = evalStopMotion(t, fps).stepT;
    const dur = Math.max(0.15, Number(opts.dur ?? 0.52));
    const p = clamp((st - (Number(t0) || 0)) / dur, 0, 1);
    if (st < (Number(t0) || 0)) {
      return {scaleX: 0.82, scaleY: 1.18, dy: -(Number(opts.dropHeight) || 54), alpha: 0, settled: false, stagePropOnly: true};
    }
    const sqAmp = clamp(Number(opts.squashAmp ?? 0.18), 0.04, 0.28);
    if (p < 0.34) {
      const k = p / 0.34;
      return {
        scaleX: lerp(0.88, 1 + sqAmp, k * k),
        scaleY: lerp(1.14, 1 - sqAmp, k * k),
        dy: lerp(-(Number(opts.dropHeight) || 54), 0, k * k),
        alpha: clamp(k * 3, 0, 1),
        settled: false,
        stagePropOnly: true,
      };
    }
    const post = (p - 0.34) / 0.66;
    const osc = Math.exp(-5.2 * post) * Math.cos(post * Math.PI * 2.5);
    const sx = 1 + sqAmp * osc;
    const sy = 1 - sqAmp * osc;
    const dy = -Math.max(0, Math.sin(post * Math.PI)) * 12 * Math.exp(-3.5 * post);
    return {
      scaleX: p >= 0.99 ? 1 : sx,
      scaleY: p >= 0.99 ? 1 : sy,
      dy: p >= 0.99 ? 0 : dy,
      alpha: 1,
      settled: p >= 0.99,
      stagePropOnly: true,
    };
  }

  function evalClayLand(t = 0, t0 = 0, opts = {}) {
    const base = evalSquashPop(t, t0, {fps: 12, squashAmp: 0.12, dropHeight: 38, dur: 0.56, ...opts});
    const st = evalStopMotion(t, 12).stepT;
    const dt = st - (Number(t0) || 0);
    const impact = dt >= 0.16 && dt <= 0.45 ? Math.exp(-9 * (dt - 0.16)) : 0;
    return {
      ...base,
      indentDepth: Number((impact * 6.5).toFixed(2)),
      shadowScale: Number((1 + impact * 0.16).toFixed(3)),
    };
  }

  function drawDepthFogBand(ctx, rect, opts = {}) {
    if (!ctx || !rect || typeof ctx.createLinearGradient !== 'function') return null;
    const g = ctx.createLinearGradient(0, rect.y, 0, rect.y + rect.h);
    const col = opts.color || '#F7EFE4';
    g.addColorStop(0, col);
    g.addColorStop(0.32, 'rgba(247,239,228,0)');
    g.addColorStop(0.75, 'rgba(247,239,228,0)');
    g.addColorStop(1, col);
    ctx.save();
    ctx.globalAlpha = clamp(Number(opts.alpha ?? 0.55), 0, 1);
    ctx.fillStyle = g;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    ctx.restore();
    return rect;
  }

  /* ============================================================================
   * 7. neo-ink-editorial：宣纸多瓣洇墨扩散揭示 + 长卷匀速平移运镜
   * ============================================================================ */
  function traceInkBleedPath(ctx, cx, cy, maxR, progress, seed = 11) {
    const p = outCubic(clamp(progress, 0, 1));
    const rBase = maxR * p;
    const steps = 48;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * TAU;
      const lobe = 1
        + 0.16 * Math.sin(a * 5 + seed)
        + 0.11 * Math.cos(a * 8 - seed * 1.7)
        + 0.06 * Math.sin(a * 13 + seed * 2.3);
      const r = rBase * lobe;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    return rBase;
  }

  function drawInkBleedReveal(ctx, cx, cy, maxR, progress = 1, opts = {}) {
    if (!ctx) return null;
    const p = clamp(Number(progress) || 0, 0, 1);
    if (p <= 0.01) return null;
    const seed = Number(opts.seed) || 11;
    ctx.save();
    // 外层淡墨洇染晕边
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * (opts.haloAlpha ?? 0.22);
    traceInkBleedPath(ctx, cx, cy, maxR * 1.14, p, seed + 3);
    ctx.fillStyle = opts.haloColor || '#6B665C';
    ctx.fill();
    // 核心浓墨扩散瓣
    ctx.globalAlpha = (opts.alpha ?? 0.88);
    const r = traceInkBleedPath(ctx, cx, cy, maxR, p, seed);
    ctx.fillStyle = opts.color || '#1F1E1C';
    ctx.fill();
    ctx.restore();
    return {cx, cy, radius: r, progress: p};
  }

  function clipInkBleed(ctx, cx, cy, maxR, progress = 1, seed = 11) {
    if (!ctx) return;
    traceInkBleedPath(ctx, cx, cy, maxR, progress, seed);
    ctx.clip();
  }

  function evalScrollPan(t = 0, t0 = 0, dur = 6, distance = 420) {
    const p = clamp(((Number(t) || 0) - (Number(t0) || 0)) / Math.max(0.1, Number(dur) || 6), 0, 1);
    return {offsetX: -distance * p, progress: p};
  }

  /* ============================================================================
   * 8. little-prince-watercolor：湿画法水彩边缘渐染 + 小星球公转运镜
   * ============================================================================ */
  function drawWatercolorWashReveal(ctx, cx, cy, maxR, progress = 1, opts = {}) {
    if (!ctx) return null;
    const p = outCubic(clamp(Number(progress) || 0, 0, 1));
    if (p <= 0.01) return null;
    const layers = Math.max(2, Math.min(4, Number(opts.layers) || 3));
    const colors = Array.isArray(opts.colors) && opts.colors.length
      ? opts.colors
      : ['#E6B555', '#D96B4B', '#3E547A'];
    const seed = Number(opts.seed) || 23;

    ctx.save();
    for (let l = 0; l < layers; l++) {
      const lp = clamp((p - l * 0.12) / (1 - l * 0.12), 0, 1);
      if (lp <= 0.01) continue;
      const lr = maxR * (1.06 - l * 0.14) * lp;
      const ox = (hash(seed + l * 7.1) - 0.5) * maxR * 0.12;
      const oy = (hash(seed + l * 13.7) - 0.5) * maxR * 0.10;
      ctx.globalAlpha = (opts.alpha ?? 0.24) * (1 - l * 0.12);
      traceInkBleedPath(ctx, cx + ox, cy + oy, lr, 1, seed + l * 5);
      ctx.fillStyle = colors[l % colors.length];
      ctx.fill();
      // 湿画法颜料边缘轻微聚集描边
      ctx.globalAlpha *= 0.65;
      ctx.strokeStyle = colors[l % colors.length];
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
    ctx.restore();
    return {cx, cy, radius: maxR * p, progress: p};
  }

  function evalOrbitCamera(t = 0, opts = {}) {
    const time = Number(t) || 0;
    const speed = Number(opts.speed ?? 0.14);
    const radiusX = Number(opts.radiusX ?? 42);
    const radiusY = Number(opts.radiusY ?? 18);
    const angle = time * speed;
    return {
      x: Math.sin(angle) * radiusX,
      y: (1 - Math.cos(angle)) * radiusY,
      rotRad: Math.sin(angle * 0.8) * (Number(opts.maxTiltRad ?? 0.018)),
      scale: 1 + clamp(time / Math.max(1, Number(opts.dur ?? 15)), 0, 1) * 0.045,
      dustOffsetX: -time * 16,
      dustOffsetY: Math.sin(time * 0.55) * 8,
    };
  }

  /* ============================================================================
   * 9 & 10. retro-papercut & surreal-collage：统一物理映射原语
   * ============================================================================ */
  function evalOrigamiFold(t = 0, t0 = 0, dur = 0.48) {
    const st = evalStopMotion(t, 12).stepT;
    const p = clamp((st - t0) / Math.max(0.08, dur), 0, 1);
    return {unfold: outCubic(p), skewPx: (1 - outCubic(p)) * 24, stepT: st};
  }

  function evalPaperSlotSlide(t = 0, t0 = 0, dur = 0.52) {
    const st = evalStopMotion(t, 12).stepT;
    const p = clamp((st - t0) / Math.max(0.08, dur), 0, 1);
    return {slide: clamp(outBack(p, 1.1), 0, 1.04), stepT: st};
  }

  function evalWaxSealStamp(t = 0, t0 = 0, dur = 0.28) {
    const st = evalStopMotion(t, 12).stepT;
    const p = clamp((st - t0) / Math.max(0.08, dur), 0, 1);
    return {scale: lerp(1.24, 1, clamp(outBack(p, 1.35), 0, 1.06)), alpha: clamp(p * 3, 0, 1), stepT: st};
  }

  function evalRisoMisregistration(t = 0, t0 = 0, dur = 0.55) {
    const p = clamp(((Number(t) || 0) - t0) / Math.max(0.08, dur), 0, 1);
    const settle = 1 - Math.pow(1 - p, 4);
    const offsetPx = lerp(11, 2.5, settle) + Math.sin((Number(t) || 0) * 7.5) * 0.45 * (1 - settle * 0.7);
    return {offsetPx, settle, progress: p};
  }

  function evalViewfinderFocus(t = 0, t0 = 0, dur = 0.45) {
    const p = clamp(((Number(t) || 0) - t0) / Math.max(0.08, dur), 0, 1);
    return {scale: lerp(0.92, 1, clamp(outBack(p, 1.15), 0, 1.05)), progress: p};
  }

  /* ============================================================================
   * 10 套风格物理映射总表
   * ============================================================================ */
  const STYLE_PHYSICS_MAP = Object.freeze({
    'paper-blue-sketch': Object.freeze({
      id: 'paper-blue-sketch',
      cadenceFps: 30,
      signature: '逐笔路径描边生长 + 荧光笔斜刷',
      primitives: ['evalStrokeDrawOn', 'drawStrokeDrawOn', 'drawHighlighterSweep'],
    }),
    'os-pop-collage': Object.freeze({
      id: 'os-pop-collage',
      cadenceFps: 30,
      signature: '欠阻尼物理弹簧 + 指针贝塞尔点击涟漪',
      primitives: ['evalSpring', 'drawCursorClick'],
    }),
    'pixel-rpg-quest': Object.freeze({
      id: 'pixel-rpg-quest',
      cadenceFps: 8,
      signature: '强制离散像素格步进 + 8-bit 飘字与闪烁选标',
      primitives: ['evalGridSnap', 'evalGridPoint', 'evalSteppedProgress', 'drawFloatingStat', 'drawRpgCursor'],
    }),
    'manga-halftone': Object.freeze({
      id: 'manga-halftone',
      cadenceFps: 30,
      signature: '3 帧打击顿帧 Hit-stop + 漫画破框集中速度线',
      primitives: ['evalHitStop', 'drawPanelShatterBurst'],
    }),
    'plush-wool-felt': Object.freeze({
      id: 'plush-wool-felt',
      cadenceFps: 12,
      signature: '12fps 手工定格微颤 + 舞台道具软体挤压回弹',
      primitives: ['evalStopMotion', 'evalSquashPop'],
    }),
    'clay-miniature': Object.freeze({
      id: 'clay-miniature',
      cadenceFps: 12,
      signature: '12fps 定格微颤 + 微缩道具落地压痕与柔焦景深',
      primitives: ['evalStopMotion', 'evalClayLand', 'drawDepthFogBand'],
    }),
    'neo-ink-editorial': Object.freeze({
      id: 'neo-ink-editorial',
      cadenceFps: 30,
      signature: '宣纸多瓣洇墨扩散揭示 + 长卷匀速平移运镜',
      primitives: ['drawInkBleedReveal', 'clipInkBleed', 'evalScrollPan'],
    }),
    'little-prince-watercolor': Object.freeze({
      id: 'little-prince-watercolor',
      cadenceFps: 30,
      signature: '湿画法多层边缘渐染 + 小星球公转弧线运镜',
      primitives: ['drawWatercolorWashReveal', 'evalOrbitCamera'],
    }),
    'retro-papercut': Object.freeze({
      id: 'retro-papercut',
      cadenceFps: 12,
      signature: '12fps 折纸翻折 + 卡槽抽拉 + 火漆印章压落',
      primitives: ['evalStopMotion', 'evalOrigamiFold', 'evalPaperSlotSlide', 'evalWaxSealStamp'],
    }),
    'surreal-collage': Object.freeze({
      id: 'surreal-collage',
      cadenceFps: 30,
      signature: '丝网双色版画套印校准抖动 + 取景框推拉聚焦',
      primitives: ['evalRisoMisregistration', 'evalViewfinderFocus'],
    }),
  });

  function getPhysicsForStyle(styleId) {
    return STYLE_PHYSICS_MAP[styleId] || STYLE_PHYSICS_MAP['os-pop-collage'];
  }

  const api = Object.freeze({
    STYLE_IDS,
    STYLE_PHYSICS_MAP,
    getPhysicsForStyle,
    evalStrokeDrawOn,
    drawStrokeDrawOn,
    drawHighlighterSweep,
    evalSpring,
    drawCursorClick,
    evalGridSnap,
    evalGridPoint,
    evalSteppedProgress,
    drawFloatingStat,
    drawRpgCursor,
    evalHitStop,
    drawPanelShatterBurst,
    evalStopMotion,
    evalSquashPop,
    evalClayLand,
    drawDepthFogBand,
    drawInkBleedReveal,
    clipInkBleed,
    evalScrollPan,
    drawWatercolorWashReveal,
    evalOrbitCamera,
    evalOrigamiFold,
    evalPaperSlotSlide,
    evalWaxSealStamp,
    evalRisoMisregistration,
    evalViewfinderFocus,
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.JACKY_STYLE_PHYSICS = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
