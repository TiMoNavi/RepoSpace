// From the RepoSpace root, run node history-replay/compare.mjs.
import assert from 'node:assert/strict';
import { analyze } from './graph.mjs';
import { sample } from './sample.mjs';

const fixture = sample();
const times = { incremental: [], full: [] };
const warmup = 5;
const rounds = 20;

try {
  let previous = analyze(fixture.root, null, new Set());
  for (let i = 0; i < warmup + rounds; i++) {
    fixture.edit(i % 2 === 0);
    const run = {
      incremental: () => analyze(fixture.root, previous.cache, new Set(['A/index.ts'])),
      full: () => analyze(fixture.root, null, new Set()),
    };
    // Run each mode first equally often on both edits and reversions.
    const order = i % 4 < 2 ? ['incremental', 'full'] : ['full', 'incremental'];
    const results = Object.fromEntries(order.map(key => [key, run[key]()]));
    assert.deepEqual(results.incremental.graph, results.full.graph);
    assert.equal(results.incremental.metrics.mode, 'incremental');
    assert.deepEqual(results.incremental.metrics.analyzed, ['A/index.ts']);
    assert.equal(results.full.metrics.analyzed.length, 4);
    if (i >= warmup) {
      for (const key of order) times[key].push(results[key].metrics.elapsedMs);
    }
    previous = results.incremental;
  }
  const rows = Object.entries(times).map(([mode, data]) => {
    data.sort((a, b) => a - b);
    const median = (data[rounds / 2 - 1] + data[rounds / 2]) / 2;
    return { mode, rounds, medianMs: Number(median.toFixed(3)), minMs: data[0], maxMs: data.at(-1) };
  });
  console.log('Four-module fixture. Same Node process. Graph analysis only, excluding AI, UI and CLI startup.');
  console.table(rows);
} finally {
  fixture.dispose();
}
