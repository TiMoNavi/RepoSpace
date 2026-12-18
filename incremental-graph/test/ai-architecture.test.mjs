// Contract tests for incremental AI understanding + recursive functional architecture.
// The `command` provider is exercised with a local stub executable (test double for the
// provider contract: stdin JSON -> stdout JSON). Real model calls are verified separately by
// the acceptance script and recorded in docs/ai-incremental-understanding.md.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { IncrementalIndex } from '../src/lib/incremental-index.mjs';
import { buildFunctionalArchitecture } from '../src/lib/functional-architecture.mjs';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const STUB = `
import fs from 'node:fs';
let input = '';
process.stdin.on('data', chunk => { input += chunk; });
process.stdin.on('end', () => {
  const request = JSON.parse(input);
  if (process.env.AI_CALL_LOG) {
    fs.appendFileSync(process.env.AI_CALL_LOG, JSON.stringify(request.modules.map(m => m.id)) + '\\n');
  }
  const domains = { 'core/engine': '核心引擎', 'ui/view': '界面视图', 'shared': '公共工具' };
  const results = request.modules.map(m => {
    const list = (m.prompt.match(/顶层函数：(.+?)）/) || [])[1] || '';
    const names = list.split('、').map(name => name.replace(/\\(\\)$/, '')).filter(Boolean);
    return {
      id: m.id,
      domain: domains[m.id] || '其他',
      title: m.id + ' 职责',
      explanation: '模块 ' + m.id + ' 的 AI 功能解释（测试桩），提示长度 ' + m.prompt.length + '。',
      keyFunctions: names.slice(0, 2),
    };
  });
  process.stdout.write(JSON.stringify({ results }));
});
`;

const FIXTURE = {
  'core/engine/index.ts': [
    "import { helperFn } from './helper';",
    'export function startEngine() { return stopEngine() + helperFn(); }',
    'export function stopEngine() { return 1; }',
    '',
  ].join('\n'),
  'core/engine/helper.ts': 'export function helperFn() { return 2; }\n',
  'ui/view/app.ts': [
    "import { startEngine } from '../../core/engine/index';",
    'export function renderApp() { return startEngine(); }',
    '',
  ].join('\n'),
  'shared/util.ts': 'export function utilFn(value: number) { return value + 1; }\n',
};

async function createFixture(workspace) {
  const projectRoot = path.join(workspace, 'project');
  for (const [file, text] of Object.entries(FIXTURE)) {
    await fs.mkdir(path.dirname(path.join(projectRoot, file)), { recursive: true });
    await fs.writeFile(path.join(projectRoot, file), text);
  }
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.com',
    GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.com',
  };
  const git = (...args) => execFileSync('git', args, { cwd: projectRoot, stdio: 'ignore', env });
  git('init', '-q');
  git('remote', 'add', 'origin', 'https://github.com/example/ai-architecture-fixture.git');
  git('add', '-A');
  git('commit', '-qm', 'fixture baseline');
  return { projectRoot };
}

async function writeStub(workspace) {
  const stubFile = path.join(workspace, 'stub-ai.mjs');
  await fs.writeFile(stubFile, STUB);
  return `node ${stubFile}`;
}

test('AI understanding builds a recursive functional architecture with drilldowns and verified sources', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.ai-case-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));
  const { projectRoot } = await createFixture(workspace);
  const dataRoot = path.join(workspace, 'data');
  const callLog = path.join(workspace, 'ai-calls.jsonl');
  process.env.AI_CALL_LOG = callLog;
  t.after(() => { delete process.env.AI_CALL_LOG; });
  const command = await writeStub(workspace);
  const index = new IncrementalIndex({
    projectRoot,
    dataRoot,
    flowFile: path.join(appRoot, 'flows/checkout.json'),
    enabledViews: ['functional-architecture', 'dependency-3d'],
    ai: { provider: 'command', command, model: 'stub-1' },
  });

  await index.initialize();
  assert.ok(index.aiJob, 'initial update schedules the background AI pass');
  await index.aiJob;

  const status = index.aiStatus();
  assert.equal(status.status, 'ready');
  assert.equal(status.resolvedProvider, 'command');
  assert.equal(status.aiModules, 3);
  assert.deepEqual(status.lastRun.requested.sort(), ['core/engine', 'shared', 'ui/view']);
  assert.equal(status.lastRun.failed.length, 0);
  assert.equal(status.totals.calls >= 3, true);

  const top = JSON.parse(await fs.readFile(path.join(dataRoot, 'diagrams/functional-architecture.json'), 'utf8'));
  const artifact = JSON.parse(await fs.readFile(path.join(dataRoot, 'diagrams/functional-architecture.children.json'), 'utf8'));
  assert.match(top.meta.subtitle, /AI 增量理解 3\/3 个模块 · command · stub-1/);
  const labels = top.components.map(component => component.label).sort();
  assert.deepEqual(labels, ['公共工具', '核心引擎', '界面视图'].sort());

  const core = top.components.find(component => component.label === '核心引擎');
  assert.equal(core.tag, 'AI');
  assert.match(core.explanation, /AI 归纳（1 个模块）/);
  assert.ok(core.drilldowns?.length === 1 && core.drilldowns[0].diagram_type === 'architecture');
  assert.match(core.drilldowns[0].href, /^functional-architecture\.d-[a-z0-9]+\.html$/);
  assert.ok(core.sources?.length >= 1);
  assert.ok(core.sources.every(source => source.path.startsWith('core/engine/')));
  assert.ok(core.sources.some(source => Number.isInteger(source.line) && source.path.endsWith('index.ts')));
  assert.equal(top.meta.repository.url, 'https://github.com/example/ai-architecture-fixture.git');
  assert.match(top.meta.repository.revision, /^[a-f0-9]{40}$/);
  assert.ok(top.connections.some(edge => /次导入$/.test(edge.label)), 'domain-level import edges are kept');

  // Level 2: the domain child lists its modules.
  const domainChild = artifact.children.find(child => child.name === core.drilldowns[0].href.replace(/\.html$/, ''));
  assert.ok(domainChild, 'domain drilldown child exists');
  assert.equal(domainChild.kind, 'domain');
  assert.equal(domainChild.diagram.meta.parentHref, 'functional-architecture.html');
  const engineModule = domainChild.diagram.components.find(component => component.label === 'core/engine');
  assert.ok(engineModule, 'domain child lists the modules of the domain');
  assert.equal(engineModule.tag, 'AI');
  assert.match(engineModule.explanation, /core\/engine 职责：模块 core\/engine 的 AI 功能解释/);
  assert.match(engineModule.explanation, /关键函数：startEngine\(\)、stopEngine\(\)/);

  // Level 3: the module child lists its files.
  const moduleChild = artifact.children.find(child => child.name === engineModule.drilldowns[0].href.replace(/\.html$/, ''));
  assert.equal(moduleChild.kind, 'module');
  assert.equal(moduleChild.diagram.meta.parentHref, domainChild.name + '.html');
  assert.deepEqual(moduleChild.diagram.components.map(component => component.label).sort(), ['helper.ts', 'index.ts']);
  const indexFile = moduleChild.diagram.components.find(component => component.label === 'index.ts');
  assert.equal(indexFile.tag, '静态');
  assert.match(indexFile.sublabel, /2 个函数/);
  assert.ok(indexFile.sources?.length === 1);
  assert.equal(indexFile.sources[0].path, 'core/engine/index.ts');

  // Level 4: the file child lists its functions and internal calls.
  const fnChild = artifact.children.find(child => child.name === indexFile.drilldowns[0].href.replace(/\.html$/, ''));
  assert.equal(fnChild.kind, 'file');
  assert.equal(fnChild.diagram.meta.parentHref, moduleChild.name + '.html');
  assert.deepEqual(fnChild.diagram.components.map(component => component.label).sort(), ['startEngine()', 'stopEngine()']);
  assert.ok(fnChild.diagram.connections.some(edge => /次调用$/.test(edge.label)), 'function-level calls are connected');
  const startFn = fnChild.diagram.components.find(component => component.label === 'startEngine()');
  assert.equal(startFn.sources[0].path, 'core/engine/index.ts');
  assert.equal(startFn.sources[0].line, 2);

  // Archify HTML carries the explanation passport, the verified source evidence and drilldowns.
  const topHtml = await fs.readFile(path.join(dataRoot, 'views/functional-architecture.html'), 'utf8');
  assert.match(topHtml, /archify-explanations-data/);
  assert.match(topHtml, /AI 归纳/);
  assert.match(topHtml, /archify-source-evidence-data/);
  assert.match(topHtml, /ai-architecture-fixture/);
  assert.match(topHtml, /data-node-drilldowns/);
  assert.match(topHtml, /data-parent-href/);

  // Deterministic: rebuilding without new facts yields the same diagram digest.
  const before = JSON.parse(await fs.readFile(path.join(dataRoot, 'state.json'), 'utf8'));
  const rebuilt = await index.update([], { aiRefresh: true });
  assert.equal(rebuilt.noop, false);
  const after = JSON.parse(await fs.readFile(path.join(dataRoot, 'state.json'), 'utf8'));
  assert.equal(after.views['functional-architecture'].digest, before.views['functional-architecture'].digest);
  assert.ok(rebuilt.rendered.length === 0, 'no republish when AI state and facts are unchanged');
});

test('AI understanding only re-asks the model for modules whose static facts changed', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.ai-inc-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));
  const { projectRoot } = await createFixture(workspace);
  const dataRoot = path.join(workspace, 'data');
  const callLog = path.join(workspace, 'ai-calls.jsonl');
  process.env.AI_CALL_LOG = callLog;
  t.after(() => { delete process.env.AI_CALL_LOG; });
  const command = await writeStub(workspace);
  const index = new IncrementalIndex({
    projectRoot,
    dataRoot,
    flowFile: path.join(appRoot, 'flows/checkout.json'),
    enabledViews: ['functional-architecture'],
    ai: { provider: 'command', command, model: 'stub-1' },
  });

  await index.initialize();
  await index.aiJob;
  const firstCalls = (await fs.readFile(callLog, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(firstCalls.map(ids => ids.join(',')).sort(), ['core/engine', 'shared', 'ui/view']);
  const before = JSON.parse(await fs.readFile(path.join(dataRoot, 'ai-understanding.json'), 'utf8'));
  const engineBefore = before.modules['core/engine'];
  const uiBefore = before.modules['ui/view'];
  const topBefore = JSON.parse(await fs.readFile(path.join(dataRoot, 'diagrams/functional-architecture.json'), 'utf8'));

  // Only one file changes.
  await fs.appendFile(path.join(projectRoot, 'core/engine/index.ts'), 'export function restartEngine() { return 3; }\n');
  const edit = await index.update(['core/engine/index.ts']);
  assert.equal(edit.noop, false);
  assert.ok(index.aiJob, 'a code change schedules a new AI pass');
  await index.aiJob;

  const allCalls = (await fs.readFile(callLog, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assert.equal(allCalls.length, firstCalls.length + 1, 'exactly one new model call for one changed module');
  assert.deepEqual(allCalls.at(-1), ['core/engine']);
  const after = JSON.parse(await fs.readFile(path.join(dataRoot, 'ai-understanding.json'), 'utf8'));
  assert.deepEqual(after.lastRun.requested, ['core/engine']);
  assert.deepEqual(after.lastRun.generated, ['core/engine']);
  assert.deepEqual([...after.lastRun.unchanged].sort(), ['shared', 'ui/view']);
  assert.equal(after.modules['ui/view'].at, uiBefore.at, 'unchanged module keeps its cached AI record');
  assert.equal(after.modules['shared'].at, before.modules['shared'].at);
  assert.equal(after.lastRun.usage.calls, 1);
  assert.ok(after.lastRun.usage.promptBytes > 0);
  assert.notEqual(after.modules['core/engine'].digest, engineBefore.digest);
  assert.ok(after.modules['core/engine'].promptBytes >= engineBefore.promptBytes);

  // The architecture diagram is regenerated from the refreshed understanding.
  const topAfter = JSON.parse(await fs.readFile(path.join(dataRoot, 'diagrams/functional-architecture.json'), 'utf8'));
  const coreBefore = topBefore.components.find(component => component.label === '核心引擎');
  const coreAfter = topAfter.components.find(component => component.label === '核心引擎');
  assert.notEqual(coreAfter.explanation, coreBefore.explanation, 'AI explanation change reaches the diagram');
  assert.equal(topAfter.meta.repository.revision, topBefore.meta.repository.revision);

  // Replaying the same update without new facts does not call the model again.
  const replay = await index.update([]);
  assert.equal(replay.noop, true);
  assert.equal((await fs.readFile(callLog, 'utf8')).trim().split('\n').length, allCalls.length);
});

test('unavailable AI provider degrades to an explicitly static architecture', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.ai-off-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));
  const { projectRoot } = await createFixture(workspace);
  const dataRoot = path.join(workspace, 'data');
  const index = new IncrementalIndex({
    projectRoot,
    dataRoot,
    flowFile: path.join(appRoot, 'flows/checkout.json'),
    enabledViews: ['functional-architecture', 'dependency-3d'],
    ai: { provider: 'command', command: path.join(workspace, 'missing-ai-executable') },
  });

  await index.initialize();
  await index.aiJob;

  const status = index.aiStatus();
  assert.equal(status.enabled, true);
  assert.equal(status.ready, false);
  assert.equal(status.status, 'unavailable');
  assert.match(status.reason, /AI 命令不存在/);
  assert.equal(status.aiModules, 0);
  assert.equal(status.totals.calls, 0);

  const top = JSON.parse(await fs.readFile(path.join(dataRoot, 'diagrams/functional-architecture.json'), 'utf8'));
  assert.match(top.meta.subtitle, /AI 理解不可用/);
  assert.ok(top.components.length >= 2);
  assert.ok(top.components.every(component => component.tag === '待 AI 理解'));
  assert.ok(top.components.every(component => /AI 理解不可用/.test(component.explanation)));
  assert.ok(top.components.every(component => !('sources' in component) || component.sources.every(source => source.path)), 'static structure still carries verified facts only');
  // Dependency facts are unaffected by AI unavailability.
  const dep = JSON.parse(await fs.readFile(path.join(dataRoot, 'diagrams/dependency-3d.json'), 'utf8'));
  assert.ok(dep.facts.files.some(file => file.path === 'core/engine/index.ts'));

  // A plain index without AI is labelled as static, never as AI output.
  const plain = buildFunctionalArchitecture(index.graph, { features: [] });
  assert.equal(plain.diagram.meta.subtitle, '静态结构（未启用 AI 理解）');
  assert.ok(plain.diagram.components.every(component => component.tag === '静态'));
  assert.ok(plain.diagram.components.every(component => component.explanation.includes('未经 AI 理解')));
  assert.ok(plain.children.some(child => child.kind === 'domain'));
  assert.ok(plain.children.some(child => child.kind === 'file'));
});
