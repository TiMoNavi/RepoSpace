import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { createTranslator, messagesFor } from '../../vendor/archify/modules/code-analysis/overlay/i18n.mjs';
import { idealFeatures, describeIdeal } from './ideal-mapping.mjs';
import { parseSourceFile, SOURCE, IGNORED, listProjectFiles, loadPathAliases, CodeGraph, featureRuleFor, buildTreeDiagram, buildArchitectureDiagram, buildSequenceDiagram } from './source-index.mjs';
import { DiagramHistory } from './diagram-history.mjs';
import { emptyView } from './empty-view.mjs';
import { buildGalaxyDiagram, buildGalaxy3dHtml } from './galaxy-3d.mjs';
import { buildCelesketchDiagram, buildCelesketch3dHtml } from './celesketch-3d.mjs';
import { AiUnderstanding } from './ai-understanding.mjs';
import { buildFunctionalArchitecture, buildChildrenArtifact, FA_ROOT_NAME } from './functional-architecture.mjs';
import { resolveGitEvidence } from './repo-evidence.mjs';
export { buildGalaxyDiagram, buildGalaxy3dHtml, buildCelesketchDiagram, buildCelesketch3dHtml };

const hash = value => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
const stable = value => JSON.stringify(value, null, 2) + '\n';
const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const VERSION = 4;
const TREE_FORMAT_VERSION = 7;
const CELESKETCH_FORMAT_VERSION = 2;
export const VIEW_NAMES = ['dependency-3d', 'galaxy-3d', 'celesketch-3d', 'functional-architecture', 'file-tree', 'local-sequence'];

function atomicWrite(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = file + '.next-' + process.pid;
  fs.writeFileSync(temporary, content);
  fs.renameSync(temporary, file);
}

function safeJson(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

async function readJson(file) {
  return JSON.parse((await fs.promises.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
}

export async function build3dHtml(model) {
  const empty = emptyView('custom-3d', model);
  if (empty) return empty;
  const atlasPath = path.join(APP_ROOT, 'vendor/archify/modules/code-analysis/overlay/atlas.mjs');
  const atlasModule = await import(pathToFileURL(atlasPath));
  const atlas = atlasModule.buildAtlas(model);
  // The atlas colours a function point by the finding it is linked to. Link the functions of the file that
  // holds a drifting import to that finding, so the violation is red in the cloud without clicking anything.
  atlas.findings.forEach((finding, index) => {
    if (finding.kind !== 'edges' || !finding.id?.startsWith?.('drift-')) return;
    const sources = new Set((finding.edges || []).map(edge => edge[0]));
    for (const row of atlas.functions) if (sources.has(row[0]) && row[6] === -1) row[6] = index;
  });
  const three = atlasModule.threeJs();
  const css = atlasModule.ATLAS3D_CSS;
  const script = atlasModule.ATLAS3D_JS;
  const translator = 'window.__archifyMakeAnalysisTranslator=' + createTranslator.toString() + ';';
  const mount = atlas.files.length
    ? 'window.__archifyAtlas3d.mount(document.getElementById("atlas3d-host"));'
    : 'document.getElementById("atlas3d-host").textContent="暂无 JS 或 TS 源文件";';
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>整体代码 3D 依赖图</title><style>html,body,#atlas3d-host{width:100%;height:100%;margin:0;background:#08111f;color:#e8f0fb;font:14px system-ui,sans-serif}#atlas3d-host{min-height:620px} ' + css + '</style></head><body><div id="atlas3d-host"></div><script id="bauify-analysis" type="application/json">' + safeJson({ ui: { locale: 'zh-CN', messages: messagesFor('zh-CN') } }) + '</script><script id="bauify-atlas-data" type="application/json">' + safeJson(atlas) + '</script><script id="bauify-atlas3d-data" type="application/json">' + safeJson(atlasModule.buildAtlas3dDetail({ findings: model.findings || [] })) + '</script><script id="bauify-three" type="text/plain">' + three + '</script><script>' + translator + '</script><script>' + script + '\n' + mount + '</script></body></html>';
}

function semanticSignature(fact) {
  if (!fact) return '';
  return JSON.stringify([
    fact.loc, fact.parseErrors,
    fact.imports.map(item => [item.specifier, item.bindings]),
    fact.functions.map(fn => [fn.name, fn.line, fn.endLine, fn.nesting, fn.complexity, fn.calls]),
    fact.topCalls,
  ]);
}

function indexedFunctions(fact) {
  const occurrences = new Map();
  return new Map((fact?.functions || []).map(fn => {
    const base = fn.name + '\0' + fn.nesting;
    const occurrence = occurrences.get(base) || 0;
    occurrences.set(base, occurrence + 1);
    return [base + '\0' + occurrence, fn];
  }));
}

function functionSummary(file, fn) {
  return { file, name: fn.name, line: fn.line, endLine: fn.endLine, nesting: fn.nesting, fingerprint: fn.fingerprint || null };
}

function importKey(item) {
  return JSON.stringify([item.specifier, item.kind, [...(item.bindings || [])].sort((a, b) => a.local.localeCompare(b.local))]);
}

function callKey(call) { return JSON.stringify([call.namespace || '', call.name]); }

function describeFactChange(file, before, after) {
  const oldFunctions = indexedFunctions(before);
  const newFunctions = indexedFunctions(after);
  const functionsAdded = [];
  const functionsRemoved = [];
  const functionsModified = [];
  for (const key of new Set([...oldFunctions.keys(), ...newFunctions.keys()])) {
    const oldFn = oldFunctions.get(key);
    const newFn = newFunctions.get(key);
    if (!oldFn) functionsAdded.push(functionSummary(file, newFn));
    else if (!newFn) functionsRemoved.push(functionSummary(file, oldFn));
    else if (oldFn.fingerprint !== newFn.fingerprint) {
      functionsModified.push({ before: functionSummary(file, oldFn), after: functionSummary(file, newFn) });
    }
  }
  const oldImports = new Map((before?.imports || []).map(item => [importKey(item), item]));
  const newImports = new Map((after?.imports || []).map(item => [importKey(item), item]));
  const importsAdded = [...newImports].filter(([key]) => !oldImports.has(key)).map(([, item]) => ({ file, specifier: item.specifier, kind: item.kind, bindings: item.bindings }));
  const importsRemoved = [...oldImports].filter(([key]) => !newImports.has(key)).map(([, item]) => ({ file, specifier: item.specifier, kind: item.kind, bindings: item.bindings }));
  const oldCalls = new Map((before?.topCalls || []).map(item => [callKey(item), item]));
  const newCalls = new Map((after?.topCalls || []).map(item => [callKey(item), item]));
  const topCallsAdded = [...newCalls].filter(([key]) => !oldCalls.has(key)).map(([, item]) => ({ file, name: item.name, namespace: item.namespace || null }));
  const topCallsRemoved = [...oldCalls].filter(([key]) => !newCalls.has(key)).map(([, item]) => ({ file, name: item.name, namespace: item.namespace || null }));
  const parseErrorsChanged = (before?.parseErrors || 0) !== (after?.parseErrors || 0);
  const parseIncomplete = Boolean(before?.parseErrors || after?.parseErrors);
  const syntaxChanged = !before || !after
    ? Boolean(before || after)
    : before.structureFingerprint !== after.structureFingerprint;
  const meaningful = functionsAdded.length + functionsRemoved.length + functionsModified.length
    + importsAdded.length + importsRemoved.length + topCallsAdded.length + topCallsRemoved.length > 0
    || syntaxChanged || parseErrorsChanged || (parseIncomplete && before?.hash !== after?.hash);
  return {
    path: file,
    kind: !before ? 'added' : !after ? 'deleted' : 'modified',
    beforeDigest: before?.hash || null,
    afterDigest: after?.hash || null,
    functionsAdded, functionsRemoved, functionsModified,
    importsAdded, importsRemoved, topCallsAdded, topCallsRemoved,
    syntaxChanged,
    ...(parseErrorsChanged ? { parseErrors: { before: before?.parseErrors || 0, after: after?.parseErrors || 0 } } : {}),
    ...(parseIncomplete ? { parseIncomplete: true } : {}),
    meaningful,
  };
}

const counters = () => ({ parsedFiles: 0, renderedViews: 0, tokenCalls: 0 });

export class IncrementalIndex {
  constructor({ projectRoot, dataRoot, flowFile = null, render = true, enabledViews = VIEW_NAMES, onUpdate = () => {}, history = null, ai = null, evidenceLinkMode = 'auto' }) {
    this.root = path.resolve(projectRoot);
    this.dataRoot = path.resolve(dataRoot);
    this.render = render;
    this.evidenceLinkMode = evidenceLinkMode;
    this.evidenceRoot = null;
    this.ai = ai && ai.provider !== 'off' ? new AiUnderstanding({ projectRoot: this.root, dataRoot: this.dataRoot, ...ai }) : null;
    this.aiJob = null;
    this.aiPending = null;
    this.initialViews = [...new Set(enabledViews)];
    if (!this.initialViews.length || this.initialViews.some(name => !VIEW_NAMES.includes(name))) throw new Error('Select one or more supported Archify views');
    this.onUpdate = onUpdate;
    this.history = history || new DiagramHistory({ dataRoot: this.dataRoot });
    this.stateFile = path.join(this.dataRoot, 'state.json');
    this.changeLogFile = path.join(this.dataRoot, 'change-log.json');
    this.factsRoot = path.join(this.dataRoot, 'facts');
    this.flowFile = flowFile ? path.resolve(flowFile) : path.join(APP_ROOT, 'flows/checkout.json');
    this.queue = Promise.resolve();
    this.revision = 0;
    this.retryPaths = new Set();
    this.retryFull = false;
    this.forcedViews = new Set();
    this.settingsDirty = false;
    this.classifiedFeatures = [];
    this.idealPlans = [];
  }

  // Module classifications written by the AI (features.json). They name and describe the
  // functional views, but a feature the user wrote into the flow file always wins.
  // Returns true when the effective feature list changed.
  setClassifiedFeatures(list) {
    const next = (Array.isArray(list) ? list : [])
      .filter(item => item && item.path && item.label)
      .map(item => ({
        id: 'cls-' + hash(String(item.path)).slice(0, 10),
        label: String(item.label),
        paths: [String(item.path)],
        ...(item.domain ? { domain: String(item.domain) } : {}),
        ...(item.summary ? { summary: String(item.summary) } : {}),
        source: 'classified',
      }))
      .sort((a, b) => a.paths[0].localeCompare(b.paths[0]));
    const changed = hash(next) !== hash(this.classifiedFeatures);
    this.classifiedFeatures = next;
    return changed;
  }

  // Keep the authored geometry and connections too. The viewer and mapping share one snapshot.
  setIdealPlans(list) {
    const next = (Array.isArray(list) ? list : [])
      .filter(plan => plan?.id && Array.isArray(plan?.diagram?.components))
      .map(plan => ({
        id: String(plan.id), title: plan.title || String(plan.id), source: plan.source || 'published',
        diagram: plan.diagram, diagramKey: hash(plan.diagram),
        bindings: plan.bindings || null,
      }));
    const changed = hash(next) !== hash(this.idealPlans);
    this.idealPlans = next;
    if (this.idealRender && !next.some(plan => plan.diagramKey === this.idealRender.key)) this.idealRender = null;
    return changed;
  }

  // Cache only the most recent diagram, including an in-flight render. Module ownership stays live.
  renderIdealHtml(key) {
    const plan = this.idealPlans.find(item => item.diagramKey === key);
    if (!plan) return null;
    if (this.idealRender?.key !== key) {
      const html = this.renderDiagramHtml('architecture', plan.diagram, { exact: true });
      this.idealRender = { key, html };
      html.catch(() => {
        if (this.idealRender?.html === html) this.idealRender = null;
      });
    }
    return this.idealRender.html;
  }

  // Ideal box -> modules, by Archify's own mapping. Recomputed from the live graph on purpose: it must
  // follow files that appear, move or disappear.
  idealMapping() {
    return describeIdeal(this.idealPlans, this.graph);
  }

  effectiveFeatures(flowFeatures = this.flow?.features || []) {
    const base = Array.isArray(flowFeatures) ? flowFeatures : [];
    const covered = path => base.some(feature => (feature.paths || []).some(p => path === p || path.startsWith(p + '/')));
    // An explicit flow feature always wins; then what the ideal architecture says; then what was classified.
    const ideal = idealFeatures(this.idealPlans, this.graph)
      .map(feature => ({ ...feature, paths: feature.paths.filter(p => !covered(p)) }))
      .filter(feature => feature.paths.length);
    const claimed = new Set(ideal.flatMap(feature => feature.paths));
    const classified = this.classifiedFeatures.filter(item => !covered(item.paths[0]) && !claimed.has(item.paths[0]));
    // Last layer: what the local model understood, for the views that name modules by features (galaxy ...).
    // It never overrides the layers above, and the functional builder does not treat it as an authority.
    const taken = new Set([...ideal, ...classified].flatMap(feature => feature.paths));
    const view = this.ai?.view?.() || null;
    const understood = Object.values(view?.modules || {})
      .filter(record => record?.title && !covered(record.id) && !taken.has(record.id))
      .map(record => ({
        id: 'ai-' + hash(record.id).slice(0, 10),
        label: String(record.title),
        paths: [record.id],
        ...(view.domains?.[record.id]?.label ? { domain: String(view.domains[record.id].label) } : {}),
        ...(record.explanation ? { summary: String(record.explanation) } : {}),
        source: 'ai',
      }))
      .sort((a, b) => a.paths[0].localeCompare(b.paths[0]));
    return [...base, ...ideal, ...classified, ...understood];
  }

  // Modules that the user's own architecture (a flow, the ideal architecture) already names. What the user
  // said outranks what a small local model would guess, so the model is not asked about them at all.
  userOwnedModules() {
    const features = this.effectiveFeatures().filter(feature => feature.source === 'ideal' || feature.source === undefined || feature.source === 'flow');
    const owned = new Set();
    for (const id of this.graph?.modules?.keys?.() || []) if (featureRuleFor(features, id)) owned.add(id);
    return owned;
  }

  factRecord(file, digest) {
    return path.join(this.factsRoot, hash([VERSION, file, digest]) + '.json');
  }

  async loadState() {
    if (this.state) return this.state;
    let state;
    try {
      const cached = await readJson(this.stateFile);
      if (cached.version === VERSION && cached.projectRoot === this.root && cached.render === this.render) state = cached;
    } catch (error) {
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
    }
    this.facts = Object.create(null);
    if (state) {
      for (const [file, entry] of Object.entries(state.files)) {
        try {
          const fact = await readJson(this.factRecord(file, entry.hash));
          if (fact.path !== file || fact.hash !== entry.hash) throw new SyntaxError('Fact record does not match its key');
          this.facts[file] = fact;
        } catch (error) {
          if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
          delete state.files[file];
          state.initialized = false;
        }
      }
      for (const [name, view] of Object.entries(state.views)) {
        const hasHtml = !this.render || fs.existsSync(path.join(this.dataRoot, 'views', name + '.html'));
        const hasDiagram = fs.existsSync(path.join(this.dataRoot, 'diagrams', name + '.json'));
        if (!hasHtml || !hasDiagram) {
          delete state.views[name];
          state.initialized = false;
        }
      }
    }
    const aliases = loadPathAliases(this.root);
    this.aliasSignature = JSON.stringify(aliases);
    this.graph = new CodeGraph(this.facts, { aliases, projectRoot: this.root });
    this.state = state || {
      version: VERSION, render: this.render, projectRoot: this.root, initialized: false,
      files: {}, treeFiles: [], treeFormatVersion: null, celesketchFormatVersion: null, scope: [], flowDigest: null, featureDigest: null, aliasSignature: this.aliasSignature,
      views: {}, enabledViews: [...this.initialViews], counters: counters(),
    };
    if (!Array.isArray(this.state.enabledViews)) this.state.enabledViews = [...VIEW_NAMES];
    else {
      if (
        state &&
        this.initialViews.includes('galaxy-3d') &&
        !this.state.enabledViews.includes('galaxy-3d') &&
        !this.state.views?.['galaxy-3d'] &&
        this.state.enabledViews.includes('dependency-3d')
      ) {
        const depIdx = this.state.enabledViews.indexOf('dependency-3d');
        this.state.enabledViews.splice(depIdx + 1, 0, 'galaxy-3d');
        this.forcedViews.add('galaxy-3d');
        this.settingsDirty = true;
      }
      if (
        state &&
        this.initialViews.includes('celesketch-3d') &&
        !this.state.enabledViews.includes('celesketch-3d') &&
        !this.state.views?.['celesketch-3d'] &&
        this.state.enabledViews.includes('dependency-3d')
      ) {
        const afterIdx = this.state.enabledViews.includes('galaxy-3d')
          ? this.state.enabledViews.indexOf('galaxy-3d')
          : this.state.enabledViews.indexOf('dependency-3d');
        this.state.enabledViews.splice(afterIdx + 1, 0, 'celesketch-3d');
        this.forcedViews.add('celesketch-3d');
        this.settingsDirty = true;
      }
    }
    return this.state;
  }

  initialize() { return this.update(null); }

  featureCoverage() {
    const features = this.effectiveFeatures();
    const modules = [...(this.graph?.modules.keys() || [])].sort();
    const unclassifiedModules = modules.filter(id => !features.some(feature =>
      feature.paths.some(prefix => id === prefix || id.startsWith(prefix + '/'))));
    return {
      moduleCount: modules.length,
      unclassifiedModuleCount: unclassifiedModules.length,
      unclassifiedModules: unclassifiedModules.slice(0, 50),
      truncatedModules: Math.max(0, unclassifiedModules.length - 50),
    };
  }

  recentChanges(limit = 20) {
    const safeLimit = Math.max(1, Math.min(10, Number(limit) || 5));
    const compactNames = values => ({
      names: values.slice(0, 12).map(item => typeof item === 'string' ? item : item.name),
      total: values.length,
    });
    try {
      const entries = JSON.parse(fs.readFileSync(this.changeLogFile, 'utf8'));
      if (!Array.isArray(entries)) return [];
      return entries.slice(-safeLimit).reverse().map(change => ({
        id: change.id, sequence: change.sequence, at: change.at,
        semanticImpact: change.semanticImpact,
        ...(change.turn ? { turn: change.turn } : {}),
        files: (change.files || []).slice(0, 30).map(file => ({
          path: file.path, kind: file.kind, afterDigest: file.afterDigest,
          functionsAdded: compactNames(file.functionsAdded || []),
          functionsRemoved: compactNames(file.functionsRemoved || []),
          functionsModified: compactNames((file.functionsModified || []).map(item => item.after)),
          importsAdded: (file.importsAdded || []).map(item => item.specifier),
          importsRemoved: (file.importsRemoved || []).map(item => item.specifier),
          syntaxChanged: Boolean(file.syntaxChanged),
          meaningful: file.meaningful,
          ...(file.parseIncomplete ? { parseIncomplete: true } : {}),
        })),
        truncatedFiles: (change.truncatedFiles || 0) + Math.max(0, (change.files || []).length - 30),
      }));
    } catch (error) {
      if (error.code === 'ENOENT' || error instanceof SyntaxError) return [];
      throw error;
    }
  }

  recordChangeSet(changeSet) {
    let entries = [];
    try {
      const loaded = JSON.parse(fs.readFileSync(this.changeLogFile, 'utf8'));
      if (Array.isArray(loaded)) entries = loaded;
    } catch (error) {
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
    }
    if (entries.some(item => item.id === changeSet.id)) return;
    const maxFilesPerBatch = 200;
    const recorded = {
      ...changeSet,
      files: changeSet.files.slice(0, maxFilesPerBatch),
      ...(changeSet.files.length > maxFilesPerBatch ? { truncatedFiles: changeSet.files.length - maxFilesPerBatch } : {}),
    };
    entries = [...entries, recorded].slice(-100);
    atomicWrite(this.changeLogFile, stable(entries));
  }

  async setEnabledViews(names) {
    const requested = [...new Set(names)];
    if (!requested.length || requested.some(name => !VIEW_NAMES.includes(name))) {
      throw new Error('Select one or more supported Archify views');
    }
    return this.update([], { enabledViews: requested });
  }

  update(paths, options = {}) {
    const task = this.queue.then(async () => {
      if (options.flowChanged) this.flow = null;
      const requested = paths == null || options.reconcile || this.retryFull
        ? null
        : [...new Set([...this.retryPaths, ...paths])];
      try {
        if (options.enabledViews) {
          await this.loadState();
          const enabledViews = options.enabledViews;
          const previous = new Set(this.state.enabledViews || VIEW_NAMES);
          this.state.enabledViews = enabledViews;
          this.forcedViews = new Set(enabledViews.filter(name => !previous.has(name)));
          this.settingsDirty = true;
        }
        const result = await this.#update(requested, { turn: options.turn || null, aiRefresh: Boolean(options.aiRefresh) });
        this.retryPaths.clear();
        this.retryFull = false;
        return result;
      } catch (error) {
        // Rebuild the in-memory index from the last committed manifest before retrying.
        this.state = null;
        this.graph = null;
        this.facts = null;
        this.flow = null;
        if (requested === null) this.retryFull = true;
        else for (const file of requested) this.retryPaths.add(file);
        throw error;
      }
    });
    this.queue = task.catch(() => {});
    return task;
  }

  /** Content identity of the current source facts (used for AI records and child artifacts). */
  sourceDigest() {
    if (!this.facts) return null;
    const rows = Object.entries(this.facts)
      .map(([file, fact]) => [file, fact.hash])
      .sort((a, b) => a[0].localeCompare(b[0]));
    return 'snap-' + hash(rows).slice(0, 16);
  }

  aiStatus() {
    if (!this.ai) {
      return { enabled: false, provider: 'off', resolvedProvider: null, model: null, ready: false, status: 'disabled', reason: null, health: null, modules: 0, aiModules: 0, lastRun: null, totals: null, running: false };
    }
    return { ...this.ai.status(), running: Boolean(this.aiJob) };
  }

  #resolveEvidence() {
    if (!this.render) return null;
    return resolveGitEvidence(this.root, { linkMode: this.evidenceLinkMode });
  }

  /** Runs one AI understanding pass over the changed modules and republishes the architecture. */
  async refreshAi({ force = false, trigger = 'manual' } = {}) {
    if (!this.ai) return { ok: false, skipped: true, reason: 'disabled', requested: [], generated: [], unchanged: [], removed: [], failed: [] };
    await this.loadState();
    const summary = await this.ai.refresh(this.graph, { trigger, snapshotId: this.sourceDigest(), force, skip: this.userOwnedModules() });
    // Republish even when nothing was generated so availability changes reach the diagram.
    await this.update([], { aiRefresh: true });
    return summary;
  }

  /** Background AI pass triggered after code changes; serialized, coalescing pending triggers. */
  scheduleAiRefresh(trigger = 'change') {
    if (!this.ai) return;
    if (this.aiJob) {
      this.aiPending = trigger;
      return;
    }
    this.aiJob = (async () => {
      try {
        const summary = await this.refreshAi({ trigger });
        if (summary && !summary.skipped) {
          console.log(JSON.stringify({
            event: 'ai-understanding', ok: summary.ok, provider: summary.provider || null, model: summary.model || null,
            trigger, requested: summary.requested?.length || 0, generated: summary.generated || [],
            unchanged: summary.unchanged?.length || 0, failed: summary.failed || [],
            usage: summary.usage || null, elapsedMs: summary.elapsedMs ?? null,
            ...(summary.error ? { error: summary.error } : {}),
          }));
        }
      } catch (error) {
        console.error('AI understanding refresh failed: ' + (error?.stack || error));
      } finally {
        this.aiJob = null;
        const pending = this.aiPending;
        this.aiPending = null;
        if (pending) this.scheduleAiRefresh(pending);
      }
    })();
    this.aiJob.catch(() => {});
  }

  async #update(paths, updateOptions = {}) {
    const turn = updateOptions.turn || null;
    const aiDirty = Boolean(updateOptions.aiRefresh);
    const started = performance.now();
    const previous = await this.loadState();
    const initial = !previous.initialized;
    const full = initial || paths == null;
    const state = {
      ...previous,
      files: { ...previous.files },
      treeFiles: [...(previous.treeFiles || [])],
      scope: [...(previous.scope || [])],
      views: { ...previous.views },
      enabledViews: [...(previous.enabledViews || VIEW_NAMES)],
      counters: { ...previous.counters },
    };
    const forcedViews = new Set(this.forcedViews);
    const settingsDirty = this.settingsDirty;
    const oldTree = new Set(previous.treeFiles || []);
    const liveTree = new Set(oldTree);
    const targets = new Set();
    const explicit = new Set();
    let dirsScanned = 0;

    const scanDirectory = async relative => {
      const prefix = relative ? relative + '/' : '';
      dirsScanned++;
      for (const file of oldTree) {
        if (file === relative || file.startsWith(prefix)) {
          liveTree.delete(file);
          targets.add(file);
        }
      }
      for (const file of await listProjectFiles(this.root, relative)) {
        liveTree.add(file);
        targets.add(file);
      }
    };

    if (full) await scanDirectory('');
    else for (const input of paths) {
      const absolute = path.resolve(this.root, input);
      const relative = path.relative(this.root, absolute).split(path.sep).join('/');
      if (!relative || relative === '..' || relative.startsWith('../') || path.isAbsolute(relative)
        || relative.split('/').some(part => part === '..' || IGNORED.has(part))) continue;
      let stat;
      try { stat = await fs.promises.lstat(absolute); }
      catch (error) { if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error; }
      if (stat?.isDirectory()) {
        await scanDirectory(relative);
      } else {
        explicit.add(relative);
        targets.add(relative);
        if (stat?.isFile()) liveTree.add(relative);
        else liveTree.delete(relative);
        if (!stat) for (const old of oldTree) {
          if (old.startsWith(relative + '/')) {
            liveTree.delete(old);
            targets.add(old);
          }
        }
      }
    }

    const changes = { added: [], modified: [], deleted: [] };
    const factChanges = [];
    const reads = [];
    const parsed = [];
    let atlasDirty = initial;
    let sourceCandidates = 0;
    let metadataDirty = false;

    for (const file of targets) {
      if (!SOURCE.test(file)) continue;
      sourceCandidates++;
      const prior = previous.files[file];
      const absolute = path.resolve(this.root, file);
      let stat;
      let text;
      if (liveTree.has(file)) {
        try {
          stat = await fs.promises.stat(absolute);
          if (!explicit.has(file) && prior && prior.size === stat.size && prior.mtimeMs === stat.mtimeMs) continue;
          text = await fs.promises.readFile(absolute, 'utf8');
          reads.push(file);
        } catch (error) {
          if (!['ENOENT', 'ENOTDIR', 'EISDIR'].includes(error.code)) throw error;
          liveTree.delete(file);
        }
      }
      if (!liveTree.has(file)) {
        if (prior) {
          const before = this.facts[file];
          delete state.files[file];
          delete this.facts[file];
          changes.deleted.push(file);
          if (before) factChanges.push(describeFactChange(file, before, null));
          atlasDirty = true;
        }
        continue;
      }

      const digest = hash(text);
      state.files[file] = { hash: digest, size: stat.size, mtimeMs: stat.mtimeMs };
      if (prior?.hash === digest) {
        metadataDirty ||= prior.size !== stat.size || prior.mtimeMs !== stat.mtimeMs;
        continue;
      }
      const fact = parseSourceFile(file, text, digest);
      parsed.push(file);
      const before = this.facts[file];
      factChanges.push(describeFactChange(file, before, fact));
      if (semanticSignature(this.facts[file]) !== semanticSignature(fact)) atlasDirty = true;
      this.facts[file] = fact;
      if (prior) changes.modified.push(file);
      else changes.added.push(file);
    }

    const nextAliases = loadPathAliases(this.root);
    const nextAliasSignature = JSON.stringify(nextAliases);
    const aliasesDirty = !initial && (previous.aliasSignature ?? null) !== nextAliasSignature;
    state.aliasSignature = nextAliasSignature;
    this.aliasSignature = nextAliasSignature;
    if (aliasesDirty) {
      this.graph = new CodeGraph(this.facts, { aliases: nextAliases, projectRoot: this.root });
      atlasDirty = true;
    }

    const treeAdded = [...liveTree].filter(file => !oldTree.has(file)).sort();
    const treeDeleted = [...oldTree].filter(file => !liveTree.has(file)).sort();
    const treeFormatDirty = previous.treeFormatVersion !== TREE_FORMAT_VERSION;
    const treeDirty = initial || treeFormatDirty || treeAdded.length > 0 || treeDeleted.length > 0;
    state.treeFiles = treeDirty ? [...liveTree].sort() : previous.treeFiles;
    state.treeFormatVersion = TREE_FORMAT_VERSION;
    const celesketchFormatDirty = previous.celesketchFormatVersion !== CELESKETCH_FORMAT_VERSION;
    if (!initial && celesketchFormatDirty && state.enabledViews.includes('celesketch-3d')) {
      forcedViews.add('celesketch-3d');
    }
    state.celesketchFormatVersion = CELESKETCH_FORMAT_VERSION;
    const changed = [...changes.added, ...changes.modified, ...changes.deleted].sort();
    const semanticChanges = factChanges.filter(item => item.meaningful);
    let changeSet = null;
    if (!initial && semanticChanges.length) {
      const sequence = (previous.changeSequence || 0) + 1;
      state.changeSequence = sequence;
      changeSet = {
        id: 'change-' + sequence + '-' + hash(semanticChanges).slice(0, 10),
        sequence,
        at: new Date().toISOString(),
        files: semanticChanges,
        semanticImpact: true,
        sourceDigests: Object.fromEntries(semanticChanges.map(item => [item.path, item.afterDigest])),
        ...(turn ? { turn } : {}),
      };
    } else state.changeSequence = previous.changeSequence || 0;
    const flow = this.flow && !full && paths.length ? this.flow : await readJson(this.flowFile);
    const { features: flowFeatures, ...flowConfig } = flow;
    // The code graph must be current before names are computed: the ideal architecture maps its boxes onto
    // the modules of THIS graph (on the first run it would be empty, and every module stayed unnamed).
    const affected = aliasesDirty
      ? new Set([...Object.keys(this.facts), ...changed])
      : this.graph.apply(this.facts, changed);
    const features = this.effectiveFeatures(flowFeatures);
    const flowDigest = hash(flowConfig);
    const featureDigest = hash(features || []);
    const flowConfigDirty = initial || previous.flowDigest !== flowDigest;
    const featuresDirty = initial || previous.featureDigest !== featureDigest;
    state.flowDigest = flowDigest;
    state.featureDigest = featureDigest;

    const flowDirty = flowConfigDirty || aliasesDirty || (previous.scope || []).some(file => affected.has(file));
    const noop = !changed.length && !aliasesDirty && !treeDirty && !flowConfigDirty && !featuresDirty && !settingsDirty && !forcedViews.size && !aiDirty;
    state.counters.parsedFiles += parsed.length;

    const entries = [];
    const isInlineHtmlType = type => type === 'custom-3d' || type === 'galaxy-3d' || type === 'celesketch-3d';
    const project = (name, type, diagram, html = null) => {
      if (!state.enabledViews.includes(name) && !forcedViews.has(name)) return;
      const content = html ?? stable(diagram);
      const digest = hash(content);
      if (previous.views[name]?.digest === digest) return;
      entries.push({ name, type, content, diagramContent: isInlineHtmlType(type) ? stable(diagram) : null });
      state.views[name] = { type, digest, updatedAt: new Date().toISOString() };
    };
    let sharedAtlasModel = null;
    const getAtlasModel = () => (sharedAtlasModel || (sharedAtlasModel = this.graph.atlasInput()));
    if ((atlasDirty || forcedViews.has('dependency-3d')) && state.enabledViews.includes('dependency-3d')) {
      const model = getAtlasModel();
      project('dependency-3d', 'custom-3d', model, await build3dHtml(model));
    }
    if ((atlasDirty || featuresDirty || forcedViews.has('galaxy-3d')) && state.enabledViews.includes('galaxy-3d')) {
      const galaxyDiagram = buildGalaxyDiagram(getAtlasModel(), {
        features: features || [],
        flow: flowConfig,
        projectName: path.basename(this.root),
        turn,
      });
      project('galaxy-3d', 'galaxy-3d', galaxyDiagram, await buildGalaxy3dHtml(galaxyDiagram));
    }
    const archDiagram = ((atlasDirty || featuresDirty || forcedViews.has('celesketch-3d')) && state.enabledViews.includes('celesketch-3d'))
      ? buildArchitectureDiagram(this.graph, features || [])
      : null;
    if ((atlasDirty || featuresDirty || forcedViews.has('celesketch-3d')) && state.enabledViews.includes('celesketch-3d')) {
      const celesketchDiagram = buildCelesketchDiagram(getAtlasModel(), {
        features: features || [],
        architecture: archDiagram,
        projectName: path.basename(this.root),
      });
      project('celesketch-3d', 'celesketch-3d', celesketchDiagram, await buildCelesketch3dHtml(celesketchDiagram));
    }
    let functionalChildren = null;
    if ((atlasDirty || featuresDirty || aiDirty || forcedViews.has('functional-architecture')) && state.enabledViews.includes('functional-architecture')) {
      const evidence = this.#resolveEvidence();
      this.evidenceRoot = evidence ? evidence.topLevel : null;
      const built = buildFunctionalArchitecture(this.graph, {
        features: features || [],
        understanding: this.ai ? this.ai.view() : null,
        evidence,
        projectName: path.basename(this.root),
      });
      project('functional-architecture', 'architecture', built.diagram);
      functionalChildren = buildChildrenArtifact(built.children, { snapshotId: this.sourceDigest(), rootScope: built.scope });
      state.functionalStats = built.stats;
    }
    if ((treeDirty || forcedViews.has('file-tree')) && state.enabledViews.includes('file-tree')) {
      project('file-tree', 'tree', buildTreeDiagram(state.treeFiles, { projectName: path.basename(this.root) }));
    }
    if ((flowDirty || forcedViews.has('local-sequence')) && state.enabledViews.includes('local-sequence')) {
      const trace = buildSequenceDiagram(flowConfig, this.graph);
      state.scope = trace.scope;
      project('local-sequence', 'sequence', trace.diagram);
    }

    const rendered = entries.map(entry => entry.name);
    const diagramTitles = {
      'dependency-3d': '整体代码 3D 依赖图',
      'galaxy-3d': '星系知识图谱 3D',
      'celesketch-3d': '空间架构工作台 3D',
      'functional-architecture': '功能架构图',
      'file-tree': '源码目录概览',
      'local-sequence': '局部时序图',
    };
    const historyCharts = !initial ? entries.map(entry => {
      const previousPath = path.join(this.dataRoot, 'diagrams', entry.name + '.json');
      let before = null;
      try { before = JSON.parse(fs.readFileSync(previousPath, 'utf8')); }
      catch (error) { if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error; }
      const next = entry.diagramContent ?? entry.content;
      return {
        id: entry.name, title: diagramTitles[entry.name] || entry.name, type: entry.type,
        before, after: JSON.parse(next),
      };
    }) : [];
    if (entries.length) await this.#publish(entries);
    if (functionalChildren) {
      const childrenContent = stable(functionalChildren);
      const childrenDigest = hash(childrenContent);
      if (childrenDigest !== previous.architectureChildrenDigest) {
        atomicWrite(path.join(this.dataRoot, 'diagrams', `${FA_ROOT_NAME}.children.json`), childrenContent);
      }
      state.architectureChildrenDigest = childrenDigest;
      state.architectureChildrenCount = functionalChildren.children.length;
    }

    if (initial || !this.history.baseline()) {
      try {
        const baselineDiagrams = [];
        for (const name of state.enabledViews) {
          const fresh = entries.find(entry => entry.name === name);
          let parsedDiagram = null;
          if (fresh) {
            parsedDiagram = JSON.parse(fresh.diagramContent ?? fresh.content);
          } else {
            const existingDiagramPath = path.join(this.dataRoot, 'diagrams', name + '.json');
            try { parsedDiagram = JSON.parse(fs.readFileSync(existingDiagramPath, 'utf8')); } catch {}
          }
          if (parsedDiagram) {
            baselineDiagrams.push({
              id: name,
              title: diagramTitles[name] || name,
              type: name === 'dependency-3d' ? 'custom-3d' : name === 'galaxy-3d' ? 'galaxy-3d' : name === 'celesketch-3d' ? 'celesketch-3d' : (parsedDiagram.diagram_type || state.views[name]?.type || name),
              after: parsedDiagram,
            });
          }
        }
        if (baselineDiagrams.length) {
          this.history.recordBaseline({
            at: new Date().toISOString(),
            source: 'baseline',
            files: [...this.graph.files.keys()].sort(),
            diagrams: baselineDiagrams,
          });
        }
      } catch (error) { console.error(`Diagram baseline write failed: ${error.stack || error}`); }
    }

    if (historyCharts.length) {
      try {
        this.history.record({
          changeId: changeSet?.id || null,
          sequence: changeSet?.sequence ?? null,
          at: new Date().toISOString(),
          source: aiDirty && !changed.length && !aliasesDirty ? 'ai-understanding' : changed.length || aliasesDirty ? 'code-index' : 'diagram-settings',
          files: changed,
          turn,
          mergeByTurn: Boolean(turn?.turnId),
          diagrams: historyCharts,
        });
      } catch (error) { console.error(`Diagram history write failed: ${error.stack || error}`); }
    }

    state.counters.renderedViews += rendered.length;
    state.initialized = true;
    const metrics = {
      indexMode: full ? 'reconcile' : 'event',
      sourceCandidates,
      pathCandidates: targets.size,
      dirsScanned,
      sourceReads: reads.length,
      parsed,
      relinked: [...affected].sort(),
      aliasesChanged: aliasesDirty,
      flowChecked: flowDirty,
      changed, changes, treeAdded, treeDeleted,
      settingsChanged: settingsDirty,
      changeSet,
      ...(turn ? { turn } : {}),
      files: this.graph.files.size,
      projectFiles: state.treeFiles.length,
      rendered,
      elapsedMs: Math.round(performance.now() - started),
    };
    if (!noop) state.lastUpdate = { ...metrics, at: new Date().toISOString() };

    if (!noop) {
      for (const file of parsed) {
        atomicWrite(this.factRecord(file, state.files[file].hash), JSON.stringify(this.facts[file]));
      }
      if (changeSet) this.recordChangeSet(changeSet);
    }
    if (!noop || metadataDirty || initial) atomicWrite(this.stateFile, stable(state));
    this.state = state;
    this.flow = flow;
    this.revision++;
    this.forcedViews.clear();
    this.settingsDirty = false;

    for (const file of [...changes.modified, ...changes.deleted]) {
      const old = previous.files[file];
      if (old) fs.rmSync(this.factRecord(file, old.hash), { force: true });
    }

    const result = { ...metrics, counters: state.counters, noop };
    if (!noop) await this.onUpdate(result);
    if (this.ai && !aiDirty && (initial || changed.length || aliasesDirty)) {
      this.scheduleAiRefresh(initial ? 'baseline' : 'change');
    }
    return result;
  }

  async #publish(entries) {
    fs.mkdirSync(this.dataRoot, { recursive: true });
    const stage = fs.mkdtempSync(path.join(this.dataRoot, '.stage-'));
    const outputs = [];
    try {
      const jobs = entries.map(async entry => {
        const html = path.join(stage, entry.name + '.html');
        if (entry.type === 'custom-3d' || entry.type === 'galaxy-3d' || entry.type === 'celesketch-3d') {
          const diagram = path.join(stage, entry.name + '.json');
          fs.writeFileSync(diagram, entry.diagramContent);
          outputs.push([diagram, 'diagrams']);
          if (this.render) {
            fs.writeFileSync(html, entry.content);
            outputs.push([html, 'views']);
          }
        } else {
          const input = path.join(stage, entry.name + '.json');
          fs.writeFileSync(input, entry.content);
          outputs.push([input, 'diagrams']);
          if (this.render) await this.#renderArchify(entry.type, input, html);
          if (this.render) outputs.push([html, 'views']);
        }
      });
      const failures = (await Promise.allSettled(jobs)).filter(result => result.status === 'rejected');
      if (failures.length) throw failures[0].reason;
      for (const [source, directory] of outputs) {
        const target = path.join(this.dataRoot, directory, path.basename(source));
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.renameSync(source, target);
      }
    } finally {
      fs.rmSync(stage, { recursive: true, force: true });
    }
  }

  // The model the 3D dependency page is built from (the served page adds drift findings to it).
  atlasModel() { return this.graph.atlasInput(); }

  // Render one diagram on demand (drill-down pages are generated per request, not stored).
  async renderDiagramHtml(type, diagram, { exact = false } = {}) {
    fs.mkdirSync(this.dataRoot, { recursive: true });
    const stage = fs.mkdtempSync(path.join(this.dataRoot, '.drill-'));
    try {
      const input = path.join(stage, 'diagram.json');
      const output = path.join(stage, 'diagram.html');
      fs.writeFileSync(input, JSON.stringify(diagram, null, 2) + '\n');
      // An ideal diagram must never silently lose planned connections on a layout retry.
      if (exact) await this.#spawnRenderer(type, input, output);
      else await this.#renderArchify(type, input, output);
      return await fs.promises.readFile(output, 'utf8');
    } finally {
      fs.rmSync(stage, { recursive: true, force: true });
    }
  }

  // Render one Archify diagram. A layout failure must never take the server down (it used to exit the
  // whole process at startup): retry with fewer connections, then fall back to an explanatory page.
  async #renderArchify(type, input, output) {
    const diagram = await readJson(input);
    const empty = emptyView(type, diagram);
    if (empty) return fs.promises.writeFile(output, empty);
    let firstError = null;
    try { return await this.#spawnRenderer(type, input, output); }
    catch (error) { firstError = error; }

    // Source evidence is optional garnish: when the renderer rejects it (an odd remote, a revision that
    // cannot be read), the diagram is still worth showing without it.
    if (this.evidenceRoot || diagram.meta?.repository) {
      const bare = JSON.parse(JSON.stringify(diagram, (key, value) => (key === 'sources' ? undefined : value)));
      if (bare.meta) delete bare.meta.repository;
      const bareInput = input.replace(/\.json$/, '') + '.bare.json';
      try {
        fs.writeFileSync(bareInput, JSON.stringify(bare, null, 2) + '\n');
        await renderArchifyHtml(type, bareInput, output, { repoRoot: null });
        console.error(`Archify ${type} rendered without source evidence: ${String(firstError.message || firstError).split('\n')[0].slice(0, 160)}`);
        return;
      } catch { /* fall through to thinning the connections */ } finally { fs.rmSync(bareInput, { force: true }); }
    }

    const connections = Array.isArray(diagram.connections) ? diagram.connections : [];
    for (const keep of [Math.ceil(connections.length / 2), 12, 6, 0]) {
      if (keep >= connections.length) continue;
      const thinned = { ...diagram, connections: connections.slice(0, keep) };
      const retryInput = input.replace(/\.json$/, '') + '.retry.json';
      try {
        fs.writeFileSync(retryInput, JSON.stringify(thinned, null, 2) + '\n');
        await this.#spawnRenderer(type, retryInput, output);
        console.error(`Archify ${type} layout failed with ${connections.length} connections; rendered with ${keep}.`);
        return;
      } catch { /* try fewer */ } finally { fs.rmSync(retryInput, { force: true }); }
    }
    console.error(`Archify ${type} could not be rendered, serving a notice instead: ${String(firstError.message || firstError).split('\n')[0]}`);
    const esc = text => String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    return fs.promises.writeFile(output, '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>图暂时无法渲染</title>'
      + '<style>body{margin:0;padding:48px;background:#08111f;color:#e8f0fb;font:15px/1.7 system-ui,sans-serif}code{color:#fca5a5}</style></head><body>'
      + '<h2>这张图暂时无法渲染</h2><p>布局校验没有通过，其余视图和偏离告警不受影响。数据仍然保存在后端，换一个视图或缩小范围后会自动恢复。</p>'
      + `<p><code>${esc(String(firstError.message || firstError).split('\n')[0].slice(0, 240))}</code></p></body></html>`);
  }

  async #spawnRenderer(type, input, output) {
    await renderArchifyHtml(type, input, output, { repoRoot: this.evidenceRoot });
  }
}

/** Renders one Archify diagram JSON to HTML. repoRoot enables verified source evidence. */
export async function renderArchifyHtml(type, input, output, { repoRoot = null } = {}) {
  const { spawn } = await import('node:child_process');
  const renderer = path.join(APP_ROOT, 'vendor/archify/renderers', type, 'render-' + type + '.mjs');
  const env = { ...process.env };
  if (repoRoot) env.ARCHIFY_REPO_ROOT = repoRoot;
  else delete env.ARCHIFY_REPO_ROOT;
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [renderer, input, output], {
      cwd: APP_ROOT, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true, env,
    });
    let stderr = '';
    child.stderr.on('data', chunk => { stderr += chunk.toString(); });
    child.once('error', reject);
    child.once('close', code => code === 0
      ? resolve()
      : reject(new Error('Archify ' + type + ' renderer failed (' + code + '): ' + stderr.trim())));
  });
}

