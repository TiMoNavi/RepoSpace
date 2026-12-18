import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseSourceFile, CodeGraph, buildArchitectureDiagram, functionalComponentOfModule, unclassifiedLabel, featureRuleFor } from '../src/lib/source-index.mjs';
import { tintForScope, tintForDiagram, tintForTree, overlayGalaxyCycles, driftFindingsForAtlas } from '../src/lib/view-tint.mjs';
import vm from 'node:vm';
import os from 'node:os';
import { buildTreeDiagram } from '../src/lib/source-index.mjs';
import { createHash } from 'node:crypto';
import { IncrementalIndex } from '../src/lib/incremental-index.mjs';
import { buildFunctionalArchitecture } from '../src/lib/functional-architecture.mjs';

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

const FRONT_AND_DATA = [{ label: '前端', paths: ['src/ui', 'src/api'] }, { label: '数据', paths: ['src/data'] }];
const byLabel = diagram => Object.fromEntries(diagram.components.map(c => [c.label, c.id]));

test('2D tint: red reaches the affected boxes of EVERY level of the recursive functional view, and only those', () => {
  const graph = graphOf(SAMPLE);
  const built = buildFunctionalArchitecture(graph, { features: FRONT_AND_DATA, understanding: null });
  const overlays = overlayFor({ 'src/ui': 'red', 'src/data': 'light_red' }, { 'src/ui\0src/data': 'red' });
  overlays.byFile = { 'src/ui/cart.ts': { visualState: 'red' }, 'src/data/db.ts': { visualState: 'light_red' } };

  // level 1: functional domains. A domain is as red as the worst module inside it.
  const top = byLabel(built.diagram);
  const rootTint = tintForScope(built.scope, graph, overlays, built.diagram);
  assert.deepEqual(rootTint.nodes, { [top['前端']]: 'red', [top['数据']]: 'light_red' });
  assert.deepEqual(rootTint.edges, { [`${top['前端']}\0${top['数据']}`]: 'red' });

  // level 2: the modules of one domain. src/api is in the same domain but not part of any drift.
  const front = built.children.find(c => c.kind === 'domain' && c.diagram.meta.title.startsWith('前端'));
  const modules = byLabel(front.diagram);
  const frontTint = tintForScope(front.scope, graph, overlays, front.diagram);
  assert.deepEqual(frontTint.nodes, { [modules['前端 · ui']]: 'red' });
  assert.equal(modules['前端 · api'] !== undefined, true, 'a multi-module feature names each module by its own tail');

  // level 3: the files of a module. Only the file a violation names is red, its sibling is not.
  const ui = built.children.find(c => c.kind === 'module' && c.diagram.meta.title.startsWith('src/ui'));
  const files = Object.fromEntries(ui.diagram.components.map(c => [c.label, c.id]));
  const uiTint = tintForScope(ui.scope, graph, overlays, ui.diagram);
  assert.deepEqual(uiTint.nodes, { [files['cart.ts'] || files['src/ui/cart.ts']]: 'red' });

  // a module drift that names no file tints every file of the module instead
  const bare = tintForScope(ui.scope, graph, overlayFor({ 'src/ui': 'light_red' }), ui.diagram);
  assert.equal(Object.keys(bare.nodes).length, ui.diagram.components.length);
  assert.ok(Object.values(bare.nodes).every(state => state === 'light_red'));

  const generic = tintForDiagram({ components: [{ id: 'a', path: 'src/ui' }, { id: 'b', path: 'src/api' }], connections: [] }, overlayFor({ 'src/ui': 'red' }));
  assert.deepEqual(generic.nodes, { a: 'red' });
});

test('galaxy cycle findings use the same red nodes and edges in both 2D architecture views', () => {
  const graph = graphOf({
    'src/ui/cart.ts': "import { queryDb } from '../data/db.ts'; export function renderCart() { return queryDb(); }",
    'src/data/db.ts': "import { renderCart } from '../ui/cart.ts'; export function queryDb() { return renderCart(); }",
  });
  const galaxy = { liveDataset: {
    clustersDef: [{ groups: [{ systems: [
      { id: 'ui', star: 'src/ui/cart.ts', companionFiles: [] },
      { id: 'data', star: 'src/data/db.ts', companionFiles: [] },
    ] }] }],
    redViolations: [{ from: 'ui', to: 'data', reason: '依赖循环' }],
  } };
  const overlays = overlayGalaxyCycles(overlayFor({}), galaxy, graph);
  const built = buildFunctionalArchitecture(graph, { features: [{ label: '界面', paths: ['src/ui'] }, { label: '数据', paths: ['src/data'] }], understanding: null });
  const functional = tintForScope(built.scope, graph, overlays, built.diagram);
  const domainOf = byLabel(built.diagram);
  const tree = tintForTree(buildTreeDiagram(['src/ui/cart.ts', 'src/data/db.ts']), overlays);
  for (const file of ['src/ui/cart.ts', 'src/data/db.ts']) assert.equal(overlays.byFile[file].visualState, 'red');
  assert.equal(functional.nodes[domainOf['界面']], 'red');
  assert.equal(functional.nodes[domainOf['数据']], 'red');
  assert.equal(functional.edges[`${domainOf['界面']}\0${domainOf['数据']}`], 'red');
  const id = (prefix, value) => prefix + createHash('sha256').update(value).digest('hex').slice(0, 16);
  assert.equal(tree.nodes[id('file-', 'src/ui/cart.ts')], 'red');
  assert.equal(tree.nodes[id('file-', 'src/data/db.ts')], 'red');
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
    '--port', String(port), '--views', 'functional-architecture,galaxy-3d,file-tree,celesketch-3d,local-sequence',
    '--drift-grace-ms', '0', '--drift-grace-turns', '1',
  ], { cwd: appRoot, stdio: 'ignore', windowsHide: true });
  t.after(async () => { try { await fetch(base + '/api/shutdown', { method: 'POST', signal: AbortSignal.timeout(500) }); } catch { /* ignore */ } child.kill(); });
  await until(async () => (await getJson(base + '/health')).ready, 'watcher health');

  const spec = await fetch(base + '/api/workspace/spec', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ markdown: '# demo\n- 禁止依赖: src/ui -> src/data : UI 不能直连数据层\n' }) });
  assert.equal(spec.status, 200);
  await until(async () => (await getJson(base + '/api/drift')).summary?.alert === 1, 'the drift alert');

  // 1. the 2D view, level by level: the page paints by the ids of THAT level's diagram
  const artifactFile = path.join(workspace, 'data', 'diagrams', 'functional-architecture.children.json');
  const readArtifact = async () => JSON.parse(await fs.readFile(artifactFile, 'utf8'));
  const tintOfPage = async href => overlayOf(await (await fetch(base + '/view/' + href)).text());
  const archHtml = await (await fetch(base + '/view/functional-architecture.html')).text();
  const arch = overlayOf(archHtml);
  const rootDiagram = await getJson(base + '/api/diagrams/functional-architecture.json');
  assert.equal(rootDiagram.components.length, 1, 'everything is under src: one static domain');
  assert.deepEqual(Object.keys(arch.tint.nodes), [rootDiagram.components[0].id], 'the domain is red because a module inside it is');
  assert.equal(arch.entries[0].title, '禁止依赖违规：src/ui -> src/data');
  assert.ok(archHtml.includes("setProperty('stroke'"), 'the page paints by exact id');
  assert.ok(archHtml.includes("setProperty('fill-opacity'"), 'affected nodes receive a translucent surface tint');

  const domainPage = rootDiagram.components[0].drilldowns[0].href;
  const domain = (await readArtifact()).children.find(c => domainPage === c.name + '.html');
  const domainTint = (await tintOfPage(domainPage)).tint;
  const modId = label => domain.diagram.components.find(c => c.label === label)?.id;
  assert.deepEqual(Object.keys(domainTint.nodes).sort(), [modId('src/data'), modId('src/ui')].sort(), 'level 2: exactly the two modules');
  assert.deepEqual(Object.keys(domainTint.edges), [`${modId('src/ui')}\0${modId('src/data')}`], 'level 2: exactly the violating import');

  const uiChild = (await readArtifact()).children.find(c => c.diagram.meta.title === 'src/ui · 文件');
  const uiTint = (await tintOfPage(uiChild.name + '.html')).tint;
  const fileId = suffix => uiChild.diagram.components.find(c => c.label.endsWith(suffix))?.id;
  assert.deepEqual(Object.keys(uiTint.nodes), [fileId('cart.ts')], 'level 3: the file the violation names, not its sibling');
  assert.ok(!uiTint.nodes[fileId('home.ts')]);
  const celesketchHtml = await (await fetch(base + '/view/celesketch-3d.html')).text();
  assert.ok(celesketchHtml.includes('repospace-architecture-status'), 'the active 3D frontend includes ideal architecture tracking');
  assert.ok(celesketchHtml.includes('尚未登记理想架构'), 'missing blueprint data is stated explicitly');
  const sequenceHtml = await (await fetch(base + '/view/local-sequence.html')).text();
  assert.ok(sequenceHtml.includes('sequence-source-notice'), 'the checkout flow is identified as an example in the sequence view');

  // 2. the host AI classifies src/ui once: the domains are renamed and the tint follows
  const saved = await fetch(base + '/api/workspace/features', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path: 'src/ui', label: '购物车与首页界面', domain: '前端', summary: '用户可见页面' }) });
  assert.equal(saved.status, 200);
  const renamed = await until(async () => {
    const d = await getJson(base + '/api/diagrams/functional-architecture.json');
    return d.components.find(c => c.label === '前端') ? d : null;
  }, 'the renamed functional view');
  const frontBox = renamed.components.find(c => c.label === '前端');
  assert.ok(renamed.components.some(c => c.label === 'src'), 'the rest keeps its static domain');
  const archAfter = overlayOf(await (await fetch(base + '/view/functional-architecture.html')).text());
  assert.equal(archAfter.tint.nodes[frontBox.id], 'red', 'the tint moved to the renamed domain');
  const frontChild = (await readArtifact()).children.find(c => frontBox.drilldowns[0].href === c.name + '.html');
  const named = frontChild.diagram.components.find(c => c.label === '购物车与首页界面');
  assert.equal(named.explanation, '用户可见页面（src/ui）', 'the module carries the host AI\'s own name and explanation');
  assert.equal(named.tag, 'AI 归类');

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
  assert.ok(payload.liveDataset.clustersDef.some(g => g.name === '购物车与首页界面' || g.name === '前端'), 'galaxy named by the classification');
  assert.ok(galaxyHtml.includes('repospace-functional-panel') && galaxyHtml.includes('__REPOSPACE_DRIFT_OVERLAY'));

  // 4. fix the code: everything goes quiet
  await fs.writeFile(path.join(repo, 'src/ui/cart.ts'), "export function renderCart() { return 1; }\n");
  await until(async () => (await getJson(base + '/api/drift')).summary?.alert === 0, 'the drift to resolve');
  const quiet = overlayOf(await (await fetch(base + '/view/functional-architecture.html')).text());
  assert.deepEqual(quiet.tint, { nodes: {}, edges: {} });
  const quietModules = (await tintOfPage(frontBox.drilldowns[0].href)).tint;
  assert.deepEqual(quietModules, { nodes: {}, edges: {} }, 'the drill-down levels go quiet too');
});


test('file tree: the directories above a violating file, the file and the lines down to them are red; the rest is not', () => {
  const paths = [
    'src/ui/cart.ts', 'src/ui/home.ts', 'src/data/db.ts', 'src/api/orders.ts', 'src/util/a.ts', 'docs/readme.md', 'docs/guide.md', 'README.md',
  ];
  const diagram = buildTreeDiagram(paths, { projectName: 'demo' });
  const id = (prefix, text) => prefix + createHash('sha256').update(text).digest('hex').slice(0, 16);
  const present = new Set(diagram.nodes.map(node => node.id));
  const overlays = overlayFor({ 'src/ui': 'red', 'src/data': 'red' }, { 'src/ui/cart.ts': 'red', 'src/data/db.ts': 'red' });
  overlays.byFile = Object.fromEntries(['src/ui/cart.ts', 'src/data/db.ts'].map(f => [f, { visualState: 'red' }]));
  const tint = tintForTree(diagram, overlays);

  assert.ok(tint.nodes[id('dir-', 'src/ui')] === 'red' && tint.nodes[id('dir-', 'src/data')] === 'red');
  assert.ok(tint.nodes[id('dir-', 'src')] === 'red', 'the directory above both');
  assert.equal(tint.nodes.root, undefined, 'the project root would be red for any drift at all');
  for (const clean of ['src/api', 'src/util', 'docs']) assert.equal(tint.nodes[id('dir-', clean)], undefined, clean + ' stays clean');
  if (present.has(id('file-', 'src/ui/cart.ts'))) assert.equal(tint.nodes[id('file-', 'src/ui/cart.ts')], 'red');
  assert.equal(tint.nodes[id('file-', 'src/ui/home.ts')], undefined, 'a sibling file is not named by the violation');
  // every red node has the line from its parent
  for (const nodeId of Object.keys(tint.nodes)) {
    const parent = diagram.nodes.find(n => n.id === nodeId).parent;
    if (parent !== 'root') assert.equal(tint.edges[`${parent}\0${nodeId}`], 'red');
  }
  assert.ok(Object.keys(tint.nodes).every(n => present.has(n)), 'only nodes the diagram really has');

  // a drift that names a module and no file: the module directory is the evidence
  const bare = tintForTree(diagram, overlayFor({ 'src/api': 'light_red' }));
  assert.equal(bare.nodes[id('dir-', 'src/api')], 'light_red');
  assert.equal(bare.nodes[id('dir-', 'src')], 'light_red');
});


test('3D dependency page: a drift becomes a boundary finding that cites the real imports; buffered and deferred ones are handled', () => {
  const graph = graphOf(SAMPLE);
  const entry = (status, extra = {}) => ({
    id: 'drift-1', status, title: '禁止依赖违规：src/ui -> src/data', reason: 'UI 不能直连数据层',
    affectedEdges: [{ from: 'src/ui', to: 'src/data' }], ...extra,
  });
  const red = driftFindingsForAtlas(graph, { entries: [entry('alert')] });
  assert.equal(red.length, 1);
  assert.equal(red[0].code, 'architecture/boundary');
  assert.equal(red[0].severity, 'error');
  assert.deepEqual(red[0].subject.boundary, { from: 'src/ui', to: 'src/data' });
  assert.deepEqual(red[0].evidence.imports.map(i => [i.file, i.to]), [['src/ui/cart.ts', 'src/data/db.ts']]);

  const deferred = driftFindingsForAtlas(graph, { entries: [entry('deferred')] });
  assert.equal(deferred[0].severity, 'warning');
  assert.match(deferred[0].message, /已暂缓/);
  assert.equal(driftFindingsForAtlas(graph, { entries: [entry('grace'), entry('resolved')] }).length, 0, 'the buffer and resolved drifts are not shown');
  // a drift without module edges is still listed, just without edges to draw
  const bare = driftFindingsForAtlas(graph, { entries: [entry('alert', { affectedEdges: [] })] });
  assert.equal(bare[0].code, 'architecture/drift');
  assert.deepEqual(bare[0].evidence.imports, []);
});

test('the galaxy client still parses, and drifting stars glow red instead of getting a solid sphere', async () => {
  const source = await fs.readFile(path.join(appRoot, 'frontends', 'web', 'views', 'galaxy-3d-client.js'), 'utf8');
  assert.doesNotThrow(() => new vm.Script(source), 'a syntax error here blanks the whole 3D page');
  assert.ok(!source.includes('driftHalo'), 'the opaque halo sphere is gone');
  assert.ok(source.includes('DRIFT_GLOW_RED') && source.includes('driftGrowth') && source.includes('driftWeight'));
});

test('the architecture shipped with the repo flags exactly the two real violations in our own code', async () => {
  const { WorkspaceStore } = await import('../src/lib/workspace-store.mjs');
  const { IncrementalIndex } = await import('../src/lib/incremental-index.mjs');
  const { DriftEngine } = await import('../src/lib/drift-engine.mjs');

  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'self-demo-'));
  try {
    // Read the shipped spec, but keep all state (ledger, ...) out of the repository.
    const repospaceRoot = path.join(scratch, '.repospace');
    await fs.mkdir(path.join(repospaceRoot, 'branches'), { recursive: true });
    await fs.copyFile(path.join(appRoot, '.repospace', 'branches', 'default.md'), path.join(repospaceRoot, 'branches', 'default.md'));
    const store = new WorkspaceStore({ projectRoot: appRoot, repospaceRoot });
    assert.ok(store.readBranchSpec().exists, 'the shipped spec is found on any git branch (falls back to default.md)');
    assert.equal(store.readRules().forbidden.length, 2);

    const index = new IncrementalIndex({ projectRoot: appRoot, dataRoot: path.join(scratch, 'data'), render: false });
    await index.initialize();
    const engine = new DriftEngine({ workspaceStore: store, gracePeriodMs: 0, graceTurns: 1, gracePolicy: 'either' });
    const { overlays } = engine.evaluate({ reports: [], graph: index.graph, treeFiles: index.state?.treeFiles || [], now: new Date() });
    const titles = overlays.entries.map(entry => entry.title).sort();
    assert.deepEqual(titles, ['禁止依赖违规：connection -> visualization', '禁止依赖违规：visualization -> connection'],
      'Android: the connection layer imports the drawing models; PICO: the Celesketch panel imports the repository. Nothing else.');
    const pico = overlays.entries.find(entry => entry.title.endsWith('visualization -> connection'));
    assert.ok(pico.affectedFiles.some(file => file.endsWith('CelesketchWorkbenchPanel.kt')));
  } finally {
    await fs.rm(scratch, { recursive: true, force: true });
  }
});


test('a diagram that cannot be laid out never takes the server down; deep paths get short, unique labels', async () => {
  const { IncrementalIndex } = await import('../src/lib/incremental-index.mjs');
  const a = unclassifiedLabel('frontends/android/app/src/main/java/com/example/codegraphandroid/connection');
  const b = unclassifiedLabel('frontends/pico/app/src/main/java/com/example/codegraphvolumetric/p4c71ae29/connection');
  assert.ok(a.length <= 45 && b.length <= 45, `short enough for a 248px box: ${a} / ${b}`);
  assert.notEqual(a, b, 'two long ids must not collapse into one component');
  assert.equal(unclassifiedLabel('src/lib'), '待归类 · src/lib', 'short ids are shown in full');

  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'render-resilience-'));
  try {
    const index = new IncrementalIndex({ projectRoot: scratch, dataRoot: path.join(scratch, 'data'), render: true });
    const diagram = buildArchitectureDiagram(graphOf(SAMPLE), []);
    diagram.components[0].label = '一个绝对放不进方框的超长标签'.repeat(30);
    const html = await index.renderDiagramHtml('architecture', diagram);
    assert.match(html, /暂时无法渲染/, 'a notice page instead of an exception');

    const fine = await index.renderDiagramHtml('architecture', buildArchitectureDiagram(graphOf(SAMPLE), []));
    assert.doesNotMatch(fine, /暂时无法渲染/, 'a healthy diagram still renders normally');
  } finally {
    await fs.rm(scratch, { recursive: true, force: true });
  }
});


test('the most specific classification wins', () => {
  const features = [
    { label: '安卓 · 构建配置', paths: ['frontends/android'] },
    { label: '安卓 · 连接层', paths: ['frontends/android/app/src/main/java/x/connection'] },
  ];
  assert.equal(featureRuleFor(features, 'frontends/android/app/src/main/java/x/connection').label, '安卓 · 连接层');
  assert.equal(featureRuleFor(features, 'frontends/android').label, '安卓 · 构建配置');
  assert.equal(featureRuleFor(features, 'frontends/android/other').label, '安卓 · 构建配置');
});

test('ideal architecture -> modules with Archify\'s resolveMapping: directories, files and ownership of nested paths', async () => {
  const { idealFeatures, describeIdeal } = await import('../src/lib/ideal-mapping.mjs');
  const graph = graphOf({
    'src/cli.mjs': "import './lib/a.mjs';\n",
    'src/lib/a.mjs': "export const a = 1;\n",
    'src/lib/b.mjs': "export const b = 2;\n",
    'web/page.js': "export const p = 1;\n",
    'extra/x.js': "export const x = 1;\n",
  });
  const plan = {
    id: 'ideal', title: 'Ideal', source: 'workspace',
    diagram: {
      components: [
        { id: 'entry', label: '服务入口', explanation: '命令行入口' },
        { id: 'engine', label: '图引擎', explanation: '算图' },
        { id: 'web', label: '网页', explanation: '展示' },
      ],
      boundaries: [{ kind: 'region', label: '后端', wraps: ['entry', 'engine'] }],
    },
    // `src` and `src/lib` both name a directory: the most specific one owns each file, so nothing is claimed twice
    bindings: { entry: { paths: ['src'] }, engine: { paths: ['src/lib'] }, web: { paths: ['web/page.js'] } },
  };
  const [view] = describeIdeal([plan], graph);
  const owned = Object.fromEntries(view.components.map(c => [c.componentId, c.modules]));
  assert.deepEqual(owned.engine, ['src/lib']);
  assert.deepEqual(owned.entry, ['src'], '`src` must not swallow src/lib');
  assert.deepEqual(owned.web, ['web'], 'a file anchor claims its whole module');
  assert.deepEqual(view.unmapped.map(m => m.id), ['extra'], 'a module no box owns is "not in the ideal"');
  assert.equal(view.components.find(c => c.componentId === 'engine').domain, '后端', 'the boundary around a box is its domain');

  const features = idealFeatures([plan], graph);
  const engine = features.find(f => f.componentId === 'engine');
  assert.equal(engine.label, '图引擎');
  assert.equal(engine.summary, '算图');
  assert.equal(featureRuleFor(features, 'src/lib').label, '图引擎');
  assert.equal(featureRuleFor(features, 'extra'), null);
});

test('flow feature > ideal architecture > classification when naming a module', async () => {
  const { IncrementalIndex } = await import('../src/lib/incremental-index.mjs');
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'naming-order-'));
  try {
    await fs.mkdir(path.join(scratch, 'src', 'lib'), { recursive: true });
    await fs.mkdir(path.join(scratch, 'src', 'ui'), { recursive: true });
    await fs.writeFile(path.join(scratch, 'src', 'lib', 'a.ts'), 'export const a = 1;\n');
    await fs.writeFile(path.join(scratch, 'src', 'ui', 'b.ts'), "import { a } from '../lib/a';\nexport const b = a;\n");
    const index = new IncrementalIndex({ projectRoot: scratch, dataRoot: path.join(scratch, 'data'), render: false });
    index.setClassifiedFeatures([{ path: 'src/lib', label: 'AI 的叫法' }, { path: 'src/ui', label: 'AI 的叫法 · 界面' }]);
    await index.initialize();
    const nameOf = id => featureRuleFor(index.effectiveFeatures([]), id)?.label;
    assert.equal(nameOf('src/lib'), 'AI 的叫法');

    index.setIdealPlans([{ id: 'ideal', diagram: { components: [{ id: 'lib', label: '理想里的名字', explanation: '它为什么存在' }] }, bindings: { lib: { paths: ['src/lib'] } } }]);
    assert.equal(nameOf('src/lib'), '理想里的名字', 'the ideal architecture names what it owns');
    assert.equal(nameOf('src/ui'), 'AI 的叫法 · 界面', 'a module the ideal does not own keeps its classification');
    assert.equal(index.idealMapping()[0].unmapped.map(m => m.id).join(), 'src/ui');

    const withFlow = index.effectiveFeatures([{ label: '流程里的名字', paths: ['src'] }]);
    assert.equal(featureRuleFor(withFlow, 'src/lib').label, '流程里的名字', 'a flow feature always wins');
  } finally {
    await fs.rm(scratch, { recursive: true, force: true });
  }
});

test('the ideal architecture shipped with this repo is a valid Archify diagram and maps onto the real modules', async () => {
  const { WorkspaceStore } = await import('../src/lib/workspace-store.mjs');
  const { IncrementalIndex } = await import('../src/lib/incremental-index.mjs');
  const store = new WorkspaceStore({ projectRoot: appRoot });
  const plans = store.readIdealFiles();
  assert.equal(plans.length, 1, 'one ideal architecture in .repospace/ideal');

  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'self-ideal-'));
  try {
    const index = new IncrementalIndex({ projectRoot: appRoot, dataRoot: path.join(scratch, 'data'), render: true });
    index.setIdealPlans(plans);
    await index.initialize();
    const [view] = index.idealMapping();
    const dead = view.components.filter(c => c.modules.length === 0).map(c => c.componentId);
    assert.deepEqual(dead, [], 'every box of the ideal owns real code');
    assert.deepEqual(view.unmapped.map(m => m.id), ['fixtures/checkout-app'], 'only the test fixture is "not in the ideal"');

    const names = new Map(index.effectiveFeatures([]).flatMap(f => f.paths.map(p => [p, f])));
    const connection = [...names.entries()].find(([id]) => id.endsWith('codegraphandroid/connection'))?.[1];
    assert.equal(connection.label, '安卓 · 连接层');
    assert.match(connection.summary, /取数/, 'the module is explained by its box');
    assert.equal(connection.domain, '安卓');

    const [ideal] = index.idealMapping();
    assert.equal(ideal.diagramKey.length, 64);
    const html = await index.renderIdealHtml(ideal.diagramKey);
    assert.doesNotMatch(html, /暂时无法渲染/, 'the ideal diagram itself must render');
    for (const connection of plans[0].diagram.connections) {
      assert.ok(html.includes('data-edge-from="' + connection.from + '"')
        && html.includes('data-edge-to="' + connection.to + '"'),
      'the interactive ideal view keeps connection ' + connection.id);
    }
    assert.equal(await index.renderIdealHtml('unknown'), null);

    const idealView = await fs.readFile(path.join(appRoot, 'frontends/web/views/ideal-architecture.html'), 'utf8');
    const dashboard = await fs.readFile(path.join(appRoot, 'frontends/web/pages/dashboard.html'), 'utf8');
    assert.match(dashboard, /apiUrl\('\/view\/ideal-architecture\.html'\)/);
    assert.match(idealView, /\/api\/ideal\?details=1/);
    assert.match(idealView, /data-focus-selected/);
    assert.match(idealView, /modules\[id\]\?\.drift/);
  } finally {
    await fs.rm(scratch, { recursive: true, force: true });
  }
});


test('rules in branches/default.md apply on every branch, a branch spec adds to them instead of replacing them', async () => {
  const { WorkspaceStore } = await import('../src/lib/workspace-store.mjs');
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'shared-rules-'));
  try {
    const branches = path.join(scratch, '.repospace', 'branches');
    await fs.mkdir(branches, { recursive: true });
    await fs.writeFile(path.join(branches, 'default.md'), '# 共享\n\n## 规则\n- 禁止依赖: ui -> data : 共享规则\n');
    await fs.writeFile(path.join(branches, 'main.md'), '# main 的说明\n\n## 规则\n- 禁止依赖: api -> ui : main 自己的规则\n');
    const store = new WorkspaceStore({ projectRoot: scratch });
    const main = store.readRules({ branch: 'main', branchSlug: 'main' }).forbidden.map(r => `${r.from}->${r.to}`).sort();
    assert.deepEqual(main, ['api->ui', 'ui->data'], 'main keeps the shared rule and adds its own');
    const other = store.readRules({ branch: 'feature-x', branchSlug: 'feature-x' }).forbidden.map(r => `${r.from}->${r.to}`);
    assert.deepEqual(other, ['ui->data'], 'a branch with no spec of its own still gets the shared rules');
    assert.equal(store.readRules({ branch: 'default', branchSlug: 'default' }).forbidden.length, 1, 'no duplicates on default itself');
  } finally {
    await fs.rm(scratch, { recursive: true, force: true });
  }
});
