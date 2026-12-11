// 全画布画幅统一预设（Node ESM，由 export-tier.mjs 按当前版本授权画幅生成）

export const DEFAULT_RATIO = "h";

export const RATIO_ALIASES = Object.freeze({
  "h": "h",
  "16:9": "h",
  "16x9": "h",
  "16_9": "h"
});

export const FORMAT_PRESETS = Object.freeze({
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

export const RATIO_IDS = Object.freeze(["h"]);

export function resolveRatio(input) {
  if (input === undefined || input === null || input === '') return DEFAULT_RATIO;
  const key = String(input).trim().toLowerCase();
  const hit = RATIO_ALIASES[key];
  if (!hit) {
    throw new Error(`当前版本不支持画幅 "${input}"，可选：h (16:9)`);
  }
  return hit;
}

export function getFormatPreset(input) {
  return FORMAT_PRESETS[resolveRatio(input)];
}

export function detectPresetBySize(width, height) {
  const w = Number(width);
  const h = Number(height);
  if (!(w > 0 && h > 0)) return null;
  for (const id of RATIO_IDS) {
    const p = FORMAT_PRESETS[id];
    if (p.w === w && p.h === h) return p;
  }
  return null;
}

export function defaultSubtitleHeightForSize(width, height, fallback1080Sub = 172) {
  const preset = detectPresetBySize(width, height);
  if (preset) return preset.subH;
  const w = Number(width) || 1920;
  const h = Number(height) || 1080;
  if (h > w) return Math.round((204 * h) / 1440);
  return Math.round((fallback1080Sub * h) / 1080);
}
