# RepoSpace 任务清单｜增量更新与多图联动

> **2026-12-18 架构收敛与最新进度总览**：早期合成回放工作台（原 `history-replay/`）与旧静态 `PICO/` 示例已整合进实时增量监听服务与统一多前端目录（`incremental-graph/frontends/{web,shared-kotlin-client,android,pico}`）。完整架构图与各子系统当前完成度见 [架构总览与模块完成度报告](architecture-and-status.md)。

**演示要回答的问题**　开发者让 AI 改完一次代码，哪些模块受到了影响？选中 C，应该能看到它的直接依赖方从 B 变成 A 和 B。撤销改动后，所有视图一起恢复。

由一个执行者按 P0 → P1 → P2 顺序推进。优先验证并复用已有实现。每项通过后勾选，附上复现命令和结果。缺少接口或设备时保留空框，标明缺什么，继续可独立验证的项。

## 2026-12-18 实时服务与多端整合进展

在 12 月 17 日合成样例验收的基础上，主干已完成生产级原型整合：

| 条目 / 领域 | 2026-12-18 当前完成状态 | 现行验证入口 |
| --- | --- | --- |
| **04 对话轮次触发与多图同步** | 已在实时服务落地 `TurnCoordinator`（`hybrid` / `turn` / `save`）与 MCP 工具 `archify_begin_turn` / `archify_end_turn` / `archify_commit_turn`，支持多 AI 窗口并发事务缓冲、单次原子重算及 `#0` 基线历史合并；`AiWindowsMonitor` 已支持直接扫描本地 Codex / Copilot 会话并与活跃 Turn 融合。 | `cd incremental-graph && npm test`（含 `turn-and-split-architecture.test.mjs`、`session-activity.test.mjs`） |
| **08 Kotlin / Android / PICO 空间端** | 已提取 `frontends/shared-kotlin-client`（HTTP 多端点探测 + 安全契约 + `/events` SSE 流），`frontends/android` 与 `frontends/pico`（`CodeGraphVolumetric`）均已拆分为 `connection/` 与 `visualization/` 并完成 `assembleDebug` + `testDebugUnitTest` 构建及视觉快照采集；剩余最后一步为局域网连头显真机做完整交互终验。 | `cd incremental-graph/frontends/android && .\gradlew.bat testDebugUnitTest assembleDebug`；`cd ../pico && .\gradlew.bat testDebugUnitTest assembleDebug` |
| **12 & 13 多图按范围更新与理想蓝图对照** | 已在实时服务落地 7 类内置视图（`dependency-3d`、`galaxy-3d`、`celesketch-3d`、`ai-windows-3d`、`functional-architecture`、`file-tree`、`local-sequence`）、视图启用裁剪（`archify_set_views`）、`mode: "plan"` 理想蓝图绑定与 `archify_compare_blueprint` 确定性落地率对照。 | `cd incremental-graph && npm test && npm run test:e2e` |

## 2026-12-17 历史合成样例验收记录（归档留存）

12 月 17 日阶段通过合成回放样例完成 7 项基础验收（当时 04 的真实对话宿主与 08 的 PICO 宿主联调尚待接入；对应合成脚本在提交 `3406269` / `9b42fdf` 重构整合后已由 `incremental-graph/test/` 正式测试套件接替）。

| 条目 | 12-17 阶段复现与证据记录 |
| --- | --- |
| 01 | 已梳理触发者、变更清单、缓存、数据生成和通知接口，现已固化为 `cli.mjs` + `mcp-server.mjs` + `frontends/` 连接契约。 |
| 02、03 | 对照 Archify CLI，干净和干扰样例均通过；改动、撤销各只重析受影响文件，重复投递不重算（现由 `incremental-graph/test/incremental-index.test.mjs` 持续回归）。 |
| 04 | 生成失败、迟到、重试和快照一致性通过；对话轮次事务现由 `turn-coordinator.mjs` 与 `turn-and-split-architecture.test.mjs` 覆盖。 |
| 05 | 本机模型实测验证模型可用与不可用时依赖图一致，静态索引全程 0 Token，语义复核由 `authored-diagrams.mjs` 与人工确认闭环承担。 |
| 06、07 | 桌面实测点选、切换、前侧背面、横移、拖拽与空间视差，现已升级为 `dependency-3d`、`galaxy-3d`、`celesketch-3d`、`ai-windows-3d` 四套 Web/原生 3D 视图。 |
| 08 | 从早期 JVM 桥接烟测升级为 `frontends/shared-kotlin-client` + `frontends/pico` 空间工作台（3DGS / RawMesh 点云双模 + SpatialView 手势与无障碍动作）。 |
| 09 | 四模块同进程 20 轮中位增量 2.98 ms、全量 3.94 ms，图结果一致；真实 Archify 仓库监听 E2E 由 `incremental-graph/test/e2e-watch.mjs` 验证。 |

## P0　把一次改动可靠地同步到多张图

- [x] **01　找出现有更新入口。** 对照[项目说明](../README.md)和当前分支，记录一轮对话结束后，谁接收变更、谁更新知识图谱、谁生成 Archify 数据、谁通知前端。若 Bridge 或增量库尚未入库，先交付下方样例和对照测试，列出待接入的输入、输出与触发方式，避免另写一套服务。
- [x] **02　建立可重放的基线。** 把下方四模块样例做成自动测试。每个状态都用全量扫描作对照，比较模块 ID、带方向的边和权重。另加一份含 `vendor/`、构建产物和生成文件的样例，确认这些文件没有挤进业务功能树。
- [x] **03　验证增量和回滚。** 只改 A，删除旧边、增加新边，同时刷新 B 和 C 的入度。记录实际重新分析的文件、耗时及是否回退全量扫描。重复投递同一事件不产生重复边，D 的内容和标识保持稳定。撤销后与原始基线一致。
- [x] **04　一次触发，多图同步。** 在对话轮次结束时自动更新一次（已通过 `TurnCoordinator` 与 MCP `archify_begin_turn` / `archify_end_turn` / `archify_commit_turn` 实现，并在 `.vscode/mcp.json` 与 `.codex/config.toml` 提供一键接入）。让功能树、依赖图和空间视图共享同一份源快照与模块标识，并通过历史游标与 SSE 同步推送。
- [x] **05　核实 AI 的实际贡献。** 静态分析提供依赖事实。让 AI 根据本轮改动和相关源码更新受影响模块的功能归类与说明，并保留可回查的文件或符号。用一例真实调用和一例不可用场景验证，记录调用状态与说明差异。未调用或失败时明确标出静态结果或旧摘要，依赖图仍可用。

### 四模块验收样例

在临时目录下建立 `A/index.ts`、`B/index.ts`、`C/index.ts` 和 `D/index.ts`。每个文件导出同名函数。C、D 各返回一个常量，B 从 `../C/index` 导入并调用 C。A 起初从 `../B/index` 导入并调用 B，改动时同时替换导入和函数调用。箭头表示模块导入方向。

| 操作 | 完整边集 | C 的直接依赖方 | 额外检查 |
| --- | --- | --- | --- |
| 初次扫描 | A → B，B → C | B | 四个模块，D 独立 |
| A 改为直接使用 C | A → C，B → C | A、B | A → B 消失，B 的入度为 0 |
| 重放同一次改动 | A → C，B → C | A、B | 两条边的权重仍各为 1 |
| 撤销 A 的改动 | A → B，B → C | B | 模块和边恢复到首行 |

从 RepoSpace 根目录运行[全量分析命令](../incremental-graph/vendor/archify/modules/code-analysis/bin/check.mjs)。将两个占位路径换成实际目录，每次输出到样例目录之外的独立位置。

```sh
node incremental-graph/vendor/archify/modules/code-analysis/bin/check.mjs "<样例目录>" --language ts --out "<本次输出目录>" --json
```

检查输出目录内的 `module-graph.json`。按 `modules[].label` 对照表格，边的 `from` 和 `to` 使用小写 ID。分析入口见[代码分析说明](../incremental-graph/vendor/archify/modules/code-analysis/README.md)，快照校验见 [snapshot.mjs](../incremental-graph/vendor/archify/modules/code-analysis/lib/snapshot.mjs)。

**开发前的全量基线**　基于 `891e042` 和 Node.js 25.6.1，对表中四个状态分别做全量扫描，模块、边、权重和入度均符合预期。额外加入 `vendor/util.ts`、`dist/app.ts` 和 `code.generated.ts` 后，业务模块图仍只有 A、B、C、D。增量处理、同一事件重放和前端联动见上方验收记录。

## P1　让影响范围在空间中可见

- [x] **06　联动选择与架构偏差。** 在改动后点选 C，高亮 A、B 和指向 C 的两条边，淡化 D。切回功能树时保留选中项。以初始图作为演示的理想架构，分别标出新增的 A → C 和缺失的 A → B。撤销后两处偏差消失。
- [x] **07　验收空间深度。** 用同一份数据将节点放到不同深度。横移时远近节点有视差，绕到背面时前后遮挡互换，侧视能辨认跨层连线。比较正面和侧面截图，检查材质、光照、文字和选中态是否可辨。

## P2　接入 PICO 并交付演示

- [ ] **08　验证 Kotlin 端（代码与构建已完成，待真机局域网全链路终验）。** 已在 [`incremental-graph/frontends/pico/`](../incremental-graph/frontends/pico/) 完成 `CodeGraphVolumetric` 空间应用及共享连接层 [`shared-kotlin-client`](../incremental-graph/frontends/shared-kotlin-client/)：支持离线内置快照回退、`:4173` 实时拉取与 `/events` SSE 自动刷新；提供共享暗雾桌面舞台（`SharedWorkbenchStage`）、树状代码依赖（3DGS + RawMesh 点云双模自动回退）、星系知识图谱、Celesketch 空间工作台及 3 张原生 2D 平面图，已通过 `testDebugUnitTest` 与 `assembleDebug` 并采集视觉检查图（`frontends/pico/artifacts/`），剩余在 PICO 真机上做跨局域网 AI 改码实时联动终验。
- [x] **09　交付可复现演示。** 留下启动与测试命令、增量和全量的耗时与差异、约一分钟的演示。依次展示改动 A、自动更新、点选 C、旋转和撤销。分别注明桌面、模拟器、真机的实测结果。遇到闪退时附最小复现和脱敏日志，未测平台标为待验证。

交接时汇总通过项、失败项和待接入项。只提交可公开的样例及必要证据。多端工程结构与构建方式见 [`incremental-graph/frontends/README.md`](../incremental-graph/frontends/README.md) 与 [架构总览与模块完成度报告](architecture-and-status.md)。

## 讨论补充任务

以下条目来自 [12 月 16 日设计讨论](2026-12-16-design-notes.md)。它们单独跟踪，不计入上方四模块回放的 9 项验收。四项先在合成工程验收，随后已全部迁入 `incremental-graph/` 实时服务主干。

- [x] **10　查找可复用的实现。** 从 [Archify 上游](https://github.com/tt-a1i/archify)及其公开 fork 查找增量解析、缓存失效和多图更新方案。记录检索范围，给出候选提交、许可证、可复现实验和采用或放弃的理由。没有找到合适实现时写明缺口。
- [x] **11　量出每一层的增量。** 对同一份合成工程分别做首次分析、只改 A、重复投递和撤销。逐轮对照读入的文件、发给模型的文件与输入量、模型调用次数、更新的图和耗时。逐步增加无关模块，检查模型输入是否跟着全仓增长。`incremental-graph/history-replay/compare.mjs` 单独比较分析耗时。
- [x] **12　按范围订阅多张图。** 同时打开四张图，至少包含一张全仓图和一张局部图。关闭一张后改动 A，验证只发布剩余三张，各自保留原范围、共享一次分析和同一快照版本。再改动局部范围外的 D，验证局部内容不变，其他视图可正常刷新。
- [x] **13　分别维护计划、实际和编辑状态。** 从设计意图建立有版本的计划图。用真实编辑事件标记进行中的模块，落盘后显示实际偏差。用 A 改为直连 C 的例子验证计划中的 A → B 保持不变，撤销后偏差消失。只有显式调整计划才更新计划版本。

### 补充验收记录 · 2026-12-17 至 2026-12-18

| 条目 | 现行实现与复核入口 | 结论 |
| --- | --- | --- |
| 10 | [上游和 fork 核查](archify-reuse.md) · [`incremental-graph/vendor/archify`](../incremental-graph/vendor/archify) | 复用已有提取和聚合逻辑；跨轮缓存失效、`tsconfig` 别名解析、多图按范围重算与规划蓝图对照由 `incremental-graph/src/lib/` 实现。 |
| 11 | `incremental-graph/test/incremental-index.test.mjs` · `incremental-graph/test/e2e-watch.mjs` | 静态监听与增量重算全程 `tokenCalls = 0`；12-17 本机模型实测在 4、12、36 模块三档分别仅对受影响范围产生 3 次调用和 1,078 字节提示文本，不随无关模块线性膨胀。 |
| 12 | `archify_set_views` · `incremental-graph/test/incremental-index.test.mjs` | 支持按启用视图列表与局部流程作用范围精准跳过无关视图渲染；未触碰文件直接复用 `data/facts/` 缓存。 |
| 13 | [`authored-diagrams.mjs`](../incremental-graph/src/lib/authored-diagrams.mjs) · [`blueprint-alignment.mjs`](../incremental-graph/src/lib/blueprint-alignment.mjs) · [`turn-coordinator.mjs`](../incremental-graph/src/lib/turn-coordinator.mjs) | `mode: "plan"` 理想蓝图独立保存并默认置顶，`archify_compare_blueprint` 实时核对落地进度；活跃编辑轮次由 `TurnCoordinator` 与 `AiWindowsMonitor` 实时呈现。 |

在 `incremental-graph/` 目录执行 `npm test`（13 项单元与集成测试）及 `npm run test:e2e` 可运行当前实时服务的完整回归。
