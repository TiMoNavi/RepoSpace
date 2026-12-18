// Exact "which node / which edge is red" maps for the 2D views.
//
// Archify renders nodes as <g data-node-id="..."> and edges as <path data-edge-from data-edge-to>,
// keyed by the diagram's own ids. The functional architecture uses opaque hashed ids, so text
// matching on labels cannot find them; the server knows which modules each component stands for
// and says so explicitly.
import { createHash } from 'node:crypto';
import { applyDriftOverlayToDiagram } from './drift-engine.mjs';

const RANK = { red: 2, light_red: 1 };
const visual = state => (state === 'red' || state === 'light_red' ? state : null);
const worst = (a, b) => ((RANK[b] || 0) > (RANK[a] || 0) ? b : a || b);
const edgeKey = (from, to) => `${from}\0${to}`;

function put(map, key, state) {
  const next = visual(state);
  if (!key || !next) return;
  map[key] = worst(map[key], next);
}

// The functional architecture is recursive: every level (domains, modules of a domain, files of a module)
// is its own diagram, and the builder says which modules / files stand behind each of its components
// (`scope`). A level is tinted from that, never from labels.
//   group level: a box is as red as the worst module behind it, so a domain goes red when anything inside is;
//   file level:  a file is red because a violation names it; a module drift naming no file tints every file.
export function tintForScope(scope, graph, overlays, diagram = null) {
  const tint = { nodes: {}, edges: {} };
  if (!scope?.nodes || !overlays || !graph) return tint;
  const byModule = overlays.byModule || {};
  const byFile = overlays.byFile || {};
  const byEdge = overlays.byEdge || {};
  const stateOfModule = id => visual(byModule[id]?.visualState);
  const moduleHasFileEvidence = id => Object.keys(byFile).some(file => graph.moduleOf(file) === id);
  const stateOfFile = file => visual(byFile[file]?.visualState)
    || (moduleHasFileEvidence(graph.moduleOf(file)) ? null : stateOfModule(graph.moduleOf(file)));
  const group = scope.level === 'group';

  for (const [id, ref] of Object.entries(scope.nodes)) {
    let state = null;
    if (group) for (const m of ref.modules || []) state = worst(state, stateOfModule(m));
    else for (const f of ref.files || []) state = worst(state, stateOfFile(f));
    put(tint.nodes, id, state);
  }
  for (const conn of Array.isArray(diagram?.connections) ? diagram.connections : []) {
    const from = scope.nodes[conn.from];
    const to = scope.nodes[conn.to];
    if (!from || !to) continue;
    let state = null;
    if (group) {
      for (const a of from.modules || []) for (const b of to.modules || []) state = worst(state, visual(byEdge[edgeKey(a, b)]?.visualState));
    } else {
      // A file import is red only when both files are named by a violation and their modules' edge is.
      for (const a of from.files || []) for (const b of to.files || []) {
        const moduleEdge = visual(byEdge[edgeKey(graph.moduleOf(a), graph.moduleOf(b))]?.visualState);
        if (moduleEdge && visual(byFile[a]?.visualState) && visual(byFile[b]?.visualState)) state = worst(state, moduleEdge);
      }
    }
    put(tint.edges, edgeKey(conn.from, conn.to), state);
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

// Copy an exact tint (node id / edge key -> red | light_red) onto the diagram JSON itself, so clients that
// only read the JSON API (PICO, Android) see what the HTML views see. A stronger state already on a node stays.
export function applyTintToDiagram(diagram, tint) {
  if (!diagram || typeof diagram !== 'object') return diagram;
  const nodes = tint?.nodes || {};
  const edges = tint?.edges || {};
  if (!Object.keys(nodes).length && !Object.keys(edges).length) return diagram;
  const out = structuredClone(diagram);
  const mark = (item, state) => {
    const next = visual(state);
    if (!item || !next) return;
    const merged = worst(visual(item.driftState), next);
    if (merged) item.driftState = merged;
  };
  for (const list of [out.components, out.nodes, out.participants]) {
    for (const item of Array.isArray(list) ? list : []) mark(item, nodes[item?.id]);
  }
  for (const conn of Array.isArray(out.connections) ? out.connections : []) mark(conn, edges[edgeKey(conn.from, conn.to)]);
  return out;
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
