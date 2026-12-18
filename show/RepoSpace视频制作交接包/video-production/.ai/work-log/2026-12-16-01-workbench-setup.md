# 2026-12-16 · 工作台骨架与环境搭建

## 目标

按用户提供的 txt 目录规范建立 AI 视频工作台骨架，规划目录/MD 文档，做 git 回滚备份；确认技术路线后开始搭管线。

## 用户确认

- 技术路线：HyperFrames（HTML→MP4）+ Anatomy Skill 两者都装并打通。
- 成片形态：一个视频文件，配配音与 BGM 等；提供文案后工作流自动生成配音。
- 风格自由选择；允许联网安装依赖并在工作区内 vendor；先自拟示例跑通全流程作为验收。

## 完成

1. 目录：`AGENTS.md`、`CLAUDE.md -> AGENTS.md`、`plan/`（plan/index/task-list/agent-state/phases）、`src/`、`tests/`、`scripts/`、`docs/`、`projects/`、`assets/`、`output/`、`OLD/`、`TEMP/`、`.ai/{rules,skills,work-log}`；扩展了 `projects/assets/output/vendor` 并写入 `.gitignore`（忽略 TEMP/output/依赖/缓存/密钥）。
2. 文档：入口规则、计划/阶段、规则（workspace、hyperframes-local 等）、README、`.env.example`。
3. git：`git init -b main`；本地身份 `ma <ma@localhost>`；首次提交 `1894a90`。
4. 依赖：根 `package.json`；`pnpm add hyperframes@0.10.46 gsap@3.15.0`；`pnpm-workspace.yaml` 用 `allowBuilds: {esbuild: true}` 解决 pnpm 12 的 `ERR_PNPM_IGNORED_BUILDS`。`pnpm setup` 后来发现是 pnpm 内建命令（见下）。
5. Python：`uv venv --python 3.12 .venv` + `requirements.txt`（edge-tts 7.4.2、numpy、fonttools、brotli）。
6. Chrome：`hyperframes browser ensure` 下载成功（158.0.8127.107）。
7. 冒烟：`TEMP/hf-smoke` 用 `hyperframes init` 生成项目，改成相对路径 `assets/vendor/gsap.min.js`，`check` ok，`render` 产出 1920×1080 10s MP4（h264/30fps；本地 CDN 可访问但为离线稳定改为本地 GSAP）。
8. Vendor：抄入 `.ai/skills/anatomy/`（commit 1482e846…，排 `.git`/`.github`）、`.ai/skills/hyperframes*`（hyperframes / hyperframes-cli / media-use，commit a81aca21…）、licenses；写 `.ai/skills/SOURCES.md`。
9. 分析结论：Anatomy 原版是 rAF 交互运行时，不适合 HyperFrames 逐帧 seek；决定「构建期用 kit 出静态 SVG + GSAP 时间轴」。HyperFrames 一律用本地固定 CLI，不走上游 npx 启动器。
10. 初始参考图归档：`assets/reference/hyperframe-anatomy-reference.png`（由用户截图复制；原根目录 `粘贴的图像.png` 删除重复）。

## 验证

- `node_modules/.bin/hyperframes doctor --json`：ffmpeg/ffprobe/Chrome/fonts ok，Docker 可选缺失。
- `hyperframes check` 与 `render` 冒烟成功。

## 遇到的问题

- raw.githubusercontent.com 用 curl 超时/失败，但 `git clone` 与 web_fetch 可用（所以 vendor 走 git clone 到 TEMP 后再复制）。
- `TEMP/hf-smoke` 里 `sed` 替换含 `#title` 的字符串踩了反复报错（后来用 Python 替换）；不影响结果。
- pnpm 12 的 build 批准语法是 `allowBuilds`（不是 package.json 的 `onlyBuiltDependencies`）。

## 下一步（本轮后续日志）

管线实现、TTS、自动场景、Anatomy 场景、样片、测试与交付见 `2026-12-16-02-pipeline-demo.md`。
