# 多图工作台与分层计量

从 RepoSpace 根目录执行。需要支持 JSON 模块的 Node.js，实测 v25.6.1。

```sh
node history-replay/demo.mjs
```

打开 [多图工作台](http://127.0.0.1:4173/lab)。工作台与[空间回放](http://127.0.0.1:4173/)各有一份独立的临时工程。工作台的所有标签页共用同一份状态。关闭服务会清理样例，重启后计划、草稿、订阅和分析缓存都从头开始。

![更改 A 后，四张图共享同一快照，计划中仍保留 A 到 B 的依赖](evidence/workbench.png)

## 验收路径

1. 关闭功能分组，保留依赖关系、模块耦合及关注 C 的直接调用方。在 A 的返回表达式中键入 C，或从下方列表选择 C。此时只有编辑标记改变，取消可以清除草稿。
2. 再选 C，保存。三张图的快照摘要相同。A → C 新增，计划中的 A → B 缺失。C 的直接调用方从 B 变成 A、B。展开本次操作，只有 A 参与重析。
3. 选择 D，把返回值从 7 改为 8 并保存。全仓图显示 8，C 的调用方与连线都不变，三张图共同切换到新快照。
4. 撤销 A。两处偏差消失，D 保持 8。再次修改 A，尝试模拟失败。磁盘已更新，所有视图仍保留上次发布的结果。重试时重新分析同一轮，成功后一起发布。
5. 显式将计划改为 A 调用 C。计划升到 v2，展开「设计计划」中的关系行可查看两个版本。磁盘、实际轮次和源码摘要保持不变。此时撤销 A 会偏离新的计划。

## 逐轮计量

```sh
node history-replay/measure.mjs
node history-replay/measure.mjs --static
node history-replay/measure.mjs --replay
node history-replay/measure.mjs --ai-command "$model_dir/apple-model"
node --test history-replay/test/*.test.mjs
node history-replay/compare.mjs
```

最后一种计量模式需要先[编译本机模型程序](apple-model.md)。[计量脚本](measure.mjs)按 4、12、36 个合成模块分别执行初始、改 A、重复投递、撤销，标准输出为 12 行 JSON。每行含实际文件列表、进程及模型计量、视图 ID、耗时、回退原因和快照 ID。脚本检查增量只重析 A、重投不做额外工作、撤销恢复原摘要、无关文件增加时模型输入不增长。计量失败会以非零状态退出。

| 模式 | 改 A 时的来源 | 可以验证的内容 |
| --- | --- | --- |
| `--static` | `static` | 只从 Archify 的文件、函数和依赖事实生成说明。 |
| `--replay` | `replay` | 读取已核对的离线说明。没有启动审阅进程或调用模型。网页默认使用此模式。 |
| 默认计量 | `probe` | 启动[独立接收进程](probe.mjs)，从标准输入读取原始字节，逐字段核对 JSON 后返回离线说明。模型调用为零。 |
| `--ai-command` | `process` | 命令成功后采用其审阅结果。实际调用和提示文本字节以程序报告为准。[Swift 适配器](apple-model.swift)按模块分别调用设备模型。 |
| 程序不可用、超时或结果无效 | `unavailable` | 依赖图仍可发布，说明全部回到静态来源。保留程序失败前已报告的部分用量。 |

一次默认计量实测如下。四模块改动时的进程输入含改动前的 A、当前 A/B/C、改动路径、两条边及源码摘要。12 和 36 模块两档也各收到 619 字节，额外模块没有进入请求。该结果只验证合成样例的进程传输。模型输入另由本机模式测量。

| 四模块操作 | 重析文件 | 进程收到的字节 | 模型调用 | 输出视图数 | 本次耗时 |
| --- | --- | ---: | ---: | ---: | ---: |
| 初始 | A/B/C/D 的 index.ts | 0 | 0 | 4 | 108.90 ms |
| 改 A | A/index.ts | 619 | 0 | 4 | 100.87 ms |
| 重复 | 无 | 0 | 0 | 0 | 0.01 ms |
| 撤销 | A/index.ts | 0 | 0 | 4 | 6.07 ms |

[真实本机模型的 12 行计量记录](evidence/apple-model.jsonl)通过同一组断言。4、12、36 模块三档仅改 A 时，进程分别收到 619 字节，每档对 A、B、C 各发起一次模型调用。每档共提交 1078 字节提示文本，token 数未知。保存到发布分别耗时 25.87、27.40、40.05 秒。每档只测一次，不能据此推断耗时与工程规模的关系。

[源码读取测试](test/source-reads.test.mjs)独立统计分析期间打开的样例 TypeScript 源文件。36 个模块首次读取 36 个文件，改动时只读取 A，重复投递时没有读取，撤销时只读取 A。该检查不统计目录遍历和 TypeScript 自带运行库。

### 字段口径

- `metrics.analysisCount` 记录本轮完成的分析次数。一次分析的 `analyzed` 来自 Archify 捕获的文件列表。`attempted` 记录全量回退前的局部提取。`fallback` 为 `inventory`、`resolution` 或 `null`。目录枚举、摘要、模块聚合仍处理整个库存。
- `processCalls` 计成功启动的进程。`processFiles` 为请求涉及的去重文件，`inputBytes` 为写入标准输入的 UTF-8 JSON 字节数，包含末尾换行。`receivedBytes` 由接收端报告。程序未启动时两者都为 0。
- `modelFiles`、`modelCalls`、`promptBytes` 是程序报告的模型输入文件、请求次数和文本字节。Swift 统计 instructions 与传给 respond 的文本，未包含 SDK 内部模板和 schema。调用后没有 token 统计时 `tokens` 为 `null`。未调用时为 0。缺少回执时未知字段为 `null`，不会用请求字节推算 token 或调用次数。
- `views` 列出本次重新生成的已订阅视图。`analysisMs` 只含分析，`elapsedMs` 计服务端本次操作，包括可能的写入、分析、进程调用和投影，不含网络和渲染。`reason` 解释审阅条件或失败。`status: "idle"` 表示这次没有进入审阅步骤。重复事件的计量取顶层 `metrics`，快照内部保留原发布轮次的记录。

进程只接收固定合成代码。分析器先核对完整捕获源码的摘要、边的方向和改动路径。允许 A 从 B 切换至 C，D 为 7 或 8，附加模块为[固定生成器](sample.mjs)的 0、8 或 32 个模块。未匹配的源码只做静态分析。工作台和模型入口都没有接入用户真实仓库。

## 本地 HTTP 接口

`GET /api/lab` 获取当前状态。`POST /api/lab` 每次提交一个 JSON 对象，最多 1024 字节。浏览器须同源访问。下面的例子适用于刚启动的服务。

```sh
origin=http://127.0.0.1:4173
curl -sS "$origin/api/lab"
curl -sS "$origin/api/lab" -H "Origin: $origin" -H 'Content-Type: application/json' \
  --data '{"action":"edit","file":"A/index.ts","value":"C"}'
curl -sS "$origin/api/lab" -H "Origin: $origin" -H 'Content-Type: application/json' \
  --data '{"action":"save"}'
```

| 请求体 | 行为 |
| --- | --- |
| `{"action":"subscribe","id":"features","open":false}` | 支持 `dependencies`、`features`、`coupling`、`callers`。关闭后移出 `views`，重开只从当前快照生成该图。 |
| `{"action":"focus","id":"c"}` | 在 a、b、c、d 中选一个，局部图仅保留该模块、直接调用方和指向它的边。即使图关闭也保留选择。 |
| `{"action":"edit","file":"A/index.ts","value":"C"}` | A 只接受字符串 B 或 C。D 使用 `"file":"D/index.ts"`，只接受数字 7 或 8。输入事件只更新 `draft`。 |
| `{"action":"cancel"}` | 清除草稿。 |
| `{"action":"save"}` | 保存当前草稿后生成新一轮，无内容变化时不写入。 |
| `{"action":"fail"}` | 保存当前草稿后模拟一次生成失败。返回 HTTP 503、`retry: true` 和上次完整发布。 |
| `{"action":"retry"}` | 重试落盘后未发布的轮次。期间可调整订阅和焦点，其余写操作会被拒绝。 |
| `{"action":"repeat"}` | 重投已成功发布的事件。返回 `duplicate`，不重算。 |
| `{"action":"undo"}` | 只将 A 恢复为调用 B，保留 D 和当前计划。 |
| `{"action":"plan","target":"C"}` | 显式选择 B 或 C。仅目标变化时增加版本并重算偏差，不写文件或分析源码。 |

**响应中的三类状态**　`plan` 与 `history` 保存独立设计及其版本，B 始终调用 C，D 独立。`snapshot.sequence` 和 `snapshot.snapshotId` 分别表示已发布轮次及内容摘要。`snapshot.drift` 对照当前计划给出新增和缺失的边。`disk` 表示已写入的样例值，`draft` 是尚未落盘的编辑。失败时这三类状态可以不同。

**发布**　`views` 只含已打开的图。每张图带 `id`、`scope`、`snapshotId`、`nodes` 和 `edges`。全仓范围是 `all`，局部范围是关注模块 ID。节点 `revision` 是单文件内容摘要前八位。功能图带分类和文件证据，耦合图带入度、出度与不稳定度。所有图共用底层 `snapshot`。订阅变更不会重复调用分析器。当前接口通过请求响应发布，没有跨标签页推送。

**错误**　无效字段返回 400，跨源写入返回 403，操作顺序冲突返回 409，超出请求大小返回 413，非 JSON 返回 415。写入或生成失败返回 503，参照 `error` 与 `retry` 判断草稿是否已保存。审阅程序失败可以使用静态结果完成发布。

[接口与并发测试](test/lab.test.mjs)覆盖输入、取消、订阅切换、迟到结果、失败与重试。[计量测试](test/measure.test.mjs)及[审阅测试](test/ai.test.mjs)覆盖接收端校验、未知源码、旧程序缺少用量、部分调用后失败。
