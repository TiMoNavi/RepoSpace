import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { threeJs } from '../../vendor/archify/modules/code-analysis/overlay/atlas.mjs';

const CLIENT_CSS_URL = new URL('../../frontends/web/views/galaxy-3d-client.css', import.meta.url);
const CLIENT_JS_URL = new URL('../../frontends/web/views/galaxy-3d-client.js', import.meta.url);
const PANEL_JS_URL = new URL('../../frontends/web/views/galaxy-3d-functional-panel.js', import.meta.url);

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

// The drift / functional-layer side panel is a separate script: it only reads the page's payload
// and drives the page's own search box, so it never touches the 3D client.
let cachedPanelJs = null;
function panelJs() {
  if (cachedPanelJs === null) {
    try { cachedPanelJs = fs.readFileSync(PANEL_JS_URL, 'utf8'); } catch { cachedPanelJs = ''; }
  }
  return cachedPanelJs;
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

// 测试目录（test/tests/__tests__/spec/fixtures/e2e 任一级）与 *.test.* / *.spec.* 文件
const TEST_PATH = /(^|\/)(tests?|__tests__|specs?|fixtures?|e2e)(\/|$)|\.(test|spec)\.[cm]?[jt]sx?$/i;
export const isTestPath = filePath => TEST_PATH.test(String(filePath || ''));

// 复杂度 → 尺寸（三端共用，前端只负责显示）：星系、星团的大小与点数都由文件数（含伴星）决定。
// 星团用全仓统一参照（最大的顶层星团 = 1），不同星系里的星团大小可以直接比较；嵌套星团天然更小。
export function applyComplexityScale(clustersDef) {
  const r2 = v => Number(v.toFixed(2));
  const fc = x => Math.max(1, x.fileCount || 0);
  const walk = (groups, fn, depth = 1) => (groups || []).forEach(g => { fn(g, depth); walk(g.groups, fn, depth + 1); });
  const gMax = Math.max(1, ...clustersDef.map(fc));
  let sMax = 1;
  clustersDef.forEach(c => walk(c.groups, (g, d) => { if (d === 1) sMax = Math.max(sMax, fc(g)); }));
  clustersDef.forEach(c => {
    const k = Math.pow(fc(c) / gMax, 0.6);
    c.complexity = r2(k);
    c.scaleFactor = r2(0.62 + 0.78 * k);          // 最小 ≈ 最大的 0.45
    c.starCount = Math.round(180 + 420 * k);
    walk(c.groups, (g, d) => {
      const ks = Math.pow(fc(g) / sMax, 0.65);
      g.complexity = r2(ks);
      g.subScale = r2((0.34 + 0.76 * ks) * Math.pow(0.88, d - 1));
      g.miniStars = Math.round(30 + 90 * ks);
    });
  });
  return clustersDef;
}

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
  // 测试文件自动忽略：测试目录、夹具、*.test.* / *.spec.* 不进入星系图（它们 import 一切，会淹没真实结构）
  const filesMap = new Map();
  let ignoredTestFiles = 0;
  for (const file of facts.files || []) {
    if (isTestPath(file.path)) { ignoredTestFiles++; continue; }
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

  // ===========================================================================
  // 分区与层级 v2：目录结构为骨架，import 关系为粘合剂
  //   · 每个文件都有归属：没有被提升为恒星的文件记入所在星团的 hiddenCount，并挂到关系最紧的恒星上做伴星；
  //   · 星系数随仓库规模自适应（√(文件数/9)，4~9 个）：过大的域沿目录树拆开，过碎的域按 import 亲和度并入；
  //   · 容器的子节点超过上限时，小目录按 import 亲和度并入关系最紧的兄弟（保留为它的子目录），
  //     与谁都没有关系的收进显式的「其余 N 个目录」，不再硬塞给最后一个兄弟；
  //   · 平铺目录按目录内 import 连通分量拆分，其次按文件名前缀，最后才留作直属文件；
  //   · 所有连线来自真实 import：带权重与主方向（from 依赖 to），不再编造“主干”连线。
  // ===========================================================================
  const fileImports = [];
  for (const edge of resolvedImports) {
    if (!edge.to || edge.to === edge.from || !filesMap.has(edge.from) || !filesMap.has(edge.to)) continue;
    fileImports.push(edge);
  }
  const neighbors = new Map();
  for (const f of filesMap.keys()) neighbors.set(f, new Map());
  for (const e of fileImports) {
    const a = neighbors.get(e.from);
    const b = neighbors.get(e.to);
    a.set(e.to, (a.get(e.to) || 0) + 1);
    b.set(e.from, (b.get(e.from) || 0) + 1);
  }
  // 一组文件与若干候选组之间的 import 亲和度（双向计数），返回最强者下标，-1 表示毫无关系
  const affinityIndex = (filePaths, candidateSets) => {
    const own = new Set(filePaths);
    const score = new Array(candidateSets.length).fill(0);
    for (const p of own) {
      for (const [q, w] of neighbors.get(p) || []) {
        if (own.has(q)) continue;
        for (let i = 0; i < candidateSets.length; i++) if (candidateSets[i].has(q)) score[i] += w;
      }
    }
    let best = -1;
    let bestW = 0;
    score.forEach((w, i) => { if (w > bestW) { bestW = w; best = i; } });
    return best;
  };
  const stripRel = (dirPath, stripPrefixes) => {
    for (const pre of stripPrefixes) {
      if (dirPath === pre) return '';
      if (dirPath.startsWith(pre + '/')) return dirPath.slice(pre.length + 1);
    }
    return dirPath;
  };
  const toItems = (files, stripPrefixes) => files.map(f => ({ file: f, segs: stripRel(f.dirPath, stripPrefixes).split('/').filter(Boolean) }));
  // 去掉所有条目共享的单一目录前缀，返回被折叠的前缀标签
  const collapseCommon = items => {
    const label = [];
    while (items.length > 0 && items.every(it => it.segs.length > 0 && it.segs[0] === items[0].segs[0])) {
      label.push(items[0].segs[0]);
      for (const it of items) it.segs = it.segs.slice(1);
    }
    return label.join('/');
  };
  const groupByHead = items => {
    const parts = new Map();
    const direct = [];
    for (const it of items) {
      if (it.segs.length > 0) {
        const head = it.segs[0];
        if (!parts.has(head)) parts.set(head, []);
        parts.get(head).push({ file: it.file, segs: it.segs.slice(1) });
      } else {
        direct.push(it);
      }
    }
    return { parts, direct };
  };
  const pathsOf = list => list.map(it => it.file.path);
  // 一个子目录占了容器 ≥70% 的文件时，它只是“包装层”：把它的子目录提升一级（可反复），避免 L2 只有一个空壳
  const unwrapDominant = (parts, total) => {
    let list = [...parts];
    for (let guard = 0; guard < 4; guard++) {
      list.sort((a, b) => b[1].length - a[1].length);
      const [topName, topItems] = list[0] || [];
      if (!topItems || topItems.length < total * 0.7) break;
      const inner = groupByHead(topItems);
      if (inner.parts.size + (inner.direct.length ? 1 : 0) < 2) break;
      const names = new Set(list.slice(1).map(([n]) => n));
      const lifted = [...inner.parts.entries()].map(([n, l]) => [names.has(n) ? `${topName}/${n}` : n, l]);
      if (inner.direct.length) lifted.push([`${topName} 根文件`, inner.direct.map(it => ({ file: it.file, segs: [] }))]);
      list = [...lifted, ...list.slice(1)];
    }
    return list;
  };

  // ---- 1) 星系：按功能配置/顶层目录播种，再按规模拆分与合并 --------------------------
  const classifyFileGalaxy = fileEntry => {
    const relPath = fileEntry.path;
    const modId = fileEntry.moduleId;
    // The most specific path wins (`frontends/android` must not swallow its own layers).
    let matched = null, matchedLength = -1;
    for (const f of features) {
      for (const p of f.paths) {
        if ((relPath === p || relPath.startsWith(p + '/') || modId === p || modId.startsWith(p + '/')) && p.length > matchedLength) {
          matched = f; matchedLength = p.length;
        }
      }
    }
    if (matched) {
      return { id: 'gal-' + matched.id, name: matched.label, domain: matched.domain || '', stripPrefixes: matched.paths, order: features.indexOf(matched) };
    }
    const parts = relPath.split('/').filter(Boolean);
    if (parts.length >= 3 && ['src', 'lib', 'packages', 'modules', 'vendor', 'apps'].includes(parts[0])) {
      const key = parts.slice(0, 2).join('/');
      return { id: 'gal-' + slugKey(key), name: `${parts[1]} 星系`, stripPrefixes: [key], order: 100 };
    }
    const top = parts.length > 1 ? parts[0] : 'core';
    return { id: 'gal-' + slugKey(top), name: `${top} 星系`, stripPrefixes: parts.length > 1 ? [top] : [], order: 200 };
  };

  let buckets = [];
  {
    const byId = new Map();
    for (const fileEntry of filesMap.values()) {
      const gal = classifyFileGalaxy(fileEntry);
      if (!byId.has(gal.id)) {
        byId.set(gal.id, { ...gal, files: [] });
        buckets.push(byId.get(gal.id));
      }
      byId.get(gal.id).files.push(fileEntry);
    }
  }
  const totalFiles = Math.max(1, filesMap.size);
  const TARGET_GALAXIES = Math.max(4, Math.min(9, Math.round(Math.sqrt(totalFiles / 9))));
  const MAX_GALAXIES = 9;

  // 1a) 拆分：最大的域若明显超过平均规模，沿目录树把主要子目录拆成独立星系，小子目录按亲和度跟随
  for (let guard = 0; guard < 12 && buckets.length < MAX_GALAXIES; guard++) {
    const avg = totalFiles / TARGET_GALAXIES;
    // 未达目标数时拆“明显偏大”的域；已达目标但某个域仍占全仓 35% 以上时继续拆
    const big = [...buckets]
      .filter(b => !b.unsplittable && b.files.length >= 30 &&
        (buckets.length < TARGET_GALAXIES ? b.files.length > avg * 1.45 : b.files.length > totalFiles * 0.35))
      .sort((a, b) => b.files.length - a.files.length)[0];
    if (!big) break;
    const items = toItems(big.files, big.stripPrefixes);
    collapseCommon(items);
    const headSplit = groupByHead(items);
    const parts = new Map(unwrapDominant([...headSplit.parts.entries()], items.length));
    const direct = headSplit.direct;
    const minPart = Math.max(8, big.files.length * 0.12);
    const room = Math.max(TARGET_GALAXIES, buckets.length + 1) - buckets.length + 1;
    const major = [...parts.entries()]
      .filter(([, list]) => list.length >= minPart)
      .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
      .slice(0, Math.max(2, room));
    if (major.length < 2) { big.unsplittable = true; continue; }
    const majorSets = major.map(([, list]) => new Set(pathsOf(list)));
    const majorFiles = major.map(([, list]) => list.map(it => it.file));
    const minorGroups = [...parts.entries()].filter(([name]) => !major.some(([m]) => m === name)).map(([, list]) => list);
    if (direct.length) minorGroups.push(direct);
    for (const list of minorGroups) {
      const idx = affinityIndex(pathsOf(list), majorSets);
      const target = idx >= 0 ? idx : 0;
      majorFiles[target].push(...list.map(it => it.file));
      for (const p of pathsOf(list)) majorSets[target].add(p);
    }
    const replacement = major.map(([name], i) => ({
      id: `${big.id}-${slugKey(name)}`,
      name: `${big.baseName || big.name}·${name}`,
      baseName: big.baseName || big.name,
      stripPrefixes: big.stripPrefixes,
      order: big.order + i * 0.01,
      files: majorFiles[i],
    }));
    buckets = buckets.flatMap(b => (b === big ? replacement : [b]));
  }
  // 1b) 合并：过碎的域（< 1.5% 且 < 6 个文件）或超过上限时，最小的域并入与它 import 关系最紧的域
  for (let guard = 0; guard < 64; guard++) {
    const sorted = [...buckets].sort((a, b) => a.files.length - b.files.length);
    const tiny = sorted.find(b => b.files.length < 6 && b.files.length < totalFiles * 0.015);
    const victim = buckets.length > MAX_GALAXIES ? sorted[0] : tiny;
    if (!victim || buckets.length <= 1) break;
    const others = buckets.filter(b => b !== victim);
    // A classified galaxy joins one of its own domain first (a PICO layer belongs with PICO, not with the backend).
    const family = victim.domain ? others.filter(b => b.domain === victim.domain) : [];
    const candidates = family.length ? family : others;
    const idx = affinityIndex(victim.files.map(f => f.path), candidates.map(b => new Set(b.files.map(f => f.path))));
    const host = idx >= 0 ? candidates[idx] : [...candidates].sort((a, b) => b.files.length - a.files.length)[0];
    host.files.push(...victim.files);
    host.adopted = [...(host.adopted || []), victim.name];
    // Several layers of one domain became one galaxy: name it after the domain, not after whichever layer hosted it.
    if (victim.domain && host.domain === victim.domain) host.name = victim.domain;
    buckets = others;
  }
  const sortedGalaxies = buckets
    .sort((a, b) => (b.files.length - a.files.length) || (a.order - b.order) || a.id.localeCompare(b.id));
  const galaxyOfFile = new Map();
  for (const g of sortedGalaxies) for (const f of g.files) galaxyOfFile.set(f.path, g.id);

  const maxFilesInGalaxy = Math.max(1, ...sortedGalaxies.map(g => g.files.length));
  const fileToSystemId = new Map();
  const fileToGroupChain = new Map(); // 所有文件（含未提升为恒星的）→ [galId, grp1, grp2, ...]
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

  const createStarSystemDef = (fEntry, sIdx, siblingCount, companionFiles, galaxyId, chainIds) => {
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

    for (const cf of companionFiles) fileToSystemId.set(cf.path, sysId);
    const companions = companionFiles.slice(0, 3).map(of => path.posix.basename(of.path));
    const fnPlanets = fEntry.functions.slice(0, Math.max(1, 4 - companions.length)).map(fn => fn + '()');
    const planets = [...companions, ...fnPlanets];
    if (planets.length === 0) planets.push(baseName);

    // 行星连线只来自真实 import：伴星文件 ↔ 主星文件之间（行星 0..k-1 为伴星）
    const planetLinks = [];
    companions.forEach((_, ci) => {
      const cPath = companionFiles[ci].path;
      const w = (neighbors.get(fEntry.path) || new Map()).get(cPath) || 0;
      if (w > 0 && fnPlanets.length > 0) planetLinks.push([ci, companions.length]);
    });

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
      companionCount: companionFiles.length,
      companionFiles: companionFiles.map(cf => cf.path),
      skills: [
        `${fEntry.loc} 行代码`,
        `入度 ${inDegree.get(fEntry.path) || 0} / 出度 ${outDegree.get(fEntry.path) || 0}`,
        ...(companionFiles.length ? [`另含 ${companionFiles.length} 个关联文件`] : []),
      ],
      ...(isBlackhole ? { isBlackhole: true } : {}),
    };
    systemToChainIds.set(sysId, [...chainIds, sysId]);
    allSystems.push({ sysDef, fileEntry: fEntry, galaxyId });
    return sysDef;
  };

  // 选出要提升为恒星的文件；其余文件按 import 亲和度挂到某颗恒星上（无关系则挂到第一颗）
  const promoteStars = (files, budget, galaxyId, chain) => {
    const ranked = [...files].sort((a, b) => fileScore(b) - fileScore(a) || a.path.localeCompare(b.path));
    if (blackholeFile) {
      const bhIdx = ranked.findIndex(f => f.path === blackholeFile);
      if (bhIdx >= budget) ranked.unshift(...ranked.splice(bhIdx, 1));
    }
    const primary = ranked.slice(0, Math.max(1, Math.min(budget, ranked.length)));
    const rest = ranked.slice(primary.length);
    const companions = primary.map(() => []);
    const primarySets = primary.map(f => new Set([f.path]));
    for (const f of rest) {
      const idx = affinityIndex([f.path], primarySets);
      companions[idx >= 0 ? idx : 0].push(f);
    }
    for (const f of files) fileToGroupChain.set(f.path, chain);
    return {
      systems: primary.map((f, i) => createStarSystemDef(f, i, primary.length, companions[i], galaxyId, chain)),
      hidden: rest.length,
    };
  };

  // ---- 2) 星系内递归星团树 -------------------------------------------------------
  const MAX_CLUSTER_DEPTH = 4;
  const MAX_KIDS = 6;
  const LEAF_MAX = 7;
  const groupPosition = (grpId, siblingIdx, siblingTotal, depth) => {
    const gAngle = (siblingIdx / Math.max(1, siblingTotal)) * Math.PI * 2 + seededFloat(grpId) * 0.65;
    const radialSpan = depth === 1 ? 0.165 : (depth === 2 ? 0.155 : 0.135);
    return {
      dx: Number((Math.cos(gAngle) * radialSpan).toFixed(3)),
      dy: Number((Math.sin(gAngle) * (radialSpan * 0.86)).toFixed(3)),
      dr: Number((((siblingIdx % 2 === 0 ? 1 : -1) * (0.34 + seededFloat(grpId + ':dr') * 0.28))).toFixed(2)),
    };
  };
  // 平铺目录：先按目录内 import 连通分量拆，其次按文件名前缀，剩下的留作直属文件
  const splitFlat = list => {
    const parent = new Map(list.map(it => [it.file.path, it.file.path]));
    const find = x => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
    for (const it of list) {
      for (const q of (neighbors.get(it.file.path) || new Map()).keys()) {
        if (parent.has(q)) parent.set(find(it.file.path), find(q));
      }
    }
    const comps = new Map();
    for (const it of list) {
      const r = find(it.file.path);
      if (!comps.has(r)) comps.set(r, []);
      comps.get(r).push(it);
    }
    const parts = [];
    const singles = [];
    for (const comp of comps.values()) {
      if (comp.length >= 2 && comp.length < list.length) {
        const hub = [...comp].sort((a, b) => fileScore(b.file) - fileScore(a.file) || a.file.path.localeCompare(b.file.path))[0];
        const stem = path.posix.basename(hub.file.path).replace(/\.[^.]+$/, '');
        parts.push([`${stem} 关联组`, comp]);
      } else {
        singles.push(...comp);
      }
    }
    const prefixMap = new Map();
    for (const it of singles) {
      const stem = path.posix.basename(it.file.path).replace(/\.[^.]+$/, '');
      const token = stem.split(/[-_.]/)[0];
      if (!prefixMap.has(token)) prefixMap.set(token, []);
      prefixMap.get(token).push(it);
    }
    const direct = [];
    for (const [token, arr] of prefixMap) {
      if (arr.length >= 2 && arr.length < list.length) parts.push([`${token}-*`, arr]);
      else direct.push(...arr);
    }
    return { parts, direct };
  };

  const buildClusterTree = (files, stripPrefixes, galaxyId) => {
    const items = toItems(files, stripPrefixes);
    collapseCommon(items);

    const subdivide = (nodeItems, label, keyPath, depth, siblingIdx, siblingTotal, chainAncestors, extra = {}) => {
      const grpId = 'grp-' + createHash('sha1').update(`${galaxyId}:${keyPath}:${depth}`).digest('hex').slice(0, 9);
      const pos = groupPosition(grpId, siblingIdx, siblingTotal, depth);
      const curItems = nodeItems.map(it => ({ file: it.file, segs: it.segs }));
      const collapsed = collapseCommon(curItems);
      const curLabel = [label, collapsed].filter(Boolean).join('/') || '核心星团';
      const fileCount = curItems.length;
      const loc = curItems.reduce((s, it) => s + it.file.loc, 0);

      let parts = [];
      let direct = [];
      let flatSplit = false;
      if (fileCount > LEAF_MAX && depth < MAX_CLUSTER_DEPTH) {
        const byHead = groupByHead(curItems);
        parts = unwrapDominant([...byHead.parts.entries()], fileCount);
        direct = byHead.direct;
        if (parts.length === 0) {
          const flat = splitFlat(direct);
          parts = flat.parts;
          direct = flat.direct;
          flatSplit = true;
        }
        if (parts.length > 0 && direct.length > 0 && (depth === 0 || direct.length > 3)) {
          // 星系根的直属文件包成「入口与公共」；目录直属文件较多时包成「根文件」；平铺拆分剩下的叫「零散文件」
          const wrapName = depth === 0 ? '入口与公共' : (flatSplit ? '零散文件' : `${curLabel.split('/').pop()} 根文件`);
          parts.push([wrapName, direct.map(it => ({ file: it.file, segs: [] }))]);
          direct = [];
        }
      }

      const isLeaf = parts.length + (direct.length ? 1 : 0) < 2;
      // 星系根作为容器时不单独成层：它的子级直接是 L2 星团
      const chain = (depth === 0 && !isLeaf) ? chainAncestors : [...chainAncestors, grpId];
      if (isLeaf) {
        // 叶子星团：最多提升 5 颗恒星，其余作为伴星挂在关系最紧的恒星上，并计入 hiddenCount
        const leafFiles = curItems.map(it => it.file);
        const { systems, hidden } = promoteStars(leafFiles, leafFiles.length >= 8 ? 5 : 4, galaxyId, chain);
        return {
          id: grpId, name: curLabel, ...pos,
          subScale: Number((0.66 + Math.min(0.18, systems.length * 0.04)).toFixed(2)),
          miniStars: Math.min(90, 50 + Math.round(Math.sqrt(fileCount) * 8)),
          fileCount, loc, hiddenCount: hidden,
          systems,
          ...extra,
        };
      }

      // 子节点超过上限：小目录按 import 亲和度并入兄弟（作为其子目录保留），无关系的收进「其余 N 个目录」
      parts.sort((a, b) => (b[1].length - a[1].length) || a[0].localeCompare(b[0]));
      let kept = parts;
      if (parts.length > MAX_KIDS) {
        kept = parts.slice(0, MAX_KIDS - 1).map(([n, l]) => [n, [...l], []]);
        const keptSets = kept.map(([, l]) => new Set(pathsOf(l)));
        const others = [];
        for (const [name, list] of parts.slice(MAX_KIDS - 1)) {
          const idx = affinityIndex(pathsOf(list), keptSets);
          const wrapped = list.map(it => ({ file: it.file, segs: [name, ...it.segs] }));
          if (idx >= 0) {
            kept[idx][1].push(...wrapped);
            kept[idx][2].push(name);
            for (const p of pathsOf(list)) keptSets[idx].add(p);
          } else {
            others.push(...wrapped);
          }
        }
        if (others.length) {
          const dirs = new Set(others.map(it => it.segs[0]));
          if (dirs.size === 1) {
            const only = [...dirs][0];
            kept.push([only, others.map(it => ({ file: it.file, segs: it.segs.slice(1) })), []]);
          } else {
            kept.push([flatSplit ? `其余 ${dirs.size} 组` : `其余 ${dirs.size} 个目录`, others, [], { isMisc: true }]);
          }
        }
      }

      const directFiles = direct.map(it => it.file);
      const promoted = directFiles.length
        ? promoteStars(directFiles, 2, galaxyId, chain)
        : { systems: [], hidden: 0 };
      const childGroups = kept.map(([childName, childList, adopted, meta], cIdx) =>
        subdivide(childList, childName, `${keyPath}/${childName}`, depth + 1, cIdx, kept.length, chain, {
          ...(adopted && adopted.length ? { adoptedDirs: adopted } : {}),
          ...(meta || {}),
        })
      );
      return {
        id: grpId, name: curLabel, ...pos,
        subScale: Number((depth === 1 ? 0.78 : 0.66).toFixed(2)),
        miniStars: Math.min(92, 50 + kept.length * 6 + promoted.systems.length * 4),
        fileCount, loc, hiddenCount: promoted.hidden,
        systems: promoted.systems,
        groups: childGroups,
        ...extra,
      };
    };

    // 星系根当作一个容器递归，它的子级就是 L2 星团
    const root = subdivide(items, '', 'root', 0, 0, 1, [galaxyId]);
    if (root.groups && root.groups.length) return root.groups;
    return [{ ...root, ...groupPosition(root.id, 0, 1, 1) }];
  };

  const clustersDef = sortedGalaxies.map((gal, gIdx) => {
    const { lat, lon } = fibonacciLatLon(gIdx, Math.max(sortedGalaxies.length, 1));
    const ratio = gal.files.length / maxFilesInGalaxy;
    const isGrand = gIdx === 0 && sortedGalaxies.length > 2;
    const color = GALAXY_COLORS[gIdx % GALAXY_COLORS.length];

    const groups = buildClusterTree(gal.files, gal.stripPrefixes || [], gal.id);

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
      fileCount: gal.files.length,
      loc: gal.files.reduce((s, f) => s + f.loc, 0),
      ...(gal.adopted ? { adoptedDomains: gal.adopted } : {}),
      scaleFactor: Number((0.92 + Math.sqrt(ratio) * 0.42 + (isGrand ? 0.08 : 0)).toFixed(2)),
      ellipticity: Number((1.18 + seededFloat(gal.id + ':e') * 0.18).toFixed(2)),
      tilt: Number(((seededFloat(gal.id + ':t') - 0.5) * 0.85).toFixed(2)),
      starCount: Math.round(260 + Math.sqrt(ratio) * 220 + (isGrand ? 50 : 0)),
      groups,
      internalLinks: [],
      containerLinks: {},
    };
  });

  // ---- 3) 关系：所有文件级 import 聚合到最近公共容器的直接子级之间（带权重与主方向） ----------
  // 选边：先最大权重生成森林保证连通，再补充权重 ≥ 最大值 25% 的边；没有 import 的容器不画线
  const pickWeightedLinks = (dirMap, nodeIds, cap) => {
    const undirected = new Map();
    for (const [key, w] of dirMap) {
      const [a, b] = key.split('>');
      const k = a < b ? `${a}|${b}` : `${b}|${a}`;
      undirected.set(k, (undirected.get(k) || 0) + w);
    }
    if (undirected.size === 0) return [];
    const entries = [...undirected.entries()]
      .map(([k, w]) => { const [a, b] = k.split('|'); return { a, b, w }; })
      .sort((x, y) => (y.w - x.w) || x.a.localeCompare(y.a) || x.b.localeCompare(y.b));
    const maxW = entries[0].w;
    const parent = new Map(nodeIds.map(id => [id, id]));
    const find = x => { while (parent.get(x) !== x) x = parent.get(x); return x; };
    const chosen = [];
    const used = new Set();
    for (const e of entries) {                       // 最大权重生成森林
      if (chosen.length >= cap) break;
      if (!parent.has(e.a) || !parent.has(e.b)) continue;
      const ra = find(e.a);
      const rb = find(e.b);
      if (ra === rb) continue;
      parent.set(ra, rb);
      chosen.push(e);
      used.add(e);
    }
    for (const e of entries) {                       // 再补充足够强的边
      if (chosen.length >= cap) break;
      if (!used.has(e) && e.w >= maxW * 0.25) chosen.push(e);
    }
    return chosen.map(({ a, b, w }) => {
      const ab = dirMap.get(`${a}>${b}`) || 0;
      const ba = dirMap.get(`${b}>${a}`) || 0;
      return ab >= ba ? [a, b, w] : [b, a, w];
    });
  };

  const collectContainerChildren = (containerId, groups, systems, outMap) => {
    outMap.set(containerId, [...(groups || []).map(g => g.id), ...(systems || []).map(s => s.id)]);
    for (const g of groups || []) collectContainerChildren(g.id, g.groups, g.systems, outMap);
  };
  // 文件 → 完整链（星系、各级星团、恒星）；未提升的文件只到星团层
  const fullChain = filePath => {
    const sysId = fileToSystemId.get(filePath);
    if (sysId && systemToChainIds.has(sysId)) return systemToChainIds.get(sysId);
    return fileToGroupChain.get(filePath) || null;
  };

  for (const cDef of clustersDef) {
    const containerChildren = new Map();
    collectContainerChildren(cDef.id, cDef.groups, [], containerChildren);
    const perContainer = new Map();
    for (const cid of containerChildren.keys()) perContainer.set(cid, new Map());

    for (const edge of fileImports) {
      const chainA = fullChain(edge.from);
      const chainB = fullChain(edge.to);
      if (!chainA || !chainB || chainA[0] !== cDef.id || chainB[0] !== cDef.id) continue;
      let k = 0;
      while (k + 1 < chainA.length && k + 1 < chainB.length && chainA[k + 1] === chainB[k + 1]) k++;
      const childA = chainA[k + 1];
      const childB = chainB[k + 1];
      if (!childA || !childB || childA === childB) continue;
      const dirMap = perContainer.get(chainA[k]);
      if (!dirMap) continue;
      const key = `${childA}>${childB}`;
      dirMap.set(key, (dirMap.get(key) || 0) + 1);
    }

    const containerLinks = {};
    for (const [cid, childIds] of containerChildren.entries()) {
      if (childIds.length < 2) continue;
      const cap = Math.min(cid === cDef.id ? 6 : 8, childIds.length + 2);
      const picked = pickWeightedLinks(perContainer.get(cid) || new Map(), childIds, cap);
      if (picked.length) containerLinks[cid] = picked;
    }
    cDef.containerLinks = containerLinks;
    cDef.internalLinks = containerLinks[cDef.id] || [];
  }

  // 星系之间的依赖（L1 主干）：跨星系 import 聚合，最多 8 条
  const galaxyDir = new Map();
  for (const edge of fileImports) {
    const ga = galaxyOfFile.get(edge.from);
    const gb = galaxyOfFile.get(edge.to);
    if (!ga || !gb || ga === gb) continue;
    const key = `${ga}>${gb}`;
    galaxyDir.set(key, (galaxyDir.get(key) || 0) + 1);
  }
  // 恒星级关系（聚焦模式按依赖方向展开用）：文件 import 经“文件 → 所属恒星”（含伴星文件）聚合，[from, to, 权重]，from 依赖 to
  const starDir = new Map();
  for (const edge of fileImports) {
    const sa = fileToSystemId.get(edge.from);
    const sb = fileToSystemId.get(edge.to);
    if (!sa || !sb || sa === sb) continue;
    const key = `${sa}>${sb}`;
    starDir.set(key, (starDir.get(key) || 0) + 1);
  }
  const starLinks = [...starDir.entries()]
    .map(([key, w]) => { const [a, b] = key.split('>'); return [a, b, w]; })
    .sort((x, y) => (y[2] - x[2]) || x[0].localeCompare(y[0]) || x[1].localeCompare(y[1]))
    .slice(0, 1500);

  applyComplexityScale(clustersDef);
  const galaxyLinks = pickWeightedLinks(galaxyDir, clustersDef.map(c => c.id), 8).filter(([, , w]) => w >= 2);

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
      hiddenFileCount: Math.max(0, filesMap.size - allSystems.length),
      ignoredTestFiles,
      cycleCount: redViolations.length,
    },
    liveDataset: {
      label: `实时仓库 (${filesMap.size} 文件)`,
      initialAgents,
      clustersDef,
      galaxyLinks,
      starLinks,
      redViolations,
      queryPresets,
      aiFleetDefs,
    },
  };
}

function collectSystemLookup(clustersDef) {
  const fileToSystem = new Map();
  const walkGroups = (groups, galaxyId) => {
    for (const group of groups || []) {
      for (const sys of group.systems || []) {
        if (sys?.star) fileToSystem.set(sys.star, { systemId: sys.id, galaxyId, groupId: group.id, sys });
        for (const cf of sys?.companionFiles || []) {
          if (cf && !fileToSystem.has(cf)) fileToSystem.set(cf, { systemId: sys.id, galaxyId, groupId: group.id, sys });
        }
      }
      walkGroups(group.groups, galaxyId);
    }
  };
  for (const gal of clustersDef || []) walkGroups(gal.groups, gal.id);
  return fileToSystem;
}

function mergeDrift(a, b) {
  if (a === 'red' || b === 'red') return 'red';
  if (a === 'light_red' || b === 'light_red') return 'light_red';
  return null;
}

/**
 * Enrich a galaxy-3d diagram with a functional-code hybrid nebula layer
 * sourced from branch spec .md, blueprint alignment bindings, user watches, and drift overlays.
 */
export function enrichGalaxyWithFunctionalLayer(diagram, {
  branchSpec = null,
  blueprintReports = [],
  watches = [],
  driftOverlays = null,
} = {}) {
  if (!diagram?.liveDataset) return diagram;
  const decorated = structuredClone(diagram);
  const byFile = driftOverlays?.byFile || {};
  const byModule = driftOverlays?.byModule || {};

  // A star is red because of the files a violation names, not because it sits in the same module.
  // Only a module whose drift names no files at all (e.g. a missing planned dependency) falls back
  // to tinting the whole module.
  const modulesWithFileEvidence = new Set(
    Object.keys(byModule).filter(mod => Object.keys(byFile).some(file => file === mod || file.startsWith(mod + '/'))),
  );
  const driftForFile = file => {
    if (!file) return null;
    if (byFile[file]?.visualState) return byFile[file].visualState;
    for (const [mod, info] of Object.entries(byModule)) {
      if ((file === mod || file.startsWith(mod + '/')) && !modulesWithFileEvidence.has(mod)) return info.visualState;
    }
    return null;
  };

  // Propagate driftState into nested groups and star systems
  const decorateGroups = groups => {
    let groupDrift = null;
    for (const group of groups || []) {
      let localDrift = null;
      for (const sys of group.systems || []) {
        let sysDrift = driftForFile(sys.star);
        for (const cf of sys.companionFiles || []) sysDrift = mergeDrift(sysDrift, driftForFile(cf));
        if (sysDrift) {
          sys.driftState = sysDrift;
          localDrift = mergeDrift(localDrift, sysDrift);
        }
      }
      const childDrift = decorateGroups(group.groups);
      localDrift = mergeDrift(localDrift, childDrift);
      if (localDrift) group.driftState = localDrift;
      groupDrift = mergeDrift(groupDrift, localDrift);
    }
    return groupDrift;
  };
  for (const gal of decorated.liveDataset.clustersDef || []) {
    const galDrift = decorateGroups(gal.groups);
    if (galDrift) gal.driftState = mergeDrift(gal.driftState || null, galDrift);
  }

  const fileToSystem = collectSystemLookup(decorated.liveDataset.clustersDef);
  const featureNodes = [];
  const hybridLinks = [];
  const ghostSystems = [];

  // 1. Blueprint items -> functional nodes + ghost systems for planned items
  for (const report of blueprintReports || []) {
    for (const item of report?.items || []) {
      const featureId = `feat:bp:${report.blueprintId}:${item.id}`;
      const matchedFiles = item.matchedFiles || [];
      const targetSystemIds = [];
      let nodeDrift = null;
      for (const file of matchedFiles) {
        const d = driftForFile(file);
        nodeDrift = mergeDrift(nodeDrift, d);
        const hit = fileToSystem.get(file);
        if (hit) {
          targetSystemIds.push(hit.systemId);
          hybridLinks.push({
            fromFeatureId: featureId,
            toSystemId: hit.systemId,
            file,
            kind: 'implements',
            ...(d ? { driftState: d } : {}),
          });
        }
      }
      if (item.status === 'planned') {
        const ghostId = `ghost:${report.blueprintId}:${item.id}`;
        ghostSystems.push({
          id: ghostId,
          featureId,
          name: `${item.label}（规划）`,
          blueprintId: report.blueprintId,
          targetPaths: item.targetPaths || [],
          isGhost: true,
        });
        hybridLinks.push({
          fromFeatureId: featureId,
          toSystemId: ghostId,
          file: (item.targetPaths || [])[0] || null,
          kind: 'planned-ghost',
        });
      }
      featureNodes.push({
        id: featureId,
        label: item.label,
        source: 'blueprint',
        blueprintId: report.blueprintId,
        status: item.status,
        matchedFiles,
        matchedModules: item.matchedModules || [],
        targetSystemIds: [...new Set(targetSystemIds)],
        ...(nodeDrift ? { driftState: nodeDrift } : {}),
      });
    }
  }

  // 2. Branch spec .md feature lines & focusPaths
  if (branchSpec?.exists && (branchSpec.featureLines?.length || branchSpec.focusPaths?.length)) {
    const matchedFiles = [];
    const targetSystemIds = [];
    let specDrift = null;
    for (const [file, hit] of fileToSystem.entries()) {
      const inFocus = (branchSpec.focusPaths || []).some(p => file === p || file.startsWith(p + '/'));
      if (!inFocus) continue;
      matchedFiles.push(file);
      targetSystemIds.push(hit.systemId);
      const d = driftForFile(file);
      specDrift = mergeDrift(specDrift, d);
      hybridLinks.push({
        fromFeatureId: `feat:branch:${branchSpec.branchSlug}`,
        toSystemId: hit.systemId,
        file,
        kind: 'branch-feature',
        ...(d ? { driftState: d } : {}),
      });
    }
    featureNodes.push({
      id: `feat:branch:${branchSpec.branchSlug}`,
      label: branchSpec.title || `分支功能线 · ${branchSpec.branch}`,
      source: 'branch-spec',
      branch: branchSpec.branch,
      featureLines: branchSpec.featureLines || [],
      focusPaths: branchSpec.focusPaths || [],
      matchedFiles: matchedFiles.sort(),
      targetSystemIds: [...new Set(targetSystemIds)],
      ...(specDrift ? { driftState: specDrift } : {}),
    });
  }

  // 3. User-subscribed watches
  for (const watch of watches || []) {
    const featureId = `feat:watch:${watch.id}`;
    const matchedFiles = [];
    const targetSystemIds = [];
    let watchDrift = null;
    for (const [file, hit] of fileToSystem.entries()) {
      const hitPath = (watch.paths || []).some(p => file === p || file.startsWith(p + '/'));
      if (!hitPath) continue;
      matchedFiles.push(file);
      targetSystemIds.push(hit.systemId);
      const d = driftForFile(file);
      watchDrift = mergeDrift(watchDrift, d);
      hybridLinks.push({
        fromFeatureId: featureId,
        toSystemId: hit.systemId,
        file,
        kind: 'watches',
        ...(d ? { driftState: d } : {}),
      });
    }
    featureNodes.push({
      id: featureId,
      label: watch.title,
      source: 'watch',
      watchId: watch.id,
      paths: watch.paths || [],
      matchedFiles: matchedFiles.sort(),
      targetSystemIds: [...new Set(targetSystemIds)],
      ...(watchDrift ? { driftState: watchDrift } : {}),
    });
  }

  decorated.liveDataset.functionalLayer = {
    mode: 'functional-code-hybrid',
    branch: branchSpec?.branch || driftOverlays?.branch || 'default',
    featureNodes,
    hybridLinks,
    ghostSystems,
  };
  decorated.meta = {
    ...decorated.meta,
    title: '功能-代码混合星云 3D',
    hybridFunctionalNodes: featureNodes.length,
    hybridLinks: hybridLinks.length,
    ghostCount: ghostSystems.length,
    driftAlertCount: driftOverlays?.summary?.alert || 0,
    driftDeferredCount: driftOverlays?.summary?.deferred || 0,
  };
  return decorated;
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
  const safePanel = panelJs().replace(/<\/script/gi, '<\\/script');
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
  ${safePanel ? `<script>${safePanel}</script>` : ''}
</body>
</html>
`;
}
