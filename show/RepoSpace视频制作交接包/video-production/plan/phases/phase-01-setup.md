# 阶段 01 · 工作台骨架与依赖

## 目标

按附件 txt 建立可回滚的 AI 工作台，装好视频制作依赖，验证 HyperFrames 渲染链路。

## 交付物

- 目录树：`AGENTS.md`、`CLAUDE.md`、`plan/`、`src/`、`tests/`、`scripts/`、`docs/`、`OLD/`、`TEMP/`、`.ai/`（扩展：`projects/`、`assets/`、`output/`、`vendor/`）。
- 文档：AGENTS.md、plan 全套、`.ai/rules/workspace.md`、`.ai/skills/video-production/SKILL.md`、README。
- 依赖：`package.json`（hyperframes 0.10.46、gsap 3.15.0）、`requirements.txt`（edge-tts、numpy）、`pnpm-workspace.yaml`（allowBuilds）。
- git 仓库，至少 2 次提交（骨架 + 文档/依赖）。
- vendor：`.ai/skills/anatomy/`（commit 1482e846）、`.ai/skills/hyperframes*/`（commit a81aca21）、`.ai/skills/SOURCES.md`。
- HyperFrames 冒烟渲染成功；Chrome 已下载。

## 验收标准

- `node_modules/.bin/hyperframes doctor --json` 的 ffmpeg/ffprobe/Chrome/fonts 均为 ok。
- `node_modules/.bin/hyperframes render` 能产出可播放 MP4。
- `git log --oneline` 有清晰提交；`git status` 干净。

## 状态

已完成（2026-12-16）。
