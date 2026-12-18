import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseSourceFile, CodeGraph } from '../src/lib/source-index.mjs';
import { explainArchitecture } from '../src/lib/archify-explainer.mjs';
import { WorkspaceStore } from '../src/lib/workspace-store.mjs';
import { DiagramHistory } from '../src/lib/diagram-history.mjs';
import { WorkbenchStore } from '../src/lib/workbench-store.mjs';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

async function waitForHealth(baseUrl, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(baseUrl + '/health', { signal: AbortSignal.timeout(500) });
      if (res.ok) {
        const json = await res.json();
        if (json.ready) return json;
      }
    } catch { /* retry */ }
    await new Promise(r => setTimeout(r, 120));
  }
  throw new Error('Timed out waiting for watcher health at ' + baseUrl);
}

test('explainArchitecture restores vendor/archify rule evaluation, hotspots, and one-sentence summary', async () => {
  const files = {
    'src/ui/app.ts': parseSourceFile('src/ui/app.ts', `import { handle } from '../service/order.ts';\nexport function start() { return handle(); }\n`),
    'src/service/order.ts': parseSourceFile('src/service/order.ts', `import { save } from '../data/repo.ts';\nexport function handle() { return save(); }\n`),
    'src/data/repo.ts': parseSourceFile('src/data/repo.ts', `import { handle } from '../service/order.ts';\nexport function save() { return handle; }\n`),
  };
  const graph = new CodeGraph(files);

  const result = await explainArchitecture({
    graph,
    branchSpec: { exists: true, title: '订单闭环' },
    driftOverlays: { summary: { alert: 1, deferred: 0 }, byModule: { 'src/ui': { visualState: 'red' } } },
  });

  assert.match(result.oneLiner, /JS\/TS 项目/);
  assert.match(result.oneLiner, /订单闭环/);
  assert.match(result.oneLiner, /深红告警/);
  assert.ok(result.summary.rulesEvaluated.length > 0, 'vendor/archify rules executed');
  assert.ok(result.diagnostics.some(d => /cycle/i.test(d.code)), 'vendor/archify detects service <-> data cycle');
  assert.ok(result.brief.hotspots.length > 0);
  assert.equal(result.modules.length, 3);

  const focused = await explainArchitecture({ graph, target: 'src/ui' });
  assert.match(focused.oneLiner, /src\/ui 属于入口\/编排层/);
});

test('WorkbenchStore places, moves, freezes slots with DiagramHistory eviction protection, and unfreezes', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-p2-wb-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));

  const store = new WorkspaceStore({ projectRoot: workspace });
  const history = new DiagramHistory({ dataRoot: path.join(workspace, 'data'), maxEntries: 2 });
  const wb = new WorkbenchStore({ workspaceStore: store, diagramHistory: history });

  const e1 = history.record({
    at: '2026-12-18T00:00:01.000Z',
    source: 'test',
    diagrams: [{ id: 'file-tree', title: 'Tree', type: 'tree', before: null, after: { nodes: [{ id: '1' }] } }],
  });
  history.record({
    at: '2026-12-18T00:00:02.000Z',
    source: 'test',
    diagrams: [{ id: 'file-tree', title: 'Tree', type: 'tree', before: { nodes: [{ id: '1' }] }, after: { nodes: [{ id: '1' }, { id: '2' }] } }],
  });

  const slot = wb.placeSlot('pico', { slotId: 'desk-left', diagramId: 'dependency-3d', pose: { x: -0.6, y: 1.1, z: -0.8, scale: 1.2 } });
  assert.equal(slot.mode, 'live');

  const frozen = wb.freezeSlot('pico', 'desk-left', { eventId: e1.id });
  assert.equal(frozen.mode, 'frozen');
  assert.equal(frozen.frozenEventId, e1.id);

  // Record a 3rd event (exceeding maxEntries=2): e1 MUST survive because desk-left froze it!
  history.record({
    at: '2026-12-18T00:00:03.000Z',
    source: 'test',
    diagrams: [{ id: 'file-tree', title: 'Tree', type: 'tree', before: { nodes: [{ id: '1' }, { id: '2' }] }, after: { nodes: [{ id: '1' }, { id: '2' }, { id: '3' }] } }],
  });
  assert.ok(history.read(e1.id), 'frozen history snapshot is protected from eviction');

  const unfrozen = wb.unfreezeSlot('pico', 'desk-left');
  assert.equal(unfrozen.mode, 'live');
  assert.equal(unfrozen.frozenEventId, null);
});

test('E2E P2 HTTP flow: auth token guard, live .repospace .md auto-trigger, /api/explain, and workbench slots', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-p2-e2e-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));

  const projectRoot = path.join(workspace, 'repo');
  const dataRoot = path.join(workspace, 'data');
  await fs.mkdir(path.join(projectRoot, 'src', 'ui'), { recursive: true });
  await fs.mkdir(path.join(projectRoot, 'src', 'data'), { recursive: true });
  await fs.writeFile(path.join(projectRoot, 'src', 'data', 'db.ts'), 'export function queryDb() { return []; }\n');
  await fs.writeFile(path.join(projectRoot, 'src', 'ui', 'page.ts'), `import { queryDb } from '../data/db.ts';\nexport function render() { return queryDb(); }\n`);

  const port = await freePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const token = 'secret-pico-token-99';
  const authHeaders = { Authorization: 'Bearer ' + token };

  const child = spawn(process.execPath, [
    path.join(appRoot, 'src', 'cli.mjs'), 'watch',
    '--source', projectRoot,
    '--out', dataRoot,
    '--port', String(port),
    '--views', 'dependency-3d,file-tree',
    '--drift-grace-ms', '0',
    '--drift-grace-turns', '1',
    '--auth-token', token,
  ], { cwd: appRoot, stdio: 'ignore', windowsHide: true });
  t.after(async () => {
    try { await fetch(baseUrl + '/api/shutdown', { method: 'POST', headers: authHeaders, signal: AbortSignal.timeout(500) }); } catch { /* ignore */ }
    child.kill();
  });

  const health = await waitForHealth(baseUrl);
  assert.equal(health.authRequired, true);

  // 1. Auth token guard rejects unauthenticated requests
  const unauthRes = await fetch(baseUrl + '/api/status');
  assert.equal(unauthRes.status, 401);

  const authStatus = await (await fetch(baseUrl + '/api/status', { headers: authHeaders })).json();
  assert.ok(authStatus.oneLiner && authStatus.oneLiner.includes('JS/TS'), 'status carries Archify one-liner');

  // 2. Drop a .md file directly into .repospace/ on disk -> watcher auto-parses & triggers drift!
  await fs.mkdir(path.join(projectRoot, '.repospace'), { recursive: true });
  await fs.writeFile(
    path.join(projectRoot, '.repospace', 'feature-spec.md'),
    '# 订单直连检查\n- 禁止依赖: src/ui -> src/data : 禁止 UI 绕层直连 DB\n',
  );
  let detected = false;
  for (let i = 0; i < 40; i++) {
    const drift = await (await fetch(baseUrl + '/api/drift', { headers: authHeaders })).json();
    if (drift.activeAlerts?.length > 0) { detected = true; break; }
    await new Promise(r => setTimeout(r, 150));
  }
  assert.equal(detected, true, 'dropping .md into .repospace/ automatically triggers spec parsing & drift evaluation');

  // 3. /api/explain returns one-sentence summary mentioning the dropped .md title & alert
  const explain = await (await fetch(baseUrl + '/api/explain', { headers: authHeaders })).json();
  assert.match(explain.oneLiner, /订单直连检查/);
  assert.match(explain.oneLiner, /深红告警/);

  // 4. Workbench slots place -> freeze -> list -> remove
  const placed = await (await fetch(baseUrl + '/api/workbench/slots', {
    method: 'POST',
    headers: { ...authHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({ clientId: 'pico', slotId: 'main-card', diagramId: 'dependency-3d', pose: { x: 0.4, y: 1.2, z: -0.9 } }),
  })).json();
  assert.equal(placed.slot.slotId, 'main-card');

  const frozen = await (await fetch(baseUrl + '/api/workbench/slots/main-card/freeze', {
    method: 'POST',
    headers: { ...authHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({ clientId: 'pico' }),
  })).json();
  assert.equal(frozen.slot.mode, 'frozen');

  const wbState = await (await fetch(baseUrl + '/api/workbench?clientId=pico', { headers: authHeaders })).json();
  assert.equal(wbState.slots.length, 1);
  assert.ok(wbState.dock.some(d => d.diagramId === 'dependency-3d' && d.placed));
});
