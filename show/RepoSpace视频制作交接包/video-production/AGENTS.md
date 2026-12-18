# AGENTS.md — 本工作区的 AI 唯一入口

> **本文件对 AI 只读：不得修改。** 只有人类用户可以直接编辑；修改后请同步 `plan/` 并提交。
> 版本 v1.0 · 2026-12-16 · `CLAUDE.md` 是指向本文件的软链接。

## 0. 这是什么

一个 **AI 视频制作工作台**：把人提供的文案、知识、想法或作品，做成「有画面、有配音、有字幕、有 BGM」的成片视频。

- **HyperFrames**（本地固定版本，见 `package.json`）：写 HTML → 逐帧 seek → 渲染 MP4。
- **Anatomy**（`wheresryan22/anatomy` skill）：把抽象概念画成精密、可交互的等距技术插画（SVG / WebGL / 3D）。
- **自研管线**（`src/` + `scripts/`）：文案解析 → TTS 配音 → 实测时长 → 字幕 → 混音 → 合成生成 → 渲染 → 质检 → 交付。
- 所有源文件、脚本、素材、文档都在本工作区，用 git 做回滚备份。

## 1. 工作前必须读（按顺序，按需取用）

1. 本文件。
2. `plan/plan.md` → `plan/index.md`：只读与当前任务相关的章节。
3. `.ai/rules/workspace.md`：目录、写入边界、命名、git 约定。
4. 按任务读对应规则：
   - 做视频 → `.ai/rules/video-production.md`
   - 配音 / 音色 / TTS → `.ai/rules/tts-voice.md`
   - 风格 / 视觉 → `.ai/rules/styles.md`
   - 等距技术插画 → `.ai/rules/anatomy-in-video.md`
   - HyperFrames 本地用法 → `.ai/rules/hyperframes-local.md`
5. 需要的技能（SKILL.md）：
   - 视频制作 SOP → `.ai/skills/video-production/SKILL.md`
   - 等距插画 → `.ai/skills/anatomy/SKILL.md`
   - HyperFrames 合成契约 → `.ai/skills/hyperframes/SKILL.md`（写或改场景前必读 `references/format.md`）
6. 上次会话交接：`plan/agent-state.md`、最新一篇 `.ai/work-log/*.md`、`git log --oneline -5`。

> 不要一开始通读所有大文件。先读索引和规则，再按需读 references。

## 2. 目录与权限边界

| 路径 | 内容 | AI 权限 |
|---|---|---|
| `AGENTS.md`、`CLAUDE.md` | 唯一入口规则（本文件） | **只读，不得修改** |
| `.ai/rules/` | 分模块规则 | 可读；修改需用户明确要求，并写入 work-log |
| `.ai/skills/video-production/` | 自研 SOP 技能 | 可迭代；改后跑测试并记录 |
| `.ai/skills/{anatomy,hyperframes,hyperframes-cli,media-use}/` | 上游 vendor 技能 | **只读**；升级只在「更新第三方」任务里，记录 commit |
| `.ai/work-log/` | 会话执行记录 | 每次会话结束必须追加一篇 |
| `plan/plan.md`、`plan/index.md`、`plan/phases/` | 目标、索引、阶段章节 | 读；只在用户要求或阶段里程碑时更新并留痕 |
| `plan/task-list.md`、`plan/agent-state.md` | 任务清单、当前状态 | 每轮工作更新 |
| `src/` | 正式代码（管线、TTS、风格、模板） | 可读写 |
| `scripts/` | 自动化入口（`pnpm video:*` 实际实现） | 可读写 |
| `tests/` | 测试 | 可读写；行为改动必须补测试并跑 `pnpm test` |
| `docs/` | 给人看的项目文档 | 可读写 |
| `projects/<slug>/` | 单个视频项目（见下） | 源文件可读写；**生成物不要手改** |
| `assets/` | 共享素材：`bgm/`、`fonts/`、`brand/`、`reference/` | 可读；新增素材要记来源与许可 |
| `output/` | 最终交付（MP4、SRT、封面、delivery.md） | 可写；**不提交 git**（见 `.gitignore`） |
| `vendor/` | 第三方锁定副本 | 只读；按任务升级并记录 |
| `TEMP/` | **AI 唯一允许写临时产物的地方** | 可写、可清空；不提交 git |
| `OLD/` | 历史归档 | **只读，禁止写入** |
| `node_modules/`、`.venv/`、`.hyperframes/` | 工具管理的依赖与缓存 | 不手改、不提交 |

**单个视频项目 `projects/<slug>/`：**

- 源文件（人/AI 维护）：`brief.md`、`script.md`、`storyboard.md`、`project.json`、`compositions/<场景id>.html`、自备 `assets/` 素材。
- 管线生成物（**不要手改**，改源文件后重跑命令）：`index.html`、`compositions/captions.html`、列在 `compositions/.generated.json` 里的自动场景、`timing.json`、`captions.srt`、`assets/voice/`、`assets/audio/mix.*`。
- 工具缓存：`.hyperframes/`（不提交）。

## 3. 铁律

1. **可回滚**：开始前先看 `git status` / `git log`。未提交的改动先弄明白来源；每个里程碑做一次小步提交。不要 `git reset --hard`、不要重写历史；回滚用 `git revert` 或新提交。
2. **不编造、必验证**：不虚构事实、数据、引文、音色或功能。交付前必须跑 `pnpm video:check <slug> --final` 并真的看抽帧图；HyperFrames 的 `check` 必须 0 error。
3. **画面必须是时间的函数（seekable）**：场景里所有可见运动都必须由 GSAP 时间轴驱动。禁止 `Date.now()`、未设种子的 `Math.random()`、`setTimeout`/`setInterval`/`requestAnimationFrame` 驱动的可见动画、网络请求、`repeat: -1`、以及未被时间轴驱动的 CSS transition/animation。场景文件内只用 `fromTo`，不要用 `from`。具体契约见 `.ai/skills/hyperframes/references/format.md`。
4. **配音是时钟**：不要手填估算时长。以 TTS 实测时长生成场景与字幕的时间轴；字幕必须与配音同步。配音失败不能假装有声音。
5. **声音要能用**：BGM 必须让人声听得清（自动压低）；成片响度目标 -16 LUFS ±1，真峰值 ≤ -1.5 dBTP（`video:check --final` 实测）。除非项目明确声明静音，否则无音轨不能交付。
6. **密钥安全**：`.env`、密钥、令牌不入库、不进日志、不写进文档。配音 provider 只从环境变量读密钥。
7. **写入边界**：临时/中间产物只进 `TEMP/`；`OLD/` 永远不写；不修改 `AGENTS.md`；不手改管线生成物。
8. **少问、问关键**：只有会造成返工的事实/偏好问题才问用户（风格、音色、时长、平台、事实性内容、是否发布）。其余按模板默认值走，在 work-log 记录假设。
9. **每次会话收尾**：更新 `plan/task-list.md`、`plan/agent-state.md`，追加 `.ai/work-log/YYYY-MM-DD-<topic>.md`，确认 `git status` 干净或写明留给用户的未提交改动。
10. **提交信息**：`type(scope): 摘要`（`type` ∈ feat/fix/docs/chore/refactor/test/build），一次提交只做一件事。

## 4. 标准流程（核心）

**A. 把一份文案/主题做成视频：**

1. `pnpm video:new <slug> --title "标题"` 创建项目（`projects/<slug>/`）。
2. 写 `brief.md`；把口播文案写进 `script.md`（`## 场景id` 分场景，每个非空行=一句配音）；写 `storyboard.md`（每场景的画面、风格、关键词、动效、音效）；在 `project.json` 配置 `style / aspect / voice / captions / bgm`。
3. `pnpm video:voice <slug>`：按行合成配音 → 实测时长 → `timing.json` → 字幕草稿（`assets/voice/`、`captions.srt`）。
4. 编写场景：`compositions/<场景id>.html`（参考 `.ai/rules/styles.md`，复杂画面读 Anatomy / HyperFrames skill）。不写场景文件也能跑：`video:compose` 会按风格预设自动生成。
5. `pnpm video:compose <slug>`：生成根合成 `index.html`、字幕合成、混音（人声+BGM）、复制本地依赖与字体。
6. `pnpm video:check <slug>`：修完所有 error，查看抽帧（`TEMP/<slug>/qa/`）。
7. `pnpm video:render <slug> --quality delivery`（迭代时 `--quality draft`），成片在 `output/<slug>/`。
8. 最终质检 `pnpm video:check <slug> --final`，补 `output/<slug>/delivery.md`，更新 plan 与 work-log，git 提交。

也可以用 `pnpm video:make <slug>` 一次串起「配音 → 合成 → 混音 → 检查 → 渲染 → 最终质检」；改了文案要加 `--fresh` 重新配音。**改场景或文案后必须重新 `video:compose` 再渲染。**

**B. 用户只要文档/方案**：不渲染，按需产出文件并更新 plan。

**C. 用户给链接/素材/作品**：先定 brief 与脚本，再动画化；如需用户确认风格，只问一次关键问题。

## 5. 命令速查

```bash
# 环境
pnpm run setup                      # 安装 Node/Python 依赖并自检
pnpm video:doctor               # 检查 node/ffmpeg/CLI/Chrome/字体/edge-tts

# 视频
pnpm video:new <slug> [--title "…"] [--style <风格>] [--aspect 16:9|9:16|1:1]
pnpm video:voice <slug> [--fresh] [--provider edge-tts|openai|recorded] [--profile auto|<音色>]
pnpm video:compose <slug> [--force-scenes]   # 生成根合成/字幕/混音（自动补默认场景）
pnpm video:check <slug> [--final]            # HF check + 抽帧 + ffprobe + 响度
pnpm video:render <slug> [--quality draft|looks|delivery]
pnpm video:make <slug> [--fresh] [--quality delivery]
pnpm video:package <slug>                    # 只重做交付包（需 final 已通过）
pnpm test                                    # 单元测试
```

- HyperFrames CLI 固定装在工作区：`node_modules/.bin/hyperframes`，由脚本以绝对路径调用；**不要**改用上游 skill 的 `plugin-cli.mjs` 或临时 `npx hyperframes`（避免版本漂移）。
- 配音默认 `edge-tts`（免费、在线）。`provider=openai` 走兼容接口；`provider=recorded` 使用 `assets/voice/raw/<lineId>.*` 自备人声。详见 `.ai/rules/tts-voice.md`。
- 需要预览：在 `projects/<slug>/` 中运行 `../../node_modules/.bin/hyperframes preview --background` 的可选路径见 `.ai/rules/hyperframes-local.md`。

## 6. 交付定义

一个视频项目算完成，必须有：

1. `projects/<slug>/` 下完整的源文件（brief/script/storyboard/project.json/场景文件），且 `git` 已提交。
2. `output/<slug>/<slug>.mp4`（H.264 + AAC，画幅/帧率与项目一致）+ `<slug>.srt`（如开启字幕）+ `cover.png` + `delivery.md`（时长、分辨率、帧数、响度、配音 provider/音色、场景清单、已知假设）。
3. 质检记录：HyperFrames check 0 error；抽帧检查过；响度/峰值实测达标；无「画面与配音错位」；`output/` 不进 git。
4. `plan/task-list.md`、`plan/agent-state.md`、`.ai/work-log/` 已更新。

## 7. 第三方来源

- Anatomy skill：MIT，`wheresryan22/anatomy`，vendor 于 `.ai/skills/anatomy/`（版本见 `.ai/skills/SOURCES.md`）。
- HyperFrames：Apache-2.0，CLI 由 npm 固定版本（`package.json`），技能文档 vendor 于 `.ai/skills/hyperframes*`。
- 来源与许可逐项登记在 `.ai/skills/SOURCES.md` 与 `docs/许可与来源.md`。
