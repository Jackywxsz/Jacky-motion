# 纸蓝手绘笔记全画布（paper-blue-sketch）：风格设计说明

本风格包是 Jacky 纸蓝基因与手绘研究笔记的全画布升级版（独立于旧 `paper-blue`、`retro-papercut` 与 `surreal-collage`，不改动旧风格任何文件）。色值与动效参数在同目录 `skin.json`；元数据与转场配置在 `style.json`；样式、运行时引擎、可直接起项目的通用骨架与 7 姿势精抠芽仔资产分别在 `stage.css`、`engine.js`、`template.html`、`ip/yazai/`。

## 1. 视觉基因：暖米白纤维笔记纸 × Jacky 蓝橙配色

告别固定 macOS 电脑白框，整片是一张可无限向下阅读的暖米白纤维笔记纸全画布（`#F8F7F2`），边画边讲、逐字手写、镜头顺着笔记从上往下「读」：

- **主线稿与正文**：深墨蓝钢笔色 `#111B33`（清晰耐看、有钢笔墨水质感）。
- **强调色 A — Jacky 品牌纸蓝 `#0138C4`**（与纯黑橙笔记拉开品牌识别）：
  - `@标签：` 实心纸蓝底白字；
  - 概念 A 实心纸蓝手绘色块（白字）；
  - 纸蓝圈选/批注、钢笔笔杆纸蓝环、白橡皮纸蓝纸套；
  - 字幕带底部 **14px 品牌纸蓝细条**（一眼认出 Jacky 纸蓝频道）。
- **强调色 B — 暖马克笔橙 `#F26419`**：
  - 概念 B 实心暖橙手绘色块（白字）；
  - 橙色波浪下划线、橙色马克笔圈/勾/重点高亮、淡橙扫过带（`#FFE4CC`）。
- **微色点与铅笔灰**：芽仔嫩芽绿 `#7AB826`；铅笔灰 `#7B8499` / `#A6AEBE` / `#D7DCE6` 用于波浪占位线、页边涂鸦与橡皮屑。

## 2. 字体栈与清晰度纪律

- **手写正文 / `@标签` / 字幕**：`"Hannotate SC", "HanziPen SC", "Xiaolai", "PingFang SC", sans-serif`（优先系统手札体/翩翩体，离线或未下载按需字体时无缝兜底随库 `Xiaolai` / `PingFang SC`）。
- **颗粒粗圆标题 / 结论章**：`"Yuanti SC", "Hannotate SC", "Xiaolai", "PingFang SC", sans-serif`（中文颗粒章 `dens` 取 `150–200`，保证清晰不糊）。
- **圆头英文与错影术语**：`"Arial Rounded MT Bold", "Excalifont", "Hannotate SC", "PingFang SC", sans-serif`。
- **480 宽可读性与防压字**：说明字号 ≥ 36px、关键词与字幕 64px，确保手机端小屏清晰易读；`drawPenTool` 笔杆自笔尖向右上 `-56°` 伸出，静帧取关键词后 `+0.3s` 并确认笔杆不压正在阅读的关键词。

## 3. 双层持续背景动效与核心引擎组件

所有随机均走确定性 `mulberry32` / `hsh`，画面仅由时间 `t` 决定，跨序 `seek` 逐像素一致：

1. **离屏纸纹缓存**（256×256 细纤维 + 微墨点，一次性生成不逐帧算）。
2. **背景层 1（页边铅笔涂鸦 `drawDoodles`）**：10 种极淡铅笔灰小涂鸦（星星、螺旋、弯箭头、云、灯泡、方块、太阳、勾选框、纸飞机、波浪）在画面四周页边逐笔画出 → 停几秒 → 淡去 → 旁处重画，带 `0.4×` 平滑镜头视差，推近时自动变淡不抢主体。
3. **背景层 2（纸页起伏光影 `drawLight`）**：192×108 离屏小画布计算两组斜向暖灰明暗带（最大不透明度 ≤ 4%）双向缓漂后放大铺满。
4. **核心手绘引擎（`engine.js`）**：
   - `Sk` 手绘线库：`line` / `poly` / `curve` / `rect`（出头手绘框）/ `rrect` / `ellipse` / `dash` / `squig` / `filler` / `hatch`（斜排线阴影）/ `ground`（地面短线）/ `lead`（带圆点引线），支持 `.penOn()` 与 `.at(ctx, t, t0, d)`；
   - **笔尖实时跟随（`drawPenTool`）**：写墨蓝/纸蓝线用钢笔尖（白杆 + 纸蓝环），写橙线用橙色马克笔；起笔落下、收笔抬走，不侵入字幕区；
   - `writeText`、`tag`、`enText`、`grainText` / `makeStamp` / `drawStamp`、`blockQuad` / `blockWord`、`underline`、`highlightBand`、信息小卡与叠纸成绩单；
   - **6 项确定性高动效原语（零 `Math.random()`，同时挂在 `PAPER_BLUE_SKETCH` 与 `stage`）**：
     - `drawSpeechBubble(ctx, {x, y, text, progress|t,start,dur, tailDir, face, accent, fontSize, maxWidth, seed, penState})`：芽仔手绘说话/吐槽气泡（支持 `dizzy`/`doubt`/`focus`/`star`/`happy`/`love` 表情联动配色与角标）；
     - `drawNodeBadge(ctx, {x, y, r, icon, label, t, active, pulse, accent, haloColor, seed})`：脉冲呼吸手绘节点徽章（外圈荧光笔 + 虚线环脉动）；
     - `drawSketchGear(ctx, {x, y, r, teeth, t, speed, phase, angle, col, seed})`：手绘双笔触旋转咬合齿轮（随 `t` 纯函数精准旋转）；
     - `drawBezierPacket(ctx, {x0, y0, cx, cy, x1, y1, u|t,start,dur,loop, asPlane, trail, col, trailCol, scale, seed})`：沿二次贝塞尔弧线飞行的手绘纸飞机/光点传输包（切线转向 + 虚线尾迹）；
     - `drawGauge(ctx, {x, y, r, value, t, mode:'arc'|'bar', dangerAt, label, valText, col, seed})`：动态手绘仪表盘/进度爆表柱（警戒红区确定性微抖）；
     - `drawSketchPhoto(ctx, {img, x, y, w, h, t, start, dur, label, zoomFrom, zoomTo, zoomDur, zoomCx, zoomCy, tape, seed, stage|penState})`：带实时笔尖画框生长、米金胶带角贴与 Ken Burns 平滑推镜的实机证据图组件。

## 4. 竖长笔记自由镜头与 4 种笔记专属转场

- 画面焦点 `(960, 455)`，`SUB_TOP = 908` 以下为 172px 固定字幕带；每个镜头带慢推 `shotPush`（≤ 6.5s 推到 `1.06×`，更长先推再拉回 `1.02×`）。
- **4 种转场自动轮换（`planTransitions` 保证同种不连用 3 次，短镜 < 1.6s 自动规避大转场）**：
  1. `scroll`：沿竖长笔记纸平滑往下读；
  2. `curl`：右下角卷角翻页（纸背斜排线 + 抖动墨蓝边 + 投射阴影）；
  3. `zoom`：推近穿过再拉开；
  4. `erase`：白橡皮 + **Jacky 品牌纸蓝纸套（`#0138C4`）**左右擦掉整屏并撒落淡出橡皮屑。

## 5. 7 姿势手绘芽仔资产与 `sketch-ground` 入库规范

本风格包 `ip/yazai/` 已入库 7 套 Direction A（墨蓝钢笔斜排线）空白面罩芽仔透明精灵及归一化清单 `style-ip.json`（动态像素面罩配色：薄荷青 `#5EF2D6` / 暖白 `#F8F7F2` / 暖橙 `#F26419`，支持 12+ 种表情与自动眨眼）：

| 姿势 ID | 文件 | 动作语义 | 推荐表情与用法 |
|---|---|---|---|
| `stand` | `stand.png` | 标准站姿挥手 | `happy` / `idle`；开场亮相或通用讲解 |
| `P1_write_note` | `P1_write_note.png` | 手持纸蓝钢笔记录 | `focus` → `happy`；拆解框架、书写笔记蓝图 |
| `P2_inspect_lens` | `P2_inspect_lens.png` | 举放大镜排查观察 | `doubt` → `surprise`；发现痛点、深度调研 |
| `P3_point_note` | `P3_point_note.png` | 指向右侧笔记框 | `idle` / `happy`；引导视线看右侧公式或清单 |
| `P4_idea_aha` | `P4_idea_aha.png` | 单手指天灵光一闪 | `star` / `surprise`；顿悟转折、关键洞察 |
| `P5_check_approve` | `P5_check_approve.png` | 竖大拇指点赞确认 | `happy` → `love`；结论盖章、成果验收 |
| `P6_peek_margin` | `P6_peek_margin.png` | 双手扒页边探头观察 | `surprise` / `star`；底边水平齐切（自动不加地面线），直接搭在手绘笔记框上沿探头 |

- **出场纪律**：全片克制控制在 **30%–50%** 关键镜出场、**零连续相邻出场**，其余镜头把画面完整留给手绘图表、清单与笔尖书写。
- **`library/tools/sketch-ip.mjs`**（默认 `--edge-style sketch-ground`，保留 `sketch-sticker` 选项）：安全外围泛洪扣底（保护暖白纸机身与放大镜镜片不被误扣）+ PCA 面罩定位；站立姿势自动生成脚底手绘墨蓝/铅笔灰地面短线，`*peek*` 姿势自动保持底边水平齐切无多余地面线（也可用 `--no-ground` / `--ground` 手动指定）：

```sh
# 批量处理新姿势目录并生成/更新 style-ip.json（默认 sketch-ground）
node library/tools/sketch-ip.mjs <poses-raw目录> library/styles/paper-blue-sketch/ip/yazai --replace-poses

# 可选 A/B/C 3 套画风 × 2 种边缘融合对照板
node library/tools/render-sketch-abc.mjs --a <A.png> --b <B.png> --c <C.png> -o <out.png> --edge-style both
```

## 6. 三画幅适配、固定笔记纸字幕带与新 Agent 一键渲染

- **三画幅统一规范（`--ratio h|h43|v34`）**：自动识别 URL `?ratio=` → `TL.ratio` → `window.RATIO` → 默认 `h`，并暴露 `CANVAS_W` / `CANVAS_H` / `SUB_TOP` / `SAFE_BOX`：
  - `h`（16:9，`1920×1080`）：安全区 `(80, 56, 1760, 832)`，字幕带 `y=908..1080`（172px），左右横排；
  - `h43`（4:3，`1440×1080`）：安全区 `(64, 56, 1312, 832)`，字幕带 `y=908..1080`（172px），紧凑双栏；
  - `v34`（3:4，`1080×1440`）：安全区 `(56, 76, 968, 1132)`，字幕带 `y=1236..1440`（204px，超宽自动双行），上下纵排（标题卡在上 + 笔记图解居中 + 芽仔/结论在下）。
- **底部笔记纸字幕带**：笔记纸底 + 上沿铅笔虚线 + **底边 14px 品牌纸蓝细条（`#0138C4`）**；A 词实心纸蓝块白字、B 词实心暖橙块白字、强调词橙色波浪下划线；`?nosub=1` 整块隐藏。
- **共享音频管线约定**：在 `window.TL` 中提供 `words: [{w, s, e}]`（驱动配乐 `-34 dB` 句间自动避让）与 `sfx: [{at, kind}]`（克制安排约 12–16 处，支持 `brush`/`pop`/`tick`/`ding`/`thud`/`whoosh`/`swish`/`paper-tear`），直接交给 `render-papercut.mjs` 完成 BGM 避让 + SFX 混音 + 2-pass `-12 LUFS` 响度标准化。

```sh
# 1) 静帧与 480 宽手机可读性检查图（--ratio 可选 h / h43 / v34，加 --nosub 验证无字幕）
node library/tools/render-papercut.mjs "<项目>/index.html" --ratio v34 --stills 1.9,5.4,8.98 --outdir "<项目>/review/stills"

# 2) 3 点跨序 seek 逐像素确定性校验
node library/tools/render-papercut.mjs "<项目>/index.html" --ratio v34 --check-determinism

# 3) 一键渲染 30fps 有声成片（含 BGM 避让 + TL.sfx + -12 LUFS + 自动 richness.mjs 质检）
node library/tools/render-papercut.mjs "<项目>/index.html" --ratio v34 --audio "<项目>/audio/narration.wav" --format jpeg --music default --sfx auto --outdir "<项目>/review/richness" -o "<项目>/out.mp4"

# 4) 关键词前后帧卡点复核
node library/tools/mobile-check.mjs --marks --video "<项目>/out.mp4" --plan "<项目>/marks.json" --outdir "<项目>/review"
```
