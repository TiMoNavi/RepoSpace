import path from 'node:path';
import { randomUUID } from 'node:crypto';

const slugPattern = /^[a-z0-9][a-z0-9-]{0,63}$/;

function normalizePosix(value) {
  if (typeof value !== 'string') return '';
  const clean = value.trim().replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '');
  if (!clean || clean === '.' || clean.startsWith('../') || path.posix.isAbsolute(clean)) return '';
  return path.posix.normalize(clean);
}

function toList(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value.filter(v => typeof v === 'string' && v.trim()).map(v => v.trim());
  if (typeof value === 'string' && value.trim()) return [value.trim()];
  return [];
}

function pathMatchesTarget(file, target) {
  if (!file || !target) return false;
  return file === target || file.startsWith(target + '/');
}

export class WatchlistStore {
  constructor({ workspaceStore, onChange = () => {} } = {}) {
    this.workspaceStore = workspaceStore;
    this.onChange = onChange;
    this.lastBranchSlug = null;
    this.store = { version: 1, branch: 'default', watches: [] };
  }

  #branchInfo() {
    return this.workspaceStore ? this.workspaceStore.currentBranch() : { branch: 'default', branchSlug: 'default' };
  }

  #load(branchInfo = this.#branchInfo()) {
    if (this.lastBranchSlug !== branchInfo.branchSlug) {
      const loaded = this.workspaceStore
        ? this.workspaceStore.readJson(this.workspaceStore.watchesPath(branchInfo.branchSlug), { version: 1, branch: branchInfo.branch, watches: [] })
        : { version: 1, branch: branchInfo.branch, watches: [] };
      this.store = {
        version: 1,
        branch: branchInfo.branch,
        watches: Array.isArray(loaded.watches) ? loaded.watches : [],
      };
      this.lastBranchSlug = branchInfo.branchSlug;
    }
    return this.store;
  }

  #save(branchInfo = this.#branchInfo()) {
    if (this.workspaceStore) {
      this.workspaceStore.writeJson(this.workspaceStore.watchesPath(branchInfo.branchSlug), {
        version: 1,
        branch: branchInfo.branch,
        updatedAt: new Date().toISOString(),
        watches: this.store.watches,
      });
    }
  }

  list() {
    const branchInfo = this.#branchInfo();
    return this.#load(branchInfo).watches.slice();
  }

  subscribe({ id = null, title, kind = 'logic', paths = [], functions = [], diagramId = null, notes = '' } = {}) {
    const cleanTitle = String(title || '').trim();
    if (!cleanTitle) throw new Error('Watch title is required');
    const cleanPaths = [...new Set(toList(paths).map(normalizePosix).filter(Boolean))].sort();
    const cleanFunctions = [...new Set(toList(functions).map(fn => fn.replace(/\(\)$/, '').trim()).filter(Boolean))].sort();
    const cleanDiagramId = diagramId ? String(diagramId).trim() : null;
    if (!cleanPaths.length && !cleanFunctions.length && !cleanDiagramId) {
      throw new Error('Watch requires at least one path, function, or diagramId');
    }
    const watchId = id && slugPattern.test(String(id)) ? String(id) : ('watch-' + randomUUID().slice(0, 8));
    const branchInfo = this.#branchInfo();
    const store = this.#load(branchInfo);
    const now = new Date().toISOString();
    const existing = store.watches.find(w => w.id === watchId);
    const entry = {
      id: watchId,
      title: cleanTitle,
      kind: String(kind || 'logic'),
      branch: branchInfo.branch,
      paths: cleanPaths,
      functions: cleanFunctions,
      ...(cleanDiagramId ? { diagramId: cleanDiagramId } : {}),
      ...(String(notes || '').trim() ? { notes: String(notes).trim() } : {}),
      createdAt: existing?.createdAt || now,
      updatedAt: now,
      lastImpactedAt: existing?.lastImpactedAt || null,
      lastImpactedFiles: existing?.lastImpactedFiles || [],
      impactCount: existing?.impactCount || 0,
    };
    store.watches = [...store.watches.filter(w => w.id !== watchId), entry].sort((a, b) => a.id.localeCompare(b.id));
    this.#save(branchInfo);
    this.onChange({ action: existing ? 'updated' : 'subscribed', watch: entry, watches: store.watches });
    return entry;
  }

  unsubscribe(id) {
    const branchInfo = this.#branchInfo();
    const store = this.#load(branchInfo);
    const existing = store.watches.find(w => w.id === id);
    if (!existing) throw new Error('Watch entry not found: ' + id);
    store.watches = store.watches.filter(w => w.id !== id);
    this.#save(branchInfo);
    this.onChange({ action: 'unsubscribed', id, watch: existing, watches: store.watches });
    return { unsubscribed: true, id, watch: existing };
  }

  resolveScopeFiles(watch, graph) {
    const direct = new Set();
    const neighbors = new Set();
    if (!graph?.files) return { direct: [], neighbors: [] };

    for (const [file, fact] of graph.files.entries()) {
      const pathHit = (watch.paths || []).some(target => pathMatchesTarget(file, target));
      const fnHit = (watch.functions || []).some(fnName => (fact?.functions || []).some(f => f?.name === fnName));
      if (pathHit || fnHit) direct.add(file);
    }

    // Include 1-hop direct callers and callees for impact visibility
    if (graph.links instanceof Map && direct.size > 0) {
      for (const [fromFile, links] of graph.links.entries()) {
        for (const edge of links || []) {
          if (!edge?.to) continue;
          if (direct.has(fromFile) && !direct.has(edge.to)) neighbors.add(edge.to);
          if (direct.has(edge.to) && !direct.has(fromFile)) neighbors.add(fromFile);
        }
      }
    }
    return {
      direct: [...direct].sort(),
      neighbors: [...neighbors].sort(),
    };
  }

  evaluateImpact({ changedFiles = [], graph = null, turn = null } = {}) {
    const branchInfo = this.#branchInfo();
    const store = this.#load(branchInfo);
    if (!store.watches.length) return { impactedWatches: [], watches: [] };
    const changedSet = new Set((changedFiles || []).map(normalizePosix).filter(Boolean));
    if (!changedSet.size) return { impactedWatches: [], watches: store.watches };

    const now = new Date().toISOString();
    const impactedWatches = [];
    let dirty = false;

    for (const watch of store.watches) {
      const scope = this.resolveScopeFiles(watch, graph);
      const scopeSet = new Set([...scope.direct, ...scope.neighbors]);
      const hits = [...changedSet].filter(file =>
        scopeSet.has(file) || (watch.paths || []).some(target => pathMatchesTarget(file, target)));
      if (!hits.length) continue;
      watch.lastImpactedAt = now;
      watch.lastImpactedFiles = hits.sort();
      watch.impactCount = (watch.impactCount || 0) + 1;
      if (turn?.turnId) watch.lastTurnId = turn.turnId;
      impactedWatches.push({
        id: watch.id,
        title: watch.title,
        impactedFiles: watch.lastImpactedFiles,
        directScopeCount: scope.direct.length,
        neighborScopeCount: scope.neighbors.length,
      });
      dirty = true;
    }

    if (dirty) {
      this.#save(branchInfo);
      this.onChange({ action: 'impacted', impactedWatches, watches: store.watches });
    }
    return { impactedWatches, watches: store.watches };
  }

  contextSummary(graph = null, driftOverlays = null) {
    const byFile = driftOverlays?.byFile || {};
    const byModule = driftOverlays?.byModule || {};
    return this.list().map(watch => {
      const scope = graph ? this.resolveScopeFiles(watch, graph) : { direct: watch.paths || [], neighbors: [] };
      let driftState = 'none';
      for (const file of [...scope.direct, ...scope.neighbors]) {
        const mod = file.includes('/') ? file.split('/').slice(0, -1).slice(0, 2).join('/') : '(root)';
        const st = byFile[file]?.visualState || byModule[mod]?.visualState || 'none';
        if (st === 'red') { driftState = 'red'; break; }
        if (st === 'light_red') driftState = 'light_red';
      }
      return {
        id: watch.id,
        title: watch.title,
        kind: watch.kind,
        paths: watch.paths,
        functions: watch.functions,
        ...(watch.diagramId ? { diagramId: watch.diagramId } : {}),
        ...(watch.notes ? { notes: watch.notes } : {}),
        driftState,
        matchedFiles: scope.direct.slice(0, 15),
        directNeighborCount: scope.neighbors.length,
        lastImpactedAt: watch.lastImpactedAt,
        lastImpactedFiles: (watch.lastImpactedFiles || []).slice(0, 10),
      };
    });
  }
}
