# 第三方来源登记（SOURCES）

| Skill / 内容 | 来源 | 版本（commit） | 许可 | 本工作区位置 | 备注 |
|---|---|---|---|---|---|
| Anatomy | https://github.com/wheresryan22/anatomy | `1482e8469b0a9e0d8cc18ea2740a01423d29ae80` | MIT（见 `licenses/anatomy-LICENSE`） | `.ai/skills/anatomy/` | 上游完整仓库（排除 `.git`、`.github`）；升级时整体替换 |
| HyperFrames · hyperframes skill | https://github.com/heygen-com/hyperframes | `a81aca21b25e88d5cd2ba88ab9eb04d11d36822c` | Apache-2.0（见 `licenses/hyperframes-LICENSE`） | `.ai/skills/hyperframes/` | 合成契约与格式参考；命令改用本地 CLI |
| HyperFrames · hyperframes-cli skill | 同上 | 同上 | Apache-2.0 | `.ai/skills/hyperframes-cli/` | CLI 使用手册参考 |
| HyperFrames · media-use skill | 同上 | 同上 | Apache-2.0 | `.ai/skills/media-use/` | 媒体制作知识参考（本工作区默认用 edge-tts，优先走自研 TTS） |
| HyperFrames CLI | npm `hyperframes` | `0.10.46`（`package.json` 锁定） | Apache-2.0 | `node_modules/`（pnpm 安装） | 不 vendor 到 `.ai/skills`；版本变更要提交 lockfile |
| GSAP | npm `gsap` | `3.15.0`（`package.json` 锁定） | GSAP 标准许可（免费使用，见 npm 包内 LICENSE） | `node_modules/` | 每个项目复制一份到 `assets/vendor/gsap.min.js` |

版本基线日期：2026-12-16。

## 更新流程

1. 在 `TEMP/` 中 shallow clone 上游仓库，确认新 commit。
2. 整体替换对应 `.ai/skills/<name>/`（排除 `.git`），不要顺手改上游文件。
3. 更新本文件与 `docs/许可与来源.md`，并在 `.ai/work-log/` 记录原因。
4. 跑 `pnpm test`；对 Anatomy 至少跑一个例子 `node .ai/skills/anatomy/examples/dial-indicator/build.mjs`，确认 kit 未坏。
5. 单独提交：`chore(skills): 升级 <name> 到 <commit>`。

## 本地约定（与上游文档的差异）

- 上游 HyperFrames skill 要求通过 `scripts/plugin-cli.mjs` 或 `npx hyperframes` 调 CLI；本工作区固定用 `node_modules/.bin/hyperframes`（见 `.ai/rules/hyperframes-local.md`）。
- 上游 `media-use` 的音频引擎部分依赖 HeyGen 登录或本地 Kokoro；本工作台默认配音用 edge-tts（`src/tts/`），媒体引擎仅作参考。
- Anatomy 的交互运行时（rAF）不直接放进视频；视频场景改为「构建期生成 SVG + GSAP 时间轴」，见 `.ai/rules/anatomy-in-video.md`。
