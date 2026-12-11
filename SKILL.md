---
name: jacky-motion
description: 开源全画布讲解动画 Skill：内置 paper-blue-sketch（纸蓝手绘笔记）、os-pop-collage（现代 OS 波普拼贴）与 pixel-rpg-quest（16-bit 像素 RPG）3 套一等全画布风格，支持 16:9 横版成片与 none（纯图形）/ neutral（原创可商用中性小导览员）角色模式。开箱跑通静帧确认、确定性校验与渲染质检。
metadata:
  version: "0.5.0"
  tier: "free"
  styles: ["paper-blue-sketch","os-pop-collage","pixel-rpg-quest"]
  formats: ["h"]
  characterModes: ["none","neutral"]
---

# Jacky Motion（开源免费版）

全画布讲解动画 Skill（版本 `0.5.0`）：内置 **3 套一等全画布风格**，支持 `h`（16:9 横版，1920×1080），默认采用无版权风险的 `neutral` 中性导览角色，并可随时切换纯图形模式。

## 可用风格清单（共 3 套）

| 风格 | 气质与适用题材 | 核心资产 |
|---|---|---|
| `paper-blue-sketch`（纸蓝手绘笔记） | 暖纸白、逐笔描线、纸蓝/亮橙；适合概念拆解与复盘 | [说明](library/styles/paper-blue-sketch/design.md)、`template.html`、`engine.js` |
| `os-pop-collage`（现代 OS 波普拼贴） | 点阵桌面、Mac 交通灯窗、3D 键盘；适合产品与 AI 工具拆解 | [说明](library/styles/os-pop-collage/design.md)、`template.html`、`engine.js` |
| `pixel-rpg-quest`（16-bit 像素 RPG） | 暮蓝 Bayer、QUEST HUD、JRPG 对话字幕；适合步骤闯关教程 | [说明](library/styles/pixel-rpg-quest/design.md)、`template.html`、`engine.js` |

- **开工必问 4 项**：① 风格（上方 3 选 1）→ ② 画幅（`h`（16:9 横版，1920×1080））→ ③ 角色模式（none / neutral，默认 `neutral`）→ ④ 声音与素材（无声演示 / 自有口播音频 / 混合实拍录屏）。

## 环境准备

`SK` 为本 `SKILL.md` 所在目录绝对路径（路径均加引号）：
- 依赖：Node.js 22+、ffmpeg/ffprobe、本地 Chrome / Chromium（渲染脚本零额外 npm 依赖，开箱即跑）。
- 导演与分镜原则见 [导演手册](references/directing.md)，音频与响度见 [声音与混音](references/voice.md)。
- 2.0 真动效实战、按主题动态元素扩展与自定义 IP 接入见 [2.0 实战手册](library/docs/motioncool-2.0.md)、[主题元素扩展](library/docs/topic-elements.md) 与 [自定义 IP 接入](library/docs/ip-onboard.md)。

## 全画布 6 步制作流程

1. **选风格并拷贝模板**：从 `library/styles/<风格>/` 复制 `template.html`（2.0 可参考 `template-v2.html`，改名 `index.html`）、`engine.js`，并确保页面可访问 `library/styles/_shared/`（含 `motion-core.js` / `actor-v2.js` / `puppet-2d.js` / `mechanisms.js`）与 `library/public/fonts/`。
2. **选角色模式与分镜写稿**：按 [导演手册](references/directing.md) 写好 `window.TL`（含 `shots`、`cues`、`highlights`、`sfx`）与确定性 `window.seek(t)`，就绪置 `window.ready = true`。
   - 支持角色模式：`none`（无角色纯图形讲解）、`neutral`（原创免费可商用几何胶囊小导览员，按风格自动换肤，默认）。
   - 可通过 `CONFIG.characterMode`、URL 参数 `?character=none|neutral` 或渲染参数 `--character` 随时切换。
   - 混排实拍/录屏见 [混合实拍指南](library/styles/_shared/HYBRID-MEDIA.md)。
3. **关键静帧与 480 宽手机可读性确认（先画面后配音）**：
   ```sh
   node "$SK/library/tools/render-papercut.mjs" "<项目>/index.html" --ratio h --character neutral --stills 1.8,5.4,8.2 --outdir "<项目>/review/stills"
   ```
   先检查静帧与 `*_480宽检查.png`，确认版式、字号与角色模式无误后再配音。
4. **跨序确定性校验（3/3 PASS）**：
   ```sh
   node "$SK/library/tools/render-papercut.mjs" "<项目>/index.html" --ratio h --character neutral --check-determinism
   ```
5. **全片渲染与混音**：
   ```sh
   node "$SK/library/tools/render-papercut.mjs" "<项目>/index.html" --ratio h --character neutral --audio "<口播音频.wav>" --music none --sfx auto --format jpeg -o "<项目>/out/video.mp4"
   ```
   如需铺底背景音乐，可将自己的免版权音频路径传给 `--music "<bgm.mp3>"`；无音频演示可传 `--no-audio`。
6. **量化验收与交付**：先通过双层反幻灯片硬门禁 `motion-audit.mjs --strict`（详见 `library/docs/motioncool-2.0.md`），再用 `richness.mjs` 做黑帧/卡死卫生检，按需跑 `mobile-check.mjs` 检查手机端字号可读性；自定义 IP 资产可用 `ip-onboard-check.mjs --strict` 一键自检。

## 画面与动画判断原则

- **动作不放慢**：口播变长只延停留，拉慢动作会让片子发黏。
- **静止可以，漂浮不行**：每个元素都要有“起始 → 变化 → 落定”。
- **字数上限是硬限制**：按画面槽位换短词或换布局，不缩小字号硬塞。
- **信息字大而疏朗**：大字主结论与图解分清主次，不把整句口播堆进画面。
- **角色克制出场**：建议在 30%–50% 有叙事价值的关键镜出场，零连续相邻出场；不需要角色时直接切 `--character none`。
- **严格刚体与零描边字**：角色一律等比刚体缩放（`|scaleX| === |scaleY|`），画布禁止使用 `ctx.strokeText`。

## 升级 MotionCool Pro

当前免费开源版开放 **3 套代表性全画布风格** 与 **16:9 横版**。如需解锁更多创作能力，可了解 **MotionCool Pro**：
- 解锁全套 **10 套一等全画布风格**（除免费版 3 套外，另含复古剪纸、超现实拼贴、小王子水彩绘本、黑白网点漫画、新中式留白水墨、软陶粘土微缩与温暖毛绒羊毛毡新作）；
- 解锁完整 **三画幅输出**（`h` 16:9 横版 / `h43` 4:3 图文横版 / `v34` 3:4 竖版）；
- 解锁 **导演级质检** 与 **`custom` 自有 IP 替换引导**；
- 官网：https://motioncool.dev
- MotionCool Pro：https://motioncool.dev/zh/pro
