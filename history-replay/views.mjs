import { documentDigest } from '../incremental-graph/vendor/archify/modules/code-analysis/lib/snapshot.mjs';
import { alternateD, original } from './sample.mjs';

export const kinds = ['dependencies', 'features', 'coupling', 'callers'];

// This fixture has two explicit designs. B always calls C. D stays independent.
// No part of the plan is inferred from the current working tree.
export function compilePlan({ target }, version = 1) {
  if (target !== 'B' && target !== 'C') throw new TypeError('A 的计划目标应为 B 或 C');
  return {
    version, target,
    edges: [{ from: 'a', to: target.toLowerCase() }, { from: 'b', to: 'c' }],
  };
}

// A change to a constant has no effect on fan-in or edges. Carry evidence
// from the same captured files so a full-repository view can still show it.
export function contentMarks(cache) {
  return Object.fromEntries(cache.files.map(({ path, sourceText }) => {
    const mark = { revision: documentDigest(sourceText).slice(0, 8) };
    if (path === 'D/index.ts') {
      if (sourceText === original[path]) mark.value = 7;
      if (sourceText === alternateD) mark.value = 8;
    }
    return [path, mark];
  }));
}

export function projectView({ graph, snapshotId, marks, tree, drift }, id, focus) {
  const local = id === 'callers';
  const edges = id === 'features' ? [] : local ? graph.edges.filter(e => e.to === focus) : graph.edges;
  const selected = new Set([focus, ...edges.map(e => e.from)]);
  const nodes = [];
  for (const [index, module] of graph.modules.entries()) {
    if (local && !selected.has(module.id)) continue;
    const { label, fanIn, fanOut, instability } = module;
    const node = { id: module.id, label, ...marks[module.entry[0]] };
    if (id === 'features') Object.assign(node, tree.nodes[index]);
    if (id === 'coupling') Object.assign(node, { fanIn, fanOut, instability });
    nodes.push(node);
  }
  const view = { id, scope: local ? focus : 'all', snapshotId, nodes, edges };
  if (id === 'dependencies') view.drift = drift;
  return view;
}
