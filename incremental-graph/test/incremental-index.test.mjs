import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { IncrementalIndex } from '../src/lib/incremental-index.mjs';
import { buildArchitectureDiagram, buildTreeDiagram } from '../src/lib/source-index.mjs';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('keeps a curated tree small while reflecting file and directory deltas', () => {
  const paths = [
    'bin/archify.mjs',
    'modules/code-analysis/core/index.mjs',
    'modules/code-analysis/core/graph.mjs',
    'modules/code-analysis/extract/index.mjs',
    'renderers/architecture/render-architecture.mjs',
    'renderers/shared/cli.mjs',
    'renderers/tree/render-tree.mjs',
    'README.md',
  ];
  const initial = buildTreeDiagram(paths);
  assert.ok(initial.nodes.length < paths.length * 2);
  assert.equal(initial.nodes[0].sublabel, '8 个文件 · 3 个顶层目录');
  assert.ok(initial.nodes.some(node => node.label === 'render-tree.mjs'));
  assert.ok(!initial.nodes.some(node => node.label === 'README.md'));
  const core = initial.nodes.find(node => node.label === 'core/');
  assert.match(core.sublabel, /^2 个文件 · 0 个子目录/);

  const updated = buildTreeDiagram([...paths, 'modules/code-analysis/core/new-parser.mjs']);
  assert.equal(updated.nodes[0].sublabel, '9 个文件 · 3 个顶层目录');
  assert.match(updated.nodes.find(node => node.label === 'core/').sublabel, /^3 个文件 · 0 个子目录/);
});

test('updates only impacted diagrams and caches untouched file facts', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));
  const projectRoot = path.join(workspace, 'project');
  const dataRoot = path.join(workspace, 'data');
  const flowFile = path.join(workspace, 'checkout.json');
  await fs.cp(path.join(appRoot, 'fixtures/checkout-app'), projectRoot, { recursive: true });
  await fs.copyFile(path.join(appRoot, 'flows/checkout.json'), flowFile);
  const index = new IncrementalIndex({ projectRoot, dataRoot, flowFile, render: false });

  const initial = await index.initialize();
  assert.equal(initial.counters.parsedFiles, 3);
  assert.deepEqual(new Set(initial.rendered), new Set(['dependency-3d', 'galaxy-3d', 'celesketch-3d', 'functional-architecture', 'file-tree', 'local-sequence']));
  assert.equal(initial.counters.tokenCalls, 0);
  assert.equal(index.history.list().length, 0, 'the initial baseline is not presented as a code-change event');
  assert.ok(buildArchitectureDiagram(index.graph).components.every(item => item.label.startsWith('待归类 · ')));
  assert.ok(index.featureCoverage().unclassifiedModules.includes('src/ui'));
  const readSequence = async () => JSON.parse(await fs.readFile(path.join(dataRoot, 'diagrams/local-sequence.json'), 'utf8'));
  assert.deepEqual((await readSequence()).messages.slice(1, 3).map(m => m.label), ['createOrder()', 'saveOrder()']);
  const restarted = await new IncrementalIndex({ projectRoot, dataRoot, flowFile, render: false }).initialize();
  assert.equal(restarted.noop, true);
  assert.equal(restarted.counters.parsedFiles, 3);

  const unchanged = await index.update([]);
  assert.equal(unchanged.noop, true);
  assert.equal(unchanged.counters.parsedFiles, 3);
  assert.equal(index.history.list().length, 0, 'a no-op index pass adds no chart-history entry');

  const unrelated = 'src/util/format.ts';
  await fs.mkdir(path.dirname(path.join(projectRoot, unrelated)), { recursive: true });
  await fs.writeFile(path.join(projectRoot, unrelated), 'export const formatId = (id: string) => id.trim();\n');
  const added = await index.update([unrelated]);
  assert.deepEqual(added.changed, [unrelated]);
  assert.deepEqual(new Set(added.rendered), new Set(['dependency-3d', 'galaxy-3d', 'celesketch-3d', 'functional-architecture', 'file-tree']));
  assert.equal(added.counters.parsedFiles, 4);
  const historyEvent = index.history.list(1)[0];
  assert.deepEqual(new Set(historyEvent.charts.map(chart => chart.id)), new Set(added.rendered));
  assert.equal(historyEvent.files[0], unrelated);
  assert.ok(index.history.snapshot(historyEvent.id, 'functional-architecture', 'before'));
  assert.ok(index.history.snapshot(historyEvent.id, 'functional-architecture', 'after'));
  assert.ok(historyEvent.charts.find(chart => chart.id === 'file-tree').added + historyEvent.charts.find(chart => chart.id === 'file-tree').modified > 0);

  const utilPath = path.join(projectRoot, unrelated);
  const originalStat = await fs.stat(utilPath);
  await fs.writeFile(utilPath, 'export const formatId = (id: string) => id.slice();\n');
  await fs.utimes(utilPath, originalStat.atime, originalStat.mtime);
  const sameMetadata = await index.update([unrelated], { force: true });
  assert.deepEqual(sameMetadata.changes.modified, [unrelated]);
  assert.equal(sameMetadata.changeSet.files.find(item => item.path === unrelated).functionsModified.some(item => item.after.name === 'formatId'), true);
  assert.deepEqual(sameMetadata.rendered, []);
  assert.equal(sameMetadata.counters.parsedFiles, 5);
  assert.equal(index.recentChanges(1)[0].files[0].functionsModified.names[0], 'formatId');
  const reloadedLog = new IncrementalIndex({ projectRoot, dataRoot, flowFile, render: false });
  assert.equal(reloadedLog.recentChanges(1)[0].id, sameMetadata.changeSet.id);

  await fs.appendFile(path.join(projectRoot, unrelated), '\n// explanatory note\n');
  const commentOnly = await index.update([unrelated]);
  assert.equal(commentOnly.changeSet, null, 'comments alone do not create a semantic review');
  assert.equal(commentOnly.counters.parsedFiles, 6);

  await fs.appendFile(path.join(projectRoot, unrelated), "export const mode = 'fast';\n");
  const topLevelChange = await index.update([unrelated]);
  const topLevelFactChange = topLevelChange.changeSet.files.find(item => item.path === unrelated);
  assert.equal(topLevelFactChange.syntaxChanged, true);
  assert.equal(topLevelFactChange.functionsModified.length, 0);
  assert.equal(topLevelFactChange.meaningful, true, 'top-level syntax changes are retained even without function changes');

  const local = 'src/ui/checkout.ts';
  await fs.appendFile(path.join(projectRoot, local), '\n// local flow edit\n');
  const localUpdate = await index.update([local]);
  assert.deepEqual(localUpdate.changed, [local]);
  assert.deepEqual(new Set(localUpdate.rendered), new Set(['dependency-3d', 'galaxy-3d', 'functional-architecture']));
  assert.equal(localUpdate.counters.parsedFiles, 8);

  await fs.rm(path.join(projectRoot, unrelated));
  const deleted = await index.update([unrelated]);
  assert.deepEqual(deleted.changes.deleted, [unrelated]);
  assert.ok(deleted.rendered.includes('file-tree'));
  assert.ok(!deleted.rendered.includes('local-sequence'));
  assert.equal(deleted.files, 3);

  const nonTs = 'src/worker/task.py';
  await fs.mkdir(path.dirname(path.join(projectRoot, nonTs)), { recursive: true });
  await fs.writeFile(path.join(projectRoot, nonTs), 'def run():\n    return True\n');
  const treeOnly = await index.update([nonTs]);
  assert.deepEqual(treeOnly.rendered, ['file-tree']);
  assert.deepEqual(treeOnly.treeAdded, [nonTs]);
  assert.equal(treeOnly.counters.parsedFiles, 8);

  const flow = JSON.parse(await fs.readFile(flowFile, 'utf8'));
  flow.title = '用户结账流程（配置变更）';
  await fs.writeFile(flowFile, `${JSON.stringify(flow, null, 2)}\n`);
  const flowConfigUpdate = await index.update([]);
  assert.deepEqual(flowConfigUpdate.rendered, ['local-sequence']);
  assert.equal(flowConfigUpdate.counters.parsedFiles, 8);
  assert.equal(flowConfigUpdate.counters.tokenCalls, 0);

  const state = JSON.parse(await fs.readFile(path.join(dataRoot, 'state.json'), 'utf8'));
  assert.equal(state.counters.tokenCalls, 0);
  assert.equal(state.files[local].hash.length, 64);
  const tree = JSON.parse(await fs.readFile(path.join(dataRoot, 'diagrams/file-tree.json'), 'utf8'));
  assert.match(tree.nodes.find(node => node.id === 'root').sublabel, /^4 /);
  assert.equal(tree.nodes.find(node => node.id === 'root').label, 'project 源码');
  const baseline = index.history.readBaseline();
  assert.ok(baseline, 'initial build records a #0 baseline snapshot');
  assert.ok(baseline.diagrams.some(d => d.id === 'dependency-3d'));
  assert.ok(baseline.diagrams.some(d => d.id === 'galaxy-3d'));
  const galaxyJson = JSON.parse(await fs.readFile(path.join(dataRoot, 'diagrams/galaxy-3d.json'), 'utf8'));
  assert.equal(galaxyJson.diagram_type, 'galaxy-3d');
  assert.ok(galaxyJson.liveDataset.clustersDef.length > 0);
  for (const cluster of galaxyJson.liveDataset.clustersDef) {
    assert.ok(cluster.containerLinks && typeof cluster.containerLinks === 'object');
    for (const links of Object.values(cluster.containerLinks)) {
      assert.ok(links.length <= 6, 'container-scoped arcs are bounded to avoid dense bundles');
    }
    for (const group of cluster.groups) {
      assert.ok(group.miniStars > 0, 'star clusters carry Plummer dust budgets matching 3d.html aesthetic');
    }
  }
});

test('resolves tsconfig path aliases (@/*) across 3D graph, sequence traces, and live alias edits', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-alias-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));
  const projectRoot = path.join(workspace, 'my-saas-app');
  const dataRoot = path.join(workspace, 'data');
  const flowFile = path.join(workspace, 'flow.json');
  await fs.mkdir(path.join(projectRoot, 'src/pages'), { recursive: true });
  await fs.mkdir(path.join(projectRoot, 'src/services'), { recursive: true });
  await fs.mkdir(path.join(projectRoot, 'src/repositories'), { recursive: true });

  await fs.writeFile(path.join(projectRoot, 'src/repositories/userRepo.ts'), 'export function loadUser(id: string) { return { id }; }\n');
  await fs.writeFile(path.join(projectRoot, 'src/services/authService.ts'), "import { loadUser } from '@/repositories/userRepo';\nexport function login(id: string) { return loadUser(id); }\n");
  await fs.writeFile(path.join(projectRoot, 'src/pages/LoginPage.tsx'), "import { login } from '@/services/authService';\nexport function handleLogin() { return login('u1'); }\n");
  await fs.writeFile(flowFile, JSON.stringify({
    title: '登录调用链',
    sourceFiles: ['src/pages/LoginPage.tsx'],
    participants: [
      { id: 'user', type: 'external', label: '用户' },
      { id: 'page', type: 'frontend', label: '登录页', sourceFile: 'src/pages/LoginPage.tsx' },
    ],
    steps: [
      { from: 'user', to: 'page', label: '点击登录' },
      { from: 'page', trace: { file: 'src/pages/LoginPage.tsx', function: 'handleLogin', depth: 4 } },
    ],
    features: [],
  }, null, 2));

  // Start without tsconfig: @/* imports are unresolved
  const index = new IncrementalIndex({ projectRoot, dataRoot, flowFile, render: false });
  await index.initialize();
  const seqBefore = JSON.parse(await fs.readFile(path.join(dataRoot, 'diagrams/local-sequence.json'), 'utf8'));
  assert.equal(seqBefore.messages.length, 1, 'without tsconfig aliases, @/* calls cannot be traced');

  // Generic non-Archify directory tree expands nested business folders and files automatically
  const tree = JSON.parse(await fs.readFile(path.join(dataRoot, 'diagrams/file-tree.json'), 'utf8'));
  assert.equal(tree.nodes[0].label, 'my-saas-app 源码');
  assert.ok(tree.nodes.some(n => n.label === 'pages/'), 'expands nested directories in user projects');
  assert.ok(tree.nodes.some(n => n.label === 'services/'));

  // Add tsconfig.json with JSONC comments & trailing commas: live update should rebind @/* aliases
  await fs.writeFile(path.join(projectRoot, 'tsconfig.json'), `{
  // Path aliases
  "compilerOptions": {
    "baseUrl": ".",
    "paths": {
      "@/*": ["src/*",],
    },
  },
}
`);
  const rebound = await index.update(['tsconfig.json']);
  assert.equal(rebound.aliasesChanged, true);
  assert.ok(rebound.rendered.includes('dependency-3d'));
  assert.ok(rebound.rendered.includes('local-sequence'));

  const seqAfter = JSON.parse(await fs.readFile(path.join(dataRoot, 'diagrams/local-sequence.json'), 'utf8'));
  assert.deepEqual(seqAfter.messages.map(m => m.label), ['点击登录', 'login()', 'loadUser()']);
  const atlas = JSON.parse(await fs.readFile(path.join(dataRoot, 'diagrams/dependency-3d.json'), 'utf8'));
  assert.equal(atlas.facts.unresolved.unknown, 0);
});
