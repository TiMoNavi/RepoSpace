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
| **增量静态分析与共享 `CodeGraph`** | `incremental-graph/src/lib/{source-index,incremental-index}.mjs` | **已完成（主力可用）** | 文件监听防抖、SHA-256 去重、磁盘 `facts` 缓存、TS/JS AST 提取、反向引用重解析、`tsconfig/jsconfig` 路径别名（`@/*`）、自适应目录树 | 目前深度解析面向 JS/TS；动态 `import()`、运行时反射与跨语言调用未做运行时追踪 |
| **AI 轮次同步编排 (`TurnCoordinator`)** | `incremental-graph/src/lib/turn-coordinator.mjs` | **已完成（主力可用）** | `hybrid` / `turn` / `save` 三模式切换、多 AI 窗口并发事务缓冲、单次原子重算与合并历史事件 | 需宿主 Agent 按 `archify-live` Skill 约定调用 `begin_turn` / `end_turn`（未调用时在 `hybrid` 下自动退回保存防抖） |
| **理想蓝图对照与局部流程复核** | `incremental-graph/src/lib/{authored-diagrams,blueprint-alignment}.mjs` | **已完成（主力可用）** | `plan` 规划图与实际代码分离、`bindings` 落地率计算、局部追踪图自动增量更新、结构变更触发待语义复核、`expectedDigest` 乐观锁 | 业务语义是否偏离仍由宿主 AI 提案 + 用户在 `/reviews` 面板人工确认 |
| **演化历史与 `#0` 基线回放** | `incremental-graph/src/lib/diagram-history.mjs`、`frontends/web/pages/history.html` | **已完成（主力可用）** | `#0` 永久初始基线、里程碑 `pinned` 保护、前后 Gzip 快照去重、结构级 Diff（含时序插入对齐）、按图分轨时间轴与 SSE 追赶 | 回放为只读架构复盘，不直接回滚磁盘业务源码 |
| **MCP Server 与 Agent Skills** | `incremental-graph/src/mcp-server.mjs`、`.agents/skills/{archify,archify-live}` | **已完成（主力可用）** | 17 个标准 MCP 工具（状态、列表、读图、视图开关、发布/显隐、蓝图对比、Turn 事务、历史、搜索、流程追踪、打开面板）、多窗口共享单一 Watcher 锁 | — |
| **Web 前端与 4 大 3D 交互视图** | `incremental-graph/frontends/web/`、`src/frontend-server.mjs` | **已完成（主力可用）** | 独立前端端口托管、主仪表盘、历史回放页、业务复核页；`dependency-3d`、`galaxy-3d`、`celesketch-3d` 及新增 `ai-windows-3d` 全息多卡阵列（含本地 Three.js 资源） | 图表 HTML 仍按受影响视图级重绘，尚未做浏览器 DOM/WebGL 节点级局部热补丁 |
| **AI 会话监控 (`Listen-MCP` & `AiWindowsMonitor`)** | `Listen-MCP/`、`incremental-graph/src/lib/{ai-windows-monitor,session-activity}.mjs` | **已完成（已联调通过）** | `Listen-MCP` VS Code 扩展编译与 VSIX 打包、向 `:4173` 推送 Codex 线索；后端直接扫描 Codex + GitHub Copilot 本地会话并与活跃 `TurnCoordinator` 融合，驱动 3D 会话阵列与历史关联 | 会话与代码改动的关联基于工作区、近期文件交集与时间窗启发式匹配；本地日志格式随上游版本演进可能变化 |
| **Archify Live Graphs VS Code 扩展** | `incremental-graph/vscode-extension/` | **已完成（可打包 VSIX）** | Activity Bar Webview 面板、自动拉起/停止共享后端、一键向 `.vscode/mcp.json`（Copilot）与 `.codex/config.toml`（Codex）安装 MCP 与双 Skill | — |
| **共享 Kotlin 通信层 (`shared-kotlin-client`)** | `incremental-graph/frontends/shared-kotlin-client/` | **已完成（单测通过）** | `ArchifyBackendClient` 多端点探测、`ArchifyContract` 安全校验与 JSON 信封提取、`ArchifyEventStream` `/events` SSE 实时监听 | 单机/局域网无鉴权协议，仅限可信局域网调试使用 |
| **Android 原生客户端 (`CodeGraphAndroid`)** | `incremental-graph/frontends/android/` | **已完成开发（可构建 APK）** | 接入 `shared-kotlin-client` 实时拉取与 SSE 刷新 + 内置离线快照兜底；13 类 2D Compose 图表与 OpenGL ES 3.0 3D 依赖图/空间工作台渲染器；JUnit 测试通过 | 大规模仓库在低端移动设备上的渲染帧率仍需按需调优 |
| **PICO OS 6 空间客户端 (`CodeGraphVolumetric`)** | `incremental-graph/frontends/pico/` | **核心功能已实现（待真机全链路终验）** | 接入 `PicoDiagramRepository` 实时 `:4173` 拉取与 SSE 同步（离线回退内置快照）；共享暗雾科技桌面锚点（`SharedWorkbenchStage`）；三大 3D 空间舞台（树状依赖 3DGS + RawMesh 点云双模回退、星系引力壳层星云、Celesketch 空间工作台）+ 3 张原生 2D 平面图；空间拖拽旋转、缩放手势、模块聚焦 Chip 与 Spatial Accessibility 语义动作；Debug/Probe APK 已构建并留存视觉快照 | 真机与跨局域网长时间联调、手势舒适度及大规模点云帧率（性能剖析）仍建议在演示前做最终真机复核；`ai-windows-3d` 目前先在 Web 端落地，尚未移植为 PICO 独立原生 Entity 视图 |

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
