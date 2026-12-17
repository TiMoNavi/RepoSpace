# Listen MCP

一个本地运行的 VS Code 活动面板，用卡片显示 Codex 会话活动、状态、上下文、工具、Skills、MCP 配置和 Git 近期改动。

## 当前实现

- 读取 Windows 默认路径 `%USERPROFILE%\\.codex\\sessions` 下的 JSONL 会话
- 按 Codex 会话 ID 合并主任务和子代理写出的多份 JSONL 记录，避免重复卡片
- 轮询最近会话，默认最多显示 50 个会话，不上传数据
- 展示任务摘要、模型、状态、上下文 token、工具和 Skills 线索
- 扫描工作区与 `~/.codex` 下的 Skill 文件及 MCP 配置名
- 读取 Git 分支和未提交文件
- 支持刷新和暂停监听

## 数据边界

- “进行中 / 已完成”根据 Codex 会话记录判断。无法识别结束事件时会按文件最近更新时间显示为空闲或完成。
- Skill、MCP 卡片显示已发现的配置。当前版本无法确认每个配置是否已加载进某一轮会话，也不会探测 MCP Server 的在线状态。
- Git 变更是工作区观察结果。除非会话日志明确包含对应路径，不会将文件改动归因给特定 AI。
- Codex 本地会话文件格式属于实现细节，升级后字段可能变化。未显示的数据会保持为空或未知。

## 本地运行

```powershell
npm install --registry=https://registry.npmjs.org
npm run compile
code --extensionDevelopmentPath="$PWD"
```

也可以在 VS Code 中打开本目录并按 `F5` 启动 Extension Development Host。

## 网页视觉预览

预览使用模拟会话数据，只展示界面样式，不读取 Codex 会话文件。

```powershell
npm run preview:build
npm run preview
```

然后打开 `http://127.0.0.1:4174/`。

## 设置

- `listenMcp.codexSessionsPath` 可指定 Codex 会话目录
- `listenMcp.scanWindowMinutes` 控制扫描时间范围
- `listenMcp.pollIntervalMs` 控制轮询间隔
- `listenMcp.maxSessions` 控制卡片数量

会话文件属于 Codex 的本地记录格式，插件默认只读取摘要和统计信息。格式随 Codex 版本变化时，个别字段可能显示为空。
