# RepoSpace

**面向 AI 辅助编程（Vibe Coding）的实时代码可视化与架构守卫工作台。**

基于 [Archify](https://github.com/tt-a1i/archify)（Apache-2.0，`incremental-graph/vendor/archify`）二次开发，在其分析与渲染底座外构建了跨轮次增量索引、`.repospace/` 分支契约、持续偏离检测与告警叠加层、理想蓝图提案审批、历史快照回放以及 Web / Android / PICO 多端实时联动。

## 当前仓库结构

| 目录 | 说明 |
| --- | --- |
| [`incremental-graph/`](incremental-graph/README.md) | 核心增量代码图后端（`:4173`）、独立 Web 前端（`:4174`）、MCP Server、VS Code 扩展、共享 Kotlin 客户端及 Android / PICO 前端 |
| [`Listen-MCP/`](Listen-MCP/) | VS Code 本地 AI 活动监控与会话线索推送扩展 |
| [`docs/`](docs/) | 架构总览、产品说明、设计纪要与验收清单 |

## PICO v2 客户端

PICO v2 工程源码位于 [`incremental-graph/frontends/picov2/`](incremental-graph/frontends/picov2/)，工程内说明见 [`incremental-graph/frontends/picov2/README.md`](incremental-graph/frontends/picov2/README.md)。`incremental-graph/frontends/pico/` 是旧版客户端目录，请勿与 v2 混淆。

PICO 头显连接电脑上的实时服务时，需要电脑端运行 RepoSpace 监听器。推荐在电脑的 VS Code 安装并使用 RepoSpace 插件启动服务，之后头显和电脑连接到彼此可访问的同一局域网，并通过电脑的局域网 IPv4 地址连接。完整的插件启动步骤、防火墙设置和客户端地址格式见 [`incremental-graph/README.md`](incremental-graph/README.md#局域网部署)。

> 注：早期文档中提及的 `history-replay/`、`开工/`、`bridge/`、`3D视觉/`、`experiments/` 等历史目录已退役或不在本分支中；实际入口均以 `incremental-graph/` 与 `Listen-MCP/` 为准。

## 快速开始

```powershell
# 启动实时监听后端（默认 :4173）
cd incremental-graph
npm start

# 运行核心自动化测试
npm test
```

## 文档导航

- [架构总览与模块完成度报告](docs/architecture-and-status.md) — 系统拓扑、P0/P1/P2 能力现状与真实边界
- [产品说明](docs/incremental-graph-product.md) — 本地增量代码图产品边界与使用方式
- [验收清单](docs/incremental-graph-checklist.md) — 任务演进与验证记录
- [Archify 复用核查](docs/archify-reuse.md) — 上游与 fork 复用说明
- [早期设计纪要 (2026-12-16)](docs/2026-12-16-design-notes.md) — 项目启动期核心需求推导
