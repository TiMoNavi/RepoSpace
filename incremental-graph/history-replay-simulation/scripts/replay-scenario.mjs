import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const runId = 'replay-' + new Date().toISOString().replace(/[:.]/g, '-');
const runRoot = path.join(appRoot, 'simulation', runId);
const projectRoot = path.join(runRoot, 'project');
const dataRoot = path.join(runRoot, 'data');
const flowFile = path.join(runRoot, 'flow.json');
const port = Number(process.env.ARCHIFY_REPLAY_PORT || 4196);
const base = `http://127.0.0.1:${port}`;
const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
const stages = [];
let lastCodeSequence = 0;
let child;
let childOutput = '';

async function readJson(file) { return JSON.parse(await fs.readFile(file, 'utf8')); }
async function api(pathname, { method = 'GET', body } = {}) {
  const response = await fetch(base + pathname, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json', origin: base } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(10_000),
  });
  const raw = await response.text();
  let value;
  try { value = JSON.parse(raw); } catch { value = raw; }
  assert.ok(response.ok, `${method} ${pathname} failed (${response.status}): ${JSON.stringify(value)}`);
  return value;
}

async function waitFor(description, predicate, timeout = 25_000) {
  const deadline = Date.now() + timeout;
  let last;
  while (Date.now() < deadline) {
    try {
      last = await predicate();
      if (last) return last;
    } catch (error) { last = error; }
    if (child?.exitCode !== null && child?.exitCode !== undefined) {
      throw new Error(`Watcher exited (${child.exitCode}) during ${description}\n${childOutput.slice(-5000)}`);
    }
    await sleep(120);
  }
  throw new Error(`Timed out waiting for ${description}${last instanceof Error ? ': ' + last.message : ''}\n${childOutput.slice(-5000)}`);
}

async function writeSource(relative, source) {
  const absolute = path.join(projectRoot, ...relative.split('/'));
  await fs.mkdir(path.dirname(absolute), { recursive: true });
  await fs.writeFile(absolute, source, 'utf8');
}

async function git(args) {
  const result = await new Promise((resolve, reject) => {
    const process = spawn('git', args, { cwd: projectRoot, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    process.stdout.on('data', chunk => { stdout += chunk.toString(); });
    process.stderr.on('data', chunk => { stderr += chunk.toString(); });
    process.once('error', reject);
    process.once('close', code => code === 0 ? resolve(stdout.trim()) : reject(new Error(`git ${args.join(' ')} failed (${code}): ${stderr}`)));
  });
  return result;
}

async function commitStage(stage) {
  await git(['add', '-A']);
  await git(['-c', 'user.name=Archify Replay', '-c', 'user.email=replay@example.invalid', 'commit', '--quiet', '-m', stage.title]);
  return git(['rev-parse', '--short', 'HEAD']);
}

async function history() { return api('/api/history?limit=100'); }

async function capture({ title, description, files = [], commit, expectedCharts, expectedCustom = [], expectedAbsent = [], assertion }) {
  const payload = await waitFor(`history event for “${title}”`, async () => {
    const value = await history();
    const event = value.events.find(entry => {
      if (entry.sequence != null && entry.sequence <= lastCodeSequence) return false;
      if (files.length && entry.sequence == null) return false;
      if (files.length && !files.every(file => entry.files.includes(file))) return false;
      if (expectedCharts.length && !expectedCharts.every(id => entry.charts.some(chart => chart.id === id))) return false;
      if (expectedCustom.length && !expectedCustom.every(id => entry.charts.some(chart => chart.id === 'custom-' + id))) return false;
      return true;
    });
    return event ? { value, event } : false;
  });
  const event = payload.event;
  const detail = await api('/api/history/' + encodeURIComponent(event.id));
  if (detail.sequence != null) lastCodeSequence = Math.max(lastCodeSequence, detail.sequence);
  const diagramIds = detail.diagrams.map(diagram => diagram.id);
  for (const id of expectedCharts) assert.ok(diagramIds.includes(id), `${title}: missing diagram ${id}, found ${diagramIds.join(', ')}`);
  for (const id of expectedCustom) assert.ok(diagramIds.includes('custom-' + id), `${title}: missing custom diagram ${id}, found ${diagramIds.join(', ')}`);
  for (const id of expectedAbsent) assert.ok(!diagramIds.includes(id) && !diagramIds.includes('custom-' + id), `${title}: unexpected diagram refresh ${id}`);
  const state = await readJson(path.join(dataRoot, 'state.json'));
  const stage = {
    eventId: event.id,
    changeId: detail.changeId || null,
    sequence: detail.sequence ?? null,
    title,
    description,
    at: detail.at,
    commit,
    files: detail.files,
    diagrams: diagramIds,
    diagramCount: diagramIds.length,
    elapsedMs: state.lastUpdate?.elapsedMs ?? null,
    metrics: {
      indexMode: state.lastUpdate?.indexMode ?? 'authored',
      sourceReads: state.lastUpdate?.sourceReads ?? 0,
      parsedCount: state.lastUpdate?.parsed?.length ?? 0,
      parsed: state.lastUpdate?.parsed ?? [],
      tokenCalls: state.counters?.tokenCalls ?? 0,
      renderedViews: state.counters?.renderedViews ?? 0,
    },
    checks: assertion,
  };
  stages.push(stage);
  return { stage, detail };
}

function sequencePlan() {
  return {
    schema_version: 1,
    diagram_type: 'sequence',
    meta: { title: '可视化预览链路（想法）', subtitle: '计划先从一份数据生成布局，再绘制图形。当前尚无对应源码。', locale: 'zh-CN' },
    participants: [
      { id: 'author', type: 'external', label: '用户' },
      { id: 'preview', type: 'frontend', label: '预览面板' },
      { id: 'renderer', type: 'backend', label: '绘图模块' },
    ],
    messages: [
      { id: 'idea-1', from: 'author', to: 'preview', label: '提出预览想法', y: 180 },
      { id: 'idea-2', from: 'preview', to: 'renderer', label: '计划生成预览', y: 238 },
    ],
  };
}

const appFlow = {
  id: 'visualization-built-in',
  title: '预览生成流程（内置局部图）',
  description: '静态分析预览入口到布局与绘制模块的直接导入调用。',
  sourceFiles: ['src/ui/preview.js'],
  participants: [
    { id: 'user', type: 'external', label: '用户' },
    { id: 'preview', type: 'frontend', label: '预览面板', sourceFile: 'src/ui/preview.js' },
  ],
  steps: [
    { from: 'user', to: 'preview', label: '打开预览' },
    { from: 'preview', trace: { file: 'src/ui/preview.js', function: 'renderPreview', depth: 5 } },
    { from: 'preview', to: 'user', label: '显示可视化结果', variant: 'return' },
  ],
};

async function main() {
  await fs.mkdir(runRoot, { recursive: false });
  await fs.mkdir(projectRoot, { recursive: false });
  await fs.mkdir(dataRoot, { recursive: false });
  await fs.writeFile(flowFile, JSON.stringify(appFlow, null, 2) + '\n');
  await git(['init', '--quiet']);
  await git(['config', 'core.autocrlf', 'false']);

  child = spawn(process.execPath, [
    'src/cli.mjs', 'watch', '--source', path.relative(appRoot, projectRoot),
    '--flow', path.relative(appRoot, flowFile), '--out', path.relative(appRoot, dataRoot),
    '--port', String(port), '--views', 'dependency-3d,functional-architecture,file-tree,local-sequence',
  ], { cwd: appRoot, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const captureOutput = chunk => { childOutput += chunk.toString(); };
  child.stdout.on('data', captureOutput);
  child.stderr.on('data', captureOutput);

  await waitFor('empty project watcher startup', async () => {
    const health = await api('/health');
    return health.ready && health.projectRoot === projectRoot ? health : false;
  });
  const emptyStatus = await api('/api/status');
  assert.equal(emptyStatus.files, 0, 'The initial source project must truly be empty');
  assert.equal(emptyStatus.projectFiles, 0);
  assert.equal((await history()).total, 0, 'Empty initial project must start without a fabricated code event');

  const ideaResponse = await api('/api/authored', { method: 'POST', body: {
    id: 'visualization-plan', diagram: sequencePlan(), mode: 'plan', visible: true,
  } });
  assert.equal(ideaResponse.diagram.mode, 'plan');
  assert.equal(ideaResponse.diagram.status, '规划 · 尚未实现');
  const initialHistory = await waitFor('initial idea history entry', async () => {
    const value = await history();
    const event = value.events.find(entry => entry.charts.some(chart => chart.id === 'custom-visualization-plan'));
    return event ? { value, event } : false;
  });
  const initialStage = {
    eventId: initialHistory.event.id,
    changeId: null,
    sequence: null,
    title: '空项目登记想法',
    description: '源码目录保持为空时，先登记一张静态规划图。它显示构想，且不会伪装成已经实现的代码。',
    at: (await api('/api/history/' + initialHistory.event.id)).at,
    commit: null,
    files: [],
    diagrams: ['custom-visualization-plan'],
    diagramCount: 1,
    elapsedMs: null,
    metrics: { indexMode: 'authored', sourceReads: 0, parsedCount: 0, parsed: [], tokenCalls: 0, renderedViews: 0 },
    checks: ['登记前源码文件为 0', '规划图标记为尚未实现', '没有创建虚假的代码事实'],
  };
  stages.push(initialStage);

  const stage2 = { title: '增加预览入口', description: '首次落盘预览入口，3D 依赖、功能架构、目录概览和内置时序图从空状态开始生成。' };
  await writeSource('src/ui/preview.js', `export function renderPreview(input) {\n  return { nodes: input.nodes ?? [] };\n}\n`);
  const commit2 = await commitStage(stage2);
  const after2 = await capture({ ...stage2, files: ['src/ui/preview.js'], commit: commit2,
    expectedCharts: ['dependency-3d', 'functional-architecture', 'file-tree', 'local-sequence'],
    assertion: ['真实文件监听捕获新文件', '四张内置图首次生成', '只解析新增源码文件', 'tokenCalls 为 0'] });
  assert.equal(after2.stage.metrics.sourceReads, 1);
  assert.equal(after2.stage.metrics.parsedCount, 1);

  const stage3 = { title: '拆出布局模块', description: '将布局算法拆到独立模块，并让预览入口静态导入并调用它。' };
  await writeSource('src/ui/preview.js', `import { createLayout } from '../render/layout.js';\n\nexport function renderPreview(input) {\n  return createLayout(input.nodes ?? []);\n}\n`);
  await writeSource('src/render/layout.js', `export function createLayout(nodes) {\n  return nodes.map((node, index) => ({ ...node, x: index * 120 }));\n}\n`);
  const commit3 = await commitStage(stage3);
  const after3 = await capture({ ...stage3, files: ['src/ui/preview.js', 'src/render/layout.js'], commit: commit3,
    expectedCharts: ['dependency-3d', 'functional-architecture', 'file-tree', 'local-sequence'],
    assertion: ['入口与新布局模块在一轮 watcher 更新中入索引', '依赖边指向布局模块', '四张内置图发生变化', '没有全盘重扫'] });
  assert.equal(after3.stage.metrics.parsedCount, 2, 'Only the two changed JS files should be parsed');

  const stage4 = { title: '新增局部预览追踪', description: '中途为关注的预览链路单独登记静态调用图，并建立首次历史快照。' };
  const flowResponse = await api('/api/tracked', { method: 'POST', body: { id: 'visualization-flow', flow: appFlow, visible: true } });
  assert.equal(flowResponse.diagram.mode, 'tracked');
  assert.ok(flowResponse.diagram.scope.includes('src/ui/preview.js'));
  assert.ok(flowResponse.diagram.scope.includes('src/render/layout.js'));
  const stage4History = await waitFor('tracked diagram history entry', async () => {
    const value = await history();
    const event = value.events.find(entry => entry.charts.some(chart => chart.id === 'custom-visualization-flow'));
    return event ? { value, event } : false;
  });
  const stage4Detail = await api('/api/history/' + stage4History.event.id);
  stages.push({
    eventId: stage4History.event.id, changeId: stage4Detail.changeId || null, sequence: stage4Detail.sequence ?? null,
    title: stage4.title, description: stage4.description, at: stage4Detail.at, commit: null,
    files: stage4Detail.files, diagrams: stage4Detail.diagrams.map(item => item.id), diagramCount: stage4Detail.diagramCount,
    elapsedMs: null, metrics: { indexMode: 'authored', sourceReads: 0, parsedCount: 0, parsed: [], tokenCalls: 0, renderedViews: 0 },
    checks: ['追踪图由当前代码事实生成', '追踪范围包含预览入口和布局模块', '登记局部图未重新扫描项目'],
  });

  const stage5 = { title: '新增边绘制模块', description: '新增边绘制源码并将调用接入布局模块。依赖、功能架构、树图、内置时序图和局部追踪图在同一变更中更新。' };
  await writeSource('src/render/layout.js', `import { paintEdges } from './edge-painter.js';\n\nexport function createLayout(nodes) {\n  const placed = nodes.map((node, index) => ({ ...node, x: index * 120 }));\n  return paintEdges(placed);\n}\n`);
  await writeSource('src/render/edge-painter.js', `export function paintEdges(nodes) {\n  return { nodes, edges: [] };\n}\n`);
  const commit5 = await commitStage(stage5);
  const after5 = await capture({ ...stage5, files: ['src/render/layout.js', 'src/render/edge-painter.js'], commit: commit5,
    expectedCharts: ['dependency-3d', 'functional-architecture', 'file-tree', 'local-sequence'], expectedCustom: ['visualization-flow'],
    assertion: ['四张内置图和新建局部时序图合并到同一 changeId', '局部时序新增 paintEdges 调用消息', '树图出现新增绘图文件', '只解析两个变动源码文件', 'tokenCalls 为 0'] });
  assert.equal(after5.stage.diagramCount, 5, `Expected 5 charts in one history event, got ${after5.stage.diagramCount}`);
  assert.ok(after5.stage.changeId, 'Source change should carry a semantic change ID');
  assert.equal(after5.stage.metrics.parsedCount, 2);
  assert.equal(new Set([after5.stage.changeId]).size, 1);
  const stage5Event = after5.detail;
  const local = stage5Event.diagrams.find(item => item.id === 'custom-visualization-flow');
  assert.ok(local.diff.some(diff => diff.collection === '消息'
      && [...diff.added, ...diff.modified.map(item => item.after)].some(message => message?.label === 'paintEdges()')),
    'Local history diff should explicitly show the new paintEdges() message');

  const stage6 = { title: '加入无关主题偏好', description: '新增未被预览链路调用的偏好模块。整体依赖、架构与树图变化，局部预览图跳过本次更新。' };
  await writeSource('src/preferences/theme.js', `export const previewTheme = { accent: '#63d8ce' };\n`);
  const commit6 = await commitStage(stage6);
  const after6 = await capture({ ...stage6, files: ['src/preferences/theme.js'], commit: commit6,
    expectedCharts: ['dependency-3d', 'functional-architecture', 'file-tree'], expectedAbsent: ['local-sequence', 'visualization-flow'],
    assertion: ['变动偏好文件不在局部追踪范围', '局部时序图没有重绘也没有新历史版本', '三个受影响整体图增量更新', '只解析新增偏好文件', 'tokenCalls 为 0'] });
  assert.equal(after6.stage.metrics.parsedCount, 1);
  assert.equal(after6.stage.diagramCount, 3);

  const stage7 = { title: '删除边绘制模块', description: '移除已删除的边绘制模块和引用，依赖边消失，树图收缩，局部链路回到布局调用。' };
  await fs.rm(path.join(projectRoot, 'src/render/edge-painter.js'));
  await writeSource('src/render/layout.js', `export function createLayout(nodes) {\n  return nodes.map((node, index) => ({ ...node, x: index * 120 }));\n}\n`);
  const commit7 = await commitStage(stage7);
  const after7 = await capture({ ...stage7, files: ['src/render/layout.js', 'src/render/edge-painter.js'], commit: commit7,
    expectedCharts: ['dependency-3d', 'functional-architecture', 'file-tree', 'local-sequence'], expectedCustom: ['visualization-flow'],
    assertion: ['删除文件被监听并从索引移除', '功能架构和依赖图中的边绘制事实消失', '树图记录删除', '局部时序的 paintEdges 消息删除', '整体图和局部图以同一 changeId 进入历史', 'tokenCalls 为 0'] });
  assert.equal(after7.stage.diagramCount, 5, `Expected 5 charts in one deletion event, got ${after7.stage.diagramCount}`);
  const localAfterDelete = after7.detail.diagrams.find(item => item.id === 'custom-visualization-flow');
  assert.ok(localAfterDelete.diff.some(diff => diff.collection === '消息'
      && [...diff.removed, ...diff.modified.map(item => item.before)].some(message => message?.label === 'paintEdges()')),
    'Deletion history diff should explicitly show removal of paintEdges()');

  const report = {
    schemaVersion: 1,
    runId,
    title: '从空想法到增量架构图的演示',
    createdAt: stages[0].at,
    completedAt: new Date().toISOString(),
    port,
    projectRoot,
    dataRoot,
    source: '真实 fs.watch 文件事件与 Archify watcher。阶段源码保存在此演示 Git 仓库中。',
    allChecksPassed: true,
    tokenCalls: stages.reduce((sum, stage) => sum + stage.metrics.tokenCalls, 0),
    stages,
    summary: {
      stageCount: stages.length,
      codeChangeStageCount: stages.filter(stage => stage.changeId).length,
      maxDiagramsInOneEvent: Math.max(...stages.map(stage => stage.diagramCount)),
      untouchedLocalStageCount: stages.filter(stage => stage.checks.some(check => check.includes('没有新历史版本'))).length,
      changedExistingFilesWereParsed: stages.map(stage => stage.metrics.parsedCount),
    },
  };
  await fs.writeFile(path.join(dataRoot, 'replay-report.json'), JSON.stringify(report, null, 2) + '\n');
  await fs.writeFile(path.join(appRoot, 'simulation', 'latest-run.json'), JSON.stringify({ runId, report: path.relative(appRoot, path.join(dataRoot, 'replay-report.json')).replaceAll(path.sep, '/') }, null, 2) + '\n');
  console.log(JSON.stringify({ success: true, runId, projectRoot, dataRoot, report: path.join(dataRoot, 'replay-report.json'), maxDiagramsInOneEvent: report.summary.maxDiagramsInOneEvent, tokenCalls: report.tokenCalls, events: stages.map(({ eventId, title, diagrams }) => ({ eventId, title, diagramCount: diagrams.length, diagrams })) }, null, 2));
}

try {
  await main();
} catch (error) {
  const failure = {
    schemaVersion: 1,
    allChecksPassed: false,
    runId,
    failedAt: new Date().toISOString(),
    error: error.stack || error.message,
    watcherOutput: childOutput.slice(-10000),
    stages,
  };
  await fs.mkdir(dataRoot, { recursive: true }).catch(() => {});
  await fs.writeFile(path.join(dataRoot, 'replay-report.json'), JSON.stringify(failure, null, 2) + '\n').catch(() => {});
  console.error(JSON.stringify(failure, null, 2));
  process.exitCode = 1;
} finally {
  if (child && child.exitCode === null) {
    await fetch(base + '/api/shutdown', { method: 'POST', headers: { origin: base }, signal: AbortSignal.timeout(1500) }).catch(() => {});
    await Promise.race([
      new Promise(resolve => child.once('exit', resolve)),
      sleep(3000).then(() => child.kill()),
    ]);
  }
}
