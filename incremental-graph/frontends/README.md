# Archify 多前端目录架构 (`frontends/`)

本目录集中管理与 Archify 本地增量代码图谱后端（默认 `http://127.0.0.1:4173`）对接的所有前端工程，统一遵循**连接层（Connection）与可视化层（Visualization）解耦**的分层结构：

| 目录 | 平台 / 运行时 | 连接层 (`connection/`) | 可视化层 (`pages/` / `views/` / `visualization/`) |
| --- | --- | --- | --- |
| `web/` | 浏览器 / VS Code Webview | `connection/archify-client.js`（统一 API 地址解析、JSON 拉取与 `/events` SSE 重连游标） | `pages/{dashboard,history,reviews}.html`、`views/{galaxy-3d-client,celesketch-3d-client}.{js,css}`（由 `src/frontend-server.mjs` 托管） |
| `shared-kotlin-client/` | Android & PICO 共享原生客户端 (`com.archify.client`) | `ArchifyBackendClient`（多端点探测 `127.0.0.1` / `10.0.2.2` / LAN）、`ArchifyContract`（`/api/...` 安全校验与目录/信封解析）、`ArchifyEventStream`（`/events` SSE 增量推送） | 无 UI 依赖，纯 Kotlin/JSON 契约与连接层 |
| `android/` | Android 平板 / 手机 (`CodeGraphAndroid`) | `com.example.codegraphandroid.connection.BackendDiagrams`（委托 `com.archify.client` + `/events` 自动刷新） | `com.example.codegraphandroid.visualization.*`（13 个 Compose 2D 与 OpenGL ES 3.0 点云/空间工作台渲染器） |
| `pico/` | PICO OS 6 Spatial (`CodeGraphVolumetric`) | `com.example.codegraphvolumetric.p4c71ae29.connection.PicoDiagramRepository`（委托 `com.archify.client` + `/events` 实时同步） | `visualization/{stage,dependency3d,galaxy3d,celesketch,planar2d}`（体积舞台 + 2D 图谱窗口） |
| `picov2/` | RepoSpace PICO v2 客户端工程 | 独立 Android Studio / Gradle 工程，连接实现和当前状态见 [`picov2/README.md`](picov2/README.md) | 当前 PICO v2 工程的代码入口；不要与旧版 `pico/` 混淆 |

## 构建与测试

- **后端 + Web 前端 + VS Code 扩展准备**：
  ```powershell
  npm test
  npm run vscode:prepare
  ```
- **Android 原生客户端 (`frontends/android`)**：
  ```powershell
  cd frontends/android
  .\gradlew.bat testDebugUnitTest assembleDebug
  ```
- **PICO Spatial 原生客户端 (`frontends/pico`)**：
  ```powershell
  cd frontends/pico
  .\gradlew.bat testDebugUnitTest assembleDebug
  ```
- **RepoSpace PICO v2 (`frontends/picov2`)**：
  ```powershell
  cd frontends/picov2
  .\gradlew.bat testDebugUnitTest assembleDebug
  ```

PICO v2 工程目录和已知状态见 [`picov2/README.md`](picov2/README.md)。连接电脑上的实时服务时，电脑端需运行监听器，头显与电脑需处于可互通的同一局域网。监听器通常由 VS Code RepoSpace 扩展启动，具体网络与插件步骤见 [`../README.md`](../README.md#局域网部署)。
