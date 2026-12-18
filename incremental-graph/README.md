# RepoSpace 增量代码图

RepoSpace 在开发电脑上监视代码仓库，通过本地静态分析生成并更新代码结构图。VS Code 扩展负责把监听服务、仪表盘、MCP 和 Archify Skill 接入日常开发流程。Web、Android 和 PICO 客户端可通过局域网访问同一台电脑上的服务。

监听器、索引和图表渲染在本机完成，不会为代码分析调用大模型。通过 MCP 创作或解释图表时，宿主 AI 仍会按其自身规则使用模型。

## 快速开始

需要 Node.js 20 或更高版本。默认示例监视仓库内的 `vendor/archify`。

```powershell
Set-Location "D:\VR\PICO Space Pro\Repo\RepoSpace\incremental-graph"
npm start
```

等待终端显示 `Watch ready` 后，在运行服务的电脑打开 <http://127.0.0.1:4173/>。按 Ctrl+C 停止。Web 页面会持续连接监听服务，单独打开生成的 HTML 文件只会看到静态快照。

如需在手机、平板或 PICO 头显上浏览，请按下面的“局域网部署”配置。仅把服务绑定到 `0.0.0.0` 还不够，浏览器页面也必须把 API 地址指向开发电脑的局域网 IP。

## 局域网部署

### 连接方式

```text
开发电脑上的 VS Code 插件 / Node.js 监听器
        │  HTTP API、SSE 实时事件（TCP 4173）
        ├── Web 仪表盘（TCP 4174）
        ├── Android 客户端
        └── PICO 客户端
```

电脑和客户端设备需要连接同一可信局域网。监听进程运行在开发电脑上，源码也由这台电脑读取。设备只访问图表服务，不需要复制代码仓库到设备上。

### 方式一：VS Code 插件启动监听器

在开发电脑的仓库目录打包并安装扩展：

```powershell
npm run vscode:package
```

输出文件为 `archify-live-graphs.vsix`。在 VS Code 执行 `Extensions: Install from VSIX...` 并选择该文件，随后打开要监视的代码仓库。

在该工作区的 VS Code 设置中配置监听地址和端口。`.vscode/settings.json` 示例：

```json
{
  "archify.host": "0.0.0.0",
  "archify.port": 4173,
  "archify.uiPort": 4174,
  "archify.projectRoot": ".",
  "archify.dataRoot": ".archify-live"
}
```

`archify.projectRoot` 应指向要分析的源码仓库根目录。启动命令面板中的 `Archify: Open Live Graphs`，让插件启动共享监听器。在插件视图或本机浏览器中可以使用仪表盘。

在手机、平板或 PICO 浏览器打开 `http://192.168.1.20:4174/?api=http://192.168.1.20:4173`。查询参数会让网页 API 指向电脑的局域网地址，避免浏览器把 `127.0.0.1` 误认为设备自身。若只需访问 API 的原生 Android/PICO 客户端，将 API 地址配置为 `http://192.168.1.20:4173`。

### 方式二：命令行启动监听器

没有使用 VS Code 扩展时，在 `incremental-graph` 目录运行以下命令。将源码路径改成实际项目路径：

```powershell
node .\src\cli.mjs watch `
  --source "D:\Work\MyProject" `
  --flow .\flows\archify-render.json `
  --out .\data-lan `
  --host 0.0.0.0 `
  --port 4173 `
  --ui-port 4174 `
  --sync-mode hybrid
```

将 `192.168.1.20` 替换成电脑当前的局域网 IPv4 地址，然后在客户端打开 `http://192.168.1.20:4174/?api=http://192.168.1.20:4173`。前端和 API 都由监听进程提供。使用不同源码仓库时，应按该仓库调整 `--source`、流程配置和输出目录。`--flow` 未指定时会使用结账示例流程，正式分析其他项目时建议指定与项目匹配的流程文件。

### Windows 网络设置

1. 在开发电脑执行 `ipconfig`，找到正在使用的 Wi-Fi 或以太网适配器的 IPv4 地址。不要填写 `127.0.0.1` 或 `0.0.0.0` 作为客户端访问地址。
2. 首次启动 Node.js 时，如果 Windows Defender 防火墙弹出提示，只允许“专用网络”访问。也可以在防火墙中为当前专用网络放行 TCP 4173 和 4174。
3. 确认手机、平板或头显没有连到访客 Wi-Fi、移动网络或与电脑隔离的 VLAN。路由器的 AP/client isolation 也会阻断设备间通信。
4. 在客户端浏览器打开 `http://电脑局域网IPv4:4174/?api=http://电脑局域网IPv4:4173`。若网页能打开但显示 API 离线，检查链接中的 IP 和端口是否正确，并确认 TCP 4173 可达。

服务没有用户登录或身份认证，仅适合可信的局域网。不要将端口映射到公网或在不可信网络中开放。Host / Origin 来源检查不能代替身份认证。

## 配合电脑端插件使用

日常使用需要一台运行 VS Code 和监听服务的电脑。电脑端负责读取工作区源码、保存增量索引和历史数据，并通过 HTTP API 与 SSE 向 Web、Android、PICO 客户端提供更新。手机、平板或头显不会自动读取电脑上的 IDE 状态。

扩展安装后，在 VS Code 打开项目并执行 `Archify: Open Live Graphs`。如需让 AI 助手通过 MCP 读取图表或记录用户操作，再执行 `Archify: Install Skills and Workspace MCP (VS Code & Codex)`。该命令会在当前工作区安装 Skill 和 MCP 运行副本，并写入相应的 VS Code / Codex 配置；现有配置会保留。之后按 VS Code 或 Codex 的提示启用工作区 MCP。仅浏览图表不要求连接 AI 助手。

默认同步模式为 `hybrid`。AI 对话轮次由集成的宿主工具提交时，变更可在轮次结束后合并刷新；没有活动轮次时按文件保存防抖更新。可在设置中切换 `archify.syncMode` 为 `save` 或 `turn`。监听器不会自行启动 AI 对话或读取未保存的编辑器缓冲区。

多个 VS Code 窗口和 MCP 客户端可以共用同一个监听进程，但源码目录、端口、流程配置和数据目录必须一致。避免为相同源码启动多个使用相同端口或输出目录的监听器。

## 图表、历史与架构蓝图

图表由本地索引和配置生成。支持的视图及其数据字段以当前仪表盘和 `frontends/README.md` 为准。文件增删改会触发受影响索引和视图的更新。静态分析主要基于 JavaScript / TypeScript 语法和可解析的导入关系，动态加载、运行时分支及跨语言调用可能无法完整呈现。

实时监听服务会保存图表快照、结构差异和更新历史，供仪表盘历史页查看和回放。回放不会修改源码或回滚当前图表。默认输出和历史数据保存在配置的 `data` 目录，使用 VS Code 扩展时通常位于工作区的 `.archify-live`。

仓库中的 `.repospace/ideal/` 可保存理想架构蓝图。蓝图与当前代码结构的对应关系用于覆盖率和偏离检查。结构变化提示需要开发者结合源码证据复核，静态图表不能证明业务行为或语义正确。

《新设计文档》与《视频文案设计》描述了 RepoSpace 的目标体验和演示方向，其中包含跨端空间工作台、PICO 多窗口与物品栏等产品设想。具体功能是否可用，应以当前客户端代码和实际运行结果为准。文档位于上级目录 `../docs/`。

## PICO 版本源码位置

当前单独维护的 PICO v2 客户端位于 [`frontends/picov2/`](frontends/picov2/)，Android Studio 工程根目录就是该文件夹。其应用源码主要位于 `frontends/picov2/app/src/main/java/`，PICO 客户端的构建、连接方式、演示模式与当前已知状态见 [`frontends/picov2/README.md`](frontends/picov2/README.md)。

`frontends/pico/` 是较早的 PICO 客户端工程，和 `frontends/picov2/` 是两个独立工程。需要查看或构建本文档所说的 PICO v2 时，请进入 `frontends/picov2/`，不要把旧版目录当成当前 v2 源码入口。PICO 设备连接实时数据仍需开发电脑运行 RepoSpace 监听服务；若使用 VS Code 工作流，应由电脑端 RepoSpace 插件启动监听器。电脑与头显需处于可互通的同一局域网，设备访问电脑的局域网 IPv4 地址，不能使用电脑上的 `127.0.0.1`。

## 常用命令

```powershell
npm start             # 监视默认示例仓库
npm run demo          # 监视当前 incremental-graph 仓库
npm run build         # 执行一次构建
npm test              # 运行单元测试
npm run test:e2e      # 运行端到端监听测试
npm run vscode:package # 打包 VS Code 扩展
```

运行测试前先停止写入相同输出目录的监听器。`npm run test:e2e` 会创建临时源码副本和输出目录进行验证。

## 数据、安全与限制

- 索引、监听、增量计算和图表渲染在本机进行，不调用模型。通过 MCP 创作图表或让宿主 AI 分析变化时，会使用宿主 AI 的常规模型额度。
- MCP 返回有限的结构信息和摘要，不会持久保存完整源码或完整 AI 对话。会话活动线索只用于提示时间和工作区上的可能关联，不能证明某次对话导致了代码变更。
- `data/`、`.archify-live/` 等输出目录包含索引、缓存和历史数据。不要把敏感项目的这些数据发布到不可信位置。
- 本项目面向可信开发机和局域网的单机使用。当前服务没有用户身份鉴权和多人隔离机制。

## 目录导航

- `src/`：命令行入口、文件监听、索引和本地 API。
- `frontends/web/`：Web 仪表盘与浏览器端连接代码。
- `frontends/android/`、`frontends/pico/`：原生客户端工程。
- `vscode-extension/`：VS Code 扩展与随扩展分发的 Skill。
- `flows/`：流程图及功能分组配置。
- `vendor/archify/`：Archify 渲染器与解析依赖。
- `docs/`：增量图实现说明和历史设计材料。
