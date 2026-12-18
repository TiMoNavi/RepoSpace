import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WorkspaceStore } from '../src/lib/workspace-store.mjs';
import { AuthoredDiagrams } from '../src/lib/authored-diagrams.mjs';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const SAMPLE_EXPLAINER_MD = `# 为什么结账服务不能让 UI 直接访问数据库？ {#checkout-layering}

**核心结论**：UI 必须经由 \`OrderService\` 统一校验风控与库存后再落库，否则会绕过幂等与审计链路。

- \`OrderService\` 负责统一事务边界与风控拦截。
- \`OrderRepo\` 只暴露数据持久化能力，不感知前端状态。
- 偏离检测引擎会把 \`src/ui -> src/data\` 标为深红越界告警。

@answer scope="RepoSpace · 分层架构 · 结账主链路"
@meta locale=zh-CN

## 请求如何经过三层？ {#request-flow}

@sequence id=checkout-seq title="结账三层调用链"
| actor ui | 结账前端 | frontend |
| actor svc | 订单服务 | backend |
| actor db | 订单仓储 | database |
| ui | svc | 提交订单与风控校验 |
| svc | db | 事务写入订单 |
| db | svc | 返回订单号 | return |
| svc | ui | 返回确认结果 | return |
`;

test('AuthoredDiagrams.publishExplainer renders native Archify .archify.md to standalone HTML and mirrors to .repospace/', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-explainer-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));

  const store = new WorkspaceStore({ projectRoot: workspace });
  const authored = new AuthoredDiagrams({ dataRoot: path.join(workspace, 'data'), workspaceStore: store });

  const published = await authored.publishExplainer('checkout-why', SAMPLE_EXPLAINER_MD, { repoRoot: workspace });
  assert.equal(published.diagram.type, 'explainer');
  assert.equal(published.diagram.mode, 'explainer');
  assert.equal(published.diagram.status, '一句话解释页');
  assert.match(published.diagram.title, /为什么结账服务不能让 UI 直接访问数据库/);
  assert.match(published.diagram.conclusion, /核心结论/);
  assert.ok((await fs.stat(authored.htmlPath('checkout-why'))).size > 5000, 'renders complete interactive explainer HTML');
  assert.ok(fsSync.existsSync(path.join(workspace, '.repospace', 'branches', store.currentBranch().branchSlug, 'explainers', 'checkout-why.archify.md')));

  const readBack = await authored.read('checkout-why');
  assert.equal(readBack.diagram_type, 'explainer');
  assert.match(readBack.markdown, /checkout-seq/);

  const deleted = await authored.delete('checkout-why');
  assert.equal(deleted.deleted, true);
});

test('Blueprint update proposals compute real Archify architecture-delta changeRows', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-delta-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));

  const store = new WorkspaceStore({ projectRoot: workspace });
  const authored = new AuthoredDiagrams({ dataRoot: path.join(workspace, 'data'), workspaceStore: store });

  const planV1 = {
    schema_version: 1,
    diagram_type: 'architecture',
    meta: { title: '结账理想架构' },
    layout: { mode: 'auto' },
    components: [
      { id: 'ui', type: 'frontend', label: 'UI 层' },
      { id: 'svc', type: 'backend', label: '服务层' },
    ],
    connections: [
      { id: 'c-ui-svc', from: 'ui', to: 'svc', label: '调用服务' },
    ],
  };
  const v1 = await authored.publish('arch-delta-plan', planV1, true, 'plan');

  const planV2 = {
    ...planV1,
    components: [
      { id: 'ui', type: 'frontend', label: 'UI 门户层' },
      { id: 'svc', type: 'backend', label: '服务层' },
      { id: 'cache', type: 'database', label: 'Redis 缓存' },
    ],
    connections: [
      { id: 'c-ui-svc', from: 'ui', to: 'svc', label: '调用服务' },
      { id: 'c-svc-cache', from: 'svc', to: 'cache', label: '读写缓存' },
    ],
  };
  const proposed = await authored.proposePlanUpdate('arch-delta-plan', planV2, {
    expectedDigest: v1.diagram.digest,
    reason: '新增缓存层并重命名 UI 层',
  });
  assert.equal(proposed.pendingApproval, true);
  assert.equal(proposed.proposal.diff.archifyDelta?.engine, 'archify-architecture-delta');
  assert.ok(Array.isArray(proposed.proposal.diff.archifyDelta?.changeRows));
  assert.ok(proposed.proposal.diff.archifyDelta.changeRows.length >= 2, 'captures added cache, connection, and modified UI label');
});
