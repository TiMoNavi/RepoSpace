// Exact "which node / which edge is red" maps for the 2D views.
//
// Archify renders nodes as <g data-node-id="..."> and edges as <path data-edge-from data-edge-to>,
// keyed by the diagram's own ids. The functional architecture uses opaque hashed ids, so text
// matching on labels cannot find them; the server knows which modules each component stands for
// and says so explicitly.
import { createHash } from 'node:crypto';
import { applyDriftOverlayToDiagram } from './drift-engine.mjs';
import { functionalComponentOfModule } from './source-index.mjs';

const RANK = { red: 2, light_red: 1 };
const visual = state => (state === 'red' || state === 'light_red' ? state : null);
const worst = (a, b) => ((RANK[b] || 0) > (RANK[a] || 0) ? b : a || b);
const edgeKey = (from, to) => `${from}\0${to}`;

function put(map, key, state) {
  const next = visual(state);
  if (!key || !next) return;
  map[key] = worst(map[key], next);
}

export function tintForFunctionalArchitecture({ graph, features = [], overlays } = {}) {
  const tint = { nodes: {}, edges: {} };
  if (!graph?.modules || !overlays) return tint;
  const componentOf = functionalComponentOfModule(features);
  for (const moduleId of graph.modules.keys()) {
    put(tint.nodes, componentOf(moduleId), overlays.byModule?.[moduleId]?.visualState);
  }
  for (const [key, info] of Object.entries(overlays.byEdge || {})) {
    const [from, to] = key.split('\0');
    if (!from || !to) continue;
    const fromId = componentOf(from);
    const toId = componentOf(to);
    if (fromId !== toId) put(tint.edges, edgeKey(fromId, toId), info?.visualState);
  }
  return tint;
}

// Any diagram that carries its own components / nodes / participants (file tree, sequence,
// authored architecture): reuse the path matching of applyDriftOverlayToDiagram.
export function tintForDiagram(diagram, overlays) {
  const tint = { nodes: {}, edges: {} };
  if (!diagram || !overlays) return tint;
  const decorated = applyDriftOverlayToDiagram(diagram, overlays);
  for (const list of [decorated.components, decorated.nodes, decorated.participants]) {
    for (const item of Array.isArray(list) ? list : []) put(tint.nodes, item?.id, item?.driftState);
  }
  for (const conn of Array.isArray(decorated.connections) ? decorated.connections : []) {
    put(tint.edges, edgeKey(conn.from, conn.to), conn.driftState);
  }
  return tint;
}

// The source tree has no paths on its nodes, only ids built from them: 'dir-' / 'file-' + a hash of
// the path. A file that is named by a drift reddens its own node and every directory above it (the
// project root is left out: it would be red for any drift at all), and the line down to each of them.
const hashId = (prefix, text) => prefix + createHash('sha256').update(text).digest('hex').slice(0, 16);
const ancestorsOf = file => {
  const parts = String(file).split('/');
  const dirs = [];
  for (let depth = parts.length - 1; depth >= 1; depth--) dirs.push(parts.slice(0, depth).join('/'));
  return dirs;
};

export function tintForTree(diagram, overlays) {
  const tint = { nodes: {}, edges: {} };
  if (!Array.isArray(diagram?.nodes) || !overlays) return tint;
  const present = new Map(diagram.nodes.map(node => [node.id, node]));
  const mark = (id, state) => { if (present.has(id)) put(tint.nodes, id, state); };

  const fileEvidence = new Set(Object.keys(overlays.byFile || {}));
  for (const [file, info] of Object.entries(overlays.byFile || {})) {
    mark(hashId('file-', file), info?.visualState);
    for (const dir of ancestorsOf(file)) mark(hashId('dir-', dir), info?.visualState);
  }
  // A drift that names modules but no file of one: the module directory itself is the evidence.
  for (const [moduleId, info] of Object.entries(overlays.byModule || {})) {
    const hasFiles = [...fileEvidence].some(file => file === moduleId || file.startsWith(moduleId + '/'));
    if (hasFiles) continue;
    mark(hashId('dir-', moduleId), info?.visualState);
    for (const dir of ancestorsOf(moduleId + '/x')) mark(hashId('dir-', dir), info?.visualState);
  }
  for (const [id, state] of Object.entries(tint.nodes)) {
    const parent = present.get(id)?.parent;
    if (parent && parent !== 'root') put(tint.edges, edgeKey(parent, id), state);
  }
  return tint;
}

// The galaxy view also carries bounded dependency-cycle findings in redViolations.
// Reuse those exact findings in the 2D views so their red nodes/edges agree with the galaxy.
export function overlayGalaxyCycles(overlays, galaxy, graph) {
  const result = {
    ...overlays,
    byModule: { ...(overlays?.byModule || {}) },
    byFile: { ...(overlays?.byFile || {}) },
    byEdge: { ...(overlays?.byEdge || {}) },
  };
  const systems = new Map();
  const visit = groups => {
    for (const group of groups || []) {
      for (const system of group.systems || []) systems.set(system.id, system);
      visit(group.groups);
    }
  };
  for (const cluster of galaxy?.liveDataset?.clustersDef || []) visit(cluster.groups);

  const mark = (map, key) => {
    if (!key) return;
    const previous = map[key] || {};
    map[key] = { ...previous, visualState: worst(previous.visualState, 'red') };
  };
  for (const finding of galaxy?.liveDataset?.redViolations || []) {
    const from = systems.get(finding.from);
    const to = systems.get(finding.to);
    if (!from || !to) continue;
    const fromFiles = [from.star, ...(from.companionFiles || [])].filter(Boolean);
    const toFiles = [to.star, ...(to.companionFiles || [])].filter(Boolean);
    for (const file of [...fromFiles, ...toFiles]) {
      mark(result.byFile, file);
      const moduleId = graph?.moduleOf?.(file);
      if (moduleId) mark(result.byModule, moduleId);
    }
    const fromModule = fromFiles.map(file => graph?.moduleOf?.(file)).find(Boolean);
    const toModule = toFiles.map(file => graph?.moduleOf?.(file)).find(Boolean);
    if (fromModule && toModule && fromModule !== toModule) mark(result.byEdge, edgeKey(fromModule, toModule));
  }
  return result;
}

// Drift as Archify "findings": the 3D dependency page already knows how to list a finding and draw the
// import edges it cites. An un-deferred drift is an error (red), a deferred one a warning. Drifts that
// are still in the buffer are not shown.
export function driftFindingsForAtlas(graph, overlays) {
  const findings = [];
  for (const entry of overlays?.entries || []) {
    if (entry.status !== 'alert' && entry.status !== 'deferred') continue;
    const imports = [];
    for (const edge of entry.affectedEdges || []) {
      for (const [file, links] of graph.links || []) {
        if (graph.moduleOf(file) !== edge.from) continue;
        for (const link of links) {
          if (link.to && graph.moduleOf(link.to) === edge.to && imports.length < 80) imports.push({ file, to: link.to, ...(link.line ? { line: link.line } : {}) });
        }
      }
    }
    const first = (entry.affectedEdges || [])[0];
    findings.push({
      id: entry.id,
      code: imports.length ? 'architecture/boundary' : 'architecture/drift',
      severity: entry.status === 'alert' ? 'error' : 'warning',
      message: String(entry.reason || entry.title || '') + (entry.status === 'deferred' ? '（已暂缓）' : ''),
      subject: { boundary: { from: first?.from || entry.from || '', to: first?.to || entry.to || '' } },
      evidence: { imports },
      supportedFixes: [],
    });
  }
  return findings;
}

export const emptyTint = () => ({ nodes: {}, edges: {} });
