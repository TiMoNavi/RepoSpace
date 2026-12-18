// Recursive functional architecture: 功能域 → 模块 → 文件 → 函数.
//
// Level 1 (functional domains) and the module layer use AI understanding when it is available
// (records written by `ai-understanding.mjs`). Everything else — dependency edges, in/out
// degrees, function facts, line numbers and source citations — stays deterministic static data.
// When AI understanding is disabled or unavailable the same structure is emitted with explicit
// "静态" tags instead of pretending that directory rules are AI output.
import { createHash } from 'node:crypto';
import path from 'node:path';
import { moduleOf, featureRuleFor } from './source-index.mjs';

const sha256 = value => createHash('sha256').update(value).digest('hex');
const shortId = value => sha256(value).slice(0, 10);

export const FA_ROOT_NAME = 'functional-architecture';
export const MAX_FILES_PER_MODULE = 16;
export const MAX_FUNCTIONS_PER_FILE = 12;
export const MAX_SOURCES_PER_COMPONENT = 3;
const MAX_CHILDREN = 320;
// Archify's architecture layout validates label legibility and clean edges. Keep top-level
// domains and cross-domain edges bounded so large repositories stay renderable.
const MAX_DOMAINS = 10;
const MAX_DOMAIN_EDGES = 14;
const MAX_DOMAIN_LABEL_UNITS = 18;
const MAX_NODE_LABEL_UNITS = 26;

const sha = shortId;

/** Clamp a label to a width budget (CJK / full-width = 2 units, ASCII = 1 unit). */
export function clampLabel(text, maxUnits) {
  const raw = String(text ?? '').replace(/\s+/g, ' ').trim();
  let units = 0;
  let out = '';
  for (const ch of raw) {
    const width = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(ch) ? 2 : 1;
    if (units + width > maxUnits - 1) return out.trimEnd() + '…';
    units += width;
    out += ch;
  }
  return out;
}

function staticDomainLabel(moduleId) {
  if (moduleId === '(root)') return '根目录';
  const first = moduleId.split('/')[0];
  return clampLabel(first || moduleId, MAX_DOMAIN_LABEL_UNITS);
}

// What the user (flow, ideal architecture) or the host AI (classification) said about a module outranks
// what the small local model guessed. Features of source 'ai' are the model's own output fed back to the
// other views; they are not an authority here.
function featureFor(features, moduleId) {
  const match = featureRuleFor((features || []).filter(feature => feature.source !== 'ai'), moduleId);
  return match || null;
}

function fileRank(entry) {
  const file = entry.file;
  if (/\.d\.[cm]?ts$/.test(file)) return 2;
  if (/(?:^|\/)(?:tests?|__tests__)(?:\/|$)/.test(file) || /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(file)) return 1;
  return 0;
}

function compareFiles(a, b) {
  return (fileRank(a) - fileRank(b)) || (b.fact.loc - a.fact.loc) || a.file.localeCompare(b.file);
}

/** Files grouped by module id, most representative first (source before tests, larger first). */
export function filesByModule(graph) {
  const map = new Map();
  for (const [file, fact] of graph.files) {
    const id = moduleOf(file);
    if (!map.has(id)) map.set(id, []);
    map.get(id).push({ file, fact });
  }
  for (const list of map.values()) list.sort(compareFiles);
  return map;
}

function moduleDegrees(graph) {
  const out = new Map();
  const incoming = new Map();
  for (const key of graph.edges.keys()) {
    const [from, to] = key.split('\0');
    out.set(from, (out.get(from) || 0) + 1);
    incoming.set(to, (incoming.get(to) || 0) + 1);
  }
  return { out, incoming };
}

function signatureFunction(fact) {
  const fns = fact.functions || [];
  const named = fn => fn.name && !/^<.*>$/.test(fn.name);
  return fns.find(fn => fn.nesting === 0 && named(fn)) || fns.find(named) || null;
}

function topFunctions(fact) {
  const fns = fact.functions || [];
  const named = fn => fn.name && !/^<.*>$/.test(fn.name);
  const top = fns.filter(fn => fn.nesting === 0 && named(fn));
  return (top.length ? top : fns.filter(named)).sort((a, b) => a.line - b.line);
}

function normalizeUnderstanding(understanding) {
  const u = understanding || {};
  return {
    enabled: Boolean(u.enabled),
    ready: u.enabled ? u.ready !== false : false,
    provider: u.provider || null,
    model: u.model || null,
    status: u.status || (u.enabled ? 'unknown' : 'disabled'),
    reason: u.reason || null,
    modules: u.modules && typeof u.modules === 'object' ? u.modules : {},
    domains: u.domains && typeof u.domains === 'object' ? u.domains : {},
  };
}

function aiRecord(view, moduleId) {
  const record = view.modules[moduleId];
  return record && record.source === 'ai' && record.explanation ? record : null;
}

// A feature that stands for several modules names the group; each module then gets the group's name plus its own tail.
function moduleLabel(own, id) {
  if (!own) return id;
  if ((own.paths || []).length <= 1) return own.label;
  return `${own.label} · ${id.split('/').pop()}`;
}

// A domain is identified by a key, never by its wording: the key is what ids, drill-down links, the red
// tint and the timeline hang on. Ideal / flow domains are keyed by the user's own words; the model's
// domains by the sticky key assigned in ai-understanding.mjs.
function domainOfModule(moduleId, view, features) {
  const feature = featureFor(features, moduleId);
  const named = feature && (feature.domain || (feature.source !== 'classified' ? feature.label : null));
  if (named) return { key: 'f:' + named, label: clampLabel(named, MAX_DOMAIN_LABEL_UNITS), source: 'feature' };
  const record = aiRecord(view, moduleId);
  if (record && typeof record.domain === 'string' && record.domain.trim()) {
    const assigned = view?.domains?.[moduleId];
    const label = assigned?.label || record.domain;
    return { key: assigned?.key || 'ai:' + label, label: clampLabel(label, MAX_DOMAIN_LABEL_UNITS), source: 'ai' };
  }
  const label = staticDomainLabel(moduleId);
  return { key: 's:' + label, label, source: 'static' };
}

function citeList(evidence, entries, limit = MAX_SOURCES_PER_COMPONENT) {
  if (!evidence) return [];
  const seen = new Set();
  const out = [];
  for (const entry of entries) {
    if (out.length >= limit) break;
    const fn = signatureFunction(entry.fact);
    const cite = evidence.cite(
      entry.file,
      fn ? { line: fn.line, endLine: fn.endLine, label: `${fn.name}()` } : { line: 1, label: `${entry.fact.loc || 1} 行` }
    );
    if (!cite) continue;
    const key = `${cite.path}:${cite.line || 0}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...cite, absolute: entry.file });
  }
  return out;
}

function moduleCopy(moduleId, graph, degrees, view) {
  const mod = graph.modules.get(moduleId) || { files: 0, loc: 0 };
  const record = aiRecord(view, moduleId);
  if (record) {
    const title = typeof record.title === 'string' ? record.title.trim() : '';
    const text = `${title ? title + '：' : ''}${String(record.explanation).trim()}`;
    const keyFunctions = Array.isArray(record.keyFunctions) ? record.keyFunctions.slice(0, 8) : [];
    const suffix = keyFunctions.length ? ` 关键函数：${keyFunctions.map(name => name + '()').join('、')}。` : '';
    return {
      explanation: (text + suffix).slice(0, 1200),
      tag: 'AI',
      source: 'ai',
    };
  }
  const head = view.enabled
    ? (view.ready ? 'AI 理解待更新，以下为静态事实' : 'AI 理解不可用，以下为静态事实')
    : '静态概要（未经 AI 理解）';
  return {
    explanation: `${head}：${mod.files} 个文件、${mod.loc} 行；直接依赖 ${degrees.out.get(moduleId) || 0} 个模块，被 ${degrees.incoming.get(moduleId) || 0} 个模块依赖。`.slice(0, 1200),
    tag: view.enabled ? '待 AI 理解' : '静态',
    source: 'static',
  };
}

function topSubtitle(view, aiModules, totalModules) {
  if (!view.enabled) return '静态结构（未启用 AI 理解）';
  if (!view.ready) return `AI 理解不可用（${view.reason || view.status || 'unavailable'}）· 静态结构`;
  const via = [view.provider, view.model].filter(Boolean).join(' · ');
  return `AI 增量理解 ${aiModules}/${totalModules} 个模块${via ? ' · ' + via : ''}`;
}

function childName(kind, key) {
  return `${FA_ROOT_NAME}.${kind}-${sha(kind + ':' + key)}`;
}

// The drill-down page of one module (its files), for links from other views.
export const moduleChildName = moduleId => childName('m', moduleId) + '.html';

function diagramMeta({ title, subtitle, output, parentHref = null }) {
  const meta = {
    title,
    subtitle,
    output,
    locale: 'zh-CN',
    animation: 'trace',
    quality_profile: 'standard',
  };
  if (parentHref) meta.parentHref = parentHref;
  return meta;
}

function finishEvidence(diagram, evidence) {
  if (!evidence) return diagram;
  const withSources = diagram.components.some(component => Array.isArray(component.sources) && component.sources.length);
  if (withSources) diagram.meta.repository = evidence.meta();
  return diagram;
}

function buildFileDiagram(entry, fns, fnChild, parentName, evidence) {
  const { file } = entry;
  const includedFns = fns.slice(0, MAX_FUNCTIONS_PER_FILE);
  const fnId = fn => 'fn-' + sha(`${file}#${fn.name}#${fn.line}`);
  const byName = new Map();
  for (const fn of includedFns) if (!byName.has(fn.name)) byName.set(fn.name, fn);
  const fnComponents = includedFns.map(fn => {
    const component = {
      id: fnId(fn),
      type: 'backend',
      label: clampLabel(`${fn.name}()`, MAX_NODE_LABEL_UNITS),
      sublabel: `L${fn.line}–${fn.endLine} · 复杂度 ${fn.complexity}`,
      explanation: `静态事实：位于 ${file} 第 ${fn.line} 行，共 ${Math.max(1, fn.endLine - fn.line + 1)} 行，圈复杂度 ${fn.complexity}，函数内调用 ${(fn.calls || []).length} 处。`.slice(0, 1200),
      tag: '静态',
    };
    if (evidence) {
      const cite = evidence.cite(file, { line: fn.line, endLine: fn.endLine, label: `${fn.name}()` });
      if (cite) component.sources = [cite];
    }
    return component;
  });
  const callPairs = [];
  for (const fn of includedFns) {
    for (const call of fn.calls || []) {
      if (call.namespace) continue;
      const target = byName.get(call.name);
      if (!target || target === fn) continue;
      callPairs.push([fnId(fn), fnId(target), 1]);
    }
  }
  const fnDiagram = {
    schema_version: 1,
    diagram_type: 'architecture',
    meta: diagramMeta({
      title: `${path.posix.basename(file)} · 函数`,
      subtitle: fns.length > includedFns.length
        ? `文件 ${file} · 共 ${fns.length} 个函数，展示前 ${includedFns.length} 个`
        : `文件 ${file} · ${fns.length} 个函数`,
      output: `${fnChild}.html`,
      parentHref: `${parentName}.html`,
    }),
    layout: { mode: 'auto' },
    components: fnComponents,
    connections: tallyEdges(callPairs, id => id, '次调用'),
  };
  return { name: fnChild, kind: 'file', parent: parentName, diagram: finishEvidence(fnDiagram, evidence) };
}

function tallyEdges(pairs, idOf, suffix, { limit = Infinity } = {}) {
  const tally = new Map();
  for (const [from, to, count = 1] of pairs) {
    if (!from || !to || from === to) continue;
    const key = from + '\0' + to;
    tally.set(key, (tally.get(key) || 0) + count);
  }
  let entries = [...tally.entries()];
  if (entries.length > limit) {
    entries = entries
      .sort(([a, wa], [b, wb]) => (wb - wa) || a.localeCompare(b))
      .slice(0, limit)
      .sort(([a], [b]) => a.localeCompare(b));
  } else {
    entries.sort(([a], [b]) => a.localeCompare(b));
  }
  return entries.map(([key, weight]) => {
    const [from, to] = key.split('\0');
    return { id: 'edge-' + sha('edge:' + key), from: idOf(from), to: idOf(to), label: `${weight} ${suffix}` };
  });
}

function moduleEdgePairs(graph, moduleIds, include) {
  const set = new Set(moduleIds);
  const pairs = [];
  for (const [key, weight] of graph.edges) {
    const [from, to] = key.split('\0');
    if (!set.has(from) || !set.has(to)) continue;
    if (include && !include(from, to)) continue;
    pairs.push([from, to, weight]);
  }
  return pairs;
}

function fileEdgePairs(graph, files) {
  const set = new Set(files);
  const pairs = [];
  for (const file of files) {
    for (const link of graph.links.get(file) || []) {
      if (link.to && set.has(link.to)) pairs.push([file, link.to, 1]);
    }
  }
  return pairs;
}

/**
 * Builds the top functional architecture diagram and every drilldown child
 * (domain → modules → files → functions). Deterministic output: no timestamps inside diagrams.
 */
export function buildFunctionalArchitecture(graph, options = {}) {
  const { features = [], understanding = null, evidence = null, projectName = '' } = options;
  const view = normalizeUnderstanding(understanding);
  // Every cited file's line count in one git process, before the first citation asks for it.
  evidence?.prefetchLines?.([...graph.files.keys()].map(file => evidence.repoPath(file)));
  const byModule = filesByModule(graph);
  const degrees = moduleDegrees(graph);
  const moduleIds = [...graph.modules.keys()].sort();
  const moduleSet = new Set(moduleIds);

  const domainByModule = new Map();
  const groups = new Map();
  for (const id of moduleIds) {
    const domain = domainOfModule(id, view, features);
    domainByModule.set(id, domain);
    if (!groups.has(domain.key)) groups.set(domain.key, { key: domain.key, label: domain.label, source: domain.source, modules: [] });
    const group = groups.get(domain.key);
    group.modules.push(id);
    if (domain.source === 'ai' && group.source === 'static') group.source = 'ai';
  }
  let domainList = [...groups.values()].sort((a, b) => a.label.localeCompare(b.label, 'zh-Hans-CN') || a.key.localeCompare(b.key));
  if (domainList.length > MAX_DOMAINS) {
    // Presentation budget: keep the largest domains and fold the rest into one labelled group.
    const ranked = [...domainList].sort((a, b) => b.modules.length - a.modules.length || a.label.localeCompare(b.label, 'zh-Hans-CN') || a.key.localeCompare(b.key));
    const kept = ranked.slice(0, MAX_DOMAINS - 1);
    const merged = { key: 'merged:other', label: '其他领域', source: 'static', modules: [] };
    for (const domain of ranked.slice(MAX_DOMAINS - 1)) {
      merged.modules.push(...domain.modules);
      if (domain.source === 'ai') merged.source = 'ai';
    }
    merged.modules.sort();
    for (const id of merged.modules) domainByModule.set(id, { key: merged.key, label: merged.label, source: merged.source });
    for (const domain of kept) domain.modules.sort();
    domainList = [...kept, merged].sort((a, b) => a.label.localeCompare(b.label, 'zh-Hans-CN') || a.key.localeCompare(b.key));
  }

  const domainIdOf = key => 'domain-' + sha('domain:' + key);
  const moduleComponentId = id => 'module-' + sha('module:' + id);
  const fileKey = file => 'file:' + file;

  // Which modules / files stand behind each component: the red tint and the timeline read this, never labels.
  const rootScope = { level: 'group', nodes: {} };

  // ---------- Level 1: functional domains ----------
  const topComponents = domainList.map(domain => {
    const mods = [...domain.modules].sort((a, b) => a.localeCompare(b));
    let files = 0;
    let loc = 0;
    for (const id of mods) {
      const mod = graph.modules.get(id);
      files += mod?.files || 0;
      loc += mod?.loc || 0;
    }
    const aiRecords = mods.map(id => ({ id, record: aiRecord(view, id) })).filter(item => item.record);
    const drillName = childName('d', domain.key);
    let explanation;
    let tag;
    if (aiRecords.length) {
      const titles = aiRecords.map(item => (item.record.title || item.id).trim()).filter(Boolean);
      const head = titles.slice(0, 4).join('、') + (titles.length > 4 ? ' 等' : '');
      const text = `AI 归纳（${mods.length} 个模块）：${head}。${String(aiRecords[0].record.explanation).trim()}`;
      explanation = text.slice(0, 600);
      tag = 'AI';
    } else if (domain.source === 'feature') {
      // The user's own architecture named this domain: say so instead of calling it a static guess.
      explanation = `由理想架构或功能配置定义：${mods.length} 个模块、${files} 个文件、${loc} 行。`.slice(0, 600);
      tag = '架构定义';
    } else {
      const groupHead = view.enabled ? (view.ready ? 'AI 理解待更新，静态分组：' : 'AI 理解不可用，静态分组：') : '静态分组（未经 AI 理解）：';
      explanation = `${groupHead}${mods.length} 个模块、${files} 个文件、${loc} 行。`.slice(0, 600);
      tag = view.enabled ? '待 AI 理解' : '静态';
    }
    // Representative citations: one per module, preferring the modules with most dependents.
    const rankedModules = [...mods].sort((a, b) => (degrees.incoming.get(b) || 0) - (degrees.incoming.get(a) || 0) || a.localeCompare(b));
    const candidates = [];
    for (const id of rankedModules) {
      const first = (byModule.get(id) || [])[0];
      if (first) candidates.push(first);
    }
    const citations = citeList(evidence, candidates, MAX_SOURCES_PER_COMPONENT);
    const component = {
      id: domainIdOf(domain.key),
      type: 'backend',
      label: domain.label,
      sublabel: `${mods.length} 个模块 · ${files} 个文件 · ${loc} 行`,
      explanation,
      tag,
      drilldowns: [{ href: `${drillName}.html`, label: `${domain.label} · 模块`, diagram_type: 'architecture' }],
    };
    if (citations.length) component.sources = citations.map(({ absolute, ...cite }) => cite);
    rootScope.nodes[component.id] = { modules: mods, files: [] };
    return component;
  });

  const topConnections = tallyEdges(
    moduleEdgePairs(graph, moduleIds, (from, to) => domainByModule.get(from)?.key !== domainByModule.get(to)?.key)
      .map(([from, to, weight]) => [domainByModule.get(from).key, domainByModule.get(to).key, weight]),
    key => domainIdOf(key),
    '次导入',
    { limit: MAX_DOMAIN_EDGES }
  );

  const aiModules = moduleIds.filter(id => aiRecord(view, id)).length;
  const topDiagram = {
    schema_version: 1,
    diagram_type: 'architecture',
    meta: diagramMeta({
      title: projectName ? `功能架构 · ${projectName}` : '功能架构与依赖',
      subtitle: topSubtitle(view, aiModules, moduleIds.length),
      output: `${FA_ROOT_NAME}.html`,
    }),
    layout: { mode: 'auto' },
    components: topComponents,
    connections: topConnections,
  };
  const modelLine = view.enabled
    ? (view.ready
      ? `模型：${[view.provider, view.model].filter(Boolean).join(' · ') || '未知'}`
      : `AI 理解不可用：${view.reason || view.status || 'unavailable'}`)
    : '未启用 AI 理解（全部为静态结构）';
  topDiagram.cards = [
    {
      dot: 'cyan',
      title: 'AI 增量理解 + 递归下钻',
      items: [
        modelLine,
        `AI 覆盖 ${aiModules}/${moduleIds.length} 个模块；其余节点标记为「静态」或「待 AI 理解」`,
        '功能解释与分组来自模型；依赖边、函数行号与源码证据来自静态分析',
        'Passport 查看解释与源码证据；Ctrl/双击节点逐层下钻：功能域 → 模块 → 文件 → 函数',
      ],
    },
  ];
  finishEvidence(topDiagram, evidence);

  // ---------- Children: domain → module → file ----------
  // Domain and module diagrams are mandatory so every drilldown link in the top view and in a
  // domain view resolves. Function-level file diagrams share the remaining child budget: a file
  // without budget simply carries no drilldown link.
  const children = [];
  const domainChildNames = new Map(domainList.map(domain => [domain.key, childName('d', domain.key)]));
  const moduleChildNames = new Map(moduleIds.map(id => [id, childName('m', id)]));
  const budgetFileDiagrams = Math.max(0, MAX_CHILDREN - domainList.length - moduleIds.length);
  let usedFileDiagrams = 0;
  const addChild = entry => { children.push(entry); };

  // Domain children: list the modules of each functional domain.
  for (const domain of domainList) {
    const domChild = domainChildNames.get(domain.key);
    const modsSorted = [...domain.modules].sort((a, b) => a.localeCompare(b));
    const domainScope = { level: 'group', nodes: {} };
    const modComponents = modsSorted.map(id => {
      const mod = graph.modules.get(id) || { files: 0, loc: 0 };
      const copy = moduleCopy(id, graph, degrees, view);
      const own = featureFor(features, id);
      const modChild = moduleChildNames.get(id);
      const citations = citeList(evidence, byModule.get(id) || [], MAX_SOURCES_PER_COMPONENT);
      const component = {
        id: moduleComponentId(id),
        type: 'backend',
        label: clampLabel(moduleLabel(own, id), MAX_NODE_LABEL_UNITS),
        sublabel: own ? clampLabel(`${id} · ${mod.files} 个文件 · ${mod.loc} 行`, 60) : `${mod.files} 个文件 · ${mod.loc} 行`,
        explanation: own?.summary ? `${own.summary}（${id}）`.slice(0, 1200) : copy.explanation,
        tag: own ? (own.source === 'ideal' ? '理想架构' : own.source === 'classified' ? 'AI 归类' : '流程') : copy.tag,
        drilldowns: [{ href: `${modChild}.html`, label: `${id} · 文件`, diagram_type: 'architecture' }],
      };
      if (citations.length) component.sources = citations.map(({ absolute, ...cite }) => cite);
      domainScope.nodes[component.id] = { modules: [id], files: [] };
      return component;
    });
    const domainDiagram = {
      schema_version: 1,
      diagram_type: 'architecture',
      meta: diagramMeta({
        title: `${domain.label} · 模块`,
        subtitle: `功能域 · ${modsSorted.length} 个模块${domain.source === 'ai' ? ' · AI 归纳' : ' · 静态分组'}`,
        output: `${domChild}.html`,
        parentHref: `${FA_ROOT_NAME}.html`,
      }),
      layout: { mode: 'auto' },
      components: modComponents,
      connections: tallyEdges(
        moduleEdgePairs(graph, modsSorted, (from, to) => from !== to),
        id => moduleComponentId(id),
        '次导入'
      ),
    };
    addChild({ name: domChild, kind: 'domain', parent: null, scope: domainScope, diagram: finishEvidence(domainDiagram, evidence) });
  }

  // Module children: list the files of each module; queue function-level children within budget.
  const fileChildren = [];
  for (const domain of domainList) {
    const domChild = domainChildNames.get(domain.key);
    const modsSorted = [...domain.modules].sort((a, b) => a.localeCompare(b));
    for (const id of modsSorted) {
      const list = byModule.get(id) || [];
      if (!list.length) continue;
      const modChild = moduleChildNames.get(id);
      const included = list.slice(0, MAX_FILES_PER_MODULE);
      const moduleScope = { level: 'file', nodes: {} };
      const fileComponents = included.map(entry => {
        const { file, fact } = entry;
        const fns = topFunctions(fact);
        const rel = id === '(root)' ? file : file.startsWith(id + '/') ? file.slice(id.length + 1) : file;
        const fnPreview = fns.slice(0, 6).map(fn => fn.name + '()').join('、');
        const explanation = (
          `静态事实：${fact.loc} 行，声明 ${(fact.functions || []).length} 个函数` +
          (fnPreview ? `；${fns.length > 6 ? '主要' : '顶层'}函数：${fnPreview}${fns.length > 6 ? ' 等' : ''}` : '') +
          '。'
        ).slice(0, 1200);
        const citations = citeList(evidence, [entry], 1);
        const component = {
          id: 'file-' + sha(fileKey(file)),
          type: 'backend',
          label: clampLabel(rel.length > 34 ? path.posix.basename(rel) : rel, MAX_NODE_LABEL_UNITS),
          sublabel: `${fns.length} 个函数 · ${fact.loc} 行`,
          explanation,
          tag: '静态',
        };
        if (citations.length) component.sources = citations.map(({ absolute, ...cite }) => cite);
        moduleScope.nodes[component.id] = { modules: [id], files: [file] };
        if (fns.length && usedFileDiagrams < budgetFileDiagrams) {
          usedFileDiagrams += 1;
          const fnChild = childName('f', file);
          component.drilldowns = [{ href: `${fnChild}.html`, label: `${path.posix.basename(file)} · 函数`, diagram_type: 'architecture' }];
          fileChildren.push(buildFileDiagram(entry, fns, fnChild, modChild, evidence));
        }
        return component;
      });
      const moduleDiagram = {
        schema_version: 1,
        diagram_type: 'architecture',
        meta: diagramMeta({
          title: `${id} · 文件`,
          subtitle: list.length > included.length
            ? `模块 ${id} · 共 ${list.length} 个文件，展开规模最大的 ${included.length} 个`
            : `模块 ${id} · ${list.length} 个文件`,
          output: `${modChild}.html`,
          parentHref: `${domChild}.html`,
        }),
        layout: { mode: 'auto' },
        components: fileComponents,
        connections: tallyEdges(
          fileEdgePairs(graph, included.map(item => item.file)),
          file => 'file-' + sha(fileKey(file)),
          '次导入'
        ),
      };
      addChild({ name: modChild, kind: 'module', parent: domChild, scope: moduleScope, diagram: finishEvidence(moduleDiagram, evidence) });
    }
  }
  for (const child of fileChildren) addChild(child);

  const stats = {
    domains: domainList.length,
    modules: moduleIds.length,
    files: graph.files.size,
    functions: [...graph.files.values()].reduce((sum, fact) => sum + (fact.functions?.length || 0), 0),
    aiModules,
    staticModules: moduleIds.length - aiModules,
    children: children.length,
    domainsByAi: domainList.filter(domain => domain.source === 'ai').length,
  };
  return { diagram: topDiagram, children, stats, scope: rootScope };
}

export function buildChildrenArtifact(children, { snapshotId = null, rootScope = null } = {}) {
  return {
    schema: 1,
    rootScope,
    view: FA_ROOT_NAME,
    root: `${FA_ROOT_NAME}.html`,
    snapshotId,
    children: children.map(child => ({
      name: child.name,
      kind: child.kind,
      parent: child.parent || null,
      digest: sha256(JSON.stringify(child.diagram, null, 2) + '\n'),
      scope: child.scope || null,
      diagram: child.diagram,
    })),
  };
}
