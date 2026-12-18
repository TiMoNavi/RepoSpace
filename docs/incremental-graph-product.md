# 本地增量代码图产品说明

> 整体架构拓扑与各子系统最新完成度矩阵见 [架构总览与模块完成度报告](architecture-and-status.md)。

## 产品定位

`incremental-graph/` 是 `RepoSpace` 的核心本地增量代码图服务、MCP 编排层与跨平台多前端工程。它监听已写入磁盘的源码变更或按 AI 对话轮次（Turn）原子归并改动，将静态代码事实汇入共享索引（`CodeGraph`），并按影响范围向 **Web 仪表盘、VS Code 扩展、Android 客户端与 PICO OS 6 空间客户端** 同步更新多个 2D/3D 交互视图。

早期的合成回放工作台（`history-replay/`）与旧静态 PICO 示例已完成历史验证使命并退役；实时监听、轮次编排、理想蓝图对照、历史快照回放、AI 窗口状态融合及跨端同步现均由 `incremental-graph/` 统一承载，并与同仓库的 [`Listen-MCP/`](../Listen-MCP/README.md) VS Code 扩展协同工作。

## 目标用户和主要场景

- **AI 轮次级原子看图**：开发者在 VS Code / Codex / GitHub Copilot 中让 AI 连续修改多份文件，每轮对话结束（或平时手动保存）后，自动刷新受影响的 2D/3D 图表并生成单条带对话摘要的演化记录。
- **同一代码事实的多维投影**：围绕同一份共享 `CodeGraph`，同时提供 **4 类 3D 视图**（`dependency-3d` 整体代码依赖图、`galaxy-3d` 星系知识图谱、`celesketch-3d` 空间架构工作台、`ai-windows-3d` AI 对话窗口全息多卡阵列）与 **3 类 2D 视图**（`functional-architecture` 功能架构图、`file-tree` 精选源码目录树、`local-sequence` 已登记局部业务时序图）。
- **理想规划蓝图与实际代码对照**：挂载 `mode: "plan"` 的理想架构蓝图（可绑定目标源码路径与函数），随时对照模块落地覆盖率、未落地设计与未规划新增模块，且实际代码变更不会冲掉原规划版本。
- **全周期演化回放与语义复核**：从 `#0 初始基线` 与置顶里程碑出发回放任意历史快照与结构差异；当受追踪的业务流程发生结构变动时自动标记“待语义复核”，由宿主 AI 结合源码证据提出提案、用户人工确认。
- **多屏与 PICO 空间协同**：后端数据/SSE 端口（默认 `:4173`）与前端 Web UI 端口（如 `:4174`）解耦，支持桌面浏览器、VS Code Webview、Android 平板及局域网内的 PICO 头显同时订阅同一实时后端。

## 更新与同步方式

1. **增量解析与别名支持**：首次运行建立文件清单、解析支持的 JS/TS 源码（原生支持 `tsconfig.json` / `jsconfig.json` 的 `baseUrl` 与 `paths` 如 `@/*` 路径别名）并写入 `data/facts/` 磁盘缓存。运行期间通过本地文件事件与 SHA-256 哈希筛选实质修改的文件，仅重解析变更文件并增量更新 `CodeGraph`；各视图摘要未变化时跳过发布。
2. **三种同步触发模式（`TurnCoordinator`）**：
   - `hybrid`（默认）：有活跃 AI 对话事务（`archify_begin_turn` → `archify_end_turn`）时暂存中途多文件写入，轮次结束时一次性原子重算并合并历史；平时无活跃 AI 事务时保持文件保存防抖同步。
   - `turn`：严格在 AI 轮次提交（`archify_end_turn` / `archify_commit_turn`）或仪表盘手动点击“立即同步缓冲”时触发。
   - `save`：每次文件落盘防抖后立即增量更新。
3. **局部追踪与人工复核**：局部流程按配置的文件、函数和调用关系确定影响范围。与函数指纹或导入结构相关的变化会被标记为“待语义复核”，监听器不会自行调用模型猜测业务语义，只能由用户在仪表盘 `/reviews` 页检查后确认清除。
4. **本机 AI 会话融合（`AiWindowsMonitor` & `Listen-MCP`）**：服务可扫描本机 `~/.codex/sessions` 与 `~/.copilot/session-state` 的近期会话元数据，接收 `Listen-MCP` 推送的会话线索，并与 `TurnCoordinator` 中正在进行的轮次缓冲状态融合，通过 `/api/session-activity` 和 SSE `session-activity` 事件驱动 `ai-windows-3d` 全息卡片与历史时间轴会话线索。

## AI、静态分析与成本

核心后端使用文件事件、SHA-256、TypeScript AST 静态分析、磁盘缓存和本地 Archify 渲染，不依赖 CocoIndex、图数据库或外部云服务。**文件监听、增量索引、蓝图对齐计算、历史快照差分和视图生成本身完全不调用大模型，消耗 0 模型 Token。**

AI 仅在宿主对话中被要求调用 Archify Skill 创作新图、登记追踪流程、管理对话轮次或解释待复核变更证据时参与，使用宿主 AI 自身的正常对话额度。监听器只暴露有限的变更摘要和结构证据，不持久化完整对话原文，也不会后台自动唤起模型。

**可选：AI 增量代码理解（`--ai`）**。启动参数加入 `--ai`（或 `--ai-provider ollama|command`）后，后端会在代码变化时只把事实发生变化的模块交给模型（本地 ollama 或外部命令，默认关闭、不改变 0 Token 行为），生成模块功能域、功能解释与关键函数；功能架构图随之变成 `功能域 → 模块 → 文件 → 函数` 的四级递归下钻图，并恢复 Archify 的功能解释、已验证源码证据与下钻链接。模型不可用时明确显示“AI 理解不可用 / 静态结构”，不会用目录规则冒充 AI 结果。细节、接口与三仓库实测见 [AI 增量代码理解与递归功能架构](ai-incremental-understanding.md)。

## 安装与验证

需要 Node.js 20 或更高版本。在 `incremental-graph/` 运行：

```powershell
npm ci
npm start
```

服务就绪后访问 `http://127.0.0.1:4173/`。如需拆分后端 API 端口与前端 UI 端口并开放局域网供 PICO 头显直连，可运行：

```powershell
node src/cli.mjs watch --source ./fixtures/checkout-app --flow ./flows/checkout.json --out ./data-checkout --host 0.0.0.0 --port 4173 --ui-port 4174 --sync-mode hybrid
```

打包 VS Code 扩展（含 `archify` 与 `archify-live` 两个 Skill 及一键配置 `.vscode/mcp.json` / `.codex/config.toml` 命令）：

```powershell
npm run vscode:package
```

单元与端到端验收测试：

```powershell
npm test
npm run test:e2e
```

Android 与 PICO Spatial 原生客户端位于 `incremental-graph/frontends/{android,pico}`，构建命令见 [`frontends/README.md`](../incremental-graph/frontends/README.md)。

服务在初始化时自动写入永不淘汰的 `#0 初始基线`（`data/history/baseline.json`），并将每次实际变化的图表前后 Gzip 快照与结构差异保存在 `data/history/`（支持 `pinned` 里程碑置顶保护）。`/api/history?after=<游标>` 支持按游标增量读取，`/events` 使用 SSE 推送实时更新与断线补发。回放页为只读复盘，不会回滚磁盘源码。

## 当前边界

- **只以已落盘源码为代码事实**：编辑器未保存缓冲区不会触发代码图重算；AI 对话仅作为轮次同步信号与历史辅助线索，不会被当作真实代码依赖。
- **语言与静态推导范围**：当前深度 AST 分析面向 JS/TS（含 `tsconfig` 路径别名）。动态拼接导入、运行时回调分支、反射和跨语言调用无法完全由静态推导覆盖；局部时序图不能替代运行时 Profiler。
- **视图重绘粒度**：后台已做到按文件增量解析与按受影响视图跳过无变化渲染，但 Web 端有变化的单张图表仍按视图级重新生成产物，尚未做浏览器内单节点热补丁。
- **安全与网络范围**：定位为单机/可信局域网开发辅助工具。默认绑定 `127.0.0.1`（显式传 `--host 0.0.0.0` 时供局域网头显访问），具备路径穿越防护、Host/Origin 校验与 `expectedDigest` 并发写保护，但无多租户身份鉴权，不应暴露到公网。
- **PICO 空间端状态**：`frontends/pico/` 已通过 `shared-kotlin-client` 实现 `:4173` 实时拉取、SSE 自动刷新与内置离线快照回退，包含暗雾工作台锚点、3D 树状依赖（3DGS + RawMesh 点云双模）、3D 星系星云、Celesketch 工作台及 2D 平面图；大规模仓库在头显真机上的长时间帧率与 `ai-windows-3d` 原生空间面板化仍属后续增强项。

## 目录索引

- [`incremental-graph/README.md`](../incremental-graph/README.md)：监听服务参数、7 类视图触发规则、Turn 同步、MCP 工具与安全边界。
- [`incremental-graph/frontends/README.md`](../incremental-graph/frontends/README.md)：Web、共享 Kotlin 客户端、Android 与 PICO Spatial 四端统一分层架构说明。
- [`incremental-graph/src/lib/`](../incremental-graph/src/lib/)：核心增量索引（`incremental-index.mjs`）、轮次编排（`turn-coordinator.mjs`）、蓝图对照（`blueprint-alignment.mjs`）、演化历史（`diagram-history.mjs`）与本机 AI 窗口监控（`ai-windows-monitor.mjs`）。
- [`Listen-MCP/README.md`](../Listen-MCP/README.md)：VS Code 本地 Codex 会话活动面板及向增量图后端推送会话线索的扩展工程。
- [架构总览与模块完成度报告](architecture-and-status.md) · [RepoSpace 任务验收清单](incremental-graph-checklist.md) · [Archify 复用核查](archify-reuse.md)。
