import { analyze } from './graph.mjs';
import { review } from './ai.mjs';

export function drift(ideal, graph) {
  const missingFrom = (a, b) => a.edges.filter(edge => !b.edges.some(other =>
    edge.from === other.from && edge.to === other.to));
  return { added: missingFrom(graph, ideal), missing: missingFrom(ideal, graph) };
}

function staticEntry(module, functions) {
  const file = module.entry[0];
  const symbol = functions.find(fn => fn.file === file)?.name ?? '';
  const isolated = !module.fanIn && !module.fanOut;
  const category = isolated ? '独立模块' : module.fanOut ? '调用模块' : '基础模块';
  const summary = `包含 ${module.files} 个文件，直接依赖 ${module.fanOut} 个模块，有 ${module.fanIn} 个直接依赖方。`;
  return { id: module.id, category, summary, file, symbol, source: 'static' };
}

export async function project({ graph, cache, metrics, changedFiles }, sequence, ideal, aiOptions) {
  const { snapshotId } = graph.repository;
  const ai = await review(snapshotId, aiOptions, graph.edges, changedFiles);
  const nodes = graph.modules.map(module => {
    const entry = ai.entries.find(e => e.id === module.id);
    return entry ? { ...entry, source: ai.status } : staticEntry(module, cache.functions);
  });
  return {
    sequence, snapshotId, graph, metrics, ai,
    tree: { snapshotId, nodes },
    space: { snapshotId, ids: graph.modules.map(m => m.id) },
    drift: drift(ideal, graph),
  };
}

export function verify(snapshot) {
  const { graph, snapshotId, tree, space, ai } = snapshot;
  const ids = graph.modules.map(m => m.id);
  const aligned = list => list.length === ids.length && list.every((id, index) => id === ids[index]);
  if (!snapshotId || [graph.repository, tree, space, ai].some(view => view.snapshotId !== snapshotId)
      || !aligned(tree.nodes.map(n => n.id)) || !aligned(space.ids)) {
    throw new Error('快照不一致');
  }
  return snapshot;
}

// One instance per synthetic checkout. The host supplies monotonic turn numbers
// and the complete changed-file list. A failed generation may retry its sequence.
export function createReplay(root, { ai, generate = project } = {}) {
  let latest = -1;
  let pending;
  let cache;
  let ideal;
  let current;
  const dirty = new Set();
  let unknown = false;

  function turnEnded(event) {
    const { sequence, changedFiles = [] } = event;
    if (!Number.isSafeInteger(sequence) || sequence < 0 || !Array.isArray(changedFiles)
        || !changedFiles.every(file => typeof file === 'string')) throw new TypeError('Invalid turn');
    if (sequence < latest) return Promise.resolve({ outcome: 'stale', snapshot: current });
    if (sequence === current?.sequence) return Promise.resolve({ outcome: 'duplicate', snapshot: current });
    if (sequence === latest && pending) return pending;
    if (current && sequence > latest && event.changedFiles === undefined) unknown = true;
    latest = sequence;
    for (const file of changedFiles) dirty.add(file);
    // Carry uncommitted paths forward across failed or overlapping turns.
    pending = Promise.resolve().then(async () => {
      if (sequence !== latest) return { outcome: 'stale', snapshot: current };
      if (current && !unknown && !dirty.size) {
        const metrics = { mode: 'reused', analyzed: [], fallback: null, attempted: [], elapsedMs: 0 };
        current = { ...current, sequence, metrics };
        return { outcome: 'unchanged', snapshot: current };
      }
      const result = analyze(root, cache, unknown ? new Set() : dirty);
      result.changedFiles = [...dirty];
      const candidate = await generate(result, sequence, ideal ?? result.graph, ai);
      if (sequence !== latest) return { outcome: 'stale', snapshot: current };
      if (candidate.sequence !== sequence || candidate.snapshotId !== result.graph.repository.snapshotId)
        throw new Error('过期的分析结果');
      verify(candidate);
      ideal ??= result.graph;
      cache = result.cache;
      dirty.clear();
      unknown = false;
      current = candidate;
      return { outcome: 'published', snapshot: current };
    }).finally(() => {
      if (sequence === latest) pending = undefined;
    });
    return pending;
  }
  return { turnEnded, get current() { return current; } };
}
