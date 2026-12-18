// The small local model names things; it does not get to own identity or override the user.
//  - a functional domain keeps its id when the model re-words its name (red tint, timeline, drill-down links hang on it)
//  - what the user (flow, ideal architecture) or the host AI (classification) said outranks the model
//  - modules the user's own architecture already names are never sent to the small model at all
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSourceFile, CodeGraph } from '../src/lib/source-index.mjs';
import { assignDomains, sameDomainLabel, AiUnderstanding } from '../src/lib/ai-understanding.mjs';
import { buildFunctionalArchitecture } from '../src/lib/functional-architecture.mjs';
import { IncrementalIndex } from '../src/lib/incremental-index.mjs';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const graphOf = files => new CodeGraph(Object.fromEntries(Object.entries(files).map(([p, t]) => [p, parseSourceFile(p, t)])));
const FILES = {
  'core/engine/a.ts': 'export function a() { return 1; }\n',
  'core/engine/b.ts': 'export function b() { return 2; }\n',
  'ui/view/app.ts': "import { a } from '../../core/engine/a';\nexport function app() { return a(); }\n",
  'shared/util.ts': 'export function util() { return 3; }\n',
};
const record = (id, domain) => ({ id, domain, title: id, explanation: id + ' 的解释', keyFunctions: [], source: 'ai' });

test('a re-worded domain is the same domain; an unrelated one is not', () => {
  assert.equal(sameDomainLabel('核心引擎', '引擎核心'), true);
  assert.equal(sameDomainLabel('核心引擎', '核心引擎层'), true);
  assert.equal(sameDomainLabel('核心 引擎', '核心引擎'), true);
  assert.equal(sameDomainLabel('核心引擎', '界面视图'), false);
  assert.equal(sameDomainLabel('', '界面视图'), false);
});

test('domain keys do not follow the model\'s wording from run to run', () => {
  const first = assignDomains({ 'core/engine': record('core/engine', '核心引擎'), 'ui/view': record('ui/view', '界面视图') });
  const [engineKey, viewKey] = [first.keys['core/engine'], first.keys['ui/view']];
  assert.notEqual(engineKey, viewKey);

  // next run: the model words the same domains differently
  const second = assignDomains({ 'core/engine': record('core/engine', '引擎核心'), 'ui/view': record('ui/view', '用户界面') }, first);
  assert.equal(second.keys['core/engine'], engineKey, 'a re-wording keeps the key');
  assert.equal(second.keys['ui/view'], viewKey, 'even a different word keeps the key of the module that already had one');

  // a new module whose label is only a re-wording joins the existing domain instead of opening a new one
  const third = assignDomains({ ...{ 'core/engine': record('core/engine', '核心引擎') }, 'core/extra': record('core/extra', '引擎核心') }, second);
  assert.equal(third.keys['core/extra'], third.keys['core/engine']);

  // a module the model moves to a domain that already exists follows it
  const moved = assignDomains({ 'core/engine': record('core/engine', '核心引擎'), 'ui/view': record('ui/view', '核心引擎') }, first);
  assert.equal(moved.keys['ui/view'], engineKey);

  // the shown name is the wording most modules use; a tie keeps the name the key already had
  const names = assignDomains({ a: record('a', '核心引擎'), b: record('b', '核心引擎'), c: record('c', '引擎核心') }).names;
  assert.deepEqual(Object.values(names), ['核心引擎']);
  const tie = assignDomains({ a: record('a', '引擎核心'), b: record('b', '核心引擎') }, { keys: {}, names: {} });
  assert.equal(Object.keys(tie.names).length, 1);
});

test('the functional view keeps the ids of a domain when only its name changed', () => {
  const graph = graphOf(FILES);
  const view = (domainOfEngine) => {
    const records = { 'core/engine': record('core/engine', domainOfEngine), 'ui/view': record('ui/view', '界面视图'), shared: record('shared', '公共工具') };
    const domains = assignDomains(records, view.previous || { keys: {}, names: {} });
    view.previous = domains;
    return { enabled: true, ready: true, provider: 'x', model: 'x', status: 'ready', modules: records,
      domains: Object.fromEntries(Object.entries(domains.keys).map(([id, key]) => [id, { key, label: domains.names[key] }])) };
  };
  const before = buildFunctionalArchitecture(graph, { understanding: view('核心引擎') });
  const after = buildFunctionalArchitecture(graph, { understanding: view('引擎核心') });
  const idsBefore = before.diagram.components.map(c => c.id).sort();
  assert.deepEqual(after.diagram.components.map(c => c.id).sort(), idsBefore, 'the domain boxes keep their ids');
  assert.deepEqual(after.children.map(c => c.name).sort(), before.children.map(c => c.name).sort(), 'and so do the drill-down pages');
  assert.deepEqual(Object.keys(after.scope.nodes).sort(), Object.keys(before.scope.nodes).sort());
  assert.ok(after.diagram.components.some(c => c.label === '引擎核心') || after.diagram.components.some(c => c.label === '核心引擎'), 'the domain really is an AI one');
  assert.equal(before.diagram.components.length, 3, 'three AI domains, not the static fallback');

  // control: without the sticky keys the same re-wording WOULD move every id
  const loose = name => buildFunctionalArchitecture(graph, { understanding: { enabled: true, ready: true, modules: {
    'core/engine': record('core/engine', name), 'ui/view': record('ui/view', '界面视图'), shared: record('shared', '公共工具') } } });
  assert.notDeepEqual(loose('核心引擎').diagram.components.map(c => c.id).sort(), loose('引擎核心').diagram.components.map(c => c.id).sort());
});

test('what the user and the host AI said outranks the small model', () => {
  const graph = graphOf(FILES);
  const records = { 'core/engine': record('core/engine', '模型起的域'), 'ui/view': record('ui/view', '模型起的域'), shared: record('shared', '模型起的域') };
  const understanding = {
    enabled: true, ready: true, provider: 'x', model: 'x', status: 'ready', modules: records,
    domains: Object.fromEntries(Object.keys(records).map(id => [id, { key: 'dom-1', label: '模型起的域' }])),
  };
  const features = [
    { id: 'i1', label: '后端 · 引擎', paths: ['core/engine'], domain: '后端', summary: '理想里写的职责', source: 'ideal' },
    { id: 'c1', label: '界面的名字', paths: ['ui/view'], summary: '宿主 AI 归类的解释', source: 'classified' },   // no domain of its own
    { id: 'm1', label: '小模型的叫法', paths: ['shared'], source: 'ai' },                                       // the model's own output
  ];
  const built = buildFunctionalArchitecture(graph, { understanding, features });
  const labels = built.diagram.components.map(c => c.label).sort();
  assert.deepEqual(labels, ['后端', '模型起的域'].sort(), 'ideal domain wins; a classification without a domain and the model\'s own output fall back to the model\'s domain');

  const backend = built.children.find(c => c.kind === 'domain' && c.diagram.meta.title.startsWith('后端'));
  const engine = backend.diagram.components[0];
  assert.equal(engine.label, '后端 · 引擎');
  assert.equal(engine.explanation, '理想里写的职责（core/engine）', 'the ideal architecture explains the module, not the model');
  assert.equal(engine.tag, '理想架构');

  const rest = built.children.find(c => c.kind === 'domain' && c.diagram.meta.title.startsWith('模型起的域'));
  const byId = Object.fromEntries(rest.diagram.components.map(c => [c.label, c]));
  assert.equal(byId['界面的名字'].explanation, '宿主 AI 归类的解释（ui/view）', 'the host AI\'s classification names the module');
  assert.equal(byId['界面的名字'].tag, 'AI 归类');
  assert.ok(byId.shared, 'a feature of source ai is not an authority: the module keeps its own id as its label');
});

const STUB = `
import fs from 'node:fs';
let input = '';
process.stdin.on('data', c => { input += c; });
process.stdin.on('end', () => {
  const request = JSON.parse(input);
  fs.appendFileSync(process.env.AI_CALL_LOG, JSON.stringify(request.modules.map(m => m.id)) + '\\n');
  process.stdout.write(JSON.stringify({ results: request.modules.map(m => ({ id: m.id, domain: '随便', title: m.id, explanation: '测试桩的解释', keyFunctions: [] })) }));
});
`;

test('modules the user\'s architecture already names are never sent to the small model', async t => {
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-routing-'));
  t.after(() => fs.rm(scratch, { recursive: true, force: true }));
  const project = path.join(scratch, 'project');
  for (const [file, text] of Object.entries(FILES)) {
    await fs.mkdir(path.dirname(path.join(project, file)), { recursive: true });
    await fs.writeFile(path.join(project, file), text);
  }
  const stub = path.join(scratch, 'stub.mjs');
  await fs.writeFile(stub, STUB);
  const log = path.join(scratch, 'calls.log');
  process.env.AI_CALL_LOG = log;
  t.after(() => { delete process.env.AI_CALL_LOG; });

  const index = new IncrementalIndex({
    projectRoot: project, dataRoot: path.join(scratch, 'data'), render: false,
    flowFile: path.join(appRoot, 'flows', 'checkout.json'),
    ai: { provider: 'command', command: `${process.execPath} ${stub}`, model: 'stub' },
  });
  index.setIdealPlans([{ id: 'ideal', diagram: { components: [{ id: 'engine', label: '引擎', explanation: '理想里的职责' }] }, bindings: { engine: { paths: ['core/engine'] } } }]);
  await index.initialize();
  const summary = await index.refreshAi({ force: true });

  assert.deepEqual(summary.skipped, ['core/engine'], 'the module the ideal names is skipped');
  assert.deepEqual([...summary.requested].sort(), ['shared', 'ui/view']);
  const asked = (await fs.readFile(log, 'utf8')).trim().split('\n').flatMap(line => JSON.parse(line));
  assert.ok(!asked.includes('core/engine'), 'the small model never saw it');

  // what the model understood is fed back to the other views, but never over the user's own layers
  const features = index.effectiveFeatures([]);
  assert.equal(features.find(f => f.paths[0] === 'core/engine').source, 'ideal');
  assert.equal(features.find(f => f.paths[0] === 'shared').source, 'ai');
  assert.equal(features.find(f => f.paths[0] === 'shared').domain, '随便');
  assert.equal(index.userOwnedModules().has('core/engine'), true);
  assert.equal(index.userOwnedModules().has('shared'), false);
});
