// Offline experiment for the Archify reuse decision. Runs only the vendored analyzer.
import assert from 'node:assert/strict';
import { buildGraph, extractFacts, loadConfig } from '../incremental-graph/vendor/archify/modules/code-analysis/lib/analysis.mjs';
import { assertFactsMatch } from '../incremental-graph/vendor/archify/modules/code-analysis/lib/snapshot.mjs';
import { analyze } from './graph.mjs';
import { sample } from './sample.mjs';

const fixture = sample();
const capture = (config = loadConfig()) => extractFacts(fixture.root, {
  language: 'ts', config, capturedOnly: true,
}).facts;
const edges = graph => graph.edges.map(e => [e.from, e.to, e.weight]);
try {
  const config = loadConfig();
  const initial = capture(config);
  const initialGraph = buildGraph(initial, config);
  const base = analyze(fixture.root, null, new Set());
  fixture.edit(true);

  // A captured result is immutable. Rebuilding from it cannot discover the edit.
  assert.deepEqual(edges(buildGraph(initial, config)), [['a', 'b', 1], ['b', 'c', 1]]);
  const edited = capture(config);
  assert.notEqual(initial.repository.snapshotId, edited.repository.snapshotId);
  assert.throws(() => assertFactsMatch(initialGraph, edited, 'probe/mismatch'), /same intact source capture/);
  const reference = buildGraph(edited, config);
  assert.deepEqual(edges(reference), [['a', 'c', 1], ['b', 'c', 1]]);

  // Only A is in scope. C is outside this isolated capture and must be resolved.
  const partial = capture({ ...config, include: ['A/index.ts'] });
  assert.deepEqual(partial.files.map(f => f.path), ['A/index.ts']);
  assert.ok(partial.imports.some(i => i.specifier === '../C/index' && !i.resolved));
  const delta = analyze(fixture.root, base.cache, new Set(['A/index.ts']));
  assert.equal(delta.metrics.mode, 'incremental');
  assert.deepEqual(delta.metrics.analyzed, ['A/index.ts']);
  assert.deepEqual(delta.graph.modules, reference.modules);
  assert.deepEqual(delta.graph.edges, reference.edges);

  // A shorthand specifier is outside the local patcher's resolution contract.
  fixture.write('A/index.ts', "import { C } from '../C';\nexport function A() { return C(); }\n");
  const fallback = analyze(fixture.root, delta.cache, new Set(['A/index.ts']));
  assert.equal(fallback.metrics.mode, 'full');
  assert.equal(fallback.metrics.fallback, 'resolution');
  assert.deepEqual(fallback.graph.edges, buildGraph(capture(config), config).edges);
  console.log('PASS: immutable capture, stale pair rejected, scoped import unresolved, patched graph matches full, fallback matches full');
} finally {
  fixture.dispose();
}
