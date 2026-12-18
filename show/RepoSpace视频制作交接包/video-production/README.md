# 视频流制作工作台

把一份文案、一个想法、一项知识或一件作品，做成**带配音、字幕、BGM 和风格化动画的 MP4**。

> 核心：**HyperFrames**（写 HTML → 逐帧渲染 MP4）+ **Anatomy Skill**（精密等距技术插画）+ 自研管线（文案 → TTS 配音 → 时间轴 → 字幕 → 混音 → 合成生成 → 渲染 → 质检 → 交付）。
> 所有源文件、脚本、素材、文档都在这个工作区里，用 git 回滚。

![样片封面：Anatomy 等距「知识放映机」](docs/assets/demo-cover.jpg)

**样片**：`output/demo-idea-to-film/demo-idea-to-film.mp4`（72.6 秒 · 1920×1080 · 30 fps · H.264/AAC · 约 16 MB）
- 配音：edge-tts 温暖女声（zh-CN-XiaoxiaoNeural）；字幕 31 组（画面内 + SRT）；BGM：原创合成 Calm Tech
- 画面风格：kinetic → **anatomy-iso（知识放映机）** → paper → dark-tech → kinetic → paper
- 质检：HyperFrames check 0 error（2 条已知可接受 warning）；Integrated −16.3 LUFS；True Peak −2.3 dBFS
- `output/` 不提交 git；本地没有成片时运行 `pnpm video:make demo-idea-to-film` 重新生成。
- 抽帧预览：[docs/assets/demo-contact-sheet.jpg](docs/assets/demo-contact-sheet.jpg)

**像素颗粒样片**：`output/shijiazhuang-pixel/shijiazhuang-pixel.mp4`（60.3 秒 · 1920×1080 · 30 fps · 无字幕 · 约 79 MB）
- 配音：edge-tts 纪录片男声（zh-CN-YunjianNeural，语速 −4%，音高 −4Hz）；BGM：原创合成 Quiet Paper
- 画面风格：新自动风格 `pixel-grain`，5 场代码绘制像素画（蒸汽火车 → 赵州桥 → 正定古城 → 西柏坡 → 滹沱河）
- 质检：HyperFrames check 0 error / 0 warning；Integrated −16.7 LUFS；True Peak −2.0 dBFS
- 预览：[封面](docs/assets/pixel-shijiazhuang-cover.jpg) · [抽帧联系表](docs/assets/pixel-shijiazhuang-contact-sheet.jpg)

**同源慢速版**：`output/shijiazhuang-pixel-yunjian/shijiazhuang-pixel-yunjian.mp4`（65.3 秒 · YunjianNeural 原声调 pitch +0Hz · 语速 −10% · 开头先念“石家庄”后停顿 1.5 秒；原版 `shijiazhuang-pixel` 保留不动）

## 60 秒上手

```bash
pnpm run setup                                    # 安装 Node/Python 依赖 + 浏览器（首次）
pnpm video:doctor                             # 环境自检

# 直接用样片体验（会重新配音/渲染，约 1–2 分钟）
pnpm video:make demo-idea-to-film

# 做一个新视频
pnpm video:new my-first-video --title "我的第一个视频"
# 编辑 projects/my-first-video/ 下的 brief.md / script.md / storyboard.md / project.json
pnpm video:make my-first-video
```

成片在 `output/<slug>/`：`<slug>.mp4`、`<slug>.srt`、`cover.png`、`delivery.md`。

环境要求：Node.js ≥ 22.19、pnpm、Python 3.10+（推荐 `uv`）、FFmpeg/FFprobe（已在 PATH）、首次联网（npm、PyPI、Chromium 下载、edge-tts）。配音默认需要联网；无网时可用缓存或 `recorded` 自录人声。

## 它怎么工作

```text
projects/<slug>/script.md        文案：每个非空行 = 一句配音；{{停顿 1.5s}} 可加句后停顿
        │  pnpm video:voice       edge-tts/openai/recorded → 实测时长 + word boundary
        ▼
timing.json + captions.srt       场景/台词/字幕时间（配音是时钟）
        │  pnpm video:compose
        ├─ compositions/*.html   自动场景（dark-tech/kinetic/paper）或手写场景 / Anatomy 构建
        ├─ compositions/captions.html
        ├─ assets/audio/mix.mp3  人声分句定位 + BGM 侧链压低 + 响度归一
        ├─ assets/fonts/*.woff2  只包含用到的中文字形（Noto CJK 子集）
        └─ index.html            根合成（场景 hosts + 字幕 host + 音轨 + 进度条）
        │  pnpm video:check       HyperFrames check + 抽帧 + 同步/时长校验
        │  pnpm video:render      HyperFrames 本地渲染（固定版本 0.10.46）
        ▼
output/<slug>/<slug>.mp4 + .srt + cover.png + delivery.md
```

## 配音：提供文案后怎么生成？

1. 文案写进 `script.md`（一行一句）。
2. `project.json.voice` 选方式：默认 `edge-tts` + `profile: "auto"` + `tone: "warm"` → 自动选「温暖女声」（zh-CN-XiaoxiaoNeural）。
3. `pnpm video:voice <slug>` 逐行合成，拿到 word boundary 与实测时长，生成时间轴与字幕。
4. 想换声音：改 `project.json`，或命令行 `pnpm video:voice <slug> --profile calm-male`（会写回配置）。
5. 可换 `openai` 兼容 TTS（需 `OPENAI_API_KEY`）或 `recorded`（把自录音频按 `<lineId>.wav` 命名放进 `assets/voice/raw/`）。

详细说明与音色表：[docs/配音指南.md](docs/配音指南.md)。

| profile            | 气质       | 中文 edge-tts          |
| ------------------ | -------- | -------------------- |
| `warm-female`      | 温暖女声（默认） | zh-CN-XiaoxiaoNeural |
| `lively-female`    | 活泼女声     | zh-CN-XiaoyiNeural   |
| `calm-male`        | 沉稳男声     | zh-CN-YunxiNeural    |
| `news-male`        | 播报男声     | zh-CN-YunyangNeural  |
| `documentary-male` | 纪录片男声    | zh-CN-YunjianNeural  |

## 动画风格：可以自己选

| 风格 | 样子 | 用法 |
|---|---|---|
| `dark-tech` | 深色网格 + 光晕 + HUD 环 + 关键词芯片 | 数据、技术、成果 |
| `kinetic` | 大字排版 + 撞色 + 贴纸关键词 | 观点、开场、收尾 |
| `paper` | 暖白纸感 + 衬线标题 + 编号笔记 | 知识、叙事 |
| `pixel-grain` | 代码绘制像素画（12px 方块 + 有序抖动）+ 动态胶片颗粒；按关键词选画面：铁路/石桥/古城/山坳/河流 | 纪录片、历史、城市、自然；16:9 为主 |
| `anatomy-iso` | Anatomy kit 构建的精密等距机械/仪器 + GSAP 动画 | 原理、机制（需 AI/人构建场景） |

按项目选：`project.json.style` 填风格 id，或设 `"mixed"` 并在 `storyboard.md` 逐场景指定。自动风格不写场景文件即可出片（`pixel-grain` 会根据 `关键词` 自动选铁路/石桥/古城/山坳/河流图案）；`anatomy-iso` 用 `scenes/<场景id>/build.mjs` 构建（示例见 `projects/demo-idea-to-film/scenes/s2-studio/build.mjs`）。

详细说明与新增风格步骤：[docs/风格指南.md](docs/风格指南.md)。

## 目录

```text
AGENTS.md              AI 唯一入口规则（只读）
CLAUDE.md -> AGENTS.md
README.md              本文件
plan/                  计划、索引、任务清单、当前状态（AI 交接）
.ai/rules/             分模块规则（视频规范、配音、风格、Anatomy、HyperFrames 本地用法）
.ai/skills/            video-production（自研 SOP）+ Anatomy / HyperFrames vendor 技能
.ai/work-log/          每次会话记录
src/                   管线源码（pipeline / tts / styles / audio / fonts / templates）
scripts/               命令入口（pnpm video:*）
tests/                 单元测试（pnpm test）
docs/                  人看的文档
projects/<slug>/       视频项目（brief / script / storyboard / project.json / compositions / 素材）
assets/                共享素材（bgm 原创曲库、reference 参考图）
output/<slug>/         成片交付（git 忽略）
TEMP/<slug>/           中间产物/QA 抽帧（git 忽略）
OLD/                   历史归档（只读，不写）
vendor/                第三方锁定副本
```

## 命令速查

| 命令 | 作用 |
|---|---|
| `pnpm run setup` | 安装依赖（pnpm、uv venv、浏览器）并自检 |
| `pnpm video:doctor` | 检查环境（node/ffmpeg/CLI/Chrome/字体/edge-tts） |
| `pnpm video:new <slug> --title "…"` | 新建视频项目 |
| `pnpm video:voice <slug>` | 配音 + 时间轴 + SRT（缓存；`--fresh` 强制重合成） |
| `pnpm video:compose <slug>` | 生成 root、字幕、混音、字体；自动补场景 |
| `pnpm video:check <slug>` | HyperFrames check + 抽帧 + 同步检查 |
| `pnpm video:check <slug> --final` | 加测成片：ffprobe、响度、帧抽取、联系表 |
| `pnpm video:render <slug> --quality delivery` | 渲染到 `output/<slug>/` |
| `pnpm video:make <slug>` | 一键：voice → compose → check → render → final check → 交付打包 |
| `pnpm video:package <slug>` | 只重做交付包（SRT/封面/delivery.md），要求 final 质检已通过 |
| `pnpm test` | 单元测试 |
| `pnpm audio:bgm` | 重新合成原创 BGM 曲库（96s × 3） |

## 质量与限制

- 成片标准：HyperFrames check 0 error；H.264 + AAC；响度 −16 ±1 LUFS；True Peak ≤ −1.5 dBFS（QA 阈值 −1.4）；每场景抽帧目视；无音画错位。
- 已知 warning（可接受，需在交付说明写明）：字幕子合成 `timeline_track_too_dense`（31 组字幕时）；根合成 `first_frame_empty`（根检查只看到背景，实际首帧以场景抽帧为准）。
- Anatomy 3D/WebGL 未纳入自动流程；当前用静态 SVG + GSAP 位移/透明度/2D 仪表。
- 配音默认 edge-tts 会把文案发往微软在线服务；敏感内容请用 `recorded`。
- 默认字体为本机 Noto CJK 子集化后打进项目（换机器不依赖本机字体）；需要别的字体要自行带 `@font-face` 文件。
- 生成物（`index.html`、`captions.html`、timing、mix 等）不要手改；改源后重跑命令。

## 文档地图

- [工作流总览](docs/工作流总览.md) — 架构、数据流、关键决策
- [制作手册](docs/制作手册.md) — 从 0 到交付的分步手册 + 配置项 + 配方
- [配音指南](docs/配音指南.md) — 音色、TTS 后端、缓存、自录人声
- [风格指南](docs/风格指南.md) — 风格预设、Anatomy 场景做法、新增风格
- [排错与常见问题](docs/排错与常见问题.md)
- [许可与来源](docs/许可与来源.md) — 第三方版本、许可与来源
- [AGENTS.md](AGENTS.md) — AI 入口规则 | [plan/plan.md](plan/plan.md) — 当前状态与阶段

## 许可

本工作台自有代码与原创 BGM 可自由用于你的项目。第三方：Anatomy（MIT）、HyperFrames（Apache-2.0）、GSAP（GSAP 标准许可）、Noto CJK 字体（SIL OFL）。详见 [docs/许可与来源.md](docs/许可与来源.md)。
