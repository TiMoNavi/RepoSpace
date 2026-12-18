import path from 'node:path';
import { legacyModuleOf } from './module-resolver.mjs';

const ITEM_COLLECTIONS = ['components', 'nodes', 'participants', 'steps', 'types', 'states', 'entities', 'events', 'spans'];
const CONNECTION_COLLECTIONS = ['connections', 'messages', 'edges', 'flows', 'transitions', 'relationships'];
const BLUEPRINT_ITEM_FIELDS = ['targetPaths', 'sourceFile', 'path', 'targetFunctions', 'symbol', 'notes', 'driftState', 'driftIds', 'driftReasons'];

function normalizePosixPath(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim().replaceAll('\\', '/').replace(/^\.\//, '');
  if (!trimmed || trimmed === '.') return '';
  const normalized = path.posix.normalize(trimmed);
  if (!normalized || normalized === '.' || normalized.startsWith('../') || path.posix.isAbsolute(normalized)) return '';
  return normalized.replace(/\/+$/, '');
}

function toStringList(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value.filter(v => typeof v === 'string' && v.trim()).map(v => v.trim());
  if (typeof value === 'string' && value.trim()) return [value.trim()];
  return [];
}

function normalizeToken(value) {
  if (typeof value !== 'string') return '';
  return value
    .trim()
    .replace(/^待归类\s*·\s*/, '')
    .replace(/\(\)$/, '')
    .replace(/\.[a-z0-9]+$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, '');
}

function slugTokens(value) {
  if (typeof value !== 'string') return [];
  const clean = value
    .trim()
    .replace(/^待归类\s*·\s*/, '')
    .replace(/\(\)$/, '')
    .replace(/\.[a-z0-9]+$/i, '');
  const camelSplit = clean.replace(/([a-z0-9])([A-Z])/g, '$1-$2');
  return camelSplit
    .toLowerCase()
    .split(/[^a-z0-9\u4e00-\u9fff]+/)
    .filter(token => token.length >= 2);
}


function extractSublabelPaths(sublabel) {
  if (typeof sublabel !== 'string' || !sublabel.trim()) return [];
  const results = [];
  const segments = sublabel.split(/[\s,;|·]+/);
  for (const raw of segments) {
    const token = raw.replace(/^[([{"'`]+|[)\]}"'`:;,.]+$/g, '');
    if (!token) continue;
    if ((token.includes('/') && !/^https?:\/\//i.test(token)) || /\.(?:[cm]?[jt]sx?|py|go|rs|java|kt|cs|cpp|c|h|json|ya?ml|sql|vue|svelte)$/i.test(token)) {
      const normalized = normalizePosixPath(token);
      if (normalized) results.push(normalized);
    }
  }
  return [...new Set(results)];
}

export function extractAndStripBlueprintMetadata(diagram, explicitBindings = null) {
  if (!diagram || typeof diagram !== 'object') return { cleanDiagram: diagram, bindings: null };
  const cleanDiagram = structuredClone(diagram);
  const bindings = {};

  const mergeBinding = (key, patch) => {
    if (!key) return;
    const current = bindings[key] || {};
    const paths = [...new Set([...(current.paths || []), ...(patch.paths || [])])];
    const functions = [...new Set([...(current.functions || []), ...(patch.functions || [])])];
    const notes = patch.notes ?? current.notes;
    const next = {};
    if (paths.length) next.paths = paths;
    if (functions.length) next.functions = functions;
    if (typeof notes === 'string' && notes.trim()) next.notes = notes.trim();
    if (Object.keys(next).length) bindings[key] = next;
  };

  delete cleanDiagram.driftOverlay;

  for (const rootField of ['blueprintBindings', 'bindings']) {
    if (cleanDiagram[rootField] && typeof cleanDiagram[rootField] === 'object') {
      for (const [key, value] of Object.entries(cleanDiagram[rootField])) {
        if (!value || typeof value !== 'object') continue;
        mergeBinding(key, {
          paths: [value.paths, value.targetPaths, value.sourceFile, value.path].flatMap(toStringList).map(normalizePosixPath).filter(Boolean),
          functions: [value.functions, value.targetFunctions, value.symbol].flatMap(toStringList),
          notes: value.notes,
        });
      }
      delete cleanDiagram[rootField];
    }
  }

  if (cleanDiagram.meta && typeof cleanDiagram.meta === 'object' && 'notes' in cleanDiagram.meta) {
    if (typeof cleanDiagram.meta.notes === 'string' && cleanDiagram.meta.notes.trim()) {
      mergeBinding('$meta', { notes: cleanDiagram.meta.notes });
    }
    delete cleanDiagram.meta.notes;
  }

  for (const collection of [...ITEM_COLLECTIONS, ...CONNECTION_COLLECTIONS]) {
    if (!Array.isArray(cleanDiagram[collection])) continue;
    cleanDiagram[collection] = cleanDiagram[collection].map((item, index) => {
      if (!item || typeof item !== 'object') return item;
      const copy = { ...item };
      const key = copy.id || copy.name || copy.label || copy.title || `${collection}[${index}]`;
      const rawPaths = [
        ...toStringList(copy.targetPaths),
        ...toStringList(copy.sourceFile),
        ...(collection === 'steps' || !('path' in copy) ? [] : toStringList(copy.path)),
      ].map(normalizePosixPath).filter(Boolean);
      const rawFunctions = [
        ...toStringList(copy.targetFunctions),
        ...toStringList(copy.symbol),
      ].map(fn => fn.replace(/\(\)$/, '').trim()).filter(Boolean);
      const notes = typeof copy.notes === 'string' ? copy.notes : undefined;
      if (rawPaths.length || rawFunctions.length || (notes && notes.trim())) {
        mergeBinding(String(key), { paths: rawPaths, functions: rawFunctions, notes });
      }
      for (const field of BLUEPRINT_ITEM_FIELDS) {
        delete copy[field];
      }
      return copy;
    });
  }

  if (explicitBindings && typeof explicitBindings === 'object') {
    for (const [key, value] of Object.entries(explicitBindings)) {
      if (!value || typeof value !== 'object') continue;
      mergeBinding(key, {
        paths: [value.paths, value.targetPaths, value.sourceFile, value.path].flatMap(toStringList).map(normalizePosixPath).filter(Boolean),
        functions: [value.functions, value.targetFunctions, value.symbol].flatMap(toStringList).map(fn => fn.replace(/\(\)$/, '').trim()).filter(Boolean),
        notes: value.notes,
      });
    }
  }

  return {
    cleanDiagram,
    bindings: Object.keys(bindings).length ? bindings : null,
  };
}

function collectCodeIndex(graph, treeFiles = []) {
  // Modules come from the graph so Kotlin/Java package layers are separate modules.
  const moduleOfFile = file => (typeof graph?.moduleOf === 'function' ? graph.moduleOf(file) : legacyModuleOf(file));
  const graphFiles = graph?.files instanceof Map ? [...graph.files.keys()] : [];
  const allTreeFiles = Array.isArray(treeFiles) ? treeFiles.map(normalizePosixPath).filter(Boolean) : [];
  const allFilesSet = new Set([...graphFiles, ...allTreeFiles]);
  const allFiles = [...allFilesSet].sort();

  const modules = new Map();
  if (graph?.modules instanceof Map) {
    for (const [id, mod] of graph.modules.entries()) {
      modules.set(id, { id, label: mod.label || id, path: mod.path ?? (id === '(root)' ? '' : id), files: [] });
    }
  }
  for (const file of allFiles) {
    const modId = moduleOfFile(file);
    if (!modules.has(modId)) {
      modules.set(modId, { id: modId, label: modId, path: modId === '(root)' ? '' : modId, files: [] });
    }
    modules.get(modId).files.push(file);
  }

  const functionsByName = new Map();
  const functionsByNorm = new Map();
  const functionsInFile = new Map();
  if (graph?.files instanceof Map) {
    for (const [file, fact] of graph.files.entries()) {
      const names = new Set();
      for (const fn of fact?.functions || []) {
        if (!fn?.name) continue;
        names.add(fn.name);
        if (!functionsByName.has(fn.name)) functionsByName.set(fn.name, new Set());
        functionsByName.get(fn.name).add(file);
        const norm = normalizeToken(fn.name);
        if (norm) {
          if (!functionsByNorm.has(norm)) functionsByNorm.set(norm, new Set());
          functionsByNorm.get(norm).add(`${file}#${fn.name}`);
        }
      }
      functionsInFile.set(file, names);
    }
  }

  const fileEdges = new Set();
  const moduleEdges = new Set();
  if (graph?.links instanceof Map) {
    for (const [fromFile, links] of graph.links.entries()) {
      for (const edge of links || []) {
        if (!edge?.to) continue;
        fileEdges.add(`${fromFile}\0${edge.to}`);
        const fromMod = moduleOfFile(fromFile);
        const toMod = moduleOfFile(edge.to);
        if (fromMod !== toMod) moduleEdges.add(`${fromMod}\0${toMod}`);
      }
    }
  }
  if (graph?.edges instanceof Map) {
    for (const pair of graph.edges.keys()) moduleEdges.add(pair);
  }

  const fileMeta = allFiles.map(file => {
    const parsed = path.posix.parse(file);
    const dir = parsed.dir;
    const stem = parsed.name === 'index' && dir ? path.posix.basename(dir) : parsed.name;
    return {
      file,
      moduleId: moduleOfFile(file),
      base: parsed.base,
      stem,
      normStem: normalizeToken(stem),
      normPath: normalizeToken(file),
      tokens: new Set([...slugTokens(stem), ...slugTokens(dir)]),
    };
  });

  return {
    allFiles,
    allFilesSet,
    graphFilesSet: new Set(graphFiles),
    modules,
    functionsByName,
    functionsByNorm,
    functionsInFile,
    fileEdges,
    moduleEdges,
    fileMeta,
    moduleOf: moduleOfFile,
  };
}

function matchTargetPath(targetPath, codeIndex) {
  const clean = normalizePosixPath(targetPath);
  if (!clean) return [];
  if (codeIndex.allFilesSet.has(clean)) return [clean];
  const prefix = clean + '/';
  const prefixMatches = codeIndex.allFiles.filter(file => file.startsWith(prefix));
  if (prefixMatches.length) return prefixMatches;
  const withoutExt = clean.replace(/\.[a-z0-9]+$/i, '');
  const extMatches = codeIndex.allFiles.filter(file => {
    const fileNoExt = file.replace(/\.[a-z0-9]+$/i, '');
    return fileNoExt === withoutExt || fileNoExt === `${withoutExt}/index`;
  });
  if (extMatches.length) return extMatches;
  return [];
}

export function lookupBinding(bindings, item, label, id) {
  if (!bindings || typeof bindings !== 'object') return null;
  for (const key of [id, label, item?.name, item?.title]) {
    if (key && bindings[key] && typeof bindings[key] === 'object') return bindings[key];
  }
  return null;
}

function extractPlannedItems(planDiagram, sidecarBindings = null) {
  const items = [];
  const seenIds = new Set();
  const diagramType = planDiagram?.diagram_type || 'unknown';

  for (const collection of ITEM_COLLECTIONS) {
    const entries = planDiagram?.[collection];
    if (!Array.isArray(entries)) continue;
    for (let index = 0; index < entries.length; index++) {
      const entry = entries[index];
      if (!entry || typeof entry !== 'object') continue;
      if (diagramType === 'tree' && entry.id === 'root' && !entry.parent) continue;
      if (entry.type === 'external' && !entry.targetPaths && !entry.sourceFile && !entry.sources) {
        const binding = lookupBinding(sidecarBindings, entry, entry.label, entry.id);
        if (!binding?.paths?.length && !binding?.functions?.length) continue;
      }
      const id = String(entry.id ?? entry.name ?? entry.label ?? entry.title ?? `${collection}-${index + 1}`);
      const uniqueKey = `${collection}:${id}`;
      if (seenIds.has(uniqueKey)) continue;
      seenIds.add(uniqueKey);
      const label = String(entry.label ?? entry.title ?? entry.name ?? id);
      const binding = lookupBinding(sidecarBindings, entry, label, id);

      const sourceRefs = Array.isArray(entry.sources)
        ? entry.sources.map(ref => normalizePosixPath(ref?.path)).filter(Boolean)
        : [];
      const explicitPaths = [
        ...toStringList(entry.targetPaths),
        ...toStringList(entry.sourceFile),
        ...toStringList(entry.path),
        ...sourceRefs,
        ...toStringList(binding?.paths),
        ...toStringList(binding?.targetPaths),
        ...toStringList(binding?.sourceFile),
      ].map(normalizePosixPath).filter(Boolean);

      const sublabelPaths = extractSublabelPaths(entry.sublabel);
      const methodNames = collection === 'types' && Array.isArray(entry.methods)
        ? entry.methods.map(m => m?.name).filter(Boolean)
        : [];
      const explicitFunctions = [
        ...toStringList(entry.targetFunctions),
        ...toStringList(entry.symbol),
        ...toStringList(binding?.functions),
        ...toStringList(binding?.targetFunctions),
        ...methodNames,
      ].map(fn => fn.replace(/\(\)$/, '').trim()).filter(Boolean);

      const notes = entry.notes || binding?.notes || null;
      items.push({
        id,
        collection,
        kind: entry.type || entry.kind || collection.slice(0, -1),
        label,
        sublabel: entry.sublabel || null,
        explicitPaths: [...new Set(explicitPaths)],
        sublabelPaths: [...new Set(sublabelPaths.filter(p => !explicitPaths.includes(p)))],
        explicitFunctions: [...new Set(explicitFunctions)],
        notes,
      });
    }
  }
  return items;
}

function evaluateItem(item, codeIndex) {
  const matchedFiles = new Set();
  const matchedModules = new Set();
  const matchedFunctions = new Set();
  const missingPaths = [];
  const missingFunctions = [];
  const matchReasons = new Set();

  const targetPaths = item.explicitPaths.length ? item.explicitPaths : item.sublabelPaths;
  const hasExplicitTargets = targetPaths.length > 0 || item.explicitFunctions.length > 0;

  for (const rawPath of targetPaths) {
    const hits = matchTargetPath(rawPath, codeIndex);
    if (hits.length) {
      for (const file of hits) {
        matchedFiles.add(file);
        matchedModules.add(codeIndex.moduleOf(file));
      }
      if (codeIndex.modules.has(rawPath)) matchedModules.add(rawPath);
      matchReasons.add(item.explicitPaths.includes(rawPath) ? 'targetPath' : 'sublabelPath');
    } else if (codeIndex.modules.has(rawPath)) {
      matchedModules.add(rawPath);
      for (const file of codeIndex.modules.get(rawPath).files) matchedFiles.add(file);
      matchReasons.add('targetModule');
    } else {
      missingPaths.push(rawPath);
    }
  }

  for (const fnName of item.explicitFunctions) {
    const candidateFiles = matchedFiles.size ? [...matchedFiles] : null;
    let found = false;
    if (candidateFiles) {
      for (const file of candidateFiles) {
        if (codeIndex.functionsInFile.get(file)?.has(fnName)) {
          matchedFunctions.add(`${file}#${fnName}`);
          found = true;
        }
      }
    }
    if (!found && codeIndex.functionsByName.has(fnName)) {
      for (const file of codeIndex.functionsByName.get(fnName)) {
        matchedFunctions.add(`${file}#${fnName}`);
        matchedFiles.add(file);
        matchedModules.add(codeIndex.moduleOf(file));
      }
      found = true;
    }
    if (found) matchReasons.add('targetFunction');
    else missingFunctions.push(fnName);
  }

  if (!hasExplicitTargets) {
    const candidateStrings = [item.id, item.label, item.sublabel].filter(Boolean);
    for (const text of candidateStrings) {
      const cleanPath = normalizePosixPath(text.replace(/\/$/, ''));
      if (cleanPath && (text.includes('/') || text.endsWith('/') || /\.[a-z0-9]{1,5}$/i.test(text))) {
        const hits = matchTargetPath(cleanPath, codeIndex);
        for (const file of hits) {
          matchedFiles.add(file);
          matchedModules.add(codeIndex.moduleOf(file));
          matchReasons.add('pathLabel');
        }
      }
    }

    const normCandidates = new Set(
      [item.id, item.label]
        .map(normalizeToken)
        .filter(token => token.length >= 2),
    );
    const itemTokens = new Set([...slugTokens(item.id), ...slugTokens(item.label)]);

    for (const [modId, mod] of codeIndex.modules.entries()) {
      if (modId === '(root)') continue;
      const modBase = path.posix.basename(modId);
      const normModId = normalizeToken(modId);
      const normModBase = normalizeToken(modBase);
      if (normCandidates.has(normModId) || (normModBase.length >= 3 && normCandidates.has(normModBase))) {
        matchedModules.add(modId);
        for (const file of mod.files) matchedFiles.add(file);
        matchReasons.add('moduleName');
      }
    }

    for (const meta of codeIndex.fileMeta) {
      if (meta.normStem.length >= 3 && normCandidates.has(meta.normStem)) {
        matchedFiles.add(meta.file);
        matchedModules.add(meta.moduleId);
        matchReasons.add('fileStem');
        continue;
      }
      if (itemTokens.size >= 2) {
        let overlap = 0;
        for (const token of itemTokens) {
          if (meta.tokens.has(token)) overlap++;
        }
        if (overlap >= 2 && overlap === itemTokens.size) {
          matchedFiles.add(meta.file);
          matchedModules.add(meta.moduleId);
          matchReasons.add('tokenMatch');
        }
      }
    }

    for (const norm of normCandidates) {
      if (norm.length >= 3 && codeIndex.functionsByNorm.has(norm)) {
        for (const qualified of codeIndex.functionsByNorm.get(norm)) {
          const [file] = qualified.split('#');
          matchedFunctions.add(qualified);
          matchedFiles.add(file);
          matchedModules.add(codeIndex.moduleOf(file));
          matchReasons.add('functionName');
        }
      }
    }
  }

  let status;
  if (hasExplicitTargets) {
    const foundCount = (targetPaths.length - missingPaths.length) + (item.explicitFunctions.length - missingFunctions.length);
    const totalExpected = targetPaths.length + item.explicitFunctions.length;
    if (foundCount === 0) status = 'planned';
    else if (foundCount < totalExpected) status = 'partial';
    else status = 'implemented';
  } else {
    status = (matchedFiles.size > 0 || matchedModules.size > 0 || matchedFunctions.size > 0)
      ? 'implemented'
      : 'planned';
  }

  return {
    id: item.id,
    label: item.label,
    collection: item.collection,
    kind: item.kind,
    status,
    targetPaths,
    targetFunctions: item.explicitFunctions,
    matchedFiles: [...matchedFiles].sort(),
    matchedModules: [...matchedModules].sort(),
    matchedFunctions: [...matchedFunctions].sort(),
    missingPaths,
    missingFunctions,
    matchReasons: [...matchReasons],
    ...(item.notes ? { notes: item.notes } : {}),
  };
}

function extractPlannedConnections(planDiagram) {
  const connections = [];
  for (const collection of CONNECTION_COLLECTIONS) {
    const entries = planDiagram?.[collection];
    if (!Array.isArray(entries)) continue;
    for (let index = 0; index < entries.length; index++) {
      const entry = entries[index];
      if (!entry || typeof entry !== 'object') continue;
      if (!entry.from || !entry.to) continue;
      if (entry.variant === 'return' || entry.role === 'return') continue;
      connections.push({
        id: String(entry.id || `${collection}-${index + 1}`),
        collection,
        from: String(entry.from),
        to: String(entry.to),
        label: entry.label || null,
      });
    }
  }
  return connections;
}

function hasCodeLink(sourceItem, targetItem, codeIndex) {
  for (const fromFile of sourceItem.matchedFiles) {
    for (const toFile of targetItem.matchedFiles) {
      if (fromFile === toFile) return { linked: true, evidence: `same-file:${fromFile}` };
      if (codeIndex.fileEdges.has(`${fromFile}\0${toFile}`)) {
        return { linked: true, evidence: `${fromFile} -> ${toFile}` };
      }
    }
  }
  for (const fromMod of sourceItem.matchedModules) {
    for (const toMod of targetItem.matchedModules) {
      if (fromMod === toMod && sourceItem.matchedFiles.length && targetItem.matchedFiles.length) {
        return { linked: true, evidence: `same-module:${fromMod}` };
      }
      if (codeIndex.moduleEdges.has(`${fromMod}\0${toMod}`)) {
        return { linked: true, evidence: `${fromMod} -> ${toMod}` };
      }
    }
  }
  return { linked: false, evidence: null };
}

function extractForbiddenConnections(planDiagram) {
  const forbidden = [];
  for (const collection of CONNECTION_COLLECTIONS) {
    const entries = planDiagram?.[collection];
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) {
      if (!entry || typeof entry !== 'object' || !entry.from || !entry.to) continue;
      if (entry.forbidden === true || entry.variant === 'forbidden' || entry.role === 'forbidden') {
        forbidden.push({ from: String(entry.from), to: String(entry.to), reason: entry.label || entry.reason || '蓝图显式禁止该依赖' });
      }
    }
  }
  const rules = planDiagram?.rules || planDiagram?.meta?.rules;
  if (Array.isArray(rules?.forbidden)) {
    for (const rule of rules.forbidden) {
      if (rule?.from && rule?.to) {
        forbidden.push({ from: String(rule.from), to: String(rule.to), reason: rule.reason || '蓝图规则禁止该依赖' });
      }
    }
  }
  return forbidden;
}

function matchesScope(target, modId, filePath) {
  if (!target) return false;
  const clean = normalizePosixPath(target) || String(target).trim().toLowerCase();
  const normMod = String(modId || '').toLowerCase();
  const normFile = String(filePath || '').toLowerCase();
  if (normFile === clean || normFile.startsWith(clean + '/')) return true;
  if (normMod === clean || normMod.startsWith(clean + '/')) return true;
  const modBase = path.posix.basename(normMod);
  if (modBase === clean || normalizeToken(modBase) === normalizeToken(clean)) return true;
  return false;
}

function collectActualEdgesBetween(sourceItem, targetItem, codeIndex) {
  const fileEdges = [];
  const moduleEdges = [];
  const seenMod = new Set();
  for (const fromFile of sourceItem.matchedFiles) {
    for (const toFile of targetItem.matchedFiles) {
      if (fromFile === toFile) continue;
      if (codeIndex.fileEdges.has(`${fromFile}\0${toFile}`)) {
        fileEdges.push({ from: fromFile, to: toFile });
        const fromMod = codeIndex.moduleOf(fromFile);
        const toMod = codeIndex.moduleOf(toFile);
        if (fromMod !== toMod && !seenMod.has(`${fromMod}\0${toMod}`)) {
          seenMod.add(`${fromMod}\0${toMod}`);
          moduleEdges.push({ from: fromMod, to: toMod });
        }
      }
    }
  }
  if (!fileEdges.length) {
    for (const fromMod of sourceItem.matchedModules) {
      for (const toMod of targetItem.matchedModules) {
        if (fromMod === toMod) continue;
        if (codeIndex.moduleEdges.has(`${fromMod}\0${toMod}`) && !seenMod.has(`${fromMod}\0${toMod}`)) {
          seenMod.add(`${fromMod}\0${toMod}`);
          moduleEdges.push({ from: fromMod, to: toMod });
        }
      }
    }
  }
  return { fileEdges, moduleEdges };
}

export function evaluateStructuralViolations({ blueprintId, planDiagram, evaluatedItems, evaluatedConnections, codeIndex, extraRules = null }) {
  const violations = [];
  const seen = new Set();
  const addViolation = entry => {
    const key = `${entry.kind}\0${entry.from || ''}\0${entry.to || ''}\0${(entry.affectedModules || []).join(',')}`;
    if (seen.has(key)) return;
    seen.add(key);
    violations.push(entry);
  };

  const plannedPairSet = new Set();
  for (const conn of evaluatedConnections) {
    if (conn.from && conn.to) plannedPairSet.add(`${conn.from}\0${conn.to}`);
  }

  // 1. Missing planned connections (both sides implemented/partial, link absent)
  const itemsById = new Map(evaluatedItems.map(item => [item.id, item]));
  for (const conn of evaluatedConnections) {
    if (conn.status !== 'missing-link') continue;
    const fromItem = itemsById.get(conn.from);
    const toItem = itemsById.get(conn.to);
    const affectedModules = [...new Set([...(fromItem?.matchedModules || []), ...(toItem?.matchedModules || [])])].sort();
    const affectedFiles = [...new Set([...(fromItem?.matchedFiles || []), ...(toItem?.matchedFiles || [])])].sort();
    addViolation({
      blueprintId,
      kind: 'missing-link',
      severity: 'medium',
      title: `缺失规划依赖：${fromItem?.label || conn.from} -> ${toItem?.label || conn.to}`,
      reason: `理想蓝图要求 ${fromItem?.label || conn.from} 依赖 ${toItem?.label || conn.to}，但当前代码中未检测到该依赖边`,
      from: conn.from,
      to: conn.to,
      affectedModules,
      affectedFiles,
      affectedEdges: fromItem?.matchedModules?.[0] && toItem?.matchedModules?.[0]
        ? [{ from: fromItem.matchedModules[0], to: toItem.matchedModules[0] }]
        : [],
    });
  }

  // 2. Unexpected / bypass edges between planned items (only when blueprint declares at least 1 connection)
  const activeItems = evaluatedItems.filter(item =>
    (item.status === 'implemented' || item.status === 'partial')
    && (item.matchedFiles.length > 0 || item.matchedModules.length > 0));
  if (plannedPairSet.size > 0 && activeItems.length >= 2) {
    for (const fromItem of activeItems) {
      for (const toItem of activeItems) {
        if (fromItem.id === toItem.id) continue;
        if (plannedPairSet.has(`${fromItem.id}\0${toItem.id}`)) continue;
        // Skip if they share the exact same single module and have no cross-file separation
        const fromMods = new Set(fromItem.matchedModules);
        const toMods = new Set(toItem.matchedModules);
        const sharesAllMods = fromMods.size > 0 && fromMods.size === toMods.size && [...fromMods].every(m => toMods.has(m));
        const { fileEdges, moduleEdges } = collectActualEdgesBetween(fromItem, toItem, codeIndex);
        if (!fileEdges.length && (sharesAllMods || !moduleEdges.length)) continue;
        const affectedModules = [...new Set([
          ...moduleEdges.flatMap(e => [e.from, e.to]),
          ...fromItem.matchedModules,
          ...toItem.matchedModules,
        ])].sort();
        const affectedFiles = [...new Set([
          ...fileEdges.flatMap(e => [e.from, e.to]),
          ...fromItem.matchedFiles,
          ...toItem.matchedFiles,
        ])].sort();
        addViolation({
          blueprintId,
          kind: 'unexpected-edge',
          severity: 'high',
          title: `越界依赖：${fromItem.label} -> ${toItem.label}`,
          reason: `实际代码新增了理想蓝图未规划的直接依赖 ${fromItem.label} -> ${toItem.label}（可能绕过分层或中间模块）`,
          from: fromItem.id,
          to: toItem.id,
          affectedModules,
          affectedFiles,
          affectedEdges: moduleEdges.length ? moduleEdges : fileEdges.map(e => ({ from: codeIndex.moduleOf(e.from), to: codeIndex.moduleOf(e.to) })),
        });
      }
    }
  }

  // 3. Explicit forbidden edges (from blueprint or .repospace branch rules)
  const forbiddenRules = [
    ...extractForbiddenConnections(planDiagram),
    ...(Array.isArray(extraRules?.forbidden) ? extraRules.forbidden : []),
  ];
  if (forbiddenRules.length) {
    for (const rule of forbiddenRules) {
      const matchedFileEdges = [];
      const matchedModEdges = [];
      const seenMod = new Set();
      for (const pair of codeIndex.fileEdges) {
        const [fromFile, toFile] = pair.split('\0');
        const fromMod = codeIndex.moduleOf(fromFile);
        const toMod = codeIndex.moduleOf(toFile);
        if (matchesScope(rule.from, fromMod, fromFile) && matchesScope(rule.to, toMod, toFile)) {
          matchedFileEdges.push({ from: fromFile, to: toFile });
          if (fromMod !== toMod && !seenMod.has(`${fromMod}\0${toMod}`)) {
            seenMod.add(`${fromMod}\0${toMod}`);
            matchedModEdges.push({ from: fromMod, to: toMod });
          }
        }
      }
      if (matchedFileEdges.length) {
        const affectedModules = [...new Set(matchedFileEdges.flatMap(e => [codeIndex.moduleOf(e.from), codeIndex.moduleOf(e.to)]))].sort();
        const affectedFiles = [...new Set(matchedFileEdges.flatMap(e => [e.from, e.to]))].sort();
        addViolation({
          blueprintId,
          kind: 'forbidden-edge',
          severity: 'critical',
          title: `禁止依赖违规：${rule.from} -> ${rule.to}`,
          reason: rule.reason || `规则禁止 ${rule.from} 依赖 ${rule.to}`,
          from: rule.from,
          to: rule.to,
          affectedModules,
          affectedFiles,
          affectedEdges: matchedModEdges.length ? matchedModEdges : matchedFileEdges.map(e => ({ from: codeIndex.moduleOf(e.from), to: codeIndex.moduleOf(e.to) })),
        });
      }
    }
  }

  // 4. Layer direction violations (from blueprint or .repospace branch rules)
  const layers = (Array.isArray(planDiagram?.rules?.layers) && planDiagram.rules.layers.length >= 2)
    ? planDiagram.rules.layers
    : (Array.isArray(extraRules?.layers) && extraRules.layers.length >= 2 ? extraRules.layers : []);
  const strictLayers = Boolean(planDiagram?.rules?.strictLayers || extraRules?.strictLayers);
  if (layers.length >= 2) {
    const layerOf = (modId, filePath) => {
      for (let idx = 0; idx < layers.length; idx++) {
        if (matchesScope(layers[idx], modId, filePath)) return idx;
      }
      return -1;
    };
    for (const pair of codeIndex.fileEdges) {
      const [fromFile, toFile] = pair.split('\0');
      const fromMod = codeIndex.moduleOf(fromFile);
      const toMod = codeIndex.moduleOf(toFile);
      const fromLayer = layerOf(fromMod, fromFile);
      const toLayer = layerOf(toMod, toFile);
      if (fromLayer < 0 || toLayer < 0 || fromLayer === toLayer) continue;
      if (fromLayer > toLayer) {
        addViolation({
          blueprintId,
          kind: 'layer-violation',
          severity: 'high',
          title: `逆向分层依赖：${layers[fromLayer]} -> ${layers[toLayer]}`,
          reason: `下层模块 ${fromMod} (${layers[fromLayer]}) 不应反向依赖上层模块 ${toMod} (${layers[toLayer]})`,
          from: fromMod,
          to: toMod,
          affectedModules: [fromMod, toMod].sort(),
          affectedFiles: [fromFile, toFile].sort(),
          affectedEdges: [{ from: fromMod, to: toMod }],
        });
      } else if (strictLayers && toLayer - fromLayer > 1) {
        addViolation({
          blueprintId,
          kind: 'layer-violation',
          severity: 'high',
          title: `跨层直连违规：${layers[fromLayer]} -> ${layers[toLayer]}`,
          reason: `严格分层要求逐层调用，${fromMod} (${layers[fromLayer]}) 绕过中间层直连 ${toMod} (${layers[toLayer]})`,
          from: fromMod,
          to: toMod,
          affectedModules: [fromMod, toMod].sort(),
          affectedFiles: [fromFile, toFile].sort(),
          affectedEdges: [{ from: fromMod, to: toMod }],
        });
      }
    }
  }

  return violations;
}

export function compareBlueprintWithCode(planEntry, planDiagram, graph, treeFiles = [], options = {}) {
  if (!planDiagram || typeof planDiagram !== 'object') {
    throw new Error('Plan diagram object is required for blueprint comparison');
  }
  const sidecarBindings = planEntry?.bindings || planDiagram?.bindings || planDiagram?.blueprintBindings || null;
  const codeIndex = collectCodeIndex(graph, treeFiles);
  const plannedItems = extractPlannedItems(planDiagram, sidecarBindings);
  const evaluatedItems = plannedItems.map(item => evaluateItem(item, codeIndex));

  const itemsById = new Map();
  for (const item of evaluatedItems) {
    if (!itemsById.has(item.id)) itemsById.set(item.id, item);
  }

  const rawConnections = extractPlannedConnections(planDiagram).filter(conn =>
    !(planDiagram?.connections || []).some(c => c && c.from === conn.from && c.to === conn.to && (c.forbidden === true || c.variant === 'forbidden')));
  const evaluatedConnections = rawConnections.map(conn => {
    const fromItem = itemsById.get(conn.from);
    const toItem = itemsById.get(conn.to);
    if (conn.from === conn.to && fromItem && fromItem.status !== 'planned') {
      return { ...conn, status: 'verified', evidence: 'self' };
    }
    const fromReady = fromItem && (fromItem.status === 'implemented' || fromItem.status === 'partial') && (fromItem.matchedFiles.length > 0 || fromItem.matchedModules.length > 0);
    const toReady = toItem && (toItem.status === 'implemented' || toItem.status === 'partial') && (toItem.matchedFiles.length > 0 || toItem.matchedModules.length > 0);
    if (!fromReady || !toReady) {
      return { ...conn, status: 'pending', evidence: null };
    }
    const linkCheck = hasCodeLink(fromItem, toItem, codeIndex);
    return {
      ...conn,
      status: linkCheck.linked ? 'verified' : 'missing-link',
      evidence: linkCheck.evidence,
    };
  });

  const coveredModules = new Set();
  for (const item of evaluatedItems) {
    for (const mod of item.matchedModules) coveredModules.add(mod);
    for (const file of item.matchedFiles) coveredModules.add(codeIndex.moduleOf(file));
  }

  const unplannedModules = [];
  if (graph?.modules instanceof Map) {
    for (const mod of [...graph.modules.values()].sort((a, b) => a.id.localeCompare(b.id))) {
      if (!coveredModules.has(mod.id)) {
        unplannedModules.push({
          id: mod.id,
          label: mod.label || mod.id,
          path: mod.path ?? (mod.id === '(root)' ? '' : mod.id),
          files: mod.files,
          loc: mod.loc,
        });
      }
    }
  }

  const blueprintId = planEntry?.id || planDiagram?.meta?.id || 'plan';
  const violations = evaluateStructuralViolations({
    blueprintId,
    planDiagram,
    evaluatedItems,
    evaluatedConnections,
    codeIndex,
    extraRules: options?.extraRules || null,
  });

  const totalItems = evaluatedItems.length;
  const implementedCount = evaluatedItems.filter(item => item.status === 'implemented').length;
  const partialCount = evaluatedItems.filter(item => item.status === 'partial').length;
  const plannedCount = evaluatedItems.filter(item => item.status === 'planned').length;
  const coverageRatio = totalItems > 0
    ? Number(((implementedCount + partialCount * 0.5) / totalItems).toFixed(4))
    : 0;
  const verifiedConnections = evaluatedConnections.filter(conn => conn.status === 'verified').length;
  const totalConnections = evaluatedConnections.length;

  return {
    blueprintId,
    title: planEntry?.title || planDiagram?.meta?.title || '',
    diagramType: planEntry?.type || planDiagram?.diagram_type || 'unknown',
    updatedAt: planEntry?.updatedAt || null,
    summary: {
      totalItems,
      implementedCount,
      partialCount,
      plannedCount,
      coverageRatio,
      verifiedConnections,
      totalConnections,
      unplannedModuleCount: unplannedModules.length,
      violationCount: violations.length,
    },
    items: evaluatedItems,
    connections: evaluatedConnections,
    unplannedModules,
    violations,
  };
}
