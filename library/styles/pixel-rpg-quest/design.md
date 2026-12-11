# 16-bit 像素 RPG 闯关（pixel-rpg-quest）：风格宪法

本风格包以经典 16-bit SNES/GBA JRPG 闯关界面为全画布讲解舞台（已正式转正 `site: true`，与 `paper-blue-sketch`、`retro-papercut`、`surreal-collage`、`os-pop-collage` 并列为 5 套一等全画布风格）。色板与三画幅安全区参数在 `skin.json`；元数据与转场在 `style.json`；样式、渲染引擎与三画幅示范模板在 `stage.css`、`engine.js` 与 `template.html`；7 套 HD-2D 像素光影芽仔透明精灵资产位于 `ip/yazai/`。

## 1. 16-bit 像素视觉原则

- **JRPG 克制高对比色板**：
  - 暮蓝世界底 `#0E1A3D`（配合 `#162A5C` / `#243F7A` 阶梯带），整体明度与饱和度克制，严禁背景抢主窗信息。
  - 海军蓝对话/主窗 `#112456`、奶油白阶梯双边框 `#F6F2E4`、深墨蓝像素描边 `#141B30`、四角像素金铆钉 `#FFD15C`。
  - 语义强调色：像素金 `#FFD15C`（A 词高亮 / XP / 奖励）、亮青 `#5CE6FF`（B 词高亮 / 机制 / 选中）、翡翠绿 `#44D67B`（HP / 通关）、炽红 `#FF5964`（痛点 Boss 血条 / 警示）。
- **四套像素冒险世界主题（`sceneTheme`）**：
  - `twilight-overworld`（默认）：暮蓝星空 + 步进像素云 + 远山城堡剪影 + 底部砖石草地冒险地面路径。
  - `dungeon-study`：石砖地牢书房 + Bayer 抖动火把微光池 + 石板地面。
  - `castle-forge`：深暮紫蓝城堡垛口 + 暖金炉火剪影 + 石砌城墙。
  - `starlight-boss`：星海暗夜 Boss 殿堂 + 星座星芒 + 黑曜石柱与棋盘地砖。

## 2. 4×4 Bayer 有序抖动规则

- 严禁在天空、光晕等大面积背景使用现代平滑 CSS/Canvas 线性渐变；所有色带过渡必须通过确定性 **4×4 Bayer 阈值矩阵**在像素栅格（`cellSize = 6`）上绘制有序棋盘/网点抖动过渡。
- 静态世界背景按 `(width, height, sceneTheme)` 预渲缓存，所有星光闪烁与云朵飘移均由确定性时间函数驱动，保证零 `Math.random()`、跨序 `seek(t)` 3/3 逐像素一致。

## 3. 高清可读中文策略

- **像素框 + 高清中文混排**：窗口边框、铆钉、宝箱、血条、徽章、头像与背景坚持 16-bit 硬边像素质感；中文正文、标题与字幕一律使用高清无衬线粗体（`PingFang SC` / `Hiragino Sans GB` / `Microsoft YaHei`，800/700 字重）叠加 `2–3px` 深墨蓝像素硬阴影 `#141B30`，绝不使用低分辨率点阵中文字体导致糊字。
- **480px 手机宽度可读底线**：主标题 ≥ 56px、卡片正文 ≥ 30px、底部对话字幕 `42–46px`（16:9 ≤ 18 字、4:3 ≤ 14 字、3:4 ≤ 12 字自动折行），关键词走像素金 / 亮青块高亮，保证小屏一眼扫清。

## 4. 芽仔三态出场、7 姿势 HD-2D 精灵与等比刚体动画纪律

- **7 姿势 HD-2D 像素光影芽仔入库（`ip/yazai/style-ip.json`）**：全部正面标准透明 PNG（`rot: 0`、0 孤立像素岛、0 外缘灰边污染、双腿浅灰膝环实心 `alpha=255`、绿芽轮廓无竖条伪影）：
  - `stand`（默认待机挥手）、`P1_point_quest`（指向任务窗）、`P2_hop_action`（欢快微跳触发开箱/道具）、`P3_thinking_doubt`（托腮疑问）、`P4_idea_levelup`（举指灵感顿悟）、`P5_approve_clear`（竖拇指点赞通关）、`P6_peek_dialogue`（扒任务窗/结算窗上沿探头，含 `peek: true` 与 `anchors.ledge`）。
- **克制出场节奏**：全片仅在 **30%–50%** 有叙事表演价值的关键镜出场，**零连续相邻出场**，严禁每镜站桩。
- **强制像素锐利绘制**：绘制像素芽仔精灵时必须设置 `ctx.imageSmoothingEnabled = false`，保持干脆的像素台阶边缘。
- **严格等比刚体缩放（硬纪律）**：所有待机、步进微跳与弹入动画必须满足 `scaleX === scaleY`（即使调用方误传非等比参数也由引擎锁死等比），严禁 squash & stretch 压扁圆形头盔与空白黑面罩。
- **8–10fps 复古步进活力**：通过 `stepFps = 8`（8–10fps 可配）量化时间步进微跳、地面像素接触影同步缩放，以及 `≤ ±3°` 轻摆表现角色活力。
- **三态出场模式**：
  - `mode: 'world-sprite'`：站立在像素冒险地面或主窗旁，带像素椭圆接触影与空白黑面罩内 14×10 动态像素表情（`happy` / `surprise` / `star` / `doubt` / `thinking` / `blink` 等）。
  - `mode: 'peek'`（`P6_peek_dialogue` 自动触发）：以 `anchors.ledge` 对齐任务窗/结算窗顶边，双手自然搭垂在窗沿前侧探头收尾，无地面影。
  - `mode: 'portrait-box'`：嵌入底部经典 JRPG 对话窗左侧像素头像框，以真实像素 `stand.png` 空白面罩中心为基准裁切头部特写并叠加实时动态表情；无外部 PNG 时自动回退内置代码绘制的 16-bit 像素芽仔。

## 5. 舞台组件、混合实拍外框与工具链

- **核心讲解组件（`engine.js`）**：`drawPixelWindow`、`drawQuestCard`、`drawSkillTree` / `drawStepMap`、`drawTreasureChest`、`drawStatBars` / `drawBattleCard`、`drawPopupBadge`，以及顶部 `renderQuestHud` 与底部 `renderSubtitle` 双框对话字幕条。
- **混合实拍外框（`library/styles/_shared/hybrid-media.js`）**：`style: 'pixel-rpg-quest'` 自动为 `MediaFrame` 与 `PresenterCamera` 施加 16-bit 双线阶梯像素边框、金色四角铆钉、顶部像素状态栏与像素框选聚光标注。
- **工具链**：
  - `library/tools/pixel-ip.mjs`：1024px 全分辨率去底（适配 `#68748B` 等纯色棚拍底）+ 颜色去污染 + 锐利像素台阶轮廓 + 下肢膝环区防破洞保护（绝不误伤绿芽茎）+ 孤立像素岛清零 + 空白黑面罩自动校准写入 `style-ip.json`。
  - `library/tools/render-pixel-abc.mjs`：将 A/B/C 三候选放入 2 种真实 RPG 舞台情境，输出高清 `3×2` 对照板。
