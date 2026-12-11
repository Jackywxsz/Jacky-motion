/* MIT 开源确定性 12fps 序列帧角色演艺引擎（library/styles/_shared/clip-actor.js）
 *
 * 设计目标：
 *   1. 驱动 12fps 透明 RGBA 序列帧动作库（如温暖毛绒羊毛毡 8 动作闭环循环库），
 *      全部动作以标准站姿起止，严格等比缩放并统一脚底锚点（默认 (0.5, 0.94)）。
 *   2. 严格确定性：零外部依赖、零 Math.random()、零 ctx.strokeText、无帧间可变累加器，
 *      任意跨序 seek(t) 逐像素/逐指令 100% 一致。
 *   3. 跨动作平滑衔接：优先在 stand 首尾边界直接零缝衔接；若中途切动作，自动按
 *      crossfadeDuration（默认 0.15s）做确定性双帧柔切，杜绝瞬跳。
 *   4. 内置温暖毛绒羊毛毡合成三件套（对照 style-bible-plush-wool-felt.md 铁律）：
 *        - drawWoolContactShadow : 暗可可棕 #2B1F19 柔和压陷接触阴影（非硬黑圆盘，随腾空自适应收缩）
 *        - applyStudioKeyLight   : 3200K 左上 45° 暖顶光受光统一 + 暖金背光轮廓提示（离屏 alpha 锁定，不脏背景）
 *        - dofBlur               : 可选景深虚化配合，让角色自然融入实拍毛毡微距景深。
 */
(function (root) {
  'use strict';

  const DEFAULT_FPS = 12;
  const DEFAULT_CROSSFADE = 0.15;
  const DEFAULT_ANCHOR = Object.freeze({x: 0.5, y: 0.94});

  const CLIP_ACTIONS = Object.freeze([
    'idle_breathe',
    'nod_agree',
    'wave_hi',
    'shock_lean',
    'cheer_jump',
    'point_right',
    'thumbs_up',
    'hold_think',
  ]);

  const ACTION_TO_CLIP = Object.freeze({
    // 标准 8 动作本名
    idle_breathe: 'idle_breathe',
    nod_agree: 'nod_agree',
    wave_hi: 'wave_hi',
    shock_lean: 'shock_lean',
    cheer_jump: 'cheer_jump',
    point_right: 'point_right',
    thumbs_up: 'thumbs_up',
    hold_think: 'hold_think',
    // actor-v2 语义动作映射
    idle: 'idle_breathe',
    rest: 'idle_breathe',
    stand: 'idle_breathe',
    breathe: 'idle_breathe',
    talk: 'nod_agree',
    nod: 'nod_agree',
    agree: 'nod_agree',
    explain: 'nod_agree',
    wave: 'wave_hi',
    greet: 'wave_hi',
    hello: 'wave_hi',
    surprise: 'shock_lean',
    shock: 'shock_lean',
    facepalm: 'shock_lean',
    hop: 'cheer_jump',
    cheer: 'cheer_jump',
    jump: 'cheer_jump',
    idea: 'cheer_jump',
    celebrate: 'cheer_jump',
    point: 'point_right',
    point_left: 'point_right',
    approve: 'thumbs_up',
    like: 'thumbs_up',
    thumb: 'thumbs_up',
    think: 'hold_think',
    ponder: 'hold_think',
    hold: 'hold_think',
  });

  const DEFAULT_STUDIO_LIGHT = Object.freeze({
    colorTempK: 3200,
    azimuthDeg: -45, // 左上 45° 斜顶主光
    shadowColorRgb: Object.freeze([43, 31, 25]), // #2B1F19 暗可可棕
    keyWarmTint: 'rgba(255, 232, 188, 0.12)',
    shadowSideTint: 'rgba(43, 31, 25, 0.13)',
    rimGoldTint: 'rgba(255, 224, 158, 0.22)',
  });

  function clamp(v, lo = 0, hi = 1) {
    return Math.max(lo, Math.min(hi, v));
  }

  function smoothstep(edge0, edge1, x) {
    const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function normalizeClipAction(action, availableActions = CLIP_ACTIONS) {
    const avail = Array.isArray(availableActions) && availableActions.length
      ? availableActions
      : CLIP_ACTIONS;
    const availSet = new Set(avail);
    const key = String(action || 'idle_breathe').trim().toLowerCase();
    if (availSet.has(key)) return key;
    const mapped = ACTION_TO_CLIP[key];
    if (mapped && availSet.has(mapped)) return mapped;
    if (availSet.has('idle_breathe')) return 'idle_breathe';
    return avail[0] || 'idle_breathe';
  }

  /**
   * 12fps 拍二确定性帧索引求值（任意 t 跨序求值 100% 确定，零状态累加）。
   */
  function resolveClipFrameIndex(t, clipMeta = {}, opts = {}) {
    const fps = Math.max(1, Number(opts.fps ?? clipMeta.fps ?? DEFAULT_FPS));
    const frameCount = Math.max(1, Math.floor(Number(opts.frameCount ?? clipMeta.frameCount ?? 1)));
    const startTime = Number(opts.startTime ?? 0) || 0;
    const speed = Number(opts.speed ?? 1) || 1;
    const loop = opts.loop !== false;
    const rawLocalT = Math.max(0, (Number(t) || 0) - startTime) * Math.max(0.05, speed);
    const totalStep = Math.floor(rawLocalT * fps + 1e-6);

    let frameIndex;
    if (loop) {
      frameIndex = ((totalStep % frameCount) + frameCount) % frameCount;
    } else {
      frameIndex = clamp(totalStep, 0, frameCount - 1);
    }

    const quantizedT = totalStep / fps;
    const progress = frameCount > 1 ? frameIndex / (frameCount - 1) : 0;
    const atStandBoundary = frameIndex === 0 || frameIndex === frameCount - 1;

    return {
      fps,
      frameIndex,
      frameCount,
      quantizedT,
      progress,
      atStandBoundary,
      localT: rawLocalT,
    };
  }

  /**
   * 确定性腾空高度比（用于 cheer_jump 起跳期同步收缩接触阴影）。
   */
  function getActionAirborneRatio(clipAction, progress) {
    const p = clamp(Number(progress) || 0, 0, 1);
    if (clipAction === 'cheer_jump') {
      // 起跳主弧段约在 20% ~ 78% 周期，落地前自然压实
      if (p <= 0.18 || p >= 0.80) return 0;
      const u = (p - 0.18) / (0.80 - 0.18);
      return Number((Math.sin(u * Math.PI) * 0.72).toFixed(4));
    }
    if (clipAction === 'shock_lean') {
      if (p <= 0.22 || p >= 0.72) return 0;
      const u = (p - 0.22) / (0.72 - 0.22);
      return Number((Math.sin(u * Math.PI) * 0.14).toFixed(4));
    }
    return 0;
  }

  /**
   * 跨动作衔接权重计算：
   *   - 若前动作已处于 stand 边界（首/尾帧），直接零缝切换（prevAlpha = 0, nextAlpha = 1）；
   *   - 若中途切动作，在 crossfadeDuration（默认 0.15s）内执行平滑双帧柔切。
   */
  function computeTransitionWeights(prevAtStand, elapsed, duration = DEFAULT_CROSSFADE) {
    const dur = Math.max(0, Number(duration ?? DEFAULT_CROSSFADE));
    if (prevAtStand || dur <= 1e-4) {
      return {mode: 'stand-boundary', prevAlpha: 0, nextAlpha: 1, blending: false};
    }
    const e = Number(elapsed);
    if (!Number.isFinite(e) || e >= dur) {
      return {mode: 'settled', prevAlpha: 0, nextAlpha: 1, blending: false};
    }
    if (e <= 0) {
      return {mode: 'crossfade', prevAlpha: 1, nextAlpha: 0, blending: true};
    }
    const w = smoothstep(0, dur, e);
    return {
      mode: 'crossfade',
      prevAlpha: Number((1 - w).toFixed(4)),
      nextAlpha: Number(w.toFixed(4)),
      blending: true,
    };
  }

  /**
   * 合成三件套 #1：温暖毛绒脚底压陷接触阴影（暗可可棕 #2B1F19，三层软压陷，绝非硬黑圆盘）。
   * 配合左上 45° 3200K 主光向右下轻微偏移，随腾空比 airborneRatio 确定性收缩变淡。
   */
  function drawWoolContactShadow(ctx, cx, footY, scale = 1, opts = {}) {
    if (!ctx) return {drawn: false};
    const s = Math.max(0.05, Number(scale) || 1);
    const airborne = clamp(Number(opts.airborneRatio ?? 0), 0, 1.2);
    const intensity = clamp(Number(opts.intensity ?? 1), 0, 1.5);
    const baseW = Number(opts.width) || 260 * s;
    const airScale = 1 - airborne * 0.28;
    const airAlpha = (1 - airborne * 0.42) * intensity;

    // 左上 45° 顶光 -> 阴影向右下微偏
    const lightDirX = Number(opts.lightDirX ?? 1);
    const lightDirY = Number(opts.lightDirY ?? 1);
    const rx = Math.max(10, baseW * 0.36 * airScale);
    const ry = Math.max(4, rx * 0.23);
    const ox = cx + rx * 0.11 * lightDirX;
    const oy = footY + ry * 0.14 * lightDirY;

    const rgb = opts.shadowColorRgb || DEFAULT_STUDIO_LIGHT.shadowColorRgb;
    const rgba = (a) => `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${clamp(a, 0, 1).toFixed(3)})`;

    ctx.save();

    // 1) 外圈长毛绒柔散压暗（soft pile ambient occlusion）
    if (typeof ctx.createRadialGradient === 'function') {
      ctx.save();
      ctx.translate(ox, oy);
      ctx.scale(1, ry / rx);
      const outerR = rx * 1.48;
      const gOuter = ctx.createRadialGradient(0, 0, outerR * 0.12, 0, 0, outerR);
      gOuter.addColorStop(0, rgba(0.24 * airAlpha));
      gOuter.addColorStop(0.55, rgba(0.13 * airAlpha));
      gOuter.addColorStop(1, rgba(0));
      ctx.fillStyle = gOuter;
      ctx.beginPath();
      ctx.arc(0, 0, outerR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      ctx.fillStyle = rgba(0.14 * airAlpha);
      ctx.beginPath();
      ctx.ellipse(ox, oy, rx * 1.38, ry * 1.38, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2) 中层羊毛压陷主影
    if (typeof ctx.createRadialGradient === 'function') {
      ctx.save();
      ctx.translate(ox - rx * 0.04 * lightDirX, oy - ry * 0.08);
      ctx.scale(1, (ry * 0.92) / rx);
      const midR = rx * 1.02;
      const gMid = ctx.createRadialGradient(0, 0, midR * 0.08, 0, 0, midR);
      gMid.addColorStop(0, rgba(0.36 * airAlpha));
      gMid.addColorStop(0.62, rgba(0.20 * airAlpha));
      gMid.addColorStop(1, rgba(0));
      ctx.fillStyle = gMid;
      ctx.beginPath();
      ctx.arc(0, 0, midR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      ctx.fillStyle = rgba(0.26 * airAlpha);
      ctx.beginPath();
      ctx.ellipse(ox - rx * 0.04 * lightDirX, oy - ry * 0.08, rx, ry * 0.92, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3) 内层双脚贴地压实暗斑（起跳高空时显著减弱）
    const footContact = clamp(1 - airborne * 1.15, 0, 1) * intensity;
    if (footContact > 0.02) {
      const footSpread = baseW * 0.145;
      const footRx = rx * 0.36;
      const footRy = ry * 0.48;
      for (const side of [-1, 1]) {
        const fx = cx + side * footSpread + rx * 0.04 * lightDirX;
        const fy = footY + ry * 0.02;
        if (typeof ctx.createRadialGradient === 'function') {
          ctx.save();
          ctx.translate(fx, fy);
          ctx.scale(1, footRy / footRx);
          const gFoot = ctx.createRadialGradient(0, 0, footRx * 0.1, 0, 0, footRx);
          gFoot.addColorStop(0, rgba(0.42 * footContact));
          gFoot.addColorStop(0.65, rgba(0.18 * footContact));
          gFoot.addColorStop(1, rgba(0));
          ctx.fillStyle = gFoot;
          ctx.beginPath();
          ctx.arc(0, 0, footRx, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else {
          ctx.fillStyle = rgba(0.34 * footContact);
          ctx.beginPath();
          ctx.ellipse(fx, fy, footRx, footRy, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    ctx.restore();
    return {
      drawn: true,
      cx,
      footY,
      rx: Number(rx.toFixed(2)),
      ry: Number(ry.toFixed(2)),
      airborneRatio: airborne,
      shadowColor: '#2B1F19',
    };
  }

  /**
   * 合成三件套 #2：3200K 左上 45° 斜顶暖光受光统一 + 暖金背光轮廓提示。
   * 当传入离屏角色画布（with source-atop）时，严格锁在角色透明 alpha 内部，绝不污染外部背景。
   */
  function applyStudioKeyLight(ctx, bounds = {}, opts = {}) {
    if (!ctx) return {applied: false};
    const x = Number(bounds.x) || 0;
    const y = Number(bounds.y) || 0;
    const w = Math.max(1, Number(bounds.w ?? bounds.width) || 384);
    const h = Math.max(1, Number(bounds.h ?? bounds.height) || 384);
    const strength = clamp(Number(opts.strength ?? 1), 0, 1.8);
    if (strength <= 0.001) return {applied: false, strength: 0};

    const warmStrength = clamp(Number(opts.warmStrength ?? 0.14) * strength, 0, 0.45);
    const shadeStrength = clamp(Number(opts.shadeStrength ?? 0.13) * strength, 0, 0.45);
    const rimStrength = clamp(Number(opts.rimStrength ?? 0.22) * strength, 0, 0.55);
    const lockAlpha = opts.lockAlpha !== false;

    ctx.save();
    if (lockAlpha && 'globalCompositeOperation' in ctx) {
      ctx.globalCompositeOperation = 'source-atop';
    }

    // 1) 左上 45° 3200K 斜顶暖光 -> 右下可可暗部微调
    if (typeof ctx.createLinearGradient === 'function') {
      const grad = ctx.createLinearGradient(x, y, x + w * 0.92, y + h * 0.95);
      grad.addColorStop(0, `rgba(255, 232, 186, ${warmStrength.toFixed(3)})`);
      grad.addColorStop(0.46, 'rgba(255, 240, 212, 0.03)');
      grad.addColorStop(0.76, `rgba(74, 55, 43, ${(shadeStrength * 0.55).toFixed(3)})`);
      grad.addColorStop(1, `rgba(43, 31, 25, ${shadeStrength.toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, w, h);
    } else {
      ctx.fillStyle = `rgba(255, 232, 186, ${(warmStrength * 0.6).toFixed(3)})`;
      ctx.fillRect(x, y, w, h);
    }

    // 2) 背后暖金轮廓光提示（集中于顶部与左侧迎光边，增强棚拍立体分离）
    if (typeof ctx.createRadialGradient === 'function' && rimStrength > 0.005) {
      const rim = ctx.createRadialGradient(
        x + w * 0.22,
        y + h * 0.14,
        w * 0.05,
        x + w * 0.28,
        y + h * 0.22,
        w * 0.62,
      );
      rim.addColorStop(0, `rgba(255, 228, 168, ${rimStrength.toFixed(3)})`);
      rim.addColorStop(0.5, `rgba(255, 218, 150, ${(rimStrength * 0.35).toFixed(3)})`);
      rim.addColorStop(1, 'rgba(255, 218, 150, 0)');
      ctx.fillStyle = rim;
      ctx.fillRect(x, y, w, h);
    }

    ctx.restore();
    return {
      applied: true,
      colorTempK: Number(opts.colorTempK ?? DEFAULT_STUDIO_LIGHT.colorTempK),
      azimuthDeg: Number(opts.azimuthDeg ?? DEFAULT_STUDIO_LIGHT.azimuthDeg),
      warmStrength,
      shadeStrength,
      rimStrength,
    };
  }

  /**
   * 在浏览器真实 Canvas 环境下创建/复用离屏缓冲，避免 source-atop 污染主画布背景。
   */
  function getScratchSurface(holder, w, h) {
    const cw = Math.max(1, Math.ceil(w));
    const ch = Math.max(1, Math.ceil(h));
    if (!holder.canvas) {
      if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
        holder.canvas = document.createElement('canvas');
      } else if (typeof OffscreenCanvas !== 'undefined') {
        holder.canvas = new OffscreenCanvas(cw, ch);
      } else {
        return null;
      }
    }
    if (holder.canvas.width !== cw) holder.canvas.width = cw;
    if (holder.canvas.height !== ch) holder.canvas.height = ch;
    const sctx = holder.canvas.getContext('2d');
    if (!sctx) return null;
    sctx.clearRect(0, 0, cw, ch);
    return {canvas: holder.canvas, ctx: sctx};
  }

  /**
   * 解析时间线片段表（schedule）在时刻 t 下的确定性当前片段与上一段衔接信息。
   * schedule 项格式：{ action, start, end, loop?, speed?, flip?, x?, y?, height?, scale?, dofBlur? }
   */
  function evaluateSchedule(schedule, t, availableActions, defaultCrossfade) {
    if (!Array.isArray(schedule) || schedule.length === 0) return null;
    const now = Number(t) || 0;
    let idx = -1;
    for (let i = 0; i < schedule.length; i++) {
      const seg = schedule[i];
      const st = Number(seg.start ?? 0);
      const en = Number(seg.end ?? Infinity);
      if (now >= st && now < en) {
        idx = i;
        break;
      }
    }
    if (idx === -1) {
      idx = now < Number(schedule[0].start ?? 0) ? 0 : schedule.length - 1;
    }
    const cur = schedule[idx];
    const prev = idx > 0 ? schedule[idx - 1] : null;
    const curAction = normalizeClipAction(cur.action, availableActions);
    const prevAction = prev ? normalizeClipAction(prev.action, availableActions) : null;
    const segStart = Number(cur.start ?? 0);
    const elapsedSinceCut = Math.max(0, now - segStart);
    const crossfadeDur = Number(cur.transitionDuration ?? defaultCrossfade);

    return {
      segmentIndex: idx,
      segment: cur,
      clipAction: curAction,
      startTime: segStart,
      prevSegment: prev,
      prevClipAction: prevAction,
      elapsedSinceCut,
      crossfadeDuration: crossfadeDur,
    };
  }

  /**
   * 创建 12fps 序列帧角色实例：createClipActor({ manifest, frames, style })
   */
  function createClipActor(config = {}) {
    const manifest = config.manifest || {};
    const frames = config.frames || {};
    const style = String(config.style || manifest.style || 'plush-wool-felt');
    const defaultFps = Math.max(1, Number(manifest.fps ?? config.fps ?? DEFAULT_FPS));
    const defaultCrossfade = Math.max(0, Number(config.crossfadeDuration ?? DEFAULT_CROSSFADE));
    const manifestClips = manifest.clips || {};

    const availableActions = Object.keys(frames).filter(
      (k) => Array.isArray(frames[k]) && frames[k].length > 0,
    );
    const orderedActions = [
      ...CLIP_ACTIONS.filter((a) => availableActions.includes(a)),
      ...availableActions.filter((a) => !CLIP_ACTIONS.includes(a)).sort(),
    ];

    const scratchHolder = {canvas: null};

    function getClipMeta(clipAction) {
      const meta = manifestClips[clipAction] || {};
      const arr = frames[clipAction] || [];
      const firstImg = arr[0] || null;
      const w = Number(meta.width ?? manifest.width ?? (firstImg && (firstImg.naturalWidth || firstImg.width)) ?? 384);
      const h = Number(meta.height ?? manifest.height ?? (firstImg && (firstImg.naturalHeight || firstImg.height)) ?? 384);
      const anchor = meta.anchor || manifest.anchor || DEFAULT_ANCHOR;
      return {
        action: clipAction,
        fps: Number(meta.fps ?? defaultFps),
        frameCount: arr.length || Number(meta.frameCount ?? 0),
        duration: Number(meta.duration ?? (arr.length / defaultFps)),
        width: w,
        height: h,
        anchor: {
          x: Number(anchor.x ?? DEFAULT_ANCHOR.x),
          y: Number(anchor.y ?? DEFAULT_ANCHOR.y),
        },
        model: meta.model || null,
        firstVsLastMae: meta.firstVsLastMae ?? null,
      };
    }

    function capabilities() {
      const mappedSemantics = Object.entries(ACTION_TO_CLIP)
        .filter(([, target]) => orderedActions.includes(target))
        .map(([alias]) => alias);
      return Object.freeze({
        style,
        backend: 'clip-sequence',
        fps: defaultFps,
        deterministic: true,
        rigidScaleOnly: true,
        hasActor: orderedActions.length > 0,
        clipActions: Object.freeze([...orderedActions]),
        actions: Object.freeze(Array.from(new Set([...orderedActions, ...mappedSemantics]))),
        mattingModel: manifest.mattingModel || null,
        mattingLicense: manifest.mattingLicense || 'MIT',
      });
    }

    function resolveFrame(action, t = 0, opts = {}) {
      if (orderedActions.length === 0) {
        return {clipAction: null, frameIndex: -1, frameCount: 0, frame: null, progress: 0, airborneRatio: 0, atStandBoundary: true};
      }
      const clipAction = normalizeClipAction(action, orderedActions);
      const meta = getClipMeta(clipAction);
      const idxInfo = resolveClipFrameIndex(t, meta, opts);
      const arr = frames[clipAction] || [];
      const frame = arr[idxInfo.frameIndex] || arr[0] || null;
      const airborneRatio = getActionAirborneRatio(clipAction, idxInfo.progress);
      return {
        clipAction,
        meta,
        frame,
        airborneRatio,
        ...idxInfo,
      };
    }

    function drawSingleFrame(ctx, img, meta, x, y, scale, flip, frameAlpha, opts) {
      if (!img || frameAlpha <= 0.001) return;
      const drawW = meta.width * scale;
      const drawH = meta.height * scale;
      const drawX = -drawW * meta.anchor.x;
      const drawY = -drawH * meta.anchor.y;
      const dofBlur = Math.max(0, Number(opts.dofBlur ?? 0));
      const useKeyLight = opts.keyLight !== false;

      // 在真实浏览器 Canvas 下，若有 3200K 暖光统一调色，先绘制到离屏透明画布再 source-atop 上光，彻底避免污染背景
      let sourceDrawable = img;
      if (useKeyLight && img && typeof img === 'object') {
        const surface = getScratchSurface(scratchHolder, meta.width, meta.height);
        if (surface) {
          surface.ctx.drawImage(img, 0, 0, meta.width, meta.height);
          applyStudioKeyLight(
            surface.ctx,
            {x: 0, y: 0, w: meta.width, h: meta.height},
            typeof opts.keyLight === 'object' ? opts.keyLight : {strength: 1},
          );
          sourceDrawable = surface.canvas;
        }
      }

      ctx.save();
      ctx.globalAlpha *= frameAlpha;
      if (dofBlur > 0.01 && 'filter' in ctx) {
        ctx.filter = `blur(${dofBlur.toFixed(2)}px)`;
      }
      ctx.translate(x, y);
      // 严格等比刚体缩放（flip 仅水平镜像，绝不非等比压扁拉伸）
      ctx.scale(flip ? -scale : scale, scale);
      ctx.drawImage(
        sourceDrawable,
        -meta.width * meta.anchor.x,
        -meta.height * meta.anchor.y,
        meta.width,
        meta.height,
      );
      if (dofBlur > 0.01 && 'filter' in ctx) {
        ctx.filter = 'none';
      }
      ctx.restore();
    }

    function render(ctx, t = 0, transform = {}) {
      if (!ctx || orderedActions.length === 0) {
        return {drawn: false, backend: 'clip-sequence', reason: !ctx ? 'no-ctx' : 'no-clips'};
      }

      const alpha = clamp(Number(transform.alpha ?? 1), 0, 1);
      if (alpha <= 0.001) {
        return {drawn: false, backend: 'clip-sequence', alpha: 0};
      }

      // 支持两种驱动模式：直接单动作 + 可选跨动作柔切，或确定性时间线 schedule 数组
      let segEval = null;
      if (Array.isArray(transform.schedule) && transform.schedule.length > 0) {
        segEval = evaluateSchedule(transform.schedule, t, orderedActions, defaultCrossfade);
      }

      const seg = segEval ? segEval.segment : null;
      const reqAction = seg ? segEval.clipAction : (transform.action || 'idle_breathe');
      const startTime = seg ? segEval.startTime : Number(transform.startTime ?? 0);
      const loop = seg && seg.loop !== undefined ? seg.loop : (transform.loop !== false);
      const speed = Number((seg && seg.speed) ?? transform.speed ?? 1);

      const current = resolveFrame(reqAction, t, {startTime, loop, speed});
      if (!current.frame) {
        return {drawn: false, backend: 'clip-sequence', reason: 'missing-frame'};
      }

      const meta = current.meta;
      const x = Number((seg && seg.x) ?? transform.x) || 0;
      const y = Number((seg && seg.y) ?? transform.y) || 0;
      const flip = Boolean((seg && seg.flip) ?? transform.flip);
      const dofBlur = Math.max(0, Number((seg && seg.dofBlur) ?? transform.dofBlur ?? 0));

      let scale;
      if (Number.isFinite(Number((seg && seg.scale) ?? transform.scale))) {
        scale = Math.max(0.05, Number((seg && seg.scale) ?? transform.scale));
      } else {
        const targetH = Math.max(40, Number((seg && seg.height) ?? transform.height) || 460);
        // 用有效视觉高度（头顶到脚底约占画布 0.86）换算等比缩放
        const refBodyH = meta.height * 0.86;
        scale = targetH / Math.max(1, refBodyH);
      }

      // 判断是否需要跨动作柔切（优先在 stand 边界直接无缝接续，否则 0.15s 柔切）
      let prevResolved = null;
      let blendInfo = {mode: 'direct', prevAlpha: 0, nextAlpha: 1, blending: false};

      if (segEval && segEval.prevClipAction && segEval.prevClipAction !== current.clipAction) {
        const prevSeg = segEval.prevSegment;
        const prevEndT = Number(prevSeg.end ?? segEval.startTime);
        prevResolved = resolveFrame(segEval.prevClipAction, Math.max(0, prevEndT - 1e-4), {
          startTime: Number(prevSeg.start ?? 0),
          loop: prevSeg.loop !== false,
          speed: Number(prevSeg.speed ?? 1),
        });
        blendInfo = computeTransitionWeights(
          prevResolved.atStandBoundary && current.atStandBoundary,
          segEval.elapsedSinceCut,
          segEval.crossfadeDuration,
        );
      } else if (transform.prevAction) {
        const prevAct = normalizeClipAction(transform.prevAction, orderedActions);
        if (prevAct !== current.clipAction) {
          const prevT = Number(transform.prevTime ?? t);
          prevResolved = resolveFrame(prevAct, prevT, {
            startTime: Number(transform.prevStartTime ?? 0),
            loop: transform.prevLoop !== false,
          });
          const dur = Number(transform.transitionDuration ?? defaultCrossfade);
          const elapsed = Number.isFinite(Number(transform.transitionProgress))
            ? clamp(Number(transform.transitionProgress), 0, 1) * dur
            : Number(transform.transitionElapsed ?? dur);
          blendInfo = computeTransitionWeights(
            Boolean(transform.preferStandBoundary !== false && prevResolved.atStandBoundary),
            elapsed,
            dur,
          );
        }
      }

      const airborneRatio = Number.isFinite(Number(transform.airborneRatio))
        ? Number(transform.airborneRatio)
        : (blendInfo.blending && prevResolved
          ? current.airborneRatio * blendInfo.nextAlpha + prevResolved.airborneRatio * blendInfo.prevAlpha
          : current.airborneRatio);

      // 合成三件套 #1：脚底暗可可棕压陷接触阴影
      let shadowRes = null;
      if (transform.shadow !== false) {
        const shadowOpts = typeof transform.shadow === 'object' ? transform.shadow : {};
        shadowRes = drawWoolContactShadow(ctx, x, y, scale, {
          width: meta.width * scale * 0.72,
          airborneRatio,
          ...shadowOpts,
        });
      }

      // 渲染主体帧（含可选跨动作柔切 + 3200K 受光统一 + dofBlur）
      const drawOpts = {
        dofBlur,
        keyLight: transform.keyLight,
      };
      if (blendInfo.blending && prevResolved && prevResolved.frame && blendInfo.prevAlpha > 0.001) {
        drawSingleFrame(ctx, prevResolved.frame, prevResolved.meta, x, y, scale, flip, alpha * blendInfo.prevAlpha, drawOpts);
      }
      drawSingleFrame(ctx, current.frame, meta, x, y, scale, flip, alpha * blendInfo.nextAlpha, drawOpts);

      return {
        drawn: true,
        backend: 'clip-sequence',
        clipAction: current.clipAction,
        frameIndex: current.frameIndex,
        frameCount: current.frameCount,
        progress: current.progress,
        scale: Number(scale.toFixed(4)),
        airborneRatio,
        transition: blendInfo,
        shadow: shadowRes,
        dofBlur,
      };
    }

    return {
      capabilities,
      resolveFrame,
      drawWoolContactShadow,
      applyStudioKeyLight,
      render,
    };
  }

  const api = {
    CLIP_ACTIONS,
    ACTION_TO_CLIP,
    DEFAULT_FPS,
    DEFAULT_CROSSFADE,
    DEFAULT_ANCHOR,
    DEFAULT_STUDIO_LIGHT,
    normalizeClipAction,
    resolveClipFrameIndex,
    getActionAirborneRatio,
    computeTransitionWeights,
    evaluateSchedule,
    drawWoolContactShadow,
    applyStudioKeyLight,
    createClipActor,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.JACKY_CLIP_ACTOR = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
