# RepoSpace

**面向 AI 辅助编程（Vibe Coding）的实时代码可视化与架构守卫工作台。**

基于 [Archify](https://github.com/tt-a1i/archify)（Apache-2.0，`incremental-graph/vendor/archify`）二次开发，在其分析与渲染底座外构建了跨轮次增量索引、`.repospace/` 分支契约、持续偏离检测与告警叠加层、理想蓝图提案审批、历史快照回放以及 Web / Android / PICO 多端实时联动。

## 当前仓库结构

| 目录 | 说明 |
| --- | --- |
| [`incremental-graph/`](incremental-graph/README.md) | 核心增量代码图后端（`:4173`）、独立 Web 前端（`:4174`）、MCP Server、VS Code 扩展、共享 Kotlin 客户端及 Android / PICO 前端 |
| [`Listen-MCP/`](Listen-MCP/) | VS Code 本地 AI 活动监控与会话线索推送扩展 |
| [`docs/`](docs/) | 架构总览、产品说明、设计纪要与验收清单 |

> 注：早期文档中提及的 `history-replay/`、`开工/`、`bridge/`、`3D视觉/`、`experiments/` 等历史目录已退役或不在本分支中；实际入口均以 `incremental-graph/` 与 `Listen-MCP/` 为准。

## 快速开始

```powershell
# 启动实时监听后端（默认 :4173）
cd incremental-graph
npm start

# 运行核心自动化测试
npm test
```

## Android APK 构建（仓库根目录 / 提交构建机）

仓库根目录本身就是一个可构建的 Gradle 工程：`settings.gradle.kts` 把 `:app` 指向 `incremental-graph/frontends/android/app`，并复用 `incremental-graph/frontends/android/gradle/libs.versions.toml`。因此在仓库根目录直接执行即可（CI / vibelab 构建机使用系统 Gradle 8.11.1）：

```bash
gradle assembleRelease        # → incremental-graph/frontends/android/app/build/outputs/apk/release/app-release-unsigned.apk
gradle assembleDebug
```

也可以进入 Android 子工程使用自带 Wrapper（Gradle 8.13）：`cd incremental-graph/frontends/android && ./gradlew :app:assembleDebug`。
AGP 固定在 `8.10.1`（同时兼容 Gradle 8.11.1 与 8.13）；请勿单独升级 AGP 到 8.11+，否则系统 Gradle 8.11.1 会因最低版本要求（8.13）而报错。

## 文档导航

- [架构总览与模块完成度报告](docs/architecture-and-status.md) — 系统拓扑、P0/P1/P2 能力现状与真实边界
- [产品说明](docs/incremental-graph-product.md) — 本地增量代码图产品边界与使用方式
- [验收清单](docs/incremental-graph-checklist.md) — 任务演进与验证记录
- [Archify 复用核查](docs/archify-reuse.md) — 上游与 fork 复用说明
- [早期设计纪要 (2026-12-16)](docs/2026-12-16-design-notes.md) — 项目启动期核心需求推导
