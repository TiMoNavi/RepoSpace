# RepoSpace 四模块回放

从 RepoSpace 根目录运行。实测 Node.js 25.6.1，无需安装 npm 包。分析器、TypeScript 和界面资源均已在仓库中。

```sh
node --test replay/test/*.test.mjs
node replay/compare.mjs
node replay/demo.mjs
```

打开 [http://127.0.0.1:4173/](http://127.0.0.1:4173/)，用 Ctrl+C 停止。端口被占用时可用 `PORT=4174 node replay/demo.mjs`。页面只操作本进程新建的临时样例。启动时扫描一次，后续操作直接改写临时文件。所有打开该地址的标签页共用同一个回放进程，演示时使用一个标签页。

同一个服务还提供[多图工作台](http://127.0.0.1:4173/lab)。工作台使用单独的临时工程，可输入新值、调整订阅、查看计划历史和每次操作的用量。参见[工作台文档](lab.md)。

## 一分钟演示

| 时间 | 操作 | 观察 |
| --- | --- | --- |
| 0–10 秒 | 初始依赖图点 C | A → B → C，右侧直接依赖方只有 B，D 独立。 |
| 10–20 秒 | 点「改动 A」 | 自动更新，底部只显示重析 A/index.ts。绿色实线新增 A → C，红色虚线标出缺失的 A → B。 |
| 20–30 秒 | 再点 C，切到「功能树」 | A、B 都高亮，D 淡化。C 的说明有文件名、符号与来源。 |
| 30–45 秒 | 切「空间视图」，左右横移，拖动旋转，再切侧面、背面 | 节点按深度变化，远近节点移动幅度不同。C 保持选中。 |
| 45–50 秒 | 点「重复投递」 | 显示无需重算。轮次和快照不变。 |
| 50–60 秒 | 点「撤销」，切回「依赖图」 | C 的直接依赖方恢复为 B，差异消失，内容摘要恢复初值。 |

可另试「模拟失败」。预览会在临时文件已写入后注入一次生成错误，三个视图仍显示原结果。点「重试」会提交同一轮次的完整结果。刷新页面可以重新取得当前已发布快照。

## 入口与待接入接口

以 `94a291f` 为开发前基线。该分支包含 Archify 和独立 Kotlin 面板。根目录项目说明提到的 Windows Bridge、IDE 轮次钩子、增量知识库、RepoSpace Web 和 PICO 应用宿主均未在这个基线中找到。Archify 自带的工作台和网站各有自己的用途。此次只增加本地回放适配器和预览页。

| 阶段 | 当前入口和输出 | 接入产品时 |
| --- | --- | --- |
| 文件落盘与轮次完成 | [demo.mjs](demo.mjs) 修改 [sample.mjs](sample.mjs) 创建的临时工作树，调用 [turns.mjs](turns.mjs) 的 `turnEnded` | Bridge 在编辑全部落盘后发一次事件，附单调递增的 `sequence` 和完整的仓库相对路径列表 `changedFiles`。 |
| 更新依赖事实 | [graph.mjs](graph.mjs) 用 [extractFacts](../archify/archify/modules/code-analysis/lib/analysis.mjs) 提取文件、导入、函数，按文件替换缓存，再用 [buildModuleGraph](../archify/archify/modules/code-analysis/graphs/module.mjs) 聚合图 | 一个工作树对应一个回放实例。将来可用持久化的文件事实库提供相同输入。 |
| 生成功能说明 | [ai.mjs](ai.mjs) 严格限定合成样例，输出带文件、符号与快照的分类和说明 | 真实项目需单独设计数据授权与源码范围。依赖边与入度始终由静态分析提供。 |
| 发布 | `turnEnded` 返回 `{outcome, snapshot}`。浏览器在请求成功后接收同一对象，按 `sequence` 和 `snapshotId` 校验，跨视图按模块 ID 保留选择 | Bridge 将 `published` 的完整结果一次性通知前端。未接入真实对话系统，也没有跨客户端推送。 |
| PICO | [pico.mjs](pico.mjs) 从同一图导出 architecture JSON | 宿主解析后将组件 ID 回传为选中项，并根据相同快照处理更新。 |

最小调用可在仓库根目录用 `node --input-type=module` 运行以下代码。

```js
import { sample } from './replay/sample.mjs';
import { createReplay } from './replay/turns.mjs';

const fixture = sample();
try {
  const replay = createReplay(fixture.root);
  await replay.turnEnded({ sequence: 0 });
  fixture.edit(true);
  const result = await replay.turnEnded({ sequence: 1, changedFiles: ['A/index.ts'] });
  console.log(result.snapshot.metrics, result.snapshot.graph.edges);
} finally {
  fixture.dispose();
}
```

### 数据和故障语义

- 初次全量捕获。样例中的增量轮次将 Archify 的 `include` 限为脏文件。仅对精确形如 `../C/index` 的静态相对导入，用缓存的目标文件清单重连。删除导入时旧出边随文件事实整体删除。目录枚举、内容摘要和模块聚合仍会遍历库存，局部提取只减少源码重析。这里没有增量更新跨文件调用图或全部诊断。
- 仅支持样例形态的无配置 TypeScript 工程。清单改变、配置项目、解析不确定、缩写路径或动态导入时退回 Archify 全量。记录 `metrics.analyzed`、`attempted`、`elapsedMs`、`fallback`。明确传 `changedFiles: []` 表示该轮无改动，仍会处理此前未发布的路径。省略变更清单时全量捕获。宿主有责任完整报告变更。
- `snapshotId` 是按路径排序的捕获源码表经 [Archify documentDigest](../archify/archify/modules/code-analysis/lib/snapshot.mjs) 计算的内容摘要。它关联 `graph.repository`、`tree`、`space` 和 `ai`，作用域为这个样例。Archify 原始事实文件另有包含全部元数据的摘要。不要用这里的内容键去验证原始事实文件。
- 相同轮次并发请求共享一次计算。已发布轮次重复投递返回 `duplicate`，较老结果返回 `stale`。较新轮次继承未发布文件。语法错误、生成失败或来源不一致时保留上一份已发布快照及缓存，允许重试失败轮次。预览接口会拒绝同时写入的第二次操作，乱序另由 [并发测试](test/replay.test.mjs) 直接验证。
- 空间视图使用固定的样例布局、三维坐标、透视投影、深度排序和 SVG 渐变球体。横移和旋转都重新投影。它展示桌面浏览器效果，尚未验证头显材质和手势。

## 本机模型与回放来源

默认 `node replay/demo.mjs` 在改动后使用 [Agent 离线回放](agent-review.json)。该文件由本次开发中的另一位 Codex Agent 阅读原始与改动后的合成源码后生成，标记为 `replay`。播放时不会再调用模型。用 `node replay/demo.mjs --static` 可只看静态说明。

真实本机模型的准备命令、实测和限制见 [Apple Foundation Models 验收](apple-model.md)。使用 `node replay/review.mjs --input` 可查看进程输入。通过 `--ai-command` 传入本地可执行文件路径，进程从 stdin 收到一份 JSON，需在 60 秒内从 stdout 返回一份 JSON，格式见 [审阅样例](agent-review.json)。只对源码摘要和实际边集均匹配的改动调用进程。输入包含改动前的 A、当前 A/B/C、变更清单和边。返回值限制为三个模块各自的分类、说明、文件及符号，额外字段不会写入图。

实测本机模型返回 `process`，将 A、B 归为转发调用，C 描述为返回常量 42。缺少进程时返回 `unavailable`，C 改为静态文件数和直接依赖方数量说明，两次的依赖图完全一致。D 始终使用静态说明。来源不符、进程报错、超时或响应无效时保留静态分析。

## 增量与全量对照

2026-12-17，Node.js 25.6.1。最初的四模块回放通过 13 项测试。后续多图工作台的验证记录见[补充验收](../docs/incremental-graph-checklist.md#讨论补充任务)。独立对照在每个状态调用 [Archify check](../archify/archify/modules/code-analysis/bin/check.mjs) 输出到不同临时目录，比较模块、文件归属、完整边及权重。以下四个状态分别在干净样例及含 `vendor/util.ts`、`dist/app.ts`、`code.generated.ts` 的样例中通过。后者的构建产物被排除，另外两个文件按 generated 角色过滤。

| 事件 | 重析范围 | B、C 入度 | 完整边集 | 全量差异 |
| --- | --- | --- | --- | --- |
| 初始 | 干净样例 4 文件，干扰样例 6 文件 | 1、1 | A → B，B → C | 无 |
| 改动 | A/index.ts | 0、2 | A → C，B → C | 无 |
| 重放 | 无 | 0、2 | A → C，B → C | 无 |
| 撤销 | A/index.ts | 1、1 | A → B，B → C | 无 |

每条边权重均为 1，D 的内容与 ID 稳定，无回退。另测动态导入和省略 `/index` 时正确退回全量。

[同进程耗时对照](compare.mjs) 预热 5 轮，交替执行 20 轮，逐轮深比较图。一次实测增量中位 **2.98 ms**，全量中位 **3.94 ms**。两者均不计 CLI 启动、文件写入、模型或浏览器渲染。仅限本次四模块样例，不能推算大型项目表现。

## Kotlin 与平台验收

[原示例](../archify/pico-spatial-ui/data/architecture.example.json) 和增量结果共用现有 [ArchifyArchitectureBridge](../archify/pico-spatial-ui/src/main/kotlin/com/archify/pico/ArchifyArchitectureBridge.kt)。有 Kotlin 编译器、JVM 及 org.json JAR 时，设置 `JSON_JAR` 指向 JAR，执行以下命令。

```sh
out="$(mktemp -d)"
node replay/export-pico.mjs > "$out/changed.json"
kotlinc archify/pico-spatial-ui/src/main/kotlin/com/archify/pico/ArchifyArchitectureBridge.kt \
  replay/BridgeSmoke.kt -classpath "$JSON_JAR" -include-runtime -d "$out/smoke.jar"
java -cp "$out/smoke.jar:$JSON_JAR" BridgeSmokeKt \
  archify/pico-spatial-ui/data/architecture.example.json "$out/changed.json"
```

| 环境 | 结果 |
| --- | --- |
| 桌面浏览器 | 已验证点击 C、跨视图保留选择、前侧背面、横移、拖拽、重复事件、失败与重试、撤销。390 px 宽页面无横向溢出。另有几何测试验证前后遮挡互换及标签边界。 |
| 桌面 JVM | 临时 Temurin JRE 17.0.21.1、Kotlin 2.1.21、org.json 20240303。原示例 4 组件 3 条连接，service 的直接来源为 gateway。改动样例 4 组件 2 条连接，c 的直接来源为 a、b。烟测直接调用与面板签名相同的选择处理函数。 |
| PICO 模拟器 | 待验证。当前仓库缺应用宿主、构建工程和 SDK 接线，未启动 Compose 面板或空间窗口。 |
| PICO 真机 | 待验证。尚未实测点选、手势、旋转、材质与遮挡，无法判断是否需要改用低面数网格和线段。 |

[现有面板](../archify/pico-spatial-ui/src/main/kotlin/com/archify/pico/ArchitectureDiagram.kt) 将点击交给 `onComponentSelected`。宿主仍需持有当前快照、创建窗口和渲染场景。JVM 烟测不覆盖 Compose 事件分发。
