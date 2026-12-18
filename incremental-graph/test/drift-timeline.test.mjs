import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WorkspaceStore } from '../src/lib/workspace-store.mjs';
import { DriftEngine } from '../src/lib/drift-engine.mjs';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIN = 60_000;
// defer() stamps the real clock, so the fake clock starts an hour in the past and the later
// steps land after it, whatever day the test runs on.
const T0 = Date.now() - 60 * MIN;
const at = minutes => new Date(T0 + minutes * MIN);
const iso = minutes => at(minutes).toISOString();

const report = () => ({
  violations: [{
    blueprintId: 'plan', kind: 'forbidden-edge', severity: 'critical',
    title: 'UI 直连数据层', reason: 'UI 不应依赖数据层', from: 'src/ui', to: 'src/data',
    affectedModules: ['src/data', 'src/ui'], affectedFiles: ['src/ui/a.ts', 'src/data/db.ts'],
    affectedEdges: [{ from: 'src/ui', to: 'src/data' }],
  }],
});

test('the ledger remembers each step, so any past moment can be reconstructed', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-timeline-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));
  const engine = new DriftEngine({ workspaceStore: new WorkspaceStore({ projectRoot: workspace }), gracePeriodMs: 10 * MIN, graceTurns: 0, gracePolicy: 'either' });

  engine.evaluate({ reports: [report()], turn: { turnId: 't1' }, touchedFiles: ['src/ui/a.ts'], now: at(0) });
  engine.tick({ now: at(12) });                         // quiet for 12 minutes: red
  const id = engine.getOverlays().entries[0].id;
  engine.defer(id, { reason: '先做别的' });             // deferred "now"
  const deferredAt = engine.getOverlays().entries[0].deferredAt;
  engine.evaluate({ reports: [{ violations: [] }], turn: { turnId: 't2' }, now: at(80) }); // fixed

  const steps = engine.timeline();
  assert.deepEqual(steps.map(s => s.status), ['grace', 'alert', 'deferred', 'resolved']);
  assert.ok(steps.every(s => s.driftId === id && s.title === 'UI 直连数据层'));
  assert.deepEqual(steps[0].files, ['src/data/db.ts', 'src/ui/a.ts']);

  assert.deepEqual({ ...engine.stateAt(iso(-5)), items: [] }, { alert: 0, deferred: 0, grace: 0, items: [] }, 'before it existed');
  assert.equal(engine.stateAt(iso(5)).grace, 1, 'still in the buffer');
  const red = engine.stateAt(iso(13));
  assert.equal(red.alert, 1);
  assert.equal(red.items[0].title, 'UI 直连数据层');
  assert.equal(engine.stateAt(deferredAt).deferred, 1, 'light red after the user deferred it');
  assert.equal(engine.stateAt(deferredAt).alert, 0);
  assert.deepEqual({ ...engine.stateAt(iso(81)), items: [] }, { alert: 0, deferred: 0, grace: 0, items: [] }, 'nothing left after the fix');

  // a new engine reading the saved ledger sees the same history
  const reloaded = new DriftEngine({ workspaceStore: new WorkspaceStore({ projectRoot: workspace }), gracePeriodMs: 10 * MIN, graceTurns: 0 });
  assert.deepEqual(reloaded.timeline().map(s => s.status), ['grace', 'alert', 'deferred', 'resolved']);
});

test('undeferring turns it red again and the timeline shows it; ledgers from before transitions still work', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-timeline-legacy-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));
  const store = new WorkspaceStore({ projectRoot: workspace });
  const engine = new DriftEngine({ workspaceStore: store, gracePeriodMs: 0, graceTurns: 0, gracePolicy: 'either' });
  engine.evaluate({ reports: [report()], turn: { turnId: 't1' }, touchedFiles: ['src/ui/a.ts'], now: at(0) });
  const id = engine.getOverlays().entries[0].id;
  engine.defer(id);
  engine.undefer(id);
  assert.deepEqual(engine.timeline().map(s => s.status), ['grace', 'alert', 'deferred', 'alert']);

  // an entry saved by an older version: no `transitions`, only the four timestamps
  const branch = store.currentBranch();
  const ledger = store.readDriftLedger(branch);
  for (const entry of ledger.entries) delete entry.transitions;
  Object.assign(ledger.entries[0], { firstSeenAt: iso(0), alertedAt: iso(11), deferredAt: iso(20), resolvedAt: iso(30) });
  store.writeDriftLedger(ledger, branch);
  const legacy = new DriftEngine({ workspaceStore: store, gracePeriodMs: 0, graceTurns: 0 });
  assert.deepEqual(legacy.timeline().map(s => s.status), ['grace', 'alert', 'deferred', 'resolved']);
  assert.equal(legacy.stateAt(iso(15)).alert, 1);
  assert.equal(legacy.stateAt(iso(25)).deferred, 1);
});

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
    srv.on('error', reject);
  });
}
async function until(fn, what, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try { const value = await fn(); if (value) return value; } catch { /* retry */ }
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error('Timed out waiting for ' + what);
}
const getJson = async url => (await fetch(url)).json();

test('E2E: the drift timeline endpoint and each history event carry the state of that moment', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-timeline-e2e-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));
  const repo = path.join(workspace, 'repo');
  for (const [file, text] of Object.entries({
    'src/ui/cart.ts': "import { queryDb } from '../data/db.ts';\nexport function renderCart() { return queryDb('c'); }\n",
    'src/data/db.ts': 'export function queryDb(s: string) { return [s]; }\n',
  })) {
    await fs.mkdir(path.dirname(path.join(repo, file)), { recursive: true });
    await fs.writeFile(path.join(repo, file), text);
  }
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [
    path.join(appRoot, 'src', 'cli.mjs'), 'watch', '--source', repo, '--out', path.join(workspace, 'data'),
    '--port', String(port), '--views', 'functional-architecture,file-tree', '--drift-grace-ms', '0', '--drift-grace-turns', '1',
  ], { cwd: appRoot, stdio: 'ignore', windowsHide: true });
  t.after(async () => { try { await fetch(base + '/api/shutdown', { method: 'POST', signal: AbortSignal.timeout(500) }); } catch { /* ignore */ } child.kill(); });
  await until(async () => (await getJson(base + '/health')).ready, 'watcher health');

  assert.equal((await getJson(base + '/api/drift/timeline')).events.length, 0, 'no drift, no steps');
  await fetch(base + '/api/workspace/spec', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ markdown: '# demo\n- 禁止依赖: src/ui -> src/data : UI 不能直连数据层\n' }) });
  await until(async () => (await getJson(base + '/api/drift')).summary?.alert === 1, 'the drift alert');
  const afterRed = await getJson(base + '/api/drift/timeline');
  assert.deepEqual(afterRed.events.map(e => e.status), ['grace', 'alert']);

  // a code change after the alert produces a history event that knows the branch was red then
  await fs.writeFile(path.join(repo, 'src/ui/extra.ts'), 'export const extra = 1;\n');
  const redEvent = await until(async () => {
    const { events } = await getJson(base + '/api/history?limit=20');
    return events.find(e => e.drift?.alert === 1);
  }, 'a history event recorded while red');
  assert.equal(redEvent.drift.items[0].title, '禁止依赖违规：src/ui -> src/data');
  assert.equal((await getJson(base + '/api/history/' + redEvent.id)).drift.alert, 1);

  // fixing it adds the resolved step, and later history events no longer say red
  await fs.writeFile(path.join(repo, 'src/ui/cart.ts'), 'export function renderCart() { return 1; }\n');
  await until(async () => (await getJson(base + '/api/drift/timeline')).events.some(e => e.status === 'resolved'), 'the resolved step');
  assert.deepEqual((await getJson(base + '/api/drift/timeline')).events.map(e => e.status), ['grace', 'alert', 'resolved']);
});
