# 混合实拍接入指南（人物口播动态运镜窗 + 真实截图/录屏）

本文档说明如何在 3 套全画布风格（`paper-blue-sketch` / `retro-papercut` / `surreal-collage`）× 3 种画幅（`h` 16:9 / `h43` 4:3 / `v34` 3:4）中原生混排**人物口播动态运镜窗（`PresenterCamera`）**与**真实截图/录屏画框（`MediaFrame`）**，并保持 100% 跨序确定性。

---

## 一、核心原理：为什么不用原生 `<video>` 直接 seek？

无头 Chrome 逐帧截屏时，原生 `<video>` 的 `currentTime` 定位是异步的，容易产生黑帧、滞后 1–3 帧和跨序像素漂移。本套混合媒体管线改用**确定性抽帧缓存 + 异步解码同步渲染**：

1. **媒体预准备（`library/tools/media-prep.mjs`）**：渲染前自动读取页面 `window.TL.media`（或 CLI `--media <media.json>`），调用 `ffmpeg` 将视频按目标 `fps` 确定性抽帧为 `f_000001.jpg ...` 存入 `<项目>/.media-cache/<id>-<hash>/`（命中源文件 `size + mtimeMs + 参数` 哈希时秒过不重抽）。
2. **清单注入（`render-papercut.mjs`）**：在 `--stills`、`--check-determinism` 与成片 MP4 三条渲染路径上统一注入 `window.__MEDIA_MANIFEST__` 并触发首帧预加载。
3. **精确帧同步绘制（`library/styles/_shared/hybrid-media.js`）**：页面定义 `async function seek(t)`，通过 `MediaStore.loadFrame(id, localSec)` 等待精确帧 `img.decode()` 完成后再画到 Canvas；`render-papercut.mjs` 会 `await window.seek(t)` 后再截屏，确保 `--check-determinism` 3/3 逐像素一致。

---

## 二、复用既有素材工具（零重复造轮子）

1. **真人原声 + 逐字时间对齐**：
   ```sh
   node "$SK/library/tools/talk/ingest.mjs" "<口播.mp4>" "<逐字稿.txt>" "<项目目录>"
   ```
   产出 `<项目>/asr/a.wav`（供 `--audio` 混音）、`words.json`、`captions.json`（填入 `TL.words` / `TL.cues`）。
2. **人物空镜切分与裁切坐标**：
   ```sh
   node "$SK/library/tools/talk/shots.mjs" "<人物视频.mp4>" "<项目目录>"
   ```
   生成的 `crop: {x, y, w, h}` 与 `shots[].start/end` 可直接写进 `TL.media` 的 `crop`、`trimStart`、`trimEnd`（或在 `PresenterCamera` 轨道里写 `mediaStart`）。

---

## 三、在页面中声明媒体与运镜

### 1. HTML 引入脚本

将 `library/styles/_shared/hybrid-media.js`（及 `format.js`）拷入项目目录或用相对路径引入：

```html
<script src="engine.js"></script>
<script src="hybrid-media.js"></script>
```

### 2. 在 `window.TL.media` 中声明素材

```js
window.TL = {
  style: 'paper-blue-sketch', // 或 'retro-papercut' / 'surreal-collage'
  ratio: 'h',                 // 'h' | 'h43' | 'v34'
  duration: 12.0,
  media: [
    {
      id: 'presenter',
      type: 'video',
      src: 'input/presenter.mp4', // 相对 index.html 目录解析
      fps: 30,                    // retro-papercut 可设为 15 匹配定格节奏
      // 可选：复用 talk/shots.mjs 产出的裁切与裁段
      // crop: { x: 420, y: 0, w: 834, h: 1080 },
      // trimStart: 0, trimEnd: 12,
      loop: false,
      maxWidth: 960,              // 默认 1280，控制缓存体积
    },
    {
      id: 'demo_screen',
      type: 'video',
      src: 'input/screen-demo.mp4',
      fps: 30,
      loop: false,
      maxWidth: 1280,
    },
    {
      id: 'ui_shot',
      type: 'image',
      src: 'input/screenshot.png',
    },
  ],
  sfx: [/* ... */],
  cues: [/* ... */],
};
```

> 也可将上述数组保存为独立的 `media.json`，渲染时传 `--media media.json` 覆盖或补充 `TL.media`。

### 3. 人物口播动态运镜窗（`PresenterCamera`）

支持 4 种模式并在切换时按 `easeInOutCubic`（默认 `0.55s`）连续插值位置、尺寸、圆角与透明度：

| 模式 | 典型场景 | 16:9 (`h`) | 4:3 (`h43`) | 3:4 (`v34`) |
|---|---|---|---|---|
| `hero` | 开场/总结金句大窗 | 居中大窗 `660×740` | 居中 `560×680` | 居中 `680×760` |
| `side` | 常规知识讲解配图解 | 右侧 `608×748`（约占内容宽 34.5%） | 右侧 `468×688`（35.7%） | 上方 `620×432`（支持 `anchor: 'bottom'`） |
| `pip` | 演示真实录屏/复杂图解退让角落 | 右下 `396×336`（22.5%，距字幕带 ≥28px） | 右下 `312×272`（23.8%） | 右下 `248×264`（25.6%，距字幕带 ≥32px） |
| `hidden` | 芽仔演隐喻 / 全画布图解 | 原地微缩淡出至 `opacity = 0` | 同左 | 同左 |

- `anchor` 可选：`hero` 支持 `'center'|'left'|'right'`；`side` 横版支持 `'right'|'left'`，竖版支持 `'top'|'bottom'|'right'|'left'`；`pip` 支持 `'br'|'bl'|'tr'|'tl'`。
- `mediaStart`：省略时自动与主时间轴 `t` 唇音同步；显式传数字（如 `shots.mjs` 的 `shot.start`）则按 `mediaStart + (t - track.at)` 播放片段。
- 配合 `getContentStageRect(preset, camState)` 自动拿到避开人物窗后的主内容安全区；静态/分镜阶段直接调 `getPresenterSafeZones(mode, anchor, preset)`（`format.js` 亦透传）获取 `{ mainStage, presenterRect, subtitleBand, avoidRects }`，彻底告别硬编码猜坐标。
- `side ↔ pip` 边界对齐：人物窗在 `side` 与 `pip` 间切换时，时间戳须与微镜边界对齐（偏差 ≤ 0.35s），可用 `checkPresenterTrackAlignment(TL.presenterTracks, TL.shots, { tolerance: 0.35 })` 自动检测冲突并给出建议对齐点。

### 4. 真实截图 / 录屏画框（`MediaFrame`）

`drawMediaFrame(ctx, rect, img, style, opts)` 支持：
- `fit`: `'contain'`（默认，软件界面不裁边）或 `'cover'`；
- `chrome`: `'window'`（默认，极简风格化纸绘顶栏 + 3 色点 + `title`）或 `'none'`（干净无顶栏）；
- `zoom`: `{ cx, cy, scale }`（归一化坐标 `0..1`，`scale >= 1`，平滑推近关键按钮并自动钳制边缘不露白边）；
- `callouts`: `[{ x, y, w, h, kind: 'spotlight'|'box'|'circle'|'arrow', color?, label?, progress?, labelPos? }]`（坐标为原图归一化 `0..1`，自动跟随 `zoom` 同步变换，标签自动避界）。

### 5. `async window.seek(t)` 标准骨架

```js
const HM = window.JACKY_HYBRID_MEDIA;
const store = HM.getDefaultStore();

const presenterTracks = [
  { at: 0.0,  mode: 'side',   mediaId: 'presenter', label: '@Jacky' },
  { at: 3.5,  mode: 'pip',    anchor: 'br', transDur: 0.55 },
  { at: 8.0,  mode: 'hidden', transDur: 0.45 },
  { at: 10.2, mode: 'side',   transDur: 0.55 },
];
const cam = new HM.PresenterCamera(presenterTracks, { style: TL.style, store });

window.seek = async function (t) {
  // 1. 先异步解码本帧需要的视频/图片帧（严格确定性）
  const pState = cam.eval(t, PRESET);
  const stageRect = HM.getContentStageRect(PRESET, pState);
  const needScreen = t >= 3.3 && t <= 8.2;

  const [pFrame, sFrame] = await Promise.all([
    pState.visible && pState.mediaId ? store.loadFrame(pState.mediaId, pState.mediaTime) : null,
    needScreen ? store.loadFrame('demo_screen', Math.max(0, t - 3.5)) : null,
  ]);

  // 2. 全量复位 Canvas 并绘制底纸 + 场景主舞台（利用 stageRect 避开人物窗）
  stage.resetCtx();
  drawBackground(ctx, t);

  if (needScreen && sFrame) {
    const zoomP = HM.easeInOutCubic((t - 4.4) / 0.8);
    HM.drawMediaFrame(ctx, screenRect, sFrame.img, TL.style, {
      title: '工作台 · 实时录屏',
      fit: 'contain',
      zoom: { cx: 0.68, cy: 0.42, scale: 1 + 0.65 * zoomP },
      callouts: [
        { x: 0.52, y: 0.30, w: 0.34, h: 0.24, kind: 'spotlight', label: '一键生成', progress: zoomP },
      ],
    });
  }

  // 3. 在主内容之上、字幕带之下绘制人物口播窗
  if (pState.visible) {
    HM.drawPresenterWindow(ctx, pState, pFrame && pFrame.img, TL.style);
  }

  // 4. 绘制字幕带（人物窗严格位于 SUB_TOP 之上，绝不压字幕）
  drawSubtitle(ctx, t);
};
```

---

## 四、渲染、确定性校验与独立预处理命令

所有既有命令无缝兼容，无需额外步骤（`render-papercut.mjs` 会自动触发抽帧与注入）：

```sh
# 1) 静帧 + 480 宽检查图（横版 / 竖版均可）
node "$SK/library/tools/render-papercut.mjs" "<项目>/index.html" --ratio h --stills 1.5,5.6,9.0,11.2 --outdir "<项目>/review/stills"

# 2) 跨序确定性校验（必须 3/3 PASS）
node "$SK/library/tools/render-papercut.mjs" "<项目>/index.html" --ratio h --check-determinism
node "$SK/library/tools/render-papercut.mjs" "<项目>/index.html" --ratio v34 --check-determinism

# 3) 成片渲染（自动复用 .media-cache/ 缓存，二次渲染秒过不重抽）
node "$SK/library/tools/render-papercut.mjs" "<项目>/index.html" --ratio h --audio "<音频.wav>" --format jpeg -o "<项目>/out/video-h.mp4"

# 可选：单独预抽帧或用外置 media.json 覆盖
node "$SK/library/tools/media-prep.mjs" "<项目>/media.json" --project "<项目>"
node "$SK/library/tools/render-papercut.mjs" "<项目>/index.html" --media "<项目>/media.json" --stills 2.0,6.0
```

---

## 五、验收与排查清单

- **不提交缓存**：`<项目>/.media-cache/` 为渲染期自动生成的帧缓存，仓库 `.gitignore` 已忽略，不要手工提交进 git。
- **不压字幕**：`PresenterCamera` 所有预设严格限制 `y + h <= SUB_TOP - 28`；若自定义 `rect` 或放大 `scale`，务必检查静帧底边与字幕带留白。
- **确定性排查**：若 `--check-determinism` 报像素差异，优先检查 `window.seek(t)` 是否声明为 `async` 并 `await store.loadFrame(...)`，以及是否误用 `Math.random()` 或跨帧累积状态。
- **风格边框一致性**：`paper-blue-sketch`（墨蓝/纸蓝双线手绘框 + 纸蓝斜排线影）、`retro-papercut`（白卡纸边 + `scissor-dash` 虚线 + 暖棕纸影）、`surreal-collage`（米白海报框 + 暖纸胶带角贴 + 拼贴投影）。
