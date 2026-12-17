import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createHash } from 'node:crypto';
import { buildSequenceDiagram } from './source-index.mjs';

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const AUTHORED_TYPES = new Set([
  'architecture', 'workflow', 'sequence', 'dataflow', 'lifecycle',
  'erd', 'class', 'tree', 'timeline', 'waterfall',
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
  constructor({ dataRoot, onChange = () => {}, history = null }) {
    this.root = path.resolve(dataRoot);
    this.registryFile = path.join(this.root, 'authored', 'registry.json');
    this.onChange = onChange;
    this.history = history;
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

  publish(id, diagram, visible = true, mode = 'snapshot', expectedDigest = undefined) {
    return this.enqueue(() => this.save(id, diagram, visible, mode, null, expectedDigest, { source: 'authored-diagram' }));
  }

  publishTracked(id, flow, graph, visible = true, expectedDigest = undefined) {
    return this.enqueue(async () => {
      if (!slugPattern.test(id)) throw new Error('Diagram id must be a lowercase slug with letters, numbers, and hyphens');
      const compiled = this.compileFlow(flow, graph);
      return this.save(id, compiled.diagram, visible, 'tracked', { flow, scope: compiled.scope }, expectedDigest, { source: 'tracked-flow' });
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

  async save(id, diagram, visible = true, mode = 'snapshot', tracking = null, expectedDigest = undefined, historyContext = {}) {
    if (!slugPattern.test(id)) throw new Error('Diagram id must be a lowercase slug with letters, numbers, and hyphens');
    if (!diagram || !AUTHORED_TYPES.has(diagram.diagram_type)) throw new Error('Unsupported Archify diagram type');
    if (!diagram.meta || typeof diagram.meta.title !== 'string' || !diagram.meta.title.trim()) throw new Error('Diagram meta.title is required');
    if (!['snapshot', 'plan', 'tracked'].includes(mode)) throw new Error('Diagram mode must be snapshot, plan, or tracked');
    if (!fs.existsSync(rendererPath(diagram.diagram_type))) throw new Error('Archify renderer is not available for this type');
    if (mode === 'plan') {
      const subtitle = diagram.meta.subtitle || '';
      diagram = { ...diagram, meta: { ...diagram.meta, subtitle: ['规划图 · 尚未实现', subtitle].filter(Boolean).join(' · ') } };
    }
    const finalDiagram = { ...diagram, meta: { ...diagram.meta, output: 'custom-' + id + '.html' } };
    const contentDigest = digest(stable(finalDiagram));
    const registry = await this.registry();
    const old = registry.diagrams.find(item => item.id === id);
    if (old && expectedDigest === undefined) throw new Error('Diagram already exists. Read its current digest and pass expectedDigest to avoid overwriting another AI window\'s changes.');
    if (old && old.digest !== expectedDigest) throw new Error('Diagram changed since it was read. Current digest is ' + old.digest + '. Read the current diagram before updating it.');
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
        ...(tracking ? { scope: [...tracking.scope].sort(), flowDigest } : {}),
        ...(mode === 'tracked' && old?.review ? { review: old.review } : {}),
        updatedAt: new Date().toISOString(),
      };
      registry.diagrams = [...registry.diagrams.filter(item => item.id !== id), entry].sort((a, b) => a.id.localeCompare(b.id));
      atomicWrite(this.jsonPath(id), stable(finalDiagram));
      atomicWrite(this.htmlPath(id), htmlText);
      if (tracking) atomicWrite(this.flowPath(id), stable(tracking.flow));
      else fs.rmSync(this.flowPath(id), { force: true });
      atomicWrite(this.registryFile, stable(registry));
      if (this.history) {
        try {
          this.history.record({
            changeId: historyContext.changeId || null,
            sequence: historyContext.sequence ?? null,
            at: historyContext.at || new Date().toISOString(),
            source: historyContext.source || 'authored-diagram',
            files: historyContext.files || [],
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

  refreshTracked(graph, affected, changeSet = null) {
    return this.enqueue(async () => {
      const registry = await this.registry();
      const changed = [];
      const failures = [];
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

  read(id) {
    return this.enqueue(async () => {
      if (!slugPattern.test(id)) throw new Error('Invalid diagram id');
      return JSON.parse(await fs.promises.readFile(this.jsonPath(id), 'utf8'));
    });
  }
}
