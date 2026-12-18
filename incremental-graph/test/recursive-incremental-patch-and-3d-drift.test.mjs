import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseSourceFile, CodeGraph } from '../src/lib/source-index.mjs';
import { WorkspaceStore } from '../src/lib/workspace-store.mjs';
import { WatchlistStore } from '../src/lib/watchlist.mjs';
import { AuthoredDiagrams } from '../src/lib/authored-diagrams.mjs';
import { buildIncrementalScope, buildWatchFocusDiagram } from '../src/lib/incremental-scope.mjs';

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

test('buildIncrementalScope returns minimal unclassified scope and drops to L0 after 1-call classification', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-scope-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));

  const files = {
    'src/ui/checkout.ts': parseSourceFile('src/ui/checkout.ts', `import { applyPromo } from '../promo/coupon.ts';\nexport function checkout() { return applyPromo(); }\n`),
    'src/promo/coupon.ts': parseSourceFile('src/promo/coupon.ts', `export function applyPromo() { return 0.9; }\n`),
  };
  const graph = new CodeGraph(files);
  const store = new WorkspaceStore({ projectRoot: workspace });
  store.upsertFeature({ path: 'src/ui', label: '结账前端', domain: '前端' });

  const scopeBefore = await buildIncrementalScope({ graph, workspaceStore: store, changedFiles: ['src/promo/coupon.ts'] });
  assert.equal(scopeBefore.recursionLevel, 'L1-classify-then-L2-patch');
  assert.equal(scopeBefore.unclassifiedModules.length, 1);
  assert.equal(scopeBefore.unclassifiedModules[0].id, 'src/promo');
  assert.deepEqual(scopeBefore.unclassifiedModules[0].callers, ['src/ui']);

  // Single lightweight semantic classification into .repospace/branches/<branch>/features.json
  store.upsertFeature({ path: 'src/promo', label: '优惠券核销', domain: '交易核心', summary: '负责折扣与满减' });
  const scopeAfter = await buildIncrementalScope({ graph, workspaceStore: store, changedFiles: ['src/promo/coupon.ts'] });
  assert.equal(scopeAfter.unclassifiedModules.length, 0);
  assert.equal(scopeAfter.recursionLevel, 'L0-no-ai-needed');
});

test('AuthoredDiagrams.patchDiagram patches snapshot in-place and routes plan patches to user approval', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-patch-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));

  const store = new WorkspaceStore({ projectRoot: workspace });
  const authored = new AuthoredDiagrams({ dataRoot: path.join(workspace, 'data'), workspaceStore: store });

  const baseArch = {
    schema_version: 1,
    diagram_type: 'architecture',
    meta: { title: '核心理想架构' },
    layout: { mode: 'auto' },
    components: [
      { id: 'ui', type: 'frontend', label: 'UI' },
      { id: 'svc', type: 'backend', label: 'Service' },
    ],
    connections: [{ id: 'c1', from: 'ui', to: 'svc', label: 'calls' }],
  };
  const plan = await authored.publish('patch-plan', baseArch, true, 'plan');

  // Scoped patch on plan -> creates pending_approval proposal with archifyDelta without overwriting plan v1
  const patchedPlan = await authored.patchDiagram('patch-plan', {
    upsertComponents: [{ id: 'promo', type: 'backend', label: '优惠券核销' }],
    upsertConnections: [{ id: 'c2', from: 'svc', to: 'promo', label: '核销' }],
    upsertBindings: { promo: { paths: ['src/promo'] } },
    reason: '新增优惠券模块局部补丁',
  }, { expectedDigest: plan.diagram.digest });
  assert.equal(patchedPlan.pendingApproval, true);
  assert.equal(patchedPlan.proposal.diff.archifyDelta?.engine, 'archify-architecture-delta');
  assert.equal((await authored.read('patch-plan')).components.length, 2, 'plan remains untouched until approved');

  // Scoped patch on snapshot -> applies directly without touching untouched nodes
  const snap = await authored.publish('patch-snap', baseArch, true, 'snapshot');
  const patchedSnap = await authored.patchDiagram('patch-snap', {
    upsertComponents: [{ id: 'promo', type: 'backend', label: '优惠券核销' }],
  }, { expectedDigest: snap.diagram.digest });
  assert.equal(patchedSnap.pendingApproval, undefined);
  assert.equal((await authored.read('patch-snap')).components.length, 3);
});

test('buildWatchFocusDiagram auto-builds standalone focus graph with red/light_red drift propagation', () => {
  const files = {
    'src/ui/page.ts': parseSourceFile('src/ui/page.ts', `import { db } from '../data/db.ts';\nexport function render() { return db(); }\n`),
    'src/data/db.ts': parseSourceFile('src/data/db.ts', `export function db() { return []; }\n`),
  };
  const graph = new CodeGraph(files);
  const watch = { id: 'ui-focus', title: '页面渲染链路', paths: ['src/ui/page.ts'], functions: [] };

  const redDiag = buildWatchFocusDiagram(watch, graph, {
    byFile: { 'src/ui/page.ts': { visualState: 'red' } },
    byModule: { 'src/ui': { visualState: 'red' } },
    byEdge: { 'src/ui\0src/data': { visualState: 'red' } },
  });
  assert.equal(redDiag.driftState, 'red');
  assert.equal(redDiag.components.length, 2);
  assert.equal(redDiag.connections[0].driftState, 'red');

  const lightRedDiag = buildWatchFocusDiagram(watch, graph, {
    byFile: { 'src/ui/page.ts': { visualState: 'light_red' } },
    byModule: { 'src/ui': { visualState: 'light_red' } },
    byEdge: { 'src/ui\0src/data': { visualState: 'light_red' } },
  });
  assert.equal(lightRedDiag.driftState, 'light_red');
  assert.equal(lightRedDiag.connections[0].driftState, 'light_red');
});

test('E2E HTTP: watch focus view auto-renders with red/light_red overlay, incremental-scope, and classify', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-rec-e2e-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));

  const projectRoot = path.join(workspace, 'repo');
  const dataRoot = path.join(workspace, 'data');
  await fs.mkdir(path.join(projectRoot, 'src', 'ui'), { recursive: true });
  await fs.mkdir(path.join(projectRoot, 'src', 'data'), { recursive: true });
  await fs.writeFile(path.join(projectRoot, 'src', 'data', 'db.ts'), 'export function queryDb() { return []; }\n');
  await fs.writeFile(path.join(projectRoot, 'src', 'ui', 'page.ts'), `import { queryDb } from '../data/db.ts';\nexport function render() { return queryDb(); }\n`);

  const port = await freePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [
    path.join(appRoot, 'src', 'cli.mjs'), 'watch',
    '--source', projectRoot,
    '--out', dataRoot,
    '--port', String(port),
    '--views', 'dependency-3d,file-tree',
    '--drift-grace-ms', '0',
    '--drift-grace-turns', '1',
  ], { cwd: appRoot, stdio: 'ignore', windowsHide: true });
  t.after(async () => {
    try { await fetch(baseUrl + '/api/shutdown', { method: 'POST', signal: AbortSignal.timeout(500) }); } catch { /* ignore */ }
    child.kill();
  });

  await waitForHealth(baseUrl);

  // Add forbidden rule so src/ui -> src/data is red
  await fetch(baseUrl + '/api/workspace/spec', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ markdown: '# main\n- 禁止依赖: src/ui -> src/data : 禁止直连\n' }),
  });

  // Subscribe a watch -> appears in /api/catalog as watch:ui-focus and renders standalone HTML with red drift overlay!
  await fetch(baseUrl + '/api/watches', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'ui-focus', title: '页面入口', paths: ['src/ui/page.ts'] }),
  });

  const catalog = await (await fetch(baseUrl + '/api/catalog')).json();
  const watchItem = catalog.diagrams.find(d => d.id === 'watch:ui-focus');
  assert.ok(watchItem, 'watch auto-registers in catalog');
  assert.equal(watchItem.driftState, 'red');

  const watchHtml = await (await fetch(baseUrl + '/view/watch/ui-focus.html')).text();
  assert.match(watchHtml, /__REPOSPACE_DRIFT_OVERLAY/);
  assert.match(watchHtml, /深红偏离/);

  // Incremental scope detects unclassified modules & classify clears them
  const scope = await (await fetch(baseUrl + '/api/incremental-scope')).json();
  assert.ok(scope.unclassifiedModules.some(m => m.id === 'src/ui'));
  await fetch(baseUrl + '/api/workspace/features', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path: 'src/ui', label: '前端页面层', domain: '表现层' }),
  });
  const scope2 = await (await fetch(baseUrl + '/api/incremental-scope')).json();
  assert.ok(!scope2.unclassifiedModules.some(m => m.id === 'src/ui'));
});
