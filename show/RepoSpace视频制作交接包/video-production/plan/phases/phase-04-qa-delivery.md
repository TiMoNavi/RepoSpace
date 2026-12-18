# 阶段 04 · 最终质检与交付

## 目标

把样片和工作台交付到「用户可以直接用、新的 AI 可以接手」的状态。

## 检查清单

### 成片

- [ ] ffprobe：H.264 + AAC，分辨率/帧率与项目配置一致，时长 = 根合成 `data-duration`。
- [ ] 响度：Integrated ≈ -16 LUFS ±1 LU；True Peak ≤ -1.5 dBTP；人声可懂（BGM 不盖人声）。
- [ ] 抽帧：每场景至少 2 帧 + 关键动画时刻；检查文字截断、遮挡、跳动、黑帧。
- [ ] 声画同步：字幕第一句/最后一句与配音对齐；场景切换落在句间停顿。
- [ ] 无「静音段过长」「结尾戛然而止」「BGM 中途断掉」。
- [ ] 封面 `cover.png` 来自成片帧或设计图；SRT 可被播放器加载。

### 工作台

- [ ] `pnpm video:doctor` 通过（Docker 可选除外）。
- [ ] `pnpm test` 全绿。
- [ ] 新项目从零跑通 `video:make`（可用 `TEMP` 里的测试项目，不提交）。
- [ ] 文档命令与实现一致；所有 `docs/*.md` 没有过期命令。
- [ ] `.ai/skills/SOURCES.md`、`docs/许可与来源.md` 完整。
- [ ] `git status` 干净；输出物不在 git 中。

## 交付物

- `output/<slug>/<slug>.mp4`、`<slug>.srt`、`cover.png`、`delivery.md`。
- README + docs 全套；plan 状态更新；work-log 终稿。
- 最终 git 提交 + tag（可选 `v0.1.0`）。

## 已知限制（写入交付说明）

- 云端渲染/多人协作未配置；
- 商用 TTS 需自备密钥；
- 字体默认使用本机 Noto CJK，换机器需随项目带字体文件；
- Anatomy 3D/WebGL 模式在视频中尚未做成自动适配（当前仅静态 SVG + GSAP 变换/显隐）。

## 状态

已完成（2026-12-16）。
