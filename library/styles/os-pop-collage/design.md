# 现代 OS 波普拼贴（os-pop-collage）：风格设计说明

本风格包以现代 macOS / iOS 界面语言做超现实波普拼贴全画布舞台（全画布第 4 一等风格，`site: true`）。色值与动效参数在 `skin.json`；元数据与转场在 `style.json`；样式、运行时引擎、7 姿势芽仔资产与三画幅示范模板分别在 `stage.css`、`engine.js`、`ip/yazai/` 与 `template.html`。

## 1. 视觉基因：现代 Mac 点阵主屏 × 3D 妙控键盘前舞台 × 苹果蓝/波普橙

- **干净浅冷灰白 Mac 主屏**：`#F6F7FB → #ECEFF7` 柔和渐变 + 24px Figma 画布点阵（`rgba(28,35,51,0.08)`）+ 角落微光，前景文字与窗口通透不打架；纯白 `#FFFFFF` 与深石板灰 `#1C2333` 高对比双主题。
- **强调色 A — 苹果系统蓝 `#007AFF`**：Figma 选区锚点框、iMessage 气泡、A 词高亮块、按键发光波纹与底边 6px 品牌蓝细条。
- **强调色 B — 波普活力橙 `#FF6B2B`**（辅以 iMessage 绿 `#34C759`、交通灯红/黄/绿 `#FF5F56/#FFBD2E/#27C93F`、芽仔嫩芽绿 `#7AB826`）：B 词高亮块、对比对话气泡、像素马赛克与按键脉冲波纹。
- **字体栈**：`-apple-system, "SF Pro Display", "PingFang SC", "Hiragino Sans GB"` 无衬线黑体，尺寸浮标与快捷键帽使用 `"SF Mono", "Menlo", monospace`。

## 2. 标志性三层舞台背景（完全确定性）

所有随机均走 `mulberry32` 种子，跨序 `seek(t)` 逐像素一致：

1. **底图层 — 现代 Mac 点阵主屏（`bgMode = 'mac-canvas'` 默认；保留 `'calendar'` 可选）**：
   - `renderMacCanvasBg`：浅冷灰白渐变 + 24px Figma 点阵 + 角落微光 + 顶部 38px 磨砂 **macOS 菜单栏**（`renderMacMenuBar`：左侧 `⌘` + 加粗章节 App 名 + 浅灰 `文件  编辑  视图`，右侧极简矢量 Wi-Fi / 电池 / 时钟胶囊）。
   - `renderCalendarBg`：保留为 `bgMode: 'calendar'` 可选开关（仅日程/时间线题材按需开启）。
2. **互动前舞台层 — 3D 银白铝合金妙控键盘（`drawMagicKeyboard` / `renderPerspectiveKeyboard`）**：在保留极简 QWERTY 键帽纹理的基础上，支持每镜声明 **2–4 个语义功能大键**（`semanticKeys` / `actionKeys`，如 `? 痛点`、`⌘ 捕获`、`🎙 口喷`、`⚡ 转化`、`↵ 确认`、`✓ 归档`）与 `triggers: [{at, keyId, label, color, target}]`；卡点触发时语义键物理下沉 `+4.4px`、亮起高饱和苹果蓝/活力橙并弹出短提示胶囊，同时发射 0.35s 细虚线脉冲光弧直连上方 Mac 主屏目标 `target`（`renderKeyboardTriggers`）。
3. **景深悬浮层 — 安全外缘柔焦 App 图标（`renderFloatingIcons`）**：左右外缘 4–6 枚预渲染柔焦现代矢量图标正弦微漂，绝不侵入中心主屏与字幕带。

## 3. 核心前景组件与 4 种 OS 专属转场

- **`drawMacWindow(ctx, rect, opts)`**：现代 macOS 圆角应用窗口（红/黄/绿三圆点交通灯 + 居中/左对齐标题栏 + 可选右侧胶囊标 + 多层柔和投影 + `light`/`dark` 双主题）。
- **`drawSpotlightBar(ctx, rect, opts)`**：磨砂悬浮 `⌘ Space` Spotlight 搜索条（放大镜图标 + 确定性逐字打字显现 + 脉冲光标 + 右侧快捷键帽）。
- **`drawSelectionBox` / `drawBubble` / `drawMosaicPatch` / `drawWidgetCard`**：Figma 蓝选区八锚点框、iMessage 弹入气泡、像素马赛克破壁衬底与 iOS 圆角小组件卡。
- **4 种 OS 专属转场（`planTransitions` 轮换，同种不连 3 次）**：`spring-zoom`（图标弹性放大）、`sheet-slide`（底部圆角抽屉上拉）、`select-wipe`（Figma 蓝选框拉满）、`keyboard-flip`（3D 透视翻页）。

## 4. 三画幅适配、字幕带与混合实拍外框

- **原生三画幅（复用 `library/styles/_shared/format.js`）**：`?ratio=h`（1920×1080）、`?ratio=h43`（1440×1080）、`?ratio=v34`（1080×1440 小红书竖版）。
- **底部清爽磨砂白字幕带**：半透白底 + 顶部 1.5px 灰线 + 底边 6px 苹果蓝 `#007AFF` 细条；A 蓝 / B 橙 / 强调词圆角淡蓝高亮；`?nosub=1` 整块隐藏。
- **混合实拍外框（`library/styles/_shared/hybrid-media.js`）**：`style === 'os-pop-collage'` 时，`PresenterCamera` 渲染圆角 iOS 卡 + Figma 蓝选区框 + 局部马赛克；`MediaFrame` 呈现现代 macOS 三圆点交通灯窗框（`#FF5F56/#FFBD2E/#27C93F` + 多层投影 + 可选 Figma 选区框）。

## 5. 锁定芽仔资产（苹果 3D 磨砂手办）与 3D 键盘互动模式

7 套透明精灵与空白面罩坐标已入库 `library/styles/os-pop-collage/ip/yazai/`（`style-ip.json`），严格保持 **30%–50%** 出场率、**零连续相邻出场**：

| 姿势 ID | 动作语义与适用镜头 | 推荐模式（`mode` / `fusion`） |
|---|---|---|
| `stand` | 正面微笑挥手，开场迎客 / 主题定调 | `keyboard`（默认前舞台）或 `ios-widget` |
| `P1_point_card` | 侧身指向核心 Mac 窗口 / 重点数据 | `keyboard` 或 `figma-select` |
| `P2_tap_key` | 跃步抬手踩击键盘 / 触发功能脉冲 | `keyboard`（踩键点亮波纹首选） |
| `P3_thinking_doubt` | 单手托腮沉思，抛痛点 / 疑问过渡 | `keyboard` 或 `figma-select` |
| `P4_idea_aha` | 食指上指灵光乍现，给解法 / 破局转折 | `keyboard`（踩键切换界面）或 `figma-select` |
| `P5_approve_thumb` | 竖起大拇指点赞，结果验收 / 收尾确认 | `keyboard` 或 `figma-select` |
| `P6_peek_widget` | 胸口水平齐切、双爪紧扒 Mac 窗口顶边探头 | `peek` + `anchor: 'ledge'`（零悬浮直贴窗顶） |

- **四种渲染模式（`engine.js` `drawYazaiSprite` 运行时）**：
  - `mode: 'keyboard'`（键盘互动首选）：双脚稳踩 3D 妙控键盘表面，自动叠加柔和椭圆接触投影 `rgba(15,23,42,0.22)`，配合 `evalYazaiTriggerJump` / `evalYazaiHop` 执行**刚体抛物线起跳弧线（严格等比 `scaleX === scaleY`、绝不压扁头盔与面罩，倾角 ≤ ±3.5°，脚影随高度同步缩小变淡）**，落地精准踩亮语义大键并联动上方 Mac 主屏；
  - `ios-widget`：圆角白卡 + 高彩像素马赛克衬底（嫩芽破框探顶）；
  - `figma-select`：透明体自动外挂 Figma 蓝框八锚点与尺寸标；
  - `peek`（配 `anchor: 'ledge'`）：`P6_peek_widget` 双爪紧扒上方 Mac 窗口顶边，零悬浮。
- **工具链**：`library/tools/os-pop-ip.mjs`（安全泛洪抠底 + PCA 空白面罩定位）与 `library/tools/render-ospop-abc.mjs`（对照板渲染）。

```sh
# 批量处理 7 姿势透明精灵并生成 style-ip.json
node library/tools/os-pop-ip.mjs <输入目录> library/styles/os-pop-collage/ip/yazai --edge-style figma-select --no-shadow --replace-poses

# 渲染有声双画幅成片（16:9 / 3:4）
node library/tools/render-papercut.mjs index.html --ratio h --audio narration.wav --music default --sfx auto --format jpeg -o out-h.mp4
node library/tools/render-papercut.mjs index.html --ratio v34 --audio narration.wav --music default --sfx auto --format jpeg -o out-v34.mp4
```
