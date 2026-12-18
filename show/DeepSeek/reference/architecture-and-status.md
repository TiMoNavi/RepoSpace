# RepoSpace 架构总览与模块完成度报告（2026-12-18）

本文档汇总 `RepoSpace` 当前仓库的实际代码架构、跨端通信拓扑、核心子系统职责以及各模块的完成程度与剩余工作。

## 1. 项目定位与演进状态

`RepoSpace` 面向 AI 辅助编程（Vibe Coding）场景，帮助开发者在不离开开发流或通过多屏 / PICO 空间工作台的情况下，实时看清 **“AI 正在改哪里、改完影响了哪些模块与流程、实际代码是否偏离了理想架构蓝图”**。

截至 2026-12-18，项目已完成从早期“四模块合成回放工作台（`history-replay`）”到 **“真实工作区增量代码图服务 + MCP 对话轮次编排 + 跨平台统一多前端（Web / VS Code / Android / PICO Spatial）”** 的整合与重构：

- **分析底座**：复用 `Archify`（Apache-2.0，`incremental-graph/vendor/archify`）的 TypeScript 语法提取器与渲染器，在其外围构建跨轮次增量索引、变更摘要、蓝图对照与历史快照引擎，静态索引与重算全程 **0 模型 Token 消耗**。
- **仓库收敛**：早期独立的合成验证目录（`history-replay/`）与静态 PICO 探针（旧 `PICO/`）已退役，核心能力统一收敛至 `incremental-graph/` 与 `Listen-MCP/` 两大顶层工程。

---

## 2. 整体系统架构

系统遵循 **“单一共享增量后端 + 独立端口网络契约 + 连接层与可视化层解耦的多前端”** 架构：

```mermaid
graph TB
  subgraph IDE_Agents["开发者 IDE 与 AI 宿主 (VS Code / Codex / Copilot)"]
    CodeDisk["本地源码落盘 & tsconfig/flows"]
    MCPClient["AI Agent (MCP 调用)"]
    ListenExt["Listen-MCP VS Code 扩展<br/>Codex 会话卡片 & 线索推送"]
    LocalLogs["%USERPROFILE%/.codex/sessions<br/>%USERPROFILE%/.copilot/session-state"]
  end

  subgraph Backend["incremental-graph 核心后端 (默认 :4173)"]
    Lock["WatcherLock<br/>单项目单进程共享锁"]
    TurnCoord["TurnCoordinator<br/>hybrid / turn / save 同步编排"]
    IncIndex["IncrementalIndex & CodeGraph<br/>SHA-256 筛选 · TS AST · 路径别名 (@/*)"]
    Blueprint["BlueprintAlignment & AuthoredDiagrams<br/>理想蓝图 (mode=plan) · 追踪流程 · 语义复核"]
    History["DiagramHistory<br/>#0 初始基线 · Gzip 快照去重 · 游标差异"]
    AiMonitor["AiWindowsMonitor & SessionActivityStore<br/>Codex/Copilot 会话扫描 + 活跃 Turn 融合"]
    MCPServer["mcp-server.mjs<br/>17 个 MCP 工具桥接"]
    HttpApi["HTTP JSON API + /events SSE 增量推送"]
  end

  subgraph Frontends["统一多前端层 (incremental-graph/frontends/)"]
    subgraph WebFE["Web & VS Code Webview (默认 :4174 或复用 :4173)"]
      WebConn["connection/archify-client.js"]
      WebPages["pages/{dashboard,history,reviews}.html"]
      WebViews["views/{galaxy-3d,celesketch-3d,ai-windows-3d}"]
    end

    SharedKt["shared-kotlin-client (com.archify.client)<br/>端点探测 · API 安全校验 · SSE 事件流"]

    subgraph AndroidFE["Android 原生端 (frontends/android)"]
      AndConn["BackendDiagrams"]
      AndVis["13 类 Compose 2D + OpenGL ES 3.0 3D 视图"]
    end

    subgraph PicoFE["PICO OS 6 空间端 (frontends/pico)"]
      PicoConn["PicoDiagramRepository"]
      PicoVis["SharedWorkbenchStage 暗雾空间工作台<br/>树状依赖 3DGS/点云 · 星系星云 · Celesketch · 2D 面板"]
    end
  end

  CodeDisk -->|fs.watch 事件| TurnCoord
  MCPClient <-->|stdio JSON-RPC| MCPServer
  MCPServer <-->|HTTP| HttpApi
  ListenExt -->|POST /api/session-activity| AiMonitor
  LocalLogs -->|增量头尾扫描| AiMonitor
  Lock --- IncIndex
  TurnCoord -->|原子批次刷新| IncIndex
  IncIndex --> Blueprint
  IncIndex --> History
  IncIndex --> HttpApi
  Blueprint --> HttpApi
  History --> HttpApi
  AiMonitor --> HttpApi

  HttpApi <-->|REST + SSE| WebConn
  WebConn --> WebPages
  WebConn --> WebViews

  HttpApi <-->|REST + SSE (127.0.0.1 / 10.0.2.2 / LAN)| SharedKt
  SharedKt --> AndConn --> AndVis
  SharedKt --> PicoConn --> PicoVis
```

### 2.1 目录组织结构

```text
RepoSpace/
├── README.md                          # 项目根入口说明
├── docs/                              # 架构、产品说明、复用核查与验收文档
│   ├── architecture-and-status.md     # 架构总览与各模块完成度（本文档）
│   ├── incremental-graph-product.md   # 本地增量代码图产品说明与使用边界
│   ├── incremental-graph-checklist.md # P0-P2 任务演进与实时服务闭环清单
│   ├── archify-reuse.md               # Archify 上游及公开 fork 复用核查记录
│   └── 2026-12-16-design-notes.md     # 早期设计纪要与需求推导
├── Listen-MCP/                        # VS Code 本地 AI 活动监控与 3D 身份卡扩展
│   ├── src/                           # Codex 会话采集器、扩展宿主与向 4173 推送线索
│   └── scripts/                       # Three.js 资源打包、预览构建与烟测
└── incremental-graph/                 # 核心增量代码图后端、MCP、VS Code 扩展与多端前端
    ├── src/
    │   ├── cli.mjs                    # 监听服务主入口、HTTP API 与 SSE 推送 (:4173)
    │   ├── frontend-server.mjs        # 独立 Web 前端静态与 API 注入服务 (:4174)
    │   ├── mcp-server.mjs             # 标准 stdio MCP Server（17 个工具）
    │   └── lib/                       # 核心领域模块（增量索引、轮次编排、历史、蓝图、AI 监控等）
    ├── frontends/                     # 统一多平台前端（连接层与可视化层解耦）
    │   ├── web/                       # Web 仪表盘、回放页、复核页及 3D 视图客户端
    │   ├── shared-kotlin-client/      # Android 与 PICO 共用的 Kotlin HTTP/SSE/契约库
    │   ├── android/                   # Android 平板/手机原生客户端 (CodeGraphAndroid)
    │   └── pico/                      # PICO OS 6 Spatial 空间客户端 (CodeGraphVolumetric)
    ├── vscode-extension/              # Archify Live Graphs VS Code 扩展与一键安装 MCP/Skills
    ├── .agents/skills/                # 原版 archify 创作 Skill 与 archify-live 实时协同 Skill
    ├── vendor/archify/                # Archify 分析器与渲染器本地基线副本
    ├── fixtures/ & flows/             # 示例工程与局部流程追踪定义
    └── test/                          # 单元、架构拆分、MCP、会话关联与 E2E 自动化测试
```

---

## 3. 核心架构机制详解

### 3.1 静态增量索引与零 Token 图生成（`src/lib/`）
- **三级过滤与增量解析（`source-index.mjs` + `incremental-index.mjs`）**：
  1. 首次启动扫描支持的 JS/TS 源码并缓存至 `data/facts/`（重启按 `size + mtime` 快速复用）；
  2. 运行期合并 `fs.watch` 连续落盘事件，用 SHA-256 剔除无实质内容变化的写入；
  3. 仅对实际变更文件执行 TypeScript AST 提取，更新内存共享 `CodeGraph`（含反向导入索引与 `tsconfig.json` / `jsconfig.json` 中 `baseUrl`、`paths` 如 `@/*` 别名解析）。
- **按影响范围重算 7 类内置视图**：
  - `dependency-3d`：整体代码 3D 依赖图（模块聚合、跨模块依赖边、文件/函数/代码行统计）；
  - `galaxy-3d`（`galaxy-3d.mjs`）：星系知识图谱 3D（星系簇、恒星节点、环形依赖与引力层级）；
  - `celesketch-3d`（`celesketch-3d.mjs`）：空间架构工作台 3D（分层架构舞台与动态粒子流线）；
  - `ai-windows-3d`（`ai-windows-monitor.mjs` + `ai-windows-3d.html`）：AI 对话窗口 3D 全息多卡阵列（实时展示本机 Codex / GitHub Copilot 会话、上下文 Token 水位、调用工具、Skills/MCP 与活跃 Turn 缓冲文件）；
  - `functional-architecture`：按目录与配置规则归类的 2D 功能架构图（未匹配新目录自动标“待归类”）；
  - `file-tree`：自适应多级精选源码目录概览（仅在文件增删移动时重算，普通内容修改零重绘）；
  - `local-sequence`：按 `sourceFiles`、`steps` 和 `trace` 静态推导的局部业务流程时序图。

### 3.2 按 AI 对话轮次（Turn）原子同步（`turn-coordinator.mjs`）
解决 AI 在一轮对话中连续修改多个文件导致图表频繁闪烁和产生碎片历史的问题，支持三种同步策略：
- **`hybrid`（默认）**：AI 调用 `archify_begin_turn` 开启事务期间，文件变更进入内存缓冲队列，待 `archify_end_turn`（或单步 `archify_commit_turn`）时一次性原子重算所有受影响视图，合并写入单条带 `turnId`、`windowId`、`agent`、`summary` 的历史记录；无活跃 AI 事务时保持文件保存防抖实时更新；支持多 AI 窗口并发登记。
- **`turn`**：严格在 AI 轮次提交或用户在仪表盘点击“立即同步缓冲”时触发重算。
- **`save`**：每次文件保存防抖后立即增量更新。

### 3.3 理想蓝图对照、局部流程追踪与人工语义复核
- **理想规划蓝图（`authored-diagrams.mjs` + `blueprint-alignment.mjs`）**：AI 可用 `archify_publish_diagram(mode: "plan")` 发布未实现的理想架构蓝图（首次发布默认 `pinned: true` 置顶保护），并通过 `bindings` 关联预期路径/函数；规划图自身不会被实际源码改动冲掉，随时可通过 `archify_compare_blueprint` 或 Web 仪表盘“蓝图对照”抽屉确定性计算 **已落地、部分落地、未落地模块与未规划新增模块**。
- **追踪流程与待语义复核**：通过 `archify_track_user_flow` 登记的局部业务流程在关联函数指纹或导入结构变化时，自动生成结构化差异证据并标记为“待语义复核”。AI 只能通过 `archify_pending_reviews` 读取证据并给出提案，**仅允许人类用户在本地仪表盘 `/reviews` 页面确认清除状态**，防止模型擅自掩盖架构偏移。
- **并发写保护**：多客户端共享同一项目进程锁（`watcher-lock.mjs`），所有图表更新校验 `expectedDigest`，拒绝过期版本覆盖。

### 3.4 图表历史与 SSE 游标流（`diagram-history.mjs`）
- 初始化自动固化永不淘汰的 **`#0 初始基线`（`baseline.json`）**，常规历史按内容哈希 Gzip 去重存储于 `data/history/`（默认上限 10,000 条 / 2 GB，置顶里程碑免于淘汰）。
- `/api/history?after=<cursor>` 与 `/events` SSE（支持 `Last-Event-ID` 断线补齐）让主仪表盘、历史回放页、Android 客户端与 PICO 头显共享同一实时增量流。

### 3.5 前后端端口解耦与统一多端连接层（`frontends/`）
- **双端口部署**：后端数据与 SSE 服务默认运行在 `:4173`（支持 `--host 0.0.0.0` 供局域网头显直连并带 CORS 支持），Web 前端服务（`frontend-server.mjs`）可独立运行在 `:4174` 并自动向页面注入后端 API 基址。
- **连接层 / 可视化层严格分离**：
  - Web 端由 `frontends/web/connection/archify-client.js` 统一封装 API 基址解析、REST 请求与 SSE 游标重连；
  - Android 与 PICO 共用 `frontends/shared-kotlin-client`（`com.archify.client`），内置多候选地址自动探测（`127.0.0.1`、`10.0.2.2`、局域网地址）、API 路径防穿越安全校验、目录与 Celesketch 信封解析以及 Kotlin 协程 SSE 流。

---

## 4. 各模块完成度评估

下表基于仓库当前源码、构建配置与自动化测试结果汇总各子系统实际完成情况：

| 模块 / 子系统 | 代码位置 | 当前状态 | 已完成能力 | 待完善 / 边界说明 |
| --- | --- | --- | --- | --- |
| **增量静态分析与共享 `CodeGraph`** | `incremental-graph/src/lib/{source-index,incremental-index}.mjs` | **已完成（JS/TS + Kotlin）** | 文件监听防抖、SHA-256 去重、磁盘 `facts` 缓存、TS/JS AST 与 Kotlin 包/符号/函数解析、反向引用重解析、`tsconfig/jsconfig` 路径别名（`@/*`）、自适应目录树 | 动态 `import()`、运行时反射与跨语言互调未做运行时追踪 |
| **工作区契约 `.repospace/` 与分支说明监听** | `incremental-graph/src/lib/workspace-store.mjs`、`src/cli.mjs` | **P0/P2 已完成** | 自动探测 Git 分支；实时 `fs.watch` 监听 `.repospace/`（含 `.md` 落盘即刻触发解析与偏离重算）及 `.git/HEAD` 分支切换；理想蓝图按分支镜像至可提交 Git 目录；`.local/agent-runs/` 与 `.local/workbench.json` 隔离本地运行态（自动写入 `.gitignore`） | — |
| **Archify 静态分析与一句话解释架构** | `incremental-graph/src/lib/archify-explainer.mjs` | **已完成** | 直接复用 `vendor/archify` 的 `buildModuleGraph`、`evaluate` 规则引擎（循环依赖/耦合/复杂度/大文件）与 `architectureBrief`，0 Token 生成仓库级与单模块级中文一句话架构解释（`/api/explain`、`/api/status` 与 `archify_explain_architecture`） | — |
| **持续偏离引擎与全图深红/浅红叠加层** | `incremental-graph/src/lib/{blueprint-alignment,drift-engine}.mjs` | **P0 已完成** | 每轮增量自动检测越界依赖、缺失规划边、禁止依赖与逆向分层；`grace → alert(red) → deferred(light_red) → resolved` 状态机与缓冲期；统一 `driftOverlay` 注入全量视图 JSON；`status`/`end_turn` 自动回流未暂缓告警 | 前端 3D/2D 渲染器消费 `driftState` 渲染深红/浅红着色、宿主 Hooks 自动上下文注入待 P1/P2 联调 |
| **理想蓝图提案审批与局部关注订阅** | `incremental-graph/src/lib/{authored-diagrams,watchlist}.mjs` | **P0/P1 已完成** | 首次创建 `mode=plan` 直接落盘，后续 AI 更新转为 `pending_approval` 提案并在 `/reviews` 本地确认/拒绝；`WatchlistStore` 支持订阅/撤销局部关注逻辑、1-hop 影响计算与每轮自动注入 AI 上下文 | — |
| **AI 轮次编排与自动边界检测 (`TurnCoordinator` + `AutoTurnDetector`)** | `incremental-graph/src/lib/{turn-coordinator,auto-turn-detector}.mjs` | **P1 已完成** | `hybrid` / `turn` / `save` 三模式 + 多窗口并发缓冲；新增 `POST /api/hooks/turn` 宿主 Hook 入口（自动启停轮次并回流告警与关注列表）及基于 Codex/Copilot 会话完成态的自动轮次提交 | — |
| **演化历史、快照冻结与 `#0` 基线回放** | `incremental-graph/src/lib/{diagram-history,workbench-store}.mjs`、`frontends/web/pages/history.html` | **P2 后端已完成** | `#0` 永久初始基线、里程碑 `pinned` 与工作台槽位冻结 `frozenBySlots` 防淘汰引用保护、多客户端槽位布局与打包冻结 API（`/api/workbench/slots/*`）、可选 Token 鉴权（`--auth-token` / `ARCHIFY_AUTH_TOKEN`） | PICO 原生端物品栏拖拽/多面板 UI 待客户端接入 |
| **MCP Server 与 Agent Skills** | `incremental-graph/src/mcp-server.mjs`、`.agents/skills/{archify,archify-live}` | **P2 已扩展（28 个工具）** | 在 P1 26 工具基础上新增 `archify_explain_architecture`（一句话解释架构）与 `archify_workbench_slots`（槽位布局与快照冻结） | — |
| **Web 前端、功能-代码混合星云与复核面板** | `incremental-graph/frontends/web/`、`src/lib/galaxy-3d.mjs` | **P1 已完成** | `galaxy-3d` 融合分支 `.md`、蓝图 `bindings`、关注列表与 `driftState` 输出功能-代码混合星云数据（含规划幽灵星系）；`/reviews` 新增蓝图提案本地确认/拒绝与偏离深红/浅红暂缓交互 | 3D WebGL 渲染器视觉特效精调与 PICO 物品栏属 P2 |
| **AI 会话监控 (`Listen-MCP` & `AiWindowsMonitor`)** | `Listen-MCP/`、`incremental-graph/src/lib/{ai-windows-monitor,session-activity}.mjs` | **已完成（已联调通过）** | `Listen-MCP` VS Code 扩展编译与 VSIX 打包、向 `:4173` 推送 Codex 线索；后端扫描 Codex + GitHub Copilot 本地会话并与活跃 `TurnCoordinator` 融合 | 会话关联基于启发式匹配；自动推断轮次边界属 P1 |
| **Archify Live Graphs VS Code 扩展** | `incremental-graph/vscode-extension/` | **已完成（可打包 VSIX）** | Activity Bar Webview 面板、自动拉起/停止共享后端、一键安装 MCP 与双 Skill | — |
| **共享 Kotlin 通信层 (`shared-kotlin-client`)** | `incremental-graph/frontends/shared-kotlin-client/` | **已完成（单测通过）** | `ArchifyBackendClient` 多端点探测、`ArchifyContract` 安全校验与 JSON 信封提取、`ArchifyEventStream` `/events` SSE 实时监听 | SSH 隧道 / Token 鉴权属 P2 |
| **Android 原生客户端 (`CodeGraphAndroid`)** | `incremental-graph/frontends/android/` | **基础开发完成（可构建 APK）** | 接入 `shared-kotlin-client` 实时拉取与 SSE 刷新 + 内置离线快照兜底；13 类 2D Compose 图表与 OpenGL ES 3.0 3D 视图 | 需接入 `driftOverlay` 与大规模仓库渲染调优 |
| **PICO OS 6 空间客户端 (`CodeGraphVolumetric`)** | `incremental-graph/frontends/pico/` | **单体积多视图已跑通（物品栏与多面板属 P2）** | 接入 `PicoDiagramRepository` 实时 `:4173` 拉取与 SSE 同步；共享暗雾空间工作台（`SharedWorkbenchStage`）；3D 依赖树/星系/Celesketch + 原生 2D 面板 | 尚未实现底部物品栏、抓取放置、多面板同桌摆放、槽位快照冻结、`ai-windows-3d` 移植及 SSH/Token 鉴权（均排入 P2） |

---

## 5. 自动化测试与验证基线

1. **`incremental-graph` 核心与集成测试（13 项全通过）**
   ```powershell
   cd incremental-graph
   npm test
   ```
   覆盖：追踪流程增量更新与规划图静态隔离、快照去重与重启持久化、时序图插入匹配、`#0` 初始基线与置顶里程碑防淘汰、精选目录树增量、未触碰文件缓存与受影响视图精准重算、`tsconfig` 路径别名（`@/*`）、MCP 17 工具与多窗口共享锁、Codex 会话时间窗关联、`AiWindowsMonitor` 对 Codex/Copilot/TurnCoordinator 的融合、多窗口并发 Turn 批处理、前后端端口拆分与蓝图对照端到端闭环。
2. **`incremental-graph` 实时监听端到端测试**
   ```powershell
   cd incremental-graph
   npm run test:e2e
   ```
3. **`Listen-MCP` 编译与解析器烟测（通过）**
   ```powershell
   cd Listen-MCP
   npm test
   ```
4. **Android / PICO Spatial 原生工程构建与单测**
   ```powershell
   cd incremental-graph\frontends\android
   .\gradlew.bat testDebugUnitTest assembleDebug

   cd ..\pico
   .\gradlew.bat testDebugUnitTest assembleDebug
   ```

---

## 6. 建议的后续收尾优先级

1. **PICO 头显局域网联调终验**：使用 `--host 0.0.0.0 --port 4173 --ui-port 4174 --sync-mode hybrid` 启动本机监听服务，在 PICO 真机运行 `CodeGraphVolumetric`，实测一轮真实 AI 改码结束（`archify_end_turn`）后头显端 3D 依赖树、星系星云与 2D 面板的自动刷新延迟、帧率与手势交互。
2. **端到端演示脚本固化**：基于真实业务仓库准备一套包含“发布 `mode=plan` 理想蓝图 → 开启 AI Turn 多文件改码 → 观察 `ai-windows-3d` 实时会话卡片 → `end_turn` 触发多端同步与蓝图偏差高亮 → 仪表盘复核与 `#0` 基线历史回放”的标准演示流程。
3. **可选扩展**：将 Web 端已跑通的 `ai-windows-3d`（`/api/session-activity` 快照与 SSE `session-activity` 事件）映射为 PICO 空间侧边伴随面板，实现头显内同屏观察 AI 窗口状态与 3D 代码星系。
