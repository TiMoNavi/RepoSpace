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

// ---------------------------------------------------------------- realistic multi-tier scenario project
function makeModuleFile(imports, funcs) {
  const header = imports.map(([names, from]) => `import { ${names.join(', ')} } from '${from}';`).join('\n');
  const body = funcs.map(([name, exprLines]) => [
    `export async function ${name}(ctx: Record<string, unknown> = {}): Promise<Record<string, unknown>> {`,
    ...exprLines.map(l => `  ${l}`),
    `}`,
  ].join('\n')).join('\n\n');
  return (header ? header + '\n\n' : '') + body + '\n';
}

const FILES = {
  // Tier 3: Infrastructure & Persistence
  'src/infra/config.ts': makeModuleFile([], [
    ['loadRuntimeConfig', ['const env = String(ctx.env ?? "prod");', 'return { env, region: "cn-north", maxRetries: 3, timeoutMs: 2500 };']],
    ['resolveFeatureFlag', ['const key = String(ctx.flag ?? "strict-ledger");', 'return { key, enabled: key.length > 0 };']],
    ['formatTraceHeader', ['const traceId = String(ctx.traceId ?? "trc-001");', 'return { header: `x-trace-${traceId}` };']],
  ]),
  'src/infra/cache-client.ts': makeModuleFile([[['loadRuntimeConfig'], './config.js']], [
    ['readCacheEntry', ['const cfg = await loadRuntimeConfig(ctx);', 'return { hit: false, region: cfg.region, key: ctx.key ?? "default" };']],
    ['writeCacheEntry', ['const cfg = await loadRuntimeConfig(ctx);', 'return { written: true, ttlSeconds: 120, env: cfg.env };']],
    ['invalidatePrefix', ['return { cleared: Number(ctx.count ?? 1) };']],
  ]),
  'src/infra/db-pool.ts': makeModuleFile([[['loadRuntimeConfig', 'formatTraceHeader'], './config.js']], [
    ['acquireConnection', ['const cfg = await loadRuntimeConfig(ctx);', 'const trace = await formatTraceHeader(ctx);', 'return { connId: "pg-main", region: cfg.region, trace: trace.header };']],
    ['withTransaction', ['const conn = await acquireConnection(ctx);', 'return { txId: `tx-${conn.connId}`, committed: true };']],
  ]),
  'src/events/event-bus.ts': makeModuleFile([[['formatTraceHeader'], '../infra/config.js']], [
    ['publishDomainEvent', ['const trace = await formatTraceHeader(ctx);', 'return { published: true, topic: ctx.topic ?? "orders", trace: trace.header };']],
    ['enqueueOutboxRecord', ['return { queued: true, partition: 0 };']],
  ]),
  'src/events/telemetry.ts': makeModuleFile([[['publishDomainEvent'], './event-bus.js']], [
    ['recordMetricSpan', ['await publishDomainEvent({ ...ctx, topic: "telemetry.span" });', 'return { recorded: true };']],
    ['emitSloHeartbeat', ['return { healthy: true, latencyMs: 12 };']],
  ]),
  'src/data/order-repository.ts': `import { acquireConnection, withTransaction } from '../infra/db-pool.js';
import { invalidatePrefix } from '../infra/cache-client.js';

export async function saveOrder(order: { id: string; items: string[]; total?: number }): Promise<{ id: string; persisted: boolean }> {
  await acquireConnection({ traceId: order.id });
  await withTransaction({ traceId: order.id });
  await invalidatePrefix({ count: order.items.length });
  return { id: order.id, persisted: true };
}

export async function findOrderById(orderId: string): Promise<{ id: string; status: string }> {
  await acquireConnection({ traceId: orderId });
  return { id: orderId, status: 'CONFIRMED' };
}

export async function appendLedgerEntry(orderId: string, cents: number): Promise<void> {
  await withTransaction({ traceId: orderId, cents });
}
`,
  'src/data/customer-repository.ts': makeModuleFile([[['acquireConnection'], '../infra/db-pool.js'], [['readCacheEntry', 'writeCacheEntry'], '../infra/cache-client.js']], [
    ['loadCustomerTier', ['const cached = await readCacheEntry({ key: "tier" });', 'if (!cached.hit) await acquireConnection(ctx);', 'await writeCacheEntry({ key: "tier" });', 'return { tier: "VIP", creditScore: 790 };']],
    ['loadShippingAddress', ['await acquireConnection(ctx);', 'return { city: "Shanghai", country: "CN", verified: true };']],
  ]),
  'src/data/inventory-repository.ts': makeModuleFile([[['withTransaction'], '../infra/db-pool.js']], [
    ['lockSkuBatch', ['const tx = await withTransaction(ctx);', 'return { locked: true, txId: tx.txId };']],
    ['releaseSkuBatch', ['const tx = await withTransaction(ctx);', 'return { released: true, txId: tx.txId };']],
  ]),

  // Tier 2: Core Domain Services
  'src/risk/auth-guard.ts': makeModuleFile([[['loadCustomerTier'], '../data/customer-repository.js'], [['recordMetricSpan'], '../events/telemetry.js']], [
    ['verifySessionToken', ['await recordMetricSpan({ step: "auth" });', 'const profile = await loadCustomerTier(ctx);', 'return { valid: true, tier: profile.tier };']],
    ['evaluateFraudRisk', ['const profile = await loadCustomerTier(ctx);', 'return { passed: Number(profile.creditScore) > 600, score: 12 };']],
  ]),
  'src/pricing/promotion-engine.ts': makeModuleFile([[['loadCustomerTier'], '../data/customer-repository.js'], [['readCacheEntry'], '../infra/cache-client.js']], [
    ['computeTierDiscount', ['await readCacheEntry({ key: "promo" });', 'const customer = await loadCustomerTier(ctx);', 'return { discountRate: customer.tier === "VIP" ? 0.12 : 0.0 };']],
    ['applyCouponBundle', ['const d = await computeTierDiscount(ctx);', 'return { savingsCents: Math.round(1000 * Number(d.discountRate)) };']],
  ]),
  'src/pricing/tax-calculator.ts': makeModuleFile([[['loadShippingAddress'], '../data/customer-repository.js']], [
    ['calculateRegionalTax', ['const addr = await loadShippingAddress(ctx);', 'return { taxRate: addr.country === "CN" ? 0.06 : 0.08 };']],
  ]),
  'src/inventory/reservation-service.ts': makeModuleFile([[['lockSkuBatch', 'releaseSkuBatch'], '../data/inventory-repository.js'], [['publishDomainEvent'], '../events/event-bus.js']], [
    ['reserveCartInventory', ['const lock = await lockSkuBatch(ctx);', 'await publishDomainEvent({ topic: "inventory.reserved" });', 'return { reservationId: `rsv-${lock.txId}`, ok: true };']],
    ['rollbackReservation', ['await releaseSkuBatch(ctx);', 'return { rolledBack: true };']],
  ]),
  'src/payment/payment-gateway.ts': makeModuleFile([[['evaluateFraudRisk'], '../risk/auth-guard.js'], [['appendLedgerEntry'], '../data/order-repository.js'], [['publishDomainEvent'], '../events/event-bus.js']], [
    ['authorizePaymentIntent', ['const risk = await evaluateFraudRisk(ctx);', 'if (!risk.passed) throw new Error("risk_rejected");', 'await appendLedgerEntry(String(ctx.orderId ?? "ord-0"), Number(ctx.cents ?? 100));', 'await publishDomainEvent({ topic: "payment.authorized" });', 'return { authCode: "AUTH-9981", settled: true };']],
  ]),
  'src/service/order-service.ts': `import { saveOrder, findOrderById } from '../data/order-repository.js';
import { verifySessionToken } from '../risk/auth-guard.js';
import { applyCouponBundle } from '../pricing/promotion-engine.js';
import { calculateRegionalTax } from '../pricing/tax-calculator.js';
import { reserveCartInventory } from '../inventory/reservation-service.js';
import { authorizePaymentIntent } from '../payment/payment-gateway.js';
import { publishDomainEvent } from '../events/event-bus.js';

export async function createOrder(cart: string[]): Promise<{ id: string }> {
  await verifySessionToken({ items: cart.length });
  await applyCouponBundle({ items: cart.length });
  await calculateRegionalTax({});
  await reserveCartInventory({ items: cart });
  const order = { id: \`ord-\${cart.length}\`, items: cart };
  await authorizePaymentIntent({ orderId: order.id, cents: cart.length * 1990 });
  await saveOrder(order);
  await publishDomainEvent({ topic: 'order.created', orderId: order.id });
  return order;
}

export async function queryOrderSummary(orderId: string): Promise<{ id: string; status: string }> {
  return findOrderById(orderId);
}
`,

  // Tier 1: Presentation & Entry Gateways
  'src/gateway/http-router.ts': makeModuleFile([[['createOrder', 'queryOrderSummary'], '../service/order-service.js'], [['verifySessionToken'], '../risk/auth-guard.js'], [['recordMetricSpan'], '../events/telemetry.js']], [
    ['handleCheckoutPost', ['await verifySessionToken(ctx);', 'await recordMetricSpan({ route: "POST /checkout" });', 'const created = await createOrder(["sku-pico-4", "sku-pro-strap"]);', 'return { status: 200, orderId: created.id };']],
    ['handleOrderStatusGet', ['const summary = await queryOrderSummary(String(ctx.orderId ?? "ord-1"));', 'return { status: 200, orderStatus: summary.status };']],
  ]),
  'src/ui/cart-presenter.ts': makeModuleFile([[['recordMetricSpan'], '../events/telemetry.js']], [
    ['formatCartViewModel', ['await recordMetricSpan({ view: "cart" });', 'return { badgeCount: Number(ctx.count ?? 2), currency: "CNY" };']],
  ]),
  'src/ui/checkout.ts': `import { createOrder, queryOrderSummary } from '../service/order-service.js';
import { formatCartViewModel } from './cart-presenter.js';

export async function submitCheckout(cart: string[]): Promise<string> {
  await formatCartViewModel({ count: cart.length });
  const order = await createOrder(cart);
  const summary = await queryOrderSummary(order.id);
  return \`Order \${order.id} (\${summary.status}) confirmed\`;
}
`,
};

const IDEAL = {
  id: 'checkout-ideal',
  title: '电商结账系统的理想三层架构',
  diagram: {
    schema_version: 1,
    diagram_type: 'architecture',
    meta: { title: '电商结账系统的理想三层架构', output: 'checkout-ideal.html', locale: 'zh-CN', animation: 'trace', quality_profile: 'standard' },
    layout: { mode: 'auto' },
    components: [
      { id: 'ui', type: 'frontend', label: '结账界面', explanation: '负责购物车交互与订单确认展示，严禁绕过业务层直连数据库仓储。' },
      { id: 'gateway', type: 'api', label: 'API 路由网关', explanation: '统一 HTTP 接入鉴权、限流与请求路由分发。' },
      { id: 'risk', type: 'security', label: '风控与鉴权', explanation: '校验会话令牌与实时交易反欺诈评分。' },
      { id: 'service', type: 'backend', label: '订单服务', explanation: '核心订单编排枢纽：串联风控、定价、锁库、支付与持久化。' },
      { id: 'pricing', type: 'domain', label: '定价与促销引擎', explanation: '计算会员等级折扣、优惠券叠加与区域税费。' },
      { id: 'inventory', type: 'service', label: '库存履约服务', explanation: '管理 SKU 批次预占锁库与超时回滚释放。' },
      { id: 'payment', type: 'external', label: '支付清算网关', explanation: '对接外部支付渠道预授权并记录资金流水账本。' },
      { id: 'data', type: 'database', label: '订单数据层', explanation: '封装订单、客户与库存核心表读写事务，仅允许领域服务层调用。' },
      { id: 'events', type: 'service', label: '审计与事件总线', explanation: '领域事件异步投递、Outbox 消息队列与全链路遥测埋点。' },
      { id: 'infra', type: 'store', label: '连接池与缓存底座', explanation: '提供数据库连接池事务、分布式缓存与运行时配置中心。' },
    ],
    connections: [
      { id: 'c1', from: 'ui', to: 'service', label: '提交结账单' },
      { id: 'c2', from: 'gateway', to: 'service', label: '路由转发' },
      { id: 'c3', from: 'gateway', to: 'risk', label: '令牌鉴权' },
      { id: 'c4', from: 'service', to: 'risk', label: '风控校验' },
      { id: 'c5', from: 'service', to: 'pricing', label: '优惠与税费' },
      { id: 'c6', from: 'service', to: 'inventory', label: '预占锁库' },
      { id: 'c7', from: 'service', to: 'payment', label: '支付预授权' },
      { id: 'c8', from: 'service', to: 'data', label: '订单落库' },
      { id: 'c9', from: 'pricing', to: 'data', label: '客户等级查询' },
      { id: 'c10', from: 'inventory', to: 'data', label: '库存事务' },
      { id: 'c11', from: 'payment', to: 'data', label: '账本记账' },
      { id: 'c12', from: 'service', to: 'events', label: '发布订单事件' },
      { id: 'c13', from: 'data', to: 'infra', label: '连接池与缓存' },
      { id: 'c14', from: 'events', to: 'infra', label: '追踪上下文' },
    ],
  },
  bindings: {
    ui: { paths: ['src/ui'] },
    gateway: { paths: ['src/gateway'] },
    risk: { paths: ['src/risk'] },
    service: { paths: ['src/service'] },
    pricing: { paths: ['src/pricing'] },
    inventory: { paths: ['src/inventory'] },
    payment: { paths: ['src/payment'] },
    data: { paths: ['src/data'] },
    events: { paths: ['src/events'] },
    infra: { paths: ['src/infra'] },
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
    'src/service/dynamic-pricing.ts': `import { applyCouponBundle } from '../pricing/promotion-engine.js';
import { calculateRegionalTax } from '../pricing/tax-calculator.js';

export async function computeFinalSettlement(prices: number[]): Promise<number> {
  const subtotal = prices.reduce((sum, price) => sum + price, 0);
  const promo = await applyCouponBundle({ subtotal });
  const tax = await calculateRegionalTax({ subtotal });
  return Math.max(0, Math.round((subtotal - Number(promo.savingsCents ?? 0)) * (1 + Number(tax.taxRate ?? 0.06))));
}
`,
    'src/service/order-service.ts': `import { saveOrder, findOrderById } from '../data/order-repository.js';
import { verifySessionToken } from '../risk/auth-guard.js';
import { reserveCartInventory } from '../inventory/reservation-service.js';
import { authorizePaymentIntent } from '../payment/payment-gateway.js';
import { publishDomainEvent } from '../events/event-bus.js';
import { computeFinalSettlement } from './dynamic-pricing.js';

export async function createOrder(cart: string[]): Promise<{ id: string; total: number }> {
  await verifySessionToken({ items: cart.length });
  const total = await computeFinalSettlement(cart.map(() => 1990));
  await reserveCartInventory({ items: cart });
  const order = { id: \`ord-\${cart.length}\`, items: cart, total };
  await authorizePaymentIntent({ orderId: order.id, cents: total });
  await saveOrder(order);
  await publishDomainEvent({ topic: 'order.created', orderId: order.id });
  return order;
}

export async function queryOrderSummary(orderId: string): Promise<{ id: string; status: string }> {
  return findOrderById(orderId);
}
`,
  },
  sequence: {
    'src/service/compliance-audit.ts': `import { publishDomainEvent } from '../events/event-bus.js';

export async function recordComplianceAudit(orderId: string, totalCents: number): Promise<void> {
  await publishDomainEvent({ topic: 'compliance.audit', orderId, totalCents });
}
`,
    'src/service/order-service.ts': `import { saveOrder, findOrderById } from '../data/order-repository.js';
import { verifySessionToken } from '../risk/auth-guard.js';
import { reserveCartInventory } from '../inventory/reservation-service.js';
import { authorizePaymentIntent } from '../payment/payment-gateway.js';
import { publishDomainEvent } from '../events/event-bus.js';
import { computeFinalSettlement } from './dynamic-pricing.js';
import { recordComplianceAudit } from './compliance-audit.js';

export async function createOrder(cart: string[]): Promise<{ id: string; total: number }> {
  await verifySessionToken({ items: cart.length });
  const total = await computeFinalSettlement(cart.map(() => 1990));
  await reserveCartInventory({ items: cart });
  const order = { id: \`ord-\${cart.length}\`, items: cart, total };
  await authorizePaymentIntent({ orderId: order.id, cents: total });
  await saveOrder(order);
  await recordComplianceAudit(order.id, total);
  await publishDomainEvent({ topic: 'order.created', orderId: order.id });
  return order;
}

export async function queryOrderSummary(orderId: string): Promise<{ id: string; status: string }> {
  return findOrderById(orderId);
}
`,
  },
  violation: {
    'src/ui/checkout.ts': `import { createOrder, queryOrderSummary } from '../service/order-service.js';
import { saveOrder } from '../data/order-repository.js';
import { formatCartViewModel } from './cart-presenter.js';

export async function submitCheckout(cart: string[]): Promise<string> {
  await formatCartViewModel({ count: cart.length });
  const order = await createOrder(cart);
  await saveOrder({ id: order.id, items: cart, total: order.total });
  const summary = await queryOrderSummary(order.id);
  return \`Order \${order.id} (\${summary.status}) confirmed\`;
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
