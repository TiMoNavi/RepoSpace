import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { IncrementalIndex } from '../src/lib/incremental-index.mjs';
import { buildCelesketch3dHtml, resolveCelesketchDistDir } from '../src/lib/celesketch-3d.mjs';
import { CelesketchWorkspaceService, serveCelesketchStaticAsset } from '../src/lib/celesketch-service.mjs';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const readBody = req => new Promise((resolve, reject) => {
  let body = '';
  req.setEncoding('utf8');
  req.on('data', chunk => { body += chunk; });
  req.on('end', () => resolve(body));
  req.on('error', reject);
});

test('Celesketch 3D builds 3-level code hierarchy with real import edges, mounts compiled bundle, and supports full backend ops/undo/SSE sync', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-celesketch-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));
  const projectRoot = path.join(workspace, 'project');
  const dataRoot = path.join(workspace, 'data');
  const flowFile = path.join(workspace, 'checkout.json');
  await fs.cp(path.join(appRoot, 'fixtures/checkout-app'), projectRoot, { recursive: true });
  await fs.copyFile(path.join(appRoot, 'flows/checkout.json'), flowFile);

  const index = new IncrementalIndex({ projectRoot, dataRoot, flowFile, render: true });
  await index.initialize();

  const diagramRaw = await fs.readFile(path.join(dataRoot, 'diagrams', 'celesketch-3d.json'), 'utf8');
  const diagram = JSON.parse(diagramRaw);
  const doc = diagram.document;
  assert.equal(doc.formatVersion, 1);
  assert.ok(doc.components.length >= 6, 'projects domains, modules, and key source files');
  assert.ok(doc.connections.length >= 2, 'derives real import connections between files/modules');

  const allowedCompKeys = new Set(['slug', 'id', 'parent', 'type', 'name', 'position', 'replicaGroupId', 'color']);
  for (const comp of doc.components) {
    for (const key of Object.keys(comp)) {
      assert.ok(allowedCompKeys.has(key), `strict Celesketch Component schema allows key ${key}`);
    }
  }

  const topLevel = doc.components.filter(c => c.parent === null);
  const level1 = doc.components.filter(c => c.parent !== null && topLevel.some(top => top.id === c.parent));
  const level2 = doc.components.filter(c => c.parent !== null && level1.some(mid => mid.id === c.parent));
  assert.ok(topLevel.length >= 2, 'has top-level domain/module containers');
  assert.ok(level1.length >= 2, 'has drillable module layer');
  assert.ok(level2.length >= 3, 'has drillable source file layer');

  // Ensure every world has unique integer [x, y, z] positions
  const byParent = new Map();
  for (const comp of doc.components) {
    assert.equal(comp.position.length, 3);
    assert.ok(comp.position.every(Number.isInteger));
    const key = `${comp.parent ?? 'ROOT'}:${comp.position.join(',')}`;
    assert.equal(byParent.has(key), false, `duplicate position ${key}`);
    byParent.set(key, comp.id);
  }

  // Verify generated HTML mounts compiled Celesketch bundle + inline bootstrap
  const viewHtml = await fs.readFile(path.join(dataRoot, 'views', 'celesketch-3d.html'), 'utf8');
  assert.match(viewHtml, /window\.__CELESKETCH_BOOTSTRAP__/);
  assert.match(viewHtml, /window\.__CELESKETCH_DATA__/);
  assert.match(viewHtml, /\/celesketch-app\/assets\/index-[^"']+\.js/);
  assert.match(viewHtml, /\/celesketch-app\/assets\/index-[^"']+\.css/);

  const snapshotHtml = await buildCelesketch3dHtml(diagram, { mode: 'snapshot' });
  assert.match(snapshotHtml, /"mode":"snapshot"/);

  // Start local test HTTP server hosting CelesketchWorkspaceService and static assets
  const service = new CelesketchWorkspaceService({ dataRoot });
  t.after(() => service.close());
  const distDir = resolveCelesketchDistDir();

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (await serveCelesketchStaticAsset(url.pathname, req, res, distDir)) return;
    if (await service.handleApiRequest(req, res, { url, readBody, baseUrl: `http://127.0.0.1:${port}` })) return;
    res.writeHead(404);
    res.end('Not found');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  t.after(() => new Promise(resolve => server.close(resolve)));

  // Verify static bundle asset & font serving
  const jsMatch = viewHtml.match(/src="(\/celesketch-app\/assets\/index-[^"]+\.js)"/);
  assert.ok(jsMatch, 'HTML contains compiled Celesketch entry script');
  const assetRes = await fetch(`http://127.0.0.1:${port}${jsMatch[1]}`);
  assert.equal(assetRes.status, 200);
  assert.match(assetRes.headers.get('content-type') || '', /javascript/);

  // Vite's worker URL is rooted at /assets even when the app is mounted under
  // /celesketch-app, so the shared UI/API host must serve this route too.
  const workerName = (await fs.readdir(path.join(distDir, 'assets')))
    .find(name => /^routes\.worker-[^/]+\.js$/.test(name));
  assert.ok(workerName, 'compiled Celesketch routing worker exists');
  const workerRes = await fetch(`http://127.0.0.1:${port}/assets/${workerName}`);
  assert.equal(workerRes.status, 200);
  assert.match(workerRes.headers.get('content-type') || '', /javascript/);
  assert.ok((await workerRes.text()).length > 0, 'routing worker response is not empty');

  const fontRes = await fetch(`http://127.0.0.1:${port}/fonts/inter-latin.woff2`);
  assert.equal(fontRes.status, 200);

  // Verify GET /api/projects/workspace
  const projRes = await fetch(`http://127.0.0.1:${port}/api/projects/workspace`);
  assert.equal(projRes.status, 200);
  const projPayload = await projRes.json();
  assert.equal(projPayload.project.id, 'workspace');
  assert.equal(projPayload.document.components.length, doc.components.length);

  // Connect SSE listener and verify initial snapshot + live operation + live index sync
  const sseController = new AbortController();
  t.after(() => sseController.abort());
  const sseRes = await fetch(`http://127.0.0.1:${port}/api/projects/workspace/events`, {
    signal: sseController.signal,
  });
  assert.equal(sseRes.status, 200);
  const reader = sseRes.body.getReader();
  const decoder = new TextDecoder();
  let sseBuffer = '';
  const readUntilEvent = async expectedEvent => {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      if (sseBuffer.includes(`event: ${expectedEvent}\n`)) {
        const idx = sseBuffer.indexOf(`event: ${expectedEvent}\n`);
        const endIdx = sseBuffer.indexOf('\n\n', idx);
        if (endIdx !== -1) {
          const block = sseBuffer.slice(idx, endIdx);
          sseBuffer = sseBuffer.slice(endIdx + 2);
          const dataLine = block.split('\n').find(line => line.startsWith('data: '));
          return JSON.parse(dataLine.slice(6));
        }
      }
      const { value, done } = await reader.read();
      if (done) break;
      sseBuffer += decoder.decode(value, { stream: true });
    }
    throw new Error(`Timed out waiting for SSE event: ${expectedEvent}`);
  };

  const initialSnapshot = await readUntilEvent('snapshot');
  assert.equal(initialSnapshot.document.components.length, doc.components.length);

  // Apply interactive createComponents operation via POST /api/projects/workspace/ops
  const opRes = await fetch(`http://127.0.0.1:${port}/api/projects/workspace/ops`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      opId: 'test-op-create-cache',
      op: {
        type: 'createComponents',
        components: [
          { name: 'Redis Session Cache', type: 'cache', parent: null, position: [12, 0, 12], color: 'theme-4' },
        ],
      },
    }),
  });
  assert.equal(opRes.status, 200);
  const opOutcome = await opRes.json();
  assert.equal(opOutcome.createdIds.length, 1);

  const sseChange = await readUntilEvent('change');
  assert.equal(sseChange.revision, opOutcome.revision);
  assert.equal(sseChange.entry.opId, 'test-op-create-cache');

  // Undo operation via POST /api/projects/workspace/undo
  const undoRes = await fetch(`http://127.0.0.1:${port}/api/projects/workspace/undo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ opId: 'test-undo-cache', expectedSeq: opOutcome.seq }),
  });
  assert.equal(undoRes.status, 200);
  const undoChange = await readUntilEvent('change');
  assert.equal(undoChange.entry.kind, 'undo');

  // Trigger real source file addition in IncrementalIndex and sync live delta to SSE
  const newFile = 'src/service/payment-gateway.ts';
  await fs.mkdir(path.dirname(path.join(projectRoot, newFile)), { recursive: true });
  await fs.writeFile(
    path.join(projectRoot, newFile),
    "import { saveOrder } from '../db/order-repo';\nexport function chargeOrder(id: string) { return saveOrder(id); }\n",
  );
  const updateResult = await index.update([newFile]);
  assert.ok(updateResult.rendered.includes('celesketch-3d'));
  const synced = service.syncWorkspaceFromDisk('Added payment-gateway.ts');
  assert.equal(synced, true);

  const agentChange = await readUntilEvent('change');
  assert.equal(agentChange.entry.actor, 'agent');
  const agentPing = await readUntilEvent('agent');
  assert.equal(agentPing.done, true);
});
