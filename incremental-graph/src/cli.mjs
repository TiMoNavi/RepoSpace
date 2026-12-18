import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { IncrementalIndex, VIEW_NAMES, build3dHtml, buildGalaxy3dHtml, buildCelesketch3dHtml, renderArchifyHtml } from './lib/incremental-index.mjs';
import { resolveGitEvidence } from './lib/repo-evidence.mjs';
import { DiagramHistory } from './lib/diagram-history.mjs';
import { emptyView } from './lib/empty-view.mjs';
import { acquireWatcherLock, projectLockDirectory, releaseWatcherLock } from './lib/watcher-lock.mjs';
import { AuthoredDiagrams } from './lib/authored-diagrams.mjs';
import { SessionActivityStore } from './lib/session-activity.mjs';
import { AiWindowsMonitor } from './lib/ai-windows-monitor.mjs';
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
const diagramHistory = new DiagramHistory({ dataRoot, onRecord: publishHistory });
const authored = new AuthoredDiagrams({ dataRoot, history: diagramHistory, onChange: change => publishEvent('authored', change) });
const sessionActivity = new SessionActivityStore({ dataRoot, projectRoot: sourceRoot });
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
    for (const client of clients) client.write(`event: update\ndata: ${JSON.stringify(result)}\n\n`);
    console.log(JSON.stringify({ event: 'update', changedCount: result.changed.length, treeAddedCount: result.treeAdded?.length || 0, treeDeletedCount: result.treeDeleted?.length || 0, rendered: result.rendered, changeSet: result.changeSet, turn: result.turn || null, counters: result.counters, files: result.files, projectFiles: result.projectFiles, indexMode: result.indexMode, sourceCandidates: result.sourceCandidates, pathCandidates: result.pathCandidates, settingsChanged: result.settingsChanged, noop: result.noop }));
    try { await authored.refreshTracked(index.graph, new Set([...result.changed, ...result.relinked]), result.changeSet, { turn: result.turn || null }); }
    catch (error) {
      const details = Array.isArray(error?.errors) ? ' [' + error.errors.map(e => e.message).join('; ') + ']' : '';
      console.error(`Tracked diagram refresh failed: ${error.stack || error}${details}`);
    }
  },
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
  else if (chart.type === 'celesketch-3d' || chart.id === 'celesketch-3d') html = await buildCelesketch3dHtml(diagram);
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

function startServer(onShutdown = () => {}) {
  const server = http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Last-Event-Id');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD' && !localRequestAllowed(req)) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Request must come from the local Archify dashboard or MCP client' }));
      return;
    }
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/media/')) {
      await serveMediaAsset(url.pathname, req, res);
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
        ready: Boolean(index.state?.initialized),
        pid: process.pid,
      }));
      return;
    }
    if (url.pathname === '/api/status') {
      const state = index.state;
      const pendingSemanticReviews = await authored.pendingReviewCount();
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
      const titles = { 'dependency-3d': '整体代码 3D 依赖图', 'galaxy-3d': '星系知识图谱 3D', 'celesketch-3d': '空间架构工作台 3D', 'ai-windows-3d': 'AI 对话窗口 3D', 'functional-architecture': '功能架构图', 'file-tree': '源码目录概览', 'local-sequence': '局部时序图' };
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({
        diagrams: [
          ...VIEW_NAMES.filter(id => enabledViews.includes(id)).map(id => ({ id, title: titles[id], type: id })),
          { id: 'ai-windows-3d', title: titles['ai-windows-3d'], type: 'ai-windows-3d' },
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
            historyContext: {
              ...(payload.pinned ? { pinned: true } : {}),
              ...(activeTurn ? { turn: activeTurn } : {}),
            },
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
    if (url.pathname === '/api/blueprints/alignment') {
      if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); res.end(); return; }
      try {
        const requestedId = (url.searchParams.get('id') || '').trim();
        const treeFiles = index.state?.treeFiles || [];
        if (requestedId) {
          const report = decorateBlueprintReport(await authored.comparePlan(requestedId, index.graph, treeFiles));
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({
            blueprint: report,
            blueprints: [report],
            unplannedLiveModules: report.unplannedModules,
          }));
          return;
        }
        const rawReports = await authored.compareAllPlans(index.graph, treeFiles);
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
    if (url.pathname === '/api/turns/begin') {
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); res.end(); return; }
      try {
        const payload = JSON.parse(await readRequestBody(req) || '{}');
        const turn = turnCoordinator.startTurn(payload);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ turn, status: turnCoordinator.status() }));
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
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ...outcome, status: turnCoordinator.status() }));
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
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ...outcome, status: turnCoordinator.status() }));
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
        .map(event => ({ ...event, sessionActivities: sessionActivity.forHistoryEvent(event) }));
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
    const historyEventRoute = /^\/api\/history\/(baseline|history-[a-z0-9-]{1,64})$/.exec(url.pathname);
    if (historyEventRoute) {
      if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); res.end(); return; }
      const event = diagramHistory.read(historyEventRoute[1]);
      if (event && event.id !== 'baseline') event.sessionActivities = sessionActivity.forHistoryEvent(event);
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
        } else {
          if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); res.end(); return; }
          const diagram = await authored.read(id);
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
        const body = await fs.promises.readFile(path.join(dataRoot, 'diagrams', diagramMatch[1] + '.json'));
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(body);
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
    const match = /^\/view\/(dependency-3d|galaxy-3d|celesketch-3d|functional-architecture|file-tree|local-sequence)\.html$/.exec(url.pathname);
    if (match) {
      const file = path.join(dataRoot, 'views', `${match[1]}.html`);
      try { const body = await fs.promises.readFile(file); res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(body); }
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
        const body = await fs.promises.readFile(htmlFile);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(body);
      } catch (error) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('下钻图渲染失败: ' + error.message);
      }
      return;
    }
    const customView = /^\/view\/custom\/([a-z0-9][a-z0-9-]{0,63})\.html$/.exec(url.pathname);
    if (customView) {
      try {
        const body = await fs.promises.readFile(authored.htmlPath(customView[1]));
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(body);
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
  const ignored = new Set(['.git', '.archify-incremental', '.archify-live', 'node_modules', 'Library', 'Temp', 'Obj', 'Logs', 'Build', 'Builds', 'dist', 'coverage', 'vendor']);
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
  await registerTree(sourceRoot);
  const flowWatcher = fs.watch(path.dirname(flowFile), (_event, filename) => {
    if (filename && filename.toString() !== path.basename(flowFile)) return;
    reconcile(null, false, true);
  });
  flowWatcher.on('error', error => console.error(`Flow watcher error: ${error.message}`));
  console.log(`Watching ${sourceRoot} in ${directoryWatchers.size} directories (syncMode=${turnCoordinator.syncMode})`);
  let lastMonitorFingerprint = '';
  const aiMonitorTimer = setInterval(() => {
    if (clients.size === 0) return;
    aiWindowsMonitor.collect().then(snapshot => {
      if (aiWindowsMonitor.lastFingerprint !== lastMonitorFingerprint) {
        lastMonitorFingerprint = aiWindowsMonitor.lastFingerprint;
        publishEvent('session-activity', snapshot);
      }
    }).catch(() => {});
  }, 5000);
  aiMonitorTimer.unref?.();

  const close = () => {
    clearInterval(aiMonitorTimer);
    turnCoordinator.close();
    for (const watcher of directoryWatchers.values()) watcher.close();
    flowWatcher.close();
    if (frontendHandle) frontendHandle.close().catch(() => {});
    server.close();
    releaseWatcherLock(lock);
    process.exit(0);
  };
  stopWatcher = close;
  process.on('SIGINT', close); process.on('SIGTERM', close);
  await index.initialize();
  console.log('Watch ready');
}

if (command === 'build') {
  turnCoordinator.close();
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
