#!/usr/bin/env node
// 星系图外观调试用的“层次分明”展示数据集：7 个星系 × 3~4 个星团（部分含 2 个子星团）× 3~5 颗恒星，
// 规模有差异但不悬殊，关系是手写的合理依赖（带权重与方向），结构与后端 buildGalaxyDiagram 的输出一致。
//
//   node scripts/galaxy-showcase.mjs                         写 fixtures/galaxy-showcase.json
//   node scripts/galaxy-showcase.mjs --html <out.html>       同时生成可离线打开的 HTML
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { buildGalaxy3dHtml, applyComplexityScale } from '../src/lib/galaxy-3d.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const h = (s) => createHash('sha1').update(String(s)).digest();
const rnd = (s) => h(s).readUInt32BE(0) / 0xffffffff;
const id = (prefix, s) => `${prefix}-${h(s).toString('hex').slice(0, 9)}`;

// 叶子：恒星名数组；嵌套：{ 子星团名: 恒星名数组 }
const SPEC = [
  {
    key: 'gateway', name: '接入网关', color: '#38c8ff',
    clusters: {
      '路由与限流': ['router', 'rateLimiter', 'circuitBreaker', 'retryPolicy'],
      '鉴权会话': ['oauthClient', 'tokenStore', 'sessionGuard', 'permissionMap'],
      '协议适配': { 'HTTP 适配': ['httpServer', 'middleware', 'cors'], 'gRPC 适配': ['grpcServer', 'protoCodec', 'deadline'] },
    },
  },
  {
    key: 'order', name: '订单交易', color: '#ffb347',
    clusters: {
      '下单编排': ['checkoutFlow', 'cartService', 'priceCalculator', 'couponEngine', 'orderValidator'],
      '库存': ['inventoryService', 'reservation', 'stockSync'],
      '履约': { '仓配调度': ['dispatcher', 'warehouseApi', 'routePlanner'], '售后': ['refundFlow', 'returnLabel', 'disputeCase'] },
      '订单查询': ['orderQuery', 'orderTimeline', 'exportJob'],
    },
  },
  {
    key: 'payment', name: '支付清算', color: '#5ee6b5',
    clusters: {
      '收单': ['paymentGateway', 'cardTokenizer', 'threeDSecure', 'payCallback'],
      '风控': ['riskScore', 'fraudRules', 'velocityCheck'],
      '对账结算': ['ledger', 'settlementJob', 'reconciliation', 'invoice'],
    },
  },
  {
    key: 'data', name: '数据存储', color: '#b388ff',
    clusters: {
      '仓储层': ['orderRepository', 'userRepository', 'productRepository', 'unitOfWork'],
      '缓存': ['redisClient', 'cachePolicy', 'invalidation'],
      '迁移与模式': { '模式定义': ['schema', 'entityMap', 'validators'], '迁移脚本': ['migrator', 'seedData', 'backfill'] },
    },
  },
  {
    key: 'search', name: '检索推荐', color: '#c6e65a',
    clusters: {
      '索引构建': ['indexer', 'tokenizer', 'embeddingJob', 'deltaWatcher'],
      '查询': ['searchApi', 'ranker', 'filterParser'],
      '推荐': ['recommender', 'featureStore', 'abBucket'],
    },
  },
  {
    key: 'agent', name: 'AI 智能体', color: '#ff7eb6',
    clusters: {
      '会话编排': ['agentLoop', 'planner', 'toolRouter', 'contextWindow'],
      '工具集': ['codeTool', 'browserTool', 'shellTool'],
      '记忆': { '短期记忆': ['scratchpad', 'turnBuffer', 'summarizer'], '长期记忆': ['vectorMemory', 'skillLibrary', 'recall'] },
    },
  },
  {
    key: 'ops', name: '运维观测', color: '#4d8dff',
    clusters: {
      '指标与日志': ['metrics', 'logger', 'tracer'],
      '告警': ['alertRules', 'pager', 'incidentBot'],
      '发布': ['deployer', 'featureFlags', 'canary'],
    },
  },
];

// 星系间依赖：[from, to, weight]（from 依赖 to）
const GALAXY_LINKS = [
  ['gateway', 'order', 34], ['order', 'payment', 28], ['order', 'data', 41], ['payment', 'data', 22],
  ['search', 'data', 18], ['agent', 'search', 15], ['gateway', 'agent', 9], ['ops', 'gateway', 6],
];

const SLOTS = [
  { lat: 16, lon: -16 }, { lat: 20, lon: 48 }, { lat: -24, lon: 18 }, { lat: -26, lon: -58 },
  { lat: 44, lon: 132 }, { lat: -10, lon: 120 }, { lat: -36, lon: -144 },
];

const allSystems = [];
const systemsByGalaxy = new Map();

function star(galKey, groupName, name, idx, count) {
  const sid = 'sys-' + h(`${galKey}/${groupName}/${name}`).toString('hex').slice(0, 10);
  const angle = (idx / Math.max(1, count)) * Math.PI * 2 + rnd(sid) * 0.9;
  const radius = 0.075 + (idx % 3) * 0.042 + rnd(sid + 'r') * 0.025;
  const fnCount = 2 + Math.floor(rnd(sid + 'f') * 3);
  const planets = Array.from({ length: fnCount }, (_, k) => `${name}${['Init', 'Run', 'Load', 'Emit', 'Close'][k]}()`);
  const sys = {
    id: sid,
    name,
    dx: Number((Math.cos(angle) * radius).toFixed(3)),
    dy: Number((Math.sin(angle) * radius).toFixed(3)),
    dr: Number(((rnd(sid + 'dr') - 0.5) * 0.92).toFixed(2)),
    size: Number((0.36 + rnd(sid + 's') * 0.18 + (idx === 0 ? 0.04 : 0)).toFixed(2)),
    star: `src/${galKey}/${groupName}/${name}.ts`,
    planets,
    planetLinks: planets.length > 1 ? [[0, 1]] : [],
    skills: [`${Math.round(80 + rnd(sid + 'loc') * 420)} 行代码`],
  };
  allSystems.push(sys);
  systemsByGalaxy.get(galKey).push(sys);
  return sys;
}

function groupPos(gid, i, n, depth) {
  const a = (i / Math.max(1, n)) * Math.PI * 2 + rnd(gid) * 0.65;
  const span = depth === 1 ? 0.165 : 0.145;
  return {
    dx: Number((Math.cos(a) * span).toFixed(3)),
    dy: Number((Math.sin(a) * span * 0.86).toFixed(3)),
    dr: Number(((i % 2 === 0 ? 1 : -1) * (0.34 + rnd(gid + 'dr') * 0.28)).toFixed(2)),
  };
}

// 容器内依赖：第一个子级是枢纽，其余依赖它；相邻子级之间再有一条较弱的依赖
function containerLinks(childIds, seed) {
  const links = [];
  for (let i = 1; i < childIds.length; i++) links.push([childIds[i], childIds[0], 6 + Math.round(rnd(seed + i) * 14)]);
  for (let i = 1; i + 1 < childIds.length; i += 2) links.push([childIds[i], childIds[i + 1], 2 + Math.round(rnd(seed + 'x' + i) * 5)]);
  return links;
}

// 各星系的规模差异（伴星文件倍数）：订单交易最庞大，运维观测最小
const GAL_WEIGHT = { order: 3.2, agent: 2.0, gateway: 1.2, data: 1.4, payment: 0.9, search: 0.6, ops: 0.25 };

function buildGroup(galKey, name, body, i, n, depth, linkSink) {
  const gid = id('grp', `${galKey}/${name}`);
  const pos = groupPos(gid, i, n, depth);
  if (Array.isArray(body)) {
    const systems = body.map((s, k) => star(galKey, name, s, k, body.length));
    linkSink[gid] = containerLinks(systems.map((s) => s.id), gid);
    return {
      id: gid, name, ...pos,
      subScale: Number((0.66 + Math.min(0.18, systems.length * 0.04)).toFixed(2)),
      miniStars: 50 + systems.length * 8,
      // 每颗恒星带 0~9 个伴星文件，让星团复杂度有真实的差异
      ...(() => { const hidden = systems.reduce((a, s) => a + Math.floor(Math.pow(rnd(s.id + 'h'), 1.6) * 10 * (GAL_WEIGHT[galKey] || 1)), 0); return { fileCount: systems.length + hidden, hiddenCount: hidden }; })(),
      systems,
    };
  }
  const entries = Object.entries(body);
  const groups = entries.map(([cn, cb], k) => buildGroup(galKey, cn, cb, k, entries.length, depth + 1, linkSink));
  linkSink[gid] = containerLinks(groups.map((g) => g.id), gid);
  return {
    id: gid, name, ...pos,
    subScale: 0.78,
    miniStars: 60 + groups.length * 8,
    fileCount: groups.reduce((a, g) => a + g.fileCount, 0), hiddenCount: 0,
    systems: [],
    groups,
  };
}

export function buildShowcase() {
  allSystems.length = 0;
  systemsByGalaxy.clear();
  const galIds = new Map();
  const maxClusters = Math.max(...SPEC.map((g) => Object.keys(g.clusters).length));
  const clustersDef = SPEC.map((g, gi) => {
    systemsByGalaxy.set(g.key, []);
    const gid = `gal-${g.key}`;
    galIds.set(g.key, gid);
    const links = {};
    const entries = Object.entries(g.clusters);
    const groups = entries.map(([cn, cb], k) => buildGroup(g.key, cn, cb, k, entries.length, 1, links));
    links[gid] = containerLinks(groups.map((x) => x.id), gid);
    const files = groups.reduce((a, x) => a + x.fileCount, 0);
    const ratio = entries.length / maxClusters;
    return {
      id: gid, name: g.name, color: g.color, ...SLOTS[gi],
      ...(gi === 1 ? { isGrand: true } : {}),
      fileCount: files,
      scaleFactor: Number((0.95 + ratio * 0.25 + (gi === 1 ? 0.1 : 0)).toFixed(2)),
      ellipticity: Number((1.18 + rnd(gid + 'e') * 0.18).toFixed(2)),
      tilt: Number(((rnd(gid + 't') - 0.5) * 0.85).toFixed(2)),
      starCount: 300 + entries.length * 40,
      groups,
      internalLinks: links[gid],
      containerLinks: links,
    };
  });
  applyComplexityScale(clustersDef);

  // 一个黑洞（订单 ↔ 库存的循环依赖）与一颗规划中的幽灵星
  const checkout = systemsByGalaxy.get('order')[0];
  const inventory = systemsByGalaxy.get('order').find((s) => s.name === 'inventoryService');
  inventory.id = 'sys-blackhole';
  inventory.isBlackhole = true;
  const ghostHost = clustersDef[2].groups[0];
  ghostHost.systems.push({
    id: 'sys-ghost-refund', name: 'chargebackFlow（规划）', dx: 0.14, dy: -0.09, dr: 0.65, size: 0.46,
    isGhost: true, star: 'src/payment/收单/chargebackFlow.ts', planets: ['plannedEntry()', 'schemaDraft'],
    planetLinks: [[0, 1]], skills: ['链路蓝图待实现文件'],
  });
  // 黑洞改了 id，同步修正它所在容器的连线
  for (const c of clustersDef) {
    for (const list of Object.values(c.containerLinks)) {
      for (const l of list) for (let k = 0; k < 2; k++) if (l[k] === 'sys-' + h('order/库存/inventoryService').toString('hex').slice(0, 10)) l[k] = 'sys-blackhole';
    }
  }

  const pick = (g, n) => systemsByGalaxy.get(g).slice(0, n).map((s) => s.id);
  // 恒星级关系：容器间的连线展开到两侧的代表恒星（容器 → 它的第一颗叶子恒星），再补一条手写的跨星系主链路
  const firstStar = new Map();
  const walk = (node) => {
    const leaf = (node.systems && node.systems[0]) ? node.systems[0].id : null;
    let rep = leaf;
    for (const g of node.groups || []) { const r = walk(g); if (!rep) rep = r; }
    firstStar.set(node.id, rep);
    return rep;
  };
  clustersDef.forEach(walk);
  const sysByName = new Map(allSystems.map((s) => [s.name, s.id]));
  // 标记一颗“尚未实现的规划恒星”（半透明全息幽灵态），用于验证原本架构半透明展示
  const plannedRefund = allSystems.find((s) => s.name === 'refundFlow');
  if (plannedRefund) {
    plannedRefund.isGhost = true;
    plannedRefund.status = 'planned';
  }
  const starDir = new Map();
  const addStar = (a, b, w) => {
    const x = firstStar.get(a) || a, y = firstStar.get(b) || b;
    if (!x || !y || x === y) return;
    starDir.set(`${x}>${y}`, (starDir.get(`${x}>${y}`) || 0) + w);
  };
  for (const c of clustersDef) for (const list of Object.values(c.containerLinks)) for (const [a, b, w] of list) addStar(a, b, w);
  for (const [a, b, w] of GALAXY_LINKS) addStar(galIds.get(a), galIds.get(b), w);
  [['router', 'sessionGuard', 8], ['router', 'checkoutFlow', 12], ['rateLimiter', 'redisClient', 6], ['checkoutFlow', 'inventoryService', 10],
    ['checkoutFlow', 'priceCalculator', 9], ['checkoutFlow', 'paymentGateway', 11], ['paymentGateway', 'riskScore', 7],
    ['paymentGateway', 'ledger', 6], ['checkoutFlow', 'orderRepository', 9], ['inventoryService', 'checkoutFlow', 3],
    ['ledger', 'orderRepository', 4], ['orderQuery', 'orderRepository', 5], ['searchApi', 'ranker', 6], ['recommender', 'featureStore', 5]]
    .forEach(([a, b, w]) => { const x = sysByName.get(a), y = sysByName.get(b); if (x && y) addStar(x, y, w); });
  const starLinks = [...starDir.entries()].map(([k, w]) => { const [a, b] = k.split('>'); return [a, b, w]; });
  const liveDataset = {
    label: `层次展示 (${allSystems.length} 恒星)`,
    initialAgents: 2,
    clustersDef,
    galaxyLinks: GALAXY_LINKS.map(([a, b, w]) => [galIds.get(a), galIds.get(b), w]),
    starLinks,
    plannedLinks: [
      [checkout.id, sysByName.get('refundFlow'), 2, '原规划：售后退款'],
    ].filter(([a, b]) => a && b),
    driftForks: [
      {
        from: checkout.id,
        plannedTo: sysByName.get('paymentGateway'),
        actualTo: sysByName.get('ledger'),
        plannedLabel: '原架构：走收单网关',
        reason: '越权直连账本',
        severity: 'red',
      },
      {
        from: sysByName.get('router'),
        plannedTo: sysByName.get('sessionGuard'),
        actualTo: sysByName.get('orderRepository'),
        plannedLabel: '原架构：先经鉴权',
        reason: '跳过鉴权直查仓储',
        severity: 'red',
      },
    ].filter((d) => d.from && d.actualTo),
    redViolations: [
      { from: checkout.id, to: 'sys-blackhole', shellIdx: 0, reason: '双向循环依赖', label: '双向循环依赖' },
    ],
    queryPresets: {
      'primary-flow': { label: '① 下单主链路', ids: [...pick('gateway', 2), checkout.id, ...pick('payment', 1), ...pick('data', 1)] },
      'core-hubs': { label: '② 高频核心枢纽', ids: clustersDef.map((c) => systemsByGalaxy.get(c.id.slice(4))[0].id).slice(0, 5) },
      anomaly: { label: '③ 偏离分叉与原架构', ids: [checkout.id, sysByName.get('paymentGateway'), sysByName.get('ledger'), sysByName.get('refundFlow')].filter(Boolean) },
    },
    aiFleetDefs: [
      { id: 'ship-1', name: 'Claude-01', color: '#38bdf8', targetId: checkout.id, orbitAngle: 0.35, speed: 0.14 },
      { id: 'ship-2', name: 'Codex-02', color: '#a78bfa', targetId: pick('agent', 1)[0], orbitAngle: 2.15, speed: 0.12 },
      { id: 'ship-3', name: 'Gemini-03', color: '#34d399', targetId: pick('search', 1)[0], orbitAngle: 3.65, speed: 0.13 },
      { id: 'ship-4', name: 'Cursor-04', color: '#22d3ee', targetId: pick('ops', 1)[0], orbitAngle: 4.95, speed: 0.11 },
      { id: 'ship-5', name: 'Aider-05', color: '#818cf8', targetId: pick('data', 1)[0], orbitAngle: 1.25, speed: 0.15 },
    ],
  };
  return {
    schema_version: 1,
    diagram_type: 'galaxy-3d',
    meta: {
      title: '星系知识图谱 3D · 层次展示',
      projectName: 'showcase',
      fileCount: allSystems.length,
      galaxyCount: clustersDef.length,
      starCount: allSystems.length,
      cycleCount: 1,
    },
    liveDataset,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const diagram = buildShowcase();
  const jsonOut = path.join(ROOT, 'fixtures', 'galaxy-showcase.json');
  fs.writeFileSync(jsonOut, JSON.stringify(diagram, null, 2) + '\n');
  console.log('wrote', path.relative(ROOT, jsonOut), `(${diagram.meta.galaxyCount} 星系 / ${diagram.meta.starCount} 恒星)`);
  const htmlIdx = process.argv.indexOf('--html');
  if (htmlIdx > 0 && process.argv[htmlIdx + 1]) {
    const out = path.resolve(process.argv[htmlIdx + 1]);
    fs.writeFileSync(out, await buildGalaxy3dHtml(diagram));
    console.log('wrote', out);
  }
}
