import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

let archifyModulesPromise = null;
async function loadArchifyAnalysis() {
  if (!archifyModulesPromise) {
    const base = path.join(APP_ROOT, 'vendor/archify/modules/code-analysis');
    archifyModulesPromise = Promise.all([
      import(pathToFileURL(path.join(base, 'graphs/module.mjs')).href),
      import(pathToFileURL(path.join(base, 'evaluate/index.mjs')).href),
      import(pathToFileURL(path.join(base, 'lib/architecture-brief.mjs')).href),
    ]).then(([graphsMod, evalMod, briefMod]) => ({
      buildModuleGraph: graphsMod.buildModuleGraph,
      evaluate: evalMod.evaluate,
      architectureBrief: briefMod.architectureBrief,
    }));
  }
  return archifyModulesPromise;
}

function adaptFactsForArchify(graph) {
  const atlas = graph.atlasInput();
  const files = (atlas.facts?.files || []).map(f => ({
    path: f.path,
    loc: f.loc || 1,
    role: f.role || 'source',
  }));
  const imports = (atlas.facts?.imports || []).map(imp => ({
    from: imp.from,
    to: imp.to || null,
    specifier: imp.specifier,
    line: imp.line || 1,
    kind: imp.kind || 'static',
    resolved: Boolean(imp.to),
  }));
  const functions = (atlas.facts?.functions || []).map(fn => ({
    file: fn.file,
    name: fn.name,
    line: fn.line || 1,
    endLine: fn.endLine || fn.line || 1,
    loc: Math.max(1, (fn.endLine || fn.line || 1) - (fn.line || 1) + 1),
    complexity: fn.complexity || 1,
    nesting: fn.nesting || 0,
  }));
  const rawLang = atlas.facts?.repository?.language || 'ts';
  // Archify's module graph understands 'ts' for JS/TS/mixed repos.
  const archifyLang = rawLang === 'kotlin' ? 'java' : 'ts';
  return {
    rawLanguage: rawLang,
    facts: {
      schema_version: 1,
      repository: { language: archifyLang, root: '.' },
      files,
      imports,
      functions,
      parse_errors: [],
      packageMarkers: [],
    },
    atlas,
  };
}

function classifyModuleRole(mod) {
  if (mod.fanIn === 0 && mod.fanOut > 0) return '入口/编排层';
  if (mod.fanIn > 0 && mod.fanOut === 0) return '基础/数据层';
  if (mod.fanIn > 0 && mod.fanOut > 0) return '核心中间层';
  return '独立模块';
}

function buildModuleExplanations(atlas, driftOverlays = null) {
  const modules = atlas?.graph?.modules || [];
  const byModuleDrift = driftOverlays?.byModule || {};
  const outgoing = new Map();
  const incoming = new Map();
  for (const mod of modules) {
    outgoing.set(mod.id, new Set());
    incoming.set(mod.id, new Set());
  }
  const fileModules = atlas?.graph?.fileModules || {};
  for (const imp of atlas?.facts?.imports || []) {
    if (!imp.to) continue;
    const fromMod = fileModules[imp.from];
    const toMod = fileModules[imp.to];
    if (fromMod && toMod && fromMod !== toMod) {
      outgoing.get(fromMod)?.add(toMod);
      incoming.get(toMod)?.add(fromMod);
    }
  }

  return modules.map(mod => {
    const role = classifyModuleRole(mod);
    const callers = [...(incoming.get(mod.id) || [])].sort();
    const callees = [...(outgoing.get(mod.id) || [])].sort();
    const drift = byModuleDrift[mod.id] || null;
    const parts = [
      `${mod.id} 属于${role}（${mod.files} 个文件，${mod.loc} 行）`,
      callers.length ? `被 ${callers.slice(0, 3).join('、')} 调用` : '无上游调用方',
      callees.length ? `依赖 ${callees.slice(0, 3).join('、')}` : '无下游跨模块依赖',
    ];
    if (drift?.visualState === 'red') parts.push('当前存在深红架构偏离告警');
    else if (drift?.visualState === 'light_red') parts.push('存在已暂缓的浅红架构偏离');
    return {
      id: mod.id,
      role,
      files: mod.files,
      loc: mod.loc,
      fanIn: mod.fanIn,
      fanOut: mod.fanOut,
      callers,
      callees,
      driftState: drift?.visualState || 'none',
      oneLiner: parts.join('，') + '。',
    };
  });
}

function composeRepoOneLiner({ rawLanguage, moduleCount, fileCount, brief, evalSummary, driftOverlays, branchSpec }) {
  const langLabel = rawLanguage === 'kotlin' ? 'Kotlin' : rawLanguage === 'ts+kotlin' ? 'TS + Kotlin' : 'JS/TS';
  if (fileCount === 0) {
    return `当前工作区尚未索引到可解析的源码文件（支持 JS/TS 与 Kotlin）。`;
  }
  const segments = [`本仓库为 ${langLabel} 项目（共 ${fileCount} 个源码文件、${moduleCount} 个模块）`];
  const topHotspot = brief?.hotspots?.[0];
  if (topHotspot) {
    segments.push(`核心枢纽模块为 ${topHotspot.id}（${topHotspot.files} 文件，入度 ${topHotspot.fanIn} / 出度 ${topHotspot.fanOut}）`);
  }
  const topEdge = brief?.strongestEdges?.[0];
  if (topEdge) {
    segments.push(`最强跨模块依赖为 ${topEdge.from} → ${topEdge.to}（权重 ${topEdge.weight}）`);
  }
  if (branchSpec?.exists && branchSpec.title) {
    segments.push(`当前分支追踪「${branchSpec.title}」`);
  }
  const alertCount = driftOverlays?.summary?.alert || 0;
  const deferredCount = driftOverlays?.summary?.deferred || 0;
  const diagTotal = (evalSummary?.errors || 0) + (evalSummary?.warnings || 0);
  if (alertCount > 0) {
    segments.push(`存在 ${alertCount} 项未暂缓的严重架构偏离（深红告警）`);
  } else if (deferredCount > 0) {
    segments.push(`无活跃偏离告警（${deferredCount} 项已暂缓为浅红）`);
  } else if (diagTotal > 0) {
    segments.push(`Archify 静态检查发现 ${diagTotal} 条结构诊断`);
  } else {
    segments.push(`当前依赖结构整体健康`);
  }
  return segments.join('，') + '。';
}

/**
 * Run vendored Archify static analysis + architectureBrief and synthesize
 * a deterministic one-sentence architecture explanation (0 model tokens).
 */
export async function explainArchitecture({ graph, driftOverlays = null, branchSpec = null, target = null } = {}) {
  if (!graph) {
    return {
      oneLiner: '代码图谱尚未初始化。',
      summary: { files: 0, modules: 0, diagnostics: { errors: 0, warnings: 0, info: 0 } },
      brief: null,
      diagnostics: [],
      modules: [],
    };
  }

  const { rawLanguage, facts, atlas } = adaptFactsForArchify(graph);
  const { buildModuleGraph, evaluate, architectureBrief } = await loadArchifyAnalysis();

  let moduleGraph = null;
  let evalResult = { summary: { errors: 0, warnings: 0, info: 0, suppressed: 0 }, rules: [], diagnostics: [] };
  let brief = null;
  try {
    moduleGraph = buildModuleGraph(facts, {});
    evalResult = evaluate(moduleGraph, {}, facts);
    const overview = {
      priorities: [],
      findings: evalResult.diagnostics.map(d => ({ id: d.id, code: d.code, status: 'open', relatedIds: [], impact: d.severity })),
    };
    const findingWhere = d => d?.subject?.file || d?.subject?.module || d?.subject?.from || '';
    brief = architectureBrief({ graph: moduleGraph, findings: evalResult.diagnostics, overview, findingWhere });
  } catch (error) {
    brief = { modules: atlas.graph.modules.length, edges: 0, hotspots: [], strongestEdges: [], structuralSignals: [], error: error.message };
  }

  const moduleExplanations = buildModuleExplanations(atlas, driftOverlays);
  const oneLiner = composeRepoOneLiner({
    rawLanguage,
    moduleCount: atlas.graph.modules.length,
    fileCount: atlas.facts.files.length,
    brief,
    evalSummary: evalResult.summary,
    driftOverlays,
    branchSpec,
  });

  let focused = null;
  if (target && String(target).trim()) {
    const cleanTarget = String(target).trim().replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '');
    const modHit = moduleExplanations.find(m => m.id === cleanTarget || cleanTarget.startsWith(m.id + '/'));
    const relatedDiagnostics = evalResult.diagnostics
      .filter(d => JSON.stringify(d.subject || {}).includes(cleanTarget))
      .slice(0, 15)
      .map(d => ({ id: d.id, code: d.code, dimension: d.dimension, severity: d.severity, message: d.message }));
    focused = modHit
      ? { target: cleanTarget, ...modHit, diagnostics: relatedDiagnostics }
      : { target: cleanTarget, oneLiner: `未在当前代码图中找到与 ${cleanTarget} 匹配的模块。`, diagnostics: relatedDiagnostics };
  }

  return {
    generatedAt: new Date().toISOString(),
    language: rawLanguage,
    oneLiner: focused ? focused.oneLiner : oneLiner,
    repoOneLiner: oneLiner,
    ...(focused ? { focused } : {}),
    summary: {
      files: atlas.facts.files.length,
      modules: atlas.graph.modules.length,
      diagnostics: evalResult.summary,
      rulesEvaluated: evalResult.rules,
      drift: driftOverlays?.summary || null,
    },
    brief,
    diagnostics: evalResult.diagnostics.slice(0, 30).map(d => ({
      id: d.id,
      code: d.code,
      dimension: d.dimension,
      severity: d.severity,
      message: d.message,
      subject: d.subject,
    })),
    modules: moduleExplanations,
  };
}
