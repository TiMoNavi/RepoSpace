import { createHash } from 'node:crypto';
import { compareBlueprintWithCode } from './blueprint-alignment.mjs';

const DEFAULT_GRACE_PERIOD_MS = Number(process.env.ARCHIFY_DRIFT_GRACE_MS ?? 10 * 60 * 1000);
const DEFAULT_GRACE_TURNS = Number(process.env.ARCHIFY_DRIFT_GRACE_TURNS ?? 2);

// A drift is identified by what is wrong (blueprint, kind, from -> to), NOT by how far
// it has spread. Including the affected modules made a deferred drift look "resolved"
// and a brand new one appear as soon as the violation touched one more module.
function driftKey(violation) {
  const payload = [violation.blueprintId || 'rules', violation.kind || 'drift', violation.from || '', violation.to || ''].join('\0');
  return 'drift-' + createHash('sha256').update(payload).digest('hex').slice(0, 12);
}

// Id formula used before the scope was removed from the key; kept so existing ledgers migrate.
function legacyDriftKey(violation) {
  const payload = [
    violation.blueprintId || 'rules',
    violation.kind || 'drift',
    violation.from || '',
    violation.to || '',
    ...(violation.affectedModules || []).slice().sort(),
  ].join('\0');
  return 'drift-' + createHash('sha256').update(payload).digest('hex').slice(0, 12);
}

const SEVERITY_RANK = { low: 0, medium: 1, high: 2, critical: 3 };

function moduleOfFile(file) {
  const parts = String(file || '').split('/');
  return parts.length > 1 ? parts.slice(0, -1).slice(0, 2).join('/') : '(root)';
}

const normalizeFile = file => String(file || '').replaceAll('\\', '/').replace(/^\.\//, '');

// Does any touched file lie inside what this drift is about?
function touchesEntry(entry, touched, moduleOf = moduleOfFile) {
  if (!touched?.size) return false;
  const files = new Set(entry.affectedFiles || []);
  const modules = new Set(entry.affectedModules || []);
  for (const file of touched) if (files.has(file) || modules.has(moduleOf(file))) return true;
  return false;
}

// Two violations with the same identity but different spread are one drift.
function mergeViolationsById(violations) {
  const merged = new Map();
  for (const violation of violations) {
    const id = driftKey(violation);
    const current = merged.get(id);
    if (!current) {
      merged.set(id, {
        ...violation,
        affectedModules: [...new Set(violation.affectedModules || [])],
        affectedFiles: [...new Set(violation.affectedFiles || [])],
        affectedEdges: [...(violation.affectedEdges || [])],
      });
      continue;
    }
    current.affectedModules = [...new Set([...current.affectedModules, ...(violation.affectedModules || [])])];
    current.affectedFiles = [...new Set([...current.affectedFiles, ...(violation.affectedFiles || [])])];
    const seen = new Set(current.affectedEdges.map(edge => `${edge.from}\0${edge.to}`));
    for (const edge of violation.affectedEdges || []) {
      const key = `${edge?.from}\0${edge?.to}`;
      if (!seen.has(key)) { seen.add(key); current.affectedEdges.push(edge); }
    }
    if ((SEVERITY_RANK[violation.severity] ?? 0) > (SEVERITY_RANK[current.severity] ?? 0)) current.severity = violation.severity;
  }
  return [...merged.entries()];
}

function visualStateForStatus(status) {
  if (status === 'alert') return 'red';
  if (status === 'deferred') return 'light_red';
  return 'none';
}

function mergeVisualState(current, next) {
  if (current === 'red' || next === 'red') return 'red';
  if (current === 'light_red' || next === 'light_red') return 'light_red';
  return 'none';
}

export class DriftEngine {
  constructor({
    workspaceStore,
    gracePeriodMs = DEFAULT_GRACE_PERIOD_MS,
    graceTurns = DEFAULT_GRACE_TURNS,
    gracePolicy = 'either', // 'either' | 'both' | 'time' | 'turns'
    onChange = () => {},
  } = {}) {
    this.workspaceStore = workspaceStore;
    this.gracePeriodMs = Number.isFinite(gracePeriodMs) && gracePeriodMs >= 0 ? gracePeriodMs : DEFAULT_GRACE_PERIOD_MS;
    this.graceTurns = Number.isFinite(graceTurns) && graceTurns >= 0 ? graceTurns : DEFAULT_GRACE_TURNS;
    this.gracePolicy = gracePolicy;
    this.onChange = onChange;
    this.lastBranchSlug = null;
    this.lastEvaluatedAt = null;
    this.ledger = { version: 1, branch: 'default', entries: [] };
  }

  #loadLedger(branchInfo) {
    if (this.lastBranchSlug !== branchInfo.branchSlug) {
      this.ledger = this.workspaceStore
        ? this.workspaceStore.readDriftLedger(branchInfo)
        : { version: 1, branch: branchInfo.branch, entries: [] };
      this.lastBranchSlug = branchInfo.branchSlug;
    }
    return this.ledger;
  }

  #saveLedger(branchInfo) {
    if (this.workspaceStore) {
      this.workspaceStore.writeDriftLedger(this.ledger, branchInfo);
    }
  }

  // The buffer measures how long the code involved has been LEFT ALONE, not how long the
  // drift has existed: while the AI keeps editing the affected files it is still working on it.
  #graceExceeded(entry, nowMs) {
    const lastTouchedMs = Date.parse(entry.lastTouchedAt || entry.firstSeenAt) || nowMs;
    const quietMs = Math.max(0, nowMs - lastTouchedMs);
    const timeExceeded = quietMs >= this.gracePeriodMs;
    const turnsExceeded = this.graceTurns > 0 && (entry.quietTurns || 0) >= this.graceTurns;
    if (this.gracePolicy === 'time') return timeExceeded;
    if (this.gracePolicy === 'turns') return turnsExceeded;
    if (this.gracePolicy === 'both') return timeExceeded && turnsExceeded;
    return timeExceeded || turnsExceeded;
  }

  evaluate({ reports = [], graph = null, treeFiles = [], turn = null, touchedFiles = [], now = new Date() } = {}) {
    const branchInfo = this.workspaceStore ? this.workspaceStore.currentBranch() : { branch: 'default', branchSlug: 'default' };
    const ledger = this.#loadLedger(branchInfo);
    const nowDate = now instanceof Date ? now : new Date(now);
    const nowIso = nowDate.toISOString();
    const nowMs = nowDate.getTime();
    const extraRules = this.workspaceStore ? this.workspaceStore.readRules(branchInfo) : { forbidden: [], layers: [] };

    const activeViolations = [];
    for (const report of reports) {
      for (const v of report?.violations || []) activeViolations.push(v);
    }

    // If there are standalone branch rules (forbidden/layers) and no plan reports ran them, evaluate rules against CodeGraph.
    if (!reports.length && graph && ((extraRules.forbidden?.length || 0) > 0 || (extraRules.layers?.length || 0) >= 2)) {
      const syntheticPlan = {
        diagram_type: 'architecture',
        meta: { id: 'branch-rules', title: `Branch ${branchInfo.branch} Rules` },
        components: [],
        connections: [],
      };
      const ruleReport = compareBlueprintWithCode({ id: 'branch-rules', title: 'Branch Rules' }, syntheticPlan, graph, treeFiles, { extraRules });
      for (const v of ruleReport.violations || []) activeViolations.push(v);
    }

    const byId = new Map(ledger.entries.map(entry => [entry.id, entry]));
    const activeIds = new Set();
    let changed = false;
    const newlyAlerted = [];
    const newlyResolved = [];
    const turnId = turn?.turnId || null;

    const touched = new Set([...(touchedFiles || []), ...(Array.isArray(turn?.files) ? turn.files : [])]
      .filter(file => typeof file === 'string').map(normalizeFile).filter(Boolean));

    for (const [id, violation] of mergeViolationsById(activeViolations)) {
      activeIds.add(id);
      let existing = byId.get(id);

      // Ledgers written before the scope left the id: adopt the old entry under the new id.
      if (!existing) {
        const legacyId = legacyDriftKey(violation);
        const legacy = legacyId !== id ? byId.get(legacyId) : null;
        if (legacy && legacy.status !== 'resolved') {
          byId.delete(legacyId);
          legacy.id = id;
          byId.set(id, legacy);
          existing = legacy;
          changed = true;
        }
      }

      if (!existing || existing.status === 'resolved') {
        const entry = {
          id,
          blueprintId: violation.blueprintId || 'rules',
          branch: branchInfo.branch,
          kind: violation.kind,
          severity: violation.severity || 'high',
          title: violation.title,
          reason: violation.reason,
          from: violation.from || null,
          to: violation.to || null,
          affectedModules: [...new Set(violation.affectedModules || [])].sort(),
          affectedFiles: [...new Set(violation.affectedFiles || [])].sort(),
          affectedEdges: violation.affectedEdges || [],
          status: 'grace',
          transitions: [{ at: nowIso, status: 'grace' }],
          visualState: 'none',
          firstSeenAt: nowIso,
          lastSeenAt: nowIso,
          // The turn that introduced it counts as "touched"; quiet turns start after it.
          lastTouchedAt: nowIso,
          quietTurns: 0,
          turnsUnfixed: turnId ? 1 : 0,
          lastTurnId: turnId,
          alertedAt: null,
          deferredAt: null,
          deferReason: null,
          resolvedAt: null,
        };
        if (this.#graceExceeded(entry, nowMs)) {
          entry.status = 'alert';
          entry.visualState = 'red';
          entry.alertedAt = nowIso;
          noteTransition(entry, 'alert', nowIso);
          newlyAlerted.push(entry);
        }
        byId.set(id, entry);
        changed = true;
        continue;
      }

      // Existing non-resolved entry. A deferred drift stays deferred even if it spreads:
      // the scope is refreshed so the light red follows it, but it is never re-alerted.
      existing.lastSeenAt = nowIso;
      existing.title = violation.title;
      existing.reason = violation.reason;
      existing.severity = violation.severity || existing.severity;
      existing.affectedModules = [...new Set(violation.affectedModules || [])].sort();
      existing.affectedFiles = [...new Set(violation.affectedFiles || [])].sort();
      existing.affectedEdges = violation.affectedEdges || [];
      const newTurn = Boolean(turnId && existing.lastTurnId !== turnId);
      if (existing.status === 'grace') {
        if (touchesEntry(existing, touched, file => (typeof graph?.moduleOf === 'function' ? graph.moduleOf(file) : moduleOfFile(file)))) {
          existing.lastTouchedAt = nowIso;
          existing.quietTurns = 0;
          changed = true;
        } else if (newTurn) {
          existing.quietTurns = (existing.quietTurns || 0) + 1;
          changed = true;
        }
      }
      if (newTurn) {
        existing.turnsUnfixed = (existing.turnsUnfixed || 0) + 1;
        existing.lastTurnId = turnId;
        changed = true;
      }
      if (existing.status === 'grace' && this.#graceExceeded(existing, nowMs)) {
        existing.status = 'alert';
        existing.visualState = 'red';
        existing.alertedAt = nowIso;
        noteTransition(existing, 'alert', nowIso);
        newlyAlerted.push(existing);
        changed = true;
      } else {
        existing.visualState = visualStateForStatus(existing.status);
      }
    }

    // Mark disappeared violations as resolved
    for (const entry of byId.values()) {
      if (!activeIds.has(entry.id) && entry.status !== 'resolved') {
        entry.status = 'resolved';
        entry.visualState = 'none';
        entry.resolvedAt = nowIso;
        noteTransition(entry, 'resolved', nowIso);
        newlyResolved.push(entry);
        changed = true;
      }
    }

    ledger.branch = branchInfo.branch;
    ledger.entries = [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
    this.lastEvaluatedAt = nowIso;

    if (changed || (ledger.entries.length > 0 && this.workspaceStore?.exists())) {
      this.#saveLedger(branchInfo);
    }

    const overlays = this.getOverlays();
    if (changed) {
      this.onChange({
        action: newlyAlerted.length ? 'alert' : newlyResolved.length ? 'resolved' : 'updated',
        newlyAlerted,
        newlyResolved,
        overlays,
      });
    }
    return { overlays, newlyAlerted, newlyResolved, changed };
  }

  // Time alone can move a drift from grace to alert: nobody has to edit anything for the
  // buffer to run out. Called on a timer; evaluate() only runs when code changes.
  tick({ now = new Date() } = {}) {
    const branchInfo = this.workspaceStore ? this.workspaceStore.currentBranch() : { branch: 'default', branchSlug: 'default' };
    const ledger = this.#loadLedger(branchInfo);
    const nowDate = now instanceof Date ? now : new Date(now);
    const nowIso = nowDate.toISOString();
    const newlyAlerted = [];
    for (const entry of ledger.entries) {
      if (entry.status !== 'grace' || !this.#graceExceeded(entry, nowDate.getTime())) continue;
      entry.status = 'alert';
      entry.visualState = 'red';
      entry.alertedAt = nowIso;
      noteTransition(entry, 'alert', nowIso);
      newlyAlerted.push(entry);
    }
    if (!newlyAlerted.length) return { newlyAlerted, changed: false, overlays: null };
    this.lastEvaluatedAt = nowIso;
    this.#saveLedger(branchInfo);
    const overlays = this.getOverlays();
    this.onChange({ action: 'alert', newlyAlerted, newlyResolved: [], overlays });
    return { newlyAlerted, changed: true, overlays };
  }

  #entriesOfCurrentBranch() {
    const branchInfo = this.workspaceStore ? this.workspaceStore.currentBranch() : { branch: 'default', branchSlug: 'default' };
    return this.#loadLedger(branchInfo).entries;
  }

  // Every drift status change on this branch, oldest first: found, turned red, deferred, resolved.
  timeline({ limit = 100 } = {}) {
    const events = [];
    for (const entry of this.#entriesOfCurrentBranch()) {
      for (const step of transitionsOf(entry)) {
        events.push({
          at: step.at, status: step.status, driftId: entry.id, title: entry.title, kind: entry.kind,
          severity: entry.severity, files: (entry.affectedFiles || []).slice(0, 3), modules: (entry.affectedModules || []).slice(0, 3),
        });
      }
    }
    events.sort((a, b) => a.at.localeCompare(b.at) || a.driftId.localeCompare(b.driftId));
    return events.slice(-Math.max(1, Math.min(500, Number(limit) || 100)));
  }

  // How the branch looked at one moment: how many drifts were red, light red or still in the buffer.
  stateAt(iso) {
    const result = { alert: 0, deferred: 0, grace: 0, items: [] };
    if (!iso) return result;
    for (const entry of this.#entriesOfCurrentBranch()) {
      const step = transitionsOf(entry).filter(item => item.at <= iso).at(-1);
      if (!step || step.status === 'resolved') continue;
      if (step.status === 'alert') { result.alert++; if (result.items.length < 3) result.items.push({ status: 'alert', title: entry.title }); }
      else if (step.status === 'deferred') result.deferred++;
      else if (step.status === 'grace') result.grace++;
    }
    return result;
  }

  defer(driftId, { reason = '' } = {}) {
    const branchInfo = this.workspaceStore ? this.workspaceStore.currentBranch() : { branch: 'default', branchSlug: 'default' };
    const ledger = this.#loadLedger(branchInfo);
    const entry = ledger.entries.find(item => item.id === driftId);
    if (!entry) throw new Error('Drift entry not found: ' + driftId);
    if (entry.status === 'resolved') throw new Error('Drift entry is already resolved');
    entry.status = 'deferred';
    entry.visualState = 'light_red';
    entry.deferredAt = new Date().toISOString();
    noteTransition(entry, 'deferred', entry.deferredAt);
    entry.deferReason = String(reason || '').trim() || '用户暂缓处理';
    this.#saveLedger(branchInfo);
    const overlays = this.getOverlays();
    this.onChange({ action: 'deferred', entry, overlays });
    return { entry, overlays };
  }

  undefer(driftId) {
    const branchInfo = this.workspaceStore ? this.workspaceStore.currentBranch() : { branch: 'default', branchSlug: 'default' };
    const ledger = this.#loadLedger(branchInfo);
    const entry = ledger.entries.find(item => item.id === driftId);
    if (!entry) throw new Error('Drift entry not found: ' + driftId);
    if (entry.status !== 'deferred') throw new Error('Drift entry is not deferred');
    entry.status = 'alert';
    entry.visualState = 'red';
    entry.deferredAt = null;
    entry.deferReason = null;
    noteTransition(entry, 'alert', new Date().toISOString());
    this.#saveLedger(branchInfo);
    const overlays = this.getOverlays();
    this.onChange({ action: 'undeferred', entry, overlays });
    return { entry, overlays };
  }

  activeAlerts() {
    const branchInfo = this.workspaceStore ? this.workspaceStore.currentBranch() : { branch: 'default', branchSlug: 'default' };
    const ledger = this.#loadLedger(branchInfo);
    return ledger.entries
      .filter(entry => entry.status === 'alert')
      .map(entry => ({
        id: entry.id,
        blueprintId: entry.blueprintId,
        kind: entry.kind,
        severity: entry.severity,
        title: entry.title,
        reason: entry.reason,
        from: entry.from,
        to: entry.to,
        affectedModules: entry.affectedModules,
        affectedFiles: entry.affectedFiles,
        firstSeenAt: entry.firstSeenAt,
        alertedAt: entry.alertedAt,
        turnsUnfixed: entry.turnsUnfixed,
        visualState: 'red',
      }));
  }

  getOverlays() {
    const branchInfo = this.workspaceStore ? this.workspaceStore.currentBranch() : { branch: 'default', branchSlug: 'default' };
    const ledger = this.#loadLedger(branchInfo);
    const byModule = {};
    const byFile = {};
    const byEdge = {};

    const recordTarget = (bucket, key, entry) => {
      if (!key || entry.visualState === 'none') return;
      const existing = bucket[key] || { visualState: 'none', driftIds: [], reasons: [] };
      existing.visualState = mergeVisualState(existing.visualState, entry.visualState);
      if (!existing.driftIds.includes(entry.id)) existing.driftIds.push(entry.id);
      if (entry.title && !existing.reasons.includes(entry.title)) existing.reasons.push(entry.title);
      bucket[key] = existing;
    };

    const nonResolved = [];
    let grace = 0;
    let alert = 0;
    let deferred = 0;
    let resolved = 0;

    for (const entry of ledger.entries) {
      if (entry.status === 'grace') grace++;
      else if (entry.status === 'alert') alert++;
      else if (entry.status === 'deferred') deferred++;
      else if (entry.status === 'resolved') resolved++;
      if (entry.status === 'resolved') continue;
      nonResolved.push(entry);
      if (entry.visualState === 'none') continue;
      for (const mod of entry.affectedModules || []) recordTarget(byModule, mod, entry);
      for (const file of entry.affectedFiles || []) recordTarget(byFile, file, entry);
      for (const edge of entry.affectedEdges || []) {
        if (edge?.from && edge?.to) recordTarget(byEdge, `${edge.from}\0${edge.to}`, entry);
      }
    }

    return {
      updatedAt: this.lastEvaluatedAt || new Date().toISOString(),
      branch: branchInfo.branch,
      branchSlug: branchInfo.branchSlug,
      graceConfig: {
        gracePeriodMs: this.gracePeriodMs,
        graceTurns: this.graceTurns,
        gracePolicy: this.gracePolicy,
      },
      summary: {
        total: nonResolved.length,
        grace,
        alert,
        deferred,
        resolved,
      },
      byModule,
      byFile,
      byEdge,
      activeAlerts: this.activeAlerts(),
      entries: nonResolved,
    };
  }
}

// Every status change is appended, so "what was red at 14:05" can be answered later. Entries written
// before this existed are reconstructed from their four timestamps.
function noteTransition(entry, status, at) {
  if (!Array.isArray(entry.transitions)) entry.transitions = transitionsOf(entry);
  if (entry.transitions.at(-1)?.status === status) return;
  entry.transitions.push({ at, status });
}

function transitionsOf(entry) {
  if (Array.isArray(entry.transitions) && entry.transitions.length) return entry.transitions;
  const legacy = [
    [entry.firstSeenAt, 'grace'], [entry.alertedAt, 'alert'], [entry.deferredAt, 'deferred'], [entry.resolvedAt, 'resolved'],
  ].filter(([at]) => at).map(([at, status]) => ({ at, status }));
  return legacy.sort((a, b) => a.at.localeCompare(b.at));
}

export function applyDriftOverlayToDiagram(diagram, overlays) {
  if (!diagram || typeof diagram !== 'object' || !overlays) return diagram;
  const byModule = overlays.byModule || {};
  const byFile = overlays.byFile || {};
  const byEdge = overlays.byEdge || {};
  const hasOverlay = Object.keys(byModule).length > 0 || Object.keys(byFile).length > 0 || Object.keys(byEdge).length > 0;

  const decorated = structuredClone(diagram);
  decorated.driftOverlay = {
    branch: overlays.branch,
    updatedAt: overlays.updatedAt,
    summary: overlays.summary,
    byModule,
    byFile,
    byEdge,
  };
  if (!hasOverlay) return decorated;

  const stateForPath = candidate => {
    if (!candidate || typeof candidate !== 'string') return null;
    const clean = candidate.replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '');
    if (byFile[clean]) return byFile[clean];
    if (byModule[clean]) return byModule[clean];
    for (const [mod, info] of Object.entries(byModule)) {
      if (clean === mod || clean.startsWith(mod + '/') || mod.startsWith(clean + '/')) return info;
    }
    return null;
  };

  // 1. dependency-3d (atlasInput shape)
  if (Array.isArray(decorated.graph?.modules)) {
    decorated.graph.modules = decorated.graph.modules.map(mod => {
      const hit = byModule[mod.id] || stateForPath(mod.path);
      return hit ? { ...mod, driftState: hit.visualState, driftIds: hit.driftIds, driftReasons: hit.reasons } : mod;
    });
  }

  // 2. galaxy-3d (liveDataset)
  if (Array.isArray(decorated.liveDataset?.clustersDef)) {
    decorated.liveDataset.clustersDef = decorated.liveDataset.clustersDef.map(cluster => {
      const hit = stateForPath(cluster.id) || stateForPath(cluster.name);
      return hit ? { ...cluster, driftState: hit.visualState, driftIds: hit.driftIds } : cluster;
    });
  }
  if (Array.isArray(decorated.liveDataset?.stars)) {
    decorated.liveDataset.stars = decorated.liveDataset.stars.map(star => {
      const hit = stateForPath(star.path || star.file || star.moduleId || star.id);
      return hit ? { ...star, driftState: hit.visualState, driftIds: hit.driftIds } : star;
    });
  }

  // 3. functional-architecture / authored architecture (components & connections)
  if (Array.isArray(decorated.components)) {
    decorated.components = decorated.components.map(comp => {
      const hit = stateForPath(comp.path) || stateForPath(comp.id) || stateForPath(comp.sublabel) || stateForPath(comp.label);
      return hit ? { ...comp, driftState: hit.visualState, driftIds: hit.driftIds, driftReasons: hit.reasons } : comp;
    });
  }
  if (Array.isArray(decorated.connections)) {
    decorated.connections = decorated.connections.map(conn => {
      const hit = byEdge[`${conn.from}\0${conn.to}`];
      return hit ? { ...conn, driftState: hit.visualState, driftIds: hit.driftIds } : conn;
    });
  }

  // 4. file-tree (nodes)
  if (Array.isArray(decorated.nodes)) {
    decorated.nodes = decorated.nodes.map(node => {
      const hit = stateForPath(node.path || node.id);
      return hit ? { ...node, driftState: hit.visualState, driftIds: hit.driftIds } : node;
    });
  }

  // 5. local-sequence (participants)
  if (Array.isArray(decorated.participants)) {
    decorated.participants = decorated.participants.map(part => {
      const hit = stateForPath(part.file || part.path || part.sublabel || part.id);
      return hit ? { ...part, driftState: hit.visualState, driftIds: hit.driftIds } : part;
    });
  }

  return decorated;
}
