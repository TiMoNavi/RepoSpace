# PICO 离线演示数据（真实后端抓取）

本目录的 JSON 全部来自真实运行的 incremental-graph 后端（`node src/cli.mjs watch`），由脚本
`incremental-graph/scripts/capture-pico-demo.mjs` 驱动一个脚本化场景抓取，没有手写或伪造数据。
除 `events.json`（由真实 SSE 流整理成数组）和 `manifest.json` 外，其余文件都是 HTTP 响应体原文。

## 如何重新抓取

```bash
cd incremental-graph
node scripts/capture-pico-demo.mjs            # 覆盖写入本目录
node scripts/capture-pico-demo.mjs --out <目录> --keep-temp
```

脚本在系统临时目录复制一个三层结账项目（`src/ui` -> `src/service` -> `src/data`），写入
`.repospace/ideal/checkout-ideal.json`（含 bindings）和分支规格（禁止 `src/ui -> src/data`），
用随机空闲端口（不会用 4173）和独立 `--out` 启动后端（`--drift-grace-ms 0 --drift-grace-turns 1`，
`--sync-mode hybrid`），再真实写文件触发文件监听。结束后关闭后端并删除临时目录。
首次启动索引可能要十几秒到几十秒，脚本最多等 240 秒。

## 目录结构

`manifest.json` 列出阶段；每个阶段目录含 `catalog.json`、`diagrams/<图 id>.json`、`ideal.json`、
`drift.json`、`events.json`。额外附带 `drift-timeline.json`、`workbench.json`、`watches.json`（同样是接口原文）。

- 图 id 里的冒号在文件名中替换为双下划线：目录项 `custom:checkout-tracked` 存为
  `diagrams/custom__checkout-tracked.json`（接口是 `/api/authored/checkout-tracked`）。manifest 的
  `trackedDiagramFile` 也给出了文件名。
- `events.json` 是 `[{event, id?, data}]`，`data` 是已解析的 JSON 对象（真实 SSE 的 data 行内容）。
- `ai-windows-3d` 和 `watch:*` 目录项没有 JSON 接口，未保存，记录在 manifest 的 `omissions`。
- 总大小约 0.5 MB，没有裁剪任何图。

## 各阶段

| 阶段 | 内容 | 偏离状态 |
| --- | --- | --- |
| 00-baseline | 干净基线，界面→服务→数据层 | 无 |
| 01-normal-change | 订单服务内新增 `pricing.ts` 并被 `order-service.ts` 调用；SSE `update` 的 `changed` 为这两个文件 | 无 |
| 02-sequence-tracked | 用 `POST /api/tracked`（与 MCP `archify_track_user_flow` 相同）登记 `checkout-tracked`，随后新增 `audit.ts` 并在 `createOrder` 里调用；`before/` 是登记后、改代码前的快照 | 无 |
| 03-violation-red | `src/ui/checkout.ts` 直接导入 `../data/order-repository.js`，违反规则 | 深红 `red` |
| 04-deferred-light-red | 对该偏离 `POST /api/drift/<driftId>/defer` | 浅红 `light_red` |

02 阶段对比：`02-sequence-tracked/before/diagrams/local-sequence.json`（9 条 messages）与
`02-sequence-tracked/diagrams/local-sequence.json`（10 条）不同，`custom__checkout-tracked.json` 同样由 9 条变 10 条；
新增的参与者是 `auto-…`（`pricing`、`audit`），新增消息是 `recordAudit()`。时序图 JSON 的字段是
`participants[]`（`id/type/label/sublabel`）和 `messages[]`（`id/from/to/label/variant/y`），没有 `steps`。

## 变红的元素

- 偏离 id：`drift-3cd954cde9b4`（kind `forbidden-edge`，标题“禁止依赖违规：src/ui -> src/data”；id 由内容哈希得出，重抓大概率相同，以 `drift.json` 为准）。
- 模块：`src/ui`、`src/data`（`drift.json` 的 `byModule`）；文件：`src/ui/checkout.ts`、`src/data/order-repository.ts`；
  边：`byEdge` 键 `src/ui\u0000src/data`。
- `driftState` 出现位置：`dependency-3d` 的 `graph.modules[].driftState/driftIds/driftReasons`；
  `galaxy-3d` 的 `liveDataset.clustersDef[]` 及其 `groups[]`、`systems[]` 的 `driftState`，`meta.driftAlertCount/driftDeferredCount`；
  `local-sequence` 与自定义时序图的 `participants[].driftState`（03/04 里是 `ui`、`repository`）；
  所有图都带顶层 `driftOverlay`（`summary/byModule/byFile/byEdge`，`visualState` 为 `red` 或 `light_red`）。

## 限制

- 场景很小（3 个模块），不代表大仓库的数据量和耗时。
- 理想架构只用于 `/api/ideal` 的模块归属和功能架构图命名；这个后端版本里偏离由分支规格里的“禁止依赖”规则产生，
  理想图里缺少 ui->data 连线本身不会触发偏离。
- 时间戳、digest、driftId 每次抓取都会不同。
- `workbench.json` 是 `GET /api/workbench` 的结果；`/api/workbench/slots` 只有写入方法，没有调用。

## 补充（后端更新后重新抓取）

后端 `decoratedDiagram` 现在会把精确着色写进 JSON：功能架构图、目录树、时序图的节点与连线都带
逐项 `driftState`（`red` / `light_red`）。第 03 阶段功能架构图里“订单数据层”“结账界面”两个组件为红，
它们之间的连线为红；第 04 阶段同一批变为浅红。重新抓取命令：`node scripts/capture-pico-demo.mjs`。

注意：这里的偏离由分支规则“禁止依赖: src/ui -> src/data”触发，不是由理想架构图本身触发。
