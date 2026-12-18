# 项目计划 · 视频流制作工作台

> 入口文档。AI 先读本文件，再按 `plan/index.md` 找相关章节。
> 更新时间：2026-12-16

## 目标

搭建一个 AI 驱动的视频制作工作台，让「一份文案 / 一个想法 / 一项知识 / 一件作品」可以稳定地产出成片：

**输入文案 → 分镜与风格 → AI 生成画面（等距技术插画 / 动态排版 / 科技数据风）→ 自动配音（音色可选可配）→ 字幕 + BGM → 渲染 MP4 → 质检交付。**

最终效果（用户验收口径）：

1. 我提供一段文案或主题，工作流就能做出一个带配音、字幕、BGM、风格化动画的视频文件。
2. 动画由 AI 生成；风格可以自己选择（Anatomy 等距技术插画、暗色科技、动态排版、纸质编辑风等，可扩展）。
3. 配音可配置：默认开箱即用（edge-tts），可换音色/语速/语气，可切换商用 API 或自录人声。
4. 所有文件保存在本工作区，用 git 做回滚备份；AI 按 `AGENTS.md` 的规则协作，能持续迭代。
5. 跑通一个真实样片，证明整条链路可用，并留下可复用命令与文档。

## 成功标准

- [x] `pnpm video:new / voice / compose / check / render / make` 全流程可运行、有测试。
- [x] 样片 `output/demo-idea-to-film/demo-idea-to-film.mp4` 存在，画质/音画同步/字幕/响度通过质检。
- [x] 风格可选：至少 3 个自动风格模板 + Anatomy 等距场景落地样例。
- [x] 文档齐全：AGENTS.md、plan/、.ai/rules、.ai/skills、docs/ 可让新的 AI 独立接手。
- [x] git 每个阶段有清晰提交，工作区干净，可 `git revert` 回滚。
- [x] 第三方版本锁定并登记来源/许可。

## 当前状态

| 阶段 | 内容 | 状态 |
|---|---|---|
| 01 | 工作台骨架、git、依赖、第三方 vendor、HyperFrames 冒烟测试 | 已完成 |
| 02 | 视频管线：文案解析、TTS、时间轴、字幕、混音、合成生成、渲染、质检 | 已完成 |
| 03 | 风格预设与样片（含 Anatomy 等距场景） | 已完成（样片 72.6s 已渲染质检） |
| 04 | 文档、测试、最终质检与交付 | 已完成 |

## 阶段章节

- [`phases/phase-01-setup.md`](phases/phase-01-setup.md)
- [`phases/phase-02-pipeline.md`](phases/phase-02-pipeline.md)
- [`phases/phase-03-styles-demo.md`](phases/phase-03-styles-demo.md)
- [`phases/phase-04-qa-delivery.md`](phases/phase-04-qa-delivery.md)

## 关键决策（详见 `.ai/work-log/`）

1. **HyperFrames 本地固定版本**（npm `hyperframes@0.10.46`），由自研脚本直接调用 `node_modules/.bin/hyperframes`，不走上游 skill 的 npx 启动器，保证离线可复现。
2. **Anatomy 作为画面来源**：vendor 原仓库到 `.ai/skills/anatomy/`；视频场景用 kit 在构建期生成 SVG 标记，再由 GSAP 时间轴驱动，替代其浏览器内 rAF 交互动画，满足 HyperFrames 的 seekable 契约。详见 `.ai/rules/anatomy-in-video.md`。
3. **TTS 默认 edge-tts**（免费在线，中文自然），按 `project.json.voice.tone` 自动选音色；可选 openai 兼容接口或自录人声（recorded）。时长以 ffprobe 实测为准。
4. **先混音后渲染**：管线把逐行人声与 BGM（侧链压低）混成一条音轨，字幕由 word boundary 生成并同时烘进画面与输出 SRT。
5. **成片 git 忽略**：`output/` 不提交，源文件、脚本、文档、音频小素材全部提交；交付物保留在工作区磁盘。
6. **风格分两层**：自动场景生成（保底、快速）与 AI 手写场景（高质量、含 Anatomy / 自定义）；项目可混合使用。

## 非目标（当前阶段不做）

- 真人出镜、口播视频的对齐剪辑；
- 视频反推/复刻（`reverse-any-video`）；
- 云端渲染、多语言翻译配音；
- 图形化编辑器（HyperFrames 自带 Studio 预览可用，但不是本工作台的核心）。
