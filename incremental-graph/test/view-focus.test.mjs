import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ViewFocusAdvisor, buildViewFocusContext, VIEW_FOCUS_VIEWS } from '../src/lib/view-focus.mjs';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
    server.on('error', reject);
  });
}

async function waitForHealth(baseUrl, childOutput = () => '') {
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(baseUrl + '/health', { signal: AbortSignal.timeout(500) });
      if (response.ok && (await response.json()).ready) return;
    } catch { /* retry while the local watcher starts */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Timed out waiting for view-focus test watcher. ' + childOutput());
}

test('view focus context keeps only indexed files inside the project and derives candidate modules', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'repospace-focus-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const graph = { files: new Map([['src/ui/page.ts', {}], ['src/data/store.ts', {}]]) };
  const context = buildViewFocusContext({
    projectRoot: root,
    graph,
    context: {
      activeFile: path.join(root, 'src', 'ui', 'page.ts'),
      recentFiles: ['src/data/store.ts', '../outside.ts', 'src/not-indexed.ts'],
      summary: '\u0000更新支付入口',
    },
  });
  assert.equal(context.activeFile, 'src/ui/page.ts');
  assert.deepEqual(context.files, ['src/ui/page.ts', 'src/data/store.ts']);
  assert.deepEqual(context.moduleIds, ['src/data', 'src/ui']);
  assert.equal(context.summary, '更新支付入口');
});

test('view focus recommendation validates Ollama output and publishes a PICO-ready focus event', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'repospace-focus-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const graph = { files: new Map([['src/ui/page.ts', {}]]) };
  let request;
  let published;
  const advisor = new ViewFocusAdvisor({
    projectRoot: root,
    endpoint: 'http://127.0.0.1:11434/',
    model: 'gemma2:2b',
    fetchImpl: async (url, init) => {
      request = { url, body: JSON.parse(init.body) };
      return new Response(JSON.stringify({ message: { content: JSON.stringify({
        viewId: 'functional-architecture', moduleId: 'src/ui', reason: '正在修改界面模块',
      }) } }), { status: 200 });
    },
    onRecommendation: value => { published = value; },
  });
  const result = await advisor.recommend({
    graph,
    context: { activeFile: 'src/ui/page.ts', intent: '调整页面交互', source: 'vscode' },
  });

  assert.equal(request.url, 'http://127.0.0.1:11434/api/chat');
  assert.equal(request.body.model, 'gemma2:2b');
  assert.equal(request.body.stream, false);
  assert.deepEqual(JSON.parse(request.body.messages[1].content).moduleIds, ['src/ui']);
  assert.equal(result.type, 'view-focus');
  assert.equal(result.action, 'focus');
  assert.equal(result.viewId, 'functional-architecture');
  assert.equal(result.moduleId, 'src/ui');
  assert.equal(published.id, result.id);
  assert.equal(advisor.status().latest.id, result.id);
  assert.ok(VIEW_FOCUS_VIEWS.includes(result.viewId));
});

test('view focus advisor rejects model selections outside the allowlist', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'repospace-focus-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const advisor = new ViewFocusAdvisor({
    projectRoot: root,
    fetchImpl: async () => new Response(JSON.stringify({ message: { content: '{"viewId":"arbitrary-window","moduleId":null,"reason":"focus"}' } }), { status: 200 }),
  });
  await assert.rejects(advisor.recommend({ context: { summary: '审查依赖' }, graph: { files: new Map() } }), /未知视图/);
});

test('HTTP view-focus API returns status and publishes recommendations to SSE clients', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-view-focus-http-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));
  const projectRoot = path.join(workspace, 'repo');
  await fs.mkdir(path.join(projectRoot, 'src', 'ui'), { recursive: true });
  await fs.writeFile(path.join(projectRoot, 'src', 'ui', 'page.ts'), 'export function renderPage() { return true; }\n');

  const modelPort = await freePort();
  const modelServer = http.createServer(async (req, res) => {
    for await (const _chunk of req) { /* consume request */ }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: { content: JSON.stringify({
      viewId: 'functional-architecture', moduleId: 'src/ui', reason: '正在编辑界面模块',
    }) } }));
  });
  await new Promise(resolve => modelServer.listen(modelPort, '127.0.0.1', resolve));
  t.after(() => modelServer.close());

  const apiPort = await freePort();
  const baseUrl = `http://127.0.0.1:${apiPort}`;
  let childLog = '';
  const child = spawn(process.execPath, [
    path.join(appRoot, 'src', 'cli.mjs'), 'watch',
    '--source', projectRoot,
    '--flow', path.join(appRoot, 'flows', 'checkout.json'),
    '--out', path.join(workspace, 'data'),
    '--port', String(apiPort),
  ], {
    cwd: appRoot,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    env: { ...process.env, ARCHIFY_OLLAMA_ENDPOINT: `http://127.0.0.1:${modelPort}`, ARCHIFY_VIEW_FOCUS_MODEL: 'gemma2:2b' },
  });
  child.stdout.on('data', chunk => { childLog += chunk.toString(); });
  child.stderr.on('data', chunk => { childLog += chunk.toString(); });
  t.after(async () => {
    try { await fetch(baseUrl + '/api/shutdown', { method: 'POST', signal: AbortSignal.timeout(500) }); } catch { /* ignore */ }
    child.kill();
  });
  await waitForHealth(baseUrl, () => childLog.slice(-3000));

  const status = await (await fetch(baseUrl + '/api/view-focus')).json();
  assert.equal(status.provider, 'ollama');
  assert.equal(status.model, 'gemma2:2b');
  assert.ok(status.moduleIds.includes('src/ui'));

  const stream = await fetch(baseUrl + '/events');
  const reader = stream.body.getReader();
  const event = (async () => {
    let buffer = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) throw new Error('SSE stream ended before focus event');
      buffer += new TextDecoder().decode(value);
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() || '';
      for (const block of blocks) if (block.includes('event: view-focus')) return block;
    }
  })();
  const posted = await fetch(baseUrl + '/api/view-focus', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ activeFile: 'src/ui/page.ts', summary: '正在调整界面' }),
  });
  assert.equal(posted.status, 200);
  const body = await posted.json();
  assert.equal(body.recommendation.moduleId, 'src/ui');
  const eventBlock = await Promise.race([
    event,
    new Promise((_, reject) => setTimeout(() => reject(new Error('Timed out waiting for view-focus SSE')), 3000)),
  ]);
  assert.match(eventBlock, /"action":"focus"/);
  await reader.cancel();
});
