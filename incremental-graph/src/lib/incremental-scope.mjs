import path from 'node:path';

import { legacyModuleOf } from './module-resolver.mjs';

const moduleFn = graph => (typeof graph?.moduleOf === 'function' ? file => graph.moduleOf(file) : legacyModuleOf);

function summarizeModuleForScope(modId, graph, driftOverlays) {
  const moduleOf = moduleFn(graph);
  const files = [];
  const functions = [];
  const callers = new Set();
  const callees = new Set();

  if (graph?.files instanceof Map) {
    for (const [file, fact] of graph.files.entries()) {
      if (moduleOf(file) !== modId) continue;
      files.push({ path: file, loc: fact.loc || 0 });
      for (const fn of (fact.functions || []).slice(0, 10)) {
        functions.push(`${file}#${fn.name}`);
      }
      if (graph.links instanceof Map) {
        for (const edge of graph.links.get(file) || []) {
          if (edge?.to) {
            const toMod = moduleOf(edge.to);
            if (toMod !== modId) callees.add(toMod);
          }
        }
      }
    }
  }
  if (graph?.links instanceof Map) {
    for (const [fromFile, links] of graph.links.entries()) {
      const fromMod = moduleOf(fromFile);
      if (fromMod === modId) continue;
      if ((links || []).some(edge => edge?.to && moduleOf(edge.to) === modId)) {
        callers.add(fromMod);
      }
    }
  }

  return {
    id: modId,
    files: files.slice(0, 12),
    fileCount: files.length,
    functions: functions.slice(0, 20),
    callers: [...callers].sort(),
    callees: [...callees].sort(),
    driftState: driftOverlays?.byModule?.[modId]?.visualState || 'none',
  };
}

/**
 * Compute the minimal scoped context needed for recursive incremental AI updates
 * (L1: module classification, L2: domain/diagram patch, L3: ideal blueprint proposal).
 */
export async function buildIncrementalScope({
  graph,
  workspaceStore,
  authored = null,
  driftEngine = null,
  watchlistStore = null,
  changedFiles = [],
  flowFeatures = [],
} = {}) {
  const branchInfo = workspaceStore ? workspaceStore.currentBranch() : { branch: 'default', branchSlug: 'default' };
  const classifiedFeatures = workspaceStore ? workspaceStore.readFeatures(branchInfo) : [];
  const driftOverlays = driftEngine ? driftEngine.getOverlays() : null;
  const moduleOf = moduleFn(graph);
  const allModules = [...(graph?.modules?.keys() || [])].sort();

  const knownPrefixes = [
    ...classifiedFeatures.map(f => f.path),
    ...(flowFeatures || []).flatMap(f => Array.isArray(f.paths) ? f.paths : []),
  ].filter(Boolean);

  const isClassified = modId => knownPrefixes.some(prefix =>
    modId === prefix || modId.startsWith(prefix + '/') || prefix.startsWith(modId + '/'));

  const unclassifiedIds = allModules.filter(id => id !== '(root)' && !isClassified(id));
  const changedModuleIds = [...new Set((changedFiles || []).map(moduleOf))].filter(id => graph?.modules?.has(id)).sort();

  const unclassifiedModules = unclassifiedIds.slice(0, 15).map(id => summarizeModuleForScope(id, graph, driftOverlays));
  const changedModules = changedModuleIds.slice(0, 15).map(id => summarizeModuleForScope(id, graph, driftOverlays));

  // Include 1-hop neighbor modules so AI knows boundary impact without reading the whole repo
  const neighborIds = new Set();
  for (const mod of [...unclassifiedModules, ...changedModules]) {
    for (const c of mod.callers) neighborIds.add(c);
    for (const c of mod.callees) neighborIds.add(c);
  }
  const scopeSet = new Set([...unclassifiedIds, ...changedModuleIds, ...neighborIds]);

  // Extract only the minimal slice of authored/plan diagrams touching this scope
  const impactedDiagrams = [];
  if (authored) {
    const list = await authored.list();
    for (const entry of list) {
      if (entry.type === 'explainer') continue;
      try {
        const diag = await authored.read(entry.id);
        const bindings = diag.bindings || diag.blueprintBindings || {};
        const relevantComponents = (diag.components || []).filter(c => {
          const b = bindings[c.id] || bindings[c.label] || {};
          const paths = [...(b.paths || []), c.id, c.label].map(String);
          return paths.some(p => [...scopeSet].some(mod => p.includes(mod) || mod.includes(p)));
        });
        const relevantIds = new Set(relevantComponents.map(c => c.id));
        const relevantConnections = (diag.connections || []).filter(conn =>
          relevantIds.has(conn.from) || relevantIds.has(conn.to));
        if (relevantComponents.length > 0 || entry.mode === 'plan') {
          impactedDiagrams.push({
            id: entry.id,
            title: entry.title,
            mode: entry.mode,
            digest: entry.digest,
            relevantComponents: relevantComponents.slice(0, 20),
            relevantConnections: relevantConnections.slice(0, 20),
          });
        }
      } catch { /* ignore unreadable */ }
    }
  }

  const watches = watchlistStore ? watchlistStore.contextSummary(graph, driftOverlays) : [];
  const boundaryChanged = unclassifiedModules.length > 0 || (driftOverlays?.summary?.alert || 0) > 0;

  return {
    branch: branchInfo.branch,
    generatedAt: new Date().toISOString(),
    recursionLevel: unclassifiedModules.length > 0 ? 'L1-classify-then-L2-patch' : boundaryChanged ? 'L2-patch-boundary' : 'L0-no-ai-needed',
    unclassifiedModules,
    changedModules,
    classifiedFeatures,
    impactedDiagrams,
    activeWatches: watches,
    activeDriftAlerts: driftOverlays?.activeAlerts || [],
    recursiveHint: unclassifiedModules.length > 0
      ? `发现 ${unclassifiedModules.length} 个未归类新功能块（${unclassifiedModules.map(m => m.id).join(', ')}）。请先调用 archify_classify_module 归类，仅当跨模块边界变化时再用 archify_patch_diagram 向上局部补丁理想蓝图。`
      : boundaryChanged
        ? '存在架构偏离告警，请根据最小作用域局部修复代码或用 archify_patch_diagram 提交蓝图局部更新提案。'
        : '当前改动未产生未归类模块或偏离告警，无需额外 AI 重画图。',
  };
}

/**
 * Build a deterministic, 0-token standalone focused architecture diagram for a watched logic item.
 * Automatically carries red/light_red driftState on every node and edge.
 */
export function buildWatchFocusDiagram(watch, graph, driftOverlays = null) {
  const moduleOf = moduleFn(graph);
  const byModule = driftOverlays?.byModule || {};
  const byFile = driftOverlays?.byFile || {};
  const byEdge = driftOverlays?.byEdge || {};

  const directFiles = new Set();
  const neighborFiles = new Set();
  if (graph?.files instanceof Map) {
    for (const [file, fact] of graph.files.entries()) {
      const pathHit = (watch.paths || []).some(t => file === t || file.startsWith(t + '/'));
      const fnHit = (watch.functions || []).some(fn => (fact?.functions || []).some(f => f?.name === fn));
      if (pathHit || fnHit) directFiles.add(file);
    }
  }
  const edges = [];
  if (graph?.links instanceof Map && directFiles.size > 0) {
    for (const [fromFile, links] of graph.links.entries()) {
      for (const edge of links || []) {
        if (!edge?.to || fromFile === edge.to) continue;
        if (directFiles.has(fromFile) || directFiles.has(edge.to)) {
          if (!directFiles.has(fromFile)) neighborFiles.add(fromFile);
          if (!directFiles.has(edge.to)) neighborFiles.add(edge.to);
          edges.push({ from: fromFile, to: edge.to });
        }
      }
    }
  }

  const allFiles = [...new Set([...directFiles, ...neighborFiles])].sort();
  const idFor = file => 'f-' + file.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
  const driftForFile = file => byFile[file]?.visualState || byModule[moduleOf(file)]?.visualState || 'none';

  let overallDrift = 'none';
  const components = allFiles.map(file => {
    const isFocus = directFiles.has(file);
    const driftState = driftForFile(file);
    if (driftState === 'red') overallDrift = 'red';
    else if (driftState === 'light_red' && overallDrift !== 'red') overallDrift = 'light_red';
    const fact = graph?.files?.get(file);
    return {
      id: idFor(file),
      type: isFocus ? 'backend' : 'frontend',
      label: path.posix.basename(file),
      sublabel: file,
      path: file,
      moduleId: moduleOf(file),
      isFocus,
      loc: fact?.loc || 0,
      functions: (fact?.functions || []).slice(0, 8).map(f => f.name),
      ...(driftState !== 'none' ? { driftState } : {}),
    };
  });

  const seenEdge = new Set();
  const connections = [];
  for (const edge of edges) {
    const key = `${edge.from}\0${edge.to}`;
    if (seenEdge.has(key)) continue;
    seenEdge.add(key);
    const modEdgeKey = `${moduleOf(edge.from)}\0${moduleOf(edge.to)}`;
    const edgeDrift = byEdge[modEdgeKey]?.visualState || 'none';
    if (edgeDrift === 'red') overallDrift = 'red';
    else if (edgeDrift === 'light_red' && overallDrift !== 'red') overallDrift = 'light_red';
    connections.push({
      id: `e-${connections.length + 1}`,
      from: idFor(edge.from),
      to: idFor(edge.to),
      fromPath: edge.from,
      toPath: edge.to,
      label: 'imports',
      ...(edgeDrift !== 'none' ? { driftState: edgeDrift } : {}),
    });
  }

  return {
    schema_version: 1,
    diagram_type: 'architecture',
    meta: {
      id: 'watch-' + watch.id,
      title: `关注逻辑 · ${watch.title}`,
      subtitle: `自动跟踪 ${directFiles.size} 个核心文件 · ${neighborFiles.size} 个直接上下游`,
    },
    layout: { mode: 'auto' },
    watchId: watch.id,
    driftState: overallDrift,
    components,
    connections,
  };
}
