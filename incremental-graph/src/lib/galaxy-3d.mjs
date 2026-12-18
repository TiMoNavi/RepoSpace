import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { threeJs } from '../../vendor/archify/modules/code-analysis/overlay/atlas.mjs';

const CLIENT_CSS_URL = new URL('../../frontends/web/views/galaxy-3d-client.css', import.meta.url);
const CLIENT_JS_URL = new URL('../../frontends/web/views/galaxy-3d-client.js', import.meta.url);

let cachedCss = null;
let cachedJs = null;
function clientCss() {
  if (cachedCss === null) cachedCss = fs.readFileSync(CLIENT_CSS_URL, 'utf8');
  return cachedCss;
}
function clientJs() {
  if (cachedJs === null) cachedJs = fs.readFileSync(CLIENT_JS_URL, 'utf8');
  return cachedJs;
}

function seededFloat(seed) {
  const digest = createHash('sha256').update(String(seed)).digest();
  return digest.readUInt32BE(0) / 0xffffffff;
}

const GALAXY_COLORS = [
  '#38c8ff',
  '#ffb347',
  '#5ee6b5',
  '#b388ff',
  '#c6e65a',
  '#ff7eb6',
  '#4d8dff',
  '#ff8a65',
];

const SHIP_PALETTE = [
  { name: 'Claude-01', color: '#38bdf8', speed: 0.14 },
  { name: 'Codex-02', color: '#a78bfa', speed: 0.12 },
  { name: 'Gemini-03', color: '#34d399', speed: 0.13 },
  { name: 'Cursor-04', color: '#22d3ee', speed: 0.11 },
  { name: 'Aider-05', color: '#818cf8', speed: 0.15 },
];

function safeJsonForHtml(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

const CELESTIAL_SLOTS = [
  { lat: 16, lon: -16 },
  { lat: 20, lon: 48 },
  { lat: -24, lon: 18 },
  { lat: -26, lon: -58 },
  { lat: 44, lon: 132 },
  { lat: -10, lon: 120 },
  { lat: -36, lon: -144 },
  { lat: 46, lon: -112 },
];

function fibonacciLatLon(index, total) {
  if (index < CELESTIAL_SLOTS.length) return CELESTIAL_SLOTS[index];
  if (total <= 1) return { lat: 14, lon: 0 };
  const y = 1 - ((index + 0.5) / total) * 1.56 - 0.11; // keep away from extreme poles (-68..+68 deg)
  const clampedY = Math.max(-0.84, Math.min(0.84, y));
  const lat = Math.round((Math.asin(clampedY) * 180) / Math.PI);
  const golden = Math.PI * (3 - Math.sqrt(5));
  const theta = index * golden * 2.15 - Math.PI * 0.4;
  let lon = Math.round((((theta * 180) / Math.PI) % 360));
  if (lon > 180) lon -= 360;
  if (lon < -180) lon += 360;
  return { lat, lon };
}

function findCyclesAndHubs(filesMap, resolvedImports) {
  const outAdj = new Map();
  const inDegree = new Map();
  const outDegree = new Map();
  for (const file of filesMap.keys()) {
    outAdj.set(file, new Set());
    inDegree.set(file, 0);
    outDegree.set(file, 0);
  }
  for (const edge of resolvedImports) {
    if (!edge.to || edge.from === edge.to || !outAdj.has(edge.from) || !outAdj.has(edge.to)) continue;
    if (!outAdj.get(edge.from).has(edge.to)) {
      outAdj.get(edge.from).add(edge.to);
      outDegree.set(edge.from, (outDegree.get(edge.from) || 0) + 1);
      inDegree.set(edge.to, (inDegree.get(edge.to) || 0) + 1);
    }
  }

  const cycleEdges = [];
  const cycleNodes = new Set();
  // Detect 2-cycles & short 3-cycles deterministically
  for (const [a, targets] of outAdj) {
    for (const b of targets) {
      if (a < b && outAdj.get(b)?.has(a)) {
        cycleEdges.push({ from: a, to: b, label: '双向循环依赖' });
        cycleNodes.add(a);
        cycleNodes.add(b);
      } else {
        for (const c of outAdj.get(b) || []) {
          if (c !== a && outAdj.get(c)?.has(a) && a < b && a < c) {
            cycleEdges.push({ from: c, to: a, label: '三角循环依赖' });
            cycleNodes.add(a);
            cycleNodes.add(b);
            cycleNodes.add(c);
          }
        }
      }
    }
  }

  return { outAdj, inDegree, outDegree, cycleEdges, cycleNodes };
}

function resolveImportTarget(imp, filesSet) {
  if (imp.resolved && filesSet.has(imp.resolved)) return imp.resolved;
  if (!imp.specifier || !imp.specifier.startsWith('.')) return null;
  const dir = path.posix.dirname(imp.from);
  const raw = path.posix.normalize(path.posix.join(dir, imp.specifier));
  const candidates = [
    raw,
    raw + '.ts',
    raw + '.tsx',
    raw + '.js',
    raw + '.jsx',
    raw + '.mjs',
    raw + '.cjs',
    raw + '/index.ts',
    raw + '/index.tsx',
    raw + '/index.js',
    raw + '/index.mjs',
  ];
  if (/\.(?:js|mjs|cjs)$/.test(raw)) {
    const stem = raw.replace(/\.(?:js|mjs|cjs)$/, '');
    candidates.push(stem + '.ts', stem + '.tsx', stem + '.mjs', stem + '.js');
  }
  return candidates.find(candidate => filesSet.has(candidate)) || null;
}

function slugKey(text) {
  return String(text || 'domain')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '') || createHash('sha1').update(String(text)).digest('hex').slice(0, 6);
}

function pickTopBackboneLinks(weightMap, nodeIds, maxLinks = 6) {
  const entries = [...weightMap.entries()]
    .map(([key, weight]) => {
      const [a, b] = key.split('|');
      return { a, b, weight };
    })
    .sort((x, y) => (y.weight - x.weight) || x.a.localeCompare(y.a) || x.b.localeCompare(y.b));

  if (entries.length <= maxLinks) {
    return entries.map(e => [e.a, e.b]);
  }

  // Maximum-weight spanning forest first so clusters stay connected cleanly, then top remaining links up to maxLinks
  const parent = new Map(nodeIds.map(id => [id, id]));
  const find = x => {
    let cur = x;
    while (parent.get(cur) !== cur) cur = parent.get(cur);
    return cur;
  };
  const chosen = [];
  const chosenKeys = new Set();
  for (const e of entries) {
    if (chosen.length >= maxLinks) break;
    if (!parent.has(e.a)) parent.set(e.a, e.a);
    if (!parent.has(e.b)) parent.set(e.b, e.b);
    const ra = find(e.a);
    const rb = find(e.b);
    if (ra !== rb) {
      parent.set(ra, rb);
      chosen.push([e.a, e.b]);
      chosenKeys.add(`${e.a}|${e.b}`);
    }
  }
  for (const e of entries) {
    if (chosen.length >= maxLinks) break;
    const k = `${e.a}|${e.b}`;
    if (!chosenKeys.has(k)) {
      chosen.push([e.a, e.b]);
      chosenKeys.add(k);
    }
  }
  return chosen;
}

/**
 * Build a deterministic, serializable Galaxy 3D diagram JSON from CodeGraph.atlasInput() + optional flow/features/turn context.
 */
export function buildGalaxyDiagram(atlasModel, options = {}) {
  const graph = atlasModel?.graph || { modules: [], edges: [], fileModules: {} };
  const facts = atlasModel?.facts || { files: [], imports: [], functions: [] };
  const rawFeatures = Array.isArray(options.features) ? options.features : [];
  const features = rawFeatures.map((f, idx) => ({
    ...f,
    id: f.id || `${idx}-${slugKey(f.label || (f.paths && f.paths[0]) || idx)}`,
    label: f.label || f.id || `星系域 ${idx + 1}`,
    paths: Array.isArray(f.paths) ? f.paths : [],
  }));
  const flow = options.flow || null;
  const projectName = options.projectName || '当前代码库';
  const recentChanges = Array.isArray(options.recentChanges) ? options.recentChanges : [];
  const activeTurn = options.turn || null;

  const fileModules = graph.fileModules || {};
  const filesMap = new Map();
  for (const file of facts.files || []) {
    filesMap.set(file.path, {
      path: file.path,
      loc: Number(file.loc) || 1,
      moduleId: fileModules[file.path] || path.posix.dirname(file.path) || 'root',
      dirPath: path.posix.dirname(file.path) === '.' ? '' : path.posix.dirname(file.path),
      functions: [],
    });
  }
  for (const fn of facts.functions || []) {
    const entry = filesMap.get(fn.file);
    if (entry && !fn.nesting) entry.functions.push(fn.name);
  }

  const filesSet = new Set(filesMap.keys());
  const resolvedImports = (facts.imports || []).map(imp => ({
    from: imp.from,
    specifier: imp.specifier,
    to: resolveImportTarget(imp, filesSet),
    bindings: Array.isArray(imp.bindings) ? imp.bindings : [],
  }));

  const { outAdj, inDegree, outDegree, cycleEdges, cycleNodes } = findCyclesAndHubs(filesMap, resolvedImports);
  const fileScore = fEntry =>
    (inDegree.get(fEntry.path) || 0) * 3 +
    (outDegree.get(fEntry.path) || 0) * 2 +
    Math.min(fEntry.loc / 40, 6) +
    Math.min(fEntry.functions.length * 0.4, 3);

  // Classify files into balanced top-level elliptical galaxies (5~8 domains like Nebula 3d.html)
  const classifyFileGalaxy = fileEntry => {
    const relPath = fileEntry.path;
    const modId = fileEntry.moduleId;
    const matched = features.find(f =>
      f.paths.some(p => relPath === p || relPath.startsWith(p + '/') || modId === p || modId.startsWith(p + '/'))
    );
    if (matched) {
      return {
        id: 'gal-' + matched.id,
        name: matched.label,
        stripPrefixes: matched.paths,
        order: features.indexOf(matched),
      };
    }
    const parts = relPath.split('/').filter(Boolean);
    if (parts.length >= 3 && ['src', 'lib', 'packages', 'modules', 'vendor', 'apps'].includes(parts[0])) {
      const key = parts.slice(0, 2).join('/');
      return {
        id: 'gal-' + slugKey(key),
        name: `${parts[1]} 星系`,
        stripPrefixes: [key],
        order: 100,
      };
    }
    const top = parts.length > 1 ? parts[0] : 'core';
    return {
      id: 'gal-' + slugKey(top),
      name: `${top} 星系`,
      stripPrefixes: parts.length > 1 ? [top] : [],
      order: 200,
    };
  };

  const rawBuckets = new Map();
  for (const fileEntry of filesMap.values()) {
    const gal = classifyFileGalaxy(fileEntry);
    if (!rawBuckets.has(gal.id)) {
      rawBuckets.set(gal.id, {
        id: gal.id,
        name: gal.name,
        stripPrefixes: gal.stripPrefixes,
        order: gal.order,
        files: [],
        totalLoc: 0,
      });
    }
    const bucket = rawBuckets.get(gal.id);
    bucket.files.push(fileEntry);
    bucket.totalLoc += fileEntry.loc;
  }

  // Auto-split oversized catch-all galaxy (> 48% of repo & >= 40 files) when total galaxies < 6 so L1 looks balanced
  const expandedBuckets = [];
  const totalRepoFiles = Math.max(1, filesMap.size);
  for (const bucket of rawBuckets.values()) {
    if (rawBuckets.size < 7 && bucket.files.length >= 45 && bucket.files.length / totalRepoFiles > 0.45) {
      const subDomainMap = new Map();
      for (const f of bucket.files) {
        let rel = f.dirPath;
        for (const pre of bucket.stripPrefixes) {
          if (rel === pre) { rel = ''; break; }
          if (rel.startsWith(pre + '/')) { rel = rel.slice(pre.length + 1); break; }
        }
        const segs = rel.split('/').filter(Boolean);
        // Skip single shared umbrella segment (e.g. modules/code-analysis -> split into code-analysis/<sub-domain>)
        const subKey = segs.length >= 2 ? `${segs[0]}/${segs[1]}` : (segs[0] || 'core');
        if (!subDomainMap.has(subKey)) subDomainMap.set(subKey, []);
        subDomainMap.get(subKey).push(f);
      }
      if (subDomainMap.size >= 3) {
        // Partition sub-domains into 2~3 balanced sibling galaxies (e.g. 分析提取 / 规则与图谱 / 视图与测试)
        const testFiles = [];
        const coreFiles = [];
        for (const [k, list] of subDomainMap.entries()) {
          if (/(^|\/)test(s)?($|\/)/i.test(k)) testFiles.push(...list);
          else coreFiles.push(...list);
        }
        if (testFiles.length >= 12 && coreFiles.length >= 12) {
          expandedBuckets.push({
            id: bucket.id,
            name: bucket.name,
            stripPrefixes: bucket.stripPrefixes,
            order: bucket.order,
            files: coreFiles,
            totalLoc: coreFiles.reduce((s, x) => s + x.loc, 0),
          });
          expandedBuckets.push({
            id: `${bucket.id}-verify`,
            name: `${bucket.name}·验证域`,
            stripPrefixes: bucket.stripPrefixes,
            order: bucket.order + 0.5,
            files: testFiles,
            totalLoc: testFiles.reduce((s, x) => s + x.loc, 0),
          });
          continue;
        }
      }
    }
    expandedBuckets.push(bucket);
  }

  const sortedGalaxies = expandedBuckets
    .sort((a, b) => (b.files.length - a.files.length) || (a.order - b.order) || a.id.localeCompare(b.id))
    .slice(0, 8);
  // Merge any tiny tail (> 8th galaxy) into the last galaxy so L1 remains crisp (max 8 galaxies)
  if (expandedBuckets.length > 8) {
    const tail = expandedBuckets.slice(8);
    const last = sortedGalaxies[sortedGalaxies.length - 1];
    for (const tb of tail) {
      last.files.push(...tb.files);
      last.totalLoc += tb.totalLoc;
    }
  }

  const maxFilesInGalaxy = Math.max(1, ...sortedGalaxies.map(g => g.files.length));
  const fileToSystemId = new Map();
  const systemToChainIds = new Map(); // sysId -> [galId, topSubId, childSubId, ..., sysId]
  const allSystems = [];

  // Pick at most 1 blackhole candidate if there is a genuine cycle
  let blackholeFile = null;
  if (cycleNodes.size > 0) {
    blackholeFile = [...cycleNodes].sort((a, b) => {
      const degA = (inDegree.get(a) || 0) + (outDegree.get(a) || 0);
      const degB = (inDegree.get(b) || 0) + (outDegree.get(b) || 0);
      return (degB - degA) || a.localeCompare(b);
    })[0];
  }

  // Check if flow references any missing planned file -> turn into a Holographic Ghost Star
  const missingFlowFiles = [];
  if (flow && Array.isArray(flow.participants)) {
    for (const p of flow.participants) {
      if (p.sourceFile && !filesMap.has(p.sourceFile)) {
        missingFlowFiles.push({ path: p.sourceFile, label: p.label || path.posix.basename(p.sourceFile) });
      }
    }
  }

  const createStarSystemDef = (fEntry, sIdx, siblingCount, overflowFiles, galaxyId, chainIds) => {
    const isBlackhole = blackholeFile === fEntry.path;
    const rawSysId = 'sys-' + createHash('sha1').update(fEntry.path).digest('hex').slice(0, 10);
    const sysId = isBlackhole ? 'sys-blackhole' : rawSysId;
    fileToSystemId.set(fEntry.path, sysId);

    const angle = (sIdx / Math.max(1, siblingCount)) * Math.PI * 2 + seededFloat(fEntry.path) * 0.9;
    const radius = 0.075 + (sIdx % 3) * 0.042 + seededFloat(fEntry.path + ':r') * 0.025;
    const dx = Number((Math.cos(angle) * radius).toFixed(3));
    const dy = Number((Math.sin(angle) * radius).toFixed(3));
    const dr = Number(((seededFloat(fEntry.path + ':dr') - 0.5) * 0.92).toFixed(2));
    const baseName = path.posix.basename(fEntry.path);
    const stemName = baseName.replace(/\.[^.]+$/, '');

    const companions = sIdx === 0 ? overflowFiles.slice(0, 3).map(of => path.posix.basename(of.path)) : [];
    for (const ofFile of (sIdx === 0 ? overflowFiles : [])) {
      fileToSystemId.set(ofFile.path, sysId);
    }
    const fnPlanets = fEntry.functions.slice(0, Math.max(1, 4 - companions.length)).map(fn => fn + '()');
    const planets = [...companions, ...fnPlanets];
    if (planets.length === 0) {
      planets.push(baseName);
    }

    const planetLinks = [];
    for (let i = 0; i + 1 < Math.min(planets.length, 4); i++) {
      planetLinks.push([i, i + 1]);
    }

    const deg = (inDegree.get(fEntry.path) || 0) + (outDegree.get(fEntry.path) || 0);
    const size = Number(Math.min(0.56, Math.max(0.34, 0.34 + Math.log10(fEntry.loc + 10) * 0.075 + Math.min(deg, 10) * 0.012)).toFixed(2));

    const sysDef = {
      id: sysId,
      name: stemName === 'index' ? `${path.posix.basename(path.posix.dirname(fEntry.path)) || 'root'}/index` : stemName,
      dx,
      dy,
      dr,
      size,
      star: fEntry.path,
      planets,
      planetLinks,
      skills: [
        `${fEntry.loc} 行代码`,
        `入度 ${inDegree.get(fEntry.path) || 0} / 出度 ${outDegree.get(fEntry.path) || 0}`,
      ],
      ...(isBlackhole ? { isBlackhole: true } : {}),
    };
    systemToChainIds.set(sysId, [...chainIds, sysId]);
    allSystems.push({ sysDef, fileEntry: fEntry, galaxyId });
    return sysDef;
  };

  // Build recursive directory/prefix star cluster hierarchy: Galaxy -> Cluster -> Sub-cluster -> ... -> Star Systems
  const MAX_CLUSTER_DEPTH = 3;
  const buildRecursiveClusterTree = (files, stripPrefixes, galaxyId) => {
    // Compute clean relative segments inside this galaxy
    const items = files.map(f => {
      let rel = f.dirPath;
      for (const pre of stripPrefixes) {
        if (rel === pre) { rel = ''; break; }
        if (rel.startsWith(pre + '/')) { rel = rel.slice(pre.length + 1); break; }
      }
      const segs = rel.split('/').filter(Boolean);
      return { file: f, segs };
    });

    // Strip single-child common root directory so L2 doesn't wrap the whole galaxy in 1 redundant folder
    while (items.length > 0 && items.every(it => it.segs.length > 0 && it.segs[0] === items[0].segs[0])) {
      for (const it of items) it.segs = it.segs.slice(1);
    }

    const subdivideNode = (nodeItems, label, keyPath, depth, siblingIdx, siblingTotal, chainAncestors) => {
      const grpId = 'grp-' + createHash('sha1').update(`${galaxyId}:${keyPath}:${depth}`).digest('hex').slice(0, 9);
      const nextChain = [...chainAncestors, grpId];

      // Collapse single-child intermediate directory chains (e.g. a/b/c -> "a/b/c")
      let curItems = nodeItems;
      let curLabel = label;
      while (
        curItems.length > 0 &&
        curItems.every(it => it.segs.length > 0 && it.segs[0] === curItems[0].segs[0])
      ) {
        const nextSeg = curItems[0].segs[0];
        curLabel = curLabel ? `${curLabel}/${nextSeg}` : nextSeg;
        curItems = curItems.map(it => ({ file: it.file, segs: it.segs.slice(1) }));
      }

      // Group by next directory segment, or if flat & large (>= 7 files), split by file stem prefix (e.g. workflow-*, visual-check-*)
      const childBuckets = new Map();
      const directFiles = [];
      for (const it of curItems) {
        if (it.segs.length > 0) {
          const head = it.segs[0];
          if (!childBuckets.has(head)) childBuckets.set(head, []);
          childBuckets.get(head).push({ file: it.file, segs: it.segs.slice(1) });
        } else {
          directFiles.push(it.file);
        }
      }

      // If a flat folder has many files (>= 7) and depth < MAX_CLUSTER_DEPTH, auto-group by hyphen/underscore prefix into sub-clusters!
      if (childBuckets.size === 0 && directFiles.length >= 7 && depth < MAX_CLUSTER_DEPTH) {
        const prefixMap = new Map();
        for (const f of directFiles) {
          const stem = path.posix.basename(f.path).replace(/\.[^.]+$/, '');
          const token = stem.includes('-') ? stem.split('-')[0] : (stem.includes('_') ? stem.split('_')[0] : 'core');
          if (!prefixMap.has(token)) prefixMap.set(token, []);
          prefixMap.get(token).push({ file: f, segs: [] });
        }
        // Only adopt prefix clustering if at least 2 meaningful multi-file prefix groups emerge
        const multiPrefix = [...prefixMap.entries()].filter(([, arr]) => arr.length >= 2);
        if (multiPrefix.length >= 2) {
          const misc = [];
          for (const [tk, arr] of prefixMap.entries()) {
            if (arr.length >= 2) childBuckets.set(`${tk} 子团`, arr);
            else misc.push(...arr);
          }
          if (misc.length > 0) {
            if (misc.length >= 2) childBuckets.set('基础与入口', misc);
            else multiPrefix[0][1].push(...misc);
          }
          directFiles.length = 0;
        }
      }

      // Position relative to parent container (well-separated golden-angle offsets matching 3d.html)
      const gAngle = (siblingIdx / Math.max(1, siblingTotal)) * Math.PI * 2 + seededFloat(grpId) * 0.65;
      const radialSpan = depth === 1 ? 0.165 : (depth === 2 ? 0.155 : 0.135);
      const dx = Number((Math.cos(gAngle) * radialSpan).toFixed(3));
      const dy = Number((Math.sin(gAngle) * (radialSpan * 0.86)).toFixed(3));
      const dr = Number((((siblingIdx % 2 === 0 ? 1 : -1) * (0.34 + seededFloat(grpId + ':dr') * 0.28))).toFixed(2));

      const canRecurse = depth < MAX_CLUSTER_DEPTH && childBuckets.size >= 2;
      if (canRecurse) {
        // Cap child sub-clusters to max 5 per container, merging tiny overflow folders cleanly
        const sortedChildren = [...childBuckets.entries()].sort(
          (a, b) => (b[1].length - a[1].length) || a[0].localeCompare(b[0])
        );
        const maxKids = 5;
        const kept = sortedChildren.slice(0, maxKids);
        if (sortedChildren.length > maxKids) {
          const extra = sortedChildren.slice(maxKids).flatMap(([, list]) => list);
          kept[kept.length - 1][1].push(...extra);
        }
        // If there are direct root files alongside sub-folders, either keep 1~2 gateway stars or wrap as entry sub-cluster
        let directSystems = [];
        if (directFiles.length >= 3 && kept.length < maxKids) {
          kept.unshift(['核心入口', directFiles.map(f => ({ file: f, segs: [] }))]);
        } else if (directFiles.length > 0) {
          const sortedDirect = [...directFiles].sort((a, b) => fileScore(b) - fileScore(a) || a.path.localeCompare(b.path));
          const pickDirect = sortedDirect.slice(0, Math.min(2, sortedDirect.length));
          const overDirect = sortedDirect.slice(pickDirect.length);
          directSystems = pickDirect.map((f, idx) =>
            createStarSystemDef(f, idx, pickDirect.length, overDirect, galaxyId, nextChain)
          );
        }

        const childGroups = kept.map(([childName, childList], cIdx) =>
          subdivideNode(
            childList,
            childName,
            `${keyPath}/${childName}`,
            depth + 1,
            cIdx,
            kept.length,
            nextChain
          )
        );

        return {
          id: grpId,
          name: curLabel || '核心星团',
          dx,
          dy,
          dr,
          subScale: Number((depth === 1 ? 0.78 : 0.66).toFixed(2)),
          miniStars: Math.min(92, 58 + kept.length * 7 + directSystems.length * 4),
          systems: directSystems,
          groups: childGroups,
        };
      }

      // Leaf star cluster: rank all files inside and promote top 2~4 stars (rest enter the 90-rock asteroid belt)
      const allLeafFiles = curItems.map(it => it.file).sort((a, b) => fileScore(b) - fileScore(a) || a.path.localeCompare(b.path));
      // Ensure blackhole file is always promoted if it resides in this leaf cluster
      if (blackholeFile) {
        const bhIdx = allLeafFiles.findIndex(f => f.path === blackholeFile);
        if (bhIdx > 2) {
          const [bhEntry] = allLeafFiles.splice(bhIdx, 1);
          allLeafFiles.unshift(bhEntry);
        }
      }
      const leafBudget = Math.min(allLeafFiles.length, allLeafFiles.length >= 6 ? 4 : 3);
      const primaryFiles = allLeafFiles.slice(0, Math.max(1, leafBudget));
      const overflowFiles = allLeafFiles.slice(primaryFiles.length);
      const systems = primaryFiles.map((f, sIdx) =>
        createStarSystemDef(f, sIdx, primaryFiles.length, overflowFiles, galaxyId, nextChain)
      );

      return {
        id: grpId,
        name: curLabel || '核心星团',
        dx,
        dy,
        dr,
        subScale: Number((0.66 + Math.min(0.18, systems.length * 0.045)).toFixed(2)),
        miniStars: Math.min(86, 56 + systems.length * 7),
        systems,
      };
    };

    // Partition top-level of this galaxy into 2~5 L2 clusters
    const topBuckets = new Map();
    const rootFiles = [];
    for (const it of items) {
      if (it.segs.length > 0) {
        const head = it.segs[0];
        if (!topBuckets.has(head)) topBuckets.set(head, []);
        topBuckets.get(head).push({ file: it.file, segs: it.segs.slice(1) });
      } else {
        rootFiles.push({ file: it.file, segs: [] });
      }
    }

    // If all files sit directly in one flat folder, split by file prefix or balanced chunks so L2 still has clean star clusters
    if (topBuckets.size === 0 && rootFiles.length > 0) {
      if (rootFiles.length <= 4) {
        topBuckets.set('核心星团', rootFiles);
      } else {
        const prefixMap = new Map();
        for (const it of rootFiles) {
          const stem = path.posix.basename(it.file.path).replace(/\.[^.]+$/, '');
          const tk = stem.includes('-') ? stem.split('-')[0] : 'core';
          if (!prefixMap.has(tk)) prefixMap.set(tk, []);
          prefixMap.get(tk).push(it);
        }
        if (prefixMap.size >= 2) {
          for (const [tk, list] of prefixMap.entries()) topBuckets.set(`${tk} 星团`, list);
        } else {
          const mid = Math.ceil(rootFiles.length / 2);
          topBuckets.set('主干星团', rootFiles.slice(0, mid));
          topBuckets.set('协作星团', rootFiles.slice(mid));
        }
      }
    } else if (rootFiles.length > 0) {
      topBuckets.set('入口与公共星团', rootFiles);
    }

    // Unwrap a dominant single wrapper folder (e.g. code-analysis wrapping extract/lib/overlay/evaluate)
    // so L2 immediately opens into 3~5 balanced primary star clusters while keeping deeper sub-clusters intact
    if (topBuckets.size <= 2 && items.length >= 8) {
      const entries = [...topBuckets.entries()].sort((a, b) => b[1].length - a[1].length);
      const [domName, domItems] = entries[0] || [];
      if (domItems && domItems.length >= items.length * 0.65) {
        const innerHeads = new Set(domItems.filter(it => it.segs.length > 0).map(it => it.segs[0]));
        if (innerHeads.size >= 2) {
          topBuckets.delete(domName);
          const domDirect = [];
          for (const it of domItems) {
            if (it.segs.length > 0) {
              const h = it.segs[0];
              const key = topBuckets.has(h) ? `${domName}/${h}` : h;
              if (!topBuckets.has(key)) topBuckets.set(key, []);
              topBuckets.get(key).push({ file: it.file, segs: it.segs.slice(1) });
            } else {
              domDirect.push({ file: it.file, segs: [] });
            }
          }
          if (domDirect.length > 0) {
            topBuckets.set(`${domName} 核心`, domDirect);
          }
        }
      }
    }

    const sortedTop = [...topBuckets.entries()].sort(
      (a, b) => (b[1].length - a[1].length) || a[0].localeCompare(b[0])
    );
    const maxTopClusters = 5;
    const keptTop = sortedTop.slice(0, maxTopClusters);
    if (sortedTop.length > maxTopClusters) {
      const overflowTop = sortedTop.slice(maxTopClusters).flatMap(([, list]) => list);
      keptTop[keptTop.length - 1][1].push(...overflowTop);
    }

    return keptTop.map(([topName, topList], tIdx) =>
      subdivideNode(topList, topName, topName, 1, tIdx, keptTop.length, [galaxyId])
    );
  };

  const clustersDef = sortedGalaxies.map((gal, gIdx) => {
    const { lat, lon } = fibonacciLatLon(gIdx, Math.max(sortedGalaxies.length, 1));
    const ratio = gal.files.length / maxFilesInGalaxy;
    const isGrand = gIdx === 0 && sortedGalaxies.length > 2;
    const color = GALAXY_COLORS[gIdx % GALAXY_COLORS.length];

    const groups = buildRecursiveClusterTree(gal.files, gal.stripPrefixes || [], gal.id);

    // Inject missing flow blueprint node into the first galaxy if present
    if (gIdx === 0 && missingFlowFiles.length > 0 && groups.length > 0) {
      const ghost = missingFlowFiles[0];
      let targetLeaf = groups[0];
      while (Array.isArray(targetLeaf.groups) && targetLeaf.groups.length > 0) {
        targetLeaf = targetLeaf.groups[0];
      }
      targetLeaf.systems = targetLeaf.systems || [];
      targetLeaf.systems.push({
        id: 'sys-ghost-refund',
        name: ghost.label + '（规划）',
        dx: 0.14,
        dy: -0.09,
        dr: 0.65,
        size: 0.46,
        isGhost: true,
        star: ghost.path,
        planets: ['plannedEntry()', 'schemaDraft'],
        planetLinks: [[0, 1]],
        skills: ['链路蓝图待实现文件'],
      });
    }

    return {
      id: gal.id,
      name: gal.name,
      color,
      lat,
      lon,
      ...(isGrand ? { isGrand: true } : {}),
      scaleFactor: Number((1.00 + ratio * 0.34 + (isGrand ? 0.12 : 0)).toFixed(2)),
      ellipticity: Number((1.18 + seededFloat(gal.id + ':e') * 0.18).toFixed(2)),
      tilt: Number(((seededFloat(gal.id + ':t') - 0.5) * 0.85).toFixed(2)),
      starCount: Math.round(300 + ratio * 150 + (isGrand ? 70 : 0)),
      groups,
      internalLinks: [],
      containerLinks: {},
    };
  });

  // Build strictly level-scoped containerLinks for every Galaxy and every Sub-cluster!
  // At any active container C, we ONLY aggregate & cap links (max 5~6) between C's immediate children (sub-cluster <-> sub-cluster or star <-> star).
  const collectContainerChildren = (containerId, groups, systems, outMap) => {
    const childIds = [
      ...(groups || []).map(g => g.id),
      ...(systems || []).map(s => s.id),
    ];
    outMap.set(containerId, childIds);
    for (const g of groups || []) {
      collectContainerChildren(g.id, g.groups, g.systems, outMap);
    }
  };

  for (const cDef of clustersDef) {
    const containerChildren = new Map();
    collectContainerChildren(cDef.id, cDef.groups, [], containerChildren);
    const perContainerWeights = new Map();
    for (const cid of containerChildren.keys()) perContainerWeights.set(cid, new Map());

    // Aggregate all resolved file-to-file imports up to their lowest common container inside this galaxy
    for (const edge of resolvedImports) {
      const sysA = fileToSystemId.get(edge.from);
      const sysB = edge.to ? fileToSystemId.get(edge.to) : null;
      if (!sysA || !sysB || sysA === sysB) continue;
      const chainA = systemToChainIds.get(sysA);
      const chainB = systemToChainIds.get(sysB);
      if (!chainA || !chainB || chainA[0] !== cDef.id || chainB[0] !== cDef.id) continue;

      // Find Lowest Common Ancestor container index k where chainA[k] === chainB[k] and chainA[k+1] !== chainB[k+1]
      let k = 0;
      while (k + 1 < chainA.length && k + 1 < chainB.length && chainA[k + 1] === chainB[k + 1]) {
        k++;
      }
      const containerId = chainA[k];
      const childA = chainA[k + 1];
      const childB = chainB[k + 1];
      if (!childA || !childB || childA === childB) continue;
      const wMap = perContainerWeights.get(containerId);
      if (!wMap) continue;
      const pairKey = childA < childB ? `${childA}|${childB}` : `${childB}|${childA}`;
      wMap.set(pairKey, (wMap.get(pairKey) || 0) + 1);
    }

    const containerLinks = {};
    for (const [cid, childIds] of containerChildren.entries()) {
      if (childIds.length < 2) continue;
      const wMap = perContainerWeights.get(cid) || new Map();
      // Cap strictly to max 5 links at Galaxy level, max 6 inside a focused Sub-cluster -> airy, zero white tangle!
      const cap = cid === cDef.id ? 5 : 6;
      let picked = pickTopBackboneLinks(wMap, childIds, cap);
      // Subtle structural spine fallback (max 3 links) only if a container has >=2 children with indirect external couplings
      if (picked.length === 0 && childIds.length >= 2) {
        for (let i = 0; i + 1 < Math.min(childIds.length, 4); i++) {
          picked.push([childIds[i], childIds[i + 1]]);
        }
      }
      containerLinks[cid] = picked;
    }
    cDef.containerLinks = containerLinks;
    // Keep top-level internalLinks lightweight for backwards diff/metadata compatibility
    cDef.internalLinks = containerLinks[cDef.id] || [];
  }

  // Build cross-galaxy / cycle red violations (strictly cap to top 4 highest-severity cycles so L1 stays clean like 3d.html's 3 red lines)
  const redViolations = [];
  const seenViolations = new Set();
  for (const cyc of cycleEdges) {
    if (redViolations.length >= 4) break;
    const fromId = fileToSystemId.get(cyc.from);
    const toId = fileToSystemId.get(cyc.to);
    if (fromId && toId && fromId !== toId) {
      const key = fromId < toId ? `${fromId}<->${toId}` : `${toId}<->${fromId}`;
      if (!seenViolations.has(key)) {
        seenViolations.add(key);
        redViolations.push({
          from: fromId,
          to: toId,
          shellIdx: redViolations.length % 3,
          reason: cyc.label,
          label: cyc.label,
        });
      }
    }
  }

  // Build query presets dynamically from flow + top hubs + cross-module paths
  const allSysIds = allSystems.map(s => s.sysDef.id);
  const flowPathIds = [];
  if (flow) {
    const seedFiles = [
      ...(flow.sourceFiles || []),
      ...((flow.participants || []).map(p => p.sourceFile).filter(Boolean)),
      ...((flow.steps || []).map(st => st.trace?.file).filter(Boolean)),
    ];
    const visited = new Set();
    const queue = [...seedFiles];
    while (queue.length && flowPathIds.length < 6) {
      const cur = queue.shift();
      if (!cur || visited.has(cur)) continue;
      visited.add(cur);
      const sid = fileToSystemId.get(cur);
      if (sid && !flowPathIds.includes(sid)) flowPathIds.push(sid);
      for (const next of outAdj.get(cur) || []) {
        if (!visited.has(next)) queue.push(next);
      }
    }
  }
  if (flowPathIds.length === 0) {
    flowPathIds.push(...allSysIds.slice(0, Math.min(5, allSysIds.length)));
  }

  const hubIds = [...allSystems]
    .sort((a, b) => {
      const da = (inDegree.get(a.fileEntry.path) || 0) * 2 + (outDegree.get(a.fileEntry.path) || 0);
      const db = (inDegree.get(b.fileEntry.path) || 0) * 2 + (outDegree.get(b.fileEntry.path) || 0);
      return db - da;
    })
    .slice(0, Math.min(5, allSystems.length))
    .map(item => item.sysDef.id);

  const anomalyIds = redViolations.length > 0
    ? [...new Set(redViolations.flatMap(v => [v.from, v.to]))].slice(0, 5)
    : allSysIds.slice(-Math.min(4, allSysIds.length));

  const queryPresets = {
    'primary-flow': {
      label: '① 主干调用链路',
      ids: flowPathIds,
    },
    'core-hubs': {
      label: '② 高频核心枢纽',
      ids: hubIds,
    },
    'anomaly': {
      label: redViolations.length > 0 ? '③ 循环与越权红线' : '③ 边缘与叶子节点',
      ids: anomalyIds,
    },
  };

  // Build equatorial AI ship fleet targeting recently changed files or top stars
  const recentFiles = [];
  for (const ch of recentChanges) {
    for (const f of ch.files || []) {
      if (f.path && fileToSystemId.has(f.path) && !recentFiles.includes(f.path)) {
        recentFiles.push(f.path);
      }
    }
  }
  const targetSysPool = [
    ...recentFiles.map(f => fileToSystemId.get(f)),
    ...flowPathIds,
    ...allSysIds,
  ].filter(Boolean);
  const uniqueTargets = [...new Set(targetSysPool)];

  const aiFleetDefs = SHIP_PALETTE.map((ship, idx) => ({
    id: `ship-${idx + 1}`,
    name: idx === 0 && activeTurn?.agent ? `${activeTurn.agent}-01` : ship.name,
    color: ship.color,
    targetId: uniqueTargets[idx % Math.max(1, uniqueTargets.length)] || '',
    orbitAngle: Number(((idx / SHIP_PALETTE.length) * Math.PI * 2 + 0.35).toFixed(2)),
    speed: ship.speed,
  }));

  const initialAgents = activeTurn ? 2 : (recentFiles.length > 0 ? 1 : 0);

  return {
    schema_version: 1,
    diagram_type: 'galaxy-3d',
    meta: {
      title: '星系知识图谱 3D',
      projectName,
      fileCount: filesMap.size,
      galaxyCount: clustersDef.length,
      starCount: allSystems.length,
      cycleCount: redViolations.length,
    },
    liveDataset: {
      label: `实时仓库 (${filesMap.size} 文件)`,
      initialAgents,
      clustersDef,
      redViolations,
      queryPresets,
      aiFleetDefs,
    },
  };
}

/**
 * Render self-contained offline HTML for galaxy-3d (inlines Three.js r128, CSS, live dataset + reference Nebula showcase dataset).
 */
export async function buildGalaxy3dHtml(diagram) {
  const payload = diagram && diagram.liveDataset
    ? diagram
    : buildGalaxyDiagram(diagram || {});

  const safeThree = threeJs().replace(/<\/script/gi, '<\\/script');
  const safeClient = clientJs().replace(/<\/script/gi, '<\\/script');
  const safePayload = safeJsonForHtml(payload);

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>星系知识图谱 · Celestial Galaxy KG</title>
  <style>${clientCss()}</style>
</head>
<body>
  <div id="canvas-container"></div>
  <div id="label-layer"></div>
  <div id="radar-layer"></div>

  <button id="mobile-toggle" class="glass-card">状态面板</button>

  <!-- 左上角：递归层级面包屑 + 数据源切换 + 检索重排 -->
  <section id="top-left-panel">
    <div class="glass-card panel-box">
      <div class="row-between">
        <div class="row-center">
          <span class="title-dot"></span>
          <h1 class="panel-title">星系知识图谱 · Celestial KG</h1>
        </div>
        <span id="mode-pill" class="mode-pill">L1 星系全览</span>
      </div>

      <div class="dataset-switch" id="dataset-switch">
        <button type="button" data-dataset="live" class="dataset-btn active" id="btn-ds-live">实时代码星系</button>
        <button type="button" data-dataset="demo" class="dataset-btn" id="btn-ds-demo">星云全景演示 (37 星系)</button>
      </div>

      <nav id="breadcrumb"></nav>

      <div class="search-row">
        <input id="search-input" type="text" placeholder="检索恒星/文件/符号：如 checkout / auth..." />
        <button id="search-btn" class="btn-primary">检索</button>
        <button id="reset-btn" class="btn-secondary" title="返回 L1 星系全览">全览</button>
      </div>

      <div id="query-chips"></div>
    </div>
  </section>

  <!-- 左下角：光学亮度调节 + 四通道视觉状态控制台 -->
  <section id="bottom-left-panel" class="mobile-hidden">
    <div class="glass-card panel-box ctrl-stack">
      <div class="ctrl-row">
        <span class="ctrl-label">统一星体辉光</span>
        <input id="bloom-slider" type="range" min="35" max="220" value="100" class="ctrl-slider" />
        <span id="bloom-val" class="ctrl-val">1.00x</span>
      </div>

      <div class="ctrl-row divider">
        <span class="ctrl-label">占位星尘亮度</span>
        <input id="dust-slider" type="range" min="15" max="240" value="159" class="ctrl-slider" />
        <span id="dust-val" class="ctrl-val">159%</span>
      </div>

      <div class="row-between" style="font-size:12px">
        <span class="ctrl-label">赤道 AI 飞船（作业中）</span>
        <div class="row-center" style="gap:4px">
          <button id="agent-minus" class="mini-icon-btn">-</button>
          <span id="agent-count-val" class="agent-num">2 艘</span>
          <button id="agent-plus" class="mini-icon-btn">+</button>
          <button id="toggle-conflict" class="mini-btn" style="margin-left:4px">写冲突</button>
        </div>
      </div>

      <div class="row-between" style="font-size:12px">
        <span class="ctrl-label">幽灵规划实心填充</span>
        <button id="step-ghost" class="mini-btn">填充 +1（1/4）</button>
      </div>

      <div class="ctrl-row">
        <span class="ctrl-label">幽灵挂起（≥5 琥珀）</span>
        <input id="ghost-turns" type="range" min="0" max="8" value="2" class="ctrl-slider" />
        <span id="ghost-turns-val" class="ctrl-val">2 轮</span>
      </div>

      <div class="ctrl-row">
        <span class="ctrl-label">历史腐化回放</span>
        <input id="history-slider" type="range" min="15" max="100" value="85" class="ctrl-slider" />
        <span id="history-val" class="ctrl-val">v3.4</span>
      </div>

      <div class="legend-grid">
        <div class="legend-item"><span class="lg-star"></span>光学衍射高光恒星</div>
        <div class="legend-item"><span class="lg-ghost"></span>全息幽灵轮廓</div>
        <div class="legend-item"><span class="lg-bh"></span>引力黑洞 · 腐化核</div>
        <div class="legend-item"><span class="lg-ship"></span>赤道 AI 飞船环带</div>
      </div>
    </div>
  </section>

  <!-- 右侧：Archify 2D 局部切片出口 -->
  <aside id="archify-drawer">
    <div class="glass-card drawer-card">
      <div class="drawer-head">
        <div style="min-width:0">
          <h2 id="drawer-title">Archify 2D 局部切片</h2>
          <p id="drawer-meta">3D 定方位 · 2D 精读逻辑</p>
        </div>
        <button id="close-drawer" class="mini-btn">关闭</button>
      </div>
      <div id="archify-svg-wrap"></div>
      <div id="drawer-list" class="thin-scroll"></div>
    </div>
  </aside>

  <div id="hint-bar" class="glass-card">
    外围赤道环带巡航 AI 飞船实时指示修改数 · 点击星系展开内部星团与恒星 · 点恒星进入 L3 查看行星关系与灰球带
  </div>

  <div id="toast-box" class="glass-card"></div>

  <script id="galaxy-payload" type="application/json">${safePayload}</script>
  <script>${safeThree}</script>
  <script>${safeClient}</script>
</body>
</html>
`;
}
