/* 16-bit 像素 RPG 闯关全画布运行时引擎（library/styles/pixel-rpg-quest/engine.js）
 * 核心能力：
 *  1) 4×4 Bayer 有序像素抖动冒险世界背景（sceneTheme: 'twilight-overworld' | 'dungeon-study' | 'castle-forge' | 'starlight-boss'）：
 *     - 零平滑渐变天空，完全走确定性 4×4 Bayer 阈值矩阵像素色带 + 8fps 闪烁像素星光 + 步进像素云 + 远山城堡剪影 + 底部砖石草地路径；
 *     - 整体明度与饱和度克制，绝不抢主窗信息。
 *  2) 顶部 RPG 任务 HUD 条（renderQuestHud）：
 *     - 经典像素双线边框 + QUEST 章节徽章 + 分段式像素 HP / XP 能量条（支持进度推进与 LEVEL UP! 闪光）+ 金币/技能像素计数胶囊。
 *  3) 核心 16-bit 讲解舞台组件：
 *     - drawPixelWindow：经典 JRPG 双线阶梯像素蓝窗（奶油白阶梯边 + 海军蓝底 + 四角金色像素铆钉 + 可选标题条）
 *     - drawQuestCard：任务 / 核心结论卡
 *     - drawSkillTree / drawStepMap：01→06 闯关节点路线图 + 像素虚线路径 + 通关勾标
 *     - drawTreasureChest：宝箱开箱 + 金色像素星芒 + 掉落技能/收益徽章
 *     - drawStatBars / drawBattleCard：对比属性条 / 痛点 Boss 血条击破卡
 *     - drawPopupBadge：+100 XP / UNLOCKED! / CLEAR! 阶梯弹跳飘字
 *  4) 底部经典 JRPG 双框对话字幕条（renderSubtitle）：
 *     - 双线像素蓝底对话窗 + 左侧像素芽仔头像框 + 中间高清锐利中文粗体字幕（金/青高亮，480px 宽清晰无糊字）+ 右下闪烁像素三角 ▼。
 *  5) 像素芽仔渲染与动态表情系统（drawYazaiSprite / drawBuiltinPixelYazai）：
 *     - 强制 ctx.imageSmoothingEnabled = false 保持锐利像素边缘；
 *     - 硬纪律：严格等比刚体缩放（Math.abs(scaleX) === Math.abs(scaleY)），绝不压扁头盔/面罩；
 *     - 8–10fps 像素步进微跳 + 地面像素接触影缩放 + 轻摆（≤ ±3°）；
 *     - 支持 world-sprite（大地图/窗口旁）与 portrait-box（对话头像框特写），未入库 PNG 时内置清晰 16-bit 代码像素芽仔与 14×10 动态像素面罩表情。
 *  6) 4 种 RPG 像素专属转场自动轮换（同种不连 3 次）：pixel-wipe / battle-iris / scroll-overworld / dither-dissolve。
 *
 * 确定性约束：零 Math.random()，跨序 seek(t) 逐像素一致。
 * 兼容：浏览器 <script> 挂载 window.PIXEL_RPG_QUEST，同时支持 Node require / import 单元测试。
 */
(function (root) {
  'use strict';

  const W_DEFAULT = 1920;
  const H_DEFAULT = 1080;
  const TAU = Math.PI * 2;
  const PIXEL_UNIT = 4;
  const BRAND_BAR_HEIGHT = 6;
  const DEFAULT_SCENE_THEME = 'twilight-overworld';
  const SCENE_THEMES = Object.freeze([
    'twilight-overworld',
    'dungeon-study',
    'castle-forge',
    'starlight-boss',
  ]);

  /* ---------------- 1. 共享三画幅预设（优先复用 _shared/format.js） ---------------- */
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

  /* ---------------- 2. 16-bit JRPG 色板、4×4 Bayer 矩阵与字体 ---------------- */
  const PALETTE = Object.freeze({
    paper: '#0E1A3D',
    skyDeep: '#0E1A3D',
    skyMid: '#162A5C',
    skyHorizon: '#243F7A',
    panelBg: '#112456',
    panelBgDark: '#0B1738',
    panelInner: '#284A94',
    panelBorder: '#F6F2E4',
    gold: '#FFD15C',
    goldDark: '#C48A18',
    goldLight: '#FFF0B3',
    hpGreen: '#44D67B',
    hpGreenDark: '#1F8A49',
    alertRed: '#FF5964',
    alertRedDark: '#A62332',
    cyan: '#5CE6FF',
    cyanDark: '#178DA8',
    cream: '#F6F2E4',
    ink: '#F6F2E4',
    outline: '#141B30',
    sprout: '#7AB826',
    sproutDark: '#477A14',
    orange: '#FF8A3D',
    grassTop: '#3B9C55',
    grassMid: '#256E3C',
    grassDark: '#1A4F2D',
    soil: '#4B3746',
    soilDark: '#30222F',
    brickLight: '#565278',
    brickMid: '#3C395A',
    brickDark: '#26233B',
    muted: '#8FA7D8',
    shadow: 'rgba(7, 12, 30, 0.62)',
    accentA: '#FFD15C',
    accentB: '#5CE6FF',
  });

  const BAYER_4X4 = Object.freeze([
    Object.freeze([0, 8, 2, 10]),
    Object.freeze([12, 4, 14, 6]),
    Object.freeze([3, 11, 1, 9]),
    Object.freeze([15, 7, 13, 5]),
  ]);

  const THEME_BANDS = Object.freeze({
    'twilight-overworld': Object.freeze({
      sky: ['#0B1533', '#0E1A3D', '#162A5C', '#213C76'],
      mountainFar: '#162752',
      mountainNear: '#1E3466',
      castle: '#132145',
      castleGlow: '#FFD15C',
      groundTop: '#3B9C55',
      groundMid: '#256E3C',
      groundBrick: '#4D4768',
      groundBrickDark: '#302C47',
      starColor: '#F6F2E4',
      starAccent: '#5CE6FF',
    }),
    'dungeon-study': Object.freeze({
      sky: ['#090F22', '#101933', '#172344', '#202E57'],
      mountainFar: '#141D38',
      mountainNear: '#1C284A',
      castle: '#121A33',
      castleGlow: '#FF9E44',
      groundTop: '#565B7D',
      groundMid: '#3C405E',
      groundBrick: '#353852',
      groundBrickDark: '#212338',
      starColor: '#FFD15C',
      starAccent: '#FF8A3D',
    }),
    'castle-forge': Object.freeze({
      sky: ['#140F29', '#1D173A', '#29204C', '#3A2854'],
      mountainFar: '#1B1636',
      mountainNear: '#271E47',
      castle: '#16122E',
      castleGlow: '#FFD15C',
      groundTop: '#5A4D70',
      groundMid: '#3F3554',
      groundBrick: '#4A3C5C',
      groundBrickDark: '#2A2138',
      starColor: '#FFE8A3',
      starAccent: '#FF8A3D',
    }),
    'starlight-boss': Object.freeze({
      sky: ['#080D22', '#0D1738', '#152556', '#213575'],
      mountainFar: '#101B40',
      mountainNear: '#19295B',
      castle: '#0D1533',
      castleGlow: '#5CE6FF',
      groundTop: '#3A4E82',
      groundMid: '#253561',
      groundBrick: '#2C3D6E',
      groundBrickDark: '#1A2547',
      starColor: '#F6F2E4',
      starAccent: '#FFD15C',
    }),
  });

  const FONTS = Object.freeze({
    display: '"Alibaba PuHuiTi", "Smiley Sans", "Noto Sans SC", "Microsoft YaHei", sans-serif',
    ui: '"Alibaba PuHuiTi", "Noto Sans SC", "Microsoft YaHei", sans-serif',
    pixel: '"SF Mono", "Menlo", "Monaco", "Courier New", monospace',
    mono: '"SF Mono", "Menlo", "Monaco", "Courier New", monospace',
  });

  const disp = (s, w = 800) => `${w} ${s}px ${FONTS.display}`;
  const ui = (s, w = 700) => `${w} ${s}px ${FONTS.ui}`;
  const pix = (s, w = 800) => `${w} ${s}px ${FONTS.pixel}`;
  const mono = pix;

  const HIGHLIGHTS = Object.freeze({
    A: Object.freeze({bg: PALETTE.gold, fg: PALETTE.outline, textColor: PALETTE.gold, shade: PALETTE.goldDark}),
    B: Object.freeze({bg: PALETTE.cyan, fg: PALETTE.outline, textColor: PALETTE.cyan, shade: PALETTE.cyanDark}),
    emphasis: Object.freeze({bg: '#1B445E', fg: PALETTE.hpGreen, stroke: PALETTE.hpGreen}),
  });

  const TRANSITION_KINDS = Object.freeze(['pixel-wipe', 'battle-iris', 'scroll-overworld', 'dither-dissolve']);
  const FX_SPEC = Object.freeze({
    'pixel-wipe': Object.freeze([0.24, 0.52]),
    'battle-iris': Object.freeze([0.26, 0.54]),
    'scroll-overworld': Object.freeze([0.24, 0.52]),
    'dither-dissolve': Object.freeze([0.22, 0.48]),
  });

  /* ---------------- 3. 14×10 动态像素面罩表情（与其余风格兼容并补充 thinking 别名） ---------------- */
  const YAZAI_FACE_PALETTE = Object.freeze({
    e: '#5CE6FF', // 亮青电子眼
    m: '#F6F2E4', // 奶油白嘴部
    p: '#FF5964', // 炽红腮红/爱心
    b: '#FFD15C', // 像素金星星/闪光
    d: '#FFD15C', // 加载点
    g: '#44D67B', // 翡翠绿
    s: '#FFFFFF', // 纯白高光
    k: '#141B30', // 深墨蓝
  });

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
      '...b......b...',
      '..bbb....bbb..',
      '.bbbbb..bbbbb.',
      '..bbb....bbb..',
      '..b.b....b.b..',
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
      '...........e..',
      '..........eee.',
      '..........eee.',
      '..eee..eee....',
      '..............',
      '..............',
      '....m.mm.m....',
      '.....m..m.....',
      '..............',
      '..............',
    ],
    doubt: [
      '...........bb.',
      '..........b..b',
      '.............b',
      '..eee.......b.',
      '......ee..b...',
      '...........b..',
      '.....mmm......',
      '...........b..',
      '..............',
      '..............',
    ],
    thinking: [
      '...........bb.',
      '..........b..b',
      '.............b',
      '..eee.......b.',
      '......ee..b...',
      '...........b..',
      '.....mmm......',
      '...........b..',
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
    dizzy: [
      '...........e..',
      '..........ee..',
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
      '...........e..',
      '..........ee..',
      '..eee....eee..',
      '.e..........e.',
      '.e.ee....ee.e.',
      '.e..e....e..e.',
      '.eeee....eeee.',
      '.....m..m.....',
      '....m.mm.m....',
      '..............',
    ],
  });

  /* ---------------- 4. 确定性数学、步进量化与缓动工具 ---------------- */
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
  const outBack = (p, c1 = 1.55) => {
    const x = clamp(p);
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
  };
  const stepTime = (t, fps = 8) => {
    const f = Math.max(1, Number(fps) || 8);
    return Math.floor((Number(t) || 0) * f + 1e-6) / f;
  };
  const snapPx = (v, unit = PIXEL_UNIT) => Math.round(v / unit) * unit;

  function hsh(n) {
    let x = Math.imul(Math.floor(n) ^ 0x9e3779b9, 0x85ebca6b);
    x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
    return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
  }

  function mulberry32(seed) {
    let a = (Math.floor(seed) >>> 0) || 1;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const _widthCache = new Map();
  function clearWidthCache() {
    _widthCache.clear();
  }
  function tw(ctx, text, font) {
    const key = `${font}|${text}`;
    if (_widthCache.has(key)) return _widthCache.get(key);
    ctx.save();
    ctx.font = font;
    const w = ctx.measureText(String(text || '')).width;
    ctx.restore();
    if (_widthCache.size > 2048) _widthCache.clear();
    _widthCache.set(key, w);
    return w;
  }

  async function preloadFonts(sampleText = '') {
    if (typeof document === 'undefined' || !document.fonts || !document.fonts.load) return;
    const sample = sampleText || '像素RPG闯关任务解锁通关0123456789QUESTHPXP';
    try {
      await Promise.allSettled([
        document.fonts.load(disp(48, 800), sample),
        document.fonts.load(ui(32, 700), sample),
        document.fonts.load(pix(24, 800), 'QUEST HP XP 0123456789 CLEAR!'),
      ]);
      if (document.fonts.ready) await document.fonts.ready;
    } catch {
      /* 忽略字体加载失败，使用系统清晰黑体/等宽字体兜底 */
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
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'miter';
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
  }

  /* ---------------- 5. 4×4 Bayer 有序像素抖动背景与 4 套 RPG 场景主题 ---------------- */
  function resolveSceneTheme(theme) {
    const key = String(theme || DEFAULT_SCENE_THEME).trim().toLowerCase();
    return THEME_BANDS[key] ? key : DEFAULT_SCENE_THEME;
  }

  /**
   * 4×4 Bayer 有序像素抖动色带绘制：
   * 绝不使用平滑线性渐变，严格用 4×4 Bayer 阈值矩阵在像素栅格上绘制有序抖动过渡。
   */
  function drawBayerSky(ctx, x, y, w, h, colors, {cellSize = 6} = {}) {
    const bandColors = Array.isArray(colors) && colors.length >= 2
      ? colors
      : THEME_BANDS[DEFAULT_SCENE_THEME].sky;
    const cell = Math.max(2, Math.floor(cellSize));
    const cols = Math.ceil(w / cell);
    const rows = Math.ceil(h / cell);
    const segCount = bandColors.length - 1;

    ctx.save();
    for (let r = 0; r < rows; r++) {
      const ny = rows > 1 ? r / (rows - 1) : 0;
      const scaled = clamp(ny, 0, 0.9999) * segCount;
      const idx = Math.floor(scaled);
      const frac = scaled - idx;
      const colA = bandColors[idx];
      const colB = bandColors[Math.min(bandColors.length - 1, idx + 1)];
      const py = y + r * cell;
      const bayerRow = BAYER_4X4[r & 3];

      // 整行纯色快速路径（远离色带边界时直接一行填满，显著提速且像素完全一致）
      if (frac <= 0.04) {
        ctx.fillStyle = colA;
        ctx.fillRect(x, py, w, cell);
        continue;
      }
      if (frac >= 0.96) {
        ctx.fillStyle = colB;
        ctx.fillRect(x, py, w, cell);
        continue;
      }

      // 4×4 Bayer 抖动过渡带：先铺 colA，再按阈值点画 colB
      ctx.fillStyle = colA;
      ctx.fillRect(x, py, w, cell);
      ctx.fillStyle = colB;
      for (let c = 0; c < cols; c++) {
        const threshold = (bayerRow[c & 3] + 0.5) / 16;
        if (frac > threshold) {
          ctx.fillRect(x + c * cell, py, cell, cell);
        }
      }
    }
    ctx.restore();
  }

  /** 绘制 16-bit 像素云（阶梯矩形组合，克制低对比融入夜空）。 */
  function drawPixelCloud(ctx, x, y, scale, colorA, colorB) {
    const u = Math.max(3, Math.round(6 * scale));
    const sx = Math.round(x);
    const sy = Math.round(y);
    ctx.fillStyle = colorB;
    ctx.fillRect(sx + u * 1, sy + u * 2, u * 12, u * 2);
    ctx.fillStyle = colorA;
    ctx.fillRect(sx + u * 3, sy, u * 6, u * 2);
    ctx.fillRect(sx + u * 1, sy + u * 1, u * 11, u * 2);
    ctx.fillRect(sx, sy + u * 2, u * 13, u * 1);
  }

  /** 绘制 16-bit 像素城堡剪影（暮蓝大地图/城堡主题远景地标）。 */
  function drawPixelCastleSilhouette(ctx, cx, baseY, u, fillCol, glowCol) {
    const x = Math.round(cx);
    const y = Math.round(baseY);
    ctx.fillStyle = fillCol;
    // 主城体
    ctx.fillRect(x - u * 14, y - u * 11, u * 28, u * 11);
    // 左中右三塔
    ctx.fillRect(x - u * 17, y - u * 18, u * 7, u * 18);
    ctx.fillRect(x - u * 5, y - u * 24, u * 10, u * 24);
    ctx.fillRect(x + u * 10, y - u * 17, u * 7, u * 17);
    // 尖顶
    ctx.fillRect(x - u * 16, y - u * 21, u * 5, u * 3);
    ctx.fillRect(x - u * 15, y - u * 23, u * 3, u * 2);
    ctx.fillRect(x - u * 4, y - u * 28, u * 8, u * 4);
    ctx.fillRect(x - u * 2, y - u * 31, u * 4, u * 3);
    ctx.fillRect(x - u * 1, y - u * 34, u * 2, u * 3);
    ctx.fillRect(x + u * 11, y - u * 20, u * 5, u * 3);
    ctx.fillRect(x + u * 12, y - u * 22, u * 3, u * 2);
    // 城垛齿
    for (let i = -13; i <= 11; i += 4) {
      ctx.fillRect(x + i * u, y - u * 13, u * 2, u * 2);
    }
    // 温暖星点灯窗
    ctx.fillStyle = glowCol;
    ctx.fillRect(x - u * 1, y - u * 19, u * 2, u * 3);
    ctx.fillRect(x - u * 14, y - u * 14, u * 2, u * 2);
    ctx.fillRect(x + u * 12, y - u * 13, u * 2, u * 2);
    ctx.fillRect(x - u * 7, y - u * 6, u * 2, u * 3);
    ctx.fillRect(x + u * 5, y - u * 6, u * 2, u * 3);
  }

  /** 绘制底层砖石草地冒险地面路径（紧贴字幕带正上方，构成像素角色与宝箱的落脚地面）。 */
  function drawAdventureGround(ctx, W, subTop, themeKey, spec) {
    const u = 6;
    const groundH = 72;
    const gy = Math.max(0, subTop - groundH);

    // 地面顶线暗边
    ctx.fillStyle = PALETTE.outline;
    ctx.fillRect(0, gy - u, W, u);

    if (themeKey === 'twilight-overworld') {
      // 草地亮顶 + 锯齿草缘 + 砖石冒险路
      ctx.fillStyle = spec.groundTop;
      ctx.fillRect(0, gy, W, u * 2);
      ctx.fillStyle = spec.groundMid;
      ctx.fillRect(0, gy + u * 2, W, u * 2);
      // 像素草丛垂齿
      for (let x = 0; x < W; x += u * 4) {
        const drop = ((x / (u * 4)) % 3 === 0) ? u * 2 : u;
        ctx.fillRect(x, gy + u * 4, u * 2, drop);
      }
      // 砖石路径基座
      const brickY = gy + u * 4;
      const brickH = subTop - brickY;
      ctx.fillStyle = spec.groundBrickDark;
      ctx.fillRect(0, brickY, W, brickH);
      const bw = u * 8;
      const bh = u * 4;
      for (let row = 0; row * bh < brickH; row++) {
        const off = (row % 2) * (bw / 2);
        const ry = brickY + row * bh;
        for (let bx = -bw; bx < W + bw; bx += bw) {
          ctx.fillStyle = spec.groundBrick;
          ctx.fillRect(bx + off + u * 0.5, ry + u * 0.5, bw - u, bh - u);
          ctx.fillStyle = 'rgba(246, 242, 228, 0.08)';
          ctx.fillRect(bx + off + u * 0.5, ry + u * 0.5, bw - u, u * 0.5);
        }
      }
    } else {
      // 地牢 / 城堡 / 星光殿堂：整齐 16-bit 棋盘石板地面
      ctx.fillStyle = spec.groundTop;
      ctx.fillRect(0, gy, W, u * 2);
      ctx.fillStyle = spec.groundMid;
      ctx.fillRect(0, gy + u * 2, W, u);
      const tileY = gy + u * 3;
      const tileH = subTop - tileY;
      ctx.fillStyle = spec.groundBrickDark;
      ctx.fillRect(0, tileY, W, tileH);
      const twPx = u * 10;
      const thPx = u * 4;
      for (let row = 0; row * thPx < tileH; row++) {
        const off = (row % 2) * (twPx / 2);
        const ry = tileY + row * thPx;
        for (let bx = -twPx; bx < W + twPx; bx += twPx) {
          ctx.fillStyle = spec.groundBrick;
          ctx.fillRect(bx + off + 3, ry + 3, twPx - 6, thPx - 6);
          ctx.fillStyle = 'rgba(92, 230, 255, 0.06)';
          ctx.fillRect(bx + off + 3, ry + 3, twPx - 6, 3);
        }
      }
    }
    return {groundY: gy, groundH};
  }

  /** 预渲静态 4×4 Bayer 世界背景（按 W/H/subTop/sceneTheme 缓存，浏览器下极大加速）。 */
  const _bgCache = new Map();
  function paintStaticWorldLayer(ctx, W, H, subTop, themeKey) {
    const spec = THEME_BANDS[themeKey] || THEME_BANDS[DEFAULT_SCENE_THEME];
    const u = 6;

    // 1) 4×4 Bayer 有序抖动天空色带（零平滑渐变）
    drawBayerSky(ctx, 0, 0, W, subTop, spec.sky, {cellSize: u});
    // 字幕区底色
    ctx.fillStyle = PALETTE.panelBgDark;
    ctx.fillRect(0, subTop, W, H - subTop);

    const rng = mulberry32(themeKey === 'twilight-overworld' ? 101 : (themeKey === 'dungeon-study' ? 202 : (themeKey === 'castle-forge' ? 303 : 404)));
    const horizonY = subTop - 72;

    if (themeKey === 'dungeon-study') {
      // 地牢石砖墙暗纹 + 拱门与书架剪影
      ctx.fillStyle = 'rgba(246, 242, 228, 0.03)';
      const bw = 72;
      const bh = 36;
      for (let r = 0; r * bh < horizonY; r++) {
        const off = (r % 2) * (bw / 2);
        for (let bx = -bw; bx < W + bw; bx += bw) {
          ctx.strokeStyle = 'rgba(10, 15, 34, 0.35)';
          ctx.lineWidth = 3;
          ctx.strokeRect(bx + off, r * bh, bw, bh);
        }
      }
      // 两侧书架/石柱剪影
      const pillarW = Math.round(W * 0.065);
      ctx.fillStyle = spec.castle;
      ctx.fillRect(0, 76, pillarW, horizonY - 76);
      ctx.fillRect(W - pillarW, 76, pillarW, horizonY - 76);
      // 柔和 Bayer 火把暖光斑（克制不抢主窗）
      const torchXs = [Math.round(W * 0.14), Math.round(W * 0.86)];
      const torchY = Math.round(horizonY * 0.38);
      for (const tx of torchXs) {
        for (let dy = -60; dy <= 60; dy += u) {
          for (let dx = -60; dx <= 60; dx += u) {
            const dist = Math.hypot(dx, dy) / 62;
            if (dist >= 1) continue;
            const threshold = (BAYER_4X4[((dy / u) & 3 + 4) & 3][((dx / u) & 3 + 4) & 3] + 0.5) / 16;
            if (1 - dist > threshold * 1.35) {
              ctx.fillStyle = 'rgba(255, 168, 76, 0.12)';
              ctx.fillRect(tx + dx, torchY + dy, u, u);
            }
          }
        }
        // 火把像素本体
        ctx.fillStyle = '#5E4032';
        ctx.fillRect(tx - u, torchY + u, u * 2, u * 5);
        ctx.fillStyle = '#FF8A3D';
        ctx.fillRect(tx - u * 1.5, torchY - u * 2, u * 3, u * 3);
        ctx.fillStyle = '#FFD15C';
        ctx.fillRect(tx - u * 0.5, torchY - u, u, u * 2);
      }
    } else if (themeKey === 'castle-forge') {
      // 城堡远景垛口与炉火微光
      ctx.fillStyle = spec.mountainFar;
      for (let x = 0; x < W; x += u * 12) {
        const mh = u * (16 + Math.floor(rng() * 10));
        ctx.fillRect(x, horizonY - mh, u * 12, mh);
      }
      ctx.fillStyle = spec.castle;
      const wallH = u * 10;
      ctx.fillRect(0, horizonY - wallH, W, wallH);
      for (let x = 0; x < W; x += u * 6) {
        ctx.fillRect(x, horizonY - wallH - u * 3, u * 3, u * 3);
      }
      drawPixelCastleSilhouette(ctx, W * 0.84, horizonY - wallH, 5, spec.castle, spec.castleGlow);
    } else if (themeKey === 'starlight-boss') {
      // 星光 Boss 殿堂：像素满月 + 黑曜石晶柱剪影
      const mx = Math.round(W * 0.83);
      const my = Math.round(horizonY * 0.27);
      const mr = 42;
      for (let dy = -mr; dy <= mr; dy += u) {
        for (let dx = -mr; dx <= mr; dx += u) {
          if (dx * dx + dy * dy <= mr * mr) {
            ctx.fillStyle = (dx + dy < -10) ? '#FFF4CC' : '#E8D599';
            ctx.fillRect(mx + dx, my + dy, u, u);
          }
        }
      }
      // 黑曜石阶梯山峰与晶柱
      ctx.fillStyle = spec.mountainFar;
      for (let x = 0; x < W; x += u * 3) {
        const wave = Math.sin(x * 0.0042 + 0.6) * 44 + Math.cos(x * 0.0095) * 24;
        const mh = snapPx(84 + wave, u);
        ctx.fillRect(x, horizonY - mh, u * 3, mh);
      }
      ctx.fillStyle = spec.mountainNear;
      for (const pxRatio of [0.08, 0.92]) {
        const px = Math.round(W * pxRatio);
        ctx.fillRect(px - u * 4, horizonY - u * 26, u * 8, u * 26);
        ctx.fillRect(px - u * 2, horizonY - u * 31, u * 4, u * 5);
        ctx.fillStyle = 'rgba(92, 230, 255, 0.25)';
        ctx.fillRect(px - u, horizonY - u * 22, u * 2, u * 10);
        ctx.fillStyle = spec.mountainNear;
      }
    } else {
      // twilight-overworld（默认）：远山阶梯剪影 + 像素城堡 + 柔和森林剪影
      ctx.fillStyle = spec.mountainFar;
      for (let x = 0; x < W; x += u * 3) {
        const h1 = Math.sin(x * 0.0038 + 0.4) * 52 + Math.sin(x * 0.0085 + 1.2) * 28;
        const mh = snapPx(112 + h1, u);
        ctx.fillRect(x, horizonY - mh, u * 3, mh);
      }
      // 像素远山城堡
      drawPixelCastleSilhouette(ctx, W * 0.85, horizonY - 24, 5, spec.castle, spec.castleGlow);

      ctx.fillStyle = spec.mountainNear;
      for (let x = 0; x < W; x += u * 3) {
        const h2 = Math.cos(x * 0.0051 - 0.8) * 30 + Math.sin(x * 0.013) * 16;
        const mh = snapPx(58 + h2, u);
        ctx.fillRect(x, horizonY - mh, u * 3, mh);
      }
      // 远景像素松树剪影（克制低对比）
      ctx.fillStyle = '#152A4D';
      for (let i = 0; i < 14; i++) {
        const tx = snapPx(rng() * W, u);
        const th = u * (4 + Math.floor(rng() * 4));
        ctx.fillRect(tx - u, horizonY - th, u * 2, th);
        ctx.fillRect(tx - u * 2, horizonY - th + u * 2, u * 4, th - u * 2);
      }
    }

    // 底部冒险地面路径
    drawAdventureGround(ctx, W, subTop, themeKey, spec);
  }

  /**
   * 渲染 16-bit 像素冒险世界背景（含静态 4×4 Bayer 天空/远山缓存 + 动态 8fps 闪烁星光与缓漂像素云）。
   */
  function renderWorldBg(ctx, t = 0, opts = {}) {
    const W = opts.width || (ctx.canvas && ctx.canvas.width) || W_DEFAULT;
    const H = opts.height || (ctx.canvas && ctx.canvas.height) || H_DEFAULT;
    const preset = detectPresetBySize(W, H) || getFormatPreset(opts.ratio || 'h');
    const subTop = opts.subTop ?? preset.subTop;
    const themeKey = resolveSceneTheme(opts.sceneTheme || opts.theme);
    const spec = THEME_BANDS[themeKey];
    const qt = stepTime(t, 8);

    ctx.save();
    ctx.imageSmoothingEnabled = false;

    const cacheKey = `${W}x${H}:${subTop}:${themeKey}`;
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      let cached = _bgCache.get(cacheKey);
      if (!cached) {
        const cv = document.createElement('canvas');
        cv.width = W;
        cv.height = H;
        const cctx = cv.getContext('2d');
        cctx.imageSmoothingEnabled = false;
        paintStaticWorldLayer(cctx, W, H, subTop, themeKey);
        if (_bgCache.size > 16) _bgCache.clear();
        _bgCache.set(cacheKey, cv);
        cached = cv;
      }
      ctx.drawImage(cached, 0, 0);
    } else {
      paintStaticWorldLayer(ctx, W, H, subTop, themeKey);
    }

    // 动态像素星光（8fps 确定性闪烁，远离主窗中心以保持视觉克制）
    const starCount = themeKey === 'dungeon-study' ? 14 : (themeKey === 'starlight-boss' ? 42 : 28);
    const skyH = Math.max(200, subTop - 220);
    for (let i = 0; i < starCount; i++) {
      const sx = snapPx(hsh(i * 19 + 7) * (W - 40) + 20, 4);
      const sy = snapPx(hsh(i * 31 + 13) * skyH + 76, 4);
      const phase = Math.floor((qt * 2.5 + hsh(i * 47) * 6)) % 4;
      const isCross = i % 5 === 0 && phase === 0;
      const col = i % 4 === 0 ? spec.starAccent : spec.starColor;
      ctx.fillStyle = col;
      ctx.globalAlpha = phase === 0 ? 0.85 : (phase === 2 ? 0.32 : 0.58);
      if (isCross) {
        ctx.fillRect(sx - 4, sy, 12, 4);
        ctx.fillRect(sx, sy - 4, 4, 12);
      } else {
        ctx.fillRect(sx, sy, 4, 4);
      }
    }

    // 暮蓝大地图/城堡主题：缓漂 16-bit 像素云
    if (themeKey === 'twilight-overworld' || themeKey === 'castle-forge') {
      ctx.globalAlpha = themeKey === 'twilight-overworld' ? 0.34 : 0.22;
      const cloudDefs = [
        {bx: 0.10, y: 124, s: 1.15, spd: 8},
        {bx: 0.48, y: 158, s: 0.92, spd: 5},
        {bx: 0.78, y: 112, s: 1.05, spd: 6.5},
      ];
      for (const cd of cloudDefs) {
        const rawX = ((cd.bx * W + qt * cd.spd) % (W + 240)) - 120;
        drawPixelCloud(ctx, snapPx(rawX, 4), cd.y, cd.s, '#38579C', '#243C75');
      }
    }

    ctx.restore();
    return {theme: themeKey, groundY: subTop - 72};
  }

  /* ---------------- 6. 经典 JRPG 像素窗与基础像素基元 ---------------- */
  /**
   * 绘制经典 16-bit JRPG 双线像素蓝窗：
   * 外深墨蓝描边 #141B30 + 奶油白阶梯边 #F6F2E4 + 内海军蓝底 #112456 + 四角金色像素铆钉 #FFD15C + 可选标题条。
   */
  function drawPixelWindow(ctx, rect, opts = {}) {
    if (!ctx || !rect) return null;
    const p = clamp(opts.progress ?? 1, 0, 1);
    if (p <= 0.01) return null;

    const u = Math.max(2, Math.round(opts.unit || PIXEL_UNIT));
    const x = Math.round(rect.x);
    const y = Math.round(rect.y);
    const w = Math.round(rect.w);
    const h = Math.round(rect.h);
    const bg = opts.bg || PALETTE.panelBg;
    const innerBevel = opts.innerBevel || PALETTE.panelInner;
    const borderCol = opts.borderColor || PALETTE.panelBorder;
    const outlineCol = opts.outlineColor || PALETTE.outline;
    const rivetCol = opts.rivetColor || PALETTE.gold;
    const shadowOff = opts.shadow === false ? 0 : u * 2;
    const rivets = opts.rivets !== false;

    ctx.save();
    if (p < 0.999) {
      const sc = 0.88 + 0.12 * outBack(p, 1.35);
      const cx = x + w * 0.5;
      const cy = y + h * 0.5;
      ctx.globalAlpha = clamp(p * 2.4, 0, 1);
      ctx.translate(cx, cy);
      ctx.scale(sc, sc);
      ctx.translate(-cx, -cy);
    }

    // 1) 硬边像素投影
    if (shadowOff > 0) {
      ctx.fillStyle = PALETTE.shadow;
      ctx.fillRect(x + shadowOff + u, y + shadowOff, w - u * 2, h);
      ctx.fillRect(x + shadowOff, y + shadowOff + u, w, h - u * 2);
    }

    // 2) 外层深墨蓝阶梯描边（四角削 1 个像素阶梯形成 16-bit 经典缺角矩形）
    ctx.fillStyle = outlineCol;
    ctx.fillRect(x + u, y, w - u * 2, h);
    ctx.fillRect(x, y + u, w, h - u * 2);

    // 3) 奶油白外像素框线
    ctx.fillStyle = borderCol;
    ctx.fillRect(x + u * 2, y + u, w - u * 4, h - u * 2);
    ctx.fillRect(x + u, y + u * 2, w - u * 2, h - u * 4);

    // 4) 内暗隔线（双线层次感）
    ctx.fillStyle = outlineCol;
    ctx.fillRect(x + u * 2, y + u * 2, w - u * 4, h - u * 4);

    // 5) 内亮蓝斜边 + 海军蓝实底
    const ix = x + u * 3;
    const iy = y + u * 3;
    const iw = Math.max(u * 2, w - u * 6);
    const ih = Math.max(u * 2, h - u * 6);
    ctx.fillStyle = bg;
    ctx.fillRect(ix, iy, iw, ih);

    // 顶部/左侧内斜边高光 + 底部暗边
    ctx.fillStyle = innerBevel;
    ctx.fillRect(ix, iy, iw, u);
    ctx.fillRect(ix, iy, u, ih);
    ctx.fillStyle = PALETTE.panelBgDark;
    ctx.fillRect(ix, iy + ih - u, iw, u);
    ctx.fillRect(ix + iw - u, iy, u, ih);

    // 6) 四角金色像素铆钉
    if (rivets && w >= u * 14 && h >= u * 14) {
      const rCoords = [
        [x + u * 2, y + u * 2],
        [x + w - u * 4, y + u * 2],
        [x + u * 2, y + h - u * 4],
        [x + w - u * 4, y + h - u * 4],
      ];
      for (const [rx, ry] of rCoords) {
        ctx.fillStyle = PALETTE.goldDark;
        ctx.fillRect(rx, ry, u * 2, u * 2);
        ctx.fillStyle = rivetCol;
        ctx.fillRect(rx, ry, u * 2 - Math.max(1, u * 0.5), u * 2 - Math.max(1, u * 0.5));
        ctx.fillStyle = PALETTE.goldLight;
        ctx.fillRect(rx, ry, Math.max(2, u * 0.75), Math.max(2, u * 0.75));
      }
    }

    // 7) 可选顶部像素标题条
    let titleH = 0;
    if (opts.title) {
      titleH = opts.titleHeight || Math.max(46, Math.round(u * 12));
      const barY = iy + u;
      ctx.fillStyle = opts.titleBg || PALETTE.panelBgDark;
      ctx.fillRect(ix + u, barY, iw - u * 2, titleH - u);
      ctx.fillStyle = opts.accent || PALETTE.gold;
      ctx.fillRect(ix + u, barY + titleH - u, iw - u * 2, u);

      // 标题前像素小菱形/方标
      const dotX = ix + u * 4;
      const dotY = barY + Math.round((titleH - u) * 0.5) - u;
      ctx.fillStyle = opts.accent || PALETTE.gold;
      ctx.fillRect(dotX, dotY, u * 2, u * 2);

      const titleSize = opts.titleSize || (w < 540 ? 24 : 28);
      ctx.font = disp(titleSize, 800);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const tx = dotX + u * 4;
      const ty = barY + (titleH - u) * 0.5 + 1;
      ctx.fillStyle = PALETTE.outline;
      ctx.fillText(String(opts.title), tx + 2, ty + 2);
      ctx.fillStyle = PALETTE.cream;
      ctx.fillText(String(opts.title), tx, ty);

      if (opts.badge) {
        const bText = String(opts.badge);
        const bFont = pix(17, 800);
        const bw = Math.round(tw(ctx, bText, bFont) + 20);
        const bh = 28;
        const bx = ix + iw - u * 3 - bw;
        const by = barY + Math.round(((titleH - u) - bh) * 0.5);
        ctx.fillStyle = opts.badgeBg || PALETTE.gold;
        ctx.fillRect(bx, by, bw, bh);
        ctx.fillStyle = PALETTE.goldDark;
        ctx.fillRect(bx, by + bh - 4, bw, 4);
        ctx.font = bFont;
        ctx.fillStyle = opts.badgeFg || PALETTE.outline;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(bText, bx + bw * 0.5, by + bh * 0.5 - 1);
      }
    }

    ctx.restore();
    return {
      rect: {x, y, w, h},
      titleH,
      innerRect: {
        x: ix + u * 2,
        y: iy + u * 2 + titleH,
        w: Math.max(16, iw - u * 4),
        h: Math.max(16, ih - u * 4 - titleH),
      },
    };
  }

  /** 绘制像素分段能量条（HP / XP / 属性条共用）。 */
  function drawPixelSegmentedBar(ctx, x, y, w, h, ratio, opts = {}) {
    const u = Math.max(2, Math.round(opts.unit || 3));
    const segments = Math.max(4, Math.round(opts.segments || 10));
    const r = clamp(Number(ratio) || 0, 0, 1);
    const fillCol = opts.fillColor || PALETTE.hpGreen;
    const fillDark = opts.fillDark || PALETTE.hpGreenDark;
    const trailRatio = clamp(Number(opts.trailRatio ?? r), r, 1);

    ctx.save();
    // 外框
    ctx.fillStyle = PALETTE.outline;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = opts.borderColor || PALETTE.cream;
    ctx.fillRect(x + u, y + u, w - u * 2, h - u * 2);
    ctx.fillStyle = '#0A132C';
    ctx.fillRect(x + u * 2, y + u * 2, w - u * 4, h - u * 4);

    const innerX = x + u * 3;
    const innerY = y + u * 3;
    const innerW = Math.max(8, w - u * 6);
    const innerH = Math.max(4, h - u * 6);
    const gap = Math.max(2, u);
    const segW = (innerW - gap * (segments - 1)) / segments;
    const filledSegs = r * segments;
    const trailSegs = trailRatio * segments;

    for (let i = 0; i < segments; i++) {
      const sx = Math.round(innerX + i * (segW + gap));
      const sw = Math.max(2, Math.round(segW));
      if (i + 1 <= filledSegs + 0.02) {
        ctx.fillStyle = fillDark;
        ctx.fillRect(sx, innerY, sw, innerH);
        ctx.fillStyle = fillCol;
        ctx.fillRect(sx, innerY, sw, Math.max(2, Math.round(innerH * 0.72)));
        ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.fillRect(sx, innerY, sw, Math.max(2, Math.round(innerH * 0.22)));
      } else if (i < filledSegs) {
        const partW = Math.max(2, Math.round(sw * (filledSegs - i)));
        ctx.fillStyle = fillCol;
        ctx.fillRect(sx, innerY, partW, innerH);
      } else if (i < trailSegs) {
        ctx.fillStyle = PALETTE.goldLight;
        ctx.fillRect(sx, innerY, sw, innerH);
      } else {
        ctx.fillStyle = '#182952';
        ctx.fillRect(sx, innerY, sw, innerH);
      }
    }
    ctx.restore();
  }

  /** 绘制小枚 16-bit 像素金币 / 像素星图标（不依赖系统 Emoji）。 */
  function drawPixelIcon(ctx, kind, cx, cy, u = 3) {
    const x = Math.round(cx);
    const y = Math.round(cy);
    ctx.save();
    if (kind === 'coin') {
      ctx.fillStyle = PALETTE.outline;
      ctx.fillRect(x - u * 3, y - u * 4, u * 6, u * 8);
      ctx.fillRect(x - u * 4, y - u * 3, u * 8, u * 6);
      ctx.fillStyle = PALETTE.goldDark;
      ctx.fillRect(x - u * 3, y - u * 3, u * 6, u * 6);
      ctx.fillStyle = PALETTE.gold;
      ctx.fillRect(x - u * 2, y - u * 3, u * 5, u * 5);
      ctx.fillStyle = PALETTE.goldLight;
      ctx.fillRect(x - u * 2, y - u * 2, u * 2, u * 3);
    } else if (kind === 'star') {
      ctx.fillStyle = PALETTE.gold;
      ctx.fillRect(x - u, y - u * 4, u * 2, u * 8);
      ctx.fillRect(x - u * 4, y - u, u * 8, u * 2);
      ctx.fillRect(x - u * 2, y - u * 2, u * 4, u * 4);
      ctx.fillStyle = PALETTE.goldLight;
      ctx.fillRect(x - u, y - u, u * 2, u * 2);
    } else if (kind === 'check') {
      ctx.fillStyle = PALETTE.outline;
      ctx.fillRect(x - u * 3, y, u * 2, u * 3);
      ctx.fillRect(x - u, y + u, u * 2, u * 3);
      ctx.fillRect(x + u, y - u * 2, u * 2, u * 4);
      ctx.fillStyle = PALETTE.hpGreen;
      ctx.fillRect(x - u * 3, y, u * 2, u * 2);
      ctx.fillRect(x - u, y + u, u * 2, u * 2);
      ctx.fillRect(x + u, y - u, u * 2, u * 3);
      ctx.fillRect(x + u * 2, y - u * 3, u * 2, u * 3);
    } else if (kind === 'boss') {
      // 像素暗红 Boss 徽标
      ctx.fillStyle = PALETTE.outline;
      ctx.fillRect(x - u * 4, y - u * 3, u * 8, u * 6);
      ctx.fillStyle = PALETTE.alertRed;
      ctx.fillRect(x - u * 3, y - u * 2, u * 6, u * 4);
      ctx.fillRect(x - u * 4, y - u * 4, u * 2, u * 2);
      ctx.fillRect(x + u * 2, y - u * 4, u * 2, u * 2);
      ctx.fillStyle = PALETTE.goldLight;
      ctx.fillRect(x - u * 2, y - u, u, u);
      ctx.fillRect(x + u, y - u, u, u);
    }
    ctx.restore();
  }

  /* ---------------- 7. 顶部 RPG 任务 HUD 条 ---------------- */
  function renderQuestHud(ctx, t = 0, opts = {}) {
    const W = opts.width || (ctx.canvas && ctx.canvas.width) || W_DEFAULT;
    const preset = detectPresetBySize(W, opts.height || (ctx.canvas && ctx.canvas.height) || H_DEFAULT) || getFormatPreset(opts.ratio || 'h');
    const isNarrow = preset.id === 'v34';
    const marginX = isNarrow ? 28 : 40;
    const hudY = isNarrow ? 22 : 18;
    const hudH = isNarrow ? 58 : 54;
    const hudW = W - marginX * 2;

    drawPixelWindow(ctx, {x: marginX, y: hudY, w: hudW, h: hudH}, {
      unit: 3,
      bg: PALETTE.panelBgDark,
      shadow: false,
      rivets: true,
    });

    const cy = hudY + hudH * 0.5;
    const questTag = opts.questTag || 'QUEST 01';
    const chapter = opts.chapter || '像素闯关舞台';
    const hp = clamp(opts.hp ?? 0.88, 0, 1);
    const xp = clamp(opts.xp ?? 0.65, 0, 1);
    const level = opts.level ?? 4;
    const coins = opts.coins ?? 120;
    const skills = opts.skills || '3/6';
    const levelUp = Boolean(opts.levelUp);
    const flashOn = levelUp && (Math.floor(t * 6) % 2 === 0);

    ctx.save();
    // 左侧 QUEST 徽章
    const tagFont = pix(isNarrow ? 17 : 19, 800);
    const tagW = Math.round(tw(ctx, questTag, tagFont) + 22);
    const tagX = marginX + 18;
    const tagY = Math.round(cy - 16);
    ctx.fillStyle = flashOn ? PALETTE.goldLight : PALETTE.gold;
    ctx.fillRect(tagX, tagY, tagW, 32);
    ctx.fillStyle = PALETTE.goldDark;
    ctx.fillRect(tagX, tagY + 28, tagW, 4);
    ctx.font = tagFont;
    ctx.fillStyle = PALETTE.outline;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(questTag, tagX + tagW * 0.5, cy - 1);

    // 章节中文名
    const chapX = tagX + tagW + 14;
    const chapFont = disp(isNarrow ? 20 : 23, 800);
    ctx.font = chapFont;
    ctx.textAlign = 'left';
    ctx.fillStyle = PALETTE.outline;
    ctx.fillText(chapter, chapX + 2, cy + 2);
    ctx.fillStyle = PALETTE.cream;
    ctx.fillText(chapter, chapX, cy);

    // 右侧：金币/技能胶囊 + HP / XP 分段能量条（倒序向右对齐，绝不重叠）
    let rightCursor = marginX + hudW - 18;

    // 技能计数胶囊
    const skText = String(skills);
    const capFont = pix(isNarrow ? 16 : 18, 800);
    const skW = Math.round(tw(ctx, skText, capFont) + 38);
    const skX = rightCursor - skW;
    ctx.fillStyle = '#182D63';
    ctx.fillRect(skX, tagY, skW, 32);
    ctx.strokeStyle = PALETTE.cyan;
    ctx.lineWidth = 2;
    ctx.strokeRect(skX + 1, tagY + 1, skW - 2, 30);
    drawPixelIcon(ctx, 'star', skX + 16, cy, 2);
    ctx.font = capFont;
    ctx.fillStyle = PALETTE.cyan;
    ctx.textAlign = 'left';
    ctx.fillText(skText, skX + 28, cy + 0.5);
    rightCursor = skX - 12;

    // 金币胶囊
    if (!isNarrow) {
      const cText = String(coins);
      const cW = Math.round(tw(ctx, cText, capFont) + 38);
      const cX = rightCursor - cW;
      ctx.fillStyle = '#182D63';
      ctx.fillRect(cX, tagY, cW, 32);
      ctx.strokeStyle = PALETTE.gold;
      ctx.lineWidth = 2;
      ctx.strokeRect(cX + 1, tagY + 1, cW - 2, 30);
      drawPixelIcon(ctx, 'coin', cX + 16, cy, 2);
      ctx.font = capFont;
      ctx.fillStyle = PALETTE.gold;
      ctx.textAlign = 'left';
      ctx.fillText(cText, cX + 28, cy + 0.5);
      rightCursor = cX - 18;
    }

    // XP 条 + LEVEL UP 闪标
    const isCompactHud = W < 1000;
    const barW = isCompactHud ? 104 : (isNarrow ? 128 : (preset.id === 'h43' ? 148 : 196));
    const barH = 24;
    const xpBarX = rightCursor - barW;
    drawPixelSegmentedBar(ctx, xpBarX, Math.round(cy - barH * 0.5), barW, barH, xp, {
      unit: 2,
      segments: isCompactHud ? 6 : 8,
      fillColor: flashOn ? PALETTE.goldLight : PALETTE.gold,
      fillDark: PALETTE.goldDark,
    });
    const xpLbl = levelUp ? 'LV UP!' : `XP L${level}`;
    ctx.font = pix(isNarrow || isCompactHud ? 15 : 17, 800);
    ctx.textAlign = 'right';
    ctx.fillStyle = flashOn ? PALETTE.goldLight : PALETTE.gold;
    ctx.fillText(xpLbl, xpBarX - 8, cy + 0.5);
    rightCursor = xpBarX - Math.round(tw(ctx, xpLbl, pix(isNarrow || isCompactHud ? 15 : 17, 800))) - (isCompactHud ? 14 : 22);

    // HP 条
    const hpBarX = rightCursor - barW;
    if (hpBarX > chapX + tw(ctx, chapter, chapFont) + 36) {
      drawPixelSegmentedBar(ctx, hpBarX, Math.round(cy - barH * 0.5), barW, barH, hp, {
        unit: 2,
        segments: isCompactHud ? 6 : 8,
        fillColor: hp < 0.35 ? PALETTE.alertRed : PALETTE.hpGreen,
        fillDark: hp < 0.35 ? PALETTE.alertRedDark : PALETTE.hpGreenDark,
      });
      ctx.font = pix(isNarrow || isCompactHud ? 15 : 17, 800);
      ctx.textAlign = 'right';
      ctx.fillStyle = PALETTE.hpGreen;
      ctx.fillText('HP', hpBarX - 8, cy + 0.5);
    }

    ctx.restore();
    return {x: marginX, y: hudY, w: hudW, h: hudH, bottom: hudY + hudH};
  }

  /* ---------------- 8. 核心 16-bit 讲解舞台组件 ---------------- */
  /** 任务 / 核心结论卡 */
  function drawQuestCard(ctx, rect, opts = {}) {
    const win = drawPixelWindow(ctx, rect, {
      title: opts.title || '主线任务',
      badge: opts.badge || 'MAIN QUEST',
      accent: opts.accent || PALETTE.gold,
      bg: opts.bg || PALETTE.panelBg,
      progress: opts.progress ?? 1,
    });
    if (!win) return null;

    const inner = win.innerRect;
    const p = clamp(opts.progress ?? 1, 0, 1);
    ctx.save();
    ctx.globalAlpha = clamp(p * 2.2, 0, 1);

    let curY = inner.y + 12;
    if (opts.eyebrow) {
      ctx.font = pix(18, 800);
      ctx.fillStyle = opts.accent || PALETTE.cyan;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(String(opts.eyebrow), inner.x + 8, curY);
      curY += 28;
    }

    if (opts.headline) {
      const hSize = opts.headlineSize || (inner.w < 540 ? 38 : 48);
      ctx.font = disp(hSize, 800);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      const lines = wrapText(ctx, String(opts.headline), inner.w - 16, disp(hSize, 800));
      for (const ln of lines.slice(0, 2)) {
        ctx.fillStyle = PALETTE.outline;
        ctx.fillText(ln, inner.x + 11, curY + 3);
        ctx.fillStyle = PALETTE.cream;
        ctx.fillText(ln, inner.x + 8, curY);
        curY += Math.round(hSize * 1.24);
      }
      curY += 8;
    }

    if (opts.subtitle) {
      const sSize = opts.subtitleSize || (inner.w < 540 ? 24 : 28);
      ctx.font = ui(sSize, 700);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      const lines = wrapText(ctx, String(opts.subtitle), inner.w - 16, ui(sSize, 700));
      for (const ln of lines.slice(0, 2)) {
        ctx.fillStyle = PALETTE.muted;
        ctx.fillText(ln, inner.x + 8, curY);
        curY += Math.round(sSize * 1.32);
      }
      curY += 6;
    }

    if (Array.isArray(opts.items) && opts.items.length) {
      const iSize = opts.itemSize || (inner.w < 540 ? 24 : 28);
      const stepH = Math.round(iSize * 1.65);
      for (let i = 0; i < opts.items.length; i++) {
        if (curY + iSize > inner.y + inner.h - 4) break;
        const item = typeof opts.items[i] === 'string' ? {text: opts.items[i]} : opts.items[i];
        const col = item.color || (i % 2 === 0 ? PALETTE.gold : PALETTE.cyan);
        ctx.fillStyle = col;
        ctx.fillRect(inner.x + 10, curY + Math.round(iSize * 0.28), 10, 10);
        ctx.font = ui(iSize, 700);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = PALETTE.outline;
        ctx.fillText(String(item.text || ''), inner.x + 32, curY + 2);
        ctx.fillStyle = PALETTE.cream;
        ctx.fillText(String(item.text || ''), inner.x + 30, curY);
        curY += stepH;
      }
    }

    if (opts.stamp) {
      const stText = String(opts.stamp);
      const stFont = pix(20, 800);
      const sw = Math.round(tw(ctx, stText, stFont) + 26);
      const sh = 34;
      const sx = inner.x + inner.w - sw - 8;
      const sy = inner.y + inner.h - sh - 6;
      ctx.fillStyle = opts.stampColor || PALETTE.hpGreen;
      ctx.fillRect(sx, sy, sw, sh);
      ctx.fillStyle = PALETTE.outline;
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 3;
      ctx.strokeRect(sx, sy, sw, sh);
      ctx.font = stFont;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(stText, sx + sw * 0.5, sy + sh * 0.5 + 1);
    }

    ctx.restore();
    return win;
  }

  /**
   * 01→06 闯关节点路线图 / 技能树（drawStepMap / drawSkillTree 共享实现）
   * 根据矩形宽高自动单排（宽屏）或两排 S 型（4:3 / 3:4），绝不挤叠裁切。
   */
  function drawStepMap(ctx, rect, opts = {}) {
    const win = drawPixelWindow(ctx, rect, {
      title: opts.title || '闯关路线 · SKILL MAP',
      badge: opts.badge || '01 → 06',
      accent: opts.accent || PALETTE.cyan,
      progress: opts.progress ?? 1,
    });
    if (!win) return null;

    const steps = Array.isArray(opts.steps) && opts.steps.length
      ? opts.steps
      : [
        {num: '01', label: '定位痛点', state: 'cleared'},
        {num: '02', label: '拆解步骤', state: 'cleared'},
        {num: '03', label: '搭建脚本', state: 'cleared'},
        {num: '04', label: '视觉包装', state: 'active'},
        {num: '05', label: '实机验收', state: 'locked'},
        {num: '06', label: '稳定交付', state: 'locked'},
      ];

    const inner = win.innerRect;
    const count = steps.length;
    const twoRows = opts.twoRows !== undefined ? Boolean(opts.twoRows) : (count > 4 && inner.w < 1050);
    const cols = twoRows ? Math.ceil(count / 2) : count;
    const rows = twoRows ? 2 : 1;

    const nodeW = clamp(Math.floor((inner.w - 36) / cols - 28), 72, 118);
    const nodeH = twoRows
      ? clamp(Math.floor(Math.min(nodeW * 0.62, inner.h * 0.22)), 48, 64)
      : clamp(Math.floor(nodeW * 0.68), 54, 76);
    const padX = Math.max(24, Math.floor((inner.w - cols * nodeW) / (cols + 1)));
    const lblSize = inner.w < 680 ? 22 : (twoRows ? 22 : 26);
    const rowY = twoRows
      ? [inner.y + Math.round(nodeH * 0.5) + 12, inner.y + inner.h - Math.round(nodeH * 0.5) - lblSize - 20]
      : [inner.y + Math.round(inner.h * 0.44)];

    // 计算节点中心坐标（两排时第二排左到右清晰阅读，换行虚线严格走两排之间的独立安全走廊，绝不压标签）
    const centers = steps.map((st, idx) => {
      const r = twoRows ? (idx < cols ? 0 : 1) : 0;
      const c = twoRows ? (r === 0 ? idx : idx - cols) : idx;
      const cx = Math.round(inner.x + padX * (c + 1) + nodeW * (c + 0.5));
      const cy = Math.round(rowY[r]);
      return {cx, cy, r, c, step: st};
    });

    ctx.save();
    // 1) 像素虚线路径
    for (let i = 0; i < centers.length - 1; i++) {
      const a = centers[i];
      const b = centers[i + 1];
      const clearedPath = a.step.state === 'cleared';
      ctx.fillStyle = clearedPath ? PALETTE.hpGreen : PALETTE.muted;

      if (a.r === b.r) {
        const x0 = a.cx + nodeW * 0.5 + 6;
        const x1 = b.cx - nodeW * 0.5 - 6;
        for (let px = x0; px < x1; px += 12) {
          ctx.fillRect(Math.round(px), Math.round(a.cy - 3), Math.min(7, x1 - px), 6);
        }
      } else {
        // 换行折线连接：从排尾右侧绕到两排之间的独立安全走廊再接入下排首节点左侧，绝不穿行文字与方框
        const row1LabelBottom = a.cy + nodeH * 0.5 + lblSize + 14;
        const row2Top = b.cy - nodeH * 0.5 - 12;
        const midY = Math.round((row1LabelBottom + row2Top) * 0.5);
        const turnR = Math.min(inner.x + inner.w - 14, a.cx + nodeW * 0.5 + 32);
        const turnL = Math.max(inner.x + 14, b.cx - nodeW * 0.5 - 32);

        for (let px = a.cx + nodeW * 0.5 + 6; px < turnR; px += 10) {
          ctx.fillRect(Math.round(px), Math.round(a.cy - 2), Math.min(6, turnR - px), 4);
        }
        for (let py = a.cy; py < midY; py += 10) {
          ctx.fillRect(Math.round(turnR - 2), Math.round(py), 4, Math.min(6, midY - py));
        }
        for (let px = turnL; px <= turnR; px += 12) {
          ctx.fillRect(Math.round(px), midY - 2, Math.min(7, turnR - px + 2), 4);
        }
        for (let py = midY; py < b.cy; py += 10) {
          ctx.fillRect(Math.round(turnL - 2), Math.round(py), 4, Math.min(6, b.cy - py));
        }
        for (let px = turnL; px < b.cx - nodeW * 0.5 - 6; px += 10) {
          ctx.fillRect(Math.round(px), Math.round(b.cy - 2), Math.min(6, b.cx - nodeW * 0.5 - 6 - px), 4);
        }
      }
    }

    // 2) 节点盒 + 序号 + 通关勾标 + 清晰中文标签
    for (let i = 0; i < centers.length; i++) {
      const {cx, cy, step} = centers[i];
      const state = step.state || 'locked';
      const nx = Math.round(cx - nodeW * 0.5);
      const ny = Math.round(cy - nodeH * 0.5);

      const borderCol = state === 'active'
        ? PALETTE.gold
        : (state === 'cleared' ? PALETTE.hpGreen : '#4B6399');
      const fillCol = state === 'active'
        ? '#1C3C82'
        : (state === 'cleared' ? '#133C42' : '#0E1C44');

      // 激活态金色外框光晕
      if (state === 'active') {
        ctx.fillStyle = 'rgba(255, 209, 92, 0.22)';
        ctx.fillRect(nx - 6, ny - 6, nodeW + 12, nodeH + 12);
      }

      ctx.fillStyle = PALETTE.outline;
      ctx.fillRect(nx - 3, ny - 3, nodeW + 6, nodeH + 6);
      ctx.fillStyle = borderCol;
      ctx.fillRect(nx, ny, nodeW, nodeH);
      ctx.fillStyle = fillCol;
      ctx.fillRect(nx + 4, ny + 4, nodeW - 8, nodeH - 8);

      // 编号
      ctx.font = pix(22, 800);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = state === 'locked' ? PALETTE.muted : (state === 'active' ? PALETTE.gold : PALETTE.cream);
      ctx.fillText(String(step.num || String(i + 1).padStart(2, '0')), cx, cy + 1);

      // 通关像素勾标（右上角）
      if (state === 'cleared') {
        const bx = nx + nodeW - 14;
        const by = ny - 6;
        ctx.fillStyle = PALETTE.outline;
        ctx.fillRect(bx - 10, by - 10, 22, 22);
        ctx.fillStyle = '#0F2E28';
        ctx.fillRect(bx - 7, by - 7, 16, 16);
        drawPixelIcon(ctx, 'check', bx + 1, by + 1, 2);
      }

      // 下方中文短标签
      if (step.label) {
        ctx.font = disp(lblSize, 800);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        const ly = ny + nodeH + 10;
        ctx.fillStyle = PALETTE.outline;
        ctx.fillText(String(step.label), cx + 2, ly + 2);
        ctx.fillStyle = state === 'locked' ? PALETTE.muted : (state === 'active' ? PALETTE.gold : PALETTE.cream);
        ctx.fillText(String(step.label), cx, ly);
      }
    }

    ctx.restore();
    return {win, centers};
  }

  const drawSkillTree = drawStepMap;

  /**
   * 16-bit 像素宝箱开箱 + 金色像素星芒 + 掉落技能/收益徽章
   */
  function drawTreasureChest(ctx, rect, opts = {}) {
    if (!ctx || !rect) return null;
    const openP = clamp(opts.openProgress ?? 1, 0, 1);
    const t = Number(opts.t) || 0;
    const qt = stepTime(t, 8);
    const cx = Math.round(rect.x + rect.w * 0.5);
    const cy = Math.round(rect.y + rect.h * 0.62);
    const u = Math.max(4, Math.floor(Math.min(rect.w / 32, rect.h / 26)));

    ctx.save();
    ctx.imageSmoothingEnabled = false;

    // 1) 金色像素星芒（宝箱开启时从箱口放射）
    if (openP > 0.2) {
      const glowA = clamp((openP - 0.2) / 0.6, 0, 1);
      ctx.save();
      ctx.globalAlpha = glowA * 0.85;
      const rays = [
        {dx: -11, dy: -11}, {dx: -5, dy: -14}, {dx: 0, dy: -16},
        {dx: 5, dy: -14}, {dx: 11, dy: -11},
      ];
      for (let i = 0; i < rays.length; i++) {
        const pulse = ((Math.floor(qt * 6) + i) % 3 === 0) ? 1.15 : 0.9;
        const rx = cx + Math.round(rays[i].dx * u * pulse);
        const ry = cy - u * 2 + Math.round(rays[i].dy * u * pulse);
        drawPixelIcon(ctx, 'star', rx, ry, Math.max(2, Math.round(u * 0.5)));
      }
      // 像素光柱
      ctx.fillStyle = 'rgba(255, 209, 92, 0.22)';
      ctx.fillRect(cx - u * 6, cy - u * 13, u * 12, u * 10);
      ctx.fillStyle = 'rgba(255, 240, 179, 0.26)';
      ctx.fillRect(cx - u * 3, cy - u * 15, u * 6, u * 12);
      ctx.restore();
    }

    // 2) 地面接触影
    ctx.fillStyle = 'rgba(7, 12, 30, 0.52)';
    ctx.fillRect(cx - u * 9, cy + u * 5, u * 18, u * 2);

    // 3) 宝箱下半身（木纹 + 像素金边 + 锁扣）
    const bx = cx - u * 8;
    const by = cy - u * 2;
    const bw = u * 16;
    const bh = u * 7;
    ctx.fillStyle = PALETTE.outline;
    ctx.fillRect(bx - u, by - u, bw + u * 2, bh + u * 2);
    ctx.fillStyle = '#8C4E22';
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = '#633315';
    ctx.fillRect(bx, by + u * 4, bw, u * 3);
    // 金色包边条
    ctx.fillStyle = PALETTE.goldDark;
    ctx.fillRect(bx, by, u * 2, bh);
    ctx.fillRect(bx + bw - u * 2, by, u * 2, bh);
    ctx.fillRect(bx, by + bh - u, bw, u);
    ctx.fillStyle = PALETTE.gold;
    ctx.fillRect(bx, by, u * 2, bh - u);
    ctx.fillRect(bx + bw - u * 2, by, u * 2, bh - u);

    // 4) 箱盖（根据 openProgress 抬起露出金色宝光）
    const lidLift = Math.round(openP * u * 3.5);
    const ly = by - u * 5 - lidLift;
    if (openP > 0.15) {
      // 打开后的金色箱腔
      ctx.fillStyle = PALETTE.outline;
      ctx.fillRect(bx - u, by - lidLift - u, bw + u * 2, lidLift + u);
      ctx.fillStyle = '#4A2411';
      ctx.fillRect(bx, by - lidLift, bw, lidLift);
      ctx.fillStyle = PALETTE.gold;
      ctx.fillRect(bx + u * 2, by - Math.max(u, lidLift - u), bw - u * 4, Math.max(u, lidLift - u));
      ctx.fillStyle = PALETTE.goldLight;
      ctx.fillRect(bx + u * 4, by - Math.max(u, lidLift - u), bw - u * 8, u);
    }

    ctx.fillStyle = PALETTE.outline;
    ctx.fillRect(bx, ly - u, bw, u * 6);
    ctx.fillRect(bx - u, ly, bw + u * 2, u * 5);
    ctx.fillStyle = '#A8612C';
    ctx.fillRect(bx, ly, bw, u * 4);
    ctx.fillStyle = '#C77A3C';
    ctx.fillRect(bx + u, ly, bw - u * 2, u * 2);
    ctx.fillStyle = PALETTE.gold;
    ctx.fillRect(bx, ly, u * 2, u * 4);
    ctx.fillRect(bx + bw - u * 2, ly, u * 2, u * 4);
    ctx.fillRect(bx, ly + u * 3, bw, u);

    // 中央金色锁扣
    ctx.fillStyle = PALETTE.outline;
    ctx.fillRect(cx - u * 2, by - u, u * 4, u * 4);
    ctx.fillStyle = PALETTE.gold;
    ctx.fillRect(cx - u, by, u * 2, u * 2);
    ctx.fillStyle = PALETTE.goldLight;
    ctx.fillRect(cx - u, by, u, u);

    // 5) 掉落技能 / 收益徽章（开箱后上浮）
    if (openP > 0.35 && opts.rewardLabel) {
      const rp = outBack(clamp((openP - 0.35) / 0.55, 0, 1), 1.3);
      const bob = Math.round(Math.sin(qt * 5) * 3);
      const badgeY = Math.round(ly - u * 5 - rp * 22 + bob);
      drawPopupBadge(ctx, cx, badgeY, String(opts.rewardLabel), {
        bg: opts.rewardBg || PALETTE.gold,
        fg: opts.rewardFg || PALETTE.outline,
        fontSize: opts.rewardFontSize || 24,
        progress: rp,
      });
    }

    ctx.restore();
    return {cx, cy, openProgress: openP};
  }

  /** 对比属性条卡片（drawStatBars） */
  function drawStatBars(ctx, rect, opts = {}) {
    const win = drawPixelWindow(ctx, rect, {
      title: opts.title || '能力属性 · STATS',
      badge: opts.badge || 'STATUS',
      accent: opts.accent || PALETTE.hpGreen,
      progress: opts.progress ?? 1,
    });
    if (!win) return null;

    const rows = Array.isArray(opts.rows) && opts.rows.length
      ? opts.rows
      : [
        {label: '清晰度', value: 0.92, text: '92%', color: PALETTE.hpGreen, dark: PALETTE.hpGreenDark},
        {label: '完播率', value: 0.78, text: '+78%', color: PALETTE.gold, dark: PALETTE.goldDark},
        {label: '节奏感', value: 0.85, text: 'LV.8', color: PALETTE.cyan, dark: PALETTE.cyanDark},
      ];

    const inner = win.innerRect;
    const rowH = Math.max(44, Math.floor((inner.h - 12) / rows.length));
    const lblW = Math.min(168, Math.round(inner.w * 0.28));
    const valW = Math.min(116, Math.round(inner.w * 0.20));
    const barW = Math.max(100, inner.w - lblW - valW - 24);
    const fontSize = inner.w < 540 ? 22 : 26;

    ctx.save();
    rows.forEach((r, idx) => {
      const ry = inner.y + 8 + idx * rowH + Math.round(rowH * 0.5);
      ctx.font = disp(fontSize, 800);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = PALETTE.outline;
      ctx.fillText(String(r.label || ''), inner.x + 8, ry + 2);
      ctx.fillStyle = PALETTE.cream;
      ctx.fillText(String(r.label || ''), inner.x + 6, ry);

      drawPixelSegmentedBar(ctx, inner.x + lblW + 8, Math.round(ry - 13), barW, 26, r.value, {
        unit: 2,
        segments: 10,
        fillColor: r.color || PALETTE.hpGreen,
        fillDark: r.dark || PALETTE.hpGreenDark,
      });

      ctx.font = pix(fontSize - 2, 800);
      ctx.textAlign = 'right';
      ctx.fillStyle = r.color || PALETTE.gold;
      ctx.fillText(String(r.text ?? `${Math.round(clamp(r.value) * 100)}%`), inner.x + inner.w - 6, ry + 1);
    });
    ctx.restore();
    return win;
  }

  /** 痛点 Boss 血条击破卡（drawBattleCard） */
  function drawBattleCard(ctx, rect, opts = {}) {
    const hp = clamp(opts.hp ?? 0.22, 0, 1);
    const trail = clamp(opts.trailHp ?? Math.min(1, hp + 0.35), hp, 1);
    const broken = Boolean(opts.broken ?? hp <= 0.25);

    const win = drawPixelWindow(ctx, rect, {
      title: opts.title || 'BOSS · 痛点攻坚',
      badge: broken ? 'BREAK!' : (opts.badge || 'BOSS HP'),
      badgeBg: broken ? PALETTE.hpGreen : PALETTE.alertRed,
      badgeFg: broken ? PALETTE.outline : '#FFFFFF',
      accent: broken ? PALETTE.hpGreen : PALETTE.alertRed,
      progress: opts.progress ?? 1,
    });
    if (!win) return null;

    const inner = win.innerRect;
    ctx.save();

    // Boss 图标 + Boss 名字
    const iconY = inner.y + 30;
    drawPixelIcon(ctx, 'boss', inner.x + 24, iconY, 4);

    const nameSize = inner.w < 540 ? 28 : 34;
    ctx.font = disp(nameSize, 800);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = PALETTE.outline;
    ctx.fillText(String(opts.bossName || '杂乱信息流 Boss'), inner.x + 58, iconY + 2);
    ctx.fillStyle = PALETTE.cream;
    ctx.fillText(String(opts.bossName || '杂乱信息流 Boss'), inner.x + 56, iconY);

    // HP 百分比
    ctx.font = pix(22, 800);
    ctx.textAlign = 'right';
    ctx.fillStyle = broken ? PALETTE.hpGreen : PALETTE.alertRed;
    ctx.fillText(`HP ${Math.round(hp * 100)}%`, inner.x + inner.w - 8, iconY);

    // Boss 大分段血条（带击伤白金残影）
    const barY = iconY + 34;
    const barH = 34;
    drawPixelSegmentedBar(ctx, inner.x + 8, barY, inner.w - 16, barH, hp, {
      unit: 3,
      segments: 12,
      fillColor: PALETTE.alertRed,
      fillDark: PALETTE.alertRedDark,
      trailRatio: trail,
    });

    // 击破斜线闪光特效
    if (broken) {
      const sx = inner.x + Math.round((inner.w - 16) * Math.max(0.28, hp)) + 16;
      ctx.fillStyle = PALETTE.goldLight;
      for (let k = -2; k <= 2; k++) {
        ctx.fillRect(sx + k * 6, barY - 6 - k * 5, 6, 6);
      }
    }

    // 破局解法说明
    const descY = barY + barH + 20;
    if (opts.solution) {
      const sFont = disp(inner.w < 540 ? 24 : 28, 800);
      ctx.font = sFont;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = PALETTE.gold;
      ctx.fillText('▶ 解法：', inner.x + 8, descY);
      const prefW = tw(ctx, '▶ 解法：', sFont);
      ctx.fillStyle = PALETTE.cream;
      const lines = wrapText(ctx, String(opts.solution), inner.w - 20 - prefW, sFont);
      lines.slice(0, 2).forEach((ln, idx) => {
        ctx.fillText(ln, inner.x + 8 + (idx === 0 ? prefW : 0), descY + idx * 36);
      });
    }

    ctx.restore();
    return {win, hp, broken};
  }

  /**
   * 阶梯弹跳飘字徽章（+100 XP / UNLOCKED! / CLEAR! / LEVEL UP!）
   */
  function drawPopupBadge(ctx, x, y, text, opts = {}) {
    const p = clamp(opts.progress ?? 1, 0, 1);
    if (p <= 0.01) return null;
    const t = Number(opts.t) || 0;
    const qt = stepTime(t, 8);
    const bounce = opts.bounce === false ? 0 : Math.round(Math.sin(qt * 6) * 3);
    const fontSize = opts.fontSize || 26;
    const font = /[\u4e00-\u9fff]/.test(String(text)) ? disp(fontSize, 800) : pix(fontSize, 800);
    const padX = opts.padX ?? 18;
    const padY = opts.padY ?? 10;
    const w = Math.round(tw(ctx, String(text), font) + padX * 2);
    const h = fontSize + padY * 2;
    const bx = Math.round(x - w * 0.5);
    const by = Math.round(y - h * 0.5 + bounce - (1 - outBack(p, 1.4)) * 18);
    const bg = opts.bg || PALETTE.gold;
    const fg = opts.fg || PALETTE.outline;
    const u = 3;

    ctx.save();
    ctx.globalAlpha = clamp(p * 2.5, 0, 1);
    // 像素投影
    ctx.fillStyle = PALETTE.shadow;
    ctx.fillRect(bx + u * 2, by + u * 2, w, h);
    // 暗边
    ctx.fillStyle = PALETTE.outline;
    ctx.fillRect(bx - u, by, w + u * 2, h);
    ctx.fillRect(bx, by - u, w, h + u * 2);
    // 实色块 + 顶高光
    ctx.fillStyle = bg;
    ctx.fillRect(bx, by, w, h);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.fillRect(bx, by, w, u);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
    ctx.fillRect(bx, by + h - u, w, u);

    ctx.font = font;
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(text), bx + w * 0.5, by + h * 0.5 + 1);
    ctx.restore();
    return {x: bx, y: by, w, h};
  }

  /* ---------------- 9. 像素芽仔渲染与动态表情系统（硬纪律：严格等比刚体缩放） ---------------- */
  function resolveYazaiFace(face, t = 0) {
    const raw = String(face || 'idle');
    const key = YAZAI_FACES[raw] ? raw : 'idle';
    if (key === 'idle') {
      const cyc = ((Number(t) || 0) % 3.6 + 3.6) % 3.6;
      if (cyc >= 3.20 && cyc <= 3.36) return 'blink';
    }
    return key;
  }

  function drawYazaiFace(ctx, face, vx, vy, vw, vh, opts = {}) {
    const key = resolveYazaiFace(face, opts.t);
    const grid = YAZAI_FACES[key] || YAZAI_FACES.idle;
    const pal = opts.facePalette || YAZAI_FACE_PALETTE;
    const cols = 14;
    const rows = 10;
    const cell = Math.max(1, Math.floor(Math.min(vw / cols, vh / rows)));
    const ox = Math.round(vx + (vw - cell * cols) * 0.5);
    const oy = Math.round(vy + (vh - cell * rows) * 0.5);

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    for (let r = 0; r < rows; r++) {
      const line = grid[r];
      for (let c = 0; c < cols; c++) {
        const ch = line[c];
        if (ch === '.' || !pal[ch]) continue;
        ctx.fillStyle = pal[ch];
        ctx.fillRect(ox + c * cell, oy + r * cell, cell, cell);
      }
    }
    ctx.restore();
  }

  /**
   * 8–10fps 像素步进微跳与刚体运动计算器：
   * 硬纪律：scaleX === 1 && scaleY === 1（绝不压扁头盔/面罩），tiltDeg 严格钳制在 [-3, +3]。
   */
  function evalYazaiStepMotion(t = 0, opts = {}) {
    const stepFps = clamp(Number(opts.stepFps ?? 8), 8, 10);
    const qt = stepTime(t, stepFps);
    const hopAmp = Math.max(0, Number(opts.hopAmp ?? 10));
    const maxTilt = clamp(Number(opts.maxTiltDeg ?? 2.6), 0, 3.0);
    const period = Math.max(0.4, Number(opts.period ?? 1.0));
    const phase = ((qt / period) % 1 + 1) % 1;

    // 确定性步进微跳抛物线（前 45% 轻跳起落，后 55% 稳站地面）
    let hop01 = 0;
    if (hopAmp > 0 && phase < 0.45) {
      const u = phase / 0.45;
      hop01 = Math.sin(u * Math.PI);
    }
    const dy = -Math.round(hop01 * hopAmp);
    const tiltDeg = clamp(Math.round(Math.sin(qt * Math.PI * 1.5) * maxTilt * 10) / 10, -3.0, 3.0);
    const shadowScale = clamp(1 - hop01 * 0.24, 0.72, 1.0);
    const shadowAlpha = clamp(0.54 - hop01 * 0.20, 0.28, 0.56);

    return {
      qt,
      stepFps,
      dy,
      tiltDeg,
      scaleX: 1,
      scaleY: 1,
      shadowScale,
      shadowAlpha,
      hop01,
    };
  }

  /**
   * 未入库外部像素 PNG 时的内置 16-bit 代码像素芽仔（支持 world-sprite 全身 与 portrait-box 头部特写）。
   */
  function drawBuiltinPixelYazai(ctx, x, y, opts = {}) {
    const mode = opts.mode || 'world-sprite';
    const face = opts.face || 'happy';
    const t = Number(opts.t) || 0;
    const flip = Boolean(opts.flip);
    const motion = opts.motion || evalYazaiStepMotion(t, opts);

    ctx.save();
    ctx.imageSmoothingEnabled = false;

    if (mode === 'portrait-box') {
      const size = Math.round(opts.size || opts.h || 112);
      const u = Math.max(2, Math.floor(size / 26));
      const cx = Math.round(x);
      const cy = Math.round(y);
      const bobY = Math.round((Math.floor(stepTime(t, 8) * 2) % 2) * (u * 0.5));

      ctx.translate(cx, cy + bobY);
      const s = Math.abs(Number(opts.scale ?? 1)) || 1;
      ctx.scale(flip ? -s : s, s);

      // 嫩芽（头顶绿叶）
      ctx.fillStyle = PALETTE.outline;
      ctx.fillRect(-u * 1, -u * 11, u * 2, u * 3);
      ctx.fillRect(-u * 5, -u * 13, u * 4, u * 3);
      ctx.fillRect(u * 1, -u * 13, u * 4, u * 3);
      ctx.fillStyle = PALETTE.sprout;
      ctx.fillRect(-u * 4, -u * 12, u * 3, u * 2);
      ctx.fillRect(u * 1, -u * 12, u * 3, u * 2);
      ctx.fillRect(-u * 1, -u * 10, u * 2, u * 2);
      ctx.fillStyle = '#A8E048';
      ctx.fillRect(-u * 4, -u * 12, u * 2, u);
      ctx.fillRect(u * 2, -u * 12, u * 2, u);

      // 头盔外廓（深墨蓝描边 + 奶油白宇航头盔 + 浅蓝下沿冷影）
      ctx.fillStyle = PALETTE.outline;
      ctx.fillRect(-u * 8, -u * 8, u * 16, u * 15);
      ctx.fillRect(-u * 9, -u * 6, u * 18, u * 11);
      ctx.fillRect(-u * 10, -u * 3, u * 20, u * 5); // 双侧耳罩
      ctx.fillStyle = '#D7E2F2';
      ctx.fillRect(-u * 8, -u * 6, u * 16, u * 12);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(-u * 7, -u * 7, u * 14, u * 11);
      ctx.fillRect(-u * 9, -u * 2, u * 2, u * 3);
      ctx.fillRect(u * 7, -u * 2, u * 2, u * 3);

      // 肩部宇航服
      ctx.fillStyle = PALETTE.outline;
      ctx.fillRect(-u * 8, u * 7, u * 16, u * 5);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(-u * 7, u * 8, u * 14, u * 4);
      ctx.fillStyle = '#FF5964';
      ctx.fillRect(-u * 6, u * 9, u * 2, u * 2);
      ctx.fillStyle = '#5CE6FF';
      ctx.fillRect(u * 2, u * 9, u * 2, u * 2);

      // 空白黑面罩 + 动态像素表情
      ctx.fillStyle = '#0A0E1C';
      ctx.fillRect(-u * 6, -u * 5, u * 12, u * 9);
      ctx.fillRect(-u * 7, -u * 4, u * 14, u * 7);
      drawYazaiFace(ctx, face, -u * 6, -u * 4.5, u * 12, u * 8, {t, facePalette: opts.facePalette});

      ctx.restore();
      return {mode: 'portrait-box', builtin: true};
    }

    // world-sprite 全身像素芽仔（anchor 在脚底中心 (x, y)）
    const hPx = Math.round(opts.h || 220);
    const u = Math.max(3, Math.floor(hPx / 34));
    const fx = Math.round(x);
    const fy = Math.round(y);

    // 地面像素接触影（跟随起跳高度缩放）
    const sw = Math.round(u * 14 * motion.shadowScale);
    const sh = Math.max(u, Math.round(u * 2 * motion.shadowScale));
    ctx.fillStyle = `rgba(7, 12, 30, ${motion.shadowAlpha.toFixed(3)})`;
    ctx.fillRect(Math.round(fx - sw * 0.5), fy - Math.round(sh * 0.5), sw, sh);

    ctx.translate(fx, fy + motion.dy);
    if (motion.tiltDeg) ctx.rotate(deg(motion.tiltDeg));
    const uScale = Math.abs(Number(opts.scale ?? opts.scaleX ?? 1)) || 1;
    ctx.scale(flip ? -uScale : uScale, uScale);

    // 脚与腿（y: -10u .. 0）
    ctx.fillStyle = PALETTE.outline;
    ctx.fillRect(-u * 6, -u * 10, u * 5, u * 10);
    ctx.fillRect(u * 1, -u * 10, u * 5, u * 10);
    ctx.fillRect(-u * 7, -u * 3, u * 6, u * 3);
    ctx.fillRect(u * 1, -u * 3, u * 6, u * 3);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(-u * 5, -u * 9, u * 3, u * 8);
    ctx.fillRect(u * 2, -u * 9, u * 3, u * 8);
    ctx.fillRect(-u * 6, -u * 2, u * 4, u);
    ctx.fillRect(u * 2, -u * 2, u * 4, u);
    // 膝环灰带
    ctx.fillStyle = '#A8B6CE';
    ctx.fillRect(-u * 5, -u * 5, u * 3, u);
    ctx.fillRect(u * 2, -u * 5, u * 3, u);

    // 躯干（y: -18u .. -9u）
    ctx.fillStyle = PALETTE.outline;
    ctx.fillRect(-u * 6, -u * 18, u * 12, u * 9);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(-u * 5, -u * 17, u * 10, u * 7);
    ctx.fillStyle = '#D7E2F2';
    ctx.fillRect(-u * 5, -u * 11, u * 10, u);
    // 胸口按钮板
    ctx.fillStyle = '#B8C6DE';
    ctx.fillRect(-u * 3, -u * 16, u * 6, u * 4);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(-u * 2, -u * 15, u * 2, u * 2);
    ctx.fillStyle = '#5CE6FF';
    ctx.fillRect(u, -u * 15, u, u);
    ctx.fillStyle = '#FF5964';
    ctx.fillRect(u, -u * 13, u, u);

    // 左右手臂（右臂挥手向上，带橙红袖环）
    ctx.fillStyle = PALETTE.outline;
    ctx.fillRect(-u * 9, -u * 16, u * 3, u * 6);
    ctx.fillRect(u * 6, -u * 20, u * 4, u * 6);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(-u * 8, -u * 15, u * 2, u * 4);
    ctx.fillRect(u * 7, -u * 19, u * 2, u * 4);
    ctx.fillStyle = '#E84A27';
    ctx.fillRect(-u * 8, -u * 13, u * 2, u);
    ctx.fillRect(u * 7, -u * 17, u * 2, u);

    // 头盔（y: -30u .. -18u）
    ctx.fillStyle = PALETTE.outline;
    ctx.fillRect(-u * 7, -u * 30, u * 14, u * 13);
    ctx.fillRect(-u * 8, -u * 28, u * 16, u * 9);
    ctx.fillRect(-u * 9, -u * 26, u * 18, u * 5);
    ctx.fillStyle = '#D7E2F2';
    ctx.fillRect(-u * 7, -u * 28, u * 14, u * 10);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(-u * 6, -u * 29, u * 12, u * 9);
    ctx.fillRect(-u * 8, -u * 25, u * 2, u * 3);
    ctx.fillRect(u * 6, -u * 25, u * 2, u * 3);

    // 空白黑面罩 + 14×10 动态像素表情
    ctx.fillStyle = '#0A0E1C';
    ctx.fillRect(-u * 5, -u * 28, u * 10, u * 8);
    ctx.fillRect(-u * 6, -u * 27, u * 12, u * 6);
    drawYazaiFace(ctx, face, -u * 5, -u * 27.5, u * 10, u * 7, {t, facePalette: opts.facePalette});

    // 头顶嫩芽（y: -35u .. -30u）
    ctx.fillStyle = PALETTE.outline;
    ctx.fillRect(-u, -u * 33, u * 2, u * 3);
    ctx.fillRect(-u * 5, -u * 35, u * 4, u * 3);
    ctx.fillRect(u, -u * 35, u * 4, u * 3);
    ctx.fillStyle = PALETTE.sprout;
    ctx.fillRect(-u * 4, -u * 34, u * 3, u * 2);
    ctx.fillRect(u, -u * 34, u * 3, u * 2);
    ctx.fillRect(-u, -u * 32, u * 2, u * 2);
    ctx.fillStyle = '#A8E048';
    ctx.fillRect(-u * 4, -u * 34, u * 2, u);
    ctx.fillRect(u * 2, -u * 34, u * 2, u);

    ctx.restore();
    return {mode: 'world-sprite', builtin: true, motion};
  }

  /**
   * 像素芽仔精灵渲染器（支持真实 HD-2D 像素 PNG 与代码占位回退）：
   * - 强制 ctx.imageSmoothingEnabled = false；
   * - 硬纪律：严格等比刚体缩放 Math.abs(sx) === Math.abs(sy)，绝不压扁头盔/面罩；
   * - 支持 mode: 'world-sprite'、'peek'（扒窗顶探头，P6_peek_dialogue 自动激活）与 'portrait-box'（对话头像框真实像素头特写）。
   */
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
      const dispatched = slot.dispatchCharacterDraw(ctx, img, poseCfg, x, y, opts, 'pixel-rpg-quest');
      if (dispatched && dispatched.handled) return dispatched;
    }
    const isPeekMode = opts.mode === 'peek' || (opts.mode !== 'portrait-box' && Boolean(poseCfg && poseCfg.peek));
    const mode = opts.mode === 'portrait-box' ? 'portrait-box' : (isPeekMode ? 'peek' : 'world-sprite');
    const t = Number(opts.t) || 0;
    const face = opts.face || 'happy';
    const flip = Boolean(opts.flip);
    const motion = opts.motion || evalYazaiStepMotion(t, isPeekMode
      ? {
          stepFps: opts.stepFps ?? 8,
          hopAmp: opts.hopAmp ?? 4,
          maxTiltDeg: opts.maxTiltDeg ?? 1.8,
          period: opts.period ?? 1.25,
        }
      : opts);

    if (!img) {
      return drawBuiltinPixelYazai(ctx, x, y, {...opts, mode: mode === 'peek' ? 'world-sprite' : mode, face, t, flip, motion});
    }

    const iw = img.naturalWidth || img.width || (poseCfg && poseCfg.width) || 400;
    const ih = img.naturalHeight || img.height || (poseCfg && poseCfg.height) || 400;
    const visor = poseCfg && poseCfg.visor ? poseCfg.visor : {x: 0.25, y: 0.24, w: 0.50, h: 0.26, rot: 0};

    // 硬纪律：即使调用方误传不同 scaleX / scaleY，也锁死单一等比标量 uniformScale
    const rawScale = opts.scale ?? opts.scaleX ?? 1;
    const uniformScale = Math.abs(Number(rawScale)) > 1e-4 ? Math.abs(Number(rawScale)) : 1;

    ctx.save();
    ctx.imageSmoothingEnabled = false;

    if (mode === 'portrait-box') {
      const size = Math.round(opts.size || opts.h || 112);
      const half = Math.round(size * 0.5);
      // 以空白黑面罩水平中心为基准裁切头部特写（含完整绿芽与上肩，不受挥手/举臂不对称宽度偏移影响）
      const cropY = 0;
      const cropH = Math.min(ih, Math.round(ih * clamp((visor.y + visor.h) * 1.32, 0.54, 0.78)));
      const cropW = Math.min(iw, Math.round(cropH * 0.98));
      const visorCx = (visor.x + visor.w * 0.5) * iw;
      const cropX = Math.round(clamp(visorCx - cropW * 0.5, 0, Math.max(0, iw - cropW)));
      const scaleToBox = Math.min(size / cropW, size / cropH) * uniformScale;
      const drawW = Math.round(cropW * scaleToBox);
      const drawH = Math.round(cropH * scaleToBox);
      const bobY = Math.round((Math.floor(stepTime(t, 8) * 2) % 2) * 2);

      ctx.beginPath();
      ctx.rect(Math.round(x - half), Math.round(y - half), size, size);
      ctx.clip();

      ctx.translate(Math.round(x), Math.round(y + bobY));
      ctx.scale(flip ? -uniformScale : uniformScale, uniformScale);
      const dx = Math.round(-drawW / (2 * uniformScale));
      const dy = Math.round(-drawH / (2 * uniformScale));
      const dw = Math.round(drawW / uniformScale);
      const dh = Math.round(drawH / uniformScale);

      ctx.drawImage(img, cropX, cropY, cropW, cropH, dx, dy, dw, dh);

      // 动态像素表情映射到裁切后的面罩坐标
      if (opts.face !== false) {
        const vx = dx + ((visor.x * iw - cropX) / cropW) * dw;
        const vy = dy + ((visor.y * ih - cropY) / cropH) * dh;
        const vw = ((visor.w * iw) / cropW) * dw;
        const vh = ((visor.h * ih) / cropH) * dh;
        drawYazaiFace(ctx, face, vx, vy, vw, vh, {t, facePalette: opts.facePalette});
      }

      ctx.restore();
      return {mode: 'portrait-box', builtin: false, scaleX: uniformScale, scaleY: uniformScale};
    }

    // world-sprite 或 peek（扒窗顶探头）
    const targetH = Math.round(opts.h || (isPeekMode ? 220 : 240));
    const baseScale = targetH / ih;
    const drawW = Math.round(iw * baseScale);
    const drawH = Math.round(ih * baseScale);
    const anchor = isPeekMode
      ? ((poseCfg && poseCfg.anchors && (poseCfg.anchors.ledge || poseCfg.anchors.foot)) || {x: 0.5, y: 0.91})
      : ((poseCfg && poseCfg.anchors && poseCfg.anchors.foot) || {x: 0.5, y: 0.95});
    const fx = Math.round(x);
    const fy = Math.round(y);

    // 仅地面站立态绘制像素地面接触影；peek 扒窗态默认无地面影（双手直接搭住窗顶边）
    if (!isPeekMode && opts.shadow !== false) {
      const sw = Math.round(drawW * 0.54 * motion.shadowScale);
      const sh = Math.max(8, Math.round(drawH * 0.045 * motion.shadowScale));
      ctx.fillStyle = `rgba(7, 12, 30, ${motion.shadowAlpha.toFixed(3)})`;
      ctx.fillRect(Math.round(fx - sw * 0.5), fy - Math.round(sh * 0.5), sw, sh);
    }

    // peek 态支持入场探出位移（reveal: 0..1）
    const reveal = opts.reveal !== undefined ? clamp(Number(opts.reveal), 0, 1) : 1;
    const peekDrop = isPeekMode ? Math.round((1 - outBack(reveal, 1.1)) * drawH * 0.28) : 0;

    ctx.translate(fx, fy + motion.dy + peekDrop);
    if (motion.tiltDeg) ctx.rotate(deg(motion.tiltDeg));
    ctx.scale(flip ? -uniformScale : uniformScale, uniformScale);

    const dx = Math.round(-drawW * anchor.x);
    const dy = Math.round(-drawH * anchor.y);
    ctx.drawImage(img, dx, dy, drawW, drawH);

    // 空白黑面罩内动态像素表情
    if (visor && opts.face !== false) {
      const vx = dx + visor.x * drawW;
      const vy = dy + visor.y * drawH;
      const vw = visor.w * drawW;
      const vh = visor.h * drawH;
      if (visor.rot) {
        ctx.save();
        ctx.translate(vx + vw * 0.5, vy + vh * 0.5);
        ctx.rotate(deg(visor.rot));
        drawYazaiFace(ctx, face, -vw * 0.5, -vh * 0.5, vw, vh, {t, facePalette: opts.facePalette});
        ctx.restore();
      } else {
        drawYazaiFace(ctx, face, vx, vy, vw, vh, {t, facePalette: opts.facePalette});
      }
    }

    ctx.restore();
    return {mode, builtin: false, scaleX: uniformScale, scaleY: uniformScale, motion, anchor};
  }

  /* ---------------- 10. 底部经典 JRPG 双框对话字幕条 ---------------- */
  function wrapText(ctx, text, maxW, font) {
    const str = String(text || '').trim();
    if (!str) return [];
    const lines = [];
    let cur = '';
    for (const ch of [...str]) {
      if (ch === '\n') {
        lines.push(cur);
        cur = '';
        continue;
      }
      const next = cur + ch;
      if (cur && tw(ctx, next, font) > maxW) {
        lines.push(cur);
        cur = ch;
      } else {
        cur = next;
      }
    }
    if (cur) lines.push(cur);
    return lines;
  }

  function tokenizeSubtitle(text, highlights = [], emphasis = []) {
    const src = String(text || '');
    if (!src) return [];
    const tokens = [];
    for (const h of highlights || []) {
      if (!h || !h.text) continue;
      const role = h.role === 'B' ? 'B' : 'A';
      const spec = HIGHLIGHTS[role];
      tokens.push({text: String(h.text), role, box: spec.bg, fg: spec.fg, shade: spec.shade, em: false});
    }
    for (const em of emphasis || []) {
      if (!em) continue;
      const word = typeof em === 'string' ? em : em.text;
      if (!word) continue;
      if (!tokens.some((t) => t.text === word)) {
        tokens.push({text: String(word), role: 'em', box: null, fg: PALETTE.hpGreen, em: true});
      }
    }
    // 长词优先匹配
    tokens.sort((a, b) => b.text.length - a.text.length);

    const out = [];
    let i = 0;
    while (i < src.length) {
      let matched = null;
      for (const tk of tokens) {
        if (src.startsWith(tk.text, i)) {
          matched = tk;
          break;
        }
      }
      if (matched) {
        out.push({s: matched.text, role: matched.role, box: matched.box, fg: matched.fg, shade: matched.shade, em: matched.em});
        i += matched.text.length;
      } else {
        if (out.length && !out[out.length - 1].box && !out[out.length - 1].em) {
          out[out.length - 1].s += src[i];
        } else {
          out.push({s: src[i], role: null, box: null, fg: PALETTE.cream, em: false});
        }
        i += 1;
      }
    }
    return out;
  }

  function splitSegmentsToLines(ctx, segs, maxW, font) {
    const lines = [[]];
    let curW = 0;
    const padToken = 16;

    for (const seg of segs) {
      if (seg.box || seg.em) {
        const segW = tw(ctx, seg.s, font) + (seg.box ? padToken : 4);
        if (lines[lines.length - 1].length > 0 && curW + segW > maxW) {
          lines.push([seg]);
          curW = segW;
        } else {
          lines[lines.length - 1].push(seg);
          curW += segW;
        }
      } else {
        let buf = '';
        for (const ch of [...seg.s]) {
          const nextW = tw(ctx, buf + ch, font);
          if ((curW + nextW > maxW) && (buf || lines[lines.length - 1].length > 0)) {
            if (buf) lines[lines.length - 1].push({...seg, s: buf});
            lines.push([]);
            curW = 0;
            buf = ch;
          } else {
            buf += ch;
          }
        }
        if (buf) {
          lines[lines.length - 1].push({...seg, s: buf});
          curW += tw(ctx, buf, font);
        }
      }
    }
    return lines.filter((ln) => ln.length > 0).slice(0, 2);
  }

  function drawDialogSubtitle(ctx, t, tl, opts = {}) {
    if (opts.nosub) return null;
    const W = opts.width || (ctx.canvas && ctx.canvas.width) || W_DEFAULT;
    const H = opts.height || (ctx.canvas && ctx.canvas.height) || H_DEFAULT;
    const preset = detectPresetBySize(W, H) || getFormatPreset(opts.ratio || 'h');
    const subTop = opts.subTop ?? preset.subTop;
    const subH = H - subTop;
    const isNarrow = preset.id === 'v34';

    // 底部经典 JRPG 双线海军蓝对话窗
    const padX = isNarrow ? 24 : 36;
    const padY = 12;
    const boxRect = {
      x: padX,
      y: subTop + padY,
      w: W - padX * 2,
      h: subH - padY * 2 - BRAND_BAR_HEIGHT,
    };

    const win = drawPixelWindow(ctx, boxRect, {
      unit: 4,
      bg: PALETTE.panelBg,
      borderColor: PALETTE.panelBorder,
      rivets: true,
      shadow: false,
    });
    const inner = win.innerRect;

    // 左侧像素角色头像框（none 模式下自动隐藏，字幕区平滑左扩）
    const activeCharMode = resolveCharacterMode({
      characterMode: opts.characterMode ?? opts.character,
      strict: false,
    });
    const showPortrait = opts.showPortrait !== false && activeCharMode !== 'none';
    let textLeft = inner.x + 16;
    if (showPortrait) {
      const pSize = Math.min(inner.h - 4, isNarrow ? 124 : 112);
      const px = inner.x + 6;
      const py = Math.round(inner.y + (inner.h - pSize) * 0.5);
      // 头像像素双边框
      ctx.save();
      ctx.fillStyle = PALETTE.outline;
      ctx.fillRect(px - 3, py - 3, pSize + 6, pSize + 6);
      ctx.fillStyle = PALETTE.gold;
      ctx.fillRect(px, py, pSize, pSize);
      ctx.fillStyle = '#0A1533';
      ctx.fillRect(px + 4, py + 4, pSize - 8, pSize - 8);
      ctx.restore();

      drawYazaiSprite(
        ctx,
        opts.portraitImg || null,
        opts.portraitCfg || null,
        px + pSize * 0.5,
        py + pSize * 0.5,
        {
          mode: 'portrait-box',
          size: pSize - 10,
          face: opts.portraitFace || 'happy',
          t,
          facePalette: opts.facePalette,
          characterMode: activeCharMode,
        },
      );
      textLeft = px + pSize + (isNarrow ? 20 : 26);
    }

    // 字幕内容
    const cue = typeof tl?.cueAt === 'function'
      ? tl.cueAt(t)
      : (tl && Array.isArray(tl.cues) ? tl.cues.find((c) => t >= c.show && t < c.hide) : null);
    const rawText = opts.text !== undefined ? opts.text : (cue ? cue.text : '');
    const rightLimit = inner.x + inner.w - 44;
    const availW = Math.max(200, rightLimit - textLeft);

    if (rawText) {
      const baseFontSize = opts.fontSize || (preset.id === 'h' ? 44 : (preset.id === 'h43' ? 40 : 40));
      let fontSize = baseFontSize;
      let font = disp(fontSize, 800);
      const segs = tokenizeSubtitle(rawText, tl?.highlights || opts.highlights, tl?.emphasis || opts.emphasis);
      let lines = splitSegmentsToLines(ctx, segs, availW, font);
      if (lines.length === 2 && fontSize > 36) {
        fontSize = Math.max(34, fontSize - 4);
        font = disp(fontSize, 800);
        lines = splitSegmentsToLines(ctx, segs, availW, font);
      }

      const lineH = Math.round(fontSize * 1.34);
      const totalH = lines.length * lineH;
      const startY = Math.round(inner.y + (inner.h - totalH) * 0.5 + lineH * 0.5);

      ctx.save();
      ctx.font = font;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';

      lines.forEach((lineSegs, li) => {
        const ly = startY + li * lineH;
        let cx = textLeft;
        for (const seg of lineSegs) {
          const wSeg = tw(ctx, seg.s, font);
          if (seg.box) {
            const bx = Math.round(cx + 2);
            const bh = fontSize + 10;
            const by = Math.round(ly - bh * 0.5);
            const bw = Math.round(wSeg + 16);
            ctx.fillStyle = PALETTE.outline;
            ctx.fillRect(bx - 2, by - 2, bw + 4, bh + 4);
            ctx.fillStyle = seg.box;
            ctx.fillRect(bx, by, bw, bh);
            if (seg.shade) {
              ctx.fillStyle = seg.shade;
              ctx.fillRect(bx, by + bh - 4, bw, 4);
            }
            ctx.fillStyle = seg.fg || PALETTE.outline;
            ctx.fillText(seg.s, bx + 8, ly + 1);
            cx += bw + 6;
          } else {
            ctx.fillStyle = PALETTE.outline;
            ctx.fillText(seg.s, cx + 3, ly + 3);
            ctx.fillStyle = seg.em ? PALETTE.hpGreen : PALETTE.cream;
            ctx.fillText(seg.s, cx, ly);
            if (seg.em) {
              ctx.fillStyle = PALETTE.hpGreen;
              ctx.fillRect(Math.round(cx), Math.round(ly + fontSize * 0.52), Math.round(wSeg), 4);
            }
            cx += wSeg;
          }
        }
      });
      ctx.restore();
    }

    // 右下角经典闪烁像素三角 ▼（2Hz 步进闪烁）
    const blinkOn = Math.floor(t * 2.5) % 2 === 0;
    if (blinkOn) {
      const tx = inner.x + inner.w - 26;
      const ty = inner.y + inner.h - 20;
      const u = 4;
      ctx.save();
      ctx.fillStyle = PALETTE.outline;
      ctx.fillRect(tx - u * 2 - 2, ty - 2, u * 5 + 4, u + 4);
      ctx.fillStyle = PALETTE.gold;
      ctx.fillRect(tx - u * 2, ty, u * 5, u);
      ctx.fillRect(tx - u, ty + u, u * 3, u);
      ctx.fillRect(tx, ty + u * 2, u, u);
      ctx.restore();
    }

    // 底部 6px 像素金品牌细条
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = PALETTE.gold;
    ctx.fillRect(0, H - BRAND_BAR_HEIGHT, W, BRAND_BAR_HEIGHT);
    ctx.restore();

    return {boxRect, inner, cue};
  }

  /* ---------------- 11. 4 种 RPG 像素专属转场轮换（同种不连 3 次） ---------------- */
  function planTransitions(shots = [], opts = {}) {
    if (!Array.isArray(shots) || shots.length < 2) return [];
    const overrides = opts.overrides || {};
    const cuts = [];
    for (let i = 0; i < shots.length - 1; i++) {
      const cur = shots[i];
      const next = shots[i + 1];
      const at = Number(next.start ?? cur.end ?? 0);
      const durCur = Number(cur.end ?? at) - Number(cur.start ?? 0);
      const durNext = Number(next.end ?? (at + 2)) - at;
      const isShort = Math.min(durCur, durNext) < 1.6;

      let kind = overrides[i] || next.transition || TRANSITION_KINDS[i % TRANSITION_KINDS.length];
      if (!TRANSITION_KINDS.includes(kind)) kind = TRANSITION_KINDS[i % TRANSITION_KINDS.length];
      if (isShort && (kind === 'battle-iris' || kind === 'pixel-wipe')) {
        kind = i % 2 === 0 ? 'scroll-overworld' : 'dither-dissolve';
      }
      // 严防同种转场连用 3 次
      if (cuts.length >= 2 && cuts[cuts.length - 1].kind === kind && cuts[cuts.length - 2].kind === kind) {
        const pool = isShort ? ['scroll-overworld', 'dither-dissolve'] : TRANSITION_KINDS;
        kind = pool.find((k) => k !== kind) || TRANSITION_KINDS[0];
      }
      const spec = FX_SPEC[kind] || [0.24, 0.52];
      cuts.push({index: i, at, kind, pre: spec[0], dur: spec[1]});
    }
    return cuts;
  }

  function activeShotIndex(t, shots = []) {
    if (!Array.isArray(shots) || !shots.length) return 0;
    for (let i = 0; i < shots.length; i++) {
      const s = Number(shots[i].start ?? 0);
      const e = Number(shots[i].end ?? Infinity);
      if (t >= s && t < e) return i;
    }
    return shots.length - 1;
  }

  function activeCutAt(t, cuts = []) {
    for (const cu of cuts || []) {
      const start = cu.at - cu.pre;
      const end = start + cu.dur;
      if (t >= start && t <= end) {
        return {...cu, p: clamp((t - start) / cu.dur, 0, 1)};
      }
    }
    return null;
  }

  function getTransitionTransform(t, cuts = [], W = W_DEFAULT) {
    const hit = activeCutAt(t, cuts);
    if (!hit) return {tx: 0, ty: 0, scaleX: 1, scaleY: 1, alpha: 1};
    if (hit.kind === 'scroll-overworld') {
      const half = hit.p < 0.5 ? hit.p * 2 : (1 - hit.p) * 2;
      const dir = hit.p < 0.5 ? -1 : 1;
      return {tx: Math.round(dir * inOutC(half) * W * 0.14), ty: 0, scaleX: 1, scaleY: 1, alpha: 1 - half * 0.25};
    }
    return {tx: 0, ty: 0, scaleX: 1, scaleY: 1, alpha: 1};
  }

  function renderTransitions(ctx, t, cuts = [], opts = {}) {
    const hit = activeCutAt(t, cuts);
    if (!hit) return false;
    const W = opts.width || (ctx.canvas && ctx.canvas.width) || W_DEFAULT;
    const H = opts.height || (ctx.canvas && ctx.canvas.height) || H_DEFAULT;
    const subTop = opts.subTop ?? H;
    const p = hit.p;
    const cover = p < 0.5 ? inOutC(p * 2) : inOutC((1 - p) * 2);

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (hit.kind === 'pixel-wipe') {
      const cell = 32;
      const cols = Math.ceil(W / cell);
      const rows = Math.ceil(subTop / cell);
      ctx.fillStyle = PALETTE.outline;
      for (let c = 0; c < cols; c++) {
        const colProg = clamp((cover * 1.45) - (c / cols) * 0.45, 0, 1);
        if (colProg <= 0.02) continue;
        const fillRows = Math.ceil(rows * colProg);
        ctx.fillRect(c * cell, 0, cell, fillRows * cell);
      }
    } else if (hit.kind === 'battle-iris') {
      const maxR = Math.hypot(W * 0.5, subTop * 0.5);
      const r = Math.max(0, maxR * (1 - cover));
      ctx.fillStyle = PALETTE.outline;
      const cell = 16;
      const cx = W * 0.5;
      const cy = subTop * 0.5;
      for (let y = 0; y < subTop; y += cell) {
        for (let x = 0; x < W; x += cell) {
          if (Math.hypot(x + cell * 0.5 - cx, y + cell * 0.5 - cy) >= r) {
            ctx.fillRect(x, y, cell, cell);
          }
        }
      }
    } else if (hit.kind === 'dither-dissolve') {
      const cell = 12;
      ctx.fillStyle = PALETTE.skyDeep;
      for (let y = 0; y < subTop; y += cell) {
        const br = BAYER_4X4[((y / cell) | 0) & 3];
        for (let x = 0; x < W; x += cell) {
          const threshold = (br[((x / cell) | 0) & 3] + 0.5) / 16;
          if (cover > threshold) {
            ctx.fillRect(x, y, cell, cell);
          }
        }
      }
    } else if (hit.kind === 'scroll-overworld') {
      // 金色像素扫描竖线
      const lx = Math.round(W * p);
      ctx.fillStyle = PALETTE.gold;
      ctx.fillRect(lx - 6, 0, 12, subTop);
      ctx.fillStyle = PALETTE.outline;
      ctx.fillRect(lx - 10, 0, 4, subTop);
      ctx.fillRect(lx + 6, 0, 4, subTop);
    }
    ctx.restore();
    return true;
  }

  /* ---------------- 11.5 Motion Core 2.0 确定性 16-bit 像素闯关原语 ---------------- */
  const _skyCache = new Map();

  function _getCachedBayerSky(w, h, themeKey, skyColors, cellSize) {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
      return null;
    }
    const key = `${w}x${h}:${themeKey}:${cellSize}:${Array.isArray(skyColors) ? skyColors.join(',') : ''}`;
    let cv = _skyCache.get(key);
    if (!cv) {
      cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      const cctx = cv.getContext('2d');
      cctx.imageSmoothingEnabled = false;
      drawBayerSky(cctx, 0, 0, w, h, skyColors, {cellSize});
      if (_skyCache.size > 16) _skyCache.clear();
      _skyCache.set(key, cv);
    }
    return cv;
  }

  function _mod(n, m) {
    return ((n % m) + m) % m;
  }

  /**
   * 像素块级描边文字辅助：用 8 向整像素 fillText 模拟 16-bit 硬边像素描边，严格禁用 ctx.strokeText()。
   */
  function _drawPixelOutlinedText(ctx, text, x, y, opts = {}) {
    const px = Math.round(x);
    const py = Math.round(y);
    const outlinePx = Math.max(0, Math.round(opts.outlinePx ?? 3));
    const shadowX = Math.round(opts.shadowX ?? outlinePx);
    const shadowY = Math.round(opts.shadowY ?? (outlinePx + 2));
    const outlineCol = opts.outlineColor || PALETTE.outline;
    const fillCol = opts.fillColor || PALETTE.cream;

    if (shadowX || shadowY) {
      ctx.fillStyle = opts.shadowColor || 'rgba(7, 12, 30, 0.78)';
      ctx.fillText(text, px + shadowX, py + shadowY);
    }
    if (outlinePx > 0) {
      ctx.fillStyle = outlineCol;
      ctx.fillText(text, px - outlinePx, py);
      ctx.fillText(text, px + outlinePx, py);
      ctx.fillText(text, px, py - outlinePx);
      ctx.fillText(text, px, py + outlinePx);
      const diag = Math.max(1, Math.round(outlinePx * 0.75));
      ctx.fillText(text, px - diag, py - diag);
      ctx.fillText(text, px + diag, py - diag);
      ctx.fillText(text, px - diag, py + diag);
      ctx.fillText(text, px + diag, py + diag);
    }
    ctx.fillStyle = fillCol;
    ctx.fillText(text, px, py);
  }

  /**
   * Motion Core 2.0 原语 1：3 层视差横版卷轴像素世界（100% 一镜到底横版奔跑闯关）
   * - 远景星空 / 像素云山 / 城堡剪影：0.25x 视差
   * - 中景像素遗迹拱门 / 石柱 / 火把灯笼 / 机械齿轮墙：0.60x 视差
   * - 前景像素草砖跑道（支持按世界 X 区间自动切换草砖 / 地牢石板 / 金色桥面 / 机械灰砖）：1.0x 视差
   * 全部坐标整像素对齐，零 Math.random()，跨序 seek(t) 逐像素一致。
   */
  function drawPixelParallaxWorld(ctx, w, h, camX = 0, t = 0, opts = {}) {
    const W = Math.max(64, Math.round(Number(w) || (ctx.canvas && ctx.canvas.width) || W_DEFAULT));
    const H = Math.max(64, Math.round(Number(h) || (ctx.canvas && ctx.canvas.height) || H_DEFAULT));
    const preset = detectPresetBySize(W, H) || getFormatPreset(opts.ratio || 'h');
    const subTop = Math.round(opts.subTop ?? preset.subTop);
    const groundH = Math.round(opts.groundH ?? 76);
    const groundY = Math.max(0, subTop - groundH);
    const u = Math.max(2, Math.round(opts.pixelUnit || 4));
    const themeKey = resolveSceneTheme(opts.sceneTheme || opts.theme);
    const spec = THEME_BANDS[themeKey];
    const qt = stepTime(t, opts.stepFps ?? 8);
    const cx = Number(camX) || 0;

    const farFactor = Number(opts.farFactor ?? 0.25);
    const midFactor = Number(opts.midFactor ?? 0.60);
    const fgFactor = Number(opts.fgFactor ?? 1.0);
    const farX = snapPx(cx * farFactor, u);
    const midX = snapPx(cx * midFactor, u);
    const fgX = snapPx(cx * fgFactor, u);

    ctx.save();
    ctx.imageSmoothingEnabled = false;

    // 0) 4×4 Bayer 有序抖动天空（零平滑渐变）
    const skyColors = Array.isArray(opts.skyColors) && opts.skyColors.length >= 2 ? opts.skyColors : spec.sky;
    const bayerCell = Math.max(4, Math.round(opts.bayerCellSize || 6));
    const cachedSky = _getCachedBayerSky(W, subTop, themeKey, skyColors, bayerCell);
    if (cachedSky) {
      ctx.drawImage(cachedSky, 0, 0);
    } else {
      drawBayerSky(ctx, 0, 0, W, subTop, skyColors, {cellSize: bayerCell});
    }
    // 字幕区底板
    ctx.fillStyle = PALETTE.panelBgDark;
    ctx.fillRect(0, subTop, W, Math.max(0, H - subTop));

    // 1) 远景层（0.25x）：闪烁像素星空 + 满月 + 步进像素云 + 远山与城堡剪影
    const starSpan = W + 256;
    const starCount = opts.starCount ?? 36;
    const skyH = Math.max(180, groundY - 220);
    for (let i = 0; i < starCount; i++) {
      const baseX = hsh(i * 19 + 7) * starSpan;
      const sx = snapPx(_mod(baseX - farX * 0.45, starSpan) - 128, u);
      if (sx < -16 || sx > W + 16) continue;
      const sy = snapPx(hsh(i * 31 + 13) * skyH + 74, u);
      const phase = Math.floor(qt * 2.5 + hsh(i * 47) * 6) % 4;
      const isCross = i % 5 === 0 && phase === 0;
      ctx.fillStyle = i % 4 === 0 ? spec.starAccent : spec.starColor;
      ctx.globalAlpha = phase === 0 ? 0.9 : (phase === 2 ? 0.3 : 0.6);
      if (isCross) {
        ctx.fillRect(sx - u, sy, u * 3, u);
        ctx.fillRect(sx, sy - u, u, u * 3);
      } else {
        ctx.fillRect(sx, sy, u, u);
      }
    }
    ctx.globalAlpha = 1;

    // 像素满月（0.15x 极远视差，避开主前景建筑角位）
    const moonPeriod = 2800;
    const moonX = snapPx(_mod(340 - cx * 0.14, moonPeriod) - 180, u);
    const moonY = snapPx(196, u);
    if (moonX > -80 && moonX < W + 80) {
      const mr = u * 9;
      for (let dy = -mr; dy <= mr; dy += u) {
        for (let dx = -mr; dx <= mr; dx += u) {
          if (dx * dx + dy * dy <= mr * mr) {
            ctx.fillStyle = (dx + dy < -u * 2) ? '#FFF7D6' : '#E7D18F';
            ctx.fillRect(moonX + dx, moonY + dy, u, u);
          }
        }
      }
    }

    // 像素云（0.25x 视差 + 确定性慢漂）
    const cloudSpan = W + 480;
    const cloudDefs = [
      {bx: 180, y: 142, s: 1.15, spd: 8},
      {bx: 760, y: 188, s: 0.95, spd: 5.5},
      {bx: 1380, y: 126, s: 1.05, spd: 6.5},
      {bx: 1940, y: 168, s: 0.90, spd: 7.0},
    ];
    ctx.globalAlpha = 0.34;
    for (const cd of cloudDefs) {
      const rx = _mod(cd.bx - farX + qt * cd.spd, cloudSpan) - 240;
      drawPixelCloud(ctx, snapPx(rx, u), snapPx(cd.y, u), cd.s, '#3A5BA3', '#233B73');
    }
    ctx.globalAlpha = 1;

    // 远景阶梯像素山脉（0.25x）
    const colW = u * 5;
    const firstFarCol = Math.floor(farX / colW) - 1;
    const farCols = Math.ceil(W / colW) + 3;
    ctx.fillStyle = spec.mountainFar;
    for (let i = 0; i < farCols; i++) {
      const wi = firstFarCol + i;
      const sx = wi * colW - farX;
      const wx = wi * colW;
      const mh = snapPx(156 + Math.sin(wx * 0.0026 + 0.4) * 58 + Math.cos(wx * 0.0061 + 1.1) * 32, u);
      ctx.fillRect(sx, groundY - mh, colW, mh);
    }

    // 远景像素城堡地标（按 1440px 周期重复）
    const castlePeriod = 1440;
    const firstCastle = Math.floor((farX - 240) / castlePeriod);
    const lastCastle = Math.ceil((farX + W + 240) / castlePeriod);
    for (let ci = firstCastle; ci <= lastCastle; ci++) {
      const csx = snapPx(ci * castlePeriod + 680 - farX, u);
      drawPixelCastleSilhouette(ctx, csx, groundY - u * 10, u, spec.castle, spec.castleGlow);
    }

    // 远景近山脉（0.35x）
    const nearMtnX = snapPx(cx * 0.35, u);
    const firstNearCol = Math.floor(nearMtnX / colW) - 1;
    ctx.fillStyle = spec.mountainNear;
    for (let i = 0; i < farCols; i++) {
      const wi = firstNearCol + i;
      const sx = wi * colW - nearMtnX;
      const wx = wi * colW;
      const mh = snapPx(84 + Math.cos(wx * 0.0044 - 0.7) * 34 + Math.sin(wx * 0.0108) * 18, u);
      ctx.fillRect(sx, groundY - mh, colW, mh);
    }

    // 2) 中景层（0.60x）：像素遗迹石拱门 + 古石柱 + 8fps 闪烁火把灯笼 + 像素树/废墟城垛
    const midTileW = 360;
    const firstMid = Math.floor((midX - midTileW) / midTileW);
    const lastMid = Math.ceil((midX + W + midTileW) / midTileW);
    for (let mi = firstMid; mi <= lastMid; mi++) {
      const mx = snapPx(mi * midTileW - midX, u);
      const kind = _mod(mi, 4);

      if (kind === 0 || kind === 2) {
        // 像素遗迹石拱门
        const archW = u * 34;
        const archH = u * 38;
        const ax = mx + u * 16;
        const ay = groundY - archH;
        ctx.fillStyle = '#182A58';
        ctx.fillRect(ax, ay + u * 6, u * 7, archH - u * 6);
        ctx.fillRect(ax + archW - u * 7, ay + u * 6, u * 7, archH - u * 6);
        ctx.fillRect(ax + u * 2, ay, archW - u * 4, u * 8);
        ctx.fillStyle = '#253D78';
        ctx.fillRect(ax + u, ay + u, archW - u * 2, u * 3);
        ctx.fillRect(ax + u, ay + u * 6, u * 2, archH - u * 6);
        ctx.fillRect(ax + archW - u * 6, ay + u * 6, u * 2, archH - u * 6);
        // 顶部城垛齿
        for (let b = 0; b < archW; b += u * 6) {
          ctx.fillStyle = '#182A58';
          ctx.fillRect(ax + b, ay - u * 3, u * 4, u * 3);
        }
        // 中央悬挂像素暖灯笼（8fps 微闪）
        const lx = ax + Math.round(archW * 0.5);
        const ly = ay + u * 12;
        const flicker = Math.floor(qt * 8 + mi) % 2 === 0;
        ctx.fillStyle = '#141B30';
        ctx.fillRect(lx - Math.round(u * 0.5), ay + u * 8, u, u * 4);
        ctx.fillStyle = flicker ? 'rgba(255, 209, 92, 0.22)' : 'rgba(255, 168, 76, 0.14)';
        ctx.fillRect(lx - u * 4, ly - u * 2, u * 8, u * 8);
        ctx.fillStyle = PALETTE.goldDark;
        ctx.fillRect(lx - u * 2, ly, u * 4, u * 4);
        ctx.fillStyle = flicker ? PALETTE.goldLight : PALETTE.gold;
        ctx.fillRect(lx - u, ly + u, u * 2, u * 2);
      } else if (kind === 1) {
        // 像素古松树与断垣石柱
        const tx = mx + u * 20;
        ctx.fillStyle = '#162C52';
        ctx.fillRect(tx, groundY - u * 22, u * 4, u * 22);
        ctx.fillStyle = '#1C4B4C';
        ctx.fillRect(tx - u * 8, groundY - u * 26, u * 20, u * 6);
        ctx.fillRect(tx - u * 6, groundY - u * 32, u * 16, u * 6);
        ctx.fillRect(tx - u * 3, groundY - u * 37, u * 10, u * 5);
        ctx.fillStyle = '#26685C';
        ctx.fillRect(tx - u * 6, groundY - u * 26, u * 8, u * 2);
        ctx.fillRect(tx - u * 4, groundY - u * 32, u * 6, u * 2);

        // 旁侧矮石碑
        const px = mx + u * 56;
        ctx.fillStyle = '#1C3163';
        ctx.fillRect(px, groundY - u * 18, u * 10, u * 18);
        ctx.fillStyle = '#2B488A';
        ctx.fillRect(px + u, groundY - u * 17, u * 3, u * 16);
        ctx.fillStyle = 'rgba(92, 230, 255, 0.45)';
        ctx.fillRect(px + u * 4, groundY - u * 13, u * 2, u * 6);
      } else {
        // 像素城墙火把柱
        const px = mx + u * 26;
        ctx.fillStyle = '#1B2D5C';
        ctx.fillRect(px, groundY - u * 28, u * 8, u * 28);
        ctx.fillStyle = '#2C4685';
        ctx.fillRect(px - u * 2, groundY - u * 30, u * 12, u * 4);
        const flicker = Math.floor(qt * 8 + mi * 3) % 2 === 0;
        ctx.fillStyle = flicker ? 'rgba(255, 138, 61, 0.22)' : 'rgba(255, 209, 92, 0.16)';
        ctx.fillRect(px - u * 4, groundY - u * 42, u * 16, u * 12);
        ctx.fillStyle = PALETTE.orange;
        ctx.fillRect(px + u, groundY - u * 36, u * 6, u * 6);
        ctx.fillStyle = flicker ? PALETTE.goldLight : PALETTE.gold;
        ctx.fillRect(px + u * 2, groundY - u * 38, u * 4, u * 5);
      }
    }

    // 3) 前景层（1.0x）：无缝卷轴像素草砖 / 地牢石砖 / 宝箱金桥 / 机械铁砖跑道
    const tileW = u * 12; // 48px 一块砖
    const firstTile = Math.floor(fgX / tileW) - 1;
    const tileCount = Math.ceil(W / tileW) + 3;
    const segments = Array.isArray(opts.groundSegments) ? opts.groundSegments : null;

    function resolveGroundBiome(worldX) {
      if (segments && segments.length) {
        for (const seg of segments) {
          if (worldX >= seg.from && worldX < seg.to) return seg.biome || 'grass';
        }
      }
      return opts.groundBiome || (themeKey === 'twilight-overworld' ? 'grass' : 'stone');
    }

    // 地面顶沿暗描边线
    ctx.fillStyle = PALETTE.outline;
    ctx.fillRect(0, groundY - u, W, u);

    for (let i = 0; i < tileCount; i++) {
      const ti = firstTile + i;
      const worldX = ti * tileW;
      const sx = snapPx(worldX - fgX, u);
      const biome = resolveGroundBiome(worldX);

      if (biome === 'grass') {
        // 经典 16-bit 绿草顶 + 垂草齿 + 紫灰砖墙底座
        ctx.fillStyle = PALETTE.grassTop;
        ctx.fillRect(sx, groundY, tileW, u * 2);
        ctx.fillStyle = '#55C26E';
        ctx.fillRect(sx, groundY, tileW, u);
        ctx.fillStyle = PALETTE.grassMid;
        ctx.fillRect(sx, groundY + u * 2, tileW, u * 2);
        // 像素草垂齿
        const drop = _mod(ti, 3) === 0 ? u * 2 : u;
        ctx.fillRect(sx + u * 2, groundY + u * 4, u * 3, drop);
        ctx.fillRect(sx + u * 8, groundY + u * 4, u * 2, u);

        // 下方砖石底座
        const brickY = groundY + u * 4;
        const brickH = Math.max(0, subTop - brickY);
        ctx.fillStyle = spec.groundBrickDark;
        ctx.fillRect(sx, brickY, tileW, brickH);
        const bh = u * 5;
        for (let r = 0; r * bh < brickH; r++) {
          const ry = brickY + r * bh;
          const off = (r % 2) * Math.round(tileW * 0.5);
          ctx.fillStyle = spec.groundBrick;
          ctx.fillRect(sx + off + u * 0.5, ry + u * 0.5, tileW - u, Math.min(bh - u, subTop - ry));
          ctx.fillStyle = 'rgba(246, 242, 228, 0.12)';
          ctx.fillRect(sx + off + u * 0.5, ry + u * 0.5, tileW - u, u * 0.5);
        }
        // 偶发小像素花朵 / 小草点缀
        if (_mod(ti, 5) === 2) {
          ctx.fillStyle = PALETTE.gold;
          ctx.fillRect(sx + u * 5, groundY - u * 2, u, u);
          ctx.fillStyle = PALETTE.sprout;
          ctx.fillRect(sx + u * 5, groundY - u, u, u);
        }
      } else if (biome === 'bridge') {
        // 关卡 3 宝箱金石桥面（暖木+金铆钉+桥墩拱洞）
        ctx.fillStyle = '#A8612C';
        ctx.fillRect(sx, groundY, tileW, u * 3);
        ctx.fillStyle = '#D48A45';
        ctx.fillRect(sx + u, groundY, tileW - u * 2, u);
        ctx.fillStyle = PALETTE.gold;
        ctx.fillRect(sx + u * 2, groundY + u * 2, u, u);
        ctx.fillRect(sx + tileW - u * 3, groundY + u * 2, u, u);
        ctx.fillStyle = '#3B2335';
        ctx.fillRect(sx, groundY + u * 3, tileW, subTop - (groundY + u * 3));
        ctx.fillStyle = '#59374C';
        ctx.fillRect(sx + u, groundY + u * 4, tileW - u * 2, u * 3);
        ctx.fillStyle = '#25172B';
        ctx.fillRect(sx + u * 3, groundY + u * 8, tileW - u * 6, Math.max(0, subTop - (groundY + u * 8)));
      } else if (biome === 'factory') {
        // 关卡 4 机械传送带灰铁地板（红黄警示条纹 + 钢铆钉）
        ctx.fillStyle = '#5F667E';
        ctx.fillRect(sx, groundY, tileW, u * 2);
        ctx.fillStyle = (_mod(ti, 2) === 0) ? '#E0B44A' : '#353A4C';
        ctx.fillRect(sx, groundY + u * 2, tileW, u * 2);
        ctx.fillStyle = '#2B3042';
        ctx.fillRect(sx, groundY + u * 4, tileW, subTop - (groundY + u * 4));
        ctx.fillStyle = '#3E455C';
        ctx.fillRect(sx + u, groundY + u * 5, tileW - u * 2, Math.max(u, subTop - (groundY + u * 6)));
        ctx.fillStyle = '#7E87A3';
        ctx.fillRect(sx + u * 2, groundY + u * 6, u, u);
        ctx.fillRect(sx + tileW - u * 3, groundY + u * 6, u, u);
      } else {
        // 关卡 2 齿轮机关室暗蓝石砖地（带青色电路纹路）
        ctx.fillStyle = '#4A5C8A';
        ctx.fillRect(sx, groundY, tileW, u * 2);
        ctx.fillStyle = '#6C84BF';
        ctx.fillRect(sx + u, groundY, tileW - u * 2, u);
        ctx.fillStyle = '#253154';
        ctx.fillRect(sx, groundY + u * 2, tileW, subTop - (groundY + u * 2));
        ctx.fillStyle = '#33426E';
        ctx.fillRect(sx + u, groundY + u * 3, tileW - u * 2, Math.max(u, subTop - (groundY + u * 5)));
        if (_mod(ti, 2) === 0) {
          ctx.fillStyle = 'rgba(92, 230, 255, 0.35)';
          ctx.fillRect(sx + u * 3, groundY + u * 6, u * 6, u);
        }
      }
    }

    // 可选整体暗化（如「厌倦」氛围转冷灰，严格保可读性）
    const dimAmount = clamp(Number(opts.dimAmount || 0), 0, 0.65);
    if (dimAmount > 0.005) {
      ctx.fillStyle = `rgba(12, 16, 30, ${dimAmount.toFixed(3)})`;
      ctx.fillRect(0, 0, W, subTop);
    }

    // 可选命中闪白 / 反色光幕
    const flashAlpha = clamp(Number(opts.flashAlpha || 0), 0, 0.9);
    if (flashAlpha > 0.005) {
      ctx.fillStyle = opts.flashColor || '#FFFFFF';
      ctx.globalAlpha = flashAlpha;
      ctx.fillRect(0, 0, W, subTop);
      ctx.globalAlpha = 1;
    }

    ctx.restore();
    return {
      theme: themeKey,
      groundY,
      camX: cx,
      layers: {farX, midX, fgX},
    };
  }

  /**
   * Motion Core 2.0 原语 2：经典 RPG 命中顿帧 + 像素抛物线飘字 + 像素星星爆裂粒子
   * 零 Math.random()，零 ctx.strokeText()，严格整像素对齐。
   */
  function drawPixelHitPop(ctx, text, x, y, progress = 0.5, opts = {}) {
    const p = clamp(Number(progress), 0, 1);
    const persist = Boolean(opts.persist);
    if (p <= 0.001 || (!persist && p >= 0.999)) return null;

    const u = Math.max(2, Math.round(opts.pixelUnit || PIXEL_UNIT));
    const hitStopFrac = clamp(Number(opts.hitStopFrac ?? 0.16), 0.05, 0.35);
    const inHitStop = p < hitStopFrac;
    const arcH = Number(opts.arcHeight ?? 72);
    const driftX = Number(opts.driftX ?? 0);
    const seed = Number(opts.seed ?? 37);
    const particleCount = Math.max(0, Math.min(24, Math.round(opts.particleCount ?? 8)));
    const baseColor = opts.color || PALETTE.gold;
    const outlineColor = opts.outlineColor || PALETTE.outline;
    const fontSize = Math.round(opts.fontSize || 46);
    const fontFamily = opts.fontFamily || FONTS.display;
    const font = `900 ${fontSize}px ${fontFamily}`;

    let px = Math.round(x);
    let py = Math.round(y);
    let scale = 1;
    let alpha = 1;

    if (inHitStop) {
      // 经典 RPG 命中顿帧：锁定在峰值放大并轻微像素震抖
      const hsP = p / hitStopFrac;
      scale = 1.28 - 0.08 * hsP;
      const jitter = (Math.floor(hsP * 4) % 2 === 0 ? 1 : -1) * u;
      px = Math.round(x + jitter);
      py = Math.round(y - u * 2);
      alpha = 1;
    } else {
      // 顿帧释放后走闭式抛物线：急速弹出 → 顶点停顿 → 轻落淡出
      const k = (p - hitStopFrac) / Math.max(1e-4, 1 - hitStopFrac);
      const rise = 4 * k * (1 - k * 0.68); // 峰值约 1.15，尾部优雅回落
      px = Math.round(x + driftX * outC(k));
      py = Math.round(y - arcH * Math.max(0, rise));
      scale = k < 0.22 ? lerp(1.20, 1.0, outC(k / 0.22)) : 1.0;
      alpha = persist ? 1 : (k > 0.72 ? clamp(1 - (k - 0.72) / 0.28, 0, 1) : 1);
    }

    ctx.save();
    ctx.imageSmoothingEnabled = false;

    // 1) 命中瞬间像素十字闪光环（顿帧期最亮）
    if (opts.flashRing !== false && p < 0.45) {
      const rp = p / 0.45;
      const ringR = snapPx(18 + outC(rp) * 58, u);
      ctx.globalAlpha = clamp((1 - rp) * 0.9, 0, 1);
      ctx.fillStyle = inHitStop ? '#FFFFFF' : PALETTE.goldLight;
      ctx.fillRect(Math.round(x - ringR), Math.round(y - u), ringR * 2, u * 2);
      ctx.fillRect(Math.round(x - u), Math.round(y - ringR), u * 2, ringR * 2);
      // 四角斜向像素星芒
      const diag = snapPx(ringR * 0.62, u);
      ctx.fillStyle = baseColor;
      ctx.fillRect(Math.round(x - diag - u), Math.round(y - diag - u), u * 2, u * 2);
      ctx.fillRect(Math.round(x + diag - u), Math.round(y - diag - u), u * 2, u * 2);
      ctx.fillRect(Math.round(x - diag - u), Math.round(y + diag - u), u * 2, u * 2);
      ctx.fillRect(Math.round(x + diag - u), Math.round(y + diag - u), u * 2, u * 2);
    }

    // 2) 像素星星爆裂粒子（确定性初速 + 闭式重力）
    const particles = [];
    const burstColors = Array.isArray(opts.particleColors) && opts.particleColors.length
      ? opts.particleColors
      : [PALETTE.gold, PALETTE.goldLight, PALETTE.cyan, '#FF5964'];
    const pk = inHitStop ? (p / hitStopFrac) * 0.12 : clamp((p - hitStopFrac * 0.6) / (1 - hitStopFrac * 0.6), 0, 1);
    for (let i = 0; i < particleCount; i++) {
      const ang = (i / Math.max(1, particleCount)) * TAU + (hsh(seed + i * 17) - 0.5) * 0.45;
      const spd = 72 + hsh(seed + i * 31 + 5) * 96;
      const gx = x + Math.cos(ang) * spd * pk;
      const gy = y + Math.sin(ang) * spd * pk + 95 * pk * pk;
      const pAlpha = clamp(1 - pk * 1.15, 0, 1);
      if (pAlpha <= 0.04) continue;
      const sx = snapPx(gx, u);
      const sy = snapPx(gy, u);
      const col = burstColors[i % burstColors.length];
      ctx.globalAlpha = pAlpha;
      if (i % 2 === 0) {
        ctx.fillStyle = col;
        ctx.fillRect(sx - u, sy, u * 3, u);
        ctx.fillRect(sx, sy - u, u, u * 3);
      } else {
        ctx.fillStyle = outlineColor;
        ctx.fillRect(sx - 2, sy - 2, u * 2 + 4, u * 2 + 4);
        ctx.fillStyle = col;
        ctx.fillRect(sx, sy, u * 2, u * 2);
      }
      particles.push({x: sx, y: sy, alpha: pAlpha});
    }

    // 3) 像素飘字主体（可选像素底板 + 8向硬边像素描边，零 strokeText）
    ctx.globalAlpha = alpha;
    ctx.translate(px, py);
    ctx.scale(scale, scale);

    const str = String(text || '');
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (opts.badge) {
      const twPx = tw(ctx, str, font);
      const bw = snapPx(twPx + 32, u);
      const bh = snapPx(fontSize + 20, u);
      const bx = -Math.round(bw * 0.5);
      const by = -Math.round(bh * 0.5);
      ctx.fillStyle = outlineColor;
      ctx.fillRect(bx - u, by, bw + u * 2, bh);
      ctx.fillRect(bx, by - u, bw, bh + u * 2);
      ctx.fillStyle = opts.badgeBg || PALETTE.panelBgDark;
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = baseColor;
      ctx.fillRect(bx, by, bw, u);
    }

    _drawPixelOutlinedText(ctx, str, 0, 0, {
      outlinePx: Math.max(2, Math.round(opts.outlinePx ?? 3)),
      shadowX: 4,
      shadowY: 5,
      outlineColor,
      fillColor: inHitStop ? '#FFFFFF' : baseColor,
    });

    ctx.restore();
    return {x: px, y: py, scale, alpha, inHitStop, particles};
  }

  /**
   * Motion Core 2.0 原语 3：像素级多巴胺能量条 / Boss 血条
   * 支持：
   * - 实时掉血残影白条（trailValue > value）
   * - 过载闪烁破框（value > 1.0，如 1.08 = 108%，右侧破框喷出像素电弧与高频闪烁）
   * - 零现代圆角卡片，严格 16-bit 双线直角像素框架 + 分段块状高光。
   */
  function drawPixelEnergyBar(ctx, x, y, w, h, value = 0.5, opts = {}) {
    const bx = Math.round(x);
    const by = Math.round(y);
    const bw = Math.max(80, Math.round(w));
    const bh = Math.max(20, Math.round(h));
    const u = Math.max(2, Math.round(opts.unit || 3));
    const t = Number(opts.t) || 0;
    const qt = stepTime(t, 12);
    const rawVal = Math.max(0, Number(value) || 0);
    const clampedRatio = clamp(rawVal, 0, 1);
    const overloaded = Boolean(opts.overload) || rawVal > 1.001;
    const trailValue = clamp(Math.max(clampedRatio, Number(opts.trailValue ?? clampedRatio)), 0, 1);
    const segments = Math.max(4, Math.round(opts.segments || 12));
    const flashStep = Math.floor(qt * 12) % 3;

    // 根据能量区间自动配 16-bit 语义色（可被 opts 覆写）
    let fillCol = opts.fillColor;
    let fillDark = opts.fillDark;
    if (!fillCol) {
      if (overloaded) {
        fillCol = flashStep === 0 ? '#FFD15C' : (flashStep === 1 ? '#FF5964' : '#5CE6FF');
        fillDark = flashStep === 0 ? '#C48A18' : (flashStep === 1 ? '#A62332' : '#178DA8');
      } else if (clampedRatio <= 0.35) {
        fillCol = PALETTE.alertRed;
        fillDark = PALETTE.alertRedDark;
      } else if (clampedRatio <= 0.65) {
        fillCol = PALETTE.gold;
        fillDark = PALETTE.goldDark;
      } else {
        fillCol = PALETTE.hpGreen;
        fillDark = PALETTE.hpGreenDark;
      }
    }
    fillDark = fillDark || PALETTE.panelBgDark;

    ctx.save();
    ctx.imageSmoothingEnabled = false;

    // 过载微微像素抖动
    const shakeX = overloaded ? ((Math.floor(qt * 24) % 2 === 0 ? 1 : -1) * u) : 0;
    const shakeY = overloaded ? ((Math.floor(qt * 24) % 3 === 0 ? -1 : 0) * u) : 0;
    const rx = bx + shakeX;
    const ry = by + shakeY;

    // 可选标签行（上方 crisp 阿里普惠体 + 百分比）
    if (opts.label || opts.valueText) {
      const lblY = ry - 8;
      const lblFont = `800 ${opts.labelSize || 24}px ${opts.fontFamily || FONTS.display}`;
      ctx.font = lblFont;
      ctx.textBaseline = 'bottom';
      if (opts.label) {
        ctx.textAlign = 'left';
        _drawPixelOutlinedText(ctx, String(opts.label), rx + (opts.icon ? 30 : 2), lblY, {
          outlinePx: 2,
          shadowX: 2,
          shadowY: 3,
          fillColor: overloaded ? PALETTE.goldLight : PALETTE.cream,
        });
      }
      if (opts.icon) {
        const iconKind = opts.icon === 'bolt' ? 'star' : opts.icon;
        drawPixelIcon(ctx, iconKind, rx + 12, lblY - 12, 2);
      }
      if (opts.valueText !== false) {
        const vStr = opts.valueText !== undefined ? String(opts.valueText) : `${Math.round(rawVal * 100)}%`;
        ctx.font = `900 ${opts.valueSize || 24}px ${FONTS.pixel}`;
        ctx.textAlign = 'right';
        _drawPixelOutlinedText(ctx, vStr, rx + bw, lblY, {
          outlinePx: 2,
          shadowX: 2,
          shadowY: 3,
          fillColor: overloaded ? (flashStep === 0 ? '#FFFFFF' : PALETTE.gold) : fillCol,
        });
      }
    }

    // 1) 硬边像素投影
    ctx.fillStyle = PALETTE.shadow;
    ctx.fillRect(rx + u * 2, ry + u * 2, bw, bh);

    // 2) 外深墨蓝描边 + 奶油白像素框（过载时金白频闪）
    ctx.fillStyle = PALETTE.outline;
    ctx.fillRect(rx, ry, bw, bh);
    ctx.fillStyle = overloaded
      ? (flashStep === 0 ? '#FFFFFF' : (flashStep === 1 ? PALETTE.gold : PALETTE.alertRed))
      : (opts.borderColor || PALETTE.cream);
    ctx.fillRect(rx + u, ry + u, bw - u * 2, bh - u * 2);
    ctx.fillStyle = '#09122B';
    ctx.fillRect(rx + u * 2, ry + u * 2, bw - u * 4, bh - u * 4);

    // 3) 内部分段能量格 + 实时掉血残影白条
    const ix = rx + u * 3;
    const iy = ry + u * 3;
    const iw = Math.max(8, bw - u * 6);
    const ih = Math.max(6, bh - u * 6);
    const gap = Math.max(2, u);
    const segW = (iw - gap * (segments - 1)) / segments;
    const filledSegs = clampedRatio * segments;
    const trailSegs = trailValue * segments;

    for (let i = 0; i < segments; i++) {
      const sx = Math.round(ix + i * (segW + gap));
      const sw = Math.max(2, Math.round(segW));
      if (i + 1 <= filledSegs + 0.02) {
        ctx.fillStyle = fillDark;
        ctx.fillRect(sx, iy, sw, ih);
        ctx.fillStyle = fillCol;
        ctx.fillRect(sx, iy, sw, Math.max(2, Math.round(ih * 0.72)));
        ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
        ctx.fillRect(sx, iy, sw, Math.max(2, Math.round(ih * 0.24)));
      } else if (i < filledSegs) {
        const partW = Math.max(2, Math.round(sw * (filledSegs - i)));
        ctx.fillStyle = fillCol;
        ctx.fillRect(sx, iy, partW, ih);
        if (i < trailSegs) {
          ctx.fillStyle = '#FFF7DE';
          ctx.fillRect(sx + partW, iy, Math.max(1, sw - partW), ih);
        }
      } else if (i < trailSegs) {
        // 经典 RPG 掉血白色残影条
        const trailPart = Math.min(1, trailSegs - i);
        ctx.fillStyle = '#FFF5D6';
        ctx.fillRect(sx, iy, Math.max(2, Math.round(sw * trailPart)), ih);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(sx, iy, Math.max(2, Math.round(sw * trailPart)), Math.max(2, Math.round(ih * 0.35)));
      } else {
        ctx.fillStyle = '#182A54';
        ctx.fillRect(sx, iy, sw, ih);
      }
    }

    // 4) 过载破框特效（value > 1.0：能量溢穿右框 + 像素闪电火花）
    if (overloaded) {
      const overFrac = clamp(rawVal - 1.0, 0.04, 0.35);
      const breakW = snapPx(Math.max(u * 6, bw * overFrac * 1.4), u);
      const breakX = rx + bw - u * 2;
      // 破框锯齿溢出块
      ctx.fillStyle = PALETTE.outline;
      ctx.fillRect(breakX, ry - u, breakW + u * 2, bh + u * 2);
      ctx.fillStyle = flashStep === 1 ? '#FF5964' : PALETTE.gold;
      ctx.fillRect(breakX, ry + u, breakW, bh - u * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(breakX, ry + u * 2, Math.max(u * 2, breakW - u * 2), Math.max(u, Math.round((bh - u * 4) * 0.4)));
      // 右端爆裂像素火花
      for (let s = 0; s < 5; s++) {
        const phase = Math.floor(qt * 12 + s * 3) % 4;
        const dx = breakX + breakW + u * (1 + phase * 2);
        const dy = ry + Math.round(bh * 0.5) + (s - 2) * (u * 3);
        ctx.fillStyle = s % 2 === 0 ? '#FFFFFF' : PALETTE.gold;
        ctx.fillRect(dx, dy, u * 2, u * 2);
      }
    }

    ctx.restore();
    return {
      x: rx,
      y: ry,
      w: bw,
      h: bh,
      value: rawVal,
      clampedRatio,
      overloaded,
      trailValue,
    };
  }

  /**
   * Motion Core 2.0 原语 4：经典 16-bit 像素双框底部对话字幕条
   * - 直角 16-bit 阶梯像素拐角（绝不使用现代圆角卡片）
   * - 纯白清晰阿里普惠体主字（零 strokeText，硬像素投影）
   * - 单关键词像素金 / 朱红高亮
   * - 严格时间钳位（同一时刻至多显示 1 条字幕，绝不双行重叠）
   */
  function drawPixelQuestDialogueBox(ctx, text = '', opts = {}) {
    if (opts.nosub) return null;
    const W = Math.round(opts.width || (ctx.canvas && ctx.canvas.width) || W_DEFAULT);
    const H = Math.round(opts.height || (ctx.canvas && ctx.canvas.height) || H_DEFAULT);
    const preset = detectPresetBySize(W, H) || getFormatPreset(opts.ratio || 'h');
    const subTop = Math.round(opts.subTop ?? preset.subTop);
    const subH = H - subTop;
    const t = Number(opts.t) || 0;
    const brandH = opts.brandBar === false ? 0 : BRAND_BAR_HEIGHT;

    // 严格时间钳位：若传入 captions 数组，则按 t 严格挑选唯一有效字幕（最新开始优先，绝不双句叠加）
    let activeText = String(text || '');
    let activeCue = null;
    if (Array.isArray(opts.captions) && opts.captions.length > 0) {
      let picked = null;
      for (const cue of opts.captions) {
        if (!cue) continue;
        const s = Number(cue.start ?? cue.show ?? 0);
        const e = Number(cue.end ?? cue.hide ?? 0);
        if (t >= s && t < e) {
          if (!picked || s >= Number(picked.start ?? picked.show ?? 0)) {
            picked = cue;
          }
        }
      }
      activeCue = picked;
      activeText = picked ? String(picked.text || '') : '';
    }

    const padX = opts.padX ?? (preset.id === 'v34' ? 24 : 40);
    const padY = opts.padY ?? 12;
    const boxRect = {
      x: Math.round(opts.x ?? padX),
      y: Math.round(opts.y ?? (subTop + padY)),
      w: Math.round(opts.w ?? (W - padX * 2)),
      h: Math.round(opts.h ?? (subH - padY * 2 - brandH)),
    };

    ctx.save();
    ctx.imageSmoothingEnabled = false;

    // 1) 直角 16-bit 像素双线蓝框 + 四角金铆钉
    const win = drawPixelWindow(ctx, boxRect, {
      unit: 4,
      bg: opts.bg || PALETTE.panelBg,
      borderColor: opts.borderColor || PALETTE.panelBorder,
      rivets: true,
      shadow: false,
    });
    const inner = win.innerRect;

    // 2) 可选左侧像素芽仔头像框
    let textLeft = inner.x + 24;
    if (opts.showPortrait !== false && (opts.portraitImg || opts.showPortrait === true)) {
      const pSize = Math.min(inner.h - 4, 112);
      const px = inner.x + 8;
      const py = Math.round(inner.y + (inner.h - pSize) * 0.5);
      ctx.fillStyle = PALETTE.outline;
      ctx.fillRect(px - 4, py - 4, pSize + 8, pSize + 8);
      ctx.fillStyle = PALETTE.gold;
      ctx.fillRect(px, py, pSize, pSize);
      ctx.fillStyle = '#0A1533';
      ctx.fillRect(px + 4, py + 4, pSize - 8, pSize - 8);
      drawYazaiSprite(ctx, opts.portraitImg || null, opts.portraitCfg || null, px + pSize * 0.5, py + pSize * 0.5, {
        mode: 'portrait-box',
        size: pSize - 10,
        face: opts.portraitFace || 'happy',
        t,
        facePalette: opts.facePalette,
      });
      textLeft = px + pSize + 26;
    }

    // 3) 纯白阿里普惠体主字 + 单关键词像素金/朱红高亮（严格单行自适应，永不双行互压）
    const rightLimit = inner.x + inner.w - 48;
    const availW = Math.max(220, rightLimit - textLeft);
    const highlightWord = String(
      opts.highlightWord
      ?? (activeCue && activeCue.highlight)
      ?? (opts.highlightMap && activeText ? opts.highlightMap[activeText] : '')
      ?? '',
    ).trim();
    const highlightColor = opts.highlightColor || PALETTE.gold;
    const highlightPlate = Boolean(opts.highlightPlate);
    const fontFamily = opts.fontFamily || FONTS.display;
    const lines = [];

    if (activeText) {
      let fontSize = Math.round(opts.fontSize || (preset.id === 'h' ? 46 : 40));
      let font = `800 ${fontSize}px ${fontFamily}`;
      // 自动缩放字号确保单行清晰放下（绝不双行重叠裁切）
      while (fontSize > 30 && tw(ctx, activeText, font) + (highlightPlate && highlightWord ? 24 : 0) > availW) {
        fontSize -= 2;
        font = `800 ${fontSize}px ${fontFamily}`;
      }
      lines.push(activeText);

      // 将句子拆为 [前缀, 唯一高亮词, 后缀]
      const segs = [];
      const hitIdx = highlightWord ? activeText.indexOf(highlightWord) : -1;
      if (hitIdx >= 0) {
        if (hitIdx > 0) segs.push({s: activeText.slice(0, hitIdx), hi: false});
        segs.push({s: highlightWord, hi: true});
        const tail = activeText.slice(hitIdx + highlightWord.length);
        if (tail) segs.push({s: tail, hi: false});
      } else {
        segs.push({s: activeText, hi: false});
      }

      // 计算总宽（无头像时水平居中，有头像时左对齐更像经典 RPG 对话框）
      let totalW = 0;
      for (const sg of segs) {
        totalW += tw(ctx, sg.s, font) + (sg.hi && highlightPlate ? 18 : 0);
      }
      const centerAlign = opts.align === 'center' || (opts.align !== 'left' && opts.showPortrait === false);
      let cursorX = centerAlign
        ? Math.round(textLeft + Math.max(0, (availW - totalW) * 0.5))
        : textLeft;
      const ly = Math.round(inner.y + inner.h * 0.5 + 1);

      ctx.font = font;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';

      for (const sg of segs) {
        const wSeg = tw(ctx, sg.s, font);
        if (sg.hi && highlightPlate) {
          const bx = Math.round(cursorX + 2);
          const bw = Math.round(wSeg + 14);
          const bh = fontSize + 10;
          const by = Math.round(ly - bh * 0.5);
          ctx.fillStyle = PALETTE.outline;
          ctx.fillRect(bx - 3, by - 3, bw + 6, bh + 6);
          ctx.fillStyle = highlightColor;
          ctx.fillRect(bx, by, bw, bh);
          ctx.fillStyle = PALETTE.outline;
          ctx.fillText(sg.s, bx + 7, ly + 1);
          cursorX += bw + 6;
        } else if (sg.hi) {
          _drawPixelOutlinedText(ctx, sg.s, cursorX, ly, {
            outlinePx: 2,
            shadowX: 3,
            shadowY: 3,
            fillColor: highlightColor,
          });
          // 像素金/朱红底部硬边下划线加强可读性
          ctx.fillStyle = highlightColor;
          ctx.fillRect(Math.round(cursorX), Math.round(ly + fontSize * 0.52), Math.round(wSeg), 4);
          cursorX += wSeg;
        } else {
          _drawPixelOutlinedText(ctx, sg.s, cursorX, ly, {
            outlinePx: 2,
            shadowX: 3,
            shadowY: 3,
            fillColor: '#FFFFFF',
          });
          cursorX += wSeg;
        }
      }
    }

    // 4) 右下角经典 2.5Hz 闪烁像素三角 ▼
    if (activeText && Math.floor(t * 2.5) % 2 === 0) {
      const tx = inner.x + inner.w - 24;
      const ty = inner.y + inner.h - 20;
      const u = 4;
      ctx.fillStyle = PALETTE.outline;
      ctx.fillRect(tx - u * 2 - 2, ty - 2, u * 5 + 4, u + 4);
      ctx.fillStyle = PALETTE.gold;
      ctx.fillRect(tx - u * 2, ty, u * 5, u);
      ctx.fillRect(tx - u, ty + u, u * 3, u);
      ctx.fillRect(tx, ty + u * 2, u, u);
    }

    // 5) 底部 6px 像素金品牌细条
    if (brandH > 0) {
      ctx.fillStyle = PALETTE.gold;
      ctx.fillRect(0, H - brandH, W, brandH);
    }

    ctx.restore();
    return {
      boxRect,
      innerRect: inner,
      activeText,
      highlightedWord: highlightWord || null,
      lines,
    };
  }

  /* ---------------- 12. Stage 封装工厂 ---------------- */
  function createStage(canvasEl, opts = {}) {
    const preset = opts.preset
      || (opts.width && opts.height ? detectPresetBySize(opts.width, opts.height) : null)
      || getFormatPreset(opts.ratio || 'h');
    const W = opts.width || preset.w;
    const H = opts.height || preset.h;
    const subTop = opts.subTop ?? preset.subTop;
    const ctx = canvasEl.getContext('2d');

    return {
      canvas: canvasEl,
      ctx,
      preset,
      W,
      H,
      subTop,
      resetCtx: () => resetCtx(ctx),
      renderWorldBg: (t, bOpts = {}, targetCtx = ctx) =>
        renderWorldBg(targetCtx, t, {width: W, height: H, subTop, ratio: preset.id, ...bOpts}),
      drawPixelParallaxWorld: (camX, t, pOpts = {}, targetCtx = ctx) =>
        drawPixelParallaxWorld(targetCtx, W, H, camX, t, {subTop, ratio: preset.id, ...pOpts}),
      drawPixelHitPop: (text, x, y, progress, hOpts = {}, targetCtx = ctx) =>
        drawPixelHitPop(targetCtx, text, x, y, progress, hOpts),
      drawPixelEnergyBar: (x, y, w, h, value, eOpts = {}, targetCtx = ctx) =>
        drawPixelEnergyBar(targetCtx, x, y, w, h, value, eOpts),
      drawPixelQuestDialogueBox: (text, dOpts = {}, targetCtx = ctx) =>
        drawPixelQuestDialogueBox(targetCtx, text, {width: W, height: H, subTop, ratio: preset.id, ...dOpts}),
      renderQuestHud: (t, hOpts = {}, targetCtx = ctx) =>
        renderQuestHud(targetCtx, t, {width: W, height: H, ratio: preset.id, ...hOpts}),
      drawPixelWindow: (rect, wOpts = {}, targetCtx = ctx) => drawPixelWindow(targetCtx, rect, wOpts),
      drawQuestCard: (rect, qOpts = {}, targetCtx = ctx) => drawQuestCard(targetCtx, rect, qOpts),
      drawStepMap: (rect, sOpts = {}, targetCtx = ctx) => drawStepMap(targetCtx, rect, sOpts),
      drawSkillTree: (rect, sOpts = {}, targetCtx = ctx) => drawSkillTree(targetCtx, rect, sOpts),
      drawTreasureChest: (rect, cOpts = {}, targetCtx = ctx) => drawTreasureChest(targetCtx, rect, cOpts),
      drawStatBars: (rect, sOpts = {}, targetCtx = ctx) => drawStatBars(targetCtx, rect, sOpts),
      drawBattleCard: (rect, bOpts = {}, targetCtx = ctx) => drawBattleCard(targetCtx, rect, bOpts),
      drawPopupBadge: (x, y, text, pOpts = {}, targetCtx = ctx) => drawPopupBadge(targetCtx, x, y, text, pOpts),
      drawPixelSegmentedBar: (x, y, w, h, ratio, sOpts = {}, targetCtx = ctx) =>
        drawPixelSegmentedBar(targetCtx, x, y, w, h, ratio, sOpts),
      yazai: (img, poseCfg, x, y, yOpts = {}, targetCtx = ctx) =>
        drawYazaiSprite(targetCtx, img, poseCfg, x, y, yOpts),
      character: (img, poseCfg, x, y, yOpts = {}, targetCtx = ctx) =>
        drawYazaiSprite(targetCtx, img, poseCfg, x, y, yOpts),
      renderTransitions: (t, cuts, tOpts = {}, targetCtx = ctx) =>
        renderTransitions(targetCtx, t, cuts, {width: W, height: H, subTop, ...tOpts}),
      renderSubtitle: (t, tl, sOpts = {}, targetCtx = ctx) =>
        drawDialogSubtitle(targetCtx, t, tl, {width: W, height: H, subTop, ratio: preset.id, ...sOpts}),
    };
  }

  function getMotionCore() {
    if (root && root.JACKY_MOTION_CORE) return root.JACKY_MOTION_CORE;
    if (typeof require === 'function') {
      try {
        return require('../_shared/motion-core.js');
      } catch {
        return null;
      }
    }
    return null;
  }

  function getStylePhysics() {
    const lib = (root && root.JACKY_STYLE_PHYSICS) || (typeof require === "function" ? (() => { try { return require("../_shared/style-physics.js"); } catch { return null; } })() : null);
    if (!lib) return null;
    const spec = lib.getPhysicsForStyle("pixel-rpg-quest");
    const bound = {spec};
    for (const k of spec.primitives) {
      if (typeof lib[k] === "function") bound[k] = lib[k];
    }
    return bound;
  }

  const api = {
    W_DEFAULT,
    H_DEFAULT,
    PIXEL_UNIT,
    BRAND_BAR_HEIGHT,
    DEFAULT_SCENE_THEME,
    SCENE_THEMES,
    BAYER_4X4,
    THEME_BANDS,
    FORMAT_PRESETS,
    resolveRatio,
    getFormatPreset,
    resolvePageFormat,
    applyPageFormat,
    PALETTE,
    FONTS,
    HIGHLIGHTS,
    TRANSITION_KINDS,
    FX_SPEC,
    YAZAI_FACE_PALETTE,
    YAZAI_FACES,
    disp,
    ui,
    pix,
    mono,
    clamp,
    lerp,
    prog,
    P,
    deg,
    outC,
    inOutC,
    outBack,
    stepTime,
    snapPx,
    hsh,
    mulberry32,
    clearWidthCache,
    tw,
    wrapText,
    preloadFonts,
    resetCtx,
    resolveSceneTheme,
    drawBayerSky,
    renderWorldBg,
    drawPixelParallaxWorld,
    drawPixelHitPop,
    drawPixelEnergyBar,
    drawPixelQuestDialogueBox,
    renderQuestHud,
    drawPixelWindow,
    drawPixelSegmentedBar,
    drawPixelIcon,
    drawQuestCard,
    drawStepMap,
    drawSkillTree,
    drawTreasureChest,
    drawStatBars,
    drawBattleCard,
    drawPopupBadge,
    resolveYazaiFace,
    drawYazaiFace,
    evalYazaiStepMotion,
    drawBuiltinPixelYazai,
    drawYazaiSprite,
    drawCharacterSlot,
    resolveCharacterMode,
    tokenizeSubtitle,
    drawDialogSubtitle,
    planTransitions,
    activeShotIndex,
    activeCutAt,
    getTransitionTransform,
    renderTransitions,
    getMotionCore,
    getStylePhysics,
    createStage,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.PIXEL_RPG_QUEST = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
