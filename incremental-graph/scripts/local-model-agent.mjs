#!/usr/bin/env node
// Local small-model task runner for RepoSpace (see .agents/skills/repospace-local-model/SKILL.md).
//
// Usage (from incremental-graph/):
//   node scripts/local-model-agent.mjs --source <repo> --kind question \
//     --request "增量索引如何判断哪些模块需要重新理解？" [--entry <file>] [--symbol <fn>]
//   node scripts/local-model-agent.mjs --source <repo> --kind classify --module <module>
//   node scripts/local-model-agent.mjs --source <repo> --kind plan --request "..." [--entry <file>]
// Options: --model qwen2.5:1.5b --endpoint http://127.0.0.1:11434 --data <dataRoot>
//          --command "<executable>" (stub/CLI model instead of Ollama) --max-repair 1 --json
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { IncrementalIndex } from '../src/lib/incremental-index.mjs';
import { createCommandClient, createOllamaClient, runAgentTask } from '../src/lib/small-model-agent.mjs';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const option = (name, fallback = null) => {
  const eq = args.find(arg => arg.startsWith(name + '='));
  if (eq) return eq.slice(name.length + 1);
  const idx = args.indexOf(name);
  return idx >= 0 && args[idx + 1] !== undefined && !args[idx + 1].startsWith('--') ? args[idx + 1] : fallback;
};
const flag = name => args.includes(name);

const source = path.resolve(option('--source', process.cwd()));
const request = option('--request', '');
const kind = option('--kind', null);
const moduleId = option('--module', null);
const entry = option('--entry', null);
const symbol = option('--symbol', null);
const model = option('--model', process.env.ARCHIFY_AI_MODEL || 'qwen2.5:1.5b');
const endpoint = option('--endpoint', process.env.ARCHIFY_AI_ENDPOINT || 'http://127.0.0.1:11434');
const command = option('--command', process.env.ARCHIFY_AI_COMMAND || null);
const dataRoot = path.resolve(option('--data', path.join(os.tmpdir(), 'repospace-local-model-agent')));
const maxRepair = Number(option('--max-repair', '1'));
const json = flag('--json');
const timeoutMs = Number(option('--timeout-ms', '120000'));

if (!request && !moduleId && !entry) {
  console.error('用法：node scripts/local-model-agent.mjs --source <repo> --request "..." [--kind question|plan|classify] [--module <id>] [--entry <file>]');
  process.exit(2);
}

const index = new IncrementalIndex({
  projectRoot: source,
  dataRoot,
  flowFile: path.join(appRoot, 'flows/ai-architecture.json'),
  enabledViews: ['functional-architecture'],
  ai: null,
});
await index.initialize();
// Reuse the cached AI understanding (if the watcher wrote one) as evidence; never required.
let records = {};
const recordsFile = path.join(dataRoot, 'ai-understanding.json');
if (fs.existsSync(recordsFile)) {
  try { records = JSON.parse(fs.readFileSync(recordsFile, 'utf8')).modules || {}; } catch { records = {}; }
}

const client = command
  ? createCommandClient({ command, timeoutMs, cwd: source })
  : createOllamaClient({ endpoint, model, timeoutMs });

const result = await runAgentTask(index, request, {
  kind,
  module: moduleId,
  entry,
  symbol,
  client,
  records,
  maxRepair: Number.isFinite(maxRepair) ? maxRepair : 1,
  projectRoot: source,
});

if (json) {
  console.log(JSON.stringify(result, null, 2));
} else {
  const lines = [];
  lines.push(`任务类型：${result.kind} · 状态：${result.ok ? '成功' : '失败'} · 模型：${result.model.provider || '?'}/${result.model.model || '?'}`);
  lines.push(`调用次数：${result.usage.calls}（修复 ${result.usage.repairCalls}） · 提示 ${result.usage.promptBytes} 字节 · 耗时 ${result.elapsedMs} ms`);
  if (result.ok) {
    lines.push('', '结果：', JSON.stringify(result.result, null, 2));
    for (const check of result.verification.checks) lines.push(`${check.ok ? '✓' : '✗'} ${check.check}`);
  } else {
    lines.push('', '未通过校验的原因：');
    for (const error of result.errors) lines.push(`- ${error}`);
  }
  for (const attempt of result.attempts) {
    lines.push('', `第 ${attempt.index} 次调用：${attempt.ok ? '通过' : '未通过'}（${attempt.elapsedMs} ms，${attempt.promptChars} 字符）`);
    if (!attempt.ok) for (const error of attempt.errors) lines.push(`  - ${error}`);
    if (attempt.rawPreview) lines.push(`  输出片段：${attempt.rawPreview}`);
  }
  console.log(lines.join('\n'));
}
process.exit(result.ok ? 0 : 1);
