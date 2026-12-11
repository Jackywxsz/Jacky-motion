# 口播包装模式（`talk`）

适用题材：知识分享、方法论拆解、观点输出、复盘总结与带真人出镜/录屏讲解的口播成片。

## 1. 画面边界与禁止项
- **禁止连续 3 镜重复同一版式**：同一套风格下必须在「单焦点大结构」「对照拆分」「数字证据」「实拍/录屏画框」之间轮换构图。
- **禁止文字堆成 PPT 墙**：每张信息块只放 1 句核心判断 + 2–3 条短要点，正文交给口播和底部字幕。
- **禁止角色只做原地上下晃**：有角色出镜时优先配合 `character-acting.js` 的 `point_target`、`push_card`、`hold_prop` 在关键句触发真实动作与舞台响应。

## 2. 节拍与运镜节奏
- **单镜时长**：4–10 秒为一拍，严格对齐口播句尾停顿与 SRT 时间戳；关键转折词提前 0.15–0.25s 启动过渡。
- **每拍推进**：单镜内分「进场定锚（0–0.4s）→ 主体展开（0.4–2.5s）→ 证据/高亮落锤（2.5s 后）」三段微节奏，杜绝静止超过 3 秒。
- **转场轮换**：通过各风格 `planTransitions(shots)` 自动轮换风格转场，相邻 3 镜不连用同一种转场。

## 3. 字幕与人像窗联动
- **双色关键词字幕**：底部字幕条统一使用各风格字幕组件（严禁 `ctx.strokeText`），通过 `TL.highlights`（A 主强调 / B 次强调）与 `TL.emphasis` 联动高亮本句锚点词；3:4 竖版单行 ≤ 12 字，16:9 横版单行 ≤ 18 字。
- **真人出镜与实拍穿插**：调用 `library/styles/_shared/hybrid-media.js` 的 `evalPresenterState`、`drawPresenterWindow`、`drawMediaFrame`，在开场建立信任（`side` 或 `full`）、中段讲解退到边角圆窗（`pip-circle`）、关键实操切入实拍/录屏画框并做局部放大标注。

## 4. 模块调用与验收要点
- 核心模块：当前风格 `engine.js` + `_shared/format.js` + `_shared/hybrid-media.js` + `_shared/character-slot.js`（可选 `_shared/character-acting.js`）。
- 验收标准：关键句画面焦点与口播同步、三画幅字幕零遮挡、跨序 `seek(t)` 3/3 确定性一致。
