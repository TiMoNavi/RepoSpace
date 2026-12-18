import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { TurnCoordinator } from '../src/lib/turn-coordinator.mjs';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function reservePort() {
  const server = http.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  return port;
}

test('TurnCoordinator batches multi-file edits within an AI turn and supports concurrent multi-window turns', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-turn-unit-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));
  const flushes = [];
  const coordinator = new TurnCoordinator({
    dataRoot: workspace,
    syncMode: 'hybrid',
    debounceMs: 30,
    maxWaitMs: 80,
    async onFlush(batch) {
      flushes.push(batch);
      return { changed: batch.changedPaths, rendered: ['dependency-3d'], noop: false };
    },
  });
  t.after(() => coordinator.close());

  // Start AI turn in window A: edits separated by > debounceMs must NOT flush prematurely
  const started = coordinator.startTurn({
    turnId: 'turn-win-a-1',
    windowId: 'vscode-win-a',
    agent: 'GitHub Copilot',
    summary: '实现订单服务与鉴权中间件',
  });
  assert.equal(started.turnId, 'turn-win-a-1');

  coordinator.notifyFileChange('src/order.ts');
  await sleep(50);
  coordinator.notifyFileChange('src/auth.ts');
  await sleep(60);
  assert.equal(flushes.length, 0, 'file saves during an active AI turn stay buffered until turn end');

  // Concurrent window B opens its own turn
  coordinator.startTurn({
    turnId: 'turn-win-b-1',
    windowId: 'vscode-win-b',
    agent: 'Claude',
    summary: '补充日志工具',
  });
  coordinator.notifyFileChange('src/logger.ts');

  const endedA = await coordinator.endTurn({
    turnId: 'turn-win-a-1',
    summary: '已完成订单服务与鉴权中间件',
  });
  assert.equal(flushes.length, 1, 'ending turn flushes buffered edits atomically once');
  assert.deepEqual(flushes[0].paths, ['src/auth.ts', 'src/logger.ts', 'src/order.ts']);
  assert.equal(flushes[0].turn.turnId, 'turn-win-a-1');
  assert.equal(endedA.turn.summary, '已完成订单服务与鉴权中间件');

  // Window B makes one more edit and closes its turn
  coordinator.notifyFileChange('src/metrics.ts');
  await coordinator.endTurn({ turnId: 'turn-win-b-1' });
  assert.equal(flushes.length, 2);
  assert.deepEqual(flushes[1].paths, ['src/metrics.ts']);
  assert.equal(flushes[1].turn.windowId, 'vscode-win-b');
});

test('split backend/frontend ports, unique MCP tools, turn-based sync, #0 baseline replay, and blueprint alignment work end-to-end', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-split-e2e-'));
  const projectRoot = path.join(workspace, 'shop-platform');
  const dataRoot = path.join(workspace, 'data');
  const flowFile = path.join(appRoot, 'flows/unconfigured.json');
  const apiPort = await reservePort();
  const uiPort = await reservePort();
  await fs.cp(path.join(appRoot, 'fixtures/checkout-app'), projectRoot, { recursive: true });

  let child;
  let watcherStopped = false;
  t.after(async () => {
    if (child && child.exitCode === null) child.kill();
    if (!watcherStopped) {
      try { await fetch(`http://127.0.0.1:${apiPort}/api/shutdown`, { method: 'POST', headers: { host: `127.0.0.1:${apiPort}` } }); } catch {}
      for (let i = 0; i < 50; i++) {
        try { await fetch(`http://127.0.0.1:${apiPort}/health`); await sleep(80); }
        catch { break; }
      }
    }
    await fs.rm(workspace, { recursive: true, force: true });
  });

  child = spawn(process.execPath, ['src/mcp-server.mjs'], {
    cwd: appRoot,
    env: {
      ...process.env,
      ARCHIFY_PROJECT_ROOT: projectRoot,
      ARCHIFY_FLOW: flowFile,
      ARCHIFY_OUT: dataRoot,
      ARCHIFY_PORT: String(apiPort),
      ARCHIFY_UI_PORT: String(uiPort),
      ARCHIFY_SYNC_MODE: 'hybrid',
    },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });

  let stderrOut = '';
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
        const msg = JSON.parse(line);
        if (pending.has(msg.id)) {
          pending.get(msg.id).resolve(msg);
          pending.delete(msg.id);
        }
      } catch { stderrOut += line + '\n'; }
    }
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', chunk => { stderrOut += chunk; });

  const request = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`MCP ${method} timed out\n${stderrOut}`)); }, 90_000);
    pending.set(id, { resolve: value => { clearTimeout(timer); resolve(value); }, reject });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  const call = async (name, args = {}) => {
    const response = await request('tools/call', { name, arguments: args });
    assert.equal(response.error, undefined, JSON.stringify(response.error));
    return response.result.structuredContent;
  };

  await request('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'split-test', version: '1' } });
  const tools = (await request('tools/list')).result.tools;

  // 1. Verify no duplicate MCP tool registrations
  const names = tools.map(item => item.name);
  assert.equal(new Set(names).size, names.length, 'every MCP tool name in tools/list must be unique');
  const trackTool = tools.find(item => item.name === 'archify_track_user_flow');
  assert.ok(trackTool.inputSchema.properties.expectedDigest, 'archify_track_user_flow preserves expectedDigest');
  for (const expectedTool of ['archify_begin_turn', 'archify_end_turn', 'archify_commit_turn', 'archify_set_sync_mode', 'archify_compare_blueprint', 'archify_history']) {
    assert.ok(names.includes(expectedTool), `missing MCP tool ${expectedTool}`);
  }

  // 2. Verify backend API port & frontend UI port are decoupled over HTTP + CORS
  const status = await call('archify_status');
  assert.equal(status.port, apiPort);
  assert.equal(status.uiPort, uiPort);
  assert.equal(status.syncMode, 'hybrid');

  const openInfo = await call('archify_open_dashboard', { view: 'dependency-3d' });
  assert.equal(openInfo.apiUrl, `http://127.0.0.1:${apiPort}`);
  assert.equal(openInfo.uiUrl, `http://127.0.0.1:${uiPort}`);
  assert.ok(openInfo.url.startsWith(`http://127.0.0.1:${uiPort}/`));

  const uiHealth = await fetch(`http://127.0.0.1:${uiPort}/health`).then(r => r.json());
  assert.equal(uiHealth.role, 'frontend');
  assert.equal(uiHealth.apiBase, `http://127.0.0.1:${apiPort}`);

  const uiHtmlRes = await fetch(`http://127.0.0.1:${uiPort}/`);
  assert.equal(uiHtmlRes.status, 200);
  const uiHtml = await uiHtmlRes.text();
  assert.match(uiHtml, new RegExp(`<meta name="archify-api-base" content="http://127\\.0\\.0\\.1:${apiPort}">`));

  const apiDiagramRes = await fetch(`http://127.0.0.1:${apiPort}/api/diagrams/dependency-3d.json`);
  assert.equal(apiDiagramRes.status, 200);
  assert.equal(apiDiagramRes.headers.get('access-control-allow-origin'), '*', 'backend exposes CORS for split UI and PICO devices');

  // 3. Verify #0 Initial Baseline is recorded and renderable
  const initialHistory = await call('archify_history', { includeBaseline: true });
  assert.ok(initialHistory.baseline, '#0 baseline returned in history list');
  assert.equal(initialHistory.baseline.id, 'baseline');
  const baselineSnapRes = await fetch(`http://127.0.0.1:${apiPort}/history/view/baseline/dependency-3d/after`);
  assert.equal(baselineSnapRes.status, 200);

  // 4. Publish an ideal Plan Blueprint and compare against live CodeGraph
  const planDiagram = {
    schema_version: 1,
    diagram_type: 'architecture',
    meta: { title: '电商结账理想蓝图', subtitle: '早期架构设想' },
    layout: { mode: 'auto' },
    components: [
      { id: 'ui-checkout', type: 'frontend', label: '结账前端', targetPaths: ['src/ui/checkout.ts'] },
      { id: 'order-service', type: 'backend', label: '订单服务层', targetPaths: ['src/service'] },
      { id: 'fraud-engine', type: 'backend', label: '风控引擎', targetPaths: ['src/fraud/engine.ts'], targetFunctions: ['checkRisk'] },
    ],
    connections: [
      { id: 'c1', from: 'ui-checkout', to: 'order-service', label: '创建订单' },
      { id: 'c2', from: 'order-service', to: 'fraud-engine', label: '风控校验' },
    ],
  };
  const publishedPlan = await call('archify_publish_diagram', {
    id: 'ideal-architecture',
    diagram: planDiagram,
    mode: 'plan',
  });
  assert.equal(publishedPlan.diagram.mode, 'plan');

  const alignmentBefore = await call('archify_compare_blueprint', { id: 'ideal-architecture' });
  assert.equal(alignmentBefore.blueprint.summary.implementedCount, 2);
  assert.equal(alignmentBefore.blueprint.summary.plannedCount, 1);
  assert.equal(alignmentBefore.blueprint.items.find(i => i.id === 'fraud-engine').status, 'planned');
  assert.ok(alignmentBefore.blueprint.unplannedModules.some(m => m.id === 'src/data'), 'detects live src/data module not in blueprint');

  // 5. Execute a multi-file AI turn: implement fraud-engine across 2 separate edits and commit as ONE turn
  const turnBegin = await call('archify_begin_turn', {
    turnId: 'turn-fraud-impl',
    windowId: 'copilot-chat-1',
    agent: 'Copilot',
    summary: '按理想蓝图落地风控引擎并接入订单领域层',
  });
  assert.equal(turnBegin.turn.turnId, 'turn-fraud-impl');

  await fs.mkdir(path.join(projectRoot, 'src/fraud'), { recursive: true });
  await fs.writeFile(path.join(projectRoot, 'src/fraud/engine.ts'), 'export function checkRisk(total: number) { return total < 10000; }\n');
  await sleep(300); // > 180ms debounce window; must NOT have flushed yet!
  const midTurnStatus = await call('archify_status');
  assert.equal(midTurnStatus.turnStatus.activeTurnCount, 1);

  const orderServiceFile = (await fs.readdir(path.join(projectRoot, 'src/service')))[0];
  const orderServiceRel = `src/service/${orderServiceFile}`;
  const orderServiceSrc = await fs.readFile(path.join(projectRoot, orderServiceRel), 'utf8');
  await fs.writeFile(
    path.join(projectRoot, orderServiceRel),
    `import { checkRisk } from '../fraud/engine';\n` + orderServiceSrc + `\nexport const riskEnabled = checkRisk(100);\n`,
  );

  const turnEnd = await call('archify_end_turn', {
    turnId: 'turn-fraud-impl',
    files: ['src/fraud/engine.ts', orderServiceRel],
    summary: '完成风控引擎 checkRisk 实现并与订单模块打通',
  });
  assert.equal(turnEnd.turn.turnId, 'turn-fraud-impl');
  assert.ok(turnEnd.updateResult.rendered.includes('dependency-3d'));
  assert.ok(turnEnd.updateResult.rendered.includes('functional-architecture'));

  // Verify blueprint alignment now reports 100% (3/3 implemented & 2/2 connections verified) while plan diagram itself wasn't overwritten
  const alignmentAfter = await call('archify_compare_blueprint', { id: 'ideal-architecture' });
  assert.equal(alignmentAfter.blueprint.summary.implementedCount, 3);
  assert.equal(alignmentAfter.blueprint.summary.plannedCount, 0);
  assert.equal(alignmentAfter.blueprint.summary.coverageRatio, 1);
  assert.equal(alignmentAfter.blueprint.summary.verifiedConnections, 2);

  // Verify full history contains #0 baseline + pinned blueprint + single turn-merged code event
  const finalHistory = await call('archify_history', { includeBaseline: true });
  assert.ok(finalHistory.baseline);
  const fraudTurnEvents = finalHistory.events.filter(e => e.turn?.turnId === 'turn-fraud-impl');
  assert.equal(fraudTurnEvents.length, 1, 'all multi-file edits in the AI turn produced exactly 1 history entry');
  assert.equal(fraudTurnEvents[0].turn.summary, '完成风控引擎 checkRisk 实现并与订单模块打通');

  // Shut down cleanly
  const shutdown = await fetch(`http://127.0.0.1:${apiPort}/api/shutdown`, { method: 'POST' });
  assert.equal(shutdown.status, 202);
  for (let i = 0; i < 100; i++) {
    try { await fetch(`http://127.0.0.1:${apiPort}/health`); await sleep(50); }
    catch { watcherStopped = true; break; }
  }
  assert.equal(watcherStopped, true);
});
