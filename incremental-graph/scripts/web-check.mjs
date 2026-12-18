#!/usr/bin/env node
// Browser verification of the AI functional architecture in the real Web dashboard.
// Requires playwright-core (devDependency) and a local Chrome (`channel: 'chrome'`).
//
// Usage (from incremental-graph/, with the watcher already running):
//   node src/cli.mjs watch --source <repo> --flow flows/ai-architecture.json --out <data> \
//     --ai --ai-provider ollama --ai-model qwen2.5:1.5b --port 4190 --ui-port 4191
//   node scripts/web-check.mjs --ui http://127.0.0.1:4191 --api http://127.0.0.1:4190 \
//     --out /tmp/repospace-ai-web [--source <repo> --edit <relative file>]
//
// It opens the dashboard, checks the AI badge, the Archify explanation/source-evidence
// passport and the recursive drilldown chain (domain → module → files → functions), and
// optionally edits one source file to observe incremental AI refresh and undo.
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const option = (name, fallback = null) => {
  const eq = args.find(arg => arg.startsWith(name + '='));
  if (eq) return eq.slice(name.length + 1);
  const idx = args.indexOf(name);
  return idx >= 0 && args[idx + 1] !== undefined ? args[idx + 1] : fallback;
};
const UI = option('--ui', 'http://127.0.0.1:4191').replace(/\/+$/, '');
const API = option('--api', 'http://127.0.0.1:4190').replace(/\/+$/, '');
const OUT = path.resolve(option('--out', '/tmp/repospace-ai-web'));
const SOURCE = option('--source', null);
const EDIT = option('--edit', null);
const WAIT_MS = Number(option('--wait-ms', '90000'));

await fs.mkdir(OUT, { recursive: true });
const getJson = async (pathname) => (await fetch(API + pathname)).json();
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const report = { ui: UI, api: API, steps: [] };

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1500, height: 940 } });

async function frameByUrl(pattern) {
  for (let i = 0; i < 120; i += 1) {
    const frame = page.frames().find(item => pattern.test(item.url()));
    if (frame) return frame;
    await sleep(250);
  }
  throw new Error('frame not found: ' + pattern);
}

try {
  await page.goto(`${UI}/?view=functional-architecture`, { waitUntil: 'networkidle' }).catch(() => {});
  await sleep(2500);
  report.aiBadge = await page.locator('#ai-badge').innerText().catch(() => '');
  await page.screenshot({ path: path.join(OUT, '01-dashboard-functional.png') });

  const top = await getJson('/api/diagrams/functional-architecture.json');
  const understanding = await getJson('/api/understanding');
  report.topDiagram = {
    title: top.meta?.title, subtitle: top.meta?.subtitle,
    components: top.components?.length, connections: top.connections?.length,
  };
  report.understanding = {
    status: understanding.status, resolvedProvider: understanding.resolvedProvider, model: understanding.model,
    modules: understanding.modules, aiModules: understanding.aiModules,
  };

  // ---- Level 1: functional architecture in the iframe ----
  const topFrame = await frameByUrl(/\/view\/functional-architecture\.html/);
  const topInfo = await topFrame.evaluate(() => {
    const nodeIds = [...document.querySelectorAll('[data-node-id]')]
      .map(node => node.getAttribute('data-node-id'));
    const explanations = {};
    for (const id of nodeIds) explanations[id] = window.Archify?.explanations?.node?.(id) || null;
    return {
      url: location.href,
      nodes: nodeIds.length,
      withExplanation: Object.values(explanations).filter(Boolean).length,
      sampleExplanation: Object.values(explanations).find(Boolean) || '',
      sourceEvidenceAvailable: Boolean(window.Archify?.sourceEvidence?.available?.()),
      nodesWithSources: nodeIds.filter(id => (window.Archify?.sourceEvidence?.node?.(id) || []).length > 0).length,
      drilldownLinks: document.querySelectorAll('svg a[href$=".html"]').length,
    };
  });
  report.steps.push({ step: 'functional-top', ...topInfo });

  // Click the first explained component and confirm the passport shows prose + sources.
  const firstDomain = top.components.find(component => component.explanation && component.drilldowns?.length);
  if (firstDomain) {
    await topFrame.locator(`[data-node-id="${firstDomain.id}"]`).first().click();
    await sleep(400);
    await page.screenshot({ path: path.join(OUT, '02-passport.png') });
    const frameText = await topFrame.locator('body').innerText();
    report.steps.push({
      step: 'passport',
      node: firstDomain.id,
      label: topFrame ? await topFrame.evaluate(id => document.querySelector(`[data-node-id="${id}"]`)?.textContent?.slice(0, 80) || '', firstDomain.id) : '',
      explanationVisible: frameText.includes(String(firstDomain.explanation).slice(0, 16)),
      sourcePathVisible: (firstDomain.sources || []).slice(0, 1).some(source => frameText.includes(source.path)),
    });
  }

  // ---- Recursive drilldown: domain → module → file → functions ----
  const chain = [];
  let currentFrame = topFrame;
  for (let depth = 0; depth < 3; depth += 1) {
    const href = await currentFrame.locator('svg a[href$=".html"]').first().getAttribute('href').catch(() => null);
    if (!href) break;
    await currentFrame.locator('svg a[href$=".html"]').first().click();
    await sleep(800);
    const nextPattern = new RegExp('/view/' + href.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\.html$/, '') + '\\.html');
    let nextFrame = null;
    for (let i = 0; i < 80 && !nextFrame; i += 1) {
      nextFrame = page.frames().find(item => nextPattern.test(item.url()));
      if (!nextFrame) await sleep(250);
    }
    if (!nextFrame) break;
    currentFrame = nextFrame;
    const info = await currentFrame.evaluate(() => {
      const nodeIds = [...document.querySelectorAll('[data-node-id]')].map(node => node.getAttribute('data-node-id'));
      return {
        url: location.pathname,
        title: document.title,
        nodes: nodeIds.length,
        nodesWithSources: nodeIds.filter(id => (window.Archify?.sourceEvidence?.node?.(id) || []).length > 0).length,
        hasParentBack: Boolean(document.querySelector('svg[data-parent-href]')),
        labels: nodeIds.slice(0, 4).map(id => document.querySelector(`[data-node-id="${id}"]`)?.textContent?.slice(0, 40) || ''),
      };
    });
    chain.push(info);
    await page.screenshot({ path: path.join(OUT, `0${3 + depth}-drilldown-${['domain', 'module', 'file'][depth]}.png`) });
  }
  report.drilldown = chain;

  // ---- Incremental edit through the watcher (optional) ----
  if (SOURCE && EDIT) {
    const absolute = path.join(SOURCE, EDIT);
    const original = await fs.readFile(absolute, 'utf8');
    const before = await getJson('/api/understanding');
    await fs.writeFile(absolute, original + '\nexport function webCheckProbe() { return 1; }\n');
    const started = Date.now();
    let after = null;
    while (Date.now() - started < WAIT_MS) {
      await sleep(1000);
      const now = await getJson('/api/understanding');
      if (now.lastRun && now.lastRun.at !== before.lastRun?.at && now.lastRun.trigger === 'change') { after = now; break; }
    }
    report.incremental = after ? {
      requested: after.lastRun.requested,
      generated: after.lastRun.generated,
      unchanged: after.lastRun.unchanged?.length ?? null,
      failed: after.lastRun.failed,
      usage: after.lastRun.usage,
      elapsedMs: after.lastRun.elapsedMs,
      waitedMs: Date.now() - started,
    } : { error: 'no incremental AI run observed in time' };
    await sleep(1200);
    await page.screenshot({ path: path.join(OUT, '06-after-incremental.png') });
    report.incrementalBadge = await page.locator('#ai-badge').innerText().catch(() => '');
    // Undo: restore the file and wait for the next incremental pass.
    await fs.writeFile(absolute, original);
    const undoStart = Date.now();
    let undone = null;
    const afterAt = after?.lastRun?.at;
    while (Date.now() - undoStart < WAIT_MS) {
      await sleep(1000);
      const now = await getJson('/api/understanding');
      if (now.lastRun && now.lastRun.at !== afterAt && now.lastRun.trigger === 'change') { undone = now; break; }
    }
    if (report.incremental) {
      report.incremental.undo = undone ? {
        requested: undone.lastRun.requested,
        generated: undone.lastRun.generated,
        unchanged: undone.lastRun.unchanged?.length ?? null,
        usage: undone.lastRun.usage,
        elapsedMs: undone.lastRun.elapsedMs,
        waitedMs: Date.now() - undoStart,
      } : { error: 'no undo AI run observed in time' };
    }
    await sleep(1000);
    await page.screenshot({ path: path.join(OUT, '07-after-undo.png') });
  }
} finally {
  await browser.close();
}
await fs.writeFile(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
