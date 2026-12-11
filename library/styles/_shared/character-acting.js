/* IP 情景演绎与舞台因果互动引擎（library/styles/_shared/character-acting.js）
 *
 * 核心能力：
 *   1. 8 个叙事动作原语：walk / push_card / pull_reveal / point_target / jump_press / shock_back / sit_read / hold_prop
 *   2. 舞台因果联动计算器 evalActorStageLink(cue, t) -> { actorState, stageState }
 *      同步输出角色 6 部位关节状态与目标舞台元素（卡片位移/倾角、幕布揭开进度、按钮/柱状图触发暴涨、短微震）
 *   3. 6 种可换肤程序化矢量道具：megaphone / magnifier / lightbulb / document / wand / flag（另含 sit_read 专用 book / tablet）
 *   4. 兼容 custom / yazai 贴图与 2-4 帧序列帧的 drawActingSprite(ctx, spriteOrFrames, poseCfg, actingState, opts)
 *
 * 工程红线：
 *   - 零外部依赖，挂载 window.JACKY_CHARACTER_ACTING 并兼容 Node require
 *   - 零 ctx.strokeText、零 Math.random()、严格跨序 seek(t) 像素级确定性
 *   - 贴图与中性角色均严格遵守等比刚体缩放（|scaleX| === |scaleY|），贴图倾角严格限制在 ±8° 内
 */
(function (root) {
  'use strict';

  const TAU = Math.PI * 2;
  const ACTIONS = Object.freeze([
    'walk',
    'push_card',
    'pull_reveal',
    'point_target',
    'jump_press',
    'shock_back',
    'sit_read',
    'hold_prop',
  ]);

  const PROPS = Object.freeze([
    'megaphone',
    'magnifier',
    'lightbulb',
    'document',
    'wand',
    'flag',
  ]);

  const ALL_PROPS = Object.freeze([
    ...PROPS,
    'book',
    'tablet',
  ]);

  function getCharacterSlot() {
    if (root && root.JACKY_CHARACTER_SLOT) return root.JACKY_CHARACTER_SLOT;
    if (typeof require === 'function') {
      try {
        return require('./character-slot.js');
      } catch {
        /* 独立运行时回退内置主题 */
      }
    }
    return null;
  }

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

  function inOutCubic(t) {
    const k = clamp(t);
    return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
  }

  function outBack(t, s = 1.55) {
    const k = clamp(t) - 1;
    return 1 + (s + 1) * k * k * k + s * k * k;
  }

  function dampedBounce(t, freq = 14, decay = 5.5) {
    const k = Math.max(0, t);
    return Math.exp(-decay * k) * Math.sin(freq * k);
  }

  function stepT(t, fps) {
    if (!fps || fps >= 30) return t;
    return Math.floor(t * fps) / fps;
  }

  function getTheme(styleId) {
    const slot = getCharacterSlot();
    if (slot && typeof slot.getStyleTheme === 'function') {
      return slot.getStyleTheme(styleId);
    }
    return {
      id: styleId || 'os-pop-collage',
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
    };
  }

  function normalizeAction(action) {
    const raw = String(action || 'walk').trim().toLowerCase();
    if (ACTIONS.includes(raw)) return raw;
    if (raw === 'push') return 'push_card';
    if (raw === 'pull' || raw === 'reveal') return 'pull_reveal';
    if (raw === 'point') return 'point_target';
    if (raw === 'jump' || raw === 'press' || raw === 'stomp') return 'jump_press';
    if (raw === 'shock' || raw === 'surprise') return 'shock_back';
    if (raw === 'sit' || raw === 'read') return 'sit_read';
    if (raw === 'prop' || raw === 'hold') return 'hold_prop';
    return 'walk';
  }

  function resolvePoint(pt, fallbackX = 400, fallbackY = 760) {
    if (Array.isArray(pt) && pt.length >= 2) {
      return {x: Number(pt[0]) || 0, y: Number(pt[1]) || 0};
    }
    if (pt && typeof pt === 'object') {
      return {
        x: Number.isFinite(Number(pt.x)) ? Number(pt.x) : fallbackX,
        y: Number.isFinite(Number(pt.y)) ? Number(pt.y) : fallbackY,
      };
    }
    return {x: fallbackX, y: fallbackY};
  }

  function resolveRect(rect, fallback = {x: 680, y: 360, w: 460, h: 320}) {
    if (!rect || typeof rect !== 'object') return {...fallback};
    return {
      x: Number.isFinite(Number(rect.x)) ? Number(rect.x) : fallback.x,
      y: Number.isFinite(Number(rect.y)) ? Number(rect.y) : fallback.y,
      w: Number.isFinite(Number(rect.w)) ? Number(rect.w) : fallback.w,
      h: Number.isFinite(Number(rect.h)) ? Number(rect.h) : fallback.h,
    };
  }

  function makeNeutralParts() {
    return {
      head: {rot: 0, dx: 0, dy: 0},
      torso: {lean: 0, dx: 0, dy: 0, scarfSwing: 0},
      leftArm: {angle: 2.05, bend: 0.25, reach: 0.88, layer: 'back'},
      rightArm: {angle: 1.08, bend: -0.25, reach: 0.88, layer: 'front'},
      legs: {mode: 'stand', leftAngle: 0, rightAngle: 0, leftLift: 0, rightLift: 0, crouch: 0},
      face: {kind: 'happy', lookX: 0, lookY: 0},
      propSlot: null,
    };
  }

  /**
   * 舞台因果联动核心计算器：evalActorStageLink(cue, t) -> { actorState, stageState }
   *
   * cue 字段：
   *   - action       : 'walk' | 'push_card' | 'pull_reveal' | 'point_target' | 'jump_press' | 'shock_back' | 'sit_read' | 'hold_prop'
   *   - t0           : 动作起始时间（秒，默认 0）
   *   - dur          : 动作持续时长（秒，默认 1.4）
   *   - actorStart   : {x, y} 角色起点脚底坐标
   *   - actorEnd     : {x, y} 角色终点脚底坐标（省略时按 action 自动推导）
   *   - targetRect   : {x, y, w, h} 舞台交互目标（卡片 / 幕布 / 按钮或柱子 / 指向目标）
   *   - targetPoint  : {x, y} 精确指向点（point_target 优先使用，否则取 targetRect 中心）
   *   - styleId      : 风格 ID（用于同步定格帧率 stepFps 与情绪爆发样式）
   *   - prop         : 道具名（hold_prop 默认 'megaphone'，sit_read 默认 'book'）
   *   - actorHeight  : 角色参考高度（用于肩部指向角度与手距估算，默认 280）
   *   - initialOffset: push_card 卡片初始偏移量（默认按推入方向自动取 ±220）
   */
  function evalActorStageLink(cue = {}, t = 0) {
    const action = normalizeAction(cue.action);
    const styleId = cue.styleId || 'os-pop-collage';
    const theme = getTheme(styleId);
    const rawT = Number(t) || 0;
    const st = stepT(rawT, theme.stepFps);
    const t0 = Number(cue.t0) || 0;
    const dur = Math.max(0.08, Number(cue.dur) || 1.4);
    const rawP = (st - t0) / dur;
    const p = clamp(rawP, 0, 1);
    const active = st >= t0 && st <= t0 + dur;
    const actorH = Math.max(80, Number(cue.actorHeight ?? cue.h) || 280);

    const start = resolvePoint(cue.actorStart, 360, 760);
    const targetRect = resolveRect(cue.targetRect, {x: start.x + 220, y: start.y - 300, w: 420, h: 280});
    const end = cue.actorEnd ? resolvePoint(cue.actorEnd, start.x + 240, start.y) : {...start};

    const parts = makeNeutralParts();
    const actorState = {
      action,
      styleId,
      t: st,
      progress: p,
      phase: rawP < 0 ? 'before' : (rawP > 1 ? 'settled' : 'active'),
      x: start.x,
      y: start.y,
      dx: 0,
      dy: 0,
      hopY: 0,
      tiltDeg: 0,
      flip: Boolean(cue.flip),
      pose: 'stand',
      face: 'happy',
      parts,
      emotionBurst: null,
      prop: null,
      targetPoint: null,
      frameIndex: 0,
      active,
    };

    const stageState = {
      dx: 0,
      dy: 0,
      scale: 1,
      rotationDeg: 0,
      revealProgress: 0,
      triggerProgress: 0,
      triggered: false,
      impactPulse: 0,
      shakeX: 0,
      shakeY: 0,
      contact: false,
      active,
    };

    if (action === 'walk') {
      const moveP = inOutCubic(p);
      const travelDx = end.x - start.x;
      const travelDy = end.y - start.y;
      actorState.x = lerp(start.x, end.x, moveP);
      actorState.y = lerp(start.y, end.y, moveP);
      if (Math.abs(travelDx) > 2 && cue.flip === undefined) {
        actorState.flip = travelDx < 0;
      }

      const strideCount = Math.max(2, Number(cue.strides) || Math.round(Math.hypot(travelDx, travelDy) / (actorH * 0.42)) || 3);
      const env = rawP <= 0 || rawP >= 1 ? 0 : Math.sin(clamp(p) * Math.PI);
      const walkFade = clamp(Math.min(p * 6, (1 - p) * 6), 0, 1);
      const walkAmp = active ? Math.max(0.35, walkFade) : 0;
      const phase = p * strideCount * TAU;
      const strideSin = Math.sin(phase) * walkAmp;
      const strideCos = Math.cos(phase) * walkAmp;

      actorState.hopY = -Math.abs(strideSin) * actorH * 0.045;
      actorState.tiltDeg = clamp(3.2 * walkAmp + strideCos * 1.4, -8, 8);
      actorState.pose = 'wave';
      actorState.face = 'happy';
      actorState.frameIndex = Math.floor(p * strideCount * 2) % 4;

      parts.torso.lean = 0.09 * walkAmp;
      parts.torso.scarfSwing = -0.22 * walkAmp + strideSin * 0.16;
      parts.head.rot = -0.04 * walkAmp + Math.sin(phase * 2) * 0.03 * walkAmp;
      parts.legs.mode = 'walk';
      parts.legs.leftAngle = strideSin * 0.52;
      parts.legs.rightAngle = -strideSin * 0.52;
      parts.legs.leftLift = Math.max(0, strideCos) * 0.045;
      parts.legs.rightLift = Math.max(0, -strideCos) * 0.045;
      // 手臂与同侧腿反向摆动（真实自然步态）
      parts.leftArm = {angle: 1.58 - strideSin * 0.65, bend: 0.34, reach: 0.92, layer: 'back'};
      parts.rightArm = {angle: 1.58 + strideSin * 0.65, bend: -0.34, reach: 0.92, layer: 'front'};
      parts.face = {kind: 'happy', lookX: 0.45 * (0.4 + 0.6 * env), lookY: 0};

      stageState.revealProgress = moveP;
      stageState.active = rawP >= 0;
    } else if (action === 'push_card') {
      const targetCenterX = targetRect.x + targetRect.w * 0.5;
      const dir = cue.pushDirection === 'left'
        ? -1
        : (cue.pushDirection === 'right' ? 1 : (start.x <= targetCenterX ? 1 : -1));
      const initialOffset = Number.isFinite(Number(cue.initialOffset))
        ? Number(cue.initialOffset)
        : (dir > 0 ? -Math.max(160, targetRect.w * 0.48) : Math.max(160, targetRect.w * 0.48));
      const contactP = clamp(Number(cue.contactAt ?? 0.22), 0.08, 0.45);
      const settleP = 0.88;
      const handReachPx = actorH * 0.53;
      const cardEdgeX = dir > 0 ? targetRect.x : (targetRect.x + targetRect.w);

      actorState.flip = dir < 0;
      actorState.pose = 'point';

      if (rawP < 0) {
        // 动作尚未开始：卡片停在初始偏位，角色在起始位准备
        stageState.dx = initialOffset;
        stageState.rotationDeg = dir * -2.2;
        stageState.contact = false;
        actorState.x = start.x;
        actorState.y = start.y;
        parts.face = {kind: 'determined', lookX: 0.6, lookY: 0};
      } else if (p < contactP) {
        // 蓄力上步靠近卡片边缘，尚未推动
        const ap = inOutCubic(p / contactP);
        const touchActorX = cardEdgeX + initialOffset - dir * handReachPx;
        actorState.x = lerp(start.x, touchActorX, ap);
        actorState.y = start.y;
        actorState.hopY = -Math.sin(ap * Math.PI) * actorH * 0.025;
        actorState.tiltDeg = lerp(0, 5.5, ap);
        actorState.frameIndex = ap > 0.5 ? 1 : 0;

        parts.torso.lean = lerp(0, 0.24, ap);
        parts.torso.scarfSwing = -0.18 * ap;
        parts.head.rot = -0.08 * ap;
        parts.legs.leftAngle = -0.26 * ap;
        parts.legs.rightAngle = 0.24 * ap;
        parts.leftArm = {angle: lerp(2.0, -0.08, ap), bend: 0.12, reach: lerp(0.88, 1.12, ap), layer: 'back'};
        parts.rightArm = {angle: lerp(1.1, 0.06, ap), bend: -0.12, reach: lerp(0.88, 1.15, ap), layer: 'front'};
        parts.face = {kind: 'determined', lookX: 0.72, lookY: 0};

        stageState.dx = initialOffset;
        stageState.rotationDeg = dir * -2.2;
        stageState.contact = false;
      } else {
        // 手掌抵住卡片边缘，发力推进到位并带轻微阻尼回稳
        const pushP = clamp((p - contactP) / (settleP - contactP), 0, 1);
        const heavyEase = 1 - Math.pow(1 - pushP, 2.6);
        const settleLocal = p > settleP ? (p - settleP) / (1 - settleP) : 0;
        const bounceTail = p > settleP ? dampedBounce(settleLocal * 0.9, 10, 4.2) * (Math.abs(initialOffset) * 0.032) * dir : 0;
        const cardDx = rawP >= 1 ? 0 : lerp(initialOffset, 0, heavyEase) + bounceTail;

        const effort = p <= settleP ? (1 - pushP * 0.35) : lerp(0.65, 0.12, outCubic(settleLocal));
        const stridePulse = Math.sin(pushP * Math.PI * 3) * (p < settleP ? 1 : 0);

        actorState.x = cardEdgeX + cardDx - dir * (handReachPx + lerp(0, 8, settleLocal));
        actorState.y = start.y;
        actorState.hopY = -Math.abs(stridePulse) * actorH * 0.02;
        actorState.tiltDeg = clamp(7.2 * effort, -8, 8);
        actorState.face = p < settleP ? 'exert' : 'happy';
        actorState.frameIndex = p < settleP ? (2 + (Math.floor(pushP * 4) % 2)) : 0;

        parts.torso.lean = lerp(0.06, 0.30, effort);
        parts.torso.scarfSwing = -0.32 * effort;
        parts.head.rot = -0.10 * effort;
        parts.legs.mode = 'walk';
        parts.legs.leftAngle = -0.34 * effort + stridePulse * 0.14;
        parts.legs.rightAngle = 0.24 * effort - stridePulse * 0.14;
        parts.leftArm = {angle: -0.08, bend: 0.08, reach: 1.18, layer: 'back'};
        parts.rightArm = {angle: 0.06, bend: -0.08, reach: 1.22, layer: 'front'};
        parts.face = {kind: p < settleP ? 'exert' : 'happy', lookX: 0.78, lookY: -0.05};

        stageState.dx = cardDx;
        stageState.rotationDeg = rawP >= 1 ? 0 : dir * (2.6 * effort * (1 - pushP * 0.5) + (p > settleP ? dampedBounce(settleLocal, 12, 5) * 1.4 : 0));
        stageState.revealProgress = heavyEase;
        stageState.triggerProgress = heavyEase;
        stageState.triggered = pushP >= 0.95;
        stageState.impactPulse = p > settleP ? Math.exp(-8 * settleLocal) * 0.55 : 0;
        stageState.contact = p <= settleP + 0.06;
      }
    } else if (action === 'pull_reveal') {
      const pullDir = cue.pullDirection === 'right' ? 1 : -1; // 默认向左拉开幕布
      const pullDist = Number.isFinite(Number(cue.pullDistance)) ? Number(cue.pullDistance) : Math.max(180, targetRect.w * 0.78);
      const grabP = 0.16;
      const faceRight = pullDir < 0; // 向左倒退拉扯时面向右侧幕布
      actorState.flip = !faceRight;
      actorState.pose = 'wave';

      if (rawP < 0) {
        actorState.x = start.x;
        actorState.y = start.y;
        stageState.revealProgress = 0;
        stageState.dx = 0;
        parts.face = {kind: 'determined', lookX: 0.6, lookY: 0};
      } else if (p < grabP) {
        const gp = outCubic(p / grabP);
        actorState.x = start.x;
        actorState.y = start.y;
        actorState.tiltDeg = lerp(0, 4.5, gp);
        parts.torso.lean = 0.14 * gp;
        parts.leftArm = {angle: lerp(2.0, -0.18, gp), bend: 0.15, reach: lerp(0.88, 1.16, gp), layer: 'back'};
        parts.rightArm = {angle: lerp(1.1, -0.02, gp), bend: -0.15, reach: lerp(0.88, 1.2, gp), layer: 'front'};
        parts.face = {kind: 'determined', lookX: 0.75, lookY: 0};
        stageState.revealProgress = 0;
        stageState.contact = gp > 0.7;
      } else {
        const rp = clamp((p - grabP) / (1 - grabP), 0, 1);
        const eased = lerp(rp, inOutCubic(rp), 0.5);
        const effort = Math.sin(rp * Math.PI) * 0.85 + (1 - rp) * 0.15;
        const braceStep = Math.sin(rp * Math.PI * 3) * (1 - rp * 0.4);

        actorState.x = start.x + pullDir * pullDist * 0.58 * eased;
        actorState.y = start.y;
        actorState.hopY = -Math.abs(braceStep) * actorH * 0.022;
        actorState.tiltDeg = clamp(-7.4 * effort, -8, 8);
        actorState.face = rp < 0.86 ? 'exert' : 'star';
        actorState.frameIndex = Math.floor(rp * 4) % 4;

        // 后仰发力拉扯姿势：躯干后倾、前脚蹬地、双臂向前伸直抓紧幕布边
        parts.torso.lean = -0.26 * effort;
        parts.torso.scarfSwing = 0.36 * effort;
        parts.head.rot = 0.08 * effort;
        parts.legs.mode = 'walk';
        parts.legs.leftAngle = -0.32 * effort - braceStep * 0.12;
        parts.legs.rightAngle = 0.36 * effort + braceStep * 0.12;
        parts.leftArm = {angle: -0.16, bend: 0.06, reach: 1.22, layer: 'back'};
        parts.rightArm = {angle: 0.02, bend: -0.06, reach: 1.25, layer: 'front'};
        parts.face = {kind: rp < 0.86 ? 'exert' : 'star', lookX: 0.82, lookY: -0.08};

        stageState.revealProgress = eased;
        stageState.triggerProgress = eased;
        stageState.triggered = eased >= 0.85;
        stageState.dx = pullDir * pullDist * eased;
        stageState.contact = true;
      }
    } else if (action === 'point_target') {
      const tp = cue.targetPoint
        ? resolvePoint(cue.targetPoint, targetRect.x + targetRect.w * 0.5, targetRect.y + targetRect.h * 0.5)
        : {x: targetRect.x + targetRect.w * 0.5, y: targetRect.y + targetRect.h * 0.5};
      actorState.x = start.x;
      actorState.y = start.y;
      const shouldFlip = cue.flip !== undefined ? Boolean(cue.flip) : (tp.x < start.x - 10);
      actorState.flip = shouldFlip;
      const flipSign = shouldFlip ? -1 : 1;

      // 估算肩部在画布中的真实坐标并求解精确指向角度
      const shoulderWorldX = start.x + flipSign * actorH * 0.16;
      const shoulderWorldY = start.y - actorH * 0.48;
      const dxWorld = tp.x - shoulderWorldX;
      const dyWorld = tp.y - shoulderWorldY;
      const localDx = dxWorld * flipSign;
      const aimAngle = Math.atan2(dyWorld, Math.max(24, localDx));
      const aimP = outBack(clamp(p / 0.42, 0, 1), 1.25);
      const settleAim = lerp(1.05, aimAngle, clamp(aimP, 0, 1.08));
      const pulse = active ? Math.sin(p * TAU * 2) * 0.035 : 0;

      actorState.pose = 'point';
      actorState.face = 'happy';
      actorState.tiltDeg = clamp(lerp(0, 3.8, clamp(p / 0.35)), -8, 8);
      actorState.targetPoint = {x: tp.x, y: tp.y, angleRad: aimAngle, worldAngleRad: Math.atan2(dyWorld, dxWorld)};
      actorState.frameIndex = p > 0.25 ? 1 : 0;

      parts.torso.lean = lerp(0, 0.11, outCubic(clamp(p / 0.35)));
      parts.torso.scarfSwing = -0.14 * outCubic(clamp(p / 0.35));
      parts.head.rot = clamp(aimAngle * 0.28, -0.26, 0.24) * outCubic(clamp(p / 0.38));
      parts.leftArm = {angle: 2.15, bend: 0.3, reach: 0.84, layer: 'back'};
      parts.rightArm = {
        angle: settleAim + pulse,
        bend: 0.06,
        reach: lerp(0.88, 1.22, outCubic(clamp(p / 0.36))),
        layer: 'front',
      };
      parts.face = {
        kind: 'happy',
        lookX: clamp(localDx / (actorH * 1.4), -0.85, 0.85),
        lookY: clamp(dyWorld / (actorH * 1.4), -0.7, 0.7),
      };

      const glowP = outCubic(clamp((p - 0.18) / 0.45, 0, 1));
      stageState.triggerProgress = glowP;
      stageState.revealProgress = glowP;
      stageState.triggered = glowP >= 0.65;
      stageState.scale = 1 + 0.04 * glowP;
      stageState.impactPulse = active && p > 0.25 ? (0.5 + 0.5 * Math.sin((p - 0.25) * Math.PI * 4)) * 0.5 : 0;
    } else if (action === 'jump_press') {
      const crouchEnd = 0.22;
      const landAt = 0.56;
      const landX = cue.actorEnd
        ? end.x
        : (cue.targetRect ? targetRect.x + targetRect.w * 0.5 : start.x + actorH * 0.35);
      const landY = cue.actorEnd
        ? end.y
        : (cue.targetRect ? targetRect.y : start.y);
      const jumpH = Math.max(actorH * 0.42, Number(cue.jumpHeight) || actorH * 0.55);

      if (cue.flip === undefined && Math.abs(landX - start.x) > 8) {
        actorState.flip = landX < start.x;
      }
      actorState.pose = 'idea';

      if (rawP < 0) {
        actorState.x = start.x;
        actorState.y = start.y;
        stageState.triggered = false;
        stageState.triggerProgress = 0;
      } else if (p < crouchEnd) {
        // 阶段 1：蓄力下蹲
        const cp = inOutCubic(p / crouchEnd);
        actorState.x = start.x;
        actorState.y = start.y;
        actorState.tiltDeg = lerp(0, 5.2, cp);
        actorState.frameIndex = 0;

        parts.legs.mode = 'stand';
        parts.legs.crouch = 0.32 * cp;
        parts.torso.lean = 0.20 * cp;
        parts.torso.scarfSwing = -0.15 * cp;
        parts.head.rot = -0.10 * cp;
        parts.leftArm = {angle: lerp(2.05, 2.55, cp), bend: 0.35, reach: 0.9, layer: 'back'};
        parts.rightArm = {angle: lerp(1.08, 2.35, cp), bend: -0.35, reach: 0.9, layer: 'front'};
        parts.face = {kind: 'determined', lookX: 0.5, lookY: -0.25};

        stageState.triggered = false;
        stageState.triggerProgress = 0;
      } else if (p < landAt) {
        // 阶段 2：抛物线起跳腾空
        const jp = (p - crouchEnd) / (landAt - crouchEnd);
        const arc = 4 * jp * (1 - jp);
        actorState.x = lerp(start.x, landX, inOutCubic(jp));
        actorState.y = lerp(start.y, landY, jp);
        actorState.hopY = -jumpH * arc;
        actorState.tiltDeg = clamp(lerp(-6.5, 6.5, jp), -8, 8);
        actorState.face = 'star';
        actorState.frameIndex = jp < 0.5 ? 1 : 2;

        parts.legs.mode = 'jump';
        parts.legs.crouch = 0.08 * arc;
        parts.legs.leftAngle = lerp(-0.35, 0.25, jp);
        parts.legs.rightAngle = lerp(0.42, -0.15, jp);
        parts.legs.leftLift = 0.08 * arc;
        parts.legs.rightLift = 0.11 * arc;
        parts.torso.lean = lerp(-0.14, 0.18, jp);
        parts.torso.scarfSwing = lerp(0.45, -0.38, jp);
        parts.head.rot = lerp(-0.1, 0.1, jp);
        parts.leftArm = {angle: lerp(-2.35, -1.75, jp), bend: 0.25, reach: 1.05, layer: 'back'};
        parts.rightArm = {angle: lerp(-0.82, -0.25, jp), bend: -0.25, reach: 1.05, layer: 'front'};
        parts.face = {kind: 'star', lookX: 0.4, lookY: jp > 0.55 ? 0.55 : -0.35};

        stageState.triggered = false;
        stageState.triggerProgress = 0;
      } else {
        // 阶段 3：落脚踩下按钮/触发目标暴涨 + 短微震反馈
        const postP = clamp((p - landAt) / (1 - landAt), 0, 1);
        const impact = Math.exp(-9.5 * postP);
        const surge = outBack(clamp(postP / 0.58, 0, 1), 1.35);
        const compress = Math.exp(-12 * postP) * 0.28;

        actorState.x = landX;
        actorState.y = landY;
        actorState.hopY = -Math.sin(clamp(postP * 2.2, 0, 1) * Math.PI) * actorH * 0.04;
        actorState.tiltDeg = clamp(dampedBounce(postP, 16, 6.5) * 4.2, -8, 8);
        actorState.face = 'star';
        actorState.frameIndex = 3;
        actorState.emotionBurst = impact > 0.08 ? {intensity: clamp(impact * 1.15, 0, 1), dx: 0.35, dy: -0.15} : null;

        parts.legs.mode = 'stand';
        parts.legs.crouch = compress;
        parts.torso.lean = 0.16 * impact;
        parts.torso.scarfSwing = -0.35 * impact;
        parts.head.rot = 0.06 * impact;
        parts.leftArm = {angle: lerp(-2.2, -2.05, postP), bend: 0.28, reach: 1.02, layer: 'back'};
        parts.rightArm = {angle: lerp(-0.85, -0.68, postP), bend: -0.32, reach: 1.06, layer: 'front'};
        parts.face = {kind: 'star', lookX: 0.25, lookY: 0};

        stageState.triggered = true;
        stageState.triggerProgress = clamp(surge, 0, 1.15);
        stageState.revealProgress = clamp(postP / 0.5, 0, 1);
        stageState.dy = 12 * impact; // 按钮被踩下凹陷位移
        stageState.scale = 1 + 0.14 * clamp(surge, 0, 1);
        stageState.impactPulse = impact;
        stageState.shakeX = Math.sin(postP * 48) * 6.5 * impact;
        stageState.shakeY = Math.cos(postP * 42) * 5.2 * impact;
        stageState.contact = true;
      }
    } else if (action === 'shock_back') {
      const peakP = 0.28;
      const recoilDist = Math.max(24, Number(cue.recoilDistance) || actorH * 0.16);
      const env = p < peakP
        ? outCubic(p / peakP)
        : lerp(1, 0.32, inOutCubic((p - peakP) / (1 - peakP)));
      const burstEnv = p < 0.12
        ? outCubic(p / 0.12)
        : clamp(1 - (p - 0.12) / 0.82, 0, 1);
      const jumpBack = p < 0.42 ? Math.sin((p / 0.42) * Math.PI) : 0;

      actorState.x = start.x - (actorState.flip ? -1 : 1) * recoilDist * env;
      actorState.y = start.y;
      actorState.hopY = -jumpBack * actorH * 0.11;
      actorState.tiltDeg = clamp(-7.8 * env, -8, 8);
      actorState.pose = 'idea';
      actorState.face = 'surprised';
      actorState.frameIndex = p < 0.35 ? 1 : 2;
      actorState.emotionBurst = {intensity: burstEnv, dx: 0.56, dy: -0.26};

      parts.torso.lean = -0.28 * env;
      parts.torso.scarfSwing = 0.52 * env;
      parts.head.rot = -0.20 * env;
      parts.head.dx = -0.04 * env;
      parts.legs.mode = jumpBack > 0.15 ? 'jump' : 'stand';
      parts.legs.leftAngle = -0.22 * env;
      parts.legs.rightAngle = 0.34 * env;
      parts.legs.rightLift = 0.06 * jumpBack;
      parts.leftArm = {angle: -2.35, bend: 0.48, reach: 0.98, layer: 'back'};
      parts.rightArm = {angle: -0.78, bend: -0.48, reach: 0.98, layer: 'front'};
      parts.face = {kind: 'surprised', lookX: 0.45, lookY: -0.1};

      const impact = p < 0.5 ? Math.exp(-7 * p) : 0;
      stageState.impactPulse = impact;
      stageState.triggerProgress = burstEnv;
      stageState.triggered = rawP >= 0;
      stageState.shakeX = Math.sin(p * 55) * 7 * impact;
      stageState.shakeY = Math.cos(p * 47) * 5 * impact;
      stageState.scale = 1 + 0.06 * impact;
    } else if (action === 'sit_read') {
      const propKind = ALL_PROPS.includes(String(cue.prop || '').toLowerCase()) ? String(cue.prop).toLowerCase() : 'book';
      const breath = Math.sin(st * 1.8);
      const pageTurn = Math.sin(st * 1.15);

      actorState.x = start.x;
      actorState.y = start.y;
      actorState.hopY = 0;
      actorState.tiltDeg = clamp(breath * 1.2, -8, 8);
      actorState.pose = 'stand';
      actorState.face = 'read';
      actorState.prop = {kind: propKind, anchor: 'bothHands'};
      actorState.frameIndex = Math.floor(st * 1.2) % 2;

      parts.legs.mode = 'sit';
      parts.torso.lean = 0.07 + breath * 0.018;
      parts.torso.scarfSwing = 0.04 + breath * 0.03;
      parts.head.rot = 0.11 + breath * 0.025;
      parts.head.dy = breath * 0.008;
      // 双手捧书/平板（带轻柔翻页微动）
      parts.leftArm = {angle: 0.48, bend: 0.42, reach: 0.78, layer: 'front'};
      parts.rightArm = {angle: 0.56 + pageTurn * 0.06, bend: 0.36, reach: 0.84, layer: 'front'};
      parts.face = {kind: 'read', lookX: 0.35, lookY: 0.45};
      parts.propSlot = {
        kind: propKind,
        anchor: 'bothHands',
        dx: 28,
        dy: -6 + breath * 2.5,
        scale: 1.12,
        rot: -0.06 + pageTurn * 0.03,
      };

      stageState.revealProgress = clamp(p, 0, 1);
      stageState.active = rawP >= 0;
    } else if (action === 'hold_prop') {
      const requested = String(cue.prop || 'megaphone').toLowerCase();
      const propKind = ALL_PROPS.includes(requested) ? requested : 'megaphone';
      const liftP = outBack(clamp(p / 0.45, 0, 1), 1.3);
      const sway = Math.sin(st * 3.8);

      actorState.x = start.x;
      actorState.y = start.y;
      actorState.hopY = -Math.abs(sway) * actorH * 0.012;
      actorState.tiltDeg = clamp(sway * 2.2, -8, 8);
      actorState.pose = 'approve';
      actorState.face = propKind === 'lightbulb' ? 'star' : (propKind === 'magnifier' ? 'thinking' : 'happy');
      actorState.prop = {kind: propKind, anchor: 'rightHand'};
      actorState.frameIndex = p > 0.35 ? 1 : 0;

      const armTargetAngle = propKind === 'flag' || propKind === 'lightbulb' || propKind === 'wand'
        ? -0.92
        : (propKind === 'document' ? -0.25 : -0.45);
      parts.torso.lean = 0.05 * clamp(liftP, 0, 1);
      parts.torso.scarfSwing = -0.12 + sway * 0.08;
      parts.head.rot = 0.04 + sway * 0.03;
      parts.leftArm = {
        angle: propKind === 'document' ? 0.55 : 2.1,
        bend: 0.32,
        reach: 0.86,
        layer: propKind === 'document' ? 'front' : 'back',
      };
      parts.rightArm = {
        angle: lerp(1.05, armTargetAngle, clamp(liftP, 0, 1.06)) + sway * 0.05,
        bend: -0.34,
        reach: lerp(0.88, 1.06, clamp(liftP, 0, 1)),
        layer: 'front',
      };
      parts.face = {
        kind: actorState.face,
        lookX: 0.45,
        lookY: propKind === 'lightbulb' ? -0.35 : 0,
      };
      parts.propSlot = {
        kind: propKind,
        anchor: 'rightHand',
        dx: propKind === 'megaphone' ? 18 : 10,
        dy: propKind === 'lightbulb' || propKind === 'flag' ? -18 : -6,
        scale: 1.15 * lerp(0.65, 1, clamp(liftP, 0, 1)),
        rot: sway * 0.06,
      };

      stageState.triggerProgress = clamp(liftP, 0, 1);
      stageState.revealProgress = clamp(liftP, 0, 1);
      stageState.triggered = p >= 0.38;
      stageState.scale = 1 + 0.04 * clamp(liftP, 0, 1);
    }

    return {actorState, stageState};
  }

  /** 绘制 6+2 种主题换肤程序化矢量道具（透传至 character-slot.js 矢量道具库）。 */
  function drawProp(ctx, propKind, x, y, opts = {}) {
    const slot = getCharacterSlot();
    if (slot && typeof slot.drawVectorProp === 'function') {
      return slot.drawVectorProp(ctx, propKind, x, y, opts);
    }
    return false;
  }

  /** 绘制风格化情绪爆发符号（漫画闪电 / 手绘惊叹 / 毛绒星花 / 水墨飞白）。 */
  function drawEmotionBurst(ctx, x, y, intensity, opts = {}) {
    const slot = getCharacterSlot();
    const theme = opts.theme || getTheme(opts.styleId || 'os-pop-collage');
    if (slot && typeof slot.drawStyleEmotionBurst === 'function') {
      slot.drawStyleEmotionBurst(ctx, x, y, intensity, theme, Number(opts.scale) || 1);
      return true;
    }
    return false;
  }

  /** 绘制 point_target 的目标指示光晕与风格化批注准星（纯矢量，零 strokeText）。 */
  function drawTargetCallout(ctx, targetPoint, progress = 1, opts = {}) {
    const p = clamp(progress, 0, 1);
    if (!ctx || !targetPoint || p <= 0.02) return false;
    const theme = opts.theme || getTheme(opts.styleId || 'os-pop-collage');
    const r = (Number(opts.radius) || 28) * lerp(0.55, 1, outBack(p, 1.3));
    const sw = Math.max(2, (theme.strokeWidth || 3.4) * 0.75);
    const t = Number(opts.t) || 0;
    const pulse = 1 + 0.08 * Math.sin(t * 5.5);

    ctx.save();
    ctx.translate(targetPoint.x, targetPoint.y);
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * clamp(p * 1.4, 0, 1);

    // 外圈呼吸光环
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.32 * pulse, 0, TAU);
    ctx.strokeStyle = theme.accentA;
    ctx.lineWidth = sw * 0.7;
    ctx.globalAlpha *= 0.42;
    ctx.stroke();

    // 主圈
    ctx.globalAlpha = (opts.alpha ?? 1) * clamp(p * 1.4, 0, 1);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.strokeStyle = theme.accentA;
    ctx.lineWidth = sw;
    ctx.stroke();

    // 四向批注刻度
    ctx.strokeStyle = theme.stroke;
    ctx.lineWidth = sw * 0.75;
    ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (r * 0.72), Math.sin(a) * (r * 0.72));
      ctx.lineTo(Math.cos(a) * (r * 1.24), Math.sin(a) * (r * 1.24));
      ctx.stroke();
    }

    // 中心实心锚点
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(4, r * 0.2), 0, TAU);
    ctx.fillStyle = theme.accentA;
    ctx.fill();
    ctx.restore();
    return true;
  }

  /** 将动作情绪名映射为各风格芽仔面罩标准表情名。 */
  function mapActingFaceToYazai(face, action) {
    const raw = String(face || '').toLowerCase();
    if (raw === 'surprised' || raw === 'shock' || action === 'shock_back') return 'surprise';
    if (raw === 'star' || raw === 'idea' || action === 'jump_press') return 'star';
    if (raw === 'exert' || raw === 'determined' || action === 'push_card' || action === 'pull_reveal') return 'focus';
    if (raw === 'thinking' || raw === 'think') return 'idle';
    if (raw === 'read') return 'happy';
    if (raw === 'cool') return 'cool';
    if (raw === 'blink') return 'blink';
    return 'happy';
  }

  /**
   * 兼容 custom / yazai 贴图、2-4 帧序列帧与多姿势表的演艺绘制函数：
   *   drawActingSprite(ctx, spriteOrFrames, poseCfg, actingState, opts)
   *
   * 特性：
   *   - 支持单张图片 img、[{img, cfg}] / [img0, img1, ...] 轻量序列帧数组，或按动作自动挑选的多姿势表
   *   - 自动支持芽仔空白面罩动态像素表情联动（通过 opts.drawFace(ctx, visorBox, faceName, t) + poseCfg.visor）
   *   - 应用走位路径 (x, y, hopY)、推动/受惊倾角（严格限幅 ±8°）、情绪爆发与道具叠层（贴合 handR/handL 锚点）
   *   - 严格遵守等比刚体缩放 |scaleX| === |scaleY|（绝不压扁头盔或扭曲人脸）
   */
  function drawActingSprite(ctx, spriteOrFrames, poseCfg, actingState = {}, opts = {}) {
    if (!ctx) return {drawn: false, reason: 'no-ctx'};
    const isImg = (o) => Boolean(o && (o.naturalWidth || o.width) > 0 && (o.naturalHeight || o.height) > 0);
    const normalizeEntry = (item, fallbackCfg) => {
      if (isImg(item)) return {img: item, cfg: fallbackCfg};
      if (item && isImg(item.img)) return {img: item.img, cfg: item.cfg || fallbackCfg};
      return null;
    };

    let entries = [];
    if (Array.isArray(spriteOrFrames)) {
      entries = spriteOrFrames.map((it) => normalizeEntry(it, poseCfg)).filter(Boolean);
    } else if (isImg(spriteOrFrames)) {
      entries = [{img: spriteOrFrames, cfg: poseCfg}];
    } else if (spriteOrFrames && typeof spriteOrFrames === 'object') {
      const candidates = [
        actingState.action,
        actingState.pose,
        actingState.action === 'push_card' ? 'push' : null,
        actingState.action === 'pull_reveal' ? 'pull' : null,
        actingState.action === 'point_target' ? 'point' : null,
        'stand',
      ].filter(Boolean);
      for (const k of candidates) {
        const hit = normalizeEntry(spriteOrFrames[k], poseCfg);
        if (hit) {
          entries = [hit];
          break;
        }
      }
    }

    const styleId = opts.styleId || actingState.styleId || 'os-pop-collage';
    const theme = getTheme(styleId);
    const x = Number.isFinite(Number(opts.x)) ? Number(opts.x) : (Number(actingState.x) || 0);
    const y = Number.isFinite(Number(opts.y)) ? Number(opts.y) : (Number(actingState.y) || 0);
    const targetH = Math.max(76, Number(opts.h || actingState.h || 320));
    const slot = getCharacterSlot();

    // 若外部贴图缺失，自动安全回退到 6 部位中性可驱动角色（绝不裂图）
    if (entries.length === 0) {
      if (slot && typeof slot.drawNeutralCharacter === 'function') {
        return slot.drawNeutralCharacter(ctx, x, y, {
          ...opts,
          styleId,
          h: targetH,
          t: actingState.t ?? opts.t ?? 0,
          acting: actingState,
          poseCfg,
        });
      }
      return {drawn: false, reason: 'no-sprite'};
    }

    const idxRaw = Number.isFinite(Number(actingState.frameIndex)) ? Math.floor(actingState.frameIndex) : 0;
    const frameIdx = ((idxRaw % entries.length) + entries.length) % entries.length;
    const activeEntry = entries[frameIdx];
    const img = activeEntry.img;
    const activeCfg = activeEntry.cfg || poseCfg || null;
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;

    // 严格等比刚体缩放标量
    const rigidScale = slot && typeof slot.resolveRigidScale === 'function'
      ? slot.resolveRigidScale(opts)
      : Math.max(0.1, Math.abs(Number(opts.scale ?? 1) || 1));
    const k = (targetH / ih) * rigidScale;
    const flipSign = (opts.flip !== undefined ? opts.flip : Boolean(actingState.flip)) ? -1 : 1;

    // 倾角严格钳位在 ±8° 内，杜绝贴纸过度翻倒
    const tiltDeg = clamp(Number(actingState.tiltDeg) || 0, -8, 8);
    const tiltRad = (tiltDeg * Math.PI) / 180 + (Number(opts.r) || 0);
    const dx = Number(actingState.dx) || 0;
    const dy = (Number(actingState.dy) || 0) + (Number(actingState.hopY) || 0);

    const anchors = (activeCfg && activeCfg.anchors) || {};
    const foot = anchors.foot || {x: 0.5, y: 0.96};
    const ax = (foot.x ?? 0.5) * iw;
    const ay = (foot.y ?? 0.96) * ih;
    const alpha = clamp(Number(opts.alpha ?? opts.a ?? 1), 0, 1);
    if (alpha <= 0.01) return {drawn: false, frameIndex: frameIdx, scaleX: flipSign * k, scaleY: k};

    const faceName = opts.face || mapActingFaceToYazai(actingState.face, actingState.action);

    ctx.save();
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * alpha;

    // 接地阴影随腾空高度自然缩放
    if (opts.shadow !== false) {
      const airLift = Math.max(0, -dy);
      const shScale = clamp(1 - airLift / (targetH * 0.55), 0.35, 1.05);
      ctx.save();
      ctx.translate(x + dx, y + 4);
      ctx.fillStyle = opts.shadowColor || theme.shadow;
      ctx.beginPath();
      ctx.ellipse(0, 0, targetH * 0.25 * rigidScale * shScale, Math.max(6, targetH * 0.048 * rigidScale * shScale), 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    ctx.translate(x + dx, y + dy);
    ctx.rotate(tiltRad);
    // 严格等比刚体变换 |scaleX| === |scaleY|
    ctx.scale(flipSign * k, k);
    ctx.drawImage(img, -ax, -ay, iw, ih);

    // 芽仔空白面罩动态像素表情联动（精确对齐 visor 框与歪头倾角 visor.rot）
    const visor = activeCfg && activeCfg.visor;
    const shouldDrawFace = Boolean(visor) && typeof opts.drawFace === 'function' && faceName !== 'none' && (!activeCfg.hasBakedFace || Boolean(opts.forceOverlayFace));
    if (shouldDrawFace) {
      const vx = visor.x * iw - ax;
      const vy = visor.y * ih - ay;
      const vw = visor.w * iw;
      const vh = visor.h * ih;
      ctx.save();
      if (visor.rot) {
        ctx.translate(vx + vw * 0.5, vy + vh * 0.5);
        ctx.rotate((visor.rot * Math.PI) / 180);
        opts.drawFace(ctx, {x: -vw * 0.5, y: -vh * 0.5, w: vw, h: vh}, faceName, actingState.t ?? opts.t ?? 0);
      } else {
        opts.drawFace(ctx, {x: vx, y: vy, w: vw, h: vh}, faceName, actingState.t ?? opts.t ?? 0);
      }
      ctx.restore();
    }
    ctx.restore();

    // 情绪爆发叠层（在世界坐标系按等比尺寸绘制）
    const u = (targetH * rigidScale) / 320;
    if (actingState.emotionBurst && actingState.emotionBurst.intensity > 0.04) {
      drawEmotionBurst(
        ctx,
        x + dx + flipSign * targetH * rigidScale * 0.28,
        y + dy - targetH * rigidScale * 0.88,
        actingState.emotionBurst.intensity,
        {styleId, theme, scale: u},
      );
    }

    // 道具叠层（优先贴合 style-ip.json 的 handR 锚点，无锚点时回退标准手位）
    const propSpec = (actingState.parts && actingState.parts.propSlot) || actingState.prop;
    if (propSpec && propSpec.kind) {
      const handAnchor = anchors.handR || {x: 0.78, y: 0.58};
      const localPx = (handAnchor.x * iw - ax) * k * flipSign;
      const localPy = (handAnchor.y * ih - ay) * k;
      drawProp(
        ctx,
        propSpec.kind,
        x + dx + localPx,
        y + dy + localPy,
        {
          styleId,
          theme,
          scale: u * 1.08,
          t: actingState.t ?? opts.t ?? 0,
          rot: flipSign * (Number(propSpec.rot) || 0),
        },
      );
    }

    // point_target 目标指示准星联动
    if (actingState.action === 'point_target' && actingState.targetPoint && opts.drawCallout !== false) {
      drawTargetCallout(ctx, actingState.targetPoint, opts.calloutProgress ?? clamp(actingState.progress * 1.4, 0, 1), {
        styleId,
        theme,
        t: actingState.t ?? opts.t ?? 0,
        radius: opts.calloutRadius || 26,
      });
    }

    return {
      drawn: true,
      mode: 'sprite',
      frameIndex: frameIdx,
      frameCount: entries.length,
      face: faceName,
      faceDrawn: shouldDrawFace,
      styleId,
      tiltDeg,
      scaleX: flipSign * k,
      scaleY: k,
    };
  }

  /**
   * 便捷入口：直接按 cue + t（或已算好的 actorState）渲染 6 部位中性角色或贴图精灵。
   */
  function drawActingCharacter(ctx, cueOrState, opts = {}) {
    if (!ctx) return {drawn: false};
    const isEvaluated = Boolean(cueOrState && cueOrState.actorState);
    const evaluated = isEvaluated
      ? cueOrState
      : (cueOrState && cueOrState.parts
        ? {actorState: cueOrState, stageState: null}
        : evalActorStageLink(cueOrState, opts.t ?? 0));
    const actor = evaluated.actorState;
    const styleId = opts.styleId || actor.styleId || 'os-pop-collage';

    if (opts.sprite || opts.frames) {
      return drawActingSprite(ctx, opts.frames || opts.sprite, opts.poseCfg || null, actor, {
        ...opts,
        styleId,
        x: opts.x ?? actor.x,
        y: opts.y ?? actor.y,
      });
    }

    const slot = getCharacterSlot();
    if (!slot || typeof slot.drawNeutralCharacter !== 'function') {
      return {drawn: false, reason: 'missing-character-slot'};
    }
    const res = slot.drawNeutralCharacter(ctx, opts.x ?? actor.x, opts.y ?? actor.y, {
      ...opts,
      styleId,
      t: actor.t,
      acting: actor,
    });
    if (actor.action === 'point_target' && actor.targetPoint && opts.drawCallout !== false && evaluated.stageState) {
      drawTargetCallout(ctx, actor.targetPoint, evaluated.stageState.triggerProgress, {
        styleId,
        t: actor.t,
        radius: opts.calloutRadius || 24,
      });
    }
    return {...res, actorState: actor, stageState: evaluated.stageState};
  }

  const api = Object.freeze({
    ACTIONS,
    PROPS,
    ALL_PROPS,
    evalActorStageLink,
    mapActingFaceToYazai,
    drawProp,
    drawEmotionBurst,
    drawTargetCallout,
    drawActingSprite,
    drawActingCharacter,
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.JACKY_CHARACTER_ACTING = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
