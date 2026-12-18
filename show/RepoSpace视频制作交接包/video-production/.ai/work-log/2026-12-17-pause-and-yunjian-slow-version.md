# 2026-12-17 · 行间停顿指令 + YunjianNeural 原声调慢速版

## 用户需求

- 用 `zh-CN-YunjianNeural` 的 `documentary-male` **原声调**做一版；
- **保留当前版本**（`shijiazhuang-pixel`，rate −4% / pitch −4Hz）；
- 当前语速有点快，再慢一些；
- 开头改成：“石家庄” → 停顿 1.5 秒 → 再接后面内容。

## 框架改动：`{{停顿 Xs}}` 指令

- `src/pipeline/script.mjs`：
  - 支持独立行 `{{停顿 1.5s}}`（兼容 `{{pause: 1.5s}}`、`{{停顿 2秒}}`、大小写）。
  - 指令不生成配音行、不进入 TTS；只给**上一句**台词设置 `pauseAfter`（秒）。
  - 校验：必须放在某句之后、场景结尾/下一场景前不能悬空、同一句后只能一个、秒数 0–30；格式错误（如 `1.5m`）会明确报错。
- `src/pipeline/timing.mjs`：有 `pauseAfter` 时，该句到下一句的间隔用 `pauseAfter` **替代** `lineGap`；`pauseAfter` 写入 timing line 便于核对。字幕/场景/总时长自然跟随。
- 测试：`tests/script.test.mjs` 新增解析/报错用例，`tests/timing.test.mjs` 新增 1.5s 间隔用例；`pnpm test` 37 项全过。
- 文档：`src/templates/project/script.md.tpl`、`docs/制作手册.md`、`docs/配音指南.md`、`.ai/rules/video-production.md`、`.ai/skills/video-production/SKILL.md`、README 同步。

## 新项目：`projects/shijiazhuang-pixel-yunjian/`

- 从原版复制 brief/script/storyboard/project.json；**原项目与原输出未改**。
- 脚本：开头拆为
  ```
  石家庄
  {{停顿 1.5s}}
  是一座被火车叫醒的城市。
  ```
  其余 10 句同原版；共 12 句、5 场。
- 配音：`provider=edge-tts`，`profile=documentary-male`（`zh-CN-YunjianNeural`），`tone=documentary`，**`pitch=+0Hz`（原声调）**，**`rate=-10%`**（原版是 −4% / −4Hz；按要求再慢 6 个百分点）。
- 字幕：`burn=false`、`srt=false`（无字幕、无 SRT）；BGM：Quiet Paper，0.14；封面 `cover.at=25.0`。
- 成片：`output/shijiazhuang-pixel-yunjian/shijiazhuang-pixel-yunjian.mp4`。
  - 1920×1080 · 30fps · **65.300s** · 84.50 MB · H.264/AAC · 无 SRT。
  - 响度：Integrated −16.6 LUFS，LRA 3.7 LU，True Peak −2.2 dBFS。
  - HyperFrames check：**0 error / 0 warning**；12 句、内部 27 条字幕草稿仅用于同步校验。
  - 抽帧 10 张人工查看通过。
- 开头实测：L01 “石家庄” 0.85–2.08s；`pauseAfter=1.5`；L02 从 3.58s 开始（间隔恰好 1.500s）；随后 L03 接“一百多年前……”。
- 时长比原版多 5.0s：慢速带来约 +3.5s，加上开头停顿 1.5s 与拆句；总时长 65.3s。若必须严格 ~60s，需要删减文案/停顿或调 rate，未擅自改。

## 原版保留

- `projects/shijiazhuang-pixel/` 未改动；`output/shijiazhuang-pixel/shijiazhuang-pixel.mp4`（82,666,695 bytes，mtime 00:37）未覆盖。
- 原版：60.300s、−16.7 LUFS、TP −2.0 dBFS、YunjianNeural rate −4% / pitch −4Hz。

## 验证

- `pnpm test`：37/37。
- `pnpm video:check shijiazhuang-pixel-yunjian --final`：通过（0/0 warnings，−16.6 LUFS，TP −2.2）。
- 旧版输出与新版输出同时在 `output/` 下；交付说明分别在各目录 `delivery.md`。
- 提交：见 `git log`；标签 `v0.3.0`。

## 说明 / 待确认

- “原声调”按**音高/音色保持原样（pitch +0Hz）**处理；语速按“慢一些”从 −4% 调到 −10%。如果用户其实想连语速也恢复原速（+0%），改 `project.json.voice.rate` 重跑 voice 即可（时长会明显缩短）。
- 用户只说了“开头这样”，所以只加了开头 1.5s 停顿；其余句间仍是 0.28s、场景间 0.5s。
