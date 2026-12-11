# MotionCool 2.0 真动效实战手册

> 本文档面向零上下文 Agent：读完本手册即可在 10 套全画布风格中稳定交付**非幻灯片、通过双层 `motion-audit.mjs --strict`** 的 2.0 真动效成片。所有核心引擎均为本地 MIT 自研、零外部运行时依赖。

---

## 1. 核心转变与 10 条反幻灯片法则（R1–R10）

1.0 与 2.0 的本质区别不是换皮或加滤镜，而是把画面从「静态底板 + 整体推拉 + 轮播卡片」切换为 **「演员化场景图（Scene Graph）+ 毫秒级词拍编排 + 连续世界镜头」**：

- **演员化场景图**：把画面内所有元素注册为独立演员（`character` / `prop` / `type` / `data` / `bg` / `fx` / `camera`），各自拥有独立位移、物理姿态与状态变化。
- **词拍因果编排**：动作锚定在口播逐字时间轴 `words.json`（`word:<关键词>`），一个主动作触发后续部件连锁反应（因果链）。
- **连续世界镜头**：跨镜头在连续世界坐标中推轨、匹配剪辑或物理遮挡转场，消除 PPT 翻页感。

### R1–R10 可机检量化标准

| 编号 | 法则 | 量化与机检口径 | 对应门禁 |
|---|---|---|---|
| **R1** | 独立前景运动体充足 | 0.25s 窗口内（排除 `bg`/`fx`/`camera`），位移 > 2px 或状态变化的演员：镜头平均 **≥ 3**，非停顿时刻 **≥ 1** | `M1` |
| **R2** | 词拍精准对齐与节奏密度 | 关键词绑定命中率 **100%**（落在词首 `-3..+1` 帧，默认提前 `-3` 帧预备），相邻事件最大间隔 **≤ 1.2s**（扣停顿），全片 **≥ 1.0 次/秒** | `M2` |
| **R3** | 真实状态变化占比 | 事件中 `stateChange: true`（形态/数值/文案/phase 改变，而非单纯挪位置）占比 **≥ 40%** | `M3` |
| **R4** | 镜头内多阶段演进 | 时长 `> 2.0s` 镜头至少 **2** 个离散阶段；`> 3.5s` 镜头至少 **3** 个离散阶段（进场→冲击→演化/结算） | `M4` |
| **R5** | 物理因果链 | 每 **8–10 秒** 至少一条 **≥ 3 环**因果链（如：角色拉闸 → 灯泡亮起 → 标题砸入） | `M5` |
| **R6** | 禁止机械线性出入场 | 除非显式声明 `monotonic: true`（如匀速传送带/进度条），出入场缓动不得使用 `linear` | `R6` |
| **R7** | 拒绝纯镜头推拉混时长 | 仅 `camera`/`bg`/`fx` 在变的非停顿帧占比 **≤ 10%**（严禁 Ken Burns 幻灯片） | `M6` + L2 |
| **R8** | 有动机连续转场 | 有动机转场（`match-cut` / `through-panel` / `object-wipe` / `panel-squeeze` / `whip-pan` / `page-tear` / `page-curl`）占比 **≥ 60%** | `M7` |
| **R9** | 单焦点视觉秩序 | 同一时刻 `priority: 'primary'` 主事件数 **≤ 1**，其余联动标为 `secondary` 或 `ambient` | `M8` |
| **R10** | 停顿克制显式声明 | 悬念定格须通过 `declareHold` 声明：单次 **≤ 0.5s**，每 **15s** 最多 **1** 次 | `R10` |

---

## 2. 动态分镜关卡（取代死板静帧海报关卡）

开工写代码前，先向用户提交 **动态分镜包**（不再只交单张静态海报草图），从源头消灭 Ken Burns 幻灯片：

1. **部件清单（Actor Inventory）**：列出本片全部前景演员（角色、核心道具、动态大字、物理机制/数据图），标清每个演员的可变状态（如 `clock_hands` 旋转、`digit` 翻牌、`bulb` 亮灭、`lever` 扳动）。
2. **词拍表（Cue Sheet，绑定 `words.json`）**：

```markdown
| 镜头 | 时段 | 触发词拍 (`at`) | 主演员与动作 (`primary`) | 因果连锁 (`secondary`, ≥3 环) | 转场 |
|---|---|---|---|---|---|
| S01 | 0.0–3.8s | `word:五分钟` | `digit`: `flip` (5→1) | `clock_hands`: `spin` (+0.04s) → `phone`: `vibrate` (+0.12s) | `whip-pan` |
| S02 | 3.8–8.2s | `word:劫持` | `actor`: `pull_lever` | `lever`: `snap` (+0.08s) → `bulb`: `ignite` (+0.16s) → `title`: `slam` (+0.22s) | `object-wipe` |
```

3. **3 关键态抽检（首 / 冲击 / 尾）**：每个主要镜头用 `render-papercut.mjs --stills` 导出 **入场初态（`start + 0.3s`）、核心冲击态（主词拍后 `+0.15s`）、结算尾态（`end - 0.3s`）** 及对应 `*_480宽检查.png`，核对「首尾画面构图与信息明显不同、480 宽手机字号清晰」后再进入全片渲染与配音。

---

## 3. `motion-core.js` 快速上手与最小可运行模板

共享引擎位于 `library/styles/_shared/motion-core.js`（浏览器挂载 `window.JACKY_MOTION_CORE`，Node 端支持 `require` / `import`）。

### 核心 API 速查

| 分组 | 函数 | 关键参数与返回值 |
|---|---|---|
| 场景图 | `createSceneGraph({ fps, duration, words, style, shots, strictWords })` | 返回 `sg` 实例；`words` 接受 `[{w, s, e}]` 或 `{words: [...]}` |
| 演员与镜头 | `sg.registerActor({ id, role, initialState })` / `sg.addShot({ id, start, end })` | `role`: `character`/`prop`/`type`/`data`/`bg`/`fx`/`camera` |
| 词拍与因果 | `sg.addCue({ at, target, action, duration, priority, stateChange, easing, anticipationFrames, monotonic, causes })` | `at` 支持 `'word:关键词'`、`'word:关键词#2'` 或秒数；词拍默认 `anticipationFrames: -3`；`causes` 递归嵌套形成因果链 |
| 停顿与转场 | `sg.declareHold({ start, end, reason })` / `sg.addTransition({ at, type, duration, fromShot, toShot })` | 有动机转场自动标 `motivated: true` |
| 闭式物理 | `evalDampedSpring(dt, { k, c, m, from, to, v0 })` | 返回 `{ value, velocity, progress, settled, regime }` |
| 落体弹跳 | `evalDropBounce(dt, { height, gravity, restitution, maxBounces, squashAmp })` | 返回 `{ y, vy, impactStrength, bounceCount, squashX, squashY, settled }`（严格 `squashX * squashY === 1`） |
| 动态文字 | `evalKineticWord(t, { style, at, duration })` | `style`: `slam` / `slice-split` / `bounce-drop` / `rocket-pop` / `deflate` |
| 辅助节拍 | `evalStagger` / `evalDigitRoll` / `evalStrokeProgress` / `evalFollowLag` / `evalSquashFromVelocity` | 全闭式确定性解析解，零 `Math.random()` |
| 世界摄像机 | `createWorldCamera(keyframes, { worldWidth, worldHeight })` + `evalWorldCamera(cam, t)` + `evalCameraShake(t, shakes)` + `evalMatchCutBlend(from, to, p)` | 返回 `{ x, y, zoom, rot, shot }` |
| 采样与导出 | `sg.recordFrame(frameIndex, t, actorSnapshots)` + `sg.exportMotionLog()` | 导出标准 `motion-log.json` 供 `motion-audit.mjs` L1 审计 |

### 最小可运行代码模板（可直接复制到页面或 Node 渲染器）

```js
// 浏览器端通过 <script src="../../styles/_shared/motion-core.js"></script> 引入后使用 window.JACKY_MOTION_CORE
// Node 端可直接 require('./library/styles/_shared/motion-core.js')
const MC = typeof window !== 'undefined' ? window.JACKY_MOTION_CORE : require('./library/styles/_shared/motion-core.js');

const words = [
  {w: '五分钟', s: 0.5, e: 0.9},
  {w: '启动', s: 1.4, e: 1.8},
  {w: '引爆', s: 2.2, e: 2.6},
  {w: '切换', s: 3.3, e: 3.7},
  {w: '翻倍', s: 4.3, e: 4.7},
  {w: '定格', s: 5.2, e: 5.6},
];

const sg = MC.createSceneGraph({
  fps: 24,
  duration: 6.0,
  words,
  style: 'paper-blue-sketch',
  shots: [
    {id: 'S01', start: 0.0, end: 3.0},
    {id: 'S02', start: 3.0, end: 6.0},
  ],
});

// 1. 注册独立前景演员（每镜确保至少 3 个前景演员各自运动/变态）
sg.registerActor({id: 'hero', role: 'character'});
sg.registerActor({id: 'lever', role: 'prop'});
sg.registerActor({id: 'headline', role: 'type'});
sg.registerActor({id: 'counter', role: 'data'});

// 2. 绑定词拍与 3 环因果链（主事件 priority: 'primary'，连锁用 'secondary'）
sg.addCue({
  at: 'word:五分钟',
  target: 'counter',
  action: 'digit-flip',
  duration: 0.3,
  priority: 'primary',
  stateChange: true,
  easing: 'outBack',
  causes: [{
    delay: 0.08, target: 'lever', action: 'wobble', duration: 0.25,
    causes: [{delay: 0.10, target: 'headline', action: 'slam', duration: 0.32}],
  }],
});

sg.addCue({at: 'word:启动', target: 'lever', action: 'prime', duration: 0.25, priority: 'primary', stateChange: true});

sg.addCue({
  at: 'word:引爆',
  target: 'hero',
  action: 'pull-lever',
  duration: 0.35,
  priority: 'primary',
  stateChange: true,
  causes: [{
    delay: 0.08, target: 'lever', action: 'snap', duration: 0.22,
    causes: [{delay: 0.12, target: 'headline', action: 'rocket-pop', duration: 0.34}],
  }],
});

sg.addCue({at: 'word:切换', target: 'hero', action: 'point', duration: 0.28, priority: 'primary', stateChange: true});
sg.addCue({at: 'word:翻倍', target: 'counter', action: 'roll-up', duration: 0.35, priority: 'primary', stateChange: true, easing: 'outCubic'});
sg.addCue({at: 'word:定格', target: 'headline', action: 'lock', duration: 0.28, priority: 'primary', stateChange: true, easing: 'outBack'});

// 3. 声明合法悬念停顿（可选，<= 0.5s，每 15s 最多 1 次）与有动机转场
sg.declareHold({start: 2.75, end: 3.0, reason: 'beat-before-cut'});
sg.addTransition({at: 3.0, type: 'whip-pan', duration: 0.28, fromShot: 'S01', toShot: 'S02'});

// 4. 连续世界摄像机
const cam = MC.createWorldCamera([
  {t: 0.0, x: 960, y: 540, zoom: 1.0, shot: 'S01'},
  {t: 3.0, x: 2880, y: 540, zoom: 1.04, ease: 'inOutCubic', shot: 'S02'},
  {t: 6.0, x: 2880, y: 520, zoom: 1.0, ease: 'outCubic', shot: 'S02'},
]);

// 5. 确定性 seek(t)：纯函数求值 + 记录 motion-log（保持前景演员持续独立运动）
function evalFrame(frameIndex) {
  const t = frameIndex / 24;
  const camPose = MC.evalWorldCamera(cam, t);
  const spring = MC.evalDampedSpring(Math.max(0, t - 0.5), {k: 260, c: 16, from: 0, to: 1});
  const drop = MC.evalDropBounce(Math.max(0, t - 2.2), {height: 180, restitution: 0.36});
  const wordFx = MC.evalKineticWord(t, {style: 'slam', at: 0.68, duration: 0.32});

  sg.recordFrame(frameIndex, t, {
    camera: {x: camPose.x, y: camPose.y, zoom: camPose.zoom, rot: camPose.rot},
    hero: {x: 420 + spring.value * 40 + Math.sin(t * 4.2) * 14, y: 760 + Math.cos(t * 3.1) * 8, state: t >= 3.3 ? 'point' : (t >= 2.2 ? 'pull' : 'idle'), phase: t >= 3.0 ? 's2' : 's1'},
    lever: {x: 820, y: 660 + drop.y + Math.sin(t * 5.0) * 10, rot: spring.value * 0.6 + Math.sin(t * 3.8) * 0.12, state: t >= 2.28 ? 'down' : 'up'},
    headline: {x: 960 + Math.sin(t * 3.6) * 12, y: 300 + wordFx.dy, scaleX: wordFx.scaleX, scaleY: wordFx.scaleY, phase: t >= 5.2 ? 'locked' : wordFx.phase},
    counter: {x: 1380, y: 540 + Math.cos(t * 4.4) * 10, value: Number((1 + t * 0.8).toFixed(2)), state: t >= 4.3 ? 'doubled' : 'active'},
  });
}

for (let f = 0; f < 144; f++) evalFrame(f);
// 在页面中挂载 window.__exportMotionLog = () => sg.exportMotionLog()，渲染时传 --motion-log 自动落盘
if (typeof window !== 'undefined') window.__exportMotionLog = () => sg.exportMotionLog();
const motionLog = sg.exportMotionLog(); // 落盘为 motion-log.json 交 motion-audit.mjs 审计
```

> **直接复制最小 2.0 样板**：可参考 `library/styles/manga-halftone/template-v2.html`，已内置 `motion-core.js`、`puppet-2d.js`、`actor-v2.js`、`mechanisms.js`、`window.__exportMotionLog` 与 `--character` 三态切换。

---

## 4. 双层反幻灯片硬门禁与木偶压力门禁

### 4.1 `motion-audit.mjs` 双层门禁（2.0 唯一成片动效硬标准）

```sh
# 完整双层严格门禁（L1 场景图日志 + L2 像素补偿局部运动）
node library/tools/motion-audit.mjs \
  --log "<项目>/out/motion-log.json" \
  --video "<项目>/out/video.mp4" \
  --strict --json "<项目>/review/motion-audit.json"

# 开发期先快速审 L1 场景图日志（毫秒级，无需等渲染）
node library/tools/motion-audit.mjs --log "<项目>/out/motion-log.json" --strict

# 仅审已有成片 L2 像素兜底（可选 --shots <shots.json> 传精确切镜表）
node library/tools/motion-audit.mjs --video "<项目>/out/video.mp4" --strict
```

- **L1（权威层 — 场景图日志）**：校验 M1–M8 + R6 + R10，全部阈值见第 1 节表格。
- **L2（像素兜底层 — Python3 + OpenCV）**：先用 LK 光流 + RANSAC 扣除全局仿射镜头运动，再统计 16×9 网格局部残差（自动排除底部字幕区）：
  - 每镜补偿后局部运动格均值 **≥ 8%**
  - 无局部运动帧占比 **≤ 10%**
  - 镜头首尾内容变化占比 **≥ 20%**
  - 若某镜同时满足 `局部 < 1.5%`、`无动帧 ≥ 70%`、`首尾变 < 5%`，直接判定为 `SLIDESHOW!`（Ken Burns 底板推拉）并拦截。

> **关于 `richness.mjs` 的定位降级**：`richness.mjs` 因无法区分「全屏镜头推拉」与「真实局部动效」，现降级为 **黑帧 / 画面卡死卫生检查**；衡量是否为真动效的权威门禁一律以 `motion-audit.mjs --strict` 为准。

### 4.2 `rig-stress.mjs` 2D 木偶压力门禁（线条风格角色必备）

```sh
node library/tools/rig-stress.mjs \
  --style manga-halftone --strict \
  --out "<项目>/review/rig-audit.png" \
  --json "<项目>/review/rig-stress.json"
```

校验 10 核心动作 + 8 极限关节态 × 24 相位的 5 项硬指标：`zOrderConstant`（0 次 Z 序跳变）、`jointLimitsRespected`（正面步态胯角 ≤ ±6°）、`bootOverlapOk`（双靴重叠比 ≤ 10%）、`shoulderContinuityOk`（肩缝 ≤ 1px、肩盖覆盖 ≥ 99%）、`determinismOk`（跨序 `seek(t)` 像素 0 diff）。

### 4.3 常见 FAIL 排错速查表

| 报错指标 | 典型根因 | 直接修法 |
|---|---|---|
| `M1 FAIL` | 同镜只有 1–2 个前景演员动，或某 0.25s 窗口前景全静止 | 为道具/数字/辅助图标增加独立次要弹性或状态切换，并确保每帧写入 `recordFrame` |
| `M2 FAIL` | `word:` 拼写未对齐 `words.json`，或出现超过 1.2s 的无事件空窗 | 用 `sg.resolveWord('word:...')` 核对原词；在长句中补充次要词拍事件 |
| `M3 FAIL` | 事件全是平移/缩放，`stateChange: false` 过多 | 把数字翻牌、颜色切换、部件展开、文字替换等真实状态演变标为 `stateChange: true` |
| `M4 FAIL` | `> 2.0s` 镜头从头到尾停留在单一状态 | 按「入场 → 词拍冲击 → 结果演化」拆出 2–3 个离散 `phase`/`state` |
| `M5 FAIL` | 事件孤立，缺少 `causes` 嵌套 | 在主词拍上通过 `causes: [{ delay, ..., causes: [...] }]` 串起 ≥ 3 环联动 |
| `M6 / L2 SLIDESHOW!` | 只动了摄像机或背景，前景元件未相对运动 | 删掉无效慢推底板；改为前景部件分层进场、机构运转或动态字形变形 |
| `M7 FAIL` | `hard-cut` / `curtain-wipe` 占比过高 | 改用 `match-cut` / `whip-pan` / `object-wipe` / `through-panel` / `page-tear` |
| `M8 FAIL` | 同一时刻并发了 2 个 `priority: 'primary'` | 只保留主焦点为 `primary`，其余伴随动效改为 `secondary` 或 `ambient` |
| `R6 / R10 FAIL` | 出入场用了 `linear` 或停顿超时/过密 | 改用 `outBack`/`outCubic`（匀速传动显式加 `monotonic: true`）；停顿压到 ≤ 0.5s 且间隔 ≥ 15s |

---

## 5. 商用安全字体与渲染标准

### 5.1 商用安全中文字体清单（避免版权风险）

视频画面与字幕请优先选用本地开源或免费商用字体，**避免在成片中直接使用冬青黑体（`Hiragino Sans GB`）或苹方（`PingFang SC`）等系统版权字体**：

| 用途 | 推荐商用安全字体 | CSS `font-family` 名称 | 许可 |
|---|---|---|---|
| 冲击标题 / 漫画 / 波普 | **得意黑（Smiley Sans）** | `"Smiley Sans", "SmileySans-Oblique"` | SIL OFL 1.1 |
| 正文 / 字幕 / 毛毡 3D 字 | **阿里巴巴普惠体（Alibaba PuHuiTi）** | `"Alibaba PuHuiTi", "Alibaba-PuHuiTi-Bold"` | 免费商用 |
| 衬线 / 水墨 / 杂志编辑 | **思源宋体（Source Han Serif CN）** | `"Source Han Serif CN", "SourceHanSerifCN-Heavy"` | SIL OFL 1.1 |
| 手写 / 笔记 / 绘本批注 | **霞鹜文楷 / 小赖体（LXGW WenKai / Xiaolai）** | `"LXGW WenKai", "Xiaolai"` | SIL OFL 1.1 |

> 仓库 `library/public/fonts/` 已内置 SIL OFL 1.1 的 `Xiaolai` 与 `Excalifont`；本机环境可配合安装阿里巴巴普惠体 / 得意黑 / 思源宋体 / 霞鹜文楷用于本地渲染。严禁调用 `ctx.strokeText()`（文字边缘一律用填充层/投影/距离场体积替代）。

### 5.2 成片视频与响度交付标准

`library/tools/render-papercut.mjs` 已内置完整广播级编码与音频管线：

- **视频编码**：H.264 `High@4.1`（`-profile:v high -level:v 4.1`）、严格 CFR 帧率（2.0 动画推荐 `--fps 24`，拍二动作 12fps 整数倍无抖动；默认支持 `--fps 24` 或 `--fps 30`）、`yuv420p`、全链路 **BT.709**（删 ICC Profile + `out_color_matrix=bt709` + `color_primaries/trc/colorspace=bt709` + TV 有限色域）。
- **音频响度**：`ebur128=peak=true` 测量 + 线性增益 2-pass 标准化至 **`-12 LUFS` / 真峰值 `≤ -1.5 dBTP`**（限幅器预留 `-2.0 dBTP` / `1ms` attack 防短瞬态 SFX 经 AAC 编码过冲），彻底避免动态多段泵浦失真（`--sfx auto` 自动挂载 `TL.sfx`）。
- **本地 JSON 加载与自动导出 `motion-log.json`**：
  - 浏览器在 `file://` 协议下调用 `fetch('words.json')` 或 `fetch('ip/custom/rig.json')` 会触发 CORS 拦截。若项目使用 `fetch()` 读取本地 JSON，推荐在项目目录启动本机回环静态服务（如 `python3 -m http.server 8765 --bind 127.0.0.1`），并将 `http://127.0.0.1:8765/index.html` 直接传给 `render-papercut.mjs`（或在离线 `file://` 模式下将数据内联为 `<script src="data-bundle.js">`）；
  - 只要页面暴露 `window.__exportMotionLog()`（或 `window.exportMotionLog()` / `window.MOTION_SCENE_GRAPH.exportMotionLog()`），渲染时加上 `--motion-log "<项目>/out/motion-log.json"` 即可在成片结束时自动落盘供 `motion-audit.mjs` 审计。

```sh
# 方式 A：直接渲染本地 HTML，并自动导出 motion-log.json
node library/tools/render-papercut.mjs "<项目>/index.html" \
  --ratio h --fps 24 --character neutral \
  --motion-log "<项目>/out/motion-log.json" \
  --audio "<口播.wav>" --music none --sfx auto --format jpeg \
  -o "<项目>/out/video.mp4"

# 方式 B：页面用 fetch() 读 words.json / rig.json 时，走本机 http://127.0.0.1 避免 file:// CORS
python3 -m http.server 8765 --bind 127.0.0.1 --directory "<项目>" &
node library/tools/render-papercut.mjs "http://127.0.0.1:8765/index.html" \
  --ratio h --fps 24 --character custom \
  --motion-log "<项目>/out/motion-log.json" \
  --audio "<口播.wav>" --music none --sfx auto --format jpeg \
  -o "<项目>/out/video.mp4"
```

---

## 6. 10 套风格的动效载体分级速查表

| 分级 | 风格 ID | 中文名 | 免费开源 | 动效载体与主题扩展方式 |
|---|---|---|---|---|
| **纯代码平面（8 套，¥0 随主题无限绘制）** | `paper-blue-sketch` | 纸蓝手绘笔记 | 是 | Canvas 逐笔描线 + `mechanisms.js` + `puppet-2d.js`（斜排线） |
| | `os-pop-collage` | 现代 OS 波普拼贴 | 是 | 窗口/通知/键盘组件 + `mechanisms.js` + 中性/自定义角色 |
| | `pixel-rpg-quest` | 16-bit 像素 RPG | 是 | 像素格精灵/HUD/弹幕 + 拍二格栅物理 + `mechanisms.js` |
| | `retro-papercut` | 深林纸雕剧场 | Pro | 叠层纸雕拱门 + 12fps 折纸/卡槽/火漆物理 + `mechanisms.js` |
| | `surreal-collage` | 画廊丝网蒙太奇 | Pro | 丝网错位套印 + 胶片框/和纸胶带 + `mechanisms.js` |
| | `little-prince-watercolor` | 小王子水彩绘本 | Pro | 水彩星空/小星球弧线 + 柔性粒子 + `mechanisms.js` |
| | `manga-halftone` | 黑白网点漫画分镜 | Pro | 单次网屏/斜切分格/速度线 + `puppet-2d.js` v2 橡皮管木偶 |
| | `neo-ink-editorial` | 新中式留白水墨 | Pro | 宣纸枯笔/飞白笔刷/朱砂印 + `puppet-2d.js`（水墨线） |
| **实拍手作质感（2 套，内置通用件 + 按主题增补 + 代码物理）** | `plush-wool-felt` | 温暖毛绒羊毛毡 | Pro | 28 件实拍透明毛绒件 + `drawProceduralFeltText` + `drawPropWithWoolShadow` + `clip-actor.js` 12fps 序列帧 |
| | `clay-miniature` | 软陶粘土微缩世界 | Pro | 内置软陶道具 + 按需增补 2–4 件实拍粘土件 + `evalClayLand` 弹性物理 |

- 新主题视觉元素怎么来？详见 [按主题动态元素扩展 SOP](topic-elements.md)。
- 如何替换为自己的品牌/个人 IP？详见 [自定义 IP 接入与三态规范](ip-onboard.md)。
