# AI 增量代码理解与递归功能架构（2026-12-18）

本页记录本次后端任务的设计、接口与实测证据：把功能架构图从“按目录规则静态分组”升级为
**真实模型驱动的增量代码理解**，并恢复 Archify 架构图的三项能力——**功能解释（`explanation`）**、
**源码证据（`sources` → HTML Passport 中的已验证引用）** 与 **逐层下钻（`drilldowns`）**：
功能域 → 模块 → 文件 → 函数。

## 1. 方案概述

| 能力 | 实现 | 说明 |
| --- | --- | --- |
| AI 增量代码理解 | `incremental-graph/src/lib/ai-understanding.mjs` | 每个模块一条记录（功能域 `domain`、标题 `title`、功能解释 `explanation`、关键函数 `keyFunctions`），按模块静态事实摘要缓存；只有事实变化或新增的模块才重新调用模型，未变模块复用缓存，不重复计费/计时 |
| 模型提供方 | `--ai-provider ollama`（本地模型，默认 `qwen2.5:1.5b`）、`--ai-provider command`（外部可执行文件：stdin JSON → stdout JSON）、`--ai-provider auto`（有 `--ai-command` 用命令，否则探测本地 ollama）、`off` | 模型输出做 JSON 与字段校验，`keyFunctions` 只保留模块中真实存在的函数名；模型不可用、超时或输出无效时明确记录失败，不缓存伪结果 |
| 递归功能架构 | `incremental-graph/src/lib/functional-architecture.mjs` | 用 AI 功能域 `L1 功能域 → L2 模块 → L3 文件 → L4 函数` 生成四级 Archify `architecture` 图；域与模块层带 AI 解释，文件与函数层是静态事实＋源码行号；每层组件都带下钻链接与源码证据 |
| 源码证据回填 | `incremental-graph/src/lib/repo-evidence.mjs` + Archify `repository-evidence` | 引用 `{path,line,end_line,label}` 先与当前 Git `HEAD` 校验（路径存在、行号在范围内），再交给 Archify 渲染器验证并写入 HTML 的 `archify-source-evidence-data`（Passport 展示并可点击打开来源）；未提交文件的引用会被丢弃而不是让渲染失败 |
| 不冒充 AI | `tag` / `meta.subtitle` / `explanation` 前缀 | 有 AI 记录 → `tag: "AI"` 与模型返回的解释；模型不可用 → `AI 理解不可用`＋`待 AI 理解` 标签；未启用 → `静态` / `静态结构（未启用 AI 理解）`。静态分组只是结构回退，文字上明确标注 |
| 兼容性 | 既有视图名、`/api/status`、`/api/views`、`/api/diagrams/*.json`、`/view/*.html`、SSE `/events`、MCP 17 工具与 Android/PICO 连接层全部保留 | 只做加法：`/api/status` 增加 `ai`、`functionalStats`；新增 `/api/understanding`、`/view/functional-architecture.<child>.html`、MCP `archify_understanding`；`celesketch-3d` 仍使用原来的静态架构图 |

### 运行时数据流

1. `IncrementalIndex` 完成一次增量索引（`source-index.mjs` / `CodeGraph` 解析改动文件）后，若配置了 AI 且本轮有变更（初始、文件改动或路径别名变化），在后台串行调度一次 `AiUnderstanding.refresh()`。
2. `refresh()` 为每个模块计算 `digest = sha256(文件路径 + 内容哈希 + 行数 + 顶层函数与行号 + 导入说明符)`；`digest` 与缓存记录一致 → 跳过（`unchanged`）；不一致且调用成功 → 覆盖记录并计数 `promptBytes`、模型调用次数、耗时。
3. AI 刷新结束后调用 `index.update([], { aiRefresh: true })` 重新生成 `functional-architecture` 与子图清单；内容变化才发布（不产生重复更新），并记录一条 `source: "ai-understanding"` 的历史事件；SSE `update` 事件让 Web/Android/PICO 正常刷新。
4. 模型不可用或某模块失败：保留旧记录（若有），`lastRun.failed` 与 `health.reason` 记录原因；架构图使用旧解释或回退到静态标签，依赖事实始终由静态分析提供、不受影响。

### 递归功能架构与 Archify 能力

- **`explanation`**：AI 模块记录拼成 `标题：解释 关键函数：a()、b()`（L1 功能域带有“AI 归纳（N 个模块）…”），写入组件 `explanation` 字段；Archify 架构模板在 Semantic Passport 中展示（`archify-explanations-data`）。
- **`sources`**：组件携带 1~3 条源码引用（`path` + 可选 `line`/`end_line`/`label`，如 `startEngine()`）；只保留能在 `HEAD` 校验通过的引用；当图内存在任何 `sources` 时写 `meta.repository = { url, revision }`，并在渲染器进程中以 `ARCHIFY_REPO_ROOT` 指向 Git 顶层目录，让 Archify `verifyRepositoryEvidence` 重新校验并输出 `archify-source-evidence-data`（`verified: true`）。分支工作区含未提交改动时，只丢失受影响文件的引用，渲染不会失败。
- **`drilldowns`**：每个有下钻目标的组件带 `drilldowns: [{ href: "functional-architecture.<kind>-<id>.html", label, diagram_type: "architecture" }]`；子图 `meta.parentHref` 指回父图（Archify 的返回按钮）。子图清单写入 `data/diagrams/functional-architecture.children.json`；首次请求 `/view/functional-architecture.<kind>-<id>.html` 时后端用 Archify 架构渲染器按需生成并缓存到 `data/views/children/`（按子图 digest 失效）。
- **规模预算**（保证 36 模块 / 960 文件的大仓库也能通过 Archify 布局校验）：功能域最多 10 个（超出保留最大的 9 个并合并为“其他领域”）；顶层跨域依赖取权重最高的 14 条；每模块展开最大的 16 个文件；每文件最多 12 个顶层函数；子图总预算 320 张，优先保证功能域与模块层可下钻；标签按显示宽度截断（CJK=2、ASCII=1）；静态回退按模块首段目录分组（短标签），不会生成超长“待归类 · 路径”标签。

### 接口

- CLI：`watch` / `build` 新增 `--ai`、`--ai-provider auto|ollama|command|off`、`--ai-model`、`--ai-endpoint`、`--ai-command`、`--ai-timeout-ms`、`--evidence-link-mode auto|web|local-only`。未加 `--ai` 或环境变量 `ARCHIFY_AI_PROVIDER` / `ARCHIFY_AI_COMMAND` 时保持原行为（无模型调用，`tokenCalls` 仍为 0，既有测试不变）。
- HTTP：`GET /api/understanding`（`aiStatus` + 逐模块 AI 记录）；`POST /api/understanding` `{ force?: boolean }`（手动触发一次刷新，等待完成返回摘要）；`GET /api/status` 增加 `ai` 与 `functionalStats`；`GET /view/functional-architecture.<child>.html` 按需渲染下钻子图。
- MCP：新增 `archify_understanding`（读取上述状态，可 `module` 过滤）；`archify_status` 的返回自动带上 `ai` 字段。
- 外部命令契约（`command` provider / 任意本地模型桥）：stdin 收到 `{ version: 1, system, modules: [{ id, prompt }] }`，stdout 返回 `{ results: [{ id, domain, title, explanation, keyFunctions, promptBytes? }] }`；单次超时由 `--ai-timeout-ms` 控制。
- Web：仪表盘头部新增 AI 状态徽标（`AI 理解 10/10 模块 · ollama · qwen2.5:1.5b` / `AI 理解不可用 · 静态结构` / `AI 理解未启用`），随 SSE 更新刷新。

## 2. 验证与实测

所有测试均在本机执行（macOS 26.5.2 arm64，Node v25.8.2，本地模型 ollama `qwen2.5:1.5b`，零云端上传）。
私有仓库只记录聚合指标，不含源码或模型返回原文。

### 2.1 自动化测试

```sh
cd incremental-graph
npm test          # 16 项通过（含新增 test/ai-architecture.test.mjs 3 项）
npm run test:e2e  # 实时监听端到端（$2）
```

- `test/ai-architecture.test.mjs`：用本地 `command` 测试桩（契约不变，非真实模型）验证
  （1）域→模块→文件→函数四级子图、drilldowns/parentHref、AI 解释与已验证源码证据进入 Archify HTML；
  （2）只改一个文件时模型只收到该模块 1 次请求（`unchanged` 保留缓存且不重新调用）；
  （3）模型不可用时回退为显式“静态/待 AI 理解”结构且依赖图不受影响。
- 顺带修复了重构后已失效的 e2e 断言（历史/仪表盘页已改用共享 `connection/archify-client.js` 的 `connectEvents()` 订阅 `/events?since=`）。

### 2.2 三个真实仓库交叉测试

脚本：`node scripts/ai-acceptance.mjs --label <name> --source <repo> --out <dir> [--link-mode local-only] --incremental <file>`。
每个仓库跑两轮模型：初始全量（逐模块 AI 理解）→ 改动一个文件 → 观察只重跑受影响模块 → 还原文件。

| 仓库 | 版本 | 源文件 | 模块 | AI 功能域 | 函数 | 子图（域/模块/文件） | 源码引用 | 初始索引 | 初始 AI（调用/提示字节） | 增量改动（重跑模块 / 调用 / 字节 / 总耗时） |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Archify | `tt-a1i/archify` @ `694919b` | 960 | 36 | 9（全部 AI） | 35,314 | 301（9/36/256） | 2,036 | 19.0 s | 101.2 s（36 次 / 97,947 B） | 1 个模块（`archify/renderers`）/ 1 次 / 3,987 B / 25.3 s（索引 19.0 s） |
| RepoSpace | `TiMoNavi/RepoSpace` @ `1bf97ed7` | 495 | 10 | 6（全部 AI） | 19,373 | 79（6/10/63） | 570 | 3.4 s | 23.4 s（10 次 / 27,680 B） | 1 个模块（`incremental-graph/src`）/ 1 次 / 3,968 B / 4.7 s（索引 1.3 s） |
| 地瓜黑客松（私有） | 私有仓库 @ `fb7e4c0`（`--link-mode local-only`） | 2 | 1 | 1（全部 AI） | 104 | 4（1/1/2） | 7 | 0.43 s | 2.85 s（1 次 / 2,477 B） | 1 个模块（`site`）/ 1 次 / 2,495 B / 3.0 s（索引 0.36 s） |

> 说明：上表为 2026-12-18 本机实测；初始 AI 时间为 36/10/1 次本地 1.5B 模型调用之和（每次约 1–4 s，首次加载更慢），
> 增量耗时包含索引更新 + 1 次本地模型调用 + 两张视图重渲染。模型不可用/断网场景由单测与降级用例覆盖。

每个仓库的顶层功能架构截图（由 `docs/ai-incremental-understanding.md` 同目录资产保存）：

![Archify 顶层功能架构：9 个 AI 功能域](assets/ai-architecture/archify-top.jpg)

复现同样效果的分步任务书见 [ai-agent-repro-prompt.md](ai-agent-repro-prompt.md)。

### 2.3 实际运行网页版

本机 watcher 以 `--ai` 启动（数据目录在 `/tmp/repospace-ai-accept/web-data`，与仓库分离）：

```sh
cd incremental-graph
node src/cli.mjs watch --source <RepoSpace 根目录> --flow flows/ai-architecture.json \
  --out /tmp/repospace-ai-accept/web-data --ai --ai-provider ollama --ai-model qwen2.5:1.5b \
  --port 4173 --ui-port 4174
# 另一个终端：用 playwright-core + 本机 Chrome 打开仪表盘并逐项检查
node scripts/web-check.mjs --ui http://127.0.0.1:4174 --api http://127.0.0.1:4173 \
  --out /tmp/repospace-ai-accept/web --source <RepoSpace 根目录> \
  --edit incremental-graph/src/lib/empty-view.mjs
```

`scripts/web-check.mjs` 打开 `http://127.0.0.1:4174/?view=functional-architecture` 后的实测结果：

| 检查项 | 实测结果 |
| --- | --- |
| 仪表盘 AI 徽标 | `AI 理解 10/10 模块 · ollama · qwen2.5:1.5b`（![dashboard](assets/ai-architecture/dashboard.jpg)） |
| 顶层功能架构图 | 6 个 AI 功能域（核心引擎 / 测试 / 代码分析 / 前端 / 界面视图 / checkout），副标题「AI 增量理解 10/10 个模块 · ollama · qwen2.5:1.5b」；6 个域节点均有 `explanation`、源码证据与下钻链接（`Archify.sourceEvidence.available() === true`） |
| 功能解释 | Alt+点击节点打开 Semantic Passport，点「解释」按钮显示 AI 归纳文字（![passport](assets/ai-architecture/passport-explanation.jpg)） |
| 源码证据 | Passport 列出已验证引用（如 `option() L19–24 ↗ incremental-graph/scripts/web-check.mjs`）；链接指向 GitHub 固定提交 `…/blob/9f19c238…/…#L19-L24` |
| 四级下钻 | 测试域 → 模块层（`incremental-graph/scripts`、`incremental-graph/test`，带「返回上一级」）→ 文件层（`web-check.mjs` 等 4 个文件）→ 函数层（`web-check.mjs` 的 12 个函数与 `frameByUrl() → sleep()` 1 次调用，![functions](assets/ai-architecture/drilldown-functions.jpg)）；每层保留解释/证据与父图返回 |
| 实时增量更新 | 修改 `incremental-graph/src/lib/empty-view.mjs`：仅 `incremental-graph/src` 被 AI 重算（requested=1，unchanged=9，calls=1，3,968 B，AI 2.8 s，5.4 s 后仪表盘可见更新）；还原文件后再重算该模块 1 次（1.56 s）；SSE 推送后 iframe 与徽标自动刷新 |
| 重启复用 | 重启 watcher 复用 `ai-understanding.json`：仅因期间提交改动了 2 个文件而重算 `incremental-graph/src` 1 次，其余 9 个模块 unchanged |

截图存于仓库 `docs/assets/ai-architecture/`（由上文脚本生成，未包含私有仓库内容）。

## 3. 已知边界

- 本机 ollama `qwen2.5:1.5b` 是 1.5B 小模型：解释基本可用，但功能域命名不够稳定（个别模块可能归到泛化或英文域名）；可切换更大模型（`--ai-model`）或外部命令。模型只看到模块级摘要与两段代码节选，不读取整仓。
- AI 理解停留在模块层（功能域 + 模块）；文件与函数层为静态事实（行号、复杂度、调用关系与源码证据）。没有对文件/函数做逐条模型解释。
- `sources` 只校验 `HEAD` 中存在的文件与行号范围；未提交的新文件或超出原行数的引用会被丢弃，直到提交后下次重建。
- 大仓库的规模预算（10 个域 / 14 条跨域边 / 16 文件 / 12 函数 / 320 子图）是演示呈现上限，不是分析上限：全部模块的 AI 记录与函数事实都保留在数据文件中。
- 私有仓库测试通过本地 ollama 完成，未上传任何源码；`evidence-link-mode=local-only` 不生成公开链接。

## 4. 与偏离引擎、理想架构合并后的规则

小模型（Ollama）只做一件事：给**没有人定义过**的模块写“所属领域、标题、解释、关键函数”。凡是需要判断力的输入，都交给宿主大模型（Claude Code / Copilot / Codex 里的那个 AI），不交给小模型：用户贴的 md、理想架构、TODO、新功能块的归类（`archify_classify_module`）。

- **命名优先级**：流程配置 `flows/*.json` > 理想架构 `.repospace/ideal/` > 宿主 AI 的归类 `features.json` > 小模型 > 静态目录分组。方框里的名字、解释、领域都按这个顺序取。
- **被用户架构认领的模块不再发给小模型**：`/api/understanding` 的 `lastRun.skipped` 列出它们。小模型的产出作为最后一层回流给星云等按功能命名的视图，不会盖过上面几层。
- **功能域 id 固定**：一个域的 id 来自“键”而不是名字。理想架构的域用用户写的名字作键；小模型的域在 `ai-understanding.json` 的 `domains` 里持久化——模块沿用原来的键，换个说法的新名字（“核心引擎”→“引擎核心”）并入已有的键，显示名取多数模块的写法。红色、时间轴、冻结的格子、下钻链接都挂在这个 id 上。
- **红色逐层生效**：每层子图（功能域 / 模块 / 文件）旁带一份“范围清单”（`functional-architecture.children.json` 里的 `scope`），记录每个方框对应哪些模块、哪些文件。着色读它，不靠标签。函数层不着色。
- **已知边界**：1.5B 模型会把已有域名抄给每个模块，所以不在提示里列出已有域，改为事后在代码里并入相近的域名。这条没有在真实 Ollama 上验证。
