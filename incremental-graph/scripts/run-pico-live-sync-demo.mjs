#!/usr/bin/env node
// Interactive / auto-looping live code sync scenario on port 4173 for PICO Space Pro (`picov2`).
// Creates a real checkout TypeScript project, starts incremental-graph watch on 0.0.0.0:4173,
// sets the architecture rule `禁止依赖: src/ui -> src/data`, and mutates real `.ts` files step-by-step
// so open PICO windows (Architecture + File Tree + 3D Dependency Tree) synchronize and flash/turn red together.
//
// Usage:
//   node scripts/run-pico-live-sync-demo.mjs [--port 4173] [--interval-ms 6000] [--once]
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const port = Number(argOf('--port', '4173'));
const intervalMs = Number(argOf('--interval-ms', '6500'));
const runOnce = argv.includes('--once');

const sleep = ms => new Promise(r => setTimeout(r, ms));

const BASELINE_FILES = {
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

const demoRoot = path.join(os.tmpdir(), 'repospace-pico-live-demo');
const repoDir = path.join(demoRoot, 'checkout-repo');
const dataDir = path.join(demoRoot, 'graph-data');

async function writeTree(files, removeFiles = []) {
  for (const rel of removeFiles) {
    await fs.rm(path.join(repoDir, rel), { force: true });
  }
  for (const [rel, content] of Object.entries(files)) {
    const target = path.join(repoDir, rel);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content, 'utf8');
  }
}

await fs.rm(demoRoot, { recursive: true, force: true });
await writeTree(BASELINE_FILES);
await fs.mkdir(path.join(repoDir, '.repospace', 'ideal'), { recursive: true });
await fs.writeFile(path.join(repoDir, '.repospace', 'ideal', 'checkout-ideal.json'), JSON.stringify(IDEAL, null, 2) + '\n');

console.log(`[pico-live-demo] Workspace ready at: ${repoDir}`);
console.log(`[pico-live-demo] Starting Archify live backend on http://127.0.0.1:${port} ...`);

const child = spawn(process.execPath, [
  path.join(appRoot, 'src', 'cli.mjs'),
  'watch',
  '--source', repoDir,
  '--out', dataDir,
  '--host', '0.0.0.0',
  '--port', String(port),
  '--sync-mode', 'hybrid',
  '--drift-grace-ms', '0',
  '--drift-grace-turns', '1',
], { cwd: appRoot, stdio: 'inherit', windowsHide: true });

const base = `http://127.0.0.1:${port}`;
const post = (p, body) => fetch(base + p, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body ?? {}),
});

const cleanup = async () => {
  try { await post('/api/shutdown', {}); } catch {}
  child.kill();
  process.exit(0);
};
process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);

const deadline = Date.now() + 90_000;
while (Date.now() < deadline) {
  try {
    const res = await fetch(base + '/health');
    const json = await res.json();
    if (json.ready) break;
  } catch {}
  await sleep(300);
}

await post('/api/workspace/spec', { markdown: SPEC });
console.log('[pico-live-demo] Rule registered: 禁止依赖 src/ui -> src/data');

const STEPS = [
  {
    name: '01-normal-change (新增 src/service/pricing.ts，白闪并出现新节点)',
    run: () => writeTree({
      'src/service/pricing.ts': `export function totalPrice(prices: number[]): number {\n  return prices.reduce((s, p) => s + p, 0);\n}\n`,
      'src/service/order-service.ts': `import { saveOrder } from '../data/order-repository.js';\nimport { totalPrice } from './pricing.js';\n\nexport async function createOrder(cart: string[]): Promise<{ id: string; total: number }> {\n  const order = { id: \`ord-\${cart.length}\`, items: cart, total: totalPrice(cart.map(() => 1)) };\n  await saveOrder(order);\n  return order;\n}\n`,
    }),
  },
  {
    name: '02-audit-added (新增 src/service/audit.ts，目录树与调用链继续增长)',
    run: () => writeTree({
      'src/service/audit.ts': `export async function recordAudit(orderId: string): Promise<void> {\n  await Promise.resolve(orderId);\n}\n`,
      'src/service/order-service.ts': `import { saveOrder } from '../data/order-repository.js';\nimport { totalPrice } from './pricing.js';\nimport { recordAudit } from './audit.js';\n\nexport async function createOrder(cart: string[]): Promise<{ id: string; total: number }> {\n  const order = { id: \`ord-\${cart.length}\`, items: cart, total: totalPrice(cart.map(() => 1)) };\n  await saveOrder(order);\n  await recordAudit(order.id);\n  return order;\n}\n`,
    }),
  },
  {
    name: '03-violation-red (src/ui/checkout.ts 违规直连 src/data -> 三窗同刻爆红！)',
    run: async () => {
      await writeTree({
        'src/ui/checkout.ts': `import { createOrder } from '../service/order-service.js';\nimport { saveOrder } from '../data/order-repository.js';\n\nexport async function submitCheckout(cart: string[]): Promise<string> {\n  const order = await createOrder(cart);\n  await saveOrder({ id: order.id, items: cart });\n  return \`Order \${order.id} confirmed\`;\n}\n`,
      });
      await sleep(800);
      try { await post('/api/drift/evaluate', {}); } catch {}
    },
  },
  {
    name: '00-reset-baseline (修复违规，回到干净基线)',
    run: async () => {
      await writeTree(BASELINE_FILES, ['src/service/pricing.ts', 'src/service/audit.ts']);
      await sleep(800);
      try { await post('/api/drift/evaluate', {}); } catch {}
    },
  },
];

do {
  for (const step of STEPS) {
    await sleep(intervalMs);
    console.log(`[pico-live-demo] >>> ${step.name}`);
    await step.run();
  }
} while (!runOnce);
