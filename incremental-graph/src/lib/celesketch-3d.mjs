import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(MODULE_DIR, '../..');
const SIBLING_CELESKETCH_DIST = path.resolve(APP_ROOT, '../../celesketch/dist');
const VENDORED_CELESKETCH_DIST = path.resolve(APP_ROOT, 'frontends/web/celesketch-dist');

export function resolveCelesketchDistDir() {
  const envDir = process.env.ARCHIFY_CELESKETCH_DIST ? path.resolve(process.env.ARCHIFY_CELESKETCH_DIST) : '';
  for (const candidate of [envDir, SIBLING_CELESKETCH_DIST, VENDORED_CELESKETCH_DIST]) {
    if (candidate && fs.existsSync(path.join(candidate, 'index.html'))) return candidate;
  }
  return SIBLING_CELESKETCH_DIST;
}

function resolveCelesketchBundleTags() {
  const distDir = resolveCelesketchDistDir();
  const indexPath = path.join(distDir, 'index.html');
  try {
    const raw = fs.readFileSync(indexPath, 'utf8');
    const scripts = [];
    const styles = [];
    for (const match of raw.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*><\/script>/gi)) {
      const src = match[1].startsWith('/assets/') ? `/celesketch-app${match[1]}` : match[1];
      scripts.push(`<script type="module" crossorigin src="${src}"></script>`);
    }
    for (const match of raw.matchAll(/<link\b[^>]*\brel=["']stylesheet["'][^>]*\bhref=["']([^"']+)["'][^>]*>/gi)) {
      const href = match[1].startsWith('/assets/') ? `/celesketch-app${match[1]}` : match[1];
      styles.push(`<link rel="stylesheet" crossorigin href="${href}">`);
    }
    if (scripts.length) return { scripts, styles };
  } catch {
    // Fall through to directory scan if index.html is unavailable during a rebuild.
  }
  const assetsDir = path.join(distDir, 'assets');
  if (fs.existsSync(assetsDir)) {
    const files = fs.readdirSync(assetsDir);
    const entryJs = files.find(f => /^index-[^/]+\.js$/.test(f));
    const entryCss = files.find(f => /^index-[^/]+\.css$/.test(f));
    return {
      scripts: entryJs ? [`<script type="module" crossorigin src="/celesketch-app/assets/${entryJs}"></script>`] : [],
      styles: entryCss ? [`<link rel="stylesheet" crossorigin href="/celesketch-app/assets/${entryCss}">`] : [],
    };
  }
  return { scripts: [], styles: [] };
}

function safeJsonForHtml(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function sanitizeId(raw, prefix = 'node', used = new Set()) {
  const cleaned = String(raw || '')
    .replace(/[^A-Za-z0-9_.:-]/g, '_')
    .replace(/^_+|_+$/g, '');
  let base = cleaned ? `${prefix ? `${prefix}_` : ''}${cleaned}` : `${prefix || 'node'}_1`;
  if (base.length > 56) {
    let h = 2166136261;
    for (let i = 0; i < base.length; i++) {
      h ^= base.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    base = `${base.slice(0, 47)}_${(h >>> 0).toString(36).slice(0, 7)}`;
  }
  let candidate = base;
  let seq = 2;
  while (used.has(candidate)) {
    candidate = `${base.slice(0, 58)}_${seq++}`;
  }
  used.add(candidate);
  return candidate;
}

function inferComponentType(label, pathStr = '', level = 0) {
  const s = `${label} ${pathStr}`.toLowerCase();
  if (/auth|login|oauth|token|session|verify|permission|鉴权|登录|认证/.test(s)) return { type: 'auth', color: 'theme-4', tier: 'mid' };
  if (/payment|checkout|billing|order|stripe|invoice|支付|结算|订单/.test(s)) return { type: 'payments', color: 'theme-1', tier: 'mid' };
  if (/firewall|security|guard|cors|limit|policy|安全|限流/.test(s)) return { type: 'firewall', color: 'theme-4', tier: 'top' };
  if (/gateway|router|route|proxy|endpoint|ingress|路由|网关/.test(s)) return { type: 'gateway', color: 'theme-1', tier: 'top' };
  if (/cli|bin|cmd|terminal|desktop|命令|入口/.test(s)) return { type: 'desktop-app', color: 'theme-1', tier: 'top' };
  if (/pico|xr|vr|android|mobile|spatial|headset|端侧|移动/.test(s)) return { type: 'mobile-app', color: 'theme-1', tier: 'top' };
  if (/page|screen|dialog|panel|hud|canvas|stage|editor|viewer|dashboard|页面|视图|面板|工作台/.test(s)) {
    return { type: level >= 2 ? 'view' : 'client', color: 'theme-1', tier: 'top' };
  }
  if (/render|ui|web|client|frontend|theme|style|icon|图表|渲染|解说|演示|explainer|story/.test(s)) {
    return { type: level >= 1 ? 'view' : 'client', color: 'theme-1', tier: 'top' };
  }
  if (/search|query|grep|lookup|检索|搜索/.test(s)) return { type: 'search', color: 'theme-3', tier: 'mid' };
  if (/monitor|metric|telemetry|log|trace|audit|review|health|diagnostic|监控|检视|日志|诊断/.test(s)) {
    return { type: 'observability', color: 'theme-4', tier: 'mid' };
  }
  if (/turn|sync|stream|sse|broadcast|pubsub|channel|notification|同步|广播|消息/.test(s)) {
    return { type: 'messaging', color: 'theme-4', tier: 'mid' };
  }
  if (/queue|flow|watch|event|worker|job|task|队列|监听/.test(s)) return { type: 'queue', color: 'theme-4', tier: 'mid' };
  if (/handler|controller|action|webhook|api|rpc|service|server|mcp|backend|服务|接口/.test(s)) {
    return { type: level >= 2 ? 'handler' : 'server', color: 'theme-2', tier: 'mid' };
  }
  if (/projection|algorithm|routing|layout|graph|parse|ast|compiler|diff|delta|validate|分析|算法|解析|投影/.test(s)) {
    return { type: level >= 1 ? 'algorithm' : 'cluster', color: 'theme-2', tier: 'mid' };
  }
  if (/analysis|cluster|core|engine|domain|model|代码分析|架构|核心/.test(s)) {
    return { type: level === 0 ? 'cluster' : 'module', color: 'theme-2', tier: 'mid' };
  }
  if (/migration|db|sql|sqlite|d1|schema|database|数据库/.test(s)) return { type: 'sql-database', color: 'theme-3', tier: 'low' };
  if (/cache|memo|lru|snapshot|缓存/.test(s)) return { type: 'cache', color: 'theme-3', tier: 'low' };
  if (/store|storage|bucket|state|repo|persistence|archive|存储|状态/.test(s)) return { type: 'storage', color: 'theme-3', tier: 'low' };
  if (/fs|file|tree|path|asset|media|bundle|目录|文件/.test(s)) return { type: 'file-system', color: 'theme-3', tier: 'low' };
  if (/git|pr|commit|history|replay|version|历史|回放/.test(s)) return { type: 'git', color: 'theme-4', tier: 'low' };
  if (/cicd|build|deploy|vite|release|pipeline|test|构建|测试/.test(s)) return { type: 'cicd', color: 'theme-5', tier: 'low' };
  if (/tool|script|util|helper|recipe|工具/.test(s)) {
    return { type: level >= 2 ? 'function' : 'compute', color: 'theme-3', tier: 'low' };
  }
  return { type: level >= 2 ? 'code-dependency' : 'module', color: 'theme-2', tier: 'mid' };
}

/**
 * Places N sibling nodes on integer 3D grid coordinates with 2-cell spacing so orthogonal
 * 3D pipes have unobstructed corridors and slightly varied Y elevations give genuine depth.
 */
function spatialPositions(items, { step = 2, layered = false } = {}) {
  const count = items.length;
  if (count <= 0) return [];
  if (!layered) {
    const cols = Math.min(4, Math.max(1, Math.ceil(Math.sqrt(count))));
    const rows = Math.ceil(count / cols);
    const used = new Set();
    return items.map((item, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = Math.round((col - (cols - 1) / 2) * step);
      const z = Math.round((row - (rows - 1) / 2) * step);
      const tierY = item?.tier === 'top' ? 1 : item?.tier === 'low' ? -1 : 0;
      const y = count >= 4 ? tierY : 0;
      let pos = [x, y, z];
      let bump = 1;
      while (used.has(pos.join(','))) {
        pos = [x + bump * step, y, z];
        bump++;
      }
      used.add(pos.join(','));
      return pos;
    });
  }

  const topTier = [];
  const midTier = [];
  const lowTier = [];
  items.forEach((item, index) => {
    const entry = { item, index };
    if (item.tier === 'top') topTier.push(entry);
    else if (item.tier === 'low') lowTier.push(entry);
    else midTier.push(entry);
  });
  if (!topTier.length && !lowTier.length && midTier.length > 3) {
    topTier.push(midTier.shift());
    lowTier.push(midTier.pop());
  }

  const coords = new Array(count);
  const placeBand = (band, y, zBase) => {
    if (!band.length) return;
    const maxCols = 5;
    const rows = Math.ceil(band.length / maxCols);
    band.forEach((entry, idx) => {
      const row = Math.floor(idx / maxCols);
      const colsInRow = row === rows - 1 ? band.length - row * maxCols : maxCols;
      const col = idx % maxCols;
      const x = Math.round((col - (colsInRow - 1) / 2) * step);
      const z = zBase + row * step;
      coords[entry.index] = [x, y, z];
    });
  };
  placeBand(topTier, 1, -3);
  placeBand(midTier, 0, 0);
  placeBand(lowTier, -1, 3);
  return coords;
}

function trafficForWeight(weight) {
  return {
    thickness: weight >= 14 ? 'high' : weight >= 4 ? 'medium' : 'low',
    frequency: weight >= 10 ? 'high' : weight >= 3 ? 'medium' : 'low',
    speed: weight >= 12 ? 'high' : 'medium',
  };
}

function inferModuleOfFile(filePath, fileModules) {
  if (fileModules && typeof fileModules[filePath] === 'string') return fileModules[filePath];
  const normalized = String(filePath || '').replaceAll('\\', '/');
  const parts = normalized.split('/').filter(Boolean);
  if (parts.length <= 1) return '(root)';
  if ((parts[0] === 'src' || parts[0] === 'packages' || parts[0] === 'apps') && parts.length >= 3) {
    return `${parts[0]}/${parts[1]}`;
  }
  return parts[0];
}

/**
 * Projects incremental-graph's live CodeGraph + functional architecture into a standard
 * recursive Celesketch document (formatVersion: 1) consumed identically by Web, Android, and PICO.
 */
export function buildCelesketchDiagram(atlasModel, {
  features = [],
  architecture = null,
  projectName = 'Workspace',
} = {}) {
  const graph = atlasModel?.graph || {};
  const facts = atlasModel?.facts || {};
  const rawModules = Array.isArray(graph.modules) ? graph.modules : [];
  const explicitModuleEdges = Array.isArray(graph.moduleEdges) ? graph.moduleEdges : [];
  const fileModules = graph.fileModules && typeof graph.fileModules === 'object' ? graph.fileModules : {};
  const imports = Array.isArray(facts.imports) ? facts.imports : [];
  const files = Array.isArray(facts.files) ? facts.files : [];
  const functions = Array.isArray(facts.functions) ? facts.functions : [];
  const archComponents = Array.isArray(architecture?.components) ? architecture.components : [];
  const archConnections = Array.isArray(architecture?.connections) ? architecture.connections : [];

  const usedIds = new Set();
  const components = [];
  const connections = [];

  // Aggregate file metadata (LOC, exported functions, fan-in, fan-out) and real import edges.
  const fileMetaByPath = new Map();
  for (const f of files) {
    if (!f?.path) continue;
    const modId = inferModuleOfFile(f.path, fileModules);
    fileMetaByPath.set(f.path, {
      path: f.path,
      loc: Number(f.loc) || 0,
      moduleId: modId,
      fanIn: 0,
      fanOut: 0,
      fnNames: [],
    });
  }
  for (const fn of functions) {
    if (!fn?.file || !fn?.name) continue;
    let meta = fileMetaByPath.get(fn.file);
    if (!meta) {
      meta = {
        path: fn.file,
        loc: 0,
        moduleId: inferModuleOfFile(fn.file, fileModules),
        fanIn: 0,
        fanOut: 0,
        fnNames: [],
      };
      fileMetaByPath.set(fn.file, meta);
    }
    if (fn.exported || meta.fnNames.length < 4) meta.fnNames.push(fn.name);
  }

  const fileEdgeWeights = new Map();
  const moduleEdgeWeights = new Map();
  const addWeightedEdge = (map, from, to, amount = 1) => {
    if (!from || !to || from === to) return;
    const key = `${from}\0${to}`;
    map.set(key, (map.get(key) || 0) + amount);
  };

  for (const imp of imports) {
    const fromFile = imp?.from;
    const toFile = imp?.to;
    if (!fromFile || !toFile || fromFile === toFile) continue;
    if (!fileMetaByPath.has(fromFile)) {
      fileMetaByPath.set(fromFile, {
        path: fromFile,
        loc: 0,
        moduleId: inferModuleOfFile(fromFile, fileModules),
        fanIn: 0,
        fanOut: 0,
        fnNames: [],
      });
    }
    if (!fileMetaByPath.has(toFile)) {
      fileMetaByPath.set(toFile, {
        path: toFile,
        loc: 0,
        moduleId: inferModuleOfFile(toFile, fileModules),
        fanIn: 0,
        fanOut: 0,
        fnNames: [],
      });
    }
    fileMetaByPath.get(fromFile).fanOut++;
    fileMetaByPath.get(toFile).fanIn++;
    addWeightedEdge(fileEdgeWeights, fromFile, toFile, 1);
    const fromMod = inferModuleOfFile(fromFile, fileModules);
    const toMod = inferModuleOfFile(toFile, fileModules);
    addWeightedEdge(moduleEdgeWeights, fromMod, toMod, 1);
  }

  for (const edge of explicitModuleEdges) {
    const w = Number(edge?.weight || edge?.count || 1) || 1;
    if (edge?.from && edge?.to && edge.from !== edge.to) {
      const key = `${edge.from}\0${edge.to}`;
      if (!moduleEdgeWeights.has(key)) moduleEdgeWeights.set(key, w);
    }
  }

  // Synthesize modules list if graph.modules was omitted.
  const modulesById = new Map();
  for (const mod of rawModules) {
    if (!mod?.id) continue;
    modulesById.set(mod.id, {
      id: mod.id,
      label: mod.label || mod.id,
      path: mod.path || mod.id,
      files: Number(mod.files) || 0,
      loc: Number(mod.loc) || 0,
      fanIn: Number(mod.fanIn) || 0,
      fanOut: Number(mod.fanOut) || 0,
    });
  }
  for (const meta of fileMetaByPath.values()) {
    if (!modulesById.has(meta.moduleId)) {
      modulesById.set(meta.moduleId, {
        id: meta.moduleId,
        label: meta.moduleId,
        path: meta.moduleId,
        files: 0,
        loc: 0,
        fanIn: 0,
        fanOut: 0,
      });
    }
    const m = modulesById.get(meta.moduleId);
    m.files = Math.max(m.files, 1);
  }
  const modules = [...modulesById.values()];
  const filesByModule = new Map();
  for (const meta of fileMetaByPath.values()) {
    if (!filesByModule.has(meta.moduleId)) filesByModule.set(meta.moduleId, []);
    filesByModule.get(meta.moduleId).push(meta);
  }

  const hasDomains = archComponents.length > 0;
  const topDomainByModule = new Map();
  const moduleComponentByModId = new Map();
  const fileComponentByPath = new Map();
  const topDomainComponentIds = new Set();

  if (hasDomains) {
    // Level 0: Functional architecture domains
    const domainDescriptors = archComponents.map(c => {
      const cid = sanitizeId(c.id, '', usedIds);
      const name = String(c.label || c.name || c.id).trim().slice(0, 120) || cid;
      const info = inferComponentType(name, `${c.type || ''} ${c.id || ''}`, 0);
      return {
        rawId: c.id,
        cid,
        name,
        ...info,
      };
    });
    const rawDomainToCid = new Map(domainDescriptors.map(d => [d.rawId, d.cid]));
    const domainCoords = spatialPositions(domainDescriptors, { step: 2, layered: true });
    domainDescriptors.forEach((d, idx) => {
      topDomainComponentIds.add(d.cid);
      components.push({
        id: d.cid,
        parent: null,
        type: d.type,
        name: d.name,
        color: d.color,
        position: domainCoords[idx],
      });
    });

    // Map modules to their owning functional domain
    const featureByLabel = new Map(archComponents.map(c => [c.label, rawDomainToCid.get(c.id)]));
    const modulesByDomain = new Map();
    for (const mod of modules) {
      let domainCid = null;
      const modPath = String(mod.path || mod.id || '').replaceAll('\\', '/');
      for (const feat of features) {
        const prefixes = Array.isArray(feat.paths) ? feat.paths : [];
        if (prefixes.some(prefix => {
          const clean = String(prefix || '').replaceAll('\\', '/').replace(/\/+$/, '');
          return clean && (modPath === clean || modPath.startsWith(clean + '/') || clean.startsWith(modPath + '/'));
        })) {
          domainCid = featureByLabel.get(feat.name) || featureByLabel.get(feat.label) || null;
          if (!domainCid) {
            const match = archComponents.find(c =>
              (feat.id && String(c.id).includes(feat.id)) || c.label === feat.name || c.label === feat.label,
            );
            domainCid = match ? rawDomainToCid.get(match.id) : null;
          }
          if (domainCid) break;
        }
      }
      if (!domainCid && domainDescriptors.length > 0) {
        // Heuristic fallback by matching module tokens to domain labels/ids
        const lowerMod = `${mod.label} ${modPath}`.toLowerCase();
        const best = domainDescriptors.find(d =>
          lowerMod.includes(d.rawId.toLowerCase()) || d.name.toLowerCase().includes(modPath.split('/')[0]?.toLowerCase() || ''),
        );
        domainCid = (best || domainDescriptors[0]).cid;
      }
      if (!domainCid) continue;
      topDomainByModule.set(mod.id, domainCid);
      if (!modulesByDomain.has(domainCid)) modulesByDomain.set(domainCid, []);
      modulesByDomain.get(domainCid).push(mod);
    }

    // Level 1: Modules inside each domain (and if a domain only has 1 module with files, still expose clean drill-down)
    for (const [domainCid, domainMods] of modulesByDomain.entries()) {
      const sortedMods = [...domainMods]
        .sort((a, b) => {
          const scoreA = (a.fanIn || 0) + (a.fanOut || 0) + (filesByModule.get(a.id)?.length || a.files || 0) * 0.25;
          const scoreB = (b.fanIn || 0) + (b.fanOut || 0) + (filesByModule.get(b.id)?.length || b.files || 0) * 0.25;
          return (scoreB - scoreA) || String(a.id).localeCompare(String(b.id));
        })
        .slice(0, 14);

      const modItems = sortedMods.map(mod => {
        const cid = sanitizeId(mod.id, 'mod', usedIds);
        const info = inferComponentType(mod.label || mod.id, mod.path || mod.id, 1);
        return {
          mod,
          cid,
          name: String(mod.label || mod.id).trim().slice(0, 120) || cid,
          ...info,
        };
      });
      const modPositions = spatialPositions(modItems, { step: 2, layered: modItems.length >= 5 });
      modItems.forEach((item, idx) => {
        moduleComponentByModId.set(item.mod.id, item.cid);
        components.push({
          id: item.cid,
          parent: domainCid,
          type: item.type,
          name: item.name,
          color: item.color,
          position: modPositions[idx],
        });
      });
    }
  } else {
    // No functional features configured: Level 0 directly shows top code modules!
    const sortedMods = [...modules]
      .sort((a, b) => {
        const scoreA = (a.fanIn || 0) + (a.fanOut || 0) + (filesByModule.get(a.id)?.length || a.files || 0) * 0.25;
        const scoreB = (b.fanIn || 0) + (b.fanOut || 0) + (filesByModule.get(b.id)?.length || b.files || 0) * 0.25;
        return (scoreB - scoreA) || String(a.id).localeCompare(String(b.id));
      })
      .slice(0, 16);

    const modItems = sortedMods.map(mod => {
      const cid = sanitizeId(mod.id, 'mod', usedIds);
      const info = inferComponentType(mod.label || mod.id, mod.path || mod.id, 0);
      return {
        mod,
        cid,
        name: String(mod.label || mod.id).trim().slice(0, 120) || cid,
        ...info,
      };
    });
    const modPositions = spatialPositions(modItems, { step: 2, layered: true });
    modItems.forEach((item, idx) => {
      moduleComponentByModId.set(item.mod.id, item.cid);
      topDomainByModule.set(item.mod.id, item.cid);
      topDomainComponentIds.add(item.cid);
      components.push({
        id: item.cid,
        parent: null,
        type: item.type,
        name: item.name,
        color: item.color,
        position: modPositions[idx],
      });
    });
  }

  // Level 2 (or Level 1 when no domains): Key source files inside each rendered module for deep drill-down!
  for (const [modId, modCid] of moduleComponentByModId.entries()) {
    const modFiles = filesByModule.get(modId) || [];
    if (modFiles.length === 0) continue;
    const topFiles = [...modFiles]
      .sort((a, b) => {
        const scoreA = (a.fanIn * 2) + a.fanOut + a.fnNames.length * 0.5;
        const scoreB = (b.fanIn * 2) + b.fanOut + b.fnNames.length * 0.5;
        return (scoreB - scoreA) || a.path.localeCompare(b.path);
      })
      .slice(0, 8);

    const fileItems = topFiles.map(f => {
      const baseName = path.posix.basename(f.path.replaceAll('\\', '/'));
      const cid = sanitizeId(f.path, 'file', usedIds);
      const info = inferComponentType(baseName, f.path, 2);
      return {
        file: f,
        cid,
        name: baseName.slice(0, 120) || cid,
        ...info,
      };
    });
    const filePositions = spatialPositions(fileItems, { step: 2, layered: fileItems.length >= 5 });
    fileItems.forEach((item, idx) => {
      fileComponentByPath.set(item.file.path, item.cid);
      components.push({
        id: item.cid,
        parent: modCid,
        type: item.type,
        name: item.name,
        color: item.color,
        position: filePositions[idx],
      });
    });
  }

  // Build connections at the finest available resolution so Celesketch & PICO's `projectWorld`
  // cleanly projects summary pipes onto parent modules & top-level domains without duplicating pipes!
  const seenDirectedPairs = new Set();
  const coveredTopDomainPairs = new Set();
  const coveredModulePairs = new Set();

  const addConnection = (fromCid, toCid, label, weight, prefix = 'conn') => {
    if (!fromCid || !toCid || fromCid === toCid) return false;
    const pairKey = `${fromCid}->${toCid}`;
    if (seenDirectedPairs.has(pairKey)) return false;
    seenDirectedPairs.add(pairKey);
    const id = sanitizeId(`${connections.length + 1}`, prefix, usedIds);
    connections.push({
      id,
      name: String(label || 'imports').trim().slice(0, 120) || 'imports',
      direction: 'forward',
      from: { componentId: fromCid },
      to: { componentId: toCid },
      traffic: trafficForWeight(weight),
    });
    return true;
  };

  // 1) Intra-module file-to-file connections (visible when drilling inside a module)
  const sortedFileEdges = [...fileEdgeWeights.entries()].sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]));
  for (const [key, weight] of sortedFileEdges) {
    const [fromPath, toPath] = key.split('\0');
    const fromCid = fileComponentByPath.get(fromPath);
    const toCid = fileComponentByPath.get(toPath);
    if (!fromCid || !toCid) continue;
    const fromMod = inferModuleOfFile(fromPath, fileModules);
    const toMod = inferModuleOfFile(toPath, fileModules);
    if (fromMod === toMod) {
      addConnection(fromCid, toCid, weight > 1 ? `${weight} imports` : 'imports', weight, 'fconn');
    }
  }

  // 2) Module-to-module connections (visible inside domains AND automatically projected onto top-level domains!)
  const sortedModuleEdges = [...moduleEdgeWeights.entries()].sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]));
  for (const [key, weight] of sortedModuleEdges) {
    const [fromMod, toMod] = key.split('\0');
    const fromModCid = moduleComponentByModId.get(fromMod);
    const toModCid = moduleComponentByModId.get(toMod);
    if (fromModCid && toModCid && fromModCid !== toModCid) {
      if (addConnection(fromModCid, toModCid, `${weight} imports`, weight, 'mconn')) {
        coveredModulePairs.add(`${fromMod}->${toMod}`);
        const domA = topDomainByModule.get(fromMod);
        const domB = topDomainByModule.get(toMod);
        if (domA && domB && domA !== domB) {
          coveredTopDomainPairs.add(`${domA}->${domB}`);
        }
      }
    }
  }

  // 3) Top-level architecture connections that aren't already projected by child module edges
  const rawArchIdToCid = new Map();
  if (hasDomains) {
    // Re-resolve raw architecture ids to sanitized component ids
    archComponents.forEach((c, index) => {
      const comp = components[index];
      if (comp && comp.parent === null) rawArchIdToCid.set(c.id, comp.id);
    });
  }
  for (const edge of archConnections) {
    const fromCid = rawArchIdToCid.get(edge.from) || (topDomainComponentIds.has(edge.from) ? edge.from : null);
    const toCid = rawArchIdToCid.get(edge.to) || (topDomainComponentIds.has(edge.to) ? edge.to : null);
    if (!fromCid || !toCid || fromCid === toCid) continue;
    if (coveredTopDomainPairs.has(`${fromCid}->${toCid}`)) continue;
    const weight = parseInt(String(edge.label || '').match(/\d+/)?.[0] || '2', 10) || 2;
    addConnection(fromCid, toCid, edge.label || 'depends on', weight, 'aconn');
  }

  const topCount = components.filter(c => c.parent === null).length;
  const document = {
    formatVersion: 1,
    name: String(projectName || 'Workspace').trim().slice(0, 120) || 'Workspace',
    description: `${topCount} 顶层模块域 · ${components.length} 空间节点 · ${connections.length} 依赖管道`,
    theme: 'celesketch',
    components,
    connections,
  };

  return {
    schema_version: 1,
    diagram_type: 'celesketch-3d',
    meta: {
      title: '空间架构工作台 3D (Celesketch)',
      projectName: document.name,
      componentCount: components.length,
      connectionCount: connections.length,
    },
    document,
  };
}

export async function buildCelesketch3dHtml(diagram, { mode = 'workspace', projectId = 'workspace' } = {}) {
  const { scripts, styles } = resolveCelesketchBundleTags();
  const bootstrap = {
    mode,
    projectId,
    embedded: true,
  };
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${diagram?.meta?.title || 'Celesketch 3D'}</title>
<meta name="theme-color" content="#050504">
<link rel="icon" href="/celesketch-app/icon.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/inter-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/jetbrains-mono-latin.woff2" as="font" type="font/woff2" crossorigin>
${styles.join('\n')}
</head>
<body>
<div id="root"></div>
<script>
window.__CELESKETCH_BOOTSTRAP__ = ${safeJsonForHtml(bootstrap)};
window.__CELESKETCH_DATA__ = ${safeJsonForHtml(diagram)};
</script>
${scripts.join('\n')}
</body>
</html>`;
}
