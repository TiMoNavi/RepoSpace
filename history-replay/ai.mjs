import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { documentDigest } from '../incremental-graph/vendor/archify/modules/code-analysis/lib/snapshot.mjs';
import { original, changed, alternateD, growth, unrelated } from './sample.mjs';
import recording from './agent-review.json' with { type: 'json' };

// Never forward a file or a path from the working tree. Even the full content
// digest must match a known synthetic workspace before it can leave the analyzer.
export const reviewInput = {
  snapshotId: documentDigest(changed),
  changedFiles: ['A/index.ts'],
  before: { 'A/index.ts': original['A/index.ts'] },
  modules: ['A', 'B', 'C'].map(symbol => {
    const file = `${symbol}/index.ts`;
    return { id: symbol.toLowerCase(), file, symbol, source: changed[file] };
  }),
  edges: [{ from: 'a', to: 'c' }, { from: 'b', to: 'c' }],
};
const files = reviewInput.modules.map(m => m.file);
const approved = new Set();
const baseline = new Set();
for (const count of growth) {
  for (const d of [original['D/index.ts'], alternateD]) {
    const extra = { 'D/index.ts': d, ...unrelated(count) };
    approved.add(documentDigest({ ...changed, ...extra }));
    baseline.add(documentDigest({ ...original, ...extra }));
  }
}

export function reviewOptions(argv) {
  if (argv.includes('--static')) return { mode: 'static' };
  const flag = argv.indexOf('--ai-command');
  if (flag < 0) return { mode: 'replay' };
  if (!argv[flag + 1]) throw new Error('--ai-command 需要本地可执行文件路径');
  return { mode: 'process', command: resolve(argv[flag + 1]) };
}

export function emptyUsage() {
  return {
    processCalls: 0, processFiles: [], inputBytes: 0, receivedBytes: 0,
    modelCalls: 0, modelFiles: [], promptBytes: 0, tokens: 0,
  };
}

function runProcess({ mode, command, timeout = 60_000 }, input, usage) {
  const probe = mode === 'probe';
  const args = probe ? [fileURLToPath(new URL('./probe.mjs', import.meta.url))] : [];
  const data = Buffer.from(JSON.stringify(input) + '\n');
  return new Promise(accept => {
    const child = execFile(probe ? process.execPath : command, args,
      { timeout, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 },
      (error, stdout) => accept({ error, stdout }));
    // A failed spawn has sent nothing. A started process may have consumed
    // part of the payload before failing. Only the receiver can attest to it.
    child.stdin.on('error', error => accept({ error }));
    child.once('spawn', () => {
      Object.assign(usage, {
        processCalls: 1, processFiles: files, inputBytes: data.length, receivedBytes: null,
        modelCalls: null, modelFiles: null, promptBytes: null, tokens: null,
      });
      child.stdin.end(data);
    });
  });
}

function readUsage(usage, report) {
  if (!report) return; // Older commands have no receipt or model counter.
  const count = n => Number.isSafeInteger(n) && n >= 0;
  const { receivedBytes, modelCalls, modelFiles, promptBytes, tokens } = report;
  if (count(receivedBytes)) usage.receivedBytes = receivedBytes;
  if (count(modelCalls)) usage.modelCalls = modelCalls;
  if (count(promptBytes)) usage.promptBytes = promptBytes;
  if (Array.isArray(modelFiles) && modelFiles.every(path => files.includes(path))) usage.modelFiles = modelFiles;
  if (count(tokens)) usage.tokens = tokens;
  else if (modelCalls === 0) usage.tokens = 0;
}

export function validateReview(value, input = reviewInput) {
  if (value.snapshotId !== input.snapshotId || !Array.isArray(value.entries)
      || value.entries.length !== input.modules.length) throw new Error('Invalid review snapshot');
  return input.modules.map(({ id, file, symbol }) => {
    const entry = value.entries.find(item => item.id === id);
    if (entry?.file !== file || entry.symbol !== symbol
        || ![entry.category, entry.summary].every(s => typeof s === 'string' && s.trim() && s.length <= 500)) {
      throw new Error('Invalid review evidence');
    }
    return { id, file, symbol, category: entry.category.trim(), summary: entry.summary.trim() };
  });
}

export async function review(snapshotId, options = { mode: 'replay' }, graphEdges = reviewInput.edges,
    changedFiles = reviewInput.changedFiles) {
  const usage = emptyUsage();
  const fallback = (reason, status = 'static') => ({ snapshotId, status, reason, entries: [], usage });
  if (options.mode === 'static') return fallback('仅静态分析');
  if (baseline.has(snapshotId)) return fallback('A 按原路径调用 B');
  if (!approved.has(snapshotId)) return fallback('源码未匹配合成样例白名单');
  if (changedFiles.length !== 1 || changedFiles[0] !== 'A/index.ts') return fallback('本轮并非仅修改 A');
  const edges = graphEdges.map(({ from, to }) => ({ from, to }));
  if (JSON.stringify(edges) !== JSON.stringify(reviewInput.edges)) return fallback('依赖方向未匹配样例');
  try {
    if (options.mode === 'replay') {
      return { snapshotId, status: 'replay', entries: validateReview(recording), usage };
    }
    const input = { ...reviewInput, snapshotId };
    const { error, stdout } = await runProcess(options, input, usage);
    // A nonzero exit may still carry a partial model usage report.
    const result = stdout ? JSON.parse(stdout) : null;
    readUsage(usage, result?.usage);
    if (error || result?.error) return fallback('审阅进程失败或超时', 'unavailable');
    if (usage.receivedBytes !== null && usage.receivedBytes !== usage.inputBytes)
      return fallback('进程接收字节不一致', 'unavailable');
    return { snapshotId, status: options.mode, entries: validateReview(result, input), usage };
  } catch {
    return fallback('无法启动或审阅结果无效', 'unavailable');
  }
}
