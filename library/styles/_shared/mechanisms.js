/* 科普可视化物理机制原语库（library/styles/_shared/mechanisms.js）
 *
 * 打破「全员贴文字卡片」模板感，提供 6 大可换肤物理机制可视化组件：
 *   1. drawFlowPipeline(ctx, rect, t, opts)   : 管道输送与节点过滤
 *   2. drawBalanceScale(ctx, rect, t, opts)   : 物理天平称重（阻尼弹簧倾角 + 筹码落盘）
 *   3. drawGearSystem(ctx, rect, t, opts)     : 咬合齿轮传动（按节圆齿数比精确反向啮合）
 *   4. drawLayeredExplode(ctx, rect, t, opts) : 等轴测分层剖析 / 爆炸图
 *   5. drawSignalNetwork(ctx, rect, t, opts)  : 网络脉冲传播图（发光脉冲 + 节点波纹）
 *   6. drawDominoChain(ctx, rect, t, opts)    : 多米诺连锁推倒（物理级联倾倒 + 碰撞火花）
 *
 * 工程红线：
 *   - 零外部依赖，挂载 window.JACKY_MECHANISMS 并兼容 Node require
 *   - 零 ctx.strokeText、零 Math.random()、严格跨序 seek(t) 像素级确定性
 *   - 所有绘制严格约束在 rect 安全区内，支持全部 10 套风格自动换肤与自定义 theme 对象
 */
(function (root) {
  'use strict';

  const TAU = Math.PI * 2;
  const MECHANISM_KINDS = Object.freeze([
    'flow_pipeline',
    'balance_scale',
    'gear_system',
    'layered_explode',
    'signal_network',
    'domino_chain',
  ]);

  const DEFAULT_FONT_STACK = '"Alibaba PuHuiTi", "Alibaba-PuHuiTi-Bold", "Noto Sans SC", sans-serif';

  /** 10 套一等风格的机制可视化主题配色与线风预设。 */
  const STYLE_THEME_PRESETS = Object.freeze({
    'paper-blue-sketch': Object.freeze({
      id: 'paper-blue-sketch',
      paper: '#F8F7F2',
      surface: '#FFFFFF',
      surfaceAlt: '#DCE6FF',
      ink: '#0138C4',
      text: '#111B33',
      muted: '#7B8499',
      accentA: '#F26419',
      accentB: '#0138C4',
      accentC: '#2D8A68',
      strokeWidth: 3.0,
      lineStyle: 'sketch',
    }),
    'retro-papercut': Object.freeze({
      id: 'retro-papercut',
      paper: '#F5EFE4',
      surface: '#FBF7F0',
      surfaceAlt: '#E7DCCB',
      ink: '#1B4332',
      text: '#1C1917',
      muted: '#665B50',
      accentA: '#C84B31',
      accentB: '#1F6F78',
      accentC: '#E2A03F',
      strokeWidth: 2.8,
      lineStyle: 'papercut',
    }),
    'surreal-collage': Object.freeze({
      id: 'surreal-collage',
      paper: '#EFECE6',
      surface: '#FAF8F3',
      surfaceAlt: '#E4DFD4',
      ink: '#161925',
      text: '#161925',
      muted: '#53586B',
      accentA: '#2940D3',
      accentB: '#D93860',
      accentC: '#E6C229',
      strokeWidth: 2.8,
      lineStyle: 'editorial',
    }),
    'os-pop-collage': Object.freeze({
      id: 'os-pop-collage',
      paper: '#F5F7FB',
      surface: '#FFFFFF',
      surfaceAlt: '#EBF1FA',
      ink: '#11141C',
      text: '#11141C',
      muted: '#647087',
      accentA: '#007AFF',
      accentB: '#FF6B2B',
      accentC: '#16A34A',
      strokeWidth: 2.6,
      lineStyle: 'modern',
    }),
    'pixel-rpg-quest': Object.freeze({
      id: 'pixel-rpg-quest',
      paper: '#1B2542',
      surface: '#26345C',
      surfaceAlt: '#324476',
      ink: '#F6F2E4',
      text: '#F6F2E4',
      muted: '#9FB0D8',
      accentA: '#FFD15C',
      accentB: '#5CE6FF',
      accentC: '#FF7E6B',
      strokeWidth: 3.0,
      lineStyle: 'pixel',
    }),
    'little-prince-watercolor': Object.freeze({
      id: 'little-prince-watercolor',
      paper: '#1E2740',
      surface: '#F7EEDB',
      surfaceAlt: '#E9D9B8',
      ink: '#5A4032',
      text: '#F7EEDB',
      muted: '#C8B89E',
      accentA: '#E6B555',
      accentB: '#D96B4B',
      accentC: '#79A7A2',
      strokeWidth: 2.4,
      lineStyle: 'watercolor',
    }),
    'manga-halftone': Object.freeze({
      id: 'manga-halftone',
      paper: '#F8F6F0',
      surface: '#FFFFFF',
      surfaceAlt: '#E6E2D8',
      ink: '#111318',
      text: '#111318',
      muted: '#545863',
      accentA: '#E63946',
      accentB: '#111318',
      accentC: '#FFD166',
      strokeWidth: 3.8,
      lineStyle: 'manga',
    }),
    'neo-ink-editorial': Object.freeze({
      id: 'neo-ink-editorial',
      paper: '#F6F1E5',
      surface: '#FAF7F0',
      surfaceAlt: '#EBE4D4',
      ink: '#1F1E1C',
      text: '#1F1E1C',
      muted: '#6E695E',
      accentA: '#B83227',
      accentB: '#6B8568',
      accentC: '#8A6D3B',
      strokeWidth: 2.3,
      lineStyle: 'ink',
    }),
    'clay-miniature': Object.freeze({
      id: 'clay-miniature',
      paper: '#F7EFE4',
      surface: '#FCF8F1',
      surfaceAlt: '#ECE0CE',
      ink: '#5E4B3B',
      text: '#3A3028',
      muted: '#867361',
      accentA: '#E16A4C',
      accentB: '#7EA06B',
      accentC: '#D69E4E',
      strokeWidth: 2.4,
      lineStyle: 'clay',
    }),
    'plush-wool-felt': Object.freeze({
      id: 'plush-wool-felt',
      paper: '#F2E8D8',
      surface: '#FAF3E7',
      surfaceAlt: '#E6D7BE',
      ink: '#3D2B22',
      text: '#2B1F19',
      muted: '#7B6352',
      accentA: '#1D4ED8',
      accentB: '#C4925E',
      accentC: '#D65A47',
      strokeWidth: 2.8,
      lineStyle: 'plush',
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

  function inQuad(t) {
    const k = clamp(t);
    return k * k;
  }

  function inOutCubic(t) {
    const k = clamp(t);
    return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
  }

  function hsh(n) {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return x - Math.floor(x);
  }

  function normalizeRect(rect) {
    if (!rect || typeof rect !== 'object') return null;
    const x = Number(rect.x) || 0;
    const y = Number(rect.y) || 0;
    const w = Number(rect.w ?? rect.width) || 0;
    const h = Number(rect.h ?? rect.height) || 0;
    if (!(w > 8 && h > 8)) return null;
    return {x, y, w, h};
  }

  function resolveTheme(opts = {}) {
    const o = opts && typeof opts === 'object' ? opts : {};
    if (typeof o.theme === 'string') {
      return {...(STYLE_THEME_PRESETS[o.theme] || STYLE_THEME_PRESETS['os-pop-collage'])};
    }
    const styleKey = o.styleId || o.style;
    const base = STYLE_THEME_PRESETS[styleKey] || STYLE_THEME_PRESETS['os-pop-collage'];
    if (o.theme && typeof o.theme === 'object') {
      return {...base, ...o.theme};
    }
    return {...base};
  }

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

  /** 高对比度胶囊短标签（纯 fillText，严禁 strokeText）。 */
  function drawPillLabel(ctx, cx, cy, text, theme, opts = {}) {
    const label = String(text || '').trim();
    if (!label) return;
    const fontSize = Math.max(12, Math.round(Number(opts.fontSize) || 16));
    const fontFamily = opts.fontFamily || theme.fontFamily || DEFAULT_FONT_STACK;
    const padX = opts.padX ?? Math.round(fontSize * 0.65);
    const padY = opts.padY ?? Math.round(fontSize * 0.34);
    const fill = opts.fill || theme.surface;
    const textColor = opts.textColor || theme.text;
    const stroke = opts.stroke || theme.ink;

    ctx.save();
    ctx.font = `700 ${fontSize}px ${fontFamily}`;
    const measured = typeof ctx.measureText === 'function' ? ctx.measureText(label).width : label.length * fontSize;
    const bw = Math.max(fontSize * 2.2, measured + padX * 2);
    const bh = fontSize + padY * 2;
    const bx = cx - bw * 0.5;
    const by = cy - bh * 0.5;

    roundedRectPath(ctx, bx, by, bw, bh, bh * 0.48);
    ctx.fillStyle = fill;
    ctx.fill();
    if (opts.border !== false) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = Math.max(1.4, (theme.strokeWidth || 2.6) * 0.62);
      ctx.stroke();
    }
    ctx.fillStyle = textColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, cy + 0.5);
    ctx.restore();
  }

  /** 绘制简洁方向箭头（纯矢量）。 */
  function drawArrowHead(ctx, x, y, angle, size, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(size * 0.55, 0);
    ctx.lineTo(-size * 0.5, -size * 0.48);
    ctx.lineTo(-size * 0.25, 0);
    ctx.lineTo(-size * 0.5, size * 0.48);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }

  /* ============================================================================
   * 1. drawFlowPipeline(ctx, rect, t, opts) — 管道输送与节点过滤
   * ============================================================================ */
  function drawFlowPipeline(ctx, rect, t = 0, opts = {}) {
    const r = normalizeRect(rect);
    if (!ctx || !r) return null;
    const theme = resolveTheme(opts);
    const time = Number(t) || 0;
    const padX = r.w * 0.06;
    const padY = r.h * 0.1;
    const innerX = r.x + padX;
    const innerY = r.y + padY;
    const innerW = r.w - padX * 2;
    const innerH = r.h - padY * 2;
    const cy = innerY + innerH * 0.52;
    const sw = Math.max(1.8, theme.strokeWidth * Math.min(1.2, r.w / 520));
    const pipeR = Math.max(10, Math.min(20, innerH * 0.095));
    const fontSize = Math.max(12, Math.min(18, Math.round(innerH * 0.068)));

    const inputX = innerX + innerW * 0.10;
    const gateX = innerX + innerW * 0.46;
    const splitX = innerX + innerW * 0.62;
    const outX = innerX + innerW * 0.89;
    const topOutY = innerY + innerH * 0.26;
    const botOutY = innerY + innerH * 0.78;

    const labels = {
      input: opts.inputLabel ?? '输入流',
      gate: opts.gateLabel ?? '过滤闸',
      pass: opts.passLabel ?? '有效输出',
      drop: opts.dropLabel ?? '噪声分流',
    };

    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.w, r.h);
    ctx.clip();

    // 管道外壳与内槽绘制辅助
    const drawPipeCurve = (x1, y1, cx1, cy1, cx2, cy2, x2, y2, innerColor) => {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.bezierCurveTo(cx1, cy1, cx2, cy2, x2, y2);
      ctx.strokeStyle = theme.ink;
      ctx.lineWidth = pipeR * 2 + sw * 1.9;
      ctx.stroke();

      ctx.strokeStyle = innerColor;
      ctx.lineWidth = pipeR * 2;
      ctx.stroke();

      // 中心流动虚线导引
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = Math.max(1.5, sw * 0.55);
      if (typeof ctx.setLineDash === 'function') ctx.setLineDash([8, 10]);
      ctx.stroke();
      if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
      ctx.restore();
    };

    // 主输入管
    drawPipeCurve(inputX, cy, inputX + innerW * 0.16, cy, gateX - innerW * 0.12, cy, splitX, cy, theme.surfaceAlt);
    // 上分流（通过支路）
    drawPipeCurve(splitX, cy, splitX + innerW * 0.10, cy, outX - innerW * 0.12, topOutY, outX, topOutY, theme.surfaceAlt);
    // 下分流（拦截支路）
    drawPipeCurve(splitX, cy, splitX + innerW * 0.10, cy, outX - innerW * 0.12, botOutY, outX, botOutY, theme.surfaceAlt);

    // 确定性贝塞尔插值求管道上粒子位置
    const cubicPt = (p0, p1, p2, p3, u) => {
      const m = 1 - u;
      return {
        x: m * m * m * p0.x + 3 * m * m * u * p1.x + 3 * m * u * u * p2.x + u * u * u * p3.x,
        y: m * m * m * p0.y + 3 * m * m * u * p1.y + 3 * m * u * u * p2.y + u * u * u * p3.y,
      };
    };

    const packetCount = Math.max(6, Math.min(14, Number(opts.packetCount) || 10));
    const speed = Number(opts.speed) || 0.34;
    let activePackets = 0;

    for (let i = 0; i < packetCount; i++) {
      const rawU = ((time * speed + i / packetCount) % 1 + 1) % 1;
      const isPass = i % 3 !== 2; // 2/3 通过，1/3 分流过滤
      let pt;
      let col;
      let rad = pipeR * 0.52;

      if (rawU < 0.54) {
        const u = rawU / 0.54;
        pt = {x: lerp(inputX, splitX, u), y: cy + Math.sin(u * TAU * 2 + i) * pipeR * 0.18};
        col = u > 0.72 ? (isPass ? theme.accentA : theme.muted) : (isPass ? theme.accentB : theme.muted);
      } else {
        const u = (rawU - 0.54) / 0.46;
        const targetY = isPass ? topOutY : botOutY;
        pt = cubicPt(
          {x: splitX, y: cy},
          {x: splitX + innerW * 0.10, y: cy},
          {x: outX - innerW * 0.12, y: targetY},
          {x: outX, y: targetY},
          u,
        );
        col = isPass ? theme.accentA : theme.muted;
        rad = isPass ? pipeR * 0.58 : pipeR * 0.44;
      }

      // 粒子主体（通过项画圆形光点，过滤项画菱形区分）
      ctx.save();
      ctx.translate(pt.x, pt.y);
      ctx.fillStyle = col;
      if (isPass) {
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, TAU);
        ctx.fill();
      } else {
        ctx.rotate(Math.PI * 0.25);
        roundedRectPath(ctx, -rad * 0.85, -rad * 0.85, rad * 1.7, rad * 1.7, 2);
        ctx.fill();
      }
      ctx.strokeStyle = theme.ink;
      ctx.lineWidth = Math.max(1.3, sw * 0.58);
      ctx.stroke();
      ctx.restore();
      activePackets++;
    }

    // 中央过滤加工闸门
    const gateW = Math.max(54, innerW * 0.145);
    const gateH = Math.max(70, innerH * 0.42);
    const gatePulse = 0.5 + 0.5 * Math.sin(time * 5.2);
    roundedRectPath(ctx, gateX - gateW * 0.5, cy - gateH * 0.5, gateW, gateH, 12);
    ctx.fillStyle = theme.surface;
    ctx.fill();
    ctx.strokeStyle = theme.ink;
    ctx.lineWidth = sw * 1.08;
    ctx.stroke();

    // 闸门顶部状态灯条与内部滤网竖栏
    roundedRectPath(ctx, gateX - gateW * 0.34, cy - gateH * 0.36, gateW * 0.68, gateH * 0.14, 4);
    ctx.fillStyle = theme.accentA;
    ctx.fill();
    ctx.strokeStyle = theme.accentB;
    ctx.lineWidth = Math.max(2, sw * 0.78);
    ctx.lineCap = 'round';
    for (let k = -1; k <= 1; k++) {
      const bx = gateX + k * gateW * 0.2;
      const shift = Math.sin(time * 4.5 + k * 1.4) * gateH * 0.06;
      ctx.beginPath();
      ctx.moveTo(bx, cy - gateH * 0.1 + shift);
      ctx.lineTo(bx, cy + gateH * 0.3 + shift);
      ctx.stroke();
    }

    // 输入与双输出端圆节点 + 箭头
    const drawTerminal = (nx, ny, fill, ringColor) => {
      const nr = pipeR * 1.05;
      ctx.beginPath();
      ctx.arc(nx, ny, nr, 0, TAU);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = ringColor;
      ctx.lineWidth = sw;
      ctx.stroke();
    };
    drawTerminal(inputX, cy, theme.accentB, theme.ink);
    drawTerminal(outX, topOutY, theme.accentA, theme.ink);
    drawTerminal(outX, botOutY, theme.surfaceAlt, theme.ink);
    drawArrowHead(ctx, outX - pipeR * 2.1, topOutY, 0, pipeR * 0.9, theme.accentA);
    drawArrowHead(ctx, outX - pipeR * 2.1, botOutY, 0, pipeR * 0.8, theme.muted);

    // 极短锚点标签
    drawPillLabel(ctx, inputX, cy + gateH * 0.44, labels.input, theme, {fontSize});
    drawPillLabel(ctx, gateX, cy - gateH * 0.5 - fontSize * 0.95, labels.gate, theme, {
      fontSize,
      fill: theme.accentA,
      textColor: '#FFFFFF',
    });
    drawPillLabel(ctx, outX - innerW * 0.02, topOutY - pipeR * 1.95, labels.pass, theme, {fontSize});
    drawPillLabel(ctx, outX - innerW * 0.02, botOutY + pipeR * 1.95, labels.drop, theme, {fontSize});

    ctx.restore();
    return {
      kind: 'flow_pipeline',
      rect: r,
      activePackets,
      gatePulse,
      branches: [labels.pass, labels.drop],
    };
  }

  /* ============================================================================
   * 2. drawBalanceScale(ctx, rect, t, opts) — 物理天平称重
   * ============================================================================ */
  function drawBalanceScale(ctx, rect, t = 0, opts = {}) {
    const r = normalizeRect(rect);
    if (!ctx || !r) return null;
    const theme = resolveTheme(opts);
    const time = Number(t) || 0;
    const sw = Math.max(1.8, theme.strokeWidth * Math.min(1.2, r.w / 520));
    const fontSize = Math.max(12, Math.min(18, Math.round(r.h * 0.064)));

    const cx = r.x + r.w * 0.5;
    const baseY = r.y + r.h * 0.87;
    const fulcrumY = r.y + r.h * 0.38;
    const beamHalf = r.w * 0.31;
    const ropeLen = r.h * 0.23;
    const panW = Math.max(76, r.w * 0.22);

    const leftTarget = Number.isFinite(Number(opts.leftWeight)) ? Number(opts.leftWeight) : 2;
    const rightTarget = Number.isFinite(Number(opts.rightWeight)) ? Number(opts.rightWeight) : 5;
    const leftChipsCount = Math.max(1, Math.min(6, Math.round(leftTarget)));
    const rightChipsCount = Math.max(1, Math.min(6, Math.round(rightTarget)));

    // 随时间陆续落盘并驱动阻尼弹簧横梁倾斜（跨序 seek 完全确定性）
    const evalChipProgress = (idx, startT) => clamp((time - (startT + idx * 0.22)) / 0.32, 0, 1);
    let leftEff = 0;
    let rightEff = 0;
    for (let i = 0; i < leftChipsCount; i++) leftEff += outCubic(evalChipProgress(i, 0.05));
    for (let i = 0; i < rightChipsCount; i++) rightEff += outCubic(evalChipProgress(i, 0.25));

    const maxTiltRad = (19 * Math.PI) / 180;
    const diff = rightEff - leftEff;
    const targetAng = clamp(diff / Math.max(3.5, Math.max(leftChipsCount, rightChipsCount)), -1, 1) * maxTiltRad;
    const settleAge = Math.max(0, time - 0.35);
    const springOsc = Math.exp(-2.8 * settleAge) * Math.sin(settleAge * 9.5) * 0.14;
    const ambientMicro = Math.sin(time * 2.1) * 0.018;
    const beamAngle = clamp(targetAng + springOsc + ambientMicro, -maxTiltRad * 1.15, maxTiltRad * 1.15);

    const lx = cx - Math.cos(beamAngle) * beamHalf;
    const ly = fulcrumY - Math.sin(beamAngle) * beamHalf;
    const rx = cx + Math.cos(beamAngle) * beamHalf;
    const ry = fulcrumY + Math.sin(beamAngle) * beamHalf;

    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.w, r.h);
    ctx.clip();

    // 底座与中心立柱
    const baseW = r.w * 0.36;
    roundedRectPath(ctx, cx - baseW * 0.5, baseY - 14, baseW, 18, 9);
    ctx.fillStyle = theme.surfaceAlt;
    ctx.fill();
    ctx.strokeStyle = theme.ink;
    ctx.lineWidth = sw;
    ctx.stroke();

    // 三角支撑立柱
    ctx.beginPath();
    ctx.moveTo(cx - 18, baseY - 14);
    ctx.lineTo(cx - 8, fulcrumY);
    ctx.lineTo(cx + 8, fulcrumY);
    ctx.lineTo(cx + 18, baseY - 14);
    ctx.closePath();
    ctx.fillStyle = theme.surface;
    ctx.fill();
    ctx.stroke();

    // 支点刻度弧
    ctx.save();
    ctx.strokeStyle = theme.muted;
    ctx.lineWidth = Math.max(1.5, sw * 0.65);
    ctx.beginPath();
    ctx.arc(cx, fulcrumY, r.h * 0.13, -Math.PI * 0.72, -Math.PI * 0.28);
    ctx.stroke();
    // 指针
    ctx.save();
    ctx.translate(cx, fulcrumY);
    ctx.rotate(beamAngle);
    ctx.strokeStyle = theme.accentA;
    ctx.lineWidth = sw * 0.95;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -r.h * 0.14);
    ctx.stroke();
    ctx.restore();
    ctx.restore();

    // 倾斜横梁
    ctx.save();
    ctx.translate(cx, fulcrumY);
    ctx.rotate(beamAngle);
    roundedRectPath(ctx, -beamHalf - 8, -7, beamHalf * 2 + 16, 14, 7);
    ctx.fillStyle = theme.ink;
    ctx.fill();
    roundedRectPath(ctx, -beamHalf - 4, -4, beamHalf * 2 + 8, 8, 4);
    ctx.fillStyle = theme.surface;
    ctx.fill();
    ctx.restore();

    // 支点铆钉
    ctx.beginPath();
    ctx.arc(cx, fulcrumY, 11, 0, TAU);
    ctx.fillStyle = theme.accentA;
    ctx.fill();
    ctx.strokeStyle = theme.ink;
    ctx.lineWidth = sw * 0.9;
    ctx.stroke();

    // 绘制左右吊盘与落入筹码
    const drawPan = (px, py, count, startT, chipColor, labelText) => {
      const panY = py + ropeLen;
      // 悬绳（双斜拉细线）
      ctx.strokeStyle = theme.ink;
      ctx.lineWidth = Math.max(1.5, sw * 0.68);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px - panW * 0.42, panY);
      ctx.moveTo(px, py);
      ctx.lineTo(px + panW * 0.42, panY);
      ctx.stroke();

      // 盘上堆叠筹码块（自上落入动画，宽度留足悬绳三角呼吸空间）
      const chipW = panW * 0.54;
      const chipH = Math.max(10, Math.min(15, r.h * 0.042));
      for (let i = 0; i < count; i++) {
        const cp = evalChipProgress(i, startT);
        if (cp <= 0.01) continue;
        const dropY = (1 - outCubic(cp)) * (-r.h * 0.16);
        const cyChip = panY - (i + 1) * (chipH + 2) + dropY;
        const wobbleX = ((i % 2 === 0 ? -1 : 1) * 3);
        ctx.save();
        ctx.globalAlpha = (ctx.globalAlpha ?? 1) * clamp(cp * 2.5, 0, 1);
        roundedRectPath(ctx, px - chipW * 0.5 + wobbleX, cyChip, chipW, chipH, 4);
        ctx.fillStyle = chipColor;
        ctx.fill();
        ctx.strokeStyle = theme.ink;
        ctx.lineWidth = Math.max(1.3, sw * 0.65);
        ctx.stroke();
        ctx.restore();
      }

      // 弧形托盘
      ctx.beginPath();
      ctx.moveTo(px - panW * 0.5, panY);
      ctx.lineTo(px + panW * 0.5, panY);
      ctx.quadraticCurveTo(px + panW * 0.42, panY + 18, px, panY + 20);
      ctx.quadraticCurveTo(px - panW * 0.42, panY + 18, px - panW * 0.5, panY);
      ctx.closePath();
      ctx.fillStyle = theme.surface;
      ctx.fill();
      ctx.strokeStyle = theme.ink;
      ctx.lineWidth = sw;
      ctx.stroke();

      drawPillLabel(ctx, px, Math.min(r.y + r.h - fontSize * 1.15, panY + 38), labelText, theme, {fontSize});
    };

    drawPan(lx, ly, leftChipsCount, 0.05, theme.accentB, opts.leftLabel ?? '投入成本');
    drawPan(rx, ry, rightChipsCount, 0.25, theme.accentA, opts.rightLabel ?? '复利回报');

    ctx.restore();
    return {
      kind: 'balance_scale',
      rect: r,
      beamAngleDeg: Number(((beamAngle * 180) / Math.PI).toFixed(2)),
      leftWeight: Number(leftEff.toFixed(2)),
      rightWeight: Number(rightEff.toFixed(2)),
      tiltRatio: Number((beamAngle / maxTiltRad).toFixed(3)),
    };
  }

  /* ============================================================================
   * 3. drawGearSystem(ctx, rect, t, opts) — 咬合齿轮传动
   * ============================================================================ */
  function drawGearPath(ctx, cx, cy, teeth, pitchR, rot) {
    const addendum = pitchR * 0.145;
    const dedendum = pitchR * 0.14;
    const outerR = pitchR + addendum;
    const rootR = Math.max(pitchR * 0.45, pitchR - dedendum);
    const step = TAU / teeth;

    ctx.beginPath();
    for (let i = 0; i < teeth; i++) {
      const a0 = rot + i * step;
      const a1 = a0 + step * 0.18;
      const a2 = a0 + step * 0.34;
      const a3 = a0 + step * 0.62;
      const a4 = a0 + step * 0.78;
      const pts = [
        [Math.cos(a0) * rootR, Math.sin(a0) * rootR],
        [Math.cos(a1) * rootR, Math.sin(a1) * rootR],
        [Math.cos(a2) * outerR, Math.sin(a2) * outerR],
        [Math.cos(a3) * outerR, Math.sin(a3) * outerR],
        [Math.cos(a4) * rootR, Math.sin(a4) * rootR],
      ];
      for (let j = 0; j < pts.length; j++) {
        if (i === 0 && j === 0) ctx.moveTo(cx + pts[j][0], cy + pts[j][1]);
        else ctx.lineTo(cx + pts[j][0], cy + pts[j][1]);
      }
    }
    ctx.closePath();
  }

  function drawGearSystem(ctx, rect, t = 0, opts = {}) {
    const r = normalizeRect(rect);
    if (!ctx || !r) return null;
    const theme = resolveTheme(opts);
    const time = Number(t) || 0;
    const sw = Math.max(1.8, theme.strokeWidth * Math.min(1.2, r.w / 520));
    const fontSize = Math.max(12, Math.min(17, Math.round(r.h * 0.062)));
    const omega = Number(opts.speed) || 0.95; // 主齿轮角速度 (rad/s)

    const labels = Array.isArray(opts.labels) && opts.labels.length >= 2
      ? opts.labels
      : ['内容驱动', '分发飞轮', '复利增长'];

    // 3 齿轮精确节圆啮合几何：统一模数 m，中心距严格等于 R_i + R_j
    const m = Math.min(r.w / 34, r.h / 22);
    const z0 = 12;
    const z1 = 9;
    const z2 = 10;
    const R0 = (z0 * m) * 0.52;
    const R1 = (z1 * m) * 0.52;
    const R2 = (z2 * m) * 0.52;

    // 居中布局三个精确啮合的齿轮（为上方中间标签预留充足空间，零压齿）
    const cx0 = r.x + r.w * 0.30;
    const cy0 = r.y + r.h * 0.57;
    const linkAng1 = -0.20;
    const d01 = R0 + R1;
    const cx1 = cx0 + Math.cos(linkAng1) * d01;
    const cy1 = cy0 + Math.sin(linkAng1) * d01;

    const linkAng2 = 0.44;
    const d12 = R1 + R2;
    const cx2 = cx1 + Math.cos(linkAng2) * d12;
    const cy2 = cy1 + Math.sin(linkAng2) * d12;

    // 精确反方向传动角速度与啮合相位对齐
    const rot0 = time * omega;
    const rot1 = -rot0 * (z0 / z1) + Math.PI / z1 + linkAng1 * (1 + z0 / z1);
    const rot2 = -rot1 * (z1 / z2) + Math.PI / z2 + linkAng2 * (1 + z1 / z2);

    const gears = [
      {cx: cx0, cy: cy0, teeth: z0, pitchR: R0, angleRad: rot0, fill: theme.accentB, dir: 1, label: labels[0] || '驱动'},
      {cx: cx1, cy: cy1, teeth: z1, pitchR: R1, angleRad: rot1, fill: theme.accentA, dir: -1, label: labels[1] || '飞轮'},
      {cx: cx2, cy: cy2, teeth: z2, pitchR: R2, angleRad: rot2, fill: theme.accentC || theme.surfaceAlt, dir: 1, label: labels[2] || '增长'},
    ];

    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.w, r.h);
    ctx.clip();

    // 底部啮合中心连线虚线
    ctx.save();
    ctx.strokeStyle = theme.muted;
    ctx.lineWidth = Math.max(1.2, sw * 0.5);
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([5, 6]);
    ctx.beginPath();
    ctx.moveTo(cx0, cy0);
    ctx.lineTo(cx1, cy1);
    ctx.lineTo(cx2, cy2);
    ctx.stroke();
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
    ctx.restore();

    for (const g of gears) {
      // 柔和投影
      ctx.save();
      ctx.translate(4, 6);
      drawGearPath(ctx, g.cx, g.cy, g.teeth, g.pitchR, g.angleRad);
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.fill();
      ctx.restore();

      // 齿轮本体
      drawGearPath(ctx, g.cx, g.cy, g.teeth, g.pitchR, g.angleRad);
      ctx.fillStyle = g.fill;
      ctx.fill();
      ctx.strokeStyle = theme.ink;
      ctx.lineWidth = sw * 0.95;
      ctx.lineJoin = 'round';
      ctx.stroke();

      // 内轮毂环与辐条
      const innerR = g.pitchR * 0.62;
      const hubR = g.pitchR * 0.28;
      ctx.beginPath();
      ctx.arc(g.cx, g.cy, innerR, 0, TAU);
      ctx.fillStyle = theme.surface;
      ctx.fill();
      ctx.strokeStyle = theme.ink;
      ctx.lineWidth = sw * 0.72;
      ctx.stroke();

      ctx.strokeStyle = g.fill;
      ctx.lineWidth = Math.max(4, g.pitchR * 0.13);
      for (let s = 0; s < 4; s++) {
        const a = g.angleRad + (s * Math.PI) / 2;
        ctx.beginPath();
        ctx.moveTo(g.cx + Math.cos(a) * hubR, g.cy + Math.sin(a) * hubR);
        ctx.lineTo(g.cx + Math.cos(a) * innerR * 0.94, g.cy + Math.sin(a) * innerR * 0.94);
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(g.cx, g.cy, hubR, 0, TAU);
      ctx.fillStyle = theme.surface;
      ctx.fill();
      ctx.strokeStyle = theme.ink;
      ctx.lineWidth = sw * 0.75;
      ctx.stroke();

      // 动力流方向弧线箭头
      if (opts.showArrows !== false) {
        const arcR = g.pitchR * 1.28;
        const arcStart = g.dir > 0 ? -Math.PI * 0.72 : -Math.PI * 0.28;
        const arcEnd = g.dir > 0 ? -Math.PI * 0.34 : -Math.PI * 0.66;
        ctx.save();
        ctx.strokeStyle = theme.ink;
        ctx.lineWidth = Math.max(1.5, sw * 0.62);
        ctx.beginPath();
        ctx.arc(g.cx, g.cy, arcR, Math.min(arcStart, arcEnd), Math.max(arcStart, arcEnd));
        ctx.stroke();
        const tipX = g.cx + Math.cos(arcEnd) * arcR;
        const tipY = g.cy + Math.sin(arcEnd) * arcR;
        drawArrowHead(ctx, tipX, tipY, arcEnd + (g.dir > 0 ? Math.PI * 0.5 : -Math.PI * 0.5), 11, theme.ink);
        ctx.restore();
      }
    }

    // 清晰锚点标签（避免与齿轮外齿重叠；纯漫画/印刷等禁胶囊风格可传 showLabels: false）
    if (opts.showLabels !== false) {
      drawPillLabel(ctx, cx0, Math.min(r.y + r.h - fontSize * 1.15, cy0 + R0 * 1.48), gears[0].label, theme, {fontSize});
      drawPillLabel(ctx, cx1, Math.max(r.y + fontSize * 1.25, cy1 - R1 * 1.62), gears[1].label, theme, {
        fontSize,
        fill: theme.accentA,
        textColor: '#FFFFFF',
      });
      drawPillLabel(ctx, cx2, Math.min(r.y + r.h - fontSize * 1.15, cy2 + R2 * 1.48), gears[2].label, theme, {fontSize});
    }

    ctx.restore();
    return {
      kind: 'gear_system',
      rect: r,
      gears: gears.map((g) => ({
        cx: Number(g.cx.toFixed(2)),
        cy: Number(g.cy.toFixed(2)),
        teeth: g.teeth,
        pitchR: Number(g.pitchR.toFixed(2)),
        angleRad: Number(g.angleRad.toFixed(4)),
        label: g.label,
      })),
    };
  }

  /* ============================================================================
   * 4. drawLayeredExplode(ctx, rect, t, opts) — 等轴测分层剖析 / 爆炸图
   * ============================================================================ */
  function drawLayeredExplode(ctx, rect, t = 0, opts = {}) {
    const r = normalizeRect(rect);
    if (!ctx || !r) return null;
    const theme = resolveTheme(opts);
    const time = Number(t) || 0;
    const sw = Math.max(1.8, theme.strokeWidth * Math.min(1.2, r.w / 520));
    const fontSize = Math.max(12, Math.min(17, Math.round(r.h * 0.062)));

    const rawLayers = Array.isArray(opts.layers) && opts.layers.length >= 2
      ? opts.layers
      : ['交互表现层', '编排引擎层', '推理模型层', '基础数据层'];
    const count = Math.min(5, rawLayers.length);

    const t0 = Number(opts.t0) || 0;
    const dur = Math.max(0.2, Number(opts.dur) || 1.2);
    const explodeProgress = opts.explode !== undefined
      ? clamp(Number(opts.explode), 0, 1)
      : outCubic(clamp((time - t0) / dur, 0, 1));

    const slabCenterX = r.x + r.w * 0.38;
    const slabCenterY = r.y + r.h * 0.52;
    const isoRx = Math.min(r.w * 0.25, r.h * 0.34);
    const isoRy = isoRx * 0.46;
    const thickness = Math.max(10, Math.min(18, r.h * 0.048));
    const closedGap = thickness * 1.05;
    const openGap = Math.min(r.h * 0.175, (r.h * 0.70) / Math.max(1, count - 1));
    const gap = lerp(closedGap, openGap, explodeProgress);

    const paletteCycle = [theme.accentA, theme.accentB, theme.accentC || theme.surfaceAlt, theme.surface];
    const activeIdx = Number.isInteger(opts.activeIndex)
      ? clamp(opts.activeIndex, 0, count - 1)
      : (Math.floor(time * 0.9) % count);

    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.w, r.h);
    ctx.clip();

    // 中心垂直对齐轴线（随爆炸展开渐显）
    if (explodeProgress > 0.08) {
      ctx.save();
      ctx.strokeStyle = theme.muted;
      ctx.globalAlpha = 0.45 * explodeProgress;
      ctx.lineWidth = Math.max(1.4, sw * 0.55);
      if (typeof ctx.setLineDash === 'function') ctx.setLineDash([5, 6]);
      const halfSpan = ((count - 1) * gap) * 0.5 + isoRy * 0.7;
      ctx.beginPath();
      ctx.moveTo(slabCenterX, slabCenterY - halfSpan);
      ctx.lineTo(slabCenterX, slabCenterY + halfSpan);
      ctx.stroke();
      if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
      ctx.restore();
    }

    const layerMeta = [];
    // 自底向上绘制，保证上层正确遮挡下层
    for (let i = count - 1; i >= 0; i--) {
      const offsetIdx = i - (count - 1) * 0.5;
      const hoverShift = i === activeIdx ? Math.sin(time * 3.8) * 3.5 : 0;
      const cy = slabCenterY + offsetIdx * gap + hoverShift;
      const fillTop = i === 0 ? theme.accentA : (i === 1 ? theme.surface : (i === 2 ? theme.surfaceAlt : paletteCycle[i % paletteCycle.length]));
      const fillSideL = i === 0 ? theme.ink : theme.accentB;
      const fillSideR = i === 0 ? theme.accentB : theme.muted;
      const isFocus = i === activeIdx;

      // 投影
      ctx.beginPath();
      ctx.moveTo(slabCenterX, cy - isoRy + thickness + 7);
      ctx.lineTo(slabCenterX + isoRx, cy + thickness + 7);
      ctx.lineTo(slabCenterX, cy + isoRy + thickness + 7);
      ctx.lineTo(slabCenterX - isoRx, cy + thickness + 7);
      ctx.closePath();
      ctx.fillStyle = 'rgba(0,0,0,0.10)';
      ctx.fill();

      // 左侧 3D 厚度面
      ctx.beginPath();
      ctx.moveTo(slabCenterX - isoRx, cy);
      ctx.lineTo(slabCenterX, cy + isoRy);
      ctx.lineTo(slabCenterX, cy + isoRy + thickness);
      ctx.lineTo(slabCenterX - isoRx, cy + thickness);
      ctx.closePath();
      ctx.fillStyle = fillSideL;
      ctx.fill();
      ctx.strokeStyle = theme.ink;
      ctx.lineWidth = sw * 0.85;
      ctx.lineJoin = 'round';
      ctx.stroke();

      // 右侧 3D 厚度面
      ctx.beginPath();
      ctx.moveTo(slabCenterX + isoRx, cy);
      ctx.lineTo(slabCenterX, cy + isoRy);
      ctx.lineTo(slabCenterX, cy + isoRy + thickness);
      ctx.lineTo(slabCenterX + isoRx, cy + thickness);
      ctx.closePath();
      ctx.fillStyle = fillSideR;
      ctx.fill();
      ctx.stroke();

      // 等轴测顶面
      ctx.beginPath();
      ctx.moveTo(slabCenterX, cy - isoRy);
      ctx.lineTo(slabCenterX + isoRx, cy);
      ctx.lineTo(slabCenterX, cy + isoRy);
      ctx.lineTo(slabCenterX - isoRx, cy);
      ctx.closePath();
      ctx.fillStyle = fillTop;
      ctx.fill();
      ctx.strokeStyle = isFocus ? theme.accentA : theme.ink;
      ctx.lineWidth = isFocus ? sw * 1.25 : sw * 0.9;
      ctx.stroke();

      // 顶面内部装饰细网格线（体现结构感）
      ctx.save();
      ctx.strokeStyle = i === 0 ? 'rgba(255,255,255,0.42)' : 'rgba(0,0,0,0.12)';
      ctx.lineWidth = Math.max(1.1, sw * 0.42);
      ctx.beginPath();
      ctx.moveTo(slabCenterX - isoRx * 0.45, cy - isoRy * 0.05);
      ctx.lineTo(slabCenterX + isoRx * 0.05, cy - isoRy * 0.55);
      ctx.moveTo(slabCenterX - isoRx * 0.15, cy + isoRy * 0.25);
      ctx.lineTo(slabCenterX + isoRx * 0.35, cy - isoRy * 0.25);
      ctx.stroke();
      ctx.restore();

      // 右侧引出指示线与极短层次名
      const anchorX = slabCenterX + isoRx * 0.86;
      const anchorY = cy + isoRy * 0.14;
      const labelX = r.x + r.w * 0.81;
      const elbowX = slabCenterX + isoRx * 1.18;

      ctx.save();
      ctx.globalAlpha = clamp(0.25 + explodeProgress * 0.75, 0, 1);
      ctx.strokeStyle = isFocus ? theme.accentA : theme.ink;
      ctx.lineWidth = Math.max(1.5, sw * 0.65);
      ctx.beginPath();
      ctx.moveTo(anchorX, anchorY);
      ctx.lineTo(elbowX, cy);
      ctx.lineTo(labelX - r.w * 0.11, cy);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(anchorX, anchorY, 4.2, 0, TAU);
      ctx.fillStyle = isFocus ? theme.accentA : theme.ink;
      ctx.fill();
      ctx.restore();

      const labelText = typeof rawLayers[i] === 'string' ? rawLayers[i] : (rawLayers[i]?.label || `第 ${i + 1} 层`);
      drawPillLabel(ctx, labelX, cy, labelText, theme, {
        fontSize,
        fill: isFocus ? theme.accentA : theme.surface,
        textColor: isFocus ? '#FFFFFF' : theme.text,
      });

      layerMeta.unshift({label: labelText, cy: Number(cy.toFixed(2)), active: isFocus});
    }

    ctx.restore();
    return {
      kind: 'layered_explode',
      rect: r,
      explodeProgress: Number(explodeProgress.toFixed(3)),
      layers: layerMeta,
    };
  }

  /* ============================================================================
   * 5. drawSignalNetwork(ctx, rect, t, opts) — 网络脉冲传播图
   * ============================================================================ */
  function drawSignalNetwork(ctx, rect, t = 0, opts = {}) {
    const r = normalizeRect(rect);
    if (!ctx || !r) return null;
    const theme = resolveTheme(opts);
    const time = Number(t) || 0;
    const sw = Math.max(1.8, theme.strokeWidth * Math.min(1.2, r.w / 520));
    const fontSize = Math.max(11, Math.min(16, Math.round(r.h * 0.058)));

    const defaultNodes = [
      {id: 'src', nx: 0.14, ny: 0.50, label: '信号源', role: 'source', labelPos: 'bottom'},
      {id: 'm1', nx: 0.45, ny: 0.21, label: '节点 A', role: 'relay', labelPos: 'top'},
      {id: 'm2', nx: 0.46, ny: 0.50, label: '核心路由', role: 'hub', labelPos: 'bottom'},
      {id: 'm3', nx: 0.45, ny: 0.78, label: '节点 B', role: 'relay', labelPos: 'bottom'},
      {id: 'o1', nx: 0.82, ny: 0.28, label: '传播触达', role: 'output', labelPos: 'bottom'},
      {id: 'o2', nx: 0.82, ny: 0.72, label: '反馈闭环', role: 'output', labelPos: 'bottom'},
    ];
    const defaultEdges = [
      {from: 0, to: 1, delay: 0.0},
      {from: 0, to: 2, delay: 0.08},
      {from: 0, to: 3, delay: 0.14},
      {from: 1, to: 4, delay: 0.45},
      {from: 2, to: 4, delay: 0.50},
      {from: 2, to: 5, delay: 0.54},
      {from: 3, to: 5, delay: 0.58},
    ];

    const nodes = (Array.isArray(opts.nodes) && opts.nodes.length >= 2 ? opts.nodes : defaultNodes).map((n) => ({
      ...n,
      x: r.x + r.w * clamp(Number(n.nx) || 0.5, 0.1, 0.9),
      y: r.y + r.h * clamp(Number(n.ny) || 0.5, 0.14, 0.84),
    }));
    const edges = Array.isArray(opts.edges) && opts.edges.length ? opts.edges : defaultEdges;

    const cycle = Math.max(1.2, Number(opts.cycle) || 2.2);
    const travelDur = 0.52;
    const nodeActivations = nodes.map(() => 0);
    // 源节点周期脉动
    const cycT = ((time % cycle) + cycle) % cycle;
    nodeActivations[0] = Math.exp(-3.5 * cycT);

    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.w, r.h);
    ctx.clip();

    // 1) 拓扑连线与发光信号脉冲
    let activePulses = 0;
    for (const e of edges) {
      const a = nodes[e.from];
      const b = nodes[e.to];
      if (!a || !b) continue;

      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5 + (a.y < b.y ? -14 : (a.y > b.y ? 14 : 0));

      // 基础连线
      ctx.strokeStyle = theme.muted;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = Math.max(1.8, sw * 0.78);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(mx, my, b.x, b.y);
      ctx.stroke();
      ctx.globalAlpha = 1;

      // 脉冲沿二次贝塞尔曲线传播
      const edgeT = ((time - (e.delay || 0)) % cycle + cycle) % cycle;
      if (edgeT >= 0 && edgeT <= travelDur) {
        const u = edgeT / travelDur;
        const qPt = (k) => {
          const m = 1 - k;
          return {
            x: m * m * a.x + 2 * m * k * mx + k * k * b.x,
            y: m * m * a.y + 2 * m * k * my + k * k * b.y,
          };
        };
        const head = qPt(u);
        const tail = qPt(Math.max(0, u - 0.22));
        // 发光尾迹
        ctx.strokeStyle = theme.accentA;
        ctx.lineWidth = Math.max(3.6, sw * 1.45);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(tail.x, tail.y);
        ctx.lineTo(head.x, head.y);
        ctx.stroke();

        // 脉冲光球
        ctx.beginPath();
        ctx.arc(head.x, head.y, Math.max(5.5, sw * 2.1), 0, TAU);
        ctx.fillStyle = theme.accentA;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(head.x, head.y, Math.max(2.6, sw * 0.9), 0, TAU);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        activePulses++;
      }

      // 到达节点后触发高亮波纹
      const arriveAge = edgeT - travelDur;
      if (arriveAge >= 0 && arriveAge < 0.75) {
        const act = Math.exp(-3.8 * arriveAge);
        nodeActivations[e.to] = Math.max(nodeActivations[e.to], act);
      }
    }

    // 2) 节点本体、到达波纹与短标签
    const baseNodeR = Math.max(14, Math.min(24, Math.min(r.w, r.h) * 0.068));
    nodes.forEach((n, idx) => {
      const act = clamp(nodeActivations[idx], 0, 1);
      const nr = baseNodeR * (n.role === 'hub' || n.role === 'source' ? 1.15 : 1);

      // 脉冲到达高亮扩散波纹
      if (act > 0.05) {
        const rippleR = nr + (1 - act) * nr * 1.6;
        ctx.save();
        ctx.globalAlpha = act * 0.7;
        ctx.beginPath();
        ctx.arc(n.x, n.y, rippleR, 0, TAU);
        ctx.strokeStyle = theme.accentA;
        ctx.lineWidth = Math.max(2, sw * 0.95);
        ctx.stroke();
        ctx.restore();
      }

      // 节点填充与描边
      ctx.beginPath();
      ctx.arc(n.x, n.y, nr, 0, TAU);
      ctx.fillStyle = act > 0.35
        ? theme.accentA
        : (n.role === 'source' ? theme.accentB : theme.surface);
      ctx.fill();
      ctx.strokeStyle = theme.ink;
      ctx.lineWidth = sw;
      ctx.stroke();

      // 中心高光内核
      ctx.beginPath();
      ctx.arc(n.x, n.y, nr * 0.38, 0, TAU);
      ctx.fillStyle = act > 0.35 || n.role === 'source' ? '#FFFFFF' : theme.accentB;
      ctx.fill();

      if (n.label) {
        const placeTop = n.labelPos === 'top' || (!n.labelPos && n.ny < 0.28);
        const labelOffset = placeTop ? -(nr + fontSize * 1.08) : (nr + fontSize * 1.12);
        const ly = clamp(n.y + labelOffset, r.y + fontSize * 1.05, r.y + r.h - fontSize * 1.05);
        drawPillLabel(ctx, n.x, ly, n.label, theme, {fontSize});
      }
    });

    ctx.restore();
    return {
      kind: 'signal_network',
      rect: r,
      activePulses,
      nodeActivations: nodeActivations.map((v) => Number(v.toFixed(3))),
    };
  }

  /* ============================================================================
   * 6. drawDominoChain(ctx, rect, t, opts) — 多米诺连锁推倒
   * ============================================================================ */
  function drawDominoChain(ctx, rect, t = 0, opts = {}) {
    const r = normalizeRect(rect);
    if (!ctx || !r) return null;
    const theme = resolveTheme(opts);
    const time = Number(t) || 0;
    const sw = Math.max(1.8, theme.strokeWidth * Math.min(1.2, r.w / 520));
    const fontSize = Math.max(12, Math.min(17, Math.round(r.h * 0.062)));

    const count = Math.max(4, Math.min(9, Number(opts.count) || 7));
    const t0 = Number(opts.t0) || 0;
    const stepDelay = Math.max(0.08, Number(opts.stepDelay) || 0.19);
    const fallDur = Math.max(0.22, Number(opts.fallDur) || 0.42);

    const floorY = r.y + r.h * 0.78;
    const padX = r.w * 0.11;
    const spanW = r.w - padX * 2;
    const spacing = spanW / Math.max(1, count - 1);
    const tileH = Math.min(r.h * 0.44, spacing * 1.65);
    const tileW = Math.max(14, Math.min(26, tileH * 0.18));
    const depthX = tileW * 0.36;

    const labels = Array.isArray(opts.labels) && opts.labels.length
      ? opts.labels
      : [
          {index: 0, text: '初始触发'},
          {index: Math.floor(count / 2), text: '二阶传导'},
          {index: count - 1, text: '系统质变'},
        ];

    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.w, r.h);
    ctx.clip();

    // 地面轨道基线
    ctx.strokeStyle = theme.ink;
    ctx.lineWidth = sw * 1.1;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(r.x + r.w * 0.05, floorY + 2);
    ctx.lineTo(r.x + r.w * 0.95, floorY + 2);
    ctx.stroke();

    const tiles = [];
    let fallenCount = 0;

    for (let i = 0; i < count; i++) {
      const bx = r.x + padX + i * spacing;
      const startI = t0 + i * stepDelay;
      const localP = clamp((time - startI) / fallDur, 0, 1);
      // 物理加速倾倒：先重力加速再靠在下一张上稳停（最后一张彻底倒平 84°）
      const restDeg = i === count - 1 ? 84 : 64;
      const easeFall = localP < 0.45
        ? inQuad(localP / 0.45) * 0.48
        : 0.48 + outCubic((localP - 0.45) / 0.55) * 0.52;
      const angleDeg = restDeg * easeFall;
      const angleRad = (angleDeg * Math.PI) / 180;
      if (angleDeg > 18) fallenCount++;

      // 碰撞火花判断：当第 i 张刚撞击到第 i+1 张时激发火花
      const hitStart = t0 + (i + 1) * stepDelay;
      const hitAge = time - hitStart;
      const hasSpark = i < count - 1 && hitAge >= -0.02 && hitAge <= 0.24;
      const sparkIntensity = hasSpark ? clamp(1 - Math.abs(hitAge - 0.06) / 0.18, 0, 1) : 0;

      // 底部阴影
      ctx.beginPath();
      ctx.ellipse(bx + Math.sin(angleRad) * tileH * 0.42, floorY + 4, tileW * 0.9 + Math.sin(angleRad) * tileH * 0.35, 5, 0, 0, TAU);
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.fill();

      // 绕底边右角支点旋转绘制 3D 骨牌
      ctx.save();
      ctx.translate(bx, floorY);
      ctx.rotate(angleRad);

      const isFinal = i === count - 1;
      const isTrigger = i === 0;
      const faceFill = isFinal
        ? theme.accentA
        : (isTrigger ? theme.accentB : (angleDeg > 20 ? theme.surfaceAlt : theme.surface));

      // 3D 侧厚面
      roundedRectPath(ctx, -tileW + depthX, -tileH - 2, tileW, tileH, 4);
      ctx.fillStyle = theme.muted;
      ctx.fill();
      ctx.strokeStyle = theme.ink;
      ctx.lineWidth = sw * 0.72;
      ctx.stroke();

      // 骨牌正面
      roundedRectPath(ctx, -tileW, -tileH, tileW, tileH, 4);
      ctx.fillStyle = faceFill;
      ctx.fill();
      ctx.strokeStyle = theme.ink;
      ctx.lineWidth = sw * 0.95;
      ctx.stroke();

      // 骨牌腰线与点数装饰
      ctx.strokeStyle = isFinal || isTrigger ? 'rgba(255,255,255,0.65)' : theme.muted;
      ctx.lineWidth = Math.max(1.2, sw * 0.5);
      ctx.beginPath();
      ctx.moveTo(-tileW + 3, -tileH * 0.5);
      ctx.lineTo(-3, -tileH * 0.5);
      ctx.stroke();
      ctx.fillStyle = isFinal || isTrigger ? '#FFFFFF' : theme.accentA;
      ctx.beginPath();
      ctx.arc(-tileW * 0.5, -tileH * 0.74, Math.max(2.4, tileW * 0.15), 0, TAU);
      ctx.arc(-tileW * 0.5, -tileH * 0.26, Math.max(2.4, tileW * 0.15), 0, TAU);
      ctx.fill();

      ctx.restore();

      // 碰撞火花特效（确定性放射短线）
      if (sparkIntensity > 0.04) {
        const sx = bx + spacing * 0.78;
        const sy = floorY - tileH * 0.72;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.strokeStyle = theme.accentA;
        ctx.lineWidth = Math.max(2, sw * 0.9);
        ctx.lineCap = 'round';
        for (let k = 0; k < 5; k++) {
          const a = -Math.PI * 0.85 + k * 0.42 + (hsh(i * 13 + k) - 0.5) * 0.15;
          const r1 = 5;
          const r2 = 5 + 20 * sparkIntensity;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * r1, Math.sin(a) * r1);
          ctx.lineTo(Math.cos(a) * r2, Math.sin(a) * r2);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(0, 0, 5.5 * sparkIntensity, 0, TAU);
        ctx.fillStyle = theme.accentC || '#FFD166';
        ctx.fill();
        ctx.restore();
      }

      tiles.push({
        x: Number(bx.toFixed(1)),
        angleDeg: Number(angleDeg.toFixed(2)),
        spark: Number(sparkIntensity.toFixed(2)),
      });
    }

    // 关键节点极短锚点标签
    for (const item of labels) {
      const idx = clamp(Number(item.index) || 0, 0, count - 1);
      const tx = r.x + padX + idx * spacing;
      const isLast = idx === count - 1;
      drawPillLabel(ctx, tx, Math.max(r.y + fontSize * 1.4, floorY - tileH - fontSize * 1.9), item.text, theme, {
        fontSize,
        fill: isLast ? theme.accentA : theme.surface,
        textColor: isLast ? '#FFFFFF' : theme.text,
      });
    }

    ctx.restore();
    return {
      kind: 'domino_chain',
      rect: r,
      fallenCount,
      tiles,
    };
  }

  const api = Object.freeze({
    MECHANISM_KINDS,
    DEFAULT_FONT_STACK,
    STYLE_THEME_PRESETS,
    resolveTheme,
    drawFlowPipeline,
    drawBalanceScale,
    drawGearPath,
    drawGearSystem,
    drawLayeredExplode,
    drawSignalNetwork,
    drawDominoChain,
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.JACKY_MECHANISMS = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
