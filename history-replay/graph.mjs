import { posix } from 'node:path';
import { extractFacts, loadConfig } from '../incremental-graph/vendor/archify/modules/code-analysis/lib/analysis.mjs';
import { buildModuleGraph } from '../incremental-graph/vendor/archify/modules/code-analysis/graphs/module.mjs';
import { documentDigest } from '../incremental-graph/vendor/archify/modules/code-analysis/lib/snapshot.mjs';

const defaults = loadConfig();
const simpleFile = /^[A-Za-z]+\/index\.ts$/;

function extract(root, include) {
  const config = include ? { ...defaults, include } : defaults;
  const { facts } = extractFacts(root, { language: 'ts', config, capturedOnly: true });
  if (facts.parse_errors?.length) throw new Error(`语法错误 · ${facts.parse_errors[0].path}`);
  // Keep only inputs used by the module graph and source citations. A partial
  // TypeScript Program cannot certify cross-file call bindings or full raw facts.
  const { repository, files, imports, functions, packageMarkers, unresolved } = facts;
  const configured = facts.languageScope.projects.some(project => project.config != null);
  return { repository, files, imports, functions, packageMarkers, unresolved, configured };
}

// The partial extractor correctly marks imports outside its include set as
// unresolved. Reconnect simple relative imports against the previous inventory.
// Return null for anything that needs project-wide name resolution.
function replaceFiles(previous, partial, paths) {
  const inventory = new Set(previous.files.map(file => file.path));
  if (partial.configured || partial.files.length !== paths.size || partial.files.some(f => !paths.has(f.path))) return null;
  const imports = previous.imports.filter(imp => !paths.has(imp.from));
  for (const imp of partial.imports) {
    if (imp.kind !== 'static' || !/^\.\.\/[A-Za-z]+\/index$/.test(imp.specifier)) return null;
    const to = posix.join(posix.dirname(imp.from), imp.specifier + '.ts');
    if (!inventory.has(to) || (imp.resolved && imp.to !== to)) return null;
    imports.push({ ...imp, resolved: true, to });
  }
  return {
    ...previous,
    files: previous.files.map(file => partial.files.find(f => f.path === file.path) ?? file),
    functions: previous.functions.filter(fn => !paths.has(fn.file)).concat(partial.functions),
    imports: imports.sort((a, b) => a.from.localeCompare(b.from, 'en') || a.line - b.line),
  };
}

function canPatch(previous, paths) {
  return paths.size > 0
    && [...paths].every(path => simpleFile.test(path) && previous.files.some(f => f.path === path))
    && !previous.configured && !previous.packageMarkers?.length
    && previous.files.every(file => file.role !== 'source' || simpleFile.test(file.path))
    && previous.imports.every(imp => imp.resolved);
}

export function analyze(root, previous, paths) {
  const start = performance.now();
  let cache;
  let attempted = [];
  let fallback = null;
  if (previous) {
    if (canPatch(previous, paths)) {
      const partial = extract(root, [...paths]);
      attempted = partial.files.map(f => f.path);
      cache = replaceFiles(previous, partial, paths);
      if (!cache) fallback = 'resolution';
    } else fallback = 'inventory';
  }
  const full = !cache;
  if (full) cache = extract(root);
  const analyzed = full ? cache.files.map(file => file.path) : attempted;
  // This is a RepoSpace content key, deliberately independent of temp paths,
  // timestamps, and the partial extractor's Archify raw-facts digest.
  const source = Object.fromEntries(cache.files.map(f => [f.path, f.sourceText]));
  const snapshotId = documentDigest(source);
  const repository = { ...cache.repository, snapshotId };
  const graph = buildModuleGraph({ ...cache, repository }, defaults);
  const metrics = {
    mode: !previous ? 'baseline' : full ? 'full' : 'incremental',
    analyzed, fallback, attempted: full ? attempted : [],
    elapsedMs: Number((performance.now() - start).toFixed(2)),
  };
  return { cache, graph, metrics };
}
