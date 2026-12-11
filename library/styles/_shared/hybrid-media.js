/* 跨 3 风格 × 3 画幅混合实拍融合层（library/styles/_shared/hybrid-media.js）
 * 核心能力：
 *  1) MediaStore：对接 media-prep.mjs 抽帧清单（window.__MEDIA_MANIFEST__），内置 LRU 图像缓存，
 *     按精确帧号 await img.decode() 后返回，确保 --check-determinism 3/3 逐像素一致。
 *  2) PresenterCamera（evalPresenterState / getContentStageRect / drawPresenterWindow）：
 *     针对 h (16:9) / h43 (4:3) / v34 (3:4) 三画幅提供 hero / side / pip / hidden 四态平滑运镜与主舞台避让，
 *     并按 paper-blue-sketch / retro-papercut / surreal-collage 自动渲染契合画风的人物边框与标签。
 *  3) MediaFrame（computeMediaTransform / drawMediaFrame）：
 *     在全画布内以对应风格画框展示真实产品截图/录屏，支持 contain/cover、局部平滑放大推镜（zoom）
 *     以及 spotlight / box / circle / arrow 手绘标注与短标签叠加。
 *
 * 确定性约束：零 Math.random()，所有手绘抖动与排线均使用固定种子伪随机。
 * 兼容：浏览器 <script src="...">（挂载 window.JACKY_HYBRID_MEDIA）与 Node ESM/CJS import/require 单测。
 */
(function (root) {
  'use strict';

  const DEFAULT_FPS = 30;
  const DEFAULT_TRANS_DUR = 0.55;
  const DEFAULT_MAX_CACHE = 90;

  /* ---------------- 1. 共享画幅预设（与 format.js / format-presets.mjs 同步） ---------------- */
  const BUILTIN_RATIO_ALIASES = Object.freeze({
    h: 'h', '16:9': 'h', '16x9': 'h', '16_9': 'h',
    h43: 'h43', '4:3': 'h43', '4x3': 'h43', '4_3': 'h43',
    v34: 'v34', '3:4': 'v34', '3x4': 'v34', '3_4': 'v34',
  });

  const BUILTIN_FORMATS = Object.freeze({
    h: Object.freeze({
      id: 'h', alias: '16:9', orientation: 'landscape',
      w: 1920, h: 1080, subTop: 908, subH: 172,
      safe: Object.freeze({x: 80, y: 56, w: 1760, h: 832}),
      focal: Object.freeze({x: 960, y: 455}),
      maxSubChars: 18,
    }),
    h43: Object.freeze({
      id: 'h43', alias: '4:3', orientation: 'landscape',
      w: 1440, h: 1080, subTop: 908, subH: 172,
      safe: Object.freeze({x: 64, y: 56, w: 1312, h: 832}),
      focal: Object.freeze({x: 720, y: 455}),
      maxSubChars: 14,
    }),
    v34: Object.freeze({
      id: 'v34', alias: '3:4', orientation: 'portrait',
      w: 1080, h: 1440, subTop: 1236, subH: 204,
      safe: Object.freeze({x: 56, y: 76, w: 968, h: 1132}),
      focal: Object.freeze({x: 540, y: 620}),
      maxSubChars: 12,
    }),
  });

  function resolveFormat(fmt) {
    if (fmt && typeof fmt === 'object' && fmt.w > 0 && fmt.h > 0 && fmt.safe) {
      return fmt;
    }
    const shared = root && root.JACKY_FORMAT;
    if (shared && typeof shared.getFormatPreset === 'function') {
      return shared.getFormatPreset(fmt || 'h');
    }
    const key = fmt === undefined || fmt === null || fmt === ''
      ? 'h'
      : BUILTIN_RATIO_ALIASES[String(fmt).trim().toLowerCase()];
    if (!key) {
      throw new Error(`不支持的画幅 "${fmt}"，可选：h (16:9)、h43 (4:3)、v34 (3:4)`);
    }
    return BUILTIN_FORMATS[key];
  }

  /* ---------------- 2. 数学与确定性伪随机工具 ---------------- */
  const clamp = (v, lo, hi) => (v < lo ? lo : (v > hi ? hi : v));
  const lerp = (a, b, p) => a + (b - a) * p;

  function easeInOutCubic(t) {
    const x = clamp(Number(t) || 0, 0, 1);
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  }

  function hashSeed(n) {
    let x = Math.imul(Math.floor(n) ^ 0x9e3779b9, 0x85ebca6b);
    x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
    return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
  }

  function makeRng(seed) {
    let a = (Math.floor(seed) >>> 0) || 1;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ---------------- 3. 三风格主题配置 ---------------- */
  const STYLE_THEMES = Object.freeze({
    'paper-blue-sketch': Object.freeze({
      id: 'paper-blue-sketch',
      paper: '#F8F7F2',
      frameFill: '#FFFFFF',
      chromeBg: '#DCE6FF',
      ink: '#111B33',
      accentA: '#0138C4',
      accentB: '#F26419',
      accentC: '#7AB826',
      muted: '#7B8499',
      shadow: 'rgba(1, 56, 196, 0.20)',
      badgeBg: '#0138C4',
      badgeFg: '#FFFFFF',
      calloutColor: '#F26419',
      dots: ['#0138C4', '#F26419', '#7AB826'],
      fontHand: '"Hannotate SC", "HanziPen SC", "Xiaolai", "PingFang SC", sans-serif',
      fontUi: '"PingFang SC", "Hiragino Sans GB", sans-serif',
    }),
    'retro-papercut': Object.freeze({
      id: 'retro-papercut',
      paper: '#F5EFE4',
      frameFill: '#FBF7F0',
      chromeBg: '#E7DCCB',
      ink: '#1C1917',
      accentA: '#C84B31',
      accentB: '#1F6F78',
      accentC: '#E2A03F',
      muted: '#665B50',
      shadow: 'rgba(42, 33, 24, 0.28)',
      dashColor: '#1B4332',
      badgeBg: '#C84B31',
      badgeFg: '#FBF7F0',
      calloutColor: '#C84B31',
      dots: ['#C84B31', '#E2A03F', '#1F6F78'],
      fontHand: '"PingFang SC", "Hiragino Sans GB", "Xiaolai", sans-serif',
      fontUi: '"PingFang SC", "Hiragino Sans GB", sans-serif',
    }),
    'surreal-collage': Object.freeze({
      id: 'surreal-collage',
      paper: '#EFECE6',
      frameFill: '#FAF8F3',
      chromeBg: '#E4DFD4',
      ink: '#161925',
      accentA: '#2940D3',
      accentB: '#D93860',
      accentC: '#E6C229',
      muted: '#53586B',
      shadow: 'rgba(22, 25, 37, 0.22)',
      tape: 'rgba(230, 194, 41, 0.82)',
      tapeEdge: 'rgba(107, 143, 113, 0.42)',
      badgeBg: '#2940D3',
      badgeFg: '#FAF8F3',
      calloutColor: '#D93860',
      dots: ['#2940D3', '#E6C229', '#D93860'],
      fontHand: '"Xiaolai", "Songti SC", "PingFang SC", serif',
      fontUi: '"Helvetica Neue", "PingFang SC", "Hiragino Sans GB", sans-serif',
    }),
    'os-pop-collage': Object.freeze({
      id: 'os-pop-collage',
      paper: '#F6F7FB',
      frameFill: '#FFFFFF',
      chromeBg: '#F4F6FA',
      ink: '#11141C',
      accentA: '#007AFF',
      accentB: '#FF6B2B',
      accentC: '#34C759',
      muted: '#6E7687',
      shadow: 'rgba(15, 23, 42, 0.14)',
      badgeBg: '#007AFF',
      badgeFg: '#FFFFFF',
      calloutColor: '#007AFF',
      dots: ['#FF5F56', '#FFBD2E', '#27C93F'],
      fontHand: '-apple-system, "SF Pro Display", "PingFang SC", "Hiragino Sans GB", sans-serif',
      fontUi: '-apple-system, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", sans-serif',
      fontMono: '"SF Mono", "Menlo", "Monaco", monospace',
    }),
    'pixel-rpg-quest': Object.freeze({
      id: 'pixel-rpg-quest',
      paper: '#0E1A3D',
      frameFill: '#112456',
      chromeBg: '#0B1738',
      ink: '#F6F2E4',
      outline: '#141B30',
      accentA: '#FFD15C',
      accentB: '#5CE6FF',
      accentC: '#44D67B',
      goldDark: '#C48A18',
      alertRed: '#FF5964',
      muted: '#8FA7D8',
      shadow: 'rgba(7, 12, 30, 0.65)',
      badgeBg: '#FFD15C',
      badgeFg: '#141B30',
      calloutColor: '#FFD15C',
      dots: ['#FFD15C', '#44D67B', '#5CE6FF'],
      fontHand: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
      fontUi: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
      fontMono: '"SF Mono", "Menlo", "Monaco", "Courier New", monospace',
    }),
    'little-prince-watercolor': Object.freeze({
      id: 'little-prince-watercolor',
      paper: '#263459',
      frameFill: '#F7EEDB',
      chromeBg: '#EFE2C6',
      ink: '#3B281E',
      outline: '#5A4032',
      accentA: '#E6B555',
      accentB: '#D96B4B',
      accentC: '#A7AE6B',
      muted: '#7A5F4D',
      shadow: 'rgba(38, 24, 17, 0.28)',
      tape: 'rgba(230, 181, 85, 0.56)',
      tapeEdge: 'rgba(90, 64, 50, 0.24)',
      badgeBg: '#5A4032',
      badgeFg: '#FAF2E1',
      calloutColor: '#E6B555',
      dots: ['#E6B555', '#D96B4B', '#A7AE6B'],
      fontHand: '"Xiaolai", "Hannotate SC", "PingFang SC", cursive',
      fontUi: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
    }),
    'manga-halftone': Object.freeze({
      id: 'manga-halftone',
      paper: '#F6F3EB',
      frameFill: '#FFFFFF',
      chromeBg: '#F6F3EB',
      ink: '#111318',
      outline: '#111318',
      charcoal: '#2C303A',
      toneGray: '#D6D2C8',
      accentA: '#E63946',
      accentB: '#FFD166',
      accentC: '#111318',
      muted: '#565B68',
      shadow: 'rgba(17, 19, 24, 0.88)',
      badgeBg: '#111318',
      badgeFg: '#FFFFFF',
      calloutColor: '#E63946',
      dots: ['#E63946', '#FFD166', '#111318'],
      fontHand: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
      fontUi: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
      fontMono: 'Impact, "Arial Black", "SF Mono", monospace',
    }),
    'neo-ink-editorial': Object.freeze({
      id: 'neo-ink-editorial',
      paper: '#F6F2E9',
      frameFill: '#FAF7F0',
      chromeBg: '#F2ECE0',
      ink: '#1F1E1C',
      outline: '#3A3631',
      accentA: '#B83227',
      accentB: '#6B8568',
      accentC: '#B5945B',
      muted: '#5B5750',
      shadow: 'rgba(31, 30, 28, 0.16)',
      badgeBg: '#B83227',
      badgeFg: '#FAF7F0',
      calloutColor: '#B83227',
      dots: ['#B83227', '#6B8568', '#5B5750'],
      fontHand: '"Songti SC", "STSong", "Noto Serif SC", "PingFang SC", serif',
      fontUi: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
      fontSerif: '"Songti SC", "STSong", "Noto Serif SC", "PingFang SC", serif',
    }),
    'clay-miniature': Object.freeze({
      id: 'clay-miniature',
      paper: '#F6EFE4',
      frameFill: '#FBF7F0',
      frameLip: '#DDD0BC',
      chromeBg: '#EFE5D5',
      ink: '#3A3028',
      outline: '#DFD2BE',
      accentA: '#E16A4C',
      accentB: '#9BB08B',
      accentC: '#F2C258',
      caramel: '#AD977B',
      muted: '#7B6B5C',
      shadow: 'rgba(74, 58, 43, 0.19)',
      badgeBg: '#AD977B',
      badgeFg: '#FFFDF8',
      calloutColor: '#E16A4C',
      dots: ['#E16A4C', '#F2C258', '#9BB08B'],
      fontHand: '"PingFang SC", "Hiragino Sans GB", "Noto Sans SC", sans-serif',
      fontUi: '"PingFang SC", "Hiragino Sans GB", "Noto Sans SC", sans-serif',
    }),
    'plush-wool-felt': Object.freeze({
      id: 'plush-wool-felt',
      paper: '#F2E8D8',
      frameFill: '#F7F1E5',
      frameMat: '#EFE5D4',
      frameLip: '#D8C9B2',
      knitOuter: '#3D2B22',
      knitLight: '#614839',
      knitDark: '#231712',
      stitchColor: '#C5B398',
      chromeBg: '#EDE2CF',
      ink: '#2B1F19',
      outline: '#DFD2BE',
      accentA: '#1D4ED8',
      accentB: '#C4925E',
      accentC: '#5A5754',
      muted: '#4A372B',
      shadow: 'rgba(37, 24, 18, 0.28)',
      badgeBg: '#2349A8',
      badgeFg: '#FFFDF8',
      calloutColor: '#1D4ED8',
      dots: ['#1D4ED8', '#C4925E', '#5A5754'],
      fontHand: '"PingFang SC", "Hiragino Sans GB", "Noto Sans SC", sans-serif',
      fontUi: '"PingFang SC", "Hiragino Sans GB", "Noto Sans SC", sans-serif',
    }),
  });

  function resolveTheme(style) {
    const key = String(style || 'paper-blue-sketch').trim().toLowerCase();
    return STYLE_THEMES[key] || STYLE_THEMES['paper-blue-sketch'];
  }

  /* ---------------- 4. 确定性帧索引与 MediaStore ---------------- */
  function formatFrameFilename(index) {
    const n = Math.max(1, Math.floor(Number(index) || 1));
    return `f_${String(n).padStart(6, '0')}.jpg`;
  }

  /** 与 library/tools/media-prep.mjs 保持逐项一致的纯函数。 */
  function frameIndexForTime(manifest, localSec) {
    const count = Math.floor(Number(manifest && manifest.count) || 0);
    if (count <= 0) return 0;
    const fps = Number(manifest && manifest.fps) > 0 ? Number(manifest.fps) : DEFAULT_FPS;
    const t = Number(localSec);
    if (!Number.isFinite(t) || t <= 0) return 1;
    const raw = Math.floor(t * fps + 1e-6);
    if (manifest && manifest.loop) {
      return (raw % count) + 1;
    }
    return Math.min(count, Math.max(1, raw + 1));
  }

  function defaultImageLoader(url) {
    if (typeof Image === 'undefined') {
      return Promise.reject(new Error(`当前环境无 Image 构造器，无法加载：${url}`));
    }
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      let settled = false;
      const done = (ok, err) => {
        if (settled) return;
        settled = true;
        if (!ok) return reject(err || new Error(`加载媒体帧失败：${url}`));
        if (typeof img.decode === 'function') {
          img.decode().then(() => resolve(img), () => {
            if (img.complete && img.naturalWidth > 0) resolve(img);
            else reject(new Error(`解码媒体帧失败：${url}`));
          });
        } else {
          resolve(img);
        }
      };
      img.onload = () => done(true);
      img.onerror = () => done(false, new Error(`加载媒体帧失败：${url}`));
      img.src = url;
      if (img.complete && img.naturalWidth > 0) {
        done(true);
      }
    });
  }

  class MediaStore {
    constructor(opts = {}) {
      const isManifestLike = opts && (opts.items || opts.entries) && !opts.manifest && !opts.maxCache && !opts.imageLoader;
      const cfg = isManifestLike ? {manifest: opts} : (opts || {});
      this.maxCache = Math.max(4, Math.floor(cfg.maxCache || DEFAULT_MAX_CACHE));
      this.imageLoader = typeof cfg.imageLoader === 'function' ? cfg.imageLoader : defaultImageLoader;
      this.cache = new Map();
      this.inflight = new Map();
      this._manifest = null;
      this._fallbackEntries = Array.isArray(cfg.fallbackEntries) ? cfg.fallbackEntries : null;
      if (cfg.manifest) this.setManifest(cfg.manifest);
    }

    setManifest(manifest) {
      this._manifest = manifest || null;
      this.clearCache();
      return this;
    }

    getManifest() {
      if (this._manifest) return this._manifest;
      if (root && root.__MEDIA_MANIFEST__) return root.__MEDIA_MANIFEST__;
      return null;
    }

    clearCache() {
      for (const item of this.cache.values()) {
        if (item && item.img && typeof item.img === 'object' && 'src' in item.img) {
          try { item.img.src = ''; } catch { /* ignore */ }
        }
      }
      this.cache.clear();
      this.inflight.clear();
    }

    getEntry(mediaId) {
      if (!mediaId) return null;
      const manifest = this.getManifest();
      if (manifest) {
        if (manifest.items && manifest.items[mediaId]) return manifest.items[mediaId];
        if (manifest[mediaId] && typeof manifest[mediaId] === 'object') return manifest[mediaId];
      }
      const list = this._fallbackEntries || (root && root.TL && Array.isArray(root.TL.media) ? root.TL.media : null);
      if (list) {
        return list.find((e) => e && e.id === mediaId) || null;
      }
      return null;
    }

    resolveFrameTarget(mediaId, localTimeSec = 0) {
      const entry = this.getEntry(mediaId);
      if (!entry) return null;
      if (entry.type === 'image' || (!entry.type && !entry.framesDirUrl && !entry.framesDir && /\.(png|jpe?g|webp|gif|bmp|avif)(\?|$)/i.test(String(entry.url || entry.src || '')))) {
        const url = entry.url || entry.src;
        return {entry, type: 'image', frameIndex: 1, url, cacheKey: `${mediaId}#img#${url}`};
      }
      const frameIndex = entry.count > 0 ? frameIndexForTime(entry, localTimeSec) : 1;
      const base = entry.framesDirUrl || entry.framesDir || null;
      if (base) {
        const sep = base.endsWith('/') ? '' : '/';
        const url = `${base}${sep}${formatFrameFilename(frameIndex)}`;
        return {entry, type: 'video', frameIndex, url, cacheKey: `${mediaId}#f${frameIndex}`};
      }
      // 浏览器直接打开预览且未运行 media-prep 时：若配置了 poster 则用静态图回退
      if (entry.poster) {
        return {entry, type: 'image', frameIndex, url: entry.poster, cacheKey: `${mediaId}#poster`, previewOnly: true};
      }
      return {entry, type: 'video', frameIndex, url: null, cacheKey: null, previewOnly: true};
    }

    _touchCache(key, value) {
      if (this.cache.has(key)) this.cache.delete(key);
      this.cache.set(key, value);
      while (this.cache.size > this.maxCache) {
        const oldestKey = this.cache.keys().next().value;
        const evicted = this.cache.get(oldestKey);
        this.cache.delete(oldestKey);
        if (evicted && evicted.img && typeof evicted.img === 'object' && 'src' in evicted.img) {
          try { evicted.img.src = ''; } catch { /* ignore */ }
        }
      }
    }

    async loadFrame(mediaId, localTimeSec = 0) {
      const target = this.resolveFrameTarget(mediaId, localTimeSec);
      if (!target) {
        throw new Error(`MediaStore 找不到媒体声明：${mediaId}`);
      }
      if (!target.url) {
        return {
          img: null,
          frameIndex: target.frameIndex,
          url: null,
          width: target.entry.width || 0,
          height: target.entry.height || 0,
          entry: target.entry,
          previewOnly: true,
        };
      }

      if (this.cache.has(target.cacheKey)) {
        const hit = this.cache.get(target.cacheKey);
        this._touchCache(target.cacheKey, hit);
        return hit;
      }

      if (this.inflight.has(target.cacheKey)) {
        return this.inflight.get(target.cacheKey);
      }

      const promise = Promise.resolve()
        .then(() => this.imageLoader(target.url))
        .then((img) => {
          const result = {
            img,
            frameIndex: target.frameIndex,
            url: target.url,
            width: (img && (img.naturalWidth || img.width)) || target.entry.width || 0,
            height: (img && (img.naturalHeight || img.height)) || target.entry.height || 0,
            entry: target.entry,
            previewOnly: Boolean(target.previewOnly),
          };
          this._touchCache(target.cacheKey, result);
          return result;
        })
        .finally(() => {
          this.inflight.delete(target.cacheKey);
        });

      this.inflight.set(target.cacheKey, promise);
      return promise;
    }

    async preload(mediaIds, localTimeSec = 0) {
      let ids = mediaIds;
      if (!ids) {
        const m = this.getManifest();
        if (m && m.items) ids = Object.keys(m.items);
        else if (root && root.TL && Array.isArray(root.TL.media)) ids = root.TL.media.map((e) => e.id);
        else ids = [];
      }
      return Promise.all(ids.map((id) => this.loadFrame(id, localTimeSec)));
    }
  }

  let _defaultStore = null;
  function getDefaultStore() {
    if (!_defaultStore) _defaultStore = new MediaStore();
    return _defaultStore;
  }

  function setManifest(manifest) {
    if (root) root.__MEDIA_MANIFEST__ = manifest;
    if (_defaultStore) _defaultStore.setManifest(manifest);
    return manifest;
  }

  function getManifest() {
    return getDefaultStore().getManifest();
  }

  /* ---------------- 5. 动态人物口播运镜窗 PresenterCamera ---------------- */
  const PRESENTER_PRESETS = Object.freeze({
    h: Object.freeze({
      hero: Object.freeze({w: 660, h: 740, radius: 24, defaultAnchor: 'center'}),
      side: Object.freeze({w: 608, h: 748, radius: 22, defaultAnchor: 'right'}),
      pip: Object.freeze({w: 396, h: 336, radius: 18, defaultAnchor: 'br'}),
      gap: 36,
      subMargin: 28,
    }),
    h43: Object.freeze({
      hero: Object.freeze({w: 560, h: 680, radius: 22, defaultAnchor: 'center'}),
      side: Object.freeze({w: 468, h: 688, radius: 20, defaultAnchor: 'right'}),
      pip: Object.freeze({w: 312, h: 272, radius: 16, defaultAnchor: 'br'}),
      gap: 30,
      subMargin: 28,
    }),
    v34: Object.freeze({
      hero: Object.freeze({w: 680, h: 760, radius: 24, defaultAnchor: 'center'}),
      side: Object.freeze({w: 620, h: 432, radius: 20, defaultAnchor: 'top', sideW: 360, sideH: 480}),
      pip: Object.freeze({w: 248, h: 264, radius: 16, defaultAnchor: 'br'}),
      gap: 28,
      subMargin: 32,
    }),
  });

  function resolvePresenterRect(track, fmt) {
    const preset = resolveFormat(fmt);
    const spec = PRESENTER_PRESETS[preset.id] || PRESENTER_PRESETS.h;
    const mode = (track && track.mode) || 'side';
    const safe = preset.safe;
    const safeRight = safe.x + safe.w;
    const safeBottom = Math.min(safe.y + safe.h, preset.subTop - spec.subMargin);
    const scale = Number(track && track.scale) > 0 ? Number(track.scale) : 1;

    if (track && track.rect && typeof track.rect === 'object') {
      const rw = Math.round(Number(track.rect.w) * scale);
      const rh = Math.round(Number(track.rect.h) * scale);
      const rx = clamp(Math.round(Number(track.rect.x)), 0, Math.max(0, preset.w - rw));
      const ry = clamp(Math.round(Number(track.rect.y)), 0, Math.max(0, safeBottom - rh));
      return {
        x: rx,
        y: ry,
        w: rw,
        h: rh,
        radius: Number(track.rect.radius ?? 20),
        anchor: track.anchor || 'custom',
      };
    }

    const modeKey = mode === 'hidden' ? 'pip' : (spec[mode] ? mode : 'side');
    const box = spec[modeKey];
    const anchor = (track && track.anchor) || box.defaultAnchor;

    let w = box.w;
    let h = box.h;
    if (preset.id === 'v34' && modeKey === 'side' && (anchor === 'left' || anchor === 'right')) {
      w = box.sideW || 360;
      h = box.sideH || 480;
    }
    w = Math.round(w * scale);
    h = Math.round(h * scale);

    // 防止放大后超过安全区
    const maxW = safe.w;
    const maxH = safeBottom - safe.y;
    if (w > maxW) {
      const k = maxW / w;
      w = maxW;
      h = Math.round(h * k);
    }
    if (h > maxH) {
      const k = maxH / h;
      h = maxH;
      w = Math.round(w * k);
    }

    let x = Math.round((preset.w - w) / 2);
    let y = Math.round(safe.y + (safeBottom - safe.y - h) / 2);

    if (modeKey === 'hero') {
      if (anchor === 'left') x = safe.x;
      else if (anchor === 'right') x = safeRight - w;
      else x = Math.round((preset.w - w) / 2);
      y = Math.round(safe.y + (safeBottom - safe.y - h) / 2);
    } else if (modeKey === 'side') {
      if (anchor === 'left') {
        x = safe.x;
        y = Math.round(safe.y + (safeBottom - safe.y - h) / 2);
      } else if (anchor === 'right') {
        x = safeRight - w;
        y = Math.round(safe.y + (safeBottom - safe.y - h) / 2);
      } else if (anchor === 'top') {
        x = Math.round((preset.w - w) / 2);
        y = safe.y + 8;
      } else if (anchor === 'bottom') {
        x = Math.round((preset.w - w) / 2);
        y = safeBottom - h;
      } else {
        x = safeRight - w;
        y = Math.round(safe.y + (safeBottom - safe.y - h) / 2);
      }
    } else {
      // pip 四角停靠
      const topY = safe.y + 10;
      if (anchor === 'bl') {
        x = safe.x;
        y = safeBottom - h;
      } else if (anchor === 'tr') {
        x = safeRight - w;
        y = topY;
      } else if (anchor === 'tl') {
        x = safe.x;
        y = topY;
      } else {
        // 默认右下 br
        x = safeRight - w;
        y = safeBottom - h;
      }
    }

    // 最终硬钳制：绝不越界、绝不压字幕带
    x = clamp(Math.round(x), 0, Math.max(0, preset.w - w));
    y = clamp(Math.round(y), safe.y, Math.max(safe.y, safeBottom - h));
    return {x, y, w, h, radius: box.radius, anchor};
  }

  function shrinkRect(rect, factor = 0.84) {
    const nw = rect.w * factor;
    const nh = rect.h * factor;
    return {
      x: rect.x + (rect.w - nw) / 2,
      y: rect.y + (rect.h - nh) / 2,
      w: nw,
      h: nh,
      radius: rect.radius,
      anchor: rect.anchor,
    };
  }

  function computeMediaTime(track, t) {
    if (!track) return Math.max(0, t);
    if (track.mediaStart !== undefined && track.mediaStart !== null && Number.isFinite(Number(track.mediaStart))) {
      return Math.max(0, Number(track.mediaStart) + (t - Number(track.at || 0)));
    }
    return Math.max(0, t);
  }

  /**
   * 纯计算函数：给定关键帧数组 tracks、时刻 t 与画幅 fmt，确定性输出当前人物口播窗几何与状态。
   * tracks: [{ at, transDur?, mode: 'hero'|'side'|'pip'|'hidden', anchor?, mediaId?, mediaStart?, label?, scale?, rect? }]
   */
  function evalPresenterState(tracks, t, fmt = 'h') {
    const preset = resolveFormat(fmt);
    const time = Number.isFinite(Number(t)) ? Number(t) : 0;

    if (!Array.isArray(tracks) || tracks.length === 0) {
      const base = resolvePresenterRect({mode: 'pip'}, preset);
      return {
        t: time,
        ratio: preset.id,
        mode: 'hidden',
        fromMode: 'hidden',
        progress: 1,
        inTransition: false,
        visible: false,
        x: base.x,
        y: base.y,
        w: base.w,
        h: base.h,
        radius: base.radius,
        opacity: 0,
        mediaId: null,
        mediaTime: Math.max(0, time),
        label: null,
        anchor: base.anchor,
      };
    }

    const sorted = tracks
      .filter((tr) => tr && Number.isFinite(Number(tr.at)))
      .slice()
      .sort((a, b) => Number(a.at) - Number(b.at));

    if (!sorted.length) return evalPresenterState([], time, preset);

    // 早于第一条关键帧：默认隐藏（首条 at=0 时不会进入此分支）
    if (time < Number(sorted[0].at)) {
      const firstRect = resolvePresenterRect(sorted[0], preset);
      const shrunk = shrinkRect(firstRect, 0.86);
      return {
        t: time,
        ratio: preset.id,
        mode: 'hidden',
        fromMode: 'hidden',
        progress: 1,
        inTransition: false,
        visible: false,
        x: shrunk.x,
        y: shrunk.y,
        w: shrunk.w,
        h: shrunk.h,
        radius: shrunk.radius,
        opacity: 0,
        mediaId: sorted[0].mediaId || null,
        mediaTime: computeMediaTime(sorted[0], time),
        label: sorted[0].label || null,
        anchor: firstRect.anchor,
      };
    }

    let idx = 0;
    for (let i = 0; i < sorted.length; i++) {
      if (Number(sorted[i].at) <= time) idx = i;
      else break;
    }

    const cur = sorted[idx];
    const prev = idx > 0 ? sorted[idx - 1] : null;
    const curMode = cur.mode || 'side';
    const prevMode = prev ? (prev.mode || 'side') : (Number(cur.at) > 0 ? 'hidden' : curMode);

    const transDur = cur.transDur === undefined || cur.transDur === null
      ? DEFAULT_TRANS_DUR
      : Math.max(0, Number(cur.transDur));

    const hasPrevTransition = idx > 0 || Number(cur.at) > 0;
    const rawP = hasPrevTransition && transDur > 0
      ? clamp((time - Number(cur.at)) / transDur, 0, 1)
      : 1;
    const p = easeInOutCubic(rawP);

    const curVisible = curMode !== 'hidden';
    const prevVisible = prev ? (prevMode !== 'hidden') : false;

    let fromRect;
    let toRect;
    let fromOpacity;
    let toOpacity;
    let activeTrack = cur;

    if (!curVisible && !prevVisible) {
      const base = resolvePresenterRect(cur, preset);
      const shrunk = shrinkRect(base, 0.84);
      return {
        t: time,
        ratio: preset.id,
        mode: 'hidden',
        fromMode: 'hidden',
        progress: 1,
        inTransition: false,
        visible: false,
        x: shrunk.x,
        y: shrunk.y,
        w: shrunk.w,
        h: shrunk.h,
        radius: shrunk.radius,
        opacity: 0,
        mediaId: cur.mediaId || (prev && prev.mediaId) || null,
        mediaTime: computeMediaTime(cur, time),
        label: null,
        anchor: base.anchor,
      };
    } else if (prevVisible && !curVisible) {
      // 可见 → 退场：从上一态原地微缩淡出，期间沿用上一态画面与标签
      fromRect = resolvePresenterRect(prev, preset);
      toRect = shrinkRect(fromRect, 0.84);
      fromOpacity = 1;
      toOpacity = 0;
      activeTrack = prev;
    } else if (!prevVisible && curVisible) {
      // 隐藏 → 进场：从目标态微缩展开淡入
      toRect = resolvePresenterRect(cur, preset);
      fromRect = shrinkRect(toRect, 0.86);
      fromOpacity = hasPrevTransition ? 0 : 1;
      toOpacity = 1;
      activeTrack = cur;
    } else {
      // 可见 → 可见（如 side ↔ pip ↔ hero）
      fromRect = resolvePresenterRect(prev, preset);
      toRect = resolvePresenterRect(cur, preset);
      fromOpacity = 1;
      toOpacity = 1;
      activeTrack = cur;
    }

    const x = lerp(fromRect.x, toRect.x, p);
    const y = lerp(fromRect.y, toRect.y, p);
    const w = lerp(fromRect.w, toRect.w, p);
    const h = lerp(fromRect.h, toRect.h, p);
    const radius = lerp(fromRect.radius, toRect.radius, p);
    const opacity = lerp(fromOpacity, toOpacity, p);

    // 继承最近一条可见轨道的 mediaId / label（如果当前轨道省略了 mediaId）
    let mediaId = activeTrack.mediaId || null;
    if (!mediaId) {
      for (let k = idx; k >= 0; k--) {
        if (sorted[k].mediaId) { mediaId = sorted[k].mediaId; break; }
      }
    }
    const label = activeTrack.label !== undefined ? activeTrack.label : (prev && prev.label !== undefined ? prev.label : null);

    return {
      t: time,
      ratio: preset.id,
      mode: curMode,
      fromMode: prevMode,
      progress: p,
      inTransition: rawP < 1 && prevMode !== curMode,
      visible: opacity > 0.005,
      x,
      y,
      w,
      h,
      radius,
      opacity,
      mediaId,
      mediaTime: computeMediaTime(activeTrack, time),
      label,
      anchor: toRect.anchor,
      _fromRect: fromRect,
      _toRect: toRect,
    };
  }

  function stageRectForSingleMode(preset, mode, rect, gap) {
    const safe = preset.safe;
    const full = {x: safe.x, y: safe.y, w: safe.w, h: safe.h};
    if (!rect || mode === 'hidden' || mode === 'pip') return full;

    const safeRight = safe.x + safe.w;
    const safeBottom = safe.y + safe.h;

    if (mode === 'hero') {
      if (rect.anchor === 'left') {
        const nx = Math.min(safeRight - 320, rect.x + rect.w + gap);
        return {x: nx, y: safe.y, w: Math.max(320, safeRight - nx), h: safe.h};
      }
      if (rect.anchor === 'right') {
        return {x: safe.x, y: safe.y, w: Math.max(320, rect.x - gap - safe.x), h: safe.h};
      }
      return full;
    }

    // mode === 'side'
    if (preset.orientation === 'portrait') {
      if (rect.anchor === 'left') {
        const nx = Math.min(safeRight - 320, rect.x + rect.w + gap);
        return {x: nx, y: safe.y, w: Math.max(320, safeRight - nx), h: safe.h};
      }
      if (rect.anchor === 'right') {
        return {x: safe.x, y: safe.y, w: Math.max(320, rect.x - gap - safe.x), h: safe.h};
      }
      if (rect.anchor === 'bottom') {
        return {x: safe.x, y: safe.y, w: safe.w, h: Math.max(320, rect.y - gap - safe.y)};
      }
      // 竖版默认 top：主内容区位于人物窗下方
      const ny = Math.min(safeBottom - 320, rect.y + rect.h + gap);
      return {x: safe.x, y: ny, w: safe.w, h: Math.max(320, safeBottom - ny)};
    }

    // 横版 h / h43
    const centerX = rect.x + rect.w / 2;
    if (centerX >= preset.w / 2) {
      // 人物窗在右侧 → 主舞台在左侧
      return {x: safe.x, y: safe.y, w: Math.max(360, rect.x - gap - safe.x), h: safe.h};
    }
    // 人物窗在左侧 → 主舞台在右侧
    const nx = Math.min(safeRight - 360, rect.x + rect.w + gap);
    return {x: nx, y: safe.y, w: Math.max(360, safeRight - nx), h: safe.h};
  }

  /**
   * 计算避开当前人物窗后的主内容安全区矩形。
   * - side：自动缩窄/切割主内容区让出通道，防止人物窗压住图文
   * - pip / hidden：恢复完整主舞台（附 pipRect 供需要避让右下角的排版参考）
   * - 过渡期：平滑插值，避免主舞台瞬间跳动
   */
  function getContentStageRect(fmt = 'h', presenterState = null, opts = {}) {
    const preset = resolveFormat(fmt);
    const spec = PRESENTER_PRESETS[preset.id] || PRESENTER_PRESETS.h;
    const gap = opts.gap !== undefined ? Number(opts.gap) : spec.gap;
    const safe = preset.safe;

    if (!presenterState || (!presenterState.visible && !presenterState.inTransition)) {
      return {
        x: safe.x,
        y: safe.y,
        w: safe.w,
        h: safe.h,
        mode: 'full',
        pipRect: null,
      };
    }

    const toStage = stageRectForSingleMode(
      preset,
      presenterState.mode,
      presenterState._toRect || presenterState,
      gap,
    );

    let out = toStage;
    if (presenterState.inTransition && presenterState._fromRect) {
      const fromStage = stageRectForSingleMode(preset, presenterState.fromMode, presenterState._fromRect, gap);
      const p = clamp(presenterState.progress, 0, 1);
      out = {
        x: lerp(fromStage.x, toStage.x, p),
        y: lerp(fromStage.y, toStage.y, p),
        w: lerp(fromStage.w, toStage.w, p),
        h: lerp(fromStage.h, toStage.h, p),
      };
    }

    return {
      x: Math.round(out.x),
      y: Math.round(out.y),
      w: Math.round(out.w),
      h: Math.round(out.h),
      mode: presenterState.mode === 'side' ? 'split' : 'full',
      pipRect: presenterState.mode === 'pip' && presenterState.visible
        ? {x: presenterState.x, y: presenterState.y, w: presenterState.w, h: presenterState.h}
        : null,
    };
  }

  /**
   * 导出无遮挡主内容安全区坐标（告别场景代码硬编码猜坐标）：
   * 根据画幅（h / h43 / v34）、口播窗模式（side / pip / hero / hidden）与锚点
   * （top / bottom / left / right / center / br / bl / tr / tl），
   * 返回 { mainStage, presenterRect, subtitleBand, avoidRects, fullSafe, ratio, mode, anchor }，
   * 确保 mainStage 严格落在画幅 safe 内且与 presenterRect、subtitleBand 零重叠。
   */
  function getPresenterSafeZones(mode = 'side', anchor = undefined, preset = 'h', opts = {}) {
    let resolvedAnchor = anchor;
    let resolvedPreset = preset;
    if (anchor && typeof anchor === 'object' && anchor.w > 0 && anchor.safe) {
      resolvedPreset = anchor;
      resolvedAnchor = undefined;
    }
    const fmt = resolveFormat(resolvedPreset);
    const spec = PRESENTER_PRESETS[fmt.id] || PRESENTER_PRESETS.h;
    const gap = opts.gap !== undefined ? Math.max(0, Number(opts.gap)) : spec.gap;
    const safe = fmt.safe;
    const safeRight = safe.x + safe.w;
    const safeBottom = Math.min(safe.y + safe.h, fmt.subTop);
    const fullSafe = {x: safe.x, y: safe.y, w: safe.w, h: safeBottom - safe.y};
    const subtitleBand = {
      x: 0,
      y: fmt.subTop,
      w: fmt.w,
      h: fmt.subH ?? Math.max(0, fmt.h - fmt.subTop),
    };

    const rawMode = String(mode || 'side').trim().toLowerCase();
    const normMode = ['side', 'pip', 'hero', 'hidden'].includes(rawMode) ? rawMode : 'side';

    if (normMode === 'hidden') {
      return {
        ratio: fmt.id,
        mode: 'hidden',
        anchor: 'hidden',
        mainStage: {...fullSafe},
        presenterRect: {x: 0, y: 0, w: 0, h: 0},
        subtitleBand,
        avoidRects: [{kind: 'subtitle', ...subtitleBand}],
        fullSafe,
      };
    }

    const pRaw = resolvePresenterRect({mode: normMode, anchor: resolvedAnchor}, fmt);
    const presenterRect = {x: pRaw.x, y: pRaw.y, w: pRaw.w, h: pRaw.h};
    const finalAnchor = pRaw.anchor;

    const clampRect = (r) => {
      const rx = clamp(Math.round(r.x), safe.x, safeRight);
      const ry = clamp(Math.round(r.y), safe.y, safeBottom);
      const rx2 = clamp(Math.round(r.x + r.w), rx, safeRight);
      const ry2 = clamp(Math.round(r.y + r.h), ry, safeBottom);
      return {x: rx, y: ry, w: Math.max(0, rx2 - rx), h: Math.max(0, ry2 - ry)};
    };

    let mainStage;
    if (normMode === 'side') {
      if (finalAnchor === 'left') {
        const nx = presenterRect.x + presenterRect.w + gap;
        mainStage = clampRect({x: nx, y: safe.y, w: safeRight - nx, h: fullSafe.h});
      } else if (finalAnchor === 'top' && fmt.orientation === 'portrait') {
        const ny = presenterRect.y + presenterRect.h + gap;
        mainStage = clampRect({x: safe.x, y: ny, w: safe.w, h: safeBottom - ny});
      } else if (finalAnchor === 'bottom' && fmt.orientation === 'portrait') {
        mainStage = clampRect({x: safe.x, y: safe.y, w: safe.w, h: presenterRect.y - gap - safe.y});
      } else if (finalAnchor === 'right' || finalAnchor === 'top' || finalAnchor === 'bottom') {
        mainStage = clampRect({x: safe.x, y: safe.y, w: presenterRect.x - gap - safe.x, h: fullSafe.h});
      } else {
        mainStage = clampRect({x: safe.x, y: safe.y, w: presenterRect.x - gap - safe.x, h: fullSafe.h});
      }
    } else if (normMode === 'pip') {
      if (fmt.orientation === 'portrait') {
        if (finalAnchor === 'tr' || finalAnchor === 'tl') {
          const ny = presenterRect.y + presenterRect.h + gap;
          mainStage = clampRect({x: safe.x, y: ny, w: safe.w, h: safeBottom - ny});
        } else {
          // br / bl：主舞台在 pip 上方，占满竖版全宽
          mainStage = clampRect({x: safe.x, y: safe.y, w: safe.w, h: presenterRect.y - gap - safe.y});
        }
      } else if (finalAnchor === 'bl' || finalAnchor === 'tl') {
        const nx = presenterRect.x + presenterRect.w + gap;
        mainStage = clampRect({x: nx, y: safe.y, w: safeRight - nx, h: fullSafe.h});
      } else {
        // br / tr：横版主舞台在 pip 左侧，占满全高
        mainStage = clampRect({x: safe.x, y: safe.y, w: presenterRect.x - gap - safe.x, h: fullSafe.h});
      }
    } else {
      // hero 模式
      if (finalAnchor === 'left') {
        const nx = presenterRect.x + presenterRect.w + gap;
        mainStage = clampRect({x: nx, y: safe.y, w: safeRight - nx, h: fullSafe.h});
      } else if (finalAnchor === 'right') {
        mainStage = clampRect({x: safe.x, y: safe.y, w: presenterRect.x - gap - safe.x, h: fullSafe.h});
      } else {
        // center：从四侧非重叠带中取面积最大的一侧（横版优先左侧，竖版优先上/下带）
        const candidates = [
          clampRect({x: safe.x, y: safe.y, w: presenterRect.x - gap - safe.x, h: fullSafe.h}),
          clampRect({x: presenterRect.x + presenterRect.w + gap, y: safe.y, w: safeRight - (presenterRect.x + presenterRect.w + gap), h: fullSafe.h}),
          clampRect({x: safe.x, y: safe.y, w: safe.w, h: presenterRect.y - gap - safe.y}),
          clampRect({x: safe.x, y: presenterRect.y + presenterRect.h + gap, w: safe.w, h: safeBottom - (presenterRect.y + presenterRect.h + gap)}),
        ];
        mainStage = candidates.reduce((best, cur) => ((cur.w * cur.h) > (best.w * best.h) ? cur : best), candidates[0]);
      }
    }

    return {
      ratio: fmt.id,
      mode: normMode,
      anchor: finalAnchor,
      mainStage,
      presenterRect,
      subtitleBand,
      avoidRects: [
        {kind: 'presenter', mode: normMode, anchor: finalAnchor, ...presenterRect},
        {kind: 'subtitle', ...subtitleBand},
      ],
      fullSafe,
    };
  }

  /**
   * 校验 PresenterCamera 轨道（尤其 side ↔ pip 切换）是否与微镜边界对齐。
   * 偏离最近微镜边界超过 tolerance（默认 0.35s）时返回冲突列表与建议对齐点。
   */
  function checkPresenterTrackAlignment(presenterTracks = [], shots = [], opts = {}) {
    const tolerance = Number.isFinite(Number(opts.tolerance)) ? Math.max(0, Number(opts.tolerance)) : 0.35;
    const checkAll = Boolean(opts.checkAllTransitions);
    const round3 = (v) => Math.round(v * 1000) / 1000;

    const boundarySet = new Set();
    if (Array.isArray(shots)) {
      for (const s of shots) {
        if (typeof s === 'number' && Number.isFinite(s)) {
          boundarySet.add(round3(s));
        } else if (s && typeof s === 'object') {
          if (Number.isFinite(Number(s.start))) boundarySet.add(round3(Number(s.start)));
          if (Number.isFinite(Number(s.end))) boundarySet.add(round3(Number(s.end)));
        }
      }
    }
    const boundaries = [...boundarySet].sort((a, b) => a - b);

    const indexed = Array.isArray(presenterTracks)
      ? presenterTracks
        .map((tr, origIndex) => ({tr, origIndex}))
        .filter(({tr}) => tr && Number.isFinite(Number(tr.at)))
        .sort((a, b) => Number(a.tr.at) - Number(b.tr.at))
      : [];

    const conflicts = [];
    let checkedCount = 0;

    for (let i = 1; i < indexed.length; i++) {
      const prev = indexed[i - 1].tr;
      const cur = indexed[i].tr;
      const origIndex = indexed[i].origIndex;
      const fromMode = String(prev.mode || 'side').trim().toLowerCase();
      const toMode = String(cur.mode || 'side').trim().toLowerCase();
      const isSidePip = (fromMode === 'side' && toMode === 'pip') || (fromMode === 'pip' && toMode === 'side');
      if (!isSidePip && !(checkAll && fromMode !== toMode)) continue;

      checkedCount++;
      const at = round3(Number(cur.at));
      if (!boundaries.length) {
        conflicts.push({
          index: origIndex,
          at,
          fromMode,
          toMode,
          nearestBoundary: null,
          delta: null,
          absDelta: null,
          suggestedAt: null,
          tolerance,
          message: `第 ${origIndex + 1} 条轨道 (${fromMode} → ${toMode}) 在 ${at}s，但未提供任何微镜边界（shots 为空）`,
        });
        continue;
      }

      let nearest = boundaries[0];
      let bestDist = Math.abs(at - nearest);
      for (let k = 1; k < boundaries.length; k++) {
        const d = Math.abs(at - boundaries[k]);
        if (d < bestDist) {
          bestDist = d;
          nearest = boundaries[k];
        }
      }
      const delta = round3(at - nearest);
      const absDelta = round3(Math.abs(delta));
      if (absDelta > tolerance) {
        conflicts.push({
          index: origIndex,
          at,
          fromMode,
          toMode,
          nearestBoundary: nearest,
          delta,
          absDelta,
          suggestedAt: nearest,
          tolerance,
          message: `第 ${origIndex + 1} 条轨道 (${fromMode} → ${toMode}) 在 ${at}s，偏离最近微镜边界 ${nearest}s 达 ${absDelta}s（阈值 ${tolerance}s），建议对齐到 ${nearest}s`,
        });
      }
    }

    return {
      ok: conflicts.length === 0,
      tolerance,
      checkedCount,
      conflicts,
      boundaries,
    };
  }

  /* ---------------- 6. Canvas 几何与手绘风格基元 ---------------- */
  function addRoundRectSubpath(ctx, x, y, w, h, r) {
    const rr = clamp(r || 0, 0, Math.min(w, h) / 2);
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

  function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    addRoundRectSubpath(ctx, x, y, w, h, r);
  }

  /** 生成确定性手绘微抖圆角矩形点列（供纸蓝手绘框与渐进描出使用）。 */
  function buildSketchRoundRectPoints(x, y, w, h, r, {seed = 17, jitter = 1.6, step = 18} = {}) {
    const rr = clamp(r || 0, 0, Math.min(w, h) / 2);
    const rng = makeRng(seed);
    const pts = [];
    const pushSeg = (x0, y0, x1, y1) => {
      const dist = Math.hypot(x1 - x0, y1 - y0);
      const n = Math.max(2, Math.ceil(dist / step));
      for (let i = 0; i < n; i++) {
        const u = i / n;
        const jx = (rng() - 0.5) * 2 * jitter;
        const jy = (rng() - 0.5) * 2 * jitter;
        pts.push({x: lerp(x0, x1, u) + jx, y: lerp(y0, y1, u) + jy});
      }
    };
    const pushArc = (cx, cy, startAng, endAng) => {
      const n = Math.max(3, Math.ceil((rr * Math.abs(endAng - startAng)) / (step * 0.7)));
      for (let i = 0; i < n; i++) {
        const ang = lerp(startAng, endAng, i / n);
        const j = (rng() - 0.5) * jitter;
        pts.push({x: cx + Math.cos(ang) * (rr + j), y: cy + Math.sin(ang) * (rr + j)});
      }
    };

    pushSeg(x + rr, y, x + w - rr, y);
    if (rr > 0) pushArc(x + w - rr, y + rr, -Math.PI / 2, 0);
    pushSeg(x + w, y + rr, x + w, y + h - rr);
    if (rr > 0) pushArc(x + w - rr, y + h - rr, 0, Math.PI / 2);
    pushSeg(x + w - rr, y + h, x + rr, y + h);
    if (rr > 0) pushArc(x + rr, y + h - rr, Math.PI / 2, Math.PI);
    pushSeg(x, y + h - rr, x, y + rr);
    if (rr > 0) pushArc(x + rr, y + rr, Math.PI, Math.PI * 1.5);
    if (pts.length) pts.push({...pts[0]});
    return pts;
  }

  /** 按进度 progress ∈ [0, 1] 沿折线渐进描出。 */
  function strokePolylineProgress(ctx, pts, progress = 1) {
    if (!pts || pts.length < 2) return;
    const p = clamp(progress, 0, 1);
    if (p <= 0.001) return;
    let total = 0;
    const segs = [];
    for (let i = 1; i < pts.length; i++) {
      const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      segs.push(d);
      total += d;
    }
    const target = total * p;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    let acc = 0;
    for (let i = 1; i < pts.length; i++) {
      const d = segs[i - 1];
      if (acc + d <= target || i === pts.length - 1 && p >= 0.999) {
        ctx.lineTo(pts[i].x, pts[i].y);
        acc += d;
      } else {
        const rem = Math.max(0, target - acc);
        const u = d > 0 ? rem / d : 0;
        ctx.lineTo(lerp(pts[i - 1].x, pts[i].x, u), lerp(pts[i - 1].y, pts[i].y, u));
        break;
      }
    }
    ctx.stroke();
  }

  /** 绘制手绘斜排线阴影（纸蓝手绘风专属：右下偏移纸蓝细排线，绝不用脏黑糊影）。 */
  function drawSketchHatchShadow(ctx, x, y, w, h, r, {offsetX = 11, offsetY = 12, color = 'rgba(1, 56, 196, 0.24)', spacing = 9, seed = 41} = {}) {
    ctx.save();
    roundRectPath(ctx, x + offsetX, y + offsetY, w, h, r);
    ctx.clip();
    // 剔除前景自身区域，只在露出的右/下边缘画排线（不能重复 beginPath）
    ctx.beginPath();
    ctx.rect(x + offsetX - 4, y + offsetY - 4, w + 8, h + 8);
    addRoundRectSubpath(ctx, x, y, w, h, r);
    ctx.clip('evenodd');

    ctx.strokeStyle = color;
    ctx.lineWidth = 2.0;
    ctx.lineCap = 'round';
    const rng = makeRng(seed);
    const sx0 = x + offsetX;
    const sy0 = y + offsetY;
    for (let d = -h; d < w + h; d += spacing) {
      const j = (rng() - 0.5) * 1.4;
      ctx.beginPath();
      ctx.moveTo(sx0 + d + j, sy0 - 4);
      ctx.lineTo(sx0 + d - h * 0.72 + j, sy0 + h + 4);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** 绘制超现实拼贴顶部暖纸胶带角贴。 */
  function drawCollageTape(ctx, cx, cy, w, h, angleRad, theme, seed = 73) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angleRad);
    const rng = makeRng(seed);
    const hw = w / 2;
    const hh = h / 2;
    ctx.beginPath();
    ctx.moveTo(-hw, -hh);
    ctx.lineTo(hw, -hh);
    // 右侧微锯齿撕边
    const teeth = 5;
    for (let i = 1; i <= teeth; i++) {
      const ty = lerp(-hh, hh, i / teeth);
      const tx = hw + (i % 2 === 1 ? -3.2 : 1.2) + (rng() - 0.5) * 1.2;
      ctx.lineTo(tx, ty);
    }
    ctx.lineTo(-hw, hh);
    // 左侧微锯齿撕边
    for (let i = teeth - 1; i >= 0; i--) {
      const ty = lerp(-hh, hh, i / teeth);
      const tx = -hw + (i % 2 === 1 ? 3.2 : -1.2) + (rng() - 0.5) * 1.2;
      ctx.lineTo(tx, ty);
    }
    ctx.closePath();
    ctx.fillStyle = theme.tape || 'rgba(232, 198, 138, 0.78)';
    ctx.fill();
    ctx.strokeStyle = theme.tapeEdge || 'rgba(168, 134, 78, 0.32)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }

  /** 绘制 os-pop-collage 背后局部像素马赛克角贴（与 OS 波普参考图一脉相承）。 */
  function drawOsPopMosaicCorner(ctx, x, y, w, h, seed = 109, cell = 18) {
    const palette = ['#1C2333', '#364362', '#647292', '#9FA9BF', '#DCE2EE', '#007AFF', '#FF6B2B', '#FFD60A'];
    const rng = makeRng(seed);
    const cols = Math.max(2, Math.ceil(w / cell));
    const rows = Math.max(2, Math.ceil(h / cell));
    ctx.save();
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const edge = Math.min(c, r, cols - 1 - c, rows - 1 - r);
        const roll = rng();
        const col = palette[Math.floor(rng() * palette.length)];
        if (edge === 0 && roll < 0.38) continue;
        ctx.fillStyle = col;
        ctx.fillRect(x + c * cell, y + r * cell, cell + 0.5, cell + 0.5);
      }
    }
    ctx.restore();
  }

  /** 绘制 os-pop-collage 专属 Figma 蓝色/橙色选区锚点框。 */
  function drawOsPopFigmaBox(ctx, x, y, w, h, {
    color = '#007AFF',
    lineWidth = 2.0,
    handleR = 5.5,
    midHandles = true,
    rotateHandle = false,
    badgeText = null,
    fontMono = '"SF Mono", "Menlo", monospace',
  } = {}) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.strokeRect(x, y, w, h);

    if (rotateHandle && w > 48) {
      const stemH = 22;
      const rx = x + w / 2;
      const ry = y - stemH;
      ctx.beginPath();
      ctx.moveTo(rx, y);
      ctx.lineTo(rx, ry + handleR);
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(rx, ry, handleR + 0.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    const pts = [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ];
    if (midHandles) {
      pts.push(
        [x + w / 2, y],
        [x + w, y + h / 2],
        [x + w / 2, y + h],
        [x, y + h / 2],
      );
    }
    for (const [hx, hy] of pts) {
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(hx, hy, handleR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    if (badgeText) {
      ctx.font = `700 15px ${fontMono}`;
      const bw = ctx.measureText(badgeText).width + 16;
      const bh = 24;
      const bx = x + w - bw;
      const by = y + h + 9;
      ctx.fillStyle = color;
      roundRectPath(ctx, bx, by, bw, bh, 6);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeText, bx + bw / 2, by + bh / 2 + 0.5);
    }
    ctx.restore();
  }

  /** 绘制 pixel-rpg-quest 16-bit 双线阶梯像素边框 + 金色四角铆钉（外暗边 + 奶油白阶梯边 + 内暗线）。 */
  function drawPixelRpgSteppedBorder(ctx, x, y, w, h, theme, {unit = 4, fill = true, shadow = true, rivets = true} = {}) {
    const u = Math.max(2, Math.round(unit));
    const rx = Math.round(x);
    const ry = Math.round(y);
    const rw = Math.round(w);
    const rh = Math.round(h);
    const outline = theme.outline || '#141B30';
    const border = theme.ink || '#F6F2E4';

    ctx.save();
    if (shadow) {
      ctx.fillStyle = theme.shadow || 'rgba(7, 12, 30, 0.65)';
      ctx.fillRect(rx + u * 2 + u, ry + u * 2, rw - u * 2, rh);
      ctx.fillRect(rx + u * 2, ry + u * 2 + u, rw, rh - u * 2);
    }

    if (fill) {
      // 外深墨蓝阶梯描边
      ctx.fillStyle = outline;
      ctx.fillRect(rx + u, ry, rw - u * 2, rh);
      ctx.fillRect(rx, ry + u, rw, rh - u * 2);
      // 奶油白阶梯外框
      ctx.fillStyle = border;
      ctx.fillRect(rx + u * 2, ry + u, rw - u * 4, rh - u * 2);
      ctx.fillRect(rx + u, ry + u * 2, rw - u * 2, rh - u * 4);
      // 内暗隔线与海军蓝底
      ctx.fillStyle = outline;
      ctx.fillRect(rx + u * 2, ry + u * 2, rw - u * 4, rh - u * 4);
      ctx.fillStyle = theme.frameFill || '#112456';
      ctx.fillRect(rx + u * 3, ry + u * 3, Math.max(u, rw - u * 6), Math.max(u, rh - u * 6));
    } else {
      // 仅叠加外双线框（供内容裁切后收边）
      ctx.fillStyle = outline;
      ctx.fillRect(rx + u, ry, rw - u * 2, u);
      ctx.fillRect(rx + u, ry + rh - u, rw - u * 2, u);
      ctx.fillRect(rx, ry + u, u, rh - u * 2);
      ctx.fillRect(rx + rw - u, ry + u, u, rh - u * 2);

      ctx.fillStyle = border;
      ctx.fillRect(rx + u * 2, ry + u, rw - u * 4, u);
      ctx.fillRect(rx + u * 2, ry + rh - u * 2, rw - u * 4, u);
      ctx.fillRect(rx + u, ry + u * 2, u, rh - u * 4);
      ctx.fillRect(rx + rw - u * 2, ry + u * 2, u, rh - u * 4);

      ctx.fillStyle = outline;
      ctx.fillRect(rx + u * 2, ry + u * 2, rw - u * 4, u);
      ctx.fillRect(rx + u * 2, ry + rh - u * 3, rw - u * 4, u);
      ctx.fillRect(rx + u * 2, ry + u * 2, u, rh - u * 4);
      ctx.fillRect(rx + rw - u * 3, ry + u * 2, u, rh - u * 4);
    }

    if (rivets && rw >= u * 12 && rh >= u * 12) {
      const gold = theme.accentA || '#FFD15C';
      const goldDark = theme.goldDark || '#C48A18';
      const corners = [
        [rx + u * 2, ry + u * 2],
        [rx + rw - u * 4, ry + u * 2],
        [rx + u * 2, ry + rh - u * 4],
        [rx + rw - u * 4, ry + rh - u * 4],
      ];
      for (const [cx, cy] of corners) {
        ctx.fillStyle = goldDark;
        ctx.fillRect(cx, cy, u * 2, u * 2);
        ctx.fillStyle = gold;
        ctx.fillRect(cx, cy, Math.max(2, u * 2 - 2), Math.max(2, u * 2 - 2));
        ctx.fillStyle = '#FFF0B3';
        ctx.fillRect(cx, cy, Math.max(2, Math.floor(u * 0.8)), Math.max(2, Math.floor(u * 0.8)));
      }
    }
    ctx.restore();
  }

  /** 绘制 pixel-rpg-quest 像素框选聚光标注（硬边像素线 + 四角高亮像素块）。 */
  function drawPixelRpgCalloutBox(ctx, x, y, w, h, {color = '#FFD15C', outline = '#141B30', unit = 4, progress = 1} = {}) {
    const p = clamp(progress, 0, 1);
    if (p <= 0.01) return;
    const u = Math.max(2, Math.round(unit));
    const rx = Math.round(x);
    const ry = Math.round(y);
    const rw = Math.max(u * 3, Math.round(w * p));
    const rh = Math.max(u * 3, Math.round(h * p));

    ctx.save();
    // 暗边衬底确保任何亮色截图中都清晰可见
    ctx.strokeStyle = outline;
    ctx.lineWidth = u + 4;
    ctx.strokeRect(rx, ry, rw, rh);
    // 高亮像素金/亮青主框
    ctx.strokeStyle = color;
    ctx.lineWidth = u;
    ctx.strokeRect(rx, ry, rw, rh);
    // 四角像素选区锚块
    const sz = u * 2 + 2;
    const half = Math.round(sz * 0.5);
    const pts = [
      [rx, ry],
      [rx + rw, ry],
      [rx, ry + rh],
      [rx + rw, ry + rh],
    ];
    for (const [px, py] of pts) {
      ctx.fillStyle = outline;
      ctx.fillRect(px - half - 1, py - half - 1, sz + 2, sz + 2);
      ctx.fillStyle = color;
      ctx.fillRect(px - half, py - half, sz, sz);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(px - half, py - half, Math.max(2, u), Math.max(2, u));
    }
    ctx.restore();
  }

  /** 绘制 little-prince-watercolor 手绘暖金五角星角饰。 */
  function drawLittlePrinceStar(ctx, cx, cy, outerR, {
    fill = '#E6B555',
    stroke = '#5A4032',
    strokeWidth = 1.4,
    seed = 41,
  } = {}) {
    const rng = makeRng(seed);
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI * 0.5 + (i * Math.PI) / 5 + (rng() - 0.5) * 0.05;
      const r = (i % 2 === 0 ? outerR : outerR * 0.46) * (0.95 + rng() * 0.1);
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke && strokeWidth > 0) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = strokeWidth;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
    ctx.restore();
  }

  /** 绘制 little-prince-watercolor 暖奶油羊皮纸拍立得/绘本画框底座与暖棕手绘描边。 */
  function drawLittlePrinceFrameBase(ctx, x, y, w, h, r, theme, {
    pad = 12,
    bottomExtra = 0,
    seed = 71,
  } = {}) {
    const ox = x - pad;
    const oy = y - pad;
    const ow = w + pad * 2;
    const oh = h + pad * 2 + bottomExtra;
    const or = Math.max(8, r + 4);

    // 柔和暖棕投影 + 奶油羊皮纸底
    ctx.save();
    ctx.shadowColor = theme.shadow || 'rgba(38, 24, 17, 0.28)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetX = 4;
    ctx.shadowOffsetY = 12;
    ctx.fillStyle = theme.frameFill || '#F7EEDB';
    roundRectPath(ctx, ox, oy, ow, oh, or);
    ctx.fill();
    ctx.restore();

    // 柔和羊皮纸内暖边光晕
    ctx.save();
    roundRectPath(ctx, ox, oy, ow, oh, or);
    ctx.clip();
    ctx.fillStyle = 'rgba(223, 204, 166, 0.26)';
    ctx.fillRect(ox, oy + oh - Math.max(18, pad + bottomExtra), ow, Math.max(18, pad + bottomExtra));
    ctx.restore();

    // 细暖棕手绘外描边
    const pts = buildSketchRoundRectPoints(ox, oy, ow, oh, or, {seed, jitter: 1.05, step: 22});
    ctx.save();
    ctx.strokeStyle = theme.outline || '#5A4032';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    strokePolylineProgress(ctx, pts, 1);
    ctx.restore();

    return {ox, oy, ow, oh, or};
  }

  /** 绘制 little-prince-watercolor 四角手绘小金星与暖纸胶带点缀。 */
  function drawLittlePrinceCornerAccents(ctx, box, theme, seed = 83) {
    const {ox, oy, ow, oh} = box;
    const tapeW = clamp(ow * 0.18, 56, 112);
    // 顶部两角淡暖金手账纸胶带
    drawCollageTape(ctx, ox + 22, oy + 4, tapeW, 20, -0.28, theme, seed + 1);
    drawCollageTape(ctx, ox + ow - 22, oy + 4, tapeW, 20, 0.26, theme, seed + 7);
    // 左上/右下与四角点缀小金星
    drawLittlePrinceStar(ctx, ox + 12, oy + oh - 12, 8.5, {
      fill: theme.accentA || '#E6B555',
      stroke: theme.outline || '#5A4032',
      strokeWidth: 1.3,
      seed: seed + 13,
    });
    drawLittlePrinceStar(ctx, ox + ow - 12, oy + oh - 12, 9.5, {
      fill: theme.accentA || '#E6B555',
      stroke: theme.outline || '#5A4032',
      strokeWidth: 1.3,
      seed: seed + 19,
    });
  }

  /** 绘制 little-prince-watercolor 手绘暖金圈选聚光标注（双遍手绘暖金线 + 右上角小金星）。 */
  function drawLittlePrinceCallout(ctx, box, color, theme, progress = 1, seed = 97) {
    const p = clamp(progress, 0, 1);
    if (p <= 0.01) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // 暖棕衬边提高亮色截图上暖金标注的对比度
    const pts = buildSketchRoundRectPoints(box.x, box.y, box.w, box.h, 12, {seed, jitter: 1.3, step: 16});
    ctx.strokeStyle = 'rgba(90, 64, 50, 0.55)';
    ctx.lineWidth = 6.2;
    strokePolylineProgress(ctx, pts, p);
    ctx.strokeStyle = color || theme.accentA || '#E6B555';
    ctx.lineWidth = 3.8;
    strokePolylineProgress(ctx, pts, p);
    if (p > 0.6) {
      drawLittlePrinceStar(ctx, box.x + box.w + 2, box.y - 2, 10, {
        fill: color || theme.accentA || '#E6B555',
        stroke: theme.outline || '#5A4032',
        strokeWidth: 1.4,
        seed: seed + 11,
      });
    }
    ctx.restore();
  }

  /** 绘制 manga-halftone 偏移 45° 斜网点硬阴影（右下偏移粗硬漫画感，绝不用柔糊投影）。 */
  function drawMangaHalftoneShadow(ctx, x, y, w, h, {
    offsetX = 11,
    offsetY = 12,
    spacing = 8,
    radius = 2.1,
    color = '#111318',
  } = {}) {
    const sx = x + offsetX;
    const sy = y + offsetY;
    ctx.save();
    // 底层偏移硬灰衬底 + evenodd 剔除前景主体区域
    ctx.beginPath();
    ctx.rect(sx, sy, w, h);
    ctx.rect(x, y, w, h);
    ctx.clip('evenodd');

    ctx.fillStyle = 'rgba(44, 48, 58, 0.22)';
    ctx.fillRect(sx, sy, w, h);

    // 45° Ben-Day 斜网点硬影
    const angle = Math.PI / 4;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const cx = sx + w * 0.5;
    const cy = sy + h * 0.5;
    const diag = Math.hypot(w, h) * 0.55;
    const steps = Math.ceil(diag / spacing);
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let gy = -steps; gy <= steps; gy++) {
      const ly = gy * spacing;
      for (let gx = -steps; gx <= steps; gx++) {
        const lx = gx * spacing;
        const px = cx + lx * cosA - ly * sinA;
        const py = cy + lx * sinA + ly * cosA;
        if (px < sx - spacing || px > sx + w + spacing || py < sy - spacing || py > sy + h + spacing) continue;
        ctx.moveTo(px + radius, py);
        ctx.arc(px, py, radius, 0, Math.PI * 2);
      }
    }
    ctx.fill();
    ctx.restore();
  }

  /** 绘制 manga-halftone 左上角漫画章节编号签（如 CH.01）。 */
  function drawMangaChapterBadge(ctx, x, y, text, theme, accent) {
    const label = String(text || 'CH.01').trim();
    if (!label) return;
    const bg = accent || theme.accentA || '#E63946';
    const fg = bg === theme.accentB ? (theme.ink || '#111318') : '#FFFFFF';
    ctx.save();
    ctx.font = `900 17px ${theme.fontMono || theme.fontUi}`;
    const bw = Math.max(66, Math.round(ctx.measureText(label).width + 22));
    const bh = 28;
    // 硬黑偏移影
    ctx.fillStyle = theme.ink || '#111318';
    ctx.fillRect(x + 3, y + 3, bw, bh);
    // 章节签实体 + 粗黑框
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, bw, bh);
    ctx.strokeStyle = theme.ink || '#111318';
    ctx.lineWidth = 3.2;
    ctx.strokeRect(x, y, bw, bh);
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + bw * 0.5, y + bh * 0.5 + 0.5);
    ctx.restore();
  }

  /** 绘制 manga-halftone 红/黄漫画尖刺框与尖刺箭头聚光标注。 */
  function drawMangaCalloutBox(ctx, box, color, theme, progress = 1, opts = {}) {
    const p = clamp(progress, 0, 1);
    if (p <= 0.01) return;
    const ink = theme.ink || '#111318';
    const col = color || theme.accentA || '#E63946';
    const bw = Math.max(8, box.w * p);
    const bh = Math.max(8, box.h * p);

    ctx.save();
    // 粗墨黑底衬确保任何亮/暗截图上都锐利
    ctx.strokeStyle = ink;
    ctx.lineWidth = 8.5;
    ctx.strokeRect(box.x, box.y, bw, bh);
    ctx.strokeStyle = col;
    ctx.lineWidth = 4.2;
    ctx.strokeRect(box.x, box.y, bw, bh);

    // 四角漫画尖刺角标
    const tick = 12;
    const corners = [
      [box.x - 4, box.y - 4, -1, -1],
      [box.x + bw + 4, box.y - 4, 1, -1],
      [box.x - 4, box.y + bh + 4, -1, 1],
      [box.x + bw + 4, box.y + bh + 4, 1, 1],
    ];
    for (const [cx, cy, dx, dy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + dx * tick, cy + dy * (tick * 0.35));
      ctx.lineTo(cx + dx * (tick * 0.35), cy + dy * tick);
      ctx.closePath();
      ctx.fillStyle = theme.accentB || '#FFD166';
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }

    // 右上/左上尖刺漫画聚光箭头（指向焦点区域）
    if (opts.withArrow !== false && p > 0.55) {
      const tipX = box.x + bw + 6;
      const tipY = box.y + Math.min(26, bh * 0.35);
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(tipX + 26, tipY - 18);
      ctx.lineTo(tipX + 21, tipY - 6);
      ctx.lineTo(tipX + 42, tipY - 12);
      ctx.lineTo(tipX + 24, tipY + 8);
      ctx.lineTo(tipX + 28, tipY + 14);
      ctx.closePath();
      ctx.fillStyle = col;
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.8;
      ctx.lineJoin = 'miter';
      ctx.stroke();
    }
    ctx.restore();
  }

  /** 绘制 neo-ink-editorial 温润宣纸装裱托底 + 柔和墨影 + 极细双层墨线框。 */
  function drawNeoInkFrameBase(ctx, x, y, w, h, r, theme, {pad = 12, radius = null} = {}) {
    const ox = x - pad;
    const oy = y - pad;
    const ow = w + pad * 2;
    const oh = h + pad * 2;
    const rad = radius ?? Math.min(8, Math.max(2, r));

    ctx.save();
    ctx.shadowColor = theme.shadow || 'rgba(31, 30, 28, 0.16)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 9;
    ctx.fillStyle = theme.frameFill || '#FAF7F0';
    roundRectPath(ctx, ox, oy, ow, oh, rad);
    ctx.fill();
    ctx.restore();

    // 极细双层墨线外框
    ctx.save();
    ctx.strokeStyle = 'rgba(31, 30, 28, 0.36)';
    ctx.lineWidth = 1.4;
    roundRectPath(ctx, ox, oy, ow, oh, rad);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(31, 30, 28, 0.16)';
    ctx.lineWidth = 0.9;
    roundRectPath(ctx, ox + 5, oy + 5, ow - 10, oh - 10, Math.max(1, rad - 2));
    ctx.stroke();
    ctx.restore();

    return {x: ox, y: oy, w: ow, h: oh, r: rad};
  }

  /** 绘制 neo-ink-editorial 朱砂小印角标（右下或左上点睛，零 strokeText）。 */
  function drawNeoInkMiniSeal(ctx, cx, cy, text, theme, size = 30) {
    const label = String(text || '观').trim().slice(0, 2) || '印';
    const col = theme.accentA || '#B83227';
    const fg = theme.frameFill || '#FAF7F0';
    const half = size * 0.5;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = col;
    roundRectPath(ctx, -half, -half, size, size, 3);
    ctx.fill();
    ctx.strokeStyle = 'rgba(250, 247, 240, 0.42)';
    ctx.lineWidth = 1.0;
    roundRectPath(ctx, -half + 2.5, -half + 2.5, size - 5, size - 5, 2);
    ctx.stroke();
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (label.length === 1) {
      ctx.font = `700 ${Math.round(size * 0.58)}px ${theme.fontSerif || theme.fontHand}`;
      ctx.fillText(label, 0, 0.5);
    } else {
      ctx.font = `700 ${Math.round(size * 0.38)}px ${theme.fontSerif || theme.fontHand}`;
      ctx.fillText(label[0], 0, -size * 0.21 + 0.5);
      ctx.fillText(label[1], 0, size * 0.21 + 0.5);
    }
    ctx.restore();
  }

  /** 绘制 neo-ink-editorial 细朱砂双折角聚光标注框。 */
  function drawNeoInkCalloutBox(ctx, box, color, theme, progress = 1) {
    const p = clamp(progress, 0, 1);
    if (p <= 0.01) return;
    const col = color || theme.accentA || '#B83227';
    const bw = Math.max(8, box.w * p);
    const bh = Math.max(8, box.h * p);
    ctx.save();
    ctx.strokeStyle = 'rgba(250, 247, 240, 0.78)';
    ctx.lineWidth = 5.0;
    ctx.strokeRect(box.x, box.y, bw, bh);
    ctx.strokeStyle = col;
    ctx.lineWidth = 2.4;
    ctx.strokeRect(box.x, box.y, bw, bh);
    const tick = 10;
    ctx.strokeStyle = theme.ink || '#1F1E1C';
    ctx.lineWidth = 2.0;
    const corners = [
      [box.x - 4, box.y - 4, 1, 1],
      [box.x + bw + 4, box.y - 4, -1, 1],
      [box.x - 4, box.y + bh + 4, 1, -1],
      [box.x + bw + 4, box.y + bh + 4, -1, -1],
    ];
    for (const [cx, cy, dx, dy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx + dx * tick, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + dy * tick);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** 绘制 clay-miniature 厚实奶油软陶圆角立体相框底座（柔和顶缘高光 + 底部厚唇 + 暖灰落地柔影，无黑粗描边）。 */
  function drawClayFrameBase(ctx, x, y, w, h, r, theme, {pad = 14, depth = 10, radius = null} = {}) {
    const ox = x - pad;
    const oy = y - pad;
    const ow = w + pad * 2;
    const oh = h + pad * 2;
    const rad = radius ?? Math.max(20, r + Math.round(pad * 0.55));
    const lipCol = theme.frameLip || '#DDD0BC';

    // 1) 棚拍暖灰落地柔影 + 底部厚实软陶唇边
    ctx.save();
    ctx.shadowColor = theme.shadow || 'rgba(74, 58, 43, 0.19)';
    ctx.shadowBlur = 26;
    ctx.shadowOffsetX = 2;
    ctx.shadowOffsetY = Math.round(depth * 1.45);
    ctx.fillStyle = lipCol;
    roundRectPath(ctx, ox, oy + depth, ow, oh, rad);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = lipCol;
    roundRectPath(ctx, ox, oy + depth, ow, oh, rad);
    ctx.fill();

    // 2) 温润奶油软陶主体边框
    ctx.save();
    if (typeof ctx.createLinearGradient === 'function') {
      const grad = ctx.createLinearGradient(ox, oy, ox, oy + oh);
      grad.addColorStop(0, '#FDFBF6');
      grad.addColorStop(0.55, theme.frameFill || '#FBF7F0');
      grad.addColorStop(1, '#EFE5D4');
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = theme.frameFill || '#FBF7F0';
    }
    roundRectPath(ctx, ox, oy, ow, oh, rad);
    ctx.fill();

    // 顶部柔光受光高光内缘（纯浅暖光）
    ctx.strokeStyle = 'rgba(255, 255, 252, 0.86)';
    ctx.lineWidth = 2.0;
    roundRectPath(ctx, ox + 1.5, oy + 1.5, ow - 3, oh - 3, Math.max(4, rad - 1.5));
    ctx.stroke();
    ctx.restore();

    return {x: ox, y: oy, w: ow, h: oh, r: rad, depth};
  }

  /** 绘制 clay-miniature 角落立体软陶圆扣（鼠尾草绿 / 陶土橙）。 */
  function drawClayCornerButton(ctx, cx, cy, color, lipColor, radius = 9) {
    ctx.save();
    ctx.fillStyle = lipColor || 'rgba(74, 58, 43, 0.25)';
    ctx.beginPath();
    ctx.arc(cx, cy + 2.6, radius, 0, Math.PI * 2);
    ctx.fill();

    if (typeof ctx.createRadialGradient === 'function') {
      const g = ctx.createRadialGradient(cx - radius * 0.3, cy - radius * 0.34, 1, cx, cy, radius * 1.05);
      g.addColorStop(0, '#FFFDF8');
      g.addColorStop(0.28, color);
      g.addColorStop(1, lipColor || color);
      ctx.fillStyle = g;
    } else {
      ctx.fillStyle = color;
    }
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 252, 0.55)';
    ctx.beginPath();
    ctx.arc(cx - radius * 0.28, cy - radius * 0.32, Math.max(1.8, radius * 0.24), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** 绘制 clay-miniature 圆润陶土标注框（柔和奶油背衬 + 陶土红橙圆角框，无黑粗边）。 */
  function drawClayCalloutBox(ctx, box, color, theme, progress = 1) {
    const p = clamp(progress, 0, 1);
    if (p <= 0.01) return;
    const col = color || theme.accentA || '#E16A4C';
    const bw = Math.max(12, box.w * p);
    const bh = Math.max(12, box.h * p);
    const rr = Math.min(18, Math.round(Math.min(bw, bh) * 0.18));
    ctx.save();
    ctx.strokeStyle = 'rgba(251, 247, 240, 0.88)';
    ctx.lineWidth = 7.5;
    roundRectPath(ctx, box.x, box.y, bw, bh, rr);
    ctx.stroke();

    ctx.strokeStyle = col;
    ctx.lineWidth = 3.8;
    roundRectPath(ctx, box.x, box.y, bw, bh, rr);
    ctx.stroke();
    ctx.restore();
  }

  /** 绘制 plush-wool-felt 粗针织毛线画框外沿 + 内层厚实奶油羊毛毡衬框（对齐 M2 动态陈列馆画框）。 */
  function drawPlushKnitSegment(ctx, x1, y1, x2, y2, thickness, theme, seed = 701) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) return;
    const ang = Math.atan2(dy, dx);
    const step = Math.max(9, thickness * 0.58);
    const count = Math.max(2, Math.floor(dist / step));
    const actualStep = dist / count;

    ctx.save();
    ctx.translate(x1, y1);
    ctx.rotate(ang);
    for (let i = 0; i < count; i++) {
      const cx = (i + 0.5) * actualStep;
      const jitter = (hashSeed(seed + i * 29) - 0.5) * 0.8;
      const halfT = thickness * 0.42;

      ctx.fillStyle = theme.knitDark || '#231712';
      ctx.beginPath();
      ctx.ellipse(cx + 1.1, jitter + 1.1, actualStep * 0.46, halfT * 0.72, 0.52, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = theme.knitOuter || '#3D2B22';
      ctx.beginPath();
      ctx.ellipse(cx, -halfT * 0.22 + jitter, actualStep * 0.45, halfT * 0.50, 0.54, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx, halfT * 0.24 + jitter, actualStep * 0.45, halfT * 0.48, -0.54, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(145, 114, 92, 0.44)';
      ctx.beginPath();
      ctx.ellipse(cx - actualStep * 0.1, -halfT * 0.30 + jitter, actualStep * 0.22, halfT * 0.20, 0.52, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawPlushBlanketStitch(ctx, x, y, w, h, r, color = '#C5B398', spacing = 16) {
    const ix = x + 5;
    const iy = y + 5;
    const iw = w - 10;
    const ih = h - 10;
    const ir = Math.max(4, r - 5);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(197, 179, 152, 0.55)';
    ctx.lineWidth = 1.4;
    roundRectPath(ctx, ix, iy, iw, ih, ir);
    ctx.stroke();

    const tick = (tx, ty, nx, ny) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx + nx * 6, ty + ny * 6);
      ctx.stroke();
    };
    const hc = Math.max(2, Math.floor((iw - ir * 2) / spacing));
    for (let i = 0; i <= hc; i++) {
      const px = ix + ir + (iw - ir * 2) * (i / hc);
      tick(px, iy, 0, 1);
      tick(px, iy + ih, 0, -1);
    }
    const vc = Math.max(2, Math.floor((ih - ir * 2) / spacing));
    for (let i = 0; i <= vc; i++) {
      const py = iy + ir + (ih - ir * 2) * (i / vc);
      tick(ix, py, 1, 0);
      tick(ix + iw, py, -1, 0);
    }
    ctx.restore();
  }

  function drawPlushFeltButton(ctx, cx, cy, color, radius = 8.5) {
    ctx.save();
    ctx.shadowColor = 'rgba(20, 42, 102, 0.32)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = color || '#1D4ED8';
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = 'rgba(255, 253, 248, 0.65)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - radius * 0.28, cy - radius * 0.28);
    ctx.lineTo(cx + radius * 0.28, cy + radius * 0.28);
    ctx.moveTo(cx + radius * 0.28, cy - radius * 0.28);
    ctx.lineTo(cx - radius * 0.28, cy + radius * 0.28);
    ctx.stroke();
    ctx.restore();
  }

  function drawPlushKnittedFrameBase(ctx, x, y, w, h, r, theme, {knitW = 14, matW = 12, seed = 701} = {}) {
    const pad = knitW + matW;
    const ox = x - pad;
    const oy = y - pad;
    const ow = w + pad * 2;
    const oh = h + pad * 2;
    const or = Math.max(18, r + Math.round(pad * 0.55));

    // 1) 温暖电影落地柔影 + 黑褐粗针织外框
    ctx.save();
    ctx.shadowColor = theme.shadow || 'rgba(37, 24, 18, 0.30)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetX = 3;
    ctx.shadowOffsetY = 15;
    ctx.fillStyle = theme.knitDark || '#231712';
    roundRectPath(ctx, ox, oy, ow, oh, or);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = theme.knitOuter || '#3D2B22';
    roundRectPath(ctx, ox, oy, ow, oh, or);
    ctx.fill();

    const mid = knitW * 0.5;
    drawPlushKnitSegment(ctx, ox + or * 0.45, oy + mid, ox + ow - or * 0.45, oy + mid, knitW, theme, seed + 1);
    drawPlushKnitSegment(ctx, ox + or * 0.45, oy + oh - mid, ox + ow - or * 0.45, oy + oh - mid, knitW, theme, seed + 2);
    drawPlushKnitSegment(ctx, ox + mid, oy + or * 0.45, ox + mid, oy + oh - or * 0.45, knitW, theme, seed + 3);
    drawPlushKnitSegment(ctx, ox + ow - mid, oy + or * 0.45, ox + ow - mid, oy + oh - or * 0.45, knitW, theme, seed + 4);

    // 2) 内层厚实奶油羊毛毡衬框
    const mx = ox + knitW;
    const my = oy + knitW;
    const mw = ow - knitW * 2;
    const mh = oh - knitW * 2;
    const mr = Math.max(10, or - knitW * 0.55);
    ctx.save();
    if (typeof ctx.createLinearGradient === 'function') {
      const grad = ctx.createLinearGradient(mx, my, mx, my + mh);
      grad.addColorStop(0, '#FAF4E8');
      grad.addColorStop(0.55, theme.frameMat || '#EFE5D4');
      grad.addColorStop(1, '#E2D4BD');
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = theme.frameMat || '#EFE5D4';
    }
    roundRectPath(ctx, mx, my, mw, mh, mr);
    ctx.fill();
    ctx.strokeStyle = 'rgba(37, 24, 18, 0.22)';
    ctx.lineWidth = 1.6;
    roundRectPath(ctx, mx + 1, my + 1, mw - 2, mh - 2, mr);
    ctx.stroke();
    ctx.restore();

    return {x: ox, y: oy, w: ow, h: oh, mx, my, mw, mh, r: or};
  }

  function drawPlushCalloutBox(ctx, box, color, theme, progress = 1) {
    const p = clamp(progress, 0, 1);
    if (p <= 0.01) return;
    const col = color || theme.accentA || '#1D4ED8';
    const bw = Math.max(12, box.w * p);
    const bh = Math.max(12, box.h * p);
    const rr = Math.min(18, Math.round(Math.min(bw, bh) * 0.18));
    ctx.save();
    ctx.strokeStyle = 'rgba(247, 241, 229, 0.90)';
    ctx.lineWidth = 7.5;
    roundRectPath(ctx, box.x, box.y, bw, bh, rr);
    ctx.stroke();

    ctx.strokeStyle = col;
    ctx.lineWidth = 3.8;
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([10, 6]);
    roundRectPath(ctx, box.x, box.y, bw, bh, rr);
    ctx.stroke();
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
    ctx.restore();
  }

  /** 绘制复古剪纸厚白卡纸底 + 暖棕影 + 外缘虚线裁剪线（scissor-dash）。 */
  function drawPapercutCardBase(ctx, x, y, w, h, r, theme, pad = 11) {
    const ox = x - pad;
    const oy = y - pad;
    const ow = w + pad * 2;
    const oh = h + pad * 2;
    const or = r + Math.round(pad * 0.65);

    ctx.save();
    ctx.shadowColor = theme.shadow;
    ctx.shadowBlur = 14;
    ctx.shadowOffsetX = 9;
    ctx.shadowOffsetY = 12;
    ctx.fillStyle = theme.frameFill;
    roundRectPath(ctx, ox, oy, ow, oh, or);
    ctx.fill();
    ctx.restore();

    // 纸卡细边
    ctx.save();
    ctx.strokeStyle = 'rgba(92, 67, 50, 0.22)';
    ctx.lineWidth = 1.5;
    roundRectPath(ctx, ox, oy, ow, oh, or);
    ctx.stroke();

    // 外缘虚线裁剪线（scissor-dash）
    ctx.strokeStyle = theme.dashColor || '#5C4332';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([8, 6]);
    roundRectPath(ctx, ox + 4.5, oy + 4.5, ow - 9, oh - 9, Math.max(4, or - 4));
    ctx.stroke();
    ctx.restore();
  }

  /** 绘制图像 cover / contain（人像默认 cover 且偏上 focusY=0.35 避免切头顶）。 */
  function drawImageFit(ctx, img, rect, {fit = 'cover', focusX = 0.5, focusY = 0.35} = {}) {
    const iw = (img && (img.naturalWidth || img.width)) || 0;
    const ih = (img && (img.naturalHeight || img.height)) || 0;
    if (!img || !(iw > 0 && ih > 0)) return false;

    const scale = fit === 'contain'
      ? Math.min(rect.w / iw, rect.h / ih)
      : Math.max(rect.w / iw, rect.h / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    let dx = rect.x + (rect.w - dw) * focusX;
    let dy = rect.y + (rect.h - dh) * focusY;
    if (fit === 'cover') {
      dx = clamp(dx, rect.x + rect.w - dw, rect.x);
      dy = clamp(dy, rect.y + rect.h - dh, rect.y);
    }
    ctx.drawImage(img, dx, dy, dw, dh);
    return true;
  }

  function drawPlaceholder(ctx, rect, theme, title = 'MEDIA') {
    ctx.save();
    ctx.fillStyle = theme.chromeBg || '#ECEEE6';
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    ctx.strokeStyle = theme.muted;
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.strokeRect(rect.x + 10, rect.y + 10, rect.w - 20, rect.h - 20);
    ctx.setLineDash([]);
    ctx.fillStyle = theme.muted;
    ctx.font = `600 22px ${theme.fontUi}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, rect.x + rect.w / 2, rect.y + rect.h / 2);
    ctx.restore();
  }

  /** 绘制人物口播动态运镜窗（自动匹配三风格边框、投影与标签）。 */
  function drawPresenterWindow(ctx, state, img, style = 'paper-blue-sketch', opts = {}) {
    if (!ctx || !state || !state.visible || state.opacity <= 0.005) return;
    const theme = resolveTheme(style);
    const x = state.x;
    const y = state.y;
    const w = state.w;
    const h = state.h;
    const r = state.radius ?? 20;
    const label = opts.label !== undefined ? opts.label : state.label;
    const focusX = opts.focusX ?? 0.5;
    const focusY = opts.focusY ?? 0.34;
    const seed = opts.seed ?? 109;

    ctx.save();
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * clamp(state.opacity, 0, 1);

    if (theme.id === 'retro-papercut') {
      // 复古剪纸：厚哑光白卡纸边 + scissor-dash 裁剪虚线 + 暖棕纸影
      drawPapercutCardBase(ctx, x, y, w, h, r, theme, 12);
      ctx.save();
      roundRectPath(ctx, x, y, w, h, Math.max(4, r - 4));
      ctx.clip();
      if (!drawImageFit(ctx, img, {x, y, w, h}, {fit: opts.fit || 'cover', focusX, focusY})) {
        drawPlaceholder(ctx, {x, y, w, h}, theme, label || 'PRESENTER');
      }
      ctx.restore();
      // 内框暖棕细线收边
      ctx.strokeStyle = 'rgba(42, 30, 23, 0.25)';
      ctx.lineWidth = 1.5;
      roundRectPath(ctx, x, y, w, h, Math.max(4, r - 4));
      ctx.stroke();
    } else if (theme.id === 'surreal-collage') {
      // 超现实拼贴：米白海报留白框（底边略厚）+ 柔和投影 + 顶部暖纸胶带角贴
      const pad = 10;
      const bottomExtra = 14;
      const ox = x - pad;
      const oy = y - pad;
      const ow = w + pad * 2;
      const oh = h + pad * 2 + bottomExtra;

      ctx.save();
      ctx.shadowColor = theme.shadow;
      ctx.shadowBlur = 18;
      ctx.shadowOffsetX = 11;
      ctx.shadowOffsetY = 14;
      ctx.fillStyle = theme.frameFill;
      roundRectPath(ctx, ox, oy, ow, oh, 6);
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = 'rgba(26, 23, 21, 0.22)';
      ctx.lineWidth = 1.5;
      roundRectPath(ctx, ox, oy, ow, oh, 6);
      ctx.stroke();

      ctx.save();
      roundRectPath(ctx, x, y, w, h, 4);
      ctx.clip();
      if (!drawImageFit(ctx, img, {x, y, w, h}, {fit: opts.fit || 'cover', focusX, focusY})) {
        drawPlaceholder(ctx, {x, y, w, h}, theme, label || 'PRESENTER');
      }
      ctx.restore();

      ctx.strokeStyle = 'rgba(26, 23, 21, 0.28)';
      ctx.lineWidth = 1.2;
      roundRectPath(ctx, x, y, w, h, 4);
      ctx.stroke();

      // 顶部两角暖纸胶带
      const tapeW = clamp(w * 0.24, 62, 108);
      drawCollageTape(ctx, ox + 26, oy + 6, tapeW, 22, -0.32, theme, seed + 1);
      drawCollageTape(ctx, ox + ow - 26, oy + 6, tapeW, 22, 0.30, theme, seed + 2);
    } else if (theme.id === 'os-pop-collage') {
      // 现代 OS 波普拼贴：背后局部像素马赛克角贴 + 圆角 iOS 白卡 + 多层扩散柔影 + Figma 蓝色选区锚点框
      const cardR = Math.max(22, r);
      const patchW = clamp(Math.round(w * 0.34), 76, 168);
      const patchH = clamp(Math.round(h * 0.26), 72, 148);
      drawOsPopMosaicCorner(ctx, x - 14, y - 14, patchW, patchH, seed + 3, 18);
      drawOsPopMosaicCorner(ctx, x + w - patchW + 14, y + h - patchH + 14, patchW, patchH, seed + 19, 18);

      // 多层苹果扩散阴影 + 纯白圆角 iOS 卡片底座
      ctx.save();
      ctx.shadowColor = theme.shadow;
      ctx.shadowBlur = 28;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 14;
      ctx.fillStyle = theme.frameFill;
      roundRectPath(ctx, x - 4, y - 4, w + 8, h + 8, cardR + 4);
      ctx.fill();
      ctx.restore();

      // 裁切人物画面
      ctx.save();
      roundRectPath(ctx, x, y, w, h, cardR);
      ctx.clip();
      if (!drawImageFit(ctx, img, {x, y, w, h}, {fit: opts.fit || 'cover', focusX, focusY})) {
        drawPlaceholder(ctx, {x, y, w, h}, theme, label || 'PRESENTER');
      }
      ctx.restore();

      // 极细冷灰卡片内边
      ctx.strokeStyle = 'rgba(209, 214, 226, 0.85)';
      ctx.lineWidth = 1.5;
      roundRectPath(ctx, x, y, w, h, cardR);
      ctx.stroke();

      // Figma 蓝色选区锚点框
      drawOsPopFigmaBox(ctx, x - 6, y - 6, w + 12, h + 12, {
        color: theme.accentA,
        lineWidth: 2.0,
        handleR: w < 300 ? 4.5 : 5.8,
        midHandles: true,
        rotateHandle: true,
        badgeText: w >= 260 ? `${Math.round(w)} × ${Math.round(h)}` : null,
        fontMono: theme.fontMono,
      });
    } else if (theme.id === 'pixel-rpg-quest') {
      // 16-bit 像素 RPG 闯关：双线阶梯像素边框 + 金色四角铆钉 + 顶部紧凑像素状态栏
      const u = 4;
      const barH = w < 280 ? 28 : 34;
      const fx = Math.round(x - u * 3);
      const fy = Math.round(y - u * 3);
      const fw = Math.round(w + u * 6);
      const fh = Math.round(h + u * 6);

      drawPixelRpgSteppedBorder(ctx, fx, fy, fw, fh, theme, {unit: u, fill: true, shadow: true, rivets: false});

      // 顶部像素状态栏（PLAYER 徽标 + 迷你翡翠绿 HP 分段条）
      const barY = Math.round(y);
      ctx.fillStyle = theme.chromeBg;
      ctx.fillRect(Math.round(x), barY, Math.round(w), barH);
      ctx.fillStyle = theme.accentA;
      ctx.fillRect(Math.round(x), barY + barH - 3, Math.round(w), 3);

      const dotY = Math.round(barY + (barH - 10) * 0.5);
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = theme.dots[i] || theme.accentA;
        ctx.fillRect(Math.round(x + 12 + i * 16), dotY, 10, 10);
      }
      ctx.font = `800 ${w < 280 ? 13 : 15}px ${theme.fontMono}`;
      ctx.fillStyle = theme.accentA;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(opts.statusTag || 'P1 · LIVE', Math.round(x + 66), Math.round(barY + barH * 0.5));

      if (w >= 260) {
        const segCount = 5;
        const segW = 9;
        const segGap = 3;
        const hpW = segCount * segW + (segCount - 1) * segGap;
        const hpX = Math.round(x + w - hpW - 14);
        const hpY = Math.round(barY + (barH - 12) * 0.5);
        for (let i = 0; i < segCount; i++) {
          ctx.fillStyle = theme.accentC;
          ctx.fillRect(hpX + i * (segW + segGap), hpY, segW, 12);
        }
      }

      // 裁切人物画面（严格置于状态栏下方）
      const mediaRect = {
        x: Math.round(x),
        y: Math.round(y + barH),
        w: Math.round(w),
        h: Math.max(16, Math.round(h - barH)),
      };
      ctx.save();
      ctx.beginPath();
      ctx.rect(mediaRect.x, mediaRect.y, mediaRect.w, mediaRect.h);
      ctx.clip();
      if (!drawImageFit(ctx, img, mediaRect, {fit: opts.fit || 'cover', focusX, focusY})) {
        drawPlaceholder(ctx, mediaRect, theme, label || 'PLAYER 1');
      }
      ctx.restore();

      // 外双线像素框 + 金色四角铆钉收边
      drawPixelRpgSteppedBorder(ctx, fx, fy, fw, fh, theme, {unit: u, fill: false, shadow: false, rivets: true});
    } else if (theme.id === 'little-prince-watercolor') {
      // 小王子暖彩水彩绘本：奶油羊皮纸拍立得画框（底边留白稍厚）+ 细暖棕手绘描边 + 暖纸胶带与四角小金星
      const pad = 12;
      const bottomExtra = 26;
      const mat = drawLittlePrinceFrameBase(ctx, x, y, w, h, Math.max(10, r - 6), theme, {
        pad,
        bottomExtra,
        seed: seed + 7,
      });

      ctx.save();
      roundRectPath(ctx, x, y, w, h, Math.max(6, r - 8));
      ctx.clip();
      if (!drawImageFit(ctx, img, {x, y, w, h}, {fit: opts.fit || 'cover', focusX, focusY})) {
        drawPlaceholder(ctx, {x, y, w, h}, theme, label || 'STORYTELLER');
      }
      ctx.restore();

      // 内框细暖棕手绘描边
      const innerPts = buildSketchRoundRectPoints(x, y, w, h, Math.max(6, r - 8), {seed: seed + 19, jitter: 0.9, step: 22});
      ctx.strokeStyle = theme.outline || '#5A4032';
      ctx.lineWidth = 2.0;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      strokePolylineProgress(ctx, innerPts, 1);

      drawLittlePrinceCornerAccents(ctx, mat, theme, seed + 31);
    } else if (theme.id === 'manga-halftone') {
      // 黑白网点漫画分镜：偏移 45° 斜网点硬阴影 + 粗黑 5px 分镜边框 + 左上漫画章节签（CH.01）
      drawMangaHalftoneShadow(ctx, x, y, w, h, {offsetX: 11, offsetY: 12, spacing: 8, radius: 2.1, color: theme.ink});

      ctx.fillStyle = theme.frameFill || '#FFFFFF';
      ctx.fillRect(x, y, w, h);

      ctx.save();
      ctx.beginPath();
      ctx.rect(x + 3, y + 3, Math.max(1, w - 6), Math.max(1, h - 6));
      ctx.clip();
      if (!drawImageFit(ctx, img, {x: x + 3, y: y + 3, w: Math.max(1, w - 6), h: Math.max(1, h - 6)}, {fit: opts.fit || 'cover', focusX, focusY})) {
        drawPlaceholder(ctx, {x, y, w, h}, theme, label || 'PRESENTER');
      }
      ctx.restore();

      // 粗黑 5px 漫画分镜外边框
      ctx.strokeStyle = theme.ink || '#111318';
      ctx.lineWidth = 5;
      ctx.strokeRect(x, y, w, h);

      // 左上角漫画章节编号签（默认 CH.01）
      drawMangaChapterBadge(ctx, x - 4, y - 10, opts.chapter || 'CH.01', theme, opts.chapterAccent || theme.accentA);
    } else if (theme.id === 'neo-ink-editorial') {
      // 新中式留白水墨：雅致宣纸圆角/卷轴竖框 + 细双墨线描边 + 淡墨柔影 + 朱砂小印角标
      const pad = 11;
      const mat = drawNeoInkFrameBase(ctx, x, y, w, h, Math.min(12, r), theme, {pad, radius: Math.min(12, Math.max(6, r * 0.5))});

      ctx.save();
      roundRectPath(ctx, x, y, w, h, Math.min(8, Math.max(4, r * 0.35)));
      ctx.clip();
      if (!drawImageFit(ctx, img, {x, y, w, h}, {fit: opts.fit || 'cover', focusX, focusY})) {
        drawPlaceholder(ctx, {x, y, w, h}, theme, label || 'PRESENTER');
      }
      ctx.restore();

      // 内框极细墨线收边
      ctx.strokeStyle = 'rgba(31, 30, 28, 0.34)';
      ctx.lineWidth = 1.25;
      roundRectPath(ctx, x, y, w, h, Math.min(8, Math.max(4, r * 0.35)));
      ctx.stroke();

      // 顶部与底部极细泥金/朱砂卷轴微饰条
      ctx.fillStyle = theme.accentA || '#B83227';
      ctx.fillRect(mat.x + 22, mat.y - 1, Math.min(44, mat.w * 0.16), 3);
      drawNeoInkMiniSeal(ctx, mat.x + mat.w - 18, mat.y + mat.h - 18, opts.sealText || '言', theme, 26);
    } else if (theme.id === 'clay-miniature') {
      // 软陶粘土微缩：圆润立体软陶圆角竖框 / 圆窗 + 柔和磨砂边框 + 棚拍软影
      const isCircle = opts.shape === 'circle';
      const pad = 12;
      if (isCircle) {
        const cx = x + w * 0.5;
        const cy = y + h * 0.5;
        const rad = Math.min(w, h) * 0.5;
        ctx.save();
        ctx.shadowColor = theme.shadow || 'rgba(74, 58, 43, 0.20)';
        ctx.shadowBlur = 24;
        ctx.shadowOffsetY = 12;
        ctx.fillStyle = theme.frameLip || '#DDD0BC';
        ctx.beginPath();
        ctx.arc(cx, cy + 7, rad + pad, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        ctx.fillStyle = theme.frameFill || '#FBF7F0';
        ctx.beginPath();
        ctx.arc(cx, cy, rad + pad, 0, Math.PI * 2);
        ctx.fill();

        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, Math.PI * 2);
        ctx.clip();
        if (!drawImageFit(ctx, img, {x, y, w, h}, {fit: opts.fit || 'cover', focusX, focusY})) {
          drawPlaceholder(ctx, {x, y, w, h}, theme, label || 'PRESENTER');
        }
        ctx.restore();

        ctx.strokeStyle = 'rgba(255, 255, 252, 0.78)';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(cx, cy, rad + pad - 2, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        const cardR = Math.max(22, r);
        const mat = drawClayFrameBase(ctx, x, y, w, h, cardR, theme, {pad, depth: 9, radius: cardR + 8});
        const innerR = Math.max(14, cardR - 2);
        ctx.save();
        roundRectPath(ctx, x, y, w, h, innerR);
        ctx.clip();
        if (!drawImageFit(ctx, img, {x, y, w, h}, {fit: opts.fit || 'cover', focusX, focusY})) {
          drawPlaceholder(ctx, {x, y, w, h}, theme, label || 'PRESENTER');
        }
        ctx.restore();

        // 柔和磨砂内沿收口 + 右上软陶圆扣点睛
        ctx.strokeStyle = 'rgba(221, 208, 188, 0.85)';
        ctx.lineWidth = 2.2;
        roundRectPath(ctx, x, y, w, h, innerR);
        ctx.stroke();
        drawClayCornerButton(ctx, mat.x + mat.w - 16, mat.y + 16, theme.accentB || '#9BB08B', '#7B936C', 7.5);
      }
    } else if (theme.id === 'plush-wool-felt') {
      // 温暖毛绒羊毛毡：圆润奶油羊毛毡锁边软垫竖框 / 圆窗 + 暖光柔影 + 角落钴蓝小毛毡扣
      const isCircle = opts.shape === 'circle';
      const pad = 14;
      if (isCircle) {
        const cx = x + w * 0.5;
        const cy = y + h * 0.5;
        const rad = Math.min(w, h) * 0.5;
        ctx.save();
        ctx.shadowColor = theme.shadow || 'rgba(37, 24, 18, 0.24)';
        ctx.shadowBlur = 24;
        ctx.shadowOffsetY = 12;
        ctx.fillStyle = theme.frameLip || '#D8C9B2';
        ctx.beginPath();
        ctx.arc(cx, cy + 6, rad + pad, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        ctx.fillStyle = theme.frameFill || '#F7F1E5';
        ctx.beginPath();
        ctx.arc(cx, cy, rad + pad, 0, Math.PI * 2);
        ctx.fill();

        // 圆窗锁边缝线
        ctx.save();
        ctx.strokeStyle = theme.stitchColor || '#C5B398';
        ctx.lineWidth = 2.0;
        if (typeof ctx.setLineDash === 'function') ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.arc(cx, cy, rad + pad - 6, 0, Math.PI * 2);
        ctx.stroke();
        if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
        ctx.restore();

        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, Math.PI * 2);
        ctx.clip();
        if (!drawImageFit(ctx, img, {x, y, w, h}, {fit: opts.fit || 'cover', focusX, focusY})) {
          drawPlaceholder(ctx, {x, y, w, h}, theme, label || 'PRESENTER');
        }
        ctx.restore();
      } else {
        const cardR = Math.max(24, r);
        const ox = x - pad;
        const oy = y - pad;
        const ow = w + pad * 2;
        const oh = h + pad * 2;
        const or = cardR + 10;

        ctx.save();
        ctx.shadowColor = theme.shadow || 'rgba(37, 24, 18, 0.24)';
        ctx.shadowBlur = 26;
        ctx.shadowOffsetY = 13;
        ctx.fillStyle = theme.frameLip || '#D8C9B2';
        roundRectPath(ctx, ox, oy + 7, ow, oh, or);
        ctx.fill();
        ctx.restore();

        ctx.fillStyle = theme.frameFill || '#F7F1E5';
        roundRectPath(ctx, ox, oy, ow, oh, or);
        ctx.fill();
        drawPlushBlanketStitch(ctx, ox, oy, ow, oh, or, theme.stitchColor || '#C5B398', 16);

        const innerR = Math.max(14, cardR - 2);
        ctx.save();
        roundRectPath(ctx, x, y, w, h, innerR);
        ctx.clip();
        if (!drawImageFit(ctx, img, {x, y, w, h}, {fit: opts.fit || 'cover', focusX, focusY})) {
          drawPlaceholder(ctx, {x, y, w, h}, theme, label || 'PRESENTER');
        }
        ctx.restore();

        ctx.strokeStyle = 'rgba(197, 179, 152, 0.80)';
        ctx.lineWidth = 2.0;
        roundRectPath(ctx, x, y, w, h, innerR);
        ctx.stroke();
        drawPlushFeltButton(ctx, ox + ow - 16, oy + 16, theme.accentA || '#1D4ED8', 8);
      }
    } else {
      // paper-blue-sketch：纸蓝斜排线影 + 暖米白内衬 + 墨蓝/纸蓝双线手绘抖动圆角框
      drawSketchHatchShadow(ctx, x, y, w, h, r, {
        offsetX: 11,
        offsetY: 12,
        color: 'rgba(1, 56, 196, 0.26)',
        spacing: 9,
        seed,
      });

      // 暖米白衬底留白
      ctx.fillStyle = theme.frameFill;
      roundRectPath(ctx, x - 4, y - 4, w + 8, h + 8, r + 3);
      ctx.fill();

      // 裁切人物画面
      ctx.save();
      roundRectPath(ctx, x + 2, y + 2, w - 4, h - 4, Math.max(4, r - 2));
      ctx.clip();
      if (!drawImageFit(ctx, img, {x: x + 2, y: y + 2, w: w - 4, h: h - 4}, {fit: opts.fit || 'cover', focusX, focusY})) {
        drawPlaceholder(ctx, {x, y, w, h}, theme, label || 'PRESENTER');
      }
      ctx.restore();

      // 外层：品牌纸蓝微偏手绘细线
      const bluePts = buildSketchRoundRectPoints(x - 3, y - 3, w + 6, h + 6, r + 2, {seed: seed + 13, jitter: 1.4, step: 22});
      ctx.strokeStyle = theme.accentA;
      ctx.lineWidth = 2.2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      strokePolylineProgress(ctx, bluePts, 1);

      // 主层：深墨蓝手绘抖动圆角框
      const inkPts = buildSketchRoundRectPoints(x, y, w, h, r, {seed: seed + 29, jitter: 1.2, step: 20});
      ctx.strokeStyle = theme.ink;
      ctx.lineWidth = 3.2;
      strokePolylineProgress(ctx, inkPts, 1);
    }

    // 可选标签（@Jacky 等）
    if (label && String(label).trim()) {
      const text = String(label).trim();
      const fontSize = w < 320 ? 18 : 22;
      ctx.save();
      ctx.font = `700 ${fontSize}px ${theme.fontHand}`;
      const tw = ctx.measureText(text).width;
      const padX = 14;
      const bh = fontSize + 14;
      const bw = tw + padX * 2;
      const bx = x + 14;
      const by = y + h - bh - 12;

      ctx.fillStyle = theme.badgeBg;
      if (theme.id === 'pixel-rpg-quest') {
        ctx.fillStyle = theme.outline || '#141B30';
        ctx.fillRect(Math.round(bx - 3), Math.round(by - 3), Math.round(bw + 6), Math.round(bh + 6));
        ctx.fillStyle = theme.badgeBg;
        ctx.fillRect(Math.round(bx), Math.round(by), Math.round(bw), Math.round(bh));
        ctx.fillStyle = theme.goldDark || '#C48A18';
        ctx.fillRect(Math.round(bx), Math.round(by + bh - 4), Math.round(bw), 4);
      } else if (theme.id === 'little-prince-watercolor') {
        roundRectPath(ctx, bx, by + 8, bw, bh, 12);
        ctx.fillStyle = theme.frameFill || '#F7EEDB';
        ctx.fill();
        ctx.strokeStyle = theme.outline || '#5A4032';
        ctx.lineWidth = 2.0;
        ctx.stroke();
        ctx.fillStyle = theme.ink || '#3B281E';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, bx + padX, by + 8 + bh / 2 + 0.5);
        ctx.restore();
        ctx.restore();
        return;
      } else if (theme.id === 'manga-halftone') {
        ctx.fillStyle = theme.ink || '#111318';
        ctx.fillRect(bx + 4, by + 4, bw, bh);
        ctx.fillStyle = theme.accentB || '#FFD166';
        ctx.fillRect(bx, by, bw, bh);
        ctx.strokeStyle = theme.ink || '#111318';
        ctx.lineWidth = 3.2;
        ctx.strokeRect(bx, by, bw, bh);
        ctx.fillStyle = theme.ink || '#111318';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, bx + padX, by + bh / 2 + 0.5);
        ctx.restore();
        ctx.restore();
        return;
      } else if (theme.id === 'neo-ink-editorial') {
        ctx.fillStyle = 'rgba(250, 247, 240, 0.94)';
        roundRectPath(ctx, bx, by, bw, bh, 3);
        ctx.fill();
        ctx.strokeStyle = 'rgba(31, 30, 28, 0.32)';
        ctx.lineWidth = 1.2;
        roundRectPath(ctx, bx, by, bw, bh, 3);
        ctx.stroke();
        ctx.fillStyle = theme.accentA || '#B83227';
        ctx.fillRect(bx, by, 3.5, bh);
        ctx.fillStyle = theme.ink || '#1F1E1C';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, bx + padX + 2, by + bh / 2 + 0.5);
        ctx.restore();
        ctx.restore();
        return;
      } else if (theme.id === 'clay-miniature') {
        const pillR = Math.round(bh * 0.5);
        ctx.fillStyle = '#8F7960';
        roundRectPath(ctx, bx, by + 3, bw, bh, pillR);
        ctx.fill();
        ctx.fillStyle = theme.badgeBg || '#AD977B';
        roundRectPath(ctx, bx, by, bw, bh, pillR);
        ctx.fill();
        ctx.fillStyle = theme.badgeFg || '#FFFDF8';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, bx + padX, by + bh / 2 + 0.5);
        ctx.restore();
        ctx.restore();
        return;
      } else if (theme.id === 'plush-wool-felt') {
        const pillR = Math.round(bh * 0.5);
        ctx.fillStyle = '#163175';
        roundRectPath(ctx, bx, by + 3, bw, bh, pillR);
        ctx.fill();
        ctx.fillStyle = theme.badgeBg || '#2349A8';
        roundRectPath(ctx, bx, by, bw, bh, pillR);
        ctx.fill();
        ctx.fillStyle = theme.badgeFg || '#FFFDF8';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, bx + padX, by + bh / 2 + 0.5);
        ctx.restore();
        ctx.restore();
        return;
      } else {
        roundRectPath(ctx, bx, by, bw, bh, theme.id === 'surreal-collage' ? 4 : 10);
        ctx.fill();
      }

      ctx.fillStyle = theme.badgeFg;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, bx + padX, by + bh / 2 + 0.5);
      ctx.restore();
    }

    ctx.restore();
  }

  /** 面向对象封装：PresenterCamera */
  class PresenterCamera {
    constructor(tracks = [], opts = {}) {
      this.tracks = Array.isArray(tracks) ? tracks : [];
      this.style = opts.style || 'paper-blue-sketch';
      this.store = opts.store || getDefaultStore();
      this.drawOpts = opts.drawOpts || {};
    }

    eval(t, fmt = 'h') {
      return evalPresenterState(this.tracks, t, fmt);
    }

    stageRect(t, fmt = 'h', opts = {}) {
      return getContentStageRect(fmt, this.eval(t, fmt), opts);
    }

    async loadFrame(t, fmt = 'h') {
      const state = this.eval(t, fmt);
      if (!state.visible || !state.mediaId) return {state, frame: null};
      const frame = await this.store.loadFrame(state.mediaId, state.mediaTime);
      return {state, frame};
    }

    async draw(ctx, t, fmt = 'h', opts = {}) {
      const {state, frame} = await this.loadFrame(t, fmt);
      if (!state.visible) return state;
      drawPresenterWindow(ctx, state, frame && frame.img, opts.style || this.style, {...this.drawOpts, ...opts});
      return state;
    }
  }

  /* ---------------- 7. 真实截图 / 录屏画框 MediaFrame ---------------- */
  /**
   * 纯计算函数：根据画框内部区域 innerRect、图像尺寸与 fit/zoom，计算图像绘制矩形与归一化坐标映射器。
   * zoom: { cx, cy, scale }（cx, cy ∈ [0,1]，scale >= 1）
   */
  function computeMediaTransform(innerRect, imgW, imgH, {fit = 'contain', zoom = null} = {}) {
    const iw = Math.max(1, Number(imgW) || innerRect.w);
    const ih = Math.max(1, Number(imgH) || innerRect.h);
    const baseScale = fit === 'cover'
      ? Math.max(innerRect.w / iw, innerRect.h / ih)
      : Math.min(innerRect.w / iw, innerRect.h / ih);

    const baseW = iw * baseScale;
    const baseH = ih * baseScale;
    const baseX = innerRect.x + (innerRect.w - baseW) / 2;
    const baseY = innerRect.y + (innerRect.h - baseH) / 2;

    const zScale = Math.max(1, Number(zoom && zoom.scale) || 1);
    const cx = clamp(zoom && zoom.cx !== undefined ? Number(zoom.cx) : 0.5, 0, 1);
    const cy = clamp(zoom && zoom.cy !== undefined ? Number(zoom.cy) : 0.5, 0, 1);

    const drawW = baseW * zScale;
    const drawH = baseH * zScale;

    let drawX;
    let drawY;
    if (zScale <= 1.0001) {
      drawX = baseX;
      drawY = baseY;
    } else {
      // 让归一化目标点 (cx, cy) 居中到 innerRect 中心，同时钳制边缘避免留出不自然空边
      const targetX = innerRect.x + innerRect.w / 2 - cx * drawW;
      const targetY = innerRect.y + innerRect.h / 2 - cy * drawH;
      if (drawW >= innerRect.w) {
        drawX = clamp(targetX, innerRect.x + innerRect.w - drawW, innerRect.x);
      } else {
        drawX = innerRect.x + (innerRect.w - drawW) / 2;
      }
      if (drawH >= innerRect.h) {
        drawY = clamp(targetY, innerRect.y + innerRect.h - drawH, innerRect.y);
      } else {
        drawY = innerRect.y + (innerRect.h - drawH) / 2;
      }
    }

    const mapNormRect = (nr) => ({
      x: drawX + Number(nr.x || 0) * drawW,
      y: drawY + Number(nr.y || 0) * drawH,
      w: Number(nr.w || 0) * drawW,
      h: Number(nr.h || 0) * drawH,
    });

    const mapNormPoint = (nx, ny) => ({
      x: drawX + Number(nx || 0) * drawW,
      y: drawY + Number(ny || 0) * drawH,
    });

    return {drawX, drawY, drawW, drawH, scale: zScale, cx, cy, mapNormRect, mapNormPoint};
  }

  /** 生成手绘略超闭合的椭圆点列（模拟马克笔/钢笔圈注）。 */
  function buildSketchCirclePoints(cx, cy, rx, ry, {seed = 53, jitter = 1.6, steps = 42} = {}) {
    const rng = makeRng(seed);
    const pts = [];
    const startAng = -Math.PI * 0.68;
    const totalAng = Math.PI * 2.12;
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const ang = startAng + totalAng * u;
      const wobble = 1 + (rng() - 0.5) * 0.05;
      const taper = i > steps - 4 ? 1 + (i - (steps - 4)) * 0.014 : 1;
      pts.push({
        x: cx + Math.cos(ang) * rx * wobble * taper + (rng() - 0.5) * jitter,
        y: cy + Math.sin(ang) * ry * wobble * taper + (rng() - 0.5) * jitter,
      });
    }
    return pts;
  }

  /** 在目标框周边放置不越界的清晰短标签（2-6 字，480 宽可读）。 */
  function drawCalloutLabel(ctx, box, label, color, theme, bounds, labelPos = 'auto') {
    const text = String(label || '').trim();
    if (!text) return;
    ctx.save();
    const fontSize = bounds.w < 700 ? 22 : 25;
    ctx.font = `700 ${fontSize}px ${theme.fontHand}`;
    const tw = ctx.measureText(text).width;
    const padX = 14;
    const bh = fontSize + 14;
    const bw = tw + padX * 2;
    const margin = 10;

    let lx = box.x + (box.w - bw) / 2;
    let ly;
    if (labelPos === 'bottom') {
      ly = box.y + box.h + margin;
    } else if (labelPos === 'top') {
      ly = box.y - bh - margin;
    } else if (labelPos === 'inside') {
      ly = box.y + 8;
    } else {
      // auto：优先上方，上方空间不够改下方，再不够贴框内顶部
      if (box.y - bh - margin >= bounds.y + 6) ly = box.y - bh - margin;
      else if (box.y + box.h + bh + margin <= bounds.y + bounds.h - 6) ly = box.y + box.h + margin;
      else ly = box.y + 8;
    }
    lx = clamp(lx, bounds.x + 8, Math.max(bounds.x + 8, bounds.x + bounds.w - bw - 8));
    ly = clamp(ly, bounds.y + 6, Math.max(bounds.y + 6, bounds.y + bounds.h - bh - 6));

    // 标签底影与胶囊
    if (theme.id === 'pixel-rpg-quest') {
      ctx.fillStyle = theme.outline || '#141B30';
      ctx.fillRect(Math.round(lx - 3), Math.round(ly - 3), Math.round(bw + 6), Math.round(bh + 6));
      ctx.fillStyle = color;
      ctx.fillRect(Math.round(lx), Math.round(ly), Math.round(bw), Math.round(bh));
      ctx.fillStyle = theme.outline || '#141B30';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, lx + padX, ly + bh / 2 + 0.5);
    } else if (theme.id === 'little-prince-watercolor') {
      ctx.shadowColor = 'rgba(38, 24, 17, 0.24)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 4;
      ctx.fillStyle = theme.frameFill || '#F7EEDB';
      roundRectPath(ctx, lx, ly, bw, bh, 12);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = theme.outline || '#5A4032';
      ctx.lineWidth = 2.0;
      ctx.stroke();
      ctx.fillStyle = theme.ink || '#3B281E';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, lx + padX, ly + bh / 2 + 0.5);
    } else if (theme.id === 'manga-halftone') {
      ctx.fillStyle = theme.ink || '#111318';
      ctx.fillRect(lx + 4, ly + 4, bw, bh);
      ctx.fillStyle = color === theme.accentB ? theme.accentB : (theme.accentA || '#E63946');
      ctx.fillRect(lx, ly, bw, bh);
      ctx.strokeStyle = theme.ink || '#111318';
      ctx.lineWidth = 3.2;
      ctx.strokeRect(lx, ly, bw, bh);
      ctx.fillStyle = color === theme.accentB ? (theme.ink || '#111318') : '#FFFFFF';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, lx + padX, ly + bh / 2 + 0.5);
    } else if (theme.id === 'neo-ink-editorial') {
      ctx.fillStyle = 'rgba(250, 247, 240, 0.96)';
      roundRectPath(ctx, lx, ly, bw, bh, 3);
      ctx.fill();
      ctx.strokeStyle = 'rgba(31, 30, 28, 0.34)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = color || theme.accentA || '#B83227';
      ctx.fillRect(lx, ly, 3.5, bh);
      ctx.fillStyle = theme.ink || '#1F1E1C';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, lx + padX + 2, ly + bh / 2 + 0.5);
    } else {
      ctx.shadowColor = 'rgba(15, 18, 28, 0.22)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 3;
      ctx.fillStyle = color;
      roundRectPath(ctx, lx, ly, bw, bh, theme.id === 'surreal-collage' ? 5 : 10);
      ctx.fill();

      ctx.shadowColor = 'transparent';
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, lx + padX, ly + bh / 2 + 0.5);
    }
    ctx.restore();
  }

  /** 在画框内容裁剪区内叠加 spotlight / box / circle / arrow 标注。 */
  function drawCallouts(ctx, callouts, transform, innerRect, theme) {
    if (!Array.isArray(callouts) || !callouts.length) return;

    // 先处理 spotlight（暗罩放底层，避免压暗后续 box/circle/label）
    const spotlights = callouts.filter((c) => c && c.kind === 'spotlight' && (c.progress ?? 1) > 0.005);
    for (let i = 0; i < spotlights.length; i++) {
      const c = spotlights[i];
      const p = clamp(c.progress ?? 1, 0, 1);
      const box = transform.mapNormRect(c);
      const color = c.color || theme.calloutColor;

      ctx.save();
      ctx.beginPath();
      ctx.rect(innerRect.x, innerRect.y, innerRect.w, innerRect.h);
      addRoundRectSubpath(ctx, box.x, box.y, box.w, box.h, c.radius ?? 10);
      ctx.fillStyle = `rgba(18, 22, 34, ${(0.44 * p).toFixed(3)})`;
      ctx.fill('evenodd');

      // 焦点框描边
      if (theme.id === 'os-pop-collage') {
        drawOsPopFigmaBox(ctx, box.x, box.y, box.w, box.h, {
          color,
          lineWidth: c.lineWidth || 2.6,
          handleR: 5,
          midHandles: false,
          rotateHandle: false,
        });
      } else if (theme.id === 'pixel-rpg-quest') {
        drawPixelRpgCalloutBox(ctx, box.x, box.y, box.w, box.h, {
          color,
          outline: theme.outline,
          unit: Math.max(3, Math.round(c.lineWidth || 4)),
          progress: p,
        });
      } else if (theme.id === 'little-prince-watercolor') {
        drawLittlePrinceCallout(ctx, box, color, theme, p, 241 + i * 19);
      } else if (theme.id === 'manga-halftone') {
        drawMangaCalloutBox(ctx, box, color, theme, p, {withArrow: true});
      } else if (theme.id === 'neo-ink-editorial') {
        drawNeoInkCalloutBox(ctx, box, color, theme, p);
      } else if (theme.id === 'clay-miniature') {
        drawClayCalloutBox(ctx, box, color, theme, p);
      } else if (theme.id === 'plush-wool-felt') {
        drawPlushCalloutBox(ctx, box, color, theme, p);
      } else {
        const pts = buildSketchRoundRectPoints(box.x, box.y, box.w, box.h, c.radius ?? 10, {seed: 211 + i * 17, jitter: 1.2, step: 16});
        ctx.strokeStyle = color;
        ctx.lineWidth = c.lineWidth || 4.2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        strokePolylineProgress(ctx, pts, p);
      }

      if (c.label && p > 0.35) {
        ctx.globalAlpha = clamp((p - 0.35) / 0.4, 0, 1);
        drawCalloutLabel(ctx, box, c.label, color, theme, innerRect, c.labelPos);
      }
      ctx.restore();
    }

    // 再画 box / circle / arrow
    for (let i = 0; i < callouts.length; i++) {
      const c = callouts[i];
      if (!c || c.kind === 'spotlight') continue;
      const p = clamp(c.progress ?? 1, 0, 1);
      if (p <= 0.005) continue;
      const box = transform.mapNormRect(c);
      const color = c.color || theme.calloutColor;
      const lw = c.lineWidth || 4.5;

      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (c.kind === 'circle') {
        const cx = box.x + box.w / 2;
        const cy = box.y + box.h / 2;
        const rx = Math.max(14, box.w * 0.56);
        const ry = Math.max(14, box.h * 0.58);
        const pts = buildSketchCirclePoints(cx, cy, rx, ry, {seed: 317 + i * 23, jitter: 1.5});
        strokePolylineProgress(ctx, pts, p);
      } else if (c.kind === 'arrow') {
        // 从外侧指向目标框中心的手绘弧形箭头
        const tx = box.x + box.w / 2;
        const ty = box.y + box.h / 2;
        const fromPt = (c.fromX !== undefined && c.fromY !== undefined)
          ? transform.mapNormPoint(c.fromX, c.fromY)
          : {x: tx - Math.max(70, box.w * 0.8), y: ty - Math.max(54, box.h * 0.7)};
        const ctrlX = (fromPt.x + tx) / 2 + 18;
        const ctrlY = Math.min(fromPt.y, ty) - 24;
        const pts = [];
        const steps = 20;
        for (let s = 0; s <= steps; s++) {
          const u = s / steps;
          const inv = 1 - u;
          pts.push({
            x: inv * inv * fromPt.x + 2 * inv * u * ctrlX + u * u * tx,
            y: inv * inv * fromPt.y + 2 * inv * u * ctrlY + u * u * ty,
          });
        }
        strokePolylineProgress(ctx, pts, p);
        if (p > 0.75) {
          const last = pts[pts.length - 1];
          const prev = pts[pts.length - 3];
          const ang = Math.atan2(last.y - prev.y, last.x - prev.x);
          const head = 16;
          ctx.beginPath();
          ctx.moveTo(last.x - Math.cos(ang - 0.52) * head, last.y - Math.sin(ang - 0.52) * head);
          ctx.lineTo(last.x, last.y);
          ctx.lineTo(last.x - Math.cos(ang + 0.52) * head, last.y - Math.sin(ang + 0.52) * head);
          ctx.stroke();
        }
      } else if (theme.id === 'os-pop-collage') {
        // os-pop-collage：清爽 Figma 选区标注框（苹果蓝 / 活力橙 + 四角空心圆点句柄）
        const bw = Math.max(4, box.w * p);
        const bh = Math.max(4, box.h * p);
        drawOsPopFigmaBox(ctx, box.x, box.y, bw, bh, {
          color,
          lineWidth: c.lineWidth || 2.6,
          handleR: 5,
          midHandles: false,
          rotateHandle: false,
        });
      } else if (theme.id === 'pixel-rpg-quest') {
        // pixel-rpg-quest：硬边像素框选标注 + 四角高亮像素锚块
        drawPixelRpgCalloutBox(ctx, box.x, box.y, box.w, box.h, {
          color,
          outline: theme.outline,
          unit: Math.max(3, Math.round(c.lineWidth || 4)),
          progress: p,
        });
      } else if (theme.id === 'little-prince-watercolor') {
        drawLittlePrinceCallout(ctx, box, color, theme, p, 433 + i * 17);
      } else if (theme.id === 'manga-halftone') {
        drawMangaCalloutBox(ctx, box, color, theme, p, {withArrow: c.kind !== 'box' ? true : Boolean(c.withArrow)});
      } else if (theme.id === 'neo-ink-editorial') {
        drawNeoInkCalloutBox(ctx, box, color, theme, p);
      } else if (theme.id === 'clay-miniature') {
        drawClayCalloutBox(ctx, box, color, theme, p);
      } else if (theme.id === 'plush-wool-felt') {
        drawPlushCalloutBox(ctx, box, color, theme, p);
      } else {
        // 默认 'box'：手绘圆角框渐进描出（双遍微错手绘笔触）
        const pts = buildSketchRoundRectPoints(box.x, box.y, box.w, box.h, c.radius ?? 10, {seed: 401 + i * 19, jitter: 1.5, step: 16});
        strokePolylineProgress(ctx, pts, p);
        if (p > 0.5) {
          ctx.globalAlpha = 0.45;
          ctx.lineWidth = Math.max(2, lw * 0.55);
          const pts2 = buildSketchRoundRectPoints(box.x + 1.5, box.y + 1.5, box.w - 3, box.h - 3, c.radius ?? 10, {seed: 503 + i * 19, jitter: 1.8, step: 20});
          strokePolylineProgress(ctx, pts2, clamp((p - 0.5) * 2, 0, 1));
          ctx.globalAlpha = 1;
        }
      }

      if (c.label && p > 0.35) {
        ctx.globalAlpha = clamp((p - 0.35) / 0.4, 0, 1);
        drawCalloutLabel(ctx, box, c.label, color, theme, innerRect, c.labelPos);
      }
      ctx.restore();
    }
  }

  /**
   * 渲染真实截图 / 录屏画框（含风格化外框、可选极简纸绘顶栏、平滑局部推镜 zoom 与手绘标注 callouts）。
   */
  function drawMediaFrame(ctx, rect, img, style = 'paper-blue-sketch', opts = {}) {
    if (!ctx || !rect || !(rect.w > 0 && rect.h > 0)) return null;
    const theme = resolveTheme(style);
    const opacity = clamp(opts.opacity ?? 1, 0, 1);
    if (opacity <= 0.005) return null;

    const {x, y, w, h} = rect;
    const isOsPop = theme.id === 'os-pop-collage';
    const isPixelRpg = theme.id === 'pixel-rpg-quest';
    const isLittlePrince = theme.id === 'little-prince-watercolor';
    const isManga = theme.id === 'manga-halftone';
    const isNeoInk = theme.id === 'neo-ink-editorial';
    const isClay = theme.id === 'clay-miniature';
    const isPlush = theme.id === 'plush-wool-felt';
    const isDarkWin = isOsPop && opts.theme === 'dark';
    const radius = opts.radius ?? (isPixelRpg || isManga ? 0 : (isNeoInk ? 4 : (isClay || isPlush ? 20 : (theme.id === 'surreal-collage' ? 6 : (isOsPop ? 20 : 16)))));
    const chrome = opts.chrome === 'none' ? 'none' : 'window';
    const barH = chrome === 'window' ? Math.round(opts.barHeight || (isOsPop || isPixelRpg ? 44 : (isManga ? 42 : (isNeoInk || isClay || isPlush ? 40 : 38)))) : 0;
    const fit = opts.fit === 'cover' ? 'cover' : 'contain';
    const seed = opts.seed ?? 613;

    ctx.save();
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * opacity;

    // 1. 外框底座与风格投影
    let lpMat = null;
    let neoInkMat = null;
    let clayMat = null;
    let plushMat = null;
    if (theme.id === 'retro-papercut') {
      drawPapercutCardBase(ctx, x, y, w, h, radius, theme, 12);
    } else if (theme.id === 'surreal-collage') {
      const pad = 10;
      ctx.save();
      ctx.shadowColor = theme.shadow;
      ctx.shadowBlur = 20;
      ctx.shadowOffsetX = 12;
      ctx.shadowOffsetY = 16;
      ctx.fillStyle = theme.frameFill;
      roundRectPath(ctx, x - pad, y - pad, w + pad * 2, h + pad * 2, 6);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = 'rgba(26, 23, 21, 0.22)';
      ctx.lineWidth = 1.5;
      roundRectPath(ctx, x - pad, y - pad, w + pad * 2, h + pad * 2, 6);
      ctx.stroke();
    } else if (theme.id === 'os-pop-collage') {
      // 现代 macOS/iOS 极简圆角白卡 + 多层扩散投影
      ctx.save();
      ctx.shadowColor = 'rgba(17, 20, 28, 0.14)';
      ctx.shadowBlur = 32;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 16;
      ctx.fillStyle = theme.frameFill;
      roundRectPath(ctx, x, y, w, h, radius);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.shadowColor = 'rgba(17, 20, 28, 0.06)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 4;
      ctx.fillStyle = theme.frameFill;
      roundRectPath(ctx, x, y, w, h, radius);
      ctx.fill();
      ctx.restore();
    } else if (isPixelRpg) {
      drawPixelRpgSteppedBorder(ctx, x, y, w, h, theme, {unit: 4, fill: true, shadow: true, rivets: false});
    } else if (isLittlePrince) {
      lpMat = drawLittlePrinceFrameBase(ctx, x, y, w, h, radius, theme, {pad: 12, bottomExtra: 0, seed});
    } else if (isManga) {
      // manga-halftone：偏移 45° 斜网点硬阴影 + 纯白漫画格底
      drawMangaHalftoneShadow(ctx, x, y, w, h, {offsetX: 12, offsetY: 13, spacing: 8.5, radius: 2.2, color: theme.ink});
      ctx.fillStyle = theme.frameFill || '#FFFFFF';
      ctx.fillRect(x, y, w, h);
    } else if (isNeoInk) {
      // neo-ink-editorial：温润宣纸装裱托底 + 柔和纸影 + 极细双层墨线框
      neoInkMat = drawNeoInkFrameBase(ctx, x, y, w, h, radius, theme, {pad: 12, radius: 4});
      ctx.fillStyle = theme.frameFill || '#FAF7F0';
      roundRectPath(ctx, x, y, w, h, radius);
      ctx.fill();
    } else if (isClay) {
      // clay-miniature：厚实奶油软陶圆角立体相框 + 顶缘高光 + 底部厚唇 + 暖灰落地柔影
      clayMat = drawClayFrameBase(ctx, x, y, w, h, radius, theme, {pad: 14, depth: 10, radius: radius + 10});
      ctx.fillStyle = theme.frameFill || '#FBF7F0';
      roundRectPath(ctx, x, y, w, h, radius);
      ctx.fill();
    } else if (isPlush) {
      // plush-wool-felt：黑褐粗针织毛线边框 + 内层厚实奶油羊毛毡衬框 + 暖电影落地影
      plushMat = drawPlushKnittedFrameBase(ctx, x, y, w, h, radius, theme, {knitW: 14, matW: 12, seed});
      ctx.fillStyle = theme.frameFill || '#F7F1E5';
      roundRectPath(ctx, x, y, w, h, radius);
      ctx.fill();
    } else {
      // paper-blue-sketch
      drawSketchHatchShadow(ctx, x, y, w, h, radius, {
        offsetX: 12,
        offsetY: 13,
        color: 'rgba(1, 56, 196, 0.22)',
        spacing: 10,
        seed,
      });
      ctx.fillStyle = theme.frameFill;
      roundRectPath(ctx, x, y, w, h, radius);
      ctx.fill();
    }

    // 2. 内部裁切：顶栏 + 媒体内容区
    const padIn = isPixelRpg ? 12 : 2;
    const innerRect = {
      x: x + padIn,
      y: y + barH + padIn,
      w: Math.max(1, w - padIn * 2),
      h: Math.max(1, h - barH - padIn * 2),
    };

    ctx.save();
    roundRectPath(ctx, x + padIn, y + padIn, Math.max(1, w - padIn * 2), Math.max(1, h - padIn * 2), Math.max(0, radius - 2));
    ctx.clip();

    // 内衬背景
    ctx.fillStyle = opts.bg || theme.frameFill;
    ctx.fillRect(x, y, w, h);

    // 可选极简顶栏（os-pop-collage 渲染现代 macOS 三圆点窗框；pixel-rpg-quest 渲染 16-bit 像素状态栏）
    if (barH > 0) {
      if (isPixelRpg) {
        ctx.fillStyle = theme.chromeBg;
        ctx.fillRect(x + padIn, y + padIn, Math.max(1, w - padIn * 2), barH);
        const dotY = Math.round(y + padIn + (barH - 12) * 0.5);
        for (let i = 0; i < 3; i++) {
          ctx.fillStyle = theme.dots[i] || theme.accentA;
          ctx.fillRect(Math.round(x + padIn + 14 + i * 20), dotY, 12, 12);
        }
        if (opts.title) {
          ctx.fillStyle = theme.ink;
          ctx.font = `800 19px ${theme.fontUi}`;
          ctx.textAlign = opts.titleAlign === 'left' ? 'left' : 'center';
          ctx.textBaseline = 'middle';
          const tx = opts.titleAlign === 'left' ? (x + padIn + 86) : (x + w / 2);
          ctx.fillText(String(opts.title), tx, y + padIn + barH * 0.5 + 0.5);
        }
        const badgeText = String(opts.badge || 'QUEST SCREEN');
        ctx.font = `800 14px ${theme.fontMono}`;
        const bw = Math.round(ctx.measureText(badgeText).width + 16);
        const bx = Math.round(x + w - padIn - bw - 12);
        const by = Math.round(y + padIn + (barH - 22) * 0.5);
        ctx.fillStyle = theme.accentA;
        ctx.fillRect(bx, by, bw, 22);
        ctx.fillStyle = theme.outline;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badgeText, bx + bw * 0.5, by + 11);

        // 金色像素底分隔线
        ctx.fillStyle = theme.accentA;
        ctx.fillRect(x + padIn, y + padIn + barH - 3, Math.max(1, w - padIn * 2), 3);
      } else if (isManga) {
        // 黑白网点漫画顶栏：暖白纸条 + 左上漫画章节编号签（CH.01）+ 粗黑分隔线
        ctx.fillStyle = theme.chromeBg || '#F6F3EB';
        ctx.fillRect(x, y, w, barH + 2);
        if (opts.title) {
          ctx.fillStyle = theme.ink || '#111318';
          ctx.font = `900 19px ${theme.fontUi}`;
          ctx.textAlign = opts.titleAlign === 'left' ? 'left' : 'center';
          ctx.textBaseline = 'middle';
          const tx = opts.titleAlign === 'left' ? (x + 112) : (x + w / 2);
          ctx.fillText(String(opts.title), tx, y + barH * 0.5 + 1);
        }
        // 右侧红黄双撞色漫画小块
        ctx.fillStyle = theme.accentB || '#FFD166';
        ctx.fillRect(x + w - 58, y + Math.round((barH - 16) * 0.5), 16, 16);
        ctx.strokeStyle = theme.ink || '#111318';
        ctx.lineWidth = 2.2;
        ctx.strokeRect(x + w - 58, y + Math.round((barH - 16) * 0.5), 16, 16);
        ctx.fillStyle = theme.accentA || '#E63946';
        ctx.fillRect(x + w - 34, y + Math.round((barH - 16) * 0.5), 16, 16);
        ctx.strokeRect(x + w - 34, y + Math.round((barH - 16) * 0.5), 16, 16);

        ctx.strokeStyle = theme.ink || '#111318';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(x, y + barH + 1);
        ctx.lineTo(x + w, y + barH + 1);
        ctx.stroke();
      } else if (isNeoInk) {
        // 新中式宣纸顶栏：清雅熟宣底 + 朱砂竖杠 + 宋体题名 + 极细墨线分隔
        ctx.fillStyle = theme.chromeBg || '#F2ECE0';
        ctx.fillRect(x, y, w, barH + 2);
        ctx.fillStyle = theme.accentA || '#B83227';
        ctx.fillRect(x + 16, y + Math.round((barH - 18) * 0.5), 3.5, 18);
        if (opts.title) {
          ctx.fillStyle = theme.ink || '#1F1E1C';
          ctx.font = `700 18px ${theme.fontSerif || theme.fontHand}`;
          ctx.textAlign = opts.titleAlign === 'center' ? 'center' : 'left';
          ctx.textBaseline = 'middle';
          const tx = opts.titleAlign === 'center' ? (x + w * 0.5) : (x + 28);
          ctx.fillText(String(opts.title), tx, y + barH * 0.5 + 1);
        }
        ctx.strokeStyle = 'rgba(31, 30, 28, 0.24)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(x, y + barH + 1);
        ctx.lineTo(x + w, y + barH + 1);
        ctx.stroke();
      } else if (isClay) {
        // 软陶立体顶栏：燕麦奶昔顶带 + 三颗立体小软陶圆豆 + 可可棕圆润标题
        ctx.fillStyle = theme.chromeBg || '#EFE5D5';
        ctx.fillRect(x, y, w, barH + 2);
        const dotY = y + barH * 0.5 + 1;
        const clayDots = [
          [theme.accentA || '#E16A4C', '#B6462B'],
          [theme.accentC || '#F2C258', '#C69228'],
          [theme.accentB || '#9BB08B', '#779067'],
        ];
        clayDots.forEach(([col, lip], di) => {
          drawClayCornerButton(ctx, x + 22 + di * 22, dotY, col, lip, 6);
        });
        if (opts.title) {
          ctx.fillStyle = theme.ink || '#3A3028';
          ctx.font = `700 18px ${theme.fontUi}`;
          ctx.textAlign = opts.titleAlign === 'center' ? 'center' : 'left';
          ctx.textBaseline = 'middle';
          const tx = opts.titleAlign === 'center' ? (x + w * 0.5) : (x + 92);
          ctx.fillText(String(opts.title), tx, dotY);
        }
        ctx.fillStyle = 'rgba(173, 151, 123, 0.22)';
        ctx.fillRect(x, y + barH, w, 2);
      } else if (isPlush) {
        // 羊毛毡顶栏：暖燕麦毛毡条 + 3 颗毛毡钮扣（钴蓝/焦糖/炭灰）+ 可可棕标题
        ctx.fillStyle = theme.chromeBg || '#EDE2CF';
        ctx.fillRect(x, y, w, barH + 2);
        const dotY = y + barH * 0.5 + 1;
        const plushDots = [theme.accentA || '#1D4ED8', theme.accentB || '#C4925E', theme.accentC || '#5A5754'];
        plushDots.forEach((col, di) => {
          drawPlushFeltButton(ctx, x + 22 + di * 22, dotY, col, 6.2);
        });
        if (opts.title) {
          ctx.fillStyle = theme.ink || '#2B1F19';
          ctx.font = `700 18px ${theme.fontUi}`;
          ctx.textAlign = opts.titleAlign === 'center' ? 'center' : 'left';
          ctx.textBaseline = 'middle';
          const tx = opts.titleAlign === 'center' ? (x + w * 0.5) : (x + 92);
          ctx.fillText(String(opts.title), tx, dotY);
        }
        ctx.save();
        ctx.strokeStyle = 'rgba(197, 179, 152, 0.72)';
        ctx.lineWidth = 1.8;
        if (typeof ctx.setLineDash === 'function') ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.moveTo(x + 6, y + barH);
        ctx.lineTo(x + w - 6, y + barH);
        ctx.stroke();
        if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
        ctx.restore();
      } else {
        ctx.fillStyle = isDarkWin ? '#252E42' : theme.chromeBg;
        ctx.fillRect(x, y, w, barH + 2);

        // 3 颗对应风格色点（os-pop-collage 为红/黄/绿 macOS 交通灯）
        const dotY = y + barH / 2 + 1;
        const dotR = isOsPop ? 6.5 : 5.5;
        const dotStep = isOsPop ? 22 : 20;
        for (let i = 0; i < 3; i++) {
          const dx = x + 22 + i * dotStep;
          ctx.beginPath();
          ctx.arc(dx, dotY, dotR, 0, Math.PI * 2);
          ctx.fillStyle = theme.dots[i] || theme.accentA;
          ctx.fill();
          if (theme.id === 'paper-blue-sketch') {
            ctx.strokeStyle = theme.ink;
            ctx.lineWidth = 1.2;
            ctx.stroke();
          } else if (isOsPop) {
            ctx.strokeStyle = 'rgba(0, 0, 0, 0.14)';
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        }

        // 顶栏可选短标题
        if (opts.title) {
          ctx.fillStyle = isDarkWin ? 'rgba(235, 242, 255, 0.88)' : theme.ink;
          ctx.font = `600 ${isOsPop ? 18 : 17}px ${theme.fontUi}`;
          ctx.textAlign = opts.titleAlign === 'left' ? 'left' : 'center';
          ctx.textBaseline = 'middle';
          const tx = opts.titleAlign === 'left' ? (x + 22 + dotStep * 2 + 22) : (x + w / 2);
          ctx.fillText(String(opts.title), tx, dotY + 0.5);
        }

        // 顶栏底部分隔线
        ctx.strokeStyle = theme.id === 'paper-blue-sketch'
          ? 'rgba(21, 25, 45, 0.32)'
          : (isOsPop
            ? (isDarkWin ? 'rgba(255, 255, 255, 0.10)' : 'rgba(28, 35, 51, 0.09)')
            : 'rgba(42, 30, 23, 0.18)');
        ctx.lineWidth = isOsPop ? 1.2 : 1.6;
        ctx.beginPath();
        ctx.moveTo(x, y + barH + 2);
        ctx.lineTo(x + w, y + barH + 2);
        ctx.stroke();
      }
    }

    // 媒体内容绘制（独立裁剪到 innerRect，防止 zoom 溢出到顶栏）
    let transform = null;
    ctx.save();
    ctx.beginPath();
    ctx.rect(innerRect.x, innerRect.y, innerRect.w, innerRect.h);
    ctx.clip();

    const iw = (img && (img.naturalWidth || img.width)) || 0;
    const ih = (img && (img.naturalHeight || img.height)) || 0;
    if (img && iw > 0 && ih > 0) {
      transform = computeMediaTransform(innerRect, iw, ih, {fit, zoom: opts.zoom});
      ctx.drawImage(img, transform.drawX, transform.drawY, transform.drawW, transform.drawH);
    } else {
      transform = computeMediaTransform(innerRect, innerRect.w, innerRect.h, {fit, zoom: opts.zoom});
      drawPlaceholder(ctx, innerRect, theme, opts.title || 'SCREEN MEDIA');
    }

    // 标注叠加（在 innerRect 裁剪内，确保绝不越出画框）
    if (Array.isArray(opts.callouts) && opts.callouts.length) {
      drawCallouts(ctx, opts.callouts, transform, innerRect, theme);
    }

    ctx.restore(); // innerRect clip
    ctx.restore(); // frame clip

    // 3. 外层手绘描边或胶带收尾
    if (theme.id === 'paper-blue-sketch') {
      const bluePts = buildSketchRoundRectPoints(x - 2.5, y - 2.5, w + 5, h + 5, radius + 2, {seed: seed + 5, jitter: 1.2, step: 26});
      ctx.strokeStyle = 'rgba(1, 56, 196, 0.72)';
      ctx.lineWidth = 1.8;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      strokePolylineProgress(ctx, bluePts, 1);

      const inkPts = buildSketchRoundRectPoints(x, y, w, h, radius, {seed: seed + 17, jitter: 1.1, step: 24});
      ctx.strokeStyle = theme.ink;
      ctx.lineWidth = 3.0;
      strokePolylineProgress(ctx, inkPts, 1);
    } else if (theme.id === 'retro-papercut') {
      ctx.strokeStyle = 'rgba(42, 30, 23, 0.24)';
      ctx.lineWidth = 1.5;
      roundRectPath(ctx, x, y, w, h, radius);
      ctx.stroke();
    } else if (theme.id === 'surreal-collage') {
      ctx.strokeStyle = 'rgba(26, 23, 21, 0.26)';
      ctx.lineWidth = 1.3;
      roundRectPath(ctx, x, y, w, h, radius);
      ctx.stroke();
      const tapeW = clamp(w * 0.16, 76, 132);
      drawCollageTape(ctx, x + 28, y - 4, tapeW, 24, -0.26, theme, seed + 31);
      drawCollageTape(ctx, x + w - 28, y - 4, tapeW, 24, 0.24, theme, seed + 37);
    } else if (theme.id === 'os-pop-collage') {
      ctx.strokeStyle = isDarkWin ? 'rgba(255, 255, 255, 0.16)' : 'rgba(196, 204, 220, 0.92)';
      ctx.lineWidth = 1.5;
      roundRectPath(ctx, x, y, w, h, radius);
      ctx.stroke();
      // 可选现代苹果蓝 / 活力橙选区标注外框（默认开启以保持 Figma 选框识别度，设 selectionBox: false 可呈现纯 macOS 窗口）
      if (opts.selectionBox !== false) {
        const selColor = opts.selectionColor || (opts.accent === 'B' ? theme.accentB : theme.accentA);
        drawOsPopFigmaBox(ctx, x - 5, y - 5, w + 10, h + 10, {
          color: selColor,
          lineWidth: 1.8,
          handleR: 5,
          midHandles: true,
          rotateHandle: false,
        });
      }
    } else if (isPixelRpg) {
      drawPixelRpgSteppedBorder(ctx, x, y, w, h, theme, {unit: 4, fill: false, shadow: false, rivets: true});
    } else if (isLittlePrince) {
      const innerPts = buildSketchRoundRectPoints(x, y, w, h, radius, {seed: seed + 23, jitter: 0.9, step: 24});
      ctx.strokeStyle = theme.outline || '#5A4032';
      ctx.lineWidth = 2.0;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      strokePolylineProgress(ctx, innerPts, 1);
      if (lpMat) drawLittlePrinceCornerAccents(ctx, lpMat, theme, seed + 41);
    } else if (isManga) {
      // 粗黑 5px 漫画分镜外框 + 左上角漫画章节签（CH.01）
      ctx.strokeStyle = theme.ink || '#111318';
      ctx.lineWidth = 5;
      ctx.strokeRect(x, y, w, h);
      drawMangaChapterBadge(ctx, x - 4, y - 10, opts.chapter || 'CH.01', theme, opts.chapterAccent || theme.accentA);
    } else if (isNeoInk) {
      // 内框极细墨线收边 + 右下/左上朱砂小印角标
      ctx.strokeStyle = 'rgba(31, 30, 28, 0.30)';
      ctx.lineWidth = 1.25;
      roundRectPath(ctx, x, y, w, h, radius);
      ctx.stroke();
      const sealPos = opts.sealPos || 'br';
      const sealAnchorX = sealPos === 'tl' ? ((neoInkMat ? neoInkMat.x : x) + 18) : ((neoInkMat ? neoInkMat.x + neoInkMat.w : x + w) - 18);
      const sealAnchorY = sealPos === 'tl' ? ((neoInkMat ? neoInkMat.y : y) + 18) : ((neoInkMat ? neoInkMat.y + neoInkMat.h : y + h) - 18);
      drawNeoInkMiniSeal(ctx, sealAnchorX, sealAnchorY, opts.sealText || '观', theme, 30);
    } else if (isClay) {
      // 柔和软陶内槽收口 + 四角鼠尾草绿 / 陶土橙软陶圆扣点缀
      ctx.strokeStyle = 'rgba(196, 179, 155, 0.62)';
      ctx.lineWidth = 2.0;
      roundRectPath(ctx, x, y, w, h, radius);
      ctx.stroke();
      if (clayMat) {
        drawClayCornerButton(ctx, clayMat.x + 14, clayMat.y + 14, theme.accentB || '#9BB08B', '#779067', 8.5);
        drawClayCornerButton(ctx, clayMat.x + clayMat.w - 14, clayMat.y + clayMat.h - 14, theme.accentA || '#E16A4C', '#B6462B', 8.5);
      }
    } else if (isPlush) {
      // 内视窗柔和毛毡收边 + 角落钴蓝小毛毡扣点睛
      ctx.strokeStyle = 'rgba(74, 55, 43, 0.34)';
      ctx.lineWidth = 2.0;
      roundRectPath(ctx, x, y, w, h, radius);
      ctx.stroke();
      if (plushMat) {
        drawPlushFeltButton(ctx, plushMat.mx + 12, plushMat.my + 12, theme.accentA || '#1D4ED8', 8.5);
        drawPlushFeltButton(ctx, plushMat.mx + plushMat.mw - 12, plushMat.my + plushMat.mh - 12, theme.accentB || '#C4925E', 8.0);
      }
    }

    ctx.restore();
    return {innerRect, transform};
  }

  /** 面向对象封装：MediaFrame */
  class MediaFrame {
    constructor(opts = {}) {
      this.mediaId = opts.mediaId || null;
      this.style = opts.style || 'paper-blue-sketch';
      this.store = opts.store || getDefaultStore();
      this.defaultOpts = opts;
    }

    async loadFrame(localTimeSec = 0, mediaId = this.mediaId) {
      if (!mediaId) return null;
      return this.store.loadFrame(mediaId, localTimeSec);
    }

    async draw(ctx, rect, localTimeSec = 0, opts = {}) {
      const mediaId = opts.mediaId || this.mediaId;
      const frame = mediaId ? await this.store.loadFrame(mediaId, localTimeSec) : null;
      return drawMediaFrame(
        ctx,
        rect,
        frame && frame.img,
        opts.style || this.style,
        {...this.defaultOpts, ...opts},
      );
    }
  }

  const api = {
    DEFAULT_FPS,
    DEFAULT_TRANS_DUR,
    STYLE_THEMES,
    PRESENTER_PRESETS,
    resolveFormat,
    easeInOutCubic,
    formatFrameFilename,
    frameIndexForTime,
    MediaStore,
    getDefaultStore,
    setManifest,
    getManifest,
    resolvePresenterRect,
    evalPresenterState,
    getContentStageRect,
    getPresenterSafeZones,
    checkPresenterTrackAlignment,
    drawPresenterWindow,
    PresenterCamera,
    computeMediaTransform,
    drawMediaFrame,
    MediaFrame,
  };

  if (typeof module !== 'undefined' && module.exports) {
    // 显式具名导出字面量，供 Node 22 ESM named import 与 CJS require 同时静态识别
    module.exports = {
      DEFAULT_FPS,
      DEFAULT_TRANS_DUR,
      STYLE_THEMES,
      PRESENTER_PRESETS,
      resolveFormat,
      easeInOutCubic,
      formatFrameFilename,
      frameIndexForTime,
      MediaStore,
      getDefaultStore,
      setManifest,
      getManifest,
      resolvePresenterRect,
      evalPresenterState,
      getContentStageRect,
      getPresenterSafeZones,
      checkPresenterTrackAlignment,
      drawPresenterWindow,
      PresenterCamera,
      computeMediaTransform,
      drawMediaFrame,
      MediaFrame,
    };
  }
  if (root) {
    root.JACKY_HYBRID_MEDIA = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
