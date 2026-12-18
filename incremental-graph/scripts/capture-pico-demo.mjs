#!/usr/bin/env node
// Captures REAL responses of the incremental-graph backend for a scripted scenario and stores them as
// offline demo data for the PICO app. Nothing is synthesized: every *.json (except events.json and
// manifest.json, which are assembled from what the real SSE stream delivered) is the exact HTTP body.
//
//   node scripts/capture-pico-demo.mjs [--out <dir>] [--keep-temp]
//
// Default output: frontends/pico/app/src/main/assets/demo
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const argOf = (name, fallback) => { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback; };
const outRoot = path.resolve(argOf('--out', path.join(appRoot, 'frontends/pico/app/src/main/assets/demo')));
const keepTemp = argv.includes('--keep-temp');
const MAX_BYTES = 6 * 1024 * 1024;
const CORE_IDS = new Set(['functional-architecture', 'dependency-3d', 'galaxy-3d', 'local-sequence', 'sequence', 'file-tree']);

const sleep = ms => new Promise(r => setTimeout(r, ms));
const freePort = () => new Promise((resolve, reject) => {
  const srv = net.createServer();
  srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  srv.on('error', reject);
});
async function until(fn, what, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    try { const v = await fn(); if (v) return v; } catch (e) { last = e; }
    await sleep(200);
  }
  throw new Error('Timed out waiting for ' + what + (last ? ' (' + last.message + ')' : ''));
}

// ---------------------------------------------------------------- scenario project
const FILES = {
  'src/data/order-repository.ts': `export async function saveOrder(order: { id: string; items: string[] }): Promise<void> {
  await Promise.resolve(order);
}
`,
  'src/service/order-service.ts': `import { saveOrder } from '../data/order-repository.js';

export async function createOrder(cart: string[]): Promise<{ id: string }> {
  const order = { id: \`ord-\${cart.length}\`, items: cart };
  await saveOrder(order);
  return order;
}
`,
  'src/ui/checkout.ts': `import { createOrder } from '../service/order-service.js';

export async function submitCheckout(cart: string[]): Promise<string> {
  const order = await createOrder(cart);
  return \`Order \${order.id} confirmed\`;
}
`,
};

const IDEAL = {
  id: 'checkout-ideal',
  title: '结账系统的理想分层',
  diagram: {
    schema_version: 1,
    diagram_type: 'architecture',
    meta: { title: '结账系统的理想分层', output: 'checkout-ideal.html', locale: 'zh-CN', animation: 'trace', quality_profile: 'standard' },
    layout: { mode: 'auto' },
    components: [
      { id: 'ui', type: 'frontend', label: '结账界面', explanation: '只负责收集购物车并展示结果，业务一律交给订单服务。' },
      { id: 'service', type: 'backend', label: '订单服务', explanation: '订单业务规则，是界面与数据层之间唯一的通道。' },
      { id: 'data', type: 'database', label: '订单数据层', explanation: '只负责订单落库，不被界面直接访问。' },
    ],
    connections: [
      { id: 'c1', from: 'ui', to: 'service', label: '提交订单' },
      { id: 'c2', from: 'service', to: 'data', label: '保存订单' },
    ],
  },
  bindings: {
    ui: { paths: ['src/ui'] },
    service: { paths: ['src/service'] },
    data: { paths: ['src/data'] },
  },
};

const SPEC = '# 结账系统分支规格\n- 禁止依赖: src/ui -> src/data : UI 不能绕过订单服务直连数据层\n';

const TRACKED_ID = 'checkout-tracked';
const TRACKED_FLOW = {
  id: TRACKED_ID,
  title: '用户结账（登记的真实流程）',
  description: '用户点击提交后，界面经订单服务把订单写入数据层。',
  sourceFiles: ['src/ui/checkout.ts', 'src/service/order-service.ts', 'src/data/order-repository.ts'],
  participants: [
    { id: 'user', type: 'external', label: '用户' },
    { id: 'ui', type: 'frontend', label: '结账页面', sublabel: 'src/ui/checkout.ts' },
    { id: 'service', type: 'backend', label: '订单服务', sublabel: 'src/service/order-service.ts' },
    { id: 'repository', type: 'backend', label: '订单仓储', sublabel: 'src/data/order-repository.ts' },
    { id: 'database', type: 'database', label: '订单数据库' },
  ],
  steps: [
    { from: 'user', to: 'ui', label: '提交结账' },
    { from: 'ui', trace: { file: 'src/ui/checkout.ts', function: 'submitCheckout', depth: 4 } },
    { from: 'repository', to: 'database', label: 'INSERT order' },
    { from: 'database', to: 'repository', label: '返回 orderId', variant: 'return' },
    { from: 'repository', to: 'service', label: '返回已保存订单', variant: 'return' },
    { from: 'service', to: 'ui', label: '返回确认结果', variant: 'return' },
    { from: 'ui', to: 'user', label: '显示订单确认', variant: 'return' },
  ],
};

// stage edits: real file writes that the real file watcher picks up
const EDITS = {
  normal: {
    'src/service/pricing.ts': `export function totalPrice(prices: number[]): number {
  return prices.reduce((sum, price) => sum + price, 0);
}
`,
    'src/service/order-service.ts': `import { saveOrder } from '../data/order-repository.js';
import { totalPrice } from './pricing.js';

export async function createOrder(cart: string[]): Promise<{ id: string; total: number }> {
  const order = { id: \`ord-\${cart.length}\`, items: cart, total: totalPrice(cart.map(() => 1)) };
  await saveOrder(order);
  return order;
}
`,
  },
  sequence: {
    'src/service/audit.ts': `export async function recordAudit(orderId: string): Promise<void> {
  await Promise.resolve(orderId);
}
`,
    'src/service/order-service.ts': `import { saveOrder } from '../data/order-repository.js';
import { totalPrice } from './pricing.js';
import { recordAudit } from './audit.js';

export async function createOrder(cart: string[]): Promise<{ id: string; total: number }> {
  const order = { id: \`ord-\${cart.length}\`, items: cart, total: totalPrice(cart.map(() => 1)) };
  await saveOrder(order);
  await recordAudit(order.id);
  return order;
}
`,
  },
  violation: {
    'src/ui/checkout.ts': `import { createOrder } from '../service/order-service.js';
import { saveOrder } from '../data/order-repository.js';

export async function submitCheckout(cart: string[]): Promise<string> {
  const order = await createOrder(cart);
  await saveOrder({ id: order.id, items: cart });
  return \`Order \${order.id} confirmed\`;
}
`,
  },
};

// ---------------------------------------------------------------- main
const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'pico-demo-capture-'));
const repo = path.join(tmp, 'repo');
const dataRoot = path.join(tmp, 'data');
for (const [file, text] of Object.entries(FILES)) {
  await fs.mkdir(path.dirname(path.join(repo, file)), { recursive: true });
  await fs.writeFile(path.join(repo, file), text);
}
await fs.mkdir(path.join(repo, '.repospace', 'ideal'), { recursive: true });
await fs.writeFile(path.join(repo, '.repospace', 'ideal', 'checkout-ideal.json'), JSON.stringify(IDEAL, null, 2) + '\n');

const port = await freePort();
if (port === 4173) throw new Error('refusing port 4173');
const base = `http://127.0.0.1:${port}`;
const child = spawn(process.execPath, [
  path.join(appRoot, 'src', 'cli.mjs'), 'watch', '--source', repo, '--out', dataRoot,
  '--flow', path.join(appRoot, 'flows', 'checkout.json'),
  '--port', String(port), '--sync-mode', 'hybrid',
  '--drift-grace-ms', '0', '--drift-grace-turns', '1',
], { cwd: appRoot, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
let backendLog = '';
child.stdout.on('data', d => { backendLog += d; });
child.stderr.on('data', d => { backendLog += d; });
let childExited = false;
child.on('exit', () => { childExited = true; });

const sse = new AbortController();
let events = [];

async function shutdown() {
  sse.abort();
  try { await fetch(base + '/api/shutdown', { method: 'POST', signal: AbortSignal.timeout(1000) }); } catch { /* ignore */ }
  await sleep(300);
  if (!childExited) child.kill();
  if (!keepTemp) await fs.rm(tmp, { recursive: true, force: true });
}

async function listenSse() {
  const res = await fetch(base + '/events', { signal: sse.signal });
  const decoder = new TextDecoder();
  let buffer = '';
  (async () => {
    try {
      for await (const chunk of res.body) {
        buffer += decoder.decode(chunk, { stream: true });
        let cut;
        while ((cut = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, cut); buffer = buffer.slice(cut + 2);
          let event = 'message'; let id; const data = [];
          for (const line of block.split('\n')) {
            if (line.startsWith('event:')) event = line.slice(6).trim();
            else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
            else if (line.startsWith('id:')) id = line.slice(3).trim();
          }
          if (!data.length) continue;
          const raw = data.join('\n');
          let parsed; try { parsed = JSON.parse(raw); } catch { parsed = raw; }
          events.push({ event, ...(id !== undefined ? { id } : {}), data: parsed });
        }
      }
    } catch { /* aborted */ }
  })();
}

const getText = async p => {
  const res = await fetch(base + p, { signal: AbortSignal.timeout(30000) });
  return { status: res.status, text: await res.text() };
};
const getJson = async p => JSON.parse((await getText(p)).text);
const post = async (p, body) => {
  const res = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}), signal: AbortSignal.timeout(60000) });
  return { status: res.status, text: await res.text() };
};
const writeFiles = async edits => { for (const [file, text] of Object.entries(edits)) { await fs.mkdir(path.dirname(path.join(repo, file)), { recursive: true }); await fs.writeFile(path.join(repo, file), text); } };
const fileSafe = id => id.replaceAll(':', '__');   // ':' is illegal in Windows file names
const waitUpdate = (since, what) => until(() => events.slice(since).find(e => e.event === 'update' && !e.data?.noop && (e.data?.changed?.length || e.data?.treeAdded?.length)), what, 60000);

const manifest = { version: 1, capturedAt: new Date().toISOString(), source: 'real-backend-capture', stages: [], omissions: [] };
let totalBytes = 0;

async function captureTo(dir, { stageId }) {
  await fs.mkdir(path.join(dir, 'diagrams'), { recursive: true });
  const save = async (name, text) => { totalBytes += Buffer.byteLength(text); await fs.writeFile(path.join(dir, name), text); };
  const catalog = await getText('/api/catalog');
  await save('catalog.json', catalog.text);
  const ids = JSON.parse(catalog.text).diagrams.map(d => d.id);
  for (const id of ids) {
    let p;
    if (id.startsWith('custom:')) p = '/api/authored/' + id.slice('custom:'.length);
    else if (id.startsWith('watch:') || id === 'ai-windows-3d') {
      manifest.omissions.push({ stage: stageId, diagramId: id, reason: id === 'ai-windows-3d' ? 'served only as HTML (/view/ai-windows-3d.html), no JSON route' : 'watch-focus entries have no JSON route; see watches.json' });
      continue;
    } else p = `/api/diagrams/${id}.json`;
    const r = await getText(p);
    if (r.status !== 200) { manifest.omissions.push({ stage: stageId, diagramId: id, reason: 'HTTP ' + r.status }); continue; }
    if (Buffer.byteLength(r.text) > 2 * 1024 * 1024 && !CORE_IDS.has(id)) { manifest.omissions.push({ stage: stageId, diagramId: id, reason: 'too large' }); continue; }
    await save(path.join('diagrams', fileSafe(id) + '.json'), r.text);
  }
  await save('ideal.json', (await getText('/api/ideal')).text);
  await save('drift.json', (await getText('/api/drift')).text);
  // extras (same layout rules: exact HTTP bodies)
  await save('drift-timeline.json', (await getText('/api/drift/timeline')).text);
  await save('workbench.json', (await getText('/api/workbench?clientId=pico-demo')).text);
  await save('watches.json', (await getText('/api/watches')).text);
}

async function finishStage({ id, label, caption, changedFiles, since, extra = {} }) {
  const dir = path.join(outRoot, id);
  await captureTo(dir, { stageId: id });
  const stageEvents = events.slice(since);
  await fs.writeFile(path.join(dir, 'events.json'), JSON.stringify(stageEvents, null, 2) + '\n');
  manifest.stages.push({ id, label, caption, dir: id, changedFiles, events: [...new Set(stageEvents.map(e => e.event))], ...extra });
  console.log('captured', id, 'events=' + stageEvents.length);
}

let ok = false;
try {
  await fs.rm(outRoot, { recursive: true, force: true });
  await fs.mkdir(outRoot, { recursive: true });
  await until(async () => (await getJson('/health')).ready, 'watcher health (backend log tail: ' + backendLog.slice(-400) + ')', 240000);
  await listenSse();
  await sleep(300);

  // the branch spec: UI must not depend directly on the data layer (matches the ideal architecture's missing ui->data edge)
  let mark = events.length;
  const spec = await post('/api/workspace/spec', { markdown: SPEC });
  if (spec.status !== 200) throw new Error('spec failed: ' + spec.text);
  await sleep(1500);
  {
    const drift = await getJson('/api/drift');
    if (drift.summary.alert + drift.summary.grace + drift.summary.deferred !== 0) throw new Error('baseline is not clean: ' + JSON.stringify(drift.summary));
  }
  await finishStage({ id: '00-baseline', label: '基线', caption: '结账示例的初始状态：界面→服务→数据层，符合理想架构，没有偏离。', changedFiles: [], since: 0 });

  // 01 normal change
  mark = events.length;
  await writeFiles(EDITS.normal);
  await waitUpdate(mark, 'update after the normal change');
  await sleep(1500);
  await finishStage({ id: '01-normal-change', label: '正常改动', caption: '在订单服务模块内新增定价函数，仍符合理想架构，图增量刷新但没有偏离。', changedFiles: Object.keys(EDITS.normal), since: mark });

  // 02 tracked sequence: register like MCP archify_track_user_flow (POST /api/tracked), then change code
  mark = events.length;
  const tracked = await post('/api/tracked', { id: TRACKED_ID, flow: TRACKED_FLOW, visible: true });
  if (tracked.status !== 201) throw new Error('tracked flow failed: ' + tracked.text);
  await sleep(1000);
  const beforeDir = path.join(outRoot, '02-sequence-tracked', 'before');
  await captureTo(beforeDir, { stageId: '02-sequence-tracked/before' });
  await fs.writeFile(path.join(beforeDir, 'track-response.json'), tracked.text);
  await fs.writeFile(path.join(beforeDir, 'events.json'), JSON.stringify(events.slice(mark), null, 2) + '\n');
  const mark2 = events.length;
  await writeFiles(EDITS.sequence);
  await waitUpdate(mark2, 'update after the sequence change');
  await sleep(1500);
  await finishStage({ id: '02-sequence-tracked', label: '时序追踪', caption: '登记了一条被追踪的结账流程；订单服务新增一次审计调用后，时序图多出一步。', changedFiles: Object.keys(EDITS.sequence), since: mark, extra: { beforeDir: '02-sequence-tracked/before', trackedDiagramId: 'custom:' + TRACKED_ID, trackedDiagramFile: fileSafe('custom:' + TRACKED_ID) + '.json' } });

  // 03 violation
  mark = events.length;
  await writeFiles(EDITS.violation);
  await waitUpdate(mark, 'update after the violation');
  let red;
  try {
    red = await until(async () => { const d = await getJson('/api/drift'); return d.summary.alert >= 1 ? d : null; }, 'a red drift', 15000);
  } catch {
    await post('/api/drift/evaluate', {});
    red = await until(async () => { const d = await getJson('/api/drift'); return d.summary.alert >= 1 ? d : null; }, 'a red drift after evaluate', 30000);
  }
  await sleep(1500);
  await finishStage({ id: '03-violation-red', label: '违规变红', caption: 'UI 直接导入数据层，违反“UI 不能直连数据层”，相关模块与依赖边变深红。', changedFiles: Object.keys(EDITS.violation), since: mark });

  // 04 deferred
  mark = events.length;
  const driftId = red.activeAlerts?.[0]?.id || red.entries.find(e => e.status === 'alert').id;
  const deferred = await post(`/api/drift/${driftId}/defer`, { reason: '演示：先放一放，稍后处理' });
  if (deferred.status !== 200) throw new Error('defer failed: ' + deferred.text);
  await fs.mkdir(path.join(outRoot, '04-deferred-light-red'), { recursive: true });
  await fs.writeFile(path.join(outRoot, '04-deferred-light-red', 'defer-response.json'), deferred.text);
  await sleep(1500);
  await finishStage({ id: '04-deferred-light-red', label: '暂缓变浅红', caption: '用户对这条偏离选择“暂缓”，深红降为浅红，仍保留提醒。', changedFiles: [], since: mark, extra: { driftId } });

  if (totalBytes > MAX_BYTES) manifest.warning = 'over size budget: ' + totalBytes;
  await fs.writeFile(path.join(outRoot, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log('total bytes', totalBytes, 'out', outRoot);
  ok = true;
} catch (error) {
  console.error('CAPTURE FAILED:', error.message, error.cause ? '(' + (error.cause.code || error.cause.message) + ')' : '', (error.stack || '').split('\n').slice(1, 4).join(' | '));
  console.error('--- backend log tail ---\n' + backendLog.slice(-1500));
  process.exitCode = 1;
} finally {
  await shutdown();
}
if (!ok) process.exitCode = 1;
