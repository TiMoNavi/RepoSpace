import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseSourceFile, CodeGraph } from '../src/lib/source-index.mjs';
import { WorkspaceStore } from '../src/lib/workspace-store.mjs';
import { compareBlueprintWithCode } from '../src/lib/blueprint-alignment.mjs';
import { DriftEngine, applyDriftOverlayToDiagram } from '../src/lib/drift-engine.mjs';
import { AuthoredDiagrams } from '../src/lib/authored-diagrams.mjs';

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

test('Kotlin parser and CodeGraph resolve package/symbol/wildcard imports and incremental relinks', () => {
  const uiCode = `
package com.demo.ui
import com.demo.service.OrderService
import com.demo.data.*

class CheckoutScreen {
  suspend fun submitOrder(svc: OrderService) {
    val repo = OrderRepo()
    svc.createOrder(repo)
  }
}
`;
  const serviceCode = `
package com.demo.service
import com.demo.data.OrderRepo

class OrderService {
  fun createOrder(repo: OrderRepo) {
    if (true) {
      repo.save()
    }
  }
}
`;
  const dataCode = `
package com.demo.data

data class Order(val id: String)
class OrderRepo {
  fun save() {}
}
`;
  const files = {
    'src/ui/CheckoutScreen.kt': parseSourceFile('src/ui/CheckoutScreen.kt', uiCode),
    'src/service/OrderService.kt': parseSourceFile('src/service/OrderService.kt', serviceCode),
    'src/data/OrderRepo.kt': parseSourceFile('src/data/OrderRepo.kt', dataCode),
  };
  assert.equal(files['src/ui/CheckoutScreen.kt'].language, 'kotlin');
  assert.equal(files['src/ui/CheckoutScreen.kt'].packageName, 'com.demo.ui');
  assert.ok(files['src/ui/CheckoutScreen.kt'].symbols.includes('CheckoutScreen'));
  assert.ok(files['src/ui/CheckoutScreen.kt'].functions.some(fn => fn.name === 'submitOrder'));

  const graph = new CodeGraph(files);
  assert.ok(graph.edges.has('src/ui\0src/service'), 'ui -> service edge resolved');
  assert.ok(graph.edges.has('src/ui\0src/data'), 'ui -> data wildcard edge resolved');
  assert.ok(graph.edges.has('src/service\0src/data'), 'service -> data edge resolved');
  assert.equal(graph.atlasInput().facts.repository.language, 'kotlin');

  // Remove data file and verify incremental relink clears stale edges
  delete files['src/data/OrderRepo.kt'];
  const affected = graph.apply(files, ['src/data/OrderRepo.kt']);
  assert.ok(affected.has('src/service/OrderService.kt'));
  assert.ok(!graph.edges.has('src/service\0src/data'));
});

test('WorkspaceStore detects git branch, parses branch .md specs/rules, and separates .local/', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-p0-ws-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));

  await fs.mkdir(path.join(workspace, '.git'), { recursive: true });
  await fs.writeFile(path.join(workspace, '.git', 'HEAD'), 'ref: refs/heads/feat/checkout-flow\n');

  const store = new WorkspaceStore({ projectRoot: workspace });
  assert.equal(store.currentBranch().branch, 'feat/checkout-flow');
  assert.equal(store.currentBranch().branchSlug, 'feat--checkout-flow');

  const spec = store.writeBranchSpec(`---
title: 结账主链路
layers: ui -> service -> data
---
# 结账功能线
- 追踪 \`src/ui/checkout.ts\` 到 \`src/service/order.ts\`
- 禁止依赖: src/ui -> src/data : UI 不得绕过 Service 直连 Data
`);
  assert.equal(spec.exists, true);
  assert.equal(spec.title, '结账主链路');
  assert.ok(spec.focusPaths.includes('src/ui/checkout.ts'));
  assert.deepEqual(spec.rules.layers, ['ui', 'service', 'data']);
  assert.equal(spec.rules.forbidden.length, 1);
  assert.equal(spec.rules.forbidden[0].from, 'src/ui');
  assert.equal(spec.rules.forbidden[0].to, 'src/data');

  // Verify .repospace/.gitignore protects .local/
  const gitignore = await fs.readFile(path.join(workspace, '.repospace', '.gitignore'), 'utf8');
  assert.match(gitignore, /\.local\//);

  const run = store.recordAgentRun({ agent: 'ArchAgent', summary: 'Initial plan check', steps: [{ step: 1, action: 'scan' }] });
  assert.ok(run.file.includes('.repospace/.local/agent-runs/'));
  assert.equal(store.listAgentRuns(5).length, 1);
});

test('DriftEngine enforces grace -> red alert -> light_red defer -> resolved across all diagram overlays', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-p0-drift-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));

  const store = new WorkspaceStore({ projectRoot: workspace });
  const plan = {
    schema_version: 1,
    diagram_type: 'architecture',
    meta: { title: 'A-B-C 理想架构' },
    components: [
      { id: 'comp-a', label: 'A', targetPaths: ['src/a'] },
      { id: 'comp-b', label: 'B', targetPaths: ['src/b'] },
      { id: 'comp-c', label: 'C', targetPaths: ['src/c'] },
    ],
    connections: [
      { from: 'comp-a', to: 'comp-b', label: 'calls' },
      { from: 'comp-b', to: 'comp-c', label: 'calls' },
    ],
  };

  // Code introduces bypass A -> C and drops A -> B
  const files = {
    'src/a/index.ts': parseSourceFile('src/a/index.ts', `import { runC } from '../c/index.ts';\nexport function runA() { return runC(); }\n`),
    'src/b/index.ts': parseSourceFile('src/b/index.ts', `import { runC } from '../c/index.ts';\nexport function runB() { return runC(); }\n`),
    'src/c/index.ts': parseSourceFile('src/c/index.ts', `export function runC() { return 42; }\n`),
  };
  const graph = new CodeGraph(files);
  const report = compareBlueprintWithCode({ id: 'abc-plan', title: 'A-B-C 理想架构' }, plan, graph, Object.keys(files));
  assert.ok(report.violations.some(v => v.kind === 'unexpected-edge' && v.from === 'comp-a' && v.to === 'comp-c'), 'detects bypass A -> C');
  assert.ok(report.violations.some(v => v.kind === 'missing-link' && v.from === 'comp-a' && v.to === 'comp-b'), 'detects missing A -> B');

  const engine = new DriftEngine({ workspaceStore: store, gracePeriodMs: 60_000, graceTurns: 2, gracePolicy: 'either' });
  const t0 = new Date('2026-12-18T00:00:00.000Z');

  // Turn 1: enters grace period (no red alerts yet)
  const step1 = engine.evaluate({ reports: [report], graph, turn: { turnId: 'turn-1' }, now: t0 });
  assert.equal(step1.overlays.summary.grace, 2);
  assert.equal(step1.overlays.summary.alert, 0);
  assert.equal(step1.overlays.activeAlerts.length, 0);

  // Turn 2: the drift was left alone for only one turn so far -> still in the buffer
  const step1b = engine.evaluate({ reports: [report], graph, turn: { turnId: 'turn-2' }, now: new Date(t0.getTime() + 3000) });
  assert.equal(step1b.overlays.summary.grace, 2);
  assert.equal(step1b.overlays.summary.alert, 0);

  // Turn 3: left alone for graceTurns=2 turns (no affected file touched) -> transitions to alert (red)
  const step2 = engine.evaluate({ reports: [report], graph, turn: { turnId: 'turn-3' }, now: new Date(t0.getTime() + 5000) });
  assert.equal(step2.overlays.summary.alert, 2);
  assert.equal(step2.overlays.activeAlerts.length, 2);
  assert.equal(step2.overlays.byModule['src/a'].visualState, 'red');
  assert.equal(step2.overlays.byModule['src/c'].visualState, 'red');

  // Unified overlay decorates dependency-3d, file-tree, and functional-architecture simultaneously
  const dep3d = applyDriftOverlayToDiagram(graph.atlasInput(), step2.overlays);
  assert.equal(dep3d.graph.modules.find(m => m.id === 'src/a').driftState, 'red');
  const tree = applyDriftOverlayToDiagram({ diagram_type: 'tree', nodes: [{ id: 'src/a', path: 'src/a' }] }, step2.overlays);
  assert.equal(tree.nodes[0].driftState, 'red');

  // User defers the bypass drift -> light_red and removed from activeAlerts
  const bypassDrift = step2.overlays.activeAlerts.find(a => a.kind === 'unexpected-edge');
  const deferred = engine.defer(bypassDrift.id, { reason: '本周重构后再清理' });
  assert.equal(deferred.entry.status, 'deferred');
  assert.equal(deferred.entry.visualState, 'light_red');
  assert.ok(!deferred.overlays.activeAlerts.some(a => a.id === bypassDrift.id), 'deferred drift is no longer sent to AI');

  // Also defer missing-link so src/a becomes light_red across all views
  const missingDrift = step2.overlays.activeAlerts.find(a => a.kind === 'missing-link');
  const deferredAll = engine.defer(missingDrift.id, { reason: '暂缓' });
  assert.equal(deferredAll.overlays.activeAlerts.length, 0);
  assert.equal(deferredAll.overlays.byModule['src/a'].visualState, 'light_red');
  const dep3dDeferred = applyDriftOverlayToDiagram(graph.atlasInput(), deferredAll.overlays);
  assert.equal(dep3dDeferred.graph.modules.find(m => m.id === 'src/a').driftState, 'light_red');

  // Fix code: restore A -> B and remove A -> C -> drifts resolve
  files['src/a/index.ts'] = parseSourceFile('src/a/index.ts', `import { runB } from '../b/index.ts';\nexport function runA() { return runB(); }\n`);
  graph.apply(files, ['src/a/index.ts']);
  const fixedReport = compareBlueprintWithCode({ id: 'abc-plan', title: 'A-B-C 理想架构' }, plan, graph, Object.keys(files));
  const step3 = engine.evaluate({ reports: [fixedReport], graph, turn: { turnId: 'turn-4' }, now: new Date(t0.getTime() + 10000) });
  assert.equal(step3.overlays.summary.alert, 0);
  assert.equal(step3.overlays.summary.deferred, 0);
  assert.equal(step3.overlays.summary.resolved, 2);
});

test('AuthoredDiagrams requires user approval to update an existing plan and supports delete()', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-p0-plan-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));

  const store = new WorkspaceStore({ projectRoot: workspace });
  const authored = new AuthoredDiagrams({ dataRoot: path.join(workspace, 'data'), workspaceStore: store });

  const planV1 = {
    schema_version: 1,
    diagram_type: 'architecture',
    meta: { title: '核心架构' },
    layout: { mode: 'auto' },
    components: [{ id: 'api', type: 'frontend', label: 'API' }, { id: 'svc', type: 'backend', label: 'Service' }],
    connections: [{ id: 'c1', from: 'api', to: 'svc', label: 'calls' }],
  };
  const created = await authored.publish('core-plan', planV1, true, 'plan');
  assert.equal(created.pendingApproval, undefined);
  assert.equal(created.diagram.version, 1);
  assert.ok(fsSync.existsSync(path.join(workspace, '.repospace', 'branches', store.currentBranch().branchSlug, 'plans', 'core-plan.json')));

  const planV2 = {
    ...planV1,
    components: [...planV1.components, { id: 'cache', type: 'database', label: 'Cache' }],
    connections: [...planV1.connections, { id: 'c2', from: 'svc', to: 'cache', label: 'reads' }],
  };
  // Updating existing plan creates a pending proposal instead of overwriting
  const proposed = await authored.publish('core-plan', planV2, true, 'plan', created.diagram.digest, { reason: '引入缓存层' });
  assert.equal(proposed.pendingApproval, true);
  assert.equal(proposed.proposal.status, 'pending_approval');
  assert.deepEqual(proposed.proposal.diff.itemsAdded, ['cache']);
  assert.equal((await authored.read('core-plan')).components.length, 2, 'plan v1 was NOT overwritten before approval');

  // Approve proposal -> commits v2
  const approved = await authored.approvePlanProposal(proposed.proposal.proposalId, { note: '确认引入缓存' });
  assert.equal(approved.proposal.status, 'approved');
  assert.equal(approved.diagram.version, 2);
  assert.equal((await authored.read('core-plan')).components.length, 3);

  // Delete diagram
  const deleted = await authored.delete('core-plan');
  assert.equal(deleted.deleted, true);
  assert.equal((await authored.list()).length, 0);
});

test('E2E P0 HTTP flow: local-only blueprint approval, drift alert piggyback on turn/status, and defer API', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-p0-e2e-'));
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

  // 1. Write branch spec .md with forbidden rule: src/ui -> src/data
  const specRes = await fetch(baseUrl + '/api/workspace/spec', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ markdown: '# main\n- 禁止依赖: src/ui -> src/data : UI 不能直连数据层\n' }),
  });
  assert.equal(specRes.status, 200);

  // 2. Verify /api/status piggybacks active driftAlerts and dependency-3d.json carries driftState=red
  const status = await (await fetch(baseUrl + '/api/status')).json();
  assert.equal(status.driftAlerts.length, 1);
  assert.equal(status.driftAlerts[0].kind, 'forbidden-edge');
  const dep3d = await (await fetch(baseUrl + '/api/diagrams/dependency-3d.json')).json();
  assert.equal(dep3d.graph.modules.find(m => m.id === 'src/ui').driftState, 'red');

  // 3. Defer the drift -> turns light_red and disappears from status.driftAlerts
  const driftId = status.driftAlerts[0].id;
  const deferRes = await fetch(`${baseUrl}/api/drift/${driftId}/defer`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ reason: '稍后处理' }),
  });
  assert.equal(deferRes.status, 200);
  const statusAfterDefer = await (await fetch(baseUrl + '/api/status')).json();
  assert.equal(statusAfterDefer.driftAlerts.length, 0);
  const dep3dDeferred = await (await fetch(baseUrl + '/api/diagrams/dependency-3d.json')).json();
  assert.equal(dep3dDeferred.graph.modules.find(m => m.id === 'src/ui').driftState, 'light_red');

  // 4. Blueprint proposal local-only guard (missing Origin -> 403; local Origin -> 200)
  const planV1 = {
    schema_version: 1,
    diagram_type: 'architecture',
    meta: { title: 'E2E 蓝图' },
    layout: { mode: 'auto' },
    components: [{ id: 'ui', type: 'frontend', label: 'UI', targetPaths: ['src/ui'] }],
    connections: [],
  };
  const pub1 = await (await fetch(baseUrl + '/api/authored', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'e2e-plan', diagram: planV1, mode: 'plan' }),
  })).json();
  assert.equal(pub1.diagram.version, 1);

  const pub2Res = await fetch(baseUrl + '/api/authored', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      id: 'e2e-plan',
      diagram: { ...planV1, components: [...planV1.components, { id: 'data', type: 'database', label: 'Data', targetPaths: ['src/data'] }] },
      mode: 'plan',
      expectedDigest: pub1.diagram.digest,
      reason: '补充数据层',
    }),
  });
  assert.equal(pub2Res.status, 202);
  const pub2 = await pub2Res.json();
  assert.equal(pub2.pendingApproval, true);
  const proposalId = pub2.proposal.proposalId;

  const noOriginApprove = await fetch(`${baseUrl}/api/blueprints/proposals/${proposalId}/approve`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(noOriginApprove.status, 403, 'AI without local Origin cannot self-approve blueprint');

  const localApprove = await fetch(`${baseUrl}/api/blueprints/proposals/${proposalId}/approve`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: baseUrl },
    body: JSON.stringify({ note: '用户确认' }),
  });
  assert.equal(localApprove.status, 200);
  const approvedJson = await localApprove.json();
  assert.equal(approvedJson.diagram.version, 2);
});
