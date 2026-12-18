import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSourceFile, CodeGraph } from '../src/lib/source-index.mjs';
import { compareBlueprintWithCode } from '../src/lib/blueprint-alignment.mjs';
import { ModuleResolver, legacyModuleOf, sourceRootOf } from '../src/lib/module-resolver.mjs';
import { WorkspaceStore } from '../src/lib/workspace-store.mjs';
import { DriftEngine, applyDriftOverlayToDiagram } from '../src/lib/drift-engine.mjs';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const B = 'app/src/main/java/com/shop';
const MIN = 60_000;
const T0 = Date.parse('2026-12-18T10:00:00.000Z');
const at = m => new Date(T0 + m * MIN);

const ui = `package com.shop.ui\nimport com.shop.domain.PlaceOrder\nclass CartScreen { fun click() = PlaceOrder().run() }\n`;
const domain = `package com.shop.domain\nimport com.shop.data.OrderRepo\nclass PlaceOrder { fun run() = OrderRepo().save() }\n`;
const dataClean = `package com.shop.data\nclass OrderRepo { fun save() = 1 }\n`;
const dataBad = `package com.shop.data\nimport com.shop.ui.CartScreen\nclass OrderRepo { fun save() = CartScreen() }\n`;

const source = (extra = {}) => ({
  [`${B}/ui/CartScreen.kt`]: ui,
  [`${B}/domain/PlaceOrder.kt`]: domain,
  [`${B}/data/OrderRepo.kt`]: dataClean,
  ...extra,
});
const parse = texts => Object.fromEntries(Object.entries(texts).map(([p, t]) => [p, parseSourceFile(p, t)]));
const plan = { schema_version: 1, diagram_type: 'architecture', meta: { title: 'shop' }, components: [], connections: [] };
const compare = (graph, rules) => compareBlueprintWithCode({ id: 'shop', title: 'shop' }, plan, graph, [...graph.files.keys()], { extraRules: rules });
const snapshot = graph => JSON.stringify({
  modules: [...graph.modules].sort(([a], [b]) => a.localeCompare(b)),
  edges: [...graph.edges].sort(([a], [b]) => a.localeCompare(b)),
});

test('module ids: Kotlin/Java source sets split by package layer, everything else keeps the two-level rule', () => {
  const graph = new CodeGraph(parse(source()));
  assert.deepEqual([...graph.modules.keys()].sort(), [`${B}/data`, `${B}/domain`, `${B}/ui`]);
  // Sub-packages roll up into their top layer.
  const resolver = new ModuleResolver();
  resolver.rebuild([`${B}/ui/A.kt`, `${B}/ui/cart/B.kt`, `${B}/data/C.kt`]);
  assert.equal(resolver.moduleOf(`${B}/ui/cart/B.kt`), `${B}/ui`);
  // Tests live in a different source set and are not mixed into production modules.
  assert.equal(sourceRootOf('app/src/test/java/com/shop/ui/AT.kt').root, 'app/src/test/java');
  // Non-Kotlin paths are unchanged.
  assert.equal(legacyModuleOf('src/ui/Button.ts'), 'src/ui');
  assert.equal(legacyModuleOf('index.ts'), '(root)');
  const ts = new CodeGraph({ 'src/a/x.ts': parseSourceFile('src/a/x.ts', 'export const x = 1;\n') });
  assert.deepEqual([...ts.modules.keys()], ['src/a']);
});

test('layering rules fire on Kotlin by full path or by short layer name, and clean code stays clean', () => {
  const clean = new CodeGraph(parse(source()));
  assert.deepEqual(compare(clean, { layers: ['ui', 'domain', 'data'], forbidden: [] }).violations, []);

  const bad = new CodeGraph(parse(source({ [`${B}/data/OrderRepo.kt`]: dataBad })));
  for (const rules of [
    { layers: ['ui', 'domain', 'data'], forbidden: [] },
    { layers: [`${B}/ui`, `${B}/domain`, `${B}/data`], forbidden: [] },
  ]) {
    const violations = compare(bad, rules).violations;
    assert.equal(violations.length, 1);
    assert.equal(violations[0].kind, 'layer-violation');
    assert.deepEqual(violations[0].affectedModules, [`${B}/data`, `${B}/ui`]);
    assert.ok(violations[0].affectedFiles.includes(`${B}/data/OrderRepo.kt`));
  }
  const forbidden = compare(bad, { layers: [], forbidden: [{ from: 'data', to: 'ui', reason: '数据层不能依赖界面' }] }).violations;
  assert.equal(forbidden[0]?.kind, 'forbidden-edge');
});

test('incrementally maintained modules and edges equal a from-scratch graph, even when the shared package prefix moves', () => {
  const texts = source();
  const files = parse(texts);
  const graph = new CodeGraph({ ...files });

  const edit = (p, t) => { files[p] = parseSourceFile(p, t); graph.apply(files, [p]); };
  const remove = p => { delete files[p]; graph.apply(files, [p]); };
  const check = label => assert.equal(snapshot(graph), snapshot(new CodeGraph({ ...files })), label);

  check('initial');
  edit(`${B}/ui/cart/CartItem.kt`, `package com.shop.ui.cart\nimport com.shop.data.OrderRepo\nclass CartItem { val r = OrderRepo() }\n`);
  check('sub-package rolls into ui');
  edit(`${B}/MainApp.kt`, `package com.shop\nimport com.shop.ui.CartScreen\nclass MainApp { val s = CartScreen() }\n`);
  check('a file at the package root');
  edit(`${B}/data/OrderRepo.kt`, dataBad);
  check('edit introduces a back edge');
  remove(`${B}/domain/PlaceOrder.kt`);
  check('delete a file');
  // Removing every file outside ui/ moves the shared prefix deeper (com/shop -> com/shop/ui).
  for (const p of Object.keys(files).filter(p => !p.includes('/ui/'))) remove(p);
  check('prefix moves deeper');
  edit(`${B}/net/Api.kt`, `package com.shop.net\nclass Api\n`);
  check('prefix moves back');
});

test('Kotlin drift end to end: precise module tint, distinct drifts, quiet-time alert, defer, then resolved', async t => {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', '.case-kotlin-drift-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));
  const store = new WorkspaceStore({ projectRoot: workspace });
  const engine = new DriftEngine({ workspaceStore: store, gracePeriodMs: 10 * MIN, graceTurns: 0, gracePolicy: 'either' });
  const rules = { layers: ['ui', 'domain', 'data'], forbidden: [] };

  // Two different violations in the same Gradle module must stay two drifts.
  const twoBad = {
    [`${B}/data/OrderRepo.kt`]: dataBad,
    [`${B}/domain/PlaceOrder.kt`]: `package com.shop.domain\nimport com.shop.data.OrderRepo\nimport com.shop.ui.CartScreen\nclass PlaceOrder { fun run() = OrderRepo().save() + CartScreen().hashCode() }\n`,
  };
  const files = parse(source(twoBad));
  const graph = new CodeGraph({ ...files });
  const evaluate = (turnId, minute, touchedFiles = []) => engine.evaluate({
    reports: [compare(graph, rules)], graph, turn: { turnId }, touchedFiles, now: at(minute),
  });

  const first = evaluate('t1', 0, [`${B}/data/OrderRepo.kt`]);
  assert.equal(first.overlays.summary.grace, 2, 'data->ui and domain->ui are separate drifts');
  assert.equal(first.overlays.summary.alert, 0);

  assert.equal(engine.tick({ now: at(5) }).changed, false);
  const late = engine.tick({ now: at(11) });
  assert.equal(late.newlyAlerted.length, 2, 'quiet time ran out with no further edit');

  const overlays = engine.getOverlays();
  assert.equal(overlays.byModule[`${B}/data`].visualState, 'red');
  assert.equal(overlays.byModule[`${B}/ui`].visualState, 'red');
  assert.equal(overlays.byModule[`${B}/domain`].visualState, 'red', 'domain->ui is also a violation here');

  // The 3D graph is tinted per layer, not as one blob.
  const tinted = applyDriftOverlayToDiagram(graph.atlasInput(), overlays);
  const stateOf = id => tinted.graph.modules.find(m => m.id === id)?.driftState;
  assert.equal(stateOf(`${B}/data`), 'red');

  // User defers one; it turns light red and leaves the AI's alert list, the other stays red.
  const dataDrift = overlays.activeAlerts.find(a => a.from === `${B}/data`);
  engine.defer(dataDrift.id, { reason: '下周重构' });
  const afterDefer = engine.getOverlays();
  assert.equal(afterDefer.activeAlerts.length, 1);
  assert.equal(afterDefer.summary.deferred, 1);

  // Fix both back edges: everything resolves.
  const fixed = parse(source());
  for (const p of Object.keys(fixed)) files[p] = fixed[p];
  graph.apply(files, Object.keys(fixed));
  const resolved = evaluate('t2', 20);
  assert.equal(resolved.overlays.summary.alert + resolved.overlays.summary.deferred + resolved.overlays.summary.grace, 0);
  assert.equal(resolved.overlays.summary.resolved, 2);
});

test('the repository\'s real Android/PICO Kotlin client splits into real layers', async t => {
  const frontends = path.join(appRoot, 'frontends');
  const found = {};
  const walk = async dir => {
    for (const entry of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { if (!['build', '.gradle', 'node_modules'].includes(entry.name)) await walk(full); }
      else if (entry.name.endsWith('.kt')) {
        const rel = path.relative(appRoot, full).split(path.sep).join('/');
        found[rel] = parseSourceFile(rel, await fs.readFile(full, 'utf8'));
      }
    }
  };
  await walk(frontends);
  if (!Object.keys(found).length) return t.skip('no Kotlin frontends in this checkout');
  const graph = new CodeGraph(found);
  const ids = [...graph.modules.keys()];
  assert.ok(ids.length >= 5, `expected several layers, got ${ids.length}`);
  assert.ok(ids.some(id => id.endsWith('/visualization')));
  assert.ok(!ids.some(id => /^frontends\/(android|pico)$/.test(id)), 'no single module swallowing a whole app');
});
