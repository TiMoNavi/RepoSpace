# Archify 增量代码图

这是一个在本机运行的实验项目，用一份代码索引生成四个交互视图。默认分析本目录下的 `vendor/archify` 副本。修改同级的原始 Archify 仓库、尚未保存的编辑器缓冲区或 Codex 对话本身都不会触发更新。

## 运行

在本目录使用 Node.js 20 或更高版本。Archify 渲染器和 TypeScript 解析器已在副本中。

```powershell
npm start
```

等待终端输出 `Watch ready`，打开 [本地仪表盘](http://127.0.0.1:4173/)。在启动服务的终端按 Ctrl+C 可停止监听。单独打开生成的 HTML 只会看到快照。使用其他源码目录时要配套调整流程配置和输出目录，例如用内置的结账示例运行独立实例，并通过 `--ui-port` 将后端 API 与前端 UI 拆分为独立网络端口（通过 `--host 0.0.0.0` 可供局域网内的 PICO 头显或原生客户端直连后端数据与 SSE 端口）：

```powershell
node src/cli.mjs watch --source ./fixtures/checkout-app --flow ./flows/checkout.json --out ./data-checkout --host 0.0.0.0 --port 4173 --ui-port 4174 --sync-mode hybrid
```

## 四个视图共用的索引

1. 首次启动枚举文件并解析 JS/TS。重启会枚举目录，按文件大小和修改时间复用磁盘缓存。文件清单、流程范围、各图摘要和最近一次更新记录在 `data/state.json`，解析结果保存在 `data/facts/`。
2. 运行中通过 Node.js 的 `fs.watch` 监听落盘事件，合并约 180 毫秒内的连续修改。普通文件事件只读候选源码并比较 SHA-256。目录事件可能重新枚举子树，根目录事件缺少文件名时可能全量核对。
3. 内容变化的 JS/TS 文件用 TypeScript 语法树解析一次。共享的 `CodeGraph` 维护导入关系、反向引用和模块统计。增删文件时会重新解析相关调用方的导入指向，无需重新读这些调用方的源码。
4. 按变更影响计算候选图，输出摘要相同则跳过发布。Archify 为有变化的视图生成完整 HTML，仪表盘通过 SSE 收到更新。查看 `lastUpdate` 中的 `sourceReads`、`parsed`、`flowChecked`、`rendered` 和 `elapsedMs` 可核对本批工作。

| 视图 | 数据与触发条件 |
| --- | --- |
| 3D 依赖图 | 可解析的本地导入、文件和函数统计。相关事实改变时从内存中重新组装全图。 |
| 功能架构图 | 按目录模块及 `flows/archify-render.json` 的 `features` 路径规则分组，展示文件数、行数和跨组导入。 |
| 源码目录概览 | 根据 `treeFiles` 里的路径生成。新增、删除、移动和目录图格式升级会重新计算概览。只改已有文件内容不会重画目录。 |
| 局部时序图 | 流程配置包含手写步骤和 `trace` 静态调用。仅在流程配置、范围内文件或相关导入指向发生变化时重新检查。 |

[Archify 树图说明](vendor/archify/renderers/tree/README.md)规定每个节点通过 `parent` 指向父节点。[原版仓库示例](vendor/archify/examples/archify-repository.tree.json)精选 31 个节点。初始折叠只隐藏已布局好的子节点，无法缩短整张画布。本项目只向概览渲染器提供精选节点，同时保留全部已索引路径。目录计数包含后代文件，折叠按钮上的数字只统计图内隐藏节点。忽略列表见 `src/lib/source-index.mjs` 的 `IGNORED`，包括依赖、构建产物和嵌套的 vendor 目录。空目录没有文件记录。

## 图表历史

历史记录和回放属于实时监听服务。后端由 `src/lib/diagram-history.mjs` 保存，`src/cli.mjs` 提供历史查询、快照渲染和实时事件流，`src/history.html` 提供按图分轨、逐步浏览和播放。图表实际变化时，服务会保存变化前后的压缩 JSON 快照和增删改摘要。一个源码变更触发的内置图与局部追踪图会合并为同一时间点，后续合并也会发出新游标。

`GET /api/history` 返回最近历史和当前游标，增加 `after=<游标>` 可只取后续记录。`/events` 通过 SSE 推送 `history` 事件，连接时按查询游标补发遗漏记录，断线重连时使用 `Last-Event-ID` 追赶。主仪表盘和回放页面都订阅这条服务事件流，只追加或替换发生变化的时间点，不轮询整份历史。每张图有独立时间轴，历史页可打开单次变化前后的交互图，并查看结构差异。回放是只读查看，不会回滚项目文件或覆盖当前图表。

快照以内容哈希去重，默认在初始化时自动写入永不淘汰的 `#0 初始基线`（`baseline.json`），常规演化历史默认保留最多 10,000 条事件（上限约 2 GB 压缩快照），并支持 `pinned: true` 里程碑置顶保护（理想规划蓝图首次发布时默认自动置顶），确保从项目起点到当前的演化全过程可完整回放。数据保存在 `data/history/`，记录图表结构差异及可选的 AI 对话轮次（Turn）元数据（`turnId`、`windowId`、`agent`、`summary`），不保存源代码全文。`history-replay/` 保留早期独立样例，用于验证合成代码变更与图结构，不是实时监听服务的实现入口。产品运行和回放都从本目录的 `npm start` 启动。

### 按 AI 对话轮次（Turn）同步与前后端网络端口拆分

- **三种同步触发模式（`--sync-mode` / `archify_set_sync_mode`）**：
  - `hybrid`（默认）：当某个或多个 AI 对话窗口调用 `archify_begin_turn` 开启对话修改事务时，自动暂存中途分批落盘的文件变更，等到 `archify_end_turn`（或单步 `archify_commit_turn`）时一次性原子重算所有 2D/3D/追踪图，并合并生成单条带对话意图摘要的历史记录；无活跃 AI 对话时保持手动保存防抖同步。
  - `turn`：严格按 AI 对话轮次提交或仪表盘“立即同步缓冲”触发更新。
  - `save`：传统文件落盘防抖（180ms / 1500ms）实时同步。
- **前后端独立端口通信**：后端数据与 SSE 服务（`--port`，默认 `4173`，带 CORS 支持）与前端 Web UI 服务（`src/frontend-server.mjs` 托管 `frontends/web/` / `--ui-port`，VS Code 扩展默认 `4174`）完全通过网络 HTTP + SSE 通信，前端通过 `<meta name="archify-api-base">` 或 `?api=` 参数绑定后端地址，便于 Web、VS Code Webview、Android 平板与 PICO 头显等跨端共享同一后端端口。
- **统一多前端目录（`frontends/`）**：Web 前端（`frontends/web/`）、Android 原生客户端（`frontends/android/`）、PICO Spatial 空间客户端（`frontends/pico/`）及两者共用的 Kotlin 后端连接与 SSE 模块（`frontends/shared-kotlin-client/`）均按连接层（`connection/`）与可视化层（`visualization/`）解耦组织，详见 [`frontends/README.md`](frontends/README.md)。

### Listen-MCP 会话线索

`Listen-MCP` VS Code 扩展可向本机 `/api/session-activity` 发送 Codex 会话摘要、状态、工作区路径、近期文件和工具名。图表历史使用工作区匹配、近期文件重合和 30 分钟时间范围显示可能相关的会话线索。此关联不能证明会话造成了代码变更，也不包含完整对话或逐轮记录。数据保存在 `data/session-activity.json`，只保留最近 200 个会话。扩展默认发送到 `http://127.0.0.1:4173`，可通过 `listenMcp.incrementalGraphUrl` 留空禁用。

## 合成回放验证

`history-replay/` 保存早期 RepoSpace 四模块的合成回放工作台，用于独立验证增量与全量结果、撤销、重复事件、多图联动和局部流程。它不接管实时监听器，也不承载产品历史数据。产品的监听、记录和回放均由上面的服务模块实现。样例运行和测试入口见 [`history-replay/README.md`](history-replay/README.md)。`history-replay-simulation/` 是更早的复制样例，保留用于对照。

## 验证

停止默认监听后依次执行以下命令，避免两个进程同时写入同一个输出目录。

```powershell
npm run build
npm test
npm run test:e2e
```

端到端测试在工作区内创建独立 Archify 副本、输出目录和端口 4175，临时给副本的架构图渲染器添加一个模块和一次调用，核对四份 HTML、变更摘要、解析文件数和流程步骤，结束时删除临时副本。测试不会修改当前监听服务或它的源码目录。

## 使用边界

- 当前实现使用本地文件事件、内容哈希、静态分析和 Archify。未安装 CocoIndex、Neo4j 或模型服务。索引和绘图没有大模型请求，无额外模型 token 消耗。编写代码的 AI 对话费用另计。
- 每次已追踪流程受函数、导入或文件增删影响时，索引会记录函数前后指纹、导入差异和源码摘要，并把该流程标为“待语义复核”。这只证明代码结构发生了变化，不能证明业务含义改变。模型的复核结果应作为提案，用户检查证据后在本地仪表盘点击确认，才清除待复核状态。
- 功能架构图只按已配置的路径规则归类。新增目录未匹配规则时会标记“待归类”，不会让模型自动猜。变更摘要可以交给宿主 AI 查代码后提出归类建议。
- 变更摘要保存在 `data/change-log.json`，最近最多 100 批，每批保留最多 200 个结构变化文件。MCP `archify_recent_changes` 只返回有限大小的函数名、导入和摘要信息，不会把源码全文或 AI 对话持久化。
- 静态分析以相对路径导入和可直接绑定的调用为主。路径别名、动态加载、回调、运行时分支和跨语言调用可能不完整。时序图用于解释选定的流程，无法替代运行时追踪。
- 属于单机单进程的开发辅助工具。文件清单和部分视图仍有全量内存操作，输出按图重建，尚未实现浏览器节点级更新。大仓库、突发批量改动、监听丢事件和故障恢复需要进一步测试。
- 仅在可信本地环境使用。复核确认按钮仅通过仪表盘提供，MCP 不暴露确认工具。Origin 校验用于阻挡普通跨站请求，不是用户身份认证，拥有本机命令权限的程序仍能直接伪造本地请求。MCP 图表写入按队列串行，过期摘要会拒绝覆盖。本机 HTTP 服务有 Host 和 Origin 来源校验，但没有身份鉴权，也没有跨文件崩溃事务、服务监控和多人部署验证。不要把本机端口直接暴露给外网。

## VS Code、MCP 与 Archify Skill

仓库保留了原版 Archify Skill 的完整目录和 references，副本位于 `.agents/skills/archify/`。新增 `.agents/skills/archify-live/SKILL.md` 把创作交给原版 Skill，把读取、显示和持续更新交给本地 MCP。两个 Skill 都包含在 VSIX 中。

打包本地扩展：

```powershell
npm run vscode:package
```

生成 `archify-live-graphs.vsix`，在 VS Code 中运行 `Extensions: Install from VSIX...` 安装。打开扩展视图或执行 `Archify: Open Live Graphs` 启动监听。扩展默认扫描当前工作区，仓库内的 `.vscode/settings.json` 保留了演示配置，将 `vendor/archify` 作为目标。

运行 `Archify: Install Skills and Workspace MCP (VS Code & Codex)` 会把两个 Skill 复制到项目 `.agents/skills/`，准备 `.archify-live/backend/` 中的本地 MCP 运行副本，并同时在 `.vscode/mcp.json`（供 VS Code GitHub Copilot / Agent 模式直接调用）和 `.codex/config.toml`（供 Codex CLI/插件调用）缺少对应条目时自动写入共享 MCP 配置。现有 Skill 或同名 MCP 配置不会被覆盖。

此外，系统已解耦早期目录树硬编码，对任意普通项目自适应生成多级目录与核心入口概览，并原生解析 `tsconfig.json` / `jsconfig.json` 中的 `baseUrl` 与 `paths`（如 `@/*`）路径别名；使用 `mode: "plan"` 发布的早期理想蓝图可通过 `targetPaths` / `targetFunctions` / `bindings` 与实时 `CodeGraph` 关联，随时通过 `archify_compare_blueprint` 或仪表盘“蓝图对照”抽屉自动核对模块落地覆盖率、连接验证状态与未规划新增模块。

AI 请求新局部图时，原版 Archify Skill 根据源码证据创作。已实现用户操作使用 MCP `archify_track_user_flow` 登记，静态图只在追踪范围或相关导入变化时刷新。相关函数或导入发生结构变化后，图表会显示“待语义复核”，变更摘要可通过 `archify_pending_reviews` 读取。监听器不会唤起 Codex 或自动调用模型。宿主 AI 可以检查源码证据并把结论作为提案展示，不能通过 MCP 清除待复核状态。用户打开仪表盘的“业务线复核”页，检查证据后点击确认，才会清除对应状态；可通过 `archify_open_dashboard` 的 `view: "reviews"` 打开该页。未实现的想法通过 `archify_publish_diagram` 的 `mode: "plan"` 发布，仪表盘标为“规划 · 尚未实现”且不跟随源码改写。读取图默认返回摘要，只有明确要求完整结构时才返回完整 JSON。隐藏图表会从仪表盘移除，数据会保留。

注册表通过 `digest` 和 `expectedDigest` 拒绝基于过期版本的覆盖。多个 AI 客户端和 VS Code 窗口使用相同源码路径、端口、默认流程和输出目录时共用一个监听进程；同一进程串行处理更新和图表写入。监听只绑定 `127.0.0.1`。编辑器未保存缓冲区和对话中的描述不会被当作代码事实。图表创作会使用宿主 AI 的正常 token，监听、分析、增量计算和渲染不调用模型。

## 当前验证

`npm test` 覆盖局部追踪图、规划图、图表历史快照与差异、持久游标和同一变更的历史合并、历史保留上限、待语义复核、仪表盘确认、过期 digest 冲突和多窗口监听锁。`npm run test:e2e` 修改实际被监听的 Archify 副本，确认只解析两个受影响源码文件、四个视图都刷新、历史页能读取前后图、历史 API 与 SSE 能按游标增量追赶且 `tokenCalls` 为 0。VSIX 本地打包成功，含原版 Archify 及两个 Skill。该实现仍是单机开发工具，图表 HTML 按受影响视图整体重新生成。

## 理想架构 → 模块（Archify 的映射）

把理想架构放在 `.repospace/ideal/*.json`（一张 Archify 架构图，可带 `bindings`：`{ "<方框 id>": { "paths": ["src/lib"] } }`），
AI 发布的蓝图（`mode: plan`）同样参与。后端用 Archify 自己的 `resolveMapping`（`vendor/archify/modules/code-analysis/lib/diagram-mapping.mjs`）
把每个方框对应到真实模块：文件来源认领整个模块；目录来源认领其下的模块，每个文件由最具体的目录决定归属。

- 方框的 `label` / `explanation` / 外面的 boundary 成为功能架构图、星云和下钻页里这个模块的名字、说明和领域。
- 没有方框认领的模块就是“不在理想里”（新功能块），仍显示为“待归类”，或沿用 AI 的归类。
- 命名优先级：`flow` 里的功能 > 理想架构 > AI 归类。
- `GET /api/ideal` 返回每个方框拥有哪些模块，以及哪些模块不在理想里。
- 本仓库自带的例子：`.repospace/ideal/repospace.json`；`npm run demo` 在本仓库上演示。
