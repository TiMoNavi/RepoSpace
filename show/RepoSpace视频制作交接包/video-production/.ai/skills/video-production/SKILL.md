---
name: video-production
description: 在本工作台把文案、知识、想法或作品做成成片视频的标准流程。需要新建/修改/渲染/质检视频，或回答"这个工作流怎么用"时先读本技能，再按需读 .ai/rules 与 HyperFrames / Anatomy 技能。
---

# 视频制作 SOP（本工作台）

> 规则总入口：`AGENTS.md`（只读）。本技能是执行清单；与 `AGENTS.md` 冲突时以 `AGENTS.md` 为准。
> 快速命令：`pnpm video:new / voice / compose / check / render / make`。命令实现见 `scripts/`，文档见 `docs/制作手册.md`。

## 何时用

- 用户给出主题/文案/知识/作品，想做成带配音、字幕、BGM、动画的 MP4。
- 用户要改一个已有视频（文案、配音、风格、时长、画幅）。
- 用户问"这个工作流怎么配音/怎么选风格/怎么加新风格"（读 `docs/配音指南.md` / `docs/风格指南.md`，只解释不执行除非被要求）。

## 开工前 60 秒

1. 通读 `AGENTS.md`（若不在上下文里）。
2. 读 `.ai/rules/video-production.md`（规范）和 `.ai/rules/workspace.md`（边界/git）。
3. 看 `git status --short` 与 `git log --oneline -5`；有未提交改动先弄明白来源。
4. 需要选风格/音色/文案事实吗？**只在会返工时问用户**（风格、音色、平台/画幅、是否发布、敏感事实）；否则用默认值并把假设记进 work-log。
5. 需要新环境：`pnpm run setup`；环境自检：`pnpm video:doctor`。

## 生产流程（按顺序）

### 0. 建项目

```bash
pnpm video:new <slug> --title "标题" [--style auto] [--aspect 16:9|9:16|1:1]
```

生成 `projects/<slug>/`：`brief.md`、`script.md`、`storyboard.md`、`project.json`、空目录。slug：小写/数字/连字符，2–48 位。

### 1. 写 brief.md（1 分钟）

受众、一句话主旨、看完记住什么、必须准确的事实/来源、不要什么、风格/配音偏好、目标平台与希望时长。时长只是目标，实际由配音决定。

### 2. 写 script.md（配音文案）

- `## 场景id · 标题` 分场景；每个非空行 = 一句配音（一段 TTS）。句后单独一行 `{{停顿 1.5s}}` 可加 1.5 秒静默（不进入 TTS，不能放场景开头/结尾）。
- `>` 开头是备注；`<!-- -->` 注释；不要 `###`；场景 id 唯一。
- 一句尽量 25 字内；口语、具体、有节奏。中文标点会被 TTS 用作停顿。
- 文案必须事实准确：不编数据/引文；不确定的事实先问用户或删掉。

### 3. 写 storyboard.md 与 project.json

- 每场 `风格`、`关键词`（2–5 个，顿号分隔）、`标题`（可选）、`画面/动效/音效`（说明即可）。
- `project.json`：`aspect`、`style`（`auto`/`mixed`/具体风格）、`defaultSceneStyle`、`voice`（`provider`/`profile`/`tone`/`rate`/`pitch`）、`captions`（`burn`/`srt`/`maxWidth`）、`bgm`（`mode`/`mood`/`volume`/`file`）、`audio`（`leadIn`/`sceneLead`/`sceneGap`/`lineGap`/`tail`）。默认即可开跑。
- 风格选型：讲机制/原理优先 `anatomy-iso`（需构建场景）；数据/技术选 `dark-tech`；观点/开场/收尾选 `kinetic`；知识/叙事选 `paper`；混合选 `style: "mixed"` 并在 storyboard 逐场指定。

### 4. 配音 + 时间轴

```bash
pnpm video:voice <slug> [--fresh] [--provider edge-tts|openai|recorded] [--profile auto|<名>] [--tone warm|calm|lively|news|documentary] [--rate +0%] [--pitch +0Hz]
```

- 默认 edge-tts（联网；文案会发到微软服务）；`profile=auto` 按 `tone` 自动选音色（默认 warm → 温暖女声）。
- 输出：`assets/voice/*.mp3`、`assets/voice/manifest.json`、`timing.json`、`captions.srt`。控制台会打印每句时长与总时长。
- 改文案/节奏/音色/maxWidth 后必须重跑；compose 会校验过期并报错。

### 5. 画面

- **自动**（dark-tech / kinetic / paper / pixel-grain）：不写场景文件，compose 自动生成。先快速跑一遍，看抽帧再决定要不要手写升级。`pixel-grain` 按关键词出像素画题材（铁路/石桥/古城/山坳/河流），16:9 效果最好。
- **手写场景**：`compositions/<场景id>.html`。先读 `.ai/skills/hyperframes/SKILL.md` 的 Contract 与 `references/format.md`；用 `timing.json` 取本地时间；守住 seekable 契约；用 `Workshop Sans/Serif/Mono` 字体。
- **Anatomy 等距**：读 `.ai/rules/anatomy-in-video.md`；写 `scenes/<场景id>/build.mjs`（读 timing、用 kit 生成静态 SVG、写 GSAP 时间轴、输出 `compositions/<场景id>.html`）；运行 `node projects/<slug>/scenes/<场景id>/build.mjs`。**不要**手改自动生成的场景（`.generated.json` 里的会被覆盖）。

### 6. 合成、检查、渲染

```bash
pnpm video:compose <slug>      # root index.html + 字幕子合成 + 字体子集 + GSAP + 人声/BGM 混音
pnpm video:check <slug>        # HF check + 抽帧快照 + 同步/时长一致性
pnpm video:check <slug> --final  # 渲染后：ffprobe + 响度 + 抽帧 + 联系表
pnpm video:render <slug> --quality draft|looks|delivery
```

- **check 有 error 不渲染**。看 `TEMP/<slug>/qa/snapshots/` 的图（每场早/晚两帧）；用图片阅读工具真的看。
- 渲染后看 `TEMP/<slug>/qa/frames/` 与 `contact-sheet.png`；核对首帧、字幕遮挡、场景切换、Anatomy 动画末态。
- 交付前可用一键：`pnpm video:make <slug> [--fresh] [--quality delivery]`（voice→compose→check→render→check --final→封面/交付说明）。

### 7. 交付与收尾

- 产物：`output/<slug>/<slug>.mp4`、`<slug>.srt`（如开启）、`cover.png`、`delivery.md`。（`output/` 不进 git）
- 更新 `plan/task-list.md`、`plan/agent-state.md`，追加 `.ai/work-log/YYYY-MM-DD-<topic>.md`。
- 小步 git 提交；确认 `git status` 干净、无密钥/大文件/TEMP/output 入库。
- 给用户的回复：成片路径（可 `present`）、时长/分辨率/音色/BGM、风格选择、质检结果、已知限制、下一步建议。

## 验收口径（必须满足）

- `pnpm test` 绿（改了管线/规则时）。
- `pnpm video:check <slug>`：HyperFrames 0 error；已知可接受的 warning：字幕子合成 `timeline_track_too_dense`、根合成 `first_frame_empty`（写进交付说明；以实际抽帧为准，首帧确实空洞则修）。
- `pnpm video:check <slug> --final`：h264+aac，分辨率/帧率/时长正确；Integrated -16 ±1 LUFS；True Peak ≤ -1.4 dBFS（目标 ≤ -1.5）；同步通过。
- 抽帧人工/AI 目视通过；至少试听/核对音频存在与响度（AI 不能听时在交付说明里写明"以实测为准，建议播放确认"）。
- 不得带病交付；不得为了让检查通过而关字幕/删检查/改阈值；先找根因。

## 常见坑（详见 docs/排错与常见问题.md）

- **compose 报 "script.md 在配音之后被修改过"**：重跑 `pnpm video:voice`。
- **改音色后 compose 报配置不一致**：重跑 voice（命令行覆盖会写回 project.json）。
- **anatomy-iso 没有场景文件**：写 build.mjs 并运行；或把风格改为 dark-tech/kinetic/paper。
- **渲染失败**：看 `TEMP/<slug>/logs/render-*.log`；Chrome 缺失跑 `node_modules/.bin/hyperframes browser ensure`；字体子集失败看 compose 警告（会回退 local() 字体，可能 lint 报错）。
- **True Peak 偏高**：保持 `audio.mjs` 里 `alimiter=...:level=false` 与 TP 余量；不要删。改完重新 compose+render。
- **字幕对比度警告**：字幕底要不透明；不要给字幕组加透明度淡入。
- **字体 family 报错**：只用 `Workshop Sans` / `Workshop Serif` / `JetBrains Mono` 或已声明 `@font-face` 的族；不要直接写 "Noto Sans CJK SC" 到场景 CSS（它在 font stack 里未声明会报错）。
- **Type floor 28px / 对比度**：正文别小于 28px；装饰性小字放 `data-layout-ignore` 容器并确保不是阅读所需信息。
- **版本**：永远用根 `node_modules/.bin/hyperframes`（由脚本封装）；不要 `npx hyperframes@latest`。

## 与上游 skills 的关系

- `.ai/skills/hyperframes/`：HyperFrames 合成契约与格式/动效/审查参考（**权威**，但命令一律换成本地 CLI：`node_modules/.bin/hyperframes`，见 `.ai/rules/hyperframes-local.md`）。
- `.ai/skills/anatomy/`：Anatomy Skill 原文与 kit/examples；按 `.ai/rules/anatomy-in-video.md` 改造为视频场景。
- `.ai/skills/media-use/`：音频/BGM/素材知识参考（本工作台默认自研 TTS + 本地原创 BGM，不依赖 HeyGen 账号）。
- 上游技能目录只读；升级须单独任务并记入 `.ai/skills/SOURCES.md`。
