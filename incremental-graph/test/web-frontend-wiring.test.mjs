import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseSourceFile, CodeGraph, buildArchitectureDiagram, functionalComponentOfModule } from '../src/lib/source-index.mjs';
import { tintForFunctionalArchitecture, tintForDiagram } from '../src/lib/view-tint.mjs';
import { IncrementalIndex } from '../src/lib/incremental-index.mjs';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const graphOf = files => new CodeGraph(Object.fromEntries(Object.entries(files).map(([p, t]) => [p, parseSourceFile(p, t)])));
const SAMPLE = {
  'src/ui/cart.ts': "import { queryDb } from '../data/db.ts';\nexport function renderCart() { return queryDb('c'); }\n",
  'src/ui/home.ts': "import { handle } from '../api/orders.ts';\nexport function renderHome() { return handle(); }\n",
  'src/api/orders.ts': "export function handle() { return 1; }\n",
  'src/data/db.ts': "export function queryDb(s: string) { return [s]; }\n",
};
const overlayFor = (byModule, byEdge = {}) => ({
  byModule: Object.fromEntries(Object.entries(byModule).map(([k, v]) => [k, { visualState: v }])),
  byFile: {},
  byEdge: Object.fromEntries(Object.entries(byEdge).map(([k, v]) => [k, { visualState: v }])),
});

test('classified features name the functional view and carry the explanation; a flow feature always wins', () => {
  const graph = graphOf(SAMPLE);
  const index = new IncrementalIndex({ projectRoot: appRoot, dataRoot: path.join(appRoot, 'test', '.unused-data'), flowFile: path.join(appRoot, 'flows', 'checkout.json') });
  assert.equal(index.setClassifiedFeatures([{ path: 'src/ui', label: '购物车与首页界面', domain: '前端', summary: '用户可见页面' }]), true);
  assert.equal(index.setClassifiedFeatures([{ path: 'src/ui', label: '购物车与首页界面', domain: '前端', summary: '用户可见页面' }]), false, 'same list: nothing to redraw');

  const features = index.effectiveFeatures([{ id: 'f-data', label: '数据存储', paths: ['src/data'] }]);
  const diagram = buildArchitectureDiagram(graph, features);
  const byLabel = Object.fromEntries(diagram.components.map(c => [c.label, c]));
  assert.ok(byLabel['购物车与首页界面']);
  assert.equal(byLabel['购物车与首页界面'].explanation, '前端：用户可见页面');
  assert.ok(byLabel['数据存储']);
  assert.ok(byLabel['待归类 · src/api'], 'unclassified stays visibly unclassified');
  assert.equal(byLabel['待归类 · src/api'].explanation, undefined);
  assert.ok(!diagram.components.some(c => 'sources' in c), 'sources would need pinned repository metadata');

  // The user's own flow feature for the same path beats the AI classification.
  const winner = index.effectiveFeatures([{ id: 'mine', label: '我的界面', paths: ['src/ui'] }]);
  assert.deepEqual(winner.filter(f => f.paths[0] === 'src/ui').map(f => f.label), ['我的界面']);
});

test('2D tint: red only on the components and the edge of the violating modules', () => {
  const graph = graphOf(SAMPLE);
  const features = [];
  const overlays = overlayFor({ 'src/ui': 'red', 'src/data': 'light_red' }, { 'src/ui\0src/data': 'red' });
  const tint = tintForFunctionalArchitecture({ graph, features, overlays });
  const idOf = functionalComponentOfModule(features);
  assert.deepEqual(Object.keys(tint.nodes).sort(), [idOf('src/data'), idOf('src/ui')].sort());
  assert.equal(tint.nodes[idOf('src/ui')], 'red');
  assert.equal(tint.nodes[idOf('src/data')], 'light_red');
  assert.deepEqual(tint.edges, { [`${idOf('src/ui')}\0${idOf('src/data')}`]: 'red' });

  // Two modules folded into one component: the worse state wins.
  const folded = tintForFunctionalArchitecture({
    graph, features: [{ id: 'x', label: '界面与接口', paths: ['src/ui', 'src/api'] }],
    overlays: overlayFor({ 'src/ui': 'light_red', 'src/api': 'red' }),
  });
  assert.equal(Object.values(folded.nodes)[0], 'red');

  const generic = tintForDiagram({ components: [{ id: 'a', path: 'src/ui' }, { id: 'b', path: 'src/api' }], connections: [] }, overlayFor({ 'src/ui': 'red' }));
  assert.deepEqual(generic.nodes, { a: 'red' });
});

test('the galaxy panel never writes HTML from data and is part of the page', async () => {
  const source = await fs.readFile(path.join(appRoot, 'frontends', 'web', 'views', 'galaxy-3d-functional-panel.js'), 'utf8');
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/.test(source), 'file names and AI-written text are data, not markup');
  const { buildGalaxy3dHtml } = await import('../src/lib/galaxy-3d.mjs');
  const html = await buildGalaxy3dHtml({ liveDataset: { clustersDef: [], galaxyLinks: [], starLinks: [], redViolations: [], aiFleetDefs: [], queryPresets: {} }, meta: {} });
  assert.ok(html.includes('repospace-functional-panel'));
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
  let last;
  while (Date.now() < deadline) {
    try { last = await fn(); if (last) return last; } catch { /* retry */ }
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error('Timed out waiting for ' + what);
}
const getJson = async url => (await fetch(url)).json();
const overlayOf = html => JSON.parse(/var o=(\{[\s\S]*?\});\s*window\.__REPOSPACE_DRIFT_OVERLAY=o;/.exec(html)[1]);
const galaxyPayload = html => JSON.parse(/<script id="galaxy-payload" type="application\/json">([\s\S]*?)<\/script>/.exec(html)[1]);

test('E2E web wiring: classification renames the views, drift is red on exactly the right nodes, edges and stars, and clears when fixed', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-web-wiring-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));
  const repo = path.join(workspace, 'repo');
  for (const [file, text] of Object.entries({
    ...SAMPLE,
    'src/data/orderRepo.ts': "import { queryDb } from './db.ts';\nexport function save() { return queryDb('s'); }\n",
  })) {
    await fs.mkdir(path.dirname(path.join(repo, file)), { recursive: true });
    await fs.writeFile(path.join(repo, file), text);
  }
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [
    path.join(appRoot, 'src', 'cli.mjs'), 'watch', '--source', repo, '--out', path.join(workspace, 'data'),
    '--port', String(port), '--views', 'functional-architecture,galaxy-3d,file-tree',
    '--drift-grace-ms', '0', '--drift-grace-turns', '1',
  ], { cwd: appRoot, stdio: 'ignore', windowsHide: true });
  t.after(async () => { try { await fetch(base + '/api/shutdown', { method: 'POST', signal: AbortSignal.timeout(500) }); } catch { /* ignore */ } child.kill(); });
  await until(async () => (await getJson(base + '/health')).ready, 'watcher health');

  const spec = await fetch(base + '/api/workspace/spec', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ markdown: '# demo\n- 禁止依赖: src/ui -> src/data : UI 不能直连数据层\n' }) });
  assert.equal(spec.status, 200);
  await until(async () => (await getJson(base + '/api/drift')).summary?.alert === 1, 'the drift alert');

  // 1. the 2D view: exact nodes and the exact edge
  const archHtml = await (await fetch(base + '/view/functional-architecture.html')).text();
  const arch = overlayOf(archHtml);
  const components = (await getJson(base + '/api/diagrams/functional-architecture.json')).components;
  const idOfLabel = label => components.find(c => c.label === label)?.id;
  assert.deepEqual(Object.keys(arch.tint.nodes).sort(), [idOfLabel('待归类 · src/data'), idOfLabel('待归类 · src/ui')].sort());
  assert.deepEqual(Object.keys(arch.tint.edges), [`${idOfLabel('待归类 · src/ui')}\0${idOfLabel('待归类 · src/data')}`]);
  assert.equal(arch.entries[0].title, '禁止依赖违规：src/ui -> src/data');
  assert.ok(archHtml.includes("setProperty('stroke'"), 'the page paints by exact id');

  // 2. the AI classifies src/ui once: the functional view and the galaxy are renamed, the tint follows
  const saved = await fetch(base + '/api/workspace/features', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path: 'src/ui', label: '购物车与首页界面', domain: '前端', summary: '用户可见页面' }) });
  assert.equal(saved.status, 200);
  const renamed = await until(async () => {
    const d = await getJson(base + '/api/diagrams/functional-architecture.json');
    return d.components.find(c => c.label === '购物车与首页界面') ? d : null;
  }, 'the renamed functional view');
  assert.equal(renamed.components.find(c => c.label === '购物车与首页界面').explanation, '前端：用户可见页面');
  assert.ok(renamed.components.some(c => c.label === '待归类 · src/api'));
  const archAfter = overlayOf(await (await fetch(base + '/view/functional-architecture.html')).text());
  const newId = renamed.components.find(c => c.label === '购物车与首页界面').id;
  assert.ok(archAfter.tint.nodes[newId], 'the tint moved to the renamed component');

  // 3. the galaxy page: drift lives on the violating files only, plus the panel
  const galaxyHtml = await (await fetch(base + '/view/galaxy-3d.html')).text();
  const payload = galaxyPayload(galaxyHtml);
  const stars = [];
  (function walk(groups) { for (const g of groups || []) { for (const s of g.systems || []) stars.push(s); walk(g.groups); } })(payload.liveDataset.clustersDef.flatMap(g => g.groups));
  const stateOf = file => stars.find(s => s.star === file)?.driftState || null;
  assert.equal(stateOf('src/ui/cart.ts'), 'red');
  assert.equal(stateOf('src/data/db.ts'), 'red');
  assert.equal(stateOf('src/ui/home.ts'), null, 'same module, not part of the violation');
  assert.equal(stateOf('src/data/orderRepo.ts'), null);
  assert.ok(payload.liveDataset.clustersDef.some(g => g.name === '购物车与首页界面'), 'galaxy named by the classification');
  assert.ok(galaxyHtml.includes('repospace-functional-panel') && galaxyHtml.includes('__REPOSPACE_DRIFT_OVERLAY'));

  // 4. fix the code: everything goes quiet
  await fs.writeFile(path.join(repo, 'src/ui/cart.ts'), "export function renderCart() { return 1; }\n");
  await until(async () => (await getJson(base + '/api/drift')).summary?.alert === 0, 'the drift to resolve');
  const quiet = overlayOf(await (await fetch(base + '/view/functional-architecture.html')).text());
  assert.deepEqual(quiet.tint, { nodes: {}, edges: {} });
});
