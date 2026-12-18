import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceTemplate = path.join(appRoot, 'vendor/archify');
const sourceRoot = path.join(appRoot, 'test/.e2e-project');
const dataRoot = path.join(appRoot, 'test/.e2e-data');
const baselineDataRoot = path.join(appRoot, 'test/.e2e-baseline');
const entryPath = path.join(sourceRoot, 'renderers/architecture/render-architecture.mjs');
const probeRelative = 'renderers/architecture/incremental-probe.mjs';
const probePath = path.join(sourceRoot, probeRelative);
const port = 4175;
const views = ['dependency-3d', 'galaxy-3d', 'functional-architecture', 'file-tree', 'local-sequence'];
const savedPaths = views.map(name => `views/${name}.html`);
const saved = new Map();
const sha = value => createHash('sha256').update(value).digest('hex');
const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
let cachedState;
let cachedStateStamp;

async function waitFor(description, predicate, timeoutMs = 180_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const result = await predicate();
      if (result) return result;
    } catch (error) { lastError = error; }
    await sleep(300);
  }
  throw new Error(`Timed out waiting for ${description}${lastError ? `: ${lastError.message}` : ''}\nRecent watcher output:\n${output.slice(-4000)}`);
}

async function readState() {
  const file = path.join(dataRoot, 'state.json');
  const stat = await fs.stat(file);
  const stamp = `${stat.size}:${stat.mtimeMs}`;
  if (cachedState && cachedStateStamp === stamp) return cachedState;
  const loaded = JSON.parse(await fs.readFile(file, 'utf8'));
  cachedState = {
    projectRoot: loaded.projectRoot,
    initialized: loaded.initialized,
    files: Object.fromEntries(Object.entries(loaded.files).map(([name, fact]) => [name, { hash: fact.hash }])),
    treeFiles: loaded.treeFiles,
    views: loaded.views,
    counters: loaded.counters,
    lastUpdate: loaded.lastUpdate,
  };
  cachedStateStamp = stamp;
  return cachedState;
}

async function snapshotOutputs() {
  for (const relative of savedPaths) saved.set(relative, await fs.readFile(path.join(dataRoot, relative)));
}

await fs.rm(sourceRoot, { recursive: true, force: true });
await fs.cp(sourceTemplate, sourceRoot, { recursive: true });
await fs.rm(baselineDataRoot, { recursive: true, force: true });
const baselineBuild = spawnSync(process.execPath, [
  'src/cli.mjs', 'build', '--source', './test/.e2e-project', '--flow', './flows/archify-render.json', '--out', './test/.e2e-baseline',
], { cwd: appRoot, encoding: 'utf8', windowsHide: true });
if (baselineBuild.status !== 0) throw new Error(`Unable to build isolated e2e baseline\n${baselineBuild.stdout}\n${baselineBuild.stderr}`);
await fs.rm(dataRoot, { recursive: true, force: true });
await fs.cp(baselineDataRoot, dataRoot, { recursive: true });
const originalEntry = await fs.readFile(entryPath);
const originalEntryText = originalEntry.toString('utf8');
const baselineState = await readState();
assert.equal(baselineState.projectRoot, sourceRoot);
assert.equal(baselineState.initialized, true);
assert.equal(baselineState.counters.tokenCalls, 0);
const baselineTree = JSON.parse(await fs.readFile(path.join(dataRoot, 'diagrams/file-tree.json'), 'utf8'));
await snapshotOutputs();

const child = spawn(process.execPath, [
  'src/cli.mjs', 'watch', '--source', './test/.e2e-project', '--flow', './flows/archify-render.json', '--out', './test/.e2e-data', '--port', String(port),
], { cwd: appRoot, stdio: ['ignore', 'pipe', 'pipe'] });
let output = '';
const updateEvents = [];
function captureOutput(chunk) {
  const text = chunk.toString();
  output += text;
  for (const line of text.split(/\r?\n/)) {
    try {
      const parsed = JSON.parse(line);
      if (parsed.event === 'update') updateEvents.push(parsed);
    } catch { /* Startup messages are plain text. */ }
  }
}
child.stdout.on('data', captureOutput);
child.stderr.on('data', captureOutput);
let modified = false;

try {
  await waitFor('watch dashboard startup', async () => {
    if (child.exitCode !== null) throw new Error(`watch exited ${child.exitCode}: ${output}`);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/`);
      return response.ok && output.includes('Watch ready');
    } catch { return false; }
  });

  const importMarker = "import { compileArchitecture } from './architecture-compiler.mjs';";
  const commandMarker = '  const compiled = compileArchitecture(arch);';
  assert.ok(originalEntryText.includes(importMarker));
  assert.ok(originalEntryText.includes(commandMarker));
  const changedEntry = originalEntryText
    .replace(importMarker, `${importMarker}\nimport { normalizeDiagram } from './incremental-probe.mjs';`)
    .replace(commandMarker, '  const compiled = compileArchitecture(normalizeDiagram(arch));');
  assert.notEqual(changedEntry, originalEntryText);

  modified = true;
  await fs.mkdir(path.dirname(probePath), { recursive: true });
  await Promise.all([
    fs.writeFile(probePath, "export function normalizeDiagram(value) {\n  return { ...value, meta: { ...value.meta, quality_profile: value.meta?.quality_profile || 'standard' } };\n}\n"),
    fs.writeFile(entryPath, changedEntry),
  ]);

  const updated = await waitFor('four impacted diagrams', async () => {
    const state = await readState();
    const entryChanged = state.files['renderers/architecture/render-architecture.mjs']?.hash !== baselineState.files['renderers/architecture/render-architecture.mjs']?.hash;
    const sequenceChanged = state.views['local-sequence']?.digest !== baselineState.views['local-sequence']?.digest;
    return entryChanged && sequenceChanged ? state : false;
  });
  const renderedViews = [...new Set(updateEvents.flatMap(event => event.rendered || []))];
  assert.deepEqual(new Set(renderedViews), new Set(views), JSON.stringify(updateEvents));
  assert.ok(updateEvents.some(event => views.every(name => event.rendered?.includes(name))), JSON.stringify(updateEvents));
  assert.ok(updateEvents.some(event => event.changeSet?.semanticImpact && event.changeSet.files.some(file => file.path === 'renderers/architecture/render-architecture.mjs' && file.meaningful)), JSON.stringify(updateEvents));
  assert.ok(updateEvents.some(event => event.changeSet?.files.some(file => file.path === probeRelative && file.functionsAdded.some(fn => fn.name === 'normalizeDiagram'))), JSON.stringify(updateEvents));
  assert.ok(updateEvents.some(event => event.indexMode === 'event' && event.sourceCandidates < baselineState.counters.parsedFiles && event.pathCandidates < baselineState.treeFiles.length), JSON.stringify(updateEvents));
  assert.equal(updated.counters.parsedFiles - baselineState.counters.parsedFiles, 2);
  assert.equal(updated.counters.tokenCalls, 0);
  assert.equal(Object.keys(updated.files).length, Object.keys(baselineState.files).length + 1);

  const tree = JSON.parse(await fs.readFile(path.join(dataRoot, 'diagrams/file-tree.json'), 'utf8'));
  const architecture = JSON.parse(await fs.readFile(path.join(dataRoot, 'diagrams/functional-architecture.json'), 'utf8'));
  const sequence = JSON.parse(await fs.readFile(path.join(dataRoot, 'diagrams/local-sequence.json'), 'utf8'));
  assert.match(tree.nodes.find(node => node.id === 'root').sublabel, /636/);
  const architectureDirectoryId = 'dir-' + sha('renderers/architecture').slice(0, 16);
  assert.notEqual(
    tree.nodes.find(node => node.id === architectureDirectoryId)?.sublabel,
    baselineTree.nodes.find(node => node.id === architectureDirectoryId)?.sublabel,
  );
  assert.ok(architecture.components.some(component => component.label === '图表渲染'));
  assert.ok(sequence.messages.some(message => message.label === 'normalizeDiagram()'));

  const historyResponse = await fetch(`http://127.0.0.1:${port}/api/history?limit=20`);
  assert.equal(historyResponse.status, 200);
  const historyPayload = await historyResponse.json();
  assert.ok(historyPayload.total > 0, 'a rendered chart update should create a history entry');
  const historyEvent = historyPayload.events.find(item => views.every(name => item.charts.some(chart => chart.id === name)));
  assert.ok(historyEvent, JSON.stringify(historyPayload));
  assert.ok(historyEvent.cursor > 0 && historyPayload.cursor >= historyEvent.cursor, JSON.stringify(historyPayload));
  assert.deepEqual(new Set(historyEvent.charts.map(chart => chart.id)), new Set(views));
  const incrementalHistory = await fetch(`http://127.0.0.1:${port}/api/history?after=${historyEvent.cursor - 1}&limit=20`).then(response => response.json());
  assert.ok(incrementalHistory.events.some(item => item.id === historyEvent.id), 'history API can return only changes after a cursor');
  const eventStream = await fetch(`http://127.0.0.1:${port}/events?since=${historyEvent.cursor - 1}`);
  assert.equal(eventStream.status, 200);
  const streamReader = eventStream.body.getReader();
  let streamText = '';
  while (!streamText.includes(JSON.stringify(historyEvent.id))) {
    const chunk = await streamReader.read();
    if (chunk.done) break;
    streamText += new TextDecoder().decode(chunk.value);
  }
  await streamReader.cancel();
  assert.match(streamText, /event: history/);
  assert.match(streamText, new RegExp('id: ' + historyEvent.cursor + '\\b'));
  const historyDetail = await fetch(`http://127.0.0.1:${port}/api/history/${historyEvent.id}`).then(response => response.json());
  const treeHistory = historyDetail.diagrams.find(item => item.id === 'file-tree');
  assert.ok(treeHistory.diff.some(change => change.collection === '节点' && change.modifiedCount > 0));
  const historicalTree = await fetch(`http://127.0.0.1:${port}${treeHistory.afterUrl}`);
  assert.equal(historicalTree.status, 200);
  assert.match(await historicalTree.text(), /Archify/);
  const historyPage = await fetch(`http://127.0.0.1:${port}/history`);
  assert.equal(historyPage.status, 200);
  const historyPageHtml = await historyPage.text();
  assert.match(historyPageHtml, /打开变化前的交互图/);
  const webClientJs = await fetch(`http://127.0.0.1:${port}/connection/archify-client.js`).then(response => response.text());
  assert.match(webClientJs, /streamUrl = apiUrl\('\/events\?since=' \+/, 'the shared connection layer builds the persistent history stream URL');
  assert.match(historyPageHtml, /connection\/archify-client\.js/, 'the replay page loads the shared connection layer');
  assert.match(historyPageHtml, /connectEvents\(/, 'the replay page subscribes to the live history stream');
  assert.doesNotMatch(historyPageHtml, /api\/replay-report/, 'the live replay page does not depend on simulation output');
  const historyPageScript = historyPageHtml.split('<script>')[1]?.split('</script>')[0];
  assert.ok(historyPageScript);
  new vm.Script(historyPageScript);
  const dashboardHtml = await fetch(`http://127.0.0.1:${port}/`).then(response => response.text());
  assert.match(dashboardHtml, /connection\/archify-client\.js/, 'the dashboard loads the shared connection layer');
  assert.match(dashboardHtml, /connectEvents\(/, 'the live dashboard timeline subscribes to the same persistent history stream');
  assert.doesNotMatch(dashboardHtml, /api\/replay-report/);
  new vm.Script(dashboardHtml.split('<script>')[1]?.split('</script>')[0]);

  const changedViews = [];
  for (const name of views) {
    const before = saved.get(`views/${name}.html`);
    const after = await fs.readFile(path.join(dataRoot, `views/${name}.html`));
    if (sha(before) !== sha(after)) changedViews.push(name);
  }
  assert.deepEqual(new Set(changedViews), new Set(views));

  const liveStream = await fetch(`http://127.0.0.1:${port}/events?since=${historyPayload.cursor}`);
  assert.equal(liveStream.status, 200);
  const liveReader = liveStream.body.getReader();
  const decoder = new TextDecoder();
  let liveText = decoder.decode((await liveReader.read()).value);
  assert.match(liveText, /retry: 1500/);
  const currentProbe = await fs.readFile(probePath, 'utf8');
  await fs.writeFile(probePath, currentProbe.replace(
    "export function normalizeDiagram(value) {\n  return { ...value, meta: { ...value.meta, quality_profile: value.meta?.quality_profile || 'standard' } };\n}\n",
    "export function normalizeDiagram(value) {\n  return decorate(value);\n}\nfunction decorate(value) {\n  return { ...value, meta: { ...value.meta, quality_profile: value.meta?.quality_profile || 'verified' } };\n}\n",
  ));
  const liveHistoryEvent = await waitFor('a second history event after a live stream is connected', async () => {
    const payload = await fetch(`http://127.0.0.1:${port}/api/history?after=${historyPayload.cursor}&limit=20`).then(response => response.json());
    return payload.events[0] || false;
  });
  let timeout;
  try {
    const readHistoryEvent = (async () => {
      while (!liveText.includes(JSON.stringify(liveHistoryEvent.id))) {
        const chunk = await liveReader.read();
        if (chunk.done) break;
        liveText += decoder.decode(chunk.value);
      }
      return liveText;
    })();
    await Promise.race([readHistoryEvent, new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('Timed out waiting for the live history SSE event')), 15_000); })]);
  } finally {
    clearTimeout(timeout);
    await liveReader.cancel();
  }
  assert.match(liveText, /event: history/);
  assert.match(liveText, new RegExp('id: ' + liveHistoryEvent.cursor + '\\b'));
  const reconnectedStream = await fetch(`http://127.0.0.1:${port}/events`, { headers: { 'Last-Event-ID': String(historyPayload.cursor) } });
  const reconnectedReader = reconnectedStream.body.getReader();
  let reconnectedText = '';
  while (!reconnectedText.includes(JSON.stringify(liveHistoryEvent.id))) {
    const chunk = await reconnectedReader.read();
    if (chunk.done) break;
    reconnectedText += decoder.decode(chunk.value);
  }
  await reconnectedReader.cancel();
  assert.match(reconnectedText, new RegExp('id: ' + liveHistoryEvent.cursor + '\\b'), 'SSE reconnect resumes from Last-Event-ID');

  console.log(JSON.stringify({
    result: 'PASS',
    sourceFilesParsed: updated.counters.parsedFiles - baselineState.counters.parsedFiles,
    cachedSourceFiles: Object.keys(baselineState.files).length,
    updates: updateEvents,
    renderedViews,
    changedHtmlViews: changedViews,
    liveHistoryCursor: liveHistoryEvent.cursor,
    tokenCalls: updated.counters.tokenCalls,
  }, null, 2));
} finally {
  child.kill();
  await Promise.race([new Promise(resolve => child.once('exit', resolve)), sleep(3000)]);
  if (modified) {
    await fs.writeFile(entryPath, originalEntry);
    await fs.rm(probePath, { force: true });
  }
  await fs.rm(dataRoot, { recursive: true, force: true });
  await fs.rm(baselineDataRoot, { recursive: true, force: true });
  await fs.rm(sourceRoot, { recursive: true, force: true });
}
