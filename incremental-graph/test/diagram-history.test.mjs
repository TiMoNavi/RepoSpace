import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DiagramHistory, chartDiff } from '../src/lib/diagram-history.mjs';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('stores bounded chart snapshots, diffs them, merges related updates, and keeps history after restart', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-history-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));
  const notifications = [];
  const history = new DiagramHistory({ dataRoot: workspace, maxEntries: 2, maxBlobBytes: 10_000_000, onRecord: event => notifications.push(event) });
  const before = {
    diagram_type: 'architecture', meta: { title: '功能图' },
    components: [{ id: 'payments', label: '支付', sublabel: '1 个文件' }],
    connections: [],
  };
  const after = {
    diagram_type: 'architecture', meta: { title: '功能图' },
    components: [
      { id: 'payments', label: '支付', sublabel: '2 个文件' },
      { id: 'orders', label: '订单', sublabel: '1 个文件' },
    ],
    connections: [{ id: 'orders-payments', from: 'orders', to: 'payments', label: '调用' }],
  };
  const first = history.record({
    changeId: 'change-1-test', sequence: 1, at: '2026-01-01T00:00:00.000Z',
    files: ['src/order.ts'], diagrams: [{ id: 'functional-architecture', title: '功能架构图', type: 'architecture', before, after }],
  });
  assert.equal(first.diagramCount, 1);
  assert.equal(first.cursor, 1);
  assert.equal(history.index().cursor, 1);
  assert.deepEqual(first.charts[0].changes.map(change => [change.collection, change.addedCount, change.modifiedCount]), [
    ['组件', 1, 1], ['连接', 1, 0],
  ]);
  const detail = history.read(first.id);
  assert.deepEqual(history.snapshot(first.id, 'functional-architecture', 'before'), before);
  assert.deepEqual(history.snapshot(first.id, 'functional-architecture', 'after'), after);
  assert.match(detail.diagrams[0].afterUrl, /\/after$/);

  const merged = history.record({
    changeId: 'change-1-test', sequence: 1, at: '2026-01-01T00:00:00.000Z', source: 'tracked-flow',
    diagrams: [{ id: 'custom-checkout', title: '结账时序图', type: 'sequence', before: null, after: { diagram_type: 'sequence', participants: [{ id: 'user', label: '用户' }], messages: [] } }],
  });
  assert.equal(merged.id, first.id);
  assert.equal(merged.cursor, 2, 'merging another diagram advances the persistent cursor while preserving the history event id');
  assert.equal(history.list().length, 1, 'built-in and tracked charts from one source update share a history entry');
  assert.equal(history.read(first.id).diagramCount, 2);
  assert.deepEqual(history.since(first.cursor).map(event => [event.id, event.cursor, event.diagramCount]), [[first.id, merged.cursor, 2]]);
  assert.deepEqual(notifications.map(event => event.cursor), [1, 2], 'the service is notified for new and merged history data');

  const second = history.record({ at: '2026-01-02T00:00:00.000Z', diagrams: [{ id: 'file-tree', type: 'tree', before: null, after: { nodes: [{ id: 'root', label: '源码' }] } }] });
  const third = history.record({ at: '2026-01-03T00:00:00.000Z', diagrams: [{ id: 'file-tree', type: 'tree', before: null, after: { nodes: [{ id: 'root', label: '新源码' }] } }] });
  assert.equal(history.list().length, 2);
  assert.equal(history.read(first.id), null, 'oldest event is pruned when the configured retention limit is reached');
  assert.equal(history.read(third.id).diagramCount, 1);
  assert.deepEqual(history.since(merged.cursor).map(event => event.id), [second.id, third.id]);
  assert.equal(history.snapshot(third.id, 'file-tree', 'after').nodes[0].label, '新源码');
  const restarted = new DiagramHistory({ dataRoot: workspace, maxEntries: 2, maxBlobBytes: 10_000_000 });
  assert.equal(restarted.list().length, 2);
  assert.ok(restarted.read(third.id));
  assert.equal(restarted.index().cursor, third.cursor, 'the cursor is persisted across service restarts');
});

test('matches sequence calls across insertions without treating later calls as modified', () => {
  const before = { diagram_type: 'sequence', participants: [{ id: 'ui' }, { id: 'service' }], messages: [
    { id: 'step-1', from: 'ui', to: 'service', label: 'loadData()', y: 180 },
    { id: 'step-2', from: 'service', to: 'ui', label: 'showData', y: 238 },
  ] };
  const after = { diagram_type: 'sequence', participants: [{ id: 'ui' }, { id: 'service' }], messages: [
    { id: 'step-1', from: 'ui', to: 'service', label: 'checkCache()', y: 180 },
    { id: 'step-2', from: 'ui', to: 'service', label: 'loadData()', y: 238 },
    { id: 'step-3', from: 'service', to: 'ui', label: 'showData', y: 296 },
  ] };
  const messageDiff = chartDiff(before, after).find(item => item.collection === '消息');
  assert.equal(messageDiff.addedCount, 1);
  assert.equal(messageDiff.removedCount, 0);
  assert.equal(messageDiff.modifiedCount, 0);
});

test('persists #0 baseline, protects pinned milestones from eviction, and merges turn-scoped updates', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-history-turn-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));
  const history = new DiagramHistory({ dataRoot: workspace, maxEntries: 2 });

  const baseline = history.recordBaseline({
    at: '2026-01-01T00:00:00.000Z',
    files: ['src/index.ts'],
    diagrams: [{ id: 'file-tree', title: '源码目录概览', type: 'tree', after: { diagram_type: 'tree', nodes: [{ id: 'root', label: '项目源码' }] } }],
  });
  assert.equal(baseline.id, 'baseline');
  assert.equal(baseline.isBaseline, true);
  assert.equal(baseline.pinned, true);
  assert.equal(history.snapshot('baseline', 'file-tree', 'after').nodes[0].label, '项目源码');

  const milestone = history.record({
    at: '2026-01-01T01:00:00.000Z',
    pinned: true,
    turn: { turnId: 'turn-plan-1', windowId: 'win-a', agent: 'Copilot', summary: '确立早期理想架构蓝图' },
    mergeByTurn: true,
    diagrams: [{ id: 'custom-plan', title: '理想蓝图', type: 'architecture', before: null, after: { diagram_type: 'architecture', components: [{ id: 'api', label: 'API' }], connections: [] } }],
  });
  const mergedSameTurn = history.record({
    at: '2026-01-01T01:00:05.000Z',
    turn: { turnId: 'turn-plan-1', windowId: 'win-a', agent: 'Copilot', summary: '确立早期理想架构蓝图' },
    mergeByTurn: true,
    diagrams: [{ id: 'file-tree', title: '源码目录概览', type: 'tree', before: { nodes: [{ id: 'root', label: '项目源码' }] }, after: { nodes: [{ id: 'root', label: '项目源码' }, { id: 'dir-1', label: 'src/' }] } }],
  });
  assert.equal(mergedSameTurn.id, milestone.id, 'updates within the same AI turnId merge into one replay step');
  assert.equal(history.read(milestone.id).diagramCount, 2);

  const step2 = history.record({
    at: '2026-01-01T02:00:00.000Z',
    diagrams: [{ id: 'file-tree', title: '源码目录概览', type: 'tree', before: null, after: { nodes: [{ id: 'root', label: 'v2' }] } }],
  });
  const step3 = history.record({
    at: '2026-01-01T03:00:00.000Z',
    diagrams: [{ id: 'file-tree', title: '源码目录概览', type: 'tree', before: null, after: { nodes: [{ id: 'root', label: 'v3' }] } }],
  });

  const retainedIds = history.list(10).map(e => e.id);
  assert.ok(retainedIds.includes(milestone.id), 'pinned milestone survives eviction');
  assert.ok(retainedIds.includes(step3.id));
  assert.ok(!retainedIds.includes(step2.id), 'oldest unpinned event is evicted first');
  assert.ok(history.readBaseline(), '#0 baseline remains intact across pruning');
});
