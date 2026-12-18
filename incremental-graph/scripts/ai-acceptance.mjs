#!/usr/bin/env node
// Acceptance run for incremental AI understanding + recursive functional architecture.
// Usage (from incremental-graph/):
//   node scripts/ai-acceptance.mjs --label archify --source /path/to/repo --out /tmp/repospace-ai-accept/archify \
//     [--model qwen2.5:1.5b] [--endpoint http://127.0.0.1:11434] [--link-mode auto|local-only] \
//     [--incremental core/file.ts] [--timeout 180000]
// It uses the real configured AI provider (default: local ollama). Private repositories must be
// analysed with --link-mode local-only and their outputs must not be committed.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { IncrementalIndex } from '../src/lib/incremental-index.mjs';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const option = (name, fallback = null) => {
  const eq = args.find(arg => arg.startsWith(name + '='));
  if (eq) return eq.slice(name.length + 1);
  const idx = args.indexOf(name);
  return idx >= 0 && args[idx + 1] !== undefined ? args[idx + 1] : fallback;
};

const source = path.resolve(option('--source', '.'));
const label = option('--label', path.basename(source));
const out = path.resolve(option('--out', `/tmp/repospace-ai-accept/${label}`));
const model = option('--model', 'qwen2.5:1.5b');
const endpoint = option('--endpoint', 'http://127.0.0.1:11434');
const linkMode = option('--link-mode', 'auto');
const timeoutMs = Number(option('--timeout', '180000'));
const incrementalFile = option('--incremental', null);
const views = option('--views', 'functional-architecture,dependency-3d').split(',').map(item => item.trim()).filter(Boolean);

await fs.rm(out, { recursive: true, force: true });
await fs.mkdir(out, { recursive: true });

const readJson = async file => JSON.parse(await fs.readFile(file, 'utf8'));

const index = new IncrementalIndex({
  projectRoot: source,
  dataRoot: out,
  flowFile: path.join(appRoot, 'flows/ai-architecture.json'),
  enabledViews: views,
  evidenceLinkMode: linkMode,
  ai: { provider: 'ollama', model, endpoint, timeoutMs },
});

const buildStart = performance.now();
const initial = await index.initialize();
const indexMs = Math.round(performance.now() - buildStart);
const aiStart = performance.now();
if (index.aiJob) await index.aiJob;
const aiMs = Math.round(performance.now() - aiStart);

const understanding = await readJson(path.join(out, 'ai-understanding.json'));
const top = await readJson(path.join(out, 'diagrams/functional-architecture.json'));
const artifact = await readJson(path.join(out, 'diagrams/functional-architecture.children.json'));
const stats = index.state?.functionalStats || null;
const byKind = { domain: 0, module: 0, file: 0 };
for (const child of artifact.children) byKind[child.kind] = (byKind[child.kind] || 0) + 1;
const cited = artifact.children.flatMap(child => child.diagram.components).concat(top.components)
  .flatMap(component => component.sources || []);
const modules = Object.values(understanding.modules);
const sample = modules.slice(0, 6).map(record => ({
  id: record.id, domain: record.domain, title: record.title,
  explanation: record.explanation, keyFunctions: record.keyFunctions,
  promptBytes: record.promptBytes, elapsedMs: record.elapsedMs,
}));

const report = {
  label,
  source,
  model,
  provider: understanding.provider,
  files: index.graph?.files.size || 0,
  modules: stats?.modules ?? null,
  domains: stats?.domains ?? null,
  domainsByAi: stats?.domainsByAi ?? null,
  aiModules: stats?.aiModules ?? null,
  functions: stats?.functions ?? null,
  children: { total: artifact.children.length, ...byKind },
  sourceCitations: cited.length,
  evidence: top.meta.repository || null,
  timings: { indexMs, aiInitialMs: aiMs, aiLastRunMs: understanding.lastRun?.elapsedMs ?? null },
  aiTotals: understanding.totals,
  initialRendered: initial.rendered,
  sample,
};

if (incrementalFile) {
  const absolute = path.join(source, incrementalFile);
  const original = await fs.readFile(absolute, 'utf8');
  const marker = '\nexport function acceptanceProbe() { return 1; }\n';
  await fs.writeFile(absolute, original + marker);
  try {
    const before = { calls: understanding.totals.calls, promptBytes: understanding.totals.promptBytes };
    const editStart = performance.now();
    const update = await index.update([incrementalFile]);
    if (index.aiJob) await index.aiJob;
    const editMs = Math.round(performance.now() - editStart);
    const after = await readJson(path.join(out, 'ai-understanding.json'));
    report.incremental = {
      file: incrementalFile,
      indexMs: update.elapsedMs,
      totalMs: editMs,
      requested: after.lastRun.requested,
      generated: after.lastRun.generated,
      unchanged: after.lastRun.unchanged.length,
      failed: after.lastRun.failed,
      usage: after.lastRun.usage,
      addedCalls: after.totals.calls - before.calls,
      addedPromptBytes: after.totals.promptBytes - before.promptBytes,
      rendered: update.rendered,
    };
  } finally {
    await fs.writeFile(absolute, original);
    await index.update([incrementalFile]);
    if (index.aiJob) await index.aiJob;
  }
  const restored = await readJson(path.join(out, 'ai-understanding.json'));
  report.incremental.restoredToInitialRecords = Object.keys(restored.modules).every(id => {
    const originalRecord = understanding.modules[id];
    return originalRecord && restored.modules[id]?.digest === originalRecord.digest;
  });
}

console.log(JSON.stringify(report, null, 2));
