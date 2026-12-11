/* 现代苹果/OS 界面波普拼贴全画布运行时引擎（library/styles/os-pop-collage/engine.js）
 * 核心能力：
 *  1) 标志性三层现代 Mac 舞台背景（完全确定性，零 Math.random()，跨序 seek 逐像素一致）：
 *     - 底图层（默认 bgMode = 'mac-canvas'；保留 'calendar' 可选）：柔和苹果浅冷灰白渐变（#F6F7FB → #ECEFF7）+ 24px Figma 画布点阵 + 角落环境微光 + 顶部 38px 磨砂 macOS 菜单栏（⌘ + 章节 App 名 + 文件/编辑/视图 + 右侧 Wi-Fi/电池/时钟胶囊）
 *     - 互动前舞台层：字幕带正上方 3D 透视银白铝合金妙控键盘（斜角底座 + 微凹键帽 + 高亮触发键下沉 +3px 并泛起苹果蓝/活力橙发光波纹环）
 *     - 景深悬浮层：左右安全外缘 4–6 枚预渲染柔焦现代矢量 App 图标，正弦缓漂，绝不压中心主屏与字幕带
 *  2) 标志性核心前景组件（代码参数化，随 t 弹入/打字/拖拽/按压动画）：
 *     - drawMacWindow：现代 macOS 圆角应用窗口（红/黄/绿三圆点交通灯 + 居中/左对齐标题栏 + 多层苹果柔和投影 + 明/暗双主题）
 *     - drawSpotlightBar：磨砂悬浮 ⌘ Space Spotlight 搜索条（放大镜图标 + 逐字打字显现 + 右侧快捷键提示）
 *     - drawSelectionBox：Figma 苹果蓝 #007AFF 选区框 + 8 枚白底蓝边空心圆锚点 + 顶部旋转柄 + 右下实时尺寸浮标
 *     - drawBubble：经典尾尖 iMessage 蓝/绿/橙实心圆角气泡，支持弹性弹入 + 三点「正在输入…」呼吸动画
 *     - drawMosaicPatch：大颗粒高彩/冷灰像素马赛克破壁衬底
 *     - drawWidgetCard：纯白 / 深石板灰 #1C2333 圆角 iOS 小组件卡 + 多层扩散柔影 + 顶部微标签
 *  3) 4 种 OS 专属转场自动轮换（planTransitions，同种不连 3 次）：
 *     - spring-zoom / sheet-slide / select-wipe / keyboard-flip
 *  4) 原生三画幅支持（h 16:9 / h43 4:3 / v34 3:4，复用 library/styles/_shared/format.js）
 *  5) 底部清爽磨砂白字幕带（顶部极细灰线 + 底边 6px 苹果蓝 #007AFF 细条 + A 蓝 / B 橙 / 重点词圆角高亮）+ ?nosub=1 整块隐藏
 *  6) OS 波普芽仔精灵与 14×10 动态像素面罩表情（支持 mode: 'keyboard' 站立 3D 键盘蹦跳踩键带柔和脚影，及 ios-widget / figma-select / peek）
 *
 * 兼容：浏览器 <script> 挂载 window.OS_POP_COLLAGE，同时支持 Node require / import 单元测试。
 */
(function (root) {
  'use strict';

  const W_DEFAULT = 1920;
  const H_DEFAULT = 1080;
  const TAU = Math.PI * 2;
  const FOCUS = Object.freeze({x: 960, y: 455});
  const SUB_TOP = 908;
  const SUB_HEIGHT = 172;
  const BRAND_BAR_HEIGHT = 6;
  const DEFAULT_BG_MODE = 'mac-canvas';
  const BG_MODES = Object.freeze(['mac-canvas', 'calendar']);

  /* ---------------- 1. 共享画幅预设（优先复用 _shared/format.js） ---------------- */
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

  function sharedFmt() {
    return (root && root.JACKY_FORMAT) || null;
  }

  const FORMAT_PRESETS = (sharedFmt() && sharedFmt().FORMAT_PRESETS) || BUILTIN_FORMAT_PRESETS;

  function resolveRatio(input) {
    const sf = sharedFmt();
    if (sf && typeof sf.resolveRatio === 'function') return sf.resolveRatio(input);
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
    const sf = sharedFmt();
    if (sf && typeof sf.resolvePageFormat === 'function') return sf.resolvePageFormat(opts);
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
    const sf = sharedFmt();
    if (sf && typeof sf.applyPageFormat === 'function') return sf.applyPageFormat(presetInput, canvasEl);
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
    }
    return preset;
  }

  /* ---------------- 2. 色板、字体与表情常量 ---------------- */
  const PALETTE = Object.freeze({
    paper: '#F7F8FA',
    white: '#FFFFFF',
    ink: '#11141C',
    cardDark: '#1C2333',
    cardDarkBorder: '#2E3A54',
    grid: '#E4E7EF',
    border: '#D1D6E2',
    blue: '#007AFF',      // 强调色 A：苹果系统蓝
    blueD: '#0051B3',
    blueL: '#E5F1FF',
    orange: '#FF6B2B',    // 强调色 B：波普活力橙
    orangeD: '#CC4710',
    orangeL: '#FFF0E6',
    green: '#34C759',     // iMessage 绿
    red: '#FF3B30',       // iOS 日历红
    yellow: '#FFD60A',
    purple: '#AF52DE',
    sprout: '#7AB826',    // 芽仔嫩芽绿
    kbTop: '#D6DBE4',
    kbBot: '#BFC6D4',
    kbKey: '#FFFFFF',
    kbSpecial: '#ADB4C2',
    muted: '#8E95A4',
    gray: '#8E95A4',
    gray2: '#C4C9D4',
    accentA: '#007AFF',
    accentB: '#FF6B2B',
    sub: '#F7F8FA',
    shadow: '#11141C',
    shadowRgba: 'rgba(17,20,28,0.14)',
  });

  const COL_A = PALETTE.blue;
  const COL_B = PALETTE.orange;

  const FONTS = Object.freeze({
    display: '-apple-system, "SF Pro Display", "PingFang SC", "Hiragino Sans GB", "Helvetica Neue", sans-serif',
    ui: '-apple-system, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", sans-serif',
    mono: '"SF Mono", "Menlo", "Monaco", "Courier New", monospace',
  });

  const disp = (s, w = 800) => `${w} ${s}px ${FONTS.display}`;
  const ui = (s, w = 600) => `${w} ${s}px ${FONTS.ui}`;
  const mono = (s, w = 600) => `${w} ${s}px ${FONTS.mono}`;

  const HIGHLIGHTS = Object.freeze({
    A: Object.freeze({bg: PALETTE.blue, fg: '#FFFFFF', textColor: PALETTE.blue}),
    B: Object.freeze({bg: PALETTE.orange, fg: '#FFFFFF', textColor: PALETTE.orange}),
    emphasis: Object.freeze({bg: PALETTE.blueL, fg: PALETTE.blueD, stroke: PALETTE.blue}),
  });

  const TRANSITION_KINDS = Object.freeze(['spring-zoom', 'sheet-slide', 'select-wipe', 'keyboard-flip']);
  const FX_SPEC = Object.freeze({
    'spring-zoom': Object.freeze([0.24, 0.56]),
    'sheet-slide': Object.freeze([0.26, 0.58]),
    'select-wipe': Object.freeze([0.24, 0.52]),
    'keyboard-flip': Object.freeze([0.22, 0.48]),
  });

  // OS 波普专属芽仔像素面罩配色：薄荷青 #5EF2D6 / 纯白 #FFFFFF / 波普橙 #FF6B2B / 苹果蓝 #007AFF
  const YAZAI_FACE_PALETTE = Object.freeze({
    e: '#5EF2D6',
    m: '#FFFFFF',
    p: '#FF6B2B',
    b: '#007AFF',
    d: '#FF6B2B',
    g: '#5EF2D6',
    s: '#FFFFFF',
    k: '#11141C',
  });

  // 14×10 动态像素面罩表情网格（14 种完整表情）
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

  const MOSAIC_PALETTES = Object.freeze({
    pop: Object.freeze(['#007AFF', '#FF6B2B', '#FFD60A', '#34C759', '#AF52DE', '#FF3B30', '#5AC8FA', '#E9EDF5', '#FFFFFF']),
    slate: Object.freeze(['#1C2333', '#2E3A54', '#4A5878', '#7582A0', '#A4AEC4', '#D4DAE6', '#B98763', '#007AFF']),
  });

  /* ---------------- 3. 确定性数学、缓动与色彩工具 ---------------- */
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, p) => a + (b - a) * p;
  const prog = (t, a, d) => (d > 0 ? clamp((t - a) / d) : (t >= a ? 1 : 0));
  const P = prog;
  const deg = (d) => (d * Math.PI) / 180;
  const outC = (p) => 1 - Math.pow(1 - clamp(p), 3);
  const inOutC = (p) => {
    const x = clamp(p);
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  };
  const outBack = (p, c1 = 1.65) => {
    const x = clamp(p);
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
  };
  const springOut = (p) => {
    const x = clamp(p);
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    return 1 - Math.exp(-7.2 * x) * Math.cos(10.5 * x);
  };
  const sine = (p) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(p));
  const bump = (p) => Math.sin(Math.PI * clamp(p));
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

  function sway(t, phase = 0, {dy = 4, dx = 0, degAmp = 1.4, freq = 1.6} = {}) {
    return {
      dx: dx ? dx * Math.cos(t * freq * 0.85 + phase) : 0,
      dy: dy * Math.sin(t * freq + phase),
      r: deg(degAmp) * Math.sin(t * freq * 0.72 + phase * 1.3),
    };
  }

  function shakeAt(t, impacts = []) {
    let dx = 0;
    let dy = 0;
    for (let i = 0; i < impacts.length; i++) {
      const [t0, amp = 6, dur = 0.22] = impacts[i];
      if (t >= t0 && t < t0 + dur) {
        const u = (t - t0) / dur;
        const decay = (1 - u) * (1 - u);
        dx += Math.sin(u * 42 + i * 3.1) * amp * decay;
        dy += Math.cos(u * 37 + i * 2.3) * amp * 0.7 * decay;
      }
    }
    return {dx, dy};
  }

  function addRoundRectPath(ctx, x, y, w, h, r) {
    const rr = clamp(r || 0, 0, Math.min(Math.abs(w), Math.abs(h)) / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  function makeOffscreen(w, h) {
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    }
    return null;
  }

  /* ---------------- 4. 字体预热与文字测量 ---------------- */
  const widthCache = new Map();
  function clearWidthCache() {
    widthCache.clear();
  }

  function tw(ctx, str, font) {
    const key = `${font}|${str}`;
    if (widthCache.has(key)) return widthCache.get(key);
    ctx.save();
    ctx.font = font;
    const w = ctx.measureText(String(str || '')).width;
    ctx.restore();
    widthCache.set(key, w);
    return w;
  }

  async function preloadFonts(sampleText = '') {
    if (typeof document === 'undefined' || !document.fonts) return;
    const txt = String(sampleText || '现代OS波普拼贴2026September');
    const specs = [
      `800 72px ${FONTS.display}`,
      `700 48px ${FONTS.display}`,
      `600 32px ${FONTS.ui}`,
      `600 22px ${FONTS.mono}`,
    ];
    try {
      await Promise.all(specs.map((f) => document.fonts.load(f, txt).catch(() => null)));
      await document.fonts.ready;
    } catch {
      /* ignore */
    }
  }

  function resetCtx(ctx) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.setLineDash([]);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }

  /* ---------------- 5. 4 种 OS 专属转场自动轮换 ---------------- */
  function planTransitions(shots = [], opts = {}) {
    const overrides = opts.overrides || {};
    const rotation = Array.isArray(opts.rotation) && opts.rotation.length ? opts.rotation : TRANSITION_KINDS;
    const minBig = opts.minBigShotSeconds ?? 1.6;
    const cuts = [];
    for (let i = 1; i < shots.length; i++) {
      const prev = shots[i - 1];
      const cur = shots[i];
      const cutIdx = i - 1;
      const prevDur = Math.max(0, (prev.end ?? cur.start ?? 0) - (prev.start ?? 0));
      const curDur = Math.max(0, (cur.end ?? (cur.start + 3)) - (cur.start ?? 0));
      const isShort = prevDur < minBig || curDur < minBig;

      let kind = overrides[cutIdx] || cur.transition || rotation[cutIdx % rotation.length];
      if (!TRANSITION_KINDS.includes(kind)) kind = rotation[cutIdx % rotation.length];

      // 短镜交界优先轻量弹性切（spring-zoom / keyboard-flip），避免整屏遮挡过久
      if (isShort && !overrides[cutIdx] && (kind === 'sheet-slide' || kind === 'select-wipe')) {
        kind = cutIdx % 2 === 0 ? 'spring-zoom' : 'keyboard-flip';
      }

      // 硬性保证同种转场绝不连用 3 次
      if (cuts.length >= 2 && cuts[cuts.length - 1].kind === kind && cuts[cuts.length - 2].kind === kind) {
        const altPool = isShort ? ['spring-zoom', 'keyboard-flip'] : rotation;
        kind = altPool.find((k) => k !== kind) || 'spring-zoom';
      }

      const [lead, dur] = FX_SPEC[kind] || [0.24, 0.52];
      const tCut = Number(cur.start ?? 0);
      const t0 = Math.max(0, tCut - lead);
      cuts.push({
        index: cutIdx,
        from: prev.id || `S${i}`,
        to: cur.id || `S${i + 1}`,
        kind,
        tCut,
        t0,
        d: dur,
        tj: t0 + dur * 0.5,
      });
    }
    return cuts;
  }

  function activeShotIndex(t, shots = []) {
    if (!Array.isArray(shots) || !shots.length) return 0;
    for (let i = shots.length - 1; i >= 0; i--) {
      if (t >= (shots[i].start ?? 0) - 1e-6) return i;
    }
    return 0;
  }

  function activeCutAt(t, cuts = []) {
    for (let i = 0; i < cuts.length; i++) {
      const cu = cuts[i];
      if (t >= cu.t0 && t <= cu.t0 + cu.d) {
        const p = clamp((t - cu.t0) / Math.max(0.001, cu.d), 0, 1);
        return {cut: cu, p};
      }
    }
    return null;
  }

  /* ---------------- 6. 舞台背景层 1：现代 Mac 点阵主屏（默认） + 可选 iOS 月历大网格 ---------------- */
  let _dotTileCache = null;
  function getDotGridTile(step = 24, dotColor = 'rgba(28, 35, 51, 0.08)', dotRadius = 1.35) {
    const key = `${step}|${dotColor}|${dotRadius}`;
    if (_dotTileCache && _dotTileCache.key === key) return _dotTileCache.canvas;
    const cv = makeOffscreen(step, step);
    if (!cv) return null;
    const tctx = cv.getContext('2d');
    if (!tctx) return null;
    tctx.fillStyle = dotColor;
    tctx.beginPath();
    tctx.arc(step * 0.5, step * 0.5, dotRadius, 0, TAU);
    tctx.fill();
    _dotTileCache = {key, canvas: cv};
    return cv;
  }

  /**
   * 顶部清爽 macOS 菜单栏（36–40px 磨砂白底 + 底部 1px 细灰线）：
   * 左侧：⌘ 符号 + 加粗当前章节 App 名（如 Inbox / Voice / Pipeline）+ 浅灰「文件  编辑  视图」
   * 右侧：极简矢量 Wi-Fi / 电池 / 时钟胶囊
   */
  function renderMacMenuBar(ctx, t, opts = {}) {
    const W = opts.width || W_DEFAULT;
    const H = opts.height || H_DEFAULT;
    const isPortrait = H > W;
    const barH = clamp(Math.round(opts.menuBarHeight ?? (isPortrait ? 38 : 34)), 30, 44);
    const appName = String(opts.appName || opts.chapter || opts.month || 'OS Pop');
    const cy = barH * 0.5;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    // 极简磨砂顶条（去掉冗余的 文件/编辑/视图、Wi-Fi、电池、时钟，只留当前工具/章节名）
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.fillRect(0, 0, W, barH);
    ctx.fillStyle = 'rgba(28, 35, 51, 0.08)';
    ctx.fillRect(0, barH - 1, W, 1);

    const padX = isPortrait ? 24 : 28;
    let curX = padX;
    const symFont = disp(isPortrait ? 18 : 17, 700);
    ctx.fillStyle = PALETTE.blue;
    ctx.font = symFont;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('⌘', curX, cy + 0.5);
    curX += tw(ctx, '⌘', symFont) + 12;

    const appFont = disp(isPortrait ? 18 : 17, 800);
    ctx.fillStyle = '#11141C';
    ctx.font = appFont;
    ctx.fillText(appName, curX, cy + 0.5);

    ctx.restore();
    return {barH};
  }

  /**
   * 默认背景：现代干净 Mac 点阵主屏（bgMode = 'mac-canvas'）
   * 柔和苹果浅冷灰白渐变（#F6F7FB → #ECEFF7）+ 极细 24px Figma 点阵（rgba(28,35,51,0.08)）+ 角落环境微光 + 顶部 macOS 菜单栏
   */
  function renderMacCanvasBg(ctx, t, opts = {}) {
    const W = opts.width || W_DEFAULT;
    const H = opts.height || H_DEFAULT;
    const subTop = opts.subTop ?? (H > W ? 1236 : SUB_TOP);
    const gridStep = Math.max(12, Math.round(opts.gridStep || 24));
    const parallax = opts.parallax ?? 0.25;
    const driftX = Math.sin(t * 0.34) * 10 * parallax;
    const driftY = Math.cos(t * 0.28) * 8 * parallax;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    // 1) 柔和苹果浅冷灰白渐变底
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, '#F6F7FB');
    bgGrad.addColorStop(0.55, '#F1F4FA');
    bgGrad.addColorStop(1, '#ECEFF7');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // 2) 角落极柔和环境微光（随时间微幅呼吸，零喧宾夺主）
    const pulse = 0.88 + 0.12 * Math.sin(t * 0.55);
    if (typeof ctx.createRadialGradient === 'function') {
      const gTopR = ctx.createRadialGradient(W * 0.88, H * 0.12, 16, W * 0.88, H * 0.12, W * 0.44);
      gTopR.addColorStop(0, `rgba(0, 122, 255, ${(0.055 * pulse).toFixed(4)})`);
      gTopR.addColorStop(1, 'rgba(0, 122, 255, 0)');
      ctx.fillStyle = gTopR;
      ctx.fillRect(0, 0, W, subTop);

      const gTopL = ctx.createRadialGradient(W * 0.10, H * 0.16, 16, W * 0.10, H * 0.16, W * 0.38);
      gTopL.addColorStop(0, `rgba(175, 82, 222, ${(0.032 * pulse).toFixed(4)})`);
      gTopL.addColorStop(1, 'rgba(175, 82, 222, 0)');
      ctx.fillStyle = gTopL;
      ctx.fillRect(0, 0, W, subTop);

      const gBotL = ctx.createRadialGradient(W * 0.18, subTop * 0.82, 16, W * 0.18, subTop * 0.82, W * 0.36);
      gBotL.addColorStop(0, `rgba(255, 107, 43, ${(0.030 * pulse).toFixed(4)})`);
      gBotL.addColorStop(1, 'rgba(255, 107, 43, 0)');
      ctx.fillStyle = gBotL;
      ctx.fillRect(0, 0, W, subTop);
    }

    // 3) 24px Figma 画布点阵（rgba(28, 35, 51, 0.08)）
    const dotColor = opts.dotColor || 'rgba(28, 35, 51, 0.08)';
    const tile = getDotGridTile(gridStep, dotColor, opts.dotRadius ?? 1.35);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, subTop);
    ctx.clip();
    if (tile && typeof ctx.createPattern === 'function') {
      const pat = ctx.createPattern(tile, 'repeat');
      if (pat) {
        ctx.translate(driftX, driftY);
        ctx.fillStyle = pat;
        ctx.fillRect(-gridStep * 2, -gridStep * 2, W + gridStep * 4, subTop + gridStep * 4);
      }
    } else {
      ctx.fillStyle = dotColor;
      const offX = mod(driftX, gridStep);
      const offY = mod(driftY, gridStep);
      for (let y = offY; y < subTop; y += gridStep) {
        for (let x = offX; x < W; x += gridStep) {
          ctx.fillRect(x - 1, y - 1, 2, 2);
        }
      }
    }
    ctx.restore();

    // 4) 顶部 macOS 菜单栏
    if (opts.menuBar !== false) {
      renderMacMenuBar(ctx, t, {
        width: W,
        height: H,
        menuBarHeight: opts.menuBarHeight,
        appName: opts.appName || opts.chapter || opts.month || 'OS Pop',
        menuItems: opts.menuItems,
        clock: opts.clock,
      });
    }

    ctx.restore();
  }

  /** 背景总调度：默认 'mac-canvas'，可选 'calendar' */
  function renderStageBg(ctx, t, opts = {}) {
    const mode = opts.bgMode || DEFAULT_BG_MODE;
    if (mode === 'calendar') {
      return renderCalendarBg(ctx, t, opts);
    }
    return renderMacCanvasBg(ctx, t, opts);
  }

  /* 可选背景：超大 iOS 月历大网格（bgMode = 'calendar' 时启用） */
  function renderCalendarBg(ctx, t, opts = {}) {
    const W = opts.width || W_DEFAULT;
    const H = opts.height || H_DEFAULT;
    const subTop = opts.subTop ?? (H > W ? 1236 : SUB_TOP);
    const isPortrait = H > W;
    const is43 = !isPortrait && W <= 1500;
    const year = opts.year !== undefined ? String(opts.year) : '2026';
    const month = opts.month !== undefined ? String(opts.month) : 'September';
    const highlightDay = opts.highlightDay ?? (isPortrait ? 7 : 20);
    const parallax = opts.parallax ?? 0.3;

    // 0.3× 缓慢确定性镜头微漂
    const driftX = Math.sin(t * 0.38) * 18 * parallax;
    const driftY = Math.cos(t * 0.31) * 14 * parallax;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    // 1) 微冷灰 Studio 底层
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, '#F8F9FB');
    bgGrad.addColorStop(0.6, '#F4F6FA');
    bgGrad.addColorStop(1, '#EDF0F6');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // 极轻苹果蓝/暖白环境漫反射光晕
    const rad1 = ctx.createRadialGradient(W * 0.84, H * 0.14, 20, W * 0.84, H * 0.14, W * 0.45);
    rad1.addColorStop(0, 'rgba(0, 122, 255, 0.045)');
    rad1.addColorStop(1, 'rgba(0, 122, 255, 0)');
    ctx.fillStyle = rad1;
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.translate(driftX, driftY);

    // 日历纸面范围：竖版满铺全幅；横版居中大纸页 + 精致轻阴影
    const sheet = isPortrait
      ? {x: -24, y: -16, w: W + 48, h: subTop + 40, insetX: 34, topBarY: 56, monthY: 146, wkY: 222, gridTop: 256, cols: 7, rows: 5}
      : is43
        ? {x: 84, y: 12, w: W - 168, h: subTop - 24, insetX: 46, topBarY: 64, monthY: 66, wkY: 120, gridTop: 150, cols: 7, rows: 5}
        : {x: 150, y: 12, w: W - 300, h: subTop - 20, insetX: 56, topBarY: 66, monthY: 68, wkY: 122, gridTop: 152, cols: 7, rows: 5};

    // 纸面底卡（横版带柔和浮起阴影，竖版无缝满铺）
    if (!isPortrait) {
      ctx.save();
      ctx.shadowColor = 'rgba(17, 20, 28, 0.08)';
      ctx.shadowBlur = 42;
      ctx.shadowOffsetY = 14;
      ctx.fillStyle = '#FFFFFF';
      addRoundRectPath(ctx, sheet.x, sheet.y, sheet.w, sheet.h, 28);
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = 'rgba(209, 214, 226, 0.72)';
      ctx.lineWidth = 1.5;
      addRoundRectPath(ctx, sheet.x, sheet.y, sheet.w, sheet.h, 28);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(sheet.x, sheet.y, sheet.w, sheet.h);
    }

    const leftX = isPortrait ? 44 : sheet.x + sheet.insetX;
    const rightX = isPortrait ? W - 44 : sheet.x + sheet.w - sheet.insetX;
    const contentW = rightX - leftX;

    // 2) 顶部 iOS 日历红字导航栏（< 2026 + 右上视图/搜索/加号极简图标）
    const navY = sheet.topBarY;
    ctx.strokeStyle = PALETTE.red;
    ctx.fillStyle = PALETTE.red;
    ctx.lineWidth = isPortrait ? 4.2 : 3.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 返回尖括号 <
    const chevX = leftX + 6;
    const chevR = isPortrait ? 13 : 11;
    ctx.beginPath();
    ctx.moveTo(chevX + chevR, navY - chevR);
    ctx.lineTo(chevX, navY);
    ctx.lineTo(chevX + chevR, navY + chevR);
    ctx.stroke();

    // 年份 2026
    ctx.font = disp(isPortrait ? 42 : 46, 700);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(year, chevX + chevR + 12, navY + 2);

    // 章节/月名：竖版独立大号左对齐（与参考图一致）；横版放在 2026 右侧或轻灰副标
    if (isPortrait) {
      ctx.fillStyle = PALETTE.ink;
      ctx.font = disp(82, 800);
      ctx.fillText(month, leftX, sheet.monthY);
    } else {
      ctx.fillStyle = 'rgba(17, 20, 28, 0.82)';
      ctx.font = disp(38, 700);
      ctx.fillText(month, leftX + 188, navY + 2);
    }

    // 右上 3 枚 iOS 极简红线图标（日历视图条 / 搜索镜 / 加号 +）
    const iconSize = isPortrait ? 18 : 15;
    // + 号
    const plusCx = rightX - 16;
    ctx.strokeStyle = PALETTE.red;
    ctx.lineWidth = isPortrait ? 3.8 : 3.2;
    ctx.beginPath();
    ctx.moveTo(plusCx - iconSize, navY);
    ctx.lineTo(plusCx + iconSize, navY);
    ctx.moveTo(plusCx, navY - iconSize);
    ctx.lineTo(plusCx, navY + iconSize);
    ctx.stroke();

    // 搜索放大镜
    const searchCx = plusCx - (isPortrait ? 86 : 74);
    const sr = isPortrait ? 14 : 11.5;
    ctx.beginPath();
    ctx.arc(searchCx - 3, navY - 3, sr, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(searchCx + sr * 0.55, navY + sr * 0.55);
    ctx.lineTo(searchCx + sr * 1.25, navY + sr * 1.25);
    ctx.stroke();

    // 日历小切图框图标
    const calCx = searchCx - (isPortrait ? 92 : 78);
    const calW = isPortrait ? 44 : 36;
    const calH = isPortrait ? 24 : 20;
    ctx.lineWidth = isPortrait ? 2.6 : 2.2;
    addRoundRectPath(ctx, calCx - calW / 2, navY - calH / 2, calW, calH, 7);
    ctx.stroke();
    for (let k = -1; k <= 1; k++) {
      ctx.beginPath();
      ctx.moveTo(calCx + k * (calW * 0.24), navY - calH / 2 + 2);
      ctx.lineTo(calCx + k * (calW * 0.24), navY + calH / 2 - 2);
      ctx.stroke();
    }

    // 3) 星期标题行 S M T W T F S
    const wkDays = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
    const colW = contentW / 7;
    ctx.fillStyle = PALETTE.muted;
    ctx.font = ui(isPortrait ? 22 : 19, 700);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let c = 0; c < 7; c++) {
      ctx.fillText(wkDays[c], leftX + colW * (c + 0.5), sheet.wkY);
    }

    // 4) 干净细灰日历网格与日期数字（1–31）
    const gridBottom = isPortrait ? subTop - 220 : subTop - 165;
    const gridH = Math.max(360, gridBottom - sheet.gridTop);
    const rowH = gridH / sheet.rows;

    ctx.strokeStyle = 'rgba(209, 214, 226, 0.72)';
    ctx.lineWidth = 1.3;
    for (let r = 0; r <= sheet.rows; r++) {
      const gy = sheet.gridTop + r * rowH;
      ctx.beginPath();
      ctx.moveTo(isPortrait ? sheet.x : leftX - 14, gy);
      ctx.lineTo(isPortrait ? sheet.x + sheet.w : rightX + 14, gy);
      ctx.stroke();
    }
    for (let c = 1; c < 7; c++) {
      const gx = leftX + c * colW;
      ctx.beginPath();
      ctx.moveTo(gx, sheet.gridTop);
      ctx.lineTo(gx, sheet.gridTop + gridH);
      ctx.stroke();
    }

    // 日期数字：克制高质感透明度，确保前景卡片与字体 480 宽清晰不打架
    const dayFontSize = isPortrait ? 38 : (is43 ? 38 : 44);
    ctx.font = disp(dayFontSize, 700);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const startOffset = isPortrait ? 2 : 0; // 竖版从周二起（像 9 月日历），横版从周日起 1..7 满排
    for (let idx = 0; idx < 35; idx++) {
      const dayNum = idx - startOffset + 1;
      if (dayNum < 1 || dayNum > 31) continue;
      const col = idx % 7;
      const row = Math.floor(idx / 7);
      const dx = leftX + colW * (col + 0.5);
      const dy = sheet.gridTop + rowH * (row + (isPortrait ? 0.34 : 0.48));
      const isHi = dayNum === highlightDay;
      ctx.fillStyle = isHi ? 'rgba(255, 59, 48, 0.80)' : 'rgba(17, 20, 28, 0.62)';
      ctx.fillText(String(dayNum), dx, dy);
    }

    ctx.restore();
    ctx.restore();
  }

  /* ---------------- 7. 舞台互动前舞台层 2：3D 透视银白铝合金苹果妙控键盘（支持语义功能大键与主屏联动光路） ---------------- */
  const KB_ROWS = Object.freeze([
    [
      {k: 'q'}, {k: 'w'}, {k: 'e'}, {k: 'r'}, {k: 't'},
      {k: 'y'}, {k: 'u'}, {k: 'i'}, {k: 'o'}, {k: 'p'},
    ],
    [
      {k: 'a'}, {k: 's'}, {k: 'd'}, {k: 'f'}, {k: 'g'},
      {k: 'h'}, {k: 'j'}, {k: 'k'}, {k: 'l'},
    ],
    [
      {k: '⇧', w: 1.45, special: true},
      {k: 'z'}, {k: 'x'}, {k: 'c'}, {k: 'v'}, {k: 'b'}, {k: 'n'}, {k: 'm'},
      {k: '⌫', w: 1.45, special: true},
    ],
    [
      {k: '123', w: 1.45, special: true},
      {k: '⌘', w: 1.1, special: true},
      {k: 'space', w: 4.95},
      {k: 'search', w: 2.5, primary: true},
    ],
  ]);

  function normalizeSemanticKeys(opts = {}) {
    const raw = opts.semanticKeys || opts.actionKeys;
    if (!Array.isArray(raw) || !raw.length) return [];
    return raw.map((item, idx) => {
      if (typeof item === 'string') {
        return {
          id: item.toLowerCase(),
          label: item,
          color: idx % 2 === 0 ? PALETTE.blue : PALETTE.orange,
          row: 3,
          w: null,
          primary: false,
          semantic: true,
        };
      }
      const label = String(item.label || item.text || item.k || item.id || `键${idx + 1}`);
      const id = String(item.id || item.keyId || item.key || label).trim().toLowerCase();
      return {
        id,
        label,
        color: item.color || (idx % 2 === 0 ? PALETTE.blue : PALETTE.orange),
        row: item.row === 1 || item.row === 2 || item.row === 3 ? item.row : 3,
        w: Number.isFinite(item.w) ? item.w : (Number.isFinite(item.span) ? item.span : null),
        primary: Boolean(item.primary),
        semantic: true,
      };
    });
  }

  function normalizeActiveKeys(activeKeys) {
    const map = new Map();
    if (!activeKeys) return map;
    const list = Array.isArray(activeKeys) ? activeKeys : [activeKeys];
    for (const item of list) {
      if (typeof item === 'string') {
        map.set(item.toLowerCase(), {strength: 1, color: PALETTE.blue, ripple: null});
      } else if (item && (item.key || item.keyId || item.id)) {
        const keyStr = String(item.key || item.keyId || item.id).toLowerCase();
        map.set(keyStr, {
          strength: clamp(item.strength ?? 1, 0, 1),
          color: item.color || PALETTE.blue,
          ripple: item.ripple ?? null,
        });
      }
    }
    return map;
  }

  /** 解析每个键盘触发事件在时刻 t 的确定性状态（按键下沉强度、提示胶囊、脉冲光路进度与主屏响应环） */
  function evalKeyboardTriggers(t, triggers = []) {
    if (!Array.isArray(triggers) || !triggers.length) return [];
    const out = [];
    for (let i = 0; i < triggers.length; i++) {
      const tr = triggers[i];
      if (!tr || !Number.isFinite(tr.at)) continue;
      const at = tr.at;
      const pulseDur = tr.pulseDur ?? 0.35;
      const holdDur = tr.holdDur ?? 0.95;
      const dt = t - at;
      if (dt < -0.04) continue;
      if (!tr.latch && dt > holdDur + 0.35) continue;

      // 按键下沉与发光强度：卡点瞬间即刻压实，随后平滑回弹（latch: true 则保持亮起）
      let press = 0;
      if (dt < 0) {
        press = clamp((dt + 0.04) / 0.04, 0, 1) * 0.55;
      } else if (dt <= 0.42) {
        press = 1;
      } else if (tr.latch) {
        press = lerp(1, 0.78, clamp((dt - 0.42) / 0.35, 0, 1));
      } else {
        press = clamp(1 - (dt - 0.42) / Math.max(0.18, holdDur - 0.32), 0, 1);
      }

      // 脉冲光路进度（0.35s 内由被踩键直达主屏 target）
      const pulseP = clamp(dt / Math.max(0.12, pulseDur), 0, 1);
      // 胶囊提示弹出与渐隐（严格遵循 holdDur，避免上一键胶囊残留干扰下一键聚焦）
      const capIn = outBack(clamp(dt / 0.22, 0, 1), 1.45);
      const capHold = Math.max(0.22, holdDur - 0.18);
      const capOut = tr.latch
        ? 1
        : clamp(1 - (dt - capHold) / 0.18, 0, 1);
      const capsuleAlpha = dt >= 0 ? clamp(dt / 0.08, 0, 1) * capOut : 0;
      // 光弧在到达主屏后柔和保留至 holdDur
      const linkAlpha = dt < 0
        ? 0
        : (dt <= pulseDur
          ? clamp(dt / 0.05, 0.25, 1)
          : (tr.latch
            ? lerp(0.82, 0.34, clamp((dt - pulseDur) / 0.60, 0, 1))
            : lerp(0.86, 0, clamp((dt - pulseDur) / Math.max(0.25, holdDur - pulseDur + 0.22), 0, 1))));
      // 主屏 target 到达冲击环
      const arrivalP = clamp((dt - pulseDur * 0.72) / 0.42, 0, 1);
      const rippleP = clamp(dt / 0.62, 0.08, 1);

      out.push({
        index: i,
        at,
        dt,
        keyId: String(tr.keyId || tr.key || 'search').trim().toLowerCase(),
        label: tr.label || null,
        color: tr.color || PALETTE.blue,
        target: tr.target || null,
        curveBias: tr.curveBias,
        sourceSide: tr.sourceSide || 'center',
        capsuleSide: tr.capsuleSide || 'auto',
        latch: Boolean(tr.latch),
        press: clamp(press, 0, 1),
        pulseP,
        capsuleScale: capIn,
        capsuleAlpha,
        linkAlpha,
        arrivalP,
        rippleP,
      });
    }
    return out;
  }

  /** 计算 3D 透视妙控键盘的共享几何与每个按键的归一化网格（支持语义功能大键与芽仔踩键定位共用） */
  function getKeyboardGeometry(opts = {}) {
    const W = opts.width || W_DEFAULT;
    const H = opts.height || H_DEFAULT;
    const subTop = opts.subTop ?? (H > W ? 1236 : SUB_TOP);
    const isPortrait = H > W;
    const is43 = !isPortrait && W <= 1500;
    // 压平键盘倾角与高度，把上方更大空间让度给主演示区；前排语义大键作为清晰舞台按钮，后排做柔和磨砂底座
    const kbH = opts.heightPx ?? (isPortrait ? 156 : 128);
    const lipH = opts.lipHeight ?? (isPortrait ? 10 : 9);
    const botY = opts.bottomY ?? (subTop - (isPortrait ? 18 : 14));
    const topY = botY - kbH;
    const botW = opts.bottomWidth ?? (isPortrait ? W * 0.92 : (is43 ? W * 0.88 : W * 0.82));
    const topW = botW * (isPortrait ? 0.81 : 0.85);
    const cx = W * 0.5;

    const proj = (u, v) => {
      const vp = Math.pow(clamp(v, 0, 1), 1.18);
      const rowW = lerp(topW, botW, vp);
      return {
        x: cx + (u - 0.5) * rowW,
        y: lerp(topY, botY, vp),
        scale: lerp(topW / botW, 1, vp),
      };
    };

    const semKeys = normalizeSemanticKeys(opts);
    const hasSemantic = semKeys.length > 0;
    const semByRow = {1: [], 2: [], 3: []};
    for (const sk of semKeys) semByRow[sk.row].push(sk);

    // 构造 4 行布局：保留清爽 QWERTY 极简键帽底纹，并将声明的 2–4 个语义功能大键整齐排入前排/中排功能区
    const builtRows = KB_ROWS.map((row, rIdx) => {
      if (rIdx === 3 && semByRow[3].length > 0) {
        const list = semByRow[3];
        const leftMod = list.length <= 3 ? [{k: '⌘', w: 1.05, special: true}] : [];
        const remUnits = 10.0 - leftMod.reduce((s, it) => s + it.w, 0);
        const explicitW = list.reduce((s, it) => s + (it.w || 0), 0);
        const autoCount = list.filter((it) => !it.w).length;
        const autoW = autoCount > 0 ? Math.max(1.8, (remUnits - explicitW) / autoCount) : 2.2;
        return [
          ...leftMod,
          ...list.map((sk) => ({
            k: sk.label,
            keyId: sk.id,
            w: sk.w || autoW,
            semantic: true,
            color: sk.color,
            primary: sk.primary,
          })),
        ];
      }
      if ((rIdx === 1 || rIdx === 2) && semByRow[rIdx].length > 0) {
        // 中排混排语义大键：保留左侧极简字母键，右侧替换为语义功能大键
        const list = semByRow[rIdx];
        const semTotalW = list.reduce((s, sk) => s + (sk.w || 2.2), 0);
        const keep = [];
        let accW = 0;
        const maxLeftW = Math.max(2.2, 9.6 - semTotalW);
        for (const it of row) {
          const iw = it.w || 1;
          if (accW + iw <= maxLeftW) {
            keep.push(it);
            accW += iw;
          }
        }
        return [
          ...keep,
          ...list.map((sk) => ({
            k: sk.label,
            keyId: sk.id,
            w: sk.w || 2.2,
            semantic: true,
            color: sk.color,
            primary: sk.primary,
          })),
        ];
      }
      return row;
    });

    const padU = 0.022;
    const padV = 0.052;
    const rowGapV = 0.038;
    const usableV = 1 - padV * 2 - rowGapV * 3;
    // 前排语义功能大键占主导高度（舞台核心按钮），后排 3 行压缩成极浅磨砂舞台台面
    const rowWeights = (hasSemantic && semByRow[3].length > 0)
      ? [0.12, 0.14, 0.17, 0.57]
      : [0.25, 0.25, 0.25, 0.25];

    const keys = [];
    let curV = padV;
    builtRows.forEach((row, rIdx) => {
      const rH = usableV * rowWeights[rIdx];
      const v0 = curV;
      const v1 = v0 + rH;
      curV = v1 + rowGapV;

      const totalUnits = row.reduce((s, item) => s + (item.w || 1), 0);
      const rowInset = (rIdx === 1 && semByRow[1].length === 0) ? 0.045 : 0;
      const availU = 1 - (padU + rowInset) * 2;
      const gapU = (rIdx === 3 && semByRow[3].length > 0) ? 0.014 : 0.012;
      const unitU = (availU - gapU * (row.length - 1)) / totalUnits;
      let curU = padU + rowInset;

      for (const item of row) {
        const wU = (item.w || 1) * unitU;
        const u0 = curU;
        const u1 = curU + wU;
        curU = u1 + gapU;
        keys.push({
          ...item,
          keyId: (item.keyId || item.k).toLowerCase(),
          row: rIdx,
          u0,
          u1,
          v0,
          v1,
        });
      }
    });

    return {W, H, subTop, isPortrait, is43, kbH, lipH, botY, topY, botW, topW, cx, proj, keys, hasSemantic};
  }

  /** 返回指定按键在 3D 键盘表面的精确落点（供芽仔踩键定位、光路起点与波纹同步） */
  function getKeyboardKeyPoint(keyName, opts = {}) {
    const geo = getKeyboardGeometry(opts);
    const needle = String(keyName || 'space').trim().toLowerCase();
    const isPrimaryAlias = needle === 'enter' || needle === 'return' || needle === '确认' || needle === 'confirm' || needle === 'search';
    const hit = geo.keys.find((it) => it.keyId === needle || String(it.k).trim().toLowerCase() === needle)
      || (isPrimaryAlias ? geo.keys.find((it) => it.primary || (it.semantic && it.row === 3)) : null)
      || geo.keys.find((it) => it.semantic)
      || geo.keys.find((it) => it.keyId === 'space')
      || geo.keys[0];
    const uMid = (hit.u0 + hit.u1) * 0.5;
    const vMid = (hit.v0 + hit.v1) * 0.54;
    // 语义功能大键（尤其前排 Row 3）提供靠上的芽仔落脚点 footY，确保芽仔双脚踩在键帽上沿而不遮挡下方中文语义字！
    const vFoot = hit.semantic
      ? (hit.v0 + (hit.v1 - hit.v0) * (hit.row === 3 ? 0.22 : 0.34))
      : vMid;
    const pMid = geo.proj(uMid, vMid);
    const pFoot = geo.proj(uMid, vFoot);
    const pL = geo.proj(hit.u0, vMid);
    const pR = geo.proj(hit.u1, vMid);
    const pT = geo.proj(uMid, hit.v0);
    const pB = geo.proj(uMid, hit.v1);
    return {
      key: hit.keyId,
      label: hit.k,
      semantic: Boolean(hit.semantic),
      row: hit.row,
      color: hit.color || PALETTE.blue,
      x: pMid.x,
      y: pMid.y,
      footX: pFoot.x,
      footY: pFoot.y,
      topEdgeY: pT.y,
      w: Math.abs(pR.x - pL.x),
      h: Math.abs(pB.y - pT.y),
      scale: pMid.scale,
      u: uMid,
      v: vMid,
      topY: geo.topY,
      botY: geo.botY,
    };
  }

  /**
   * 渲染键盘触发事件的前景叠加层（键帽上方提示胶囊 + 苹果蓝/活力橙虚线脉冲光弧 + 主屏到达光环）。
   * 建议在前景 Mac 窗口与芽仔绘完后调用（stage.renderKeyboardTriggers），以确保光弧与提示胶囊不被窗口或芽仔遮挡。
   */
  function renderKeyboardTriggers(ctx, t, opts = {}) {
    const states = evalKeyboardTriggers(t, opts.triggers);
    if (!states.length) return [];
    const W = opts.width || W_DEFAULT;
    const H = opts.height || H_DEFAULT;
    const isPortrait = H > W;
    const drawn = [];

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    for (const st of states) {
      const kPt = getKeyboardKeyPoint(st.keyId, opts);
      const col = st.color || kPt.color || PALETTE.blue;
      const sxOff = st.sourceSide === 'left'
        ? -kPt.w * 0.32
        : (st.sourceSide === 'right' ? kPt.w * 0.32 : 0);
      const sx = kPt.x + sxOff;
      const sy = kPt.topEdgeY + 4 + st.press * 3.8;

      // 1) 因果联动虚线脉冲光弧：由被踩亮的语义键直连上方 Mac 主屏目标 target: {x, y}
      if (st.target && Number.isFinite(st.target.x) && Number.isFinite(st.target.y) && st.linkAlpha > 0.01) {
        const tx = st.target.x;
        const ty = st.target.y;
        const dx = tx - sx;
        const dy = ty - sy;
        const autoBias = Math.abs(dx) < 90
          ? (sx > W * 0.5 ? -92 : 92)
          : clamp(-dx * 0.18, -110, 110);
        const curveBias = Number.isFinite(st.curveBias) ? st.curveBias : autoBias;
        const cpx = (sx + tx) * 0.5 + curveBias;
        const cpy = Math.min(sy, ty) + Math.abs(dy) * 0.24 - 36;

        const qPt = (u) => {
          const iu = 1 - u;
          return {
            x: iu * iu * sx + 2 * iu * u * cpx + u * u * tx,
            y: iu * iu * sy + 2 * iu * u * cpy + u * u * ty,
          };
        };

        const headU = outC(st.pulseP);
        const steps = 28;
        const maxStep = Math.max(1, Math.round(steps * headU));

        ctx.save();
        ctx.globalAlpha = st.linkAlpha;
        // 柔和发光底轨
        ctx.strokeStyle = col;
        ctx.lineWidth = 6.5;
        ctx.lineCap = 'round';
        ctx.globalAlpha = st.linkAlpha * 0.22;
        ctx.beginPath();
        for (let s = 0; s <= maxStep; s++) {
          const p = qPt((s / steps));
          if (s === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();

        // 干净克制的细虚线主脉冲弧
        ctx.globalAlpha = st.linkAlpha * 0.92;
        ctx.strokeStyle = col;
        ctx.lineWidth = 3.0;
        ctx.setLineDash([11, 8]);
        ctx.lineDashOffset = -t * 58;
        ctx.shadowColor = col;
        ctx.shadowBlur = 10;
        ctx.beginPath();
        for (let s = 0; s <= maxStep; s++) {
          const p = qPt((s / steps));
          if (s === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
        ctx.setLineDash([]);

        // 起点锚点（语义键顶缘）
        ctx.shadowBlur = 8;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(sx, sy, 5.5, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(sx, sy, 2.5, 0, TAU);
        ctx.fill();

        // 上冲光点（脉冲行进中明显高亮，抵达后柔和并入目标环）
        if (st.pulseP < 1.0 || st.dt <= 0.48) {
          const hp = qPt(headU);
          const dotAlpha = st.pulseP < 1 ? 1 : clamp(1 - (st.dt - 0.35) / 0.16, 0, 1);
          ctx.globalAlpha = dotAlpha;
          ctx.shadowColor = col;
          ctx.shadowBlur = 18;
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(hp.x, hp.y, 10.5, 0, TAU);
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.arc(hp.x, hp.y, 5.2, 0, TAU);
          ctx.fill();
        }

        // 目标点主屏响应环（抵达 target 时瞬间点亮主屏响应）
        if (st.arrivalP > 0.01) {
          const ap = st.arrivalP;
          const r1 = lerp(10, 44, outC(ap));
          const ringA = clamp((1 - ap) * 0.92, 0, 0.92);
          ctx.shadowColor = col;
          ctx.shadowBlur = 14;
          if (ringA > 0.02) {
            ctx.globalAlpha = ringA;
            ctx.strokeStyle = col;
            ctx.lineWidth = 3.5;
            ctx.beginPath();
            ctx.arc(tx, ty, r1, 0, TAU);
            ctx.stroke();

            ctx.globalAlpha = ringA * 0.45;
            ctx.lineWidth = 2.0;
            ctx.beginPath();
            ctx.arc(tx, ty, r1 * 1.45, 0, TAU);
            ctx.stroke();
          }
          // 稳定目标锁定小点
          ctx.globalAlpha = st.linkAlpha;
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(tx, ty, 6.5, 0, TAU);
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.arc(tx, ty, 3.0, 0, TAU);
          ctx.fill();
        }
        ctx.restore();
      }

      // 2) 键帽上方弹出精致短提示胶囊（如 ⌘ 捕获 / 🎙 口喷 / ↵ 确认）
      const capLabel = st.label || kPt.label;
      if (capLabel && st.capsuleAlpha > 0.01) {
        const fs = isPortrait ? 24 : 23;
        ctx.save();
        ctx.font = disp(fs, 800);
        const textW = ctx.measureText(capLabel).width;
        const padX = 18;
        const pillW = Math.max(96, textW + padX * 2);
        const pillH = isPortrait ? 44 : 42;
        const liftY = lerp(8, 22, clamp(st.capsuleScale, 0, 1.15));
        // 若传入 target 且目标偏向一侧，胶囊略向安全空侧微移避让芽仔双脚
        let cxPill = kPt.x;
        if (st.capsuleSide === 'left') cxPill -= kPt.w * 0.28;
        else if (st.capsuleSide === 'right') cxPill += kPt.w * 0.28;
        cxPill = clamp(cxPill, pillW * 0.5 + 18, W - pillW * 0.5 - 18);
        const cyPill = kPt.topEdgeY - liftY - pillH * 0.5;

        ctx.globalAlpha = st.capsuleAlpha;
        ctx.translate(cxPill, cyPill);
        const sc = clamp(st.capsuleScale, 0.5, 1.12);
        ctx.scale(sc, sc);

        ctx.shadowColor = col === PALETTE.orange
          ? 'rgba(255, 107, 43, 0.38)'
          : (col === PALETTE.green ? 'rgba(52, 199, 89, 0.36)' : 'rgba(0, 122, 255, 0.38)');
        ctx.shadowBlur = 16;
        ctx.shadowOffsetY = 6;

        ctx.fillStyle = col;
        addRoundRectPath(ctx, -pillW * 0.5, -pillH * 0.5, pillW, pillH, pillH * 0.5);
        ctx.fill();

        // 胶囊底部小三角尖角指向按键
        ctx.shadowColor = 'transparent';
        ctx.beginPath();
        ctx.moveTo(-7, pillH * 0.5 - 1);
        ctx.lineTo(7, pillH * 0.5 - 1);
        ctx.lineTo(0, pillH * 0.5 + 7);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.lineWidth = 1.5;
        addRoundRectPath(ctx, -pillW * 0.5, -pillH * 0.5, pillW, pillH, pillH * 0.5);
        ctx.stroke();

        ctx.fillStyle = '#FFFFFF';
        ctx.font = disp(fs, 800);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(capLabel, 0, 1);
        ctx.restore();
      }

      drawn.push({keyId: st.keyId, label: capLabel, press: st.press, pulseP: st.pulseP});
    }

    ctx.restore();
    return drawn;
  }

  function renderPerspectiveKeyboard(ctx, t, opts = {}) {
    const geo = getKeyboardGeometry(opts);
    const {W, H, isPortrait, kbH, lipH, botY, topY, proj, keys, hasSemantic} = geo;
    const primaryLabel = String(opts.primaryLabel || 'search');
    const activeMap = normalizeActiveKeys(opts.activeKeys);

    // 合并 declarative triggers 到 activeMap（踩中语义键立刻同步下沉、亮起并激发双波纹环）
    const triggerStates = evalKeyboardTriggers(t, opts.triggers);
    for (const tr of triggerStates) {
      const prev = activeMap.get(tr.keyId);
      if (!prev || tr.press >= prev.strength) {
        activeMap.set(tr.keyId, {
          strength: tr.press,
          color: tr.color,
          ripple: tr.rippleP,
        });
      }
    }

    // 若未显式指定按键或触发器，按时间做克制的 1 键偶发轻点反馈（完全确定性）
    if (!opts.activeKeys && !triggerStates.length && opts.autoTap !== false && !hasSemantic) {
      const cycle = ['s', 'e', 'a', 'r', 'c', 'h', 'search'];
      const slot = Math.floor(t * 1.15);
      const local = (t * 1.15) - slot;
      if (local < 0.36) {
        const key = cycle[slot % cycle.length];
        const strength = bump(local / 0.36);
        activeMap.set(key, {
          strength,
          color: key === 'search' ? PALETTE.orange : PALETTE.blue,
          ripple: clamp(local / 0.36, 0, 1),
        });
      }
    }

    const drawQuadPts = (p00, p10, p11, p01, fill, stroke, radius = 0) => {
      ctx.beginPath();
      if (radius > 0.5) {
        const pts = [p00, p10, p11, p01];
        for (let i = 0; i < 4; i++) {
          const prev = pts[(i + 3) % 4];
          const cur = pts[i];
          const next = pts[(i + 1) % 4];
          const d1 = Math.hypot(prev.x - cur.x, prev.y - cur.y);
          const d2 = Math.hypot(next.x - cur.x, next.y - cur.y);
          const r = Math.min(radius, d1 * 0.34, d2 * 0.34);
          const ax = cur.x + ((prev.x - cur.x) / Math.max(1e-4, d1)) * r;
          const ay = cur.y + ((prev.y - cur.y) / Math.max(1e-4, d1)) * r;
          const bx = cur.x + ((next.x - cur.x) / Math.max(1e-4, d2)) * r;
          const by = cur.y + ((next.y - cur.y) / Math.max(1e-4, d2)) * r;
          if (i === 0) ctx.moveTo(ax, ay);
          else ctx.lineTo(ax, ay);
          ctx.quadraticCurveTo(cur.x, cur.y, bx, by);
        }
        ctx.closePath();
      } else {
        ctx.moveTo(p00.x, p00.y);
        ctx.lineTo(p10.x, p10.y);
        ctx.lineTo(p11.x, p11.y);
        ctx.lineTo(p01.x, p01.y);
        ctx.closePath();
      }
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.stroke();
      }
      return {p00, p10, p11, p01};
    };

    const drawQuad = (u0, v0, u1, v1, fill, stroke, radius = 0, dyPx = 0) => {
      const p00 = proj(u0, v0);
      const p10 = proj(u1, v0);
      const p11 = proj(u1, v1);
      const p01 = proj(u0, v1);
      if (dyPx) {
        p00.y += dyPx;
        p10.y += dyPx;
        p11.y += dyPx;
        p01.y += dyPx;
      }
      return drawQuadPts(p00, p10, p11, p01, fill, stroke, radius);
    };

    const tintStopsForColor = (col) => {
      if (col === PALETTE.orange) return {top: '#FFF8F4', mid: '#FFF1EA', bot: '#FFE4D6', rim: 'rgba(255, 107, 43, 0.44)', skirt: 'rgba(204, 71, 16, 0.34)'};
      if (col === PALETTE.green) return {top: '#F4FCF6', mid: '#EAF9EE', bot: '#D7F3DF', rim: 'rgba(52, 199, 89, 0.44)', skirt: 'rgba(30, 158, 67, 0.34)'};
      if (col === PALETTE.purple) return {top: '#FAF5FE', mid: '#F3E9FD', bot: '#E7D5FA', rim: 'rgba(175, 82, 222, 0.42)', skirt: 'rgba(130, 56, 172, 0.34)'};
      return {top: '#F5FAFF', mid: '#EDF5FF', bot: '#DDECFD', rim: 'rgba(0, 122, 255, 0.40)', skirt: 'rgba(0, 92, 196, 0.32)'};
    };

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    // 1) 3D 银白铝合金苹果妙控键盘斜角底座与底部厚度唇边 + Studio 扩散投影
    const bl = proj(0, 1);
    const br = proj(1, 1);
    const tl = proj(0, 0);
    const tr = proj(1, 0);

    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.20)';
    ctx.shadowBlur = 32;
    ctx.shadowOffsetY = 14;
    const lipGrad = ctx.createLinearGradient(0, botY - 4, 0, botY + lipH);
    lipGrad.addColorStop(0, '#CFD5E2');
    lipGrad.addColorStop(0.55, '#B2BACB');
    lipGrad.addColorStop(1, '#98A2B8');
    drawQuadPts(
      {x: tl.x, y: tl.y + 4},
      {x: tr.x, y: tr.y + 4},
      {x: br.x, y: br.y + lipH},
      {x: bl.x, y: bl.y + lipH},
      lipGrad,
      null,
      14,
    );
    ctx.restore();

    // 铝合金顶面板（银白微拉丝渐变）
    const deckGrad = ctx.createLinearGradient(0, topY, 0, botY);
    deckGrad.addColorStop(0, '#F1F4FA');
    deckGrad.addColorStop(0.45, '#E3E8F2');
    deckGrad.addColorStop(1, '#D2D8E6');
    drawQuad(0, 0, 1, 1, deckGrad, null, 14);

    // 铝合金斜角边高光与外轮廓描边
    ctx.lineWidth = 1.6;
    drawQuad(0, 0, 1, 1, null, 'rgba(148, 158, 178, 0.58)', 14);

    // 顶部及前唇高光反光线（强化苹果铝材切角质感）
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.86)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(tl.x + 14, tl.y + 1.5);
    ctx.lineTo(tr.x - 14, tr.y + 1.5);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.62)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(bl.x + 14, bl.y - 1);
    ctx.lineTo(br.x - 14, br.y - 1);
    ctx.stroke();

    // 内凹键槽托盘底色
    drawQuad(0.016, 0.036, 0.984, 0.962, 'rgba(136, 146, 168, 0.17)', 'rgba(136, 146, 168, 0.22)', 10);

    // 收集触发键波纹，等键帽绘完后叠加在表面以免被邻键遮挡
    const ripples = [];

    // 2) 4 行透视微凹键帽（普通极简 QWERTY + 醒目语义功能大键）
    for (const item of keys) {
      const hit = activeMap.get(item.keyId)
        || (item.semantic ? activeMap.get(String(item.k).trim().toLowerCase()) : null)
        || (item.primary ? (activeMap.get(primaryLabel.toLowerCase()) || activeMap.get('enter') || activeMap.get('return') || activeMap.get('确认') || activeMap.get('confirm')) : null);
      const press = hit ? hit.strength : 0;
      const pressPx = press * (item.semantic ? 4.4 : 3.4);

      const baseAccent = item.color || PALETTE.blue;
      const activeCol = (hit && hit.color) || baseAccent;
      const tint = item.semantic ? tintStopsForColor(baseAccent) : null;

      // 后排非语义键做极浅磨砂舞台底纹（不印密密麻麻的 QWERTY 字母，消除视觉干扰）
      const isFrostedRear = hasSemantic && !item.semantic && item.row < 3;
      if (isFrostedRear) {
        drawQuad(item.u0, item.v0, item.u1, item.v1, 'rgba(255, 255, 255, 0.38)', 'rgba(205, 214, 232, 0.32)', 5.5, 0);
        continue;
      }

      // 键帽底座立体阴影裙边（下沉时变薄）
      const skirtPx = Math.max(0.6, (item.semantic ? 4.4 : 3.6) - press * 3.2);
      const skirtCol = (item.primary || press > 0.12)
        ? (activeCol === PALETTE.orange
          ? 'rgba(204, 71, 16, 0.56)'
          : (activeCol === PALETTE.green ? 'rgba(24, 142, 58, 0.54)' : 'rgba(0, 81, 179, 0.54)'))
        : (item.semantic ? tint.skirt : 'rgba(100, 110, 130, 0.36)');
      drawQuad(item.u0, item.v0, item.u1, item.v1, skirtCol, null, item.semantic ? 9 : 7.5, pressPx + skirtPx);

      // 键帽顶面（微凹苹果妙控键帽渐变）
      const pTop = proj((item.u0 + item.u1) * 0.5, item.v0);
      const pBot = proj((item.u0 + item.u1) * 0.5, item.v1);
      let fillCol;
      let txtCol = hasSemantic && !item.semantic ? '#6A748A' : '#1B202C';

      if (item.primary || press > 0.08) {
        const g = ctx.createLinearGradient(0, pTop.y + pressPx, 0, pBot.y + pressPx);
        if (activeCol === PALETTE.orange) {
          g.addColorStop(0, '#FF864C');
          g.addColorStop(1, '#FF6B2B');
        } else if (activeCol === PALETTE.green) {
          g.addColorStop(0, '#4ED970');
          g.addColorStop(1, '#28B84B');
        } else if (activeCol === PALETTE.purple) {
          g.addColorStop(0, '#C56BF0');
          g.addColorStop(1, '#AF52DE');
        } else {
          g.addColorStop(0, '#3399FF');
          g.addColorStop(1, '#007AFF');
        }
        fillCol = g;
        txtCol = '#FFFFFF';
      } else if (item.semantic) {
        const g = ctx.createLinearGradient(0, pTop.y, 0, pBot.y);
        g.addColorStop(0, tint.top);
        g.addColorStop(0.55, tint.mid);
        g.addColorStop(1, tint.bot);
        fillCol = g;
        txtCol = '#141926';
      } else {
        const g = ctx.createLinearGradient(0, pTop.y, 0, pBot.y);
        if (item.special) {
          g.addColorStop(0, '#D7DCE8');
          g.addColorStop(0.55, '#CCD2E0');
          g.addColorStop(1, '#C2C9D9');
        } else {
          g.addColorStop(0, '#FFFFFF');
          g.addColorStop(0.55, '#F8FAFD');
          g.addColorStop(1, '#EEF1F8');
        }
        fillCol = g;
      }

      if (press > 0.10) {
        ctx.save();
        ctx.shadowColor = activeCol === PALETTE.orange
          ? 'rgba(255, 107, 43, 0.66)'
          : (activeCol === PALETTE.green ? 'rgba(52, 199, 89, 0.62)' : 'rgba(0, 122, 255, 0.66)');
        ctx.shadowBlur = (item.semantic ? 24 : 18) * press;
        ctx.lineWidth = item.semantic ? 2.0 : 1.2;
        drawQuad(item.u0, item.v0, item.u1, item.v1, fillCol, 'rgba(255,255,255,0.78)', item.semantic ? 9 : 7.5, pressPx);
        ctx.restore();
      } else {
        ctx.lineWidth = item.semantic ? 1.8 : 1.0;
        const strokeCol = item.semantic ? tint.rim : 'rgba(255, 255, 255, 0.85)';
        drawQuad(item.u0, item.v0, item.u1, item.v1, fillCol, strokeCol, item.semantic ? 9 : 7.5, pressPx);
        // 微凹键帽内缘浅压影
        drawQuad(
          item.u0 + 0.005, item.v0 + 0.012,
          item.u1 - 0.005, item.v1 - 0.018,
          'rgba(180, 190, 210, 0.10)',
          null,
          5,
          pressPx,
        );
      }

      // 语义功能大键左上角精致 Mac 指示灯小圆点
      if (item.semantic) {
        const led = proj(item.u0 + (item.u1 - item.u0) * 0.075, item.v0 + (item.v1 - item.v0) * 0.28);
        ctx.save();
        ctx.fillStyle = (press > 0.08 || item.primary) ? '#FFFFFF' : baseAccent;
        ctx.globalAlpha = (press > 0.08 || item.primary) ? 0.92 : 0.85;
        ctx.beginPath();
        ctx.arc(led.x, led.y + pressPx, isPortrait ? 4.2 : 4.0, 0, TAU);
        ctx.fill();
        ctx.restore();
      }

      // 透视按键文字（语义功能大键文字略靠前排中下，确保芽仔踩在键帽上沿时不遮挡中文语义！）
      const labelV = item.semantic
        ? (item.v0 + (item.v1 - item.v0) * (item.row === 3 ? 0.58 : 0.56))
        : (item.v0 + item.v1) * 0.52;
      const center = proj((item.u0 + item.u1) * 0.5, labelV);
      center.y += pressPx;
      const displayTxt = (item.primary && !item.semantic) ? primaryLabel : item.k;
      let baseFs;
      if (item.semantic) {
        const len = displayTxt.length;
        baseFs = isPortrait
          ? (len >= 6 ? 24 : 28)
          : (len >= 6 ? 23 : 26);
      } else {
        baseFs = item.k.length > 2 ? (isPortrait ? 20 : 18) : (isPortrait ? 24 : 21);
      }
      const fs = Math.round(baseFs * center.scale);
      ctx.save();
      ctx.translate(center.x, center.y);
      ctx.scale(1, item.semantic ? 0.92 : 0.86);
      ctx.fillStyle = txtCol;
      ctx.font = item.semantic ? disp(fs, 800) : ui(fs, item.primary || press > 0.1 ? 700 : 500);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(displayTxt, 0, 0);
      ctx.restore();

      // 触发按键的发光波纹环记录
      if (press > 0.18) {
        const keyW = Math.abs(proj(item.u1, item.v1).x - proj(item.u0, item.v1).x);
        const rippleP = hit && hit.ripple !== null && hit.ripple !== undefined
          ? clamp(hit.ripple, 0, 1)
          : clamp(0.28 + (1 - press) * 0.62 + 0.10 * Math.sin(t * 7.5), 0.15, 0.95);
        ripples.push({
          x: center.x,
          y: center.y,
          baseR: Math.max(24, Math.min(keyW * 0.46, 118)),
          color: activeCol,
          strength: press,
          p: rippleP,
        });
      }
    }

    // 3) 高亮触发键发光波纹环（苹果蓝 #007AFF / 活力橙 #FF6B2B / 翠绿）
    for (const rp of ripples) {
      const rx1 = rp.baseR * lerp(0.82, 1.85, outC(rp.p));
      const ry1 = rx1 * 0.36;
      const a1 = clamp((1 - rp.p * 0.65) * rp.strength * 0.82, 0, 0.88);
      ctx.save();
      ctx.strokeStyle = rp.color;
      ctx.globalAlpha = a1;
      ctx.lineWidth = 3.2;
      ctx.shadowColor = rp.color;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.ellipse(rp.x, rp.y, rx1, ry1, 0, 0, TAU);
      ctx.stroke();

      // 第二圈柔和外晕波纹
      const rx2 = rp.baseR * lerp(1.15, 2.35, outC(rp.p));
      const ry2 = rx2 * 0.36;
      ctx.globalAlpha = a1 * 0.42;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(rp.x, rp.y, rx2, ry2, 0, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();

    // 4) 若未延迟至前景层绘制（deferLinks !== true），直接绘制提示胶囊与主屏脉冲光弧
    if (opts.triggers && opts.deferLinks !== true && opts.renderLinks !== false) {
      renderKeyboardTriggers(ctx, t, opts);
    }
  }

  /** 语义别名：drawMagicKeyboard（等价于 renderPerspectiveKeyboard，支持 semanticKeys / actionKeys 与 triggers 主屏脉冲联动） */
  function drawMagicKeyboard(ctx, t, opts = {}) {
    return renderPerspectiveKeyboard(ctx, t, opts);
  }

  /* ---------------- 8. 景深悬浮层 3：边缘柔焦现代矢量 App 图标 ---------------- */
  function paintVectorAppIcon(ctx, kind, size) {
    const s = size;
    const r = s * 0.23;
    ctx.save();

    if (kind === 'folder') {
      // 苹果蓝文件夹（参考图左上与右侧标志性蓝文件夹）
      const bg = ctx.createLinearGradient(0, 0, 0, s);
      bg.addColorStop(0, '#FFFFFF');
      bg.addColorStop(1, '#EFF3FA');
      addRoundRectPath(ctx, 0, 0, s, s, r);
      ctx.fillStyle = bg;
      ctx.fill();

      const fGrad = ctx.createLinearGradient(0, s * 0.22, 0, s * 0.82);
      fGrad.addColorStop(0, '#5AC8FA');
      fGrad.addColorStop(1, '#007AFF');
      ctx.fillStyle = '#0A66E0';
      addRoundRectPath(ctx, s * 0.16, s * 0.22, s * 0.34, s * 0.18, s * 0.06);
      ctx.fill();
      ctx.fillStyle = fGrad;
      addRoundRectPath(ctx, s * 0.16, s * 0.30, s * 0.68, s * 0.50, s * 0.09);
      ctx.fill();
      // 文件夹高光条
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.fillRect(s * 0.20, s * 0.38, s * 0.60, s * 0.045);
    } else if (kind === 'notes') {
      // iOS 备忘录图标（明黄顶条 + 细灰横线纸）
      addRoundRectPath(ctx, 0, 0, s, s, r);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.save();
      addRoundRectPath(ctx, 0, 0, s, s, r);
      ctx.clip();
      const yGrad = ctx.createLinearGradient(0, 0, 0, s * 0.30);
      yGrad.addColorStop(0, '#FFE14D');
      yGrad.addColorStop(1, '#FFB800');
      ctx.fillStyle = yGrad;
      ctx.fillRect(0, 0, s, s * 0.28);
      ctx.strokeStyle = '#DCE1EC';
      ctx.lineWidth = Math.max(2, s * 0.028);
      for (let i = 1; i <= 3; i++) {
        const ly = s * (0.30 + i * 0.18);
        ctx.beginPath();
        ctx.moveTo(s * 0.12, ly);
        ctx.lineTo(s * 0.88, ly);
        ctx.stroke();
      }
      ctx.restore();
    } else if (kind === 'imessage') {
      // iMessage 翠绿气泡图标
      const gGrad = ctx.createLinearGradient(0, 0, 0, s);
      gGrad.addColorStop(0, '#5BF076');
      gGrad.addColorStop(1, '#24B947');
      addRoundRectPath(ctx, 0, 0, s, s, r);
      ctx.fillStyle = gGrad;
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.ellipse(s * 0.50, s * 0.48, s * 0.30, s * 0.24, 0, 0, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(s * 0.32, s * 0.63);
      ctx.lineTo(s * 0.22, s * 0.76);
      ctx.lineTo(s * 0.44, s * 0.69);
      ctx.closePath();
      ctx.fill();
    } else if (kind === 'sparkle') {
      // 现代蓝紫渐变星芒 App 图标（参考概念图右上）
      const sGrad = ctx.createLinearGradient(0, 0, s, s);
      sGrad.addColorStop(0, '#4DA3FF');
      sGrad.addColorStop(0.55, '#007AFF');
      sGrad.addColorStop(1, '#3B5BFF');
      addRoundRectPath(ctx, 0, 0, s, s, r);
      ctx.fillStyle = sGrad;
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      const cx = s * 0.5;
      const cy = s * 0.5;
      const R = s * 0.33;
      const ir = s * 0.10;
      for (let i = 0; i < 8; i++) {
        const ang = (i * Math.PI) / 4 - Math.PI / 2;
        const rad = i % 2 === 0 ? R : ir;
        const px = cx + Math.cos(ang) * rad;
        const py = cy + Math.sin(ang) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    } else if (kind === 'mail') {
      // Apple Mail 蓝底白信封
      const mGrad = ctx.createLinearGradient(0, 0, 0, s);
      mGrad.addColorStop(0, '#3AA8FF');
      mGrad.addColorStop(1, '#0066EE');
      addRoundRectPath(ctx, 0, 0, s, s, r);
      ctx.fillStyle = mGrad;
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      addRoundRectPath(ctx, s * 0.16, s * 0.26, s * 0.68, s * 0.48, s * 0.06);
      ctx.fill();
      ctx.strokeStyle = '#007AFF';
      ctx.lineWidth = Math.max(2.4, s * 0.04);
      ctx.beginPath();
      ctx.moveTo(s * 0.18, s * 0.29);
      ctx.lineTo(s * 0.50, s * 0.54);
      ctx.lineTo(s * 0.82, s * 0.29);
      ctx.stroke();
    } else {
      // Apple Photos 彩虹花瓣图标（参考图左侧经典彩虹图标）
      addRoundRectPath(ctx, 0, 0, s, s, r);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      const colors = ['#FF3B30', '#FF9500', '#FFCC00', '#34C759', '#32ADE6', '#007AFF', '#5856D6', '#AF52DE'];
      ctx.globalCompositeOperation = 'multiply';
      for (let i = 0; i < 8; i++) {
        ctx.save();
        ctx.translate(s * 0.5, s * 0.5);
        ctx.rotate((i * TAU) / 8);
        ctx.fillStyle = colors[i];
        ctx.beginPath();
        ctx.ellipse(0, -s * 0.22, s * 0.11, s * 0.18, 0, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
      ctx.globalCompositeOperation = 'source-over';
    }

    ctx.restore();
  }

  function createIconCache() {
    const cache = new Map();
    const kinds = ['folder', 'notes', 'imessage', 'sparkle', 'mail', 'photos'];
    const baseSize = 112;
    const pad = 28;
    const total = baseSize + pad * 2;

    for (const kind of kinds) {
      const sharpCv = makeOffscreen(total, total);
      const blurCv = makeOffscreen(total, total);
      if (!sharpCv || !blurCv) continue;

      const sctx = sharpCv.getContext('2d');
      sctx.save();
      sctx.shadowColor = 'rgba(17, 20, 28, 0.18)';
      sctx.shadowBlur = 18;
      sctx.shadowOffsetY = 8;
      sctx.translate(pad, pad);
      paintVectorAppIcon(sctx, kind, baseSize);
      sctx.restore();

      const bctx = blurCv.getContext('2d');
      bctx.save();
      bctx.filter = 'blur(3.2px)';
      bctx.drawImage(sharpCv, 0, 0);
      bctx.restore();

      cache.set(kind, {sharp: sharpCv, blur: blurCv, total, pad, baseSize});
    }
    return cache;
  }

  function getFloatingIconLayout(W, H, subTop) {
    const isPortrait = H > W;
    const is43 = !isPortrait && W <= 1500;
    // 精简至 3 枚经典装饰图标（folder / notes / photos），全部柔焦退居背景层，靠大小与透明度梯度营造电脑空间纵深感，不抢前景戏
    if (isPortrait) {
      return [
        {kind: 'notes',  x: W - 64, y: 226, size: 50, rot: 14,  blur: true, alpha: 0.28, depth: 0.55, phase: 0.8},
        {kind: 'folder', x: 56,     y: 520, size: 64, rot: -12, blur: true, alpha: 0.38, depth: 0.80, phase: 1.7},
        {kind: 'photos', x: W - 60, y: Math.min(subTop - 290, 880), size: 76, rot: 11, blur: true, alpha: 0.48, depth: 1.10, phase: 3.1},
      ];
    }
    const edgeL = is43 ? 46 : 74;
    const edgeR = W - (is43 ? 46 : 74);
    return [
      {kind: 'notes',  x: edgeR - 14, y: 184, size: is43 ? 48 : 56, rot: 15,  blur: true, alpha: 0.28, depth: 0.55, phase: 0.8},
      {kind: 'folder', x: edgeL + 6,  y: 448, size: is43 ? 62 : 74, rot: -13, blur: true, alpha: 0.38, depth: 0.80, phase: 1.9},
      {kind: 'photos', x: edgeR - 6,  y: 742, size: is43 ? 74 : 86, rot: 12,  blur: true, alpha: 0.48, depth: 1.10, phase: 3.4},
    ];
  }

  function renderFloatingIcons(ctx, t, iconCache, opts = {}) {
    const W = opts.width || W_DEFAULT;
    const H = opts.height || H_DEFAULT;
    const subTop = opts.subTop ?? (H > W ? 1236 : SUB_TOP);
    const items = opts.icons || getFloatingIconLayout(W, H, subTop);
    const alphaScale = opts.alpha ?? 0.92;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const depth = it.depth ?? (it.blur ? 0.75 : 1.1);
      const sw = sway(t, it.phase || i * 1.1, {dy: 8 * depth, dx: 3.5 * depth, degAmp: 2.2 * depth, freq: 1.15});
      const px = it.x + sw.dx;
      const py = it.y + sw.dy;
      const rot = deg(it.rot || 0) + sw.r;
      const entry = iconCache && iconCache.get(it.kind);

      ctx.save();
      ctx.globalAlpha = alphaScale * (it.alpha ?? (it.blur ? 0.55 : 0.78));
      ctx.translate(px, py);
      ctx.rotate(rot);
      if (entry) {
        const src = it.blur ? entry.blur : entry.sharp;
        const drawTotal = (it.size / entry.baseSize) * entry.total;
        ctx.drawImage(src, -drawTotal / 2, -drawTotal / 2, drawTotal, drawTotal);
      } else {
        ctx.translate(-it.size / 2, -it.size / 2);
        paintVectorAppIcon(ctx, it.kind, it.size);
      }
      ctx.restore();
    }
    ctx.restore();
  }

  /* ---------------- 9. 核心前景组件：马赛克 / 小组件卡 / Figma 选框 / iMessage 气泡 ---------------- */
  /**
   * 现代 macOS 圆角应用窗口（drawMacWindow）：
   * 红 #FF5F56 / 黄 #FFBD2E / 绿 #27C93F 三圆点交通灯 + 居中/左对齐窗口标题栏 + 多层苹果柔和投影 + 明/暗双主题。
   * 返回 { x, y, w, h, titleBarHeight, contentRect } 便于继续绘制窗口内容。
   */
  function drawMacWindow(ctx, rect, opts = {}) {
    if (!rect || !(rect.w > 0 && rect.h > 0)) return null;
    const p = clamp(opts.progress ?? 1, 0, 1);
    if (p <= 0.005) return null;

    const {x, y, w, h} = rect;
    const theme = opts.theme === 'dark' ? 'dark' : 'light';
    const radius = opts.radius ?? 24;
    const titleBarH = Math.min(opts.titleBarHeight ?? 48, h * 0.4);
    const titleAlign = opts.titleAlign === 'left' ? 'left' : 'center';
    const sc = p < 1 ? lerp(0.90, 1, outBack(p, 1.32)) : 1;
    const dy = p < 1 ? lerp(20, 0, outC(p)) : 0;
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;

    ctx.save();
    ctx.globalAlpha *= clamp(p * 2.5, 0, 1) * (opts.alpha ?? 1);
    ctx.translate(cx, cy + dy);
    ctx.scale(sc, sc);
    ctx.translate(-cx, -cy);

    // 1) 多层苹果柔和扩散投影（远层柔影 + 近层接触影）
    if (opts.shadow !== false) {
      ctx.save();
      ctx.shadowColor = theme === 'dark' ? 'rgba(15, 23, 42, 0.30)' : 'rgba(15, 23, 42, 0.13)';
      ctx.shadowBlur = theme === 'dark' ? 48 : 42;
      ctx.shadowOffsetY = theme === 'dark' ? 20 : 16;
      ctx.fillStyle = theme === 'dark' ? PALETTE.cardDark : '#FFFFFF';
      addRoundRectPath(ctx, x, y, w, h, radius);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.shadowColor = theme === 'dark' ? 'rgba(15, 23, 42, 0.18)' : 'rgba(15, 23, 42, 0.06)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 4;
      ctx.fillStyle = theme === 'dark' ? PALETTE.cardDark : '#FFFFFF';
      addRoundRectPath(ctx, x, y, w, h, radius);
      ctx.fill();
      ctx.restore();
    }

    // 2) 窗口主体裁切与背景渐变
    ctx.save();
    addRoundRectPath(ctx, x, y, w, h, radius);
    ctx.clip();

    const bodyGrad = ctx.createLinearGradient(x, y, x, y + h);
    if (theme === 'dark') {
      bodyGrad.addColorStop(0, '#232D42');
      bodyGrad.addColorStop(1, '#171E2E');
    } else {
      bodyGrad.addColorStop(0, '#FFFFFF');
      bodyGrad.addColorStop(1, '#FAFBFD');
    }
    ctx.fillStyle = opts.bg || bodyGrad;
    ctx.fillRect(x, y, w, h);

    // 3) 现代 macOS 标题栏
    const barGrad = ctx.createLinearGradient(x, y, x, y + titleBarH);
    if (theme === 'dark') {
      barGrad.addColorStop(0, '#2C3750');
      barGrad.addColorStop(1, '#232C42');
    } else {
      barGrad.addColorStop(0, '#F7F8FC');
      barGrad.addColorStop(1, '#EFF2F8');
    }
    ctx.fillStyle = opts.titleBarBg || barGrad;
    ctx.fillRect(x, y, w, titleBarH);

    // 标题栏底部分隔细线
    ctx.fillStyle = theme === 'dark' ? 'rgba(255, 255, 255, 0.09)' : 'rgba(28, 35, 51, 0.08)';
    ctx.fillRect(x, y + titleBarH - 1, w, 1);

    // 4) 红 #FF5F56 / 黄 #FFBD2E / 绿 #27C93F 三圆点交通灯
    const lights = ['#FF5F56', '#FFBD2E', '#27C93F'];
    const dotR = opts.dotRadius ?? 7.5;
    const dotCy = y + titleBarH * 0.5;
    const dotStartX = x + 24;
    const dotGap = 24;
    for (let i = 0; i < 3; i++) {
      const dx = dotStartX + i * dotGap;
      ctx.fillStyle = lights[i];
      ctx.beginPath();
      ctx.arc(dx, dotCy, dotR, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.14)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // 5) 窗口标题（居中或左对齐）
    if (opts.title) {
      const titleStr = String(opts.title);
      ctx.fillStyle = opts.titleColor || (theme === 'dark' ? 'rgba(235, 242, 255, 0.88)' : 'rgba(28, 35, 51, 0.80)');
      ctx.font = ui(opts.titleSize || 19, 700);
      ctx.textBaseline = 'middle';
      if (titleAlign === 'left') {
        ctx.textAlign = 'left';
        ctx.fillText(titleStr, dotStartX + dotGap * 2 + 24, dotCy + 0.5);
      } else {
        ctx.textAlign = 'center';
        ctx.fillText(titleStr, x + w * 0.5, dotCy + 0.5);
      }
    }

    // 6) 右侧可选微标签胶囊
    if (opts.badge) {
      const bTxt = String(opts.badge);
      const bFont = mono(opts.badgeSize || 14, 700);
      const bw = tw(ctx, bTxt, bFont) + 20;
      const bh = Math.min(26, titleBarH - 16);
      const bx = x + w - bw - 18;
      const by = dotCy - bh * 0.5;
      ctx.fillStyle = opts.badgeBg || (theme === 'dark' ? 'rgba(0, 122, 255, 0.28)' : PALETTE.blueL);
      addRoundRectPath(ctx, bx, by, bw, bh, bh * 0.5);
      ctx.fill();
      ctx.fillStyle = opts.badgeColor || (theme === 'dark' ? '#7CC0FF' : PALETTE.blue);
      ctx.font = bFont;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(bTxt, bx + bw * 0.5, dotCy + 0.5);
    }

    ctx.restore(); // clip

    // 7) 精致苹果高光外描边
    ctx.strokeStyle = opts.borderColor || (theme === 'dark' ? 'rgba(255, 255, 255, 0.14)' : 'rgba(196, 204, 220, 0.85)');
    ctx.lineWidth = opts.borderWidth ?? 1.6;
    addRoundRectPath(ctx, x, y, w, h, radius);
    ctx.stroke();

    ctx.restore();
    return {
      x,
      y,
      w,
      h,
      titleBarHeight: titleBarH,
      contentRect: {x, y: y + titleBarH, w, h: Math.max(0, h - titleBarH)},
    };
  }

  /**
   * 磨砂悬浮 ⌘ Space Spotlight 搜索条（drawSpotlightBar）：
   * 带精致矢量放大镜图标 + 确定性逐字打字显现 + 苹果蓝脉冲光标 + 右侧快捷键帽提示。
   */
  function drawSpotlightBar(ctx, rect, opts = {}) {
    if (!rect || !(rect.w > 0 && rect.h > 0)) return null;
    const p = clamp(opts.progress ?? 1, 0, 1);
    if (p <= 0.005) return null;

    const {x, y, w, h} = rect;
    const theme = opts.theme === 'dark' ? 'dark' : 'light';
    const radius = opts.radius ?? Math.min(22, h * 0.34);
    const fullText = String(opts.text ?? '');
    const chars = [...fullText];
    const typeP = clamp(opts.typeProgress ?? p, 0, 1);
    const shownCount = Math.round(chars.length * typeP);
    const shownText = chars.slice(0, shownCount).join('');
    const placeholder = String(opts.placeholder ?? '');
    const shortcut = opts.shortcut === false ? '' : String(opts.shortcut || '⌘ Space');
    const accentColor = opts.accentColor || PALETTE.blue;
    const t = opts.t ?? 0;
    const sc = p < 1 ? lerp(0.92, 1, outBack(p, 1.35)) : 1;
    const dy = p < 1 ? lerp(-14, 0, outC(p)) : 0;
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;

    ctx.save();
    ctx.globalAlpha *= clamp(p * 2.5, 0, 1) * (opts.alpha ?? 1);
    ctx.translate(cx, cy + dy);
    ctx.scale(sc, sc);
    ctx.translate(-cx, -cy);

    // 柔和苹果浮窗投影 + 磨砂底
    ctx.save();
    ctx.shadowColor = theme === 'dark' ? 'rgba(15, 23, 42, 0.32)' : 'rgba(15, 23, 42, 0.14)';
    ctx.shadowBlur = 32;
    ctx.shadowOffsetY = 12;
    ctx.fillStyle = theme === 'dark' ? 'rgba(28, 35, 51, 0.94)' : 'rgba(255, 255, 255, 0.94)';
    addRoundRectPath(ctx, x, y, w, h, radius);
    ctx.fill();
    ctx.restore();

    // 激活态极轻蓝色聚焦光边
    if (opts.active !== false) {
      ctx.strokeStyle = theme === 'dark' ? 'rgba(0, 122, 255, 0.45)' : 'rgba(0, 122, 255, 0.28)';
      ctx.lineWidth = 2.4;
      addRoundRectPath(ctx, x - 1, y - 1, w + 2, h + 2, radius + 1);
      ctx.stroke();
    }
    ctx.strokeStyle = theme === 'dark' ? 'rgba(255, 255, 255, 0.14)' : 'rgba(196, 204, 220, 0.85)';
    ctx.lineWidth = 1.4;
    addRoundRectPath(ctx, x, y, w, h, radius);
    ctx.stroke();

    // 左侧放大镜矢量图标
    const iconR = clamp(h * 0.17, 9, 14);
    const iconCx = x + 28 + iconR;
    const iconCy = y + h * 0.5 - 2;
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = Math.max(2.6, iconR * 0.25);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(iconCx, iconCy, iconR, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(iconCx + iconR * 0.72, iconCy + iconR * 0.72);
    ctx.lineTo(iconCx + iconR * 1.45, iconCy + iconR * 1.45);
    ctx.stroke();

    // 右侧快捷键提示帽（⌘ Space）
    let rightLimit = x + w - 24;
    if (shortcut) {
      const kFont = mono(opts.shortcutSize || clamp(Math.round(h * 0.25), 14, 18), 700);
      const kw = tw(ctx, shortcut, kFont) + 24;
      const kh = clamp(Math.round(h * 0.52), 28, 38);
      const kx = x + w - kw - 18;
      const ky = y + (h - kh) * 0.5;
      rightLimit = kx - 16;

      ctx.fillStyle = theme === 'dark' ? 'rgba(255, 255, 255, 0.10)' : '#EFF2F8';
      addRoundRectPath(ctx, kx, ky, kw, kh, 9);
      ctx.fill();
      ctx.strokeStyle = theme === 'dark' ? 'rgba(255, 255, 255, 0.16)' : '#D5DCE8';
      ctx.lineWidth = 1.2;
      addRoundRectPath(ctx, kx, ky, kw, kh, 9);
      ctx.stroke();

      ctx.fillStyle = theme === 'dark' ? 'rgba(229, 241, 255, 0.78)' : '#5B6478';
      ctx.font = kFont;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(shortcut, kx + kw * 0.5, ky + kh * 0.5 + 0.5);
    }

    // 中部打字机文本 + 苹果蓝脉冲竖光标
    const textX = iconCx + iconR + 22;
    const textFs = opts.fontSize || clamp(Math.round(h * 0.39), 20, 34);
    const textFont = disp(textFs, 700);
    const displayStr = shownText || placeholder;
    const isPlaceholder = !shownText && Boolean(placeholder);

    ctx.save();
    ctx.beginPath();
    ctx.rect(textX - 4, y + 4, Math.max(40, rightLimit - textX + 4), h - 8);
    ctx.clip();

    ctx.fillStyle = isPlaceholder
      ? (theme === 'dark' ? 'rgba(180, 192, 214, 0.48)' : '#949DB0')
      : (theme === 'dark' ? '#FFFFFF' : PALETTE.ink);
    ctx.font = textFont;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    if (displayStr) {
      ctx.fillText(displayStr, textX, y + h * 0.5 + 1);
    }

    // 确定性脉冲光标（打字过程中恒亮，完成后按正弦缓闪）
    if (opts.caret !== false) {
      const caretVisible = typeP < 0.99 || Math.sin(t * 6.4) > -0.25;
      if (caretVisible) {
        const caretX = textX + (shownText ? tw(ctx, shownText, textFont) + 4 : 2);
        const caretH = Math.round(textFs * 1.08);
        ctx.fillStyle = accentColor;
        addRoundRectPath(ctx, caretX, y + (h - caretH) * 0.5, 3.2, caretH, 1.6);
        ctx.fill();
      }
    }
    ctx.restore();

    ctx.restore();
    return {x, y, w, h, shownText};
  }

  /**
   * 像素马赛克破壁衬底（drawMosaicPatch）：
   * 在卡片、人物窗或芽仔背后垫一块高彩或冷灰大颗粒像素马赛克，制造「高清 OS 界面 × 像素破壁」记忆点。
   */
  function drawMosaicPatch(ctx, x, y, w, h, opts = {}) {
    const p = clamp(opts.progress ?? 1, 0, 1);
    if (p <= 0.005) return;
    const cell = Math.max(10, Math.round(opts.cellSize || 24));
    const palette = Array.isArray(opts.colors) && opts.colors.length
      ? opts.colors
      : (MOSAIC_PALETTES[opts.variant || 'pop'] || MOSAIC_PALETTES.pop);
    const seed = opts.seed ?? 42;
    const radius = opts.radius ?? 22;
    const stepped = Boolean(opts.stepped);
    const rng = mulberry32(seed);

    const cols = Math.ceil(w / cell);
    const rows = Math.ceil(h / cell);

    ctx.save();
    ctx.globalAlpha *= (opts.alpha ?? 1);
    if (radius > 0 && !stepped) {
      addRoundRectPath(ctx, x, y, w, h, radius);
      ctx.clip();
    }

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const roll = rng();
        const col = palette[Math.floor(rng() * palette.length)];
        // stepped 模式在四角制造自然的阶梯像素破壁轮廓
        if (stepped) {
          const edgeDist = Math.min(c, r, cols - 1 - c, rows - 1 - r);
          if (edgeDist === 0 && roll < 0.42) continue;
          if (edgeDist === 1 && roll < 0.16) continue;
        }
        const tileOrder = (c + r) / Math.max(1, cols + rows - 2);
        const tp = clamp((p - tileOrder * 0.45) / 0.55, 0, 1);
        if (tp <= 0.01) continue;
        const sc = outBack(tp, 1.2);
        const cx = x + c * cell + cell * 0.5;
        const cy = y + r * cell + cell * 0.5;
        const sw = cell * Math.min(1.02, sc);
        ctx.fillStyle = col;
        ctx.fillRect(cx - sw * 0.5, cy - sw * 0.5, sw + 0.5, sw + 0.5);
      }
    }
    ctx.restore();
  }

  /**
   * 圆角 iOS 小组件卡（drawWidgetCard）：
   * 支持纯白（light）与深石板灰（dark: #1C2333）双主题、多层扩散柔影与顶部微标签。
   */
  function drawWidgetCard(ctx, x, y, w, h, opts = {}) {
    const p = clamp(opts.progress ?? 1, 0, 1);
    if (p <= 0.005) return;
    const theme = opts.theme === 'dark' ? 'dark' : 'light';
    const radius = opts.radius ?? 28;
    const sc = p < 1 ? lerp(0.88, 1, outBack(p, 1.35)) : 1;
    const dy = p < 1 ? lerp(24, 0, outC(p)) : 0;
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;

    ctx.save();
    ctx.globalAlpha *= clamp(p * 2.4, 0, 1) * (opts.alpha ?? 1);
    ctx.translate(cx, cy + dy);
    ctx.scale(sc, sc);
    ctx.translate(-cx, -cy);

    // 多层苹果扩散阴影
    ctx.save();
    ctx.shadowColor = theme === 'dark' ? 'rgba(17, 20, 28, 0.28)' : 'rgba(17, 20, 28, 0.12)';
    ctx.shadowBlur = theme === 'dark' ? 44 : 36;
    ctx.shadowOffsetY = theme === 'dark' ? 18 : 14;
    ctx.fillStyle = opts.bg || (theme === 'dark' ? PALETTE.cardDark : PALETTE.white);
    addRoundRectPath(ctx, x, y, w, h, radius);
    ctx.fill();
    ctx.restore();

    // 精致卡片底面与微渐变高光
    const grad = ctx.createLinearGradient(x, y, x, y + h);
    if (theme === 'dark') {
      grad.addColorStop(0, '#252F45');
      grad.addColorStop(1, '#171E2C');
    } else {
      grad.addColorStop(0, '#FFFFFF');
      grad.addColorStop(1, '#FAFBFD');
    }
    ctx.fillStyle = opts.bg || grad;
    addRoundRectPath(ctx, x, y, w, h, radius);
    ctx.fill();

    // 极细高光边框
    ctx.strokeStyle = opts.borderColor || (theme === 'dark' ? 'rgba(255, 255, 255, 0.12)' : 'rgba(209, 214, 226, 0.85)');
    ctx.lineWidth = opts.borderWidth ?? 1.8;
    addRoundRectPath(ctx, x, y, w, h, radius);
    ctx.stroke();

    // 可选顶部微标签（iOS 小组件头标）
    if (opts.eyebrow) {
      const eText = String(opts.eyebrow);
      const eFont = ui(opts.eyebrowSize || 22, 700);
      const eW = tw(ctx, eText, eFont);
      const pillX = x + 28;
      const pillY = y + 24;
      const pillW = eW + 30;
      const pillH = 36;
      ctx.fillStyle = opts.eyebrowBg || (theme === 'dark' ? 'rgba(0, 122, 255, 0.24)' : PALETTE.blueL);
      addRoundRectPath(ctx, pillX, pillY, pillW, pillH, 18);
      ctx.fill();
      ctx.fillStyle = opts.eyebrowColor || (theme === 'dark' ? '#7CC0FF' : PALETTE.blue);
      ctx.font = eFont;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(eText, pillX + 15, pillY + pillH * 0.5 + 0.5);
    }

    ctx.restore();
  }

  /**
   * Figma 蓝色选区锚点框（drawSelectionBox）：
   * 苹果蓝 #007AFF 细框 + 8 个白底蓝边空心圆点句柄 + 顶部旋转锚点 + 右下尺寸浮标（如 480 × 260）。
   * 支持从左上角拖拉展开动画（progress ∈ [0,1]）。
   */
  function drawSelectionBox(ctx, rect, opts = {}) {
    if (!rect || !(rect.w > 0 && rect.h > 0)) return;
    const p = clamp(opts.progress ?? 1, 0, 1);
    if (p <= 0.005) return;

    const ease = outC(p);
    const dragReveal = opts.dragReveal !== false;
    const curW = dragReveal ? Math.max(8, rect.w * ease) : rect.w;
    const curH = dragReveal ? Math.max(8, rect.h * ease) : rect.h;
    const x = rect.x;
    const y = rect.y;
    const color = opts.color || PALETTE.blue;
    const lineWidth = opts.lineWidth ?? 2.4;
    const handleR = opts.handleRadius ?? 7.5;
    const showMid = opts.midHandles !== false;
    const showRot = opts.rotateHandle !== false;
    const showBadge = opts.showBadge !== false;
    const fillAlpha = opts.fillAlpha ?? 0;

    ctx.save();
    ctx.globalAlpha *= clamp(p * 3, 0, 1) * (opts.alpha ?? 1);

    // 可选淡蓝半透选区底
    if (fillAlpha > 0) {
      ctx.fillStyle = color;
      ctx.save();
      ctx.globalAlpha *= fillAlpha;
      ctx.fillRect(x, y, curW, curH);
      ctx.restore();
    }

    // 选区细蓝框
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.strokeRect(x, y, curW, curH);

    // 顶部旋转锚点柄与小圆环
    if (showRot && curW > 32) {
      const stemH = opts.rotateStem ?? 34;
      const rx = x + curW * 0.5;
      const ry = y - stemH;
      ctx.beginPath();
      ctx.moveTo(rx, y);
      ctx.lineTo(rx, ry + handleR);
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(rx, ry, handleR + 1, 0, TAU);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(rx, ry, 2.8, 0, TAU);
      ctx.fill();
    }

    // 四角 + 四边中点空心白底蓝边圆点句柄
    const pts = [
      [x, y],
      [x + curW, y],
      [x + curW, y + curH],
      [x, y + curH],
    ];
    if (showMid) {
      pts.push(
        [x + curW * 0.5, y],
        [x + curW, y + curH * 0.5],
        [x + curW * 0.5, y + curH],
        [x, y + curH * 0.5],
      );
    }
    for (const [hx, hy] of pts) {
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(hx, hy, handleR, 0, TAU);
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = color;
      ctx.stroke();
    }

    // 左上可选图层名标签（蓝底白字胶囊，确保盖在日历数字或马赛克上依然清晰可读）
    if (opts.label) {
      const labelTxt = String(opts.label);
      const lFont = mono(opts.labelSize || 17, 700);
      const lw = tw(ctx, labelTxt, lFont) + 18;
      const lh = 26;
      const lx = x;
      const ly = y - lh - 8;
      ctx.fillStyle = color;
      addRoundRectPath(ctx, lx, ly, lw, lh, 6);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = lFont;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelTxt, lx + lw * 0.5, ly + lh * 0.5 + 0.5);
    }

    // 右下实时尺寸浮标（如 480 × 260）
    if (showBadge && curW > 60) {
      const badgeTxt = opts.badgeText || `${Math.round(curW)} × ${Math.round(curH)}`;
      const bFont = mono(opts.badgeSize || 20, 700);
      const bw = tw(ctx, badgeTxt, bFont) + 22;
      const bh = 32;
      const bx = opts.badgePos === 'bottom-center'
        ? x + (curW - bw) * 0.5
        : x + curW - bw;
      const by = y + curH + 14;

      ctx.save();
      ctx.shadowColor = 'rgba(0, 122, 255, 0.28)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 3;
      ctx.fillStyle = color;
      addRoundRectPath(ctx, bx, by, bw, bh, 8);
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = bFont;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeTxt, bx + bw * 0.5, by + bh * 0.5 + 0.5);
    }

    ctx.restore();
  }

  /**
   * iMessage 对话气泡（drawBubble）：
   * 支持 blue (#007AFF) / green (#34C759) / orange (#FF6B2B) / gray (#E9EAEE)，带经典尾尖，
   * 支持弹性弹入（progress）与三点「正在输入…」呼吸动画（typing: true）。
   */
  function drawBubble(ctx, x, y, text, opts = {}) {
    const p = clamp(opts.progress ?? 1, 0, 1);
    if (p <= 0.005) return null;

    const variant = opts.variant || 'blue';
    const colors = {
      blue: {bg: PALETTE.blue, fg: '#FFFFFF', shadow: 'rgba(0, 122, 255, 0.28)'},
      green: {bg: PALETTE.green, fg: '#FFFFFF', shadow: 'rgba(52, 199, 89, 0.28)'},
      orange: {bg: PALETTE.orange, fg: '#FFFFFF', shadow: 'rgba(255, 107, 43, 0.28)'},
      gray: {bg: '#E8EBF0', fg: PALETTE.ink, shadow: 'rgba(17, 20, 28, 0.12)'},
    };
    const pal = colors[variant] || colors.blue;
    const tail = opts.tail || 'bl'; // 'bl' | 'br' | 'none'
    const typing = Boolean(opts.typing);
    const fontSize = opts.fontSize || 34;
    const font = disp(fontSize, 700);
    const padX = opts.padX ?? 28;
    const padY = opts.padY ?? 18;
    const lineGap = Math.round(fontSize * 1.32);

    const lines = typing
      ? []
      : String(text || '').split('\n').filter((s) => s.length > 0);
    let maxLineW = typing ? 92 : 0;
    for (const line of lines) {
      maxLineW = Math.max(maxLineW, tw(ctx, line, font));
    }

    const bw = opts.width || Math.max(120, Math.ceil(maxLineW + padX * 2));
    const bh = opts.height || (typing ? 64 : Math.max(66, Math.ceil(lines.length * lineGap - (lineGap - fontSize) + padY * 2)));
    const r = Math.min(opts.radius ?? 32, bh * 0.48);

    const anchorX = tail === 'br' ? x + bw : x;
    const anchorY = y + bh;
    const sc = p < 1 ? outBack(p, 1.55) : 1;

    ctx.save();
    ctx.globalAlpha *= clamp(p * 3, 0, 1) * (opts.alpha ?? 1);
    ctx.translate(anchorX, anchorY);
    ctx.scale(sc, sc);
    ctx.translate(-anchorX, -anchorY);

    ctx.save();
    ctx.shadowColor = pal.shadow;
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 9;
    ctx.fillStyle = pal.bg;
    addRoundRectPath(ctx, x, y, bw, bh, r);
    ctx.fill();

    // 经典 iMessage 小尾尖
    if (tail === 'bl') {
      ctx.beginPath();
      ctx.moveTo(x + 16, y + bh - 16);
      ctx.quadraticCurveTo(x + 4, y + bh + 4, x - 14, y + bh + 4);
      ctx.quadraticCurveTo(x + 14, y + bh + 6, x + 36, y + bh - 2);
      ctx.closePath();
      ctx.fill();
    } else if (tail === 'br') {
      ctx.beginPath();
      ctx.moveTo(x + bw - 16, y + bh - 16);
      ctx.quadraticCurveTo(x + bw - 4, y + bh + 4, x + bw + 14, y + bh + 4);
      ctx.quadraticCurveTo(x + bw - 14, y + bh + 6, x + bw - 36, y + bh - 2);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    if (typing) {
      // 三点「正在输入…」确定性呼吸动画
      const t = opts.t ?? 0;
      const dotR = opts.dotRadius || 7;
      const spacing = dotR * 3.1;
      const cy = y + bh * 0.5;
      for (let i = 0; i < 3; i++) {
        const wave = Math.sin(t * 5.2 - i * 0.85);
        const dy = -Math.max(0, wave) * 5;
        const a = 0.42 + 0.58 * clamp((wave + 1) * 0.5, 0, 1);
        ctx.save();
        ctx.globalAlpha *= a;
        ctx.fillStyle = variant === 'gray' ? '#7E8696' : '#FFFFFF';
        ctx.beginPath();
        ctx.arc(x + bw * 0.5 + (i - 1) * spacing, cy + dy, dotR, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
    } else {
      ctx.fillStyle = pal.fg;
      ctx.font = font;
      ctx.textAlign = opts.align || 'left';
      ctx.textBaseline = 'middle';
      const totalTextH = (lines.length - 1) * lineGap;
      const startY = y + bh * 0.5 - totalTextH * 0.5 + 1;
      const tx = opts.align === 'center' ? x + bw * 0.5 : x + padX;
      lines.forEach((line, i) => {
        ctx.fillText(line, tx, startY + i * lineGap);
      });
    }

    ctx.restore();
    return {x, y, w: bw, h: bh};
  }

  /* ---------------- 10. 4 种 OS 专属转场渲染（完全确定性，仅由 t 决定） ---------------- */
  function getTransitionTransform(t, cuts = [], W = W_DEFAULT, H = H_DEFAULT) {
    const act = activeCutAt(t, cuts);
    if (!act) return {scaleX: 1, scaleY: 1, dy: 0, alpha: 1, active: null};
    const {cut, p} = act;
    if (cut.kind === 'spring-zoom') {
      if (p < 0.5) {
        const u = inOutC(p * 2);
        return {scaleX: lerp(1, 1.12, u), scaleY: lerp(1, 1.12, u), dy: 0, alpha: lerp(1, 0.2, u), active: act};
      }
      const u = outBack((p - 0.5) * 2, 1.35);
      return {scaleX: lerp(0.84, 1, u), scaleY: lerp(0.84, 1, u), dy: 0, alpha: clamp((p - 0.5) * 4, 0, 1), active: act};
    }
    if (cut.kind === 'keyboard-flip') {
      const ang = p * Math.PI;
      const scX = Math.max(0.06, Math.abs(Math.cos(ang)));
      return {scaleX: scX, scaleY: lerp(0.95, 1, scX), dy: 0, alpha: 1, active: act};
    }
    return {scaleX: 1, scaleY: 1, dy: 0, alpha: 1, active: act};
  }

  function renderTransitions(ctx, t, cuts = [], opts = {}) {
    const act = activeCutAt(t, cuts);
    if (!act) return false;
    const {cut, p} = act;
    const W = opts.width || W_DEFAULT;
    const H = opts.height || H_DEFAULT;
    const subTop = opts.subTop ?? (H > W ? 1236 : SUB_TOP);

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    if (cut.kind === 'sheet-slide') {
      // iOS 底部圆角 Sheet 抽屉上拉盖屏并自然揭开新画面
      const coverP = p < 0.5 ? outC(p * 2) : 1 - inOutC((p - 0.5) * 2);
      const sheetY = lerp(subTop + 40, 28, coverP);
      const sheetH = subTop - sheetY + 48;

      ctx.fillStyle = `rgba(17, 20, 28, ${(0.22 * coverP).toFixed(3)})`;
      ctx.fillRect(0, 0, W, subTop);

      ctx.save();
      ctx.shadowColor = 'rgba(17, 20, 28, 0.24)';
      ctx.shadowBlur = 40;
      ctx.shadowOffsetY = -12;
      ctx.fillStyle = '#FFFFFF';
      addRoundRectPath(ctx, 20, sheetY, W - 40, sheetH, 42);
      ctx.fill();
      ctx.restore();

      // iOS Sheet 顶部抓手条
      ctx.fillStyle = '#C7CCD6';
      addRoundRectPath(ctx, W * 0.5 - 52, sheetY + 18, 104, 10, 5);
      ctx.fill();
    } else if (cut.kind === 'select-wipe') {
      // Figma 蓝色选区框快速拉满整屏切换
      const pad = 28;
      if (p < 0.54) {
        const u = outC(p / 0.54);
        const rw = Math.max(40, (W - pad * 2) * u);
        const rh = Math.max(40, (subTop - pad * 2) * u);
        drawSelectionBox(ctx, {x: pad, y: pad, w: rw, h: rh}, {
          progress: 1,
          dragReveal: false,
          fillAlpha: 0.20 + 0.14 * u,
          rotateHandle: false,
          badgeText: `${Math.round(rw)} × ${Math.round(rh)}`,
        });
      } else {
        const u = inOutC((p - 0.54) / 0.46);
        const x = lerp(pad, W - pad - 48, u);
        const rw = Math.max(24, (W - pad * 2) * (1 - u));
        const rh = Math.max(24, (subTop - pad * 2) * (1 - u * 0.45));
        drawSelectionBox(ctx, {x, y: pad, w: rw, h: rh}, {
          progress: 1,
          dragReveal: false,
          fillAlpha: 0.26 * (1 - u),
          alpha: 1 - u * 0.9,
          rotateHandle: false,
          showBadge: u < 0.65,
        });
      }
    } else if (cut.kind === 'spring-zoom') {
      // iOS App 图标弹性打开柔和光晕环
      const ringA = bump(p) * 0.32;
      const rr = lerp(120, Math.max(W, H) * 0.72, outC(p));
      ctx.strokeStyle = `rgba(0, 122, 255, ${ringA.toFixed(3)})`;
      ctx.lineWidth = 6;
      addRoundRectPath(ctx, W * 0.5 - rr * 0.5, subTop * 0.5 - rr * 0.36, rr, rr * 0.72, 48);
      ctx.stroke();
    } else if (cut.kind === 'keyboard-flip') {
      // 翻页高光折痕带
      const sheenA = bump(p) * 0.22;
      const grad = ctx.createLinearGradient(0, 0, W, 0);
      grad.addColorStop(0, 'rgba(0,122,255,0)');
      grad.addColorStop(0.5, `rgba(255,255,255,${sheenA.toFixed(3)})`);
      grad.addColorStop(1, 'rgba(0,122,255,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, subTop);
    }

    ctx.restore();
    return true;
  }

  /* ---------------- 11. 底部清爽磨砂白字幕带 + ?nosub=1 整块隐藏 ---------------- */
  function buildSubKeys(highlights = [], emphasis = []) {
    const keys = [];
    for (const h of highlights || []) {
      if (!h || !h.text) continue;
      const role = h.role === 'B' ? 'B' : 'A';
      const style = role === 'B' ? HIGHLIGHTS.B : HIGHLIGHTS.A;
      keys.push({text: String(h.text), role, box: h.bg || style.bg, fg: h.fg || style.fg});
    }
    for (const em of emphasis || []) {
      if (!em) continue;
      keys.push({text: String(em), em: true});
    }
    // 长词优先匹配，避免短词抢占长词
    keys.sort((a, b) => b.text.length - a.text.length);
    return keys;
  }

  function tokenizeSubtitle(str, highlights = [], emphasis = []) {
    const text = String(str || '');
    const keys = buildSubKeys(highlights, emphasis);
    const out = [];
    let i = 0;
    let buf = '';
    while (i < text.length) {
      let hit = null;
      for (const k of keys) {
        if (text.startsWith(k.text, i)) {
          hit = k;
          break;
        }
      }
      if (hit) {
        if (buf) { out.push({s: buf}); buf = ''; }
        out.push({s: hit.text, box: hit.box || null, fg: hit.fg || null, role: hit.role || null, em: Boolean(hit.em)});
        i += hit.text.length;
      } else {
        buf += text[i];
        i++;
      }
    }
    if (buf) out.push({s: buf});
    return out;
  }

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

  function drawSubBand(ctx, opts = {}) {
    if (opts.nosub) return;
    const W = opts.width || W_DEFAULT;
    const H = opts.height || H_DEFAULT;
    const subTop = opts.subTop ?? (H > W ? 1236 : SUB_TOP);
    const bandH = H - subTop;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    // 清爽磨砂白半透底带
    ctx.fillStyle = 'rgba(247, 248, 250, 0.94)';
    ctx.fillRect(0, subTop, W, bandH);

    // 顶部极细灰线
    ctx.fillStyle = '#DCE1EC';
    ctx.fillRect(0, subTop, W, 1.5);

    // 底边 6px 苹果蓝 #007AFF 品牌细条
    ctx.fillStyle = PALETTE.blue;
    ctx.fillRect(0, H - BRAND_BAR_HEIGHT, W, BRAND_BAR_HEIGHT);

    ctx.restore();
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
    const maxW = opts.maxWidth ?? Math.max(460, W - 128);
    const fadeIn = clamp((t - cue.show) / 0.1, 0, 1);
    const baseSize = opts.fontSize ?? (H > W ? 48 : (W < 1600 ? 50 : 54));

    const measureLine = (lineStr, fontSize) => {
      const f = disp(fontSize, 700);
      const pad = Math.round(fontSize * 0.24);
      const segs = tokenizeSubtitle(lineStr, tl.highlights, tl.emphasis);
      let tot = 0;
      for (const s of segs) {
        s.tw = tw(ctx, s.s, f);
        s.hasPad = Boolean(s.box || s.em);
        s.w = s.tw + (s.hasPad ? pad * 2 : 0);
        tot += s.w;
      }
      return {segs, tot, f, pad, fontSize};
    };

    let linesData = [measureLine(cue.text, baseSize)];
    if (linesData[0].tot > maxW) {
      if (H > W || bandH >= 175) {
        const parts = splitSubTextTwoLines(cue.text);
        let fs = Math.min(baseSize, 44);
        linesData = parts.map((p) => measureLine(p, fs));
        const widest = Math.max(...linesData.map((l) => l.tot));
        if (widest > maxW) {
          fs = Math.max(34, Math.floor(fs * (maxW / widest)));
          linesData = parts.map((p) => measureLine(p, fs));
        }
      } else {
        const shrunk = Math.max(36, Math.floor(baseSize * (maxW / linesData[0].tot)));
        linesData = [measureLine(cue.text, shrunk)];
      }
    }

    const centerY = opts.y ?? Math.round(subTop + bandH * 0.50);
    const lineStep = linesData.length > 1 ? Math.round(linesData[0].fontSize * 1.48) : 0;
    const widestLine = Math.max(...linesData.map((l) => l.tot));
    const pillPadX = 34;
    const pillW = Math.min(W - 64, widestLine + pillPadX * 2);
    const pillH = linesData.length > 1
      ? Math.round(lineStep + linesData[0].fontSize * 1.48)
      : Math.round(linesData[0].fontSize * 1.72);
    const pillX = (W - pillW) * 0.5;
    const pillY = centerY - pillH * 0.5;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = fadeIn;

    // 磨砂白圆角字幕胶囊
    ctx.save();
    ctx.shadowColor = 'rgba(17, 20, 28, 0.08)';
    ctx.shadowBlur = 20;
    ctx.shadowOffsetY = 6;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
    addRoundRectPath(ctx, pillX, pillY, pillW, pillH, 24);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = 'rgba(209, 214, 226, 0.85)';
    ctx.lineWidth = 1.4;
    addRoundRectPath(ctx, pillX, pillY, pillW, pillH, 24);
    ctx.stroke();

    linesData.forEach((line, li) => {
      const y = linesData.length === 1
        ? centerY
        : Math.round(centerY + (li - (linesData.length - 1) / 2) * lineStep);
      const boxH = Math.round(line.fontSize * 1.24);
      const boxR = Math.round(boxH * 0.24);

      let x = W * 0.5 - line.tot * 0.5;
      for (const s of line.segs) {
        if (s.box) {
          ctx.fillStyle = s.box;
          addRoundRectPath(ctx, x + 3, y - boxH * 0.5, s.w - 6, boxH, boxR);
          ctx.fill();
        } else if (s.em) {
          ctx.fillStyle = HIGHLIGHTS.emphasis.bg;
          addRoundRectPath(ctx, x + 3, y - boxH * 0.5, s.w - 6, boxH, boxR);
          ctx.fill();
        }
        x += s.w;
      }

      x = W * 0.5 - line.tot * 0.5;
      ctx.font = line.f;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      for (const s of line.segs) {
        ctx.fillStyle = s.box ? (s.fg || '#FFFFFF') : (s.em ? HIGHLIGHTS.emphasis.fg : PALETTE.ink);
        ctx.fillText(s.s, x + (s.hasPad ? line.pad : 0), y + 1);
        x += s.w;
      }
    });

    ctx.restore();
  }

  /* ---------------- 12. 芽仔动态像素面罩表情与精灵绘制 ---------------- */
  function resolveYazaiFace(faceName, t = 0) {
    const name = String(faceName || 'idle');
    if (name === 'idle' || name === 'happy' || name === 'focus') {
      const cycle = mod(Math.max(0, t), 3.4);
      if (cycle >= 3.22 && cycle <= 3.34) return 'blink';
    }
    return name;
  }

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
    const rad = Math.max(0.8, cell * 0.16);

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
        addRoundRectPath(ctx, rx, ry, rw, rh, rad);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  /**
   * 确定性芽仔 3D 键盘刚体抛物线跳跃 / 踩键运动解算（evalYazaiHop）：
   * 硬规则：严禁非等比压扁变形（scaleX === scaleY === 1），保持宇航员圆头盔与黑面罩绝对正圆！
   * 跳跃改用干净的抛物线垂直起跳弧线 dy + 轻微整体倾角 tiltDeg（<= ±3.5°）+ 脚下投影随起跳高度同步缩小变淡。
   * 支持两类驱动（完全由 t 决定，零随机）：
   *  1) 节拍踩键：opts.stompTimes = [1.54, 2.86]（触发前 0.35s 抛物线起跳，落地精准对齐踩键并输出 impact ∈ [0, 1]）
   *  2) 节律轻跳：opts.hopPhase + opts.hopFreq + opts.bounceAmp
   * 返回 { dy, scaleX: 1, scaleY: 1, tiltDeg, impact, airborne, shadowScale, shadowAlpha }。
   */
  function evalYazaiHop(t, opts = {}) {
    const bounceAmp = opts.bounceAmp ?? 34;
    if (bounceAmp <= 0) {
      return {dy: 0, scaleX: 1, scaleY: 1, tiltDeg: 0, impact: 0, airborne: 0, shadowScale: 1, shadowAlpha: 1};
    }

    // 模式 1：显式节拍踩键时刻数组 stompTimes（如卡点踩亮语义键）
    if (Array.isArray(opts.stompTimes) && opts.stompTimes.length > 0) {
      const airDur = opts.hopAirDur ?? 0.35;
      const landDur = opts.hopLandDur ?? 0.24;
      let dy = 0;
      let tiltDeg = 0;
      let impact = 0;
      let airborne = 0;
      for (let i = 0; i < opts.stompTimes.length; i++) {
        const hitT = opts.stompTimes[i];
        const dt = t - hitT;
        if (dt >= -airDur && dt < 0) {
          // 触发前 0.35s：干净抛物线起跳弧线 + 轻微刚体倾角（<= ±3.2°），绝不压扁变形
          const u = (dt + airDur) / airDur; // 0 -> 1
          const arc = 4 * u * (1 - u);
          dy = Math.min(dy, -bounceAmp * arc);
          airborne = Math.max(airborne, arc);
          const dir = opts.jumpTiltDir ?? (i % 2 === 0 ? 1 : -1);
          tiltDeg = clamp(dir * 3.1 * Math.sin(u * Math.PI), -3.5, 3.5);
        } else if (dt >= 0 && dt <= landDur) {
          // 落地瞬间脚随键帽微沉并触发按键高亮，头盔零压扁
          const lu = dt / landDur;
          const settle = Math.sin(lu * Math.PI) * Math.exp(-2.6 * lu);
          dy = Math.max(dy, 3.6 * settle);
          tiltDeg = 0;
          impact = Math.max(impact, Math.pow(clamp(1 - lu * 1.45, 0, 1), 1.35));
        }
      }
      // 空档期保持轻快刚体微浮（默认 0.14× 振幅，零压扁）
      const idleRatio = opts.idleBounce ?? 0.14;
      if (airborne === 0 && impact === 0 && idleRatio > 0) {
        const freq = opts.hopFreq ?? 1.45;
        const u = mod(t * freq + (opts.hopPhase ?? 0), 1);
        if (u < 0.56) {
          const uu = u / 0.56;
          const arc = 4 * uu * (1 - uu);
          dy = -bounceAmp * idleRatio * arc;
          airborne = arc * idleRatio;
          tiltDeg = clamp(1.2 * Math.sin(uu * Math.PI), -3.5, 3.5);
        }
      }
      return {
        dy,
        scaleX: 1,
        scaleY: 1,
        tiltDeg: clamp(tiltDeg, -3.5, 3.5),
        impact: clamp(impact, 0, 1),
        airborne: clamp(airborne, 0, 1),
        shadowScale: clamp(1 - airborne * 0.32 + impact * 0.08, 0.62, 1.12),
        shadowAlpha: clamp(1 - airborne * 0.44 + impact * 0.14, 0.48, 1.15),
      };
    }

    // 模式 2：持续确定性节律刚体抛物线轻跳（hopPhase / hopFreq / bounceAmp，绝不压扁）
    const freq = opts.hopFreq ?? 1.55;
    const phase = t * freq + (opts.hopPhase ?? 0);
    const cycleIdx = Math.floor(phase);
    const u = mod(phase, 1);
    let dy = 0;
    let tiltDeg = 0;
    let impact = 0;
    let airborne = 0;

    if (u < 0.62) {
      const uu = u / 0.62;
      const arc = 4 * uu * (1 - uu);
      dy = -bounceAmp * arc;
      airborne = arc;
      const dir = cycleIdx % 2 === 0 ? 1 : -1;
      tiltDeg = clamp(dir * 2.8 * Math.sin(uu * Math.PI), -3.5, 3.5);
    } else {
      const lu = (u - 0.62) / 0.38;
      const settle = Math.sin(lu * Math.PI) * Math.exp(-2.4 * lu);
      dy = 3.2 * settle;
      impact = Math.pow(clamp(1 - lu * 1.9, 0, 1), 1.35);
    }

    return {
      dy,
      scaleX: 1,
      scaleY: 1,
      tiltDeg: clamp(tiltDeg, -3.5, 3.5),
      impact: clamp(impact, 0, 1),
      airborne: clamp(airborne, 0, 1),
      shadowScale: clamp(1 - airborne * 0.32 + impact * 0.08, 0.62, 1.12),
      shadowAlpha: clamp(1 - airborne * 0.44 + impact * 0.14, 0.48, 1.15),
    };
  }

  /**
   * 语义键起跳联动解算（evalYazaiTriggerJump）：
   * 芽仔在多个语义键触发事件之间自动执行「触发前 0.35s 抛物线起跳跃向目标键 → 卡点精准落脚下沉」的刚体轨迹，
   * 始终保持 scaleX === scaleY === 1、倾角 <= ±3.5°，并自动对齐语义键上沿 footY 避免遮挡中文标签。
   */
  function evalYazaiTriggerJump(t, triggers = [], kbOpts = {}, opts = {}) {
    const valid = (Array.isArray(triggers) ? triggers : [])
      .filter((tr) => tr && Number.isFinite(tr.at))
      .slice()
      .sort((a, b) => a.at - b.at);
    if (!valid.length) {
      const basePt = getKeyboardKeyPoint(opts.startKeyId || 'space', kbOpts);
      const hop = evalYazaiHop(t, opts);
      return {
        x: basePt.footX ?? basePt.x,
        y: basePt.footY ?? basePt.y,
        keyId: basePt.key,
        ...hop,
      };
    }

    const airDur = opts.hopAirDur ?? 0.35;
    const bounceAmp = opts.bounceAmp ?? 42;
    const startKeyId = opts.startKeyId || valid[0].keyId;
    const keyPtOf = (kid) => {
      const p = getKeyboardKeyPoint(kid, kbOpts);
      return {x: p.footX ?? p.x, y: p.footY ?? p.y, key: p.key, color: p.color};
    };

    let x = keyPtOf(startKeyId).x;
    let y = keyPtOf(startKeyId).y;
    let curKeyId = startKeyId;
    let dy = 0;
    let tiltDeg = 0;
    let impact = 0;
    let airborne = 0;
    let activeColor = valid[0].color || PALETTE.blue;

    for (let i = 0; i < valid.length; i++) {
      const tr = valid[i];
      const prevKeyId = i === 0 ? startKeyId : valid[i - 1].keyId;
      const fromPt = keyPtOf(prevKeyId);
      const toPt = keyPtOf(tr.keyId);
      const dt = t - tr.at;

      if (dt < -airDur) {
        if (i === 0) {
          x = fromPt.x;
          y = fromPt.y;
          curKeyId = prevKeyId;
        }
        break;
      }

      if (dt >= -airDur && dt < 0) {
        // 触发前 0.35s：向目标语义键做干净抛物线起跳弧线（严格等比不变形）
        const u = (dt + airDur) / airDur;
        const arc = 4 * u * (1 - u);
        x = lerp(fromPt.x, toPt.x, inOutC(u));
        y = lerp(fromPt.y, toPt.y, inOutC(u));
        dy = -bounceAmp * arc;
        airborne = arc;
        const dx = toPt.x - fromPt.x;
        const dir = Math.abs(dx) > 10 ? Math.sign(dx) : (i % 2 === 0 ? 1 : -1);
        tiltDeg = clamp(dir * 3.2 * Math.sin(u * Math.PI), -3.5, 3.5);
        curKeyId = tr.keyId;
        activeColor = tr.color || toPt.color || PALETTE.blue;
        break;
      }

      // dt >= 0：已落脚到当前语义键
      x = toPt.x;
      y = toPt.y;
      curKeyId = tr.keyId;
      activeColor = tr.color || toPt.color || PALETTE.blue;
      const landDur = opts.hopLandDur ?? 0.36;
      if (dt <= landDur) {
        const lu = dt / landDur;
        const pressIn = Math.sin(clamp(lu / 0.14, 0, 1) * Math.PI * 0.5);
        const keySink = pressIn * clamp(1 - lu * 1.15, 0, 1);
        dy = 4.0 * keySink;
        impact = Math.pow(clamp(1 - lu * 1.4, 0, 1), 1.3);
        tiltDeg = 0;
      }
    }

    return {
      x,
      y,
      keyId: curKeyId,
      color: activeColor,
      dy,
      scaleX: 1,
      scaleY: 1,
      tiltDeg: clamp(tiltDeg, -3.5, 3.5),
      impact: clamp(impact, 0, 1),
      airborne: clamp(airborne, 0, 1),
      shadowScale: clamp(1 - airborne * 0.34 + impact * 0.08, 0.60, 1.12),
      shadowAlpha: clamp(1 - airborne * 0.46 + impact * 0.14, 0.46, 1.15),
    };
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
      const dispatched = slot.dispatchCharacterDraw(ctx, img, poseCfg, x, y, opts, 'os-pop-collage');
      if (dispatched && dispatched.handled) return dispatched;
    }
    if (!img || !poseCfg) return;
    const h = opts.h ?? 360;
    const refH = poseCfg.refH || poseCfg.height || img.height || 520;
    const k = h / refH;
    const drawW = (poseCfg.width || img.width) * k;
    const drawH = (poseCfg.height || img.height) * k;
    const t = opts.t ?? 0;

    // 模式 / 融合态解析：
    //   'keyboard'     -> 3D 键盘互动前舞台态（双脚稳踩键盘表面 + 柔和椭圆接触投影 + 刚体抛物线起跳踩键，绝不压扁变形）
    //   'ios-widget'   -> 圆角微投影白卡 + 高彩像素马赛克衬底（嫩芽破框探出卡顶）
    //   'figma-select' -> 干净透明体 + 自动外挂 Figma 蓝锚点选框与尺寸标
    //   'peek' / 'none'-> 干净透明体（P6_peek_widget 默认双爪扒窗/卡上沿，零悬浮）
    let fusion = opts.mode || opts.fusion || null;
    if (!fusion) {
      if (opts.iosWidget === true) fusion = 'ios-widget';
      else if (opts.figmaSelect === true) fusion = 'figma-select';
      else if (opts.figmaSelect === false) fusion = 'none';
      else if (poseCfg.peek) fusion = 'peek';
      else if (poseCfg.edgeStyle === 'figma-select') fusion = 'figma-select';
      else fusion = 'none';
    }
    const useKeyboard = fusion === 'keyboard';
    const useIosWidget = fusion === 'ios-widget';
    const useFigmaSelect = fusion === 'figma-select';

    let enterS = 1;
    let enterA = 1;
    if (Number.isFinite(opts.enterAt)) {
      const p = P(t, opts.enterAt, opts.enterDur ?? 0.34);
      if (p <= 0) return;
      enterS = lerp(0.84, 1, outBack(p, 1.45));
      enterA = clamp(p * 3);
    }

    // 硬规则：微呼吸也必须严格等比（同时作用于 sx 与 sy），绝不单轴压扁头盔与面罩！
    const breathAmp = opts.breathAmp ?? (poseCfg.peek ? 0.005 : (useKeyboard ? 0.006 : 0.009));
    const breathS = breathAmp ? 1 + breathAmp * Math.sin(2.4 * t + (opts.seed ?? 0)) : 1;
    const swayRot = opts.swayDeg ? deg(opts.swayDeg) * Math.sin(1.7 * t + (opts.seed ?? 0)) : 0;

    // keyboard 模式下默认以 foot 为落点锚点，确保脚底直接稳贴 3D 键盘表面
    const anchorMode = opts.anchor || (useKeyboard ? 'foot' : (poseCfg.peek ? 'ledge' : null));
    let anchorPt = null;
    if (anchorMode === 'ledge' && poseCfg.anchors?.ledge) {
      anchorPt = poseCfg.anchors.ledge;
    } else if (anchorMode === 'foot' && poseCfg.anchors?.foot) {
      anchorPt = poseCfg.anchors.foot;
    } else if (anchorMode === 'headTop' && poseCfg.anchors?.headTop) {
      anchorPt = poseCfg.anchors.headTop;
    }
    const ax = anchorPt ? anchorPt.x * drawW : drawW * 0.5;
    const ay = anchorPt ? anchorPt.y * drawH : drawH * 0.5;

    const hop = opts.hopState
      ? {scaleX: 1, scaleY: 1, tiltDeg: 0, impact: 0, airborne: 0, shadowScale: 1, shadowAlpha: 1, ...opts.hopState, scaleX: 1, scaleY: 1}
      : (useKeyboard
        ? evalYazaiHop(t, opts)
        : {dy: 0, scaleX: 1, scaleY: 1, tiltDeg: 0, impact: 0, airborne: 0, shadowScale: 1, shadowAlpha: 1});
    const drawY = y + (hop.dy || 0);
    // 硬规则：强制严格等比缩放（Math.abs(sx) === Math.abs(sy)），宇航员圆头盔与黑面罩永不变形！
    const rawScale = opts.s ?? Math.abs(opts.scaleY ?? opts.scaleX ?? 1);
    const flipSign = (opts.flipX || (opts.scaleX !== undefined && opts.scaleX < 0)) ? -1 : 1;
    const uniformS = Math.abs(rawScale) * enterS * breathS;
    const sx = flipSign * uniformS;
    const sy = uniformS;
    const tiltRad = deg(clamp(hop.tiltDeg || 0, -3.5, 3.5));
    const rot = (opts.r ?? 0) + swayRot + tiltRad;
    const alpha = (opts.a ?? 1) * enterA;
    if (alpha <= 0) return;

    // 主体实际包围盒（优先贴合 contentBox，兼容水平翻转 scaleX < 0）
    const cb = poseCfg.contentBox || {x: 0, y: 0, w: 1, h: 1};
    const absSx = Math.abs(sx);
    const absSy = Math.abs(sy);
    const bodyX = sx >= 0
      ? x + (cb.x * drawW - ax) * absSx
      : x + (ax - (cb.x + cb.w) * drawW) * absSx;
    const bodyY = drawY + (cb.y * drawH - ay) * absSy;
    const bodyW = cb.w * drawW * absSx;
    const bodyH = cb.h * drawH * absSy;

    // mode: 'keyboard' —— 脚底柔和椭圆接触投影（锚定在键盘平面 y，起跳时自然收轻、落地时压实）
    if (useKeyboard) {
      const footRx = Math.max(28, cb.w * drawW * enterS * 0.38) * hop.shadowScale;
      const footRy = Math.max(8, footRx * 0.25);
      const shadowY = y + 3;
      ctx.save();
      // 外层柔和环境脚影
      ctx.globalAlpha = alpha * 0.14 * hop.shadowAlpha;
      ctx.fillStyle = 'rgba(15, 23, 42, 1)';
      ctx.beginPath();
      ctx.ellipse(x, shadowY, footRx * 1.24, footRy * 1.32, 0, 0, TAU);
      ctx.fill();
      // 内层紧贴键盘表面的核心椭圆接触投影 rgba(15, 23, 42, 0.22)
      ctx.globalAlpha = alpha * hop.shadowAlpha;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
      ctx.beginPath();
      ctx.ellipse(x, shadowY, footRx * 0.88, footRy * 0.86, 0, 0, TAU);
      ctx.fill();

      // 落地瞬间脚下可选发光波纹冲击环
      if (hop.impact > 0.08) {
        const impCol = opts.impactColor || PALETTE.blue;
        const ringP = 1 - hop.impact;
        const rRx = footRx * lerp(0.95, 2.05, outC(ringP));
        const rRy = rRx * 0.34;
        ctx.strokeStyle = impCol;
        ctx.globalAlpha = alpha * hop.impact * 0.72;
        ctx.lineWidth = 3.0;
        ctx.beginPath();
        ctx.ellipse(x, shadowY, rRx, rRy, 0, 0, TAU);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (useIosWidget) {
      const cardW = Math.max(bodyW * 1.12, bodyH * 0.78);
      const cardH = bodyH * 0.78;
      const cardX = bodyX + (bodyW - cardW) * 0.5;
      const cardY = bodyY + bodyH * 0.21;
      const cardR = Math.round(Math.min(cardW, cardH) * 0.20);
      const innerPad = Math.max(8, Math.round(cardW * 0.055));
      ctx.save();
      ctx.globalAlpha *= alpha;
      drawWidgetCard(ctx, cardX, cardY, cardW, cardH, {
        theme: 'light',
        radius: cardR,
        progress: 1,
      });
      drawMosaicPatch(ctx, cardX + innerPad, cardY + innerPad, cardW - innerPad * 2, cardH - innerPad * 2, {
        cellSize: Math.max(14, Math.round((cardW - innerPad * 2) / 8)),
        variant: opts.widgetVariant || 'pop',
        seed: opts.widgetSeed ?? (opts.seed ?? 42) + 193,
        radius: Math.max(8, Math.round(cardR - innerPad * 0.65)),
        progress: 1,
      });
      ctx.restore();
    }

    if (useFigmaSelect && opts.figmaBehind) {
      drawSelectionBox(ctx, {x: bodyX - 10, y: bodyY - 10, w: bodyW + 20, h: bodyH + 20}, {
        progress: opts.figmaProgress ?? 1,
        dragReveal: false,
        handleRadius: 6.5,
        rotateStem: 26,
        label: opts.figmaLabel || null,
        badgeText: opts.figmaBadge || `${Math.round(bodyW)} × ${Math.round(bodyH)}`,
        alpha,
      });
    }

    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.translate(x, drawY);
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

    if (useFigmaSelect && !opts.figmaBehind) {
      drawSelectionBox(ctx, {x: bodyX - 10, y: bodyY - 10, w: bodyW + 20, h: bodyH + 20}, {
        progress: opts.figmaProgress ?? 1,
        dragReveal: false,
        handleRadius: 6.5,
        rotateStem: 26,
        label: opts.figmaLabel || null,
        badgeText: opts.figmaBadge || `${Math.round(bodyW)} × ${Math.round(bodyH)}`,
        alpha,
      });
    }
  }

  /* ---------------- 13. 舞台一键装配 ---------------- */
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
    const iconCache = createIconCache();

    return {
      preset,
      width: W,
      height: H,
      subTop,
      subH,
      focal,
      safe,
      ctx,
      iconCache,
      resetCtx: (targetCtx = ctx) => resetCtx(targetCtx),
      renderMacMenuBar: (t, mOpts = {}, targetCtx = ctx) =>
        renderMacMenuBar(targetCtx, t, {width: W, height: H, ...mOpts}),
      renderMacCanvasBg: (t, mOpts = {}, targetCtx = ctx) =>
        renderMacCanvasBg(targetCtx, t, {width: W, height: H, subTop, ...mOpts}),
      renderStageBg: (t, bgOpts = {}, targetCtx = ctx) =>
        renderStageBg(targetCtx, t, {width: W, height: H, subTop, ...bgOpts}),
      renderCalendarBg: (t, cOpts = {}, targetCtx = ctx) =>
        renderCalendarBg(targetCtx, t, {width: W, height: H, subTop, ...cOpts}),
      getKeyboardGeometry: (kOpts = {}) =>
        getKeyboardGeometry({width: W, height: H, subTop, ...kOpts}),
      getKeyboardKeyPoint: (keyName, kOpts = {}) =>
        getKeyboardKeyPoint(keyName, {width: W, height: H, subTop, ...kOpts}),
      renderPerspectiveKeyboard: (t, kOpts = {}, targetCtx = ctx) =>
        renderPerspectiveKeyboard(targetCtx, t, {width: W, height: H, subTop, ...kOpts}),
      drawMagicKeyboard: (t, kOpts = {}, targetCtx = ctx) =>
        drawMagicKeyboard(targetCtx, t, {width: W, height: H, subTop, ...kOpts}),
      renderKeyboardTriggers: (t, kOpts = {}, targetCtx = ctx) =>
        renderKeyboardTriggers(targetCtx, t, {width: W, height: H, subTop, ...kOpts}),
      evalYazaiTriggerJump: (t, triggers, kOpts = {}, jOpts = {}) =>
        evalYazaiTriggerJump(t, triggers, {width: W, height: H, subTop, ...kOpts}, jOpts),
      renderFloatingIcons: (t, iOpts = {}, targetCtx = ctx) =>
        renderFloatingIcons(targetCtx, t, iconCache, {width: W, height: H, subTop, ...iOpts}),
      renderStageBackdrop: (t, bOpts = {}, targetCtx = ctx) => {
        const bgMode = bOpts.bgMode || DEFAULT_BG_MODE;
        if (bgMode === 'calendar') {
          renderCalendarBg(targetCtx, t, {width: W, height: H, subTop, ...(bOpts.calendar || {})});
        } else {
          renderMacCanvasBg(targetCtx, t, {width: W, height: H, subTop, ...(bOpts.mac || bOpts.canvas || {})});
        }
        if (bOpts.keyboard !== false) {
          renderPerspectiveKeyboard(targetCtx, t, {width: W, height: H, subTop, ...(bOpts.keyboard || {})});
        }
        if (bOpts.icons !== false) {
          renderFloatingIcons(targetCtx, t, iconCache, {width: W, height: H, subTop, ...(bOpts.icons || {})});
        }
      },
      drawMacWindow: (rect, wOpts = {}, targetCtx = ctx) => drawMacWindow(targetCtx, rect, wOpts),
      drawSpotlightBar: (rect, sOpts = {}, targetCtx = ctx) => drawSpotlightBar(targetCtx, rect, sOpts),
      drawMosaicPatch: (x, y, w, h, mOpts = {}, targetCtx = ctx) => drawMosaicPatch(targetCtx, x, y, w, h, mOpts),
      drawWidgetCard: (x, y, w, h, wOpts = {}, targetCtx = ctx) => drawWidgetCard(targetCtx, x, y, w, h, wOpts),
      drawSelectionBox: (rect, sOpts = {}, targetCtx = ctx) => drawSelectionBox(targetCtx, rect, sOpts),
      drawBubble: (x, y, text, bOpts = {}, targetCtx = ctx) => drawBubble(targetCtx, x, y, text, bOpts),
      drawSpringOSWindow: (win, spState, wOpts = {}, targetCtx = ctx) => drawSpringOSWindow(targetCtx, win, spState, wOpts),
      drawCursorCausalClick: (cursorPath, t, cOpts = {}, targetCtx = ctx) => drawCursorCausalClick(targetCtx, cursorPath, t, cOpts),
      drawAppleKineticHeadline: (text, state, kOpts = {}, targetCtx = ctx) => drawAppleKineticHeadline(targetCtx, text, state, kOpts),
      renderTransitions: (t, cuts, tOpts = {}, targetCtx = ctx) =>
        renderTransitions(targetCtx, t, cuts, {width: W, height: H, subTop, ...tOpts}),
      renderSubtitleBand: (sOpts = {}, targetCtx = ctx) =>
        drawSubBand(targetCtx, {width: W, height: H, subTop, ...sOpts}),
      renderSubtitle: (t, tl, sOpts = {}, targetCtx = ctx) => {
        if (sOpts.nosub) return;
        drawSubBand(targetCtx, {width: W, height: H, subTop, ...sOpts});
        drawSubtitle(targetCtx, t, tl, {width: W, height: H, subTop, ...sOpts});
      },
      yazai: (img, poseCfg, x, y, o, targetCtx = ctx) => drawYazaiSprite(targetCtx, img, poseCfg, x, y, o),
      character: (img, poseCfg, x, y, o, targetCtx = ctx) => drawYazaiSprite(targetCtx, img, poseCfg, x, y, o),
    };
  }

  
  /* ---------------- Motion Core 2.0 确定性 OS 波普动效原语（零 Math.random / 零 strokeText） ---------------- */
  function roundNum(n, digits = 3) {
    const f = Math.pow(10, digits);
    return Math.round((Number(n) || 0) * f) / f;
  }

  /** 本地闭式阻尼弹簧解析解（独立于外部加载顺序，与 motion-core.evalDampedSpring 数学同构）。 */
  function evalClosedSpring(dt, {k = 280, c = 18, m = 1, from = 0, to = 1, v0 = 0} = {}) {
    const t = Number(dt) || 0;
    if (t <= 0) return {value: from, velocity: v0, settled: false};
    const omega0 = Math.sqrt(Math.max(1e-4, k) / Math.max(1e-4, m));
    const zeta = Math.max(0, c) / (2 * Math.sqrt(Math.max(1e-4, k) * Math.max(1e-4, m)));
    const x0 = from - to;
    let x = 0;
    let dx = 0;
    if (zeta < 0.999) {
      const omegaD = omega0 * Math.sqrt(Math.max(0, 1 - zeta * zeta));
      const env = Math.exp(-zeta * omega0 * t);
      const A = x0;
      const B = (v0 + zeta * omega0 * x0) / Math.max(1e-6, omegaD);
      const cosT = Math.cos(omegaD * t);
      const sinT = Math.sin(omegaD * t);
      x = env * (A * cosT + B * sinT);
      dx = env * ((-zeta * omega0 * A + omegaD * B) * cosT + (-zeta * omega0 * B - omegaD * A) * sinT);
    } else {
      const env = Math.exp(-omega0 * t);
      const A = x0;
      const B = v0 + omega0 * x0;
      x = env * (A + B * t);
      dx = env * (B - omega0 * (A + B * t));
    }
    const ref = Math.max(1, Math.abs(to - from));
    const settled = Math.abs(x) < 1e-3 * ref && Math.abs(dx) < 1e-2 * ref;
    return {value: settled ? to : to + x, velocity: settled ? 0 : dx, settled};
  }

  /**
   * Apple 发布会感弹簧物理窗口（drawSpringOSWindow）：
   *  - 支持弹出（pop）、层叠（stack）、物理撞开回弹（bump）、Z 轴景深穿窗推镜（through-zoom）
   *  - springState 可直接传 { scale, scaleX, scaleY, dx, dy, rot, z, alpha }，
   *    或传时间描述 { t, at, mode, k, c, m, bumpAt, bumpDx, bumpDy, bumpRot, zoomProgress } 自动解算闭式弹簧
   *  - 支持 opts.renderContent(ctx, contentRect, state) 在窗口内容区安全裁切渲染
   */
  function drawSpringOSWindow(ctx, win, springState = {}, opts = {}) {
    if (!ctx || !win || !(Number(win.w) > 0 && Number(win.h) > 0)) return null;
    const x = Number(win.x) || 0;
    const y = Number(win.y) || 0;
    const w = Number(win.w);
    const h = Number(win.h);
    const st = springState && typeof springState === 'object' ? springState : {};
    const mode = String(st.mode || opts.mode || 'pop');

    let scaleX = Number.isFinite(Number(st.scaleX)) ? Number(st.scaleX) : (Number.isFinite(Number(st.scale)) ? Number(st.scale) : 1);
    let scaleY = Number.isFinite(Number(st.scaleY)) ? Number(st.scaleY) : (Number.isFinite(Number(st.scale)) ? Number(st.scale) : 1);
    let dx = Number(st.dx) || 0;
    let dy = Number(st.dy) || 0;
    let rot = Number(st.rot) || 0;
    let z = Number.isFinite(Number(st.z)) ? Number(st.z) : 1;
    let alpha = Number.isFinite(Number(st.alpha)) ? clamp(Number(st.alpha), 0, 1) : 1;
    let settled = true;

    // 若传入 t 与 at，自动执行闭式欠阻尼弹簧物理
    if (Number.isFinite(Number(st.t)) && Number.isFinite(Number(st.at))) {
      const dt = Number(st.t) - Number(st.at);
      if (dt < 0) {
        return {
          rect: {x, y, w, h},
          contentRect: {x, y: y + 48, w, h: Math.max(0, h - 48)},
          transform: {x, y, scaleX: 0, scaleY: 0, rot: 0, alpha: 0, z: 0},
          settled: false,
          visible: false,
        };
      }
      const sp = evalClosedSpring(dt, {
        k: Number(st.k ?? 290),
        c: Number(st.c ?? 17),
        m: Number(st.m ?? 1),
        from: Number(st.fromScale ?? 0.62),
        to: 1,
        v0: Number(st.v0 ?? 1.8),
      });
      scaleX *= Math.max(0.05, sp.value);
      scaleY *= Math.max(0.05, sp.value);
      dy += (1 - clamp(sp.value, 0, 1.15)) * (Number(st.dropPx ?? 34));
      alpha *= clamp(dt / 0.08, 0, 1);
      settled = sp.settled;

      if (mode === 'stack') {
        const depthIdx = Math.max(0, Number(st.depthIndex ?? 0));
        scaleX *= Math.pow(0.955, depthIdx);
        scaleY *= Math.pow(0.955, depthIdx);
        dy -= depthIdx * 18;
        alpha *= Math.max(0.55, 1 - depthIdx * 0.14);
      }

      if (Number.isFinite(Number(st.bumpAt)) && Number(st.t) >= Number(st.bumpAt)) {
        const bdt = Number(st.t) - Number(st.bumpAt);
        const bSp = evalClosedSpring(bdt, {
          k: Number(st.bumpK ?? 220),
          c: Number(st.bumpC ?? 14),
          from: 0,
          to: 1,
          v0: 2.6,
        });
        const bVal = bSp.value;
        dx += (Number(st.bumpDx ?? 160)) * bVal;
        dy += (Number(st.bumpDy ?? -16)) * bVal;
        rot += (Number(st.bumpRot ?? 0.08)) * bVal;
        if (st.bumpFade) alpha *= clamp(1 - Math.max(0, (bdt - 0.18) / 0.32), 0, 1);
        settled = settled && bSp.settled;
      }

      if (mode === 'through-zoom') {
        const zp = clamp(Number(st.zoomProgress ?? 0), 0, 1);
        const ez = inOutC(zp);
        z = lerp(1, Number(st.zoomTarget ?? 2.85), ez);
        scaleX *= z;
        scaleY *= z;
        alpha *= clamp(1 - Math.max(0, (zp - 0.72) / 0.28), 0, 1);
      }
    } else if (mode === 'through-zoom' && z !== 1) {
      scaleX *= z;
      scaleY *= z;
    }

    if (alpha <= 0.005 || scaleX <= 0.01 || scaleY <= 0.01) {
      return {
        rect: {x, y, w, h},
        contentRect: {x, y: y + 48, w, h: Math.max(0, h - 48)},
        transform: {x: roundNum(x + dx, 2), y: roundNum(y + dy, 2), scaleX: roundNum(scaleX, 4), scaleY: roundNum(scaleY, 4), rot: roundNum(rot, 4), alpha: 0, z: roundNum(z, 3)},
        settled,
        visible: false,
      };
    }

    const theme = (opts.theme || win.theme) === 'dark' ? 'dark' : 'light';
    const radius = Number(opts.radius ?? win.radius ?? 22);
    const titleBarH = Number(opts.titleBarHeight ?? win.titleBarHeight ?? 48);
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const elevation = clamp(Number(opts.elevation ?? 1) * Math.max(0.7, (scaleX + scaleY) * 0.5), 0.5, 2.2);

    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.translate(cx + dx, cy + dy);
    if (rot) ctx.rotate(rot);
    ctx.scale(scaleX, scaleY);
    ctx.translate(-cx, -cy);

    // 动态景深双层阴影（随弹簧缩放与 Z 轴起伏实时变化）
    ctx.save();
    ctx.shadowColor = theme === 'dark' ? 'rgba(8, 12, 24, 0.42)' : 'rgba(15, 23, 42, 0.16)';
    ctx.shadowBlur = Math.round(34 * elevation);
    ctx.shadowOffsetY = Math.round(16 * elevation);
    ctx.fillStyle = theme === 'dark' ? '#161C2B' : '#FFFFFF';
    addRoundRectPath(ctx, x, y, w, h, radius);
    ctx.fill();
    ctx.restore();

    // 窗口裁切内容区 + 标题栏
    ctx.save();
    addRoundRectPath(ctx, x, y, w, h, radius);
    ctx.clip();

    // 磨砂标题栏
    ctx.fillStyle = theme === 'dark' ? '#1F273B' : '#F4F6FB';
    ctx.fillRect(x, y, w, titleBarH);
    ctx.fillStyle = theme === 'dark' ? 'rgba(255,255,255,0.09)' : 'rgba(28,35,51,0.08)';
    ctx.fillRect(x, y + titleBarH - 1, w, 1);

    // 经典红/黄/绿三圆点交通灯
    const dotY = y + titleBarH * 0.5;
    const dotR = clamp(titleBarH * 0.15, 5.5, 7.5);
    const dots = ['#FF5F56', '#FFBD2E', '#27C93F'];
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = dots[i];
      ctx.beginPath();
      ctx.arc(x + 24 + i * (dotR * 3.1), dotY, dotR, 0, TAU);
      ctx.fill();
    }

    // 标题文字（商用安全字体优先，零 strokeText）
    const titleStr = opts.title ?? win.title ?? '';
    if (titleStr) {
      const tSize = Math.round(clamp(titleBarH * 0.36, 15, 22));
      ctx.fillStyle = theme === 'dark' ? 'rgba(241, 245, 255, 0.90)' : '#2B3447';
      ctx.font = `700 ${tSize}px ${opts.fontFamily || '"Alibaba PuHuiTi", "Smiley Sans", sans-serif'}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(titleStr), x + w * 0.5, dotY + 1);
    }

    // 右上角可选红/蓝角标胶囊
    const badgeStr = opts.badge ?? win.badge ?? '';
    if (badgeStr) {
      const bFont = `800 15px ${opts.fontFamily || '"Alibaba PuHuiTi", sans-serif'}`;
      const bw = Math.max(36, tw(ctx, String(badgeStr), bFont) + 20);
      const bh = 26;
      const bx = x + w - bw - 16;
      const by = dotY - bh * 0.5;
      ctx.fillStyle = opts.badgeBg || win.badgeBg || PALETTE.blue;
      addRoundRectPath(ctx, bx, by, bw, bh, bh * 0.5);
      ctx.fill();
      ctx.fillStyle = opts.badgeColor || '#FFFFFF';
      ctx.font = bFont;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(badgeStr), bx + bw * 0.5, dotY + 1);
    }

    const contentRect = {x, y: y + titleBarH, w, h: Math.max(0, h - titleBarH)};
    if (typeof opts.renderContent === 'function') {
      ctx.save();
      ctx.beginPath();
      ctx.rect(contentRect.x, contentRect.y, contentRect.w, contentRect.h);
      ctx.clip();
      opts.renderContent(ctx, contentRect, {scaleX, scaleY, dx, dy, rot, z, alpha, settled});
      ctx.restore();
    }

    ctx.restore(); // window clip

    // 碰撞/激活边缘高光描边
    ctx.strokeStyle = opts.borderColor || (theme === 'dark' ? 'rgba(255,255,255,0.16)' : 'rgba(186,196,216,0.92)');
    ctx.lineWidth = Number(opts.borderWidth ?? 1.8);
    addRoundRectPath(ctx, x, y, w, h, radius);
    ctx.stroke();

    ctx.restore();
    return {
      rect: {x, y, w, h},
      contentRect,
      transform: {
        x: roundNum(x + dx, 2),
        y: roundNum(y + dy, 2),
        scaleX: roundNum(scaleX, 4),
        scaleY: roundNum(scaleY, 4),
        rot: roundNum(rot, 4),
        alpha: roundNum(alpha, 4),
        z: roundNum(z, 3),
      },
      settled,
      visible: true,
    };
  }

  /**
   * OS 光标精准移动 → 按下缩放 → 涟漪波纹 + 级联系统事件（drawCursorCausalClick）：
   *  - cursorPath: [{x, y, t?, click?}, ...] 支持多航点平滑二次贝塞尔/分段插值
   *  - 点击瞬间：光标弹性按压缩放（1 → 0.80 → 1.04 → 1）+ 双层涟漪波纹 + 可选角标狂跳（1→9→47→99+）与进度条暴涨
   */
  function drawCursorCausalClick(ctx, cursorPath = [], t = 0, opts = {}) {
    if (!ctx || !Array.isArray(cursorPath) || cursorPath.length === 0) return null;
    const time = Number(t) || 0;
    const pts = cursorPath.map((p, idx) => ({
      x: Number(p.x ?? (Array.isArray(p) ? p[0] : 0)) || 0,
      y: Number(p.y ?? (Array.isArray(p) ? p[1] : 0)) || 0,
      t: Number.isFinite(Number(p.t)) ? Number(p.t) : null,
      click: Boolean(p.click),
      idx,
    }));

    // 若未在航点里写时间，用 opts.t0 + opts.moveDur 自动均匀分配
    const t0 = Number(opts.t0 ?? 0);
    const moveDur = Math.max(0.08, Number(opts.moveDur ?? 0.55));
    const timed = pts.map((p, i) => ({
      ...p,
      t: p.t !== null ? p.t : t0 + (pts.length > 1 ? (moveDur * i) / (pts.length - 1) : 0),
    }));

    // 确定当前光标位置
    let cx = timed[0].x;
    let cy = timed[0].y;
    if (timed.length >= 2) {
      if (time <= timed[0].t) {
        cx = timed[0].x;
        cy = timed[0].y;
      } else if (time >= timed[timed.length - 1].t) {
        cx = timed[timed.length - 1].x;
        cy = timed[timed.length - 1].y;
      } else {
        for (let i = 0; i < timed.length - 1; i++) {
          const a = timed[i];
          const b = timed[i + 1];
          if (time >= a.t && time <= b.t) {
            const u = clamp((time - a.t) / Math.max(1e-4, b.t - a.t), 0, 1);
            const eu = inOutC(u);
            const archY = -Math.min(44, Math.hypot(b.x - a.x, b.y - a.y) * 0.14);
            const midX = (a.x + b.x) * 0.5;
            const midY = (a.y + b.y) * 0.5 + archY;
            cx = (1 - eu) * (1 - eu) * a.x + 2 * (1 - eu) * eu * midX + eu * eu * b.x;
            cy = (1 - eu) * (1 - eu) * a.y + 2 * (1 - eu) * eu * midY + eu * eu * b.y;
            break;
          }
        }
      }
    }

    // 汇总点击时刻（航点 click:true 或 opts.clickAt / opts.clickTimes）
    const clickTimes = [];
    for (const p of timed) {
      if (p.click) clickTimes.push({t: p.t, x: p.x, y: p.y});
    }
    if (Number.isFinite(Number(opts.clickAt))) {
      const last = timed[timed.length - 1];
      clickTimes.push({t: Number(opts.clickAt), x: last.x, y: last.y});
    }
    if (Array.isArray(opts.clickTimes)) {
      const last = timed[timed.length - 1];
      for (const ct of opts.clickTimes) {
        if (Number.isFinite(Number(ct))) clickTimes.push({t: Number(ct), x: last.x, y: last.y});
      }
    }
    clickTimes.sort((a, b) => a.t - b.t);

    let clickCount = 0;
    let activeClick = null;
    for (const ck of clickTimes) {
      if (time >= ck.t) {
        clickCount += 1;
        activeClick = ck;
      }
    }

    const activeClickAge = activeClick ? time - activeClick.t : -1;
    const clicked = clickCount > 0;
    let pressScale = 1;
    if (activeClickAge >= 0 && activeClickAge < 0.22) {
      const u = activeClickAge / 0.22;
      pressScale = u < 0.42
        ? lerp(1, 0.78, outC(u / 0.42))
        : lerp(0.78, 1, outBack((u - 0.42) / 0.58, 1.6));
    }

    const rippleDur = Math.max(0.15, Number(opts.rippleDur ?? 0.48));
    const rippleMaxR = Number(opts.rippleMaxR ?? 54);
    let rippleRadius = 0;

    ctx.save();
    // 1) 双层因果点击涟漪
    for (const ck of clickTimes) {
      const age = time - ck.t;
      if (age < 0 || age > rippleDur) continue;
      const rp = clamp(age / rippleDur, 0, 1);
      const r1 = lerp(8, rippleMaxR, outC(rp));
      const r2 = lerp(4, rippleMaxR * 1.48, outC(clamp((rp - 0.1) / 0.9, 0, 1)));
      rippleRadius = Math.max(rippleRadius, r1);
      const rCol = opts.rippleColor || PALETTE.blue;

      ctx.save();
      ctx.strokeStyle = rCol;
      ctx.globalAlpha = (1 - rp) * 0.85;
      ctx.lineWidth = 3.6 * (1 - rp * 0.45);
      ctx.beginPath();
      ctx.arc(ck.x, ck.y, r1, 0, TAU);
      ctx.stroke();

      if (rp > 0.1) {
        ctx.globalAlpha = (1 - rp) * 0.42;
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.arc(ck.x, ck.y, r2, 0, TAU);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 2) 可选级联通知角标狂跳（如 1 → 9 → 47 → 99+）
    let badgeDisplay = null;
    const cascadeDur = Math.max(0.12, Number(opts.cascadeDuration ?? 0.65));
    const cascadeProgress = activeClick ? clamp(activeClickAge / cascadeDur, 0, 1) : 0;

    if (opts.badgeCascade && activeClick && activeClickAge >= 0) {
      const bc = opts.badgeCascade;
      const steps = Array.isArray(bc.steps) && bc.steps.length ? bc.steps : ['1', '9', '47', '99+'];
      const sIdx = Math.min(steps.length - 1, Math.floor(cascadeProgress * steps.length));
      badgeDisplay = String(steps[sIdx]);
      const localU = (cascadeProgress * steps.length) - sIdx;
      const popSc = localU < 0.45 ? lerp(1.32, 1.0, outC(localU / 0.45)) : 1;
      const bx = Number(bc.x ?? (activeClick.x + 36));
      const by = Number(bc.y ?? (activeClick.y - 34));
      const bFont = `800 ${Number(bc.fontSize ?? 24)}px "Alibaba PuHuiTi", sans-serif`;
      const bw = Math.max(44, tw(ctx, badgeDisplay, bFont) + 24);
      const bh = Number(bc.height ?? 38);

      ctx.save();
      ctx.translate(bx, by);
      ctx.scale(popSc, popSc);
      ctx.shadowColor = 'rgba(255, 59, 48, 0.36)';
      ctx.shadowBlur = 14;
      ctx.fillStyle = bc.bg || '#FF3B30';
      addRoundRectPath(ctx, -bw * 0.5, -bh * 0.5, bw, bh, bh * 0.5);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#FFFFFF';
      ctx.font = bFont;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeDisplay, 0, 1);
      ctx.restore();
    }

    // 3) 可选级联能量进度条暴涨
    let barValue = null;
    if (opts.progressCascade && opts.progressCascade.rect) {
      const pc = opts.progressCascade;
      const pr = pc.rect;
      const fromV = Number(pc.from ?? 0.15);
      const toV = Number(pc.to ?? 1.0);
      const spVal = activeClick && activeClickAge >= 0
        ? evalClosedSpring(activeClickAge, {k: 190, c: 13, from: fromV, to: toV}).value
        : fromV;
      barValue = clamp(spVal, 0, Number(pc.max ?? 1.15));
      const fillFrac = clamp(barValue / Math.max(0.01, Number(pc.max ?? 1)), 0, 1);

      ctx.save();
      ctx.fillStyle = pc.trackColor || 'rgba(28, 35, 51, 0.12)';
      addRoundRectPath(ctx, pr.x, pr.y, pr.w, pr.h, pr.h * 0.5);
      ctx.fill();
      if (fillFrac > 0.01) {
        ctx.fillStyle = pc.color || PALETTE.orange;
        addRoundRectPath(ctx, pr.x, pr.y, Math.max(pr.h, pr.w * fillFrac), pr.h, pr.h * 0.5);
        ctx.fill();
      }
      ctx.restore();
    }

    // 4) 苹果黑心白边矢量鼠标光标
    if (opts.showCursor !== false) {
      const sz = Number(opts.size ?? 32);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(pressScale, pressScale);
      ctx.shadowColor = 'rgba(15, 23, 42, 0.28)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 4;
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
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2.8;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
    return {
      x: roundNum(cx, 2),
      y: roundNum(cy, 2),
      clicked,
      clickCount,
      activeClickAge: roundNum(activeClickAge, 4),
      pressScale: roundNum(pressScale, 4),
      rippleRadius: roundNum(rippleRadius, 2),
      cascadeProgress: roundNum(cascadeProgress, 4),
      badgeDisplay,
      barValue: barValue !== null ? roundNum(barValue, 4) : null,
    };
  }

  /**
   * 苹果发布会级极简高对比大字弹簧动态排版（drawAppleKineticHeadline）：
   *  - 零 ctx.strokeText()，纯高对比 fillText + 可选微投影
   *  - mode: 'slam'（重量砸入+弹性回弹）| 'spring-pop'（错峰弹簧弹出）| 'squeeze-replace'（旧词被挤压替换成新词）
   */
  function drawAppleKineticHeadline(ctx, text, state = {}, opts = {}) {
    if (!ctx) return null;
    const str = String(text ?? '');
    const st = state && typeof state === 'object' ? state : {};
    const mode = String(st.mode || opts.mode || 'slam');
    const x = Number(opts.x ?? st.x ?? 960);
    const y = Number(opts.y ?? st.y ?? 420);
    const fontSize = Math.max(24, Number(opts.fontSize ?? 112));
    const fontWeight = opts.fontWeight ?? 900;
    const fontFamily = opts.fontFamily || '"Alibaba PuHuiTi", "Smiley Sans", sans-serif';
    const color = opts.color || PALETTE.ink;
    const accentColor = opts.accentColor || PALETTE.blue;
    const align = opts.align || 'center';

    const dt = Number.isFinite(Number(st.dt))
      ? Number(st.dt)
      : (Number.isFinite(Number(st.t)) && Number.isFinite(Number(st.at)) ? Number(st.t) - Number(st.at) : 1);

    if (dt < 0 && mode !== 'squeeze-replace') {
      return {x, y, scaleX: 0, scaleY: 0, alpha: 0, phase: 'before', displayText: str, settled: false};
    }

    ctx.save();
    ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';

    if (mode === 'squeeze-replace') {
      const oldText = String(opts.oldText ?? st.oldText ?? '');
      const dur = Math.max(0.12, Number(st.duration ?? opts.duration ?? 0.42));
      const p = clamp(dt / dur, 0, 1);

      if (dt < 0) {
        ctx.fillStyle = opts.oldColor || color;
        ctx.fillText(oldText || str, x, y);
        ctx.restore();
        return {x, y, scaleX: 1, scaleY: 1, alpha: 1, phase: 'before', displayText: oldText || str, settled: false};
      }

      if (p < 0.44) {
        // 旧词横向挤压并压缩淡出
        const u = p / 0.44;
        const sx = lerp(1, 0.14, inOutC(u));
        const sy = lerp(1, 1.24, outC(u));
        ctx.translate(x, y);
        ctx.scale(sx, sy);
        ctx.globalAlpha *= clamp(1 - u * 0.9, 0, 1);
        ctx.fillStyle = opts.oldColor || '#6B7487';
        ctx.fillText(oldText || str, 0, 0);
        ctx.restore();
        return {x, y, scaleX: roundNum(sx, 4), scaleY: roundNum(sy, 4), alpha: roundNum(1 - u * 0.9, 4), phase: 'squeezing', displayText: oldText || str, settled: false};
      }

      // 新词弹簧冲出回弹定格
      const postDt = dt - dur * 0.44;
      const spX = evalClosedSpring(postDt, {k: 340, c: 16, from: 0.24, to: 1, v0: 4.2});
      const spY = evalClosedSpring(postDt, {k: 340, c: 16, from: 1.28, to: 1, v0: -2.2});
      const sx = clamp(spX.value, 0.2, 1.35);
      const sy = clamp(spY.value, 0.65, 1.35);

      ctx.translate(x, y);
      ctx.scale(sx, sy);
      if (opts.shadow !== false) {
        ctx.shadowColor = 'rgba(15, 23, 42, 0.14)';
        ctx.shadowBlur = 18;
        ctx.shadowOffsetY = 8;
      }
      ctx.fillStyle = color;
      ctx.fillText(str, 0, 0);
      ctx.restore();
      return {x, y, scaleX: roundNum(sx, 4), scaleY: roundNum(sy, 4), alpha: 1, phase: spX.settled ? 'settled' : 'rebound', displayText: str, settled: spX.settled};
    }

    if (mode === 'spring-pop') {
      const chars = [...str];
      const stepSec = Number(opts.stagger ?? 0.04);
      const widths = chars.map((ch) => ctx.measureText(ch)?.width || fontSize * 0.85);
      const totalW = widths.reduce((a, b) => a + b, 0);
      let curX = align === 'center' ? x - totalW * 0.5 : (align === 'right' ? x - totalW : x);
      let allSettled = true;
      ctx.textAlign = 'left';

      for (let i = 0; i < chars.length; i++) {
        const cdt = dt - i * stepSec;
        if (cdt < 0) {
          allSettled = false;
          curX += widths[i];
          continue;
        }
        const sp = evalClosedSpring(cdt, {k: 310, c: 17, from: 0.35, to: 1, v0: 2.8});
        const sc = clamp(sp.value, 0.1, 1.35);
        const cdy = (1 - clamp(sp.value, 0, 1.15)) * 42;
        if (!sp.settled) allSettled = false;
        ctx.save();
        ctx.globalAlpha *= clamp(cdt / 0.06, 0, 1);
        ctx.translate(curX + widths[i] * 0.5, y + cdy);
        ctx.scale(sc, sc);
        ctx.fillStyle = (opts.highlightIndices && opts.highlightIndices.includes(i)) ? accentColor : color;
        ctx.fillText(chars[i], -widths[i] * 0.5, 0);
        ctx.restore();
        curX += widths[i];
      }
      ctx.restore();
      return {x, y, scaleX: 1, scaleY: 1, alpha: 1, phase: allSettled ? 'settled' : 'popping', displayText: str, settled: allSettled};
    }

    // 默认 mode === 'slam'：重量砸入 + 阻尼弹簧回弹
    const slamDur = Math.max(0.06, Number(st.slamDuration ?? 0.12));
    let sx = 1;
    let sy = 1;
    let dy = 0;
    let alpha = 1;
    let phase = 'settled';
    let settled = true;

    if (dt < slamDur) {
      const u = clamp(dt / slamDur, 0, 1);
      const k = u * u;
      sx = lerp(1.85, 0.94, k);
      sy = lerp(1.85, 0.94, k);
      dy = lerp(-38, 0, k);
      alpha = clamp(u * 3.2, 0, 1);
      phase = 'incoming';
      settled = false;
    } else {
      const postDt = dt - slamDur;
      const sp = evalClosedSpring(postDt, {k: 360, c: 18, from: 0.92, to: 1, v0: 3.2});
      const diff = clamp(sp.value - 1, -0.18, 0.22);
      sx = 1 + diff;
      sy = 1 / sx;
      phase = sp.settled ? 'settled' : 'rebound';
      settled = sp.settled;
    }

    ctx.globalAlpha *= alpha;
    ctx.translate(x, y + dy);
    ctx.scale(sx, sy);
    if (opts.shadow !== false) {
      ctx.shadowColor = 'rgba(15, 23, 42, 0.15)';
      ctx.shadowBlur = 20;
      ctx.shadowOffsetY = 9;
    }
    ctx.fillStyle = color;
    ctx.fillText(str, 0, 0);
    ctx.restore();

    return {
      x,
      y: roundNum(y + dy, 2),
      scaleX: roundNum(sx, 4),
      scaleY: roundNum(sy, 4),
      alpha: roundNum(alpha, 4),
      phase,
      displayText: str,
      settled,
    };
  }

  function getStylePhysics() {
    const lib = (root && root.JACKY_STYLE_PHYSICS) || (typeof require === "function" ? (() => { try { return require("../_shared/style-physics.js"); } catch { return null; } })() : null);
    if (!lib) return null;
    const spec = lib.getPhysicsForStyle("os-pop-collage");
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
    DEFAULT_BG_MODE,
    BG_MODES,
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
    MOSAIC_PALETTES,
    disp,
    ui,
    mono,
    clamp,
    lerp,
    prog,
    P,
    deg,
    outC,
    inOutC,
    outBack,
    springOut,
    sine,
    bump,
    mod,
    hsh,
    mulberry32,
    sway,
    shakeAt,
    addRoundRectPath,
    clearWidthCache,
    tw,
    preloadFonts,
    resetCtx,
    planTransitions,
    activeShotIndex,
    activeCutAt,
    getTransitionTransform,
    renderMacMenuBar,
    renderMacCanvasBg,
    renderStageBg,
    renderCalendarBg,
    getKeyboardGeometry,
    getKeyboardKeyPoint,
    evalKeyboardTriggers,
    renderKeyboardTriggers,
    renderPerspectiveKeyboard,
    drawMagicKeyboard,
    paintVectorAppIcon,
    createIconCache,
    getFloatingIconLayout,
    renderFloatingIcons,
    drawMacWindow,
    drawSpotlightBar,
    drawMosaicPatch,
    drawWidgetCard,
    drawSelectionBox,
    drawBubble,
    renderTransitions,
    buildSubKeys,
    tokenizeSubtitle,
    splitSubTextTwoLines,
    drawSubBand,
    drawSubtitle,
    resolveYazaiFace,
    drawYazaiFace,
    evalYazaiHop,
    evalYazaiTriggerJump,
    drawYazaiSprite,
    drawCharacterSlot,
    resolveCharacterMode,
    drawSpringOSWindow,
    drawCursorCausalClick,
    drawAppleKineticHeadline,
    getStylePhysics,
    createStage,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.OS_POP_COLLAGE = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
