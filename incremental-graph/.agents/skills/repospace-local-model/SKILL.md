---
name: repospace-local-model
description: "Run RepoSpace architecture tasks with a small local model (1–3B, e.g. Ollama qwen2.5:1.5b) through the bounded skill pipeline: deterministic evidence assembly, JSON-schema constrained decoding, a citable-path whitelist, strict grounding validation, and at most one repair turn. Use when the host model is a small local model and the task is module classification, architecture Q&A, or a small refactoring plan."
---

# RepoSpace Local Model（本地小模型 Skill）

给 1–3B 本地模型（默认 `ollama qwen2.5:1.5b`）用的 RepoSpace 架构任务契约。
大模型 / 云端模型、需要画图或改代码时，请改用 `../archify-live/SKILL.md` 的 MCP 工具。

## 1. 三条铁律

1. **一次只做一件事**：`classify`（模块归类）/ `question`（架构问答）/ `plan`（小步计划）三选一，不混合。
2. **只依据证据说话**：引用路径必须逐字来自提示里的「可引用路径」；证据不足就回答“证据不足以回答”，`confidence` 填 `low`，并仍引用一条最相关证据。
3. **只输出 JSON**：不要 Markdown、不要解释段落；校验失败时按「存在的问题」逐条修复，最多 1 次。

## 2. 直接运行（确定性、可复现）

在 `incremental-graph/` 下执行（需本地 Ollama 已启动，模型已安装）：

```bash
# 归类一个模块
node scripts/local-model-agent.mjs --source <repo> --kind classify --module src/billing --json

# 架构问答（可指定入口文件与函数）
node scripts/local-model-agent.mjs --source <repo> --kind question \
  --request "结算入口依赖了哪些函数或模块？" --entry src/billing/checkout.ts --json

# 小步计划
node scripts/local-model-agent.mjs --source <repo> --kind plan \
  --request "把优惠券校验从结算模块中独立出来" --entry src/billing/checkout.ts --json
```

常用参数：`--model qwen2.5:1.5b`、`--endpoint http://127.0.0.1:11434`、`--max-repair 1`、
`--data <dataRoot>`（若其中存在 `ai-understanding.json`，会自动作为“模块功能理解”证据）、
`--command "<可执行文件>"`（用脚本/其他模型实现同一 stdin/stdout 契约，便于测试）。

> 不要绕过 `prepareAgentTask` 自己拼长提示或让模型读全仓：上下文越长，1.5B 模型越容易漏掉约束。

## 3. 输出契约

| 任务 | 必填字段 | 约束 |
| --- | --- | --- |
| `classify` | `domain` `title` `explanation` `keyFunctions` | `domain` 2~8 个中文字、不含 `/`；`explanation` 20~80 字；`keyFunctions` ≤4 个且必须出现在给定函数名中 |
| `question` | `answer` `citations` `confidence` | `answer` 40~120 字；`citations` 1~3 条，`path` ∈ 可引用路径，`line` 可选；`confidence` ∈ `high/medium/low` |
| `plan` | `summary` `steps` `risks` | `steps` 2~4 步，每步 `title`/`detail`/`files`（优先用「可引用路径」已有文件；新文件必须位于已有模块目录下）；`risks` 0~2 条 |

## 4. 证据从哪来（不读全仓）

`prepareAgentTask(index, request, options)` 按顺序拼装提示，每段都有长度上限：

1. **静态诊断**：`explainArchitecture(graph)`（本地 AST，0 token）——一句话结论 + 规模最大的 4 个模块；
2. **模块功能理解缓存**：`ai-understanding.json` 或注入的 `records`——模块 id / 功能域 / 标题 / 解释（截断 64 字）；
3. **入口阅读证据**（传了 `--entry` 或问题里直接提到仓库文件路径时）：入口规模、函数列表、调用方、依赖、最多 16 行源码节选；
4. **可引用路径白名单**：按模块规模挑选 ≤44 条（入口文件优先），模型只能引用这里的路径。

## 5. 运行时做了什么（`src/lib/small-model-agent.mjs`）

- `routeTask(request, { kind })`：显式 `kind` 优先；否则按关键词确定性路由（归类→classify，计划/重构/修复→plan，其余→question）。
- `prepareAgentTask`：上述证据装配 + 对应的 `validate(raw)` 与 `checks(value)`。
- `runAgentTask`：
  1. **约束解码**：Ollama `/api/chat` 的 `format` 直接传 `OUTPUT_SCHEMAS[kind]`（若服务端拒绝则退回 `format: "json"`）；
  2. **严格校验**：字段类型/长度、引用白名单、关键词函数存在性、计划文件存在性（或位于已有模块目录下的新文件）；
  3. **修复回合**：把「上次输出片段 + 错误列表」附在原证据后要求重新输出完整 JSON，默认 `maxRepair=1`；
  4. **可追溯**：返回 `attempts[]`（每次调用的错误、字符数、耗时、输出片段）、`usage`、`verification.checks`；失败时 `ok=false` 且 `result=null`，**绝不编造结果**。

## 6. 评测与回归

```bash
# 合成 fixture（4 模块 6 文件、无私有代码）：baseline vs engineered
node scripts/small-model-eval.mjs --model qwen2.5:1.5b
# → docs/small-model-eval.json + docs/small-model-eval.md
```

- **baseline**：同一份证据、同模型、单次自由 JSON 提示（无 Schema、无白名单校验、无修复）。
- **engineered**：本 Skill 运行时。
- 指标：可解析 JSON 率、结构合法率、证据可溯源率、要点命中率、「结构+溯源+要点」全通过率、调用次数、耗时、提示字符数。
- 单元测试（不依赖 Ollama，用 `--command` 桩）：`node --test test/small-model-agent.test.mjs`。

## 7. 常见失败与处理

| 现象 | 处理 |
| --- | --- |
| `模型返回不是有效 JSON` | 运行时自动进入修复回合；仍失败则 `ok=false`，检查本地模型是否支持 `format: "json"` |
| `引用路径不在可引用路径中` | 修复回合会把错误回传；确认入口文件确实在图中（`--entry` 必须是仓库相对路径） |
| `keyFunctions 含不存在的函数` | 模型编造了函数名；修复回合提示后通常能改对，否则该模块记为失败，不要写入理解缓存 |
| 调用超时 / 连接拒绝 | 检查 `ollama serve` 与 `--endpoint`；`--timeout-ms` 默认 120000 |
| 证据里没有答案 | 期望输出为“证据不足以回答” + `confidence: low` + 1 条最相关引用，而不是猜测 |
