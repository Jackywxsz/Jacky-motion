/* 统一 Actor v2 角色演艺接口（library/styles/_shared/actor-v2.js）
 *
 * 设计目标：
 *   1. 导出 createActor({ style, ip, kit, assets }) 及配套规范工具，彻底解耦「镜头导演调用」与「底层角色资产实现」
 *   2. 严格落实 4 种 IP 模式与版权红线：
 *        - 'yazai'   : 仅开发演示/内部使用（对外导出包 0 残留；资产缺席时确定性降级至 neutral 或 none）
 *        - 'neutral' : 对外免费版与 Pro 版默认内置的原创几何活木偶（零保留 IP 特征，零外部图片依赖）
 *        - 'none'    : 无 IP 纯风格版（render 静默无绘制，能力表明确声明 hasActor: false）
 *        - 'custom'  : 用户自定义 IP 身份包（支持自定义 rig+分件 或自定义静态多姿势/单图目录，按能力确定性降级）
 *   3. 统一方法：play / pointAt / lookAt / emote / enter / exit / capabilities / render
 *   4. 能力声明与优雅降级：对缺失动作或缺失英雄姿势给出确定性降级策略与切镜建议（cutHint），绝不报错或硬滑纸片
 *   5. 工程红线：零外部依赖、零 Math.random()、零 ctx.strokeText、任意 seek(t) 逐像素确定、严格等比刚体缩放
 */
(function (root) {
  'use strict';

  const IP_MODES = Object.freeze(['yazai', 'neutral', 'none', 'custom']);
  const PUBLIC_IP_MODES = Object.freeze(['neutral', 'none', 'custom']);

  const ENTER_MODES = Object.freeze([
    'slide-left',
    'slide-right',
    'pop',
    'walk-in',
    'peek-in',
    'fade',
    'cut',
  ]);

  const EXIT_MODES = Object.freeze([
    'slide-left',
    'slide-right',
    'pop-out',
    'walk-out',
    'fade',
    'cut',
  ]);

  function getPuppetRuntime() {
    if (root && root.JACKY_PUPPET_2D) return root.JACKY_PUPPET_2D;
    if (typeof require === 'function') {
      try {
        return require('./puppet-2d.js');
      } catch {
        /* 独立加载时走内置兜底 */
      }
    }
    return null;
  }

  function getClipActorRuntime() {
    if (root && root.JACKY_CLIP_ACTOR) return root.JACKY_CLIP_ACTOR;
    if (typeof require === 'function') {
      try {
        return require('./clip-actor.js');
      } catch {
        /* 独立加载时走内置兜底 */
      }
    }
    return null;
  }

  function clamp(v, lo = 0, hi = 1) {
    return Math.max(lo, Math.min(hi, v));
  }

  function outCubic(t) {
    const k = clamp(t, 0, 1);
    return 1 - Math.pow(1 - k, 3);
  }

  function inCubic(t) {
    const k = clamp(t, 0, 1);
    return k * k * k;
  }

  function outBack(t, s = 1.45) {
    const k = clamp(t, 0, 1) - 1;
    return 1 + (s + 1) * k * k * k + s * k * k;
  }

  function resolveIpMode(input) {
    if (input && typeof input === 'object') {
      if (input.mode) return resolveIpMode(input.mode);
      if (input.dir || input.customDir || input.poses || input.rig) return 'custom';
    }
    const raw = String(input ?? 'neutral').trim().toLowerCase();
    if (raw === 'none' || raw === 'off' || raw === 'empty' || raw === 'graphic') return 'none';
    if (raw === 'yazai') return 'yazai';
    if (raw === 'custom' || raw === 'user' || raw === 'own') return 'custom';
    return 'neutral';
  }

  /**
   * 评估确定性入场偏移、缩放、透明度与动作建议（不修改任何随机状态）。
   */
  function evalEntrance(mode = 'cut', progress = 1) {
    const m = String(mode || 'cut').trim().toLowerCase();
    const p = clamp(Number(progress ?? 1), 0, 1);
    if (m === 'cut' || p >= 1) {
      return {mode: m, progress: p, dx: 0, dy: 0, scale: 1, alpha: 1, actionOverride: null, active: p < 1};
    }
    if (m === 'fade') {
      return {mode: m, progress: p, dx: 0, dy: 0, scale: 1, alpha: outCubic(p), actionOverride: null, active: true};
    }
    if (m === 'pop') {
      const s = Math.max(0.05, outBack(p, 1.35));
      return {mode: m, progress: p, dx: 0, dy: (1 - outCubic(p)) * 28, scale: s, alpha: clamp(p * 3.5, 0, 1), actionOverride: null, active: true};
    }
    if (m === 'slide-left') {
      const k = 1 - outCubic(p);
      return {mode: m, progress: p, dx: -260 * k, dy: 0, scale: 1, alpha: clamp(p * 3, 0, 1), actionOverride: null, active: true};
    }
    if (m === 'slide-right') {
      const k = 1 - outCubic(p);
      return {mode: m, progress: p, dx: 260 * k, dy: 0, scale: 1, alpha: clamp(p * 3, 0, 1), actionOverride: null, active: true};
    }
    if (m === 'walk-in') {
      const k = 1 - outCubic(p);
      return {
        mode: m,
        progress: p,
        dx: -320 * k,
        dy: 0,
        scale: 1,
        alpha: clamp(p * 4, 0, 1),
        actionOverride: p < 0.96 ? 'walk' : null,
        active: true,
      };
    }
    if (m === 'peek-in') {
      const k = 1 - outCubic(p);
      return {
        mode: m,
        progress: p,
        dx: 0,
        dy: 140 * k,
        scale: 1,
        alpha: clamp(p * 3.5, 0, 1),
        actionOverride: 'peek',
        active: true,
      };
    }
    return {mode: m, progress: p, dx: 0, dy: 0, scale: 1, alpha: 1, actionOverride: null, active: false};
  }

  /**
   * 评估确定性退场偏移、缩放、透明度与动作建议。
   */
  function evalExit(mode = 'cut', progress = 0) {
    const m = String(mode || 'cut').trim().toLowerCase();
    const p = clamp(Number(progress ?? 0), 0, 1);
    if (p <= 0) {
      return {mode: m, progress: 0, dx: 0, dy: 0, scale: 1, alpha: 1, actionOverride: null, active: false};
    }
    if (m === 'cut') {
      return {mode: m, progress: p, dx: 0, dy: 0, scale: 1, alpha: p >= 1 ? 0 : 1, actionOverride: null, active: p > 0};
    }
    if (m === 'fade') {
      return {mode: m, progress: p, dx: 0, dy: 0, scale: 1, alpha: 1 - inCubic(p), actionOverride: null, active: true};
    }
    if (m === 'pop-out') {
      const k = inCubic(p);
      return {mode: m, progress: p, dx: 0, dy: 24 * k, scale: Math.max(0.05, 1 - 0.85 * k), alpha: 1 - k, actionOverride: null, active: true};
    }
    if (m === 'slide-left') {
      const k = inCubic(p);
      return {mode: m, progress: p, dx: -260 * k, dy: 0, scale: 1, alpha: 1 - k, actionOverride: null, active: true};
    }
    if (m === 'slide-right') {
      const k = inCubic(p);
      return {mode: m, progress: p, dx: 260 * k, dy: 0, scale: 1, alpha: 1 - k, actionOverride: null, active: true};
    }
    if (m === 'walk-out') {
      const k = inCubic(p);
      return {
        mode: m,
        progress: p,
        dx: 320 * k,
        dy: 0,
        scale: 1,
        alpha: 1 - clamp((p - 0.65) / 0.35, 0, 1),
        actionOverride: 'walk',
        active: true,
      };
    }
    return {mode: m, progress: p, dx: 0, dy: 0, scale: 1, alpha: 1 - p, actionOverride: null, active: true};
  }

  /**
   * 能力驱动的确定性优雅降级：
   *   - 不支持时绝不抛错、绝不硬滑静态纸片，而是明确返回降级动作与切镜提示（cutHint）。
   */
  function degradeAction(requestedAction, caps) {
    const raw = String(requestedAction || 'idle').trim().toLowerCase();
    if (!caps || !caps.hasActor) {
      return {
        action: 'none',
        requestedAction: raw,
        degraded: true,
        fallback: 'none',
        cutHint: 'pure-graphic',
      };
    }

    const supportedActions = new Set([...(caps.actions || []), ...(caps.v2Actions || [])]);
    const supportedHeroes = new Set(caps.heroPoses || []);

    if (raw === 'rest' || supportedActions.has(raw) || supportedHeroes.has(raw)) {
      return {
        action: raw,
        requestedAction: raw,
        degraded: false,
        fallback: null,
        cutHint: null,
      };
    }

    // 英雄姿势缺失时的确定性降级表
    const heroFallbacks = {
      sit: {fallback: 'idle', cutHint: 'cut-to-seated-card'},
      hold: {fallback: 'approve', cutHint: 'attach-prop-beside-actor'},
      shock: {fallback: 'surprise', cutHint: 'impact-flash-cut'},
      facepalm: {fallback: 'surprise', cutHint: 'impact-flash-cut'},
      ecu: {fallback: 'talk', cutHint: 'camera-push-head'},
    };
    if (heroFallbacks[raw]) {
      const f = heroFallbacks[raw];
      const chosen = supportedActions.has(f.fallback) ? f.fallback : (caps.actions[0] || 'idle');
      return {
        action: chosen,
        requestedAction: raw,
        degraded: true,
        fallback: chosen,
        cutHint: f.cutHint,
      };
    }

    // 静态贴图 custom-sprite 模式缺失关节动作时的确定性降级（严禁僵硬平移纸片模拟走路）
    const actionFallbacks = {
      walk: {fallback: 'hop', cutHint: 'cut-to-mark'},
      point: {fallback: 'idle', cutHint: 'stage-pointer-arrow'},
      think: {fallback: 'idle', cutHint: 'thought-bubble-overlay'},
      idea: {fallback: 'approve', cutHint: 'spark-burst-cut'},
      talk: {fallback: 'idle', cutHint: 'speech-bubble-beat'},
      peek: {fallback: 'idle', cutHint: 'frame-mask-crop'},
    };
    const fb = actionFallbacks[raw] || {fallback: 'idle', cutHint: 'hold-frame-cut'};
    const chosen = supportedActions.has(fb.fallback) ? fb.fallback : (caps.actions[0] || 'idle');
    return {
      action: chosen,
      requestedAction: raw,
      degraded: true,
      fallback: chosen,
      cutHint: fb.cutHint,
    };
  }

  /**
   * 渲染静态自定义单图/多姿势贴图（用于 custom-sprite 后端，严格刚体等比缩放与 ±6° 微倾）。
   */
  function renderCustomSprite(ctx, poseImages, styleIp, state, t, transform, puppet) {
    const action = state.action || 'idle';
    const poseMap = {
      idle: 'stand',
      talk: 'stand',
      point: 'point',
      think: 'think',
      idea: 'idea',
      approve: 'approve',
      surprise: 'shock',
      hop: 'stand',
      peek: 'peek',
      sit: 'sit',
      hold: 'hold',
      ecu: 'ecu',
    };
    const key = poseMap[action] || 'stand';
    const img = poseImages[key] || poseImages[action] || poseImages.stand || Object.values(poseImages)[0];
    if (!img) return {drawn: false, reason: 'no-custom-image'};

    const poseCfg = (styleIp && styleIp.poses && (styleIp.poses[key] || styleIp.poses.stand)) || null;
    const refH = Number(poseCfg && poseCfg.refH) || Number(img.naturalHeight || img.height) || 561;
    const imgW = Number(poseCfg && poseCfg.width) || Number(img.naturalWidth || img.width) || 410;
    const imgH = Number(poseCfg && poseCfg.height) || Number(img.naturalHeight || img.height) || 577;
    const x = Number(transform.x) || 0;
    const y = Number(transform.y) || 0;
    const targetH = Math.max(40, Number(transform.height) || 340);
    const scale = Number.isFinite(Number(transform.scale)) ? Number(transform.scale) : (targetH / refH);
    const flip = Boolean(transform.flip);
    const alpha = clamp(Number(transform.alpha ?? 1), 0, 1);
    if (alpha <= 0.001) return {drawn: false};

    const st = puppet ? puppet.quantizeTime(t, 12) : Math.floor((Number(t) || 0) * 12) / 12;
    const hopDy = action === 'hop' ? -Math.abs(Math.sin(st * Math.PI * 2.2)) * 34 : Math.sin(st * 2.5) * 2.5;
    const tiltDeg = clamp(action === 'surprise' ? Math.sin(st * 16) * 4.5 : Math.sin(st * 1.8) * 1.8, -6, 6);

    if (puppet && transform.shadow !== false) {
      puppet.drawContactShadow(ctx, x, y, imgW * scale * 0.65, {
        airborneRatio: clamp(-hopDy / 60, 0, 1.2),
        lightDir: transform.lightDir,
      });
    }

    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.translate(x, y + hopDy);
    ctx.rotate((tiltDeg * Math.PI) / 180);
    ctx.scale(flip ? -scale : scale, scale);
    const foot = (poseCfg && poseCfg.anchors && poseCfg.anchors.foot) || {x: 0.5, y: 0.9472};
    ctx.drawImage(img, -imgW * foot.x, -imgH * foot.y, imgW, imgH);
    ctx.restore();
    return {drawn: true, mode: 'custom-sprite', key};
  }

  /**
   * 统一工厂：createActor({ style, ip, kit, assets })
   */
  function createActor(config = {}) {
    const puppetMod = getPuppetRuntime();
    const clipMod = getClipActorRuntime();
    const style = String(config.style || (config.kit && config.kit.style) || 'manga-halftone');
    const kit = config.kit || {};
    const assets = config.assets || {};
    const requestedIpMode = resolveIpMode(config.ip ?? kit.ip ?? 'neutral');
    const customDir = (config.ip && typeof config.ip === 'object' && (config.ip.dir || config.ip.customDir))
      || config.customDir
      || kit.customDir
      || null;

    const rig = assets.rig || kit.rig || null;
    const partImages = assets.partImages || assets.parts || {};
    const heroImages = assets.heroImages || assets.poses || {};
    const styleIp = assets.styleIp || kit.styleIp || null;
    const clipBundle = assets.clips || kit.clips || null;
    const clipManifest = (clipBundle && clipBundle.manifest) || assets.clipsManifest || kit.clipsManifest || null;
    const clipFrames = (clipBundle && (clipBundle.frames || (!clipBundle.manifest ? clipBundle : null)))
      || assets.clipFrames
      || kit.clipFrames
      || null;
    const hasClips = Boolean(
      clipMod
      && clipFrames
      && typeof clipFrames === 'object'
      && Object.values(clipFrames).some((arr) => Array.isArray(arr) && arr.length > 0),
    );
    const hasRigParts = Boolean(
      rig && rig.parts && Object.keys(rig.parts).length > 0 && Object.keys(partImages).length > 0,
    );
    const hasCustomPoses = Boolean(Object.keys(heroImages).length > 0 || assets.stand);

    // 解析最终生效后端与版权合规降级
    let effectiveIpMode = requestedIpMode;
    let backend = 'neutral-puppet';
    let degradedFrom = null;

    if (requestedIpMode === 'none') {
      backend = 'none';
    } else if (requestedIpMode === 'neutral') {
      backend = 'neutral-puppet';
    } else if (requestedIpMode === 'yazai') {
      if (hasClips) {
        backend = 'clip-sequence';
      } else if (hasRigParts) {
        backend = 'puppet-2d';
      } else if (hasCustomPoses) {
        backend = 'custom-sprite';
      } else if (kit.strictNoFallback) {
        effectiveIpMode = 'none';
        backend = 'none';
        degradedFrom = 'yazai';
      } else {
        effectiveIpMode = 'neutral';
        backend = 'neutral-puppet';
        degradedFrom = 'yazai';
      }
    } else if (requestedIpMode === 'custom') {
      if (hasClips) {
        backend = 'clip-sequence';
      } else if (hasRigParts) {
        backend = 'puppet-2d';
      } else if (hasCustomPoses) {
        backend = 'custom-sprite';
      } else if (kit.strictNoFallback) {
        effectiveIpMode = 'none';
        backend = 'none';
        degradedFrom = 'custom';
      } else {
        effectiveIpMode = 'neutral';
        backend = 'neutral-puppet';
        degradedFrom = 'custom';
      }
    }

    const clipActor = backend === 'clip-sequence' && clipMod
      ? clipMod.createClipActor({
        manifest: clipManifest || {},
        frames: clipFrames || {},
        style,
        crossfadeDuration: kit.crossfadeDuration,
      })
      : null;
    const clipCaps = clipActor ? clipActor.capabilities() : null;

    const coreActions = puppetMod ? [...puppetMod.CORE_ACTIONS] : [
      'idle', 'talk', 'point', 'think', 'idea', 'approve', 'surprise', 'hop', 'peek', 'walk',
    ];
    const v2ExtraActions = puppetMod && Array.isArray(puppetMod.V2_EXTRA_ACTIONS)
      ? [...puppetMod.V2_EXTRA_ACTIONS]
      : [];
    const expressions = puppetMod ? [...puppetMod.EXPRESSIONS] : [
      'happy', 'blink', 'star', 'shock', 'talk', 'determined', 'sleepy',
    ];

    const availableHeroPoses = [];
    if (backend === 'puppet-2d' && puppetMod) {
      for (const [alias, key] of Object.entries(puppetMod.HERO_POSES)) {
        if (heroImages[key]) availableHeroPoses.push(alias);
      }
    } else if (backend === 'neutral-puppet') {
      availableHeroPoses.push('sit', 'hold', 'shock', 'facepalm', 'ecu');
    } else if (backend === 'custom-sprite') {
      for (const alias of ['sit', 'hold', 'shock', 'ecu']) {
        if (heroImages[alias] || (puppetMod && heroImages[puppetMod.HERO_POSES[alias]])) {
          availableHeroPoses.push(alias);
        }
      }
    } else if (backend === 'clip-sequence' && clipCaps) {
      if (clipCaps.clipActions.includes('shock_lean')) availableHeroPoses.push('shock');
      if (clipCaps.clipActions.includes('hold_think')) availableHeroPoses.push('hold');
    }

    const supportedActions = backend === 'none'
      ? []
      : (backend === 'clip-sequence' && clipCaps
        ? [...clipCaps.actions]
        : (backend === 'custom-sprite'
          ? ['idle', 'hop', 'approve', 'surprise', ...(heroImages.point ? ['point'] : []), ...(heroImages.think ? ['think'] : []), ...(heroImages.idea ? ['idea'] : []), ...(heroImages.peek ? ['peek'] : [])]
          : coreActions));

    const caps = Object.freeze({
      style,
      ipMode: effectiveIpMode,
      requestedIpMode,
      degradedFrom,
      customDir,
      backend,
      hasActor: backend !== 'none',
      hasPuppetRig: backend === 'puppet-2d',
      hasClipSequence: backend === 'clip-sequence',
      hasHeroPoses: availableHeroPoses.length > 0,
      hasEcu: availableHeroPoses.includes('ecu'),
      hasVisorFace: backend === 'puppet-2d' || backend === 'neutral-puppet',
      actions: Object.freeze([...supportedActions]),
      v2Actions: Object.freeze(backend === 'puppet-2d' || backend === 'neutral-puppet' ? v2ExtraActions : []),
      clipActions: Object.freeze(clipCaps ? [...clipCaps.clipActions] : []),
      heroPoses: Object.freeze([...availableHeroPoses]),
      expressions: Object.freeze(backend === 'none' ? [] : [...expressions]),
      fps: Number((clipCaps && clipCaps.fps) ?? kit.stepFps ?? 12),
      deterministic: true,
      rigidScaleOnly: true,
    });

    const puppet = puppetMod && backend !== 'none' && backend !== 'clip-sequence'
      ? puppetMod.createPuppet2D({
        mode: backend === 'puppet-2d' ? 'rig' : 'neutral',
        style,
        rig: backend === 'puppet-2d' ? rig : null,
        partImages,
        heroImages,
        styleIp,
        stepFps: caps.fps,
      })
      : null;

    // 确定性演艺状态（每次 seek(t) 前可由导演脚本设置，也可直接经 render transform 覆盖）
    const state = {
      action: 'idle',
      actionOpts: {},
      expr: null,
      target: null,
      lookTarget: null,
      enterState: null,
      exitState: null,
      lastDegradation: null,
    };

    function capabilities() {
      return caps;
    }

    function normalizeRequestedAction(action) {
      const raw = String(action || 'idle').trim().toLowerCase();
      if (raw === 'rest') return 'rest';
      if (backend === 'clip-sequence' && (caps.clipActions.includes(raw) || caps.actions.includes(raw))) {
        return raw;
      }
      return puppetMod ? puppetMod.normalizeAction(raw) : raw;
    }

    function play(action, opts = {}) {
      const norm = normalizeRequestedAction(action);
      const res = degradeAction(norm, caps);
      state.action = res.action;
      state.actionOpts = {...opts};
      state.lastDegradation = res.degraded ? res : null;
      if (opts && opts.expr) {
        state.expr = puppetMod ? puppetMod.normalizeExpression(opts.expr) : String(opts.expr).toLowerCase();
      }
      if (opts && opts.target) {
        state.target = {x: Number(opts.target.x) || 0, y: Number(opts.target.y) || 0};
      }
      return {...res, opts: state.actionOpts};
    }

    function pointAt(targetX, targetY, opts = {}) {
      state.target = {x: Number(targetX) || 0, y: Number(targetY) || 0};
      state.lookTarget = {x: Number(targetX) || 0, y: Number(targetY) || 0};
      if (opts.keepAction) {
        return {
          action: state.action,
          requestedAction: 'point',
          degraded: !caps.actions.includes('point'),
          fallback: caps.actions.includes('point') ? null : state.action,
          cutHint: caps.actions.includes('point') ? null : 'stage-pointer-arrow',
          target: state.target,
        };
      }
      const res = play('point', {...opts, target: state.target});
      return {...res, target: state.target};
    }

    function reachTo(targetX, targetY, opts = {}) {
      state.target = {x: Number(targetX) || 0, y: Number(targetY) || 0};
      state.lookTarget = {x: Number(targetX) || 0, y: Number(targetY) || 0};
      const res = play('reach', {...opts, target: state.target});
      return {...res, target: state.target};
    }

    function lookAt(targetX, targetY) {
      state.lookTarget = {x: Number(targetX) || 0, y: Number(targetY) || 0};
      return {lookTarget: state.lookTarget, hasActor: caps.hasActor};
    }

    function emote(expr) {
      const norm = puppetMod ? puppetMod.normalizeExpression(expr) : String(expr || 'happy').toLowerCase();
      state.expr = norm;
      return {expr: norm, supported: caps.expressions.includes(norm)};
    }

    function enter(mode, p) {
      const ev = evalEntrance(mode, p);
      state.enterState = ev;
      return ev;
    }

    function exit(mode, p) {
      const ev = evalExit(mode, p);
      state.exitState = ev;
      return ev;
    }

    function reset() {
      state.action = 'idle';
      state.actionOpts = {};
      state.expr = null;
      state.target = null;
      state.lookTarget = null;
      state.enterState = null;
      state.exitState = null;
      state.lastDegradation = null;
      return true;
    }

    function getState() {
      return {
        action: state.action,
        actionOpts: {...state.actionOpts},
        expr: state.expr,
        target: state.target ? {...state.target} : null,
        lookTarget: state.lookTarget ? {...state.lookTarget} : null,
        enterState: state.enterState ? {...state.enterState} : null,
        exitState: state.exitState ? {...state.exitState} : null,
        lastDegradation: state.lastDegradation ? {...state.lastDegradation} : null,
      };
    }

    function render(ctx, t = 0, transform = {}) {
      if (backend === 'none' || !ctx) {
        return {drawn: false, backend, ipMode: effectiveIpMode, reason: backend === 'none' ? 'ip-none' : 'no-ctx'};
      }

      const ent = transform.enter ? evalEntrance(transform.enter.mode, transform.enter.p) : state.enterState;
      const ext = transform.exit ? evalExit(transform.exit.mode, transform.exit.p) : state.exitState;

      let dx = 0;
      let dy = 0;
      let mulScale = 1;
      let mulAlpha = 1;
      let actionOverride = null;

      if (ent && ent.active) {
        dx += ent.dx;
        dy += ent.dy;
        mulScale *= ent.scale;
        mulAlpha *= ent.alpha;
        if (ent.actionOverride) actionOverride = ent.actionOverride;
      }
      if (ext && ext.active) {
        dx += ext.dx;
        dy += ext.dy;
        mulScale *= ext.scale;
        mulAlpha *= ext.alpha;
        if (ext.actionOverride) actionOverride = ext.actionOverride;
      }

      const alpha = clamp(Number(transform.alpha ?? 1) * mulAlpha, 0, 1);
      if (alpha <= 0.001) {
        return {drawn: false, backend, ipMode: effectiveIpMode, alpha: 0};
      }

      const rawAction = transform.action || actionOverride || state.action || 'idle';
      const resolved = degradeAction(
        normalizeRequestedAction(rawAction),
        caps,
      );

      const mergedTransform = {
        ...state.actionOpts,
        ...transform,
        x: (Number(transform.x) || 0) + dx,
        y: (Number(transform.y) || 0) + dy,
        alpha,
        action: resolved.action,
        expr: transform.expr ?? state.expr ?? state.actionOpts.expr,
        target: transform.target ?? state.target,
        lookTarget: transform.lookTarget ?? state.lookTarget,
      };
      if (Number.isFinite(Number(transform.scale))) {
        mergedTransform.scale = Number(transform.scale) * mulScale;
      } else if (Number.isFinite(Number(transform.height))) {
        mergedTransform.height = Number(transform.height) * mulScale;
      }

      if (backend === 'clip-sequence' && clipActor) {
        const out = clipActor.render(ctx, t, mergedTransform);
        return {...out, backend, ipMode: effectiveIpMode, degradation: resolved.degraded ? resolved : null};
      }

      if (backend === 'custom-sprite') {
        const poseBag = assets.stand ? {stand: assets.stand, ...heroImages} : heroImages;
        const out = renderCustomSprite(ctx, poseBag, styleIp, {...state, action: resolved.action}, t, mergedTransform, puppetMod);
        return {...out, backend, ipMode: effectiveIpMode, degradation: resolved.degraded ? resolved : null};
      }

      const out = puppet.render(ctx, t, mergedTransform);
      return {
        ...out,
        backend,
        ipMode: effectiveIpMode,
        degradation: resolved.degraded ? resolved : null,
      };
    }

    return {
      play,
      pointAt,
      reachTo,
      lookAt,
      emote,
      enter,
      exit,
      capabilities,
      render,
      reset,
      getState,
    };
  }

  const api = {
    IP_MODES,
    PUBLIC_IP_MODES,
    ENTER_MODES,
    EXIT_MODES,
    resolveIpMode,
    evalEntrance,
    evalExit,
    degradeAction,
    createActor,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.JACKY_ACTOR_V2 = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
