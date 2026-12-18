# 本地小模型能力评测报告（自动生成）

- 模型：`ollama/qwen2.5:1.5b`（http://127.0.0.1:11434）
- 时间：2026-12-18T16:20:45.577Z
- 任务数：7（归类 2 · 问答 3 · 计划 2）
- 对比：**baseline** = 同一份证据、同模型、单次自由 JSON 提示；**engineered** = RepoSpace 本地小模型 Skill 运行时（JSON Schema 约束解码 + 证据白名单 + 校验 + 最多 1 次修复）。

## 汇总

| 指标 | baseline | engineered |
| --- | --- | --- |
| 可解析 JSON | 100% | 100% |
| 结构合法 | 57% | 100% |
| 证据可溯源 | 100% | 100% |
| 答案命中要点 | 100% | 100% |
| 结构+溯源+要点全部通过 | 57% | 100% |
| 模型调用次数（总计） | 7 | 9（其中修复 2） |
| 平均耗时 / 任务（ms） | 1283 | 3335 |
| 平均提示字符数 | 863 | 704 |

## 逐任务明细

| 任务 | 类型 | baseline 通过 | engineered 通过 | engineered 尝试次数 | 说明 |
| --- | --- | --- | --- | --- | --- |
| classify-billing | classify | ✓ | ✓ | 2 |  |
| classify-auth | classify | ✗ | ✓ | 1 | 缺少 domain/explanation/keyFunctions |
| question-checkout-deps | question | ✓ | ✓ | 1 |  |
| question-session-token | question | ✓ | ✓ | 1 |  |
| question-email-impact | question | ✓ | ✓ | 1 |  |
| plan-coupon-extract | plan | ✗ | ✓ | 2 | summary/steps(2~4)/files 结构不完整 |
| plan-session-expiry | plan | ✗ | ✓ | 1 | summary/steps(2~4)/files 结构不完整 |

> 复现：`node scripts/small-model-eval.mjs --model qwen2.5:1.5b`（需本地 Ollama 与合成 fixture，不依赖私有仓库）。
