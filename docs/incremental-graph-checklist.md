# RepoSpace 任务清单｜增量更新与多图联动

**演示要回答的问题**　开发者让 AI 改完一次代码，哪些模块受到了影响？选中 C，应该能看到它的直接依赖方从 B 变成 A 和 B。撤销改动后，所有视图一起恢复。

由一个执行者按 P0 → P1 → P2 顺序推进。优先验证并复用已有实现。每项通过后勾选，附上复现命令和结果。缺少接口或设备时保留空框，标明缺什么，继续可独立验证的项。

## 2026-12-17 验收记录

已通过 7 项。04 的本地轮次适配和故障测试通过，真实对话宿主尚未接入。08 的 JVM 解析和选择处理函数通过，PICO 模拟器、真机与 Compose 手势待验证。完整步骤见[回放说明](../incremental-graph/history-replay/README.md)。

| 条目 | 复现与证据 |
| --- | --- |
| 01 | [入口和接入契约](../incremental-graph/history-replay/README.md#入口与待接入接口) 已列出触发者、变更清单、缓存、数据生成和通知接口。 |
| 02、03 | `node --test incremental-graph/history-replay/test/replay.test.mjs` 对照 Archify CLI，干净和干扰样例均通过。改动、撤销各只重析 A，重复投递不重算。 |
| 04 | `node --test incremental-graph/history-replay/test/replay.test.mjs incremental-graph/history-replay/test/preview.test.mjs` 验证生成失败、迟到、重试和快照不一致。待 Bridge 在真实对话结束时投递一次事件。 |
| 05 | [本机模型实测](../incremental-graph/history-replay/apple-model.md) 和 `node --test incremental-graph/history-replay/test/ai.test.mjs`。模型可用与不可用时依赖图相同，功能说明来源不同。 |
| 06、07 | `node incremental-graph/history-replay/demo.mjs` 桌面实测点选、切换、前侧背面、横移、拖拽、撤销。几何与遮挡断言见[预览测试](../incremental-graph/history-replay/test/preview.test.mjs)。 |
| 08 | `node incremental-graph/history-replay/export-pico.mjs` 导出增量图。[JVM 烟测](../incremental-graph/history-replay/BridgeSmoke.kt) 解析两份数据，尚未在宿主触发实际面板点击。 |
| 09 | [一分钟演示](../incremental-graph/history-replay/README.md#一分钟演示) 和 `node incremental-graph/history-replay/compare.mjs`。四模块实测同进程 20 轮中位增量 2.98 ms、全量 3.94 ms，图一致。 |

## P0　把一次改动可靠地同步到多张图

- [x] **01　找出现有更新入口。** 对照[项目说明](../README.md)和当前分支，记录一轮对话结束后，谁接收变更、谁更新知识图谱、谁生成 Archify 数据、谁通知前端。若 Bridge 或增量库尚未入库，先交付下方样例和对照测试，列出待接入的输入、输出与触发方式，避免另写一套服务。
- [x] **02　建立可重放的基线。** 把下方四模块样例做成自动测试。每个状态都用全量扫描作对照，比较模块 ID、带方向的边和权重。另加一份含 `vendor/`、构建产物和生成文件的样例，确认这些文件没有挤进业务功能树。
- [x] **03　验证增量和回滚。** 只改 A，删除旧边、增加新边，同时刷新 B 和 C 的入度。记录实际重新分析的文件、耗时及是否回退全量扫描。重复投递同一事件不产生重复边，D 的内容和标识保持稳定。撤销后与原始基线一致。
- [ ] **04　一次触发，多图同步。** 在对话轮次结束时自动更新一次。让功能树和依赖图共享同一份源快照，空间视图沿用相同模块 ID。用 `repository.snapshotId` 或等价映射核对来源。模拟一次生成失败和一次旧结果迟到，界面保留最近一组完整结果，重试后一起切换。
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

- [ ] **08　验证 Kotlin 端。** 先用[现有样例](../incremental-graph/PICO/data/architecture.example.json)核对组件、连接和选择回调，再接入四模块数据。[现有面板](../incremental-graph/PICO/README.md)提供 Compose 组件，空间窗口和三维场景需在宿主中验证。若点图元不可用，尝试低面数网格和线段，并复测点选与旋转。
- [x] **09　交付可复现演示。** 留下启动与测试命令、增量和全量的耗时与差异、约一分钟的演示。依次展示改动 A、自动更新、点选 C、旋转和撤销。分别注明桌面、模拟器、真机的实测结果。遇到闪退时附最小复现和脱敏日志，未测平台标为待验证。

交接时汇总通过项、失败项和待接入项。只提交可公开的合成样例及必要证据。静态 PICO 视觉工程的边界见[`incremental-graph/PICO/README.md`](../incremental-graph/PICO/README.md)。

## 讨论补充任务

以下条目来自 [12 月 16 日设计讨论](2026-12-16-design-notes.md)。它们单独跟踪，不计入上方四模块回放的 9 项验收。四项已在合成工程范围内验收。原任务 04 的对话宿主接入和 08 的 PICO 设备验收仍然待办。

- [x] **10　查找可复用的实现。** 从 [Archify 上游](https://github.com/tt-a1i/archify)及其公开 fork 查找增量解析、缓存失效和多图更新方案。记录检索范围，给出候选提交、许可证、可复现实验和采用或放弃的理由。没有找到合适实现时写明缺口。
- [x] **11　量出每一层的增量。** 对同一份合成工程分别做首次分析、只改 A、重复投递和撤销。逐轮对照读入的文件、发给模型的文件与输入量、模型调用次数、更新的图和耗时。逐步增加无关模块，检查模型输入是否跟着全仓增长。`incremental-graph/history-replay/compare.mjs` 单独比较分析耗时。
- [x] **12　按范围订阅多张图。** 同时打开四张图，至少包含一张全仓图和一张局部图。关闭一张后改动 A，验证只发布剩余三张，各自保留原范围、共享一次分析和同一快照版本。再改动局部范围外的 D，验证局部内容不变，其他视图可正常刷新。
- [x] **13　分别维护计划、实际和编辑状态。** 从设计意图建立有版本的计划图。用真实编辑事件标记进行中的模块，落盘后显示实际偏差。用 A 改为直连 C 的例子验证计划中的 A → B 保持不变，撤销后偏差消失。只有显式调整计划才更新计划版本。

### 补充验收记录 · 2026-12-17

| 条目 | 如何复核 | 结论 |
| --- | --- | --- |
| 10 | [上游和 fork 核查](archify-reuse.md) · `node incremental-graph/history-replay/check-upstream.mjs` | 复用已有提取和聚合逻辑。旧快照、缺少目标的局部解析和不支持的导入写法均有独立对照。 |
| 11 | [分层计量](../incremental-graph/history-replay/lab.md#逐轮计量) · `node incremental-graph/history-replay/measure.mjs` | 默认探针核验传输字节。[本机模型实测](../incremental-graph/history-replay/evidence/apple-model.jsonl)在 4、12、36 模块三档分别得到 3 次调用和 1,078 字节提示文本，模型没有报告 token 数。 |
| 12 | [工作台验收步骤](../incremental-graph/history-replay/lab.md#验收路径) · `node --test incremental-graph/history-replay/test/lab.test.mjs` | 关闭一张图后只发布三张，分析一次。D 的值改为 8 后，全仓图更新，关注 C 的局部图节点和边不变。 |
| 13 | [计划和编辑状态](../incremental-graph/history-replay/views.mjs) · [工作台接口](../incremental-graph/history-replay/lab.mjs) | 浏览器实测输入、取消、保存、模拟失败、重试和撤销。显式调整计划给出新版本，实际快照不变。计划历史随本次进程保存。 |

在仓库根目录执行 `node --test incremental-graph/history-replay/test/*.test.mjs` 运行完整回归。浏览器实测覆盖 390、768、1024 和 1440 像素窗口宽度。样例仅开放 A 的调用目标和 D 的返回值，未验证任意工程的自动语义归类。
