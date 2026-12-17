import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { documentDigest } from '../archify/archify/modules/code-analysis/lib/snapshot.mjs';
import { original, changed } from './sample.mjs';
import recording from './agent-review.json' with { type: 'json' };

// Never forward user-controlled files or paths. Only this exact synthetic change is eligible.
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

export function reviewOptions(argv) {
  if (argv.includes('--static')) return { mode: 'static' };
  const flag = argv.indexOf('--ai-command');
  if (flag < 0) return { mode: 'replay' };
  if (!argv[flag + 1]) throw new Error('--ai-command 需要本地可执行文件路径');
  return { mode: 'process', command: resolve(argv[flag + 1]) };
}

function runProcess({ command, timeout = 60_000 }, input) {
  return new Promise((accept, reject) => {
    const child = execFile(command, [], { timeout, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 },
      (error, stdout) => error ? reject(error) : accept(stdout));
    child.stdin.on('error', reject);
    child.stdin.end(JSON.stringify(input) + '\n');
  });
}

export function validateReview(value) {
  if (value.snapshotId !== reviewInput.snapshotId || !Array.isArray(value.entries)
      || value.entries.length !== reviewInput.modules.length) throw new Error('Invalid review snapshot');
  return reviewInput.modules.map(({ id, file, symbol }) => {
    const entry = value.entries.find(item => item.id === id);
    if (entry?.file !== file || entry.symbol !== symbol
        || ![entry.category, entry.summary].every(s => typeof s === 'string' && s.trim() && s.length <= 500)) {
      throw new Error('Invalid review evidence');
    }
    return { id, file, symbol, category: entry.category.trim(), summary: entry.summary.trim() };
  });
}

export async function review(snapshotId, options = { mode: 'replay' }, graphEdges = reviewInput.edges) {
  const fallback = { snapshotId, status: 'static', entries: [] };
  if (snapshotId !== reviewInput.snapshotId || options.mode === 'static') return fallback;
  const live = options.mode === 'process';
  try {
    const edges = graphEdges.map(({ from, to }) => ({ from, to }));
    if (JSON.stringify(edges) !== JSON.stringify(reviewInput.edges)) return fallback;
    const result = live ? JSON.parse(await runProcess(options, { ...reviewInput, edges })) : recording;
    return { snapshotId, status: live ? 'process' : 'replay', entries: validateReview(result) };
  } catch {
    return { ...fallback, status: 'unavailable' };
  }
}
