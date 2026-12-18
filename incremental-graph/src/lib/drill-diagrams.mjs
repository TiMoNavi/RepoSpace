// Recursive drill-down for the functional architecture, built from the code graph (0 tokens):
//
//   functional-architecture  (feature groups)
//     └─ drill-g-<hash>.html (the modules of one group, plus the neighbouring groups as stubs)
//          └─ drill-m-<hash>.html (the files of one module and their imports, neighbours as stubs)
//
// Each page is a plain Archify architecture diagram whose components carry `drilldowns`, so the
// stock renderer draws the entry mark. Pages are generated per request from the live graph, so they
// always match the code and the AI's classifications. Red / light red follow the same drift overlay
// level by level: a parent is red when anything below it is.
import { createHash } from 'node:crypto';
import { featureRuleFor, groupDrillName, moduleDrillName, unclassifiedLabel } from './source-index.mjs';

const MAX_NODES = 36;
const PARENT_PAGE = 'functional-architecture.html';
const RANK = { red: 2, light_red: 1 };

const h = text => createHash('sha256').update(String(text)).digest('hex').slice(0, 12);
const clipLeft = (text, max) => (text.length > max ? '…' + text.slice(text.length - max + 1) : text);
const clip = (text, max) => (text.length > max ? text.slice(0, max - 1) + '…' : text);
const visual = state => (state === 'red' || state === 'light_red' ? state : null);
const worse = (a, b) => ((RANK[b] || 0) > (RANK[a] || 0) ? b : a || b);
const key = (from, to) => `${from}\0${to}`;

function groupsOf(graph, features) {
  const labelOf = id => featureRuleFor(features, id)?.label || unclassifiedLabel(id);
  const groups = new Map();
  for (const mod of graph.modules.values()) {
    const label = labelOf(mod.id);
    const group = groups.get(label) || { label, rule: featureRuleFor(features, mod.id), modules: [] };
    group.modules.push(mod);
    groups.set(label, group);
  }
  return { groups, labelOf };
}

function diagramOf(title, name, components, connections) {
  return {
    schema_version: 1, diagram_type: 'architecture',
    meta: { title: clip(title, 80), output: name, locale: 'zh-CN', animation: 'trace', quality_profile: 'standard' },
    layout: { mode: 'auto' }, components, connections,
  };
}

// Count connections between component ids; the renderer wants one edge per ordered pair.
function connect(map, from, to, weight, refs) {
  const k = key(from, to);
  const entry = map.get(k) || { from, to, weight: 0, refs: [] };
  entry.weight += weight;
  if (refs) entry.refs.push(refs);
  map.set(k, entry);
}
const connectionsOf = map => [...map.values()]
  .sort((a, b) => key(a.from, a.to).localeCompare(key(b.from, b.to)))
  .map(e => ({ id: 'edge-' + h(key(e.from, e.to)), from: e.from, to: e.to, label: e.weight + ' 次导入' }));

function groupPage(graph, features, name) {
  const { groups, labelOf } = groupsOf(graph, features);
  const group = [...groups.values()].find(item => groupDrillName(item.label) === name);
  if (!group) return null;

  const modules = [...group.modules].sort((a, b) => b.loc - a.loc || a.id.localeCompare(b.id));
  const shown = modules.slice(0, MAX_NODES);
  const shownIds = new Set(shown.map(m => m.id));
  const idOfModule = id => 'mod-' + h(id);
  const refs = { nodes: {}, edges: {} };

  const components = shown.map(mod => {
    refs.nodes[idOfModule(mod.id)] = { modules: [mod.id] };
    return {
      id: idOfModule(mod.id), type: 'backend', label: clipLeft(mod.id, 40),
      sublabel: mod.files + ' 个文件 · ' + mod.loc + ' 行',
      explanation: clip('模块路径：' + mod.id + '。展开可看其中每个文件和文件之间的导入。', 1100),
      drilldowns: [{ href: moduleDrillName(mod.id), label: clip('展开文件：' + mod.id, 80) }],
    };
  });
  if (modules.length > shown.length) {
    components.push({ id: 'more-modules', type: 'backend', label: `另有 ${modules.length - shown.length} 个模块`, sublabel: '按行数取前 ' + MAX_NODES + ' 个' });
  }

  const edges = new Map();
  const stubs = new Map();
  const stubOf = id => {
    const label = labelOf(id);
    const stubId = 'ext-' + h(label);
    const stub = stubs.get(stubId) || { id: stubId, label, modules: [] };
    stub.modules.push(id);
    stubs.set(stubId, stub);
    return stubId;
  };
  for (const [pair, weight] of graph.edges) {
    const [from, to] = pair.split('\0');
    const fromIn = shownIds.has(from);
    const toIn = shownIds.has(to);
    if (fromIn && toIn) connect(edges, idOfModule(from), idOfModule(to), weight, pair);
    else if (fromIn && !group.modules.some(m => m.id === to)) connect(edges, idOfModule(from), stubOf(to), weight, pair);
    else if (toIn && !group.modules.some(m => m.id === from)) connect(edges, stubOf(from), idOfModule(to), weight, pair);
  }
  for (const stub of stubs.values()) {
    refs.nodes[stub.id] = { modules: [...new Set(stub.modules)] };
    components.push({
      id: stub.id, type: 'external', label: clip('外部 · ' + stub.label, 60),
      sublabel: '相邻功能块', drilldowns: [{ href: groupDrillName(stub.label), label: clip('展开：' + stub.label, 80) }],
    });
  }
  for (const [k, entry] of edges) refs.edges[key(entry.from, entry.to)] = entry.refs;

  return {
    level: 'group',
    diagram: diagramOf(group.label + ' · 模块', name, components, connectionsOf(edges)),
    crumbs: [{ label: '功能架构', href: PARENT_PAGE }, { label: group.label }],
    refs,
  };
}

function modulePage(graph, features, name) {
  const mod = [...graph.modules.values()].find(item => moduleDrillName(item.id) === name);
  if (!mod) return null;
  const { labelOf } = groupsOf(graph, features);
  const files = [...graph.files.keys()].filter(file => graph.moduleOf(file) === mod.id)
    .sort((a, b) => (graph.files.get(b).loc - graph.files.get(a).loc) || a.localeCompare(b));
  const shown = files.slice(0, MAX_NODES);
  const shownSet = new Set(shown);
  const idOfFile = file => 'file-' + h(file);
  const relative = file => (file.startsWith(mod.id + '/') ? file.slice(mod.id.length + 1) : file);
  const refs = { nodes: {}, edges: {} };

  const components = shown.map(file => {
    const fact = graph.files.get(file);
    const names = [...new Set((fact.functions || []).map(fn => fn.name).filter(Boolean))];
    refs.nodes[idOfFile(file)] = { files: [file], module: mod.id };
    const explanation = names.length
      ? '函数（' + names.length + '）：' + names.slice(0, 12).join('、') + (names.length > 12 ? ' 等' : '')
      : '没有解析到函数声明';
    return {
      id: idOfFile(file), type: 'backend', label: clipLeft(relative(file), 40),
      sublabel: fact.loc + ' 行 · ' + (fact.functions || []).length + ' 个函数',
      explanation: clip(file + '\n' + explanation, 1100),
    };
  });
  if (files.length > shown.length) {
    components.push({ id: 'more-files', type: 'backend', label: `另有 ${files.length - shown.length} 个文件`, sublabel: '按行数取前 ' + MAX_NODES + ' 个' });
  }

  const edges = new Map();
  const stubs = new Map();
  const stubOf = file => {
    const otherModule = graph.moduleOf(file);
    const stubId = 'ext-' + h(otherModule);
    const stub = stubs.get(stubId) || { id: stubId, moduleId: otherModule, files: [] };
    stub.files.push(file);
    stubs.set(stubId, stub);
    return stubId;
  };
  for (const file of shown) {
    for (const link of graph.links.get(file) || []) {
      if (!link.to || link.to === file) continue;
      if (shownSet.has(link.to)) connect(edges, idOfFile(file), idOfFile(link.to), 1, [file, link.to]);
      else if (graph.moduleOf(link.to) !== mod.id) connect(edges, idOfFile(file), stubOf(link.to), 1, [file, link.to]);
    }
    for (const user of graph.users.get(file) || []) {
      if (shownSet.has(user) || graph.moduleOf(user) === mod.id) continue;
      connect(edges, stubOf(user), idOfFile(file), 1, [user, file]);
    }
  }
  for (const stub of stubs.values()) {
    refs.nodes[stub.id] = { files: [...new Set(stub.files)], module: stub.moduleId };
    components.push({
      id: stub.id, type: 'external', label: clip('外部 · ' + stub.moduleId, 60),
      sublabel: '相邻模块', drilldowns: [{ href: moduleDrillName(stub.moduleId), label: clip('展开文件：' + stub.moduleId, 80) }],
    });
  }
  for (const [k, entry] of edges) refs.edges[key(entry.from, entry.to)] = entry.refs;

  const groupLabel = labelOf(mod.id);
  return {
    level: 'module',
    diagram: diagramOf(mod.id + ' · 文件', name, components, connectionsOf(edges)),
    crumbs: [{ label: '功能架构', href: PARENT_PAGE }, { label: groupLabel, href: groupDrillName(groupLabel) }, { label: mod.id }],
    refs,
  };
}

export function resolveDrill(name, graph, features = []) {
  if (!graph?.modules) return null;
  if (/^drill-g-[a-f0-9]{12}\.html$/.test(name)) return groupPage(graph, features, name);
  if (/^drill-m-[a-f0-9]{12}\.html$/.test(name)) return modulePage(graph, features, name);
  return null;
}

// Red / light red for one drill page, by the ids that page's DOM carries.
export function tintForDrill(drill, graph, overlays) {
  const tint = { nodes: {}, edges: {} };
  if (!drill || !overlays) return tint;
  const byModule = overlays.byModule || {};
  const byFile = overlays.byFile || {};
  const byEdge = overlays.byEdge || {};
  const stateOfModule = id => visual(byModule[id]?.visualState);
  // A file is red because a violation names it; a module drift that names no file at all tints
  // every file of that module instead.
  const moduleHasFileEvidence = id => Object.keys(byFile).some(file => graph.moduleOf(file) === id);
  const stateOfFile = file => visual(byFile[file]?.visualState)
    || (moduleHasFileEvidence(graph.moduleOf(file)) ? null : stateOfModule(graph.moduleOf(file)));

  for (const [id, ref] of Object.entries(drill.refs.nodes)) {
    let state = null;
    if (drill.level === 'group') for (const m of ref.modules) state = worse(state, stateOfModule(m));
    else for (const f of ref.files) state = worse(state, stateOfFile(f));
    if (state) tint.nodes[id] = state;
  }
  for (const [k, pairs] of Object.entries(drill.refs.edges)) {
    let state = null;
    if (drill.level === 'group') {
      for (const pair of pairs) state = worse(state, visual(byEdge[pair]?.visualState));
    } else {
      // File import: red only when both files are named by a violation and their modules' edge is.
      for (const [from, to] of pairs) {
        const moduleEdge = visual(byEdge[key(graph.moduleOf(from), graph.moduleOf(to))]?.visualState);
        if (moduleEdge && visual(byFile[from]?.visualState) && visual(byFile[to]?.visualState)) state = worse(state, moduleEdge);
      }
    }
    if (state) tint.edges[k] = state;
  }
  return tint;
}
