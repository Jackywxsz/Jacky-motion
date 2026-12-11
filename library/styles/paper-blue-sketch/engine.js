/* 纸蓝手绘笔记全画布运行时引擎（library/styles/paper-blue-sketch/engine.js）
 * 核心能力：
 *  1) 暖米白纤维笔记纸全画布（#F8F7F2，一次性 256×256 离屏纤维纸纹缓存，不逐帧算）+ 双层持续背景动效：
 *     - 层 1：页边铅笔灰小涂鸦（10 种手绘小涂鸦，0.4× 镜头视差，逐笔画出→停留→淡去→重画，推近变淡）
 *     - 层 2：纸页起伏暖灰光影（192×108 离屏双向缓漂，最大不透明度 ≤ 4%，放大平滑绘制）
 *  2) Jacky 专属蓝橙配色：
 *     - 深墨蓝钢笔主色 #111B33
 *     - 强调色 A（Jacky 品牌纸蓝 #0138C4）：@标签实底、A 词色块、圈选批注、白橡皮纸套、底边 14px 品牌纸蓝细条
 *     - 强调色 B（暖马克笔橙 #F26419）：B 词色块、波浪下划线、马克笔圈/勾、淡橙扫过带 #FFE4CC
 *     - 品牌微色点：芽仔嫩芽绿 #7AB826；铅笔灰 #7B8499 / #A6AEBE / #D7DCE6
 *  3) 核心手绘笔记组件：
 *     - Sk 手绘线库（line/poly/curve/rect/rrect/ellipse/dash/squig/filler/hatch/ground/lead）+ .penOn() 笔尖实时跟随
 *     - drawPenTool：墨蓝/纸蓝用钢笔尖（白杆 + 纸蓝环），橙线用橙色马克笔
 *     - writeText / tag / enText / grainText / makeStamp / blockQuad / blockWord / underline / highlightBand / 叠纸成绩单 / 信息小卡
 *  4) 竖长笔记纸自由镜头系统（camAt / applyNotebookCam / shotPush）+ 4 种笔记专属转场自动轮换（scroll / curl / zoom / erase，同种不连 3 次）
 *  5) 固定 172px 笔记纸字幕带（y=908 起，上沿铅笔虚线 + 底边 14px 品牌纸蓝细条）+ ?nosub=1 整块隐藏
 *  6) 手绘芽仔精灵与 14×10 像素表情面罩层（薄荷青 #5EF2D6 / 暖白 #F8F7F2 / 暖橙 #F26419，12+ 表情含 effort/dizzy/cool/focus）
 *
 * 确定性约束：所有随机均走 mulberry32 / hsh 种子，resetCtx 每帧全量复位，画面仅由时间 t 决定。
 * 兼容：浏览器 <script> 挂载 window.PAPER_BLUE_SKETCH，同时支持 Node require / import 单元测试。
 */
(function (root) {
  'use strict';

  const W_DEFAULT = 1920;
  const H_DEFAULT = 1080;
  const TAU = Math.PI * 2;
  const FOCUS = Object.freeze({x: 960, y: 455});
  const SUB_TOP = 908;
  const SUB_HEIGHT = 172;
  const BRAND_BAR_HEIGHT = 14;

  // 与 library/tools/format-presets.mjs 及 _shared/format.js 同步的三画幅预设（独立拷贝模板页亦离线可用）
  const BUILTIN_RATIO_ALIASES = Object.freeze({
    h: 'h', '16:9': 'h', '16x9': 'h', '16_9': 'h',
    h43: 'h43', '4:3': 'h43', '4x3': 'h43', '4_3': 'h43',
    v34: 'v34', '3:4': 'v34', '3x4': 'v34', '3_4': 'v34',
  });
  const BUILTIN_FORMAT_PRESETS = Object.freeze({
    h: Object.freeze({
      id: 'h', alias: '16:9', label: '16:9 横版', orientation: 'landscape',
      w: 1920, h: 1080, subTop: 908, subH: 172,
      safe: Object.freeze({x: 80, y: 56, w: 1760, h: 832}),
      focal: Object.freeze({x: 960, y: 455}),
      maxSubChars: 18,
    }),
    h43: Object.freeze({
      id: 'h43', alias: '4:3', label: '4:3 图文横版', orientation: 'landscape',
      w: 1440, h: 1080, subTop: 908, subH: 172,
      safe: Object.freeze({x: 64, y: 56, w: 1312, h: 832}),
      focal: Object.freeze({x: 720, y: 455}),
      maxSubChars: 14,
    }),
    v34: Object.freeze({
      id: 'v34', alias: '3:4', label: '3:4 竖版', orientation: 'portrait',
      w: 1080, h: 1440, subTop: 1236, subH: 204,
      safe: Object.freeze({x: 56, y: 76, w: 968, h: 1132}),
      focal: Object.freeze({x: 540, y: 620}),
      maxSubChars: 12,
    }),
  });
  const SHARED_FMT = (root && root.JACKY_FORMAT) || null;
  const FORMAT_PRESETS = (SHARED_FMT && SHARED_FMT.FORMAT_PRESETS) || BUILTIN_FORMAT_PRESETS;

  function resolveRatio(input) {
    if (SHARED_FMT && typeof SHARED_FMT.resolveRatio === 'function') return SHARED_FMT.resolveRatio(input);
    if (input === undefined || input === null || input === '') return 'h';
    const hit = BUILTIN_RATIO_ALIASES[String(input).trim().toLowerCase()];
    if (!hit) throw new Error(`不支持的画幅 "${input}"，可选：h (16:9)、h43 (4:3)、v34 (3:4)`);
    return hit;
  }

  function getFormatPreset(input) {
    return FORMAT_PRESETS[resolveRatio(input)];
  }

  function detectPresetBySize(w, h) {
    for (const id of ['h', 'h43', 'v34']) {
      const p = FORMAT_PRESETS[id];
      if (p.w === w && p.h === h) return p;
    }
    return null;
  }

  function resolvePageFormat(opts = {}) {
    if (SHARED_FMT && typeof SHARED_FMT.resolvePageFormat === 'function') return SHARED_FMT.resolvePageFormat(opts);
    let raw = opts.ratio;
    if (!raw && typeof location !== 'undefined' && location && typeof location.search === 'string') {
      const q = new URLSearchParams(location.search).get('ratio');
      if (q) raw = q;
    }
    if (!raw && root && root.TL && root.TL.ratio) raw = root.TL.ratio;
    if (!raw && root && root.RATIO) raw = root.RATIO;
    return getFormatPreset(raw || 'h');
  }

  function applyPageFormat(presetInput, canvasEl) {
    if (SHARED_FMT && typeof SHARED_FMT.applyPageFormat === 'function') return SHARED_FMT.applyPageFormat(presetInput, canvasEl);
    const preset = typeof presetInput === 'string' || !presetInput ? getFormatPreset(presetInput) : presetInput;
    if (root) {
      root.RATIO = preset.id;
      root.CANVAS_W = preset.w;
      root.CANVAS_H = preset.h;
      root.SUB_TOP = preset.subTop;
      root.SUB_H = preset.subH;
      root.SAFE_BOX = preset.safe;
      root.FOCAL = preset.focal;
      root.FORMAT_PRESET = preset;
    }
    if (typeof document !== 'undefined' && document.documentElement) {
      const s = document.documentElement.style;
      s.setProperty('--canvas-w', `${preset.w}px`);
      s.setProperty('--canvas-h', `${preset.h}px`);
      s.setProperty('--sub-top', `${preset.subTop}px`);
      s.setProperty('--sub-h', `${preset.subH}px`);
      s.setProperty('--safe-w', `${preset.safe.w}px`);
      if (document.body) document.body.dataset.ratio = preset.id;
    }
    if (canvasEl) {
      canvasEl.width = preset.w;
      canvasEl.height = preset.h;
      const fitStage = () => {
        if (typeof window === 'undefined') return;
        const vw = window.innerWidth || preset.w;
        const vh = window.innerHeight || preset.h;
        if (vw === preset.w && vh === preset.h) {
          canvasEl.style.width = `${preset.w}px`;
          canvasEl.style.height = `${preset.h}px`;
          return;
        }
        const scale = Math.min(vw / preset.w, vh / preset.h);
        canvasEl.style.width = `${Math.round(preset.w * scale)}px`;
        canvasEl.style.height = `${Math.round(preset.h * scale)}px`;
      };
      fitStage();
      if (typeof window !== 'undefined' && !canvasEl.__jackyFitBound) {
        canvasEl.__jackyFitBound = true;
        window.addEventListener('resize', fitStage);
      }
    }
    return preset;
  }

  const PALETTE = Object.freeze({
    paper: '#F8F7F2',
    white: '#FFFFFF',
    ink: '#111B33',
    blue: '#0138C4',     // 强调色 A：Jacky 品牌纸蓝
    blueD: '#00227A',    // 深纸蓝排线
    blueL: '#DCE6FF',    // 浅纸蓝贴纸/高亮底
    orange: '#F26419',   // 强调色 B：暖马克笔橙
    orangeD: '#B84309',  // 深橙排线
    orangeL: '#FFE4CC',  // 淡橙马克笔扫过带
    sprout: '#7AB826',   // 品牌微色点：芽仔嫩芽绿
    gray: '#7B8499',     // 铅笔灰
    gray2: '#A6AEBE',    // 淡铅笔灰（页边涂鸦）
    gray3: '#D7DCE6',    // 浅灰（格线/橡皮屑）
    accentA: '#0138C4',
    accentB: '#F26419',
    sub: '#F8F7F2',
    shadow: '#111B33',
    shadowRgba: 'rgba(17,27,51,0.12)',
  });

  const COL_A = PALETTE.blue;
  const COL_B = PALETTE.orange;

  // 字体栈：手写优先系统手札体/翩翩体，离线或未下载按需字体时无缝兜底随库 Xiaolai 与 PingFang SC
  const FONTS = Object.freeze({
    hand: '"Hannotate SC", "HanziPen SC", "Xiaolai", "PingFang SC", sans-serif',
    round: '"Yuanti SC", "Hannotate SC", "Xiaolai", "PingFang SC", sans-serif',
    en: '"Arial Rounded MT Bold", "Excalifont", "Hannotate SC", "PingFang SC", sans-serif',
    ui: '"PingFang SC", "Hiragino Sans GB", sans-serif',
  });

  const hand = (s, w = 700) => `${w} ${s}px ${FONTS.hand}`;
  const round = (s) => `700 ${s}px ${FONTS.round}`;
  const en = (s) => `400 ${s}px ${FONTS.en}`;

  const HIGHLIGHTS = Object.freeze({
    A: Object.freeze({bg: PALETTE.blue, fg: '#FFFFFF', textColor: PALETTE.blue}),
    B: Object.freeze({bg: PALETTE.orange, fg: '#FFFFFF', textColor: PALETTE.orange}),
    emphasis: Object.freeze({stroke: PALETTE.orange, highlight: PALETTE.orangeL, fg: PALETTE.ink}),
  });

  const TRANSITION_KINDS = Object.freeze(['scroll', 'curl', 'zoom', 'erase']);
  const FX_SPEC = Object.freeze({
    scroll: Object.freeze([0.2, 0.7]),
    curl: Object.freeze([0.12, 0.46]),
    zoom: Object.freeze([0.3, 0.85]),
    erase: Object.freeze([0.2, 0.5]),
  });

  // 纸蓝手绘笔记专属芽仔像素表情配色：薄荷青 #5EF2D6 / 暖白 #F8F7F2 / 暖橙 #F26419
  const YAZAI_FACE_PALETTE = Object.freeze({
    e: '#5EF2D6', // 薄荷青亮眼/轮廓
    m: '#F8F7F2', // 暖米白嘴部
    p: '#F26419', // 暖橙腮红/爱心
    b: '#5EF2D6', // 薄荷青汗滴/闪点
    d: '#F26419', // 暖橙加载点
    g: '#5EF2D6', // 薄荷青酷墨镜片
    s: '#F8F7F2', // 暖白高光反光
    k: '#111B33', // 深墨蓝细节
  });

  // 14×10 空白面罩像素表情网格（完整覆盖 12+ 表情含 effort/dizzy/cool/focus）
  const YAZAI_FACES = Object.freeze({
    idle: [
      '..............',
      '..............',
      '..............',
      '..ee......ee..',
      '..ee......ee..',
      '..ee......ee..',
      '..............',
      '.....mmmm.....',
      '..............',
      '..............',
    ],
    blink: [
      '..............',
      '..............',
      '..............',
      '..............',
      '..............',
      '..ee......ee..',
      '..............',
      '.....mmmm.....',
      '..............',
      '..............',
    ],
    happy: [
      '..............',
      '..............',
      '...e......e...',
      '..e.e....e.e..',
      '.e...e..e...e.',
      '..............',
      '.pp.m....m.pp.',
      '.....mmmm.....',
      '..............',
      '..............',
    ],
    surprise: [
      '..............',
      '..eee....eee..',
      '..e.e....e.e..',
      '..e.e....e.e..',
      '..eee....eee..',
      '..............',
      '......mm......',
      '......mm......',
      '..............',
      '..............',
    ],
    star: [
      '...e......e...',
      '..eee....eee..',
      '.eeeee..eeeee.',
      '..eee....eee..',
      '..e.e....e.e..',
      '..............',
      '.pp.m....m.pp.',
      '.....mmmm.....',
      '..............',
      '..............',
    ],
    love: [
      '..............',
      '.pp.pp..pp.pp.',
      '.ppppp..ppppp.',
      '..ppp....ppp..',
      '...p......p...',
      '..............',
      '.....m..m.....',
      '......mm......',
      '..............',
      '..............',
    ],
    awkward: [
      '...........b..',
      '..........bbb.',
      '..........bbb.',
      '..eee..eee....',
      '..............',
      '..............',
      '....m.mm.m....',
      '.....m..m.....',
      '..............',
      '..............',
    ],
    doubt: [
      '...........ee.',
      '..........e..e',
      '.............e',
      '..eee.......e.',
      '......ee..e...',
      '...........e..',
      '.....mmm......',
      '...........e..',
      '..............',
      '..............',
    ],
    loading: [
      '..............',
      '..............',
      '..............',
      '..............',
      '..dd..dd..dd..',
      '..dd..dd..dd..',
      '..............',
      '..............',
      '..............',
      '..............',
    ],
    dizzy: [
      '...........b..',
      '..........bb..',
      '.eeee....eeee.',
      '.e..e....e..e.',
      '.e.ee....ee.e.',
      '.e..........e.',
      '..eee....eee..',
      '....m.mm.m....',
      '.....m..m.....',
      '..............',
    ],
    dizzy_alt: [
      '...........b..',
      '..........bb..',
      '..eee....eee..',
      '.e..........e.',
      '.e.ee....ee.e.',
      '.e..e....e..e.',
      '.eeee....eeee.',
      '.....m..m.....',
      '....m.mm.m....',
      '..............',
    ],
    cool: [
      '..............',
      '..............',
      '.eeeeeeeeeeee.',
      '.esgge..esgge.',
      '.egsge..egsge.',
      '..eee....eee..',
      '..............',
      '.........m....',
      '....mmmmm.....',
      '..............',
    ],
    focus: [
      '..............',
      '..............',
      '..eee....eee..',
      '.ee.....ee....',
      '.ee.....ee....',
      '..............',
      '..............',
      '.....mmmm.....',
      '..............',
      '..............',
    ],
    effort: [
      '..............',
      '..............',
      '..ee......ee..',
      '...ee....ee...',
      '..ee......ee..',
      '..............',
      '.pp.mmmmmm.pp.',
      '..............',
      '..............',
      '..............',
    ],
  });

  /* ---------------- 确定性数学、缓动与色彩工具 ---------------- */
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, p) => a + (b - a) * p;
  const prog = (t, a, d) => (d > 0 ? clamp((t - a) / d) : (t >= a ? 1 : 0));
  const P = prog;
  const deg = (d) => (d * Math.PI) / 180;
  const outC = (p) => 1 - Math.pow(1 - p, 3);
  const inOutC = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
  const outBack = (p, c1 = 1.70158) => {
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
  };
  const inQ = (p) => p * p;
  const sine = (p) => 0.5 - 0.5 * Math.cos(Math.PI * p);
  const bump = (p) => Math.sin(Math.PI * clamp(p));
  const qb = (a, c, b, u) => (1 - u) * (1 - u) * a + 2 * (1 - u) * u * c + u * u * b;
  const mod = (v, m) => ((v % m) + m) % m;
  const hsh = (n) => {
    const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return v - Math.floor(v);
  };

  function mulberry32(seed) {
    let a = seed | 0;
    return function next() {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hex(h) {
    const clean = String(h || '#000000').replace('#', '');
    const n = parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.slice(0, 6), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function mix(a, b, p) {
    const A = hex(a);
    const B = hex(b);
    return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * p)).join(',')})`;
  }
  function rgba(h, a) {
    const [r, g, b] = hex(h);
    return `rgba(${r},${g},${b},${a})`;
  }

  /** 轻微静止摇摆（自包含，不依赖外部动效文件）。 */
  function sway(t, phase = 0, o = {}) {
    const dy = (o.dy ?? 3) * Math.sin(t * (o.fy ?? 1.7) + phase);
    const dx = (o.dx ?? 0) * Math.cos(t * (o.fx ?? 1.3) + phase);
    const r = deg(o.deg ?? 1.1) * Math.sin(t * (o.fr ?? 1.45) + phase + 0.6);
    return {dx, dy, r};
  }

  /** 盖章/砸屏确定性轻震（30fps 采样衰减）。impacts: [[t0, amp, dur?], ...] */
  function shakeAt(t, impacts = []) {
    let dx = 0;
    let dy = 0;
    const f = Math.floor(Math.max(0, t) * 30);
    for (let i = 0; i < impacts.length; i++) {
      const it = impacts[i];
      const t0 = Array.isArray(it) ? it[0] : it.at;
      const amp = Array.isArray(it) ? (it[1] ?? 7) : (it.amp ?? 7);
      const d = Array.isArray(it) ? (it[2] ?? 0.2) : (it.d ?? 0.2);
      if (t < t0 || t > t0 + d) continue;
      const k = Math.pow(1 - (t - t0) / d, 2);
      dx += (hsh(f * 3.1 + i * 17.3) - 0.5) * 2 * amp * k;
      dy += (hsh(f * 5.7 + i * 29.1 + 0.7) - 0.5) * 2 * amp * k;
    }
    return {dx, dy};
  }

  /* ---------------- 笔尖状态与工具判别 ---------------- */
  const PEN_RANK = Object.freeze({write: 3, hover: 2, approach: 1, leave: 1});

  function createPenState(width = W_DEFAULT, subTop = SUB_TOP) {
    return {active: null, off: false, width, subTop};
  }

  function penKindForColor(col) {
    const c = String(col || '').toUpperCase();
    if (c === PALETTE.orange.toUpperCase() || c === PALETTE.orangeD.toUpperCase()) return 'marker';
    return 'pen';
  }

  function penAccentForColor(col) {
    const c = String(col || '').toUpperCase();
    if (c === PALETTE.blue.toUpperCase() || c === PALETTE.blueD.toUpperCase()) return PALETTE.blue;
    return PALETTE.ink;
  }

  function penCand(ctx, penState, x, y, t0, kind = 'pen', mode = 'write', k = 1, inkCol = PALETTE.ink) {
    if (!penState || !ctx || typeof ctx.getTransform !== 'function') return;
    const m = ctx.getTransform();
    const sx = m.a * x + m.c * y + m.e;
    const sy = m.b * x + m.d * y + m.f;
    const a = ctx.globalAlpha;
    const maxW = penState.width || W_DEFAULT;
    const maxY = penState.subTop || SUB_TOP;
    if (a < 0.35 || sx < -20 || sx > maxW + 20 || sy < 20 || sy > maxY - 8) return;
    const r = PEN_RANK[mode] || 0;
    const cur = penState.active;
    if (cur && (cur.r > r || (cur.r === r && cur.t0 > t0))) return;
    penState.active = {x: sx, y: sy, t0, kind, mode, k, a, r, inkCol};
  }

  /**
   * 笔尖跟随绘制：
   *  - 墨蓝/纸蓝线：钢笔尖（深墨蓝或纸蓝笔尖 + 白握笔段 + Jacky 品牌纸蓝环 + 白笔杆斜排线）
   *  - 橙线：橙色马克笔（斜切橙笔头 + 白杆 + 橙标签与尾盖 + 斜排线）
   */
  function drawPenTool(ctx, t, penState) {
    if (!penState) return;
    const Q = penState.active;
    penState.active = null;
    if (!Q || penState.off) return;
    const lift = Q.mode === 'approach'
      ? 1 - outC(Q.k)
      : Q.mode === 'leave'
        ? inQ(Q.k)
        : Q.mode === 'hover'
          ? 0.16
          : 0;
    const al = Q.a * (Q.mode === 'approach' ? clamp(Q.k * 1.6) : Q.mode === 'leave' ? 1 - Q.k : 1);
    if (al <= 0.02) return;

    const mk = Q.kind === 'marker';
    const ang = -0.98 + 0.05 * Math.sin(t * 7.7) + 0.1 * lift;
    const hw = mk ? 17 : 14;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = al;
    ctx.translate(Q.x + 52 * lift, Q.y - 68 * lift);
    ctx.scale(0.88, 0.88);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // 右下柔和影子（光从左上来，抬笔越高影子越远）
    ctx.save();
    ctx.translate(12 + 24 * lift, 16 + 28 * lift);
    ctx.rotate(ang);
    ctx.fillStyle = 'rgba(17,27,51,0.10)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(30, -hw + 3);
    ctx.lineTo(206, -hw);
    ctx.arc(206, 0, hw, -Math.PI / 2, Math.PI / 2);
    ctx.lineTo(30, hw - 3);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.rotate(ang);
    ctx.strokeStyle = PALETTE.ink;

    if (mk) {
      // 橙色马克笔
      ctx.fillStyle = PALETTE.orange;
      ctx.beginPath();
      ctx.moveTo(0, -3); ctx.lineTo(18, -10); ctx.lineTo(18, 10); ctx.lineTo(3, 6);
      ctx.closePath(); ctx.fill(); ctx.lineWidth = 2.4; ctx.stroke();

      ctx.fillStyle = PALETTE.white;
      ctx.beginPath();
      ctx.moveTo(18, -11); ctx.lineTo(40, -15); ctx.lineTo(40, 15); ctx.lineTo(18, 11);
      ctx.closePath(); ctx.fill(); ctx.lineWidth = 2.6; ctx.stroke();

      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(40, -17, 160, 34, 6);
      else ctx.rect(40, -17, 160, 34);
      ctx.fill(); ctx.lineWidth = 3; ctx.stroke();

      ctx.fillStyle = PALETTE.orange;
      ctx.beginPath(); ctx.rect(80, -17, 60, 34); ctx.fill(); ctx.lineWidth = 2.4; ctx.stroke();

      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(90, -6); ctx.lineTo(130, -6); ctx.moveTo(90, 4); ctx.lineTo(116, 4); ctx.stroke();

      ctx.strokeStyle = PALETTE.ink;
      ctx.fillStyle = PALETTE.orange;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(198, -16, 16, 32, 5);
      else ctx.rect(198, -16, 16, 32);
      ctx.fill(); ctx.lineWidth = 2.6; ctx.stroke();

      ctx.lineWidth = 1.5;
      ctx.globalAlpha = al * 0.8;
      ctx.beginPath();
      for (let x = 48; x < 194; x += 9) {
        if (x < 74 || x > 144) { ctx.moveTo(x, 8); ctx.lineTo(x + 6, 15); }
      }
      ctx.stroke();
    } else {
      // 钢笔：墨蓝/纸蓝笔尖 + 白缝气孔 + 白握笔段 + Jacky 品牌纸蓝环 + 白笔杆斜排线
      ctx.fillStyle = Q.inkCol === PALETTE.blue ? PALETTE.blue : PALETTE.ink;
      ctx.beginPath();
      ctx.moveTo(0, 0); ctx.quadraticCurveTo(15, -9, 36, -9.5); ctx.lineTo(36, 9.5); ctx.quadraticCurveTo(15, 9, 0, 0);
      ctx.closePath(); ctx.fill();

      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(25, 0); ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath(); ctx.arc(27, 0, 2.4, 0, TAU); ctx.fill();

      ctx.strokeStyle = PALETTE.ink;
      ctx.fillStyle = PALETTE.white;
      ctx.beginPath();
      ctx.moveTo(36, -10); ctx.lineTo(76, -12); ctx.lineTo(76, 12); ctx.lineTo(36, 10);
      ctx.closePath(); ctx.fill(); ctx.lineWidth = 2.6; ctx.stroke();

      // Jacky 品牌纸蓝笔环
      ctx.fillStyle = PALETTE.blue;
      ctx.beginPath(); ctx.rect(76, -13, 12, 26); ctx.fill(); ctx.lineWidth = 2.4; ctx.stroke();

      ctx.fillStyle = PALETTE.white;
      ctx.beginPath();
      ctx.moveTo(88, -14); ctx.lineTo(204, -14); ctx.arc(204, 0, 14, -Math.PI / 2, Math.PI / 2); ctx.lineTo(88, 14);
      ctx.closePath(); ctx.fill(); ctx.lineWidth = 3; ctx.stroke();

      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(120, -6); ctx.lineTo(196, -6); ctx.stroke();

      ctx.lineWidth = 1.5;
      ctx.globalAlpha = al * 0.8;
      ctx.beginPath();
      for (let x = 42; x < 74; x += 8) { ctx.moveTo(x, 4); ctx.lineTo(x + 5, 10); }
      for (let x = 96; x < 204; x += 9) { ctx.moveTo(x, 6); ctx.lineTo(x + 6, 13); }
      ctx.stroke();
    }
    ctx.restore();
  }

  /* ---------------- 核心手绘线库 Sk（确定性种子，按进度逐笔描出） ---------------- */
  function wob(x0, y0, x1, y1, o = {}, rnd = mulberry32(22)) {
    const rr = (a, b) => a + (b - a) * rnd();
    const amp = o.amp ?? 1.1;
    const over = o.over ?? 0;
    const bow = o.bow ?? 0.006;
    const L = Math.hypot(x1 - x0, y1 - y0) || 1;
    const ux = (x1 - x0) / L;
    const uy = (y1 - y0) / L;
    const nx = -uy;
    const ny = ux;
    const ax = x0 - ux * over * rr(0.3, 1);
    const ay = y0 - uy * over * rr(0.3, 1);
    const bx = x1 + ux * over * rr(0.3, 1);
    const by = y1 + uy * over * rr(0.3, 1);
    const LL = Math.hypot(bx - ax, by - ay);
    const n = Math.max(2, Math.ceil(LL / 24));
    const b = rr(-1, 1) * bow * LL;
    const ph1 = rr(0, TAU);
    const ph2 = rr(0, TAU);
    const f1 = rr(0.8, 1.8);
    const f2 = rr(2.5, 4.5);
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const e = i === 0 || i === n ? 0.3 : 1;
      const off = b * Math.sin(Math.PI * u)
        + amp * e * (0.7 * Math.sin(u * f1 * TAU + ph1) + 0.3 * Math.sin(u * f2 * TAU + ph2));
      pts.push([lerp(ax, bx, u) + nx * off, lerp(ay, by, u) + ny * off]);
    }
    return pts;
  }

  function curvePts(pts, seg = 10, closed = false) {
    const out = [];
    const n = pts.length;
    const get = (i) => (closed ? pts[(i + n) % n] : pts[clamp(i, 0, n - 1)]);
    const last = closed ? n : n - 1;
    for (let i = 0; i < last; i++) {
      const p0 = get(i - 1);
      const p1 = get(i);
      const p2 = get(i + 1);
      const p3 = get(i + 2);
      for (let k = 0; k < seg; k++) {
        const u = k / seg;
        const u2 = u * u;
        const u3 = u2 * u;
        out.push([0, 1].map((j) => 0.5 * (
          2 * p1[j]
          + (-p0[j] + p2[j]) * u
          + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * u2
          + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * u3
        )));
      }
    }
    out.push((closed ? get(0) : pts[n - 1]).slice());
    return out;
  }

  function shakePts(pts, amp = 0.8, rnd = mulberry32(23)) {
    const p1 = rnd() * TAU;
    const p2 = rnd() * TAU;
    return pts.map(([x, y], i) => [x + amp * Math.sin(i * 0.37 + p1), y + amp * Math.cos(i * 0.29 + p2)]);
  }

  function rrPts(x, y, w, h, r, step = 9) {
    const out = [];
    const seg = (x0, y0, x1, y1) => {
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / step));
      for (let i = 0; i < n; i++) out.push([lerp(x0, x1, i / n), lerp(y0, y1, i / n)]);
    };
    const arc = (cx, cy, a0) => {
      const n = Math.max(2, Math.ceil((r * 1.6) / step));
      for (let i = 0; i < n; i++) {
        const a = a0 + ((Math.PI / 2) * i) / n;
        out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
      }
    };
    seg(x + r, y, x + w - r, y); arc(x + w - r, y + r, -Math.PI / 2);
    seg(x + w, y + r, x + w, y + h - r); arc(x + w - r, y + h - r, 0);
    seg(x + w - r, y + h, x + r, y + h); arc(x + r, y + h - r, Math.PI / 2);
    seg(x, y + h - r, x, y + r); arc(x + r, y + r, Math.PI);
    return out;
  }

  function circlePts(x, y, r, n = 18) {
    return Array.from({length: n}, (_, i) => [x + Math.cos((i / n) * TAU) * r, y + Math.sin((i / n) * TAU) * r]);
  }
  function rectPts(x, y, w, h) {
    return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  }
  function asterisk(S, x, y, s = 1, col = PALETTE.ink) {
    S.line(x - 12 * s, y - 12 * s, x + 12 * s, y + 12 * s, {w: 4.2, amp: 0.4, col});
    S.line(x + 12 * s, y - 12 * s, x - 12 * s, y + 12 * s, {w: 4.2, amp: 0.4, col});
    for (const [dx, dy] of [[0, -20], [20, 0], [0, 20], [-20, 0]]) S.dot(x + dx * s, y + dy * s, 4 * s, col);
    return S;
  }

  class Sk {
    constructor(seed = 22) {
      this.seed = seed;
      this._rnd = mulberry32(seed);
      this.items = [];
      this.total = 0;
      this.pen = false;
      this._t0 = 0;
    }

    _rr(a, b) {
      return a + (b - a) * this._rnd();
    }

    penOn() {
      this.pen = true;
      return this;
    }

    add(pts, o = {}) {
      let len = 0;
      const cum = [0];
      for (let i = 1; i < pts.length; i++) {
        len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        cum.push(len);
      }
      this.items.push({
        kind: 'line',
        pts,
        cum,
        len,
        w: o.w ?? 3.4,
        col: o.col ?? PALETTE.ink,
        a: o.a ?? 1,
        at: this.total,
      });
      this.total += len;
      return this;
    }

    fill(pts, col, o = {}) {
      this.items.push({kind: 'fill', pts, col, a: o.a ?? 1, at: this.total, fade: o.fade ?? 140});
      return this;
    }

    dot(x, y, r, col = PALETTE.ink) {
      const pts = [];
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * TAU;
        pts.push([x + Math.cos(a) * r * this._rr(0.9, 1.1), y + Math.sin(a) * r * this._rr(0.9, 1.1)]);
      }
      return this.fill(pts, col, {fade: 30});
    }

    line(x0, y0, x1, y1, o = {}) {
      return this.add(wob(x0, y0, x1, y1, o, this._rnd), o);
    }

    poly(pts, o = {}) {
      for (let i = 1; i < pts.length; i++) this.line(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], o);
      return this;
    }

    curve(pts, o = {}) {
      return this.add(shakePts(curvePts(pts, o.seg ?? 10, o.closed), o.amp ?? 0.7, this._rnd), o);
    }

    rect(x, y, w, h, o = {}) {
      const oo = {over: 8, ...o};
      this.line(x, y, x + w, y, oo);
      this.line(x + w, y, x + w, y + h, oo);
      this.line(x + w, y + h, x, y + h, oo);
      this.line(x, y + h, x, y, oo);
      if (o.double) {
        const d = o.double;
        const o2 = {...oo, w: (o.w ?? 3.4) * 0.7, over: 5};
        this.line(x + d, y - d * 0.4, x + w - d * 0.6, y + d * 0.3, o2);
        this.line(x + w + d * 0.5, y + d, x + w - d * 0.3, y + h - d, o2);
      }
      return this;
    }

    rrect(x, y, w, h, r, o = {}) {
      const pts = rrPts(x, y, w, h, r);
      const k = Math.max(2, Math.floor(pts.length * (o.overlap ?? 0.05)));
      const tail = pts.slice(0, k).map(([px, py]) => [px + this._rr(-1.5, 1.5), py + this._rr(-1, 2)]);
      return this.add(shakePts(pts.concat(tail), o.amp ?? 1.0, this._rnd), o);
    }

    ellipse(cx, cy, rx, ry, o = {}) {
      const turns = o.turns ?? 1.08;
      const a0 = o.a0 ?? this._rr(0, TAU);
      const n = Math.ceil(Math.max(rx, ry) * turns * 0.35) + 24;
      const ph = this._rr(0, TAU);
      const j = o.j ?? 0.025;
      const sp = o.spiral ?? 0.05;
      const pts = [];
      for (let i = 0; i <= n; i++) {
        const u = i / n;
        const a = a0 + u * turns * TAU;
        const k = 1 + j * Math.sin(u * 3 * TAU + ph) + sp * (u - 0.5);
        pts.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]);
      }
      return this.add(pts, o);
    }

    dash(x0, y0, x1, y1, o = {}) {
      const L = Math.hypot(x1 - x0, y1 - y0);
      const d = o.d ?? 24;
      const gp = o.gp ?? 9;
      let s = this._rr(0, 5);
      while (s < L - 4) {
        const e = Math.min(L, s + d * this._rr(0.7, 1.3));
        this.line(lerp(x0, x1, s / L), lerp(y0, y1, s / L), lerp(x0, x1, e / L), lerp(y0, y1, e / L), {
          ...o,
          over: 0,
          amp: 0.5,
        });
        s = e + gp * this._rr(0.6, 1.4);
      }
      return this;
    }

    squig(x0, y, x1, o = {}) {
      const pts = [];
      const n = Math.max(4, Math.ceil((x1 - x0) / 5));
      const amp = o.amp ?? 4.5;
      const per = o.per ?? 20;
      const ph = this._rr(0, TAU);
      for (let i = 0; i <= n; i++) {
        const x = lerp(x0, x1, i / n);
        pts.push([x, y + amp * Math.sin(((x - x0) / per) * TAU + ph) + this._rr(-0.6, 0.6)]);
      }
      return this.add(pts, o);
    }

    filler(x0, y, x1, o = {}) {
      let x = x0;
      const oo = {w: 2.6, col: PALETTE.gray, ...o};
      while (x < x1 - 20) {
        const k = this._rnd();
        const L = Math.min(x1 - x, this._rr(40, 130));
        if (k < 0.4) this.squig(x, y, x + L, {...oo, amp: 3.5, per: 15});
        else if (k < 0.85) this.line(x, y + this._rr(-2, 2), x + L, y + this._rr(-2, 2), {...oo, amp: 0.8});
        else {
          this.dot(x + 6, y + 2, 2.6, oo.col);
          this.dot(x + 22, y + 2, 2.6, oo.col);
        }
        x += L + this._rr(14, 30);
      }
      return this;
    }

    hatch(poly, angle, gap, o = {}) {
      const ca = Math.cos(angle);
      const sa = Math.sin(angle);
      const pv = poly.map(([x, y]) => [x * ca + y * sa, -x * sa + y * ca]);
      const vs = pv.map((p) => p[1]);
      const v0 = Math.min(...vs);
      const v1 = Math.max(...vs);
      for (let v = v0 + gap * this._rr(0.3, 0.8); v < v1; v += gap * this._rr(0.8, 1.2)) {
        const xs = [];
        for (let i = 0; i < pv.length; i++) {
          const [ua, va] = pv[i];
          const [ub, vb] = pv[(i + 1) % pv.length];
          if ((va <= v && vb > v) || (vb <= v && va > v)) {
            xs.push(ua + ((v - va) / (vb - va)) * (ub - ua));
          }
        }
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          let ua = xs[k];
          let ub = xs[k + 1];
          const L = ub - ua;
          if (L < 5) continue;
          ua += L * this._rr(0, o.shrink ?? 0.15);
          ub -= L * this._rr(0, o.shrink ?? 0.15);
          this.add(
            wob(ua * ca - v * sa, ua * sa + v * ca, ub * ca - v * sa, ub * sa + v * ca, {amp: 0.4, bow: 0.01}, this._rnd),
            {w: o.w ?? 1.8, col: o.col ?? PALETTE.ink, a: o.a ?? 0.8},
          );
        }
      }
      return this;
    }

    ground(x0, x1, y, o = {}) {
      let x = x0 + this._rr(0, 18);
      while (x < x1) {
        const L = this._rr(28, 104);
        this.line(x, y + this._rr(-3, 3), Math.min(x1, x + L), y + this._rr(-3, 3), {
          w: 2.2,
          col: PALETTE.ink,
          a: 0.72,
          amp: 0.6,
          ...o,
        });
        x += L + this._rr(10, 36);
      }
      return this;
    }

    lead(pts, o = {}) {
      const oo = {w: 2.4, ...o};
      this.poly(pts, oo);
      const e = pts[pts.length - 1];
      return this.dot(e[0], e[1], o.r ?? 7, oo.col ?? PALETTE.ink);
    }

    draw(ctx, p = 1, t0, penState = null) {
      if (p <= 0) return;
      const L = p >= 1 ? Infinity : p * this.total;
      for (const it of this.items) {
        if (it.kind !== 'fill' || it.at > L) continue;
        ctx.save();
        ctx.globalAlpha *= it.a * clamp((L - it.at) / it.fade);
        ctx.fillStyle = it.col;
        ctx.beginPath();
        it.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const it of this.items) {
        if (it.kind !== 'line' || it.at >= L) continue;
        const rem = L - it.at;
        const pts = it.pts;
        ctx.save();
        ctx.globalAlpha *= it.a;
        ctx.strokeStyle = it.col;
        ctx.lineWidth = it.w;
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) {
          if (it.cum[i] <= rem) {
            ctx.lineTo(pts[i][0], pts[i][1]);
            continue;
          }
          const segLen = it.cum[i] - it.cum[i - 1] || 1;
          const k = (rem - it.cum[i - 1]) / segLen;
          const px = lerp(pts[i - 1][0], pts[i][0], k);
          const py = lerp(pts[i - 1][1], pts[i][1], k);
          ctx.lineTo(px, py);
          if (this.pen && penState) {
            penCand(ctx, penState, px, py, t0 ?? this._t0 ?? 0, penKindForColor(it.col), 'write', 1, penAccentForColor(it.col));
          }
          break;
        }
        ctx.stroke();
        ctx.restore();
      }
    }

    at(ctx, t, t0, d, penState = null) {
      this._t0 = t0;
      if (this.pen && penState && this.items.length) {
        const ln = this.items.filter((it) => it.kind === 'line');
        if (ln.length && t < t0 && t > t0 - 0.14) {
          const a = ln[0];
          penCand(ctx, penState, a.pts[0][0], a.pts[0][1], t0, penKindForColor(a.col), 'approach', P(t, t0 - 0.14, 0.14), penAccentForColor(a.col));
        } else if (ln.length && t >= t0 + d && t < t0 + d + 0.16) {
          const b = ln[ln.length - 1];
          const e = b.pts[b.pts.length - 1];
          penCand(ctx, penState, e[0], e[1], t0, penKindForColor(b.col), 'leave', P(t, t0 + d, 0.16), penAccentForColor(b.col));
        }
      }
      this.draw(ctx, P(t, t0, d), t0, penState);
    }
  }

  /* ---------------- 4 种笔记专属转场规划器与自由镜头（纯函数，可直接单测） ---------------- */
  /**
   * 为镜头切点规划 4 种笔记专属转场：
   *  - 'scroll' 沿竖长笔记纸平滑往下读
   *  - 'curl'   右下角卷角翻页
   *  - 'zoom'   推近小图再拉开
   *  - 'erase'  白橡皮 + Jacky 品牌纸蓝纸套左右擦掉整屏并带橡皮屑
   * 规则：前后任一镜头短于 minBigShotSeconds(1.6s) 时自动避开大转场 curl/erase；
   *      硬性保证同种转场不连用 3 次（maxConsecutive <= 2）。
   */
  function planTransitions(shots, opts = {}) {
    const rotation = Array.isArray(opts.rotation) && opts.rotation.length >= 2
      ? opts.rotation.slice()
      : TRANSITION_KINDS.slice();
    const maxConsecutive = Math.max(1, Math.min(2, opts.maxConsecutive ?? 2));
    const minBig = opts.minBigShotSeconds ?? 1.6;
    const overrides = opts.overrides || {};

    const list = (shots || []).slice();
    if (list.length < 2) return [];

    const cuts = [];
    for (let k = 0; k < list.length - 1; k++) {
      const a = list[k];
      const b = list[k + 1];
      const durA = (a.end ?? b.start ?? 0) - (a.start ?? 0);
      const durB = (b.end ?? (b.start + 3)) - (b.start ?? 0);
      const big = durA >= minBig && durB >= minBig;
      const forced = overrides[k] || b.transition || null;
      let kind = forced && rotation.includes(forced) ? forced : rotation[k % rotation.length];

      if (!forced && !big && (kind === 'curl' || kind === 'erase')) {
        const p1 = k > 0 ? cuts[k - 1].kind : null;
        const p2 = k > 1 ? cuts[k - 2].kind : null;
        kind = p1 === 'zoom' && p2 === 'zoom' ? 'scroll' : 'zoom';
      }

      // 严格保证同种转场不连用 3 次
      if (k >= maxConsecutive) {
        let sameRun = true;
        for (let m = 1; m <= maxConsecutive; m++) {
          if (cuts[k - m].kind !== kind) {
            sameRun = false;
            break;
          }
        }
        if (sameRun) {
          const candidates = big ? rotation : ['zoom', 'scroll'];
          const alt = candidates.find((c) => c !== kind) || (kind === 'scroll' ? 'zoom' : 'scroll');
          kind = alt;
        }
      }

      const [pre, d] = FX_SPEC[kind] || FX_SPEC.scroll;
      const c = b.start;
      const t0 = c - pre;
      const tj = (kind === 'curl' || kind === 'erase') ? t0 + d : c;
      cuts.push({k, i: k + 1, c, t0, d, tj, big, kind});
    }
    return cuts;
  }

  function fxStart(i, shots, cuts = [], fxDefault = true) {
    const s = shots && shots[i];
    if (!fxDefault || !s) return s ? s.start : 0;
    const cu = (cuts || []).find((x) => x.i === i);
    return cu && cu.tj > s.start ? cu.tj + 0.05 : s.start;
  }

  function shotPush(shot, t) {
    if (!shot) return 1;
    const u = t - shot.start;
    const D = shot.end - shot.start;
    if (u <= 0) return 1;
    if (D <= 6.5) return 1 + 0.012 * Math.min(u, 5);
    const a = Math.min(5, D * 0.5);
    return u < a ? 1 + 0.06 * sine(u / a) : 1.06 - 0.04 * sine(clamp((u - a) / (D - a)));
  }

  function camAt(t, cam0 = {x: 960, y: 470, z: 0.95}, camList = [], smooth = false) {
    let c = {...cam0};
    for (const [t0, t1, x, y, z, e] of camList || []) {
      if (t < t0) break;
      const p = P(t, t0, t1 - t0);
      const q = e === 'cut'
        ? (smooth ? inOutC(p) : (t >= t1 ? 1 : 0))
        : e === 'sine'
          ? sine(p)
          : inOutC(p);
      c = {x: lerp(c.x, x, q), y: lerp(c.y, y, q), z: lerp(c.z, z, q)};
    }
    return c;
  }

  function fxCam(t, shots = [], cam0 = {x: 960, y: 470, z: 0.95}, camList = [], cuts = [], fxDefault = true) {
    if (!fxDefault) return camAt(t, cam0, camList);
    let i = shots.findIndex((s) => t < s.end);
    if (i < 0) i = Math.max(0, shots.length - 1);
    let tc = t;
    let z = shotPush(shots[i], t);
    for (const cu of cuts || []) {
      if (cu.kind === 'curl' || cu.kind === 'erase') {
        if (t >= cu.t0 && t < cu.tj) {
          tc = cu.t0;
          z = shotPush(shots[cu.i - 1], cu.t0);
        }
        continue;
      }
      if (t < cu.c - 0.3 || t >= cu.c + 0.6) continue;
      z = lerp(shotPush(shots[cu.i - 1], t), shotPush(shots[cu.i], t), inOutC(P(t, cu.c - 0.3, 0.9)));
      if (cu.kind === 'zoom') {
        z *= t < cu.c
          ? 1 + 0.14 * inQ(P(t, cu.c - 0.3, 0.3))
          : 1 + 0.14 * (1 - outC(P(t, cu.c, 0.55)));
      }
    }
    const c = camAt(tc, cam0, camList);
    return {x: c.x, y: c.y, z: c.z * z};
  }

  function applyNotebookCam(ctx, cam, dx = 0, dy = 0, focus = FOCUS) {
    const fx = focus ? focus.x : FOCUS.x;
    const fy = focus ? focus.y : FOCUS.y;
    ctx.setTransform(cam.z, 0, 0, cam.z, fx - cam.x * cam.z + dx, fy - cam.y * cam.z + dy);
  }

  function view(cam, W = W_DEFAULT, H = H_DEFAULT, focus = null) {
    const fx = focus ? focus.x : W * 0.5;
    const fy = focus ? focus.y : (H === H_DEFAULT ? FOCUS.y : Math.round(H * (FOCUS.y / H_DEFAULT)));
    return {
      x0: cam.x - fx / cam.z,
      x1: cam.x + (W - fx) / cam.z,
      y0: cam.y - fy / cam.z,
      y1: cam.y + (H - fy) / cam.z,
    };
  }

  function seen(v, y0, y1) {
    return y1 > v.y0 - 40 && y0 < v.y1 + 40;
  }

  /* ---------------- 字幕分词与关键词标法（纯函数，可直接单测） ---------------- */
  /**
   * 长词优先、整词匹配：
   *  - A 词：Jacky 品牌纸蓝 #0138C4 实心色块 + 白字
   *  - B 词：暖马克笔橙 #F26419 实心色块 + 白字
   *  - 强调词：深墨蓝字 + 橙色波浪下划线 #F26419
   */
  function buildSubKeys(highlights = {}, emphasis = []) {
    const keys = [];
    if (Array.isArray(highlights)) {
      for (const h of highlights) {
        if (h && h.text) keys.push([String(h.text), h.role === 'B' ? 'B' : 'A']);
      }
    } else if (highlights && typeof highlights === 'object') {
      for (const w of [].concat(highlights.A || [])) if (w) keys.push([String(w), 'A']);
      for (const w of [].concat(highlights.B || [])) if (w) keys.push([String(w), 'B']);
    }
    const emList = []
      .concat(emphasis || [])
      .concat(!Array.isArray(highlights) && highlights && highlights.emphasis ? highlights.emphasis : []);
    for (const w of emList) if (w) keys.push([String(w), 'ul']);
    return keys.sort((a, b) => b[0].length - a[0].length);
  }

  function tokenizeSubtitle(str, highlights = {}, emphasis = []) {
    const src = String(str || '');
    const keys = buildSubKeys(highlights, emphasis);
    const segs = [];
    let j = 0;
    let plain = '';
    const flush = () => {
      if (plain) {
        segs.push({s: plain, kind: 'plain'});
        plain = '';
      }
    };
    while (j < src.length) {
      const m = keys.find(([w0]) => src.startsWith(w0, j));
      if (!m) {
        plain += src[j];
        j++;
        continue;
      }
      flush();
      const [w0, k] = m;
      if (k === 'A') segs.push({s: w0, kind: 'A', box: COL_A, fg: '#FFFFFF'});
      else if (k === 'B') segs.push({s: w0, kind: 'B', box: COL_B, fg: '#FFFFFF'});
      else segs.push({s: w0, kind: 'ul', ul: true, fg: PALETTE.ink});
      j += w0.length;
    }
    flush();
    return segs;
  }

  function subIn(cues, cue, t, d = 0.08) {
    const k = cues.indexOf(cue);
    const prev = k > 0 ? cues[k - 1] : null;
    return prev && prev.hide >= cue.show - 1e-3 ? 1 : P(t, cue.show, d);
  }

  function resolveYazaiFace(face, t) {
    if (face && face !== 'idle') return face;
    const cyc = ((t % 3.4) + 3.4) % 3.4;
    return cyc > 3.18 && cyc < 3.32 ? 'blink' : 'idle';
  }

  /* ---------------- 浏览器 Canvas 基础工具与字体预加载 ---------------- */
  function makeCanvas(w, h) {
    if (typeof document === 'undefined') {
      throw new Error('paper-blue-sketch canvas helper requires a DOM/Canvas environment');
    }
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w));
    c.height = Math.max(1, Math.ceil(h));
    return c;
  }

  const widthCache = new Map();
  function clearWidthCache() {
    widthCache.clear();
  }

  async function preloadFonts(sampleText = '') {
    if (typeof document === 'undefined' || !document.fonts) return;
    const sample = String(sampleText || '纸蓝手绘笔记研究结论芽仔观察重点拆解流程0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz');
    try {
      await Promise.all([
        document.fonts.load(hand(64, 700), sample),
        document.fonts.load(hand(44, 400), sample),
        document.fonts.load(round(104), sample),
        document.fonts.load(en(64), sample),
      ]);
      await document.fonts.ready;
    } catch (_) {
      // 离线/系统回退时静默继续
    }
    widthCache.clear();
  }

  function tw(ctx, s, f) {
    const k = `${f}|${s}`;
    let v = widthCache.get(k);
    if (v === undefined) {
      ctx.save();
      ctx.font = f;
      v = ctx.measureText(s).width;
      ctx.restore();
      widthCache.set(k, v);
    }
    return v;
  }

  function text(ctx, s, x, y, f, col, align = 'left', base = 'middle') {
    ctx.font = f;
    ctx.fillStyle = col;
    ctx.textAlign = align;
    ctx.textBaseline = base;
    ctx.fillText(s, x, y);
  }

  function resetCtx(ctx, penState = null) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 1;
    ctx.miterLimit = 10;
    ctx.setLineDash([]);
    ctx.font = hand(40);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = PALETTE.ink;
    ctx.strokeStyle = PALETTE.ink;
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'rgba(0,0,0,0)';
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.imageSmoothingEnabled = true;
    if (penState) {
      penState.active = null;
      penState.off = false;
    }
  }

  /* ---------------- 文字、@标签、橡皮章与色块高亮组件 ---------------- */
  const seq = (t0, n, step) => Array.from(
    {length: typeof n === 'string' ? [...n].length : n},
    (_, i) => t0 + i * step,
  );

  function cueTimes(tl, cue, k, n) {
    return ((tl && tl.chars) || []).filter((c) => c.cue === cue).slice(k, k + n).map((c) => c.start);
  }
  function hasMark(tl, k) {
    if (!tl) return false;
    return typeof tl.has === 'function' ? tl.has(k) : Boolean(tl.marks && tl.marks[k] !== undefined);
  }
  function MS(tl, k, dflt) {
    if (!hasMark(tl, k)) return dflt;
    if (typeof tl.mark === 'function') return tl.mark(k);
    const v = tl.marks[k];
    return typeof v === 'number' ? v : (v && typeof v.start === 'number' ? v.start : dflt);
  }
  function markTimes(tl, name) {
    const m = tl && tl.marks && tl.marks[name];
    if (!m) return [];
    const s = typeof m === 'number' ? m : m.start;
    const e = typeof m === 'number' ? m + 0.5 : m.end;
    return ((tl && tl.chars) || []).filter((c) => c.start >= s - 1e-6 && c.start < e - 1e-6).map((c) => c.start);
  }
  function charTimes(tl, cue, idx) {
    const cs = ((tl && tl.chars) || []).filter((c) => c.cue === cue);
    return idx.map((i) => (cs[i] ? cs[i].start : (tl ? tl.duration : 0)));
  }

  function writeText(ctx, str, x, y, f, col, t, times, dur = 0.12, align = 'left', pen = true, penState = null) {
    const chars = [...String(str || '')];
    const ws = chars.map((ch) => tw(ctx, ch, f));
    const tot = ws.reduce((a, b) => a + b, 0);
    let xx = align === 'center' ? x - tot / 2 : align === 'right' ? x - tot : x;
    ctx.font = f;
    ctx.fillStyle = col;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const n = chars.length;
    if (!n) return 0;
    const t0 = times[0];
    const hs = (ws[0] || 40) * 0.16;
    const usePen = pen && penState && String(col).toLowerCase() !== '#ffffff';
    const pKind = penKindForColor(col);
    const pInk = penAccentForColor(col);

    if (usePen && t < t0 && t > t0 - 0.14) {
      penCand(ctx, penState, xx, y, t0, pKind, 'approach', P(t, t0 - 0.14, 0.14), pInk);
    }
    for (let i = 0; i < n; i++) {
      const ti = times[i] ?? (t0 + i * 0.08);
      const p = P(t, ti, dur);
      if (p <= 0) {
        if (usePen && i > 0) penCand(ctx, penState, xx, y + hs, t0, pKind, 'hover', 1, pInk);
        break;
      }
      if (p >= 1) {
        ctx.fillText(chars[i], xx, y);
      } else {
        ctx.save();
        ctx.beginPath();
        ctx.rect(xx - 6, y - ws[i] * 1.3, (ws[i] + 12) * p, ws[i] * 2.6);
        ctx.clip();
        ctx.fillText(chars[i], xx, y);
        ctx.restore();
        if (usePen) {
          penCand(ctx, penState, xx - 6 + (ws[i] + 12) * p, y + hs * Math.sin(p * TAU * 1.5 + 1), t0, pKind, 'write', 1, pInk);
        }
      }
      xx += ws[i];
    }
    const lastT = times[n - 1] ?? (t0 + (n - 1) * 0.08);
    if (usePen && t >= lastT + dur && t < lastT + dur + 0.16) {
      penCand(ctx, penState, xx, y + hs, t0, pKind, 'leave', P(t, lastT + dur, 0.16), pInk);
    }
    return tot;
  }

  function tagW(ctx, str, size) {
    return tw(ctx, str, hand(size, 700)) + size * 0.62;
  }

  /** @标签：默认 Jacky 品牌纸蓝 #0138C4 实心底 + 白色手写字。 */
  function tag(ctx, str, x, y, size, p, col = PALETTE.blue) {
    if (p <= 0) return 0;
    const f = hand(size, 700);
    const w = tagW(ctx, str, size);
    const h = size * 1.34;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x - 8, y - h, (w + 16) * clamp(p * 1.1), h * 2);
    ctx.clip();
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(x, y - h / 2 + 1.5);
    ctx.lineTo(x + w, y - h / 2 - 1);
    ctx.lineTo(x + w + 1.5, y + h / 2);
    ctx.lineTo(x - 1, y + h / 2 + 1.5);
    ctx.closePath();
    ctx.fill();
    text(ctx, str, x + size * 0.31, y + size * 0.04, f, '#FFFFFF');
    ctx.restore();
    return w;
  }

  function enText(ctx, str, x, y, size, a = 1, align = 'left', col = PALETTE.ink) {
    if (a <= 0) return;
    const f = en(size);
    const off = Math.max(2.5, size * 0.06);
    ctx.save();
    ctx.globalAlpha *= a;
    ctx.font = f;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = rgba(col, 0.28);
    ctx.fillText(str, x + off, y + off * 0.85);
    ctx.fillStyle = col;
    ctx.fillText(str, x, y);
    ctx.restore();
  }

  /** 清晰颗粒粗圆字（中文默认 dens=190，保证清晰不糊；2× 分辨率离屏缓存，严格零 strokeText）。 */
  function grainText(str, size, col = PALETTE.ink, seed = 7, dens = 190) {
    const S = 2;
    const f = round(size * S);
    const pad = Math.round(size * 0.3 * S);
    const m = makeCanvas(8, 8).getContext('2d');
    m.font = f;
    const c = makeCanvas(Math.ceil(m.measureText(str).width + pad * 2), Math.ceil(size * 1.6 * S));
    const x = c.getContext('2d');
    x.font = f;
    x.textBaseline = 'middle';
    x.fillStyle = col;
    const boldOff = Math.max(1, size * 0.014 * S);
    x.fillText(str, pad + boldOff, c.height / 2);
    x.fillText(str, pad, c.height / 2);

    const r = mulberry32(seed);
    x.globalCompositeOperation = 'destination-out';
    const dSafe = Math.max(55, dens);
    for (let i = 0, n = (c.width * c.height) / dSafe; i < n; i++) {
      x.globalAlpha = 0.25 + r() * 0.6;
      x.beginPath();
      x.arc(r() * c.width, r() * c.height, (0.45 + r() * r() * 1.9) * S * 0.6, 0, TAU);
      x.fill();
    }
    for (let i = 0; i < (c.width / 26) * (55 / dSafe); i++) {
      x.globalAlpha = 0.06 + r() * 0.12;
      x.beginPath();
      x.ellipse(r() * c.width, r() * c.height, (6 + r() * 20) * S, (2.5 + r() * 7) * S, r() * TAU, 0, TAU);
      x.fill();
    }
    return {c, w: c.width / S, h: c.height / S, dens: dSafe};
  }

  function drawGrain(ctx, gt, cx, cy, s = 1, a = 1, rot = 0) {
    if (a <= 0 || s <= 0) return;
    ctx.save();
    ctx.globalAlpha *= a;
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.scale(s, s);
    ctx.drawImage(gt.c, -gt.w / 2, -gt.h / 2, gt.w, gt.h);
    ctx.restore();
  }

  function makeStamp(str, size, col = PALETTE.ink, seed = 41, dens = 185, burstCol = PALETTE.orange) {
    const gt = grainText(str, size, col, seed, dens);
    const L = -gt.w / 2;
    const T = -gt.h / 2;
    const o = {w: 5, col: burstCol};
    const burst = new Sk(seed + 1)
      .line(L + 30, T + 40, L + 6, T + 16, o)
      .line(L + 16, T + 90, L - 18, T + 86, o)
      .line(L + 76, T + 22, L + 72, T - 10, o);
    return {gt, burst};
  }

  function drawStamp(ctx, ST, cx, cy, t, t0, rot = -0.04) {
    const sp = P(t, t0 - 0.05, 0.2);
    if (sp <= 0) return;
    drawGrain(ctx, ST.gt, cx, cy, lerp(1.58, 1, outC(sp)) - 0.04 * bump(P(t, t0 + 0.15, 0.18)), clamp(sp * 4), rot);
    ctx.save();
    ctx.translate(cx, cy);
    ST.burst.at(ctx, t, t0 + 0.15, 0.2);
    ctx.restore();
  }

  function blockQuad(ctx, x, y, w, h, col, r, a = 1) {
    ctx.save();
    ctx.globalAlpha *= a;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(x + r() * 3, y + r() * 3);
    ctx.lineTo(x + w - r() * 3, y + r() * 2);
    ctx.lineTo(x + w + r() * 2, y + h - r() * 3);
    ctx.lineTo(x - r() * 2, y + h + r() * 2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function blockWord(ctx, str, x, y, size, col, t, times, seed = 23) {
    const f = hand(size, 700);
    const w = tw(ctx, str, f);
    const p = P(t, times[0] - 0.06, 0.18);
    if (p > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x - 14, y - size, (w + 28) * p, size * 2);
      ctx.clip();
      blockQuad(ctx, x - 10, y - size * 0.56, w + 20, size * 1.12, col, mulberry32(seed));
      ctx.restore();
    }
    writeText(ctx, str, x, y + 2, f, '#FFFFFF', t, times, 0.1, 'left', false);
    return w;
  }

  /** 橙色波浪下划线（可选马克笔跟随绘制）。 */
  function underline(ctx, x0, x1, y, r, p = 1, w = 6, col = PALETTE.orange, t0, penState = null) {
    if (p <= 0) return;
    const xe = lerp(x0, x1, p);
    const ph = r() * TAU;
    const per = 46 + r() * 20;
    if (t0 !== undefined && p < 1 && penState) {
      penCand(ctx, penState, xe, y + 2.4 * Math.sin(((xe - x0) / per) * TAU + ph), t0, 'marker', 'write', 1, col);
    }
    ctx.save();
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let x = x0; x <= xe; x += 6) {
      const y2 = y + 2.4 * Math.sin(((x - x0) / per) * TAU + ph) + (x - x0) * 0.004;
      if (x === x0) ctx.moveTo(x, y2);
      else ctx.lineTo(x, y2);
    }
    ctx.stroke();
    ctx.restore();
  }

  /** 淡橙 #FFE4CC（或淡纸蓝 #DCE6FF）马克笔扫过高亮带。 */
  function highlightBand(ctx, x0, y, w, h, p = 1, col = PALETTE.orangeL, seed = 41) {
    if (p <= 0) return;
    const r = mulberry32(seed);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0 - 8, y - h, (w + 16) * clamp(p), h * 2.5);
    ctx.clip();
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(x0 + 5, y + r() * 2);
    ctx.lineTo(x0 + w + 2, y - 1 + r() * 2);
    ctx.lineTo(x0 + w - 5, y + h + r() * 2);
    ctx.lineTo(x0 - 2, y + h + 1 + r() * 2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  /* ---------------- 常用手绘笔记部件（气泡 / 小卡 / 叠纸成绩单 / 排线箭头） ---------------- */
  function makeBubble(x, y, w, h, seed, tail = 'left') {
    const S = new Sk(seed);
    const r = Math.min(22, h / 3);
    S.fill(rrPts(x, y, w, h, r), PALETTE.white, {fade: 1});
    S.rrect(x, y, w, h, r, {w: 3});
    if (tail === 'left') S.poly([[x + 6, y + h * 0.55], [x - 16, y + h * 0.8], [x + 26, y + h]], {w: 2.6});
    else if (tail === 'right') S.poly([[x + w - 30, y + h], [x + w + 14, y + h + 14], [x + w - 6, y + h * 0.6]], {w: 2.6});
    else S.poly([[x + 30, y + h], [x - 14, y + h + 36], [x + 64, y + h]], {w: 3});
    return S;
  }

  function cardText(cx, cy, seed, s = 1) {
    const S = new Sk(seed);
    const w = 240 * s;
    const h = 210 * s;
    const x = cx - w / 2;
    const y = cy - h / 2;
    const d = 40 * s;
    S.fill(rectPts(x, y, w, h), PALETTE.white, {fade: 1});
    S.poly([[x, y], [x + w - d, y], [x + w, y + d], [x + w, y + h], [x, y + h], [x, y]], {w: 3.4});
    S.poly([[x + w - d, y], [x + w - d, y + d], [x + w, y + d]], {w: 2.6});
    S.line(x + 30 * s, y + 52 * s, x + 150 * s, y + 52 * s, {w: 6 * s + 1, col: PALETTE.blue});
    for (let k = 0; k < 4; k++) {
      S.line(x + 30 * s, y + (94 + k * 28) * s, x + w - (30 + (k === 3 ? 70 : 0)) * s, y + (94 + k * 28) * s, {
        w: 2.6,
        col: PALETTE.gray,
      });
    }
    return S;
  }

  function cardImg(cx, cy, seed, s = 1) {
    const S = new Sk(seed);
    const w = 250 * s;
    const h = 210 * s;
    const x = cx - w / 2;
    const y = cy - h / 2;
    S.fill(rectPts(x, y, w, h), PALETTE.white, {fade: 1});
    S.rect(x, y, w, h, {w: 3.4, over: 6 * s});
    S.rect(x + 14 * s, y + 14 * s, w - 28 * s, h - 28 * s, {w: 2.2, over: 3});
    S.fill(circlePts(x + w - 62 * s, y + 60 * s, 22 * s), PALETTE.orange, {fade: 20});
    S.ellipse(x + w - 62 * s, y + 60 * s, 22 * s, 22 * s, {w: 2.6});
    const b = y + h - 16 * s;
    S.poly([[x + 16 * s, b], [x + 82 * s, y + 84 * s], [x + 124 * s, y + 128 * s], [x + 162 * s, y + 98 * s], [x + w - 16 * s, b]], {w: 3.2});
    S.hatch([[x + 82 * s, y + 84 * s], [x + 124 * s, y + 128 * s], [x + 110 * s, b], [x + 34 * s, b]], 0.9, 9 * s, {w: 1.5, col: PALETTE.blue});
    return S;
  }

  function cardWave(cx, cy, seed, s = 1) {
    const S = new Sk(seed);
    const w = 250 * s;
    const h = 210 * s;
    const x = cx - w / 2;
    const y = cy - h / 2;
    S.fill(rrPts(x, y, w, h, 24 * s), PALETTE.white, {fade: 1});
    S.rrect(x, y, w, h, 24 * s, {w: 3.4});
    [18, 40, 70, 46, 96, 120, 84, 52, 100, 60, 30, 14].forEach((hh, i) => {
      const bx = x + (32 + i * 17) * s;
      const col = i === 5 ? PALETTE.orange : (i === 4 || i === 6 ? PALETTE.blue : PALETTE.ink);
      S.line(bx, cy - (hh * s) / 2, bx, cy + (hh * s) / 2, {w: 7 * s, col, amp: 0.3});
    });
    return S;
  }

  function makeScorecard(x, y, w, n, seed) {
    const rowH = 112;
    const head = 124;
    const h = head + n * rowH + 24;
    const papers = [2, 1, 0].map((k) => {
      const S = new Sk(seed + k);
      const px = x + k * 10;
      const py = y + k * 9;
      S.fill(rectPts(px, py, w, h), PALETTE.white, {fade: 1});
      S.rect(px, py, w, h, {w: k ? 2.2 : 3.4, over: 8});
      return S;
    });
    const rowY = Array.from({length: n}, (_, i) => y + head + rowH * (i + 0.5));
    const grid = new Sk(seed + 5);
    grid.line(x + 30, y + head, x + w - 30, y + head, {w: 3, col: PALETTE.blue});
    for (let i = 0; i < n - 1; i++) {
      grid.line(x + 40, rowY[i] + rowH / 2, x + w - 40, rowY[i] + rowH / 2, {w: 2, col: PALETTE.gray3});
    }
    for (const ry of rowY) grid.rect(x + w - 108, ry - 28, 56, 56, {w: 3, over: 5});
    const checks = rowY.map((ry, i) => new Sk(seed + 10 + i)
      .poly([[x + w - 112, ry - 4], [x + w - 82, ry + 26], [x + w - 26, ry - 44]], {w: 9.5, col: PALETTE.orange, amp: 0.5})
      .penOn());
    return {x, y, w, h, n, rowY, papers, grid, checks};
  }

  function drawScorecard(ctx, SC, t, o = {}, penState = null) {
    const t0 = o.t0 ?? 0;
    if (t < t0 - 0.45) return;
    SC.papers.forEach((S, k) => S.at(ctx, t, t0 - 0.42 + k * 0.1, 0.35));
    SC.grid.at(ctx, t, t0 - 0.05, 0.42);
    if (o.title) {
      writeText(ctx, o.title, SC.x + SC.w / 2, SC.y + 64, hand(58, 700), PALETTE.ink, t, seq(t0 + 0.08, o.title, 0.07), 0.1, 'center', true, penState);
    }
    (o.icons || []).forEach((S, k) => S.at(ctx, t, t0 + 0.18 + k * 0.12, 0.28));
    (o.rows || []).slice(0, SC.n).forEach((s, k) => {
      const f = hand(52, 700);
      const x = SC.x + (o.icons ? 156 : 64);
      const times = (o.times && o.times[k]) || seq(t0 + 0.42 + k * 0.48, s, 0.065);
      writeText(ctx, s, x, SC.rowY[k] + 2, f, PALETTE.ink, t, times, 0.09, 'left', true, penState);
      const te = times[times.length - 1] + 0.08;
      underline(ctx, x, x + tw(ctx, s, f), SC.rowY[k] + 36, mulberry32(461 + k), P(t, te, 0.22), 5.5, PALETTE.orange);
      SC.checks[k].at(ctx, t, te + 0.04, 0.2, penState);
    });
  }

  function makeArrow(x0, y0, len, thickness, seed, col = PALETTE.blue) {
    const S = new Sk(seed);
    const hw = thickness / 2;
    const headL = Math.min(len * 0.34, 62);
    const bodyL = Math.max(24, len - headL);
    const pts = [
      [x0, y0 - hw],
      [x0 + bodyL, y0 - hw],
      [x0 + bodyL, y0 - hw * 1.9],
      [x0 + len, y0],
      [x0 + bodyL, y0 + hw * 1.9],
      [x0 + bodyL, y0 + hw],
      [x0, y0 + hw],
      [x0, y0 - hw],
    ];
    S.fill(pts, PALETTE.white, {fade: 20});
    S.hatch(pts.slice(0, 7), 0.78, 10, {w: 2.0, col, a: 0.72});
    S.poly(pts, {w: 3.4, col: PALETTE.ink, over: 2});
    return S;
  }

  /* ---------------- 6 项确定性高动效纸蓝视觉原语（零 Math.random()） ---------------- */
  function _resolveProgress(opts = {}) {
    if (opts.progress !== undefined && opts.progress !== null && Number.isFinite(Number(opts.progress))) {
      return clamp(Number(opts.progress), 0, 1);
    }
    if (Number.isFinite(Number(opts.t)) && Number.isFinite(Number(opts.start))) {
      return clamp(P(Number(opts.t), Number(opts.start), opts.dur ?? 0.38), 0, 1);
    }
    return 1;
  }

  function _drawPolyProgress(ctx, pts, p) {
    if (!pts || pts.length < 2 || p <= 0) return null;
    const totalSegs = pts.length - 1;
    const target = clamp(p, 0, 1) * totalSegs;
    const full = Math.floor(target);
    const frac = target - full;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    let lx = pts[0][0];
    let ly = pts[0][1];
    for (let i = 1; i <= full && i < pts.length; i++) {
      lx = pts[i][0];
      ly = pts[i][1];
      ctx.lineTo(lx, ly);
    }
    if (full < totalSegs && frac > 0) {
      const a = pts[full];
      const b = pts[full + 1];
      lx = a[0] + (b[0] - a[0]) * frac;
      ly = a[1] + (b[1] - a[1]) * frac;
      ctx.lineTo(lx, ly);
    }
    ctx.stroke();
    return [lx, ly];
  }

  function _wrapTextLines(ctx, rawText, font, maxWidth) {
    if (Array.isArray(rawText)) {
      return rawText.map((s) => String(s || '')).filter(Boolean);
    }
    const str = String(rawText || '');
    if (!str) return [''];
    const paragraphs = str.split('\n');
    const lines = [];
    for (const para of paragraphs) {
      if (!maxWidth || tw(ctx, para, font) <= maxWidth) {
        lines.push(para);
        continue;
      }
      let cur = '';
      for (const ch of [...para]) {
        const next = cur + ch;
        if (cur && tw(ctx, next, font) > maxWidth) {
          lines.push(cur);
          cur = ch;
        } else {
          cur = next;
        }
      }
      if (cur) lines.push(cur);
    }
    return lines.length ? lines : [''];
  }

  const SPEECH_FACE_ACCENT = Object.freeze({
    dizzy: PALETTE.orange,
    doubt: PALETTE.orange,
    focus: PALETTE.blue,
    star: PALETTE.orange,
    happy: PALETTE.blue,
    love: PALETTE.orange,
  });

  const SPEECH_FACE_MARK = Object.freeze({
    dizzy: '@_@',
    doubt: '?',
    focus: '!',
    star: '✦',
    happy: '✓',
    love: '♥',
  });

  /**
   * 原语 1：手绘感芽仔说话/吐槽气泡（指向尾巴 + 逐笔描边弹出 + 多行文字排版 + 芽仔表情联动配色）
   */
  function drawSpeechBubble(ctx, opts = {}) {
    const p = _resolveProgress(opts);
    if (p <= 0.01) return {visible: false, x: opts.x ?? 0, y: opts.y ?? 0, w: 0, h: 0, lines: []};

    const x = opts.x ?? 540;
    const y = opts.y ?? 360;
    const face = String(opts.face || '').trim().toLowerCase();
    const accent = opts.accent || SPEECH_FACE_ACCENT[face] || PALETTE.blue;
    const tailDir = opts.tailDir || 'bl';
    const fontSize = opts.fontSize ?? 28;
    const padX = opts.padX ?? 24;
    const padY = opts.padY ?? 16;
    const maxWidth = opts.maxWidth ?? 380;
    const seed = opts.seed ?? 41;
    const font = hand(fontSize, 700);
    const lines = _wrapTextLines(ctx, opts.text ?? '', font, maxWidth);
    const lineH = Math.round(fontSize * 1.32);
    const maxLineW = lines.reduce((m, l) => Math.max(m, tw(ctx, l, font)), 0);
    const bw = Math.max(opts.minWidth ?? 120, Math.round(maxLineW + padX * 2));
    const bh = Math.max(opts.minHeight ?? (fontSize + padY * 2), Math.round(lines.length * lineH + padY * 1.5));
    const bx = Math.round(x - bw * 0.5);
    const by = Math.round(y - bh * 0.5);
    const rad = Math.min(20, Math.round(Math.min(bw, bh) * 0.28));

    const sc = outBack(clamp(p * 1.15, 0, 1), 1.45);
    const borderP = clamp(p * 1.35, 0, 1);
    const textP = clamp((p - 0.18) / 0.52, 0, 1);
    const rnd = mulberry32(seed);
    const borderPts = shakePts(rrPts(bx, by, bw, bh, rad), 1.3, rnd);
    borderPts.push(borderPts[0]);

    ctx.save();
    ctx.globalAlpha *= clamp(p * 2.4, 0, 1);
    ctx.translate(x, y);
    ctx.scale(sc, sc);
    ctx.translate(-x, -y);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 纸蓝偏移阴影
    ctx.fillStyle = 'rgba(1, 56, 196, 0.14)';
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(bx + 5, by + 6, bw, bh, rad);
    else ctx.rect(bx + 5, by + 6, bw, bh);
    ctx.fill();

    // 暖白气泡底
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(bx, by, bw, bh, rad);
    else ctx.rect(bx, by, bw, bh);
    ctx.fill();

    // 指向尾巴（底左/底右/顶左/顶右/左/右）
    let tailPts = null;
    if (tailDir !== 'none') {
      if (tailDir === 'br') {
        const tx = bx + bw - Math.min(44, bw * 0.26);
        tailPts = [[tx - 11, by + bh - 2], [tx + 15, by + bh + 18], [tx + 12, by + bh - 2]];
      } else if (tailDir === 'tl') {
        const tx = bx + Math.min(44, bw * 0.26);
        tailPts = [[tx - 11, by + 2], [tx - 15, by - 18], [tx + 12, by + 2]];
      } else if (tailDir === 'tr') {
        const tx = bx + bw - Math.min(44, bw * 0.26);
        tailPts = [[tx - 11, by + 2], [tx + 15, by - 18], [tx + 12, by + 2]];
      } else if (tailDir === 'left') {
        const ty = by + bh * 0.54;
        tailPts = [[bx + 2, ty - 11], [bx - 18, ty + 3], [bx + 2, ty + 11]];
      } else if (tailDir === 'right') {
        const ty = by + bh * 0.54;
        tailPts = [[bx + bw - 2, ty - 11], [bx + bw + 18, ty + 3], [bx + bw - 2, ty + 11]];
      } else {
        // 默认 bl
        const tx = bx + Math.min(44, bw * 0.26);
        tailPts = [[tx - 11, by + bh - 2], [tx - 15, by + bh + 18], [tx + 12, by + bh - 2]];
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.moveTo(tailPts[0][0], tailPts[0][1]);
      ctx.lineTo(tailPts[1][0], tailPts[1][1]);
      ctx.lineTo(tailPts[2][0], tailPts[2][1]);
      ctx.closePath();
      ctx.fill();
    }

    // 逐笔手绘描边（双笔触微抖）
    ctx.strokeStyle = accent;
    ctx.lineWidth = opts.lineWidth ?? 3.2;
    const tip = _drawPolyProgress(ctx, borderPts, borderP);
    if (opts.penState && borderP > 0.02 && borderP < 0.99 && tip) {
      penCand(ctx, opts.penState, tip[0], tip[1], opts.start ?? 0, penKindForColor(accent), 'write', 1, accent);
    }
    if (borderP > 0.4) {
      const ghostPts = shakePts(rrPts(bx, by, bw, bh, rad), 1.7, mulberry32(seed + 19));
      ghostPts.push(ghostPts[0]);
      ctx.save();
      ctx.globalAlpha *= 0.35;
      ctx.lineWidth = 1.6;
      _drawPolyProgress(ctx, ghostPts, clamp((borderP - 0.3) / 0.7, 0, 1));
      ctx.restore();
    }
    if (tailPts && borderP > 0.35) {
      ctx.strokeStyle = accent;
      ctx.lineWidth = opts.lineWidth ?? 3.2;
      ctx.beginPath();
      ctx.moveTo(tailPts[0][0], tailPts[0][1]);
      ctx.lineTo(tailPts[1][0], tailPts[1][1]);
      ctx.lineTo(tailPts[2][0], tailPts[2][1]);
      ctx.stroke();
    }

    // 可选情绪角标（配合芽仔表情 dizzy/doubt/focus/star/happy/love）
    if (face && SPEECH_FACE_MARK[face] && opts.showMoodMark !== false) {
      const badgeR = Math.max(13, Math.round(fontSize * 0.48));
      const mx = bx + bw - 4;
      const my = by + 4;
      ctx.save();
      ctx.globalAlpha *= clamp(textP * 1.4, 0, 1);
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(mx, my, badgeR, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = hand(Math.max(14, Math.round(badgeR * 1.05)), 700);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(SPEECH_FACE_MARK[face], mx, my + 1);
      ctx.restore();
    }

    // 文字排版
    if (textP > 0.01) {
      ctx.save();
      ctx.globalAlpha *= textP;
      ctx.fillStyle = opts.textColor || PALETTE.ink;
      ctx.font = font;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const totalTextH = (lines.length - 1) * lineH;
      lines.forEach((line, li) => {
        ctx.fillText(line, x, y - totalTextH * 0.5 + li * lineH + 1);
      });
      ctx.restore();
    }

    ctx.restore();
    return {visible: true, x: bx, y: by, w: bw, h: bh, lines, accent, face};
  }

  /**
   * 原语 2：脉冲呼吸手绘节点徽章（带外圈荧光笔/手绘环脉动，纯确定性）
   */
  function drawNodeBadge(ctx, opts = {}) {
    const p = _resolveProgress(opts);
    const x = opts.x ?? 540;
    const y = opts.y ?? 360;
    const r = opts.r ?? 54;
    if (p <= 0.01) return {visible: false, x, y, r, pulse: 0};

    const t = Number(opts.t) || 0;
    const seed = opts.seed ?? 53;
    const accent = opts.accent || PALETTE.blue;
    const active = Boolean(opts.active);
    const pulse = opts.pulse !== undefined && opts.pulse !== null
      ? clamp(Number(opts.pulse), 0, 1)
      : 0.5 + 0.5 * Math.sin(t * (opts.pulseSpeed ?? 3.8) + seed * 0.37);
    const haloColor = opts.haloColor || (active ? PALETTE.orange : accent);
    const sc = outBack(p, 1.35) * (1 + (active ? 0.045 : 0.022) * pulse);
    const ringPts = shakePts(circlePts(0, 0, r, r, 36), 1.35, mulberry32(seed));
    ringPts.push(ringPts[0]);
    const ringPts2 = shakePts(circlePts(0, 0, r + 1.2, r + 1.2, 32), 1.8, mulberry32(seed + 11));
    ringPts2.push(ringPts2[0]);

    ctx.save();
    ctx.globalAlpha *= clamp(p * 2.5, 0, 1);
    ctx.translate(x, y);
    ctx.scale(sc, sc);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 外圈荧光笔呼吸晕环 + 手绘虚线脉动环
    ctx.save();
    ctx.strokeStyle = active ? PALETTE.orangeL : PALETTE.blueL;
    ctx.globalAlpha *= 0.45 + 0.45 * pulse;
    ctx.lineWidth = Math.max(8, r * 0.22);
    ctx.beginPath();
    ctx.arc(0, 0, r + 9 + pulse * 6, 0, TAU);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = haloColor;
    ctx.globalAlpha *= active ? (0.68 + 0.32 * pulse) : (0.36 + 0.28 * pulse);
    ctx.lineWidth = active ? 3.2 : 2.2;
    ctx.setLineDash([9, 7]);
    ctx.beginPath();
    ctx.arc(0, 0, r + 13 + pulse * 7, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // 纸蓝偏移阴影
    ctx.fillStyle = 'rgba(1, 56, 196, 0.14)';
    ctx.beginPath();
    ctx.arc(6, 7, r, 0, TAU);
    ctx.fill();

    // 暖白圆底
    ctx.fillStyle = active ? '#FFF8EE' : '#FFFFFF';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();

    // 手绘双笔触圆框
    ctx.strokeStyle = active ? PALETTE.orange : accent;
    ctx.lineWidth = active ? 4.2 : 3.4;
    _drawPolyProgress(ctx, ringPts, 1);
    ctx.save();
    ctx.globalAlpha *= 0.4;
    ctx.lineWidth = 1.6;
    _drawPolyProgress(ctx, ringPts2, 1);
    ctx.restore();

    // 居中图标/短字
    if (opts.icon !== undefined && opts.icon !== null && String(opts.icon) !== '') {
      ctx.fillStyle = active ? PALETTE.orange : PALETTE.ink;
      ctx.font = hand(opts.iconSize ?? Math.round(r * 0.58), 700);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(opts.icon), 0, -1);
    }

    // 下方短标签
    if (opts.label) {
      ctx.fillStyle = opts.labelColor || PALETTE.ink;
      ctx.font = hand(opts.labelSize ?? 28, 700);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(opts.label), 0, r + (opts.labelGap ?? 32));
    }

    ctx.restore();
    return {visible: true, x, y, r, pulse, active};
  }

  /**
   * 原语 3：手绘双笔触旋转咬合齿轮（纯函数随 t 精准旋转，零 Math.random()）
   */
  function drawSketchGear(ctx, opts = {}) {
    const p = _resolveProgress(opts);
    const x = opts.x ?? 540;
    const y = opts.y ?? 360;
    const r = opts.r ?? 54;
    const teeth = Math.max(5, Math.round(opts.teeth ?? 8));
    const t = Number(opts.t) || 0;
    const speed = opts.speed ?? 0.9;
    const phase = opts.phase ?? 0;
    const angle = opts.angle !== undefined && opts.angle !== null
      ? Number(opts.angle)
      : phase + t * speed;
    if (p <= 0.01) return {visible: false, x, y, r, angle, teeth};

    const col = opts.col || PALETTE.blue;
    const fill = opts.fill || PALETTE.white;
    const lineWidth = opts.lineWidth ?? 3.2;
    const seed = opts.seed ?? 67;
    const sc = outBack(p, 1.3);

    const buildGearPts = (jitterAmp, sSeed) => {
      const rnd = mulberry32(sSeed);
      const pts = [];
      const outerR = r;
      const innerR = r * 0.77;
      for (let i = 0; i < teeth; i++) {
        const a0 = (i / teeth) * TAU;
        const step = TAU / teeth;
        const segs = [
          [a0 + step * 0.08, innerR],
          [a0 + step * 0.18, outerR],
          [a0 + step * 0.46, outerR],
          [a0 + step * 0.56, innerR],
        ];
        for (const [a, rad] of segs) {
          pts.push([
            Math.cos(a) * rad + (rnd() - 0.5) * jitterAmp,
            Math.sin(a) * rad + (rnd() - 0.5) * jitterAmp,
          ]);
        }
      }
      pts.push(pts[0]);
      return pts;
    };

    const mainPts = buildGearPts(1.2, seed);
    const secondPts = buildGearPts(2.0, seed + 23);
    const hubPts = shakePts(circlePts(0, 0, r * 0.34, r * 0.34, 24), 1.0, mulberry32(seed + 41));
    hubPts.push(hubPts[0]);

    ctx.save();
    ctx.globalAlpha *= clamp(p * 2.4, 0, 1);
    ctx.translate(x, y);
    ctx.scale(sc, sc);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 轻微纸蓝阴影（不随齿轮旋转方向漂移）
    ctx.save();
    ctx.translate(5, 6);
    ctx.rotate(angle);
    ctx.fillStyle = 'rgba(1, 56, 196, 0.12)';
    ctx.beginPath();
    ctx.moveTo(mainPts[0][0], mainPts[0][1]);
    for (let i = 1; i < mainPts.length; i++) ctx.lineTo(mainPts[i][0], mainPts[i][1]);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.rotate(angle);
    // 填充齿身
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(mainPts[0][0], mainPts[0][1]);
    for (let i = 1; i < mainPts.length; i++) ctx.lineTo(mainPts[i][0], mainPts[i][1]);
    ctx.closePath();
    ctx.fill();

    // 主笔触 + 第二道手绘重笔触
    ctx.strokeStyle = col;
    ctx.lineWidth = lineWidth;
    _drawPolyProgress(ctx, mainPts, 1);
    ctx.save();
    ctx.globalAlpha *= 0.45;
    ctx.lineWidth = Math.max(1.4, lineWidth * 0.52);
    _drawPolyProgress(ctx, secondPts, 1);
    ctx.restore();

    // 内孔与轴心
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(2.2, lineWidth * 0.8);
    _drawPolyProgress(ctx, hubPts, 1);
    ctx.fillStyle = PALETTE.orange;
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(4, r * 0.11), 0, TAU);
    ctx.fill();

    ctx.restore();
    return {visible: true, x, y, r, angle, teeth};
  }

  /**
   * 原语 4：沿二次贝塞尔弧线飞行的手绘纸飞机/信息光点传输包（自动切线转向 + 虚线尾迹）
   */
  function drawBezierPacket(ctx, opts = {}) {
    const x0 = opts.x0 ?? 120;
    const y0 = opts.y0 ?? 480;
    const cx = opts.cx ?? 360;
    const cy = opts.cy ?? 260;
    const x1 = opts.x1 ?? 620;
    const y1 = opts.y1 ?? 480;

    let rawU;
    if (opts.u !== undefined && opts.u !== null && Number.isFinite(Number(opts.u))) {
      rawU = Number(opts.u);
    } else {
      const t = Number(opts.t) || 0;
      const start = Number(opts.start) || 0;
      const dur = Math.max(0.05, Number(opts.dur) || 1.2);
      const elapsed = t - start;
      if (elapsed < 0) return {visible: false, x: x0, y: y0, angle: 0, u: 0};
      rawU = opts.loop ? mod(elapsed / dur, 1) : elapsed / dur;
    }
    const u = clamp(rawU, 0, 1);
    const evalQ = (s) => {
      const ms = 1 - s;
      return [
        ms * ms * x0 + 2 * ms * s * cx + s * s * x1,
        ms * ms * y0 + 2 * ms * s * cy + s * s * y1,
      ];
    };
    const [px, py] = evalQ(u);
    const mu = 1 - u;
    const dx = 2 * mu * (cx - x0) + 2 * u * (x1 - cx);
    const dy = 2 * mu * (cy - y0) + 2 * u * (y1 - cy);
    const angle = Math.atan2(dy, dx);

    const asPlane = opts.asPlane !== false;
    const showTrail = opts.trail !== false;
    const trailSpan = clamp(opts.trailSpan ?? 0.45, 0.05, 1);
    const col = opts.col || PALETTE.orange;
    const trailCol = opts.trailCol || PALETTE.blue;
    const scale = opts.scale ?? 1;
    const seed = opts.seed ?? 79;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 手绘虚线尾迹（从 max(0, u - trailSpan) 到 u）
    if (showTrail && u > 0.01) {
      const uStart = Math.max(0, u - trailSpan);
      const steps = 22;
      const rnd = mulberry32(seed);
      const pts = [];
      for (let i = 0; i <= steps; i++) {
        const s = lerp(uStart, u, i / steps);
        const [tx, ty] = evalQ(s);
        pts.push([tx + (rnd() - 0.5) * 1.4, ty + (rnd() - 0.5) * 1.4]);
      }
      ctx.save();
      ctx.strokeStyle = trailCol;
      ctx.lineWidth = (opts.trailWidth ?? 3.0) * scale;
      ctx.globalAlpha *= 0.65;
      ctx.setLineDash([10 * scale, 8 * scale]);
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 纸飞机或信息光点主体（按切线角自动旋转）
    ctx.translate(px, py);
    ctx.rotate(angle);
    ctx.scale(scale, scale);

    if (asPlane) {
      // 柔和投影
      ctx.fillStyle = 'rgba(21, 25, 45, 0.14)';
      ctx.beginPath();
      ctx.moveTo(24, 5);
      ctx.lineTo(-16, -9);
      ctx.lineTo(-8, 5);
      ctx.lineTo(-16, 17);
      ctx.closePath();
      ctx.fill();

      // 手绘纸飞机（双翼明暗 + 折痕线）
      ctx.fillStyle = col;
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(24, 0);
      ctx.lineTo(-16, -14);
      ctx.lineTo(-9, 0);
      ctx.lineTo(-16, 14);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(20, 0);
      ctx.lineTo(-8, 0);
      ctx.stroke();
    } else {
      // 信息光点传输包
      ctx.fillStyle = PALETTE.orangeL;
      ctx.globalAlpha *= 0.7;
      ctx.beginPath();
      ctx.arc(0, 0, 15, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(0, 0, 9.5, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2.6;
      ctx.stroke();
    }

    ctx.restore();
    return {visible: true, x: px, y: py, angle, u};
  }

  /**
   * 原语 5：动态手绘仪表盘 / 进度爆表柱（支持警戒红区 + 确定性抖动，零 Math.random()）
   */
  function drawGauge(ctx, opts = {}) {
    const p = _resolveProgress(opts);
    const x = opts.x ?? 540;
    const y = opts.y ?? 420;
    const r = opts.r ?? 108;
    const t = Number(opts.t) || 0;
    const seed = opts.seed ?? 83;
    const rawVal = clamp(Number(opts.value ?? 0.75), 0, 1.15);
    const level = outC(p) * rawVal;
    const dangerAt = clamp(Number(opts.dangerAt ?? 0.8), 0.1, 1);
    const inDanger = level >= dangerAt;
    const dangerCol = opts.dangerCol || '#E53935';
    const col = inDanger ? dangerCol : (opts.col || PALETTE.orange);
    const mode = opts.mode === 'bar' ? 'bar' : 'arc';

    if (p <= 0.01) return {visible: false, x, y, level: 0, inDanger: false, shakeX: 0, shakeY: 0};

    // 警戒红区确定性微抖（基于三角函数，跨序 seek 逐像素一致）
    const dangerStrength = inDanger ? clamp((level - dangerAt) / Math.max(0.08, 1 - dangerAt), 0.25, 1.2) : 0;
    const shakeX = inDanger ? Math.sin(t * 43 + seed) * 2.8 * dangerStrength : 0;
    const shakeY = inDanger ? Math.cos(t * 51 + seed * 1.3) * 2.2 * dangerStrength : 0;

    ctx.save();
    ctx.globalAlpha *= clamp(p * 2.2, 0, 1);
    ctx.translate(shakeX, shakeY);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (mode === 'bar') {
      const bw = opts.w ?? 260;
      const bh = opts.h ?? 36;
      const bx = Math.round(x - bw * 0.5);
      const by = Math.round(y - bh * 0.5);
      const rad = Math.round(bh * 0.42);
      const fillRatio = clamp(level, 0, 1);

      // 槽底与红区警戒段
      ctx.fillStyle = PALETTE.white;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(bx, by, bw, bh, rad);
      else ctx.rect(bx, by, bw, bh);
      ctx.fill();

      const dzX = bx + bw * dangerAt;
      ctx.fillStyle = 'rgba(229, 57, 53, 0.16)';
      ctx.fillRect(dzX, by + 3, bw * (1 - dangerAt) - 3, bh - 6);

      // 进度填充柱
      const fw = Math.max(rad * 1.2, bw * fillRatio);
      ctx.fillStyle = col;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(bx + 3, by + 3, Math.min(bw - 6, fw - 6), bh - 6, Math.max(4, rad - 3));
      else ctx.rect(bx + 3, by + 3, Math.min(bw - 6, fw - 6), bh - 6);
      ctx.fill();

      // 手绘外框
      const barPts = shakePts(rrPts(bx, by, bw, bh, rad), 1.2, mulberry32(seed));
      barPts.push(barPts[0]);
      ctx.strokeStyle = inDanger ? dangerCol : PALETTE.ink;
      ctx.lineWidth = 3.2;
      _drawPolyProgress(ctx, barPts, 1);

      if (opts.valText) {
        ctx.fillStyle = inDanger ? dangerCol : PALETTE.blue;
        ctx.font = hand(opts.valSize ?? 32, 700);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(opts.valText), x, by - 26);
      }
      if (opts.label) {
        ctx.fillStyle = PALETTE.ink;
        ctx.font = hand(opts.labelSize ?? 26, 700);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(opts.label), x, by + bh + 28);
      }
    } else {
      // 半圆仪表盘底弧
      ctx.strokeStyle = PALETTE.gray3;
      ctx.lineWidth = 18;
      ctx.beginPath();
      ctx.arc(x, y, r, Math.PI, TAU);
      ctx.stroke();

      // 警戒红区弧段
      const dangerStartAng = Math.PI + Math.PI * dangerAt;
      ctx.strokeStyle = 'rgba(229, 57, 53, 0.28)';
      ctx.lineWidth = 18;
      ctx.beginPath();
      ctx.arc(x, y, r, dangerStartAng, TAU);
      ctx.stroke();

      // 刻度短线
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 2.4;
      for (let i = 0; i <= 8; i++) {
        const a = Math.PI + (Math.PI * i) / 8;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(a) * (r - 16), y + Math.sin(a) * (r - 16));
        ctx.lineTo(x + Math.cos(a) * (r - 24), y + Math.sin(a) * (r - 24));
        ctx.stroke();
      }

      // 动态进度弧
      const clampedArc = clamp(level, 0, 1);
      ctx.strokeStyle = col;
      ctx.lineWidth = 18;
      ctx.beginPath();
      ctx.arc(x, y, r, Math.PI, Math.PI + Math.PI * clampedArc);
      ctx.stroke();

      // 指针（红区带确定性抖动摆角）
      const needleJitter = inDanger ? Math.sin(t * 58 + seed) * 0.045 * dangerStrength : 0;
      const ang = Math.PI + Math.PI * clamp(level, 0, 1.05) + needleJitter;
      ctx.strokeStyle = inDanger ? dangerCol : PALETTE.ink;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(ang) * (r - 20), y + Math.sin(ang) * (r - 20));
      ctx.stroke();

      ctx.fillStyle = inDanger ? dangerCol : PALETTE.blue;
      ctx.beginPath();
      ctx.arc(x, y, 10, 0, TAU);
      ctx.fill();

      // 警戒火花提示
      if (inDanger) {
        ctx.strokeStyle = dangerCol;
        ctx.lineWidth = 3.0;
        for (let k = -1; k <= 1; k++) {
          const sa = -0.35 + k * 0.26;
          const sx = x + r * 0.92;
          const sy = y - r * 0.52;
          ctx.beginPath();
          ctx.moveTo(sx + Math.cos(sa) * 8, sy + Math.sin(sa) * 8);
          ctx.lineTo(sx + Math.cos(sa) * 20, sy + Math.sin(sa) * 20);
          ctx.stroke();
        }
      }

      if (opts.valText) {
        ctx.fillStyle = inDanger ? dangerCol : PALETTE.blue;
        ctx.font = hand(opts.valSize ?? 36, 700);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(opts.valText), x, y + 34);
      }
      if (opts.label) {
        ctx.fillStyle = PALETTE.ink;
        ctx.font = hand(opts.labelSize ?? 28, 700);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(opts.label), x, y + (opts.valText ? 72 : 34));
      }
    }

    ctx.restore();
    return {visible: true, x, y, level, inDanger, shakeX, shakeY};
  }

  /**
   * 原语 6：实机证据图手绘相框（实时笔尖画框生长 + 胶带角贴 + 平滑推镜 Ken Burns，纯确定性）
   */
  const _PHOTO_SK_CACHE = new Map();
  function drawSketchPhoto(ctx, opts = {}) {
    const x = opts.x ?? 120;
    const y = opts.y ?? 160;
    const w = opts.w ?? 640;
    const h = opts.h ?? 400;
    const t = Number(opts.t) || 0;
    const start = Number(opts.start) || 0;
    const dur = Math.max(0.08, Number(opts.dur) || 0.5);
    const p = opts.progress !== undefined && opts.progress !== null
      ? clamp(Number(opts.progress), 0, 1)
      : clamp(P(t, start, dur), 0, 1);

    if (p <= 0.01) return {visible: false, x, y, w, h, zoom: opts.zoomFrom ?? 1, progress: 0};

    const zoomFrom = Number(opts.zoomFrom ?? opts.zoom ?? 1.0);
    const zoomTo = Number(opts.zoomTo ?? (opts.zoom !== undefined ? opts.zoom : 1.08));
    const zoomDur = Math.max(0.1, Number(opts.zoomDur ?? 5.0));
    const zoomP = clamp((t - start) / zoomDur, 0, 1);
    const zoom = Math.max(1, lerp(zoomFrom, zoomTo, inOutC(zoomP)));
    const zoomCx = clamp(Number(opts.zoomCx ?? 0.5), 0, 1);
    const zoomCy = clamp(Number(opts.zoomCy ?? 0.5), 0, 1);
    const fit = opts.fit === 'cover' ? 'cover' : 'contain';
    const seed = opts.seed ?? 97;
    const pad = opts.pad ?? 12;
    const img = opts.img || null;
    const penState = opts.penState || (opts.stage && opts.stage.penState) || null;

    ctx.save();
    ctx.globalAlpha *= clamp(p * 2.0, 0, 1);

    // 纸蓝偏移影 + 暖白相纸底
    ctx.fillStyle = 'rgba(1, 56, 196, 0.11)';
    ctx.fillRect(x + 9, y + 10, w, h);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(x, y, w, h);

    // 内层照片视口（平滑 Ken Burns 推镜 + contain/cover）
    const ix = x + pad;
    const iy = y + pad;
    const iw = Math.max(16, w - pad * 2);
    const ih = Math.max(16, h - pad * 2);
    const nw = img && (img.naturalWidth || img.width);
    const nh = img && (img.naturalHeight || img.height);

    ctx.save();
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(ix, iy, iw, ih, 8);
    else ctx.rect(ix, iy, iw, ih);
    ctx.clip();

    if (img && nw > 0 && nh > 0) {
      const sw = nw / zoom;
      const sh = nh / zoom;
      const sx = clamp(nw * zoomCx - sw * 0.5, 0, Math.max(0, nw - sw));
      const sy = clamp(nh * zoomCy - sh * 0.5, 0, Math.max(0, nh - sh));
      const ia = sw / sh;
      const ba = iw / ih;
      let dx = ix;
      let dy = iy;
      let dw = iw;
      let dh = ih;
      if (fit === 'cover') {
        if (ia > ba) { dw = ih * ia; dx = ix + (iw - dw) * 0.5; }
        else { dh = iw / ia; dy = iy + (ih - dh) * 0.5; }
      } else {
        if (ia > ba) { dh = iw / ia; dy = iy + (ih - dh) * 0.5; }
        else { dw = ih * ia; dx = ix + (iw - dw) * 0.5; }
      }
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(ix, iy, iw, ih);
      ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
    } else {
      // 无图占位草图框（保证单测和离线预览可读）
      ctx.fillStyle = PALETTE.paper;
      ctx.fillRect(ix, iy, iw, ih);
      ctx.strokeStyle = PALETTE.gray2;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ix + 16, iy + 16);
      ctx.lineTo(ix + iw - 16, iy + ih - 16);
      ctx.moveTo(ix + iw - 16, iy + 16);
      ctx.lineTo(ix + 16, iy + ih - 16);
      ctx.stroke();
    }
    ctx.restore();

    // 胶带角贴（有左上 @label 时自动落右上+左下防撞字，否则左上+右下）
    if (opts.tape !== false) {
      const tapeAlpha = clamp((p - 0.15) / 0.45, 0, 1);
      if (tapeAlpha > 0.01) {
        const drawTape = (tx, ty, rot) => {
          ctx.save();
          ctx.globalAlpha *= tapeAlpha;
          ctx.translate(tx, ty);
          ctx.rotate(rot);
          ctx.fillStyle = 'rgba(246, 224, 172, 0.72)';
          ctx.strokeStyle = 'rgba(168, 134, 78, 0.36)';
          ctx.lineWidth = 1.4;
          ctx.fillRect(-38, -11, 76, 22);
          ctx.strokeRect(-38, -11, 76, 22);
          ctx.restore();
        };
        if (opts.label) {
          drawTape(x + w - 24, y + 6, 0.52);
          drawTape(x + 24, y + h - 6, 0.52);
        } else {
          drawTape(x + 24, y + 6, -0.52);
          drawTape(x + w - 24, y + h - 6, -0.52);
        }
      }
    }
    ctx.restore();

    // 实时笔尖画框生长（缓存 Sk，零每帧重建）
    const skKey = `${seed}|${x}|${y}|${w}|${h}`;
    let frameSk = _PHOTO_SK_CACHE.get(skKey);
    if (!frameSk) {
      frameSk = new Sk(seed).rect(x, y, w, h, {w: 3.4, over: 8, double: 5}).penOn();
      if (_PHOTO_SK_CACHE.size > 128) _PHOTO_SK_CACHE.clear();
      _PHOTO_SK_CACHE.set(skKey, frameSk);
    }
    if (opts.progress !== undefined && opts.progress !== null) {
      frameSk.draw(ctx, p, start, penState);
    } else if (opts.stage && typeof opts.stage.drawSk === 'function') {
      opts.stage.drawSk(frameSk, t, start, dur);
    } else {
      frameSk.at(ctx, t, start, dur, penState);
    }

    if (opts.label) {
      const tagP = opts.progress !== undefined ? clamp(p / 0.45, 0, 1) : P(t, start + Math.min(0.16, dur * 0.22), 0.24);
      tag(ctx, String(opts.label), x + 16, y - 6, opts.labelSize ?? 26, tagP, opts.labelColor || PALETTE.blue);
    }

    return {visible: true, x, y, w, h, zoom, progress: p};
  }

  /* ---------------- 离屏纸纹缓存 + 双层持续背景动效 ---------------- */
  function createPaperPattern(ctx, seed = 5) {
    const c = makeCanvas(256, 256);
    const x = c.getContext('2d');
    const r = mulberry32(seed);
    for (let i = 0; i < 1100; i++) {
      x.fillStyle = r() < 0.55 ? 'rgba(17,27,51,0.04)' : 'rgba(255,255,255,0.55)';
      x.fillRect(r() * 256, r() * 256, 1 + r() * 1.6, 1 + r() * 1.6);
    }
    x.strokeStyle = 'rgba(110,100,80,0.035)';
    x.lineWidth = 1;
    for (let i = 0; i < 16; i++) {
      const px = r() * 256;
      const py = r() * 256;
      const a = r() * TAU;
      const L = 6 + r() * 18;
      x.beginPath();
      x.moveTo(px, py);
      x.quadraticCurveTo(
        px + Math.cos(a) * L * 0.5 + r() * 5,
        py + Math.sin(a) * L * 0.5 + r() * 5,
        px + Math.cos(a) * L,
        py + Math.sin(a) * L,
      );
      x.stroke();
    }
    return ctx.createPattern(c, 'repeat');
  }

  // 背景层 1：页边铅笔涂鸦（10 种手绘小涂鸦）
  function createDoodleKit(count = 18) {
    const gc = PALETTE.gray2;
    const o = {w: 2.6, col: gc};
    const mk = (seed, fn) => { const S = new Sk(seed); fn(S); return S; };
    const kinds = [
      mk(1201, (S) => {
        const pts = [];
        for (let i = 0; i <= 10; i++) {
          const a = -Math.PI / 2 + (i * Math.PI) / 5;
          const rad = i % 2 ? 19 : 46;
          pts.push([Math.cos(a) * rad, Math.sin(a) * rad]);
        }
        S.poly(pts, {...o, over: 2});
      }),
      mk(1202, (S) => {
        const pts = [];
        for (let i = 0; i <= 64; i++) {
          const u = i / 64;
          const a = u * 3.1 * TAU;
          pts.push([Math.cos(a) * (4 + 42 * u), Math.sin(a) * (4 + 42 * u) * 0.9]);
        }
        S.add(shakePts(pts, 0.5, S._rnd), o);
      }),
      mk(1203, (S) => {
        S.curve([[-46, 26], [-20, -22], [22, -28], [44, 8]], o);
        S.line(44, 8, 24, 2, o);
        S.line(44, 8, 48, -14, o);
      }),
      mk(1204, (S) => {
        const pts = [];
        for (let i = 0; i <= 72; i++) {
          const a = (i / 72) * TAU;
          const rad = 30 + 9 * Math.abs(Math.sin(a * 3));
          pts.push([Math.cos(a) * rad * 1.45, Math.sin(a) * rad * 0.8]);
        }
        S.add(shakePts(pts, 0.6, S._rnd), o);
      }),
      mk(1205, (S) => {
        S.ellipse(0, -12, 26, 28, {...o, turns: 1.05});
        S.line(-12, 16, -10, 34, o);
        S.line(12, 16, 10, 34, o);
        S.line(-12, 28, 12, 28, o);
        S.line(-9, 40, 9, 40, o);
        for (const a of [-2.6, -1.9, -1.2, -0.55]) {
          S.line(Math.cos(a) * 36, -12 + Math.sin(a) * 36, Math.cos(a) * 48, -12 + Math.sin(a) * 48, o);
        }
      }),
      mk(1206, (S) => {
        S.rect(-38, -18, 52, 52, {...o, over: 4});
        S.rect(-18, -38, 52, 52, {...o, over: 4});
        for (const [x, y] of [[-38, -18], [14, -18], [14, 34], [-38, 34]]) S.line(x, y, x + 20, y - 20, o);
      }),
      mk(1207, (S) => {
        S.ellipse(0, 0, 18, 18, {...o, turns: 1.05});
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * TAU;
          S.line(Math.cos(a) * 28, Math.sin(a) * 28, Math.cos(a) * 42, Math.sin(a) * 42, o);
        }
      }),
      mk(1208, (S) => {
        S.rect(-30, -30, 60, 60, {...o, over: 5});
        S.poly([[-16, -2], [-4, 14], [26, -30]], o);
      }),
      mk(1209, (S) => {
        S.poly([[-44, 6], [44, -26], [-6, 30], [-44, 6]], o);
        S.line(44, -26, -14, 14, o);
        S.line(-14, 14, -6, 30, o);
        S.dash(-52, 24, -86, 40, {...o, d: 8, gp: 7});
      }),
      mk(1210, (S) => {
        S.squig(-46, -8, 40, {...o, amp: 7, per: 26});
        S.squig(-40, 14, 30, {...o, amp: 6, per: 22});
        S.line(30, 14, 46, 14, o);
        S.line(46, 14, 36, 6, o);
      }),
    ];
    const r = mulberry32(1300);
    const slots = Array.from({length: count}, (_, i) => ({
      fx: r() * 2400,
      fy: r() * 1500,
      s: 0.8 + r() * 0.45,
      rot: (r() - 0.5) * 0.6,
      per: 6 + r() * 2.5,
      ph: r() * 9,
      k0: (i * 3) % kinds.length,
    }));
    return {kinds, slots};
  }

  function doodleMask(x, y, W = W_DEFAULT, subTop = SUB_TOP) {
    const edgeX = Math.round(W * (330 / W_DEFAULT));
    const mx = Math.max(0, edgeX - x, x - (W - edgeX)) / Math.max(70, Math.round(W * (110 / W_DEFAULT)));
    const my = Math.max(0, 150 - y) / 100;
    return clamp(Math.max(mx, my)) * clamp((subTop - 70 - y) / 50);
  }

  function drawDoodles(ctx, t, smoothCam, kit, opts = {}) {
    const alphaBase = opts.alpha ?? 0.6;
    const parallax = opts.parallax ?? 0.4;
    const W = opts.width ?? W_DEFAULT;
    const subTop = opts.subTop ?? SUB_TOP;
    const spanX = Math.max(2400, W + 480);
    const spanY = Math.max(1500, subTop + 592);
    const ox = smoothCam.x * parallax;
    const oy = smoothCam.y * parallax;
    const za = alphaBase * lerp(1, 0.35, clamp((smoothCam.z - 1.06) / 0.3));
    if (za <= 0) return;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (let i = 0; i < kit.slots.length; i++) {
      const d = kit.slots[i];
      const n = Math.floor((t + d.ph) / d.per);
      const u = t + d.ph - n * d.per;
      const sx = mod(d.fx + 140 * (hsh(i * 7 + n) - 0.5) - ox, spanX) - 240;
      const sy = mod(d.fy + 100 * (hsh(i * 3 + n * 5) - 0.5) - oy, spanY) - 210;
      const a = za * doodleMask(sx, sy, W, subTop) * (1 - P(u, d.per - 1.5, 1.0));
      if (a <= 0.01) continue;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(sx, sy);
      ctx.rotate(d.rot);
      ctx.scale(d.s, d.s);
      kit.kinds[(d.k0 + n) % kit.kinds.length].draw(ctx, outC(P(u, 0, 1.3)));
      ctx.restore();
    }
    ctx.restore();
  }

  // 背景层 2：等比离屏纸页起伏光影（16:9 为 192×108，最大不透明度 ≤ 4%）
  function createLightCanvas(W = W_DEFAULT, H = H_DEFAULT) {
    const lw = Math.max(64, Math.round(W / 10));
    const lh = Math.max(64, Math.round(H / 10));
    const c = makeCanvas(lw, lh);
    const x = c.getContext('2d');
    return {c, x, img: x.createImageData(lw, lh), lw, lh};
  }

  function drawLight(ctx, t, lightCache, W = W_DEFAULT, H = H_DEFAULT) {
    const {c, x, img} = lightCache;
    const lw = lightCache.lw || c.width || 192;
    const lh = lightCache.lh || c.height || 108;
    const d = img.data;
    const kx = W / lw;
    const ky = H / lh;
    const c1 = Math.cos(0.42);
    const s1 = Math.sin(0.42);
    const c2 = Math.cos(-0.95);
    const s2 = Math.sin(-0.95);
    const ph1 = (t * TAU) / 24;
    const ph2 = (-t * TAU) / 17 + 1.3;
    for (let j = 0, o = 0; j < lh; j++) {
      for (let i = 0; i < lw; i++, o += 4) {
        const X = i * kx;
        const Y = j * ky;
        const w1 = 0.5 + 0.5 * Math.sin(((X * c1 + Y * s1) / 1650) * TAU + ph1);
        const w2 = 0.5 + 0.5 * Math.sin(((X * c2 + Y * s2) / 1050) * TAU + ph2);
        d[o] = 74;
        d[o + 1] = 64;
        d[o + 2] = 46;
        d[o + 3] = Math.round((0.6 * w1 * w1 + 0.4 * w2 * w2) * 10); // ≤ 10/255 ≈ 3.92%
      }
    }
    x.putImageData(img, 0, 0);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(c, 0, 0, W, H);
    ctx.restore();
  }

  /* ---------------- 笔记专属转场绘制：curl（卷角翻页）与 erase（纸蓝纸套白橡皮擦） ---------------- */
  function polyPath(ctx, pts) {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function clipHalf(poly, f) {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const fa = f(a);
      const fb = f(b);
      if (fa >= 0) out.push(a);
      if ((fa >= 0) !== (fb >= 0)) {
        const k = fa / (fa - fb);
        out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]);
      }
    }
    return out;
  }

  function wobPath(ctx, pts, amp = 1.4, seed = 0) {
    ctx.beginPath();
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[(i + 1) % n];
      const L = Math.hypot(x1 - x0, y1 - y0) || 1;
      const K = Math.max(1, Math.ceil(L / 26));
      const nx = -(y1 - y0) / L;
      const ny = (x1 - x0) / L;
      for (let k = 0; k <= K; k++) {
        const u = k / K;
        const o = amp * Math.sin(Math.PI * u) * Math.sin((u * L) / 37 + i * 1.7 + seed);
        const x = lerp(x0, x1, u) + nx * o;
        const y = lerp(y0, y1, u) + ny * o;
        if (i === 0 && k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
    }
    ctx.closePath();
  }

  function paintBlank(ctx, t, cam, smoothCam, cache) {
    const W = cache.width || W_DEFAULT;
    const H = cache.height || H_DEFAULT;
    const subTop = cache.subTop ?? SUB_TOP;
    const focal = cache.focal || FOCUS;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = PALETTE.paper;
    ctx.fillRect(0, 0, W, H);
    applyNotebookCam(ctx, cam, 0, 0, focal);
    const v = view(cam, W, H, focal);
    ctx.fillStyle = cache.paperPattern;
    ctx.fillRect(v.x0 - 10, v.y0 - 10, v.x1 - v.x0 + 20, v.y1 - v.y0 + 20);
    ctx.restore();
    if (cache.doodleKit) drawDoodles(ctx, t, smoothCam, cache.doodleKit, {width: W, subTop});
  }

  function pageCurl(ctx, t, t0, d, cam, smoothCam, cache) {
    const p = P(t, t0, d);
    if (p <= 0 || p >= 1) return false;
    const W = cache.width || W_DEFAULT;
    const H = cache.height || H_DEFAULT;
    const ux = -0.9203;
    const uy = -0.3912;
    const proj = (q) => (q[0] - W) * ux + (q[1] - H) * uy;
    const R = 140 + 190 * p;
    const s = (proj([0, 0]) + 40) * p * p * (3 - 2 * p);
    const rect = [[0, 0], [W, 0], [W, H], [0, H]];
    const rev = clipHalf(rect, (q) => s - proj(q));
    if (rev.length < 3) return false;
    const band = clipHalf(rev, (q) => proj(q) - (s - R));
    const flap = band.map((q) => {
      const k = 2 * (s - proj(q));
      return [q[0] + k * ux, q[1] + k * uy];
    });
    const strip = (a0, a1) => clipHalf(clipHalf(rect, (q) => a1 - proj(q)), (q) => proj(q) - a0);

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    polyPath(ctx, rev);
    ctx.clip();
    paintBlank(ctx, t, cam, smoothCam, cache);
    ctx.fillStyle = 'rgba(17,27,51,0.06)';
    polyPath(ctx, strip(s - 46, s));
    ctx.fill();
    ctx.fillStyle = 'rgba(17,27,51,0.07)';
    polyPath(ctx, strip(s - 18, s));
    ctx.fill();
    ctx.restore();

    if (flap.length < 3) return true;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.fillStyle = 'rgba(17,27,51,0.10)';
    polyPath(ctx, flap.map(([x, y]) => [x + 10, y + 14]));
    ctx.fill();
    ctx.fillStyle = PALETTE.white;
    polyPath(ctx, flap);
    ctx.fill();

    ctx.save();
    polyPath(ctx, flap);
    ctx.clip();
    const nx = -uy;
    const ny = ux;
    const cx = W + ux * s;
    const cy = H + uy * s;
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 1.6;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    for (let k = -90; k <= 90; k++) {
      const L = 18 + 26 * hsh(k * 3.1);
      const bx = cx + nx * k * 14 + ux * 5;
      const by = cy + ny * k * 14 + uy * 5;
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + (ux + nx * 0.45) * L, by + (uy + ny * 0.45) * L);
    }
    ctx.stroke();

    ctx.globalAlpha = 0.28;
    ctx.strokeStyle = PALETTE.blue;
    ctx.beginPath();
    const fr = Math.min(R, s);
    const ox = cx + ux * fr;
    const oy = cy + uy * fr;
    for (let k = -90; k <= 90; k++) {
      const L = 10 + 16 * hsh(k * 5.7);
      const bx = ox + nx * k * 18 - ux * 4;
      const by = oy + ny * k * 18 - uy * 4;
      ctx.moveTo(bx, by);
      ctx.lineTo(bx - (ux - nx * 0.4) * L, by - (uy - ny * 0.4) * L);
    }
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 3.2;
    wobPath(ctx, flap, 1.4, 3);
    ctx.stroke();
    ctx.restore();
    return true;
  }

  function eraseEdge(t, t0, d, y, W = W_DEFAULT) {
    const p = P(t, t0, d);
    return p <= 0 ? -1e4 : p >= 1 ? 1e4 : -120 + (W + 300) * inOutC(p) - 34 - 26 * Math.sin(y / 47 + 0.8) - 14 * Math.sin(y / 19);
  }

  function eraserPos(t, t0, d, W = W_DEFAULT, subTop = SUB_TOP) {
    const p = P(t, t0, d);
    return [-120 + (W + 300) * inOutC(p), 200 + Math.max(240, subTop - 420) * (0.5 - 0.5 * Math.cos(p * TAU * 3.5))];
  }

  /** 白橡皮 + Jacky 品牌纸蓝纸套（#0138C4）左右擦掉整屏并带淡出橡皮屑！ */
  function eraseWipe(ctx, t, t0, d, cam, smoothCam, cache, tail = 0.5) {
    const p = P(t, t0, d);
    if (p <= 0 || t > t0 + d + tail) return false;
    const W = cache.width || W_DEFAULT;
    const H = cache.height || H_DEFAULT;
    const subTop = cache.subTop ?? SUB_TOP;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    if (p < 1) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-20, -20);
      for (let y = -20; y <= H + 30; y += 15) ctx.lineTo(eraseEdge(t, t0, d, y, W), y);
      ctx.lineTo(-20, H + 30);
      ctx.closePath();
      ctx.clip();
      paintBlank(ctx, t, cam, smoothCam, cache);
      ctx.restore();
    }

    // 橡皮屑：擦过后散落并在 tail 秒内淡出
    for (let k = 0, N = 64; k < N; k++) {
      const tb = t0 + (d * (k + 0.5)) / N;
      if (t < tb) break;
      const [ex, ey] = eraserPos(tb, t0, d, W, subTop);
      const u = t - tb;
      const dm = (1 - Math.exp(-u * 7)) / 7;
      const x = ex - 46 + (hsh(k * 1.7) - 0.5) * 90 + (hsh(k * 2.3) - 0.5) * 260 * dm;
      const y = ey + 26 + (hsh(k * 5.3) - 0.5) * 70 + (hsh(k * 4.1) - 0.5) * 220 * dm;
      const a = 1 - P(t, t0 + d + 0.05, tail - 0.05);
      if (a <= 0 || y > subTop - 14 || x < -10) continue;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(x, y);
      ctx.rotate(hsh(k * 9.7) * TAU);
      ctx.beginPath();
      ctx.ellipse(0, 0, 5 + 7 * hsh(k * 6.1), 2.4 + 1.2 * hsh(k), 0, 0, TAU);
      ctx.fillStyle = PALETTE.gray3;
      ctx.fill();
      ctx.strokeStyle = PALETTE.gray;
      ctx.lineWidth = 1.3;
      ctx.stroke();
      ctx.restore();
    }

    if (p < 1) {
      const [ex, ey] = eraserPos(t, t0, d, W, subTop);
      ctx.translate(ex, ey);
      ctx.rotate(-0.42 + 0.12 * Math.sin(p * TAU * 3.5));
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      // 投影
      ctx.fillStyle = 'rgba(17,27,51,0.12)';
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(-62, -18, 150, 66, 12);
      else ctx.rect(-62, -18, 150, 66);
      ctx.fill();

      // 白橡皮本体 + 磨灰头
      ctx.fillStyle = PALETTE.white;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(-76, -34, 150, 66, 12);
      else ctx.rect(-76, -34, 150, 66);
      ctx.fill();

      ctx.fillStyle = 'rgba(152,153,154,0.45)';
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(-76, -34, 26, 66, [12, 0, 0, 12]);
      else ctx.rect(-76, -34, 26, 66);
      ctx.fill();

      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 3;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(-76, -34, 150, 66, 12);
      else ctx.rect(-76, -34, 150, 66);
      ctx.stroke();

      // Jacky 品牌纸蓝纸套（#0138C4）+ 白色品牌细条 + 深纸蓝排线（#00227A）
      ctx.fillStyle = PALETTE.blue;
      ctx.beginPath();
      ctx.rect(-14, -37, 72, 72);
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.stroke();

      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-2, -16); ctx.lineTo(44, -16);
      ctx.moveTo(-2, -5); ctx.lineTo(30, -5);
      ctx.stroke();

      ctx.strokeStyle = PALETTE.blueD;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        ctx.moveTo(-8 + k * 11, 30);
        ctx.lineTo(-1 + k * 11, 20);
      }
      ctx.stroke();
    }

    ctx.restore();
    return true;
  }

  function fxTransitions(ctx, t, cam, smoothCam, cuts, cache, penState = null, fxDefault = true) {
    if (!fxDefault) return;
    for (const cu of cuts || []) {
      if (cu.kind === 'curl' && pageCurl(ctx, t, cu.t0, cu.d, cam, smoothCam, cache)) {
        if (penState) penState.off = true;
      }
      if (cu.kind === 'erase' && eraseWipe(ctx, t, cu.t0, cu.d, cam, smoothCam, cache) && t < cu.tj) {
        if (penState) penState.off = true;
      }
    }
  }

  /* ---------------- 底部固定笔记纸字幕带（支持三画幅 + 底边 14px 品牌纸蓝细条） ---------------- */
  function drawSubBand(ctx, cache, opts = {}) {
    if (opts.nosub) return;
    const W = cache.width || W_DEFAULT;
    const H = cache.height || H_DEFAULT;
    const subTop = opts.subTop ?? cache.subTop ?? SUB_TOP;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = PALETTE.paper;
    ctx.fillRect(0, subTop, W, H - subTop);
    if (cache.paperPattern) {
      ctx.fillStyle = cache.paperPattern;
      ctx.fillRect(0, subTop, W, H - subTop);
    }
    if (cache.subLine) cache.subLine.draw(ctx, 1);
    // Jacky 品牌纸蓝 14px 底边细条
    ctx.fillStyle = PALETTE.blue;
    ctx.fillRect(0, H - BRAND_BAR_HEIGHT, W, BRAND_BAR_HEIGHT);
    ctx.restore();
  }

  /** 将超宽字幕按标点/语块均衡拆成 2 行，同时保留每段的 A/B 色块与波浪下划线。 */
  function splitSubTextTwoLines(str) {
    const chars = [...String(str || '')];
    if (chars.length <= 2) return [str];
    const mid = Math.floor(chars.length / 2);
    const punct = new Set(['，', '。', '、', '；', '：', '！', '？', ',', '.', ' ']);
    let best = -1;
    let bestDist = Infinity;
    for (let i = Math.max(2, mid - 5); i <= Math.min(chars.length - 2, mid + 5); i++) {
      if (punct.has(chars[i])) {
        const dist = Math.abs(i - mid);
        if (dist < bestDist) {
          bestDist = dist;
          best = i + 1;
        }
      }
    }
    const cut = best > 0 ? best : mid;
    const l1 = chars.slice(0, cut).join('').trim();
    const l2 = chars.slice(cut).join('').trim();
    return l2 ? [l1, l2] : [l1];
  }

  function drawSubtitle(ctx, t, tl, opts = {}) {
    if (opts.nosub) return;
    const cues = (tl && tl.cues) || [];
    const cue = typeof tl.cueAt === 'function'
      ? tl.cueAt(t)
      : cues.find((c) => t >= c.show && t < c.hide);
    if (!cue) return;

    const W = opts.width || W_DEFAULT;
    const H = opts.height || H_DEFAULT;
    const subTop = opts.subTop ?? (H > W ? 1236 : SUB_TOP);
    const bandH = H - subTop - BRAND_BAR_HEIGHT;
    const maxW = opts.maxWidth ?? Math.max(480, W - 112);
    const a = subIn(cues, cue, t, 0.08);
    const baseSize = opts.fontSize ?? (H > W ? 54 : (W < 1600 ? 56 : 64));

    const measureLine = (lineStr, fontSize) => {
      const f = hand(fontSize, 700);
      const pad = Math.round(fontSize * 0.19);
      const segs = tokenizeSubtitle(lineStr, tl.highlights, tl.emphasis);
      let tot = 0;
      for (const s of segs) {
        s.tw = tw(ctx, s.s, f);
        s.w = s.tw + (s.box ? pad * 2 : 0);
        tot += s.w;
      }
      return {segs, tot, f, pad, fontSize};
    };

    let linesData = [measureLine(cue.text, baseSize)];
    if (linesData[0].tot > maxW) {
      if (H > W || bandH >= 180) {
        const parts = splitSubTextTwoLines(cue.text);
        let fs = Math.min(baseSize, 48);
        linesData = parts.map((p) => measureLine(p, fs));
        const widest = Math.max(...linesData.map((l) => l.tot));
        if (widest > maxW) {
          fs = Math.max(36, Math.floor(fs * (maxW / widest)));
          linesData = parts.map((p) => measureLine(p, fs));
        }
      } else {
        const shrunk = Math.max(40, Math.floor(baseSize * (maxW / linesData[0].tot)));
        linesData = [measureLine(cue.text, shrunk)];
      }
    }

    const r = mulberry32((cue.id || 1) * 977 + 3);
    const centerY = opts.y ?? Math.round(subTop + bandH * 0.52);
    const lineStep = linesData.length > 1 ? Math.round(linesData[0].fontSize * 1.44) : 0;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = a;

    linesData.forEach((line, li) => {
      const y = linesData.length === 1
        ? centerY
        : Math.round(centerY + (li - (linesData.length - 1) / 2) * lineStep);
      const boxH = Math.round(line.fontSize * 1.25);
      const ulOff = Math.round(line.fontSize * 0.69);

      let x = W / 2 - line.tot / 2;
      for (const s of line.segs) {
        if (s.box) blockQuad(ctx, x + line.pad - 9, y - Math.round(boxH * 0.49), s.tw + 18, boxH, s.box, r);
        if (s.ul) underline(ctx, x + 2, x + s.w - 2, y + ulOff, r, 1, Math.max(4.5, line.fontSize * 0.095), PALETTE.orange);
        x += s.w;
      }

      x = W / 2 - line.tot / 2;
      ctx.font = line.f;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      for (const s of line.segs) {
        ctx.fillStyle = s.box ? '#FFFFFF' : PALETTE.ink;
        ctx.fillText(s.s, x + (s.box ? line.pad : 0), y + 2);
        x += s.w;
      }
    });
    ctx.restore();
  }

  /* ---------------- 芽仔动态空白面罩表情与手绘精灵绘制 ---------------- */
  function drawYazaiFace(ctx, faceName, vx, vy, vw, vh, opts = {}) {
    const t = opts.t ?? 0;
    let resolved = resolveYazaiFace(faceName || 'idle', t);
    if (resolved === 'dizzy' && Math.floor(Math.max(0, t) * 6) % 2 === 1) resolved = 'dizzy_alt';
    const grid = (opts.extraFaces && opts.extraFaces[resolved]) || YAZAI_FACES[resolved] || YAZAI_FACES.idle;
    const pal = {...YAZAI_FACE_PALETTE, ...(opts.facePalette || {})};
    const rows = grid.length;
    const cols = grid[0].length;
    const cell = Math.min(vw / cols, vh / rows);
    const ox = vx + (vw - cols * cell) * 0.5;
    const oy = vy + (vh - rows * cell) * 0.5;
    const pad = cell * 0.1;
    const rad = Math.max(0.8, cell * 0.14);

    ctx.save();
    const baseAlpha = ctx.globalAlpha;
    for (let r = 0; r < rows; r++) {
      const line = grid[r];
      for (let c = 0; c < cols; c++) {
        const ch = line[c];
        if (ch === '.') continue;
        let alpha = 1;
        if (resolved === 'awkward' && ch === 'b') {
          alpha = 0.55 + 0.45 * (Math.floor(Math.max(0, t) * 4) % 2);
        } else if (resolved === 'loading' && ch === 'd') {
          const slot = Math.floor(c / 4);
          alpha = Math.floor(Math.max(0, t) * 3) % 3 === slot ? 1 : 0.35;
        }
        ctx.globalAlpha = baseAlpha * alpha;
        ctx.fillStyle = pal[ch] || pal.e;
        const rx = ox + c * cell + pad;
        const ry = oy + r * cell + pad;
        const rw = cell - pad * 2;
        const rh = cell - pad * 2;
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') ctx.roundRect(rx, ry, rw, rh, rad);
        else ctx.rect(rx, ry, rw, rh);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function getCharacterSlot() {
    if (root && root.JACKY_CHARACTER_SLOT) return root.JACKY_CHARACTER_SLOT;
    if (typeof require === 'function') {
      try { return require('../_shared/character-slot.js'); } catch { /* ignore */ }
    }
    return null;
  }

  function resolveCharacterMode(opts = {}) {
    const slot = getCharacterSlot();
    return slot ? slot.resolveCharacterMode(opts, root) : (opts.characterMode || opts.character || 'yazai');
  }

  function drawCharacterSlot(ctx, img, poseCfg, x, y, opts = {}) {
    return drawYazaiSprite(ctx, img, poseCfg, x, y, opts);
  }

  function drawYazaiSprite(ctx, img, poseCfg, x, y, opts = {}) {
    const slot = getCharacterSlot();
    if (slot) {
      const dispatched = slot.dispatchCharacterDraw(ctx, img, poseCfg, x, y, opts, 'paper-blue-sketch');
      if (dispatched && dispatched.handled) return dispatched;
    }
    if (!img || !poseCfg) return;
    const h = opts.h ?? 360;
    const refH = poseCfg.refH || poseCfg.height || img.height || 520;
    const k = h / refH;
    const drawW = (poseCfg.width || img.width) * k;
    const drawH = (poseCfg.height || img.height) * k;
    const t = opts.t ?? 0;

    let enterS = 1;
    let enterR = 0;
    let enterA = 1;
    if (Number.isFinite(opts.enterAt)) {
      const p = P(t, opts.enterAt, opts.enterDur ?? 0.32);
      if (p <= 0) return;
      enterS = lerp(1.14, 1, outC(p));
      enterR = lerp(-0.05, 0, outBack(p, 1.35));
      enterA = clamp(p * 3);
    }

    const breathAmp = opts.breathAmp ?? 0.01;
    const breathSy = breathAmp ? 1 + breathAmp * Math.sin(2.4 * t + (opts.seed ?? 0)) : 1;
    const swayRot = opts.swayDeg ? deg(opts.swayDeg) * Math.sin(1.7 * t + (opts.seed ?? 0)) : 0;

    const ax = opts.anchor === 'foot' && poseCfg.anchors?.foot ? poseCfg.anchors.foot.x * drawW : drawW * 0.5;
    const ay = opts.anchor === 'foot' && poseCfg.anchors?.foot ? poseCfg.anchors.foot.y * drawH : drawH * 0.5;
    const sx = (opts.scaleX ?? opts.s ?? 1) * enterS;
    const sy = (opts.scaleY ?? opts.s ?? 1) * enterS * breathSy;
    const rot = (opts.r ?? 0) + enterR + swayRot;
    const alpha = (opts.a ?? 1) * enterA;
    if (alpha <= 0) return;

    // 可选在脚底追加动态手绘地面短线（sketch-ground 默认本身已内嵌地面线，也可运行时追加延长线）
    if (opts.drawGround) {
      const footY = opts.anchor === 'foot' ? y : y + (drawH - ay) * 0.96;
      const gSk = new Sk(880 + (opts.seed ?? 0)).ground(x - drawW * 0.44, x + drawW * 0.44, footY + 4, {
        w: 2.2,
        col: PALETTE.ink,
        a: 0.65 * alpha,
      });
      gSk.draw(ctx, 1);
    }

    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.scale(sx, sy);
    ctx.translate(-ax, -ay);
    ctx.drawImage(img, 0, 0, drawW, drawH);

    if (poseCfg.visor) {
      const v = poseCfg.visor;
      const vx = v.x * drawW;
      const vy = v.y * drawH;
      const vw = v.w * drawW;
      const vh = v.h * drawH;
      const vrot = deg(v.rot || 0);
      ctx.save();
      ctx.translate(vx + vw * 0.5, vy + vh * 0.5);
      if (vrot) ctx.rotate(vrot);
      drawYazaiFace(ctx, opts.face || 'idle', -vw * 0.5, -vh * 0.5, vw, vh, {
        t,
        facePalette: opts.facePalette,
        extraFaces: opts.extraFaces,
      });
      ctx.restore();
    }
    ctx.restore();
  }

  /* ---------------- 舞台一键装配 ---------------- */
  function createStage(canvas, opts = {}) {
    const preset = opts.preset
      || (opts.ratio ? getFormatPreset(opts.ratio) : null)
      || detectPresetBySize(opts.width || canvas.width, opts.height || canvas.height)
      || FORMAT_PRESETS.h;
    const W = opts.width || canvas.width || preset.w;
    const H = opts.height || canvas.height || preset.h;
    const subTop = opts.subTop ?? preset.subTop;
    const subH = opts.subH ?? (H - subTop);
    const focal = opts.focal || preset.focal;
    const safe = opts.safe || preset.safe;
    const ctx = canvas.getContext('2d');
    const paperPattern = createPaperPattern(ctx, opts.paperSeed ?? 5);
    const doodleKit = createDoodleKit(opts.doodleCount ?? 18);
    const lightCache = createLightCanvas(W, H);
    const subLine = new Sk(901).dash(-10, subTop + 3, W + 10, subTop + 3, {w: 2.6, d: 26, gp: 10});
    const penState = createPenState(W, subTop);
    const cache = {width: W, height: H, subTop, subH, focal, safe, ratio: preset.id, paperPattern, doodleKit, lightCache, subLine};

    return {
      cache,
      preset,
      width: W,
      height: H,
      subTop,
      subH,
      focal,
      safe,
      ctx,
      penState,
      resetCtx: (targetCtx = ctx) => resetCtx(targetCtx, penState),
      applyNotebookCam: (cam, dx = 0, dy = 0, targetCtx = ctx) => applyNotebookCam(targetCtx, cam, dx, dy, focal),
      renderPaper: (cam, targetCtx = ctx) => {
        targetCtx.save();
        targetCtx.setTransform(1, 0, 0, 1, 0, 0);
        targetCtx.fillStyle = PALETTE.paper;
        targetCtx.fillRect(0, 0, W, H);
        applyNotebookCam(targetCtx, cam, 0, 0, focal);
        const v = view(cam, W, H, focal);
        targetCtx.fillStyle = paperPattern;
        targetCtx.fillRect(v.x0 - 10, v.y0 - 10, v.x1 - v.x0 + 20, v.y1 - v.y0 + 20);
        targetCtx.restore();
      },
      renderDoodles: (t, smoothCam, dOpts = {}, targetCtx = ctx) => drawDoodles(targetCtx, t, smoothCam, doodleKit, {width: W, subTop, ...dOpts}),
      renderLight: (t, targetCtx = ctx) => drawLight(targetCtx, t, lightCache, W, H),
      renderPen: (t, targetCtx = ctx) => drawPenTool(targetCtx, t, penState),
      renderTransitions: (t, cam, smoothCam, cuts, fxDefault = true, targetCtx = ctx) => fxTransitions(targetCtx, t, cam, smoothCam, cuts, cache, penState, fxDefault),
      renderSubtitleBand: (sOpts = {}, targetCtx = ctx) => drawSubBand(targetCtx, cache, sOpts),
      renderSubtitle: (t, tl, sOpts = {}, targetCtx = ctx) => {
        if (sOpts.nosub) return;
        drawSubBand(targetCtx, cache, sOpts);
        drawSubtitle(targetCtx, t, tl, {width: W, height: H, subTop, ...sOpts});
      },
      writeText: (str, x, y, f, col, t, times, dur, align, pen = true, targetCtx = ctx) =>
        writeText(targetCtx, str, x, y, f, col, t, times, dur, align, pen, penState),
      tag: (str, x, y, size, p, col = PALETTE.blue, targetCtx = ctx) => tag(targetCtx, str, x, y, size, p, col),
      enText: (str, x, y, size, a, align, col, targetCtx = ctx) => enText(targetCtx, str, x, y, size, a, align, col),
      underline: (x0, x1, y, r, p, w, col, t0, targetCtx = ctx) => underline(targetCtx, x0, x1, y, r, p, w, col, t0, penState),
      highlightBand: (x0, y, w, h, p, col, seed, targetCtx = ctx) => highlightBand(targetCtx, x0, y, w, h, p, col, seed),
      drawSk: (sk, t, t0, d, targetCtx = ctx) => sk.at(targetCtx, t, t0, d, penState),
      drawScorecard: (SC, t, o, targetCtx = ctx) => drawScorecard(targetCtx, SC, t, o, penState),
      drawSpeechBubble: (o, targetCtx = ctx) => drawSpeechBubble(targetCtx, {penState, ...o}),
      drawNodeBadge: (o, targetCtx = ctx) => drawNodeBadge(targetCtx, o),
      drawSketchGear: (o, targetCtx = ctx) => drawSketchGear(targetCtx, o),
      drawBezierPacket: (o, targetCtx = ctx) => drawBezierPacket(targetCtx, o),
      drawGauge: (o, targetCtx = ctx) => drawGauge(targetCtx, o),
      drawSketchPhoto: (o, targetCtx = ctx) => drawSketchPhoto(targetCtx, {penState, ...o}),
      drawLiveNibWriting: (textOrPath, p, o = {}, targetCtx = ctx) => drawLiveNibWriting(targetCtx, textOrPath, p, o),
      drawHighlighterSweepPush: (rect, p, o = {}, targetCtx = ctx) => drawHighlighterSweepPush(targetCtx, rect, p, o),
      drawStickyTearTransition: (p, o = {}, targetCtx = ctx) => drawStickyTearTransition(targetCtx, W, H, p, o),
      yazai: (img, poseCfg, x, y, o, targetCtx = ctx) => drawYazaiSprite(targetCtx, img, poseCfg, x, y, o),
      character: (img, poseCfg, x, y, o, targetCtx = ctx) => drawYazaiSprite(targetCtx, img, poseCfg, x, y, o),
    };
  }

  
  /* ---------------- Motion Core 2.0 确定性手绘动效原语（零 Math.random / 零 strokeText） ---------------- */
  function roundNum(n, digits = 3) {
    const f = Math.pow(10, digits);
    return Math.round((Number(n) || 0) * f) / f;
  }

  /**
   * 实时钢笔尖跟踪书写（drawLiveNibWriting）：
   *  - 支持路径点集（[[x,y], ...] 或 [{x,y}, ...] 或多段路径数组）与中文/数字文本双模式
   *  - 压力线宽变化（按切向倾角与弯曲曲率确定性调制线宽）
   *  - 拐角轻过冲（转折角 > 32° 自动生成 2–5px 手绘出头笔锋）
   *  - 钢笔尖/马克笔实时跟随 + 纸面柔和投影，0.5s 内即刻落笔，完成自动抬笔
   */
  function drawLiveNibWriting(ctx, textOrPath, progress = 1, opts = {}) {
    if (!ctx) return null;
    const p = clamp(Number(progress) || 0, 0, 1);
    const tool = opts.tool || penKindForColor(opts.color || PALETTE.ink);
    const color = opts.color || PALETTE.ink;
    const baseWidth = Math.max(1.2, Number(opts.lineWidth ?? 4.2));
    const pressureAmp = clamp(Number(opts.pressureAmp ?? 0.34), 0, 0.65);
    const overshootPx = Math.max(0, Number(opts.overshoot ?? 4.5));
    const showNib = opts.showNib !== false;
    const nibScale = Number(opts.nibScale ?? 0.86);
    const t = Number(opts.t ?? p * 1.2);
    const seed = Number(opts.seed ?? 17);

    // 内部绘制真实钢笔尖 + 纸面落笔投影（本地坐标系，不污染外部 transform）
    function paintLiveNib(hx, hy, lift, inkCol) {
      if (!showNib) return;
      const al = clamp((1 - lift * 0.92) * (opts.nibAlpha ?? 1), 0, 1);
      if (al <= 0.02) return;
      const isMk = tool === 'marker';
      const ang = -0.96 + 0.045 * Math.sin(t * 9.3 + seed) + 0.12 * lift;
      const hw = isMk ? 16 : 13;

      ctx.save();
      ctx.globalAlpha *= al;
      ctx.translate(hx + 34 * lift, hy - 48 * lift);
      ctx.scale(nibScale, nibScale);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      // 笔尖近纸面投影（落笔贴纸清晰，抬笔漂远变淡）
      ctx.save();
      ctx.translate(8 + 20 * lift, 12 + 24 * lift);
      ctx.rotate(ang);
      ctx.fillStyle = `rgba(17,27,51,${(0.14 * (1 - lift * 0.55)).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(28, -hw + 2);
      ctx.lineTo(188, -hw);
      ctx.arc(188, 0, hw, -Math.PI / 2, Math.PI / 2);
      ctx.lineTo(28, hw - 2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      ctx.rotate(ang);
      ctx.strokeStyle = PALETTE.ink;

      if (isMk) {
        ctx.fillStyle = inkCol || PALETTE.orange;
        ctx.beginPath();
        ctx.moveTo(0, -3);
        ctx.lineTo(17, -9);
        ctx.lineTo(17, 9);
        ctx.lineTo(3, 5.5);
        ctx.closePath();
        ctx.fill();
        ctx.lineWidth = 2.2;
        ctx.stroke();

        ctx.fillStyle = PALETTE.white;
        ctx.beginPath();
        ctx.moveTo(17, -10);
        ctx.lineTo(38, -14);
        ctx.lineTo(38, 14);
        ctx.lineTo(17, 10);
        ctx.closePath();
        ctx.fill();
        ctx.lineWidth = 2.4;
        ctx.stroke();

        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') ctx.roundRect(38, -15, 148, 30, 6);
        else ctx.rect(38, -15, 148, 30);
        ctx.fill();
        ctx.lineWidth = 2.8;
        ctx.stroke();

        ctx.fillStyle = inkCol || PALETTE.orange;
        ctx.fillRect(74, -15, 52, 30);
        ctx.lineWidth = 2.2;
        ctx.strokeRect(74, -15, 52, 30);
      } else {
        // 钢笔尖（深墨蓝 / 纸蓝）+ 白色气孔缝 + 白握段 + Jacky 品牌纸蓝笔环
        ctx.fillStyle = inkCol === PALETTE.blue ? PALETTE.blue : PALETTE.ink;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(14, -8.5, 34, -9);
        ctx.lineTo(34, 9);
        ctx.quadraticCurveTo(14, 8.5, 0, 0);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(6, 0);
        ctx.lineTo(24, 0);
        ctx.stroke();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(26, 0, 2.2, 0, TAU);
        ctx.fill();

        ctx.strokeStyle = PALETTE.ink;
        ctx.fillStyle = PALETTE.white;
        ctx.beginPath();
        ctx.moveTo(34, -9.5);
        ctx.lineTo(72, -11.5);
        ctx.lineTo(72, 11.5);
        ctx.lineTo(34, 9.5);
        ctx.closePath();
        ctx.fill();
        ctx.lineWidth = 2.4;
        ctx.stroke();

        ctx.fillStyle = PALETTE.blue;
        ctx.fillRect(72, -12, 12, 24);
        ctx.lineWidth = 2.2;
        ctx.strokeRect(72, -12, 12, 24);

        ctx.fillStyle = PALETTE.white;
        ctx.beginPath();
        ctx.moveTo(84, -13);
        ctx.lineTo(186, -13);
        ctx.arc(186, 0, 13, -Math.PI / 2, Math.PI / 2);
        ctx.lineTo(84, 13);
        ctx.closePath();
        ctx.fill();
        ctx.lineWidth = 2.8;
        ctx.stroke();
      }

      // 落笔瞬间的湿墨微点
      if (lift < 0.25) {
        ctx.fillStyle = inkCol || PALETTE.ink;
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(2.2, baseWidth * 0.52), 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }

    // ---- 模式 A：实时手写文字（零 strokeText，采用逐字渐显 + 笔尖沿笔画轨迹书写） ----
    if (typeof textOrPath === 'string') {
      const str = String(textOrPath);
      const chars = [...str];
      if (chars.length === 0) {
        return {mode: 'text', progress: p, drawnLength: 0, totalLength: 0, headPoint: null, headAngle: 0, activeCharIndex: -1, nibActive: false, pressure: 1};
      }
      const x = Number(opts.x ?? 0);
      const y = Number(opts.y ?? 0);
      const fontSize = Math.max(18, Number(opts.fontSize ?? 56));
      const fontFamily = opts.fontFamily || '"LXGW WenKai", "Alibaba PuHuiTi", sans-serif';
      const fontWeight = opts.fontWeight ?? 700;
      const font = opts.font || `${fontWeight} ${fontSize}px ${fontFamily}`;
      const align = opts.align || 'left';
      const letterSpacing = Number(opts.letterSpacing ?? 0);

      ctx.save();
      ctx.font = font;
      const widths = chars.map((ch) => (ctx.measureText(ch)?.width || fontSize * 0.85) + letterSpacing);
      const totalW = widths.reduce((a, b) => a + b, 0) - (chars.length > 0 ? letterSpacing : 0);
      let startX = x;
      if (align === 'center') startX = x - totalW * 0.5;
      else if (align === 'right') startX = x - totalW;

      let headPoint = {x: startX, y};
      let activeCharIndex = -1;
      let pressure = 1;
      let nibActive = false;

      if (p > 0.001) {
        const totalUnits = chars.length;
        const pos = p * totalUnits;
        let cx = startX;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = color;

        for (let i = 0; i < chars.length; i++) {
          const cw = widths[i];
          const charP = clamp(pos - i, 0, 1);
          if (charP <= 0.001) {
            cx += cw;
            continue;
          }
          const ch = chars[i];
          if (charP >= 0.999) {
            // 已写完字符：清晰实心渲染（含可选下笔轻微墨感微偏）
            const jx = (hsh(seed + i * 7.1) - 0.5) * 1.4;
            const jy = (hsh(seed + i * 13.3) - 0.5) * 1.8;
            ctx.fillText(ch, cx + jx, y + jy);
          } else {
            // 正在书写中的字符：斜向书写裁切揭示 + 真实笔尖沿字框 3 笔折返走笔
            activeCharIndex = i;
            nibActive = true;
            const revealP = outC(charP);
            ctx.save();
            ctx.beginPath();
            ctx.rect(cx - 8, y - fontSize * 0.78, (cw + 16) * clamp(revealP * 1.08, 0, 1), fontSize * 1.56);
            ctx.clip();
            ctx.fillText(ch, cx, y);
            ctx.restore();

            // 模拟钢笔在汉字上的三段走笔路径（起笔横→竖折→收笔挑）
            const strokeU = charP * 3;
            const segIdx = Math.min(2, Math.floor(strokeU));
            const u = strokeU - segIdx;
            const wx = cw * 0.74;
            const wy = fontSize * 0.56;
            const left = cx + cw * 0.13;
            const top = y - wy * 0.5;
            let px = left;
            let py = top;
            if (segIdx === 0) {
              px = lerp(left, left + wx, u);
              py = top + wy * 0.12 + Math.sin(u * Math.PI) * (-4);
              pressure = 0.88 + 0.28 * Math.sin(u * Math.PI);
            } else if (segIdx === 1) {
              px = lerp(left + wx * 0.72, left + wx * 0.25, u);
              py = lerp(top + wy * 0.18, top + wy * 0.86, u);
              pressure = 1.12 + 0.18 * Math.sin(u * Math.PI);
            } else {
              px = lerp(left + wx * 0.22, left + wx * 0.94, u);
              py = lerp(top + wy * 0.56, top + wy * 0.88, u) - Math.sin(u * Math.PI) * 5;
              pressure = 0.92 + 0.30 * u;
            }
            headPoint = {x: px, y: py};
          }
          cx += cw;
        }

        // 收尾微抬笔或连笔划底线
        if (p >= 0.999) {
          headPoint = {x: startX + totalW + 6, y: y + fontSize * 0.22};
          if (opts.holdNibEnd) {
            nibActive = true;
            paintLiveNib(headPoint.x, headPoint.y, 0.35, color);
          }
        } else if (nibActive) {
          const lift = p < 0.05 ? (1 - p / 0.05) * 0.6 : (p > 0.94 ? ((p - 0.94) / 0.06) * 0.75 : 0);
          paintLiveNib(headPoint.x, headPoint.y, lift, color);
        }
      }

      ctx.restore();
      return {
        mode: 'text',
        progress: p,
        drawnLength: roundNum(totalW * p, 2),
        totalLength: roundNum(totalW, 2),
        headPoint,
        headAngle: -0.35,
        activeCharIndex,
        nibActive,
        pressure: roundNum(pressure, 3),
      };
    }

    // ---- 模式 B：实时钢笔路径描绘（含压力线宽变化 + 拐角轻过冲 + 笔尖跟随） ----
    const rawPaths = Array.isArray(textOrPath) && textOrPath.length > 0 && Array.isArray(textOrPath[0]) && (Array.isArray(textOrPath[0][0]) || (typeof textOrPath[0][0] === 'object' && textOrPath[0][0] !== null))
      ? textOrPath
      : [Array.isArray(textOrPath) ? textOrPath : []];

    const normPaths = rawPaths
      .map((pts) => pts.map((pt) => (Array.isArray(pt) ? {x: Number(pt[0]) || 0, y: Number(pt[1]) || 0} : {x: Number(pt.x) || 0, y: Number(pt.y) || 0})))
      .filter((pts) => pts.length >= 2);

    if (normPaths.length === 0) {
      return {mode: 'path', progress: p, drawnLength: 0, totalLength: 0, headPoint: null, headAngle: 0, activeCharIndex: -1, nibActive: false, pressure: 1};
    }

    let totalLength = 0;
    const pathMeta = normPaths.map((pts) => {
      const segs = [];
      let len = 0;
      for (let i = 1; i < pts.length; i++) {
        const dx = pts[i].x - pts[i - 1].x;
        const dy = pts[i].y - pts[i - 1].y;
        const d = Math.hypot(dx, dy);
        const ang = Math.atan2(dy, dx);
        segs.push({a: pts[i - 1], b: pts[i], len: d, ang});
        len += d;
      }
      totalLength += len;
      return {pts, segs, len};
    });

    const targetLen = totalLength * p;
    let accLen = 0;
    let headPoint = normPaths[0][0];
    let headAngle = pathMeta[0].segs[0].ang;
    let lastPressure = 1;

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (opts.alpha !== undefined) ctx.globalAlpha *= opts.alpha;

    for (let pi = 0; pi < pathMeta.length; pi++) {
      const pm = pathMeta[pi];
      if (accLen >= targetLen && p < 1) break;
      for (let si = 0; si < pm.segs.length; si++) {
        const seg = pm.segs[si];
        if (seg.len <= 1e-4) continue;
        const remain = targetLen - accLen;
        if (remain <= 0 && p < 1) break;
        const frac = p >= 1 ? 1 : clamp(remain / seg.len, 0, 1);
        const ex = lerp(seg.a.x, seg.b.x, frac);
        const ey = lerp(seg.a.y, seg.b.y, frac);

        // 压力线宽：下笔重、横划轻、拐角微顿
        const downBias = Math.abs(Math.sin(seg.ang));
        const wave = Math.sin((accLen / Math.max(40, totalLength)) * Math.PI * 3 + seed + si * 0.9);
        const pressure = clamp(1 + pressureAmp * (downBias * 0.55 - 0.18 + wave * 0.35), 0.65, 1.48);
        lastPressure = pressure;

        ctx.lineWidth = baseWidth * pressure;
        ctx.beginPath();
        ctx.moveTo(seg.a.x, seg.a.y);
        ctx.lineTo(ex, ey);
        ctx.stroke();

        // 拐角轻过冲：遇到锐角/直角转折且完整画过拐点时，补一段 2–5px 手绘出头笔锋
        if (overshootPx > 0 && frac >= 0.99 && si + 1 < pm.segs.length) {
          const nextSeg = pm.segs[si + 1];
          let dAng = Math.abs(nextSeg.ang - seg.ang);
          if (dAng > Math.PI) dAng = TAU - dAng;
          if (dAng > 0.56) {
            const ov = overshootPx * (0.7 + 0.45 * hsh(seed + pi * 19 + si * 7.3));
            ctx.lineWidth = baseWidth * 0.62;
            ctx.beginPath();
            ctx.moveTo(seg.b.x, seg.b.y);
            ctx.lineTo(seg.b.x + Math.cos(seg.ang) * ov, seg.b.y + Math.sin(seg.ang) * ov);
            ctx.stroke();
          }
        }

        headPoint = {x: ex, y: ey};
        headAngle = seg.ang;
        accLen += seg.len * frac;
        if (frac < 1) break;
      }
    }

    const nibActive = showNib && p > 0.005 && (p < 0.995 || Boolean(opts.holdNibEnd));
    if (nibActive) {
      const lift = p < 0.04 ? (1 - p / 0.04) * 0.55 : (p > 0.95 ? ((p - 0.95) / 0.05) * 0.85 : 0);
      paintLiveNib(headPoint.x, headPoint.y, lift, color);
    }

    ctx.restore();
    return {
      mode: 'path',
      progress: p,
      drawnLength: roundNum(Math.min(targetLen, totalLength), 2),
      totalLength: roundNum(totalLength, 2),
      headPoint,
      headAngle: roundNum(headAngle, 4),
      activeCharIndex: -1,
      nibActive,
      pressure: roundNum(lastPressure, 3),
    };
  }

  /**
   * 荧光笔斜切扫过 + 手绘箭头生长物理推走旧观点（drawHighlighterSweepPush）：
   *  - 第一相（0..0.55）：斜角平头荧光笔扫过高亮带（带上下墨边与双层微叠笔触）
   *  - 第二相（0.18..1.0）：手绘粗箭头自起点生长冲出，触碰旧观点后物理推离画面并伴随倾角旋转与冲击短线
   */
  function drawHighlighterSweepPush(ctx, rect, progress = 1, opts = {}) {
    if (!ctx || !rect) return null;
    const p = clamp(Number(progress) || 0, 0, 1);
    const rx = Number(rect.x) || 0;
    const ry = Number(rect.y) || 0;
    const rw = Math.max(10, Number(rect.w) || 260);
    const rh = Math.max(10, Number(rect.h) || 64);
    const seed = Number(opts.seed ?? 41);

    const sweepP = outC(clamp(p / 0.58, 0, 1));
    const arrowP = outC(clamp((p - 0.14) / 0.72, 0, 1));
    const pushStart = clamp(Number(opts.contactAt ?? 0.48), 0.15, 0.85);
    const contactRaw = clamp((p - pushStart) / Math.max(0.08, 1 - pushStart), 0, 1);
    const contactP = outBack(contactRaw, 1.15);
    const pushDist = Number(opts.pushDistance ?? 380);
    const dir = opts.direction === 'left' ? -1 : 1;

    ctx.save();
    // 1) 斜切平头荧光笔扫过带
    if (sweepP > 0.005) {
      const swW = rw * sweepP;
      const skew = Number(opts.skew ?? Math.min(22, rh * 0.30));
      const hlColor = opts.highlightColor || '#FFE46B';
      const hlAlpha = Number(opts.highlightAlpha ?? 0.76);

      ctx.save();
      ctx.globalAlpha *= hlAlpha;
      ctx.fillStyle = hlColor;
      ctx.beginPath();
      ctx.moveTo(rx + skew, ry + 2);
      ctx.lineTo(rx + swW + skew, ry - 1);
      ctx.lineTo(rx + swW, ry + rh + 2);
      ctx.lineTo(rx, ry + rh - 1);
      ctx.closePath();
      ctx.fill();

      // 荧光笔起止压墨重边（真实马克笔停顿墨迹）
      ctx.globalAlpha *= 0.36;
      ctx.fillStyle = opts.highlightEdge || '#F5A623';
      ctx.fillRect(rx + skew * 0.3, ry + rh - 5, Math.max(0, swW - 4), 4.5);
      ctx.restore();
    }

    // 2) 手绘粗箭头生长 + 触碰推走旧观点
    const fromPt = opts.arrowFrom || (dir > 0
      ? {x: rx + 12, y: ry + rh * 0.5}
      : {x: rx + rw - 12, y: ry + rh * 0.5});
    const toPt = opts.arrowTo || (dir > 0
      ? {x: rx + rw + 110, y: ry + rh * 0.5 - 6}
      : {x: rx - 110, y: ry + rh * 0.5 - 6});

    let tipPoint = {x: fromPt.x, y: fromPt.y};
    if (opts.drawArrow !== false && arrowP > 0.01) {
      const midX = (fromPt.x + toPt.x) * 0.5;
      const midY = (fromPt.y + toPt.y) * 0.5 + (Number(opts.arch ?? -18));
      const steps = 18;
      const pts = [];
      for (let i = 0; i <= steps; i++) {
        const u = (i / steps) * arrowP;
        const x = qb(fromPt.x, midX, toPt.x, u);
        const y = qb(fromPt.y, midY, toPt.y, u) + Math.sin(u * 14 + seed) * 1.4;
        pts.push({x, y});
      }
      tipPoint = pts[pts.length - 1];
      const prevPt = pts[Math.max(0, pts.length - 2)];
      const tipAng = Math.atan2(tipPoint.y - prevPt.y, tipPoint.x - prevPt.x);

      const arrowCol = opts.arrowColor || PALETTE.blue;
      const arrowW = Number(opts.arrowWidth ?? 6.5);

      ctx.strokeStyle = arrowCol;
      ctx.lineWidth = arrowW;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();

      // 手绘双线箭头翼（带微过冲弹开）
      const headOpen = outBack(clamp((arrowP - 0.55) / 0.45, 0, 1), 1.4);
      if (headOpen > 0.05) {
        const headLen = (Number(opts.headSize ?? 28)) * clamp(headOpen, 0.2, 1.18);
        const spread = 0.52;
        ctx.beginPath();
        ctx.moveTo(tipPoint.x - Math.cos(tipAng - spread) * headLen, tipPoint.y - Math.sin(tipAng - spread) * headLen);
        ctx.lineTo(tipPoint.x, tipPoint.y);
        ctx.lineTo(tipPoint.x - Math.cos(tipAng + spread) * headLen, tipPoint.y - Math.sin(tipAng + spread) * headLen);
        ctx.stroke();
      }

      // 物理撞击推走瞬间的手绘冲击短线（3 条纸蓝/暖橙飞线）
      if (contactRaw > 0.02 && contactRaw < 0.85) {
        const burstA = Math.sin(clamp(contactRaw / 0.85, 0, 1) * Math.PI);
        ctx.save();
        ctx.globalAlpha *= burstA;
        ctx.strokeStyle = opts.impactColor || PALETTE.orange;
        ctx.lineWidth = 3.2;
        for (let k = -1; k <= 1; k++) {
          const a = tipAng + k * 0.46;
          const r0 = 14 + contactRaw * 16;
          const r1 = r0 + 20 * burstA;
          ctx.beginPath();
          ctx.moveTo(tipPoint.x + Math.cos(a) * r0, tipPoint.y + Math.sin(a) * r0);
          ctx.lineTo(tipPoint.x + Math.cos(a) * r1, tipPoint.y + Math.sin(a) * r1);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    ctx.restore();

    const pushDx = dir * pushDist * clamp(contactP, 0, 1.15);
    const pushDy = -24 * Math.sin(contactRaw * Math.PI) + 42 * contactRaw * contactRaw;
    const pushRot = dir * (Number(opts.pushTiltRad ?? 0.26)) * contactRaw;
    const pushAlpha = clamp(1 - Math.max(0, (contactRaw - 0.55) / 0.45), 0, 1);

    return {
      sweepProgress: roundNum(sweepP, 4),
      arrowProgress: roundNum(arrowP, 4),
      tipPoint,
      contactProgress: roundNum(contactRaw, 4),
      pushDx: roundNum(pushDx, 2),
      pushDy: roundNum(pushDy, 2),
      pushRot: roundNum(pushRot, 4),
      pushAlpha: roundNum(pushAlpha, 4),
    };
  }

  /**
   * 撕便签 / 笔记本卷角翻页有动机转场（drawStickyTearTransition）：
   *  - mode: 'sticky-tear'（锯齿撕纸线 + 和纸胶带 + 纸背斜排线卷起揭开新场景）
   *  - mode: 'page-curl'  （右下角笔记本卷角翻页 + 折痕投射影 + 蓝墨纸背排线）
   *  - 可选 opts.onReveal(ctx) 回调在揭开的区域内直接绘制下一站内容
   */
  function drawStickyTearTransition(ctx, w = W_DEFAULT, h = H_DEFAULT, progress = 0, opts = {}) {
    if (!ctx) return null;
    const p = clamp(Number(progress) || 0, 0, 1);
    const mode = opts.mode === 'page-curl' ? 'page-curl' : 'sticky-tear';
    const seed = Number(opts.seed ?? 93);
    const eased = inOutC(p);

    if (p <= 0.001 || p >= 0.999) {
      return {
        mode,
        progress: p,
        tearX: p >= 0.999 ? w : 0,
        tearY: p >= 0.999 ? 0 : h,
        curlRadius: 0,
        active: false,
        revealedFraction: p >= 0.999 ? 1 : 0,
      };
    }

    ctx.save();
    if (mode === 'page-curl') {
      // 右下角向左上卷角翻页
      const ux = -0.9203;
      const uy = -0.3912;
      const proj = (q) => (q[0] - w) * ux + (q[1] - h) * uy;
      const curlRadius = 110 + 185 * p;
      const s = (proj([0, 0]) + 48) * eased;
      const rect = [[0, 0], [w, 0], [w, h], [0, h]];
      const rev = clipHalf(rect, (q) => s - proj(q));

      if (rev.length >= 3) {
        ctx.save();
        polyPath(ctx, rev);
        ctx.clip();
        if (typeof opts.onReveal === 'function') {
          opts.onReveal(ctx);
        } else {
          ctx.fillStyle = opts.revealColor || PALETTE.paper;
          ctx.fillRect(0, 0, w, h);
        }
        // 卷页投射在新页上的双层柔和折影
        const strip = (a0, a1) => clipHalf(clipHalf(rect, (q) => a1 - proj(q)), (q) => proj(q) - a0);
        ctx.fillStyle = 'rgba(17,27,51,0.08)';
        const sh1 = strip(s - 52, s);
        if (sh1.length >= 3) { polyPath(ctx, sh1); ctx.fill(); }
        ctx.fillStyle = 'rgba(17,27,51,0.09)';
        const sh2 = strip(s - 18, s);
        if (sh2.length >= 3) { polyPath(ctx, sh2); ctx.fill(); }
        ctx.restore();

        const band = clipHalf(rev, (q) => proj(q) - (s - curlRadius));
        const flap = band.map((q) => {
          const k = 2 * (s - proj(q));
          return [q[0] + k * ux, q[1] + k * uy];
        });
        if (flap.length >= 3) {
          ctx.fillStyle = 'rgba(17,27,51,0.12)';
          polyPath(ctx, flap.map(([fx, fy]) => [fx + 10, fy + 14]));
          ctx.fill();

          ctx.fillStyle = opts.backColor || PALETTE.white;
          polyPath(ctx, flap);
          ctx.fill();

          // 翻页背面手绘斜排线（墨蓝 + 纸蓝）
          ctx.save();
          polyPath(ctx, flap);
          ctx.clip();
          const nx = -uy;
          const ny = ux;
          const cx = w + ux * s;
          const cy = h + uy * s;
          ctx.strokeStyle = PALETTE.ink;
          ctx.lineWidth = 1.6;
          ctx.globalAlpha = 0.42;
          ctx.beginPath();
          for (let k = -70; k <= 70; k++) {
            const L = 18 + 26 * hsh(seed + k * 3.1);
            const bx = cx + nx * k * 16 + ux * 6;
            const by = cy + ny * k * 16 + uy * 6;
            ctx.moveTo(bx, by);
            ctx.lineTo(bx + (ux + nx * 0.42) * L, by + (uy + ny * 0.42) * L);
          }
          ctx.stroke();
          ctx.restore();

          ctx.strokeStyle = PALETTE.ink;
          ctx.lineWidth = 3.0;
          wobPath(ctx, flap, 1.3, seed);
          ctx.stroke();
        }
      }

      ctx.restore();
      return {
        mode,
        progress: p,
        tearX: roundNum(w + ux * s, 2),
        tearY: roundNum(h + uy * s, 2),
        curlRadius: roundNum(curlRadius, 2),
        active: true,
        revealedFraction: roundNum(eased, 4),
      };
    }

    // mode === 'sticky-tear'：自右上向左下撕开便签纸（锯齿边缘 + 翻卷阴影 + 和纸胶带）
    const tearX = lerp(w + 60, -140, eased);
    const tearY = lerp(h * 0.14, h * 0.92, eased);
    const steps = 40;
    const seamPts = [];
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const py = u * h;
      const jag = (hsh(seed + i * 11.7) - 0.5) * 18 + Math.sin(u * 29 + seed) * 6;
      const slant = (u - 0.5) * 140;
      seamPts.push([tearX + slant + jag, py]);
    }

    // 1) 右侧已撕开区域揭示底层新页面
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(w + 40, -10);
    for (let i = 0; i < seamPts.length; i++) ctx.lineTo(seamPts[i][0], seamPts[i][1]);
    ctx.lineTo(w + 40, h + 10);
    ctx.closePath();
    ctx.clip();
    if (typeof opts.onReveal === 'function') {
      opts.onReveal(ctx);
    } else {
      ctx.fillStyle = opts.revealColor || PALETTE.paper;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.restore();

    // 2) 撕边左侧被卷起的便签纸背条 + 撕裂毛边投影
    const flapW = 72 + 120 * Math.sin(p * Math.PI);
    ctx.save();
    ctx.fillStyle = 'rgba(17,27,51,0.13)';
    ctx.beginPath();
    ctx.moveTo(seamPts[0][0] + 10, seamPts[0][1] + 6);
    for (let i = 1; i < seamPts.length; i++) ctx.lineTo(seamPts[i][0] + 10, seamPts[i][1] + 6);
    for (let i = seamPts.length - 1; i >= 0; i--) ctx.lineTo(seamPts[i][0] - flapW + 14, seamPts[i][1] + 10);
    ctx.closePath();
    ctx.fill();

    // 便签纸淡黄/暖白翻卷背带
    ctx.fillStyle = opts.stickyColor || '#FFF6D6';
    ctx.beginPath();
    ctx.moveTo(seamPts[0][0], seamPts[0][1]);
    for (let i = 1; i < seamPts.length; i++) ctx.lineTo(seamPts[i][0], seamPts[i][1]);
    for (let i = seamPts.length - 1; i >= 0; i--) ctx.lineTo(seamPts[i][0] - flapW, seamPts[i][1]);
    ctx.closePath();
    ctx.fill();

    // 纸背纸蓝排线纹理
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = PALETTE.blue;
    ctx.globalAlpha = 0.24;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let y = -40; y < h + 40; y += 16) {
      ctx.moveTo(tearX - flapW - 90, y);
      ctx.lineTo(tearX + 90, y - 48);
    }
    ctx.stroke();
    ctx.restore();

    // 锯齿撕纸墨边 + 白色纸纤维毛刺
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 2.8;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(seamPts[0][0], seamPts[0][1]);
    for (let i = 1; i < seamPts.length; i++) ctx.lineTo(seamPts[i][0], seamPts[i][1]);
    ctx.stroke();

    // 顶部半透蓝条和纸胶带装饰（随撕页剥离）
    const tapeX = seamPts[3][0] - flapW * 0.65;
    const tapeY = 58;
    ctx.save();
    ctx.translate(tapeX, tapeY);
    ctx.rotate(-0.18 + 0.16 * eased);
    ctx.fillStyle = 'rgba(1, 56, 196, 0.22)';
    ctx.fillRect(-52, -16, 104, 32);
    ctx.strokeStyle = 'rgba(1, 56, 196, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-52, -16, 104, 32);
    ctx.restore();

    ctx.restore();
    ctx.restore();

    return {
      mode,
      progress: p,
      tearX: roundNum(tearX, 2),
      tearY: roundNum(tearY, 2),
      curlRadius: roundNum(flapW, 2),
      active: true,
      revealedFraction: roundNum(eased, 4),
    };
  }

  function getStylePhysics() {
    const lib = (root && root.JACKY_STYLE_PHYSICS) || (typeof require === "function" ? (() => { try { return require("../_shared/style-physics.js"); } catch { return null; } })() : null);
    if (!lib) return null;
    const spec = lib.getPhysicsForStyle("paper-blue-sketch");
    const bound = {spec};
    for (const k of spec.primitives) {
      if (typeof lib[k] === "function") bound[k] = lib[k];
    }
    return bound;
  }

  const api = {
    W_DEFAULT,
    H_DEFAULT,
    FOCUS,
    SUB_TOP,
    SUB_HEIGHT,
    BRAND_BAR_HEIGHT,
    FORMAT_PRESETS,
    resolveRatio,
    getFormatPreset,
    resolvePageFormat,
    applyPageFormat,
    PALETTE,
    COL_A,
    COL_B,
    FONTS,
    HIGHLIGHTS,
    TRANSITION_KINDS,
    FX_SPEC,
    YAZAI_FACE_PALETTE,
    YAZAI_FACES,
    hand,
    round,
    en,
    clamp,
    lerp,
    prog,
    P,
    deg,
    outC,
    inOutC,
    outBack,
    inQ,
    sine,
    bump,
    qb,
    mod,
    hsh,
    mulberry32,
    hex,
    mix,
    rgba,
    sway,
    shakeAt,
    createPenState,
    penKindForColor,
    penCand,
    drawPenTool,
    wob,
    curvePts,
    shakePts,
    rrPts,
    circlePts,
    rectPts,
    asterisk,
    Sk,
    planTransitions,
    fxStart,
    shotPush,
    camAt,
    fxCam,
    applyNotebookCam,
    view,
    seen,
    buildSubKeys,
    tokenizeSubtitle,
    subIn,
    resolveYazaiFace,
    clearWidthCache,
    preloadFonts,
    tw,
    text,
    resetCtx,
    seq,
    cueTimes,
    hasMark,
    MS,
    markTimes,
    charTimes,
    writeText,
    tagW,
    tag,
    enText,
    grainText,
    drawGrain,
    makeStamp,
    drawStamp,
    blockQuad,
    blockWord,
    underline,
    highlightBand,
    makeBubble,
    cardText,
    cardImg,
    cardWave,
    makeScorecard,
    drawScorecard,
    makeArrow,
    drawSpeechBubble,
    drawNodeBadge,
    drawSketchGear,
    drawBezierPacket,
    drawGauge,
    drawSketchPhoto,
    createPaperPattern,
    createDoodleKit,
    doodleMask,
    drawDoodles,
    createLightCanvas,
    drawLight,
    paintBlank,
    pageCurl,
    eraseEdge,
    eraserPos,
    eraseWipe,
    fxTransitions,
    drawSubBand,
    drawSubtitle,
    drawYazaiFace,
    drawYazaiSprite,
    drawCharacterSlot,
    resolveCharacterMode,
    drawLiveNibWriting,
    drawHighlighterSweepPush,
    drawStickyTearTransition,
    getStylePhysics,
    createStage,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.PAPER_BLUE_SKETCH = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
