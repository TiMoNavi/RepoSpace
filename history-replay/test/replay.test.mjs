import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sample, noise, original, changed } from '../sample.mjs';
import { createReplay, project } from '../turns.mjs';

const check = fileURLToPath(new URL('../../incremental-graph/vendor/archify/modules/code-analysis/bin/check.mjs', import.meta.url));
const event = sequence => ({ sequence, changedFiles: ['A/index.ts'] });

function full(root) {
  const dir = mkdtempSync(join(tmpdir(), 'repospace-check-'));
  try {
    const start = performance.now();
    execFileSync(process.execPath, [check, root, '--language', 'ts', '--out', dir, '--json']);
    const ms = (performance.now() - start).toFixed(2);
    const graph = JSON.parse(readFileSync(join(dir, 'module-graph.json')));
    return { graph, ms };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

for (const extra of [undefined, noise]) {
  test(`four states vs Archify CLI${extra ? ' with vendor, dist, generated' : ''}`, async t => {
    const fixture = sample(extra);
    t.after(fixture.dispose);
    const replay = createReplay(fixture.root);
    let initial, edited;
    for (const [step, sequence, direct] of [['baseline', 0, false], ['edit', 1, true], ['repeat', 1, true], ['undo', 2, false]]) {
      if (step === 'edit' || step === 'undo') fixture.edit(direct);
      const start = performance.now();
      const { outcome, snapshot } = await replay.turnEnded(sequence ? event(sequence) : { sequence });
      const ms = (performance.now() - start).toFixed(2);
      const { graph, metrics, tree, space, ai, drift, snapshotId } = snapshot;
      const control = full(fixture.root);
      const files = outcome === 'duplicate' ? [] : metrics.analyzed;
      t.diagnostic(`${step}: files=[${files.join(',')}], fallback=${metrics.fallback}, turn=${ms} ms, check=${control.ms} ms`);
      assert.equal(outcome, step === 'repeat' ? 'duplicate' : 'published');
      assert.equal(metrics.fallback, null);
      if (step !== 'baseline') assert.deepEqual(files, step === 'repeat' ? [] : ['A/index.ts']);
      assert.equal(metrics.mode, step === 'baseline' ? 'baseline' : 'incremental');
      for (const view of [graph.repository, tree, space, ai]) assert.equal(view.snapshotId, snapshotId);
      assert.deepEqual(graph.modules, control.graph.modules);
      assert.deepEqual(graph.edges, control.graph.edges);
      assert.deepEqual(graph.fileModules, control.graph.fileModules);
      assert.deepEqual(graph.excluded, control.graph.excluded);
      assert.deepEqual(tree.nodes.map(n => n.id), ['a', 'b', 'c', 'd']);
      assert.deepEqual(space.ids, ['a', 'b', 'c', 'd']);
      assert.deepEqual(graph.modules.map(m => [m.id, m.label, m.fanIn]), [
        ['a', 'A', 0], ['b', 'B', direct ? 0 : 1], ['c', 'C', direct ? 2 : 1], ['d', 'D', 0],
      ]);
      assert.deepEqual(graph.edges.map(e => [e.from, e.to, e.weight]), [['a', direct ? 'c' : 'b', 1], ['b', 'c', 1]]);
      assert.deepEqual(drift.added.map(e => e.from + e.to), direct ? ['ac'] : []);
      assert.deepEqual(drift.missing.map(e => e.from + e.to), direct ? ['ab'] : []);
      assert.equal(readFileSync(join(fixture.root, 'D/index.ts'), 'utf8'), original['D/index.ts']);
      if (step === 'baseline') initial = snapshot;
      assert.deepEqual(tree.nodes[3], initial.tree.nodes[3]);
      if (step === 'edit') {
        edited = snapshot;
        assert.notEqual(snapshotId, initial.snapshotId);
        if (!extra) {
          assert.equal(ai.status, 'replay');
          assert.equal(tree.nodes[2].category, '共享数据源');
          assert.notEqual(tree.nodes[2].summary, initial.tree.nodes[2].summary);
        }
      }
      if (step === 'repeat') assert.equal(snapshot, edited);
      if (step === 'undo') {
        assert.deepEqual(graph, initial.graph);
        assert.deepEqual(tree, initial.tree);
        assert.equal(snapshotId, initial.snapshotId);
      }
    }
  });
}

test('late completion cannot supersede a newer undo, duplicate in flight coalesces', async t => {
  const fixture = sample();
  t.after(fixture.dispose);
  const gate = Promise.withResolvers(), started = Promise.withResolvers();
  const replay = createReplay(fixture.root, { generate: async (...args) => {
    if (args[1] === 1) { started.resolve(); await gate.promise; }
    return project(...args);
  } });
  const { snapshot } = await replay.turnEnded({ sequence: 0 });
  fixture.edit(true);
  const late = replay.turnEnded(event(1));
  await started.promise;
  assert.equal(replay.turnEnded(event(1)), late);
  assert.equal(replay.current, snapshot);
  fixture.edit(false);
  const undo = await replay.turnEnded(event(2));
  gate.resolve();
  assert.equal((await late).outcome, 'stale');
  assert.equal((await replay.turnEnded(event(1))).outcome, 'stale');
  assert.equal(replay.current, undo.snapshot);
  assert.deepEqual(replay.current.graph, snapshot.graph);
});

test('parse, generation and cross-snapshot failures preserve the last complete set, then retry', async t => {
  const fixture = sample();
  t.after(fixture.dispose);
  let failure = 'generate';
  const replay = createReplay(fixture.root, { generate: async (...args) => {
    const result = await project(...args);
    if (args[1] === 1 && failure === 'generate') throw new Error('generation failed');
    if (args[1] === 1 && failure === 'mixed') result.space.snapshotId = 'old';
    return result;
  } });
  const { snapshot } = await replay.turnEnded({ sequence: 0 });
  fixture.write('A/index.ts', 'export function broken(');
  await assert.rejects(replay.turnEnded(event(1)), /语法错误/);
  fixture.edit(true);
  await assert.rejects(replay.turnEnded(event(1)), /generation failed/);
  assert.equal(replay.current, snapshot);
  failure = 'mixed';
  await assert.rejects(replay.turnEnded(event(1)), /快照不一致/);
  assert.equal(replay.current, snapshot);
  failure = null;
  await replay.turnEnded(event(1));
  assert.notEqual(replay.current.snapshotId, snapshot.snapshotId);
  assert.equal(replay.current.graph.modules[2].fanIn, 2);
});

test('other relative paths trigger a recorded full fallback', async t => {
  const fixture = sample();
  t.after(fixture.dispose);
  const replay = createReplay(fixture.root);
  await replay.turnEnded({ sequence: 0 });
  fixture.write('A/index.ts', changed['A/index.ts'].replace('../C/index', '../C'));
  const { snapshot } = await replay.turnEnded(event(1));
  assert.equal(snapshot.metrics.fallback, 'resolution');
  assert.deepEqual(snapshot.metrics.attempted, ['A/index.ts']);
  assert.equal(snapshot.metrics.analyzed.length, 4);
  assert.deepEqual(snapshot.graph.edges, full(fixture.root).graph.edges);
});

test('removing an import drops its edge, dynamic resolution falls back', async t => {
  const fixture = sample();
  t.after(fixture.dispose);
  const replay = createReplay(fixture.root);
  await replay.turnEnded({ sequence: 0 });
  fixture.write('A/index.ts', 'export function A() { return 42; }\n');
  const deleted = (await replay.turnEnded(event(1))).snapshot;
  assert.deepEqual(deleted.metrics.analyzed, ['A/index.ts']);
  assert.deepEqual(deleted.graph.edges, full(fixture.root).graph.edges);
  assert.equal(deleted.graph.modules[1].fanIn, 0);
  fixture.write('A/index.ts', "export function A() { return import('../C/index'); }\n");
  const dynamic = (await replay.turnEnded(event(2))).snapshot;
  assert.equal(dynamic.metrics.fallback, 'resolution');
  assert.deepEqual(dynamic.graph.edges, full(fixture.root).graph.edges);
});

test('explicit no-op reuses complete views, unknown file list rescans, failed edits carry forward', async t => {
  const fixture = sample();
  t.after(fixture.dispose);
  const replay = createReplay(fixture.root);
  const baseline = await replay.turnEnded({ sequence: 0 });
  const next = await replay.turnEnded({ sequence: 1, changedFiles: [] });
  assert.equal(next.outcome, 'unchanged');
  assert.equal(next.snapshot.graph, baseline.snapshot.graph);
  assert.deepEqual(next.snapshot.metrics.analyzed, []);
  const missing = await replay.turnEnded({ sequence: 2 });
  assert.equal(missing.snapshot.metrics.fallback, 'inventory');
  fixture.write('A/index.ts', 'export function broken(');
  await assert.rejects(replay.turnEnded(event(3)));
  fixture.edit(true);
  const recovery = await replay.turnEnded({ sequence: 4, changedFiles: [] });
  assert.deepEqual(recovery.snapshot.metrics.analyzed, ['A/index.ts']);
  assert.equal(recovery.snapshot.graph.modules[2].fanIn, 2);
});
