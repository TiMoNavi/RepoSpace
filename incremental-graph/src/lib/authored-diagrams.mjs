import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createHash } from 'node:crypto';
import { buildSequenceDiagram } from './source-index.mjs';
import { compareBlueprintWithCode, extractAndStripBlueprintMetadata } from './blueprint-alignment.mjs';
import {
  compareArchitecture,
  architectureDeltaChangeRows,
  extractArchitectureSvg,
  extractArtifactCss,
  annotateArchitectureSideSvg,
  buildDeltaSvg,
  renderArchitectureDeltaHtml,
} from '../../vendor/archify/delta/architecture-delta.mjs';

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const AUTHORED_TYPES = new Set([
  'architecture', 'workflow', 'sequence', 'dataflow', 'lifecycle',
  'erd', 'class', 'tree', 'timeline', 'waterfall', 'explainer',
]);
const slugPattern = /^[a-z0-9][a-z0-9-]{0,63}$/;
const digest = value => createHash('sha256').update(value).digest('hex');
const stable = value => JSON.stringify(value, null, 2) + '\n';

function atomicWrite(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = file + '.next-' + randomUUID();
  fs.writeFileSync(temporary, content);
  fs.renameSync(temporary, file);
}

function rendererPath(type) {
  return path.join(APP_ROOT, 'vendor/archify/renderers', type, 'render-' + type + '.mjs');
}

export class AuthoredDiagrams {
  constructor({ dataRoot, onChange = () => {}, history = null, workspaceStore = null }) {
    this.root = path.resolve(dataRoot);
    this.registryFile = path.join(this.root, 'authored', 'registry.json');
    this.fallbackProposalsFile = path.join(this.root, 'authored', 'proposals.json');
    this.onChange = onChange;
    this.history = history;
    this.workspaceStore = workspaceStore;
    this.queue = Promise.resolve();
  }

  enqueue(operation) {
    const task = this.queue.then(operation);
    this.queue = task.catch(() => {});
    return task;
  }

  async registry() {
    try {
      const value = JSON.parse(await fs.promises.readFile(this.registryFile, 'utf8'));
      return Array.isArray(value.diagrams) ? value : { version: 1, diagrams: [] };
    } catch (error) {
      if (error.code === 'ENOENT' || error instanceof SyntaxError) return { version: 1, diagrams: [] };
      throw error;
    }
  }

  async list() {
    const registry = await this.registry();
    return registry.diagrams.filter(item =>
      slugPattern.test(item.id) && AUTHORED_TYPES.has(item.type)
      && fs.existsSync(this.htmlPath(item.id))).map(item => ({
        ...item,
        ...(item.review?.status === 'pending' ? { status: '代码追踪 · 待语义复核' } : {}),
      }));
  }

  async pendingReviews(limit = 10) {
    const registry = await this.registry();
    const maxReviews = Math.max(1, Math.min(10, Number(limit) || 10));
    const summarizeNames = values => ({
      names: values.slice(0, 10).map(value => value.name || value.after?.name || value),
      total: values.length,
    });
    return registry.diagrams
      .filter(item => item.mode === 'tracked' && item.review?.status === 'pending')
      .slice(0, maxReviews)
      .map(item => ({
        id: item.id, title: item.title, digest: item.digest,
        scopeCount: (item.scope || []).length,
        review: {
          status: item.review.status,
          changeId: item.review.changeId,
          sequence: item.review.sequence,
          detectedAt: item.review.detectedAt,
          reason: item.review.reason,
          files: (item.review.files || []).slice(0, 30).map(file => ({
            path: file.path, kind: file.kind,
            beforeDigest: file.beforeDigest, afterDigest: file.afterDigest,
            functionsAdded: summarizeNames(file.functionsAdded || []),
            functionsRemoved: summarizeNames(file.functionsRemoved || []),
            functionsModified: summarizeNames(file.functionsModified || []),
            importsAdded: (file.importsAdded || []).slice(0, 10).map(entry => entry.specifier),
            importsRemoved: (file.importsRemoved || []).slice(0, 10).map(entry => entry.specifier),
            syntaxChanged: Boolean(file.syntaxChanged),
            meaningful: Boolean(file.meaningful),
            ...(file.parseIncomplete ? { parseIncomplete: true } : {}),
          })),
          truncatedFiles: Math.max(0, (item.review.files || []).length - 30),
          trust: item.review.trust,
        },
      }));
  }

  async pendingReviewCount() {
    const registry = await this.registry();
    return registry.diagrams.filter(item => item.mode === 'tracked' && item.review?.status === 'pending').length;
  }

  confirmReview(id, { changeId, expectedDigest } = {}) {
    return this.enqueue(async () => {
      if (!slugPattern.test(id)) throw new Error('Invalid diagram id');
      const registry = await this.registry();
      const item = registry.diagrams.find(entry => entry.id === id && entry.mode === 'tracked');
      if (!item) throw new Error('Tracked diagram not found');
      if (item.digest !== expectedDigest) throw new Error('Diagram changed since it was reviewed. Read the latest pending review first.');
      if (item.review?.status !== 'pending') throw new Error('Diagram has no pending semantic review');
      if (item.review.changeId !== changeId) throw new Error('A newer change requires review. Read the latest pending review first.');
      item.review = { ...item.review, status: 'reviewed', reviewedAt: new Date().toISOString() };
      item.status = '代码追踪';
      atomicWrite(this.registryFile, stable(registry));
      this.onChange({ action: 'reviewed', diagram: item });
      return { id, status: item.review.status, changeId, digest: item.digest };
    });
  }

  htmlPath(id) { return path.join(this.root, 'views', 'custom-' + id + '.html'); }
  jsonPath(id) { return path.join(this.root, 'authored', id + '.json'); }
  explainerPath(id) { return path.join(this.root, 'authored', id + '.archify.md'); }
  blueprintPath(id) { return path.join(this.root, 'authored', id + '.blueprint.json'); }

  async readBlueprintBindings(id) {
    try {
      const raw = JSON.parse(await fs.promises.readFile(this.blueprintPath(id), 'utf8'));
      return raw?.bindings && typeof raw.bindings === 'object' ? raw.bindings : null;
    } catch (error) {
      if (error.code === 'ENOENT' || error instanceof SyntaxError) return null;
      throw error;
    }
  }

  publish(id, diagram, visible = true, mode = 'snapshot', expectedDigest = undefined, options = {}) {
    const historyContext = { source: 'authored-diagram', ...(options?.historyContext || {}) };
    return this.enqueue(() => this.save(
      id,
      diagram,
      visible,
      mode,
      null,
      expectedDigest,
      historyContext,
      options?.bindings ?? null,
      {
        requireApproval: options?.requireApproval !== false,
        approvedByUser: Boolean(options?.approvedByUser),
        reason: options?.reason || '',
        summary: options?.summary || '',
        proposedBy: options?.proposedBy || historyContext?.turn?.agent || 'AI',
      },
    ));
  }

  proposePlanUpdate(id, diagram, options = {}) {
    return this.publish(id, diagram, options?.visible !== false, 'plan', options?.expectedDigest, {
      ...options,
      requireApproval: true,
      approvedByUser: false,
    });
  }

  /**
   * Apply a scoped incremental patch to an existing diagram without rewriting untouched nodes.
   * For mode=plan diagrams, automatically routes through the user-approval proposal flow.
   */
  patchDiagram(id, patch = {}, options = {}) {
    return this.enqueue(async () => {
      if (!slugPattern.test(id)) throw new Error('Invalid diagram id');
      const registry = await this.registry();
      const existing = registry.diagrams.find(item => item.id === id);
      if (!existing) throw new Error('Authored diagram not found');
      if (existing.type === 'explainer') throw new Error('Use publishExplainer to update explainer pages');
      const expectedDigest = options?.expectedDigest ?? patch?.expectedDigest;
      if (expectedDigest === undefined) {
        throw new Error('Diagram already exists. Read its current digest and pass expectedDigest before patching.');
      }
      if (existing.digest !== expectedDigest) {
        throw new Error('Diagram changed since it was read. Current digest is ' + existing.digest + '.');
      }

      const currentDiagram = JSON.parse(await fs.promises.readFile(this.jsonPath(id), 'utf8'));
      const currentBindings = existing.bindings || await this.readBlueprintBindings(id) || {};
      const nextDiagram = structuredClone(currentDiagram);

      if (patch.metaPatch && typeof patch.metaPatch === 'object') {
        nextDiagram.meta = { ...(nextDiagram.meta || {}), ...patch.metaPatch };
      }

      // Apply component upserts & removals
      if (Array.isArray(nextDiagram.components) || Array.isArray(patch.upsertComponents)) {
        const removeSet = new Set(Array.isArray(patch.removeComponentIds) ? patch.removeComponentIds.map(String) : []);
        const map = new Map((nextDiagram.components || []).filter(c => !removeSet.has(String(c.id))).map(c => [String(c.id), c]));
        for (const item of Array.isArray(patch.upsertComponents) ? patch.upsertComponents : []) {
          if (!item || !item.id) continue;
          const prev = map.get(String(item.id)) || {};
          map.set(String(item.id), { ...prev, ...item });
        }
        nextDiagram.components = [...map.values()];
      }

      // Apply connection upserts & removals
      if (Array.isArray(nextDiagram.connections) || Array.isArray(patch.upsertConnections)) {
        const removeIds = new Set(Array.isArray(patch.removeConnectionIds) ? patch.removeConnectionIds.map(String) : []);
        const removePairs = new Set(Array.isArray(patch.removeConnections) ? patch.removeConnections.map(c => `${c.from}\0${c.to}`) : []);
        const kept = (nextDiagram.connections || []).filter(c =>
          !removeIds.has(String(c.id || '')) && !removePairs.has(`${c.from}\0${c.to}`));
        for (const conn of Array.isArray(patch.upsertConnections) ? patch.upsertConnections : []) {
          if (!conn || !conn.from || !conn.to) continue;
          const idx = kept.findIndex(c => (conn.id && c.id === conn.id) || (c.from === conn.from && c.to === conn.to));
          if (idx >= 0) kept[idx] = { ...kept[idx], ...conn };
          else kept.push({ id: conn.id || `c-${conn.from}-${conn.to}`, ...conn });
        }
        nextDiagram.connections = kept;
      }

      const nextBindings = existing.mode === 'plan'
        ? { ...currentBindings, ...(patch.upsertBindings && typeof patch.upsertBindings === 'object' ? patch.upsertBindings : {}) }
        : null;

      return this.save(
        id,
        nextDiagram,
        options?.visible !== undefined ? Boolean(options.visible) : existing.visible,
        existing.mode,
        null,
        expectedDigest,
        { source: 'scoped-patch', ...(options?.historyContext || {}) },
        nextBindings,
        {
          requireApproval: existing.mode === 'plan' && options?.requireApproval !== false,
          approvedByUser: Boolean(options?.approvedByUser),
          reason: patch.reason || options?.reason || 'Scoped incremental architecture patch',
          summary: patch.summary || options?.summary || '',
          proposedBy: options?.proposedBy || 'AI',
        },
      );
    });
  }

  #readProposalsStore() {
    if (this.workspaceStore) return this.workspaceStore.readProposals();
    try {
      const value = JSON.parse(fs.readFileSync(this.fallbackProposalsFile, 'utf8'));
      return Array.isArray(value.proposals) ? value : { version: 1, proposals: [] };
    } catch (error) {
      if (error.code === 'ENOENT' || error instanceof SyntaxError) return { version: 1, proposals: [] };
      throw error;
    }
  }

  #writeProposalsStore(store) {
    if (this.workspaceStore) {
      this.workspaceStore.writeProposals(store);
      return;
    }
    atomicWrite(this.fallbackProposalsFile, stable({
      version: 1,
      updatedAt: new Date().toISOString(),
      proposals: Array.isArray(store.proposals) ? store.proposals : [],
    }));
  }

  #summarizePlanDiff(beforeDiagram, afterDiagram) {
    const itemIds = d => {
      const ids = [];
      for (const key of ['components', 'nodes', 'participants', 'steps', 'types', 'states', 'entities']) {
        if (Array.isArray(d?.[key])) {
          for (const item of d[key]) ids.push(String(item?.id || item?.name || item?.label || ''));
        }
      }
      return new Set(ids.filter(Boolean));
    };
    const connKeys = d => {
      const keys = [];
      for (const key of ['connections', 'edges', 'messages', 'flows', 'transitions']) {
        if (Array.isArray(d?.[key])) {
          for (const c of d[key]) if (c?.from && c?.to) keys.push(`${c.from} -> ${c.to}`);
        }
      }
      return new Set(keys);
    };
    const oldItems = itemIds(beforeDiagram);
    const newItems = itemIds(afterDiagram);
    const oldConns = connKeys(beforeDiagram);
    const newConns = connKeys(afterDiagram);
    const baseDiff = {
      itemsAdded: [...newItems].filter(x => !oldItems.has(x)),
      itemsRemoved: [...oldItems].filter(x => !newItems.has(x)),
      connectionsAdded: [...newConns].filter(x => !oldConns.has(x)),
      connectionsRemoved: [...oldConns].filter(x => !newConns.has(x)),
    };
    if (beforeDiagram?.diagram_type === 'architecture' && afterDiagram?.diagram_type === 'architecture') {
      try {
        const receipt = compareArchitecture(beforeDiagram, afterDiagram);
        const changeRows = architectureDeltaChangeRows(receipt);
        return {
          ...baseDiff,
          archifyDelta: {
            engine: 'archify-architecture-delta',
            proofLevel: receipt.proofLevel,
            summary: receipt.summary,
            changeRows,
          },
        };
      } catch {
        // Fall back to basic structural set diff if diagrams omit stable IDs.
      }
    }
    return baseDiff;
  }

  publishExplainer(id, content, options = {}) {
    return this.enqueue(async () => {
      if (!slugPattern.test(id)) throw new Error('Explainer id must be a lowercase slug with letters, numbers, and hyphens');
      const isMarkdown = typeof content === 'string';
      if (!isMarkdown && (!content || typeof content !== 'object')) {
        throw new Error('Explainer content must be an Archify .archify.md string or explainer JSON object');
      }
      if (!fs.existsSync(rendererPath('explainer'))) {
        throw new Error('Archify explainer renderer is not available');
      }

      const rawText = isMarkdown ? content : stable(content);
      let title = String(options?.title || '').trim();
      let conclusion = '';
      if (isMarkdown) {
        const lines = rawText.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i].trim();
          if (!title && /^#\s+/.test(line)) {
            title = line.replace(/^#\s+/, '').replace(/\s*\{#[^}]+\}\s*$/, '').trim();
            continue;
          }
          if (title && !conclusion && line && !line.startsWith('#') && !line.startsWith('@') && !line.startsWith('-') && !line.startsWith('|')) {
            conclusion = line;
            break;
          }
        }
      } else {
        title = title || String(content?.meta?.title || content?.title || '').trim();
        conclusion = String(content?.answer || content?.conclusion || '').trim();
      }
      if (!title) title = id;

      const registry = await this.registry();
      const old = registry.diagrams.find(item => item.id === id);
      if (old && options?.expectedDigest === undefined) {
        throw new Error('Diagram already exists. Read its current digest and pass expectedDigest to avoid overwriting another AI window\'s changes.');
      }
      if (old && old.digest !== options?.expectedDigest) {
        throw new Error('Diagram changed since it was read. Current digest is ' + old.digest + '. Read the current diagram before updating it.');
      }

      const contentDigest = digest(rawText);
      const visible = options?.visible !== false;
      if (old?.digest === contentDigest && old?.type === 'explainer') {
        const wasVisible = old.visible;
        old.visible = Boolean(visible);
        atomicWrite(this.registryFile, stable(registry));
        if (wasVisible !== old.visible) this.onChange({ action: old.visible ? 'shown' : 'hidden', diagram: old });
        return { diagram: old, url: '/view/custom/' + id + '.html', unchanged: true };
      }

      fs.mkdirSync(this.root, { recursive: true });
      const stage = fs.mkdtempSync(path.join(this.root, '.stage-explainer-'));
      try {
        const input = path.join(stage, id + (isMarkdown ? '.archify.md' : '.explainer.json'));
        const html = path.join(stage, id + '.html');
        fs.writeFileSync(input, rawText, 'utf8');
        await new Promise((resolve, reject) => {
          const child = spawn(process.env.ARCHIFY_NODE || process.execPath, [rendererPath('explainer'), input, html], {
            cwd: APP_ROOT,
            windowsHide: true,
            stdio: ['ignore', 'ignore', 'pipe'],
            env: {
              ...process.env,
              ...(options?.repoRoot ? { ARCHIFY_REPO_ROOT: path.resolve(options.repoRoot) } : {}),
            },
          });
          let stderr = '';
          child.stderr.on('data', chunk => { stderr += chunk.toString(); });
          child.once('error', reject);
          child.once('close', code => code === 0
            ? resolve()
            : reject(new Error('Archify explainer renderer rejected input: ' + stderr.trim())));
        });

        const htmlText = await fs.promises.readFile(html, 'utf8');
        const entry = {
          id,
          type: 'explainer',
          title,
          ...(conclusion ? { conclusion } : {}),
          file: isMarkdown ? (id + '.archify.md') : (id + '.json'),
          visible: Boolean(visible),
          mode: 'explainer',
          status: '一句话解释页',
          digest: contentDigest,
          updatedAt: new Date().toISOString(),
        };
        if (isMarkdown) {
          atomicWrite(this.explainerPath(id), rawText);
          fs.rmSync(this.jsonPath(id), { force: true });
        } else {
          atomicWrite(this.jsonPath(id), rawText);
          fs.rmSync(this.explainerPath(id), { force: true });
        }
        atomicWrite(this.htmlPath(id), htmlText);
        if (this.workspaceStore) {
          this.workspaceStore.ensureInitialized();
          const branchInfo = this.workspaceStore.currentBranch();
          const mirrorFile = path.join(this.workspaceStore.branchDir(branchInfo.branchSlug), 'explainers', entry.file);
          atomicWrite(mirrorFile, rawText);
          entry.workspaceExplainerFile = path.relative(this.workspaceStore.projectRoot, mirrorFile).split(path.sep).join('/');
          entry.branch = branchInfo.branch;
        }
        registry.diagrams = [...registry.diagrams.filter(item => item.id !== id), entry].sort((a, b) => a.id.localeCompare(b.id));
        atomicWrite(this.registryFile, stable(registry));
        this.onChange({ action: old ? 'updated' : 'published', diagram: entry });
        return { diagram: entry, url: '/view/custom/' + id + '.html' };
      } finally {
        fs.rmSync(stage, { recursive: true, force: true });
      }
    });
  }

  async listPlanProposals({ status = null } = {}) {
    const store = this.#readProposalsStore();
    const list = status ? store.proposals.filter(p => p.status === status) : store.proposals;
    return list.slice().reverse();
  }

  async pendingPlanProposalCount() {
    const store = this.#readProposalsStore();
    return store.proposals.filter(p => p.status === 'pending_approval').length;
  }

  approvePlanProposal(proposalId, { note = '' } = {}) {
    return this.enqueue(async () => {
      const store = this.#readProposalsStore();
      const proposal = store.proposals.find(p => p.proposalId === proposalId);
      if (!proposal) throw new Error('Plan proposal not found');
      if (proposal.status !== 'pending_approval') throw new Error('Plan proposal is already ' + proposal.status);
      const registry = await this.registry();
      const current = registry.diagrams.find(item => item.id === proposal.planId);
      if (!current) throw new Error('Target plan diagram no longer exists');
      if (proposal.baseDigest && current.digest !== proposal.baseDigest) {
        throw new Error('Plan diagram changed since proposal was created. Create a new proposal from the latest digest.');
      }
      const saved = await this.save(
        proposal.planId,
        proposal.proposedDiagram,
        proposal.visible !== false,
        'plan',
        null,
        current.digest,
        { source: 'plan-proposal-approved', pinned: true },
        proposal.proposedBindings ?? null,
        { approvedByUser: true, requireApproval: false },
      );
      proposal.status = 'approved';
      proposal.decidedAt = new Date().toISOString();
      proposal.decisionNote = String(note || '').trim() || null;
      proposal.resultDigest = saved.diagram?.digest || null;
      this.#writeProposalsStore(store);
      this.onChange({ action: 'plan-proposal-approved', proposal, diagram: saved.diagram });
      return { proposal, ...saved };
    });
  }

  rejectPlanProposal(proposalId, { reason = '' } = {}) {
    return this.enqueue(async () => {
      const store = this.#readProposalsStore();
      const proposal = store.proposals.find(p => p.proposalId === proposalId);
      if (!proposal) throw new Error('Plan proposal not found');
      if (proposal.status !== 'pending_approval') throw new Error('Plan proposal is already ' + proposal.status);
      proposal.status = 'rejected';
      proposal.decidedAt = new Date().toISOString();
      proposal.decisionNote = String(reason || '').trim() || '用户拒绝更新理想架构';
      this.#writeProposalsStore(store);
      this.onChange({ action: 'plan-proposal-rejected', proposal });
      return { proposal };
    });
  }

  proposalDeltaHtmlPath(proposalId) {
    return path.join(this.root, 'views', 'proposal-delta-' + proposalId + '.html');
  }

  renderPlanProposalDeltaHtml(proposalId) {
    return this.enqueue(async () => {
      const store = this.#readProposalsStore();
      const proposal = store.proposals.find(p => p.proposalId === proposalId);
      if (!proposal) throw new Error('Plan proposal not found');
      const cachedPath = this.proposalDeltaHtmlPath(proposalId);
      if (fs.existsSync(cachedPath)) {
        return {
          proposalId,
          html: await fs.promises.readFile(cachedPath, 'utf8'),
          cached: true,
        };
      }
      let baseDiagram = proposal.baseDiagram || null;
      if (!baseDiagram) {
        try { baseDiagram = JSON.parse(await fs.promises.readFile(this.jsonPath(proposal.planId), 'utf8')); }
        catch { baseDiagram = null; }
      }
      const headDiagram = proposal.proposedDiagram;
      if (!baseDiagram || !headDiagram || baseDiagram.diagram_type !== 'architecture' || headDiagram.diagram_type !== 'architecture') {
        throw new Error('Visual Architecture Delta is only available for architecture plan proposals');
      }
      const receipt = compareArchitecture(baseDiagram, headDiagram);
      fs.mkdirSync(this.root, { recursive: true });
      const stage = fs.mkdtempSync(path.join(this.root, '.stage-delta-'));
      try {
        const renderArch = (diagram, name) => new Promise((resolve, reject) => {
          const input = path.join(stage, name + '.architecture.json');
          const output = path.join(stage, name + '.html');
          fs.writeFileSync(input, stable(diagram), 'utf8');
          const child = spawn(process.env.ARCHIFY_NODE || process.execPath, [rendererPath('architecture'), input, output], {
            cwd: APP_ROOT,
            windowsHide: true,
            stdio: ['ignore', 'ignore', 'pipe'],
          });
          let stderr = '';
          child.stderr.on('data', chunk => { stderr += chunk.toString(); });
          child.once('error', reject);
          child.once('close', code => code === 0
            ? resolve(fs.readFileSync(output, 'utf8'))
            : reject(new Error('Archify architecture renderer failed: ' + stderr.trim())));
        });
        const [baseHtml, headHtml] = await Promise.all([
          renderArch(baseDiagram, 'base'),
          renderArch(headDiagram, 'head'),
        ]);
        const baseSvgRaw = extractArchitectureSvg(baseHtml);
        const headSvgRaw = extractArchitectureSvg(headHtml);
        const artifactCss = extractArtifactCss(headHtml);
        const baseSvg = annotateArchitectureSideSvg(baseSvgRaw, receipt, 'base');
        const headSvg = annotateArchitectureSideSvg(headSvgRaw, receipt, 'head');
        const deltaSvg = buildDeltaSvg(baseSvgRaw, headSvgRaw, receipt);
        const html = renderArchitectureDeltaHtml({
          receipt,
          baseSvg,
          deltaSvg,
          headSvg,
          baseHtml,
          headHtml,
          artifactCss,
        });
        atomicWrite(cachedPath, html);
        return {
          proposalId,
          html,
          receipt,
          changeRows: architectureDeltaChangeRows(receipt),
          cached: false,
        };
      } finally {
        fs.rmSync(stage, { recursive: true, force: true });
      }
    });
  }

  delete(id) {
    return this.enqueue(async () => {
      if (!slugPattern.test(id)) throw new Error('Invalid diagram id');
      const registry = await this.registry();
      const existing = registry.diagrams.find(item => item.id === id);
      if (!existing) throw new Error('Authored diagram not found');
      registry.diagrams = registry.diagrams.filter(item => item.id !== id);
      atomicWrite(this.registryFile, stable(registry));
      fs.rmSync(this.jsonPath(id), { force: true });
      fs.rmSync(this.explainerPath(id), { force: true });
      fs.rmSync(this.htmlPath(id), { force: true });
      fs.rmSync(this.flowPath(id), { force: true });
      fs.rmSync(this.blueprintPath(id), { force: true });
      this.onChange({ action: 'deleted', id, diagram: existing });
      return { deleted: true, id, diagram: existing };
    });
  }

  publishTracked(id, flow, graph, visible = true, expectedDigest = undefined, options = {}) {
    const historyContext = { source: 'tracked-flow', ...(options?.historyContext || {}) };
    return this.enqueue(async () => {
      if (!slugPattern.test(id)) throw new Error('Diagram id must be a lowercase slug with letters, numbers, and hyphens');
      const compiled = this.compileFlow(flow, graph);
      return this.save(id, compiled.diagram, visible, 'tracked', { flow, scope: compiled.scope }, expectedDigest, historyContext);
    });
  }

  compileFlow(flow, graph) {
    if (!flow || typeof flow !== 'object' || !Array.isArray(flow.sourceFiles)
      || !Array.isArray(flow.participants) || !Array.isArray(flow.steps)) {
      throw new Error('Tracked flow needs sourceFiles, participants, and steps from the Archify workflow authoring Skill');
    }
    if (!graph) throw new Error('The shared code index is not ready yet');
    const { diagram, scope } = buildSequenceDiagram(flow, graph);
    const subtitle = diagram.meta.subtitle || flow.description || '';
    diagram.meta.subtitle = ['代码追踪图 · 静态源码调用', subtitle].filter(Boolean).join(' · ');
    return { diagram, scope };
  }

  async save(id, diagram, visible = true, mode = 'snapshot', tracking = null, expectedDigest = undefined, historyContext = {}, explicitBindings = null, approvalOptions = {}) {
    if (!slugPattern.test(id)) throw new Error('Diagram id must be a lowercase slug with letters, numbers, and hyphens');
    if (!diagram || !AUTHORED_TYPES.has(diagram.diagram_type)) throw new Error('Unsupported Archify diagram type');
    if (!diagram.meta || typeof diagram.meta.title !== 'string' || !diagram.meta.title.trim()) throw new Error('Diagram meta.title is required');
    if (!['snapshot', 'plan', 'tracked'].includes(mode)) throw new Error('Diagram mode must be snapshot, plan, or tracked');
    if (!fs.existsSync(rendererPath(diagram.diagram_type))) throw new Error('Archify renderer is not available for this type');

    const extracted = extractAndStripBlueprintMetadata(diagram, explicitBindings);
    let cleanDiagram = extracted.cleanDiagram;
    if (mode === 'plan') {
      const subtitle = cleanDiagram.meta.subtitle || '';
      const nextSubtitle = subtitle.startsWith('规划图 · 尚未实现')
        ? subtitle
        : ['规划图 · 尚未实现', subtitle].filter(Boolean).join(' · ');
      cleanDiagram = { ...cleanDiagram, meta: { ...cleanDiagram.meta, subtitle: nextSubtitle } };
    }
    const finalDiagram = { ...cleanDiagram, meta: { ...cleanDiagram.meta, output: 'custom-' + id + '.html' } };
    const registry = await this.registry();
    const old = registry.diagrams.find(item => item.id === id);
    if (old && expectedDigest === undefined) throw new Error('Diagram already exists. Read its current digest and pass expectedDigest to avoid overwriting another AI window\'s changes.');
    if (old && old.digest !== expectedDigest) throw new Error('Diagram changed since it was read. Current digest is ' + old.digest + '. Read the current diagram before updating it.');

    let bindings = extracted.bindings;
    if (mode === 'plan' && !bindings && explicitBindings === null && old?.mode === 'plan') {
      bindings = old.bindings || await this.readBlueprintBindings(id);
    }
    if (mode !== 'plan') bindings = null;

    const contentDigest = bindings
      ? digest(stable({ diagram: finalDiagram, bindings }))
      : digest(stable(finalDiagram));
    const flowDigest = tracking ? digest(stable(tracking.flow)) : null;
    if (old?.digest === contentDigest && old?.mode === mode
      && (!tracking || old.flowDigest === flowDigest && digest(stable(old.scope || [])) === digest(stable(tracking.scope)))) {
      const wasVisible = old.visible;
      old.visible = Boolean(visible);
      atomicWrite(this.registryFile, stable(registry));
      if (wasVisible !== old.visible) this.onChange({ action: old.visible ? 'shown' : 'hidden', diagram: old });
      return { diagram: old, url: '/view/custom/' + id + '.html', unchanged: true };
    }

    let previousDiagram = null;
    try { previousDiagram = JSON.parse(await fs.promises.readFile(this.jsonPath(id), 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error; }

    // Updating an existing ideal plan requires explicit local user approval unless already approved.
    if (old && old.mode === 'plan' && mode === 'plan' && approvalOptions.requireApproval !== false && !approvalOptions.approvedByUser) {
      const store = this.#readProposalsStore();
      const proposal = {
        proposalId: 'prop-' + randomUUID().slice(0, 8),
        planId: id,
        title: finalDiagram.meta.title,
        branch: this.workspaceStore ? this.workspaceStore.currentBranch().branch : 'default',
        status: 'pending_approval',
        baseDigest: old.digest,
        proposedDigest: contentDigest,
        visible: Boolean(visible),
        reason: String(approvalOptions.reason || '').trim() || 'AI 提议更新理想架构蓝图',
        summary: String(approvalOptions.summary || '').trim() || null,
        proposedBy: approvalOptions.proposedBy || 'AI',
        diff: this.#summarizePlanDiff(previousDiagram, finalDiagram),
        baseDiagram: previousDiagram,
        proposedDiagram: finalDiagram,
        proposedBindings: bindings,
        createdAt: new Date().toISOString(),
        decidedAt: null,
        decisionNote: null,
      };
      store.proposals = [...store.proposals.filter(p => !(p.planId === id && p.status === 'pending_approval')), proposal].slice(-50);
      this.#writeProposalsStore(store);
      this.onChange({ action: 'plan-proposal-created', proposal });
      return {
        pendingApproval: true,
        proposal,
        diagram: old,
        url: '/view/custom/' + id + '.html',
        message: '已有理想架构不能直接覆盖，已创建更新提案等待用户在本地确认。',
      };
    }

    fs.mkdirSync(this.root, { recursive: true });
    const stage = fs.mkdtempSync(path.join(this.root, '.stage-custom-'));
    try {
      const input = path.join(stage, id + '.' + finalDiagram.diagram_type + '.json');
      const html = path.join(stage, id + '.html');
      fs.writeFileSync(input, stable(finalDiagram));
      await new Promise((resolve, reject) => {
        const child = spawn(process.env.ARCHIFY_NODE || process.execPath, [rendererPath(finalDiagram.diagram_type), input, html], {
          cwd: APP_ROOT, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'],
        });
        let stderr = '';
        child.stderr.on('data', chunk => { stderr += chunk.toString(); });
        child.once('error', reject);
        child.once('close', code => code === 0
          ? resolve()
          : reject(new Error('Archify renderer rejected diagram: ' + stderr.trim())));
      });

      const htmlText = await fs.promises.readFile(html, 'utf8');
      const entry = {
        id, type: finalDiagram.diagram_type, title: finalDiagram.meta.title,
        file: id + '.json', visible: Boolean(visible), mode,
        status: mode === 'tracked'
          ? (old?.review?.status === 'pending' ? '代码追踪 · 待语义复核' : '代码追踪')
          : mode === 'plan' ? '规划 · 尚未实现' : '固定图表',
        digest: contentDigest,
        ...(mode === 'plan' ? { version: (old?.version || 0) + 1 } : {}),
        ...(tracking ? { scope: [...tracking.scope].sort(), flowDigest } : {}),
        ...(mode === 'tracked' && old?.review ? { review: old.review } : {}),
        ...(bindings ? { blueprintFile: id + '.blueprint.json', bindings } : {}),
        updatedAt: new Date().toISOString(),
      };
      registry.diagrams = [...registry.diagrams.filter(item => item.id !== id), entry].sort((a, b) => a.id.localeCompare(b.id));
      atomicWrite(this.jsonPath(id), stable(finalDiagram));
      atomicWrite(this.htmlPath(id), htmlText);
      if (tracking) atomicWrite(this.flowPath(id), stable(tracking.flow));
      else fs.rmSync(this.flowPath(id), { force: true });
      if (bindings) atomicWrite(this.blueprintPath(id), stable({ id, updatedAt: entry.updatedAt, bindings }));
      else fs.rmSync(this.blueprintPath(id), { force: true });
      if (mode === 'plan' && this.workspaceStore) {
        const mirrored = this.workspaceStore.mirrorPlan(id, finalDiagram, bindings, { version: entry.version, updatedAt: entry.updatedAt });
        entry.workspacePlanFile = mirrored.planFile;
        entry.branch = mirrored.branch;
      }
      atomicWrite(this.registryFile, stable(registry));
      if (this.history) {
        try {
          const turn = historyContext.turn || null;
          const shouldPin = Boolean(historyContext.pinned || (mode === 'plan' && !old));
          this.history.record({
            changeId: historyContext.changeId || null,
            sequence: historyContext.sequence ?? null,
            at: historyContext.at || new Date().toISOString(),
            source: historyContext.source || 'authored-diagram',
            files: historyContext.files || [],
            pinned: shouldPin,
            turn,
            mergeByTurn: Boolean(turn?.turnId),
            diagrams: [{ id: 'custom-' + id, title: entry.title, type: entry.type, before: previousDiagram, after: finalDiagram }],
          });
        } catch (error) { console.error(`Diagram history write failed for ${id}: ${error.stack || error}`); }
      }
      this.onChange({ action: old ? 'updated' : 'published', diagram: entry });
      return { diagram: entry, url: '/view/custom/' + id + '.html' };
    } finally {
      fs.rmSync(stage, { recursive: true, force: true });
    }
  }

  flowPath(id) { return path.join(this.root, 'authored', id + '.flow.json'); }

  refreshTracked(graph, affected, changeSet = null, options = {}) {
    return this.enqueue(async () => {
      const registry = await this.registry();
      const changed = [];
      const failures = [];
      const turn = options?.turn || changeSet?.turn || null;
      for (const entry of registry.diagrams.filter(item => item.mode === 'tracked')) {
        try {
          const flow = JSON.parse(await fs.promises.readFile(this.flowPath(entry.id), 'utf8'));
          const scope = new Set([...(entry.scope || []), ...(flow.sourceFiles || [])]);
          if (![...affected].some(file => scope.has(file))) continue;
          const compiled = this.compileFlow(flow, graph);
          const result = await this.save(entry.id, compiled.diagram, entry.visible, 'tracked', { flow, scope: compiled.scope }, entry.digest, {
            source: 'tracked-flow',
            changeId: changeSet?.id || null,
            sequence: changeSet?.sequence ?? null,
            at: changeSet?.at,
            turn,
            files: (changeSet?.files || []).filter(item => scope.has(item.path)).map(item => item.path),
          });
          if (!result.unchanged) changed.push(result.diagram);
          const current = await this.registry();
          const saved = current.diagrams.find(item => item.id === entry.id);
          const currentScope = new Set([...(entry.scope || []), ...(compiled.scope || []), ...(flow.sourceFiles || [])]);
          const relevantFiles = (changeSet?.files || []).filter(item => currentScope.has(item.path));
          if (saved && relevantFiles.some(item => item.meaningful)) {
            const event = {
              changeId: changeSet.id,
              sequence: changeSet.sequence,
              detectedAt: changeSet.at,
              files: relevantFiles,
              sourceDigests: Object.fromEntries(relevantFiles.map(item => [item.path, item.afterDigest])),
            };
            const priorEvents = saved.review?.status === 'pending'
              ? (saved.review.events || [{
                changeId: saved.review.changeId, sequence: saved.review.sequence,
                detectedAt: saved.review.detectedAt, files: saved.review.files || [],
                sourceDigests: saved.review.sourceDigests || {},
              }])
              : [];
            const events = [...priorEvents, event].slice(-50);
            const review = {
              status: 'pending',
              changeId: changeSet.id,
              sequence: changeSet.sequence,
              detectedAt: changeSet.at,
              reason: 'tracked-source-semantic-change',
              files: relevantFiles,
              sourceDigests: event.sourceDigests,
              events,
              ...(priorEvents.length + 1 > events.length ? { historyTruncated: true } : {}),
              trust: 'deterministic-change-evidence; semantic-meaning-unverified',
            };
            saved.review = review;
            saved.status = '代码追踪 · 待语义复核';
            atomicWrite(this.registryFile, stable(current));
            this.onChange({ action: 'review-pending', diagram: saved, review });
          }
        } catch (error) { failures.push(new Error('Tracked diagram ' + entry.id + ': ' + error.message, { cause: error })); }
      }
      if (failures.length) throw new AggregateError(failures, 'One or more tracked diagrams could not be refreshed');
      return changed;
    });
  }

  setVisible(id, visible) {
    return this.enqueue(async () => {
      if (!slugPattern.test(id)) throw new Error('Invalid diagram id');
      const registry = await this.registry();
      const existing = registry.diagrams.find(item => item.id === id);
      if (!existing || !fs.existsSync(this.htmlPath(id))) throw new Error('Authored diagram not found');
      existing.visible = Boolean(visible);
      atomicWrite(this.registryFile, stable(registry));
      this.onChange({ action: visible ? 'shown' : 'hidden', diagram: existing });
      return existing;
    });
  }

  async listPlans() {
    const items = await this.list();
    const plans = [];
    for (const item of items) {
      if (item.mode !== 'plan') continue;
      const bindings = item.bindings || await this.readBlueprintBindings(item.id);
      plans.push(bindings ? { ...item, bindings } : item);
    }
    return plans;
  }

  comparePlan(id, graph, treeFiles = [], options = {}) {
    return this.enqueue(async () => {
      if (!slugPattern.test(id)) throw new Error('Invalid diagram id');
      const registry = await this.registry();
      const entry = registry.diagrams.find(item => item.id === id);
      if (!entry) throw new Error('Authored diagram not found');
      if (entry.mode !== 'plan') throw new Error('Diagram is not a plan blueprint');
      const diagram = JSON.parse(await fs.promises.readFile(this.jsonPath(id), 'utf8'));
      const bindings = entry.bindings || await this.readBlueprintBindings(id);
      return compareBlueprintWithCode(bindings ? { ...entry, bindings } : entry, diagram, graph, treeFiles, options);
    });
  }

  // The published ideal architectures with their bindings, for mapping boxes onto modules.
  idealPlans() {
    return this.enqueue(async () => {
      const registry = await this.registry();
      const plans = [];
      for (const entry of registry.diagrams) {
        if (!slugPattern.test(entry.id) || !AUTHORED_TYPES.has(entry.type) || entry.mode !== 'plan') continue;
        try {
          const diagram = JSON.parse(await fs.promises.readFile(this.jsonPath(entry.id), 'utf8'));
          const bindings = entry.bindings || await this.readBlueprintBindings(entry.id);
          plans.push({ id: entry.id, title: entry.title || diagram?.meta?.title || entry.id, source: 'published', diagram, bindings: bindings || null });
        } catch { /* a plan whose files cannot be read does not name anything */ }
      }
      return plans;
    });
  }

  compareAllPlans(graph, treeFiles = [], options = {}) {
    return this.enqueue(async () => {
      const registry = await this.registry();
      const plans = registry.diagrams.filter(item =>
        slugPattern.test(item.id) && AUTHORED_TYPES.has(item.type)
        && item.mode === 'plan' && fs.existsSync(this.htmlPath(item.id)));
      const reports = [];
      for (const entry of plans) {
        const diagram = JSON.parse(await fs.promises.readFile(this.jsonPath(entry.id), 'utf8'));
        const bindings = entry.bindings || await this.readBlueprintBindings(entry.id);
        reports.push(compareBlueprintWithCode(bindings ? { ...entry, bindings } : entry, diagram, graph, treeFiles, options));
      }
      return reports;
    });
  }

  read(id) {
    return this.enqueue(async () => {
      if (!slugPattern.test(id)) throw new Error('Invalid diagram id');
      const registry = await this.registry();
      const entry = registry.diagrams.find(item => item.id === id);
      if (entry?.type === 'explainer' && fs.existsSync(this.explainerPath(id))) {
        const markdown = await fs.promises.readFile(this.explainerPath(id), 'utf8');
        return { diagram_type: 'explainer', meta: { id, title: entry.title }, conclusion: entry.conclusion || '', markdown };
      }
      const diagram = JSON.parse(await fs.promises.readFile(this.jsonPath(id), 'utf8'));
      const bindings = entry?.bindings || await this.readBlueprintBindings(id);
      if (bindings) return { ...diagram, blueprintBindings: bindings, bindings };
      return diagram;
    });
  }
}
