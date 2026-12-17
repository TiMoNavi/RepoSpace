import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { preview } from '../demo.mjs';
import { createLab } from '../lab.mjs';
import { project } from '../turns.mjs';

const editA = { action: 'edit', file: 'A/index.ts', value: 'C' };
const save = { action: 'save' };
const close = id => ({ action: 'subscribe', id, open: false });
const view = (state, id) => state.views.find(v => v.id === id);
const edges = list => list.map(e => e.from + e.to);
const names = state => state.views.map(v => v.id);

async function setup(t, options) {
  const lab = await createLab(options);
  t.after(lab.dispose);
  return lab;
}

test('four subscriptions share one scan, preserve scope, and separate content from snapshot identity', async t => {
  const { dispatch, state } = await setup(t);
  const first = state();
  assert.deepEqual(names(first), ['dependencies', 'features', 'coupling', 'callers']);
  assert.equal(first.metrics.analysisCount, 1);
  assert.equal(view(first, 'features').nodes[0].file, 'A/index.ts');
  assert.equal(view(first, 'coupling').nodes[2].fanIn, 1);
  assert.deepEqual(edges(view(first, 'callers').edges), ['bc']);
  const three = await dispatch(close('features'));
  assert.equal(three.metrics.analysisCount, 0);
  assert.deepEqual(three.views.map(v => [v.id, v.scope]), [
    ['dependencies', 'all'], ['coupling', 'all'], ['callers', 'c'],
  ]);
  await dispatch(editA);
  const edited = await dispatch(save);
  assert.deepEqual(names(edited), names(three));
  assert.deepEqual(edited.metrics.views, names(three));
  assert.equal(edited.metrics.analysisCount, 1);
  assert.deepEqual(edited.metrics.analyzed, ['A/index.ts']);
  assert.equal(view(edited, 'coupling').nodes[2].fanIn, 2);
  assert.deepEqual(edges(view(edited, 'callers').edges), ['ac', 'bc']);
  assert.equal(view(edited, 'dependencies').nodes[3].value, 7);
  await dispatch({ action: 'edit', file: 'D/index.ts', value: 8 });
  const changed = await dispatch(save);
  assert.deepEqual(changed.metrics.analyzed, ['D/index.ts']);
  assert.equal(changed.metrics.processCalls, 0);
  assert.equal(changed.metrics.analysisCount, 1);
  assert.deepEqual(changed.metrics.views, names(three));
  for (const result of [edited, changed]) {
    assert.ok(result.views.every(v => v.snapshotId === result.snapshot.snapshotId));
    assert.deepEqual(result.views.map(v => v.scope), ['all', 'all', 'c']);
  }
  assert.notEqual(changed.snapshot.snapshotId, edited.snapshot.snapshotId);
  assert.deepEqual(view(changed, 'callers').nodes, view(edited, 'callers').nodes);
  assert.deepEqual(view(changed, 'callers').edges, view(edited, 'callers').edges);
  const d = view(changed, 'dependencies').nodes[3];
  assert.equal(d.value, 8);
  assert.notEqual(d.revision, view(edited, 'dependencies').nodes[3].revision);
  const reopened = await dispatch({ action: 'subscribe', id: 'features', open: true });
  assert.deepEqual(reopened.metrics.views, ['features']);
  assert.equal(reopened.metrics.analysisCount, 0);
  assert.equal(view(reopened, 'features').nodes[3].value, 8);
});

test('a late projection respects scope changes and a mismatched result never replaces the complete set', async t => {
  const gate = Promise.withResolvers(), started = Promise.withResolvers();
  let stale = true;
  const { dispatch, state } = await setup(t, { async generate(...args) {
    const result = await project(...args);
    if (result.sequence === 1) {
      started.resolve();
      await gate.promise;
    }
    if (result.sequence === 2 && stale) result.tree.snapshotId = 'old';
    return result;
  } });
  await dispatch(editA);
  const pending = dispatch(save);
  await started.promise;
  await dispatch(close('coupling'));
  await dispatch({ action: 'focus', id: 'b' });
  assert.equal(state().snapshot.sequence, 0);
  await assert.rejects(dispatch({ action: 'undo' }), { status: 409 });
  gate.resolve();
  const result = await pending;
  assert.deepEqual(result.metrics.views, ['dependencies', 'features', 'callers']);
  assert.equal(view(result, 'callers').scope, 'b');
  assert.deepEqual(view(result, 'callers').nodes.map(n => n.id), ['b']);
  const failed = await dispatch({ action: 'undo' });
  assert.equal(failed.outcome, 'failed');
  assert.equal(failed.snapshot, result.snapshot);
  assert.deepEqual(failed.views, result.views);
  assert.deepEqual(failed.metrics.views, []);
  await dispatch(close('callers'));
  await dispatch({ action: 'focus', id: 'd' });
  stale = false;
  const retried = await dispatch({ action: 'retry' });
  assert.equal(retried.snapshot.sequence, 2);
  assert.deepEqual(names(retried), ['dependencies', 'features']);
  const reopened = await dispatch({ action: 'subscribe', id: 'callers', open: true });
  assert.equal(view(reopened, 'callers').snapshotId, retried.snapshot.snapshotId);
  assert.deepEqual(view(reopened, 'callers').nodes.map(n => n.id), ['d']);
});

test('initial design input can disagree with the initial disk and only explicit changes version it', async t => {
  const { dispatch, state } = await setup(t, { intent: { target: 'C' } });
  const first = state();
  assert.equal(first.plan.version, 1);
  assert.deepEqual(edges(first.plan.edges), ['ac', 'bc']);
  assert.deepEqual(edges(first.snapshot.drift.added), ['ab']);
  const changed = await dispatch({ action: 'plan', target: 'B' });
  assert.deepEqual(changed.history.map(p => [p.version, p.target]), [[1, 'C'], [2, 'B']]);
  assert.equal(changed.snapshot.snapshotId, first.snapshot.snapshotId);
  assert.equal(changed.snapshot.sequence, first.snapshot.sequence);
  assert.equal(changed.metrics.analysisCount, 0);
  assert.deepEqual(changed.metrics.views, ['dependencies']);
  assert.deepEqual(view(changed, 'dependencies').drift, { added: [], missing: [] });
  const unchanged = await dispatch({ action: 'plan', target: 'B' });
  assert.equal(unchanged.plan.version, 2);
  assert.equal(first.history.length, 1);
});

async function client(t) {
  const server = await preview();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const origin = `http://127.0.0.1:${server.address().port}`;
  const get = async (url = '/api/lab') => (await fetch(origin + url)).json();
  const post = async (body, status = 200, headers = {}) => {
    const response = await fetch(origin + '/api/lab', {
      method: 'POST', headers: { origin, 'content-type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    assert.equal(response.status, status);
    return response.json();
  };
  return { get, post };
}

test('HTTP edits, cancellation, disk write, generation failure, retry, repeat, undo and explicit plans', async t => {
  const { get, post } = await client(t);
  const first = await get();
  const editing = await post(editA);
  assert.equal(editing.snapshot.snapshotId, first.snapshot.snapshotId);
  assert.equal(editing.disk.a, 'B');
  assert.equal(editing.plan.version, 1);
  assert.deepEqual((await get()).draft, { file: 'A/index.ts', value: 'C' });
  assert.equal(editing.metrics.analysisCount, 0);
  await post({ action: 'plan', target: 'C' }, 409);
  const cancelled = await post({ action: 'cancel' });
  assert.equal(cancelled.draft, null);
  assert.deepEqual(cancelled.disk, first.disk);
  await post(editA);
  const failed = await post({ action: 'fail' }, 503);
  assert.equal(failed.disk.a, 'C');
  assert.equal(failed.draft, null);
  assert.equal(failed.retry, true);
  assert.deepEqual(failed.snapshot, first.snapshot);
  assert.deepEqual(failed.views, first.views);
  await post(editA, 409);
  await post({ action: 'repeat' }, 409);
  const retried = await post({ action: 'retry' });
  assert.equal(retried.retry, false);
  assert.equal(retried.snapshot.sequence, 1);
  assert.deepEqual(edges(retried.snapshot.drift.added), ['ac']);
  assert.deepEqual(edges(retried.snapshot.drift.missing), ['ab']);
  assert.deepEqual(retried.plan, first.plan);
  assert.deepEqual(retried.metrics.analyzed, ['A/index.ts']);
  assert.equal(retried.metrics.status, 'replay');
  assert.equal(retried.metrics.modelCalls, 0);
  const repeated = await post({ action: 'repeat' });
  assert.equal(repeated.outcome, 'duplicate');
  assert.equal(repeated.metrics.analysisCount, 0);
  assert.deepEqual(repeated.metrics.views, []);
  assert.deepEqual(repeated.snapshot, retried.snapshot);
  assert.equal((await get('/api/snapshot')).snapshot.sequence, 0);
  const undo = await post({ action: 'undo' });
  assert.equal(undo.snapshot.snapshotId, first.snapshot.snapshotId);
  assert.deepEqual(undo.snapshot.drift, { added: [], missing: [] });
  assert.deepEqual(undo.plan, first.plan);
  const planned = await post({ action: 'plan', target: 'C' });
  assert.equal(planned.plan.version, 2);
  assert.deepEqual(edges(planned.snapshot.drift.missing), ['ac']);
  await post(editA);
  const saved = await post(save);
  assert.deepEqual(saved.plan, planned.plan);
  assert.deepEqual(saved.snapshot.drift, { added: [], missing: [] });
});

test('HTTP only admits typed fixture values and same-origin, bounded JSON', async t => {
  const { get, post } = await client(t);
  const first = await get();
  await post(editA, 403, { origin: 'https://example.com' });
  await post(editA, 415, { 'content-type': 'text/plain' });
  await post('x'.repeat(1025), 413);
  for (const input of ['{', null, [], {}, { action: 'plan', target: 'D' },
    { ...editA, file: '../A/index.ts' }, { ...editA, value: 'D' }, { ...editA, source: 'x' },
    { action: 'edit', file: 'D/index.ts', value: '8' }, { action: 'focus', id: 'x' },
    { action: 'subscribe', id: 'all', open: true }]) await post(input, 400);
  await post(save, 409);
  await post({ action: 'retry' }, 409);
  assert.deepEqual(await get(), first);
});
