# hyperframes-local.md — HyperFrames 在本工作区的用法

## 版本与调用

- 固定版本见根目录 `package.json`（当前 `hyperframes: 0.10.46`），由 pnpm 安装到 `node_modules/`。
- **统一调用**：`node <工作区>/node_modules/.bin/hyperframes <command>`，在**视频项目目录**（`projects/<slug>/`）下运行。我们的脚本（`src/pipeline/hyperframes.mjs`）已经封装。
- 不要用 `.ai/skills/hyperframes/scripts/plugin-cli.mjs`：它每次都会去 npm 取最新兼容版本，破坏可复现性。上游 skill 里的 `npx hyperframes ...` 一律理解为上面的本地调用。
- 不要用 `pnpm dlx` / `npx hyperframes@latest`。
- 不需要 HyperFrames 账号、不需要 `share`、`cloud render`。

## 常用命令（手工排查时）

```bash
cd projects/<slug>
../../node_modules/.bin/hyperframes doctor --json           # 环境
../../node_modules/.bin/hyperframes check --json           # 契约/运行时/布局/对比度
../../node_modules/.bin/hyperframes timeline --json        # 时间线总览
../../node_modules/.bin/hyperframes snapshot --review      # 生成审查用抽帧 + REVIEW.md
../../node_modules/.bin/hyperframes preview --background   # 本地预览（Studio 在浏览器）
../../node_modules/.bin/hyperframes render --quality looks -o ../../TEMP/<slug>/try.mp4
```

- `render --quality`：`draft`（快）/ `looks`（日常）/ `delivery`（最终）。成片默认写到 `output/<slug>/<slug>.mp4`（由我们的 `video:render` 封装）。
- `check --json`：退出码非 0 表示存在 error。报告保存在 `projects/<slug>/.hyperframes/artifacts/checks/`（不提交）。
- 抽帧保存在 `.hyperframes/artifacts/snapshots/`；我们的 `video:check` 会复制到 `TEMP/<slug>/qa/frames/` 供查看。

## 合成契约（必须遵守，全文见上游 skill）

`.ai/skills/hyperframes/SKILL.md` 的 Contract 是权威；写/改场景前再读 `.ai/skills/hyperframes/references/format.md`。要点：

1. 根合成 `index.html`：`<div id="root" data-composition-id="main" data-start="0" data-duration="<秒>" data-width data-height>`；根下放场景 hosts（`data-composition-src`）、字幕 host、`<audio>`。根需要注册一个 paused GSAP timeline：`window.__timelines["main"] = tl`。
2. 场景文件（`compositions/<id>.html`）：整个文件内容放在一个 `<template>` 里：`<style>` + 根 `<div id="root" data-composition-id="<id>" ...>` + `<script>`；场景根用 `position:absolute; inset:0`。`<script>` 里建 `const tl = gsap.timeline({ paused: true })`，最后 `window.__timelines["<id>"] = tl`。**不要**把场景 timeline add 到根 timeline。
3. 场景 host 的 `id`、场景根 `data-composition-id`、timeline key 三者必须一致，且唯一（前缀，如 `s1-hook`）。host 的 `data-start`/`data-duration` 决定它在根时间轴上的位置和长度。
4. 时间属性：所有有时间的元素 `.clip` + `data-start` + `data-duration`（秒）；元素在 `[start, start+duration)` 内可显示。`z-index` 决定绘制顺序（track-index 只是 Studio 车道）。
5. 动画：只用 GSAP `fromTo`；不能 `from`（seek 回去会漂）。禁止 `Date.now()`、`Math.random()`（要用就用确定的哈希/种子值/字面量）、网络 fetch、定时器、`repeat: -1`、未注册的 CSS animation/transition。媒体不要 `play()/pause()/seek()`。
6. 不要对 `.clip` 本身 tween `display/visibility/autoAlpha`；要对子元素做。不要对 GSAP 会动的元素用 CSS transform 起始态（写在 fromTo 的 from 里）。
7. 字体：Latin 可直接用 HyperFrames 内置家族（Inter 等）；**中文必须** `@font-face` 指向项目内文件或 `local()`（本机流程用后者，云端需文件）。字体名在 CSS 中显式声明。
8. 音频：`<audio id="..." class="clip" data-start data-duration data-track-index data-volume src="assets/...">`，id 必须有；media 路径用 `assets/...` 相对路径，不加前导 `/`，不加 `crossorigin`。
9. 布局：关键文字在 90% action-safe 内；字幕和关键文字在 80% title-safe；普通视频 16:9；竖屏 9:16 底部字幕至少离底 672px（1080×1920 时）。
10. 不要把 `assets/vendor/gsap.min.js` 换成 CDN（离线渲染会挂）。

## 本地资源与限制

- GSAP 固定在 `node_modules/gsap`（3.15.0），`video:compose` 自动复制到 `projects/<slug>/assets/vendor/gsap.min.js`；根 index.html 引用相对路径。
- Chrome 用 HyperFrames 自带的 headless shell（`hyperframes browser ensure` 下载到 `~/.cache/hyperframes/chrome/`）。Playwright 的那份不用。
- 中文无衬线优先用 Noto Sans CJK SC；正文/标题字体也由 compose 的 CSS 定义。本机用 `local()`（见 `src/fonts/` 可切换为子集文件）。
- 渲染耗时参考：简单 10s / 1920×1080 / 30fps 约 4–10 秒；复杂场景更久。渲染超过 2 分钟再考虑后台任务。
- 渲染后核对：`ffprobe` 的时长应等于根 `data-duration`（±1 帧），分辨率/帧率一致；用 `ffmpeg` 抽帧看真实画面。
