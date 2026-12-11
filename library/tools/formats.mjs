import fs from 'node:fs';

// 画幅几何：build.mjs 和 board.mjs、测试共用这一份，别在别处抄数字。
// 标准横版画幅几何定义（16:9 / 4:3）。
// 竖版 v 暂不支持（2026-11-15 定：先把横版 16:9 / 4:3 做扎实）。
export const FORMATS = {
  h: {
    canvas: {w: 1920, h: 1080},
    window: {x: 56, y: 44, w: 1808, h: 992},
    presenter: {w: 500, h: 648},
    art: {withPresenter: {x: 110, y: 240, w: 1110, h: 630}, full: {x: 110, y: 240, w: 1700, h: 630}, screen: {x: 110, y: 200, w: 1340, h: 694}},
  },
  h43: {
    canvas: {w: 1440, h: 1080},
    window: {x: 56, y: 44, w: 1328, h: 992},
    presenter: {w: 420, h: 544},
    art: {withPresenter: {x: 110, y: 240, w: 700, h: 630}, full: {x: 110, y: 240, w: 1220, h: 630}, screen: {x: 110, y: 200, w: 860, h: 694}},
  },
};

/** 人像窗六种形态名（单一来源）。 */
export const DOCK_STATE_NAMES = ['side', 'big', 'circle', 'corner', 'bottom', 'hidden'];

/** 白窗局部坐标下的固定禁区（顶栏线、左上段落标签、字幕条），安全检查与测试共用这一份。 */
export const FIXED_ZONES = {
  h: {
    topbar: {x: 0, y: 0, w: 1808, h: 68},
    tag: {x: 64, y: 92, w: 420, h: 64},
    caption: {x: (1808 - 1500) / 2, y: 902 - 44, w: 1500, h: 80},
  },
  h43: {
    topbar: {x: 0, y: 0, w: 1328, h: 68},
    tag: {x: 64, y: 92, w: 420, h: 64},
    caption: {x: (1328 - 1140) / 2, y: 902 - 44, w: 1140, h: 80},
  },
};

/**
 * 人像窗形态版式表（白窗局部坐标，唯一坐标来源）：
 * - side 与原有 .presenter 逐像素一致（16:9 1240,124 500×648；4:3 848,124 420×544）
 * - big / circle / corner / bottom 均避开顶栏线(y<=68)、左上标签(x:64..484,y:92..156)、字幕条(y>=858)
 */
export const DOCK_STATES = {
  h: {
    side:   {x: 1240, y: 124, w: 500, h: 648, r: 90,  rot: 1.2, matPad: 12, matR: 102, nameTopOffset: 28},
    big:    {x: 1128, y: 94,  w: 620, h: 740, r: 96,  rot: 0.8, matPad: 14, matR: 110, nameTopOffset: 28},
    circle: {x: 1554, y: 96,  w: 200, h: 200, r: 100, rot: 0,   matPad: 8,  matR: 108, nameTopOffset: 16},
    corner: {x: 1477, y: 524, w: 250, h: 324, r: 45,  rot: -2,  matPad: 8,  matR: 53,  nameTopOffset: 24},
    bottom: {x: 784,  y: 676, w: 240, h: 170, r: 28,  rot: 0,   matPad: 8,  matR: 36,  nameTopOffset: 20},
    hidden: {x: 1554, y: 96,  w: 200, h: 200, r: 100, rot: 0,   matPad: 8,  matR: 108, nameTopOffset: 16, opacity: 0, scale: 0.2},
  },
  h43: {
    side:   {x: 848,  y: 124, w: 420, h: 544, r: 76,  rot: 1.2, matPad: 12, matR: 86,  nameTopOffset: 24},
    big:    {x: 768,  y: 96,  w: 504, h: 650, r: 84,  rot: 0.8, matPad: 12, matR: 96,  nameTopOffset: 24},
    circle: {x: 1096, y: 96,  w: 184, h: 184, r: 92,  rot: 0,   matPad: 8,  matR: 100, nameTopOffset: 16},
    corner: {x: 1065, y: 472, w: 210, h: 272, r: 38,  rot: -2,  matPad: 8,  matR: 46,  nameTopOffset: 22},
    bottom: {x: 554,  y: 682, w: 220, h: 164, r: 26,  rot: 0,   matPad: 8,  matR: 34,  nameTopOffset: 20},
    hidden: {x: 1096, y: 96,  w: 184, h: 184, r: 92,  rot: 0,   matPad: 8,  matR: 100, nameTopOffset: 16, opacity: 0, scale: 0.2},
  },
};

/** 读取指定画幅的形态版式表；设置环境变量 HF_DOCK_STATES_PATH 时从临时 JSON 加载（用于单测验证单一来源）。 */
export function getDockStates(format = 'h', overridePath = process.env.HF_DOCK_STATES_PATH || null) {
  const base = DOCK_STATES[format] || DOCK_STATES.h;
  if (!overridePath) return JSON.parse(JSON.stringify(base));
  const raw = JSON.parse(fs.readFileSync(overridePath, 'utf8'));
  const table = raw[format] || raw;
  const merged = JSON.parse(JSON.stringify(base));
  for (const k of DOCK_STATE_NAMES) {
    if (table[k] && typeof table[k] === 'object') {
      merged[k] = {...merged[k], ...table[k]};
    }
  }
  return merged;
}

/** 录屏画框四周留给纸垫和错位影的像素（build 画框时用）。 */
export const SCREEN_PAD = 24;
/** 最大的录屏画框（贴满 art.screen 去掉纸垫）对应的录屏尺寸，取偶数。录屏按这个比例录，画框就和九宫格里的占位一样大。 */
export const screenVideoSize = (format) => {
  const a = FORMATS[format].art.screen;
  const even = (n) => Math.floor(n / 2) * 2;
  return {w: even(a.w - SCREEN_PAD * 2), h: even(a.h - SCREEN_PAD * 2)};
};
