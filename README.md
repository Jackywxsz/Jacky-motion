# Jacky Motion · MotionCool 2.0 开源免费版（Free-3）

<p>
  <a href="#中文说明">中文</a> · <a href="#english">English</a> · <a href="https://motioncool.dev">官网 motioncool.dev</a> · <a href="https://motioncool.dev/zh/pro">MotionCool Pro</a>
</p>

> [!NOTE]
> **旧版 v1 HTML 工程归档提示 / Legacy v1 Archive**
> 旧版 v1 HTML 录屏工程已完整归档在 [`legacy-v1-html`](https://github.com/Jackywxsz/Jacky-motion/tree/legacy-v1-html) 分支与 [`v1-html-archive`](https://github.com/Jackywxsz/Jacky-motion/releases/tag/v1-html-archive) tag，本 `main` 分支现已升级为 **MotionCool 2.0 开源免费版（Free-3 · `v0.5.0`）**。
> The legacy v1 HTML project is fully archived on the [`legacy-v1-html`](https://github.com/Jackywxsz/Jacky-motion/tree/legacy-v1-html) branch and the [`v1-html-archive`](https://github.com/Jackywxsz/Jacky-motion/releases/tag/v1-html-archive) tag.

---

## 中文说明

**MotionCool 2.0 开源免费版（Free-3）** 是面向 AI Agent 的全画布讲解动画 Skill（Skill 名称：`jacky-motion`，版本：`v0.5.0`）。它用纯代码与本地渲染管线把口播稿、知识点或产品拆解制作成 16:9 横屏动画成片，**纯本地运行、零水印、零额外 npm 依赖**，开箱支持关键静帧确认、480px 手机端可读性检查、跨序确定性校验与反幻灯片审计。

### 一键安装

兼容 **Claude Code / Cursor / Codex / Antigravity** 等支持 Agent Skills 的工具：

```bash
npx skills add Jackywxsz/Jacky-motion
```

也可以直接克隆本仓库后，在你的 AI Agent 中加载根目录的 [SKILL.md](SKILL.md)。

### 核心包含内容（Free-3）

- **3 套代表全画布风格**：
  - `paper-blue-sketch`（**纸蓝手绘笔记**）：暖纸白底、逐笔描线、纸蓝与亮橙强调，适合概念拆解、方法论与复盘。
  - `os-pop-collage`（**现代 OS 波普拼贴**）：点阵桌面、Mac 交通灯应用窗、3D 键盘舞台，适合软件产品与 AI 工具拆解。
  - `pixel-rpg-quest`（**16-bit 像素 RPG**）：暮蓝 Bayer 质感、QUEST HUD、JRPG 对话字幕，适合步骤闯关与教程讲解。
- **支持画幅**：`h` 16:9 横屏（`1920×1080`）。
- **角色模式（商用零版权风险）**：
  - `neutral`（默认）：原创可商用中性占位角色（几何胶囊小导览员），纯矢量程序化绘制，随当前风格自动换肤，无任何外部图片版权风险。
  - `none`：纯图形无角色模式，零图片请求，专注版式与信息动效本身。
- **纯本地零水印渲染**：通过本地 Chrome / Chromium 与 ffmpeg 逐帧合成 MP4，支持自动卡点 SFX、背景配乐铺底与 `-12 LUFS` 响度标准化。

### 环境前置依赖

- **Node.js**：`18+`（运行内置零依赖无头渲染脚本 `library/tools/render-papercut.mjs` 需 **Node.js 22+** 以使用原生 `WebSocket`；无须 `npm install`）。
- **ffmpeg / ffprobe**：用于视频编码、音频混音与响度标准化。
- **Chrome / Chromium**：用于本地无头逐帧截图与跨序确定性校验（可通过 `--chrome` 或环境变量 `CHROME_PATH` 指定路径）。

### 30 秒开箱实跑验证

安装或克隆仓库后，可直接运行以下 3 条命令验证本地渲染管线：

```bash
# 1. 导出默认中性角色静帧（同时生成 480 宽手机端可读性检查图）
node library/tools/render-papercut.mjs library/styles/paper-blue-sketch/template.html \
  --ratio h --character neutral --stills 1.8,5.4 --outdir ./review/neutral

# 2. 一键切换无角色纯图形模式
node library/tools/render-papercut.mjs library/styles/paper-blue-sketch/template.html \
  --ratio h --character none --stills 1.8,5.4 --outdir ./review/none

# 3. 3 时刻跨序 seek 逐像素确定性校验（3/3 PASS）
node library/tools/render-papercut.mjs library/styles/paper-blue-sketch/template.html \
  --ratio h --character neutral --check-determinism
```

### Free vs MotionCool Pro

如需更多视觉风格、多平台竖屏/图文画幅、导演级质检与自有品牌角色接入，可对比查看 **MotionCool Pro**：

| 能力维度 | MotionCool 2.0 开源免费版（Free-3） | MotionCool Pro |
|---|---|---|
| **全画布风格** | 3 套代表风格（纸蓝手绘 / 现代 OS 波普 / 16-bit 像素 RPG） | **10 套全画布风格**（另含复古剪纸、超现实拼贴、小王子水彩绘本、黑白网点漫画、新中式留白水墨、软陶粘土微缩、**温暖毛绒羊毛毡新作**） |
| **输出画幅** | 16:9 横屏（`h`） | **16:9 / 4:3 / 3:4 三画幅**（`h` / `h43` / `v34`） |
| **角色模式** | `none` 纯图形 / `neutral` 原创中性占位角色 | `none` / `neutral` + **`custom` 自有 IP 替换引导** |
| **质量验收** | 静帧确认、跨序确定性校验、基础卫生检 | **导演级质检**与多画幅完整验收工作流 |
| **渲染与授权** | 纯本地零水印渲染 · MIT 开源 | 纯本地零水印渲染 · 支持自有品牌 IP 定制 |

- 官网主页：**[https://motioncool.dev](https://motioncool.dev)**
- 了解 MotionCool Pro：**[https://motioncool.dev/zh/pro](https://motioncool.dev/zh/pro)**

### 许可与声明

- 源代码与内置合成素材按 [MIT License](LICENSE) 开源。
- 随附字体（Xiaolai、Excalifont）均遵循 SIL Open Font License 1.1，详情见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) 与 `licenses/` 目录。

---

## English

**MotionCool 2.0 Open-Source Free Edition (Free-3)** is a full-canvas explainer animation Skill for AI Agents (skill name: `jacky-motion`, version: `v0.5.0`). It turns scripts, concepts, and product breakdowns into **16:9 horizontal MP4 animations** rendered **100% locally with zero watermarks and zero extra npm dependencies**, including key-still inspection, 480px mobile readability sheets, deterministic seek verification, and anti-slideshow motion auditing.

### Quick Install

Compatible with **Claude Code, Cursor, Codex, and Antigravity**:

```bash
npx skills add Jackywxsz/Jacky-motion
```

Or clone this repository and load the root [SKILL.md](SKILL.md) in your AI agent.

### What's Included (Free-3)

- **3 Signature Full-Canvas Styles**:
  - `paper-blue-sketch` (**Paper-Blue Sketch**): warm paper surface, stroke-by-stroke line drawing, paper-blue & bright-orange accents for concept breakdowns and reviews.
  - `os-pop-collage` (**Modern OS Pop Collage**): dotted desktop canvas, macOS traffic-light windows, and a 3D keyboard stage for product and AI tool explainers.
  - `pixel-rpg-quest` (**16-bit Pixel RPG**): twilight Bayer dithering, QUEST HUD, and JRPG dialogue captions for step-by-step tutorials.
- **Aspect Ratio**: `h` 16:9 widescreen (`1920×1080`).
- **Character Modes (Commercial-Safe, Zero Copyright Risk)**:
  - `neutral` (default): original procedural geometric guide character that adapts to each style automatically with zero third-party image assets.
  - `none`: pure graphics mode with zero character assets.
- **100% Local, Zero-Watermark Rendering**: headless Chrome / Chromium + ffmpeg frame pipeline with synthesized SFX cues, optional BGM ducking, and `-12 LUFS` loudness normalization.

### Prerequisites

- **Node.js 18+** (**Node.js 22+** is required to run the zero-dependency `library/tools/render-papercut.mjs` renderer via native `WebSocket`).
- **ffmpeg / ffprobe** for MP4 encoding, audio mixing, and loudness normalization.
- **Chrome / Chromium** for local headless rendering and deterministic frame checks (override via `--chrome` or `CHROME_PATH`).

### 30-Second Verification

```bash
# 1. Render stills with the default neutral guide + 480px mobile check sheet
node library/tools/render-papercut.mjs library/styles/paper-blue-sketch/template.html \
  --ratio h --character neutral --stills 1.8,5.4 --outdir ./review/neutral

# 2. Switch to pure-graphics mode (no character)
node library/tools/render-papercut.mjs library/styles/paper-blue-sketch/template.html \
  --ratio h --character none --stills 1.8,5.4 --outdir ./review/none

# 3. Run 3-timestamp out-of-order pixel determinism check (3/3 PASS)
node library/tools/render-papercut.mjs library/styles/paper-blue-sketch/template.html \
  --ratio h --character neutral --check-determinism
```

### Free vs MotionCool Pro

| Feature | MotionCool 2.0 Free (Free-3) | MotionCool Pro |
|---|---|---|
| **Full-Canvas Styles** | 3 signature styles (`paper-blue-sketch`, `os-pop-collage`, `pixel-rpg-quest`) | **10 full-canvas styles** (adds Retro Papercut, Surreal Collage, Little Prince Watercolor, Manga Halftone, Neo-Ink Editorial, Clay Miniature, and the new **Plush Wool Felt**) |
| **Aspect Ratios** | 16:9 horizontal (`h`) | **16:9, 4:3, and 3:4** (`h` / `h43` / `v34`) |
| **Character Modes** | `none` / `neutral` (original commercial-safe guide) | `none` / `neutral` + **`custom` IP onboarding guide** |
| **Quality Assurance** | Still review, determinism check, basic hygiene check | **Director-grade QA** across all ratios |
| **Rendering & License** | 100% local, zero watermarks · MIT | 100% local, zero watermarks · Custom brand IP ready |

- Website: **[https://motioncool.dev](https://motioncool.dev)**
- MotionCool Pro: **[https://motioncool.dev/zh/pro](https://motioncool.dev/zh/pro)**

### License & Notices

- Licensed under the [MIT License](LICENSE).
- Bundled webfont subsets (`Xiaolai`, `Excalifont`) are licensed under the SIL Open Font License 1.1; see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) and `licenses/`.
