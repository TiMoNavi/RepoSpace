# RepoSpace 文档目录 (`docs/`)

本目录记录 `RepoSpace` 的系统架构、产品边界、任务验收进度与上游复用核查。

| 文档 | 说明 |
| --- | --- |
| [architecture-and-status.md](./architecture-and-status.md) | **当前总览（推荐首读）**：2026-12-18 最新整体架构图（含端口解耦、AI 轮次编排、多端 `frontends/` 连接层与可视化层拆分）、核心机制与全模块完成度矩阵。 |
| [incremental-graph-product.md](./incremental-graph-product.md) | 本地增量代码图服务的产品定位、7 类内置 2D/3D 视图、三种同步模式（`hybrid` / `turn` / `save`）、零 Token 静态索引成本边界与运行验证方法。 |
| [incremental-graph-checklist.md](./incremental-graph-checklist.md) | P0–P2 任务清单与讨论补充任务，涵盖早期四模块合成验证归档以及整合至实时服务与 Android/PICO 客户端后的完成情况。 |
| [archify-reuse.md](./archify-reuse.md) | 对 Archify 上游及 193 个公开 fork 的检索边界、候选提交取舍与跨轮增量复用结论。 |
| [ai-incremental-understanding.md](./ai-incremental-understanding.md) | 2026-12-18 后端任务：真实模型驱动的 AI 增量代码理解、`功能域 → 模块 → 文件 → 函数` 递归功能架构、Archify 功能解释/源码证据/下钻，以及三个真实仓库的实测与网页验证。 |
| [ai-agent-repro-prompt.md](./ai-agent-repro-prompt.md) | 给另一个 Agent 的复现任务书：拉取本分支、准备本地模型、三仓库出图、网页验收、排错与汇报模板（分 8 个阶段）。 |
| [pico-android-spatial-ai-delivery.md](./pico-android-spatial-ai-delivery.md) | 2026-12-18 专职执行交付：Android Kotlin 视觉优化、PICO 空间界面迁移、本地小模型 Skill 工程化、复杂任务执行能力提升——实现、APK、测试、视觉对比与限制说明。 |
| [small-model-eval.md](./small-model-eval.md) | 本地小模型（Ollama `qwen2.5:1.5b`）能力评测（自动生成）：baseline 自由 JSON 提示 vs Skill 运行时（Schema 约束 + 证据白名单 + 校验 + 修复）。 |
| [competition-demo-plan.md](./competition-demo-plan.md) | 比赛演示方案：赛前准备命令、按分镜的现场脚本、兜底预案与数据口径。 |
| [2026-12-16-design-notes.md](./2026-12-16-design-notes.md) | 项目初期围绕“一次改动只重算受影响范围、同一代码事实驱动多张图、计划与实际分离”的设计纪要。 |
