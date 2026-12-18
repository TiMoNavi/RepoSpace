#!/usr/bin/env node
// Small-model capability evaluation for stage 03/04.
//
// Compares two ways of making a tiny local model (default: Ollama qwen2.5:1.5b) answer RepoSpace
// architecture tasks on the same synthetic fixture repository:
//   baseline   – one-shot free-form JSON request, no schema, no verification, no repair
//   engineered – the RepoSpace local-model skill runtime (schema-constrained decoding, compact
//                evidence with a citable-path whitelist, strict grounding validation, ≤1 repair)
//
// Usage (from incremental-graph/, Ollama running):
//   node scripts/small-model-eval.mjs [--model qwen2.5:1.5b] [--endpoint http://127.0.0.1:11434]
//     [--out docs/small-model-eval.json] [--md docs/small-model-eval.md]
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { IncrementalIndex } from '../src/lib/incremental-index.mjs';
import { createOllamaClient, OUTPUT_SCHEMAS, prepareAgentTask, runAgentTask } from '../src/lib/small-model-agent.mjs';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const option = (name, fallback = null) => {
  const eq = args.find(arg => arg.startsWith(name + '='));
  if (eq) return eq.slice(name.length + 1);
  const idx = args.indexOf(name);
  return idx >= 0 && args[idx + 1] !== undefined ? args[idx + 1] : fallback;
};
const MODEL = option('--model', 'qwen2.5:1.5b');
const ENDPOINT = option('--endpoint', process.env.ARCHIFY_AI_ENDPOINT || 'http://127.0.0.1:11434');
const OUT = path.resolve(option('--out', path.join(appRoot, '..', 'docs', 'small-model-eval.json')));
const MD = path.resolve(option('--md', path.join(appRoot, '..', 'docs', 'small-model-eval.md')));
const TIMEOUT_MS = Number(option('--timeout-ms', '120000'));

// ---------------------------------------------------------------------------------------------
// Synthetic fixture repository (public, self-contained; 4 modules, 6 files)
// ---------------------------------------------------------------------------------------------
const FIXTURE = {
  'src/billing/coupon.ts': [
    '// Applies a coupon code to an order amount.',
    'export function applyCoupon(total: number, code: string) {',
    '  if (!code) return total;',
    '  return code.startsWith("VIP") ? total * 0.8 : total - 5;',
    '}',
    '',
  ].join('\n'),
  'src/billing/checkout.ts': [
    "import { applyCoupon } from './coupon';",
    "import { chargeCard } from '../payment/card';",
    '',
    'export function calculateTotal(items: number[], coupon: string) {',
    '  const sum = items.reduce((acc, price) => acc + price, 0);',
    '  return applyCoupon(sum, coupon);',
    '}',
    '',
    'export function submitOrder(items: number[], coupon: string) {',
    '  const total = calculateTotal(items, coupon);',
    '  return chargeCard(total);',
    '}',
    '',
  ].join('\n'),
  'src/payment/card.ts': [
    '// Charges a credit card through the payment gateway.',
    'export function chargeCard(amount: number) {',
    '  return amount > 0;',
    '}',
    '',
  ].join('\n'),
  'src/auth/token.ts': [
    '// Signs a short-lived session token for a user.',
    'export function signToken(user: string) {',
    '  return "tok-" + user;',
    '}',
    '',
  ].join('\n'),
  'src/auth/session.ts': [
    "import { signToken } from './token';",
    '',
    'export function createSession(user: string) {',
    '  return { user, token: signToken(user) };',
    '}',
    '',
    'export function validateSession(token: string) {',
    '  return token.startsWith("tok-");',
    '}',
    '',
  ].join('\n'),
  'src/notify/email.ts': [
    '// Sends a notification email.',
    'export function sendEmail(to: string, body: string) {',
    '  return to.includes("@") && body.length > 0;',
    '}',
    '',
  ].join('\n'),
};

async function createFixture(workspace) {
  const projectRoot = path.join(workspace, 'fixture');
  for (const [file, text] of Object.entries(FIXTURE)) {
    await fs.mkdir(path.dirname(path.join(projectRoot, file)), { recursive: true });
    await fs.writeFile(path.join(projectRoot, file), text);
  }
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.com',
    GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.com',
  };
  const git = (...gitArgs) => execFileSync('git', gitArgs, { cwd: projectRoot, stdio: 'ignore', env });
  git('init', '-q');
  git('remote', 'add', 'origin', 'https://github.com/example/small-model-eval-fixture.git');
  git('add', '-A');
  git('commit', '-qm', 'fixture baseline');
  return projectRoot;
}

// ---------------------------------------------------------------------------------------------
// Tasks with deterministic rubrics
// ---------------------------------------------------------------------------------------------
const TASKS = [
  {
    id: 'classify-billing', kind: 'classify', module: 'src/billing', request: '给 src/billing 模块做功能域归类',
    rubric: {
      keywordGroups: [['结算', '订单', '金额', '优惠券', '计费', '支付']],
      functions: ['calculateTotal', 'submitOrder', 'applyCoupon'],
    },
  },
  {
    id: 'classify-auth', kind: 'classify', module: 'src/auth', request: '给 src/auth 模块做功能域归类',
    rubric: {
      keywordGroups: [['登录', '会话', '令牌', '认证', '鉴权', '身份', '签名']],
      functions: ['createSession', 'validateSession', 'signToken'],
    },
  },
  {
    id: 'question-checkout-deps', kind: 'question', entry: 'src/billing/checkout.ts',
    request: '结算入口 checkout.ts 的 calculateTotal 依赖了哪些函数或模块？',
    rubric: {
      keywordGroups: [['优惠券', 'coupon', 'applyCoupon'], ['支付', 'chargeCard', 'payment']],
      citations: ['src/billing/checkout.ts'],
    },
  },
  {
    id: 'question-session-token', kind: 'question', entry: 'src/auth/session.ts',
    request: '登录会话的令牌是在哪个文件、由哪个函数生成的？',
    rubric: {
      keywordGroups: [['signToken'], ['token.ts', 'src/auth/token.ts', '令牌']],
      citations: ['src/auth/token.ts', 'src/auth/session.ts'],
    },
  },
  {
    id: 'question-email-impact', kind: 'question', entry: 'src/notify/email.ts',
    request: '如果要给 sendEmail 增加重试机制，主要需要修改哪个文件？',
    rubric: {
      keywordGroups: [['email.ts', 'src/notify/email.ts', 'sendEmail'], ['通知', '邮件', '重试', 'notify']],
      citations: ['src/notify/email.ts'],
    },
  },
  {
    id: 'plan-coupon-extract', kind: 'plan', entry: 'src/billing/checkout.ts',
    request: '把优惠券校验逻辑从结算模块中独立出来，给出小步重构计划',
    rubric: {
      keywordGroups: [['优惠券', 'coupon'], ['校验', '独立', '拆分', '抽']],
      files: ['src/billing/coupon.ts', 'src/billing/checkout.ts'],
    },
  },
  {
    id: 'plan-session-expiry', kind: 'plan', entry: 'src/auth/session.ts',
    request: '给会话校验增加过期时间检查，给出小步实现计划',
    rubric: {
      keywordGroups: [['过期', 'expire', '有效期', '时间']],
      files: ['src/auth/session.ts', 'src/auth/token.ts'],
    },
  },
];

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------
function parseLooseJson(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return null;
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  const candidates = [raw, start >= 0 && end > start ? raw.slice(start, end + 1) : null].filter(Boolean);
  for (const candidate of candidates) {
    try {
      const value = JSON.parse(candidate);
      if (value && typeof value === 'object' && !Array.isArray(value)) return value;
    } catch { /* next */ }
  }
  return null;
}

function linesOf(value) {
  if (!value || typeof value !== 'object') return '';
  return JSON.stringify(value).toLowerCase();
}

/** Independent rubric scoring (same for baseline and engineered outputs). */
function score(task, parsed, { allowedPaths, moduleFns }) {
  if (!parsed || typeof parsed !== 'object') {
    return { schemaOk: false, groundedOk: false, accurateOk: false, details: ['未解析出 JSON 对象'] };
  }
  const details = [];
  let schemaOk = true;
  let groundedOk = true;
  let accurateOk = true;
  const text = linesOf(parsed);
  const hitGroups = (task.rubric.keywordGroups || []).filter(group => group.some(word => text.includes(String(word).toLowerCase()))).length;
  const totalGroups = (task.rubric.keywordGroups || []).length;
  if (totalGroups && hitGroups < totalGroups) {
    accurateOk = false;
    details.push(`关键词命中 ${hitGroups}/${totalGroups}`);
  }
  if (task.kind === 'classify') {
    const okShape = typeof parsed.domain === 'string' && parsed.domain.trim().length >= 2
      && typeof parsed.explanation === 'string' && parsed.explanation.trim().length >= 12
      && Array.isArray(parsed.keyFunctions);
    if (!okShape) { schemaOk = false; details.push('缺少 domain/explanation/keyFunctions'); }
    const fns = Array.isArray(parsed.keyFunctions) ? parsed.keyFunctions.map(name => String(name).replace(/\(\)$/, '')) : [];
    if (fns.length === 0 || fns.some(name => !moduleFns.includes(name))) {
      groundedOk = false;
      details.push('keyFunctions 为空或含不存在的函数');
    }
    if (task.rubric.functions?.length && !fns.some(name => task.rubric.functions.includes(name))) {
      accurateOk = false;
      details.push('未选出有代表性的关键函数');
    }
  } else if (task.kind === 'question') {
    const okShape = typeof parsed.answer === 'string' && parsed.answer.trim().length >= 12 && Array.isArray(parsed.citations) && parsed.citations.length > 0;
    if (!okShape) { schemaOk = false; details.push('缺少 answer/citations'); }
    const citations = Array.isArray(parsed.citations) ? parsed.citations : [];
    const paths = citations.map(item => String(item?.path || '').trim()).filter(Boolean);
    if (!paths.length || paths.some(file => !allowedPaths.has(file))) {
      groundedOk = false;
      details.push('引用路径缺省或不在证据白名单中');
    }
    const expected = task.rubric.citations || [];
    if (expected.length && !paths.some(file => expected.includes(file))) {
      accurateOk = false;
      details.push('引用未命中预期文件');
    }
  } else if (task.kind === 'plan') {
    const steps = Array.isArray(parsed.steps) ? parsed.steps : [];
    const okShape = typeof parsed.summary === 'string' && parsed.summary.trim().length >= 6
      && steps.length >= 2 && steps.length <= 4
      && steps.every(step => typeof step?.title === 'string' && typeof step?.detail === 'string' && Array.isArray(step?.files) && step.files.length > 0);
    if (!okShape) { schemaOk = false; details.push('summary/steps(2~4)/files 结构不完整'); }
    const files = steps.flatMap(step => Array.isArray(step?.files) ? step.files.map(String) : []);
    const prefixes = new Set([...allowedPaths].map(file => file.split('/').slice(0, -1).slice(0, 2).join('/')).filter(id => id && id !== '(root)'));
    const groundable = file => allowedPaths.has(file)
      || (/^[A-Za-z0-9_][A-Za-z0-9_.\-/]*\.(?:ts|tsx|js|jsx|mjs|cjs|vue|kt|py|go|java|rs|json|md)$/.test(file) && !file.includes('..') && [...prefixes].some(prefix => file.startsWith(prefix + '/')));
    if (!files.length || files.some(file => !groundable(file))) {
      groundedOk = false;
      details.push('计划引用了不在证据白名单、也不在已有模块目录下的文件');
    }
    const expected = task.rubric.files || [];
    if (expected.length && !files.some(file => expected.includes(file))) {
      accurateOk = false;
      details.push('计划未命中预期文件');
    }
  }
  return { schemaOk, groundedOk, accurateOk, details };
}

const BASELINE_SYSTEM = [
  '你是一个代码架构助手。请根据用户给出的信息回答问题，并输出 JSON 对象。',
  'JSON 字段按用户要求填写，不要输出 JSON 以外的内容。',
].join('\n');

const BASELINE_SHAPES = {
  classify: '{"domain":"功能域","title":"模块标题","explanation":"职责说明","keyFunctions":["函数名"]}',
  question: '{"answer":"回答","citations":[{"path":"文件路径"}],"confidence":"high"}',
  plan: '{"summary":"总结","steps":[{"title":"步骤","detail":"说明","files":["文件路径"]}],"risks":["风险"]}',
};

async function runBaseline(client, prepared, task) {
  const started = performance.now();
  const user = [
    prepared.prompt,
    '',
    `请只输出 JSON，格式：${BASELINE_SHAPES[task.kind]}`,
  ].join('\n');
  let rawText = null;
  let error = null;
  try {
    const response = await client.chat({ system: BASELINE_SYSTEM, user, schema: null });
    rawText = response.raw;
  } catch (caught) {
    error = String(caught?.message || caught);
  }
  const parsed = parseLooseJson(rawText);
  return {
    parsed, rawPreview: rawText == null ? null : String(rawText).replace(/\s+/g, ' ').slice(0, 180),
    error, promptChars: user.length + BASELINE_SYSTEM.length, elapsedMs: Math.round(performance.now() - started),
    calls: 1,
  };
}

function pct(numerator, denominator) {
  return denominator ? Math.round((numerator / denominator) * 100) : 0;
}

function renderMarkdown(report) {
  const lines = [];
  lines.push('# 本地小模型能力评测报告（自动生成）');
  lines.push('');
  lines.push(`- 模型：\`${report.model.provider}/${report.model.model}\`（${report.endpoint}）`);
  lines.push(`- 时间：${report.generatedAt}`);
  lines.push(`- 任务数：${report.tasks.length}（归类 ${report.tasks.filter(t => t.kind === 'classify').length} · 问答 ${report.tasks.filter(t => t.kind === 'question').length} · 计划 ${report.tasks.filter(t => t.kind === 'plan').length}）`);
  lines.push('- 对比：**baseline** = 同一份证据、同模型、单次自由 JSON 提示；**engineered** = RepoSpace 本地小模型 Skill 运行时（JSON Schema 约束解码 + 证据白名单 + 校验 + 最多 1 次修复）。');
  lines.push('');
  lines.push('## 汇总');
  lines.push('');
  lines.push('| 指标 | baseline | engineered |');
  lines.push('| --- | --- | --- |');
  for (const metric of ['jsonRate', 'schemaRate', 'groundedRate', 'accurateRate', 'fullRate']) {
    const labels = { jsonRate: '可解析 JSON', schemaRate: '结构合法', groundedRate: '证据可溯源', accurateRate: '答案命中要点', fullRate: '结构+溯源+要点全部通过' };
    lines.push(`| ${labels[metric]} | ${report.summary.baseline[metric]}% | ${report.summary.engineered[metric]}% |`);
  }
  lines.push(`| 模型调用次数（总计） | ${report.summary.baseline.calls} | ${report.summary.engineered.calls}（其中修复 ${report.summary.engineered.repairCalls}） |`);
  lines.push(`| 平均耗时 / 任务（ms） | ${report.summary.baseline.avgElapsedMs} | ${report.summary.engineered.avgElapsedMs} |`);
  lines.push(`| 平均提示字符数 | ${report.summary.baseline.avgPromptChars} | ${report.summary.engineered.avgPromptChars} |`);
  lines.push('');
  lines.push('## 逐任务明细');
  lines.push('');
  lines.push('| 任务 | 类型 | baseline 通过 | engineered 通过 | engineered 尝试次数 | 说明 |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  for (const row of report.tasks) {
    const note = [row.baseline.details.join('；'), row.engineered.details.join('；')].filter(Boolean).join(' || ').slice(0, 120);
    lines.push(`| ${row.id} | ${row.kind} | ${row.baseline.fullOk ? '✓' : '✗'} | ${row.engineered.fullOk ? '✓' : '✗'} | ${row.engineered.attempts} | ${note} |`);
  }
  lines.push('');
  lines.push('> 复现：`node scripts/small-model-eval.mjs --model ' + report.model.model + '`（需本地 Ollama 与合成 fixture，不依赖私有仓库）。');
  return lines.join('\n') + '\n';
}

async function main() {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'repospace-small-model-eval-'));
  const projectRoot = await createFixture(workspace);
  const dataRoot = path.join(workspace, 'data');
  const index = new IncrementalIndex({
    projectRoot,
    dataRoot,
    flowFile: path.join(appRoot, 'flows/ai-architecture.json'),
    enabledViews: ['functional-architecture'],
    ai: null,
  });
  await index.initialize();
  const graph = index.graph;
  const client = createOllamaClient({ endpoint: ENDPOINT, model: MODEL, timeoutMs: TIMEOUT_MS, numCtx: 8192, numPredict: 600 });

  const rows = [];
  for (const task of TASKS) {
    const prepared = await prepareAgentTask(index, task.request, {
      kind: task.kind, module: task.module || null, entry: task.entry || null,
      includeExplain: false, records: {}, projectRoot,
    });
    const allowedPaths = new Set(prepared.allowedPaths || []);
    const moduleFns = task.module
      ? (prepared.meta?.moduleFns || [])
      : [];
    const context = { allowedPaths, moduleFns };

    const baselineRaw = await runBaseline(client, prepared, task);
    const baselineScored = score(task, baselineRaw.parsed, context);
    const baseline = {
      parsed: Boolean(baselineRaw.parsed),
      ...baselineScored,
      fullOk: baselineScored.schemaOk && baselineScored.groundedOk && baselineScored.accurateOk,
      calls: baselineRaw.calls, elapsedMs: baselineRaw.elapsedMs, promptChars: baselineRaw.promptChars,
      rawPreview: baselineRaw.rawPreview, error: baselineRaw.error,
    };

    const engineeredRaw = await runAgentTask(index, task.request, {
      kind: task.kind, module: task.module || null, entry: task.entry || null,
      includeExplain: false, records: {}, projectRoot, client, maxRepair: 1,
    });
    const engineeredScored = score(task, engineeredRaw.result, context);
    const engineered = {
      parsed: engineeredRaw.ok,
      ...engineeredScored,
      fullOk: engineeredRaw.ok && engineeredScored.schemaOk && engineeredScored.groundedOk && engineeredScored.accurateOk,
      calls: engineeredRaw.usage.calls, repairCalls: engineeredRaw.usage.repairCalls,
      attempts: engineeredRaw.attempts.length, elapsedMs: engineeredRaw.elapsedMs,
      promptChars: engineeredRaw.attempts[0]?.promptChars || 0,
      errors: engineeredRaw.errors,
      rawPreview: engineeredRaw.attempts.at(-1)?.rawPreview || null,
    };
    console.log(`[${task.id}] baseline=${baseline.fullOk ? 'PASS' : 'FAIL'} engineered=${engineered.fullOk ? 'PASS' : 'FAIL'} (${engineered.calls} calls, ${engineered.elapsedMs} ms)`);
    rows.push({ id: task.id, kind: task.kind, request: task.request, baseline, engineered });
  }

  const summarize = variant => {
    const total = rows.length;
    const calls = rows.reduce((sum, row) => sum + (row[variant].calls || 0), 0);
    const repairCalls = rows.reduce((sum, row) => sum + (row[variant].repairCalls || 0), 0);
    return {
      total,
      jsonRate: pct(rows.filter(row => row[variant].parsed).length, total),
      schemaRate: pct(rows.filter(row => row[variant].schemaOk).length, total),
      groundedRate: pct(rows.filter(row => row[variant].groundedOk).length, total),
      accurateRate: pct(rows.filter(row => row[variant].accurateOk).length, total),
      fullRate: pct(rows.filter(row => row[variant].fullOk).length, total),
      calls, repairCalls,
      avgElapsedMs: Math.round(rows.reduce((sum, row) => sum + row[variant].elapsedMs, 0) / total),
      avgPromptChars: Math.round(rows.reduce((sum, row) => sum + row[variant].promptChars, 0) / total),
    };
  };
  const report = {
    generatedAt: new Date().toISOString(),
    model: { provider: 'ollama', model: MODEL },
    endpoint: ENDPOINT,
    fixture: { files: Object.keys(FIXTURE), commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: projectRoot, encoding: 'utf8' }).trim() },
    tasks: rows,
    summary: { baseline: summarize('baseline'), engineered: summarize('engineered') },
  };
  await fs.mkdir(path.dirname(OUT), { recursive: true });
  await fs.writeFile(OUT, JSON.stringify(report, null, 2) + '\n');
  await fs.writeFile(MD, renderMarkdown(report));
  console.log(`\nbaseline full ${report.summary.baseline.fullRate}% | engineered full ${report.summary.engineered.fullRate}%`);
  console.log(`report: ${OUT}\nmarkdown: ${MD}`);
  await fs.rm(workspace, { recursive: true, force: true }).catch(() => {});
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
