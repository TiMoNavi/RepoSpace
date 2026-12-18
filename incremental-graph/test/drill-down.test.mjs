import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseSourceFile, CodeGraph, buildArchitectureDiagram, groupDrillName, moduleDrillName } from '../src/lib/source-index.mjs';
import { resolveDrill, tintForDrill } from '../src/lib/drill-diagrams.mjs';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const graphOf = files => new CodeGraph(Object.fromEntries(Object.entries(files).map(([p, t]) => [p, parseSourceFile(p, t)])));
const SAMPLE = {
  'src/ui/cart.ts': "import { queryDb } from '../data/db.ts';\nimport { fmt } from './format.ts';\nexport function renderCart() { return fmt(queryDb('c')); }\nexport function clearCart() { return 0; }\n",
  'src/ui/format.ts': "export function fmt(x: unknown) { return String(x); }\n",
  'src/ui/home.ts': "import { handle } from '../api/orders.ts';\nexport function renderHome() { return handle(); }\n",
  'src/api/orders.ts': "export function handle() { return 1; }\n",
  'src/data/db.ts': "export function queryDb(s: string) { return [s]; }\n",
};
const FEATURES = [{ id: 'f1', label: '界面与接口', paths: ['src/ui', 'src/api'], summary: '用户可见的页面和入口' }];
const overlayOf = (byModule, byFile, byEdge) => ({
  byModule: Object.fromEntries(Object.entries(byModule || {}).map(([k, v]) => [k, { visualState: v }])),
  byFile: Object.fromEntries(Object.entries(byFile || {}).map(([k, v]) => [k, { visualState: v }])),
  byEdge: Object.fromEntries(Object.entries(byEdge || {}).map(([k, v]) => [k, { visualState: v }])),
});

test('every functional component links to the page that expands it, and the names are stable', () => {
  const graph = graphOf(SAMPLE);
  const diagram = buildArchitectureDiagram(graph, FEATURES);
  for (const component of diagram.components) {
    assert.equal(component.drilldowns.length, 1);
    assert.equal(component.drilldowns[0].href, groupDrillName(component.label));
    assert.match(component.drilldowns[0].href, /^drill-g-[a-f0-9]{12}\.html$/);
  }
  assert.equal(groupDrillName('界面与接口'), groupDrillName('界面与接口'));
  assert.notEqual(moduleDrillName('src/ui'), moduleDrillName('src/api'));
});

test('group page: its modules, the neighbouring group as a stub, links down and back up', () => {
  const graph = graphOf(SAMPLE);
  const page = resolveDrill(groupDrillName('界面与接口'), graph, FEATURES);
  assert.equal(page.level, 'group');
  const labels = page.diagram.components.map(c => c.label);
  assert.ok(labels.includes('src/ui') && labels.includes('src/api'));
  assert.ok(labels.includes('外部 · 待归类 · src/data'), 'the neighbour is shown as a stub, not dropped');
  const ui = page.diagram.components.find(c => c.label === 'src/ui');
  assert.equal(ui.drilldowns[0].href, moduleDrillName('src/ui'));
  const stub = page.diagram.components.find(c => c.type === 'external');
  assert.equal(stub.drilldowns[0].href, groupDrillName('待归类 · src/data'));
  assert.deepEqual(page.crumbs.map(c => c.label), ['功能架构', '界面与接口']);
  assert.equal(page.crumbs[0].href, 'functional-architecture.html');
  // ui -> api inside the group, ui -> data leaves it
  const ids = Object.fromEntries(page.diagram.components.map(c => [c.label, c.id]));
  const pairs = page.diagram.connections.map(c => c.from + '>' + c.to);
  assert.ok(pairs.includes(ids['src/ui'] + '>' + ids['src/api']));
  assert.ok(pairs.includes(ids['src/ui'] + '>' + ids['外部 · 待归类 · src/data']));
});

test('module page: files with their functions, imports between them, neighbours as stubs', () => {
  const graph = graphOf(SAMPLE);
  const page = resolveDrill(moduleDrillName('src/ui'), graph, FEATURES);
  assert.equal(page.level, 'module');
  const byLabel = Object.fromEntries(page.diagram.components.map(c => [c.label, c]));
  assert.ok(byLabel['cart.ts'] && byLabel['format.ts'] && byLabel['home.ts']);
  assert.match(byLabel['cart.ts'].explanation, /renderCart/);
  assert.match(byLabel['cart.ts'].explanation, /clearCart/);
  assert.match(byLabel['cart.ts'].sublabel, /2 个函数/);
  const pairs = page.diagram.connections.map(c => c.from + '>' + c.to);
  assert.ok(pairs.includes(byLabel['cart.ts'].id + '>' + byLabel['format.ts'].id));
  assert.ok(byLabel['外部 · src/data'] && byLabel['外部 · src/api']);
  assert.deepEqual(page.crumbs.map(c => c.label), ['功能架构', '界面与接口', 'src/ui']);
  assert.equal(page.crumbs[1].href, groupDrillName('界面与接口'));
});

test('red follows the levels: the violating modules, files and the import between them only', () => {
  const graph = graphOf(SAMPLE);
  const overlays = overlayOf(
    { 'src/ui': 'red', 'src/data': 'red' },
    { 'src/ui/cart.ts': 'red', 'src/data/db.ts': 'red' },
    { 'src/ui\0src/data': 'red' },
  );
  const group = resolveDrill(groupDrillName('界面与接口'), graph, FEATURES);
  const gt = tintForDrill(group, graph, overlays);
  const gid = Object.fromEntries(group.diagram.components.map(c => [c.label, c.id]));
  assert.equal(gt.nodes[gid['src/ui']], 'red');
  assert.equal(gt.nodes[gid['外部 · 待归类 · src/data']], 'red');
  assert.equal(gt.nodes[gid['src/api']], undefined, 'a clean module of the same group stays clean');
  assert.deepEqual(Object.keys(gt.edges), [gid['src/ui'] + '\0' + gid['外部 · 待归类 · src/data']]);

  const mod = resolveDrill(moduleDrillName('src/ui'), graph, FEATURES);
  const mt = tintForDrill(mod, graph, overlays);
  const mid = Object.fromEntries(mod.diagram.components.map(c => [c.label, c.id]));
  assert.equal(mt.nodes[mid['cart.ts']], 'red');
  assert.equal(mt.nodes[mid['home.ts']], undefined, 'same module, not named by the violation');
  assert.equal(mt.nodes[mid['format.ts']], undefined);
  assert.deepEqual(Object.keys(mt.edges), [mid['cart.ts'] + '\0' + mid['外部 · src/data']]);

  // a module drift that names no file tints the files of that module
  const bare = tintForDrill(mod, graph, overlayOf({ 'src/ui': 'light_red' }));
  assert.equal(bare.nodes[mid['home.ts']], 'light_red');
  assert.equal(resolveDrill('drill-g-000000000000.html', graph, FEATURES), null);
  assert.equal(resolveDrill('../etc/passwd', graph, FEATURES), null);
});

test('a module with many files is capped and says how many were left out', () => {
  const files = {};
  for (let i = 0; i < 50; i++) files[`src/big/f${i}.ts`] = `export function fn${i}() { return ${i}; }\n`;
  files['src/other/o.ts'] = 'export const o = 1;\n';
  const graph = graphOf(files);
  const page = resolveDrill(moduleDrillName('src/big'), graph, []);
  assert.equal(page.diagram.components.filter(c => c.id.startsWith('file-')).length, 36);
  assert.ok(page.diagram.components.some(c => c.label === '另有 14 个文件'));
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
  while (Date.now() < deadline) {
    try { const value = await fn(); if (value) return value; } catch { /* retry */ }
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error('Timed out waiting for ' + what);
}
const getJson = async url => (await fetch(url)).json();
const overlayOfHtml = html => JSON.parse(/var o=(\{[\s\S]*?\});\s*window\.__REPOSPACE_DRIFT_OVERLAY=o;/.exec(html)[1]);
const hrefsOf = html => [...html.matchAll(/href="(drill-[gm]-[a-f0-9]{12}\.html)"/g)].map(m => m[1]);

test('E2E drill-down: parent -> modules -> files, red on every level, links go back up', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-drill-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));
  const repo = path.join(workspace, 'repo');
  for (const [file, text] of Object.entries(SAMPLE)) {
    await fs.mkdir(path.dirname(path.join(repo, file)), { recursive: true });
    await fs.writeFile(path.join(repo, file), text);
  }
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [
    path.join(appRoot, 'src', 'cli.mjs'), 'watch', '--source', repo, '--out', path.join(workspace, 'data'),
    '--port', String(port), '--views', 'functional-architecture,file-tree',
    '--drift-grace-ms', '0', '--drift-grace-turns', '1',
  ], { cwd: appRoot, stdio: 'ignore', windowsHide: true });
  t.after(async () => { try { await fetch(base + '/api/shutdown', { method: 'POST', signal: AbortSignal.timeout(500) }); } catch { /* ignore */ } child.kill(); });
  await until(async () => (await getJson(base + '/health')).ready, 'watcher health');
  assert.equal((await fetch(base + '/api/workspace/spec', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ markdown: '# demo\n- 禁止依赖: src/ui -> src/data : UI 不能直连数据层\n' }) })).status, 200);
  await until(async () => (await getJson(base + '/api/drift')).summary?.alert === 1, 'the drift alert');

  // level 0: every component carries a drill-down link
  const top = await (await fetch(base + '/view/functional-architecture.html')).text();
  const topLinks = [...new Set(hrefsOf(top))];
  assert.ok(topLinks.length >= 3, 'one link per functional component');

  // level 1: the group page of src/ui (found by its breadcrumb; every page embeds the drift text)
  const fetchPage = async href => (await fetch(`${base}/view/${href}`)).text();
  let groupHref = null; let groupHtml = null;
  for (const href of topLinks) {
    const html = await fetchPage(href);
    if (overlayOfHtml(html).crumbs.at(-1)?.label === '待归类 · src/ui') { groupHref = href; groupHtml = html; break; }
  }
  assert.ok(groupHref, 'a group page for src/ui exists and renders');
  const groupOverlay = overlayOfHtml(groupHtml);
  assert.deepEqual(groupOverlay.crumbs.map(c => c.href || null), ['functional-architecture.html', null]);
  assert.equal(Object.values(groupOverlay.tint.nodes).filter(v => v === 'red').length, 2, 'src/ui and the src/data stub');
  assert.equal(Object.keys(groupOverlay.tint.edges).length, 1);
  assert.ok(groupHtml.includes('repospace-crumbs'));
  assert.ok(/data-archify-drilldown/.test(groupHtml) || hrefsOf(groupHtml).length >= 2, 'the page links further down and sideways');

  // level 2: the files of src/ui
  let uiPage = null;
  for (const href of [...new Set(hrefsOf(groupHtml))].filter(h => h.startsWith('drill-m-'))) {
    const html = await fetchPage(href);
    if (overlayOfHtml(html).crumbs.at(-1)?.label === 'src/ui') { uiPage = html; break; }
  }
  assert.ok(uiPage, 'the file page of src/ui renders with its files');
  assert.ok(/cart\.ts/.test(uiPage) && /format\.ts/.test(uiPage));
  const fileOverlay = overlayOfHtml(uiPage);
  assert.ok(Object.keys(fileOverlay.tint.nodes).length >= 1);
  assert.ok(Object.values(fileOverlay.tint.nodes).every(v => v === 'red'));
  assert.deepEqual(fileOverlay.crumbs.map(c => c.label), ['功能架构', '待归类 · src/ui', 'src/ui']);
  assert.equal(fileOverlay.crumbs[1].href, groupHref, 'the middle crumb goes back to the group page');

  // unknown page: a clear 404, not a crash
  assert.equal((await fetch(`${base}/view/drill-g-000000000000.html`)).status, 404);

  // fix the code: every level goes quiet
  await fs.writeFile(path.join(repo, 'src/ui/cart.ts'), "import { fmt } from './format.ts';\nexport function renderCart() { return fmt(1); }\n");
  await until(async () => (await getJson(base + '/api/drift')).summary?.alert === 0, 'the drift to resolve');
  const quiet = overlayOfHtml(await (await fetch(`${base}/view/${groupHref}`)).text());
  assert.deepEqual({ nodes: quiet.tint.nodes, edges: quiet.tint.edges }, { nodes: {}, edges: {} });
});
