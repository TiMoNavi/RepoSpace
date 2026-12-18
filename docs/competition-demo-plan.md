# RepoSpace 比赛演示方案（PICO 空间工作台 + Android 副屏 + 本地小模型）

> 本文对应 `docs/视频文案设计.md` 的分镜，把“已实现、可当场演示”的能力串成一条 3~5 分钟的现场演示链路，并给出兜底预案。
> 交付物索引与测试结果见 `docs/pico-android-spatial-ai-delivery.md`。

## 1. 演示主线（一句话）

> RepoSpace 把“代码结构”变成多块屏幕上的实时视图：后端本地 AST 增量解析 + 本地小模型逐步理解功能域，Android 副屏、PICO 空间多窗口和 Web 仪表盘同步刷新——0 Token 静态结构是底盘，本地小模型负责“讲清楚为什么”。

## 2. 演示资产

| 资产 | 位置 | 说明 |
| --- | --- | --- |
| 后端 watcher | `incremental-graph/src/cli.mjs watch` | 本地 AST 增量解析、AI 增量理解（Ollama）、SSE `/events`、Archify HTML、MCP |
| Android 副屏 APK | `deliverables/android/repospace-codegraph-android-debug.apk` | 深色空间工作台风格；功能架构含 AI 标签、解释、源码证据；双指缩放/点选详情 |
| PICO 空间端 APK | `deliverables/pico/codegraphvolumetric-debug.apk` | 功能架构 / 文件树 / 调用时序三块 2D 面板 + 底部 3D 空间工作台卷 |
| 本地小模型 Skill | `incremental-graph/.agents/skills/repospace-local-model/SKILL.md` | 1–3B 小模型的归类 / 问答 / 计划契约与运行时 |
| 小模型评测 | `docs/small-model-eval.md` | baseline 57% → engineered 100%（qwen2.5:1.5b，7 个任务） |
| 视觉对比 | `docs/assets/android-visual/`、`docs/assets/pico-spatial/` | before / after 截图与说明 |

## 3. 赛前 5 分钟准备（一次性命令）

```bash
# 1) 本地模型（只需一次；已有 qwen2.5:1.5b 可跳过）
ollama serve &                       # 默认 127.0.0.1:11434
ollama list | grep qwen2.5:1.5b

# 2) 启动后端（以 RepoSpace 自身仓库为演示仓库；端口避开 4190）
cd incremental-graph
node src/cli.mjs watch --source .. --flow flows/ai-architecture.json \
  --out /tmp/repospace-demo-data --port 4173 --ui-port 4174 \
  --ai --ai-provider ollama --ai-model qwen2.5:1.5b
# 首次会等待 10 个模块的 AI 理解（约 1~2 分钟，qwen2.5:1.5b / M4）；
# 之后只对发生变化的模块重新调用模型。

# 3) Android 副屏
adb install -r deliverables/android/repospace-codegraph-android-debug.apk
adb reverse tcp:4173 tcp:4173     # 模拟器/真机 USB 均可直连本机后端

# 4) PICO 空间端
pico-cli emulator start            # 或保持已启动的 repospace AVD
adb install -r deliverables/pico/codegraphvolumetric-debug.apk
```

验证入口：浏览器打开 `http://127.0.0.1:4174/?view=functional-architecture`，确认副标题是 “AI 增量理解 10/10 个模块 · ollama · qwen2.5:1.5b”。

## 4. 现场脚本（按分镜）

### 镜头 A（0:00–0:40）Android 副屏：功能架构一眼看懂

1. 打开 Android App（默认深色）。顶部 `RS` 品牌标识 + 状态点（绿色=实时同步/琥珀=离线预览）→ 左侧“视图”列表（十余个视图，带类别色点与副标题）。
2. 默认停在「功能架构」：6 个功能域卡片，右上角 `AI 理解 6/6` 徽标；卡片上直接显示 `AI` 标签、模块规模（`2 个模块 · 13 个文件`）和 2 行功能解释；卡片间有带箭头和“N 次导入”标签的曲线连线。
3. 点选「核心引擎」→ 下方滑出详情卡：完整 AI 解释 + 源码证据 chips（`incremental-index.mjs:123 · update()` 这种 `文件:行` 形式）+ `下钻 · 核心引擎 · 模块`；顶部说明“来自本地增量理解”。
4. 双指缩放/拖动查看细节，点右上角「重置视角」复位。
5. 切到「Atlas 文件依赖环」「3D 依赖点云树」「空间架构工作台 3D」快速展示 2D/3D 视图切换（视觉统一：深色渐变卡片 + 玻璃描边）。
6. 切换「日间」展示亮色主题（可选）。

### 镜头 B（0:40–1:10）增量刷新：只重算变化的那一块

1. 后端终端：`tail -f /tmp/repospace-demo-data/ai-understanding.json` 或 `curl -s localhost:4173/api/understanding | jq '.lastRun'`。
2. 在编辑器里给任意一个模块文件追加一个导出函数并保存。
3. 观察：后端 SSE 推送更新 → Android 顶部状态/`功能架构` 自动刷新 → `/api/understanding` 的 `lastRun.requested` 只有 1 个模块，`unchanged` 是其它的模块；`lastRun.usage.calls == 1`。
4. 撤销改动，再次观察增量回刷（同样只调用 1 次模型）。

### 镜头 C（1:10–2:10）PICO 空间工作台：打破屏幕边界

1. 打开 PICO 端：正前方是「功能架构」2D 面板（与 Android 同一份 AI 数据：`AI 理解 6/6` 徽标、AI 标签、解释预览；点选功能域在底部展开解释与源码证据卡）；左侧「文件树」，右侧「调用时序」。
2. 下方 3D 空间工作台卷：依赖基线 Atlas / Galaxy 星云 / Celesketch 工作台（三选一切换）。
3. 口播：所有窗口共享同一后端 SSE，增量更新一次，三端同时刷新；进入 PICO 后不再受单块屏幕限制。
4. 如后端可直连（`adb reverse tcp:4173 tcp:4173` 或模拟器宿主地址），PICO 的 2D 面板每 6 秒轮询实时 JSON，切换视图/改码后自动同步；无后端时自动回退到内置的同一份 AI 结果（离线演示也不会空屏）。

### 镜头 D（2:10–2:50）本地小模型 Skill：让 1.5B 模型也能干架构活

1. 终端运行（真实调用 Ollama qwen2.5:1.5b）：

   ```bash
   cd incremental-graph
   node scripts/local-model-agent.mjs --source .. --data /tmp/repospace-demo-data \
     --kind question --request "增量索引如何判断哪些模块需要重新生成？" \
     --entry incremental-graph/src/lib/incremental-index.mjs
   ```

   展示输出：`状态：成功`、`调用次数 1`、答案 + 引用 `incremental-graph/src/lib/incremental-index.mjs`、校验项逐条 ✓。
2. 展示 `docs/small-model-eval.md` 的表格：同一模型、同一证据下，自由 JSON 提示只有 57% 全通过（结构漂移、编造文件），加 Skill 运行时后 100% 全通过，平均提示字符数还更少（863 → 704）；修复回合只在必要时触发（9 次调用含 2 次修复）。
3. 口播三点设计：证据白名单（只许引用给定路径）、Schema 约束解码（`format = JSON Schema`）、失败修复（把错误回喂一次，仍失败就明确失败，不编造）。

### 镜头 E（2:50–3:20）收尾

多端同框（Web 仪表盘 + Android + PICO 空间窗口），定格 RepoSpace Logo。
口播：AI 提升写代码的速度，RepoSpace 让项目结构始终清晰可控。

## 5. 兜底预案

| 风险 | 预案 |
| --- | --- |
| 现场网络/本地模型慢 | 主屏幕提前跑完 AI 理解并保留 `/tmp/repospace-demo-data`；演示增量时只改 1 个文件（1 次模型调用 ~2–8s） |
| Ollama 意外退出 | `ollama serve` 重启后重跑；或先用录屏/截图（`docs/assets/`）顶上 |
| PICO 模拟器首次冷启动 ANR | 提前 5 分钟启动模拟器并预热打开一次 App（冷启动后第二次秒开） |
| adb reverse 失效 | 不依赖后端也成立：Android/PICO 内置了同一份真实 AI 结果（副标题会显示离线预览）；重新 `adb reverse tcp:4173 tcp:4173` 即恢复实时 |
| 小模型输出漂移 | 演示 `local-model-agent.mjs --json`，若首答不合格会自动触发一次修复；也可直接展示 `docs/small-model-eval.json` 的原始记录 |
| 时间不够 | 必演：镜头 A（功能架构 + 详情卡）→ 镜头 B（增量只算 1 个模块）→ 镜头 D（小模型 Skill 评测）；PICO 镜头可缩为 30 秒 |

## 6. 数据与口径

- 所有演示数据来自公开仓库（RepoSpace 自身 / 合成 fixture），不涉及私有仓库源码。
- 数字口径：`docs/small-model-eval.json`（2026-12-18，qwen2.5:1.5b，7 任务：2 归类 + 3 问答 + 2 计划）；`/api/understanding` 的 `lastRun` 来自后端真实运行记录。
