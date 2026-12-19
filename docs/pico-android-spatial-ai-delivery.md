# RepoSpace / PICO 专职执行交付报告（2026-12-18）

> 分支：`feat/pico-android-spatial-ai`（从最新 `main` `891663b6` 切出；不修改 `main`，不改动队友已有逻辑，仅新增与局部修复）。
> 说明：来信指定的执行包 `/Users/lvzhiyuan/Documents/CodeX_agent/Pensonagent/work/pico-1218-0806/RepoSpace-PICO-执行包-20261218/00-项目说明与启动Prompt.md` 及 01~04 任务文件在本机与 GitHub 均不存在（已做路径检查、全盘查找与仓库检索，见 §7）。本报告按来信明确的四个重点阶段推进并记录：**01 Android Kotlin 视觉优化 → 02 PICO 空间界面迁移 → 03 本地小模型 Skill 工程化 → 04 复杂任务执行能力提升**。

## 0. 一页结果

| 阶段 | 交付 | 验证 | 提交 |
| --- | --- | --- | --- |
| 01 Android Kotlin 视觉优化 | 深色空间工作台主题（默认深色）+ 品牌顶栏/视图栏、功能架构 AI 理解视图（AI 标签、解释预览、点选详情面板与源码证据、双指缩放/拖动/重置视角、自适应 4/6 域与窄屏布局）、内置真实 AI 结果资产 | `:app:testDebugUnitTest`（5/5）+ `:app:assembleDebug`；模拟器 before/after 截图 | `383b2e17` |
| 02 PICO 空间界面迁移 | PICO 2D 面板接入同一份 AI 理解数据（AI 徽标、标签、解释、点选详情卡、源码证据）、6 域布局、默认容器改为平面 1280×720（修复容器锚点 id 使多窗口真正排布）、2D 面板轮询 4173 后端（不可达回退内置资产）、3D 工作台按需开启 | `:app:assembleDebug` + `:app:testDebugUnitTest`（4/4）；PICO 模拟器 `--spatial` 截图 | `bf7f50e2` |
| 03 本地小模型 Skill 工程化 | `.agents/skills/repospace-local-model/SKILL.md` + `src/lib/small-model-agent.mjs` + `scripts/local-model-agent.mjs` + 7 个契约测试 | 真实 Ollama `qwen2.5:1.5b`：CLI 实跑通过；评测 harness 生成报告 | 见 §5 |
| 04 复杂任务执行能力提升 | 单任务路由 → 证据装配（静态诊断/理解缓存/入口阅读证据/可引用白名单）→ JSON Schema 约束解码 → 严格校验 → 最多 1 次修复；计划新建文件仅允许落在已有模块目录 | `docs/small-model-eval.md`：同一模型同一证据，baseline 57% → engineered 100%（7/7） | 见 §5 |

**交付物位置**

- 实现代码：本分支提交（`git log --oneline 891663b6..HEAD`）。
- APK：`deliverables/android/repospace-codegraph-android-debug.apk`（约 13.4 MB）、`deliverables/pico/codegraphvolumetric-debug.apk`（约 35.1 MB）——位于工作区 `deliverables/`（未纳入 Git 版本库）。
- 测试报告：本文档 §2–§5（各阶段验证命令与结果）。
- 视觉效果对比：`docs/assets/android-visual/`（before 3 张 + after 4 张）、`docs/assets/pico-spatial/`（before 1 张 + after 3 张）。
- 小模型能力提升评测：`docs/small-model-eval.md` + `docs/small-model-eval.json`。
- 比赛演示方案：`docs/competition-demo-plan.md`。

---

## 1. 阶段 01 — Android Kotlin 视觉优化

**方向**：把原本偏“功能原型”的默认浅色界面，升级为可上镜的 RepoSpace 深色空间工作台；同时把后端已完成的 AI 增量理解（`tag` / `explanation` / `sources` / `drilldowns`）真正呈现在 Android 端。

**改动**（`incremental-graph/frontends/android/`）

- `MainActivity.kt`
  - 默认深色主题（可切日间）；重写 dark/light `colorScheme`（深空底 `#0B0D16`、面板 `#11131F/#151827/#1C2033`、紫青强调色）。
  - 自定义品牌顶栏：`RS` 渐变徽标、**RepoSpace 代码图谱**、状态圆点（绿=实时同步 / 琥珀=加载 / 灰=离线）、“日间/夜间”与“刷新/重试后端”胶囊按钮。
  - 视图栏/窄屏 chips 重做：分类色点、「功能架构」作为首屏 hero 与默认选中项（`orderDiagrams`）、每项带类型副标题（2D · 功能架构 / 3D · 空间工作台 等）。
  - `DiagramPanel` 增加描边与阴影；`AndroidManifest.xml` 应用名改为「RepoSpace 代码图谱」。
- `visualization/ArchitectureGraph.kt`（新增）
  - 头部：标题、AI 统计副标题（`AI 增量理解 10/10 个模块 · ollama · qwen2.5:1.5b`）、`AI 理解 N/M` / `静态结构` 徽标。
  - 自适应布局：窄屏 2 列网格；宽屏 1~6 域手工布局（6 域为 3×2 网格）+ 7 域以上行列网格；卡片宽度随可用宽度收缩，修复旧版窄屏下卡片超出画布的问题。
  - 节点卡：色条渐变、AI/静态/待 AI 理解标签徽章（`AiTagBadge`）、模块规模、2 行 AI 解释预览、选中放大/抬升、错峰入场动画。
  - 连线：按源节点配色、二次曲线、箭头、标签胶囊（“N 次导入”）、选中相关连线高亮并加光晕、无关连线与节点淡化。
  - 交互：双指缩放（1×–2.8×）与拖动（自动限幅）、右上角「重置视角 · 1.2×」。
  - 详情面板（`AnimatedVisibility`）：完整 AI 解释、源码证据 chips（`文件:行[-行] · 标签`，可横向滚动）、来源数与直接关系数、下钻标签（`下钻 · 核心引擎 · 模块`）、收起按钮。
- `visualization/DiagramData.kt`：`ArchitectureComponent` 增加 `tag/explanation/sources/drilldown`，新增 `ArchitectureSource`、`ArchitectureDrilldown`；`DiagramJsonDecoder` 解码 `sources[]`、`drilldowns[0]`（行号仅接受正整数）。
- `visualization/PlanarDiagrams.kt`：移除旧的私有 `ArchitectureGraphView` 与仅 5 节点可用的 `architecturePosition`，调度到新视图。
- `app/src/main/assets/diagrams/functional-architecture.json`：替换为**真实模型输出**（Ollama `qwen2.5:1.5b` 对 RepoSpace 公开仓库的 10/10 模块理解结果：6 个功能域、全部带 `AI` 标签与解释、带经 git HEAD 校验的源码证据与下钻链接），离线预览即可展示 AI 能力。
- 测试 `SharedClientAndVisualizationTest.kt`（3 → 5）：新增 `decoderReadsAiUnderstandingPassportForFunctionalArchitecture`（字段/行号/下钻/回退）、`bundledFunctionalArchitectureCarriesAiExplanationsAndEvidence`（内置资产契约）。

**验证**

- `./gradlew :app:testDebugUnitTest :app:assembleDebug` → `BUILD SUCCESSFUL`；JUnit 报告 `tests=5 failures=0 errors=0`。
- 安装到运行中的 PICO Emulator 6.3.1（Android 16，2160×2158，2D 应用窗口）实机截图：
  - before：`docs/assets/android-visual/before-01-architecture-light.png`（旧版浅色「架构图」，5 模块、`Backend` 通用卡片、左侧卡片被裁切）、`before-02-dependency-atlas-light.png`、`before-03-architecture-dark.png`（旧版夜间）。
  - after：`after-01-function-architecture-dark.png`（深色默认、AI 徽标 6/6、6 域 AI 卡片）、`after-02-detail-panel-dark.png`（点选「核心引擎」后的解释/源码证据/下钻详情卡）、`after-03-dependency-atlas-dark.png`（其他视图统一深色皮肤）、`after-04-function-architecture-light.png`（日间主题）。
- 交互通过 `pico-cli interact query/perform` 按语义节点点击验证（切换视图、点选卡片、收起、切换日间），截图与语义节点一一对应。

**限制**：模拟器上 Android 应用以窄窗口运行（触发窄屏 2 列布局）；宽屏（≥900dp）侧栏布局已编译通过并实现，但本次没有真实 Android 平板可实拍。双指缩放手势与动画有代码实现，静态截图无法体现动态过程。

---

## 2. 阶段 02 — PICO 空间界面迁移

**起点问题**（在 PICO Emulator 6.3.1 上实测发现）

1. `frontends/pico` 的 `HOME_CONTAINER_ID = "CodeGraphHome"` 与 `AndroidManifest.xml` 中默认容器 id（`pico.spatial.windowcontainer.id = CodeGraphVolume`）不一致，`Placement.left/right/bottom` 全部退化为 `Placement.none()`，启动后**只看到 3D 立体卷，两个 2D 侧窗与主 2D 窗口没有排布出来**（`docs/assets/pico-spatial/before-01-windows-unplaced.png`）。
2. 默认容器（LaunchActivity）沿用模板的 Volumetric 配置（`style=2`、`960x960x960`、`materialbackground=0`、`resizetype=0`），与 `Main.kt` 把它当“2D 主窗口”的用法不一致。
3. PICO 2D 架构视图未消费 AI 理解字段（无标签、无解释、无证据），布局仅对 5 节点特判，其余沿圆周摆放。
4. 打开 volumetric 工作台后，PICO OS 会把 2D 窗口整体淡化（像素采样：无工作台时主窗口空白区 `(246,246,251)`=不透明；打开工作台后变为 `(206,206,210)` 的玻璃混合态）——导致默认自动打开 3D 工作台时整屏发灰。

**改动**（`incremental-graph/frontends/pico/`）

- `Main.kt`
  - `HOME_CONTAINER_ID = "CodeGraphVolume"`（附注释说明 `ContainerProxy.id` 就是 manifest/DSL 容器名）。
  - 自动打开 `CodeGraphFileTree`（左）与 `CodeGraphSequence`（右）；**3D 工作台改为按需打开**（保留 `CodeGraphWorkbench` 容器注册），原因见上；启动即可得到清晰的三窗口空间工作台。
  - `DiagramSurface(diagramId, assetName)`：先显示内置资产，随后每 6 秒尝试 `PicoDiagramRepository.tryFetchLiveDiagram(diagramId)`，后端可达时用实时 JSON 替换（与 `HomeVolume` 的实时同步一致，不可达自动回退）。
- `AndroidManifest.xml`（LaunchActivity 容器元数据）：`style 2→1`（Planar）、`defaultsize 960x960x960→1280x720`、`resizetype 0→2`、`materialbackground 0→1`。
- `visualization/planar2d/DiagramData.kt`：与 Android 一致的 AI 字段解码（`tag/explanation/sources/drilldown`）。
- `visualization/planar2d/PlanarDiagrams.kt`
  - `PlanarDiagramView` 增加不透明浅色底板（`#F6F6FC`），避免 PICO 磨砂窗口材质吞掉文字对比度；文件树/时序窗口同步受益。
  - `ArchitectureGraphView` 重写：副标题显示 AI 统计、`AI 理解 N/M` 徽标、**`3D 工作台` 按钮**（`LocalSpatialNavigator.openWindowContainer("CodeGraphWorkbench")`）、AI 标签徽章、解释预览、6 域 3×2 布局与 1/2/3/4/5 节点布局、选中高亮 + 相关连线加粗/无关连线淡化、底部详情卡（完整解释、源码证据 chips、来源/关系数、下钻、收起）、`detectSpatialTapGesture` 点选与收起。
  - 浅色主题适配（选中卡片、详情卡、徽标颜色）。
- `app/src/main/assets/diagrams/functional-architecture.json`：替换为同一份真实 AI 输出（6 域）。
- 测试 `ExampleUnitTest.kt`（3 → 4）：新增 `functionalArchitectureAsset_carriesAiUnderstandingPassport`（AI 标签/解释/源码证据/下钻/副标题）。

**验证**

- `./gradlew :app:assembleDebug :app:testDebugUnitTest` → `BUILD SUCCESSFUL`；JUnit `tests=4 failures=0 errors=0`。
- PICO Emulator 6.3.1（AVD `repospace`）：
  - `pico-cli app install` + `pico-cli app launch com.example.codegraphvolumetric.p4c71ae29`；
  - `pico-cli capture screenshot --spatial --size 1920x1080`（普通 `adb screencap` 会丢失空间图层，已改用 `--spatial`）；
  - 截图：`docs/assets/pico-spatial/after-01-spatial-workspace.png`（三窗口：左「源码目录概览」、中「功能架构 · RepoSpace」、右「Archify 渲染构图」）、`after-02-functional-architecture-closeup.png`（3840×2160 采集后裁切放大的主窗口）、`after-03-with-3d-workbench-open.png`（打开 3D 工作台后的空间态，2D 窗口被 PICO OS 淡化，作为对比留存）。
- 语义树 `pico-cli interact query` 可枚举 73 个控件（文件树、调用时序、3D 工作台的标签页与按钮）。

**限制**

- PICO `interact query` 暴露的语义节点不包含默认主窗口内的功能域卡片，因此 PICO 端“点选卡片 → 详情卡”的交互未能在模拟器上自动化点击验证（手势使用 SDK 的 `detectSpatialTapGesture`，编译通过；Android 端同一数据/同一交互已验证）。
- 实时轮询后端（4173）在 PICO 模拟器会话中未现场联调（演示时可 `adb reverse tcp:4173 tcp:4173` 验证）；当前截图证据为内置的真实 AI 结果资产。
- 打开 3D 工作台后 2D 窗口淡化是 PICO OS 6.3.1 模拟器的行为（关闭工作台不可恢复，需重新从头部按钮打开）；已通过“按需打开”避免影响默认观感。

---

## 3. 阶段 03 — 本地小模型 Skill 工程化

**目标**：让 1–3B 本地模型（默认 Ollama `qwen2.5:1.5b`）在 RepoSpace 上稳定完成三类架构任务：模块归类、架构问答、小步计划。大模型/改代码/画图仍走 `archify-live` Skill 与 MCP 工具，二者分工写入 Skill。

**交付**

- `incremental-graph/.agents/skills/repospace-local-model/SKILL.md`
  - 三条铁律（一次一任务 / 只依据证据与可引用路径 / 只输出 JSON、失败最多修复 1 次）。
  - 直接可运行的 CLI 命令与参数；三份输出契约表；证据来源与长度上限；运行时五步；评测与回归命令；失败排查表。
- `incremental-graph/src/lib/small-model-agent.mjs`（新增，约 600 行）
  - `createOllamaClient`：`/api/chat` 的 `format` 直接传 `OUTPUT_SCHEMAS[kind]`（JSON Schema 约束解码）；服务端拒绝 schema 时自动退回 `format:'json'`；`temperature:0, num_ctx:8192, num_predict:640`。
  - `createCommandClient`：stdin `{version,system,prompt,schema}` → stdout `{content}` 的命令契约，用于测试桩或替代模型。
  - `routeTask`：显式 `kind` 优先；否则确定性关键词路由（归类→classify，计划/重构/修复→plan，其余→question）。
  - `prepareAgentTask`：确定性证据装配 + 校验器 + 后置检查（见 §4）。
  - `runAgentTask`：调用 → 解析 → 校验 → 最多 `maxRepair`（默认 1）次修复 → 返回 `{ok, kind, request, meta, result, errors, attempts[], usage{calls,repairCalls,promptBytes}, verification{grounded,checks[]}, model, elapsedMs}`；模型/格式失败绝不抛异常、绝不编造 `result`（失败时 `ok:false, result:null`）。
- `incremental-graph/scripts/local-model-agent.mjs`：CLI 包装（`--source/--kind/--request/--module/--entry/--symbol/--model/--endpoint/--command/--data/--max-repair/--json`）；自动复用 `dataRoot/ai-understanding.json` 作为理解缓存证据。
- `incremental-graph/scripts/small-model-eval.mjs`：合成 fixture（4 模块 6 文件，公开、无私有代码）+ 7 个带确定性评分标准的任务；同模型同证据对比 baseline 与 engineered；输出 JSON + Markdown。
- `incremental-graph/src/lib/ai-understanding.mjs`：仅导出 `validateModuleResult`（原私有 `validateResult` 改名导出，供 classify 任务复用，行为不变）。
- 测试 `incremental-graph/test/small-model-agent.test.mjs`（7 个用例，`node --test` 全部通过）。

**命令行实跑**（真实 Ollama `qwen2.5:1.5b`，RepoSpace 仓库自身，最终代码）：

```bash
cd incremental-graph
node scripts/local-model-agent.mjs --source . \
  --request "增量索引如何判断哪些模块需要重新生成？" \
  --entry src/lib/incremental-index.mjs --data /tmp/repospace-local-model-agent-smoke
```

结果：`question · 成功 · 1 次调用（修复 0） · 4715 字符 · 4505 ms`
`answer`: “增量索引通过文件哈希判断哪些模块需要重新生成，仅重算受影响模块。”；`citations`: `src/lib/incremental-index.mjs`；`confidence`: `high`；3 项校验全部 ✓。

---

## 4. 阶段 04 — 复杂任务执行能力提升

**为什么 1.5B 模型直接做复杂任务会失败**：证据过长会漏约束；自由 JSON 提示容易结构漂移、编造路径/函数；多步任务缺少“验证—修复”闭环。为此把一次请求拆成有边界的流水线（`small-model-agent.mjs`）：

1. **路由**：一次只做 `classify` / `question` / `plan` 之一。
2. **证据装配（确定性、0 额外 Token）**
   - `explainArchitecture(graph)` 静态诊断：一句话结论 + 规模最大的 4 个模块；
   - `ai-understanding.json`（或注入的 `records`）模块功能理解缓存（最多 12 条、每条截断）；
   - `buildEntryQuestion` 入口阅读证据：入口规模、函数（带 `→调用` 线索）、调用方、依赖、相邻文件函数索引、最多 16 行节选；
   - **可引用路径白名单**：按模块规模挑选 ≤44 条（入口优先），相邻文件补入后上限 56。
   - 每段独立截断（提示整体 ≤ ~5.2K 字符，实测平均 704 字符）。
3. **Schema 约束解码**：`classify` / `question` / `plan` 各一份扁平 JSON Schema 随请求发给 Ollama。
4. **严格校验**
   - `classify`：域名非空且不含 `/`；解释长度；`keyFunctions` 必须逐个来自该模块真实函数（不存在的函数名回传为错误）；至少 1 个关键函数。
   - `question`：`answer` 长度；`citations` 1–3 条且 `path` 必须逐字 ∈ 白名单；`line` 仅接受正整数且不超过文件行数；`confidence ∈ {high,medium,low}`。
   - `plan`：2–4 步，每步 `title/detail/files`；文件必须已存在于白名单，**或**是位于已有模块目录下的新文件路径（正则限制扩展名，禁止 `..` 路径穿越）——这样“拆出独立模块”类计划可以提出新文件，但仍受模块目录约束。
   - 生成后附 `checks[]`（可审计的布尔检查项）。
5. **修复回合**：把原证据 + 上一次输出片段（≤300 字符）+ 逐条错误喂回模型，要求重新输出完整 JSON；默认最多 1 次；仍失败则 `ok:false, result:null` 并保留 `attempts[].errors`。
6. **可追溯**：每次调用记录错误、提示字符数、输出片段与耗时；可恢复、可对比、可写测试。

**评测结果**（`docs/small-model-eval.md`，模型 `ollama/qwen2.5:1.5b`，合成 fixture commit `923ea2af3c`，7 任务 = 2 归类 + 3 问答 + 2 计划）

| 指标 | baseline（同一份证据、单次自由 JSON 提示） | engineered（Skill 运行时） |
| --- | --- | --- |
| 可解析 JSON | 100% | 100% |
| 结构合法 | 57% | **100%** |
| 证据可溯源（引用/文件/函数存在） | 100% | 100% |
| 答案命中要点 | 100% | 100% |
| **结构 + 溯源 + 要点全部通过** | **57%（4/7）** | **100%（7/7）** |
| 模型调用次数 | 7 | 9（其中修复 2） |
| 平均耗时 / 任务 | 1283 ms | 3335 ms |
| 平均提示字符数 | 863 | **704** |

- 失败样本：baseline 在 `classify-auth`（缺字段）与两个 plan 任务（`summary/steps/files` 结构不完整）失败；engineered 通过 Schema 约束 + 修复回合全部通过。
- 迭代过程（诚实记录）：首轮 engineered 仅 71%（43%→71%），暴露两处真实问题——① 证据缺函数调用/相邻文件函数索引，导致问答只能猜函数名；② “把优惠券校验独立出来”的计划被“文件必须已存在”的规则误杀。修复（补入口证据线索、为问答提供入口证据、允许已有模块目录下的新文件并补测试）后达到 100%。
- 代价：修复回合仅在需要时触发（7 个任务共 2 次），触发时延迟明显上升（如 `plan-coupon-extract` 2 次调用 14.2 s）。

**契约测试**（`test/small-model-agent.test.mjs`，使用 `--command` 桩，不依赖 Ollama）：路由；引文白名单命中与编造引文修复；持续编造时明确失败且 `result=null`；非 JSON 修复；归类剔除不存在函数并修复；`prepareAgentTask` 白名单/入口自动识别/校验；计划新文件规则（已有模块内允许、模块外拒绝、`..` 拒绝）。`node --test test/small-model-agent.test.mjs` → **7 pass / 0 fail**。

---

## 5. 提交记录（本分支）

| 提交 | 内容 |
| --- | --- |
| `383b2e17` | 阶段 01：Android 视觉优化 + 功能架构 AI 理解护照 + 截图 |
| `bf7f50e2` | 阶段 02：PICO 空间多窗口迁移 + AI 理解护照 + 截图 |
| 见 `git log` | 阶段 03/04：小模型 Skill、运行时、CLI、评测 harness、测试、`docs/small-model-eval.*` |
| 见 `git log` | 文档：交付报告、演示方案、文档索引更新 |

## 6. 回归测试（如实记录）

- **后端全量** `cd incremental-graph && npm test`：共 81 个测试。与 Gradle 首次编译并行的一次运行 78 通过 / 3 失败：
  - `celesketch-pipeline.test.mjs`：依赖 `frontends/web/celesketch-dist` 构建产物，本机新克隆中不存在（属队友本地产物、未入库的既有环境问题，与本次改动无关）；
  - `mcp-server.test.mjs`、`turn-and-split-architecture.test.mjs`：并发负载下 watcher 启动超时，**单独复跑均通过**（1/1 与 2/2）。
  - 空闲机器复跑时 `p0-workspace-drift-proposals-kotlin.test.mjs` 出现一次挂起（其 watcher 健康但测试进程未退出），终止后**单独复跑 5/5 通过**（1.2s）。
- **本次直接相关**：`node --test test/ai-architecture.test.mjs test/small-model-agent.test.mjs` → **9/9 通过**（ai-architecture 原有 3 个测试无回归 + small-model-agent 新增 7 个测试）。
- **Android**：`./gradlew :app:testDebugUnitTest :app:assembleDebug` → `tests=5 failures=0 errors=0`，APK 构建成功。
- **PICO**：`./gradlew :app:assembleDebug :app:testDebugUnitTest` → `tests=4 failures=0 errors=0`，APK 构建成功。
- **小模型评测**：`node scripts/small-model-eval.mjs`（真实 Ollama `qwen2.5:1.5b`）→ baseline 57% / engineered 100%，报告见 `docs/small-model-eval.md`。

## 7. 关于缺失的执行包与工作边界

- 尝试读取：`/Users/lvzhiyuan/Documents/CodeX_agent/Pensonagent/work/pico-1218-0806/RepoSpace-PICO-执行包-20261218/00-项目说明与启动Prompt.md`（及 01~04 关联文件）→ `No such file or directory`；本机 `find` / `mdfind`、`/Users/minilyu/Pensonagent/work`、GitHub 仓库（代码与文档搜索）均未找到该执行包。按来信列出的四个重点阶段直接执行并在本报告记录。
- 未修改 `main`；全部提交位于独立分支 `feat/pico-android-spatial-ai`；未触碰队友的 Web/后端/3D 代码路径（仅对 `ai-understanding.mjs` 做了一处向后兼容的导出）。
- 仅使用公开合成数据与公开的 RepoSpace 仓库；未接触私有仓库；所有模型调用为本机 Ollama `qwen2.5:1.5b`。

## 8. 已知限制与后续建议

1. **执行包缺失**：若 01~04 任务书后续提供，需要按其验收条目复核本交付（尤其是验收阈值、命名与交付路径）。
2. **Android 宽屏布局**未在真实平板/大屏窗口实拍（模拟器仅窄窗口）；建议真机补 1 张宽屏截图。
3. **PICO 交互**：默认主窗口的卡片未暴露到 `pico-cli interact` 语义树，点选详情卡未在模拟器自动化验证；PICO 端实时轮询后端未在模拟器联调（需 `adb reverse`）。
4. **PICO 3D 工作台**：打开 volumetric 容器会让 PICO OS 淡化 2D 窗口，因此默认不自动打开，改为头部 `3D 工作台` 按钮按需开启。
5. **小模型**：修复回合会增加延迟；`classify-billing` 与 `plan-coupon-extract` 各触发 1 次修复。评测基于合成 fixture（7 任务），真实仓库复杂问答的准确率还需更大样本。
6. **后端回归**：`celesketch-pipeline.test.mjs` 依赖 `frontends/web/celesketch-dist` 构建产物，本机新克隆中不存在（队友本地产物，未入库），属既有环境问题。

## 9. CI（vibelab）APK 构建失败修复记录

**报错**：`APK 编译失败(exit=6): [build-apk] 工程无 gradlew,使用系统 gradle /opt/gradle/bin/gradle … Directory '/home/jenkins/agent/workspace/vibelab-android-build' does not contain a Gradle build.`

**原因**：构建机把提交工程拷到工作目录根后，直接在**根目录**执行 `gradle assembleRelease`；而本仓库根目录没有 Gradle 构建文件（Android 工程在 `incremental-graph/frontends/android/` 子目录），也没有根级 `gradlew`，因此 Gradle 判定“不是 Gradle 构建”。第二个隐患：构建机回退使用系统 Gradle **8.11.1**，而原 AGP **8.13.2** 最低要求 Gradle 8.13，即使根目录补上 settings 也会在下一轮报 `Minimum supported Gradle version is 8.13`。

**修复**：

- 新增根级 `settings.gradle.kts`（`include(":app")`，`project(":app").projectDir = file("incremental-graph/frontends/android/app")`，并 `versionCatalogs` 复用 Android 子工程的 `libs.versions.toml`）、根级 `build.gradle.kts`、`gradle.properties`、`.gitignore`。
- `incremental-graph/frontends/android/gradle/libs.versions.toml`：AGP `8.13.2 → 8.10.1`（官方兼容 Gradle ≥ 8.11.1，同时兼容本地 Wrapper 8.13）。
- 不改动 Android 子工程自身结构（`cd frontends/android && ./gradlew` 仍可用）。

**验证**：

- 复刻 CI 命令（系统 Gradle 8.11.1，仓库根目录）：`gradle --no-daemon assembleRelease --no-parallel --max-workers=2 --no-configuration-cache -x lintVitalRelease` → `BUILD SUCCESSFUL in 1m 11s`，产出 `incremental-graph/frontends/android/app/build/outputs/apk/release/app-release-unsigned.apk`（约 9.3 MB）。
- 根目录用 Gradle 8.13 构建 `:app:assembleRelease` → `BUILD SUCCESSFUL`。
- Android 子工程 `./gradlew :app:testDebugUnitTest :app:assembleDebug` → `BUILD SUCCESSFUL`（单测 5/5）。
- 局限：无法在本机运行 vibelab 的 `vibelab-versioncode.init.gradle` 注入脚本；若该脚本假定“单工程根项目就是 Android 应用插件”，可能与 `:app` 子工程形式不兼容（届时可在 `settings.gradle.kts` 方案与“提交 Android 子目录为工程根”之间切换，具体以平台实际报错为准）。
