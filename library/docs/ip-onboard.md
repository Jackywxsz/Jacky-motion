# 用户自定义 IP 一键替换与三态规范（IP Onboard）

> MotionCool 2.0 通过 `library/styles/_shared/actor-v2.js` 彻底解耦「镜头导演调用」与「底层角色资产」，对外发布包（Free / Pro）严守版权红线：**默认内置原创可动平替 IP，10 分钟即可替换为任意自有品牌/个人 IP，且对外包物理剔除所有内部演示 IP 资产**。

---

## 1. 对外三态规范与版权红线

| 模式 | 适用场景 | 外部图片与 API 费用 | 行为与能力说明 |
|---|---|---|---|
| **`neutral`**（对外默认） | Free 与 Pro 开箱即用 | **¥0，零图片依赖** | 内置原创可商用几何活木偶，按当前风格自动换肤（手绘纸蓝线、OS 磨砂白、像素格、漫画粗墨线、水墨宣纸、奶油毛绒围巾等），支持 `puppet-2d.js` 全部动作与表情，0 版权风险 |
| **`custom`** | 替换为自有品牌 / 个人 IP | 自备 1 张立绘起步 | 读取项目 `ip/custom/`（支持单图/多姿势静态贴纸、v2 分件木偶 `rig.json` 或 12fps 序列帧 `clips-manifest.json`），缺动作时由 `actor-v2.js` 确定性优雅降级并给出 `cutHint`，不报错不硬滑 |
| **`none`** | 纯图形 / 纯机制 / 强信息密度镜头 | **¥0，零图片依赖** | `render()` 静默不绘制，能力表声明 `hasActor: false`，构图自动居中收拢无空洞 |

- **版权红线**：对外导出的 Free 与 Pro 发布包由 `tools/export-tier.mjs` 自动执行物理过滤与三重门禁校验，**100% 不含任何内部演示 IP 原图、分件或私有配乐**。
- **切换方式**：渲染 CLI 传 `--character neutral|custom|none`，浏览器预览传 `?character=neutral|custom|none`，或在项目 `index.html` 的 `CONFIG` 中写入 `characterMode: 'custom'` 与 `customBase: 'ip/custom'`。

---

## 2. 平面线条风格替换流程（10 分钟接入 `puppet-2d.js` v2）

适用风格：`manga-halftone`、`paper-blue-sketch`、`neo-ink-editorial`（以及支持 `custom` 贴纸的其余平面风格）。

### 第 1 步：准备 1 张中性 A 字站姿立绘（可选 2–3 张英雄态）
- 提供 1 张**正面 A 字站姿全身透明 PNG**（`stand.png`，建议高度 600–1024px，四边紧凑留白 4%–8%，背景完全透明且 `alpha <= 2` 处 RGB 归零）。
- 如需特写/特殊演出，可额外准备 2–3 张透明英雄态（如 `P7_sit_small.png` 坐姿、`P8_hold_box.png` 抱物、`P9_facepalm_shock.png` 捂脸震惊、`ecu_head.png` 头部大特写）。

### 第 2 步：切出纯净躯干 + 接入 `puppet-2d.js` v2 橡皮管四肢
v2 木偶架构不再需要手工抠切与绑定容易脱肩的 4 条位图四肢，只需：
1. 从立绘切出 **3 个静态主体分件** 放入 `ip/custom/parts/`：
   - `parts/torso_clean.png`（去除了原四肢的纯净躯干）
   - `parts/head.png`（头部）
   - `parts/sprout.png`（可选头饰/呆毛/天线，自动获得 2 帧滞后二次弹性跟随）
2. 在 `ip/custom/rig.json` 中设置 `"rigVersion": 2` 与 `limbs.mode: "rubber-hose"`，指定左右肩坐标 `shoulderL`/`shoulderR`、左右胯坐标 `hipL`/`hipR` 与描边/填色参数；`puppet-2d.js` v2 会自动生成：
   - **无缝橡皮管四肢 + 圆形肩盖**（肩缝 ≤ 1px、肩盖覆盖 ≥ 99%）；
   - **恒定 Z 序**（全周期 0 次跳层）与 **2-Bone IK**（`pointAt` / `reachTo` 精准抓握舞台道具）；
   - **5 种替换手形**（`fist` / `open` / `point` / `thumbs_up` / `grip`）与 **4 种替换靴态**（`front` / `three_quarter` / `side` / `lifted`）；
   - **关节极限硬约束**（`shoulder: [-150, 60]`、`elbow: [0, 130]`、`hipFront: [-6, 6]`、`hipSide: [-32, 32]`、`head: [-15, 15]`）。

> 最小 `rig.json` 骨架参考：
> ```json
> {
>   "schema": "motioncool.puppet-2d/1",
>   "rigVersion": 2,
>   "style": "manga-halftone",
>   "ip": "custom",
>   "space": { "w": 410, "h": 577, "ref": "stand.png", "refH": 561, "foot": [205, 546] },
>   "jointLimits": { "shoulder": [-150, 60], "elbow": [0, 130], "hipFront": [-6, 6], "hipSide": [-32, 32], "head": [-15, 15] },
>   "limbs": { "mode": "rubber-hose", "style": "manga-halftone", "arm": { "shoulderL": [103, 328], "shoulderR": [258, 328], "upperLen": 39, "foreLen": 37 }, "leg": { "hipL": [128, 434], "hipR": [233, 434], "upperLen": 44, "lowerLen": 46 } },
>   "parts": {
>     "legL":  { "renderMode": "rubber-hose", "parent": "torso", "z": 10, "pivot": [128, 434] },
>     "legR":  { "renderMode": "rubber-hose", "parent": "torso", "z": 12, "pivot": [233, 434] },
>     "torso": { "src": "parts/torso_clean.png", "width": 296, "height": 292, "parent": null, "z": 30, "pivot": [181, 441], "pivotInImage": [148, 228] },
>     "armL":  { "renderMode": "rubber-hose", "parent": "torso", "z": 35, "pivot": [103, 328] },
>     "armR":  { "renderMode": "rubber-hose", "parent": "torso", "z": 38, "pivot": [258, 328] },
>     "head":  { "src": "parts/head.png", "width": 437, "height": 339, "parent": "torso", "z": 50, "pivot": [180, 296], "pivotInImage": [218, 312] }
>   }
> }
> ```

### 第 3 步：跑双门禁自检（5 项全绿再上片）

```sh
# 1. 资产完整性 + 透明通道 + 零紫边/脏 RGB + 清单 schema 校验（位置参数与 --dir 均可）
node library/tools/ip-onboard-check.mjs --dir "<项目>/ip/custom" --strict

# 2. 木偶 10 动作 + 8 极限态 24 相位压力门禁（支持 --ip-dir 直接验收仓外自定义 IP 目录）
node library/tools/rig-stress.mjs --style manga-halftone --ip-dir "<项目>/ip/custom" --strict --out "<项目>/review/rig-audit.png"
```

---

## 3. 实拍手作风格替换流程（`plush-wool-felt` / `clay-miniature`）

先准备 1 张 **纯平中性灰 `#808080`、3200K 左上 45° 暖顶光** 的全身站姿透明图（`stand.png`），按预算与动效需求二选一：

### 路线 A：静态多姿势 + 12fps 定格弹性物理（¥0，零视频 API）
- 只需放入 `ip/custom/stand.png`（必选），可选追加 `point.png` / `approve.png` / `peek.png` / `wave.png` / `think.png` / `idea.png`；
- 经 `actor-v2.js` 的 `custom-sprite` 后端加载，自动叠加等比刚体缩放、12fps 确定性微呼吸与脚底压陷接触影，零额外视频生成成本。

### 路线 B：首尾帧闭环 12fps 序列帧动作库（最高级实拍活体）
1. **生成 4–8 条闭环动作**：以 `stand.png` 同时作为首帧与尾帧，生成 4–8 条标准动作（推荐覆盖 `idle_breathe`、`nod_agree`、`wave_hi`、`point_right`、`cheer_jump`、`shock_lean`、`thumbs_up`、`hold_think`），确保首尾一致无跳切；
2. **抽 12fps 帧 + 本地 MIT `BiRefNet-matting` 抠透明**：按 12fps 抽帧并用 `ZhengPeng7/BiRefNet-matting` + 中性灰物理反混合去污输出 384×384（或统一分辨率）透明 PNG 至 `ip/custom/clips/<action>/f001.png...`；
3. **写 `ip/custom/clips-manifest.json` 接入合成三件套**：

```json
{
  "schemaVersion": 1,
  "style": "plush-wool-felt",
  "ip": "custom",
  "fps": 12,
  "width": 384,
  "height": 384,
  "anchor": { "x": 0.5, "y": 0.94 },
  "clips": {
    "idle_breathe": {
      "dir": "clips/idle_breathe",
      "frameCount": 24,
      "fps": 12,
      "width": 384,
      "height": 384,
      "anchor": { "x": 0.5, "y": 0.94 },
      "frames": ["clips/idle_breathe/f001.png", "clips/idle_breathe/f002.png"]
    }
  }
}
```

接入 `actor-v2.js` + `clip-actor.js` 后自动获得毛绒合成三件套：
- **`drawWoolContactShadow`**：暗可可棕 `#2B1F19` 三层柔和压陷接触影（随起跳 `airborneRatio` 同步收缩）；
- **`applyStudioKeyLight`**：离屏 `source-atop` 3200K 左上 45° 暖顶光 + 暖金轮廓光统一（不脏背景）；
- **`dofBlur`**：与舞台微距景深同步虚化，跨动作在 stand 边界零缝切换或 0.15s 柔切。

---

## 4. 一键自检 CLI：`library/tools/ip-onboard-check.mjs`

把任何自定义 IP 目录交给 `ip-onboard-check.mjs`，1 秒自动完成文件结构、清单 Schema 与逐像素 PNG 质量审计（纯 Node 22+ 零外部依赖）：

```sh
# 自动识别模式（sprite / rig / clips）并严格验收（同时支持位置参数或 --dir）
node library/tools/ip-onboard-check.mjs --dir "<项目>/ip/custom" --strict

# 指定模式并导出机器可读 JSON 报告
node library/tools/ip-onboard-check.mjs "<项目>/ip/custom" --mode rig --strict --json "<项目>/review/ip-check.json"
```

### 自动校验清单

| 检查项 | 级别 | 判定标准与修复指引 |
|---|---|---|
| 文件与模式完整性 | ERROR | `sprite` 需含 `stand.png`；`rig` 需 `rig.json` 及全部引用 `parts/*.png` 存在；`clips` 需 `clips-manifest.json` 及全部 `frames[]` 存在 |
| 清单 Schema 合规 | ERROR | `rig.json` 校验 `space` / `parts` 及 v2 `jointLimits` / `limbs`；`clips-manifest.json` 校验 `fps` / `anchor` / `clips` / `frameCount === frames.length` |
| 真实透明通道 | ERROR | PNG 具备 Alpha 通道（ColorType 4/6 或 tRNS）且透明像素占比 > 1%、前景不透明占比 > 1%（拦截未抠底实心方块图） |
| 零脏 RGB（透明区归零） | ERROR | `alpha === 0` 的完全透明像素中非零 RGB 占比 `≤ 0.5%`（超标会导致缩放出现黑/白/灰边，需把完全透明像素 RGB 归零） |
| 零紫边 / 品红残留 | ERROR | 边缘像素中品红溢出（`min(R,B) - G > 35` 且 `R>120, B>120`）占比 `≤ 1.5%`（超标需做品红 despill 或改用中性灰底 + `BiRefNet-matting`） |
| 分辨率与裁剪紧凑度 | WARN（`--strict` 拦） | 建议高度 ≥ 200px、角色前景有效高度占比 ≥ 40%（留白过多会导致画面里角色偏小） |
