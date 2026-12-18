import fs from 'node:fs';
import { threeJs } from '../../vendor/archify/modules/code-analysis/overlay/atlas.mjs';

const CLIENT_CSS_URL = new URL('../../frontends/web/views/celesketch-3d-client.css', import.meta.url);
const CLIENT_JS_URL = new URL('../../frontends/web/views/celesketch-3d-client.js', import.meta.url);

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

function safeJsonForHtml(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function inferComponentType(label, pathStr = '') {
  const s = `${label} ${pathStr}`.toLowerCase();
  if (/cli|bin|cmd|命令|入口/.test(s)) return { type: 'desktop-app', color: 'theme-1' };
  if (/render|ui|web|client|view|dashboard|图表|渲染|解说|演示|explainer|story/.test(s)) return { type: 'client', color: 'theme-1' };
  if (/analysis|cluster|core|graph|代码分析|架构/.test(s)) return { type: 'cluster', color: 'theme-2' };
  if (/server|api|mcp|backend|service/.test(s)) return { type: 'server', color: 'theme-2' };
  if (/migration|db|sql|schema|store|data|state/.test(s)) return { type: 'sql-database', color: 'theme-3' };
  if (/cache|index/.test(s)) return { type: 'cache', color: 'theme-3' };
  if (/queue|flow|watch|turn|event|worker/.test(s)) return { type: 'queue', color: 'theme-4' };
  if (/git|pr|delta|diff|history|replay/.test(s)) return { type: 'git', color: 'theme-4' };
  if (/tool|script|util|recipe|工具|迁移/.test(s)) return { type: 'compute', color: 'theme-3' };
  return { type: 'module', color: 'theme-2' };
}

function gridPositions(count, y = 0, zOffset = 0) {
  if (count <= 0) return [];
  const cols = Math.min(4, Math.ceil(Math.sqrt(count)));
  const rows = Math.ceil(count / cols);
  const out = [];
  for (let i = 0; i < count; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = Math.round((col - (cols - 1) / 2) * 2);
    const z = Math.round((row - (rows - 1) / 2) * 2) + zOffset;
    out.push([x, y, z]);
  }
  return out;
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
  const modules = Array.isArray(graph.modules) ? graph.modules : [];
  const moduleEdges = Array.isArray(graph.moduleEdges) ? graph.moduleEdges : [];
  const archComponents = Array.isArray(architecture?.components) ? architecture.components : [];
  const archConnections = Array.isArray(architecture?.connections) ? architecture.connections : [];

  const components = [];
  const connections = [];
  const seenConnKeys = new Set();

  // Level 0: functional domains (or top-level modules if no features configured)
  const topNodes = archComponents.length > 0
    ? archComponents.map(c => ({
        id: c.id,
        name: c.label || c.id,
        sublabel: c.sublabel || '',
        rawType: c.type || '',
      }))
    : modules.slice(0, 12).map(m => ({
        id: `mod-${m.id}`,
        name: m.label || m.id,
        sublabel: `${m.files || 0} files`,
        rawType: m.path || m.id,
      }));

  // Arrange Level 0 into 3 clean horizontal tiers (top: entry/UI, mid: core, bottom: tools/data)
  const topTier = [], midTier = [], lowTier = [];
  for (const node of topNodes) {
    const info = inferComponentType(node.name, node.rawType);
    const enriched = { ...node, ...info };
    if (info.type === 'desktop-app' || info.type === 'client') topTier.push(enriched);
    else if (info.type === 'sql-database' || info.type === 'cache' || info.type === 'compute' || info.type === 'git') lowTier.push(enriched);
    else midTier.push(enriched);
  }
  // Balance tiers if everything fell into one bucket
  if (!topTier.length && !lowTier.length && midTier.length > 3) {
    topTier.push(midTier.shift());
    lowTier.push(midTier.pop());
  }

  const placeTier = (list, y, z) => {
    list.forEach((item, i) => {
      const x = Math.round((i - (list.length - 1) / 2) * 2);
      components.push({
        id: item.id,
        parent: null,
        type: item.type,
        name: item.name,
        color: item.color,
        position: [x, y, z],
      });
    });
  };
  placeTier(topTier, 1, -2);
  placeTier(midTier, 0, 0);
  placeTier(lowTier, -1, 2);

  // Feature-level connections
  for (const edge of archConnections) {
    const key = `${edge.from}->${edge.to}`;
    if (!edge.from || !edge.to || edge.from === edge.to || seenConnKeys.has(key)) continue;
    seenConnKeys.add(key);
    const weight = parseInt(String(edge.label || '').match(/\d+/)?.[0] || '1', 10);
    connections.push({
      id: edge.id || `conn-${connections.length + 1}`,
      name: edge.label || 'imports',
      direction: 'forward',
      from: { componentId: edge.from },
      to: { componentId: edge.to },
      traffic: {
        thickness: weight >= 20 ? 'high' : weight >= 6 ? 'medium' : 'low',
        frequency: weight >= 15 ? 'high' : weight >= 5 ? 'medium' : 'low',
        speed: 'medium',
      },
    });
  }

  // Level 1: map code modules into their parent functional domain so clicking any domain drills down!
  if (archComponents.length > 0 && modules.length > 0) {
    const featureByLabel = new Map(archComponents.map(c => [c.label, c.id]));
    const modulesByFeature = new Map();
    const moduleIdMap = new Map();

    for (const mod of modules) {
      let parentId = null;
      for (const feat of features) {
        const paths = Array.isArray(feat.paths) ? feat.paths : [];
        if (paths.some(prefix => mod.path === prefix || mod.path.startsWith(prefix + '/'))) {
          parentId = featureByLabel.get(feat.name) || featureByLabel.get(feat.label) || null;
          if (!parentId) {
            const match = archComponents.find(c => c.id.includes(feat.id || '') || c.label === feat.name);
            parentId = match?.id || null;
          }
          break;
        }
      }
      if (!parentId) parentId = archComponents[0].id;
      if (!modulesByFeature.has(parentId)) modulesByFeature.set(parentId, []);
      modulesByFeature.get(parentId).push(mod);
    }

    for (const [parentId, mods] of modulesByFeature.entries()) {
      const sorted = [...mods].sort((a, b) => ((b.fanIn || 0) + (b.fanOut || 0) + (b.files || 0) * 0.1) - ((a.fanIn || 0) + (a.fanOut || 0) + (a.files || 0) * 0.1)).slice(0, 12);
      const positions = gridPositions(sorted.length, 0, 0);
      sorted.forEach((mod, idx) => {
        const cid = `mod_${mod.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
        moduleIdMap.set(mod.id, cid);
        const info = inferComponentType(mod.label || mod.id, mod.path || '');
        components.push({
          id: cid,
          parent: parentId,
          type: info.type,
          name: mod.label || mod.id,
          color: info.color,
          position: positions[idx],
        });
      });
    }

    for (const edge of moduleEdges) {
      const fromCid = moduleIdMap.get(edge.from);
      const toCid = moduleIdMap.get(edge.to);
      if (!fromCid || !toCid || fromCid === toCid) continue;
      const key = `${fromCid}->${toCid}`;
      if (seenConnKeys.has(key)) continue;
      seenConnKeys.add(key);
      const w = edge.weight || edge.count || 1;
      connections.push({
        id: `mconn_${connections.length + 1}`,
        name: `${w} imports`,
        direction: 'forward',
        from: { componentId: fromCid },
        to: { componentId: toCid },
        traffic: {
          thickness: w >= 12 ? 'high' : w >= 4 ? 'medium' : 'low',
          frequency: w >= 10 ? 'high' : 'medium',
          speed: 'medium',
        },
      });
    }
  }

  const document = {
    formatVersion: 1,
    name: projectName,
    theme: 'celesketch',
    components,
    connections,
  };

  return {
    schema_version: 1,
    diagram_type: 'celesketch-3d',
    meta: {
      title: '空间架构工作台 3D (Celesketch)',
      projectName,
      componentCount: components.length,
      connectionCount: connections.length,
    },
    document,
  };
}

export async function buildCelesketch3dHtml(diagram) {
  const threeSource = await threeJs();
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${diagram?.meta?.title || 'Celesketch 3D'}</title>
<style>${clientCss()}</style>
</head>
<body>
<div id="canvas-host"></div>
<div class="hud-top">
  <div class="brand-pill">
    <span class="brand-mark">▦ CELESKETCH</span>
    <span class="brand-sep">/</span>
    <span class="brand-project" id="hud-project">${diagram?.document?.name || 'Workspace'}</span>
  </div>
  <div class="hud-stats" id="hud-stats"></div>
</div>
<div class="hud-bottom">
  <button class="btn hidden" id="btn-back">‹ Back</button>
  <div class="crumb-col">
    <div class="crumb-path" id="crumb-path"></div>
    <div class="crumb-hint" id="crumb-hint"></div>
  </div>
  <button class="btn accent hidden" id="btn-enter">Enter ›</button>
  <button class="btn" id="btn-reset">Reset</button>
</div>
<div id="hover-tooltip"></div>
<script>${threeSource}</script>
<script>window.__CELESKETCH_DATA__ = ${safeJsonForHtml(diagram)};</script>
<script>${clientJs()}</script>
</body>
</html>`;
}
