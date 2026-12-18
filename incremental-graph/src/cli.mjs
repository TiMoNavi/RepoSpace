import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { IncrementalIndex, VIEW_NAMES, build3dHtml, buildGalaxy3dHtml, buildCelesketch3dHtml, renderArchifyHtml } from './lib/incremental-index.mjs';
import { resolveCelesketchDistDir } from './lib/celesketch-3d.mjs';
import { CelesketchWorkspaceService, serveCelesketchStaticAsset } from './lib/celesketch-service.mjs';
import { resolveGitEvidence } from './lib/repo-evidence.mjs';
import { DiagramHistory } from './lib/diagram-history.mjs';
import { emptyView } from './lib/empty-view.mjs';
import { acquireWatcherLock, projectLockDirectory, releaseWatcherLock } from './lib/watcher-lock.mjs';
import { AuthoredDiagrams } from './lib/authored-diagrams.mjs';
import { WorkspaceStore } from './lib/workspace-store.mjs';
import { DriftEngine, applyDriftOverlayToDiagram } from './lib/drift-engine.mjs';
import { WatchlistStore } from './lib/watchlist.mjs';
import { AutoTurnDetector } from './lib/auto-turn-detector.mjs';
import { WorkbenchStore } from './lib/workbench-store.mjs';
import { explainArchitecture } from './lib/archify-explainer.mjs';
import { buildDriftRemediationTask, buildEntryQuestion } from './lib/remediation-task.mjs';
import { buildIncrementalScope, buildWatchFocusDiagram } from './lib/incremental-scope.mjs';
import { enrichGalaxyWithFunctionalLayer } from './lib/galaxy-3d.mjs';
import { applyTintToDiagram, tintForDiagram, tintForScope, tintForTree, overlayGalaxyCycles, driftFindingsForAtlas, emptyTint } from './lib/view-tint.mjs';
import { moduleChildName } from './lib/functional-architecture.mjs';
import { SessionActivityStore } from './lib/session-activity.mjs';
import { AiWindowsMonitor } from './lib/ai-windows-monitor.mjs';
import { ViewFocusAdvisor } from './lib/view-focus.mjs';
import { TurnCoordinator, SYNC_MODES } from './lib/turn-coordinator.mjs';
import { startFrontendServer } from './frontend-server.mjs';

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const command = args[0] || 'build';
function option(name, fallback) {
  const eqPrefix = `${name}=`;
  const inline = args.find(arg => arg.startsWith(eqPrefix));
  if (inline) return inline.slice(eqPrefix.length);
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] !== undefined ? args[index + 1] : fallback;
}
const sourceRoot = path.resolve(option('--source', './fixtures/checkout-app'));
const dataRoot = path.resolve(option('--out', './data'));
const repospaceOption = option('--repospace', process.env.REPOSPACE_DIR || '');
const repospaceRoot = repospaceOption ? path.resolve(repospaceOption) : null;
const driftGraceMsOption = option('--drift-grace-ms', process.env.ARCHIFY_DRIFT_GRACE_MS ?? '');
const driftGraceTurnsOption = option('--drift-grace-turns', process.env.ARCHIFY_DRIFT_GRACE_TURNS ?? '');
const authToken = String(option('--auth-token', process.env.ARCHIFY_AUTH_TOKEN || '')).trim();
const flowFile = path.resolve(option('--flow', path.join(APP_ROOT, 'flows/checkout.json')));
const host = String(option('--host', process.env.ARCHIFY_HOST || '127.0.0.1')).trim() || '127.0.0.1';
const port = Number(option('--port', process.env.ARCHIFY_PORT || '4173'));
const requestedUiPort = Number(option('--ui-port', process.env.ARCHIFY_UI_PORT || '0'));
const rawSyncMode = String(option('--sync-mode', process.env.ARCHIFY_SYNC_MODE || 'hybrid')).trim();
const initialSyncMode = SYNC_MODES.has(rawSyncMode) ? rawSyncMode : 'hybrid';
const enabledViews = option('--views', VIEW_NAMES.join(',')).split(',').map(name => name.trim()).filter(Boolean);
const aiRequested = args.includes('--ai')
  || args.some(a => a === '--ai-provider' || a.startsWith('--ai-provider='))
  || Boolean(process.env.ARCHIFY_AI_PROVIDER)
  || args.some(a => a === '--ai-command' || a.startsWith('--ai-command='))
  || Boolean(process.env.ARCHIFY_AI_COMMAND);
const aiOptions = aiRequested ? {
  provider: String(option('--ai-provider', process.env.ARCHIFY_AI_PROVIDER || 'auto')),
  command: option('--ai-command', process.env.ARCHIFY_AI_COMMAND || null),
  model: option('--ai-model', process.env.ARCHIFY_AI_MODEL || null),
  endpoint: option('--ai-endpoint', process.env.ARCHIFY_AI_ENDPOINT || null),
  timeoutMs: Number(option('--ai-timeout-ms', process.env.ARCHIFY_AI_TIMEOUT_MS || '120000')),
} : null;
const evidenceLinkMode = String(option('--evidence-link-mode', process.env.ARCHIFY_EVIDENCE_LINK_MODE || 'auto')).trim() || 'auto';
let activeUiPort = requestedUiPort > 0 && requestedUiPort !== port ? requestedUiPort : 0;
const clients = new Set();
const publishEvent = (event, payload) => {
  const message = 'event: ' + event + '\ndata: ' + JSON.stringify(payload) + '\n\n';
  for (const client of clients) client.write(message);
};
const publishHistory = summary => {
  const message = 'id: ' + summary.cursor + '\nevent: history\ndata: ' + JSON.stringify(summary) + '\n\n';
  for (const client of clients) client.write(message);
};
const workspaceStore = new WorkspaceStore({ projectRoot: sourceRoot, repospaceRoot });
const diagramHistory = new DiagramHistory({ dataRoot, onRecord: publishHistory });
const authored = new AuthoredDiagrams({ dataRoot, history: diagramHistory, workspaceStore, onChange: change => { publishEvent('authored', change); void syncClassifiedFeatures(); } });
const driftEngine = new DriftEngine({
  workspaceStore,
  ...(driftGraceMsOption !== '' ? { gracePeriodMs: Number(driftGraceMsOption) } : {}),
  ...(driftGraceTurnsOption !== '' ? { graceTurns: Number(driftGraceTurnsOption) } : {}),
  onChange: event => publishEvent('drift', event),
});
const watchlistStore = new WatchlistStore({
  workspaceStore,
  onChange: event => publishEvent('watch', event),
});
const workbenchStore = new WorkbenchStore({
  workspaceStore,
  diagramHistory,
  onChange: event => publishEvent('workbench', event),
});
const sessionActivity = new SessionActivityStore({ dataRoot, projectRoot: sourceRoot });
let latestExplanation = null;
async function refreshExplanation() {
  try {
    latestExplanation = await explainArchitecture({
      graph: index.graph,
      driftOverlays: driftEngine.getOverlays(),
      branchSpec: workspaceStore.readBranchSpec(),
    });
    return latestExplanation;
  } catch (error) {
    console.error(`Architecture explanation failed: ${error.stack || error}`);
    return latestExplanation;
  }
}
// The stored diagram JSON plus everything the web client needs to show drift: red / light red state
// on every level, and for the galaxy the functional (blueprint / branch / watch) layer.
async function decoratedDiagram(name) {
  const raw = await fs.promises.readFile(path.join(dataRoot, 'diagrams', name + '.json'), 'utf8');
  const overlays = driftEngine.getOverlays();
  let decorated = applyDriftOverlayToDiagram(JSON.parse(raw), overlays);
  // Hashed ids (domain-<sha>, dir-<sha>) defeat the text matching above; the exact tint is what the HTML views use.
  if (name === 'functional-architecture' || name === 'file-tree' || name === 'local-sequence') {
    decorated = applyTintToDiagram(decorated, await tintForView(name));
  }
  if (name === 'galaxy-3d') {
    const blueprintReports = await authored.compareAllPlans(index.graph, index.state?.treeFiles || [], { extraRules: workspaceStore.readRules() });
    decorated = enrichGalaxyWithFunctionalLayer(decorated, {
      branchSpec: workspaceStore.readBranchSpec(),
      blueprintReports,
      watches: watchlistStore.list(),
      driftOverlays: overlays,
    });
  }
  return decorated;
}

// The recursive functional architecture is stored as a root diagram plus a list of child diagrams, each with
// the modules / files behind its components (`scope`).
async function readFunctionalArtifact() {
  return JSON.parse(await fs.promises.readFile(path.join(dataRoot, 'diagrams', 'functional-architecture.children.json'), 'utf8'));
}

// Which nodes / edges of a 2D view are red, by the ids that view's DOM carries.
async function tintForView(name) {
  let overlays = driftEngine.getOverlays();
  if (name === 'functional-architecture' || name === 'file-tree') {
    try {
      const galaxy = JSON.parse(await fs.promises.readFile(path.join(dataRoot, 'diagrams', 'galaxy-3d.json'), 'utf8'));
      overlays = overlayGalaxyCycles(overlays, galaxy, index.graph);
    } catch { /* keep the ordinary drift tint when no galaxy data is available */ }
  }
  if (name === 'functional-architecture') {
    try {
      const artifact = await readFunctionalArtifact();
      const diagram = JSON.parse(await fs.promises.readFile(path.join(dataRoot, 'diagrams', 'functional-architecture.json'), 'utf8'));
      return tintForScope(artifact.rootScope, index.graph, overlays, diagram);
    } catch { return emptyTint(); }
  }
  if (name === 'file-tree' || name === 'local-sequence') {
    try {
      const diagram = JSON.parse(await fs.promises.readFile(path.join(dataRoot, 'diagrams', name + '.json'), 'utf8'));
      return name === 'file-tree' ? tintForTree(diagram, overlays) : tintForDiagram(diagram, overlays);
    } catch { return emptyTint(); }
  }
  return emptyTint();
}

// AI module classifications (features.json) feed every functional view. Re-render only when they changed.
async function syncClassifiedFeatures() {
  try {
    const classified = index.setClassifiedFeatures(workspaceStore.readFeatures());
    const ideal = index.setIdealPlans([...(await authored.idealPlans()), ...workspaceStore.readIdealFiles()]);
    if (ideal) publishEvent('ideal', {});
    if (classified || ideal) await index.update([], {});
  } catch (error) {
    console.error(`Classified feature sync failed: ${error.stack || error}`);
  }
}
async function evaluateDrift({ turn = null, touchedFiles = [] } = {}) {
  try {
    const extraRules = workspaceStore.readRules();
    const reports = await authored.compareAllPlans(index.graph, index.state?.treeFiles || [], { extraRules });
    return driftEngine.evaluate({
      reports,
      graph: index.graph,
      treeFiles: index.state?.treeFiles || [],
      turn,
      touchedFiles,
    });
  } catch (error) {
    console.error(`Drift evaluation failed: ${error.stack || error}`);
    return { overlays: driftEngine.getOverlays(), newlyAlerted: [], newlyResolved: [], changed: false };
  }
}
const celesketchService = new CelesketchWorkspaceService({ dataRoot });
const readRequestBody = req => new Promise((resolve, reject) => {
  let body = '';
  req.setEncoding('utf8');
  req.on('data', chunk => { body += chunk; if (body.length > 2_000_000) reject(new Error('Request body too large')); });
  req.on('end', () => resolve(body));
  req.on('error', reject);
});

function isLocalOriginOrAllowed(origin) {
  if (!origin) return true;
  const allowed = new Set([
    'http://127.0.0.1:' + port,
    'http://localhost:' + port,
    ...(host !== '127.0.0.1' && host !== 'localhost' && host !== '0.0.0.0' ? ['http://' + host + ':' + port] : []),
  ]);
  if (activeUiPort > 0) {
    allowed.add('http://127.0.0.1:' + activeUiPort);
    allowed.add('http://localhost:' + activeUiPort);
    if (host !== '127.0.0.1' && host !== 'localhost' && host !== '0.0.0.0') {
      allowed.add('http://' + host + ':' + activeUiPort);
    }
  }
  if (allowed.has(origin)) return true;
  if (host === '0.0.0.0') {
    try {
      const parsed = new URL(origin);
      const originPort = Number(parsed.port || (parsed.protocol === 'https:' ? 443 : 80));
      return originPort === port || (activeUiPort > 0 && originPort === activeUiPort);
    } catch { return false; }
  }
  return false;
}

function localRequestAllowed(req) {
  const reqHost = String(req.headers.host || '');
  if (host === '0.0.0.0') {
    if (!reqHost.endsWith(':' + port) && reqHost !== '127.0.0.1' && reqHost !== 'localhost') return false;
  } else {
    const allowedHosts = new Set([
      '127.0.0.1:' + port,
      'localhost:' + port,
      ...(host !== '127.0.0.1' && host !== 'localhost' ? [host + ':' + port] : []),
    ]);
    if (!allowedHosts.has(reqHost)) return false;
  }
  return isLocalOriginOrAllowed(req.headers.origin);
}

function resolveCurrentTurnContext() {
  if (!turnCoordinator) return null;
  const active = [...turnCoordinator.activeTurns.values()];
  if (active.length === 1) {
    const item = active[0];
    return {
      turnId: item.turnId,
      windowId: item.windowId,
      ...(item.sessionId ? { sessionId: item.sessionId } : {}),
      ...(item.agent ? { agent: item.agent } : {}),
      ...(item.summary ? { summary: item.summary } : {}),
      ...(item.startedAt ? { startedAt: item.startedAt } : {}),
    };
  }
  return null;
}

const index = new IncrementalIndex({
  projectRoot: sourceRoot,
  dataRoot,
  flowFile,
  enabledViews,
  history: diagramHistory,
  ai: aiOptions,
  evidenceLinkMode,
  async onUpdate(result) {
    if (result.rendered?.includes('celesketch-3d')) {
      const summary = result.changed?.length
        ? `Updated ${result.changed.length} source file${result.changed.length === 1 ? '' : 's'}`
        : 'Synced live code graph';
      celesketchService.syncWorkspaceFromDisk(summary);
    }
    for (const client of clients) client.write(`event: update\ndata: ${JSON.stringify(result)}\n\n`);
    console.log(JSON.stringify({ event: 'update', changedCount: result.changed.length, treeAddedCount: result.treeAdded?.length || 0, treeDeletedCount: result.treeDeleted?.length || 0, rendered: result.rendered, changeSet: result.changeSet, turn: result.turn || null, counters: result.counters, files: result.files, projectFiles: result.projectFiles, indexMode: result.indexMode, sourceCandidates: result.sourceCandidates, pathCandidates: result.pathCandidates, settingsChanged: result.settingsChanged, noop: result.noop }));
    try { await authored.refreshTracked(index.graph, new Set([...result.changed, ...result.relinked]), result.changeSet, { turn: result.turn || null }); }
    catch (error) {
      const details = Array.isArray(error?.errors) ? ' [' + error.errors.map(e => e.message).join('; ') + ']' : '';
      console.error(`Tracked diagram refresh failed: ${error.stack || error}${details}`);
    }
    await evaluateDrift({ turn: result.turn || null, touchedFiles: [...(result.changed || []), ...(result.relinked || [])] });
    watchlistStore.evaluateImpact({
      changedFiles: [...(result.changed || []), ...(result.relinked || [])],
      graph: index.graph,
      turn: result.turn || null,
    });
    const explanation = await refreshExplanation();
    if (explanation) publishEvent('explain', { oneLiner: explanation.oneLiner, summary: explanation.summary });
  },
});

const viewFocusAdvisor = new ViewFocusAdvisor({
  projectRoot: sourceRoot,
  onRecommendation: recommendation => publishEvent('view-focus', recommendation),
});

let turnCoordinator = new TurnCoordinator({
  dataRoot,
  projectRoot: sourceRoot,
  syncMode: args.includes('--sync-mode') || args.some(a => a.startsWith('--sync-mode=')) || process.env.ARCHIFY_SYNC_MODE ? initialSyncMode : undefined,
  async onFlush({ paths, fullReconcile, flowChanged, turn }) {
    return index.update(paths, { reconcile: fullReconcile, flowChanged, force: true, turn });
  },
  onStateChange(state) {
    publishEvent('turn', state);
    if (aiWindowsMonitor) {
      aiWindowsMonitor.collect().then(snapshot => publishEvent('session-activity', snapshot)).catch(() => {});
    }
  },
});

const aiWindowsMonitor = new AiWindowsMonitor({
  projectRoot: sourceRoot,
  sessionActivityStore: sessionActivity,
  turnCoordinator,
});
const autoTurnDetector = new AutoTurnDetector({
  turnCoordinator,
  onAutoCommit: info => publishEvent('auto-turn', info),
});

const WEB_MEDIA_ROOT = path.join(APP_ROOT, 'frontends/web/media');
const MEDIA_MIME = {
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
};

async function serveMediaAsset(pathname, req, res) {
  const rel = pathname.slice('/media/'.length);
  if (!rel || rel.includes('..') || rel.includes('\\')) {
    res.writeHead(400); res.end('Invalid media path'); return;
  }
  const target = path.resolve(WEB_MEDIA_ROOT, rel);
  if (!target.startsWith(WEB_MEDIA_ROOT + path.sep)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  try {
    const data = await fs.promises.readFile(target);
    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MEDIA_MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'public, max-age=3600',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch {
    res.writeHead(404); res.end('Media not found');
  }
}

function aiWindows3dHtml() {
  return fs.readFileSync(path.join(APP_ROOT, 'frontends/web/views/ai-windows-3d.html'), 'utf8');
}

function webClientScriptJs() {
  return fs.readFileSync(path.join(APP_ROOT, 'frontends/web/connection/archify-client.js'), 'utf8');
}

function dashboardHtml() {
  return fs.readFileSync(path.join(APP_ROOT, 'frontends/web/pages/dashboard.html'), 'utf8');
}

function historyPageHtml() {
  return fs.readFileSync(path.join(APP_ROOT, 'frontends/web/pages/history.html'), 'utf8');
}

async function renderHistorySnapshot(eventId, diagramId, side, search = '') {
  const event = diagramHistory.read(eventId);
  const chart = event?.diagrams.find(item => item.id === diagramId);
  let diagram = diagramHistory.snapshot(eventId, diagramId, side);
  if (!chart || !diagram) return null;
  const highlight = new URLSearchParams(search).get('highlight') === '1';
  let markedChanges = 0;
  if (highlight) {
    diagram = structuredClone(diagram);
    const properties = { '组件': 'components', '连接': 'connections', '节点': 'nodes', '边': 'edges', '参与者': 'participants', '消息': 'messages', '步骤': 'steps' };
    const keyOf = item => item?.path != null ? String(item.path)
      : chart.type === 'sequence' && diagram.messages?.includes(item)
        ? JSON.stringify([item?.from, item?.to, item?.label, item?.variant || 'default'])
        : item?.id != null ? String(item.id) : item?.name != null ? String(item.name)
          : item?.label != null ? String(item.label) : null;
    for (const change of chart.diff || []) {
      const property = properties[change.collection];
      if (!property || !Array.isArray(diagram[property])) continue;
      const pairs = side === 'before'
        ? [...(change.removed || []).map(item => [item.key, 'removed']), ...(change.modified || []).map(item => [item.key, 'modified'])]
        : [...(change.added || []).map(item => [item.key, 'added']), ...(change.modified || []).map(item => [item.key, 'modified'])];
      const states = new Map(pairs), occurrences = new Map();
      diagram[property] = diagram[property].map(item => {
        const base = keyOf(item), occurrence = occurrences.get(base) || 0;
        occurrences.set(base, occurrence + 1);
        const state = states.get(occurrence ? base + '#' + occurrence : base);
        if (!state) return item;
        markedChanges++;
        return { ...item, change: state };
      });
    }
  }
  const empty = emptyView(chart.type, diagram);
  let html;
  if (empty) html = empty;
  else if (chart.type === 'custom-3d') html = await build3dHtml(diagram);
  else if (chart.type === 'galaxy-3d' || chart.id === 'galaxy-3d') html = await buildGalaxy3dHtml(diagram);
  else if (chart.type === 'celesketch-3d' || chart.id === 'celesketch-3d') html = await buildCelesketch3dHtml(diagram, { mode: 'snapshot' });
  else {
  if (!/^(?:architecture|workflow|sequence|dataflow|lifecycle|erd|class|tree|timeline|waterfall)$/.test(chart.type)) return null;
  const renderer = path.join(APP_ROOT, 'vendor/archify/renderers', chart.type, 'render-' + chart.type + '.mjs');
  if (!fs.existsSync(renderer)) return null;
  const stage = await fs.promises.mkdtemp(path.join(dataRoot, '.history-render-'));
  try {
    const input = path.join(stage, 'diagram.json');
    const output = path.join(stage, 'diagram.html');
    await fs.promises.writeFile(input, JSON.stringify(diagram, null, 2) + '\n');
    await new Promise((resolve, reject) => {
      const child = spawn(process.env.ARCHIFY_NODE || process.execPath, [renderer, input, output], {
        cwd: APP_ROOT, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'],
      });
      let stderr = '';
      child.stderr.on('data', chunk => { stderr += chunk.toString(); });
      child.once('error', reject);
      child.once('close', code => code === 0 ? resolve() : reject(new Error('Historical diagram renderer failed (' + code + '): ' + stderr.trim())));
    });
    html = await fs.promises.readFile(output, 'utf8');
  } finally { await fs.promises.rm(stage, { recursive: true, force: true }); }
  }
  if (highlight && markedChanges && html) {
    const banner = '<div style="position:fixed;z-index:2147483647;top:10px;right:12px;padding:7px 11px;border:1px solid #6385b2;border-radius:9px;background:#101c2eef;color:#e8effa;font:12px system-ui;box-shadow:0 4px 18px #0005">本版本标出 ' + markedChanges + ' 个变化结构</div>';
    html = html.replace(/<body\b[^>]*>/i, match => match + banner);
  }
  return html;
}

function reviewPageHtml() {
  return fs.readFileSync(path.join(APP_ROOT, 'frontends/web/pages/reviews.html'), 'utf8');
}

function decorateBlueprintReport(report) {
  const missingConnections = (report.connections || []).filter(conn => conn.status === 'missing-link').length;
  const missingItems = (report.items || []).filter(item => item.status === 'planned');
  return {
    ...report,
    id: report.blueprintId,
    coverageRatio: report.summary?.coverageRatio ?? 0,
    implemented: report.summary?.implementedCount ?? 0,
    partial: report.summary?.partialCount ?? 0,
    planned: report.summary?.plannedCount ?? 0,
    verifiedConnections: report.summary?.verifiedConnections ?? 0,
    missingConnections,
    missingItems,
    summary: {
      ...report.summary,
      missingConnections,
    },
  };
}

function isTokenAuthorized(req, url) {
  if (!authToken) return true;
  const authHeader = String(req.headers.authorization || '').trim();
  if (authHeader.toLowerCase().startsWith('bearer ') && authHeader.slice(7).trim() === authToken) return true;
  const customHeader = String(req.headers['x-archify-token'] || '').trim();
  if (customHeader === authToken) return true;
  const queryToken = url?.searchParams?.get('token');
  if (queryToken === authToken) return true;
  return false;
}

function startServer(onShutdown = () => {}) {
  const server = http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Last-Event-Id, Authorization, X-Archify-Token');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    const url = new URL(req.url, 'http://localhost');
    if (authToken && (url.pathname.startsWith('/api/') || url.pathname === '/events') && !isTokenAuthorized(req, url)) {
      res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Unauthorized: valid auth token required' }));
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD' && !localRequestAllowed(req) && !(authToken && isTokenAuthorized(req, url))) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Request must come from the local Archify dashboard or MCP client' }));
      return;
    }
    if (await serveCelesketchStaticAsset(url.pathname, req, res, resolveCelesketchDistDir())) {
      return;
    }
    if (url.pathname.startsWith('/media/')) {
      await serveMediaAsset(url.pathname, req, res);
      return;
    }
    const apiBaseUrl = `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${port}`;
    if (await celesketchService.handleApiRequest(req, res, { url, readBody: readRequestBody, baseUrl: apiBaseUrl })) {
      return;
    }
    if (url.pathname === '/connection/archify-client.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(webClientScriptJs());
      return;
    }
    if (url.pathname === '/reviews') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(reviewPageHtml());
      return;
    }
    if (url.pathname === '/history' || url.pathname === '/replay') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(historyPageHtml());
      return;
    }
    if (url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({
        role: 'backend',
        projectRoot: index.root,
        dataRoot,
        flowFile,
        host,
        port,
        uiPort: activeUiPort,
        syncMode: turnCoordinator.syncMode,
        authRequired: Boolean(authToken),
        ready: Boolean(index.state?.initialized),
        pid: process.pid,
      }));
      return;
    }
    if (url.pathname === '/api/status') {
      const state = index.state;
      const pendingSemanticReviews = await authored.pendingReviewCount();
      const pendingPlanProposals = await authored.pendingPlanProposalCount();
      const driftOverlays = driftEngine.getOverlays();
      const lastUpdate = state?.lastUpdate;
      const turnStatus = turnCoordinator.status();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({
        projectRoot: index.root,
        flowFile,
        host,
        port,
        uiPort: activeUiPort,
        syncMode: turnStatus.syncMode,
        turnStatus,
        ready: Boolean(state?.initialized),
        files: index.graph?.files.size || 0,
        projectFiles: state?.treeFiles.length || 0,
        counters: state?.counters || { parsedFiles: 0, renderedViews: 0, tokenCalls: 0 },
        lastUpdate: lastUpdate ? {
          at: lastUpdate.at,
          indexMode: lastUpdate.indexMode,
          changed: (lastUpdate.changed || []).slice(0, 20),
          changedCount: (lastUpdate.changed || []).length,
          truncatedChanged: Math.max(0, (lastUpdate.changed || []).length - 20),
          sourceReads: lastUpdate.sourceReads || 0,
          parsedCount: (lastUpdate.parsed || []).length,
          pathCandidates: lastUpdate.pathCandidates || 0,
          sourceCandidates: lastUpdate.sourceCandidates || 0,
          rendered: lastUpdate.rendered || [],
          changeSetId: lastUpdate.changeSet?.id || null,
          turn: lastUpdate.turn || null,
        } : null,
        pendingSemanticReviews,
        pendingPlanProposals,
        workspace: workspaceStore.summary(),
        // Computed here when the first update has not produced one yet, so the dashboard never waits on it.
        oneLiner: (latestExplanation || (index.graph ? await refreshExplanation() : null))?.oneLiner || null,
        driftSummary: driftOverlays.summary,
        driftAlerts: driftOverlays.activeAlerts,
        activeWatches: watchlistStore.contextSummary(index.graph, driftOverlays),
        featureCoverage: index.featureCoverage(),
        views: Object.keys(state?.views || {}),
        enabledViews: state?.enabledViews || VIEW_NAMES,
        ai: index.aiStatus(),
        functionalStats: state?.functionalStats || null,
      }));
      return;
    }
    if (url.pathname === '/api/understanding') {
      if (req.method === 'POST') {
        try {
          const payload = JSON.parse(await readRequestBody(req) || '{}');
          const summary = await index.refreshAi({ force: Boolean(payload.force), trigger: 'api' });
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ summary, status: index.aiStatus() }));
        } catch (error) {
          res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: error.message }));
        }
        return;
      }
      const status = index.aiStatus();
      const records = index.ai ? Object.values(index.ai.load().modules) : [];
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ...status, records }));
      return;
    }
    if (url.pathname === '/api/catalog') {
      const userDiagrams = await authored.list();
      const enabledViews = index.state?.enabledViews || VIEW_NAMES;
      const driftOverlays = driftEngine.getOverlays();
      const watchItems = watchlistStore.contextSummary(index.graph, driftOverlays);
      const titles = { 'dependency-3d': '整体代码 3D 依赖图', 'galaxy-3d': '功能-代码混合星云 3D', 'celesketch-3d': '空间架构工作台 3D', 'ai-windows-3d': 'AI 对话窗口 3D', 'functional-architecture': '功能架构图', 'file-tree': '源码目录概览', 'local-sequence': '局部时序图' };
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({
        diagrams: [
          ...VIEW_NAMES.flatMap(id => [
            ...(enabledViews.includes(id) ? [{ id, title: titles[id], type: id }] : []),
            ...(id === 'functional-architecture' ? [{ id: 'ideal-architecture', title: '理想架构图', type: 'ideal-architecture' }] : []),
          ]),
          { id: 'ai-windows-3d', title: titles['ai-windows-3d'], type: 'ai-windows-3d' },
          ...watchItems.map(w => ({
            id: 'watch:' + w.id,
            title: (w.driftState === 'red' ? '🔴 ' : w.driftState === 'light_red' ? '🩷 ' : '') + '关注 · ' + w.title,
            type: 'watch-focus',
            driftState: w.driftState,
          })),
          ...userDiagrams.filter(item => item.visible).map(item => ({ ...item, title: (item.status ? item.status + ' · ' : '') + item.title, id: 'custom:' + item.id })),
        ],
      }));
      return;
    }
    if (url.pathname === '/api/authored') {
      if (req.method === 'GET') {
        const items = await authored.list();
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ diagrams: items }));
        return;
      }
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'GET, POST' }); res.end(); return; }
      try {
        const payload = JSON.parse(await readRequestBody(req) || '{}');
        const activeTurn = payload.turn || resolveCurrentTurnContext();
        const result = await authored.publish(
          String(payload.id || ''),
          payload.diagram,
          payload.visible !== false,
          payload.mode || 'snapshot',
          payload.expectedDigest,
          {
            bindings: payload.bindings ?? null,
            reason: payload.reason || '',
            summary: payload.summary || '',
            proposedBy: payload.proposedBy || activeTurn?.agent || 'AI',
            historyContext: {
              ...(payload.pinned ? { pinned: true } : {}),
              ...(activeTurn ? { turn: activeTurn } : {}),
            },
          },
        );
        if (payload.mode === 'plan' && !result.pendingApproval) {
          await evaluateDrift({ turn: activeTurn });
        }
        res.writeHead(result.pendingApproval ? 202 : 201, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(result));
      } catch (error) {
        res.writeHead(error.message.startsWith('Diagram already exists') || error.message.startsWith('Diagram changed') ? 409 : 400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (url.pathname === '/api/blueprints/proposals') {
      if (req.method === 'GET') {
        const status = url.searchParams.get('status') || null;
        const proposals = await authored.listPlanProposals({ status });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ proposals, total: proposals.length, pending: proposals.filter(p => p.status === 'pending_approval').length }));
        return;
      }
      if (req.method === 'POST') {
        try {
          const payload = JSON.parse(await readRequestBody(req) || '{}');
          const activeTurn = payload.turn || resolveCurrentTurnContext();
          const result = await authored.proposePlanUpdate(String(payload.id || ''), payload.diagram, {
            visible: payload.visible !== false,
            expectedDigest: payload.expectedDigest,
            bindings: payload.bindings ?? null,
            reason: payload.reason || '',
            summary: payload.summary || '',
            proposedBy: payload.proposedBy || activeTurn?.agent || 'AI',
          });
          res.writeHead(result.pendingApproval ? 202 : 201, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(result));
        } catch (error) {
          res.writeHead(error.message.startsWith('Diagram already exists') || error.message.startsWith('Diagram changed') ? 409 : 400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: error.message }));
        }
        return;
      }
      res.writeHead(405, { Allow: 'GET, POST' });
      res.end();
      return;
    }
    const proposalDeltaRoute = /^\/api\/blueprints\/proposals\/(prop-[a-z0-9-]+)\/delta\.html$/.exec(url.pathname);
    if (proposalDeltaRoute) {
      if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); res.end(); return; }
      try {
        const rendered = await authored.renderPlanProposalDeltaHtml(proposalDeltaRoute[1]);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(rendered.html);
      } catch (error) {
        const status = /not found/i.test(error.message) ? 404 : 400;
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    const proposalDecisionRoute = /^\/api\/blueprints\/proposals\/(prop-[a-z0-9-]+)\/(approve|reject)$/.exec(url.pathname);
    if (proposalDecisionRoute) {
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); res.end(); return; }
      if (!req.headers.origin || !isLocalOriginOrAllowed(req.headers.origin)) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Blueprint updates must be confirmed by the user from the local workspace dashboard' }));
        return;
      }
      try {
        const payload = JSON.parse(await readRequestBody(req) || '{}');
        const [, proposalId, action] = proposalDecisionRoute;
        const result = action === 'approve'
          ? await authored.approvePlanProposal(proposalId, payload)
          : await authored.rejectPlanProposal(proposalId, payload);
        if (action === 'approve') await evaluateDrift();
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(result));
      } catch (error) {
        const status = /not found/i.test(error.message) ? 404 : /changed since|already/i.test(error.message) ? 409 : 400;
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (url.pathname === '/api/drift') {
      if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); res.end(); return; }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(driftEngine.getOverlays()));
      return;
    }
    if (url.pathname === '/api/drift/timeline') {
      if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); res.end(); return; }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ events: driftEngine.timeline({ limit: url.searchParams.get('limit') }) }));
      return;
    }
    if (url.pathname === '/api/drift/evaluate') {
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); res.end(); return; }
      const outcome = await evaluateDrift();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(outcome));
      return;
    }
    const driftTaskRoute = /^\/api\/drift\/(drift-[a-z0-9-]+)\/task$/.exec(url.pathname);
    if (driftTaskRoute) {
      if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); res.end(); return; }
      try {
        const overlays = driftEngine.getOverlays();
        const entry = (overlays.entries || []).find(item => item.id === driftTaskRoute[1]);
        if (!entry) {
          res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: 'Drift entry not found: ' + driftTaskRoute[1] }));
          return;
        }
        const handoff = buildDriftRemediationTask({
          driftEntry: entry,
          projectRoot: sourceRoot,
          graph: index.graph,
          branchSpec: workspaceStore.readBranchSpec(),
        });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(handoff));
      } catch (error) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    const driftActionRoute = /^\/api\/drift\/(drift-[a-z0-9-]+)\/(defer|undefer)$/.exec(url.pathname);
    if (driftActionRoute) {
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); res.end(); return; }
      try {
        const payload = JSON.parse(await readRequestBody(req) || '{}');
        const [, driftId, action] = driftActionRoute;
        const result = action === 'defer'
          ? driftEngine.defer(driftId, payload)
          : driftEngine.undefer(driftId);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(result));
      } catch (error) {
        const status = /not found/i.test(error.message) ? 404 : 400;
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (url.pathname === '/api/workspace') {
      if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); res.end(); return; }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({
        ...workspaceStore.summary(),
        spec: workspaceStore.readBranchSpec(),
        recentAgentRuns: workspaceStore.listAgentRuns(10),
      }));
      return;
    }
    if (url.pathname === '/api/workspace/spec') {
      if (req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(workspaceStore.readBranchSpec()));
        return;
      }
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'GET, POST' }); res.end(); return; }
      try {
        const payload = JSON.parse(await readRequestBody(req) || '{}');
        const spec = workspaceStore.writeBranchSpec(String(payload.markdown ?? payload.raw ?? ''));
        await evaluateDrift();
        publishEvent('workspace', workspaceStore.summary());
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ spec, workspace: workspaceStore.summary() }));
      } catch (error) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (url.pathname === '/api/workspace/rules') {
      if (req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(workspaceStore.readRules()));
        return;
      }
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'GET, POST' }); res.end(); return; }
      try {
        const payload = JSON.parse(await readRequestBody(req) || '{}');
        const rules = workspaceStore.writeRules(payload);
        await evaluateDrift();
        publishEvent('workspace', workspaceStore.summary());
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ rules, drift: driftEngine.getOverlays() }));
      } catch (error) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (url.pathname === '/api/workspace/agent-runs') {
      if (req.method === 'GET') {
        const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') || 20)));
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ runs: workspaceStore.listAgentRuns(limit) }));
        return;
      }
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'GET, POST' }); res.end(); return; }
      try {
        const payload = JSON.parse(await readRequestBody(req) || '{}');
        const saved = workspaceStore.recordAgentRun(payload);
        res.writeHead(201, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(saved));
      } catch (error) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (url.pathname === '/api/blueprints/alignment') {
      if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); res.end(); return; }
      try {
        const requestedId = (url.searchParams.get('id') || '').trim();
        const treeFiles = index.state?.treeFiles || [];
        const extraRules = workspaceStore.readRules();
        if (requestedId) {
          const report = decorateBlueprintReport(await authored.comparePlan(requestedId, index.graph, treeFiles, { extraRules }));
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({
            blueprint: report,
            blueprints: [report],
            unplannedLiveModules: report.unplannedModules,
            drift: driftEngine.getOverlays(),
          }));
          return;
        }
        const rawReports = await authored.compareAllPlans(index.graph, treeFiles, { extraRules });
        const blueprints = rawReports.map(decorateBlueprintReport);
        const coveredAcrossAll = new Set();
        for (const bp of blueprints) {
          for (const item of bp.items || []) {
            for (const mod of item.matchedModules || []) coveredAcrossAll.add(mod);
          }
        }
        const unplannedLiveModules = blueprints.length && index.graph?.modules instanceof Map
          ? [...index.graph.modules.values()]
            .filter(mod => !coveredAcrossAll.has(mod.id))
            .sort((a, b) => a.id.localeCompare(b.id))
          : [];
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({
          total: blueprints.length,
          blueprints,
          unplannedLiveModules,
        }));
      } catch (error) {
        const status = /not found/i.test(error.message) ? 404 : 400;
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (url.pathname === '/api/turns') {
      if (req.method === 'GET') {
        const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 50)));
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ status: turnCoordinator.status(), recentTurns: turnCoordinator.recentTurns(limit) }));
        return;
      }
      if (req.method === 'POST') {
        try {
          const payload = JSON.parse(await readRequestBody(req) || '{}');
          const nextMode = payload.syncMode || payload.mode;
          const status = turnCoordinator.setSyncMode(String(nextMode || ''));
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ status }));
        } catch (error) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: error.message }));
        }
        return;
      }
      res.writeHead(405, { Allow: 'GET, POST' });
      res.end();
      return;
    }
    if (url.pathname === '/api/turns/mode' || url.pathname === '/api/sync-mode') {
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); res.end(); return; }
      try {
        const payload = JSON.parse(await readRequestBody(req) || '{}');
        const status = turnCoordinator.setSyncMode(String(payload.syncMode || payload.mode || ''));
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ status }));
      } catch (error) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (url.pathname === '/api/explainers') {
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); res.end(); return; }
      try {
        const payload = JSON.parse(await readRequestBody(req) || '{}');
        const result = await authored.publishExplainer(
          String(payload.id || ''),
          payload.markdown !== undefined ? payload.markdown : payload.diagram,
          {
            visible: payload.visible !== false,
            title: payload.title || '',
            expectedDigest: payload.expectedDigest,
            repoRoot: sourceRoot,
          },
        );
        res.writeHead(201, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(result));
      } catch (error) {
        res.writeHead(error.message.startsWith('Diagram already exists') || error.message.startsWith('Diagram changed') ? 409 : 400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (url.pathname === '/api/explain/question') {
      if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); res.end(); return; }
      try {
        const entry = url.searchParams.get('entry') || '';
        const symbol = url.searchParams.get('symbol') || null;
        const orientation = buildEntryQuestion({
          entry,
          symbol,
          projectRoot: sourceRoot,
          graph: index.graph,
        });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(orientation));
      } catch (error) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (url.pathname === '/api/explain') {
      if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); res.end(); return; }
      try {
        const target = url.searchParams.get('target') || null;
        const explanation = target
          ? await explainArchitecture({
            graph: index.graph,
            driftOverlays: driftEngine.getOverlays(),
            branchSpec: workspaceStore.readBranchSpec(),
            target,
          })
          : (latestExplanation || await refreshExplanation());
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(explanation));
      } catch (error) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (url.pathname === '/api/workbench') {
      if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); res.end(); return; }
      const clientId = url.searchParams.get('clientId') || 'default';
      const userDiagrams = await authored.list();
      const enabled = index.state?.enabledViews || VIEW_NAMES;
      const titles = { 'dependency-3d': '整体代码 3D 依赖图', 'galaxy-3d': '功能-代码混合星云 3D', 'celesketch-3d': '空间架构工作台 3D', 'ai-windows-3d': 'AI 对话窗口 3D', 'functional-architecture': '功能架构图', 'file-tree': '源码目录概览', 'local-sequence': '局部时序图' };
      const catalog = [
        ...VIEW_NAMES.filter(id => enabled.includes(id)).map(id => ({ id, title: titles[id], type: id })),
        { id: 'ai-windows-3d', title: titles['ai-windows-3d'], type: 'ai-windows-3d' },
        ...userDiagrams.filter(item => item.visible).map(item => ({ id: 'custom:' + item.id, title: item.title, type: item.type })),
      ];
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(workbenchStore.getState(clientId, catalog)));
      return;
    }
    if (url.pathname === '/api/workbench/slots') {
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); res.end(); return; }
      try {
        const payload = JSON.parse(await readRequestBody(req) || '{}');
        const clientId = payload.clientId || url.searchParams.get('clientId') || 'default';
        const slot = workbenchStore.placeSlot(clientId, payload);
        res.writeHead(201, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ slot, state: workbenchStore.getState(clientId) }));
      } catch (error) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    const workbenchSlotRoute = /^\/api\/workbench\/slots\/([a-z0-9][a-z0-9-]{0,63})(?:\/(freeze|unfreeze))?$/.exec(url.pathname);
    if (workbenchSlotRoute) {
      const [, slotId, subAction] = workbenchSlotRoute;
      try {
        if (subAction === 'freeze' || subAction === 'unfreeze') {
          if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); res.end(); return; }
          const payload = JSON.parse(await readRequestBody(req) || '{}');
          const clientId = payload.clientId || url.searchParams.get('clientId') || 'default';
          const slot = subAction === 'freeze'
            ? workbenchStore.freezeSlot(clientId, slotId, payload)
            : workbenchStore.unfreezeSlot(clientId, slotId);
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ slot }));
          return;
        }
        if (req.method === 'PUT') {
          const payload = JSON.parse(await readRequestBody(req) || '{}');
          const clientId = payload.clientId || url.searchParams.get('clientId') || 'default';
          const slot = workbenchStore.moveSlot(clientId, slotId, payload);
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ slot }));
          return;
        }
        if (req.method === 'DELETE') {
          const clientId = url.searchParams.get('clientId') || 'default';
          const removed = workbenchStore.removeSlot(clientId, slotId);
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(removed));
          return;
        }
        res.writeHead(405, { Allow: 'PUT, DELETE' });
        res.end();
      } catch (error) {
        const status = /not found/i.test(error.message) ? 404 : 400;
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (url.pathname === '/api/incremental-scope') {
      if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); res.end(); return; }
      try {
        const changedFiles = index.state?.lastUpdate?.changed || [];
        const scope = await buildIncrementalScope({
          graph: index.graph,
          workspaceStore,
          authored,
          driftEngine,
          watchlistStore,
          changedFiles,
          flowFeatures: index.flow?.features || [],
        });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(scope));
      } catch (error) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    // Which box of the ideal architecture owns which modules (Archify's mapping), and which modules no box owns.
    if (url.pathname === '/api/ideal' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      const result = { plans: index.idealMapping() };
      if (url.searchParams.get('details') === '1' && result.plans.length) {
        const { byModule } = driftEngine.getOverlays();
        result.modules = Object.fromEntries([...index.graph.modules.keys()].map(id => [id, {
          drill: moduleChildName(id), drift: byModule[id]?.visualState || 'none',
        }]));
      }
      res.end(JSON.stringify(result));
      return;
    }
    if (url.pathname === '/api/workspace/features') {
      if (req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ features: workspaceStore.readFeatures() }));
        return;
      }
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'GET, POST' }); res.end(); return; }
      try {
        const payload = JSON.parse(await readRequestBody(req) || '{}');
        const saved = workspaceStore.upsertFeature(payload);
        await syncClassifiedFeatures();
        publishEvent('workspace', workspaceStore.summary());
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(saved));
      } catch (error) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    const watchDiagramJsonRoute = /^\/api\/watches\/([a-z0-9][a-z0-9-]{0,63})\/diagram\.json$/.exec(url.pathname);
    if (watchDiagramJsonRoute) {
      if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); res.end(); return; }
      const watch = watchlistStore.list().find(w => w.id === watchDiagramJsonRoute[1]);
      if (!watch) { res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ error: 'Watch not found' })); return; }
      const diagram = buildWatchFocusDiagram(watch, index.graph, driftEngine.getOverlays());
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(diagram));
      return;
    }
    const watchViewHtmlRoute = /^\/view\/watch\/([a-z0-9][a-z0-9-]{0,63})\.html$/.exec(url.pathname);
    if (watchViewHtmlRoute) {
      const watch = watchlistStore.list().find(w => w.id === watchViewHtmlRoute[1]);
      if (!watch) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('关注视图不存在或已撤销'); return; }
      try {
        const overlays = driftEngine.getOverlays();
        const diagram = buildWatchFocusDiagram(watch, index.graph, overlays);
        const cleanForRenderer = {
          schema_version: 1,
          diagram_type: 'architecture',
          meta: {
            title: diagram.meta.title,
            subtitle: diagram.meta.subtitle,
            output: 'watch.html',
          },
          layout: diagram.layout,
          components: diagram.components.map(({ id, type, label, sublabel }) => ({ id, type, label, sublabel })),
          connections: diagram.connections.map(({ id, from, to, label }) => ({ id, from, to, label })),
        };
        const renderer = path.join(APP_ROOT, 'vendor/archify/renderers/architecture/render-architecture.mjs');
        const stage = await fs.promises.mkdtemp(path.join(dataRoot, '.watch-render-'));
        try {
          const input = path.join(stage, 'watch.architecture.json');
          const output = path.join(stage, 'watch.html');
          await fs.promises.writeFile(input, JSON.stringify(cleanForRenderer, null, 2) + '\n');
          await new Promise((resolve, reject) => {
            const child = spawn(process.env.ARCHIFY_NODE || process.execPath, [renderer, input, output], {
              cwd: APP_ROOT, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'],
            });
            let stderr = '';
            child.stderr.on('data', c => { stderr += c.toString(); });
            child.once('error', reject);
            child.once('close', code => code === 0 ? resolve() : reject(new Error(stderr.trim() || 'renderer failed')));
          });
          const html = await fs.promises.readFile(output, 'utf8');
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(injectDriftOverlayIntoHtml(html, overlays, tintForDiagram(diagram, overlays)));
        } finally {
          await fs.promises.rm(stage, { recursive: true, force: true });
        }
      } catch (error) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('无法渲染关注逻辑图：' + error.message);
      }
      return;
    }
    if (url.pathname === '/api/watches') {
      if (req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({
          watches: watchlistStore.list(),
          context: watchlistStore.contextSummary(index.graph),
        }));
        return;
      }
      if (req.method === 'POST') {
        try {
          const payload = JSON.parse(await readRequestBody(req) || '{}');
          const watch = watchlistStore.subscribe(payload);
          res.writeHead(201, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ watch, watches: watchlistStore.list() }));
        } catch (error) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: error.message }));
        }
        return;
      }
      res.writeHead(405, { Allow: 'GET, POST' });
      res.end();
      return;
    }
    const watchItemRoute = /^\/api\/watches\/([a-z0-9][a-z0-9-]{0,63})$/.exec(url.pathname);
    if (watchItemRoute) {
      if (req.method !== 'DELETE') { res.writeHead(405, { Allow: 'DELETE' }); res.end(); return; }
      try {
        const result = watchlistStore.unsubscribe(watchItemRoute[1]);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(result));
      } catch (error) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (url.pathname === '/api/hooks/turn') {
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); res.end(); return; }
      try {
        const payload = JSON.parse(await readRequestBody(req) || '{}');
        const outcome = await autoTurnDetector.handleHook(payload, {
          driftEngine,
          watchlistStore,
          workspaceStore,
          graph: index.graph,
        });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(outcome));
      } catch (error) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (url.pathname === '/api/turns/begin') {
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); res.end(); return; }
      try {
        const payload = JSON.parse(await readRequestBody(req) || '{}');
        const turn = turnCoordinator.startTurn(payload);
        const driftOverlays = driftEngine.getOverlays();
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
          turn,
          status: turnCoordinator.status(),
          driftAlerts: driftOverlays.activeAlerts,
          activeWatches: watchlistStore.contextSummary(index.graph),
        }));
      } catch (error) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (url.pathname === '/api/turns/end') {
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); res.end(); return; }
      try {
        const payload = JSON.parse(await readRequestBody(req) || '{}');
        const outcome = await turnCoordinator.endTurn(payload);
        const driftOverlays = driftEngine.getOverlays();
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
          ...outcome,
          status: turnCoordinator.status(),
          driftSummary: driftOverlays.summary,
          driftAlerts: driftOverlays.activeAlerts,
          activeWatches: watchlistStore.contextSummary(index.graph),
        }));
      } catch (error) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (url.pathname === '/api/turns/commit') {
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); res.end(); return; }
      try {
        const payload = JSON.parse(await readRequestBody(req) || '{}');
        const outcome = await turnCoordinator.commitTurn(payload);
        const driftOverlays = driftEngine.getOverlays();
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
          ...outcome,
          status: turnCoordinator.status(),
          driftSummary: driftOverlays.summary,
          driftAlerts: driftOverlays.activeAlerts,
          activeWatches: watchlistStore.contextSummary(index.graph),
        }));
      } catch (error) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (url.pathname === '/api/turns/flush') {
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); res.end(); return; }
      try {
        const payload = JSON.parse(await readRequestBody(req) || '{}');
        const outcome = await turnCoordinator.flushManual(payload);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(outcome));
      } catch (error) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (url.pathname === '/api/reviews') {
      if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); res.end(); return; }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({
        reviews: await authored.pendingReviews(10),
        total: await authored.pendingReviewCount(),
        featureCoverage: index.featureCoverage(),
      }));
      return;
    }
    if (url.pathname === '/api/history') {
      if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); res.end(); return; }
      const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit') || 50)));
      const after = url.searchParams.has('after') ? Number(url.searchParams.get('after')) : null;
      const includeBaseline = url.searchParams.get('includeBaseline') === '1' || url.searchParams.get('includeBaseline') === 'true';
      const events = (after === null ? diagramHistory.list(limit) : diagramHistory.since(after, limit))
        .map(event => ({ ...event, sessionActivities: sessionActivity.forHistoryEvent(event), drift: driftEngine.stateAt(event.at) }));
      const baseline = includeBaseline ? diagramHistory.readBaseline() : undefined;
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      const historyIndex = diagramHistory.index();
      res.end(JSON.stringify({
        events,
        ...(includeBaseline ? { baseline } : {}),
        total: events.length,
        retained: historyIndex.events.length,
        cursor: historyIndex.cursor,
      }));
      return;
    }
    if (url.pathname === '/api/session-activity') {
      if (req.method === 'GET') {
        try {
          const forceWorkspace = url.searchParams.get('refresh') === '1' || url.searchParams.get('refresh') === 'true';
          const snapshot = await aiWindowsMonitor.collect({ forceWorkspace });
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify(snapshot));
        } catch (error) {
          res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: error.message }));
        }
        return;
      }
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'GET, POST' }); res.end(); return; }
      try {
        const payload = JSON.parse(await readRequestBody(req) || '{}');
        const stored = sessionActivity.upsert(payload.sessions);
        const snapshot = await aiWindowsMonitor.collect();
        publishEvent('session-activity', { stored, ...snapshot });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ stored, accepted: true }));
      } catch (error) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (url.pathname === '/api/view-focus') {
      if (req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({
          ...viewFocusAdvisor.status(),
          moduleIds: [...index.graph.modules.keys()].sort(),
        }));
        return;
      }
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'GET, POST' }); res.end(); return; }
      try {
        const payload = JSON.parse(await readRequestBody(req) || '{}');
        const recommendation = await viewFocusAdvisor.recommend({ context: payload, graph: index.graph });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ recommendation }));
      } catch (error) {
        const status = /Ollama|fetch failed|timed out|timeout|ECONNREFUSED|ENOTFOUND/i.test(error.message) ? 503 : 400;
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ error: error.message, provider: 'ollama' }));
      }
      return;
    }
    const historyEventRoute = /^\/api\/history\/(baseline|history-[a-z0-9-]{1,64})$/.exec(url.pathname);
    if (historyEventRoute) {
      if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); res.end(); return; }
      const event = diagramHistory.read(historyEventRoute[1]);
      if (event && event.id !== 'baseline') { event.sessionActivities = sessionActivity.forHistoryEvent(event); event.drift = driftEngine.stateAt(event.at); }
      res.writeHead(event ? 200 : 404, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(event || { error: 'History entry not found' }));
      return;
    }
    const historicalViewRoute = /^\/history\/view\/(baseline|history-[a-z0-9-]{1,64})\/([a-z0-9-]{1,80})\/(before|after)$/.exec(url.pathname);
    if (historicalViewRoute) {
      try {
        const html = await renderHistorySnapshot(historicalViewRoute[1], historicalViewRoute[2], historicalViewRoute[3], url.search);
        if (!html) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('历史图表版本不可用'); return; }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(html);
      } catch (error) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('无法渲染历史图表：' + error.message);
      }
      return;
    }
    if (url.pathname === '/api/changes') {
      if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); res.end(); return; }
      const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') || 20)));
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ changes: index.recentChanges(limit) }));
      return;
    }
    const reviewRoute = /^\/api\/reviews\/([a-z0-9][a-z0-9-]{0,63})\/confirm$/.exec(url.pathname);
    if (reviewRoute) {
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); res.end(); return; }
      if (!req.headers.origin || !isLocalOriginOrAllowed(req.headers.origin)) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Semantic review must be confirmed from the local Archify dashboard' }));
        return;
      }
      try {
        const payload = JSON.parse(await readRequestBody(req) || '{}');
        const review = await authored.confirmReview(reviewRoute[1], payload);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ review }));
      } catch (error) {
        res.writeHead(error.message.includes('changed since') || error.message.includes('newer change') ? 409 : 400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (url.pathname === '/api/tracked') {
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); res.end(); return; }
      try {
        const payload = JSON.parse(await readRequestBody(req) || '{}');
        const activeTurn = payload.turn || resolveCurrentTurnContext();
        const indexedAtStart = index.revision;
        const result = await authored.publishTracked(
          String(payload.id || ''),
          payload.flow,
          index.graph,
          payload.visible !== false,
          payload.expectedDigest,
          { historyContext: activeTurn ? { turn: activeTurn } : {} },
        );
        if (index.revision !== indexedAtStart) {
          await authored.refreshTracked(index.graph, new Set([...(payload.flow?.sourceFiles || []), ...(result.diagram.scope || [])]), null, { turn: activeTurn });
        }
        res.writeHead(201, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(result));
      } catch (error) {
        res.writeHead(error.message.startsWith('Diagram already exists') || error.message.startsWith('Diagram changed') ? 409 : 400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    const authoredPatchRoute = /^\/api\/authored\/([a-z0-9][a-z0-9-]{0,63})\/patch$/.exec(url.pathname);
    if (authoredPatchRoute) {
      if (req.method !== 'PATCH' && req.method !== 'POST') { res.writeHead(405, { Allow: 'PATCH, POST' }); res.end(); return; }
      try {
        const payload = JSON.parse(await readRequestBody(req) || '{}');
        const activeTurn = payload.turn || resolveCurrentTurnContext();
        const result = await authored.patchDiagram(authoredPatchRoute[1], payload, {
          expectedDigest: payload.expectedDigest,
          visible: payload.visible,
          reason: payload.reason || '',
          summary: payload.summary || '',
          proposedBy: payload.proposedBy || activeTurn?.agent || 'AI',
          historyContext: activeTurn ? { turn: activeTurn } : {},
        });
        if (!result.pendingApproval) await evaluateDrift({ turn: activeTurn });
        res.writeHead(result.pendingApproval ? 202 : 200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(result));
      } catch (error) {
        const status = /not found/i.test(error.message) ? 404 : /already exists|changed since/i.test(error.message) ? 409 : 400;
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    const authoredRoute = /^\/api\/authored\/([a-z0-9][a-z0-9-]{0,63})(?:\/visibility)?$/.exec(url.pathname);
    if (authoredRoute) {
      try {
        const id = authoredRoute[1];
        if (url.pathname.endsWith('/visibility')) {
          if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); res.end(); return; }
          const payload = JSON.parse(await readRequestBody(req) || '{}');
          const diagram = await authored.setVisible(id, payload.visible);
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ diagram }));
        } else if (req.method === 'DELETE') {
          const deleted = await authored.delete(id);
          await evaluateDrift();
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(deleted));
        } else {
          if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET, DELETE' }); res.end(); return; }
          const diagram = applyDriftOverlayToDiagram(await authored.read(id), driftEngine.getOverlays());
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify(diagram));
        }
      } catch (error) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (url.pathname === '/api/views') {
      if (req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ enabledViews: index.state?.enabledViews || VIEW_NAMES, views: VIEW_NAMES }));
        return;
      }
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'GET, POST' }); res.end(); return; }
      try {
        const payload = JSON.parse(await readRequestBody(req) || '{}');
        const result = await index.setEnabledViews(payload.enabledViews || payload.views || []);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ enabledViews: index.state.enabledViews, rendered: result.rendered }));
      } catch (error) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (url.pathname === '/api/search') {
      const query = (url.searchParams.get('q') || '').trim().toLowerCase();
      const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 30)));
      const matches = [];
      if (query && index.facts) {
        for (const [file, fact] of Object.entries(index.facts)) {
          for (const fn of fact.functions || []) {
            if (fn.name.toLowerCase().includes(query)) matches.push({ kind: 'function', file, ...fn });
          }
          for (const entry of fact.imports || []) {
            if (entry.specifier.toLowerCase().includes(query)) matches.push({ kind: 'import', file, ...entry });
          }
          if (matches.length >= limit) break;
        }
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ query, matches: matches.slice(0, limit) }));
      return;
    }
    const diagramMatch = /^\/api\/diagrams\/(dependency-3d|galaxy-3d|celesketch-3d|functional-architecture|file-tree|local-sequence)\.json$/.exec(url.pathname);
    if (diagramMatch) {
      try {
        const decorated = await decoratedDiagram(diagramMatch[1]);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(decorated));
      } catch {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Diagram is not available yet' }));
      }
      return;
    }
    if (url.pathname === '/api/shutdown') {
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); res.end(); return; }
      res.writeHead(202, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ stopping: true }));
      setTimeout(onShutdown, 25);
      return;
    }
    if (url.pathname === '/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write('retry: 1500\n\n');
      clients.add(res);
      const lastEventId = req.headers['last-event-id'];
      const requestedCursor = lastEventId !== undefined
        ? Number(lastEventId)
        : Number(url.searchParams.get('since') || 0);
      for (const event of diagramHistory.since(requestedCursor)) {
        res.write('id: ' + event.cursor + '\nevent: history\ndata: ' + JSON.stringify(event) + '\n\n');
      }
      res.on('close', () => clients.delete(res));
      return;
    }
    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(dashboardHtml()); return;
    }
    if (url.pathname === '/view/ai-windows-3d.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(aiWindows3dHtml());
      return;
    }
    if (url.pathname === '/view/ideal-architecture.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(fs.readFileSync(path.join(APP_ROOT, 'frontends/web/views/ideal-architecture.html'), 'utf8'));
      return;
    }
    if (url.pathname === '/view/ideal-diagram.html') {
      try {
        const html = await index.renderIdealHtml(url.searchParams.get('key'));
        res.writeHead(html ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(html || '<meta charset="utf-8">蓝图已变更，请刷新。');
      } catch (error) {
        console.error('Ideal diagram render failed:', error.message);
        res.writeHead(422, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Archify 无法渲染这张蓝图，请检查图表格式和布局。');
      }
      return;
    }
function injectDriftOverlayIntoHtml(html, overlays, tint = null, viewName = '') {
  if (!html || !overlays) return html;
  const payload = JSON.stringify({
    branch: overlays.branch,
    summary: overlays.summary,
    byModule: overlays.byModule || {},
    byFile: overlays.byFile || {},
    byEdge: overlays.byEdge || {},
    // Compact detail for side panels: where it is, why, and whether the user deferred it.
    entries: (overlays.entries || []).map(e => ({
      id: e.id, status: e.status, visualState: e.visualState, severity: e.severity, kind: e.kind,
      title: e.title, reason: String(e.reason || '').slice(0, 200), alertedAt: e.alertedAt || null, firstSeenAt: e.firstSeenAt || null,
      files: (e.affectedFiles || []).slice(0, 4), modules: (e.affectedModules || []).slice(0, 4),
      ...(e.deferReason ? { deferReason: String(e.deferReason).slice(0, 120) } : {}),
    })),
    tint: tint || { nodes: {}, edges: {} },
    crumbs: (tint && tint.crumbs) || [],
  }).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const script = `<script>(function(){
    var o=${payload};
    window.__REPOSPACE_DRIFT_OVERLAY=o;
    if(o.crumbs&&o.crumbs.length){
      var bar=document.createElement('nav');
      bar.id='repospace-crumbs';
      bar.setAttribute('aria-label','架构层级');
      bar.style.cssText='position:fixed;z-index:2147483646;top:10px;left:12px;max-width:62vw;padding:5px 11px;border-radius:999px;background:rgba(2,6,23,.88);border:1px solid rgba(148,163,184,.4);font:600 12px/1.4 system-ui,sans-serif;color:#e2e8f0;display:flex;flex-wrap:wrap;gap:4px;align-items:center;';
      o.crumbs.forEach(function(c,i){
        if(i)bar.appendChild(document.createTextNode(' › '));
        var node=document.createElement(c.href?'a':'span');
        node.textContent=c.label;
        if(c.href){node.href=c.href;node.style.cssText='color:#7dd3fc;text-decoration:none;';}
        bar.appendChild(node);
      });
      document.body.appendChild(bar);
    }
    var alerts=(o.summary&&o.summary.alert)||0;
    var deferred=(o.summary&&o.summary.deferred)||0;
    if(!alerts&&!deferred)return;
    var badge=document.createElement('a');
    badge.id='repospace-drift-badge';
    badge.href='/reviews';
    badge.target='_top';
    badge.style.cssText='position:fixed;z-index:2147483647;top:10px;right:12px;padding:6px 11px;border-radius:999px;text-decoration:none;font:600 12px/1.3 system-ui,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.45);display:flex;gap:8px;align-items:center;'+(alerts>0?'background:#4c1118;color:#ffd6d6;border:1px solid #ef4444;':'background:#2e191e;color:#fecaca;border:1px solid #fca5a5;');
    badge.textContent=(alerts>0?'深红偏离 '+alerts+' 处':'')+(alerts&&deferred?' · ':'')+(deferred>0?'浅红暂缓 '+deferred+' 处':'');
    document.body.appendChild(badge);
    var COLOR={red:'#ef4444',light_red:'#fca5a5'};
    function paint(el,state,fill){
      var c=COLOR[state];
      if(!el||!c)return;
      el.style.setProperty('stroke',c,'important');
      el.style.setProperty('stroke-width',state==='red'?'3px':'2px','important');
      if(fill){
        el.style.setProperty('fill',c,'important');
        el.style.setProperty('fill-opacity',state==='red'?'0.38':'0.24','important');
      }
      if(state==='light_red')el.style.setProperty('stroke-dasharray','5 3','important');
      if(state==='red')el.style.setProperty('filter','drop-shadow(0 0 6px rgba(239,68,68,.85))','important');
      el.setAttribute('data-drift-state',state);
    }
    // Exact matching on the ids the server computed; nothing is guessed from label text.
    function applyTint(){
      var nodes=(o.tint&&o.tint.nodes)||{};
      var edges=(o.tint&&o.tint.edges)||{};
      var els=document.querySelectorAll('svg [data-node-id]');
      for(var i=0;i<els.length;i++){
        var st=nodes[els[i].getAttribute('data-node-id')];
        if(!st)continue;
        paint(els[i].querySelector('rect:not(.c-mask), circle, ellipse, polygon')||els[i],st,true);
      }
      var paths=document.querySelectorAll('svg path[data-edge-from][data-edge-to]');
      for(var j=0;j<paths.length;j++){
        var est=edges[paths[j].getAttribute('data-edge-from')+'\\u0000'+paths[j].getAttribute('data-edge-to')];
        if(est)paint(paths[j],est);
      }
    }
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',applyTint);
    else applyTint();
    setTimeout(applyTint,450);
  })();</script>`;
  const architectureStatus = viewName === 'celesketch-3d' ? `<script>(function(){
    if(document.getElementById('repospace-architecture-status'))return;
    var panel=document.createElement('aside');
    panel.id='repospace-architecture-status';
    panel.style.cssText='position:fixed;z-index:2147483644;right:12px;top:52px;width:min(310px,calc(100vw - 24px));max-height:62vh;overflow:auto;padding:11px 13px;border:1px solid rgba(148,163,184,.35);border-radius:11px;background:rgba(2,6,23,.9);backdrop-filter:blur(8px);box-shadow:0 8px 28px rgba(0,0,0,.42);color:#e2e8f0;font:12px/1.5 system-ui,sans-serif';
    function add(tag,text,css){var n=document.createElement(tag);n.textContent=text;if(css)n.style.cssText=css;panel.appendChild(n);return n;}
    add('div','架构跟踪','font-size:14px;font-weight:700;color:#f8fafc');
    var drift=(window.__REPOSPACE_DRIFT_OVERLAY&&window.__REPOSPACE_DRIFT_OVERLAY.entries||[]).filter(function(e){return e.status==='alert'||e.status==='deferred'});
    add('div','当前分支偏离 '+drift.length+' 项','margin-top:7px;color:'+(drift.length?'#fca5a5':'#94a3b8'));
    var plans=add('div','正在读取理想架构…','margin-top:8px;color:#94a3b8');
    var link=add('a','打开架构审查与蓝图','display:inline-block;margin-top:10px;color:#7dd3fc;text-decoration:none');link.href='/reviews';link.target='_top';
    document.body.appendChild(panel);
    function refresh(){fetch('/api/blueprints/alignment',{cache:'no-store'}).then(function(r){if(!r.ok)throw Error('HTTP '+r.status);return r.json()}).then(function(data){
      while(plans.firstChild)plans.removeChild(plans.firstChild);
      plans.style.color='#cbd5e1';
      if(!data.total){plans.textContent='尚未登记理想架构';plans.style.color='#94a3b8';return;}
      (data.blueprints||[]).forEach(function(plan){var s=plan.summary||{};var section=document.createElement('div');section.style.cssText='margin-top:9px;padding-top:8px;border-top:1px solid rgba(148,163,184,.2)';
        var title=document.createElement('div');title.textContent=plan.title||plan.id;title.style.fontWeight='650';section.appendChild(title);
        var pct=Math.round((s.coverageRatio||0)*100);var track=document.createElement('div');track.style.cssText='height:4px;margin:6px 0;border-radius:5px;background:#334155;overflow:hidden';var fill=document.createElement('div');fill.style.cssText='height:100%;width:'+Math.max(0,Math.min(100,pct))+'%;background:#38bdf8';track.appendChild(fill);section.appendChild(track);
        var stats=document.createElement('div');stats.textContent='覆盖 '+pct+'% · 已实现 '+(s.implementedCount||0)+' · 部分 '+(s.partialCount||0)+' · 待实现 '+(s.plannedCount||0);stats.style.color='#94a3b8';section.appendChild(stats);
        if(s.violationCount||s.unplannedModuleCount){var warning=document.createElement('div');warning.textContent='偏离 '+(s.violationCount||0)+' · 未规划模块 '+(s.unplannedModuleCount||0);warning.style.color='#fca5a5';section.appendChild(warning)}plans.appendChild(section);
      });
    }).catch(function(){plans.textContent='暂时无法读取理想架构对照';plans.style.color='#fca5a5'})}
    refresh();window.setInterval(refresh,30000);
  })();</script>` : '';
  const scripts = script + architectureStatus;
  if (/<\/body>/i.test(html)) return html.replace(/<\/body>/i, scripts + '</body>');
  return html + scripts;
}

    const match = /^\/view\/(dependency-3d|galaxy-3d|celesketch-3d|functional-architecture|file-tree|local-sequence)\.html$/.exec(url.pathname);
    if (match) {
      const file = path.join(dataRoot, 'views', `${match[1]}.html`);
      try {
        let body = await fs.promises.readFile(file, 'utf8');
        // Make the configured sample explicit in the page. The flow itself is outside this
        // presentation layer and is not evidence of a trace through the current source tree.
        if (match[1] === 'local-sequence' && path.resolve(flowFile) === path.join(APP_ROOT, 'flows/checkout.json')) {
          const notice = '<aside id="sequence-source-notice" role="note" style="position:fixed;z-index:2147483645;left:12px;bottom:12px;max-width:min(620px,calc(100vw - 24px));padding:9px 12px;border:1px solid rgba(251,191,36,.65);border-radius:9px;background:rgba(69,39,8,.94);color:#fef3c7;font:12px/1.5 system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.35)">当前流程配置为 flows/checkout.json 示例，尚未连接到当前仓库的实际入口调用追踪。</aside>';
          body = body.replace(/<body([^>]*)>/i, '<body$1>' + notice);
        }
        // The stored galaxy page was rendered before any drift existed; rebuild it from the decorated data.
        if (match[1] === 'galaxy-3d') {
          try { body = await buildGalaxy3dHtml(await decoratedDiagram('galaxy-3d')); }
          catch (error) { console.error(`Galaxy drift render failed, serving stored page: ${error.stack || error}`); }
        }
        // Same for the 3D dependency page: drift is shown as findings the page already knows how to draw.
        if (match[1] === 'dependency-3d') {
          try {
            const findings = driftFindingsForAtlas(index.graph, driftEngine.getOverlays());
            if (findings.length) body = await build3dHtml({ ...index.atlasModel(), findings });
          } catch (error) { console.error(`Dependency 3D drift render failed, serving stored page: ${error.stack || error}`); }
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(injectDriftOverlayIntoHtml(body, driftEngine.getOverlays(), await tintForView(match[1]), match[1]));
      }
      catch { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('视图尚未生成'); }
      return;
    }
    const functionalChild = /^\/view\/(functional-architecture\.[a-z0-9-]+)\.html$/.exec(url.pathname);
    if (functionalChild) {
      try {
        const name = functionalChild[1];
        const artifact = JSON.parse(await fs.promises.readFile(path.join(dataRoot, 'diagrams', 'functional-architecture.children.json'), 'utf8'));
        const child = (artifact.children || []).find(item => item.name === name);
        if (!child) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('下钻图不存在'); return; }
        const cacheDir = path.join(dataRoot, 'views', 'children');
        const cacheIndexFile = path.join(cacheDir, 'index.json');
        let cacheIndex = {};
        try { cacheIndex = JSON.parse(await fs.promises.readFile(cacheIndexFile, 'utf8')); } catch { /* first render */ }
        const htmlFile = path.join(cacheDir, name + '.html');
        if (cacheIndex[name] !== child.digest || !fs.existsSync(htmlFile)) {
          fs.mkdirSync(cacheDir, { recursive: true });
          const jsonFile = path.join(cacheDir, name + '.json');
          fs.writeFileSync(jsonFile, JSON.stringify(child.diagram, null, 2) + '\n');
          // Archify's CLI requires the output path to end with .html, so stage under a hidden .html name.
          const tmpHtml = path.join(cacheDir, `.tmp-${name}-${process.pid}-${Math.random().toString(36).slice(2, 8)}.html`);
          let repoRoot = null;
          if (child.diagram?.meta?.repository) {
            try { repoRoot = resolveGitEvidence(index.root, { linkMode: index.evidenceLinkMode })?.topLevel || null; } catch { repoRoot = null; }
          }
          await renderArchifyHtml('architecture', jsonFile, tmpHtml, { repoRoot });
          fs.renameSync(tmpHtml, htmlFile);
          cacheIndex[name] = child.digest;
          fs.writeFileSync(cacheIndexFile, JSON.stringify(cacheIndex, null, 2) + '\n');
        }
        const body = await fs.promises.readFile(htmlFile, 'utf8');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(injectDriftOverlayIntoHtml(body, driftEngine.getOverlays(), tintForScope(child.scope, index.graph, driftEngine.getOverlays(), child.diagram)));
      } catch (error) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('下钻图渲染失败: ' + error.message);
      }
      return;
    }
    const customView = /^\/view\/custom\/([a-z0-9][a-z0-9-]{0,63})\.html$/.exec(url.pathname);
    if (customView) {
      try {
        const body = await fs.promises.readFile(authored.htmlPath(customView[1]), 'utf8');
        let tint = emptyTint();
        try { tint = tintForDiagram(await authored.read(customView[1]), driftEngine.getOverlays()); } catch { /* unreadable diagram: no tint */ }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(injectDriftOverlayIntoHtml(body, driftEngine.getOverlays(), tint));
      } catch { res.writeHead(404); res.end('图表尚未生成'); }
      return;
    }
    res.writeHead(404); res.end('Not found');
  });
  server.listen(port, host, () => console.log(`Backend API: http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${port}`));
  return server;
}

async function watchSource() {
  const lock = await acquireWatcherLock(sourceRoot, port, { lockDirectory: projectLockDirectory(sourceRoot) });
  if (!lock.owner) {
    console.log('Watcher already active for ' + sourceRoot + ' on http://127.0.0.1:' + lock.port);
    return;
  }
  let stopWatcher = () => {};
  const server = startServer(() => stopWatcher());
  let frontendHandle = null;
  if (activeUiPort > 0) {
    const apiHost = host === '0.0.0.0' ? '127.0.0.1' : host;
    try {
      frontendHandle = await startFrontendServer({
        host,
        port: activeUiPort,
        apiBase: `http://${apiHost}:${port}`,
        onShutdown: () => stopWatcher(),
      });
      activeUiPort = frontendHandle.port;
      console.log(`Frontend UI: ${frontendHandle.url} -> API ${frontendHandle.apiBase}`);
    } catch (error) {
      console.error(`Frontend UI server failed on port ${activeUiPort} (falling back to backend port ${port}): ${error.message}`);
      activeUiPort = 0;
    }
  }
  const directoryWatchers = new Map();
  const reconcile = (rel, full = false, flowChanged = false) => {
    turnCoordinator.notifyFileChange(rel, { full, flowChanged });
  };
  const ignored = new Set(['.git', '.archify-incremental', '.archify-live', '.repospace', '.gradle', 'node_modules', 'Library', 'Temp', 'Obj', 'Logs', 'Build', 'Builds', 'dist', 'coverage', 'vendor']);
  const dataRelative = path.relative(sourceRoot, dataRoot).split(path.sep).join('/');
  if (dataRelative && dataRelative !== '..' && !dataRelative.startsWith('../') && !path.isAbsolute(dataRelative)) ignored.add(dataRelative.split('/')[0]);
  const toRelative = absolute => path.relative(sourceRoot, absolute).split(path.sep).join('/');
  const unwatchTree = directory => {
    const prefix = `${path.resolve(directory)}${path.sep}`;
    for (const [watched, watcher] of directoryWatchers) {
      if (watched === path.resolve(directory) || watched.startsWith(prefix)) {
        watcher.close();
        directoryWatchers.delete(watched);
      }
    }
  };
  const registerTree = async directory => {
    const absolute = path.resolve(directory);
    if (directoryWatchers.has(absolute)) return;
    let entries;
    try { entries = await fs.promises.readdir(absolute, { withFileTypes: true }); }
    catch (error) { if (error.code === 'ENOENT') return; throw error; }
    const watcher = fs.watch(absolute, (_event, filename) => {
      const name = filename?.toString();
      if (!name) {
        const relDirectory = toRelative(absolute);
        // A non-recursive watcher identifies the directory even when Windows
        // omits the filename, so reconcile only that subtree.
        reconcile(relDirectory || null, !relDirectory);
        return;
      }
      const changedPath = path.resolve(absolute, name);
      const rel = toRelative(changedPath);
      if (rel === '.repospace' || rel.startsWith('.repospace/')) {
        scheduleRepospaceSync();
        return;
      }
      if (rel.split('/').some(part => ignored.has(part))) return;
      // New directories need their own watcher. Deleted trees are detached.
      fs.promises.stat(changedPath).then(stat => stat.isDirectory()
        ? registerTree(changedPath)
        : undefined).catch(error => {
        if (error.code === 'ENOENT') unwatchTree(changedPath);
        else console.error(`Watcher path check failed: ${error.message}`);
      });
      // Watch reports can arrive before writes finish, so coordinate via TurnCoordinator.
      reconcile(rel);
    });
    watcher.on('error', error => console.error(`Watcher error (${absolute}): ${error.message}`));
    directoryWatchers.set(absolute, watcher);
    for (const entry of entries) {
      if (!entry.isDirectory() || ignored.has(entry.name)) continue;
      await registerTree(path.join(absolute, entry.name));
    }
  };
  const repospaceWatchers = new Map();
  let repospaceSyncTimer = null;
  const watchRepospaceDirs = () => {
    const dirs = [workspaceStore.root, path.join(workspaceStore.root, 'branches'), path.join(workspaceStore.root, 'ideal')];
    for (const dir of dirs) {
      if (repospaceWatchers.has(dir) || !fs.existsSync(dir)) continue;
      try {
        const w = fs.watch(dir, (_ev, filename) => {
          const name = filename?.toString() || '';
          if (name === '.local' || name.startsWith('.local')) return;
          scheduleRepospaceSync();
        });
        w.on('error', () => {});
        repospaceWatchers.set(dir, w);
      } catch { /* ignore */ }
    }
  };
  const scheduleRepospaceSync = () => {
    watchRepospaceDirs();
    if (repospaceSyncTimer) clearTimeout(repospaceSyncTimer);
    repospaceSyncTimer = setTimeout(async () => {
      repospaceSyncTimer = null;
      watchRepospaceDirs();
      await syncClassifiedFeatures();
      await evaluateDrift();
      const explanation = await refreshExplanation();
      publishEvent('workspace', workspaceStore.summary());
      if (explanation) publishEvent('explain', { oneLiner: explanation.oneLiner, summary: explanation.summary });
    }, 120);
    repospaceSyncTimer.unref?.();
  };
  watchRepospaceDirs();

  let gitHeadWatcher = null;
  const gitHeadFile = workspaceStore.currentBranch().headFile;
  if (gitHeadFile && fs.existsSync(path.dirname(gitHeadFile))) {
    try {
      gitHeadWatcher = fs.watch(path.dirname(gitHeadFile), (_ev, filename) => {
        if (!filename || filename.toString() === 'HEAD') scheduleRepospaceSync();
      });
      gitHeadWatcher.on('error', () => {});
    } catch { /* ignore */ }
  }

  await registerTree(sourceRoot);
  const flowWatcher = fs.watch(path.dirname(flowFile), (_event, filename) => {
    if (filename && filename.toString() !== path.basename(flowFile)) return;
    reconcile(null, false, true);
  });
  flowWatcher.on('error', error => console.error(`Flow watcher error: ${error.message}`));
  console.log(`Watching ${sourceRoot} in ${directoryWatchers.size} directories (syncMode=${turnCoordinator.syncMode})`);
  let lastMonitorFingerprint = '';
  const aiMonitorTimer = setInterval(() => {
    const hasPending = (turnCoordinator.status().bufferedFileCount || 0) > 0;
    if (clients.size === 0 && !hasPending) return;
    aiWindowsMonitor.collect().then(async snapshot => {
      await autoTurnDetector.processSessionSnapshot(snapshot).catch(() => {});
      if (clients.size > 0 && aiWindowsMonitor.lastFingerprint !== lastMonitorFingerprint) {
        lastMonitorFingerprint = aiWindowsMonitor.lastFingerprint;
        publishEvent('session-activity', snapshot);
      }
    }).catch(() => {});
  }, 5000);
  aiMonitorTimer.unref?.();

  // The buffer period is quiet time: drift must be able to turn red while nobody is editing.
  const driftTickTimer = setInterval(() => {
    try { driftEngine.tick(); } catch (error) { console.error(`Drift tick failed: ${error.stack || error}`); }
  }, Math.max(1000, Number(process.env.ARCHIFY_DRIFT_TICK_MS) || 30_000));
  driftTickTimer.unref?.();

  const close = () => {
    clearInterval(aiMonitorTimer);
    clearInterval(driftTickTimer);
    if (repospaceSyncTimer) clearTimeout(repospaceSyncTimer);
    for (const w of repospaceWatchers.values()) w.close();
    if (gitHeadWatcher) gitHeadWatcher.close();
    turnCoordinator.close();
    celesketchService.close();
    for (const watcher of directoryWatchers.values()) watcher.close();
    flowWatcher.close();
    if (frontendHandle) frontendHandle.close().catch(() => {});
    server.close();
    releaseWatcherLock(lock);
    process.exit(0);
  };
  stopWatcher = close;
  process.on('SIGINT', close); process.on('SIGTERM', close);
  index.setClassifiedFeatures(workspaceStore.readFeatures());
  index.setIdealPlans([...(await authored.idealPlans()), ...workspaceStore.readIdealFiles()]);
  await index.initialize();
  await evaluateDrift();
  await refreshExplanation();
  celesketchService.syncWorkspaceFromDisk('Initialized workspace from code index');
  console.log('Watch ready');
}

if (command === 'build') {
  turnCoordinator.close();
  index.setClassifiedFeatures(workspaceStore.readFeatures());
  index.setIdealPlans([...(await authored.idealPlans()), ...workspaceStore.readIdealFiles()]);
  const result = await index.initialize();
  if (index.aiJob) await index.aiJob;
  console.log(JSON.stringify({ changedCount: result.changed.length, treeAddedCount: result.treeAdded?.length || 0, treeDeletedCount: result.treeDeleted?.length || 0, rendered: result.rendered, counters: result.counters, files: result.files, projectFiles: result.projectFiles, indexMode: result.indexMode, sourceCandidates: result.sourceCandidates, pathCandidates: result.pathCandidates, noop: result.noop, ai: index.aiStatus() }, null, 2));
  console.log(`Generated views in ${path.join(dataRoot, 'views')}`);
} else if (command === 'watch') {
  await watchSource();
} else {
  turnCoordinator.close();
  console.error('Usage: node src/cli.mjs <build|watch> [--source <directory>] [--flow <json>] [--out <directory>] [--host <ip>] [--port <number>] [--ui-port <number>] [--sync-mode <hybrid|turn|save>] [--ai] [--ai-provider auto|ollama|command|off] [--ai-model <name>] [--ai-command <executable>] [--ai-endpoint <url>] [--evidence-link-mode auto|web|local-only]');
  process.exitCode = 2;
}
