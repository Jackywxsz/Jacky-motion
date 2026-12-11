# 声音、音效与响度规范

## 基本原则

- **先定画面再配音**：先用 `render-papercut.mjs --stills` 确认静帧与 480 宽手机可读性，再录制口播或合成配音。
- **时间只有一份**：以最终口播音频的逐字时间轴为准，驱动 `window.TL` 中的 `shots`、`cues` 与 `sfx`。

## 音效（SFX）与配乐（BGM）

- 本包 `library/public/sfx/` 内置 8 个 MIT 合成音效（`pop` / `tick` / `ding` / `thud` / `whoosh` / `swish` / `brush` / `paper-tear`），渲染时加 `--sfx auto` 自动按 `window.TL.sfx` 摆点。
- 为保护版权合规，本包**不附带第三方背景配乐**。渲染时默认传 `--music none`，或通过 `--music "<你的免版权bgm.mp3>"` 挂载你自己的音乐文件（引擎会自动做人声避让与电平混合）。

## 响度标准

- `render-papercut.mjs` 默认执行 2-pass 响度标准化，目标 **-12 LUFS**、真峰值 **≤ -1.5 dBTP**。
- 调试无音频演示可传 `--no-audio`；如需跳过响度标准化可传 `--no-loudnorm`。
