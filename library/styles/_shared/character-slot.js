/* 全画布角色插槽与 6 部位可驱动原创中性可商用导览角色（library/styles/_shared/character-slot.js）
 *
 * 支持 4 种角色模式：
 *   - 'none'    : 无角色纯图形讲解模式（不渲染角色、不发图片请求）
 *   - 'neutral' : 原创可商用 6 部位可独立驱动关节导览员（head / torso / leftArm / rightArm / face / propSlot + legs），
 *                 程序化矢量绘制，零外部图片版权依赖，自动适配全部 10 套一等风格主题，并支持 character-acting 肢体演绎
 *   - 'custom'  : 用户自有角色插槽（读取 ip/custom/<pose>.png 或 ip/custom/stand.png，等比刚体缩放，无图安全回退 neutral）
 *   - 'yazai'   : 内部主仓默认芽仔模式（若 ip/yazai/ 资产缺失则由模板安全降级至 neutral/none，绝不裂图）
 *
 * 工程红线：
 *   - 零外部依赖，兼容浏览器 <script>（挂载 window.JACKY_CHARACTER_SLOT）与 Node require
 *   - 严格等比刚体缩放（|scaleX| === |scaleY|）
 *   - 零 ctx.strokeText、零 ctx.fillText、零 Math.random()、严格跨序 seek 确定性
 *   - 中性角色造型与芽仔零撞脸（无绿叶芽、无宇航员圆头盔黑面罩、无蓝红双圆钮胸牌）
 */
(function (root) {
  'use strict';

  const TAU = Math.PI * 2;
  const CHARACTER_MODES = Object.freeze(['none', 'neutral', 'custom', 'yazai']);
  const PUBLIC_CHARACTER_MODES = Object.freeze(['none', 'neutral', 'custom']);
  const DEFAULT_CHARACTER_MODE = 'yazai';

  const RIG_PARTS = Object.freeze([
    'head',
    'torso',
    'leftArm',
    'rightArm',
    'face',
    'propSlot',
  ]);

  const BUILTIN_PROPS = Object.freeze([
    'megaphone',
    'magnifier',
    'lightbulb',
    'document',
    'wand',
    'flag',
    'book',
    'tablet',
  ]);

  const MODE_ALIASES = Object.freeze({
    none: 'none',
    off: 'none',
    empty: 'none',
    graphic: 'none',
    neutral: 'neutral',
    guide: 'neutral',
    default: 'neutral',
    custom: 'custom',
    user: 'custom',
    own: 'custom',
    yazai: 'yazai',
  });

  const CANONICAL_POSES = Object.freeze([
    'stand',
    'point',
    'wave',
    'think',
    'idea',
    'approve',
    'peek',
  ]);

  const POSE_MAP = Object.freeze({
    stand: 'stand',
    idle: 'stand',
    point: 'point',
    P1_point_island: 'point',
    P1_point_star: 'point',
    P1_point_panel: 'point',
    P1_point_scroll: 'point',
    P1_point_card: 'point',
    P1_point_stage: 'point',
    P3_point_note: 'point',
    P1_point_quest: 'point',
    P1_observe_point: 'point',
    P1_write_note: 'point',
    P4_command_align: 'point',
    P1_present_toss: 'point',

    wave: 'wave',
    step: 'wave',
    hop: 'wave',
    P2_wave_island: 'wave',
    P2_wave_reel: 'wave',
    P2_step_planet: 'wave',
    P2_burst_step: 'wave',
    P2_step_rock: 'wave',
    P2_tap_key: 'wave',
    P2_hop_action: 'wave',
    P5_chill_wave: 'wave',
    P6_stride_explore: 'wave',
    P3_pull_switch: 'wave',

    think: 'think',
    ponder: 'think',
    doubt: 'think',
    P3_ponder_clay: 'think',
    P3_ponder_plush: 'think',
    P3_thinking_wonder: 'think',
    P3_thinking_hmm: 'think',
    P3_ponder_ink: 'think',
    P3_thinking_doubt: 'think',
    P2_inspect_lens: 'think',
    P3_thinking_curious: 'think',
    P2_overwhelmed: 'think',
    P4_balance_weigh: 'think',

    idea: 'idea',
    aha: 'idea',
    bulb: 'idea',
    P4_idea_bulb: 'idea',
    P4_idea_spark: 'idea',
    P4_idea_starlight: 'idea',
    P4_idea_flash: 'idea',
    P4_idea_seal: 'idea',
    P4_idea_aha: 'idea',
    P4_idea_levelup: 'idea',
    P5_jump_aha: 'idea',

    approve: 'approve',
    thumb: 'approve',
    ok: 'approve',
    check: 'approve',
    P5_approve_thumb: 'approve',
    P5_approve_gentle: 'approve',
    P5_approve_bang: 'approve',
    P5_approve_zen: 'approve',
    P5_check_approve: 'approve',
    P5_approve_clear: 'approve',

    peek: 'peek',
    P6_peek_card: 'peek',
    P6_peek_planet: 'peek',
    P6_peek_frame: 'peek',
    P6_peek_scroll: 'peek',
    P6_peek_widget: 'peek',
    P6_peek_margin: 'peek',
    P6_peek_dialogue: 'peek',
    P6_peek_approve: 'peek',
    P6_peek_felt: 'peek',
  });

  /** 10 套一等全画布风格的自动换肤主题（含描边、底色、围巾主色、点缀色、材质模式与定格节拍）。 */
  const STYLE_THEMES = Object.freeze({
    'paper-blue-sketch': Object.freeze({
      id: 'paper-blue-sketch',
      renderMode: 'sketch',
      bodyFill: '#FFFFFF',
      bodyShade: '#E8EEFC',
      capBand: '#DCE6FF',
      stroke: '#0138C4',
      strokeWidth: 4.2,
      accentA: '#F26419',
      accentB: '#0138C4',
      eyeColor: '#111B33',
      blush: 'rgba(242, 100, 25, 0.28)',
      shadow: 'rgba(1, 56, 196, 0.14)',
      stepFps: 30,
    }),
    'retro-papercut': Object.freeze({
      id: 'retro-papercut',
      renderMode: 'papercut',
      bodyFill: '#FBF7F0',
      bodyShade: '#E7DCCB',
      capBand: '#D8C3A5',
      paperRim: '#FBF7F0',
      stroke: '#1B4332',
      strokeWidth: 3.4,
      accentA: '#C84B31',
      accentB: '#1F6F78',
      eyeColor: '#1C1917',
      blush: 'rgba(200, 75, 49, 0.26)',
      shadow: 'rgba(42, 33, 24, 0.28)',
      stepFps: 12,
    }),
    'surreal-collage': Object.freeze({
      id: 'surreal-collage',
      renderMode: 'collage',
      bodyFill: '#FAF8F3',
      bodyShade: '#E4DFD4',
      capBand: '#E6C229',
      stroke: '#161925',
      strokeWidth: 3.6,
      accentA: '#2940D3',
      accentB: '#D93860',
      eyeColor: '#161925',
      blush: 'rgba(217, 56, 96, 0.28)',
      shadow: 'rgba(22, 25, 37, 0.22)',
      stepFps: 30,
    }),
    'os-pop-collage': Object.freeze({
      id: 'os-pop-collage',
      renderMode: 'modern',
      bodyFill: '#FFFFFF',
      bodyShade: '#EDF2FA',
      capBand: '#E5F1FF',
      stroke: '#11141C',
      strokeWidth: 3.6,
      accentA: '#007AFF',
      accentB: '#FF6B2B',
      eyeColor: '#11141C',
      blush: 'rgba(255, 107, 43, 0.24)',
      shadow: 'rgba(17, 20, 28, 0.16)',
      stepFps: 30,
    }),
    'pixel-rpg-quest': Object.freeze({
      id: 'pixel-rpg-quest',
      renderMode: 'pixel',
      bodyFill: '#F6F2E4',
      bodyShade: '#D7D2BE',
      capBand: '#5CE6FF',
      stroke: '#141B30',
      strokeWidth: 4,
      accentA: '#FFD15C',
      accentB: '#5CE6FF',
      eyeColor: '#141B30',
      blush: '#FF8A7A',
      shadow: 'rgba(7, 12, 30, 0.42)',
      stepFps: 8,
    }),
    'little-prince-watercolor': Object.freeze({
      id: 'little-prince-watercolor',
      renderMode: 'watercolor',
      bodyFill: '#F7EEDB',
      bodyShade: '#E9D9B8',
      capBand: '#EFE2C6',
      stroke: '#5A4032',
      strokeWidth: 3.0,
      accentA: '#E6B555',
      accentB: '#D96B4B',
      eyeColor: '#3B281E',
      blush: 'rgba(217, 107, 75, 0.28)',
      shadow: 'rgba(38, 24, 17, 0.26)',
      stepFps: 30,
    }),
    'manga-halftone': Object.freeze({
      id: 'manga-halftone',
      renderMode: 'manga',
      bodyFill: '#FFFFFF',
      bodyShade: '#D6D2C8',
      capBand: '#EAE6DC',
      stroke: '#111318',
      strokeWidth: 5.2,
      accentA: '#E63946',
      accentB: '#FFD166',
      eyeColor: '#111318',
      blush: 'rgba(230, 57, 70, 0.26)',
      shadow: 'rgba(17, 19, 24, 0.36)',
      stepFps: 30,
    }),
    'neo-ink-editorial': Object.freeze({
      id: 'neo-ink-editorial',
      renderMode: 'ink',
      bodyFill: '#FAF7F0',
      bodyShade: '#E6DEC9',
      capBand: '#ECE5D6',
      stroke: '#1F1E1C',
      strokeWidth: 2.8,
      accentA: '#B83227',
      accentB: '#6B8568',
      eyeColor: '#1F1E1C',
      blush: 'rgba(184, 50, 39, 0.20)',
      shadow: 'rgba(31, 30, 28, 0.16)',
      stepFps: 30,
    }),
    'clay-miniature': Object.freeze({
      id: 'clay-miniature',
      renderMode: 'clay',
      bodyFill: '#FCF8F1',
      bodyShade: '#E8DAC6',
      capBand: '#DFD1BC',
      stroke: '#BFA98E',
      strokeWidth: 2.2,
      accentA: '#E16A4C',
      accentB: '#9BB08B',
      eyeColor: '#3A3028',
      blush: 'rgba(231, 138, 118, 0.34)',
      shadow: 'rgba(74, 58, 43, 0.22)',
      stepFps: 30,
    }),
    'plush-wool-felt': Object.freeze({
      id: 'plush-wool-felt',
      renderMode: 'plush',
      bodyFill: '#FAF3E7',
      bodyShade: '#E5D5BC',
      capBand: '#EFE3CE',
      stitchColor: '#8C6E54',
      stroke: '#3D2B22',
      strokeWidth: 3.4,
      accentA: '#1D4ED8',
      accentB: '#C4925E',
      eyeColor: '#2B1F19',
      blush: 'rgba(214, 108, 92, 0.30)',
      shadow: 'rgba(43, 31, 25, 0.24)',
      stepFps: 12,
    }),
  });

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

  function stepT(t, fps) {
    if (!fps || fps >= 30) return t;
    return Math.floor(t * fps) / fps;
  }

  function getStyleTheme(styleId) {
    return STYLE_THEMES[styleId] || STYLE_THEMES['os-pop-collage'];
  }

  function normalizeCharacterMode(input, {strict = true, fallback = DEFAULT_CHARACTER_MODE} = {}) {
    if (input === undefined || input === null || input === '') return fallback;
    const key = String(input).trim().toLowerCase();
    const hit = MODE_ALIASES[key];
    if (!hit) {
      if (strict) {
        throw new Error(`不支持的角色模式 "${input}"，可选：none、neutral、custom、yazai`);
      }
      return fallback;
    }
    return hit;
  }

  /**
   * 解析当前角色模式，优先级：
   *   1) opts.characterMode / opts.character
   *   2) URL 参数 ?character=none|neutral|custom|yazai 或 ?characterMode=...
   *   3) root.TL.characterMode / root.TL.character
   *   4) opts.config.characterMode
   *   5) root.CHARACTER_MODE
   *   6) opts.fallbackMode || DEFAULT_CHARACTER_MODE ('yazai')
   */
  function resolveCharacterMode(opts = {}, rootObj = root) {
    let raw = opts.characterMode ?? opts.character;
    if (!raw && typeof location !== 'undefined' && location && typeof location.search === 'string') {
      const params = new URLSearchParams(location.search);
      raw = params.get('character') || params.get('characterMode') || null;
    }
    if (!raw && rootObj && rootObj.TL) {
      raw = rootObj.TL.characterMode ?? rootObj.TL.character ?? null;
    }
    if (!raw && opts.config && opts.config.characterMode) {
      raw = opts.config.characterMode;
    }
    if (!raw && rootObj && rootObj.CHARACTER_MODE) {
      raw = rootObj.CHARACTER_MODE;
    }
    return normalizeCharacterMode(raw, {
      strict: opts.strict !== false,
      fallback: opts.fallbackMode || DEFAULT_CHARACTER_MODE,
    });
  }

  /** 将 10 套风格的任意姿势 ID 或 poseCfg 归一映射到 7 种通用姿态。 */
  function resolveNeutralPose(poseInput, poseCfg, opts = {}) {
    if (opts && (opts.mode === 'peek' || opts.mode === 'panel-peek' || opts.mode === 'peek-card' || opts.mode === 'scroll-peek' || opts.mode === 'card-peek')) {
      return 'peek';
    }
    if (poseCfg && poseCfg.peek) return 'peek';
    if (typeof poseInput === 'string' && poseInput.trim()) {
      const raw = poseInput.trim();
      if (POSE_MAP[raw]) return POSE_MAP[raw];
      const low = raw.toLowerCase();
      if (POSE_MAP[low]) return POSE_MAP[low];
      if (low.includes('peek')) return 'peek';
      if (low.includes('point') || low.includes('write') || low.includes('command')) return 'point';
      if (low.includes('wave') || low.includes('step') || low.includes('hop') || low.includes('tap') || low.includes('stride')) return 'wave';
      if (low.includes('think') || low.includes('ponder') || low.includes('doubt') || low.includes('inspect') || low.includes('weigh')) return 'think';
      if (low.includes('idea') || low.includes('aha') || low.includes('bulb') || low.includes('flash') || low.includes('levelup') || low.includes('star') || low.includes('spark')) return 'idea';
      if (low.includes('approve') || low.includes('thumb') || low.includes('check') || low.includes('clear') || low.includes('gentle') || low.includes('zen')) return 'approve';
    }
    if (poseCfg && typeof poseCfg.src === 'string') {
      const base = poseCfg.src.replace(/\.[^.]+$/, '');
      if (POSE_MAP[base]) return POSE_MAP[base];
    }
    return 'stand';
  }

  function resolveFaceKind(face, t = 0) {
    const raw = String(face || 'happy').toLowerCase();
    if (raw === 'idle' || raw === 'happy') {
      const cyc = ((t % 3.6) + 3.6) % 3.6;
      if (cyc > 3.38 && cyc < 3.52) return 'blink';
      return raw === 'idle' ? 'idle' : 'happy';
    }
    if (raw === 'blink') return 'blink';
    if (raw === 'thinking' || raw === 'think' || raw === 'doubt' || raw === 'ponder' || raw === 'curious') return 'thinking';
    if (raw === 'star' || raw === 'idea' || raw === 'aha' || raw === 'excited' || raw === 'sparkle') return 'star';
    if (raw === 'determined' || raw === 'focus' || raw === 'bang' || raw === 'serious') return 'determined';
    if (raw === 'exert' || raw === 'push' || raw === 'pull' || raw === 'effort') return 'exert';
    if (raw === 'surprised' || raw === 'dizzy' || raw === 'shock' || raw === 'wow') return 'surprised';
    if (raw === 'read' || raw === 'calm' || raw === 'serene' || raw === 'cozy') return 'read';
    if (raw === 'cool') return 'cool';
    return 'happy';
  }

  /** 计算严格等比刚体缩放标量（无视非对称 scaleX/scaleY 压扁请求）。 */
  function resolveRigidScale(opts = {}) {
    let raw = 1;
    if (opts.scale !== undefined) {
      raw = Number(opts.scale);
    } else if (opts.s !== undefined) {
      raw = Number(opts.s);
    } else if (opts.scaleX !== undefined && opts.scaleY !== undefined) {
      raw = (Math.abs(Number(opts.scaleX)) + Math.abs(Number(opts.scaleY))) * 0.5;
    } else if (opts.scaleX !== undefined) {
      raw = Number(opts.scaleX);
    } else if (opts.scaleY !== undefined) {
      raw = Number(opts.scaleY);
    }
    if (!Number.isFinite(raw) || Math.abs(raw) < 1e-4) raw = 1;
    return Math.max(0.1, Math.abs(raw));
  }

  function resolveFlipSign(opts = {}) {
    if (opts.flip || opts.flipX) return -1;
    if (typeof opts.scaleX === 'number' && opts.scaleX < 0) return -1;
    return 1;
  }

  /** 圆角矩形路径辅助（兼容无 ctx.roundRect 的 mock/旧环境）。 */
  function roundedRectPath(ctx, x, y, w, h, r) {
    const rr = Math.min(Math.abs(r), Math.abs(w) * 0.5, Math.abs(h) * 0.5);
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

  /** 纯矢量绘制四角星（零文字、零 strokeText）。 */
  function drawSparkStar(ctx, cx, cy, outerR, color, strokeColor, strokeW) {
    const innerR = outerR * 0.36;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 - Math.PI / 2;
      const r = i % 2 === 0 ? outerR : innerR;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    if (strokeColor && strokeW > 0) {
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = strokeW;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
    ctx.restore();
  }

  /** 绘制平滑两段弯曲胶囊手臂（支持肩 → 肘 → 手套，按风格自动换肤）。 */
  function drawArticulatedArm(ctx, sx, sy, ex, ey, hx, hy, armR, theme, sw, opts = {}) {
    const isClay = theme.renderMode === 'clay';
    const isPapercut = theme.renderMode === 'papercut';
    const isPlush = theme.renderMode === 'plush';

    const drawSegment = (x1, y1, x2, y2, r, isOuterRim) => {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy) || 1;
      const ang = Math.atan2(dy, dx);
      ctx.save();
      ctx.translate(x1, y1);
      ctx.rotate(ang);
      roundedRectPath(ctx, -r, -r, len + r * 2, r * 2, r);
      if (isOuterRim) {
        ctx.fillStyle = theme.paperRim;
        ctx.fill();
      } else {
        ctx.fillStyle = theme.bodyFill;
        ctx.fill();
        if (!isClay && theme.stroke && sw > 0) {
          ctx.strokeStyle = theme.stroke;
          ctx.lineWidth = sw;
          ctx.lineJoin = 'round';
          ctx.stroke();
        } else if (isClay && theme.stroke) {
          ctx.strokeStyle = theme.stroke;
          ctx.lineWidth = Math.max(1.4, sw * 0.7);
          ctx.stroke();
        }
      }
      ctx.restore();
    };

    if (isPapercut) {
      const pad = Math.max(2.5, sw * 1.15);
      drawSegment(sx, sy, ex, ey, armR + pad, true);
      drawSegment(ex, ey, hx, hy, armR * 0.94 + pad, true);
    }

    // 上臂 + 前臂（连成自然圆润肘部弯折）
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (!isClay && theme.stroke && sw > 0) {
      ctx.strokeStyle = theme.stroke;
      ctx.lineWidth = armR * 2 + sw * 1.9;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(ex, ey, hx, hy);
      ctx.stroke();
    }
    ctx.strokeStyle = theme.bodyFill;
    ctx.lineWidth = armR * 2;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(ex, ey, hx, hy);
    ctx.stroke();

    // 袖口点缀细环（毛绒/现代/手绘增加精致细节）
    const cuffX = lerp(ex, hx, 0.72);
    const cuffY = lerp(ey, hy, 0.72);
    const ang = Math.atan2(hy - ey, hx - ex);
    ctx.save();
    ctx.translate(cuffX, cuffY);
    ctx.rotate(ang);
    ctx.fillStyle = isPlush ? theme.accentB : theme.capBand;
    roundedRectPath(ctx, -armR * 0.28, -armR * 0.96, armR * 0.56, armR * 1.92, armR * 0.24);
    ctx.fill();
    ctx.restore();

    // 圆润小手掌
    const handR = armR * 1.08;
    ctx.beginPath();
    ctx.arc(hx, hy, handR, 0, TAU);
    ctx.fillStyle = opts.handAccent ? theme.accentA : theme.bodyFill;
    ctx.fill();
    if (!isClay && theme.stroke && sw > 0) {
      ctx.strokeStyle = theme.stroke;
      ctx.lineWidth = sw * 0.88;
      ctx.stroke();
    } else if (isClay && theme.stroke) {
      ctx.strokeStyle = theme.stroke;
      ctx.lineWidth = Math.max(1.3, sw * 0.65);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** 纯矢量绘制 6+2 种主题换肤道具（megaphone / magnifier / lightbulb / document / wand / flag / book / tablet）。 */
  function drawVectorProp(ctx, propKind, x, y, opts = {}) {
    const kind = String(propKind || '').toLowerCase();
    if (!kind) return false;
    const theme = opts.theme || getStyleTheme(opts.styleId || 'os-pop-collage');
    const u = Math.max(0.25, Number(opts.scale) || 1);
    const sw = Math.max(1.8, (theme.strokeWidth || 3.4) * 0.82 * u);
    const isClay = theme.renderMode === 'clay';
    const t = Number(opts.t) || 0;
    const rot = Number(opts.rot) || 0;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const strokeIfNeeded = (wMult = 1) => {
      if (!isClay && theme.stroke) {
        ctx.strokeStyle = theme.stroke;
        ctx.lineWidth = sw * wMult;
        ctx.stroke();
      } else if (isClay && theme.stroke) {
        ctx.strokeStyle = theme.stroke;
        ctx.lineWidth = Math.max(1.4, sw * 0.65 * wMult);
        ctx.stroke();
      }
    };

    if (kind === 'megaphone') {
      // 喇叭手柄
      roundedRectPath(ctx, -10 * u, 4 * u, 13 * u, 28 * u, 5 * u);
      ctx.fillStyle = theme.accentB;
      ctx.fill();
      strokeIfNeeded(0.9);
      // 喇叭锥体
      ctx.beginPath();
      ctx.moveTo(-16 * u, -6 * u);
      ctx.lineTo(30 * u, -24 * u);
      ctx.lineTo(30 * u, 20 * u);
      ctx.lineTo(-16 * u, 8 * u);
      ctx.closePath();
      ctx.fillStyle = theme.accentA;
      ctx.fill();
      strokeIfNeeded();
      // 喇叭前口椭圆
      ctx.beginPath();
      ctx.ellipse(30 * u, -2 * u, 7 * u, 22 * u, 0, 0, TAU);
      ctx.fillStyle = theme.bodyFill;
      ctx.fill();
      strokeIfNeeded(0.95);
      // 声波扩散弧线
      const wavePulse = 0.5 + 0.5 * Math.sin(t * 7);
      ctx.strokeStyle = theme.accentA;
      ctx.lineWidth = sw * 0.8;
      for (let i = 0; i < 2; i++) {
        const r = (18 + i * 11 + wavePulse * 3) * u;
        ctx.beginPath();
        ctx.arc(33 * u, -2 * u, r, -0.58, 0.58);
        ctx.stroke();
      }
    } else if (kind === 'magnifier') {
      // 手柄
      ctx.save();
      ctx.rotate(0.68);
      roundedRectPath(ctx, -5.5 * u, 14 * u, 11 * u, 30 * u, 5 * u);
      ctx.fillStyle = theme.accentA;
      ctx.fill();
      strokeIfNeeded(0.9);
      ctx.restore();
      // 镜框 + 玻璃高光
      ctx.beginPath();
      ctx.arc(0, -4 * u, 22 * u, 0, TAU);
      ctx.fillStyle = theme.capBand;
      ctx.fill();
      ctx.lineWidth = sw * 1.45;
      ctx.strokeStyle = theme.accentB;
      ctx.stroke();
      if (!isClay) {
        ctx.lineWidth = sw * 0.65;
        ctx.strokeStyle = theme.stroke;
        ctx.stroke();
      }
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = sw * 0.9;
      ctx.beginPath();
      ctx.arc(0, -4 * u, 14 * u, -Math.PI * 0.78, -Math.PI * 0.36);
      ctx.stroke();
    } else if (kind === 'lightbulb') {
      // 底座灯头
      roundedRectPath(ctx, -10 * u, 6 * u, 20 * u, 15 * u, 5 * u);
      ctx.fillStyle = theme.accentB;
      ctx.fill();
      strokeIfNeeded(0.85);
      // 灯泡玻璃体
      ctx.beginPath();
      ctx.arc(0, -10 * u, 21 * u, 0, TAU);
      ctx.fillStyle = '#FFE484';
      ctx.fill();
      strokeIfNeeded();
      // 灯丝
      ctx.strokeStyle = theme.accentA;
      ctx.lineWidth = sw * 0.8;
      ctx.beginPath();
      ctx.moveTo(-6 * u, 5 * u);
      ctx.lineTo(-4 * u, -8 * u);
      ctx.lineTo(0, -4 * u);
      ctx.lineTo(4 * u, -8 * u);
      ctx.lineTo(6 * u, 5 * u);
      ctx.stroke();
      // 光芒线
      const rayPulse = 1 + 0.14 * Math.sin(t * 6);
      ctx.strokeStyle = theme.accentA;
      ctx.lineWidth = sw * 0.82;
      for (let i = 0; i < 6; i++) {
        const a = -Math.PI * 0.88 + (i * Math.PI * 0.76) / 5;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 26 * u, -10 * u + Math.sin(a) * 26 * u);
        ctx.lineTo(Math.cos(a) * (35 * rayPulse) * u, -10 * u + Math.sin(a) * (35 * rayPulse) * u);
        ctx.stroke();
      }
    } else if (kind === 'document') {
      // 纸页主体 + 折角
      roundedRectPath(ctx, -20 * u, -28 * u, 40 * u, 52 * u, 6 * u);
      ctx.fillStyle = theme.bodyFill;
      ctx.fill();
      strokeIfNeeded();
      // 顶部标题条
      roundedRectPath(ctx, -13 * u, -20 * u, 24 * u, 7 * u, 3 * u);
      ctx.fillStyle = theme.accentA;
      ctx.fill();
      // 内容横线（纯矢量，零文字）
      ctx.strokeStyle = theme.accentB;
      ctx.lineWidth = sw * 0.75;
      for (let i = 0; i < 3; i++) {
        const ly = (-4 + i * 11) * u;
        ctx.beginPath();
        ctx.moveTo(-13 * u, ly);
        ctx.lineTo((i === 2 ? 4 : 13) * u, ly);
        ctx.stroke();
      }
    } else if (kind === 'wand') {
      // 指挥棒杆
      ctx.strokeStyle = theme.stroke;
      ctx.lineWidth = sw * 1.45;
      ctx.beginPath();
      ctx.moveTo(-18 * u, 24 * u);
      ctx.lineTo(18 * u, -22 * u);
      ctx.stroke();
      ctx.strokeStyle = theme.bodyFill;
      ctx.lineWidth = sw * 0.55;
      ctx.beginPath();
      ctx.moveTo(-16 * u, 22 * u);
      ctx.lineTo(14 * u, -17 * u);
      ctx.stroke();
      // 顶端星标
      const sp = 1 + 0.1 * Math.sin(t * 5.5);
      drawSparkStar(ctx, 20 * u, -25 * u, 16 * u * sp, theme.accentA, isClay ? null : theme.stroke, sw * 0.65);
    } else if (kind === 'flag') {
      // 旗杆
      ctx.strokeStyle = theme.stroke;
      ctx.lineWidth = sw * 1.3;
      ctx.beginPath();
      ctx.moveTo(-8 * u, 28 * u);
      ctx.lineTo(-8 * u, -34 * u);
      ctx.stroke();
      // 飘动三角旗面
      const flutter = Math.sin(t * 6.5) * 4 * u;
      ctx.beginPath();
      ctx.moveTo(-6 * u, -32 * u);
      ctx.quadraticCurveTo(14 * u, -34 * u + flutter, 34 * u, -21 * u + flutter * 0.7);
      ctx.quadraticCurveTo(14 * u, -12 * u + flutter * 0.4, -6 * u, -10 * u);
      ctx.closePath();
      ctx.fillStyle = theme.accentA;
      ctx.fill();
      strokeIfNeeded(0.9);
    } else if (kind === 'book') {
      // 摊开的绘本/书本（专供 sit_read 模式）
      const pageWave = Math.sin(t * 2.4) * 2.2 * u;
      // 左页
      ctx.beginPath();
      ctx.moveTo(0, 14 * u);
      ctx.quadraticCurveTo(-18 * u, 8 * u, -34 * u, 13 * u);
      ctx.lineTo(-30 * u, -20 * u);
      ctx.quadraticCurveTo(-15 * u, -24 * u, 0, -16 * u);
      ctx.closePath();
      ctx.fillStyle = theme.bodyFill;
      ctx.fill();
      strokeIfNeeded(0.85);
      // 右页
      ctx.beginPath();
      ctx.moveTo(0, 14 * u);
      ctx.quadraticCurveTo(18 * u, 8 * u, 34 * u, 13 * u);
      ctx.lineTo(30 * u, -20 * u);
      ctx.quadraticCurveTo(15 * u, -24 * u, 0, -16 * u);
      ctx.closePath();
      ctx.fillStyle = theme.bodyFill;
      ctx.fill();
      strokeIfNeeded(0.85);
      // 翻动微页（确定性轻盈翻页）
      const turnPhase = (t * 0.55) % 1;
      const flipEdge = Math.cos(turnPhase * Math.PI);
      if (Math.abs(flipEdge) < 0.92) {
        ctx.beginPath();
        ctx.moveTo(0, 12 * u);
        ctx.quadraticCurveTo(flipEdge * 14 * u, -4 * u + pageWave, flipEdge * 25 * u, -19 * u);
        ctx.lineTo(0, -15 * u);
        ctx.closePath();
        ctx.fillStyle = theme.capBand;
        ctx.fill();
        strokeIfNeeded(0.65);
      }
      // 书脊封皮条
      ctx.strokeStyle = theme.accentA;
      ctx.lineWidth = sw * 1.15;
      ctx.beginPath();
      ctx.moveTo(-34 * u, 14 * u);
      ctx.quadraticCurveTo(0, 18 * u, 34 * u, 14 * u);
      ctx.stroke();
      // 页内装饰细横线
      ctx.strokeStyle = theme.accentB;
      ctx.lineWidth = sw * 0.5;
      for (let i = 0; i < 3; i++) {
        const yL = (-12 + i * 7) * u;
        ctx.beginPath();
        ctx.moveTo(-24 * u, yL);
        ctx.lineTo(-7 * u, yL + 1.5 * u);
        ctx.moveTo(7 * u, yL + 1.5 * u);
        ctx.lineTo(24 * u, yL);
        ctx.stroke();
      }
    } else if (kind === 'tablet') {
      roundedRectPath(ctx, -28 * u, -22 * u, 56 * u, 42 * u, 8 * u);
      ctx.fillStyle = theme.stroke;
      ctx.fill();
      roundedRectPath(ctx, -23 * u, -17 * u, 46 * u, 32 * u, 4 * u);
      ctx.fillStyle = theme.capBand;
      ctx.fill();
      roundedRectPath(ctx, -16 * u, -10 * u, 18 * u, 7 * u, 3 * u);
      ctx.fillStyle = theme.accentA;
      ctx.fill();
      ctx.strokeStyle = theme.accentB;
      ctx.lineWidth = sw * 0.65;
      ctx.beginPath();
      ctx.moveTo(-16 * u, 4 * u);
      ctx.lineTo(14 * u, 4 * u);
      ctx.moveTo(-16 * u, 10 * u);
      ctx.lineTo(6 * u, 10 * u);
      ctx.stroke();
    } else {
      ctx.restore();
      return false;
    }

    ctx.restore();
    return true;
  }

  /** 纯矢量绘制风格化情绪爆发符号（漫画闪电 / 手绘惊叹 / 毛绒星花 / 水墨飞白）。 */
  function drawStyleEmotionBurst(ctx, cx, cy, intensity, theme, u) {
    const k = clamp(intensity, 0, 1);
    if (k <= 0.02) return;
    const sw = Math.max(2, (theme.strokeWidth || 3.4) * 0.82 * u);
    const mode = theme.renderMode || 'modern';
    ctx.save();
    ctx.translate(cx, cy);
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * clamp(k * 1.4, 0, 1);

    if (mode === 'manga') {
      // 漫画闪电 + 锐利放射冲击刺（放大清晰轮廓，一眼可辨）
      const s = 1.45 * u;
      ctx.beginPath();
      ctx.moveTo(-10 * s, -32 * s * k);
      ctx.lineTo(12 * s, -12 * s * k);
      ctx.lineTo(1 * s, -8 * s * k);
      ctx.lineTo(18 * s, 12 * s * k);
      ctx.lineTo(-5 * s, -2 * s * k);
      ctx.lineTo(5 * s, -6 * s * k);
      ctx.closePath();
      ctx.fillStyle = theme.accentB;
      ctx.fill();
      ctx.strokeStyle = theme.stroke;
      ctx.lineWidth = sw * 0.95;
      ctx.stroke();
      // 右上速度感冲击射线
      ctx.strokeStyle = theme.accentA;
      ctx.lineWidth = sw * 1.15;
      for (const [a, len] of [[-1.15, 26], [-0.55, 32], [0.02, 24]]) {
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 18 * s, Math.sin(a) * 18 * s);
        ctx.lineTo(Math.cos(a) * (18 + len * k) * s, Math.sin(a) * (18 + len * k) * s);
        ctx.stroke();
      }
    } else if (mode === 'plush' || mode === 'clay') {
      // 毛绒星花 + 柔圆小点
      drawSparkStar(ctx, 4 * u, -8 * u, 20 * u * k, theme.accentA, mode === 'plush' ? theme.stroke : null, sw * 0.6);
      drawSparkStar(ctx, 26 * u, 8 * u, 11 * u * k, theme.accentB, null, 0);
      ctx.beginPath();
      ctx.arc(-14 * u, -20 * u, 5.5 * u * k, 0, TAU);
      ctx.fillStyle = theme.accentB;
      ctx.fill();
    } else if (mode === 'ink') {
      // 水墨飞白短笔触
      ctx.strokeStyle = theme.accentA;
      ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        const a = -1.25 + i * 0.55;
        ctx.lineWidth = sw * (1.2 - i * 0.2);
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 12 * u, Math.sin(a) * 12 * u);
        ctx.quadraticCurveTo(
          Math.cos(a + 0.12) * 26 * u * k,
          Math.sin(a + 0.12) * 26 * u * k,
          Math.cos(a) * 38 * u * k,
          Math.sin(a) * 38 * u * k,
        );
        ctx.stroke();
      }
    } else {
      // 纸蓝手绘 / 通用风格：纯矢量惊叹号（零 fillText）+ 放射墨点
      ctx.save();
      ctx.rotate(0.22);
      roundedRectPath(ctx, -4.5 * u, -30 * u * k, 9 * u, 24 * u * k, 4.5 * u);
      ctx.fillStyle = theme.accentA;
      ctx.fill();
      ctx.strokeStyle = theme.stroke;
      ctx.lineWidth = sw * 0.72;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 3 * u, 4.8 * u * k, 0, TAU);
      ctx.fillStyle = theme.accentA;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = theme.accentB;
      ctx.lineWidth = sw * 0.75;
      ctx.lineCap = 'round';
      for (const a of [-1.2, -0.35, 0.35]) {
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 18 * u, Math.sin(a) * 18 * u);
        ctx.lineTo(Math.cos(a) * (18 + 16 * k) * u, Math.sin(a) * (18 + 16 * k) * u);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /** 绘制柔和微表情（直接绘于温暖浅色头部正面，支持视线偏移 lookX/lookY 与 10 种表情，绝无黑面罩）。 */
  function drawNeutralFace(ctx, cy, headW, faceKind, theme, strokeScale, faceOpts = {}) {
    const eyeSpan = headW * 0.24;
    const eyeR = Math.max(3.2, headW * 0.068);
    const lookX = clamp(Number(faceOpts.lookX) || 0, -1, 1) * eyeR * 0.9;
    const lookY = clamp(Number(faceOpts.lookY) || 0, -1, 1) * eyeR * 0.65;
    const blushY = cy + headW * 0.11;
    const blushRx = headW * 0.09;
    const blushRy = headW * 0.048;

    ctx.save();
    ctx.fillStyle = theme.blush;
    ctx.beginPath();
    ctx.ellipse(-eyeSpan * 1.24 + lookX * 0.3, blushY, blushRx, blushRy, 0, 0, TAU);
    ctx.ellipse(eyeSpan * 1.24 + lookX * 0.3, blushY, blushRx, blushRy, 0, 0, TAU);
    ctx.fill();

    ctx.fillStyle = theme.eyeColor;
    ctx.strokeStyle = theme.eyeColor;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const lw = Math.max(2.2, 3.2 * strokeScale);

    if (faceKind === 'blink') {
      ctx.lineWidth = lw;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(s * eyeSpan + lookX * 0.4, cy + eyeR * 0.35, eyeR * 1.05, Math.PI * 1.15, Math.PI * 1.85);
        ctx.stroke();
      }
    } else if (faceKind === 'read') {
      // 静谧阅读：半垂温柔眼弧向下看书
      ctx.lineWidth = lw;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(s * eyeSpan + lookX * 0.3, cy + eyeR * 0.1, eyeR * 1.0, Math.PI * 0.12, Math.PI * 0.88);
        ctx.stroke();
      }
    } else if (faceKind === 'star') {
      drawSparkStar(ctx, -eyeSpan + lookX * 0.4, cy + lookY * 0.3, eyeR * 1.48, theme.accentA, theme.eyeColor, lw * 0.55);
      drawSparkStar(ctx, eyeSpan + lookX * 0.4, cy + lookY * 0.3, eyeR * 1.48, theme.accentA, theme.eyeColor, lw * 0.55);
    } else if (faceKind === 'cool') {
      const gw = eyeSpan * 1.08;
      const gh = eyeR * 2.1;
      roundedRectPath(ctx, -eyeSpan - gw * 0.48, cy - gh * 0.5, gw, gh, gh * 0.42);
      ctx.fill();
      roundedRectPath(ctx, eyeSpan - gw * 0.52, cy - gh * 0.5, gw, gh, gh * 0.42);
      ctx.fill();
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(-eyeSpan * 0.42, cy);
      ctx.lineTo(eyeSpan * 0.42, cy);
      ctx.stroke();
    } else if (faceKind === 'surprised') {
      ctx.lineWidth = lw;
      for (const s of [-1, 1]) {
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(s * eyeSpan + lookX * 0.4, cy + lookY * 0.3, eyeR * 1.32, 0, TAU);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = theme.eyeColor;
        ctx.beginPath();
        ctx.arc(s * eyeSpan + lookX * 0.6, cy + lookY * 0.4, eyeR * 0.44, 0, TAU);
        ctx.fill();
        // 挑眉
        ctx.beginPath();
        ctx.arc(s * eyeSpan, cy - eyeR * 1.95, eyeR * 0.9, Math.PI * 1.15, Math.PI * 1.85);
        ctx.stroke();
      }
    } else if (faceKind === 'exert') {
      // 用力推/拉表情：专注眯眼/斜眉
      ctx.lineWidth = lw * 1.05;
      ctx.beginPath();
      ctx.moveTo(-eyeSpan - eyeR * 1.1, cy - eyeR * 0.65);
      ctx.lineTo(-eyeSpan + eyeR * 0.85, cy + eyeR * 0.1);
      ctx.lineTo(-eyeSpan - eyeR * 0.95, cy + eyeR * 0.72);
      ctx.moveTo(eyeSpan + eyeR * 1.1, cy - eyeR * 0.65);
      ctx.lineTo(eyeSpan - eyeR * 0.85, cy + eyeR * 0.1);
      ctx.lineTo(eyeSpan + eyeR * 0.95, cy + eyeR * 0.72);
      ctx.stroke();
    } else {
      const lookShiftX = lookX || (faceKind === 'thinking' ? eyeR * 0.45 : 0);
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(s * eyeSpan + lookShiftX, cy + lookY, eyeR * 0.92, eyeR * 1.12, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(s * eyeSpan + lookShiftX - eyeR * 0.28, cy + lookY - eyeR * 0.35, eyeR * 0.32, 0, TAU);
        ctx.fill();
        ctx.fillStyle = theme.eyeColor;
      }
      if (faceKind === 'determined') {
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.moveTo(-eyeSpan - eyeR * 1.2, cy - eyeR * 2.05);
        ctx.lineTo(-eyeSpan + eyeR * 0.95, cy - eyeR * 1.35);
        ctx.moveTo(eyeSpan + eyeR * 1.2, cy - eyeR * 2.05);
        ctx.lineTo(eyeSpan - eyeR * 0.95, cy - eyeR * 1.35);
        ctx.stroke();
      } else if (faceKind === 'thinking') {
        ctx.lineWidth = lw * 0.9;
        ctx.beginPath();
        ctx.moveTo(-eyeSpan - eyeR, cy - eyeR * 2.0);
        ctx.lineTo(-eyeSpan + eyeR, cy - eyeR * 1.8);
        ctx.moveTo(eyeSpan - eyeR, cy - eyeR * 2.4);
        ctx.lineTo(eyeSpan + eyeR, cy - eyeR * 2.1);
        ctx.stroke();
      }
    }

    // 简洁微笑 / 情绪口型
    const mouthY = cy + headW * 0.15;
    ctx.lineWidth = lw;
    ctx.strokeStyle = theme.eyeColor;
    if (faceKind === 'thinking') {
      ctx.beginPath();
      ctx.moveTo(-headW * 0.055, mouthY + 2);
      ctx.quadraticCurveTo(0, mouthY - 2, headW * 0.065, mouthY + 1);
      ctx.stroke();
    } else if (faceKind === 'surprised') {
      ctx.fillStyle = theme.accentA;
      ctx.beginPath();
      ctx.ellipse(0, mouthY + 3, headW * 0.052, headW * 0.068, 0, 0, TAU);
      ctx.fill();
      ctx.stroke();
    } else if (faceKind === 'exert') {
      ctx.beginPath();
      ctx.moveTo(-headW * 0.075, mouthY + 1);
      ctx.quadraticCurveTo(-headW * 0.025, mouthY - 3, 0, mouthY + 1);
      ctx.quadraticCurveTo(headW * 0.025, mouthY + 5, headW * 0.075, mouthY + 1);
      ctx.stroke();
    } else if (faceKind === 'determined') {
      ctx.beginPath();
      ctx.moveTo(-headW * 0.075, mouthY + 2);
      ctx.quadraticCurveTo(0, mouthY + 5, headW * 0.085, mouthY - 2);
      ctx.stroke();
    } else if (faceKind === 'read') {
      ctx.beginPath();
      ctx.arc(0, mouthY - headW * 0.015, headW * 0.065, Math.PI * 0.18, Math.PI * 0.82);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(0, mouthY - headW * 0.02, headW * 0.085, Math.PI * 0.16, Math.PI * 0.84);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** 根据 7 种规范姿态构建默认 6 部位关节配置，并与 opts.acting 覆盖项深度合并。 */
  function buildDefaultRig(pose, t, seed, acting) {
    const base = {
      head: {rot: 0, dx: 0, dy: 0},
      torso: {lean: 0, dx: 0, dy: 0, scarfSwing: Math.sin(t * 2.6 + seed) * 0.08},
      leftArm: {angle: 2.05, bend: 0.25, reach: 0.88, layer: 'back'},
      rightArm: {angle: 1.08, bend: -0.25, reach: 0.88, layer: 'front'},
      legs: {mode: 'stand', leftAngle: 0, rightAngle: 0, leftLift: 0, rightLift: 0, crouch: 0},
      face: {kind: null, lookX: 0, lookY: 0},
      propSlot: null,
      emotionBurst: null,
      poseHint: pose,
    };

    if (pose === 'point') {
      base.torso.lean = 0.06;
      base.head.rot = 0.05;
      base.face.lookX = 0.55;
      base.leftArm = {angle: 2.15, bend: 0.3, reach: 0.82, layer: 'back'};
      base.rightArm = {angle: -0.14, bend: 0.08, reach: 1.08, layer: 'front'};
    } else if (pose === 'wave') {
      const waveOsc = Math.sin(t * 7.5 + seed) * 0.26;
      base.head.rot = -0.05 + waveOsc * 0.12;
      base.rightArm = {angle: -1.12 + waveOsc, bend: -0.42, reach: 0.96, layer: 'front'};
      base.leftArm = {angle: 2.1, bend: 0.28, reach: 0.86, layer: 'back'};
      base.legs.rightLift = Math.abs(Math.sin(t * 4.2 + seed)) * 0.032;
    } else if (pose === 'think') {
      base.torso.lean = -0.04;
      base.head.rot = -0.1;
      base.face.lookX = 0.45;
      base.face.lookY = -0.35;
      base.leftArm = {angle: 1.9, bend: 0.45, reach: 0.78, layer: 'back'};
      base.rightArm = {angle: -1.85, bend: 0.95, reach: 0.62, layer: 'front'};
    } else if (pose === 'idea') {
      base.head.rot = 0.04;
      base.leftArm = {angle: -2.25, bend: 0.35, reach: 0.96, layer: 'back'};
      base.rightArm = {angle: -0.88, bend: -0.35, reach: 0.96, layer: 'front'};
    } else if (pose === 'approve') {
      base.head.rot = 0.05;
      base.leftArm = {angle: 2.1, bend: 0.25, reach: 0.85, layer: 'back'};
      base.rightArm = {angle: -0.45, bend: -0.42, reach: 0.96, layer: 'front'};
    }

    if (!acting || typeof acting !== 'object') return base;
    const parts = acting.parts || acting;
    const mergePart = (key) => {
      if (parts[key] && typeof parts[key] === 'object') {
        base[key] = {...base[key], ...parts[key]};
      }
    };
    mergePart('head');
    mergePart('torso');
    mergePart('leftArm');
    mergePart('rightArm');
    mergePart('legs');
    mergePart('face');
    if (parts.propSlot !== undefined) base.propSlot = parts.propSlot;
    else if (acting.prop) base.propSlot = acting.prop;
    if (acting.emotionBurst !== undefined) base.emotionBurst = acting.emotionBurst;
    if (acting.action) base.action = acting.action;
    return base;
  }

  /** 根据手臂极坐标参数或目标点解算 (elbow, hand) 关节位置。 */
  function solveArmJoints(sx, sy, armLen, armCfg, side) {
    if (armCfg && Number.isFinite(armCfg.handX) && Number.isFinite(armCfg.handY)) {
      const hx = armCfg.handX;
      const hy = armCfg.handY;
      const mx = (sx + hx) * 0.5;
      const my = (sy + hy) * 0.5;
      const dx = hx - sx;
      const dy = hy - sy;
      const d = Math.hypot(dx, dy) || 1;
      const bend = Number(armCfg.bend ?? (side > 0 ? 0.22 : -0.22));
      const nx = -dy / d;
      const ny = dx / d;
      const ex = mx + nx * d * bend * 0.45;
      const ey = my + ny * d * bend * 0.45;
      return {ex, ey, hx, hy};
    }
    const angle = Number(armCfg?.angle ?? (side > 0 ? 1.1 : 2.04));
    const reach = clamp(Number(armCfg?.reach ?? 0.9), 0.35, 1.35);
    const bend = Number(armCfg?.bend ?? 0);
    const totalLen = armLen * reach;
    const hx = sx + Math.cos(angle) * totalLen;
    const hy = sy + Math.sin(angle) * totalLen;
    const mx = (sx + hx) * 0.5;
    const my = (sy + hy) * 0.5;
    const perpX = -Math.sin(angle);
    const perpY = Math.cos(angle);
    const ex = mx + perpX * totalLen * bend * 0.42;
    const ey = my + perpY * totalLen * bend * 0.42;
    return {ex, ey, hx, hy};
  }

  /** 像素风格专用（16-bit 整数像素网格，严守 imageSmoothingEnabled = false，支持 6 部位动作偏移）。 */
  function drawPixelNeutralCharacter(ctx, targetH, pose, faceKind, theme, t, rig) {
    const px = Math.max(3, Math.round(targetH / 34));
    const isPeek = pose === 'peek';
    const rect = (gx, gy, gw, gh, col) => {
      ctx.fillStyle = col;
      ctx.fillRect(Math.round(gx * px), Math.round(gy * px), Math.round(gw * px), Math.round(gh * px));
    };

    const crouchPx = Math.round((rig?.legs?.crouch || 0) * 4);
    const headShiftX = Math.round((rig?.head?.dx || 0) * 6);
    const topY = (isPeek ? -14 : -31) + crouchPx;
    const bodyH = isPeek ? 14 : 26;

    // 独立像素头部（带顶部横饰带，绝无绿芽、绝无黑面罩）
    const headTop = topY;
    const headH = 13;
    rect(-7 + headShiftX, headTop + 1, 14, headH - 2, theme.stroke);
    rect(-6 + headShiftX, headTop, 12, headH, theme.stroke);
    rect(-6 + headShiftX, headTop + 2, 12, headH - 4, theme.bodyFill);
    rect(-5 + headShiftX, headTop + 1, 10, headH - 2, theme.bodyFill);
    rect(3 + headShiftX, headTop + 2, 3, headH - 4, theme.bodyShade);
    rect(-5 + headShiftX, headTop + 2, 10, 2, theme.capBand);

    // 脸部像素眼与腮红
    const eyeY = headTop + 6;
    if (faceKind === 'blink' || faceKind === 'read') {
      rect(-4 + headShiftX, eyeY + 1, 2, 1, theme.eyeColor);
      rect(2 + headShiftX, eyeY + 1, 2, 1, theme.eyeColor);
    } else if (faceKind === 'star') {
      rect(-4 + headShiftX, eyeY, 2, 2, theme.accentA);
      rect(2 + headShiftX, eyeY, 2, 2, theme.accentA);
    } else {
      rect(-4 + headShiftX, eyeY, 2, 2, theme.eyeColor);
      rect(2 + headShiftX, eyeY, 2, 2, theme.eyeColor);
    }
    rect(-5 + headShiftX, eyeY + 2, 1, 1, theme.blush);
    rect(4 + headShiftX, eyeY + 2, 1, 1, theme.blush);
    rect(-1 + headShiftX, eyeY + 3, 2, 1, theme.eyeColor);

    if (isPeek) {
      rect(-6, -2, 3, 3, theme.stroke);
      rect(-5, -1, 2, 2, theme.bodyFill);
      rect(3, -2, 3, 3, theme.stroke);
      rect(3, -1, 2, 2, theme.bodyFill);
      return;
    }

    // 围巾与躯干
    const scarfY = headTop + headH - 1;
    rect(-6, scarfY, 12, 3, theme.accentA);
    rect(-4, scarfY + 3, 2, 2, theme.accentA);

    const torsoTop = scarfY + 2;
    const torsoH = bodyH - headH - 2;
    rect(-6, torsoTop, 12, torsoH, theme.stroke);
    rect(-5, torsoTop + 1, 10, torsoH - 2, theme.bodyFill);
    rect(2, torsoTop + 1, 3, torsoH - 2, theme.bodyShade);

    // 双脚（支持 walk/sit/jump 关节状态）
    const legMode = rig?.legs?.mode || 'stand';
    if (legMode === 'sit') {
      rect(-5, -4, 4, 4, theme.stroke);
      rect(-4, -3, 2, 2, theme.accentB);
      rect(2, -4, 5, 4, theme.stroke);
      rect(3, -3, 3, 2, theme.accentB);
    } else {
      const lSwing = Math.round((rig?.legs?.leftAngle || 0) * 3);
      const rSwing = Math.round((rig?.legs?.rightAngle || 0) * 3);
      const rLift = Math.round((rig?.legs?.rightLift || 0) * 30);
      const lLift = Math.round((rig?.legs?.leftLift || 0) * 30);
      rect(-5 + lSwing, -5 - lLift, 4, 5, theme.stroke);
      rect(-4 + lSwing, -4 - lLift, 2, 3, theme.accentB);
      rect(1 + rSwing, -5 - rLift, 4, 5, theme.stroke);
      rect(2 + rSwing, -4 - rLift, 2, 3, theme.accentB);
    }

    // 双臂按 rig 角度或规范姿势渲染
    const rAng = rig?.rightArm?.angle ?? 1.05;
    const lAng = rig?.leftArm?.angle ?? 2.05;
    const rDx = Math.round(Math.cos(rAng) * 5);
    const rDy = Math.round(Math.sin(rAng) * 5);
    const lDx = Math.round(Math.cos(lAng) * 5);
    const lDy = Math.round(Math.sin(lAng) * 5);
    rect(-6 + Math.min(0, lDx), torsoTop + 2 + Math.min(0, lDy), Math.max(3, Math.abs(lDx) + 2), Math.max(3, Math.abs(lDy) + 2), theme.stroke);
    rect(-5 + Math.min(0, lDx), torsoTop + 3 + Math.min(0, lDy), Math.max(1, Math.abs(lDx)), Math.max(1, Math.abs(lDy)), theme.bodyFill);
    rect(5 + Math.min(0, rDx), torsoTop + 2 + Math.min(0, rDy), Math.max(3, Math.abs(rDx) + 2), Math.max(3, Math.abs(rDy) + 2), theme.stroke);
    rect(6 + Math.min(0, rDx), torsoTop + 3 + Math.min(0, rDy), Math.max(1, Math.abs(rDx)), Math.max(1, Math.abs(rDy)), theme.bodyFill);

    if (rig?.propSlot && rig.propSlot.kind) {
      drawVectorProp(ctx, rig.propSlot.kind, (6 + rDx) * px, (torsoTop + 2 + rDy) * px, {
        theme,
        scale: targetH / 320,
        t,
        rot: rig.propSlot.rot || 0,
      });
    }
    if (rig?.emotionBurst && rig.emotionBurst.intensity > 0.05) {
      drawStyleEmotionBurst(ctx, 10 * px, (headTop - 2) * px, rig.emotionBurst.intensity, theme, targetH / 320);
    }
  }

  /** 绘制 6 部位可独立驱动的矢量中性导览角色（head / torso / leftArm / rightArm / face / propSlot + legs）。 */
  function drawVectorNeutralBody(ctx, H, pose, faceKind, theme, t, seed, {isPeek, rig}) {
    const u = H / 320;
    const sw = Math.max(1.8, theme.strokeWidth * u);
    const isClay = theme.renderMode === 'clay';
    const isPapercut = theme.renderMode === 'papercut';
    const isManga = theme.renderMode === 'manga';
    const isSketch = theme.renderMode === 'sketch';
    const isWatercolor = theme.renderMode === 'watercolor';
    const isPlush = theme.renderMode === 'plush';

    // 探头模式：仅绘制探出桌面/卡片边缘的独立头部与扒沿双手
    if (isPeek) {
      const headW = H * 0.46;
      const headH = H * 0.40;
      const headTop = -headH - H * 0.03;
      const headR = headW * 0.44;
      const armR = headW * 0.115;

      ctx.save();
      ctx.translate((rig.head.dx || 0) * H, (rig.head.dy || 0) * H);
      ctx.rotate(rig.head.rot || 0);
      if (isPapercut) {
        const pad = 6 * u;
        roundedRectPath(ctx, -headW * 0.5 - pad, headTop - pad, headW + pad * 2, headH + pad * 2, headR + pad);
        ctx.fillStyle = theme.paperRim;
        ctx.fill();
      }
      roundedRectPath(ctx, -headW * 0.5, headTop, headW, headH, headR);
      ctx.fillStyle = theme.bodyFill;
      ctx.fill();
      ctx.save();
      roundedRectPath(ctx, -headW * 0.5, headTop, headW, headH, headR);
      ctx.clip();
      ctx.fillStyle = theme.capBand;
      ctx.fillRect(-headW * 0.54, headTop, headW * 1.08, headH * 0.26);
      ctx.fillStyle = theme.accentA;
      ctx.fillRect(-headW * 0.54, headTop + headH * 0.82, headW * 1.08, headH * 0.2);
      ctx.restore();
      roundedRectPath(ctx, -headW * 0.5, headTop, headW, headH, headR);
      ctx.strokeStyle = theme.stroke;
      ctx.lineWidth = sw;
      ctx.lineJoin = 'round';
      ctx.stroke();

      drawNeutralFace(ctx, headTop + headH * 0.48, headW, faceKind, theme, u, rig.face);
      ctx.restore();

      // 双圆润小手稳扒上沿（y = 0）
      for (const s of [-1, 1]) {
        const hx = s * headW * 0.34;
        roundedRectPath(ctx, hx - armR * 1.18, -armR * 0.95, armR * 2.36, armR * 1.85, armR * 0.92);
        ctx.fillStyle = theme.bodyFill;
        ctx.fill();
        ctx.strokeStyle = theme.stroke;
        ctx.lineWidth = sw * 0.9;
        ctx.stroke();
      }
      return {head: {x: 0, y: headTop + headH * 0.5}};
    }

    // 身体比例（清晰分离头部与躯干，6 部位独立可动）
    const torsoW = H * 0.36;
    const torsoH = H * 0.33;
    const headW = H * 0.44;
    const headH = H * 0.37;
    const crouchPx = clamp(Number(rig.legs.crouch) || 0, 0, 0.35) * H * 0.24;
    const isSit = rig.legs.mode === 'sit';
    const hipY = (isSit ? -H * 0.145 : -H * 0.225) + crouchPx + (rig.torso.dy || 0) * H;
    const torsoDx = (rig.torso.dx || 0) * H;
    const armLen = H * 0.265;
    const armR = torsoW * 0.132;

    // 1) 关节双腿（支持 stand / walk 迈步摆腿 / jump 屈膝收腿 / sit 坐姿前伸）
    const drawLegs = () => {
      const legW = torsoW * 0.27;
      const legLen = H * 0.225 - crouchPx * 0.65;
      if (isSit) {
        // 坐姿：圆润坐垫阴影 + 向前舒适伸出的双小脚
        for (const side of [-1, 1]) {
          ctx.save();
          ctx.translate(torsoDx + side * torsoW * 0.20, hipY + H * 0.02);
          // 大腿 + 前伸圆鞋
          roundedRectPath(ctx, -legW * 0.5, -legW * 0.4, legW * 1.85, legW * 1.12, legW * 0.52);
          ctx.fillStyle = theme.accentB;
          ctx.fill();
          if (!isClay) {
            ctx.strokeStyle = theme.stroke;
            ctx.lineWidth = sw * 0.92;
            ctx.stroke();
          }
          // 鞋头高光小块
          ctx.beginPath();
          ctx.arc(legW * 1.0, legW * 0.12, legW * 0.26, 0, TAU);
          ctx.fillStyle = theme.bodyFill;
          ctx.fill();
          ctx.restore();
        }
        return;
      }

      const legsSpec = [
        {side: -1, angle: Number(rig.legs.leftAngle) || 0, lift: Number(rig.legs.leftLift) || 0},
        {side: 1, angle: Number(rig.legs.rightAngle) || 0, lift: Number(rig.legs.rightLift) || 0},
      ];
      for (const leg of legsSpec) {
        const hx = torsoDx + leg.side * torsoW * 0.22;
        const hy = hipY - H * 0.015 - leg.lift * H;
        ctx.save();
        ctx.translate(hx, hy);
        ctx.rotate(leg.angle);
        if (isPapercut) {
          roundedRectPath(ctx, -legW * 0.5 - 3.5 * u, -4 * u, legW + 7 * u, legLen + 8 * u, legW * 0.55);
          ctx.fillStyle = theme.paperRim;
          ctx.fill();
        }
        roundedRectPath(ctx, -legW * 0.5, 0, legW, legLen, legW * 0.46);
        ctx.fillStyle = theme.accentB;
        ctx.fill();
        if (!isClay) {
          ctx.strokeStyle = theme.stroke;
          ctx.lineWidth = sw;
          ctx.stroke();
        }
        // 鞋底细线增质感
        if (isPlush) {
          ctx.strokeStyle = theme.stitchColor || theme.stroke;
          ctx.lineWidth = sw * 0.42;
          ctx.beginPath();
          ctx.moveTo(-legW * 0.28, legLen - legW * 0.35);
          ctx.lineTo(legW * 0.28, legLen - legW * 0.35);
          ctx.stroke();
        }
        ctx.restore();
      }
    };

    drawLegs();

    // 2) 进入躯干关节坐标系（所有上半身部位随 torso.lean 自然前倾/后仰）
    ctx.save();
    ctx.translate(torsoDx, hipY);
    ctx.rotate(Number(rig.torso.lean) || 0);

    const torsoTop = -torsoH;
    const torsoR = torsoW * 0.44;
    const shoulderY = torsoTop + torsoH * 0.26;
    const lShoulderX = -torsoW * 0.46;
    const rShoulderX = torsoW * 0.46;

    const leftJoints = solveArmJoints(lShoulderX, shoulderY, armLen, rig.leftArm, -1);
    const rightJoints = solveArmJoints(rShoulderX, shoulderY, armLen, rig.rightArm, 1);

    // 2a) 后层手臂（位于躯干之后）
    if (rig.leftArm.layer !== 'front') {
      drawArticulatedArm(ctx, lShoulderX, shoulderY, leftJoints.ex, leftJoints.ey, leftJoints.hx, leftJoints.hy, armR, theme, sw);
    }
    if (rig.rightArm.layer === 'back') {
      drawArticulatedArm(ctx, rShoulderX, shoulderY, rightJoints.ex, rightJoints.ey, rightJoints.hx, rightJoints.hy, armR, theme, sw);
    }

    // 2b) 躯干主体（独立关节胶囊外套 + 10 风格纹理）
    if (isPapercut) {
      const pad = 6.5 * u;
      roundedRectPath(ctx, -torsoW * 0.5 - pad, torsoTop - pad, torsoW + pad * 2, torsoH + pad * 2, torsoR + pad);
      ctx.fillStyle = theme.paperRim;
      ctx.fill();
    }

    roundedRectPath(ctx, -torsoW * 0.5, torsoTop, torsoW, torsoH, torsoR);
    if ((isClay || isPlush) && typeof ctx.createRadialGradient === 'function') {
      const grad = ctx.createRadialGradient(-torsoW * 0.18, torsoTop + torsoH * 0.24, torsoW * 0.08, 0, torsoTop + torsoH * 0.55, torsoH * 0.95);
      grad.addColorStop(0, isPlush ? '#FFFDF8' : '#FFFFFF');
      grad.addColorStop(0.5, theme.bodyFill);
      grad.addColorStop(1, theme.bodyShade);
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = theme.bodyFill;
    }
    ctx.fill();

    // 躯干内裁剪纹理
    ctx.save();
    roundedRectPath(ctx, -torsoW * 0.5, torsoTop, torsoW, torsoH, torsoR);
    ctx.clip();

    if (!isClay && !isPlush) {
      ctx.fillStyle = theme.bodyShade;
      ctx.globalAlpha = isWatercolor ? 0.55 : (isManga ? 0.48 : 0.72);
      ctx.fillRect(torsoW * 0.16, torsoTop, torsoW * 0.38, torsoH);
      ctx.globalAlpha = 1;
    }
    if (isManga) {
      ctx.fillStyle = 'rgba(17, 19, 24, 0.24)';
      const step = Math.max(6.5, 8.5 * u);
      for (let gx = torsoW * 0.18; gx < torsoW * 0.52; gx += step) {
        for (let gy = torsoTop + step * 0.4; gy < 0; gy += step) {
          ctx.beginPath();
          ctx.arc(gx, gy, 1.8 * u, 0, TAU);
          ctx.fill();
        }
      }
    }
    if (isSketch) {
      ctx.strokeStyle = 'rgba(1, 56, 196, 0.18)';
      ctx.lineWidth = 1.6 * u;
      const step = Math.max(7.5, 9.5 * u);
      ctx.beginPath();
      for (let sy = torsoTop + torsoH * 0.15; sy < 0; sy += step) {
        ctx.moveTo(torsoW * 0.20, sy);
        ctx.lineTo(torsoW * 0.52, sy - step * 0.7);
      }
      ctx.stroke();
    }
    if (isPlush) {
      // 毛绒锁边装饰虚线（手工羊毛毡标志）
      ctx.strokeStyle = theme.stitchColor || '#8C6E54';
      ctx.lineWidth = 1.6 * u;
      const stitchY = -torsoH * 0.16;
      for (let sx = -torsoW * 0.36; sx < torsoW * 0.36; sx += 9 * u) {
        ctx.beginPath();
        ctx.moveTo(sx, stitchY);
        ctx.lineTo(sx + 4.5 * u, stitchY);
        ctx.stroke();
      }
      // 柔和羊毛毡小绒点
      ctx.fillStyle = 'rgba(196, 146, 94, 0.22)';
      for (const [fx, fy] of [[-0.22, -0.35], [0.16, -0.52], [-0.08, -0.68], [0.24, -0.26]]) {
        ctx.beginPath();
        ctx.arc(fx * torsoW, fy * torsoH, 2.2 * u, 0, TAU);
        ctx.fill();
      }
    }
    // 胸前极简几何口袋饰片（原创区分，绝非芽仔蓝红双钮胸牌）
    roundedRectPath(ctx, -torsoW * 0.18, torsoTop + torsoH * 0.44, torsoW * 0.36, torsoH * 0.24, 6 * u);
    ctx.fillStyle = theme.capBand;
    ctx.fill();
    ctx.restore();

    // 躯干外描边
    roundedRectPath(ctx, -torsoW * 0.5, torsoTop, torsoW, torsoH, torsoR);
    ctx.strokeStyle = theme.stroke;
    ctx.lineWidth = sw;
    ctx.lineJoin = 'round';
    ctx.stroke();
    if (isSketch) {
      ctx.save();
      ctx.globalAlpha = 0.26;
      ctx.translate(1.2 * u, -1.0 * u);
      roundedRectPath(ctx, -torsoW * 0.5, torsoTop, torsoW, torsoH, torsoR);
      ctx.lineWidth = sw * 0.55;
      ctx.stroke();
      ctx.restore();
    }

    // 2c) 领口围巾 + 动态摆动围巾尾
    const scarfH = Math.max(12, H * 0.068);
    const scarfY = torsoTop - scarfH * 0.25;
    // 飘动围巾尾
    ctx.save();
    ctx.translate(-torsoW * 0.26, scarfY + scarfH * 0.55);
    ctx.rotate(0.16 + (Number(rig.torso.scarfSwing) || 0));
    roundedRectPath(ctx, -torsoW * 0.11, 0, torsoW * 0.22, H * 0.115, torsoW * 0.08);
    ctx.fillStyle = theme.accentA;
    ctx.fill();
    if (!isClay) {
      ctx.strokeStyle = theme.stroke;
      ctx.lineWidth = sw * 0.78;
      ctx.stroke();
    }
    ctx.restore();

    // 围巾领圈
    roundedRectPath(ctx, -torsoW * 0.47, scarfY, torsoW * 0.94, scarfH, scarfH * 0.46);
    ctx.fillStyle = theme.accentA;
    ctx.fill();
    if (!isClay) {
      ctx.strokeStyle = theme.stroke;
      ctx.lineWidth = sw * 0.84;
      ctx.stroke();
    }

    // 2d) 独立关节头部（随颈部旋转/位移，内部搭载 10 表情人脸）
    ctx.save();
    ctx.translate((rig.head.dx || 0) * H, torsoTop - H * 0.01 + (rig.head.dy || 0) * H);
    ctx.rotate(Number(rig.head.rot) || 0);

    const headTop = -headH;
    const headR = headW * 0.44;
    if (isPapercut) {
      const pad = 6.5 * u;
      roundedRectPath(ctx, -headW * 0.5 - pad, headTop - pad, headW + pad * 2, headH + pad * 2, headR + pad);
      ctx.fillStyle = theme.paperRim;
      ctx.fill();
    }

    roundedRectPath(ctx, -headW * 0.5, headTop, headW, headH, headR);
    if ((isClay || isPlush) && typeof ctx.createRadialGradient === 'function') {
      const hGrad = ctx.createRadialGradient(-headW * 0.2, headTop + headH * 0.22, headW * 0.06, 0, headTop + headH * 0.52, headW * 0.72);
      hGrad.addColorStop(0, isPlush ? '#FFFDF8' : '#FFFFFF');
      hGrad.addColorStop(0.52, theme.bodyFill);
      hGrad.addColorStop(1, theme.bodyShade);
      ctx.fillStyle = hGrad;
    } else {
      ctx.fillStyle = theme.bodyFill;
    }
    ctx.fill();

    // 头部内部裁剪：右侧阴影 / 顶部平弧帽带 / 风格纹理
    ctx.save();
    roundedRectPath(ctx, -headW * 0.5, headTop, headW, headH, headR);
    ctx.clip();

    if (!isClay && !isPlush) {
      ctx.fillStyle = theme.bodyShade;
      ctx.globalAlpha = isWatercolor ? 0.52 : (isManga ? 0.42 : 0.68);
      ctx.fillRect(headW * 0.22, headTop, headW * 0.34, headH);
      ctx.globalAlpha = 1;
    }
    if (isManga) {
      ctx.fillStyle = 'rgba(17, 19, 24, 0.22)';
      const step = Math.max(6.5, 8.5 * u);
      for (let gx = headW * 0.24; gx < headW * 0.52; gx += step) {
        for (let gy = headTop + step * 0.5; gy < 0; gy += step) {
          ctx.beginPath();
          ctx.arc(gx, gy, 1.8 * u, 0, TAU);
          ctx.fill();
        }
      }
    }
    if (isSketch) {
      ctx.strokeStyle = 'rgba(1, 56, 196, 0.16)';
      ctx.lineWidth = 1.5 * u;
      const step = Math.max(7.5, 9.5 * u);
      ctx.beginPath();
      for (let sy = headTop + headH * 0.18; sy < 0; sy += step) {
        ctx.moveTo(headW * 0.25, sy);
        ctx.lineTo(headW * 0.52, sy - step * 0.65);
      }
      ctx.stroke();
    }
    // 顶部极简几何平弧帽带（原创识别特征，无绿芽）
    ctx.fillStyle = theme.capBand;
    ctx.fillRect(-headW * 0.54, headTop, headW * 1.08, headH * 0.25);
    if (!isClay) {
      ctx.strokeStyle = theme.stroke;
      ctx.lineWidth = sw * 0.65;
      ctx.beginPath();
      ctx.moveTo(-headW * 0.52, headTop + headH * 0.25);
      ctx.lineTo(headW * 0.52, headTop + headH * 0.25);
      ctx.stroke();
    }
    if (isClay) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.beginPath();
      ctx.ellipse(-headW * 0.22, headTop + headH * 0.24, headW * 0.085, headH * 0.12, -0.32, 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    // 头部外描边
    roundedRectPath(ctx, -headW * 0.5, headTop, headW, headH, headR);
    ctx.strokeStyle = theme.stroke;
    ctx.lineWidth = sw;
    ctx.lineJoin = 'round';
    ctx.stroke();
    if (isSketch) {
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.translate(1.2 * u, -1.0 * u);
      roundedRectPath(ctx, -headW * 0.5, headTop, headW, headH, headR);
      ctx.lineWidth = sw * 0.55;
      ctx.stroke();
      ctx.restore();
    }

    // 表情人脸
    drawNeutralFace(ctx, headTop + headH * 0.54, headW, faceKind, theme, u, rig.face);

    // 情绪爆发符号（如 shock_back）
    if (rig.emotionBurst && rig.emotionBurst.intensity > 0.02) {
      const bx = (rig.emotionBurst.dx ?? 0.52) * headW * 1.38;
      const by = headTop + (rig.emotionBurst.dy ?? -0.24) * headH;
      drawStyleEmotionBurst(ctx, bx, by, rig.emotionBurst.intensity, theme, u);
    }

    ctx.restore(); // end head

    // 2e) 前景手臂与道具槽位（propSlot 可挂载至 rightHand / leftHand / bothHands / lap）
    if (rig.leftArm.layer === 'front') {
      drawArticulatedArm(ctx, lShoulderX, shoulderY, leftJoints.ex, leftJoints.ey, leftJoints.hx, leftJoints.hy, armR, theme, sw);
    }

    // 若道具位于双手之间（如 sit_read 捧书），先画道具再画前臂或双手夹持
    const propSlot = rig.propSlot;
    const renderPropAtSlot = () => {
      if (!propSlot) return;
      const anchor = propSlot.anchor || 'rightHand';
      let px = rightJoints.hx;
      let py = rightJoints.hy;
      if (anchor === 'leftHand') {
        px = leftJoints.hx;
        py = leftJoints.hy;
      } else if (anchor === 'bothHands') {
        px = (leftJoints.hx + rightJoints.hx) * 0.5;
        py = (leftJoints.hy + rightJoints.hy) * 0.5;
      } else if (anchor === 'lap') {
        px = torsoW * 0.42;
        py = -torsoH * 0.18;
      }
      px += (Number(propSlot.dx) || 0) * u;
      py += (Number(propSlot.dy) || 0) * u;
      const propScale = u * (Number(propSlot.scale) || 1.05);
      if (typeof propSlot.draw === 'function') {
        propSlot.draw(ctx, px, py, propScale, theme, t);
      } else if (propSlot.kind) {
        drawVectorProp(ctx, propSlot.kind, px, py, {
          theme,
          scale: propScale,
          t,
          rot: Number(propSlot.rot) || 0,
        });
      }
    };

    const propBehindRight = propSlot && propSlot.anchor === 'lap';
    if (propBehindRight) renderPropAtSlot();

    if (rig.rightArm.layer !== 'back') {
      drawArticulatedArm(ctx, rShoulderX, shoulderY, rightJoints.ex, rightJoints.ey, rightJoints.hx, rightJoints.hy, armR, theme, sw);
    }
    if (!propBehindRight) renderPropAtSlot();

    // 2f) 静态规范姿态专属装饰符号（当未由 acting 接管时保留原 7 态视觉辨识度）
    if (!rig.action) {
      if (pose === 'point') {
        ctx.save();
        ctx.translate(rightJoints.hx + armR * 1.9, rightJoints.hy);
        ctx.strokeStyle = theme.accentA;
        ctx.lineWidth = Math.max(2.6, sw * 0.95);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const ar = armR * 0.9;
        ctx.beginPath();
        ctx.moveTo(-ar * 0.4, -ar * 0.85);
        ctx.lineTo(ar * 0.65, 0);
        ctx.lineTo(-ar * 0.4, ar * 0.85);
        ctx.stroke();
        ctx.restore();
      } else if (pose === 'wave') {
        ctx.save();
        ctx.strokeStyle = theme.accentB;
        ctx.lineWidth = Math.max(2, sw * 0.68);
        ctx.lineCap = 'round';
        for (let i = 0; i < 2; i++) {
          const rr = armR * (1.7 + i * 0.75);
          ctx.beginPath();
          ctx.arc(rightJoints.hx + armR * 0.3, rightJoints.hy - armR * 0.2, rr, -Math.PI * 0.42, Math.PI * 0.08);
          ctx.stroke();
        }
        ctx.restore();
      } else if (pose === 'think') {
        ctx.save();
        ctx.fillStyle = theme.accentB;
        const dots = [
          {x: headW * 0.56, y: torsoTop - headH * 0.68, r: 4.2 * u},
          {x: headW * 0.68, y: torsoTop - headH * 0.85, r: 6.2 * u},
          {x: headW * 0.82, y: torsoTop - headH * 1.05, r: 8.6 * u},
        ];
        for (const d of dots) {
          ctx.beginPath();
          ctx.arc(d.x, d.y + Math.sin(t * 3 + d.r) * 2 * u, d.r, 0, TAU);
          ctx.fill();
          if (!isClay) {
            ctx.strokeStyle = theme.stroke;
            ctx.lineWidth = sw * 0.55;
            ctx.stroke();
          }
        }
        ctx.restore();
      } else if (pose === 'idea') {
        const pulse = 1 + 0.08 * Math.sin(t * 5.2 + seed);
        drawSparkStar(
          ctx,
          headW * 0.54,
          torsoTop - headH * 1.04,
          18 * u * pulse,
          theme.accentB === '#0138C4' ? theme.accentA : theme.accentB,
          isClay ? null : theme.stroke,
          sw * 0.6,
        );
        drawSparkStar(ctx, headW * 0.82, torsoTop - headH * 0.82, 9 * u * pulse, theme.accentA, null, 0);
      } else if (pose === 'approve') {
        const br = Math.max(12, 18 * u);
        const bx = rightJoints.hx + br * 0.4;
        const by = rightJoints.hy - br * 1.45;
        ctx.save();
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, TAU);
        ctx.fillStyle = theme.accentA;
        ctx.fill();
        if (!isClay) {
          ctx.strokeStyle = theme.stroke;
          ctx.lineWidth = sw * 0.7;
          ctx.stroke();
        }
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = Math.max(2.4, sw * 0.82);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(bx - br * 0.42, by + br * 0.02);
        ctx.lineTo(bx - br * 0.08, by + br * 0.36);
        ctx.lineTo(bx + br * 0.46, by - br * 0.32);
        ctx.stroke();
        ctx.restore();
      }
    }

    ctx.restore(); // end torso
    return {
      hipY,
      torsoTop,
      shoulderY,
      leftHand: {x: leftJoints.hx, y: hipY + leftJoints.hy},
      rightHand: {x: rightJoints.hx, y: hipY + rightJoints.hy},
    };
  }

  /**
   * 渲染 6 部位可独立驱动中性导览员（严格等比刚体、零 strokeText、零 fillText、零外部图片依赖）。
   * 支持可选 opts.acting（来自 character-acting.js 或自定义 6 部位关节参数）。
   */
  function drawNeutralCharacter(ctx, x, y, opts = {}) {
    if (!ctx) return {mode: 'neutral', drawn: false};
    const styleId = opts.styleId || 'os-pop-collage';
    const theme = getStyleTheme(styleId);
    const t = Number(opts.t) || 0;
    const st = stepT(t, theme.stepFps);
    const seed = Number(opts.seed) || 0;
    const acting = opts.acting && typeof opts.acting === 'object' ? opts.acting : null;
    const pose = resolveNeutralPose(
      opts.pose || opts.poseId || (acting && acting.pose),
      opts.poseCfg,
      opts,
    );
    const rig = buildDefaultRig(pose, st, seed, acting);
    const faceInput =
      opts.face ||
      (rig.face && rig.face.kind) ||
      (acting && acting.face) ||
      (pose === 'think' ? 'thinking' : (pose === 'idea' ? 'star' : 'happy'));
    const faceKind = resolveFaceKind(faceInput, st);
    const isPortrait = opts.mode === 'portrait-box';
    const isPeek = pose === 'peek' && !isPortrait;

    // 进场与显隐控制
    let enterS = 1;
    let enterA = 1;
    if (Number.isFinite(opts.enterAt)) {
      const dur = opts.enterDur ?? 0.34;
      const p = clamp((t - opts.enterAt) / Math.max(0.01, dur));
      if (p <= 0.005) return {mode: 'neutral', drawn: false, pose};
      enterS = lerp(0.86, 1, outBack(p, 1.35));
      enterA = clamp(p * 3);
    }
    const reveal = clamp(opts.reveal ?? 1, 0, 1);
    if (reveal <= 0.01) return {mode: 'neutral', drawn: false, pose};
    const alpha = (opts.a ?? opts.alpha ?? 1) * enterA * clamp(reveal * 1.5, 0, 1);
    if (alpha <= 0.01) return {mode: 'neutral', drawn: false, pose};

    // 严格等比刚体缩放
    const rigidScale = resolveRigidScale(opts) * enterS * lerp(0.88, 1, outCubic(reveal));
    const flipSign = acting && acting.flip !== undefined ? (acting.flip ? -1 : 1) : resolveFlipSign(opts);

    // 1) JRPG / 对话框半身头像模式
    if (isPortrait) {
      const size = Math.max(48, Number(opts.size || opts.h || 104));
      ctx.save();
      ctx.globalAlpha = (ctx.globalAlpha ?? 1) * alpha;
      ctx.beginPath();
      ctx.rect(x - size * 0.5, y - size * 0.5, size, size);
      ctx.clip();
      const bob = Math.sin(st * 4.2 + seed) * (theme.renderMode === 'pixel' ? 1.5 : 2.0);
      ctx.translate(x, y + size * 0.88 + bob);
      ctx.scale(flipSign * rigidScale, rigidScale);
      if (theme.renderMode === 'pixel') {
        ctx.imageSmoothingEnabled = false;
        drawPixelNeutralCharacter(ctx, size * 1.58, 'stand', faceKind, theme, st, rig);
      } else {
        drawVectorNeutralBody(ctx, size * 1.58, 'stand', faceKind, theme, st, seed, {isPeek: false, rig});
      }
      ctx.restore();
      return {mode: 'neutral', drawn: true, pose: 'portrait-box', styleId, scaleX: flipSign * rigidScale, scaleY: rigidScale};
    }

    // 2) 全身或探头模式
    const targetH = Math.max(76, Number(opts.h || 320));
    const hasActing = Boolean(acting);
    const hopAmp = hasActing
      ? 0
      : (opts.hopAmp ?? (opts.hopState ? 0 : (isPeek ? 2.8 : (theme.renderMode === 'pixel' ? 4.5 : 4.2))));
    const bobDy = Math.sin(st * 3.1 + seed) * hopAmp;
    const actDx = hasActing ? Number(acting.dx) || 0 : 0;
    const actDy = hasActing ? (Number(acting.dy) || 0) + (Number(acting.hopY) || 0) : 0;
    const swayTilt = hasActing
      ? ((Number(acting.tiltDeg) || 0) * Math.PI) / 180
      : ((Math.sin(st * 1.9 + seed) * (opts.swayDeg ?? 1.6) + (pose === 'think' ? -2.0 : (pose === 'point' ? 1.6 : 0))) * Math.PI) / 180;
    const tiltRad = swayTilt + (opts.r ?? 0);
    const popY = (1 - outCubic(reveal)) * (isPeek ? 24 : 14);

    const anchor = opts.anchor || (isPeek ? 'ledge' : 'foot');
    const baseY = anchor === 'center' ? y + targetH * 0.48 * rigidScale : y;
    const groundX = x + actDx;

    ctx.save();
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * alpha;

    // 接地阴影（起跳高度越高，地面投影同步收窄淡化，呈现真实空间关系）
    if (!isPeek && opts.shadow !== false) {
      const airLift = Math.max(0, -(bobDy + actDy));
      const shScale = clamp(1 - airLift / (targetH * 0.55), 0.35, 1.05);
      ctx.save();
      ctx.translate(groundX, baseY + 3);
      ctx.fillStyle = opts.shadowColor || theme.shadow;
      if (theme.renderMode === 'collage') {
        ctx.transform(1, 0, -0.45, 0.32, 16, 0);
        ctx.beginPath();
        ctx.ellipse(0, 0, targetH * 0.25 * rigidScale * shScale, targetH * 0.14 * rigidScale * shScale, 0, 0, TAU);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.ellipse(0, 0, targetH * 0.24 * rigidScale * shScale, Math.max(6, targetH * 0.044 * rigidScale * shScale), 0, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.translate(groundX, baseY + bobDy + actDy + popY);
    ctx.rotate(tiltRad);
    // 硬红线：严格等比刚体缩放 |sx| === |sy|
    ctx.scale(flipSign * rigidScale, rigidScale);

    let joints = null;
    if (theme.renderMode === 'pixel') {
      ctx.imageSmoothingEnabled = false;
      drawPixelNeutralCharacter(ctx, targetH, pose, faceKind, theme, st, rig);
    } else {
      joints = drawVectorNeutralBody(ctx, targetH, pose, faceKind, theme, st, seed, {isPeek, rig});
    }

    ctx.restore();
    return {
      mode: 'neutral',
      drawn: true,
      pose,
      styleId,
      scaleX: flipSign * rigidScale,
      scaleY: rigidScale,
      parts: RIG_PARTS,
      joints,
    };
  }

  /**
   * 绘制用户自有角色图片（ip/custom/<pose>.png 或 ip/custom/stand.png）。
   * 严格等比刚体缩放；无有效图片时自动安全回退到 drawNeutralCharacter（绝不裂图、绝不回退芽仔）。
   */
  function drawCustomCharacter(ctx, img, poseCfg, x, y, opts = {}) {
    const iw = img && (img.naturalWidth || img.width);
    const ih = img && (img.naturalHeight || img.height);
    if (!img || !(iw > 0 && ih > 0)) {
      return drawNeutralCharacter(ctx, x, y, {...opts, poseCfg});
    }
    const styleId = opts.styleId || 'os-pop-collage';
    const theme = getStyleTheme(styleId);
    const t = Number(opts.t) || 0;
    const st = stepT(t, theme.stepFps);
    const seed = Number(opts.seed) || 0;
    const pose = resolveNeutralPose(opts.pose || opts.poseId, poseCfg, opts);
    const isPortrait = opts.mode === 'portrait-box';
    const isPeek = pose === 'peek' && !isPortrait;

    let enterS = 1;
    let enterA = 1;
    if (Number.isFinite(opts.enterAt)) {
      const dur = opts.enterDur ?? 0.34;
      const p = clamp((t - opts.enterAt) / Math.max(0.01, dur));
      if (p <= 0.005) return {mode: 'custom', drawn: false, pose};
      enterS = lerp(0.86, 1, outBack(p, 1.35));
      enterA = clamp(p * 3);
    }
    const reveal = clamp(opts.reveal ?? 1, 0, 1);
    if (reveal <= 0.01) return {mode: 'custom', drawn: false, pose};
    const alpha = (opts.a ?? opts.alpha ?? 1) * enterA * clamp(reveal * 1.5, 0, 1);
    if (alpha <= 0.01) return {mode: 'custom', drawn: false, pose};

    const rigidScale = resolveRigidScale(opts) * enterS * lerp(0.88, 1, outCubic(reveal));
    const flipSign = resolveFlipSign(opts);

    if (isPortrait) {
      const size = Math.max(48, Number(opts.size || opts.h || 104));
      const cropH = Math.min(ih, Math.round(ih * 0.65));
      const cropW = Math.min(iw, cropH);
      const cropX = Math.max(0, Math.round((iw - cropW) * 0.5));
      const k = Math.min(size / cropW, size / cropH) * rigidScale;
      ctx.save();
      ctx.globalAlpha = (ctx.globalAlpha ?? 1) * alpha;
      ctx.beginPath();
      ctx.rect(x - size * 0.5, y - size * 0.5, size, size);
      ctx.clip();
      ctx.translate(x, y);
      ctx.scale(flipSign * k, k);
      ctx.drawImage(img, cropX, 0, cropW, cropH, -cropW * 0.5, -cropH * 0.5, cropW, cropH);
      ctx.restore();
      return {mode: 'custom', drawn: true, pose: 'portrait-box', styleId, scaleX: flipSign * k, scaleY: k};
    }

    const targetH = Math.max(76, Number(opts.h || 320));
    const k = (targetH / ih) * rigidScale;
    const drawW = iw;
    const drawH = ih;
    const bobDy = Math.sin(st * 3.0 + seed) * (isPeek ? 2.5 : 4.2);
    const tiltRad = ((Math.sin(st * 1.8 + seed) * (opts.swayDeg ?? 1.5)) * Math.PI) / 180 + (opts.r ?? 0);
    const anchor = opts.anchor || (isPeek ? 'ledge' : 'foot');
    const ax = drawW * 0.5;
    const ay = anchor === 'center' ? drawH * 0.5 : (isPeek ? drawH * 0.88 : drawH * 0.96);

    ctx.save();
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * alpha;
    if (!isPeek && opts.shadow !== false) {
      const baseY = anchor === 'center' ? y + targetH * 0.46 * rigidScale : y;
      ctx.save();
      ctx.translate(x, baseY + 3);
      ctx.fillStyle = opts.shadowColor || theme.shadow;
      ctx.beginPath();
      ctx.ellipse(0, 0, targetH * 0.24 * rigidScale, Math.max(6, targetH * 0.044 * rigidScale), 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    ctx.translate(x, y + bobDy);
    ctx.rotate(tiltRad);
    ctx.scale(flipSign * k, k);
    ctx.drawImage(img, -ax, -ay, drawW, drawH);
    ctx.restore();
    return {mode: 'custom', drawn: true, pose, styleId, scaleX: flipSign * k, scaleY: k};
  }

  /**
   * 统一角色绘制分流器（供全部 10 套引擎 drawYazaiSprite / stage.character 调用）：
   *   - 'none'    → 返回 {handled: true, drawn: false, mode: 'none'}
   *   - 'neutral' → 渲染 6 部位可驱动中性导览员，返回 {handled: true, ...}
   *   - 'custom'  → 渲染用户自有图片（无图安全回退 neutral），返回 {handled: true, ...}
   *   - 'yazai'   → 返回 {handled: false, mode: 'yazai'}，交由引擎原有芽仔逻辑渲染
   */
  function dispatchCharacterDraw(ctx, img, poseCfg, x, y, opts = {}, styleId = 'os-pop-collage') {
    const mode = resolveCharacterMode({
      characterMode: opts.characterMode ?? opts.character,
      fallbackMode: DEFAULT_CHARACTER_MODE,
      strict: false,
    });
    if (mode === 'none') {
      return {handled: true, drawn: false, mode: 'none', styleId};
    }
    if (mode === 'neutral') {
      const res = drawNeutralCharacter(ctx, x, y, {...opts, poseCfg, styleId});
      return {handled: true, ...res};
    }
    if (mode === 'custom') {
      const res = drawCustomCharacter(ctx, img, poseCfg, x, y, {...opts, styleId});
      return {handled: true, ...res};
    }
    return {handled: false, mode: 'yazai', styleId};
  }

  /**
   * 安全加载角色图片资产（供全部 10 套 template.html 统一使用）：
   *   - none / neutral 模式：0 网络/文件请求，直接返回空表（杜绝 404 与裂图）
   *   - custom 模式：按 poseId → 规范姿势名 → stand.png 顺序加载 ip/custom/*.png；若全无则自动安全降级为 neutral
   *   - yazai 模式：按 manifest 加载 ip/yazai/*.png；若 0 张成功加载（如已剔除芽仔资产的公开包）则自动安全降级为 neutral
   */
  async function loadCharacterAssets({
    mode = DEFAULT_CHARACTER_MODE,
    baseDir = 'ip/yazai',
    customBaseDir = 'ip/custom',
    usedPoses = ['stand'],
    manifest = null,
    loadImage,
    missingYazaiFallback = 'neutral',
  } = {}) {
    const resolvedMode = normalizeCharacterMode(mode, {strict: false, fallback: DEFAULT_CHARACTER_MODE});
    const imgs = {};
    if (resolvedMode === 'none' || resolvedMode === 'neutral' || typeof loadImage !== 'function') {
      return {mode: resolvedMode, effectiveMode: resolvedMode, imgs, loadedCount: 0};
    }

    const poseList = Array.isArray(usedPoses) && usedPoses.length ? usedPoses : ['stand'];

    if (resolvedMode === 'custom') {
      const dir = String(customBaseDir || 'ip/custom').replace(/\/+$/, '');
      let standImg = null;
      try {
        standImg = await loadImage(`${dir}/stand.png`);
        imgs.stand = standImg;
      } catch {
        /* 可选单图 stand.png */
      }
      let loaded = standImg ? 1 : 0;
      await Promise.all(poseList.map(async (poseId) => {
        if (poseId === 'stand' && standImg) return;
        const canonical = resolveNeutralPose(poseId);
        const candidates = [...new Set([`${dir}/${poseId}.png`, `${dir}/${canonical}.png`])];
        for (const src of candidates) {
          try {
            imgs[poseId] = await loadImage(src);
            loaded++;
            return;
          } catch {
            /* 尝试下一个候选名 */
          }
        }
        if (standImg) imgs[poseId] = standImg;
      }));
      return {
        mode: resolvedMode,
        effectiveMode: loaded > 0 ? 'custom' : 'neutral',
        imgs,
        loadedCount: loaded,
      };
    }

    // yazai 模式
    const dir = String(baseDir || 'ip/yazai').replace(/\/+$/, '');
    const poses = (manifest && manifest.poses) || {};
    let loaded = 0;
    await Promise.all(poseList.map(async (poseId) => {
      const cfg = poses[poseId];
      if (!cfg || !cfg.src) return;
      const src = /^(data:|https?:|file:|\/)/i.test(cfg.src) ? cfg.src : `${dir}/${cfg.src}`;
      try {
        imgs[poseId] = await loadImage(src);
        loaded++;
      } catch {
        /* 缺失时稍后统一安全降级 */
      }
    }));

    return {
      mode: resolvedMode,
      effectiveMode: loaded > 0 ? 'yazai' : normalizeCharacterMode(missingYazaiFallback, {strict: false, fallback: 'neutral'}),
      imgs,
      loadedCount: loaded,
    };
  }

  /** 根据当前角色模式返回不泄露“芽仔”品牌名的安全标签文案。 */
  function characterLabel(mode, {yazai = '芽仔', neutral = '导览', custom = '角色', none = '要点'} = {}) {
    const m = normalizeCharacterMode(mode, {strict: false, fallback: DEFAULT_CHARACTER_MODE});
    if (m === 'yazai') return yazai;
    if (m === 'none') return none;
    if (m === 'custom') return custom;
    return neutral;
  }

  const api = Object.freeze({
    CHARACTER_MODES,
    PUBLIC_CHARACTER_MODES,
    DEFAULT_CHARACTER_MODE,
    CANONICAL_POSES,
    RIG_PARTS,
    BUILTIN_PROPS,
    POSE_MAP,
    STYLE_THEMES,
    getStyleTheme,
    normalizeCharacterMode,
    resolveCharacterMode,
    resolveNeutralPose,
    resolveFaceKind,
    resolveRigidScale,
    drawVectorProp,
    drawStyleEmotionBurst,
    drawNeutralCharacter,
    drawCustomCharacter,
    dispatchCharacterDraw,
    loadCharacterAssets,
    characterLabel,
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.JACKY_CHARACTER_SLOT = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
