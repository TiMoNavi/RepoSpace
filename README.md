# RepoSpace

**让用 AI 写代码（vibe coding）的人看懂、跟住自己的项目。** PICO Space Pro 2026 黑客松 · Kotlin 赛道。

**完整基于 [Archify](https://github.com/tt-a1i/archify)（Apache-2.0）二次开发**：Archify 负责分析、出图、比较规划和实际。我们在外面加四层：
- **想法转接**：把用户原话和本轮改动自动拼成任务，交给子 agent 改理想架构（Archify 的格式），留更新记录；
- **持续编排**：Windows 上的 Bridge，每轮对话结束自动跑一遍并推送；AI 正在改的地方实时呼吸；
- **多窗口**：网页前端是参考实现，PICO 前端（Kotlin）是它的分支；
- **重新编码**：3D 视觉自己做（星系），Archify 只给数据和依赖分层；偏离画成红色分支、幽灵、黑洞。

## 多图工作台

在仓库根目录运行 `node incremental-graph/history-replay/demo.mjs`，打开[多图工作台](http://127.0.0.1:4173/lab)。选择 A，把代码中的 B 改成 C，点击「保存并分析」。查看同一份源码快照的依赖、功能、耦合和局部调用方，再按「撤销 A」核对计划是否保持不变。

[工作台说明与实测记录](incremental-graph/history-replay/lab.md) · [Archify 复用核查](docs/archify-reuse.md) · [讨论补充任务验收](docs/incremental-graph-checklist.md#讨论补充任务)

## 本地增量代码图

仓库同时包含独立的文件监听与 VS Code / MCP 原型，位于 [`incremental-graph/`](incremental-graph/README.md)。它以本地静态分析共享代码事实，支持依赖、功能、文件树和已登记局部流程视图，提供图表历史回看。产品范围、运行方式和限制见[产品说明](docs/incremental-graph-product.md)。

`incremental-graph/history-replay/` 是同一产品目录下的四模块回放与验证工作台。它和实时监听器仍是两个进程，当前不共用运行时索引或持久化数据。

## 运行四模块回放

先读[设计纪要](docs/2026-12-16-design-notes.md)，了解为什么要分别核对代码重算范围、模型上下文和多张图的更新范围。实施进度见[验收清单](docs/incremental-graph-checklist.md)。

从仓库根目录执行 `node incremental-graph/history-replay/demo.mjs`，在 [本地预览](http://127.0.0.1:4173/) 点「改动 A」，再点 C，查看直接依赖方如何从 B 变成 A、B。运行 `node --test incremental-graph/history-replay/test/*.test.mjs` 验证数据和交互逻辑。

[回放说明与一分钟演示](incremental-graph/history-replay/README.md) 包含同进程耗时对照、可选本机 AI、Kotlin 烟测及平台验收范围。实时监听器、历史页和回放验证现在都归档在 `incremental-graph/` 下。下方原项目目录说明中的 Windows Bridge、IDE、Web 和 PICO 应用宿主尚未在本分支入库。

## 从哪读起

| 你是 | 先读 |
|---|---|
| **要写代码的 AI / 人** | **[开工/README.md](开工/README.md)** → 关键事实 → 工作包 → 接口契约 → 实验结论 |
| 验证 RepoSpace 回放与多图联动 | [执行清单与四模块验收样例](docs/incremental-graph-checklist.md) |
| 使用本地文件监听原型 | [产品说明](docs/incremental-graph-product.md) · [`incremental-graph/README.md`](incremental-graph/README.md) |
| 了解 Archify 底座 | [ARCHIFY核心参考.md](ARCHIFY核心参考.md) + [ARCHIFY_SKILL.md](ARCHIFY_SKILL.md) |
| 想知道为什么这么做 | [任务规划.md](任务规划.md)（核心价值、四层、计划、视频脚本、默认决定） |
| 做 3D 视觉 | [3D视觉/](3D视觉/README.md)（星系视觉参考、原意图总结、视觉调研） |
| 在这里工作的规矩、PICO 平台事实 | [AGENTS.md](AGENTS.md)（Claude Code 通过 `CLAUDE.md` 自动读取） |

## 目录

| 目录 | 内容 |
|---|---|
| `ARCHIFY核心参考.md`、`ARCHIFY_SKILL.md` | 底座能力、边界和工作流 |
| `开工/` | 开工包 |
| `3D视觉/` | 3D 视觉依据（我们自己做的部分） |
| `incremental-graph/` | 本地文件监听、共享静态索引、VS Code / MCP 原型及其模拟测试 |
| `bridge/`、`skills/`、`ide/`、`web/`、`app/`、`demo-repo/` | 产品代码和演示仓库；Bridge 与网页参考实现已开始，PICO 和 demo 仍在建设 |
| `experiments/` | 实验（不要改；结论见 `开工/实验结论.md`） |
| `reference/` | 第三方源码，只读，不进 git |
| `archive/` | 旧规划、全部旧调研（`调研_旧/`）、过时实验，只作查证；有用的事实已提炼进 `开工/关键事实.md` |
