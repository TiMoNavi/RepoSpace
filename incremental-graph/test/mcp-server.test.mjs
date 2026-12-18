import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function reservePort() {
  const server = http.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  return port;
}

test('MCP keeps Archify authoring, publishes plans, tracks local flows, and shares one watcher', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-mcp-'));
  const projectRoot = path.join(workspace, 'project');
  const dataRoot = path.join(workspace, 'data');
  const flowFile = path.join(appRoot, 'flows/unconfigured.json');
  const port = await reservePort();
  await fs.cp(path.join(appRoot, 'fixtures/checkout-app'), projectRoot, { recursive: true });
  let child;
  let watcherStopped = false;
  t.after(async () => {
    if (child && child.exitCode === null) child.kill();
    if (!watcherStopped) {
      try { await fetch(`http://127.0.0.1:${port}/api/shutdown`, { method: 'POST', headers: { host: `127.0.0.1:${port}` } }); } catch {}
      for (let i = 0; i < 50; i++) {
        try { await fetch(`http://127.0.0.1:${port}/health`); await sleep(100); }
        catch { break; }
      }
    }
    await fs.rm(workspace, { recursive: true, force: true });
  });

  child = spawn(process.execPath, ['src/mcp-server.mjs'], {
    cwd: appRoot,
    env: { ...process.env, ARCHIFY_PROJECT_ROOT: projectRoot, ARCHIFY_FLOW: flowFile, ARCHIFY_OUT: dataRoot, ARCHIFY_PORT: String(port) },
    stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
  });
  let output = '';
  let inputBuffer = '';
  let nextId = 1;
  const pending = new Map();
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => {
    inputBuffer += chunk;
    const lines = inputBuffer.split(/\r?\n/);
    inputBuffer = lines.pop();
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const message = JSON.parse(line);
        if (pending.has(message.id)) {
          pending.get(message.id).resolve(message);
          pending.delete(message.id);
        }
      } catch { output += line + '\n'; }
    }
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', chunk => { output += chunk; });

  const request = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`MCP ${method} timed out\n${output}`)); }, 90_000);
    pending.set(id, { resolve: value => { clearTimeout(timer); resolve(value); }, reject });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  const call = async (name, args = {}) => {
    const response = await request('tools/call', { name, arguments: args });
    assert.equal(response.error, undefined, JSON.stringify(response.error));
    return response.result.structuredContent;
  };

  const initialized = await request('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.ok(initialized.result.instructions.includes('Archify authoring Skill'));
  assert.ok(initialized.result.instructions.includes('pending semantic review'));
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  const tools = (await request('tools/list')).result.tools;
  assert.ok(tools.some(item => item.name === 'archify_track_user_flow'));
  assert.ok(tools.some(item => item.name === 'archify_pending_reviews'));
  assert.ok(tools.some(item => item.name === 'archify_recent_changes'));
  assert.ok(!tools.some(item => item.name === 'archify_confirm_review'), 'AI clients cannot clear reviews through MCP');
  assert.ok(tools.find(item => item.name === 'archify_diagram').inputSchema.properties.detail);

  const status = await call('archify_status');
  assert.equal(status.projectRoot, projectRoot);
  assert.equal(status.flowFile, flowFile);
  assert.equal(status.counters.tokenCalls, 0);
  assert.equal(status.pendingSemanticReviews, 0);
  assert.ok(Array.isArray(status.featureCoverage.unclassifiedModules));
  assert.ok(Number.isInteger(status.lastUpdate.parsedCount));
  assert.equal(Object.hasOwn(status.lastUpdate, 'parsed'), false, 'status keeps the initial whole-repository file list out of model context');
  assert.deepEqual((await call('archify_pending_reviews')).reviews, []);
  assert.deepEqual((await call('archify_recent_changes')).changes, []);
  const compactGraph = await call('archify_diagram', { diagram: 'dependency-3d' });
  assert.ok(compactGraph.modules > 0);
  const fullGraph = await call('archify_diagram', { diagram: 'dependency-3d', detail: true });
  assert.ok(fullGraph.graph.modules.length > 0);
  const flow = {
    title: '用户结账流程', description: '用户提交购物车并看到订单确认',
    sourceFiles: ['src/ui/checkout.ts'],
    participants: [
      { id: 'user', type: 'external', label: '用户' },
      { id: 'checkout', type: 'frontend', label: '结账页面', sourceFile: 'src/ui/checkout.ts' },
    ],
    steps: [
      { from: 'user', to: 'checkout', label: '提交结账' },
      { from: 'checkout', trace: { file: 'src/ui/checkout.ts', function: 'submitCheckout', depth: 4 } },
    ],
  };
  const tracked = await call('archify_track_user_flow', { id: 'checkout-flow', flow });
  assert.equal(tracked.diagram.mode, 'tracked');
  assert.ok(tracked.diagram.scope.includes('src/data/order-repository.ts'));
  const details = await call('archify_diagram', { diagram: 'custom:checkout-flow', detail: true });
  assert.ok(details.messages.some(message => message.label === 'saveOrder()'));

  const sourcePath = path.join(projectRoot, 'src/ui/checkout.ts');
  const source = await fs.readFile(sourcePath, 'utf8');
  await fs.writeFile(sourcePath, source.replace('confirmed`', 'completed`'));
  let pendingReview;
  for (let attempt = 0; attempt < 100; attempt++) {
    pendingReview = (await call('archify_pending_reviews')).reviews[0];
    if (pendingReview) break;
    await sleep(100);
  }
  assert.ok(pendingReview, 'a source change in the tracked flow should create a semantic review');
  const dashboardUrl = `http://127.0.0.1:${port}`;
  const history = await fetch(dashboardUrl + '/api/history?limit=20').then(response => response.json());
  const trackedHistory = history.events.find(item => item.changeId === pendingReview.review.changeId);
  assert.ok(trackedHistory?.charts.some(chart => chart.id === 'custom-checkout-flow'), 'tracked flow versions share the source-change history event');
  const sessionResponse = await fetch(dashboardUrl + '/api/session-activity', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessions: [{
      id: 'codex-test-session', provider: 'Codex · VS Code', model: 'test-model', status: 'completed',
      summary: 'Updated checkout logic', cwd: projectRoot, updatedAt: trackedHistory.at,
      recentFiles: trackedHistory.files, tools: ['exec_command'],
    }] }),
  });
  assert.equal(sessionResponse.status, 200);
  const linkedHistory = await fetch(dashboardUrl + '/api/history/' + trackedHistory.id).then(response => response.json());
  assert.equal(linkedHistory.sessionActivities[0]?.id, 'codex-test-session');
  assert.match(linkedHistory.sessionActivities[0]?.correlation || '', /file-overlap/);
  const trackedHistoryDetail = await fetch(dashboardUrl + '/api/history/' + trackedHistory.id).then(response => response.json());
  const trackedHistoryChart = trackedHistoryDetail.diagrams.find(item => item.id === 'custom-checkout-flow');
  assert.ok(trackedHistoryChart.beforeUrl && trackedHistoryChart.afterUrl);
  const reviewPage = await fetch(dashboardUrl + '/reviews');
  assert.equal(reviewPage.status, 200);
  assert.match(await reviewPage.text(), /我已检查并完成这条复核/);
  const rejectedConfirmation = await fetch(dashboardUrl + '/api/reviews/checkout-flow/confirm', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ changeId: pendingReview.review.changeId, expectedDigest: pendingReview.digest }),
  });
  assert.equal(rejectedConfirmation.status, 403, 'confirmation requires the local dashboard origin');
  const acceptedConfirmation = await fetch(dashboardUrl + '/api/reviews/checkout-flow/confirm', {
    method: 'POST', headers: { origin: dashboardUrl, 'content-type': 'application/json' },
    body: JSON.stringify({ changeId: pendingReview.review.changeId, expectedDigest: pendingReview.digest }),
  });
  assert.equal(acceptedConfirmation.status, 200);
  assert.equal((await call('archify_pending_reviews')).total, 0);

  const planned = await call('archify_publish_diagram', { id: 'checkout-plan', diagram: details, mode: 'plan' });
  assert.equal(planned.diagram.mode, 'plan');
  assert.ok(planned.diagram.status.includes('规划'));
  await call('archify_set_diagram_visibility', { id: 'checkout-plan', visible: false });
  const stale = await request('tools/call', { name: 'archify_publish_diagram', arguments: { id: 'checkout-plan', diagram: details, mode: 'plan', expectedDigest: 'stale-digest' } });
  assert.match(stale.error?.message || '', /Diagram changed since it was read/);
  const catalog = await call('archify_list_diagrams');
  assert.ok(!catalog.diagrams.some(item => item.id === 'custom:checkout-plan'));
  assert.ok(catalog.savedDrafts.some(item => item.id === 'checkout-plan' && !item.visible));
  assert.match((await call('archify_open_dashboard', { view: 'custom:checkout-flow' })).url, /custom%3Acheckout-flow/);
  assert.equal((await call('archify_open_dashboard', { view: 'history' })).url, `http://127.0.0.1:${port}/history`);
  assert.equal((await call('archify_open_dashboard', { view: 'reviews' })).url, dashboardUrl + '/reviews');

  const shutdown = await fetch(`http://127.0.0.1:${port}/api/shutdown`, { method: 'POST' });
  assert.equal(shutdown.status, 202);
  for (let i = 0; i < 100; i++) {
    try { await fetch(`http://127.0.0.1:${port}/health`); await sleep(50); }
    catch { watcherStopped = true; break; }
  }
  assert.equal(watcherStopped, true, 'MCP shutdown should release its shared watcher');
});
