/* 全画布画幅浏览器共享模块（library/styles/_shared/format.js，由 export-tier.mjs 按授权画幅生成） */
(function (root) {
  'use strict';

  const DEFAULT_RATIO = "h";
  const RATIO_ALIASES = Object.freeze({
  "h": "h",
  "16:9": "h",
  "16x9": "h",
  "16_9": "h"
});
  const FORMAT_PRESETS = Object.freeze({
  "h": {
    "id": "h",
    "alias": "16:9",
    "label": "16:9 横版",
    "orientation": "landscape",
    "w": 1920,
    "h": 1080,
    "subTop": 908,
    "subH": 172,
    "safe": {
      "x": 80,
      "y": 56,
      "w": 1760,
      "h": 832
    },
    "focal": {
      "x": 960,
      "y": 455
    },
    "maxSubChars": 18
  }
});

  function resolveRatio(input) {
    if (input === undefined || input === null || input === '') return DEFAULT_RATIO;
    const key = String(input).trim().toLowerCase();
    const hit = RATIO_ALIASES[key];
    if (!hit) {
      throw new Error(`当前版本不支持画幅 "${input}"，可选：h (16:9)`);
    }
    return hit;
  }

  function getFormatPreset(input) {
    return FORMAT_PRESETS[resolveRatio(input)];
  }

  function resolvePageFormat(opts = {}) {
    let raw = opts.ratio;
    if (!raw && typeof location !== 'undefined' && location && typeof location.search === 'string') {
      const params = new URLSearchParams(location.search);
      const q = params.get('ratio');
      if (q) raw = q;
    }
    if (!raw && root && root.TL && root.TL.ratio) raw = root.TL.ratio;
    if (!raw && root && root.RATIO) raw = root.RATIO;
    return getFormatPreset(raw || DEFAULT_RATIO);
  }

  function applyPageFormat(presetInput, canvasEl) {
    const preset = typeof presetInput === 'string' || !presetInput
      ? getFormatPreset(presetInput)
      : presetInput;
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
      s.setProperty('--safe-x', `${preset.safe.x}px`);
      s.setProperty('--safe-y', `${preset.safe.y}px`);
      s.setProperty('--safe-w', `${preset.safe.w}px`);
      s.setProperty('--safe-h', `${preset.safe.h}px`);
      if (document.body) {
        document.body.dataset.ratio = preset.id;
      }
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
          canvasEl.style.transform = '';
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

  const api = {
    DEFAULT_RATIO,
    RATIO_ALIASES,
    FORMAT_PRESETS,
    resolveRatio,
    getFormatPreset,
    resolvePageFormat,
    applyPageFormat,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.JACKY_FORMAT = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
