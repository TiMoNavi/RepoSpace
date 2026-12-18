# 给另一个 Agent 的复现任务书：拉取 RepoSpace 并跑出「AI 增量代码理解 + 递归功能架构」

把下面整段（从下一行开始）交给你的另一个 Agent 即可。任务分 8 个阶段，**逐阶段做完并打勾再进入下一阶段**；
任何一步失败先看“阶段 7 常见问题”，仍失败就在汇报里写明卡在哪，不允许跳过或用静态规则冒充 AI 结果。

---

你是本次复现任务的执行 Agent。目标：从 GitHub 拉取 `TiMoNavi/RepoSpace` 的
**`feat/ai-incremental-functional-architecture`** 分支，用真实本地模型（或既有模型/外部命令接口）
跑通 **AI 增量代码理解 + 递归功能架构**，在 **RepoSpace、Archify、地瓜黑客松** 三个真实仓库上出效果，
并实际打开网页版验收解释 / 源码证据 / 四级下钻 / 实时增量更新。全程中文汇报。

## 硬性约束

- 只拉取、只在这个分支/它新建的分支上工作；**不要改 `main`，不要向 `main` 推送或合并**（需要的话只推工作分支 / 提 PR）。
- **禁止伪造**：不得用静态目录规则冒充 AI 理解；模型不可用就如实记录 `status: unavailable / 静态结构`，并说明卡在哪。
- 私有仓库（地瓜黑客松，本机可能无访问权限）只用 `--link-mode local-only`，
  其源码、模型返回原文、截图都**不要提交到 git 或发到外部**；无权限就用任意公开 JS/TS 仓库替代并在汇报里写明。
- 不要把 watcher 的 `--out` 数据目录放进被监听仓库里（用 `/tmp/repospace-ai-accept/...` 这类仓库外路径）。
- 每一步记录命令、实际输出摘要和耗时，最后按“汇报模板”汇总。

## 阶段 0：拉取代码 + 基线测试

```sh
gh repo clone TiMoNavi/RepoSpace RepoSpace        # 或 git clone https://github.com/TiMoNavi/RepoSpace.git
cd RepoSpace
git fetch origin
git checkout feat/ai-incremental-functional-architecture
git log --oneline -1     # 期望头提交 e28a81f8（或其后继；记录实际 SHA）
node --version           # 需要 >= 20
cd incremental-graph
npm test                 # 期望：tests 16 / pass 16 / fail 0
npm run test:e2e         # 期望：退出码 0，最后打印 {... "tokenCalls": 0 }
```

✅ 检查点：分支正确、`npm test` 16/16、e2e 退出码 0。
（`test/ai-architecture.test.mjs` 用 `command` 测试桩验证三级能力；这一步不调用真实模型。）

## 阶段 1：准备本地模型（三选一，按顺序尝试）

**A. 本机 Ollama（推荐，零云端）**

```sh
ollama --version || brew install ollama        # Windows: 官网安装包
ollama serve &                                # 若未作为服务运行
ollama pull qwen2.5:1.5b                      # 约 1.1 GB；也可以换成任意中文能力更好的模型
ollama list                                   # 记录可用模型名
```

如果 `ollama pull` 卡在 “pulling manifest” 并提示
`redirect target not allowed ... resolves to non-public 198.18.x.x`（fake-IP 代理常见），
改为手动下载 GGUF 并导入：

```sh
curl -L -o /tmp/qwen2.5-1.5b-instruct-q4_k_m.gguf \
  https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf
printf 'FROM /tmp/qwen2.5-1.5b-instruct-q4_k_m.gguf\n' > /tmp/Modelfile.qwen
ollama create qwen2.5:1.5b -f /tmp/Modelfile.qwen
curl -s http://127.0.0.1:11434/api/tags | head -c 200     # 应列出 qwen2.5:1.5b
```

**B. 已有别的本地/远程模型或命令桥**：使用 `--ai-provider command --ai-command "<可执行命令>"`
（契约：stdin 收 `{ version: 1, system, modules: [{ id, prompt }] }`，stdout 必须返回
`{ results: [{ id, domain, title, explanation, keyFunctions }] }`；单次超时用 `--ai-timeout-ms` 调）。

**C. 都没有**：如实记录“AI 不可用”，继续跑静态回退（`/api/understanding` 会是 `status: unavailable`，
图上标签是「静态/待 AI 理解」），并在汇报里标注“模型缺失，AI 理解待验证”。不要做假模型。

## 阶段 2：准备三个测试仓库（都放到 /tmp/repospace-ai-test/ 下，别放进 RepoSpace 里）

| 仓库 | 准备方式 | 说明 |
| --- | --- | --- |
| RepoSpace（本仓库） | 就是当前 checkout 的根目录 `RepoSpace/` | 证据链接要求它是 git 仓库且 HEAD 是当前提交 |
| Archify（原版上游） | `git clone --depth 1 https://github.com/tt-a1i/archify.git /tmp/repospace-ai-test/archify` | 记录 HEAD SHA（出图时是 `694919b`） |
| 地瓜黑客松（私有） | 向同学校对私有仓库地址后 clone 到 `/tmp/repospace-ai-test/diguo`（需权限） | 跑时加 `--link-mode local-only`；无权限换公开 JS/TS 仓库并写明 |

每个仓库确认 `git -C <repo> rev-parse HEAD` 成功、`git -C <repo> remote get-url origin` 有 URL
（否则源码证据会被整体省略——这是设计行为，不是报错）。

## 阶段 3：用脚本跑三仓库的 AI 增量分析（不启服务）

在 `RepoSpace/incremental-graph/` 下（模型名换成本机实际有的）：

```sh
node scripts/ai-acceptance.mjs --label repospace \
  --source <RepoSpace 根目录> --out /tmp/repospace-ai-accept/repospace \
  --incremental incremental-graph/src/lib/empty-view.mjs

node scripts/ai-acceptance.mjs --label archify \
  --source /tmp/repospace-ai-test/archify --out /tmp/repospace-ai-accept/archify \
  --incremental archify/renderers/architecture/render-architecture.mjs

node scripts/ai-acceptance.mjs --label diguo \
  --source /tmp/repospace-ai-test/diguo --out /tmp/repospace-ai-accept/diguo \
  --link-mode local-only --incremental site/sim.js
```

每个脚本会：初始全量索引 → 逐模块调模型（后台等待完成）→ 发布 `functional-architecture` 与其子图清单 →
改一个文件 → 只重算受影响模块 → 还原文件并再算一次。脚本最后打印 JSON。

✅ 检查点（字段在脚本输出的 JSON 里）：
- `aiModules === modules`、`timings.aiInitialMs > 0`、`aiTotals.calls === modules`、`aiTotals.failed.length === 0`
- `children.total = domain + module + file` 且 `domain >= 1`、`module === modules`
- `sourceCitations > 0`、`evidence.revision` 是 40 位 SHA（diguo 带 `link_mode: "local-only"`）
- `incremental.requested` 只含 1 个模块、`incremental.usage.calls === 1`、`unchanged === modules - 1`、
  `incremental.restoredToInitialRecords === true`
- 参考量级（本机 1.5B 模型实测，供对照）：RepoSpace 495 文件 / 10 模块 / 6 域 / 79 子图 / 初始 AI 约 23 s；
  Archify 960 文件 / 36 模块 / 9 域 / 301 子图 / 初始 AI 约 100 s；地瓜 2 文件 / 1 模块 / 1 域 / 4 子图 / 约 3 s。
  （模型输出有随机性：域的数量/名字可以与参考不同，但上述结构性检查点必须满足。）
- 已生成文件：`<out>/ai-understanding.json`、`<out>/diagrams/functional-architecture.json`、
  `<out>/diagrams/functional-architecture.children.json`、`<out>/views/functional-architecture.html`。

## 阶段 4：起 watcher，实际看网页版

```sh
cd RepoSpace/incremental-graph
node src/cli.mjs watch --source <RepoSpace 根目录> --flow flows/ai-architecture.json \
  --out /tmp/repospace-ai-accept/web-data --ai --ai-provider ollama --ai-model qwen2.5:1.5b \
  --port 4173 --ui-port 4174
# 终端出现 "Watch ready"；等初始 AI 跑完（轮询 /api/understanding 直到 status=ready 且 aiModules==modules）
curl -s http://127.0.0.1:4173/api/understanding | python3 -m json.tool | head -30
```

⚠️ 端口用 **4173/4174（或 4180+ 等）**；不要用 4190——Node 的 `fetch`（undici）把它列为 bad port，脚本会报 `bad port`。

浏览器打开 **http://127.0.0.1:4174/?view=functional-architecture**，逐项确认：

1. 顶部徽标显示类似 `AI 理解 10/10 模块 · ollama · qwen2.5:1.5b`；
2. 图里是若干「功能域」节点，副标题 `AI 增量理解 10/10 个模块 · ollama · qwen2.5:1.5b`；
3. **打开解释**：单目标下钻的节点被 `<a>` 包裹，普通点击会直接跳子图 → 用 **Alt+点击** 节点
   （或先点进一个无下钻的节点）打开右下/左侧的 Semantic Passport → 点 **「解释」** 按钮 → 能看到 AI 归纳文字；
   点「返回语义护照」回到 Passport 列表；
4. **源码证据**：Passport 里有已验证来源（形如 `option() L19–24 ↗ incremental-graph/scripts/web-check.mjs`），
   链接形如 `https://github.com/TiMoNavi/RepoSpace/blob/<40位SHA>/...#L19-L24`（diguo 为 local-only，不生成链接）；
5. **四级下钻**：Passport 里点子图链接（或 Ctrl/Cmd+点击节点）依次进入
   功能域 → 模块（`· 模块`）→ 文件（`· 文件`）→ 函数（`· 函数`）；每层左上角有「返回上一级」；
   函数层能看到 `函数名() · L起–止 · 复杂度 N`，同文件内的调用边标 `N 次调用`；
6. **实时增量**：另开终端改 `RepoSpace/incremental-graph/src/lib/empty-view.mjs`（文件末尾追加
   `export const aiProbe = 1;` 即可）→ 观察 watcher 日志出现 `ai-understanding ... requested:1 generated:["incremental-graph/src"] unchanged:9` →
   约 3-6 秒内页面自动刷新、徽标短暂显示「更新中」后恢复；把文件改回再观察一次；`git -C RepoSpace status` 应干净。

✅ 检查点：1–6 全部亲眼确认（截图或控制台输出留存）。

## 阶段 5：（可选）自动浏览器验证

若本机有 Chrome 与 `playwright-core`（`incremental-graph` 下 `npm install --no-save playwright-core` 即可）：

```sh
node scripts/web-check.mjs --ui http://127.0.0.1:4174 --api http://127.0.0.1:4173 \
  --out /tmp/repospace-ai-accept/web --source <RepoSpace 根目录> \
  --edit incremental-graph/src/lib/empty-view.mjs
```

✅ 看 `/tmp/repospace-ai-accept/web/report.json`：`aiBadge` 含 `AI 理解 10/10 模块`；
`steps[].explanationShown === true`、`sourcesShown` 非空；`drilldown` 依次是 `modules / files / functions` 三级、每级 `hasParentBack: true`；
`incremental.requested === ["incremental-graph/src"]`、`undo.generated` 有值；截图 `01..07-*.png` 已生成。

## 阶段 6：换一个仓库再看（可选加分项）

用阶段 4 的同一套命令，把 `--source` 换成 `/tmp/repospace-ai-test/archify`（`--out` 换新目录、端口不变），
跑通后可看到 9 个功能域、301 张子图；Archify 顶层架构由 Archify 渲染器生成较慢（约 10–12 s），属正常。

## 阶段 7：常见问题

| 现象 | 处理 |
| --- | --- |
| `/api/understanding` 长时间 `status: unavailable` | 看 `reason`：`ollama serve` 是否在跑、`ollama list` 是否有该模型；或换 `--ai-model` / `--ai-command` |
| 网页只显示空图或徽标「AI 理解不可用 · 静态结构」 | 说明模型不可用或还没跑完；先等初始 AI 完成再刷新页面 |
| 点击节点没出现 Passport，而是直接跳走了 | 该节点有单一下钻链接，普通点击即跳转；请 **Alt+点击** 打开 Passport，或直接看子图 |
| Passport 里找不到「解释」按钮 | 该节点没有 explanation（静态回退节点本来就没有 AI 解释），或没选中节点 |
| 下钻 404 / 500 | 子图是按需渲染的：确认请求的是 `http://127.0.0.1:4173/view/functional-architecture.<kind>-<hash>.html` 且 watcher 在跑；看 watcher 日志错误 |
| `fetch failed ... bad port` | 端口撞了 Node 的 undici 黑名单（如 4190），换 4173/4174 或 4180+ |
| 大仓（Archify）更新很慢 | 顶层架构渲染 ~10 s + 首次 36 次模型调用 ~100 s，属已知限制；可等**本轮刷新的功能域/边数上限调小**的优化 |
| 证据链接没有出现 | 源目录不是 git 仓库 / 无 origin / 引用指向未提交文件（设计上会被丢弃） |

## 阶段 8：汇报模板（必须填写）

```
- 复现分支与 HEAD：<SHA>
- 环境：OS / Node / 模型（provider + model 名）/ 是否使用外部命令
- 自动化测试：npm test (__/__)，e2e (exit __)
- 三仓库实测表：仓库 | 版本 SHA | 源文件 | 模块 | AI 功能域 | 子图(域/模块/文件) | 源码引用 | 初始索引 ms | 初始 AI s(调用次数/提示字节) | 增量(重跑模块/调用/耗时)
- 网页版验收：徽标文案、解释是否可见、源码证据示例链接、下钻链 URL 与层级、实时增量观测（改前/改后/撤销）
- 截图/产物路径：
- 与参考结果的差异及原因（模型随机性、模型大小、无权限替代仓库等）：
- 阻塞/未验证项：
```

---

给执行者的快捷提醒：所有服务端口用 4173/4174；`--flow flows/ai-architecture.json` 不要省略；
`--out` 放仓库外；跑完记得 `Ctrl+C` 停 watcher；不要把 `/tmp` 下的产物提交进仓库。
