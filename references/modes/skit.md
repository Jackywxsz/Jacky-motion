# IP 情景演绎模式（`skit`）

适用题材：痛点反差小剧场、反常识打脸反转、对话式产品安利、角色主导的品牌故事短片。

## 1. 画面边界与禁止项
- **角色必须占 C 位或双主角对位**：角色不再是角落挂件，身高占安全区高度 **42%–62%**，所有舞台道具与信息块围绕角色动作服务。
- **禁止立牌式原地上下晃**：每一镜必须至少驱动 1 个真实肢体动作，并与舞台元素建立可见的物理因果联动（角色推 → 卡片滑入；角色拉 → 幕布揭开；角色跳踩 → 柱子冲高）。
- **禁止大段说明文字**：改用短对话气泡（≤ 14 字）、风格化情绪符号与动作本身讲清冲突。

## 2. 八大叙事动作与因果联动（`library/styles/_shared/character-acting.js`）
通过 `JACKY_CHARACTER_ACTING.evalActorStageLink(cue, t)` 同步获取 `{ actorState, stageState }`，将 `stageState` 直接绑定到卡片/幕布/按钮：

| 动作原语 | 角色肢体演绎 | 舞台因果联动（`stageState`） |
|---|---|---|
| `walk` | 迈步摆腿 + 手臂反摆 + 路径走位 | `revealProgress` 推进进场，自动按方向翻转朝向 |
| `push_card` | 前倾双臂伸直抵边发力推进 | 手接触卡片后 `dx` 才开始滑动，到位后阻尼回稳 |
| `pull_reveal` | 后仰蹬地抓边向后拉扯 | 同步拉开遮罩幕布（`revealProgress: 0→1`）露出结论 |
| `point_target` | 实时解算肩部到目标点角度精准指向 | `drawTargetCallout` 同步点亮目标准星与光晕 |
| `jump_press` | 蓄力下蹲 → 抛物线起跳 → 踩压触发 | 落脚卡点 `triggered = true`，驱动柱状图暴涨 + 短微震 |
| `shock_back` | 反转瞬间后仰受惊 + 惊讶脸 | 触发风格化爆发符号（漫画闪电/手绘惊叹/毛绒星花/水墨飞白） |
| `sit_read` | 静谧坐姿捧书/平板 + 翻页微动 | 温和节奏过渡或收尾留白 |
| `hold_prop` | 举起 6 种可换肤矢量道具 | 搭配 `megaphone` / `magnifier` / `lightbulb` / `document` / `wand` / `flag` |

## 3. 起承转合四拍小剧场结构
1. **起（立冲突，0–3s）**：`walk` 登场或 `hold_prop(magnifier)` 发现痛点，气泡抛出 1 句反问。
2. **承（遇障碍，3–6s）**：`push_card` 吃力推入旧方案或 `shock_back` 遭遇反常识数据冲击。
3. **转（出解法，6–10s）**：`pull_reveal` 拉开幕布揭示核心解法，或 `jump_press` 踩下按钮触发指标冲高。
4. **合（定印象，10–13s）**：`point_target` 或 `hold_prop(flag/lightbulb)` 指向最终结论并给微笑定格。

## 4. 兼容贴图角色纪律
- `neutral` 模式自动启用 6 部位关节角色（`head / torso / leftArm / rightArm / face / propSlot`）并按 10 套风格自动换肤。
- `custom` / `yazai` 贴图角色统一使用 `drawActingSprite(ctx, spriteOrFrames, poseCfg, actorState, opts)`，支持 2–4 帧轻量序列帧切换，倾角锁死在 `±8°` 内且严格等比刚体缩放（`|scaleX| === |scaleY|`）。
