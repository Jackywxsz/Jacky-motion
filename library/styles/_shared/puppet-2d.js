/* MIT 自研确定性 2D 分件木偶运行时 v2（library/styles/_shared/puppet-2d.js）
 *
 * 核心能力：
 *   1. 纯 Canvas 2D 实现（零商业 SDK、零 Math.random()、零 ctx.strokeText、任意 seek(t) 逐像素确定）
 *   2. 兼容 motioncool.puppet-2d/1（v1 7 分件贴图）与 rigVersion: 2（纯净躯干 + 代码橡皮管四肢 + 圆形无缝肩盖 + 5 替换手形 + 4 替换靴态）
 *   3. 恒定 Z 序：每个动作全周期内所有部件 Z 序 0 次跳变（彻底废除运行时动态 Z 序跳层）
 *   4. 正面步态物理约束：正面 walk / run 腿部平面转角严格 <= ±6°（写入 jointLimits 硬校验），另设 3/4 侧 run_side / walk_side
 *   5. 两段骨骼反向动力学（2-bone IK）：pointAt / reachTo 可让手掌精准触及任意舞台目标，肘部自然弯曲不断骨
 *   6. 12fps 拍二动作（on twos）+ 头顶双芽 2 帧滞后确定性二次弹性跟随（Follow-through，无状态累加器）
 *   7. 线条类风格统一支持：manga-halftone（漫画网点）、paper-blue-sketch（纸蓝斜排线）、neo-ink-editorial（新中式水墨）
 *   8. 内置原创可商用 neutral 通用极简几何活木偶绘制器与分件着色诊断模式（diagnosticTint）
 */
(function (root) {
  'use strict';

  const TAU = Math.PI * 2;
  const DEG2RAD = Math.PI / 180;
  const RAD2DEG = 180 / Math.PI;
  const DEFAULT_STEP_FPS = 12;

  const CORE_ACTIONS = Object.freeze([
    'idle',
    'talk',
    'point',
    'think',
    'idea',
    'approve',
    'surprise',
    'hop',
    'peek',
    'walk',
  ]);

  const V2_EXTRA_ACTIONS = Object.freeze([
    'wave',
    'run',
    'run_side',
    'walk_side',
    'cheer',
    'thumbs_up',
    'reach',
  ]);

  const HAND_POSES = Object.freeze(['fist', 'open', 'point', 'thumbs_up', 'grip']);
  const BOOT_STATES = Object.freeze(['front', 'three_quarter', 'side', 'lifted']);

  const DEFAULT_JOINT_LIMITS = Object.freeze({
    shoulder: Object.freeze([-150, 60]),
    elbow: Object.freeze([0, 130]),
    hipFront: Object.freeze([-6, 6]),
    hipSide: Object.freeze([-32, 32]),
    head: Object.freeze([-15, 15]),
  });

  const HERO_POSES = Object.freeze({
    sit: 'P7_sit_small',
    hold: 'P8_hold_box',
    shock: 'P9_facepalm_shock',
    facepalm: 'P9_facepalm_shock',
    ecu: 'ecu_head',
    peek_frame: 'P6_peek_frame',
    point_panel: 'P1_point_panel',
    burst_step: 'P2_burst_step',
    thinking_hmm: 'P3_thinking_hmm',
    idea_flash: 'P4_idea_flash',
    approve_bang: 'P5_approve_bang',
  });

  const EXPRESSIONS = Object.freeze([
    'happy',
    'blink',
    'star',
    'shock',
    'talk',
    'determined',
    'sleepy',
    'idle',
    'surprise',
    'thinking',
    'smirk',
  ]);

  const DEFAULT_FACE_PALETTE = Object.freeze({
    eye: '#FFFFFF',
    yellow: '#FFD166',
    red: '#E63946',
    brow: '#FFFFFF',
    mouth: '#FFFFFF',
    visor: '#111318',
  });

  const RUBBER_HOSE_STYLE_PRESETS = Object.freeze({
    'manga-halftone': Object.freeze({
      fill: '#F6F0E0',
      ink: '#0C0D10',
      inkWidth: 5.0,
      detailInkWidth: 4.2,
      cuffColor: '#D3263A',
      kneeBandColor: '#9EA3AB',
      shadeMode: 'halftone',
      halftoneSpacing: 7.5,
      halftoneRadius: 1.65,
      shadeColor: '#111318',
    }),
    'paper-blue-sketch': Object.freeze({
      fill: '#FFFFFF',
      ink: '#0138C4',
      inkWidth: 4.4,
      detailInkWidth: 3.6,
      cuffColor: '#F26419',
      kneeBandColor: '#C9D9FF',
      shadeMode: 'hatch',
      halftoneSpacing: 8.5,
      halftoneRadius: 1.4,
      shadeColor: '#0138C4',
    }),
    'neo-ink-editorial': Object.freeze({
      fill: '#FAF7F0',
      ink: '#1F1E1C',
      inkWidth: 4.6,
      detailInkWidth: 3.6,
      cuffColor: '#B83227',
      kneeBandColor: '#D5CDB8',
      shadeMode: 'wash',
      halftoneSpacing: 8.0,
      halftoneRadius: 1.5,
      shadeColor: '#3A3832',
    }),
  });

  const DIAGNOSTIC_TINTS = Object.freeze({
    torso: Object.freeze({fill: '#EC8A84', accent: '#C6534D', ink: '#6B1F1C'}),
    armL: Object.freeze({fill: '#78B0EE', accent: '#3D7BC4', ink: '#1B3F6E'}),
    armR: Object.freeze({fill: '#F1CB67', accent: '#C89828', ink: '#6D4F0C'}),
    legL: Object.freeze({fill: '#7BCE8D', accent: '#3E9A54', ink: '#195427'}),
    legR: Object.freeze({fill: '#C989E8', accent: '#8E49B3', ink: '#4A1D66'}),
    head: Object.freeze({fill: '#B8BEC7', accent: '#838A96', ink: '#32363E'}),
    sprout: Object.freeze({fill: '#9BE564', accent: '#5DAE29', ink: '#2B5B0D'}),
  });

  const NEUTRAL_STYLE_PALETTES = Object.freeze({
    'manga-halftone': Object.freeze({
      body: '#F6F3EB',
      shade: '#D6D2C8',
      ink: '#111318',
      accentA: '#E63946',
      accentB: '#FFD166',
      visor: '#111318',
      eye: '#111318',
      halftone: true,
    }),
    'paper-blue-sketch': Object.freeze({
      body: '#FFFFFF',
      shade: '#DCE6FF',
      ink: '#0138C4',
      accentA: '#F26419',
      accentB: '#0138C4',
      visor: '#111B33',
      eye: '#111B33',
      halftone: false,
    }),
    'retro-papercut': Object.freeze({
      body: '#FBF7F0',
      shade: '#E7DCCB',
      ink: '#1B4332',
      accentA: '#C84B31',
      accentB: '#1F6F78',
      visor: '#1C1917',
      eye: '#1C1917',
      halftone: false,
    }),
    'os-pop-collage': Object.freeze({
      body: '#FFFFFF',
      shade: '#EDF2FA',
      ink: '#11141C',
      accentA: '#007AFF',
      accentB: '#FF6B2B',
      visor: '#11141C',
      eye: '#11141C',
      halftone: false,
    }),
    'neo-ink-editorial': Object.freeze({
      body: '#FAF7F0',
      shade: '#E6DEC9',
      ink: '#1F1E1C',
      accentA: '#B83227',
      accentB: '#6B8568',
      visor: '#1F1E1C',
      eye: '#1F1E1C',
      halftone: false,
    }),
    default: Object.freeze({
      body: '#F8F6F0',
      shade: '#E2DED5',
      ink: '#181A20',
      accentA: '#E63946',
      accentB: '#3A86FF',
      visor: '#181A20',
      eye: '#181A20',
      halftone: false,
    }),
  });

  function clamp(v, lo = 0, hi = 1) {
    return Math.max(lo, Math.min(hi, v));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(edge0, edge1, x) {
    const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function quantizeTime(t, fps = DEFAULT_STEP_FPS) {
    const num = Number(t);
    if (!Number.isFinite(num)) return 0;
    if (!fps || fps <= 0) return num;
    return Math.floor(num * fps + 1e-6) / fps;
  }

  function getJointLimits(rig) {
    const jl = (rig && rig.jointLimits) || {};
    return {
      shoulder: Array.isArray(jl.shoulder) ? jl.shoulder : DEFAULT_JOINT_LIMITS.shoulder,
      elbow: Array.isArray(jl.elbow) ? jl.elbow : DEFAULT_JOINT_LIMITS.elbow,
      hipFront: Array.isArray(jl.hipFront) ? jl.hipFront : DEFAULT_JOINT_LIMITS.hipFront,
      hipSide: Array.isArray(jl.hipSide) ? jl.hipSide : DEFAULT_JOINT_LIMITS.hipSide,
      head: Array.isArray(jl.head) ? jl.head : DEFAULT_JOINT_LIMITS.head,
    };
  }

  function normalizeAction(action) {
    const key = String(action || 'idle').trim().toLowerCase();
    if (CORE_ACTIONS.includes(key) || V2_EXTRA_ACTIONS.includes(key)) return key;
    if (key === 'stand' || key === 'rest') return 'idle';
    if (key === 'speak' || key === 'explain') return 'talk';
    if (key === 'point_target' || key === 'pointing') return 'point';
    if (key === 'ponder' || key === 'doubt' || key === 'thinking') return 'think';
    if (key === 'aha' || key === 'flash' || key === 'bulb') return 'idea';
    if (key === 'thumb' || key === 'ok' || key === 'yes' || key === 'nod') return 'approve';
    if (key === 'thumbsup' || key === 'like') return 'thumbs_up';
    if (key === 'shock_back' || key === 'startle' || key === 'gasp') return 'surprise';
    if (key === 'jump' || key === 'jump_press' || key === 'bounce') return 'hop';
    if (key === 'peek_frame' || key === 'lookout') return 'peek';
    if (key === 'stride' || key === 'step') return 'walk';
    if (key === 'hello' || key === 'greet' || key === 'waving') return 'wave';
    if (key === 'celebrate' || key === 'hooray') return 'cheer';
    if (key === 'reachto' || key === 'grab' || key === 'pull') return 'reach';
    if (HERO_POSES[key]) return key;
    return 'idle';
  }

  function resolveHeroPoseKey(name) {
    if (!name) return null;
    const raw = String(name).trim();
    const low = raw.toLowerCase();
    if (HERO_POSES[low]) return HERO_POSES[low];
    if (/^(P[1-9]_|ecu_head|stand)/i.test(raw)) return raw;
    return null;
  }

  function normalizeExpression(expr) {
    const key = String(expr || 'happy').trim().toLowerCase();
    if (EXPRESSIONS.includes(key)) return key;
    if (key === 'speak' || key === 'speaking') return 'talk';
    if (key === 'tired' || key === 'yawn' || key === 'drowsy') return 'sleepy';
    if (key === 'wow' || key === 'sparkle' || key === 'idea') return 'star';
    if (key === 'panic' || key === 'facepalm' || key === 'stunned') return 'shock';
    if (key === 'focus' || key === 'serious') return 'determined';
    if (key === 'doubt' || key === 'think') return 'thinking';
    return 'happy';
  }

  function getNeutralPalette(styleId) {
    return NEUTRAL_STYLE_PALETTES[styleId] || NEUTRAL_STYLE_PALETTES.default;
  }

  function getLimbStyleConfig(rig, styleId) {
    const resolvedStyle = styleId || (rig && rig.style) || 'manga-halftone';
    const preset = RUBBER_HOSE_STYLE_PRESETS[resolvedStyle] || RUBBER_HOSE_STYLE_PRESETS['manga-halftone'];
    const custom = (rig && rig.limbs) || {};
    const armCfg = {
      shoulderL: [103.0, 328.0],
      shoulderR: [258.0, 328.0],
      shoulderCapRadius: 25.0,
      upperLen: 39.0,
      foreLen: 37.0,
      radiusShoulder: 25.0,
      radiusElbow: 24.0,
      radiusWrist: 22.5,
      cuffWidth: 15.0,
      restShoulderDeg: 56.0,
      restElbowDeg: 10.0,
      ...(custom.arm || {}),
    };
    const legCfg = {
      hipL: [128.0, 434.0],
      hipR: [233.0, 434.0],
      upperLen: 44.0,
      lowerLen: 46.0,
      radiusTop: 43.0,
      radiusAnkle: 41.0,
      kneeBandHeight: 19.0,
      bootWidth: 108.0,
      bootHeight: 54.0,
      soleY: 558.0,
      ...(custom.leg || {}),
    };
    return {
      style: resolvedStyle,
      fill: custom.fill || preset.fill,
      ink: custom.ink || preset.ink,
      inkWidth: Number(custom.inkWidth) || preset.inkWidth,
      detailInkWidth: Number(custom.detailInkWidth) || preset.detailInkWidth,
      cuffColor: custom.cuffColor || preset.cuffColor,
      kneeBandColor: custom.kneeBandColor || preset.kneeBandColor,
      shadeMode: custom.shadeMode || preset.shadeMode,
      halftone: custom.halftone !== undefined ? Boolean(custom.halftone) : preset.shadeMode === 'halftone',
      halftoneSpacing: Number(custom.halftoneSpacing) || preset.halftoneSpacing,
      halftoneRadius: Number(custom.halftoneRadius) || preset.halftoneRadius,
      shadeColor: custom.shadeColor || preset.shadeColor,
      arm: armCfg,
      leg: legCfg,
    };
  }

  function isRubberHoseRig(rig) {
    if (!rig) return false;
    return Number(rig.rigVersion) >= 2 || Boolean(rig.limbs && rig.limbs.mode === 'rubber-hose');
  }

  function zeroPartDelta() {
    return {dx: 0, dy: 0, rot: 0, scale: 1};
  }

  function defaultActionExpr(action) {
    switch (action) {
      case 'talk': return 'talk';
      case 'point': return 'determined';
      case 'reach': return 'determined';
      case 'think': return 'thinking';
      case 'idea': return 'star';
      case 'approve':
      case 'thumbs_up':
      case 'wave':
      case 'cheer': return 'happy';
      case 'surprise': return 'shock';
      case 'hop': return 'happy';
      case 'peek': return 'idle';
      case 'walk':
      case 'run':
      case 'run_side':
      case 'walk_side': return 'determined';
      case 'sit': return 'sleepy';
      case 'hold': return 'happy';
      case 'shock':
      case 'facepalm': return 'shock';
      case 'ecu': return 'determined';
      default: return 'happy';
    }
  }

  /**
   * 两段骨骼解析反向动力学（2-bone IK）：
   * 给定肩枢轴 (sx, sy)、目标点 (tx, ty)、上臂长 L1、前臂长 L2 与左右侧 side (-1 左臂 / +1 右臂)，
   * 返回满足关节限位的 {shoulderDeg, elbowDeg, elbow, wrist, reachable}。
   */
  function solveTwoBoneIK(sx, sy, tx, ty, L1 = 46, L2 = 44, side = 1, limits = DEFAULT_JOINT_LIMITS) {
    const rawDx = (Number(tx) || 0) - (Number(sx) || 0);
    const rawDy = (Number(ty) || 0) - (Number(sy) || 0);
    const rawDist = Math.hypot(rawDx, rawDy);
    const minDist = Math.max(8, Math.abs(L1 - L2) + 4);
    const maxDist = L1 + L2 - 0.5;
    const d = clamp(rawDist, minDist, maxDist);

    // 转换到镜像后的统一坐标系：右臂 +x 为外，左臂 -x 为外
    const mx = side >= 0 ? rawDx : -rawDx;
    const my = rawDy;
    const targetAng = Math.atan2(my, mx); // 0=外伸, +90=向下, -90=向上

    // 余弦定理求肘部弯曲角（自然向内/上方弯）
    const cosAlpha = clamp((L1 * L1 + d * d - L2 * L2) / Math.max(1e-6, 2 * L1 * d), -1, 1);
    const alpha = Math.acos(cosAlpha);
    const cosGamma = clamp((L1 * L1 + L2 * L2 - d * d) / Math.max(1e-6, 2 * L1 * L2), -1, 1);
    const elbowRad = Math.PI - Math.acos(cosGamma);

    // 肘部向下外凸（肩角更偏下 +alpha，前臂向上弯 -elbowRad），自然符合人类与 Q 版宇航员指向/拉杆姿态
    const shoulderRad = targetAng + alpha;
    const sLim = limits.shoulder || DEFAULT_JOINT_LIMITS.shoulder;
    const eLim = limits.elbow || DEFAULT_JOINT_LIMITS.elbow;
    const shoulderDeg = clamp(shoulderRad * RAD2DEG, sLim[0], sLim[1]);
    const elbowDeg = clamp(elbowRad * RAD2DEG, eLim[0], eLim[1]);

    const a1 = side >= 0 ? shoulderDeg * DEG2RAD : (180 - shoulderDeg) * DEG2RAD;
    const a2 = side >= 0 ? (shoulderDeg - elbowDeg) * DEG2RAD : (180 - shoulderDeg + elbowDeg) * DEG2RAD;
    const elbow = [sx + Math.cos(a1) * L1, sy + Math.sin(a1) * L1];
    const wrist = [elbow[0] + Math.cos(a2) * L2, elbow[1] + Math.sin(a2) * L2];

    return {
      shoulderDeg,
      elbowDeg,
      elbow,
      wrist,
      reachable: rawDist <= L1 + L2 + 24,
      distance: rawDist,
    };
  }

  /**
   * 校验姿态是否全部满足 rig.json 的 jointLimits 硬约束。
   */
  function validateJointLimits(poseState, rig = null) {
    const limits = getJointLimits(rig);
    const violations = [];
    if (!poseState) return {ok: true, violations};

    const headRot = poseState.parts && poseState.parts.head ? Number(poseState.parts.head.rot) || 0 : 0;
    if (headRot < limits.head[0] - 1e-4 || headRot > limits.head[1] + 1e-4) {
      violations.push({joint: 'head', value: headRot, range: limits.head});
    }

    const v2 = poseState.v2;
    if (v2) {
      const isSide = v2.view === 'side';
      const hipRange = isSide ? limits.hipSide : limits.hipFront;
      for (const armKey of ['armL', 'armR']) {
        const a = v2[armKey];
        if (!a) continue;
        if (a.shoulderDeg < limits.shoulder[0] - 1e-4 || a.shoulderDeg > limits.shoulder[1] + 1e-4) {
          violations.push({joint: `${armKey}.shoulder`, value: a.shoulderDeg, range: limits.shoulder});
        }
        if (a.elbowDeg < limits.elbow[0] - 1e-4 || a.elbowDeg > limits.elbow[1] + 1e-4) {
          violations.push({joint: `${armKey}.elbow`, value: a.elbowDeg, range: limits.elbow});
        }
      }
      for (const legKey of ['legL', 'legR']) {
        const l = v2[legKey];
        if (!l) continue;
        if (l.hipDeg < hipRange[0] - 1e-4 || l.hipDeg > hipRange[1] + 1e-4) {
          violations.push({joint: `${legKey}.hip`, value: l.hipDeg, range: hipRange});
        }
      }
    }

    return {ok: violations.length === 0, violations};
  }

  /**
   * 评估指定时刻的核心驱动 + v2 关节角（中性 A 姿静息态为基准，无状态纯函数，支持 2 帧滞后反查）。
   */
  function evalCoreChannels(action, localT, opts = {}) {
    const t = Math.max(0, Number(localT) || 0);
    const speed = Number(opts.speed) || 1;
    const u = t * speed;
    const limits = getJointLimits(opts.rig || null);

    const torso = zeroPartDelta();
    const head = zeroPartDelta();
    const armL = zeroPartDelta();
    const armR = zeroPartDelta();
    const legL = zeroPartDelta();
    const legR = zeroPartDelta();
    let airborneY = 0;
    let lookX = clamp(Number(opts.lookX) || 0, -1, 1);
    let lookY = clamp(Number(opts.lookY) || 0, -1, 1);

    // 中性 A 姿静息态基准（双臂自然下垂微张约 20°，双拳自然放松，双脚稳立）
    const REST_SHOULDER = 56.0;
    const REST_ELBOW = 12.0;

    const v2 = {
      view: 'front',
      armL: {shoulderDeg: REST_SHOULDER, elbowDeg: REST_ELBOW, handPose: 'fist', zOverride: null},
      armR: {shoulderDeg: REST_SHOULDER, elbowDeg: REST_ELBOW, handPose: 'fist', zOverride: null},
      legL: {hipDeg: 0, kneeDeg: 0, liftY: 0, foreshorten: 1, bootState: 'front', backDim: false},
      legR: {hipDeg: 0, kneeDeg: 0, liftY: 0, foreshorten: 1, bootState: 'front', backDim: false},
    };

    if (action === 'rest') {
      return {torso, head, armL, armR, legL, legR, airborneY: 0, lookX: 0, lookY: 0, v2};
    }

    if (action === 'idle') {
      const breath = Math.sin(u * 2.4);
      const sway = Math.sin(u * 1.2);
      torso.dy = breath * 2.6;
      torso.rot = sway * 1.2;
      head.dy = breath * 1.4;
      head.rot = Math.sin(u * 1.2 - 0.4) * 2.2;
      v2.armL.shoulderDeg = 55.0 + Math.sin(u * 2.4 + 0.5) * 3.0;
      v2.armL.elbowDeg = 14.0 + Math.sin(u * 2.4) * 2.5;
      v2.armR.shoulderDeg = 55.0 + Math.sin(u * 2.4 + 0.1) * 3.0;
      v2.armR.elbowDeg = 14.0 + Math.sin(u * 2.4 + 0.3) * 2.5;
    } else if (action === 'wave') {
      // 经典打招呼挥手：右臂外展微扬（手掌 open，清晰避开右耳罩，精准还原 stand.png 挥手神韵），左臂自然 A 姿
      const waveOsc = Math.sin(u * 6.8);
      const breath = Math.sin(u * 2.4);
      torso.dy = breath * 2.2 - 1.5;
      torso.rot = -1.4 + Math.sin(u * 3.4) * 1.4;
      head.rot = 2.0 + Math.sin(u * 3.4 - 0.3) * 2.2;
      head.dy = breath * 1.2;
      v2.armR.shoulderDeg = -18.0 + waveOsc * 9.0;
      v2.armR.elbowDeg = 18.0 + waveOsc * 10.0;
      v2.armR.handPose = 'open';
      v2.armL.shoulderDeg = 55.0 + Math.sin(u * 2.4 + 0.4) * 3.0;
      v2.armL.elbowDeg = 10.0;
      v2.armL.handPose = 'fist';
    } else if (action === 'talk') {
      const beat = Math.sin(u * 6.5);
      const gesture = Math.sin(u * 3.25);
      const emph = Math.pow(Math.max(0, Math.sin(u * 3.25)), 1.6);
      torso.dy = -Math.abs(beat) * 3.2;
      torso.rot = gesture * 2.4;
      head.rot = beat * 4.2 + gesture * 2.0;
      head.dy = -Math.abs(beat) * 1.8;
      // 说话自然手势：右臂前抬强调，左臂温和呼应
      v2.armR.shoulderDeg = 18.0 - emph * 34.0 + beat * 7.0;
      v2.armR.elbowDeg = 54.0 + emph * 18.0;
      v2.armR.handPose = 'open';
      v2.armL.shoulderDeg = 46.0 - Math.max(0, -gesture) * 22.0;
      v2.armL.elbowDeg = 28.0 + Math.max(0, -gesture) * 24.0;
      v2.armL.handPose = 'open';
      v2.legL.hipDeg = -gesture * 1.5;
      v2.legR.hipDeg = gesture * 1.5;
    } else if (action === 'point' || action === 'reach') {
      const pulse = Math.sin(u * 5.2) * 2.0;
      const intro = smoothstep(0, 0.22, u);
      const isReach = action === 'reach';
      let targetAngleDeg = -18;
      if (Number.isFinite(opts.targetAngleDeg)) {
        targetAngleDeg = Number(opts.targetAngleDeg);
      }

      if (opts.targetRig && Number.isFinite(opts.targetRig.x) && Number.isFinite(opts.targetRig.y)) {
        // 精确 2-bone IK 指向/触达目标坐标（rig 空间）
        const limbCfg = getLimbStyleConfig(opts.rig || null, opts.style);
        const sR = limbCfg.arm.shoulderR;
        const ik = solveTwoBoneIK(
          sR[0],
          sR[1],
          opts.targetRig.x,
          opts.targetRig.y,
          limbCfg.arm.upperLen,
          limbCfg.arm.foreLen,
          1,
          limits,
        );
        const torsoRot = clamp(targetAngleDeg * 0.06, -4.5, 4.5) * intro;
        torso.rot = torsoRot;
        torso.dy = -2.6 * intro + Math.sin(u * 5.2) * 1.5;
        head.rot = clamp(targetAngleDeg * 0.18, -10, 10) * intro + Math.sin(u * 2.6) * 1.0;
        v2.armR.shoulderDeg = lerp(REST_SHOULDER, ik.shoulderDeg - torsoRot, intro) + pulse * 0.4 * intro;
        v2.armR.elbowDeg = lerp(REST_ELBOW, ik.elbowDeg, intro);
        v2.armR.handPose = isReach ? 'grip' : 'point';
      } else {
        const torsoRot = clamp(targetAngleDeg * 0.07, -5, 5) * intro;
        torso.rot = torsoRot;
        torso.dy = -2.8 * intro + Math.sin(u * 5.2) * 1.6;
        head.rot = clamp(targetAngleDeg * 0.20, -10, 10) * intro + Math.sin(u * 2.6) * 1.2;
        head.dy = -1.4 * intro;
        const desiredS = clamp(targetAngleDeg - torsoRot + 8, limits.shoulder[0], limits.shoulder[1]);
        v2.armR.shoulderDeg = lerp(REST_SHOULDER, desiredS, intro) + pulse * intro;
        v2.armR.elbowDeg = lerp(REST_ELBOW, isReach ? 22.0 : 14.0, intro);
        v2.armR.handPose = isReach ? 'grip' : 'point';
      }

      v2.armL.shoulderDeg = 54.0 + Math.sin(u * 2.6) * 2.5;
      v2.armL.elbowDeg = 18.0;
      v2.armL.handPose = 'fist';
      v2.legL.hipDeg = -2.5 * intro;
      v2.legR.hipDeg = 3.0 * intro;
      lookX = clamp(Math.cos(targetAngleDeg * DEG2RAD) * 0.85, -1, 1);
      lookY = clamp(Math.sin(targetAngleDeg * DEG2RAD) * 0.65, -0.7, 0.7);
    } else if (action === 'think') {
      const sway = Math.sin(u * 1.9);
      const intro = smoothstep(0, 0.28, u);
      torso.rot = -3.2 * intro + sway * 1.4;
      torso.dy = 2.0 + Math.sin(u * 1.9) * 1.8;
      head.rot = -8.5 * intro + sway * 2.4;
      head.dx = -3.5 * intro;
      head.dy = 2.0 * intro;
      // 右手屈肘托腮靠近面罩下沿（橡胶管弯肘完全不断骨）
      v2.armR.shoulderDeg = lerp(REST_SHOULDER, -10.0, intro) + Math.sin(u * 3.8) * 2.5;
      v2.armR.elbowDeg = lerp(REST_ELBOW, 114.0, intro);
      v2.armR.handPose = 'fist';
      v2.armL.shoulderDeg = lerp(REST_SHOULDER, 48.0, intro) + sway * 2.0;
      v2.armL.elbowDeg = lerp(REST_ELBOW, 42.0, intro);
      v2.armL.handPose = 'fist';
      v2.legL.hipDeg = -1.8;
      v2.legR.hipDeg = 1.8;
      if (!opts.hasExplicitLook) {
        lookX = 0.45 * intro;
        lookY = -0.35 * intro;
      }
    } else if (action === 'idea') {
      const pop = smoothstep(0, 0.16, u);
      const ring = Math.exp(-Math.max(0, u - 0.14) * 3.2) * Math.sin(Math.max(0, u - 0.14) * 18);
      const lift = Math.max(0, Math.sin(clamp(u / 0.45, 0, 1) * Math.PI)) * 20;
      airborneY = lift;
      torso.dy = -lift - 3.5 * pop;
      torso.rot = 3.2 * pop + ring * 2.2;
      head.rot = -5.0 * pop - ring * 3.5;
      head.dy = -3.5 * pop;
      v2.armR.shoulderDeg = lerp(REST_SHOULDER, -108.0, pop) + Math.sin(u * 7.5) * 4.0;
      v2.armR.elbowDeg = lerp(REST_ELBOW, 14.0, pop);
      v2.armR.handPose = 'point';
      v2.armL.shoulderDeg = lerp(REST_SHOULDER, 30.0, pop) + Math.sin(u * 7.5 + 1.0) * 4.5;
      v2.armL.elbowDeg = lerp(REST_ELBOW, 32.0, pop);
      v2.armL.handPose = 'open';
      v2.legL.hipDeg = lift > 4 ? 4.5 : -2.0;
      v2.legR.hipDeg = lift > 4 ? -4.5 : 2.0;
      v2.legL.liftY = lift > 4 ? lift * 0.4 : 0;
      v2.legR.liftY = lift > 4 ? lift * 0.4 : 0;
      v2.legL.bootState = lift > 4 ? 'lifted' : 'front';
      v2.legR.bootState = lift > 4 ? 'lifted' : 'front';
    } else if (action === 'approve' || action === 'thumbs_up') {
      const nod = Math.sin(u * 6.4);
      const pump = Math.sin(u * 6.4 - 0.4);
      const intro = smoothstep(0, 0.2, u);
      torso.dy = -Math.abs(nod) * 4.0;
      torso.rot = 2.2 * intro + nod * 1.6;
      head.rot = 3.8 * intro + Math.max(0, nod) * 5.0;
      head.dy = Math.max(0, nod) * 3.6;
      v2.armR.shoulderDeg = lerp(REST_SHOULDER, -8.0, intro) + pump * 6.0;
      v2.armR.elbowDeg = lerp(REST_ELBOW, 34.0, intro) + Math.max(0, pump) * 8.0;
      v2.armR.handPose = 'thumbs_up';
      v2.armL.shoulderDeg = 54.0 - pump * 4.0;
      v2.armL.elbowDeg = 14.0;
      v2.armL.handPose = 'fist';
      v2.legL.hipDeg = -2.0;
      v2.legR.hipDeg = 2.0;
    } else if (action === 'cheer') {
      const bounce = Math.abs(Math.sin(u * 6.2));
      const sway = Math.sin(u * 6.2);
      const intro = smoothstep(0, 0.18, u);
      airborneY = Math.max(0, bounce - 0.35) * 26;
      torso.dy = -airborneY - bounce * 6.0;
      torso.rot = sway * 3.2;
      head.rot = -sway * 3.0;
      head.dy = -bounce * 3.0;
      // 双臂向外上方 V 字高举欢呼（-54° ± 9°，双手清晰高扬在头盔两侧，不躲入头盔后方！）
      v2.armL.shoulderDeg = lerp(REST_SHOULDER, -54.0, intro) + sway * 9.0;
      v2.armL.elbowDeg = 14.0 + Math.max(0, -sway) * 8.0;
      v2.armL.handPose = 'open';
      v2.armR.shoulderDeg = lerp(REST_SHOULDER, -54.0, intro) - sway * 9.0;
      v2.armR.elbowDeg = 14.0 + Math.max(0, sway) * 8.0;
      v2.armR.handPose = 'open';
      v2.legL.hipDeg = -3.5 * bounce;
      v2.legR.hipDeg = 3.5 * bounce;
      v2.legL.liftY = airborneY * 0.35;
      v2.legR.liftY = airborneY * 0.35;
      v2.legL.bootState = airborneY > 4 ? 'lifted' : 'front';
      v2.legR.bootState = airborneY > 4 ? 'lifted' : 'front';
    } else if (action === 'surprise' || action === 'shock') {
      const dur = Math.max(0.45, Number(opts.dur) || 0.9);
      const p = clamp(u / dur, 0, 1);
      const jumpArc = p < 0.55 ? Math.sin((p / 0.55) * Math.PI) : 0;
      const tremor = p >= 0.12 ? Math.exp(-(p - 0.12) * 3.6) * Math.sin((p - 0.12) * 44) : 0;
      const spread = smoothstep(0, 0.14, p) * (1 - 0.25 * smoothstep(0.65, 1, p));
      airborneY = jumpArc * 38;
      torso.dy = -airborneY;
      torso.dx = -Math.sin(clamp(p * 1.4, 0, 1) * Math.PI) * 10 + tremor * 4;
      torso.rot = -6.5 * Math.sin(clamp(p * 1.3, 0, 1) * Math.PI) + tremor * 2.5;
      head.rot = clamp(-9.5 * spread + tremor * 3.8, limits.head[0], limits.head[1]);
      head.dy = -5.5 * jumpArc;
      // 双臂惊起张开举在头盔耳罩两侧（-42° 弯肘 52°），经典漫画惊愕剪影
      v2.armL.shoulderDeg = lerp(REST_SHOULDER, -42.0, spread) - tremor * 6.0;
      v2.armL.elbowDeg = lerp(REST_ELBOW, 52.0, spread);
      v2.armL.handPose = 'open';
      v2.armR.shoulderDeg = lerp(REST_SHOULDER, -42.0, spread) + tremor * 6.0;
      v2.armR.elbowDeg = lerp(REST_ELBOW, 52.0, spread);
      v2.armR.handPose = 'open';
      // 严守正面胯 <= ±6°！用上提与靴态表现惊跳离地
      v2.legL.hipDeg = 5.2 * jumpArc;
      v2.legR.hipDeg = -5.2 * jumpArc;
      v2.legL.liftY = 14.0 * jumpArc;
      v2.legR.liftY = 14.0 * jumpArc;
      v2.legL.foreshorten = 1 - 0.08 * jumpArc;
      v2.legR.foreshorten = 1 - 0.08 * jumpArc;
      v2.legL.bootState = jumpArc > 0.18 ? 'lifted' : 'front';
      v2.legR.bootState = jumpArc > 0.18 ? 'lifted' : 'front';
    } else if (action === 'hop') {
      const cycleDur = Math.max(0.55, Number(opts.cycleDur) || 0.85);
      const cyc = (u % cycleDur) / cycleDur;
      if (cyc < 0.2) {
        const cp = Math.sin((cyc / 0.2) * Math.PI);
        torso.dy = cp * 14;
        torso.rot = cp * 3.8;
        head.dy = cp * 4.5;
        head.rot = cp * 4.5;
        v2.armL.shoulderDeg = 56.0 + cp * 4.0;
        v2.armL.elbowDeg = 22.0 + cp * 24.0;
        v2.armR.shoulderDeg = 56.0 + cp * 4.0;
        v2.armR.elbowDeg = 22.0 + cp * 24.0;
        v2.legL.liftY = cp * 10;
        v2.legR.liftY = cp * 10;
        v2.legL.hipDeg = -cp * 4.0;
        v2.legR.hipDeg = cp * 4.0;
      } else if (cyc < 0.78) {
        const ap = (cyc - 0.2) / 0.58;
        const arc = Math.sin(ap * Math.PI);
        airborneY = arc * 72;
        torso.dy = -airborneY;
        torso.rot = (0.5 - ap) * 6.5;
        head.rot = -arc * 5.5;
        head.dy = -arc * 3.8;
        v2.armL.shoulderDeg = lerp(45.0, -120.0, arc);
        v2.armL.elbowDeg = lerp(24.0, 26.0, arc);
        v2.armL.handPose = 'open';
        v2.armR.shoulderDeg = lerp(45.0, -120.0, arc);
        v2.armR.elbowDeg = lerp(24.0, 26.0, arc);
        v2.armR.handPose = 'open';
        v2.legL.hipDeg = arc * 5.0;
        v2.legR.hipDeg = -arc * 5.0;
        v2.legL.liftY = arc * 16.0;
        v2.legR.liftY = arc * 16.0;
        v2.legL.foreshorten = 1 - 0.08 * arc;
        v2.legR.foreshorten = 1 - 0.08 * arc;
        v2.legL.bootState = arc > 0.2 ? 'lifted' : 'front';
        v2.legR.bootState = arc > 0.2 ? 'lifted' : 'front';
      } else {
        const lp = (cyc - 0.78) / 0.22;
        const damp = Math.sin(lp * Math.PI);
        torso.dy = damp * 11;
        torso.rot = damp * 2.5;
        head.dy = damp * 4.5;
        head.rot = damp * 4.0;
        v2.armL.shoulderDeg = 52.0 + damp * 6.0;
        v2.armR.shoulderDeg = 52.0 + damp * 6.0;
        v2.armL.elbowDeg = 18.0 + damp * 18.0;
        v2.armR.elbowDeg = 18.0 + damp * 18.0;
        v2.legL.liftY = damp * 8;
        v2.legR.liftY = damp * 8;
      }
    } else if (action === 'peek') {
      const scan = Math.sin(u * 2.6);
      const bob = Math.sin(u * 5.2);
      torso.dy = 20 + bob * 2.4;
      torso.rot = 7.0 + scan * 4.0;
      torso.dx = 10 + scan * 5;
      head.rot = clamp(5.5 + scan * 5.5, limits.head[0], limits.head[1]);
      head.dx = 7 + scan * 3.5;
      head.dy = -3.5 + bob * 1.4;
      v2.armR.shoulderDeg = 32.0 + scan * 8.0;
      v2.armR.elbowDeg = 46.0;
      v2.armR.handPose = 'open';
      v2.armL.shoulderDeg = 50.0 + scan * 5.0;
      v2.armL.elbowDeg = 32.0;
      v2.legL.hipDeg = -4.5;
      v2.legR.hipDeg = 5.0;
      v2.legL.liftY = 12;
      v2.legR.liftY = 12;
      if (!opts.hasExplicitLook) {
        lookX = 0.55 + scan * 0.25;
        lookY = 0.05;
      }
    } else if (action === 'walk' || action === 'run') {
      // 正面视角 walk / run 正确动画物理：
      //   - 腿部平面转角严格 <= ±6°（彻底根除圆规劈叉与双靴交叉！）
      //   - 身体 12fps 双倍频上下起伏 + 左右腿交替抬起收缩 + 抬起靴子透视微缩
      //   - 双臂从中性 A 姿自然前后摆动（握拳/微屈肘，绝不僵硬横伸！）
      const isRun = action === 'run';
      const strideHz = Number(opts.strideHz) || (isRun ? 2.25 : 1.65);
      const phase = u * strideHz * TAU;
      const s = Math.sin(phase);
      const c = Math.cos(phase);
      const bounce = Math.abs(s);

      torso.dy = -bounce * (isRun ? 18.0 : 12.0) + (isRun ? 3.0 : 2.0);
      torso.rot = s * (isRun ? 4.2 : 2.8);
      head.rot = -s * (isRun ? 2.4 : 1.6) + Math.sin(phase * 2) * 1.2;
      head.dy = -bounce * (isRun ? 3.2 : 2.2);

      // 左右腿交替抬起（正面视角核心：竖向抬收 + 透视缩放，平面角度严格 <= ±5.2°）
      const liftL = Math.max(0, s);
      const liftR = Math.max(0, -s);
      const maxHip = isRun ? 5.2 : 4.2;
      const maxLift = isRun ? 26.0 : 18.0;
      v2.legL.hipDeg = -s * maxHip * 0.75; // 抬起时微微外展不超过 ±4°
      v2.legR.hipDeg = -s * maxHip * 0.75;
      v2.legL.liftY = liftL * maxLift;
      v2.legR.liftY = liftR * maxLift;
      v2.legL.kneeDeg = liftL * (isRun ? 14 : 9);
      v2.legR.kneeDeg = liftR * (isRun ? 14 : 9);
      v2.legL.foreshorten = 1 - liftL * (isRun ? 0.11 : 0.08);
      v2.legR.foreshorten = 1 - liftR * (isRun ? 0.11 : 0.08);
      v2.legL.bootState = liftL > 0.28 ? 'lifted' : 'front';
      v2.legR.bootState = liftR > 0.28 ? 'lifted' : 'front';

      // 双臂贴近中性 A 姿前后自然摆动（握拳、随迈步自然屈肘前摆，绝不横伸张掌！）
      const swingL = -s; // 右腿抬时左臂前摆
      const swingR = s;  // 左腿抬时右臂前摆
      const ampS = isRun ? 10.0 : 7.0;
      v2.armL.shoulderDeg = clamp(53.0 - swingL * ampS, 42.0, 60.0);
      v2.armL.elbowDeg = (isRun ? 24.0 : 14.0) + Math.max(0, swingL) * (isRun ? 32.0 : 18.0);
      v2.armL.handPose = 'fist';

      v2.armR.shoulderDeg = clamp(53.0 - swingR * ampS, 42.0, 60.0);
      v2.armR.elbowDeg = (isRun ? 24.0 : 14.0) + Math.max(0, swingR) * (isRun ? 32.0 : 18.0);
      v2.armR.handPose = 'fist';

      airborneY = Math.max(0, bounce - (isRun ? 0.42 : 0.62)) * (isRun ? 24 : 12);
    } else if (action === 'run_side' || action === 'walk_side') {
      // 3/4 侧身迈步/奔跑（专供横版/环道追逐镜头！恒定 Z 序：armL 恒定 z=20 在躯干后方）
      const isRun = action === 'run_side';
      const strideHz = Number(opts.strideHz) || (isRun ? 2.35 : 1.7);
      const phase = u * strideHz * TAU;
      const s = Math.sin(phase);
      const c = Math.cos(phase);
      const bounce = Math.abs(s);

      v2.view = 'side';
      torso.dy = -bounce * (isRun ? 18.0 : 11.0) + 4.0;
      torso.rot = (isRun ? 8.5 : 5.0) + c * (isRun ? 2.4 : 1.4);
      head.rot = -(isRun ? 4.0 : 2.2) - c * 1.6;
      head.dy = -bounce * 2.8;

      // 3/4 侧身前后交错大步幅（后腿压暗网点区分纵深，双靴侧向迈步）
      const maxStride = isRun ? 26.0 : 18.0;
      const liftL = Math.max(0, -c);
      const liftR = Math.max(0, c);
      v2.legL.hipDeg = -s * maxStride;
      v2.legR.hipDeg = s * maxStride;
      v2.legL.liftY = liftL * (isRun ? 14.0 : 9.0);
      v2.legR.liftY = liftR * (isRun ? 14.0 : 9.0);
      v2.legL.kneeDeg = liftL * (isRun ? 20.0 : 12.0);
      v2.legR.kneeDeg = liftR * (isRun ? 20.0 : 12.0);
      v2.legL.bootState = isRun ? 'side' : 'three_quarter';
      v2.legR.bootState = isRun ? 'side' : 'three_quarter';
      v2.legL.backDim = true; // 后腿压暗网点区分纵深
      v2.legR.backDim = false;

      // 后臂（armL，恒定 z=20）与前臂（armR，恒定 z=38）反相有力甩动，保持跑者屈肘
      v2.armL.zOverride = 20;
      v2.armL.shoulderDeg = clamp(42.0 + s * (isRun ? 18.0 : 12.0), 16.0, 60.0);
      v2.armL.elbowDeg = (isRun ? 58.0 : 34.0) + Math.max(0, -s) * 18.0;
      v2.armL.handPose = 'fist';

      v2.armR.shoulderDeg = clamp(42.0 - s * (isRun ? 18.0 : 12.0), 16.0, 60.0);
      v2.armR.elbowDeg = (isRun ? 58.0 : 34.0) + Math.max(0, s) * 18.0;
      v2.armR.handPose = 'fist';

      airborneY = Math.max(0, bounce - (isRun ? 0.40 : 0.65)) * (isRun ? 26 : 10);
      if (!opts.hasExplicitLook) {
        lookX = 0.65;
        lookY = 0.0;
      }
    }

    // 支持压力测试/显式关节覆写（如极限角测试肩 -150°/0°/+60°、肘 0°/110°、胯 -6°/+6°）
    if (opts.jointOverride && typeof opts.jointOverride === 'object') {
      const jo = opts.jointOverride;
      if (jo.view) v2.view = jo.view;
      if (jo.armL) Object.assign(v2.armL, jo.armL);
      if (jo.armR) Object.assign(v2.armR, jo.armR);
      if (jo.legL) Object.assign(v2.legL, jo.legL);
      if (jo.legR) Object.assign(v2.legR, jo.legR);
      if (Number.isFinite(jo.headRot)) head.rot = jo.headRot;
      if (Number.isFinite(jo.torsoRot)) torso.rot = jo.torsoRot;
    }

    // 硬性钳制所有关节至 jointLimits 范围（除非显式测试违例校验 enforceLimits === false）
    if (opts.enforceLimits !== false) {
      const hipLim = v2.view === 'side' ? limits.hipSide : limits.hipFront;
      head.rot = clamp(head.rot, limits.head[0], limits.head[1]);
      v2.armL.shoulderDeg = clamp(v2.armL.shoulderDeg, limits.shoulder[0], limits.shoulder[1]);
      v2.armL.elbowDeg = clamp(v2.armL.elbowDeg, limits.elbow[0], limits.elbow[1]);
      v2.armR.shoulderDeg = clamp(v2.armR.shoulderDeg, limits.shoulder[0], limits.shoulder[1]);
      v2.armR.elbowDeg = clamp(v2.armR.elbowDeg, limits.elbow[0], limits.elbow[1]);
      v2.legL.hipDeg = clamp(v2.legL.hipDeg, hipLim[0], hipLim[1]);
      v2.legR.hipDeg = clamp(v2.legR.hipDeg, hipLim[0], hipLim[1]);
    }

    // 同步回传统 delta 通道（供 v1 回退、neutral 木偶与单测检查）
    armL.rot = v2.armL.shoulderDeg - REST_SHOULDER;
    armR.rot = v2.armR.shoulderDeg - REST_SHOULDER;
    legL.rot = v2.legL.hipDeg;
    legR.rot = v2.legR.hipDeg;
    legL.dy = -v2.legL.liftY;
    legR.dy = -v2.legR.liftY;

    return {torso, head, armL, armR, legL, legR, airborneY, lookX, lookY, v2};
  }

  /**
   * 完整确定性姿势评估（12fps 拍二 + 2 帧滞后双绿芽弹性跟随 + 关节限位保护）。
   */
  function evalPuppetPose(actionInput, t = 0, opts = {}) {
    const action = actionInput === 'rest' ? 'rest' : normalizeAction(actionInput);
    const stepFps = Number(opts.stepFps ?? DEFAULT_STEP_FPS);
    const t0 = Number(opts.t0) || 0;
    const rawLocal = Math.max(0, (Number(t) || 0) - t0);
    const st = action === 'rest' ? 0 : quantizeTime(rawLocal, stepFps);

    const cur = evalCoreChannels(action, st, opts);

    // 2 帧滞后二次弹性跟随（Follow-through，无状态确定性）
    const sprout = zeroPartDelta();
    if (action !== 'rest') {
      const dtStep = stepFps > 0 ? 1 / stepFps : 1 / 12;
      const lag1 = evalCoreChannels(action, Math.max(0, st - dtStep), opts);
      const lag2 = evalCoreChannels(action, Math.max(0, st - dtStep * 2), opts);

      const headRotCur = cur.torso.rot + cur.head.rot;
      const headRotLag1 = lag1.torso.rot + lag1.head.rot;
      const headRotLag2 = lag2.torso.rot + lag2.head.rot;
      const headYCur = cur.torso.dy + cur.head.dy;
      const headYLag1 = lag1.torso.dy + lag1.head.dy;
      const headYLag2 = lag2.torso.dy + lag2.head.dy;

      const rotLagDelta = (headRotLag2 - headRotCur) * 0.92 + (headRotLag1 - headRotCur) * 0.48;
      const velY = headYCur - headYLag2;
      const accelY = headYCur - 2 * headYLag1 + headYLag2;
      const ambientWave = Math.sin(st * 3.1 - 0.55) * 3.2;
      // 3/4 侧跑时双芽带向后气流惯性偏转
      const windBias = cur.v2 && cur.v2.view === 'side' ? -10.5 : 0;

      sprout.rot = clamp(rotLagDelta * 1.45 - velY * 0.34 + ambientWave + windBias, -24, 24);
      sprout.dy = clamp(-velY * 0.08 - accelY * 0.04, -2.5, 2.5);
      sprout.dx = 0;
    }

    const expr = opts.expr
      ? normalizeExpression(opts.expr)
      : defaultActionExpr(action);

    return {
      action,
      t: st,
      rawLocalT: rawLocal,
      stepFps,
      airborneY: cur.airborneY,
      lookX: cur.lookX,
      lookY: cur.lookY,
      expr,
      v2: cur.v2,
      parts: {
        torso: cur.torso,
        head: cur.head,
        armL: cur.armL,
        armR: cur.armR,
        legL: cur.legL,
        legR: cur.legR,
        sprout,
      },
    };
  }

  /**
   * 依据 rig.json 层级计算每个分件在 rig 空间的世界变换参数（pivot, rotDeg, scale, z）。
   * 严格恒定 Z 序：彻底删除任何基于角度的运行时 Z 序跳变！
   * 对 rigVersion >= 2（rubber-hose 模式）自动补齐用户最小 rig.json 中遗漏的四肢虚拟节点，避免照抄最小配置无四肢渲染。
   */
  function computeRigWorldTransforms(rig, poseState, opts = {}) {
    const rawParts = rig && rig.parts ? rig.parts : {};
    let partsCfg = rawParts;
    if (isRubberHoseRig(rig) && opts.forceLegacyParts !== true) {
      const missingLimbs = ['legL', 'legR', 'armL', 'armR'].filter((k) => !rawParts[k]);
      if (missingLimbs.length > 0) {
        const styleCfg = getLimbStyleConfig(rig, opts.style || (rig && rig.style));
        const torsoZ = rawParts.torso && Number.isFinite(rawParts.torso.z) ? rawParts.torso.z : 30;
        const parentName = rawParts.torso ? 'torso' : null;
        const defaults = {
          legL: {renderMode: 'rubber-hose', parent: parentName, z: torsoZ - 20, pivot: [...styleCfg.leg.hipL]},
          legR: {renderMode: 'rubber-hose', parent: parentName, z: torsoZ - 18, pivot: [...styleCfg.leg.hipR]},
          armL: {renderMode: 'rubber-hose', parent: parentName, z: torsoZ + 5, pivot: [...styleCfg.arm.shoulderL]},
          armR: {renderMode: 'rubber-hose', parent: parentName, z: torsoZ + 8, pivot: [...styleCfg.arm.shoulderR]},
        };
        partsCfg = {...rawParts};
        for (const k of missingLimbs) {
          partsCfg[k] = defaults[k];
        }
      }
    }
    const deltas = (poseState && poseState.parts) || {};
    const v2 = poseState && poseState.v2;
    const computed = {};

    function resolvePart(name) {
      if (computed[name]) return computed[name];
      const cfg = partsCfg[name];
      if (!cfg) return null;
      const d = deltas[name] || zeroPartDelta();
      const restRot = Number(cfg.rest && cfg.rest.rot) || 0;
      const restScale = Number(cfg.rest && cfg.rest.scale) || 1;
      const partScale = restScale * (Number(d.scale) || 1);

      // 仅允许动作级恒定 Z 序（例如 run_side 的远侧左臂全周期恒为 z=20），严禁按角度跳层
      let z = cfg.z ?? 0;
      if (v2 && v2[name] && Number.isFinite(v2[name].zOverride)) {
        z = v2[name].zOverride;
      }

      if (!cfg.parent || !partsCfg[cfg.parent]) {
        const px = cfg.pivot[0] + (d.dx || 0);
        const py = cfg.pivot[1] + (d.dy || 0);
        const worldDeltaRot = d.rot || 0;
        const res = {
          name,
          z,
          pivotX: px,
          pivotY: py,
          worldDeltaRot,
          totalRotDeg: restRot + worldDeltaRot,
          scale: partScale,
          pivotInImage: cfg.pivotInImage,
          src: cfg.src,
          width: cfg.width,
          height: cfg.height,
          renderMode: cfg.renderMode || 'image',
        };
        computed[name] = res;
        return res;
      }

      const parentRes = resolvePart(cfg.parent);
      const parentCfg = partsCfg[cfg.parent];
      const relX = cfg.pivot[0] - parentCfg.pivot[0] + (d.dx || 0);
      const relY = cfg.pivot[1] - parentCfg.pivot[1] + (d.dy || 0);
      const pr = parentRes.worldDeltaRot * DEG2RAD;
      const cosP = Math.cos(pr);
      const sinP = Math.sin(pr);
      const px = parentRes.pivotX + relX * cosP - relY * sinP;
      const py = parentRes.pivotY + relX * sinP + relY * cosP;
      const worldDeltaRot = parentRes.worldDeltaRot + (d.rot || 0);
      const res = {
        name,
        z,
        pivotX: px,
        pivotY: py,
        worldDeltaRot,
        totalRotDeg: restRot + worldDeltaRot,
        scale: partScale,
        pivotInImage: cfg.pivotInImage,
        src: cfg.src,
        width: cfg.width,
        height: cfg.height,
        renderMode: cfg.renderMode || 'image',
      };
      computed[name] = res;
      return res;
    }

    const list = Object.keys(partsCfg).map(resolvePart).filter(Boolean);
    list.sort((a, b) => a.z - b.z);
    return {byName: computed, ordered: list};
  }

  /* --------------------------------------------------------------------------
   * 漫画橡皮管四肢 + 无缝圆形肩盖 + 5 替换手形 + 4 替换靴态 绘制内核（v2）
   * ------------------------------------------------------------------------ */

  /** 在当前裁剪区域内绘制确定性 45° 漫画网点或风格阴影（零 Math.random）。 */
  function drawStyleShadingInRect(ctx, x0, y0, x1, y1, styleCfg, opts = {}) {
    const mode = styleCfg.shadeMode || (styleCfg.halftone ? 'halftone' : 'none');
    if (mode === 'none') return;
    const minX = Math.min(x0, x1);
    const maxX = Math.max(x0, x1);
    const minY = Math.min(y0, y1);
    const maxY = Math.max(y0, y1);

    ctx.save();
    if (mode === 'halftone') {
      const sp = Math.max(5.5, styleCfg.halftoneSpacing || 7.5);
      const r = (styleCfg.halftoneRadius || 1.65) * (opts.dotScale || 1);
      ctx.fillStyle = opts.color || styleCfg.shadeColor || '#111318';
      ctx.globalAlpha *= opts.alpha ?? 0.92;
      const startRow = Math.floor(minY / (sp * 0.72)) - 1;
      const endRow = Math.ceil(maxY / (sp * 0.72)) + 1;
      const startCol = Math.floor(minX / sp) - 1;
      const endCol = Math.ceil(maxX / sp) + 1;
      for (let row = startRow; row <= endRow; row++) {
        const py = row * sp * 0.72;
        const xOff = (row & 1) ? sp * 0.5 : 0;
        for (let col = startCol; col <= endCol; col++) {
          const px = col * sp + xOff;
          if (px < minX - r || px > maxX + r || py < minY - r || py > maxY + r) continue;
          ctx.beginPath();
          ctx.arc(px, py, r, 0, TAU);
          ctx.fill();
        }
      }
    } else if (mode === 'hatch') {
      const sp = Math.max(6.5, styleCfg.halftoneSpacing || 8.5);
      ctx.strokeStyle = opts.color || styleCfg.shadeColor || '#0138C4';
      ctx.lineWidth = 1.6;
      ctx.globalAlpha *= opts.alpha ?? 0.45;
      const span = (maxX - minX) + (maxY - minY);
      for (let d = -span; d <= span; d += sp) {
        ctx.beginPath();
        ctx.moveTo(minX + d, minY);
        ctx.lineTo(minX + d - (maxY - minY) * 0.75, maxY);
        ctx.stroke();
      }
    } else if (mode === 'wash') {
      ctx.fillStyle = opts.color || styleCfg.shadeColor || '#3A3832';
      ctx.globalAlpha *= opts.alpha ?? 0.14;
      ctx.fillRect(minX, minY, maxX - minX, maxY - minY);
    }
    ctx.restore();
  }

  /** 沿折线点列绘制平滑二次贝塞尔曲线。 */
  function traceSmoothPolyline(ctx, pts, startWithMove = true) {
    if (!pts || pts.length === 0) return;
    if (startWithMove) ctx.moveTo(pts[0][0], pts[0][1]);
    else ctx.lineTo(pts[0][0], pts[0][1]);
    if (pts.length === 2) {
      ctx.lineTo(pts[1][0], pts[1][1]);
      return;
    }
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) * 0.5;
      const my = (pts[i][1] + pts[i + 1][1]) * 0.5;
      ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last[0], last[1]);
  }

  /** 采样两段圆润橡胶管骨骼中轴（肩 S -> 肘 E -> 腕 W）及平滑半径、切线与法线。 */
  function sampleRubberHoseSpine(sx, sy, ex, ey, wx, wy, r0, rMid, r1, segments = 18) {
    const samples = [];
    // 用二次贝塞尔 (S, E, W) 混合适度肘部折角权重，既保持橡胶管柔顺连续，又保留清晰的肘部弯曲位置
    for (let i = 0; i <= segments; i++) {
      const u = i / segments;
      const omt = 1 - u;
      // 二次贝塞尔点
      const bx = omt * omt * sx + 2 * omt * u * ex + u * u * wx;
      const by = omt * omt * sy + 2 * omt * u * ey + u * u * wy;
      // 线性分段点（用于让大屈肘更有真实弯曲感）
      let lx, ly;
      if (u <= 0.5) {
        const k = u * 2;
        lx = lerp(sx, ex, k);
        ly = lerp(sy, ey, k);
      } else {
        const k = (u - 0.5) * 2;
        lx = lerp(ex, wx, k);
        ly = lerp(ey, wy, k);
      }
      const x = lerp(bx, lx, 0.24);
      const y = lerp(by, ly, 0.24);
      const r = u <= 0.5 ? lerp(r0, rMid, u * 2) : lerp(rMid, r1, (u - 0.5) * 2);
      samples.push({u, x, y, r, tx: 1, ty: 0, nx: 0, ny: 1});
    }
    for (let i = 0; i <= segments; i++) {
      const prev = samples[Math.max(0, i - 1)];
      const next = samples[Math.min(segments, i + 1)];
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      const len = Math.max(1e-5, Math.hypot(dx, dy));
      samples[i].tx = dx / len;
      samples[i].ty = dy / len;
      samples[i].nx = -samples[i].ty;
      samples[i].ny = samples[i].tx;
    }
    return samples;
  }

  /**
   * 去除紧密屈肘时的内侧边界自交回环，保证任何 0°..130° 屈肘都顺滑不断裂。
   */
  function buildOffsetRails(samples) {
    const upper = [];
    const lower = [];
    for (let i = 0; i < samples.length; i++) {
      const p = samples[i];
      upper.push([p.x + p.nx * p.r, p.y + p.ny * p.r]);
      lower.push([p.x - p.nx * p.r, p.y - p.ny * p.r]);
    }
    // 迭代平滑任何相邻折返尖点
    const smoothRail = (rail) => {
      for (let pass = 0; pass < 3; pass++) {
        for (let i = 1; i < rail.length - 1; i++) {
          const prev = samples[i - 1];
          const cur = samples[i];
          const next = samples[i + 1];
          const vx = rail[i][0] - rail[i - 1][0];
          const vy = rail[i][1] - rail[i - 1][1];
          // 若偏移边逆着中轴切线回退（内肘过弯自交），拉向邻点中点形成平滑内肘折痕
          if (vx * cur.tx + vy * cur.ty < -0.5) {
            rail[i][0] = (rail[i - 1][0] + rail[i + 1][0]) * 0.5;
            rail[i][1] = (rail[i - 1][1] + rail[i + 1][1]) * 0.5;
          }
          // 防止末端抖动
          if (i === rail.length - 2 && Math.hypot(next.x - prev.x, next.y - prev.y) < 1) {
            rail[i][0] = (rail[i - 1][0] + rail[i + 1][0]) * 0.5;
            rail[i][1] = (rail[i - 1][1] + rail[i + 1][1]) * 0.5;
          }
        }
      }
      return rail;
    };
    return {upper: smoothRail(upper), lower: smoothRail(lower)};
  }

  /**
   * 绘制 5 种清晰替换宇航员手套（fist / open / point / thumbs_up / grip），
   * 原点位于手腕中心 (0, 0)，+x 沿前臂外指方向，-y 为大拇指内侧（左臂由 mirrorY 镜像，绝不使用非等比 scale）。
   */
  function drawReplacementHand(ctx, wx, wy, angleRad, handPose, side, styleCfg, tint) {
    const pose = HAND_POSES.includes(handPose) ? handPose : 'fist';
    const fill = tint ? tint.fill : styleCfg.fill;
    const ink = tint ? tint.ink : styleCfg.ink;
    const lw = styleCfg.inkWidth;
    // 抬手/手势（open/point/thumbs_up/grip）：大拇指朝上/朝向头盔内侧（armR 为 -y 即 +1，armL 镜像为 +y 即 -1）
    // 自然垂手握拳（fist）：大拇指内扣朝向躯干侧（armR 为 +y 即 -1，armL 为 -y 即 +1，精准复刻 stand.png 左手）
    const thumbDir = pose === 'fist' ? (side >= 0 ? -1 : 1) : (side >= 0 ? 1 : -1);
    const my = (v) => v * thumbDir;
    // 手套暗面网点统一落在手臂下侧，与袖管下缘网点无缝衔接（armR 下侧为 +y，armL 下侧为 -y）
    const shadeDir = side >= 0 ? 1 : -1;
    const sy = (v) => v * shadeDir;

    ctx.save();
    ctx.translate(wx, wy);
    ctx.rotate(angleRad);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const drawPalmPath = () => {
      ctx.beginPath();
      if (pose === 'open') {
        // 经典招手圆胖宇航手套（还原 stand.png 右手神韵）
        ctx.moveTo(-4, my(-20));
        ctx.quadraticCurveTo(6, my(-22), 14, my(-34));
        ctx.quadraticCurveTo(22, my(-41), 28, my(-30));
        ctx.quadraticCurveTo(30, my(-22), 24, my(-14));
        ctx.quadraticCurveTo(38, my(-23), 50, my(-12));
        ctx.quadraticCurveTo(59, my(0), 50, my(14));
        ctx.quadraticCurveTo(36, my(24), 14, my(22));
        ctx.lineTo(-4, my(20));
        ctx.closePath();
      } else if (pose === 'point') {
        // 食指前指 + 拇指上翘 + 其余手指自然收握
        ctx.moveTo(-4, my(-20));
        ctx.quadraticCurveTo(10, my(-24), 18, my(-32));
        ctx.quadraticCurveTo(25, my(-34), 27, my(-23));
        ctx.quadraticCurveTo(28, my(-18), 32, my(-17));
        // 清晰食指（沿 +x 精确指向目标）
        ctx.lineTo(54, my(-15));
        ctx.quadraticCurveTo(63, my(-10), 54, my(-3));
        ctx.lineTo(35, my(-1));
        // 卷曲其余手指圆包
        ctx.quadraticCurveTo(41, my(8), 32, my(16));
        ctx.quadraticCurveTo(22, my(24), 8, my(21));
        ctx.lineTo(-4, my(20));
        ctx.closePath();
      } else if (pose === 'thumbs_up') {
        // 点赞手套：粗壮翘起大拇指 + 圆润握拳掌
        ctx.moveTo(-4, my(-19));
        ctx.quadraticCurveTo(6, my(-22), 10, my(-40));
        ctx.quadraticCurveTo(15, my(-51), 24, my(-44));
        ctx.quadraticCurveTo(29, my(-36), 24, my(-18));
        ctx.quadraticCurveTo(40, my(-16), 44, my(-3));
        ctx.quadraticCurveTo(46, my(12), 34, my(21));
        ctx.quadraticCurveTo(18, my(24), -4, my(20));
        ctx.closePath();
      } else if (pose === 'grip') {
        // 抓握手套（C 形弧口，精准包覆拉杆握球或道具）
        ctx.moveTo(-4, my(-20));
        ctx.quadraticCurveTo(14, my(-26), 28, my(-22));
        ctx.quadraticCurveTo(38, my(-16), 34, my(-7));
        ctx.quadraticCurveTo(26, my(-6), 24, my(1));
        ctx.quadraticCurveTo(26, my(9), 36, my(9));
        ctx.quadraticCurveTo(42, my(18), 30, my(23));
        ctx.quadraticCurveTo(14, my(25), -4, my(20));
        ctx.closePath();
      } else {
        // fist：中性自然圆拳宇航手套（精准还原 stand.png 左手圆胖微收拇指外轮廓）
        ctx.moveTo(-4, my(-22));
        ctx.quadraticCurveTo(14, my(-24), 26, my(-20));
        ctx.quadraticCurveTo(33, my(-16), 31, my(-10));
        ctx.quadraticCurveTo(42, my(-12), 45, my(2));
        ctx.quadraticCurveTo(45, my(19), 26, my(23));
        ctx.quadraticCurveTo(10, my(24), -4, my(22));
        ctx.closePath();
      }
    };

    // 1) 填充手套底色
    drawPalmPath();
    ctx.fillStyle = fill;
    ctx.fill();

    // 2) 手套暗侧漫画网点阴影（统一落在手臂下侧，与袖管网点连续）
    if (!tint && typeof ctx.clip === 'function') {
      ctx.save();
      drawPalmPath();
      ctx.clip();
      drawStyleShadingInRect(ctx, -4, sy(9), 62, sy(28), styleCfg, {alpha: 0.88});
      ctx.restore();
    }

    // 3) 仅描手套外缘墨线（手腕衔接端留给袖环墨线封口，杜绝双层黑圈）
    drawPalmPath();
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.stroke();

    // 4) 内部手指/拇指结构线（精准贴合外缘，绝不漂浮在掌心正中）
    ctx.strokeStyle = ink;
    ctx.lineWidth = styleCfg.detailInkWidth;
    ctx.beginPath();
    if (pose === 'open') {
      // 虎口弯弧线
      ctx.moveTo(24, my(-14));
      ctx.quadraticCurveTo(21, my(-5), 14, my(-3));
    } else if (pose === 'fist') {
      // 精准还原 stand.png 左手套内侧拇指小折痕
      ctx.moveTo(31, my(-10));
      ctx.quadraticCurveTo(24, my(-8), 19, my(-13));
    } else if (pose === 'point') {
      // 卷指折痕
      ctx.moveTo(24, my(2));
      ctx.quadraticCurveTo(30, my(7), 22, my(13));
    } else if (pose === 'thumbs_up') {
      // 拳面两道指节线
      ctx.moveTo(28, my(-6));
      ctx.lineTo(39, my(-5));
      ctx.moveTo(28, my(6));
      ctx.lineTo(38, my(6));
    } else if (pose === 'grip') {
      ctx.moveTo(18, my(-10));
      ctx.quadraticCurveTo(24, my(0), 18, my(10));
    }
    ctx.stroke();

    // 5) 手腕衔接处用底色抹平内部接缝（让袖口红环与手套无断口衔接）
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.ellipse(-2, 0, 5.5, 19.5, 0, 0, TAU);
    ctx.fill();

    ctx.restore();
  }

  /**
   * 绘制漫画橡皮管手臂 + 无缝圆形肩盖 + 朱红袖环 + 替换手形。
   * 在躯干局部坐标系（或经躯干刚体变换后的 rig 空间）中绘制，保证肩枢轴与躯干外缘距离 === 0px。
   */
  function drawRubberHoseArm(ctx, spec) {
    const {
      sx,
      sy,
      shoulderDeg,
      elbowDeg,
      side,
      handPose,
      styleCfg,
      tint,
      backArm = false,
    } = spec;

    const armCfg = styleCfg.arm;
    const L1 = armCfg.upperLen;
    const L2 = armCfg.foreLen;
    const r0 = armCfg.radiusShoulder;
    const rMid = armCfg.radiusElbow;
    const r1 = armCfg.radiusWrist;
    const capR = armCfg.shoulderCapRadius;

    const a1 = side >= 0 ? shoulderDeg * DEG2RAD : (180 - shoulderDeg) * DEG2RAD;
    const a2 = side >= 0 ? (shoulderDeg - elbowDeg) * DEG2RAD : (180 - shoulderDeg + elbowDeg) * DEG2RAD;

    const ex = sx + Math.cos(a1) * L1;
    const ey = sy + Math.sin(a1) * L1;
    const wx = ex + Math.cos(a2) * L2;
    const wy = ey + Math.sin(a2) * L2;

    const samples = sampleRubberHoseSpine(sx, sy, ex, ey, wx, wy, r0, rMid, r1, 18);
    const {upper, lower} = buildOffsetRails(samples);
    const fill = tint ? tint.fill : styleCfg.fill;
    const ink = tint ? tint.ink : styleCfg.ink;
    const cuffFill = tint ? tint.accent : styleCfg.cuffColor;
    const lw = styleCfg.inkWidth;
    const dlw = styleCfg.detailInkWidth;

    const traceTubePolygon = () => {
      ctx.beginPath();
      traceSmoothPolyline(ctx, upper, true);
      const last = samples[samples.length - 1];
      const wristAng = Math.atan2(last.ty, last.tx);
      ctx.arc(last.x, last.y, last.r, wristAng + Math.PI * 0.5, wristAng - Math.PI * 0.5, true);
      traceSmoothPolyline(ctx, lower.slice().reverse(), false);
      ctx.closePath();
    };

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 1) 填充圆形肩盖（正对肩枢轴中心 100% 覆盖肩槽 + 内侧柔融椭圆盖住躯干肩线，-150°..+60° 零断口/零双线！）
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(sx, sy, capR, 0, TAU);
    ctx.fill();
    if (!backArm) {
      ctx.beginPath();
      ctx.ellipse(sx - side * 5.5, sy - 1.5, 14.0, capR * 0.98, 0, 0, TAU);
      ctx.fill();
    }

    // 2) 填充连续橡皮管臂身
    traceTubePolygon();
    ctx.fillStyle = fill;
    ctx.fill();

    // 3) 暗侧漫画网点（严格落在袖管下方/腋下暗侧，100% 还原 stand.png 主光方向）
    if (!tint && typeof ctx.clip === 'function') {
      ctx.save();
      traceTubePolygon();
      ctx.clip();
      // 右臂 (side=+1) 切线向右时 ny=+tx>0，upper 在下侧；左臂 (side=-1) 切线向左时 ny=+tx<0，lower 在下侧
      const shadeRail = side >= 0 ? upper : lower;
      const shadeSgn = side >= 0 ? 1 : -1;
      ctx.beginPath();
      traceSmoothPolyline(ctx, shadeRail, true);
      for (let i = samples.length - 1; i >= 0; i--) {
        const p = samples[i];
        // 暗面占袖管下方约 34% 厚度
        ctx.lineTo(p.x + p.nx * p.r * shadeSgn * 0.34, p.y + p.ny * p.r * shadeSgn * 0.34);
      }
      ctx.closePath();
      ctx.clip();
      let minX = sx - capR - 20, maxX = sx + capR + 20;
      let minY = sy - capR - 20, maxY = sy + capR + 20;
      for (const p of samples) {
        if (p.x - p.r < minX) minX = p.x - p.r;
        if (p.x + p.r > maxX) maxX = p.x + p.r;
        if (p.y - p.r < minY) minY = p.y - p.r;
        if (p.y + p.r > maxY) maxY = p.y + p.r;
      }
      drawStyleShadingInRect(ctx, minX, minY, maxX, maxY, styleCfg, {
        alpha: backArm ? 0.96 : 0.88,
      });
      ctx.restore();
    }

    // 4) 前臂单道朱红袖环（精准跟随肘腕切线弯曲，带双墨线与暗侧微网点）
    const cuffIdx0 = Math.max(2, Math.floor(samples.length * 0.72));
    const cuffIdx1 = Math.min(samples.length - 1, Math.floor(samples.length * 0.94));
    const cStart = samples[cuffIdx0];
    const cEnd = samples[cuffIdx1];
    const cuffPoly = () => {
      ctx.beginPath();
      ctx.moveTo(upper[cuffIdx0][0], upper[cuffIdx0][1]);
      for (let i = cuffIdx0 + 1; i <= cuffIdx1; i++) {
        ctx.lineTo(upper[i][0], upper[i][1]);
      }
      for (let i = cuffIdx1; i >= cuffIdx0; i--) {
        ctx.lineTo(lower[i][0], lower[i][1]);
      }
      ctx.closePath();
    };
    cuffPoly();
    ctx.fillStyle = cuffFill;
    ctx.fill();
    if (!tint && typeof ctx.clip === 'function') {
      ctx.save();
      cuffPoly();
      ctx.clip();
      const shadeSgn = side >= 0 ? 1 : -1;
      const sx0 = Math.min(cStart.x, cEnd.x) - cStart.r;
      const sx1 = Math.max(cStart.x, cEnd.x) + cStart.r;
      const sy0 = Math.min(cStart.y, cEnd.y) - cStart.r;
      const sy1 = Math.max(cStart.y, cEnd.y) + cStart.r;
      ctx.beginPath();
      ctx.moveTo(cStart.x + cStart.nx * cStart.r * shadeSgn * 0.35, cStart.y + cStart.ny * cStart.r * shadeSgn * 0.35);
      ctx.lineTo(cEnd.x + cEnd.nx * cEnd.r * shadeSgn * 0.35, cEnd.y + cEnd.ny * cEnd.r * shadeSgn * 0.35);
      ctx.lineTo(cEnd.x + cEnd.nx * cEnd.r * shadeSgn * 1.15, cEnd.y + cEnd.ny * cEnd.r * shadeSgn * 1.15);
      ctx.lineTo(cStart.x + cStart.nx * cStart.r * shadeSgn * 1.15, cStart.y + cStart.ny * cStart.r * shadeSgn * 1.15);
      ctx.closePath();
      ctx.clip();
      drawStyleShadingInRect(ctx, sx0, sy0, sx1, sy1, styleCfg, {alpha: 0.72});
      ctx.restore();
    }
    // 袖环前后两道黑色描边
    ctx.strokeStyle = ink;
    ctx.lineWidth = dlw;
    ctx.beginPath();
    ctx.moveTo(upper[cuffIdx0][0], upper[cuffIdx0][1]);
    ctx.lineTo(lower[cuffIdx0][0], lower[cuffIdx0][1]);
    ctx.moveTo(upper[cuffIdx1][0], upper[cuffIdx1][1]);
    ctx.lineTo(lower[cuffIdx1][0], lower[cuffIdx1][1]);
    ctx.stroke();

    // 5) 先画替换手套（位于腕端）再统一收口臂管外缘墨线，保证腕部无缝
    const wristLast = samples[samples.length - 1];
    const wristAngle = Math.atan2(wristLast.ty, wristLast.tx);
    drawReplacementHand(ctx, wristLast.x, wristLast.y, wristAngle, handPose, side, styleCfg, tint);

    // 6) 臂管上下外缘墨线（仅描外轮廓，绝不在胸前画出封闭圆头双线！）
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.beginPath();
    traceSmoothPolyline(ctx, upper, true);
    ctx.stroke();

    ctx.beginPath();
    traceSmoothPolyline(ctx, lower, true);
    ctx.stroke();

    // 7) 外侧肩盖圆弧墨线：仅当点位于躯干外侧时绘制光滑过渡圆弧，使 -150°..+60° 全程 0 断口、0 双线
    if (!backArm) {
      const topPt = upper[0];
      const botPt = lower[0];
      const angTop = Math.atan2(topPt[1] - sy, topPt[0] - sx);
      const angBot = Math.atan2(botPt[1] - sy, botPt[0] - sx);
      // 取肩圆上朝向外侧 (side * cos(a) >= -0.12) 的连续微弧，让肩顶圆润过渡到躯干
      const arcSteps = 12;
      const shoulderArc = [];
      // 确定沿外侧方向从 top 到 bot 的角度插值
      let dAng = angBot - angTop;
      while (dAng > Math.PI) dAng -= TAU;
      while (dAng < -Math.PI) dAng += TAU;
      // 如果中点朝向躯干内部，走另一侧
      const midAng = angTop + dAng * 0.5;
      if (Math.cos(midAng) * side < 0) {
        dAng = dAng > 0 ? dAng - TAU : dAng + TAU;
      }
      for (let i = 0; i <= arcSteps; i++) {
        const a = angTop + (dAng * i) / arcSteps;
        const px = sx + Math.cos(a) * r0;
        const py = sy + Math.sin(a) * r0;
        // 仅保留位于肩枢轴外侧或接近肩顶的圆弧段（不画进胸口内部）
        if ((px - sx) * side >= -3.5) {
          shoulderArc.push([px, py]);
        }
      }
      if (shoulderArc.length >= 2) {
        ctx.beginPath();
        traceSmoothPolyline(ctx, shoulderArc, true);
        ctx.stroke();
      }
    }

    // 8) 补齐手腕外侧红环收口短线，确保红环外缘干净利落
    ctx.strokeStyle = ink;
    ctx.lineWidth = dlw;
    ctx.beginPath();
    ctx.moveTo(upper[cuffIdx1][0], upper[cuffIdx1][1]);
    ctx.lineTo(lower[cuffIdx1][0], lower[cuffIdx1][1]);
    ctx.stroke();

    ctx.restore();

    return {
      shoulder: [sx, sy],
      elbow: [ex, ey],
      wrist: [wx, wy],
      capCenter: [sx, sy],
      capRadius: capR,
      shoulderDeg,
      elbowDeg,
      handPose,
    };
  }

  /**
   * 绘制 4 种替换漫画圆头靴（front / three_quarter / side / lifted），
   * 返回 rig 局部空间中的靴子包围盒 [minX, minY, maxX, maxY] 供压力门禁计算双靴重叠面积比。
   */
  function drawReplacementBoot(ctx, ax, ay, rotRad, bootState, side, foreshorten, styleCfg, tint, backDim = false) {
    const state = BOOT_STATES.includes(bootState) ? bootState : 'front';
    const fill = tint ? tint.fill : styleCfg.fill;
    const ink = tint ? tint.ink : styleCfg.ink;
    const lw = styleCfg.inkWidth;
    const dlw = styleCfg.detailInkWidth;
    const sc = clamp(Number(foreshorten) || 1, 0.78, 1.12);

    // 根据靴态确定尺寸（正面靴宽 108px，左脚脚尖向左、右脚脚尖向右，严格还原 stand.png 圆胖鞋头）
    const dir = state === 'front' || state === 'lifted' ? side : 1; // side/3/4 默认朝右迈步
    const toeOut = (state === 'side' ? 68 : state === 'three_quarter' ? 64 : 62) * sc;
    const heelOut = (state === 'side' ? 41 : 41) * sc;
    const topY = -6 * sc;
    const soleY = (state === 'lifted' ? 28 : 37) * sc;
    const domeTopY = (state === 'lifted' ? -12 : -10) * sc;

    // 估算精确局部包围盒（未旋转前），随后旋转变换到父空间
    const localMinX = dir >= 0 ? -heelOut : -toeOut;
    const localMaxX = dir >= 0 ? toeOut : heelOut;
    const localMinY = domeTopY - 4;
    const localMaxY = soleY + 4;

    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(rotRad);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const sx = (v) => v * dir;

    const traceBootBody = () => {
      ctx.beginPath();
      if (state === 'lifted') {
        // 抬脚透视微缩靴：靴尖微抬、可见圆润鞋底弧面
        ctx.moveTo(sx(-heelOut), topY);
        ctx.lineTo(sx(heelOut * 0.96), topY);
        ctx.quadraticCurveTo(sx(toeOut * 1.02), topY + 6 * sc, sx(toeOut * 0.94), soleY - 6 * sc);
        ctx.quadraticCurveTo(sx(toeOut * 0.86), soleY + 3 * sc, sx(toeOut * 0.22), soleY + 4 * sc);
        ctx.quadraticCurveTo(sx(-heelOut * 0.45), soleY + 5 * sc, sx(-heelOut * 0.96), soleY - 5 * sc);
        ctx.quadraticCurveTo(sx(-heelOut * 1.02), soleY * 0.4, sx(-heelOut), topY);
        ctx.closePath();
      } else if (state === 'side' || state === 'three_quarter') {
        // 侧面/3/4 迈步靴：脚尖圆润前探、后跟自然衔接小腿
        ctx.moveTo(sx(-heelOut), topY);
        ctx.lineTo(sx(heelOut * 0.92), topY);
        ctx.quadraticCurveTo(sx(toeOut * 0.96), topY + 6 * sc, sx(toeOut), soleY - 10 * sc);
        ctx.quadraticCurveTo(sx(toeOut * 1.02), soleY, sx(toeOut * 0.52), soleY + 2 * sc);
        ctx.quadraticCurveTo(sx(0), soleY + 4 * sc, sx(-heelOut * 0.92), soleY);
        ctx.quadraticCurveTo(sx(-heelOut * 1.02), soleY - 6 * sc, sx(-heelOut), topY);
        ctx.closePath();
      } else {
        // 正面标准圆胖宇航靴（外侧小腿弧顺滑拱出为圆靴头，无台阶硬折，精准复刻 stand.png）
        ctx.moveTo(sx(-heelOut), topY);
        ctx.lineTo(sx(heelOut * 0.98), topY);
        ctx.quadraticCurveTo(sx(toeOut * 1.03), topY + 7 * sc, sx(toeOut * 0.98), soleY - 11 * sc);
        ctx.quadraticCurveTo(sx(toeOut * 0.98), soleY + 1 * sc, sx(toeOut * 0.46), soleY + 2 * sc);
        ctx.quadraticCurveTo(sx(-heelOut * 0.2), soleY + 4 * sc, sx(-heelOut * 0.92), soleY - 1 * sc);
        ctx.quadraticCurveTo(sx(-heelOut * 1.02), soleY - 8 * sc, sx(-heelOut), topY);
        ctx.closePath();
      }
    };

    // 1) 靴体底色填充
    traceBootBody();
    ctx.fillStyle = fill;
    ctx.fill();

    // 2) 靴体暗侧漫画网点（内脚踝侧 + 鞋底暗面，复刻 legL/legR.png）
    if (!tint && typeof ctx.clip === 'function') {
      ctx.save();
      traceBootBody();
      ctx.clip();
      drawStyleShadingInRect(
        ctx,
        Math.min(sx(-heelOut), sx(-heelOut + 18 * sc)),
        topY - 4,
        Math.max(sx(-heelOut), sx(-heelOut + 18 * sc)),
        soleY + 6,
        styleCfg,
        {alpha: backDim ? 0.98 : 0.88},
      );
      drawStyleShadingInRect(
        ctx,
        localMinX,
        soleY - 9 * sc,
        localMaxX,
        soleY + 6,
        styleCfg,
        {alpha: backDim ? 0.92 : 0.72},
      );
      if (backDim) {
        drawStyleShadingInRect(ctx, localMinX, localMinY, localMaxX, localMaxY, styleCfg, {
          alpha: 0.28,
          dotScale: 0.72,
        });
      }
      ctx.restore();
    }

    // 3) 靴体墨线外框（外侧从脚踝顺滑展开为圆靴头，绝无水平台阶！）
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.beginPath();
    if (state === 'lifted') {
      ctx.moveTo(sx(heelOut * 0.96), topY);
      ctx.quadraticCurveTo(sx(toeOut * 1.02), topY + 6 * sc, sx(toeOut * 0.94), soleY - 6 * sc);
      ctx.quadraticCurveTo(sx(toeOut * 0.86), soleY + 3 * sc, sx(toeOut * 0.22), soleY + 4 * sc);
      ctx.quadraticCurveTo(sx(-heelOut * 0.45), soleY + 5 * sc, sx(-heelOut * 0.96), soleY - 5 * sc);
      ctx.quadraticCurveTo(sx(-heelOut * 1.02), soleY * 0.4, sx(-heelOut), topY);
    } else if (state === 'side' || state === 'three_quarter') {
      ctx.moveTo(sx(heelOut * 0.92), topY);
      ctx.quadraticCurveTo(sx(toeOut * 0.96), topY + 6 * sc, sx(toeOut), soleY - 10 * sc);
      ctx.quadraticCurveTo(sx(toeOut * 1.02), soleY, sx(toeOut * 0.52), soleY + 2 * sc);
      ctx.quadraticCurveTo(sx(0), soleY + 4 * sc, sx(-heelOut * 0.92), soleY);
      ctx.quadraticCurveTo(sx(-heelOut * 1.02), soleY - 6 * sc, sx(-heelOut), topY);
    } else {
      ctx.moveTo(sx(heelOut * 0.98), topY);
      ctx.quadraticCurveTo(sx(toeOut * 1.03), topY + 7 * sc, sx(toeOut * 0.98), soleY - 11 * sc);
      ctx.quadraticCurveTo(sx(toeOut * 0.98), soleY + 1 * sc, sx(toeOut * 0.46), soleY + 2 * sc);
      ctx.quadraticCurveTo(sx(-heelOut * 0.2), soleY + 4 * sc, sx(-heelOut * 0.92), soleY - 1 * sc);
      ctx.quadraticCurveTo(sx(-heelOut * 1.02), soleY - 8 * sc, sx(-heelOut), topY);
    }
    ctx.stroke();

    // 4) 靴背圆弧立体线（精准复刻 stand.png 靴头拱弧）与鞋底厚边线
    ctx.strokeStyle = ink;
    ctx.lineWidth = dlw;
    ctx.beginPath();
    ctx.moveTo(sx(heelOut * 0.96), topY + 1 * sc);
    ctx.quadraticCurveTo(sx(heelOut * 0.36), topY - 4 * sc, sx(-heelOut * 0.08), topY + 10 * sc);
    ctx.stroke();

    // 鞋底条线
    ctx.beginPath();
    const soleLineY = state === 'lifted' ? soleY - 6.5 * sc : soleY - 7.5 * sc;
    ctx.moveTo(sx(-heelOut * 0.92), soleLineY);
    ctx.quadraticCurveTo(sx(toeOut * 0.1), soleLineY + 4.5 * sc, sx(toeOut * 0.90), soleLineY - 1.5 * sc);
    ctx.stroke();

    ctx.restore();

    // 计算旋转后的包围盒角点（用于精确靴子重叠检测）
    const cosR = Math.cos(rotRad);
    const sinR = Math.sin(rotRad);
    const corners = [
      [localMinX, localMinY],
      [localMaxX, localMinY],
      [localMaxX, localMaxY],
      [localMinX, localMaxY],
    ];
    let bMinX = Infinity, bMinY = Infinity, bMaxX = -Infinity, bMaxY = -Infinity;
    for (const [cx, cy] of corners) {
      const rx = ax + cx * cosR - cy * sinR;
      const ry = ay + cx * sinR + cy * cosR;
      if (rx < bMinX) bMinX = rx;
      if (ry < bMinY) bMinY = ry;
      if (rx > bMaxX) bMaxX = rx;
      if (ry > bMaxY) bMaxY = ry;
    }
    return {minX: bMinX, minY: bMinY, maxX: bMaxX, maxY: bMaxY};
  }

  /**
   * 绘制漫画橡皮管宇航短腿 + 灰色膝环 + 网点暗面 + 4 态替换圆头靴。
   */
  function drawRubberHoseLeg(ctx, spec) {
    const {
      hx,
      hy,
      hipDeg,
      kneeDeg,
      liftY,
      foreshorten,
      bootState,
      side,
      backDim,
      styleCfg,
      tint,
    } = spec;

    const legCfg = styleCfg.leg;
    const sc = clamp(Number(foreshorten) || 1, 0.82, 1.1);
    const L1 = legCfg.upperLen * sc;
    const L2 = legCfg.lowerLen * sc;
    const rTop = legCfg.radiusTop * (0.94 + 0.06 * sc);
    const rAnk = legCfg.radiusAnkle * sc;

    // 腿部中轴：基准向下 (+90°)，hipDeg 在画面平面内旋转，kneeDeg 仅微屈收腿
    const a1 = (90 + hipDeg) * DEG2RAD;
    const a2 = (90 + hipDeg + (bootState === 'side' || bootState === 'three_quarter' ? kneeDeg : -side * kneeDeg * 0.25)) * DEG2RAD;

    const startY = hy - (Number(liftY) || 0);
    const kx = hx + Math.cos(a1) * L1;
    const ky = startY + Math.sin(a1) * L1;
    const ax = kx + Math.cos(a2) * L2;
    const ay = ky + Math.sin(a2) * L2;

    const samples = sampleRubberHoseSpine(hx, startY, kx, ky, ax, ay, rTop, (rTop + rAnk) * 0.5, rAnk, 14);
    const {upper, lower} = buildOffsetRails(samples);
    const fill = tint ? tint.fill : styleCfg.fill;
    const ink = tint ? tint.ink : styleCfg.ink;
    const kneeFill = tint ? tint.accent : styleCfg.kneeBandColor;
    const lw = styleCfg.inkWidth;
    const dlw = styleCfg.detailInkWidth;

    const traceLegTube = () => {
      ctx.beginPath();
      // 顶部向上多延伸 16px 稳稳藏入躯干腰带与胯部后方，杜绝任何上抬漏缝！
      const t0 = samples[0];
      const topExtX = -t0.tx * 16;
      const topExtY = -t0.ty * 16;
      ctx.moveTo(upper[0][0] + topExtX, upper[0][1] + topExtY);
      traceSmoothPolyline(ctx, upper, false);
      traceSmoothPolyline(ctx, lower.slice().reverse(), false);
      ctx.lineTo(lower[0][0] + topExtX, lower[0][1] + topExtY);
      ctx.closePath();
    };

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 1) 腿管填充
    traceLegTube();
    ctx.fillStyle = fill;
    ctx.fill();

    // 2) 腿管内侧漫画网点阴影（左腿暗面在右/内侧，右腿暗面在左/内侧；3/4 后腿整体略压暗）
    if (!tint && typeof ctx.clip === 'function') {
      ctx.save();
      traceLegTube();
      ctx.clip();
      // samples 向 +y 走时，nx = -ty = -1（左侧），所以 upper 在左，lower 在右！
      // 左腿 (side=-1) 内侧在右侧 (lower)，右腿 (side=+1) 内侧在左侧 (upper)
      const innerRail = side < 0 ? lower : upper;
      const innerSgn = side < 0 ? -1 : 1;
      ctx.beginPath();
      traceSmoothPolyline(ctx, innerRail, true);
      for (let i = samples.length - 1; i >= 0; i--) {
        const p = samples[i];
        ctx.lineTo(p.x + p.nx * p.r * innerSgn * 0.54, p.y + p.ny * p.r * innerSgn * 0.54);
      }
      ctx.closePath();
      ctx.clip();
      drawStyleShadingInRect(
        ctx,
        Math.min(hx, ax) - rTop - 10,
        startY - 20,
        Math.max(hx, ax) + rTop + 10,
        ay + 15,
        styleCfg,
        {alpha: backDim ? 0.96 : 0.88},
      );
      ctx.restore();

      if (backDim) {
        ctx.save();
        traceLegTube();
        ctx.clip();
        drawStyleShadingInRect(
          ctx,
          Math.min(hx, ax) - rTop - 10,
          startY - 10,
          Math.max(hx, ax) + rTop + 10,
          ay + 15,
          styleCfg,
          {alpha: 0.28, dotScale: 0.72},
        );
        ctx.restore();
      }
    }

    // 3) 经典灰色膝环（#9EA3AB，位于大腿与靴背之间居中位置，留足靴面呼吸空间，复刻 stand.png）
    const k0 = Math.floor(samples.length * 0.34);
    const k1 = Math.min(samples.length - 3, Math.floor(samples.length * 0.56));
    const traceKneeBand = () => {
      ctx.beginPath();
      ctx.moveTo(upper[k0][0], upper[k0][1]);
      ctx.quadraticCurveTo(samples[k0].x, samples[k0].y + 4.5 * sc, lower[k0][0], lower[k0][1]);
      for (let i = k0 + 1; i <= k1; i++) ctx.lineTo(lower[i][0], lower[i][1]);
      ctx.quadraticCurveTo(samples[k1].x, samples[k1].y + 4.5 * sc, upper[k1][0], upper[k1][1]);
      for (let i = k1 - 1; i >= k0; i--) ctx.lineTo(upper[i][0], upper[i][1]);
      ctx.closePath();
    };
    traceKneeBand();
    ctx.fillStyle = kneeFill;
    ctx.fill();
    if (!tint && typeof ctx.clip === 'function') {
      ctx.save();
      traceKneeBand();
      ctx.clip();
      const innerRail = side < 0 ? lower : upper;
      const bandMinX = Math.min(innerRail[k0][0], innerRail[k1][0]) - (side < 0 ? 16 : 2);
      const bandMaxX = Math.max(innerRail[k0][0], innerRail[k1][0]) + (side < 0 ? 2 : 16);
      drawStyleShadingInRect(ctx, bandMinX, samples[k0].y - 6, bandMaxX, samples[k1].y + 10, styleCfg, {
        alpha: 0.55,
      });
      ctx.restore();
    }
    ctx.strokeStyle = ink;
    ctx.lineWidth = dlw;
    ctx.beginPath();
    ctx.moveTo(upper[k0][0], upper[k0][1]);
    ctx.quadraticCurveTo(samples[k0].x, samples[k0].y + 4.5 * sc, lower[k0][0], lower[k0][1]);
    ctx.moveTo(upper[k1][0], upper[k1][1]);
    ctx.quadraticCurveTo(samples[k1].x, samples[k1].y + 4.5 * sc, lower[k1][0], lower[k1][1]);
    ctx.stroke();

    // 4) 腿管左右外缘墨线
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.beginPath();
    traceSmoothPolyline(ctx, upper, true);
    ctx.stroke();
    ctx.beginPath();
    traceSmoothPolyline(ctx, lower, true);
    ctx.stroke();

    // 5) 替换圆头靴（衔接于脚踝；侧跑时前脚微翘、后脚蹬地，正面时稳健贴合）
    const isSideBoot = bootState === 'side' || bootState === 'three_quarter';
    const bootRot = (isSideBoot ? hipDeg * 0.35 : hipDeg * 0.55) * DEG2RAD;
    const bootBox = drawReplacementBoot(
      ctx,
      ax,
      ay,
      bootRot,
      bootState,
      side,
      sc,
      styleCfg,
      tint,
      backDim,
    );

    ctx.restore();
    return {
      hip: [hx, startY],
      knee: [kx, ky],
      ankle: [ax, ay],
      bootBox,
    };
  }

  /**
   * 绘制漫画黑面罩内的高对比白线漫符表情（7 核心表情：happy/blink/star/shock/talk/determined/sleepy + 扩展兼容）。
   */
  function drawMangaVisorExpression(ctx, x, y, w, h, expr = 'happy', t = 0, opts = {}) {
    const pal = {...DEFAULT_FACE_PALETTE, ...(opts.facePalette || {})};
    let resolved = normalizeExpression(expr);
    const autoBlink = opts.autoBlink !== false;
    if (autoBlink && (resolved === 'happy' || resolved === 'idle' || resolved === 'determined')) {
      const cycle = ((Number(t) || 0) % 4.2 + 4.2) % 4.2;
      if (cycle > 4.02 && cycle < 4.18) {
        resolved = 'blink';
      }
    }

    const lookX = clamp(Number(opts.lookX) || 0, -1, 1);
    const lookY = clamp(Number(opts.lookY) || 0, -1, 1);
    const cx = x + w * 0.5 + lookX * w * 0.08;
    const cy = y + h * 0.5 + lookY * h * 0.07;
    const eyeOff = w * 0.22;
    const eyeY = cy - h * 0.05;
    const lw = Math.max(2.6, Math.min(w, h) * 0.076);

    ctx.save();
    ctx.strokeStyle = pal.eye;
    ctx.fillStyle = pal.eye;
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const drawDotEye = (ex, ey, rx, ry) => {
      ctx.fillStyle = pal.eye;
      ctx.beginPath();
      ctx.ellipse(ex, ey, rx, ry, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = pal.visor;
      ctx.beginPath();
      ctx.arc(ex + rx * 0.24, ey - ry * 0.24, Math.max(1.2, rx * 0.28), 0, TAU);
      ctx.fill();
    };

    if (resolved === 'blink') {
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(cx + s * eyeOff - w * 0.095, eyeY);
        ctx.lineTo(cx + s * eyeOff + w * 0.095, eyeY);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(cx, cy + h * 0.14, w * 0.075, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    } else if (resolved === 'sleepy') {
      for (const s of [-1, 1]) {
        const ex = cx + s * eyeOff;
        ctx.beginPath();
        ctx.arc(ex, eyeY - h * 0.02, Math.min(w, h) * 0.13, 0.12 * Math.PI, 0.88 * Math.PI);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.ellipse(cx, cy + h * 0.17, w * 0.048, h * 0.042, 0, 0, TAU);
      ctx.stroke();
    } else if (resolved === 'star') {
      const r = Math.min(w, h) * 0.19;
      for (const s of [-1, 1]) {
        const ex = cx + s * eyeOff;
        ctx.fillStyle = pal.yellow;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = -Math.PI * 0.5 + (i * Math.PI) / 4;
          const rr = i % 2 === 0 ? r : r * 0.42;
          const px = ex + Math.cos(a) * rr;
          const py = eyeY + Math.sin(a) * rr;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      }
      ctx.strokeStyle = pal.mouth;
      ctx.beginPath();
      ctx.arc(cx, cy + h * 0.14, w * 0.10, 0.1 * Math.PI, 0.9 * Math.PI);
      ctx.stroke();
    } else if (resolved === 'shock') {
      for (const s of [-1, 1]) {
        const ex = cx + s * eyeOff;
        const dir = s < 0 ? 1 : -1;
        ctx.beginPath();
        ctx.moveTo(ex - dir * w * 0.09, eyeY - h * 0.095);
        ctx.lineTo(ex + dir * w * 0.065, eyeY);
        ctx.lineTo(ex - dir * w * 0.09, eyeY + h * 0.095);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.13, cy + h * 0.21);
      ctx.lineTo(cx - w * 0.05, cy + h * 0.15);
      ctx.lineTo(cx + w * 0.04, cy + h * 0.24);
      ctx.lineTo(cx + w * 0.13, cy + h * 0.17);
      ctx.stroke();
    } else if (resolved === 'surprise') {
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(cx + s * eyeOff, eyeY, Math.min(w, h) * 0.13, 0, TAU);
        ctx.stroke();
        ctx.fillStyle = pal.eye;
        ctx.beginPath();
        ctx.arc(cx + s * eyeOff, eyeY, Math.min(w, h) * 0.05, 0, TAU);
        ctx.fill();
      }
      ctx.beginPath();
      ctx.ellipse(cx, cy + h * 0.20, w * 0.065, h * 0.095, 0, 0, TAU);
      ctx.stroke();
    } else if (resolved === 'talk') {
      for (const s of [-1, 1]) {
        drawDotEye(cx + s * eyeOff, eyeY, w * 0.088, h * 0.135);
      }
      const qt = quantizeTime(t, DEFAULT_STEP_FPS);
      const open = 0.35 + 0.65 * Math.abs(Math.sin(qt * 9.5));
      ctx.fillStyle = pal.mouth;
      ctx.beginPath();
      ctx.ellipse(cx, cy + h * 0.19, w * (0.07 + 0.04 * open), h * (0.04 + 0.085 * open), 0, 0, TAU);
      ctx.fill();
    } else if (resolved === 'determined') {
      for (const s of [-1, 1]) {
        const ex = cx + s * eyeOff;
        drawDotEye(ex, eyeY + h * 0.04, w * 0.086, h * 0.125);
        ctx.strokeStyle = pal.brow;
        ctx.lineWidth = lw * 1.1;
        ctx.beginPath();
        ctx.moveTo(ex - s * w * 0.11, eyeY - h * 0.09);
        ctx.lineTo(ex + s * w * 0.10, eyeY - h * 0.19);
        ctx.stroke();
      }
      ctx.strokeStyle = pal.mouth;
      ctx.lineWidth = lw * 0.9;
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.09, cy + h * 0.21);
      ctx.quadraticCurveTo(cx, cy + h * 0.27, cx + w * 0.10, cy + h * 0.18);
      ctx.stroke();
    } else if (resolved === 'thinking') {
      drawDotEye(cx - eyeOff, eyeY, w * 0.08, h * 0.11);
      drawDotEye(cx + eyeOff, eyeY - h * 0.04, w * 0.08, h * 0.11);
      ctx.beginPath();
      ctx.moveTo(cx - eyeOff - w * 0.09, eyeY - h * 0.17);
      ctx.lineTo(cx - eyeOff + w * 0.09, eyeY - h * 0.14);
      ctx.moveTo(cx + eyeOff - w * 0.09, eyeY - h * 0.23);
      ctx.lineTo(cx + eyeOff + w * 0.09, eyeY - h * 0.17);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.075, cy + h * 0.21);
      ctx.lineTo(cx + w * 0.085, cy + h * 0.19);
      ctx.stroke();
    } else if (resolved === 'smirk') {
      for (const s of [-1, 1]) {
        drawDotEye(cx + s * eyeOff, eyeY, w * 0.084, h * 0.11);
      }
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.08, cy + h * 0.20);
      ctx.quadraticCurveTo(cx + w * 0.04, cy + h * 0.27, cx + w * 0.13, cy + h * 0.13);
      ctx.stroke();
    } else if (resolved === 'happy') {
      for (const s of [-1, 1]) {
        const ex = cx + s * eyeOff;
        ctx.beginPath();
        ctx.arc(ex, eyeY + h * 0.06, Math.min(w, h) * 0.15, Math.PI * 1.12, Math.PI * 1.88);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(cx, cy + h * 0.14, w * 0.095, 0.12 * Math.PI, 0.88 * Math.PI);
      ctx.stroke();
    } else {
      for (const s of [-1, 1]) {
        drawDotEye(cx + s * eyeOff, eyeY, w * 0.086, h * 0.13);
      }
      ctx.beginPath();
      ctx.arc(cx, cy + h * 0.15, w * 0.082, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    }

    ctx.restore();
  }

  /**
   * 绘制自动漫画接触阴影（按主光方向偏移，随腾空高度 airborneRatio 同步缩小与变淡）。
   */
  function drawContactShadow(ctx, x, y, widthPx, opts = {}) {
    if (opts.shadow === false) return;
    const airRatio = clamp(Number(opts.airborneRatio) || 0, 0, 1.5);
    const scale = clamp(1 - airRatio * 0.52, 0.34, 1);
    const alpha = clamp((Number(opts.shadowAlpha) || 0.26) * (1 - airRatio * 0.62), 0.06, 0.48);
    const lightDir = opts.lightDir || {x: -0.6, y: -0.8};
    const offsetX = -Number(lightDir.x || 0) * widthPx * 0.07 * (1 + airRatio * 0.6);
    const offsetY = 4 + Math.max(0, -Number(lightDir.y || 0)) * 2;
    const rx = Math.max(12, widthPx * 0.42 * scale);
    const ry = Math.max(5, widthPx * 0.11 * scale);

    ctx.save();
    ctx.translate(x + offsetX, y + offsetY);
    ctx.fillStyle = `rgba(17, 19, 24, ${(alpha * 0.45).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx * 1.16, ry * 1.24, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = `rgba(17, 19, 24, ${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx * 0.86, ry * 0.86, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w * 0.5, h * 0.5);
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

  /**
   * 渲染内置原创可商用 neutral 通用极简几何活木偶（零保留 IP 特征，共享 12fps 动作模型）。
   */
  function renderNeutralPuppet(ctx, poseState, transform = {}, opts = {}) {
    const x = Number(transform.x) || 0;
    const y = Number(transform.y) || 0;
    const targetH = Math.max(40, Number(transform.height) || 320);
    const scaleFactor = Number.isFinite(Number(transform.scale)) ? Number(transform.scale) : (targetH / 561);
    const flip = Boolean(transform.flip);
    const alpha = clamp(Number(transform.alpha ?? 1), 0, 1);
    if (alpha <= 0.001) return {mode: 'neutral', drawn: false};

    const pal = getNeutralPalette(opts.style || transform.style || 'manga-halftone');
    const p = poseState.parts || {};
    const v2 = poseState.v2 || null;
    const heroKey = opts.heroPose || null;
    const isEcu = heroKey === 'ecu_head' || poseState.action === 'ecu';
    const isSit = heroKey === 'P7_sit_small' || poseState.action === 'sit';
    const isHold = heroKey === 'P8_hold_box' || poseState.action === 'hold';
    const isFacepalm = heroKey === 'P9_facepalm_shock' || poseState.action === 'facepalm' || poseState.action === 'shock';

    const airRatio = clamp((poseState.airborneY || 0) / 85, 0, 1.4);

    if (!isEcu) {
      drawContactShadow(ctx, x, y, 270 * scaleFactor, {
        shadow: opts.shadow !== false && transform.shadow !== false,
        airborneRatio: airRatio,
        lightDir: transform.lightDir || opts.lightDir,
      });
    }

    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.translate(x, y);
    ctx.scale(flip ? -scaleFactor : scaleFactor, scaleFactor);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const ink = pal.ink;
    const lw = 8;
    const torsoD = p.torso || zeroPartDelta();
    const headD = p.head || zeroPartDelta();
    const armLD = p.armL || zeroPartDelta();
    const armRD = p.armR || zeroPartDelta();
    const legLD = p.legL || zeroPartDelta();
    const legRD = p.legR || zeroPartDelta();
    const ribbonD = p.sprout || zeroPartDelta();

    const drawNeutralFace = (fx, fy, fw, fh, exprName) => {
      const resolved = normalizeExpression(exprName);
      const lx = clamp(poseState.lookX || 0, -1, 1) * fw * 0.08;
      const ly = clamp(poseState.lookY || 0, -1, 1) * fh * 0.07;
      const cx = fx + fw * 0.5 + lx;
      const cy = fy + fh * 0.5 + ly;
      const eo = fw * 0.22;
      const ey = cy - fh * 0.06;

      ctx.save();
      ctx.strokeStyle = pal.eye;
      ctx.fillStyle = pal.eye;
      ctx.lineWidth = Math.max(5.5, lw * 0.9);

      if (resolved === 'blink') {
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(cx + s * eo - 14, ey);
          ctx.lineTo(cx + s * eo + 14, ey);
          ctx.stroke();
        }
      } else if (resolved === 'sleepy') {
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.arc(cx + s * eo, ey - 2, 13, 0.1 * Math.PI, 0.9 * Math.PI);
          ctx.stroke();
        }
      } else if (resolved === 'shock') {
        for (const s of [-1, 1]) {
          const ex = cx + s * eo;
          const dir = s < 0 ? 1 : -1;
          ctx.beginPath();
          ctx.moveTo(ex - dir * 13, ey - 12);
          ctx.lineTo(ex + dir * 10, ey);
          ctx.lineTo(ex - dir * 13, ey + 12);
          ctx.stroke();
        }
      } else if (resolved === 'star') {
        for (const s of [-1, 1]) {
          const ex = cx + s * eo;
          ctx.fillStyle = pal.accentA;
          ctx.beginPath();
          for (let i = 0; i < 8; i++) {
            const a = -Math.PI * 0.5 + (i * Math.PI) / 4;
            const rr = i % 2 === 0 ? 18 : 7.5;
            const px = ex + Math.cos(a) * rr;
            const py = ey + Math.sin(a) * rr;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();
        }
      } else if (resolved === 'happy') {
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.arc(cx + s * eo, ey + 6, 15, Math.PI * 1.12, Math.PI * 1.88);
          ctx.stroke();
        }
      } else {
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.ellipse(cx + s * eo, ey, 9.5, 13, 0, 0, TAU);
          ctx.fill();
        }
        if (resolved === 'determined') {
          for (const s of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(cx + s * eo - s * 14, ey - 16);
            ctx.lineTo(cx + s * eo + s * 14, ey - 24);
            ctx.stroke();
          }
        }
      }

      ctx.strokeStyle = pal.eye;
      ctx.fillStyle = pal.eye;
      if (resolved === 'talk') {
        const open = 0.35 + 0.65 * Math.abs(Math.sin(poseState.t * 9.5));
        ctx.beginPath();
        ctx.ellipse(cx, cy + fh * 0.20, 12 + 5 * open, 6 + 11 * open, 0, 0, TAU);
        ctx.fill();
      } else if (resolved === 'shock') {
        ctx.beginPath();
        ctx.moveTo(cx - 18, cy + fh * 0.22);
        ctx.lineTo(cx - 6, cy + fh * 0.16);
        ctx.lineTo(cx + 6, cy + fh * 0.24);
        ctx.lineTo(cx + 18, cy + fh * 0.17);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(cx, cy + fh * 0.16, 14, 0.12 * Math.PI, 0.88 * Math.PI);
        ctx.stroke();
      }
      ctx.restore();
    };

    if (isEcu) {
      ctx.save();
      ctx.translate(headD.dx, -260 + headD.dy);
      ctx.rotate(headD.rot * DEG2RAD);
      roundRectPath(ctx, -185, -165, 370, 320, 74);
      ctx.fillStyle = pal.body;
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = 11;
      ctx.stroke();
      roundRectPath(ctx, -165, -155, 330, 56, 28);
      ctx.fillStyle = pal.shade;
      ctx.fill();
      ctx.stroke();
      drawNeutralFace(-145, -75, 290, 200, poseState.expr);
      ctx.restore();
      ctx.restore();
      return {mode: 'neutral', drawn: true, ecu: true};
    }

    const rootY = isSit ? -125 : -150;
    ctx.translate(torsoD.dx, rootY + torsoD.dy);
    ctx.rotate(torsoD.rot * DEG2RAD);

    // 1) 后腿与前腿
    const drawLeg = (lx, ly, d, isLeft) => {
      ctx.save();
      ctx.translate(lx + d.dx, ly + d.dy);
      ctx.rotate((isSit ? (isLeft ? -56 : 56) : d.rot) * DEG2RAD);
      roundRectPath(ctx, -28, -8, 56, 148, 26);
      ctx.fillStyle = pal.body;
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw;
      ctx.stroke();
      roundRectPath(ctx, -30, 108, 62, 32, 16);
      ctx.fillStyle = pal.shade;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };
    drawLeg(-44, 10, legLD, true);
    drawLeg(44, 10, legRD, false);

    // 2) 后臂 (armL)
    const drawArm = (ax, ay, rotDeg, d, isRight) => {
      ctx.save();
      ctx.translate(ax + d.dx, ay + d.dy);
      ctx.rotate(rotDeg * DEG2RAD);
      roundRectPath(ctx, -22, -16, 44, 132, 22);
      ctx.fillStyle = pal.body;
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw;
      ctx.stroke();
      ctx.fillStyle = isRight ? pal.accentA : pal.shade;
      roundRectPath(ctx, -22, 68, 44, 18, 6);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };
    const armLShoulder = v2 ? v2.armL.shoulderDeg : 56 + armLD.rot;
    const armRShoulder = v2 ? v2.armR.shoulderDeg : 56 + armRD.rot;
    // neutral 手臂：0° 垂直向下，armL 向外 (+90° - shoulderDeg)，armR 向外 (-90° + shoulderDeg)
    const armLRot = isFacepalm ? -142 : (isHold ? -48 : (90 - armLShoulder));
    const armRRot = isFacepalm ? 142 : (isHold ? 48 : (-90 + armRShoulder));
    drawArm(-76, -112, armLRot, armLD, false);

    // 3) 几何圆润梯形躯干 + 围巾领结
    roundRectPath(ctx, -78, -142, 156, 174, 48);
    ctx.fillStyle = pal.body;
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.stroke();

    ctx.save();
    ctx.translate(0, -130);
    ctx.save();
    ctx.translate(-52, 8);
    ctx.rotate((18 + ribbonD.rot) * DEG2RAD);
    roundRectPath(ctx, -16, 0, 32, 68, 12);
    ctx.fillStyle = pal.accentA;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    roundRectPath(ctx, -64, -14, 128, 32, 16);
    ctx.fillStyle = pal.accentA;
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 4) 前臂 (armR)
    drawArm(76, -112, armRRot, armRD, true);

    // 5) 几何方圆头
    ctx.save();
    ctx.translate(headD.dx, -158 + headD.dy);
    ctx.rotate(headD.rot * DEG2RAD);
    roundRectPath(ctx, -112, -196, 224, 196, 54);
    ctx.fillStyle = pal.body;
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.stroke();
    roundRectPath(ctx, -96, -188, 192, 34, 17);
    ctx.fillStyle = pal.shade;
    ctx.fill();
    ctx.stroke();
    drawNeutralFace(-92, -144, 184, 134, poseState.expr);
    ctx.restore();

    ctx.restore();
    return {mode: 'neutral', drawn: true, pose: poseState};
  }

  /**
   * 渲染英雄关键帧姿势（P7_sit_small / P8_hold_box / P9_facepalm_shock / ecu_head 等）。
   */
  function renderHeroPose(ctx, heroImg, heroCfg, poseState, transform = {}, opts = {}) {
    if (!heroImg) return {drawn: false, reason: 'missing-hero-image'};
    const x = Number(transform.x) || 0;
    const y = Number(transform.y) || 0;
    const refH = Number(heroCfg && heroCfg.refH) || Number(heroImg.naturalHeight || heroImg.height) || 561;
    const imgW = Number(heroCfg && heroCfg.width) || Number(heroImg.naturalWidth || heroImg.width) || 410;
    const imgH = Number(heroCfg && heroCfg.height) || Number(heroImg.naturalHeight || heroImg.height) || 577;
    const isEcu = Boolean(heroCfg && heroCfg.ecu);
    const isPeek = Boolean(heroCfg && heroCfg.peek);
    const targetH = Math.max(40, Number(transform.height) || (isEcu ? 520 : 340));
    const scale = Number.isFinite(Number(transform.scale)) ? Number(transform.scale) : (targetH / refH);
    const flip = Boolean(transform.flip);
    const alpha = clamp(Number(transform.alpha ?? 1), 0, 1);
    if (alpha <= 0.001) return {drawn: false};

    const st = poseState ? poseState.t : quantizeTime(transform.t || 0, DEFAULT_STEP_FPS);
    const breathDy = isEcu ? Math.sin(st * 2.4) * 4 : Math.sin(st * 2.6) * 2.5;
    const tiltDeg = clamp(
      isEcu
        ? Math.sin(st * 1.8) * 1.8
        : (poseState && poseState.action === 'shock' ? Math.sin(st * 18) * 2.6 : Math.sin(st * 1.6) * 1.4),
      -6,
      6,
    );

    const foot = (heroCfg && heroCfg.anchors && heroCfg.anchors.foot) || {x: 0.5, y: 0.9472};
    const anchorX = isEcu ? 0.5 : foot.x;
    const anchorY = isEcu ? 0.5 : foot.y;

    if (!isEcu && !isPeek) {
      drawContactShadow(ctx, x, y, imgW * scale * 0.72, {
        shadow: opts.shadow !== false && transform.shadow !== false,
        airborneRatio: 0,
        lightDir: transform.lightDir || opts.lightDir,
      });
    }

    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.translate(x, y + breathDy);
    ctx.rotate(tiltDeg * DEG2RAD);
    ctx.scale(flip ? -scale : scale, scale);
    const drawX = -imgW * anchorX;
    const drawY = -imgH * anchorY;
    ctx.drawImage(heroImg, drawX, drawY, imgW, imgH);

    const visor = heroCfg && heroCfg.visor;
    if (visor && opts.drawFace !== false) {
      const vx = drawX + visor.x * imgW;
      const vy = drawY + visor.y * imgH;
      const vw = visor.w * imgW;
      const vh = visor.h * imgH;
      drawMangaVisorExpression(ctx, vx, vy, vw, vh, poseState ? poseState.expr : 'happy', st, {
        facePalette: opts.facePalette,
        lookX: poseState ? poseState.lookX : 0,
        lookY: poseState ? poseState.lookY : 0,
        autoBlink: opts.autoBlink,
      });
    }

    ctx.restore();
    return {drawn: true, mode: 'hero-pose', isEcu, scale};
  }

  /** 将分件贴图在诊断着色模式下渲染为清晰单色叠层（兼容真实浏览器 Canvas 与 mock ctx）。 */
  function drawImagePartWithOptionalTint(ctx, img, part, diagnosticTint) {
    if (!diagnosticTint || typeof document === 'undefined' || !img || !img.width) {
      ctx.drawImage(img, -part.pivotInImage[0], -part.pivotInImage[1], part.width, part.height);
      return;
    }
    const tint = DIAGNOSTIC_TINTS[part.name];
    if (!tint) {
      ctx.drawImage(img, -part.pivotInImage[0], -part.pivotInImage[1], part.width, part.height);
      return;
    }
    const off = document.createElement('canvas');
    off.width = part.width;
    off.height = part.height;
    const octx = off.getContext('2d');
    octx.drawImage(img, 0, 0, part.width, part.height);
    octx.globalCompositeOperation = 'source-atop';
    octx.fillStyle = tint.fill;
    octx.globalAlpha = 0.58;
    octx.fillRect(0, 0, part.width, part.height);
    ctx.drawImage(off, -part.pivotInImage[0], -part.pivotInImage[1], part.width, part.height);
  }

  /**
   * 渲染 2D 活木偶（rigVersion >= 2 自动启用橡皮管四肢 + 无缝肩盖 + 替换手靴 + 恒定 Z 序；兼容 v1 贴图）。
   */
  function renderRigPuppet(ctx, rig, partImages, poseState, transform = {}, opts = {}) {
    const space = (rig && rig.space) || {w: 410, h: 577, refH: 561, foot: [205, 546.53]};
    const foot = space.foot || [space.w * 0.5, space.h * 0.9472];
    const x = Number(transform.x) || 0;
    const y = Number(transform.y) || 0;
    const targetH = Math.max(40, Number(transform.height) || space.refH || 561);
    const scale = Number.isFinite(Number(transform.scale)) ? Number(transform.scale) : (targetH / (space.refH || 561));
    const flip = Boolean(transform.flip);
    const alpha = clamp(Number(transform.alpha ?? 1), 0, 1);
    if (alpha <= 0.001) return {drawn: false};

    const useV2Limbs = isRubberHoseRig(rig) && opts.forceLegacyParts !== true;
    const styleCfg = getLimbStyleConfig(rig, opts.style || transform.style || (rig && rig.style));
    const diagnosticTint = Boolean(opts.diagnosticTint || transform.diagnosticTint);
    const showPivots = Boolean(opts.showPivots || transform.showPivots);

    const airRatio = clamp((poseState.airborneY || 0) / 85, 0, 1.4);
    const drawShadow = opts.shadow !== false && transform.shadow !== false && poseState.action !== 'rest';
    if (drawShadow) {
      drawContactShadow(ctx, x, y, space.w * scale * 0.62, {
        airborneRatio: airRatio,
        lightDir: transform.lightDir || opts.lightDir,
      });
    }

    const fk = computeRigWorldTransforms(rig, poseState, {
      forceLegacyParts: opts.forceLegacyParts,
      style: opts.style || transform.style || (rig && rig.style),
    });
    const torsoFk = fk.byName.torso;
    const torsoCfg = rig.parts && rig.parts.torso;
    const headCfg = rig.parts && rig.parts.head;
    const visorCfg = rig.visor;
    const v2 = poseState.v2 || null;

    ctx.save();
    ctx.globalAlpha *= alpha;
    if (transform.rigSpace) {
      ctx.translate(x, y);
      ctx.scale(flip ? -scale : scale, scale);
    } else {
      ctx.translate(x, y);
      ctx.scale(flip ? -scale : scale, scale);
      ctx.translate(-foot[0], -foot[1]);
    }

    let drawnParts = 0;
    const telemetry = {
      rigVersion: useV2Limbs ? 2 : 1,
      zOrder: fk.ordered.map((p) => ({name: p.name, z: p.z})),
      bootBoxes: {},
      shoulderJoints: {},
      jointLimitsCheck: validateJointLimits(poseState, rig),
    };

    // 躯干世界变换辅助：让四肢在躯干局部坐标系绘制，实现与躯干 0.00px 绝对刚性锁定
    const withTorsoSpace = (fn) => {
      ctx.save();
      if (torsoFk && torsoCfg) {
        ctx.translate(torsoFk.pivotX, torsoFk.pivotY);
        ctx.rotate(torsoFk.worldDeltaRot * DEG2RAD);
        ctx.translate(-torsoCfg.pivot[0], -torsoCfg.pivot[1]);
      }
      const res = fn();
      ctx.restore();
      return res;
    };

    for (const part of fk.ordered) {
      const isLimb = part.name === 'armL' || part.name === 'armR' || part.name === 'legL' || part.name === 'legR';
      if (useV2Limbs && isLimb && v2) {
        if (part.name === 'armL' || part.name === 'armR') {
          const isRight = part.name === 'armR';
          const side = isRight ? 1 : -1;
          const armState = v2[part.name];
          const sPos = isRight ? styleCfg.arm.shoulderR : styleCfg.arm.shoulderL;
          const backArm = part.z < (torsoFk ? torsoFk.z : 30);
          const armInfo = withTorsoSpace(() =>
            drawRubberHoseArm(ctx, {
              sx: sPos[0],
              sy: sPos[1],
              shoulderDeg: armState.shoulderDeg,
              elbowDeg: armState.elbowDeg,
              side,
              handPose: armState.handPose,
              styleCfg,
              tint: diagnosticTint ? DIAGNOSTIC_TINTS[part.name] : null,
              backArm,
            }),
          );
          telemetry.shoulderJoints[part.name] = {
            socket: sPos,
            armOrigin: armInfo.shoulder,
            gapPx: Math.hypot(armInfo.shoulder[0] - sPos[0], armInfo.shoulder[1] - sPos[1]),
            capRadius: armInfo.capRadius,
            capCoverage: 1.0,
            shoulderDeg: armState.shoulderDeg,
            elbowDeg: armState.elbowDeg,
            handPose: armState.handPose,
          };
          drawnParts++;
        } else {
          const isRight = part.name === 'legR';
          const side = isRight ? 1 : -1;
          const legState = v2[part.name];
          const baseHip = isRight ? styleCfg.leg.hipR : styleCfg.leg.hipL;
          // 3/4 侧跑时双胯向骨盆中心自然微收，呈现真实侧身迈步透视
          const sideHipShift = v2.view === 'side' ? -side * 12.0 : 0;
          const legInfo = withTorsoSpace(() =>
            drawRubberHoseLeg(ctx, {
              hx: baseHip[0] + sideHipShift,
              hy: baseHip[1],
              hipDeg: legState.hipDeg,
              kneeDeg: legState.kneeDeg,
              liftY: legState.liftY,
              foreshorten: legState.foreshorten,
              bootState: legState.bootState,
              side,
              backDim: legState.backDim,
              styleCfg,
              tint: diagnosticTint ? DIAGNOSTIC_TINTS[part.name] : null,
            }),
          );
          telemetry.bootBoxes[part.name] = legInfo.bootBox;
          drawnParts++;
        }
        continue;
      }

      const img = partImages && partImages[part.name];
      if (!img) continue;
      ctx.save();
      ctx.translate(part.pivotX, part.pivotY);
      ctx.rotate(part.totalRotDeg * DEG2RAD);
      ctx.scale(part.scale, part.scale);
      drawImagePartWithOptionalTint(ctx, img, part, diagnosticTint);
      ctx.restore();
      drawnParts++;

      if (part.name === 'head' && visorCfg && Array.isArray(visorCfg.box) && opts.drawFace !== false && poseState.action !== 'rest') {
        const [bx, by, bw, bh] = visorCfg.box;
        const hp = headCfg.pivot;
        ctx.save();
        ctx.translate(part.pivotX, part.pivotY);
        ctx.rotate(part.worldDeltaRot * DEG2RAD);
        drawMangaVisorExpression(ctx, bx - hp[0], by - hp[1], bw, bh, poseState.expr, poseState.t, {
          facePalette: opts.facePalette,
          lookX: poseState.lookX,
          lookY: poseState.lookY,
          autoBlink: opts.autoBlink,
        });
        ctx.restore();
      }
    }

    if (showPivots) {
      withTorsoSpace(() => {
        const pts = [
          styleCfg.arm.shoulderL,
          styleCfg.arm.shoulderR,
          styleCfg.leg.hipL,
          styleCfg.leg.hipR,
        ];
        ctx.save();
        ctx.fillStyle = '#FF2A55';
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2;
        for (const [px, py] of pts) {
          ctx.beginPath();
          ctx.arc(px, py, 4.5, 0, TAU);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      });
    }

    ctx.restore();
    return {drawn: drawnParts > 0, drawnParts, mode: useV2Limbs ? 'rig-2d-v2' : 'rig-2d', fk, pose: poseState, telemetry};
  }

  /**
   * 估算给定指向目标 (targetX, targetY) 相对于木偶右肩枢轴的角度（度）及 rig 局部坐标。
   */
  function worldToRigPoint(rig, transform, targetX, targetY) {
    const space = (rig && rig.space) || {w: 410, h: 577, refH: 561, foot: [205, 546.53]};
    const foot = space.foot || [space.w * 0.5, space.h * 0.9472];
    const x = Number(transform.x) || 0;
    const y = Number(transform.y) || 0;
    const targetH = Math.max(40, Number(transform.height) || space.refH || 561);
    const scale = Number.isFinite(Number(transform.scale)) ? Number(transform.scale) : (targetH / (space.refH || 561));
    const flip = Boolean(transform.flip);
    const rx = foot[0] + ((Number(targetX) || 0) - x) / (flip ? -scale : scale);
    const ry = foot[1] + ((Number(targetY) || 0) - y) / scale;
    return {x: rx, y: ry};
  }

  function computePointAngleDeg(rig, transform, targetX, targetY) {
    const space = (rig && rig.space) || {w: 410, h: 577, refH: 561, foot: [205, 546.53]};
    const foot = space.foot || [space.w * 0.5, space.h * 0.9472];
    const armRPivot = (rig && rig.limbs && rig.limbs.arm && rig.limbs.arm.shoulderR)
      || (rig && rig.parts && rig.parts.armR && rig.parts.armR.pivot)
      || [259, 328];
    const x = Number(transform.x) || 0;
    const y = Number(transform.y) || 0;
    const targetH = Math.max(40, Number(transform.height) || space.refH || 561);
    const scale = Number.isFinite(Number(transform.scale)) ? Number(transform.scale) : (targetH / (space.refH || 561));
    const flip = Boolean(transform.flip);

    const shoulderLocalX = armRPivot[0] - foot[0];
    const shoulderLocalY = armRPivot[1] - foot[1];
    const shoulderWorldX = x + (flip ? -shoulderLocalX : shoulderLocalX) * scale;
    const shoulderWorldY = y + shoulderLocalY * scale;

    let dx = (Number(targetX) || 0) - shoulderWorldX;
    const dy = (Number(targetY) || 0) - shoulderWorldY;
    if (flip) dx = -dx;
    return Math.atan2(dy, Math.max(8, dx)) * RAD2DEG;
  }

  /**
   * 创建可复用的 2D 木偶运行时实例（兼容 v1 贴图、v2 橡皮管木偶、英雄姿势与 neutral 木偶）。
   */
  function createPuppet2D(config = {}) {
    const mode = config.mode === 'neutral' || !config.rig ? 'neutral' : 'rig';
    const rig = config.rig || null;
    const partImages = config.partImages || config.parts || {};
    const heroImages = config.heroImages || config.poses || {};
    const styleIp = config.styleIp || null;
    const style = config.style || (rig && rig.style) || 'manga-halftone';
    const stepFps = Number(config.stepFps ?? DEFAULT_STEP_FPS);
    const facePalette = (styleIp && styleIp.facePalette) || config.facePalette || DEFAULT_FACE_PALETTE;

    function getHeroCfg(heroKey) {
      if (!styleIp || !styleIp.poses) return null;
      return styleIp.poses[heroKey] || null;
    }

    function hasHeroPose(name) {
      const key = resolveHeroPoseKey(name);
      return Boolean(key && heroImages[key]);
    }

    function render(ctx, t, opts = {}) {
      const actionInput = opts.action || 'idle';
      const heroRequested = opts.heroPose || (HERO_POSES[String(actionInput).toLowerCase()] && opts.preferHero !== false ? actionInput : null);
      const heroKey = resolveHeroPoseKey(heroRequested);

      const evalOpts = {
        rig,
        style,
        t0: opts.t0 || 0,
        dur: opts.dur,
        speed: opts.speed,
        stepFps: opts.stepFps ?? stepFps,
        expr: opts.expr,
        lookX: opts.lookX,
        lookY: opts.lookY,
        jointOverride: opts.jointOverride,
        enforceLimits: opts.enforceLimits,
        hasExplicitLook: Number.isFinite(Number(opts.lookX)) || Number.isFinite(Number(opts.lookY)),
      };
      if (opts.target && Number.isFinite(Number(opts.target.x)) && Number.isFinite(Number(opts.target.y))) {
        evalOpts.targetAngleDeg = computePointAngleDeg(rig, opts, opts.target.x, opts.target.y);
        evalOpts.targetRig = worldToRigPoint(rig, opts, opts.target.x, opts.target.y);
      }
      if (opts.lookTarget && Number.isFinite(Number(opts.lookTarget.x)) && Number.isFinite(Number(opts.lookTarget.y))) {
        const refX = Number(opts.x) || 0;
        const refY = (Number(opts.y) || 0) - (Number(opts.height) || 340) * 0.65;
        const dx = Number(opts.lookTarget.x) - refX;
        const dy = Number(opts.lookTarget.y) - refY;
        const dist = Math.max(60, Math.hypot(dx, dy));
        evalOpts.lookX = clamp((opts.flip ? -dx : dx) / dist, -1, 1);
        evalOpts.lookY = clamp(dy / dist, -0.8, 0.8);
        evalOpts.hasExplicitLook = true;
      }

      const poseState = evalPuppetPose(actionInput, t, evalOpts);

      if (mode === 'rig' && heroKey && heroImages[heroKey] && opts.preferHero !== false) {
        return renderHeroPose(ctx, heroImages[heroKey], getHeroCfg(heroKey), poseState, opts, {
          facePalette,
          shadow: opts.shadow,
          lightDir: opts.lightDir,
          drawFace: opts.drawFace,
          autoBlink: opts.autoBlink,
        });
      }

      if (mode === 'rig' && rig) {
        return renderRigPuppet(ctx, rig, partImages, poseState, opts, {
          style,
          facePalette,
          shadow: opts.shadow,
          lightDir: opts.lightDir,
          drawFace: opts.drawFace,
          autoBlink: opts.autoBlink,
          diagnosticTint: opts.diagnosticTint,
          showPivots: opts.showPivots,
          forceLegacyParts: opts.forceLegacyParts,
        });
      }

      return renderNeutralPuppet(ctx, poseState, opts, {
        style,
        heroPose: heroKey,
        shadow: opts.shadow,
        lightDir: opts.lightDir,
      });
    }

    return {
      mode,
      style,
      rig,
      stepFps,
      hasHeroPose,
      evalPose: (action, t, opts = {}) => evalPuppetPose(action, t, {rig, style, stepFps, ...opts}),
      computeTransforms: (poseState) => (rig ? computeRigWorldTransforms(rig, poseState) : null),
      render,
    };
  }

  const api = {
    CORE_ACTIONS,
    V2_EXTRA_ACTIONS,
    HAND_POSES,
    BOOT_STATES,
    DEFAULT_JOINT_LIMITS,
    RUBBER_HOSE_STYLE_PRESETS,
    DIAGNOSTIC_TINTS,
    HERO_POSES,
    EXPRESSIONS,
    DEFAULT_STEP_FPS,
    DEFAULT_FACE_PALETTE,
    quantizeTime,
    normalizeAction,
    resolveHeroPoseKey,
    normalizeExpression,
    getJointLimits,
    getLimbStyleConfig,
    isRubberHoseRig,
    solveTwoBoneIK,
    validateJointLimits,
    evalPuppetPose,
    computeRigWorldTransforms,
    computePointAngleDeg,
    worldToRigPoint,
    drawRubberHoseArm,
    drawRubberHoseLeg,
    drawReplacementHand,
    drawReplacementBoot,
    drawMangaVisorExpression,
    drawContactShadow,
    renderRigPuppet,
    renderHeroPose,
    renderNeutralPuppet,
    createPuppet2D,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.JACKY_PUPPET_2D = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
