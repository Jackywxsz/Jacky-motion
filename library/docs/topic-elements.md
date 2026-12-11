# 按主题动态元素扩展 SOP（Topic Elements）

> 换了一个全新口播主题（如**咖啡因睡眠、AI Agent 架构、复利投资、物理实验**）时，专属视觉元素从哪里来？本手册按风格载体给出两套零卡死的标准扩展流程。

---

## 1. 纯代码平面 8 套风格（¥0 无限扩展，零生图 API）

适用风格：`paper-blue-sketch`、`os-pop-collage`、`pixel-rpg-quest`（免费开源 3 套），以及 `retro-papercut`、`surreal-collage`、`little-prince-watercolor`、`manga-halftone`、`neo-ink-editorial`（Pro 5 套）。

这 8 套风格不依赖固定贴图库，Agent 按口播主题实时拆出**核心名词（道具/数据载体）**与**核心动词（物理变化）**，用 3 层共享积木直接用 Canvas 代码绘制，天然支持任意新主题且 100% 确定性：

### 第 1 步：把主题口播拆成「名词 → 机制 → 动词」

| 主题示例 | 核心名词（前景演员） | 优先选用的 `mechanisms.js` 机制 | 动词与 `motion-core.js` 物理原语 |
|---|---|---|---|
| **咖啡因与睡眠** | 腺苷分子、大脑受体锁孔、咖啡杯、睡眠时钟 | `drawFlowPipeline`（阻塞通道）+ `drawBalanceScale`（清醒 vs 困意失衡） | 受体堵住 `evalDampedSpring` → 指针狂转 → 晚间反扑 `evalDropBounce` + 标题 `deflate` |
| **AI Agent 架构** | 用户意图、大脑调度器、工具节点、记忆库 | `drawSignalNetwork`（脉冲分发）+ `drawLayeredExplode`（四层架构拆解） | 脉冲点亮节点 `evalStagger` → 工具返回数据 → 汇总卡片 `rocket-pop` |
| **复利投资** | 本金雪球、时间齿轮、收益曲线、门槛线 | `drawGearSystem`（时间×利率咬合齿轮）+ `drawDominoChain`（指数级推倒） | 小齿轮带动大齿轮匀速旋转（`monotonic: true`）→ 数字 `evalDigitRoll` 翻倍飙升 |
| **物理实验** | 砝码、滑轮、激光束、传感器读数 | `drawBalanceScale`（力矩天平）+ `drawFlowPipeline`（能量转换） | 砝码坠落 `evalDropBounce` → 天平过冲晃动 `evalDampedSpring` → 读数 `slam` |

### 第 2 步：组合 3 层共享代码原语

1. **动效与因果层（`library/styles/_shared/motion-core.js`）**：
   - 注册前景演员（`role: 'prop' | 'data' | 'type' | 'character'`）并绑定 `words.json` 词拍；
   - 用 `evalDampedSpring`、`evalDropBounce`、`evalKineticWord`、`evalDigitRoll`、`evalStrokeProgress` 驱动每件主题道具的独立运动与状态变化。
2. **6 大可换肤物理机制（`library/styles/_shared/mechanisms.js`）**：
   - `drawFlowPipeline`（管道/节点过滤）、`drawBalanceScale`（阻尼天平称重）、`drawGearSystem`（齿数比精确咬合齿轮，支持 `showLabels: false` 纯结构模式与 `drawGearPath`）、`drawLayeredExplode`（等轴测分层剖析）、`drawSignalNetwork`（网络脉冲波纹）、`drawDominoChain`（级联多米诺推倒）；
   - 传入 `style: '<当前风格 ID>'`（或 `styleId` / `theme`）即可自动匹配该套风格的色板与线风，零手调配色。

   | 机制函数 | 最小常用 `opts` 参数（均支持 `style` / `styleId` / `theme` 换肤） |
   |---|---|
   | `drawFlowPipeline(ctx, rect, t, opts)` | `inputLabel` (`'输入流'`)、`gateLabel` (`'过滤闸'`)、`passLabel` (`'有效输出'`)、`dropLabel` (`'噪声分流'`)、`packetCount` (`6–14`)、`speed` (`0.34`) |
   | `drawBalanceScale(ctx, rect, t, opts)` | `leftWeight` (`1–6`)、`rightWeight` (`1–6`)、`leftLabel` (`'投入成本'`)、`rightLabel` (`'复利回报'`) |
   | `drawGearSystem(ctx, rect, t, opts)` | `labels` (`['驱动','飞轮','增长']`)、`speed` (`0.95` rad/s)、`showLabels` (`true`，纯漫画/印刷可传 `false`)、`showArrows` (`true`) |
   | `drawLayeredExplode(ctx, rect, t, opts)` | `layers` (`string[]` 或 `{label}[]`，2–5 层)、`t0` (`0`)、`dur` (`1.2`)、`explode` (可选 `0..1`)、`activeIndex` (高亮层索引) |
   | `drawSignalNetwork(ctx, rect, t, opts)` | `nodes` (`[{id, nx, ny, label, role, labelPos}]`)、`edges` (`[{from, to, delay}]`)、`cycle` (`2.2`s) |
   | `drawDominoChain(ctx, rect, t, opts)` | `count` (`4–9`)、`t0` (`0`)、`stepDelay` (`0.19`)、`fallDur` (`0.42`)、`labels` (`[{index, text}]`) |
3. **风格专属渲染原语（各 `library/styles/<风格>/engine.js`）**：
   - `paper-blue-sketch`：逐笔描线生长 + 纸蓝/暖橙双色批注圈画；
   - `os-pop-collage`：Mac 交通灯窗口、系统通知气泡、3D 键盘踩键脉冲；
   - `pixel-rpg-quest`：16-bit 像素精灵、血条/经验条、JRPG 对话框与像素粒子；
   - `manga-halftone`：单次 45° 网点铺底、斜切分格、集中速度线与爆炸字；
   - `neo-ink-editorial`：宣纸留白、飞白枯笔轨迹、朱砂方印盖章；
   - `retro-papercut` / `surreal-collage` / `little-prince-watercolor`：叠层折纸投影 / 丝网错位套印 / 水彩星轨光斑。

### 第 3 步：验证

直接导出 `motion-log.json` 跑 `node library/tools/motion-audit.mjs --log <log.json> --strict`，确认每镜前景运动体 ≥ 3、词拍命中 100%、每 8–10 秒有 ≥ 3 环因果链，再渲染成片跑 L2 像素审计。

---

## 2. 实拍手作质感 2 套风格（`plush-wool-felt` / `clay-miniature`）

实拍手作风格靠真实的微距光影与纤维/粘土肌理出质感，采用 **「第一层内置通用件（¥0） + 第二层主题专属道具按需增补」** 的双层策略：

### 第一层：内置通用包（¥0，开箱直接组装）

以 `library/styles/plush-wool-felt/` 为例，仓库已内置可直接复用的棚拍底板、通用透明部件与程序化文字引擎：

| 资源类型 | 位置 / API | 现成内容与用途 |
|---|---|---|
| 空工作台棚拍底板 | `textures/workbench-backdrop.jpg`、`textures/cream-plush-bg.jpg` | 3200K 左上 45° 暖光空舞台，直接放任意道具不穿帮 |
| 内置 28 件实拍透明件 | `props/manifest.json`（MIT `BiRefNet-matting` 精抠） | 数字与标点（`digit_1` / `digit_2` / `digit_5` / `bang`）、五色毛球与双星粒子（`ball_blue/amber/red/gray/green`、`star_gold/blue`）、通用布标（`cloth_tag`）、时钟拆件（`clock_body/hour/minute/hammer`）、开关拆件（`switch_base/lever_arm`）、灯泡（`bulb_off/on`、`spark`）、容器与仪表（`gift_base/lid`、`gray_box`、`mystery_box`、`thermometer`、`brain`、`phone`） |
| 任意中文 3D 毛毡字 | `engine.drawProceduralFeltText(ctx, text, x, y, opts)` | 基于商用安全 `Alibaba PuHuiTi` Bold (700) + 0.08em 字距 + Chamfer 距离场枕头柔光 + 3D 立体侧壁，保护「飙/厌/倦/自/制」全部内部孔洞，**0 糊洞、0 白斑雪花、0 `ctx.strokeText`**，支持任意新主题中文大字与 `deflate` 泄气物理 |
| 中性平替角色 | `characterMode: 'neutral'` | 奶油毛绒几何胶囊导览员（带钴蓝针织围巾），0 版权风险、0 API 费用 |

> `clay-miniature` 同理内置 `props/`（`bulb.png`、`inbox.png`、`laptop.png`、`rocket.png` 及 `props-manifest.json`）与 `evalClayLand` 弹性物理。

### 第二层：按新主题增补 2–4 件专属实物道具（1 张 2×2 拼盘图搞定）

当新主题需要专属强隐喻实物（如讲睡眠需要**咖啡杯、月亮抱枕、眼罩、褪黑素瓶**；讲投资需要**存钱罐、金砖、雪球、火箭**）时，不必逐件单图生成，**只需生成 1 张 2×2 拼盘图**即可拿到 4 件光色完全一致的新道具：

#### 1）标准 2×2 中性灰棚拍提示词模板（可直接复制替换方括号）

```text
2x2 clean grid product photography sheet of 4 separate handmade needle-felted wool plush miniature props (or matte polymer clay props for clay-miniature), arranged in 4 quadrants with generous empty margin between items and no divider lines:
Top-Left: [道具1，例如：a cozy ceramic-style cream wool-felt coffee mug with cobalt felt sleeve];
Top-Right: [道具2，例如：a chunky vintage wool-felt alarm clock with brass bell];
Bottom-Left: [道具3，例如：a fluffy crescent moon wool-felt pillow];
Bottom-Right: [道具4，例如：a stitched wool-felt battery icon with glowing amber bar].
Lighting: warm 3200K tabletop studio key light from top-left 45 degrees, soft tactile wool fibers, matte finish, slight macro depth.
Background: completely flat uniform neutral gray #808080 backdrop, NO cast shadows on background, NO text, NO borders, NO watermark, each object fully inside its quadrant with intact edges.
```

> 关键要求：**背景必须是纯平中性灰 `#808080`**（避免纯白/品红底导致毛绒边缘色污染）、**光源锁定 3200K 左上 45°**（与内置空工作台及角色受光严丝合缝）。

#### 2）本地 MIT `BiRefNet-matting` 抠透明 + 中性灰去污

把 2×2 拼盘按四象限切分后，用本地开源 MIT 许可模型 `ZhengPeng7/BiRefNet-matting` 抠出柔和毛绒 alpha 通道，并执行三步去污流程（与 `props/manifest.json` 保持同一标准）：
1. **中性灰物理反混合（`neutral-gray-physical-unmix`）**：对半透明边缘按 `C = (P - (1 - a) * 128) / a` 还原真实毛绒前景色；
2. **最近前景扩散（`nearest-fg-diffusion`）**：把 `alpha <= 2/255` 透明像素 RGB 归零（0 dirty RGB），同时沿边外扩前景色彩防止缩放灰边；
3. **预乘 Lanczos 缩放（`premul-lanczos`）**：统一压到高度约 260–400px 的紧凑透明 PNG，沉淀至 `library/styles/<style>/props/<prop_name>.png` 并登记到 `props/manifest.json`（含 `width`、`height`、`anchor: {x: 0.5, y: 0.92}`），后续同主题视频直接复用。

#### 3）挂入 `motion-core.js` + `drawPropWithWoolShadow` 物理驱动

```js
// 在 seek(t) 中把刚抠好的透明道具交由 drawPropWithWoolShadow 渲染，自动获得暗可可棕压陷接触影 + 12fps 定格微呼吸
const drop = MC.evalDropBounce(Math.max(0, t - 1.2), {height: 220, restitution: 0.34});
engine.drawPropWithWoolShadow(ctx, propImages.coffee_mug, {
  x: 680,
  y: 720 + drop.y,
  height: 280,
  altitude: Math.max(0, -drop.y),
  impactCompression: drop.impactStrength,
  t,
}, {
  anchorX: 0.5,
  anchorY: 0.92,
  tactileJitter: 0.35,
  stopMotionFps: 12,
});
```

---

## 3. 无生图工具 / 纯离线兜底策略（永不卡死）

如果当前 Agent 或用户环境**没有配置任何生图 API**，面对 `plush-wool-felt` 或 `clay-miniature` 主题依然可以 ¥0 完成高质量 2.0 真动效成片：

1. **优先调用内置通用零件**：用 `props/` 现成的时钟、开关、灯泡、盒盖、五色毛球、星星粒子与布标搭建核心隐喻（如时钟讲效率/睡眠、开关讲触发机制、毛球堆叠讲复利/积累、盒子开合讲黑箱拆解）；
2. **主视觉用 `drawProceduralFeltText` 3D 毛毡字块挑大梁**：把核心主题关键词直接渲染为钴蓝/焦糖/赤陶 3D 针刺毛毡立体大字，结合 `evalDropBounce`、`evalDampedSpring` 与 `deflate` 做物理坠落、撞击压扁、泄气坍塌；
3. **用粗毛线与针织组件补足结构动效**：叠加 `drawKnittedFrame`、`drawFeltCard`、`drawYarnWipeTransition` 与 `mechanisms.js` 物理机制，在无任何外部 API 的情况下依然稳过双层 `motion-audit.mjs --strict`。
