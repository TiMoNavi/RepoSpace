# video-production.md — 视频制作规范

> 读它之前先读 `AGENTS.md` 与 `.ai/rules/workspace.md`。命令细节与配置项见 `docs/制作手册.md`。

## 1. 事实源与生成物

每个 `projects/<slug>/`：

| 类型 | 文件 | 谁维护 |
|---|---|---|
| 源 | `brief.md`、`script.md`、`storyboard.md`、`project.json` | 人 / AI |
| 源 | `compositions/<场景id>.html`（手写或 Anatomy 构建脚本生成） | 人 / AI |
| 源 | `scenes/<场景id>/build.mjs`（Anatomy 场景的构建脚本） | AI |
| 生成物 | `index.html`、`compositions/captions.html`、`compositions/.generated.json` 列出的场景、`timing.json`、`captions.srt`、`assets/voice/`、`assets/audio/mix.mp3`、`assets/vendor/`、`assets/fonts/*.woff2` | 管线 |

**不要手改生成物**。要改就改源文件或管线代码，然后重跑命令。场景是否手写由 `compositions/.generated.json` 判断；不在清单里、且文件存在的场景会被 compose 原样保留。

## 2. 时间模型（配音是时钟）

- `script.md` 每个非空行是一句配音，TTS 后得到实测时长；场景由 `## 场景id` 划分。单独一行 `{{停顿 1.5s}}` 给上一句后加静默（替代 lineGap，不进入 TTS，不能放在场景开头/结尾）。
- 默认节奏：首场入声 `leadIn=0.9s`；后续场景先亮画面 `sceneLead=0.4s` 再入声；句间 `lineGap≈0.3s`；上一场最后一句结束后 `sceneGap=0.55s` 切下一场；片尾 `tail=2.2s` 收束并取整到整帧。
- 场景连续无缝：`scene.end == next.start`；根 `data-duration` 取整到帧。总时长 = 最后一句结束 + tail。
- 字幕分组来自 TTS 的 word boundary；没有 word boundary（openai/recorded）时按字符比例分配。画面字幕与 `captions.srt` 使用同一组分组。
- 生成 `timing.json` 后，若 `script.md`、配音配置、`captions.maxWidth`、`aspect`、`fps` 或 `language` 又改了，compose 会报错要求重跑 `video:voice`（TTS 缓存会命中，很快）。这是有意为之。

## 3. 标准流程（AI 执行）

1. `pnpm video:new <slug> --title "…"`（已存在则跳过）。
2. 读/写 `brief.md`：受众、主旨、平台、时长、必须准确的事实与来源、禁区、风格/配音要求。
3. 写 `script.md`：`## 场景id · 标题`；每个非空行一句口播；`>` 与 `<!-- -->` 不配音；不加 `###`。需要停顿就在句后单独写一行 `{{停顿 1.5s}}`（不能放在场景开头/结尾）。尽量一句 25 字内、一段一个意思。场景 id 小写/数字/连字符且唯一。
4. 写 `storyboard.md`：每场景 `风格`（auto / dark-tech / kinetic / paper / pixel-grain / anatomy-iso）、`关键词`（顿号分隔，2–5 个，会随口播出现）、`标题`、`画面`、`动效`、`音效`。
5. 改 `project.json`：画幅 `aspect`、`style`/`defaultSceneStyle`、`voice`、`captions`、`bgm`、`audio`。拿不准就用默认值。
6. `pnpm video:voice <slug>` → 检查时长与字幕（`timing.json`、`captions.srt`，或控制台摘要）。
7. 场景：
   - 自动：不写场景文件；compose 会按风格生成。
   - 手写：写 `compositions/<场景id>.html`（参考 `.ai/skills/hyperframes/references/format.md` 与 `.ai/rules/styles.md`）。
   - Anatomy：按 `.ai/rules/anatomy-in-video.md` 写 `scenes/<场景id>/build.mjs`，构建出 `compositions/<场景id>.html`。
8. `pnpm video:compose <slug>` → 生成 root/字幕/混音/字体；看输出里每个场景是「自动生成」还是「手写场景」是否符合预期。
9. `pnpm video:check <slug>` → 必须 0 error。用图片工具**真的看** `TEMP/<slug>/qa/snapshots/`（或 compose 前的抽帧），再修。只看 JSON 不算检查。
10. `pnpm video:check <slug> --final` 在渲染后运行；验收口径见 §5。
11. 需要迭代时 `pnpm video:render <slug> --quality draft`；最终 `--quality delivery` 或 `pnpm video:make <slug>`。
12. 交付：`output/<slug>/<slug>.mp4`、`<slug>.srt`、`cover.png`、`delivery.md`；更新 `plan/` 与 `.ai/work-log/`；提交 git。

**改动 → 最小命令集：**

| 改了什么 | 并行要做 |
|---|---|
| `script.md` | `video:voice` → `compose` → `check` → `render` |
| `project.json` 的 `audio.*`（节奏） | `video:voice` → `compose` → `check` → `render` |
| `project.json` 的 `aspect` / `fps` / `language` | `video:voice`（时间轴按新画幅/帧率重算；缓存 TTS 仍命中）→ `compose` → … |
| `project.json` 的 `voice.*` | `video:voice` → `compose`（校验会要求）→ … |
| `project.json` 的 `captions.maxWidth` | 重新 `video:voice`（字幕分组在 timing 里） |
| `captions.burn` / `captions.srt` / `bgm.*` / `style` / `defaultSceneStyle` | `compose` → `check` → `render`（改字幕/画幅布局后必须看抽帧） |
| `storyboard.md` 的标题/关键词/风格 | `compose` → `check` → `render` |
| 手写场景 HTML | `compose`（刷新字体/字幕/root）→ `check` → `render` |
| Anatomy 场景 | `node projects/<slug>/scenes/<id>/build.mjs` → `compose` → `check` → `render` |
| 管线代码 `src/` | `pnpm test` + 重跑受影响项目 + `compose` → `check` |

## 4. 场景写法要点

- **自动风格**：改 `src/styles/*.mjs` 或 `theme.mjs`，不要手改生成的场景文件（它们只在 `.generated.json` 里，下一次 compose 会覆盖）。
- **手写场景**：遵循 HyperFrames 契约（`<template>`、`#root`、`data-composition-id`、GSAP `paused` timeline、`window.__timelines[id]`、`fromTo`）。用 Workshop Sans/Serif/Mono 字体族，不要引入新的未声明字体族；不要用 CDN（本地 `assets/vendor/gsap.min.js` 已提供）。细节见 `.ai/rules/hyperframes-local.md` 与 `.ai/rules/styles.md`。
- **时间**：场景的 `data-start`/`data-duration` 由管线写入 root；场景内动画使用场景本地时间，从 0 开始，全部要在场景时长内收束（`window.__timelines[id]` 中不要往根时间轴 `add`）。
- **安全区**：主体文字在 90% action-safe 内；字幕/关键文字在 80% title-safe；竖屏 9:16 的底部字幕离底 672px（由字幕子合成处理）。装饰物可标 `data-layout-ignore`；不要用它掩盖正文溢出。类型字号下限 28px（1080 短边）；小于它的装饰文字放 `data-layout-ignore` 容器里。
- **确定性与离线**：禁止 `Math.random()`、`Date.now()`、网络、定时器、rAF 可见动画、CSS animation、`repeat: -1`、`from`（只 `fromTo`）、媒体 `play()`。需要随机位置就用固定常量/哈希。
- **可编辑性**：关键动画元素写进 HTML 带稳定 id；文案是变量/纯文本；不要全靠脚本生成 DOM（字幕子合成除外，它由管线生成静态 `.clip`）。
- **声音**：默认由管线预混成 `assets/audio/mix.mp3` 一条音轨（人声 + BGM 侧链压低 + loudnorm）。场景内不要再放 `<audio>`；特效音需求先在 storyboard 的 `音效` 记录，当前版本不自动落 SFX。

## 5. 质检口径（硬性）

- `pnpm test` 全绿（改管线或规则时）。
- HyperFrames `check`：0 error。以下 warning 是已知且可接受的，需要在交付说明里写明：
  - `timeline_track_too_dense`（字幕子合成有较多 caption 组时出现，如 31 组）；
  - `first_frame_empty`（根合成在 0s 只有底部进度条/子场景背景时出现；以实际抽帧为准，若成片首帧确实空洞要改场景）。样片即属此情况（0s 有场景背景与色块，不存在纯黑首帧）。
  其他 warning 尽量修复；`contrast_aa_failure`、`text_below_floor`、`line_unread` 等能修就修。
- `--final` 必须通过：`output/<slug>/<slug>.mp4` 存在；H.264 + AAC；分辨率/帧率/时长（±1.5 帧）与项目一致；Integrated loudness 在 -16 ±1 LUFS；True Peak ≤ -1.4 dBFS（目标成片 ≤ -1.5）；音画/字幕/时长一致性通过。
- **必须看抽帧**：至少每场景 2 帧；重点检查：首帧、每场的标题与关键词状态、Anatomy 的动画末态（光束、屏幕）、字幕是否遮挡/换行异常、末帧是否完成收束。
- 人工听一遍成片（AI 至少用工具核对静音/响度/音轨；能播放则播放确认）。音频听感最终以人为准，`delivery.md` 要注明实测口径。
- 不带病交付：check 未过不进 render；final 未过不打包 delivery。**不要**为了让检查通过去删检查/关字幕/改 QA 阈值；先修根因。

## 6. 硬性禁止

- 不改 `AGENTS.md`/`CLAUDE.md`；不写 `OLD/`；临时文件只进 `TEMP/`。
- 不提交 `.env`、密钥、`output/`、`TEMP/`、`node_modules/`、`.venv/`、`.hyperframes/`；不提交 >20MB 的非必要素材。
- 不编造事实、数据、引文、配音或音色；不伪造 TTS 时长；不手填 `timing.json`。
- 不把 `npx hyperframes@latest` 或上游 `plugin-cli.mjs` 当作正式调用（版本漂移）。
- 不在没有 BGM 或没有配音时悄悄出片：缺配音就报错；缺 BGM 必须 warn 并在交付说明里写明「仅人声」。

## 7. 验收与交付

- 产物：`output/<slug>/<slug>.mp4`、`<slug>.srt`（如开启）、`cover.png`、`delivery.md`。
- 源与生成物：`projects/<slug>/` 全部；生成物也提交（除工具缓存）以便回滚到可重渲染的状态。
- 提交：`git add projects/<slug> ...`；一次提交只做一件事（例如「feat(video): 交付 demo-idea-to-film 样片」）。
- `plan/task-list.md`、`plan/agent-state.md`、`.ai/work-log/YYYY-MM-DD-*.md` 必须更新。
