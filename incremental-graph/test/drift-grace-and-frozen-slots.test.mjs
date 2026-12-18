import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { WorkspaceStore } from '../src/lib/workspace-store.mjs';
import { DriftEngine } from '../src/lib/drift-engine.mjs';
import { DiagramHistory } from '../src/lib/diagram-history.mjs';
import { WorkbenchStore } from '../src/lib/workbench-store.mjs';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIN = 60_000;
const T0 = Date.parse('2026-12-18T10:00:00.000Z');
const at = minutes => new Date(T0 + minutes * MIN);

async function tempStore(t, prefix) {
  const workspace = await fs.mkdtemp(path.join(appRoot, 'test', prefix));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));
  return { workspace, store: new WorkspaceStore({ projectRoot: workspace }) };
}

function report(modules = ['src/data', 'src/ui'], files = ['src/ui/a.ts', 'src/data/db.ts']) {
  return {
    violations: [{
      blueprintId: 'plan', kind: 'forbidden-edge', severity: 'critical',
      title: 'UI 直连数据层', reason: 'UI 不应依赖数据层',
      from: 'src/ui', to: 'src/data',
      affectedModules: modules, affectedFiles: files,
      affectedEdges: [{ from: 'src/ui', to: 'src/data' }],
    }],
  };
}

test('grace counts time and turns the affected code was left alone, not time since first seen', async t => {
  const { store } = await tempStore(t, '.case-grace-quiet-');
  const engine = new DriftEngine({ workspaceStore: store, gracePeriodMs: 10 * MIN, graceTurns: 2, gracePolicy: 'either' });

  engine.evaluate({ reports: [report()], turn: { turnId: 't1' }, touchedFiles: ['src/ui/a.ts'], now: at(0) });
  // The AI keeps editing the offending file for 5 turns over 20 minutes: still its work in progress.
  for (let i = 2; i <= 6; i++) {
    const r = engine.evaluate({ reports: [report()], turn: { turnId: 't' + i }, touchedFiles: ['src/ui/a.ts'], now: at(i * 4 - 4) });
    assert.equal(r.overlays.summary.alert, 0, `turn ${i}: still being edited, must stay in the buffer`);
    assert.equal(r.overlays.summary.grace, 1);
  }
  // Now two turns pass that do not touch the affected files.
  engine.evaluate({ reports: [report()], turn: { turnId: 't7' }, touchedFiles: ['src/other/x.ts'], now: at(21) });
  const after = engine.evaluate({ reports: [report()], turn: { turnId: 't8' }, touchedFiles: ['src/other/y.ts'], now: at(22) });
  assert.equal(after.overlays.summary.alert, 1, 'left alone for graceTurns turns -> red');
  assert.equal(after.newlyAlerted.length, 1);
});

test('tick() turns an untouched drift red once the quiet time runs out, with no further code change', async t => {
  const { store } = await tempStore(t, '.case-grace-tick-');
  const engine = new DriftEngine({ workspaceStore: store, gracePeriodMs: 10 * MIN, graceTurns: 0, gracePolicy: 'either' });
  engine.evaluate({ reports: [report()], turn: { turnId: 't1' }, touchedFiles: ['src/ui/a.ts'], now: at(0) });

  const early = engine.tick({ now: at(9) });
  assert.equal(early.changed, false);
  assert.equal(engine.getOverlays().summary.alert, 0);

  const late = engine.tick({ now: at(11) });
  assert.equal(late.changed, true);
  assert.equal(late.newlyAlerted.length, 1);
  assert.equal(engine.getOverlays().summary.alert, 1);
  assert.equal(engine.getOverlays().byModule['src/ui'].visualState, 'red');

  const again = engine.tick({ now: at(60) });
  assert.equal(again.changed, false, 'an alert already raised is not raised twice');
});

test('a deferred drift stays deferred and light red when it spreads to more modules', async t => {
  const { store } = await tempStore(t, '.case-defer-spread-');
  const engine = new DriftEngine({ workspaceStore: store, gracePeriodMs: 0, graceTurns: 0, gracePolicy: 'either' });
  engine.evaluate({ reports: [report()], now: at(0) });
  const [alert] = engine.getOverlays().activeAlerts;
  assert.ok(alert);
  engine.defer(alert.id, { reason: '以后再说' });

  const spread = engine.evaluate({
    reports: [report(['src/data', 'src/ui', 'src/util'], ['src/ui/a.ts', 'src/data/db.ts', 'src/util/u.ts'])],
    now: at(5),
  });
  const overlays = spread.overlays;
  assert.equal(spread.newlyAlerted.length, 0, 'a deferred drift must not alert again');
  assert.equal(overlays.activeAlerts.length, 0);
  assert.equal(overlays.summary.deferred, 1);
  assert.equal(overlays.summary.resolved, 0, 'spreading is not a resolution');
  assert.equal(overlays.entries.filter(e => e.id === alert.id).length, 1, 'same drift, same id');
  assert.equal(overlays.byModule['src/util'].visualState, 'light_red', 'light red follows the spread');
});

test('ledgers written with the old scope-based id are migrated, not re-alerted', async t => {
  const { store } = await tempStore(t, '.case-ledger-migrate-');
  const v = report().violations[0];
  const legacyId = 'drift-' + createHash('sha256')
    .update([v.blueprintId, v.kind, v.from, v.to, ...v.affectedModules.slice().sort()].join('\0'))
    .digest('hex').slice(0, 12);
  const branch = store.currentBranch();
  store.writeDriftLedger({
    version: 1, branch: branch.branch,
    entries: [{
      id: legacyId, blueprintId: v.blueprintId, branch: branch.branch, kind: v.kind, severity: v.severity,
      title: v.title, reason: v.reason, from: v.from, to: v.to,
      affectedModules: v.affectedModules, affectedFiles: v.affectedFiles, affectedEdges: v.affectedEdges,
      status: 'deferred', visualState: 'light_red', firstSeenAt: at(-60).toISOString(), lastSeenAt: at(-1).toISOString(),
      turnsUnfixed: 3, alertedAt: at(-30).toISOString(), deferredAt: at(-10).toISOString(), deferReason: '暂缓', resolvedAt: null,
    }],
  }, branch);

  const engine = new DriftEngine({ workspaceStore: store, gracePeriodMs: 0, graceTurns: 0 });
  const result = engine.evaluate({ reports: [report()], now: at(0) });
  assert.equal(result.newlyAlerted.length, 0);
  const entries = result.overlays.entries.filter(e => e.status !== 'resolved');
  assert.equal(entries.length, 1);
  assert.equal(entries[0].status, 'deferred');
  assert.equal(entries[0].deferReason, '暂缓');
});

test('freezing a slot pins the newest event that contains THAT diagram, and exposes its snapshot url', async t => {
  const { workspace, store } = await tempStore(t, '.case-freeze-own-');
  const history = new DiagramHistory({ dataRoot: path.join(workspace, 'data'), maxEntries: 3 });
  const wb = new WorkbenchStore({ workspaceStore: store, diagramHistory: history });

  const treeV1 = history.record({ at: at(1).toISOString(), source: 'test',
    diagrams: [{ id: 'file-tree', title: 'Tree', type: 'tree', before: null, after: { nodes: [{ id: 'a' }] } }] });
  const galaxy = history.record({ at: at(2).toISOString(), source: 'test',
    diagrams: [{ id: 'galaxy-3d', title: 'Galaxy', type: 'galaxy-3d', before: null, after: { stars: 1 } }] });
  history.record({ at: at(3).toISOString(), source: 'test',
    diagrams: [{ id: 'galaxy-3d', title: 'Galaxy', type: 'galaxy-3d', before: { stars: 1 }, after: { stars: 2 } }] });

  wb.placeSlot('pico', { slotId: 'desk-left', diagramId: 'file-tree' });
  const frozen = wb.freezeSlot('pico', 'desk-left');
  assert.equal(frozen.frozenEventId, treeV1.id, 'the newest event overall holds only galaxy-3d; the slot needs the one with file-tree');
  assert.ok(history.snapshot(frozen.frozenEventId, 'file-tree', 'after'), 'the frozen snapshot is actually readable');

  const state = wb.getState('pico');
  assert.equal(state.slots[0].frozenUrl, `/history/view/${treeV1.id}/file-tree/after`);

  // More events than maxEntries: the frozen one survives, an unrelated one is evicted instead.
  history.record({ at: at(4).toISOString(), source: 'test',
    diagrams: [{ id: 'galaxy-3d', title: 'Galaxy', type: 'galaxy-3d', before: { stars: 2 }, after: { stars: 3 } }] });
  assert.ok(history.read(treeV1.id), 'frozen snapshot survives eviction');
  assert.equal(history.read(galaxy.id), null, 'an unprotected event went instead');
  assert.ok(history.snapshot(treeV1.id, 'file-tree', 'after'));

  // Freezing at an explicit event that never recorded this diagram is refused, not silently wrong.
  const tail = history.list(1)[0];
  assert.throws(() => wb.freezeSlot('pico', 'desk-left', { eventId: tail.id }), /no snapshot of file-tree/);
});

test('freezing an authored diagram uses its custom- history id, and a diagram with no history is refused', async t => {
  const { workspace, store } = await tempStore(t, '.case-freeze-custom-');
  const history = new DiagramHistory({ dataRoot: path.join(workspace, 'data') });
  const wb = new WorkbenchStore({ workspaceStore: store, diagramHistory: history });
  const rec = history.record({ at: at(1).toISOString(), source: 'authored-diagram',
    diagrams: [{ id: 'custom-checkout', title: 'Checkout', type: 'architecture', before: null, after: { components: [] } }] });

  wb.placeSlot('pico', { slotId: 'desk-right', diagramId: 'custom:checkout' });
  assert.equal(wb.freezeSlot('pico', 'desk-right').frozenEventId, rec.id);

  wb.placeSlot('pico', { slotId: 'desk-new', diagramId: 'custom:never-recorded' });
  assert.throws(() => wb.freezeSlot('pico', 'desk-new'), /No history snapshot available/);
});

test('re-pointing a frozen slot at another diagram makes it live again and releases the pin', async t => {
  const { workspace, store } = await tempStore(t, '.case-freeze-repoint-');
  const history = new DiagramHistory({ dataRoot: path.join(workspace, 'data') });
  const wb = new WorkbenchStore({ workspaceStore: store, diagramHistory: history });
  const rec = history.record({ at: at(1).toISOString(), source: 'test',
    diagrams: [{ id: 'file-tree', title: 'Tree', type: 'tree', before: null, after: { nodes: [] } }] });
  wb.placeSlot('pico', { slotId: 's1', diagramId: 'file-tree' });
  wb.freezeSlot('pico', 's1');
  assert.ok(history.index().events.find(e => e.id === rec.id).frozenBySlots?.length);

  const repointed = wb.placeSlot('pico', { slotId: 's1', diagramId: 'galaxy-3d' });
  assert.equal(repointed.mode, 'live');
  assert.equal(repointed.frozenEventId, null);
  assert.equal(history.index().events.find(e => e.id === rec.id).frozenBySlots, undefined);

  const same = wb.placeSlot('pico', { slotId: 's1', diagramId: 'galaxy-3d', pose: { x: 1 } });
  assert.equal(same.diagramId, 'galaxy-3d');
});
