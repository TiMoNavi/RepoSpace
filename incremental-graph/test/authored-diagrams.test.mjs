import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AuthoredDiagrams } from '../src/lib/authored-diagrams.mjs';
import { IncrementalIndex } from '../src/lib/incremental-index.mjs';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('tracks one authored user flow and keeps plan diagrams static', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));
  const projectRoot = path.join(workspace, 'project');
  const dataRoot = path.join(workspace, 'data');
  await fs.cp(path.join(appRoot, 'fixtures/checkout-app'), projectRoot, { recursive: true });
  const flow = {
    id: 'checkout-flow',
    title: '用户结账流程',
    description: '用户提交购物车并得到订单确认',
    sourceFiles: ['src/ui/checkout.ts'],
    participants: [
      { id: 'user', type: 'external', label: '用户' },
      { id: 'checkout', type: 'frontend', label: '结账页面', sourceFile: 'src/ui/checkout.ts' },
    ],
    steps: [
      { from: 'user', to: 'checkout', label: '提交结账' },
      { from: 'checkout', trace: { file: 'src/ui/checkout.ts', function: 'submitCheckout', depth: 4 } },
    ],
  };
  const index = new IncrementalIndex({ projectRoot, dataRoot, render: false, enabledViews: ['dependency-3d', 'functional-architecture', 'file-tree'] });
  await index.initialize();
  const authored = new AuthoredDiagrams({ dataRoot });

  const published = await authored.publishTracked('checkout-flow', flow, index.graph);
  assert.equal(published.diagram.mode, 'tracked');
  await assert.rejects(() => authored.publishTracked('checkout-flow', flow, index.graph, true, 'stale-digest'), /Diagram changed since it was read/);
  await assert.rejects(() => authored.publishTracked('checkout-flow', flow, index.graph), /pass expectedDigest/);
  assert.deepEqual(new Set(published.diagram.scope), new Set([
    'src/ui/checkout.ts', 'src/service/order-service.ts', 'src/data/order-repository.ts',
  ]));
  const original = await authored.read('checkout-flow');
  assert.ok(original.messages.some(message => message.label === 'saveOrder()'));

  await fs.mkdir(path.join(projectRoot, 'src', 'util'), { recursive: true });
  await fs.writeFile(path.join(projectRoot, 'src/util/unrelated.ts'), 'export const helper = () => true;\n');
  const unrelated = await index.update(['src/util/unrelated.ts']);
  assert.deepEqual(await authored.refreshTracked(index.graph, new Set([...unrelated.changed, ...unrelated.relinked])), []);

  await fs.writeFile(path.join(projectRoot, 'src/data/stock-repository.ts'), 'export function checkStock() { return true; }\n');
  const serviceFile = path.join(projectRoot, 'src/service/order-service.ts');
  const service = await fs.readFile(serviceFile, 'utf8');
  await fs.writeFile(serviceFile, "import { checkStock } from '../data/stock-repository.js';\n" + service.replace('  const order =', '  checkStock();\n  const order ='));
  const update = await index.update(['src/data/stock-repository.ts', 'src/service/order-service.ts']);
  assert.ok(update.changeSet.semanticImpact);
  assert.ok(update.changeSet.files.find(item => item.path === 'src/service/order-service.ts').functionsModified.some(item => item.after.name === 'createOrder'));
  const refreshed = await authored.refreshTracked(index.graph, new Set([...update.changed, ...update.relinked]), update.changeSet);
  assert.equal(refreshed.length, 1);
  const latest = await authored.read('checkout-flow');
  assert.ok(latest.messages.some(message => message.label === 'checkStock()'));
  assert.ok(latest.meta.subtitle.includes('代码追踪图'));
  const pending = await authored.pendingReviews();
  assert.equal(pending.length, 1);
  assert.equal(pending[0].review.changeId, update.changeSet.id);
  assert.ok(pending[0].review.files.some(item => item.path === 'src/service/order-service.ts'));
  assert.equal((await authored.list()).find(item => item.id === 'checkout-flow').status, '代码追踪 · 待语义复核');
  await assert.rejects(() => authored.confirmReview('checkout-flow', {
    changeId: update.changeSet.id, expectedDigest: 'stale',
  }), /changed since it was reviewed/);
  const confirmed = await authored.confirmReview('checkout-flow', {
    changeId: update.changeSet.id, expectedDigest: pending[0].digest,
  });
  assert.equal(confirmed.status, 'reviewed');
  assert.equal((await authored.pendingReviews()).length, 0);

  const planned = await authored.publish('checkout-plan', latest, true, 'plan');
  assert.equal(planned.diagram.mode, 'plan');
  const planJson = await authored.read('checkout-plan');
  assert.ok(planJson.meta.subtitle.includes('规划图 · 尚未实现'));
  assert.equal((await authored.list()).find(item => item.id === 'checkout-plan').status, '规划 · 尚未实现');
  assert.ok((await fs.stat(authored.htmlPath('checkout-plan'))).size > 1000);
});
