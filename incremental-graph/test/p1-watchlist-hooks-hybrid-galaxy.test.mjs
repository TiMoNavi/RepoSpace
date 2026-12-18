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
import { AutoTurnDetector } from '../src/lib/auto-turn-detector.mjs';
import { TurnCoordinator } from '../src/lib/turn-coordinator.mjs';
import { buildGalaxyDiagram, enrichGalaxyWithFunctionalLayer } from '../src/lib/galaxy-3d.mjs';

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

test('WatchlistStore subscribes, detects 1-hop CodeGraph impacts, injects AI context, and unsubscribes', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-p1-watch-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));

  const files = {
    'src/ui/checkout.ts': parseSourceFile('src/ui/checkout.ts', `import { runPay } from '../service/pay.ts';\nexport function clickPay() { return runPay(); }\n`),
    'src/service/pay.ts': parseSourceFile('src/service/pay.ts', `export function runPay() { return true; }\n`),
    'src/other/util.ts': parseSourceFile('src/other/util.ts', `export function noop() {}\n`),
  };
  const graph = new CodeGraph(files);
  const store = new WorkspaceStore({ projectRoot: workspace });
  const watchlist = new WatchlistStore({ workspaceStore: store });

  const sub = watchlist.subscribe({
    id: 'pay-core',
    title: '支付核心逻辑',
    paths: ['src/service/pay.ts'],
    notes: '重点盯防支付调用方改动',
  });
  assert.equal(sub.id, 'pay-core');

  // Changing 1-hop caller src/ui/checkout.ts impacts the watch on src/service/pay.ts
  const impact = watchlist.evaluateImpact({ changedFiles: ['src/ui/checkout.ts'], graph, turn: { turnId: 't-1' } });
  assert.equal(impact.impactedWatches.length, 1);
  assert.equal(impact.impactedWatches[0].id, 'pay-core');
  assert.deepEqual(impact.impactedWatches[0].impactedFiles, ['src/ui/checkout.ts']);

  const ctx = watchlist.contextSummary(graph);
  assert.equal(ctx.length, 1);
  assert.equal(ctx[0].directNeighborCount, 1);

  // Unsubscribe removes it cleanly
  const unsub = watchlist.unsubscribe('pay-core');
  assert.equal(unsub.unsubscribed, true);
  assert.equal(watchlist.list().length, 0);
});

test('AutoTurnDetector commits buffered edits on session completion and handles host hook events', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-p1-autoturn-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));

  const flushes = [];
  const coordinator = new TurnCoordinator({
    dataRoot: path.join(workspace, 'data'),
    projectRoot: workspace,
    syncMode: 'turn',
    async onFlush(args) {
      flushes.push(args);
      return { changed: args.paths || [], rendered: ['dependency-3d'], turn: args.turn };
    },
  });
  t.after(() => coordinator.close());

  const detector = new AutoTurnDetector({ turnCoordinator: coordinator });

  // 1. Session transition: running -> completed with pending file change triggers auto-commit
  coordinator.notifyFileChange('src/a.ts');
  await detector.processSessionSnapshot({
    sessions: [{ id: 'sess-1', provider: 'Codex', status: 'running', updatedAt: '2026-12-18T01:00:00Z' }],
  });
  assert.equal(flushes.length, 0);

  const autoRes = await detector.processSessionSnapshot({
    sessions: [{ id: 'sess-1', provider: 'Codex', status: 'completed', summary: 'Refactored A', updatedAt: '2026-12-18T01:01:00Z' }],
  });
  assert.equal(autoRes.length, 1);
  assert.equal(flushes.length, 1);
  assert.equal(flushes[0].turn.summary, 'Refactored A');

  // 2. Host Hook start -> edit -> stop lifecycle
  const started = await detector.handleHook({ event: 'UserPromptSubmit', session_id: 'claude-1', agent: 'Claude', prompt: 'Add feature' });
  assert.equal(started.action, 'turn-started');
  await detector.handleHook({ event: 'PostToolUse', session_id: 'claude-1', file: 'src/b.ts' });
  const ended = await detector.handleHook({ event: 'Stop', session_id: 'claude-1', summary: 'Finished feature' });
  assert.equal(ended.action, 'turn-ended');
  assert.equal(flushes.length, 2);
});

test('enrichGalaxyWithFunctionalLayer fuses blueprint items, branch spec, watches, and drift states', () => {
  const files = {
    'src/ui/page.ts': parseSourceFile('src/ui/page.ts', `import { db } from '../data/db.ts';\nexport function view() { return db(); }\n`),
    'src/data/db.ts': parseSourceFile('src/data/db.ts', `export function db() { return 1; }\n`),
  };
  const graph = new CodeGraph(files);
  const baseGalaxy = buildGalaxyDiagram(graph.atlasInput(), { projectName: 'hybrid-demo' });

  const enriched = enrichGalaxyWithFunctionalLayer(baseGalaxy, {
    branchSpec: { exists: true, branch: 'feat/demo', branchSlug: 'feat--demo', title: '演示功能线', featureLines: ['页面渲染'], focusPaths: ['src/ui'] },
    blueprintReports: [{
      blueprintId: 'main-plan',
      items: [
        { id: 'ui', label: '前端页面', status: 'implemented', matchedFiles: ['src/ui/page.ts'], matchedModules: ['src/ui'] },
        { id: 'cache', label: '缓存层', status: 'planned', targetPaths: ['src/cache'], matchedFiles: [], matchedModules: [] },
      ],
    }],
    watches: [{ id: 'w-1', title: '页面渲染关注', paths: ['src/ui/page.ts'] }],
    driftOverlays: {
      branch: 'feat/demo',
      summary: { alert: 1, deferred: 0 },
      byFile: { 'src/ui/page.ts': { visualState: 'red' } },
      byModule: { 'src/ui': { visualState: 'red' } },
    },
  });

  const layer = enriched.liveDataset.functionalLayer;
  assert.equal(layer.mode, 'functional-code-hybrid');
  assert.equal(layer.ghostSystems.length, 1, 'planned item produces ghost star');
  assert.ok(layer.featureNodes.some(n => n.source === 'blueprint' && n.driftState === 'red'));
  assert.ok(layer.featureNodes.some(n => n.source === 'branch-spec'));
  assert.ok(layer.featureNodes.some(n => n.source === 'watch'));
  assert.ok(layer.hybridLinks.some(l => l.kind === 'implements' && l.driftState === 'red'));
  assert.equal(enriched.meta.title, '功能-代码混合星云 3D');
});

test('E2E P1 HTTP flow: watches, host hook context injection, hybrid galaxy-3d, and reviews UI', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-p1-e2e-'));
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
    '--views', 'dependency-3d,galaxy-3d,file-tree',
    '--drift-grace-ms', '0',
    '--drift-grace-turns', '1',
  ], { cwd: appRoot, stdio: 'ignore', windowsHide: true });
  t.after(async () => {
    try { await fetch(baseUrl + '/api/shutdown', { method: 'POST', signal: AbortSignal.timeout(500) }); } catch { /* ignore */ }
    child.kill();
  });

  await waitForHealth(baseUrl);

  // 1. Add branch spec with forbidden rule + focus path
  await fetch(baseUrl + '/api/workspace/spec', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ markdown: '# P1 主线\n- 关注 `src/ui/page.ts`\n- 禁止依赖: src/ui -> src/data : 禁止越层\n' }),
  });

  // 2. Subscribe a watch
  const watchRes = await fetch(baseUrl + '/api/watches', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'ui-watch', title: '页面入口关注', paths: ['src/ui/page.ts'] }),
  });
  assert.equal(watchRes.status, 201);

  // 3. Call /api/hooks/turn -> receives driftAlerts + activeWatches + promptHint
  const hookRes = await (await fetch(baseUrl + '/api/hooks/turn', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ event: 'UserPromptSubmit', session_id: 'hook-s1', agent: 'Claude' }),
  })).json();
  assert.equal(hookRes.action, 'turn-started');
  assert.equal(hookRes.aiContext.driftAlerts.length, 1);
  assert.equal(hookRes.aiContext.activeWatches.length, 1);
  assert.ok(hookRes.aiContext.promptHint.includes('架构偏离告警'));

  // 4. Hybrid galaxy-3d.json contains functionalLayer with branch-spec & watch nodes + red drift
  const galaxy = await (await fetch(baseUrl + '/api/diagrams/galaxy-3d.json')).json();
  assert.equal(galaxy.liveDataset.functionalLayer.mode, 'functional-code-hybrid');
  assert.ok(galaxy.liveDataset.functionalLayer.featureNodes.some(n => n.source === 'watch' && n.watchId === 'ui-watch'));

  // 5. Reviews page contains blueprint proposals & drift defer UI
  const reviewsHtml = await (await fetch(baseUrl + '/reviews')).text();
  assert.match(reviewsHtml, /待确认的理想架构更新提案/);
  assert.match(reviewsHtml, /架构偏离台账/);
});
