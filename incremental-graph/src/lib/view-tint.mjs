// Exact "which node / which edge is red" maps for the 2D views.
//
// Archify renders nodes as <g data-node-id="..."> and edges as <path data-edge-from data-edge-to>,
// keyed by the diagram's own ids. The functional architecture uses opaque hashed ids, so text
// matching on labels cannot find them; the server knows which modules each component stands for
// and says so explicitly.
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

export const emptyTint = () => ({ nodes: {}, edges: {} });
