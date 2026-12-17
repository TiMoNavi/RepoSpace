import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const evidence = path.join(root, 'simulation', 'browser-results');
const tmp = path.join(evidence, 'tmp');
const origin = process.env.ARCHIFY_REPLAY_URL || 'http://127.0.0.1:4196';
const latestRunPath = path.join(root, 'simulation', 'latest-run.json');
const browserPath = process.env.ARCHIFY_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const notes = [];
const pageErrors = [];
const consoleErrors = [];
const failedResources = [];
let browser;
let context;
let page;
let checksPassed = false;
let health = null;

function note(name, details = {}) {
  notes.push({ check: name, ...details });
}

async function chartTimeIds(page) {
  return page.locator('#timeline [data-event]').evaluateAll(items => items.map(item => item.getAttribute('data-event')));
}

async function selectChart(page, id) {
  const tab = page.locator('nav.tabs [data-view="' + id + '"]');
  await tab.waitFor({ state: 'visible', timeout: 10_000 });
  await tab.click();
  await page.waitForFunction(expected => document.querySelector('nav.tabs [data-view].active')?.getAttribute('data-view') === expected, id);
  await page.waitForFunction(() => Boolean(document.querySelector('#timeline')));
}

async function assertTimeline(page, id, historyEvents) {
  const historyId = id.startsWith('custom:') ? 'custom-' + id.slice(7) : id;
  const expected = historyEvents
    .filter(event => event.charts.some(chart => chart.id === historyId))
    .map(event => event.id)
    .reverse();
  const actual = await chartTimeIds(page);
  assert.deepEqual(actual, expected, '逐图时间轴应只包含该图实际变化的版本，且顺序与历史 API 一致：' + id);
  note('图表时间轴与历史 API 一致', { diagram: historyId, events: actual });
  return actual;
}

async function checkInteractiveView(frame, diagramType) {
  const body = frame.locator('body');
  await body.waitFor({ state: 'visible', timeout: 25_000 });
  const responseText = await body.innerText({ timeout: 15_000 });
  assert.ok(responseText.trim().length > 0, '历史图画面不应为空：' + diagramType);
  if (diagramType === 'dependency-3d' || diagramType === 'custom-3d') {
    const actual = await frame.locator('body canvas').count();
    const emptyState = /尚无 JS 或 TS 源文件/.test(responseText);
    assert.ok(actual > 0 || emptyState, '3D 图应显示交互 Canvas 或清晰空状态');
    if (actual > 0) {
      const fallback = await frame.locator('.a3d-fallback').count();
      assert.equal(fallback, 0, '浏览器应能绘制 Archify 3D 交互图');
    }
    return { bodyLength: responseText.length, canvasCount: actual };
  }
  const svgCount = await frame.locator('body svg').count();
  const emptyState = /尚无可展示的功能模块|尚未找到这条链路的调用|尚无 JS 或 TS 源文件/.test(responseText);
  assert.ok(svgCount > 0 || emptyState, '交互图应显示 Archify SVG 或语义明确的空状态：' + diagramType);
  return { bodyLength: responseText.length, svgCount };
}

try {
  await fs.mkdir(tmp, { recursive: true });
  await fs.mkdir(evidence, { recursive: true });
  // Keep Chrome's profile, caches, downloads and temporary files within the isolated copy.
  process.env.TEMP = tmp;
  process.env.TMP = tmp;
  health = await fetch(origin + '/health').then(response => {
    assert.equal(response.status, 200, '隔离 watcher 必须在 4196 上提供服务');
    return response.json();
  });
  assert.ok(health.ready, 'watcher 索引完成后才能开始浏览器验证');
  const historyPayload = await fetch(origin + '/api/history?limit=100').then(response => response.json());
  const latestRun = JSON.parse(await fs.readFile(latestRunPath, 'utf8'));
  const reportPath = path.resolve(root, latestRun.report);
  assert.ok(reportPath.startsWith(path.join(root, 'simulation') + path.sep), 'latest-run 指向的回放报告必须位于隔离 simulation 子目录');
  const reportText = await fs.readFile(reportPath, 'utf8');
  const simulation = JSON.parse(reportText);
  assert.ok(simulation.passed ?? simulation.allChecksPassed, '实际 watcher 回放需先通过其阶段断言');
  assert.ok(historyPayload.total > 0, '实际文件增量需生成历史版本');
  const historyEvents = historyPayload.events;
  const ids = new Set(historyEvents.flatMap(event => event.charts.map(chart => chart.id)));
  const required = ['dependency-3d', 'functional-architecture', 'file-tree', 'custom-visualization-plan', 'custom-visualization-flow'];
  for (const id of required) assert.ok(ids.has(id), '端到端场景应产生图表 ' + id);

  browser = await chromium.launch({
    headless: true,
    executablePath: browserPath,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--enable-unsafe-swiftshader'],
  });
  context = await browser.newContext({ viewport: { width: 1600, height: 1024 }, deviceScaleFactor: 1 });
  page = await context.newPage();
  page.on('pageerror', error => pageErrors.push(error.stack || error.message));
  page.on('console', message => {
    if (message.type() === 'error') consoleErrors.push({ text: message.text(), location: message.location() });
  });
  page.on('response', response => {
    if (response.status() >= 400) failedResources.push({ status: response.status(), url: response.url() });
  });
  await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
  await page.locator('nav.tabs [data-view]').first().waitFor({ state: 'visible', timeout: 30_000 });
  await page.locator('#timeline').waitFor({ state: 'visible', timeout: 30_000 });
  const catalog = await fetch(origin + '/api/catalog').then(response => response.json());
  assert.ok(catalog.diagrams.length >= 5, '首页应显示内置图和测试创建的自定义图');
  await page.screenshot({ path: path.join(evidence, 'dashboard.png'), fullPage: true });

  for (const diagram of catalog.diagrams) {
    await selectChart(page, diagram.id);
    const expectedHistoryId = diagram.id.startsWith('custom:') ? 'custom-' + diagram.id.slice(7) : diagram.id;
    const chartEvents = historyEvents.filter(event => event.charts.some(chart => chart.id === expectedHistoryId));
    const actual = await assertTimeline(page, diagram.id, historyEvents);
    assert.equal(actual.length, chartEvents.length, '时间轴节点数须等于图表的变更次数');
    if (!chartEvents.length) continue;
    const selectedId = actual.at(-1);
    const point = page.locator('#timeline [data-event="' + selectedId + '"]');
    await point.locator('circle').click();
    const frame = page.locator('iframe#view');
    await page.waitForFunction(id => (document.querySelector('iframe#view')?.getAttribute('src') || '').includes(id), selectedId);
    const detail = await fetch(origin + '/api/history/' + selectedId).then(response => response.json());
    const chartRecord = detail.diagrams.find(entry => entry.id === expectedHistoryId);
    assert.ok(chartRecord, '所选时间轴版本应包含该图');
    const view = await checkInteractiveView(frame.contentFrame(), diagram.type);
    note('选择图表时间点打开对应的可交互历史视图', { diagram: diagram.id, eventId: selectedId, view });
  }

  // Open each major diagram's most recent record and verify refresh preserves it
  // through its own time cursor and active diagram.
  const stableId = 'functional-architecture';
  await selectChart(page, stableId);
  const stableEvents = await assertTimeline(page, stableId, historyEvents);
  const stableEvent = stableEvents.at(-1);
  await page.locator('#timeline [data-event="' + stableEvent + '"] circle').click();
  await page.locator('iframe#view').waitFor();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(expected => new URL(location.href).searchParams.get('view') === expected, stableId);
  await page.waitForFunction(expected => [...document.querySelectorAll('#timeline [data-event]')].some(node => node.dataset.event === expected && node.classList.contains('selected')), stableEvent);
  note('刷新后保留所选图及历史时刻', { diagram: stableId, eventId: stableEvent });
  await page.locator('#live').click();
  await page.waitForFunction(() => !document.querySelector('#timeline [data-event].selected'));
  note('返回最新图按钮回到实时版本');

  // The 3D, functional architecture and newly enrolled local flow should share
  // the same watcher change ID, then all render both snapshots in the replay UI.
  const mergedStage = simulation.stages.find(stage => {
    const charts = new Set(stage.diagrams);
    return charts.has('dependency-3d') && charts.has('functional-architecture') && charts.has('custom-visualization-flow');
  });
  assert.ok(mergedStage, '回放中途新建并继续更新的局部链路应与整体图同批变化');
  const merged = await fetch(origin + '/api/history/' + mergedStage.eventId).then(response => response.json());
  assert.ok(merged.diagrams.some(chart => chart.id === 'dependency-3d'));
  assert.ok(merged.diagrams.some(chart => chart.id === 'functional-architecture'));
  assert.ok(merged.diagrams.some(chart => chart.id === 'custom-visualization-flow'));
  await page.goto(origin + '/history?id=' + encodeURIComponent(merged.id), { waitUntil: 'domcontentloaded' });
  await page.locator('#tracks [data-event="' + merged.id + '"][data-chart="dependency-3d"]').waitFor({ state: 'visible', timeout: 30_000 });
  const tracks = page.locator('#tracks [data-event="' + merged.id + '"]');
  const trackIds = await tracks.evaluateAll(nodes => [...new Set(nodes.map(node => node.getAttribute('data-chart')))]);
  for (const id of ['dependency-3d', 'functional-architecture', 'custom-visualization-flow']) {
    assert.ok(trackIds.includes(id), '同一历史批次的图表必须并列出现：' + id);
    const tile = page.locator('#tracks [data-event="' + merged.id + '"][data-chart="' + id + '"]').first();
    await tile.locator('circle').click();
    const before = page.locator('.version[data-version="before"] iframe');
    const after = page.locator('.version[data-version="after"] iframe');
    await after.waitFor({ state: 'visible', timeout: 15_000 });
    const urls = await Promise.all([before.getAttribute('src'), after.getAttribute('src')]);
    const item = merged.diagrams.find(chart => chart.id === id);
    assert.ok(urls[1]?.includes('/after'), '回放的后版本应打开真实快照');
    const diffHeading = await page.locator('.diff h3').innerText();
    assert.doesNotMatch(diffHeading, /undefined|NaN/, '结构变化摘要必须以真实 diff 计数展示');
    note('结构变化摘要显示有效计数', { diagram: id, heading: diffHeading });
    if (item.beforeUrl) assert.ok(urls[0]?.includes('/before'), '历史事件须展示变化前的真实交互图');
    else {
      assert.equal(urls[0], null, '首次创建的图表不应伪造一个历史前版');
      assert.match(await page.locator('.version[data-version="before"]').innerText(), /初始版本|还没有更早版本/);
    }
    const afterView = await checkInteractiveView(after.contentFrame(), item.type);
    const beforeView = item.beforeUrl ? await checkInteractiveView(before.contentFrame(), item.type) : { noPreviousSnapshot: true };
    note('历史回放页展示图表真实前后版本', { diagram: id, eventId: merged.id, beforeView, afterView });
  }
  await page.screenshot({ path: path.join(evidence, 'replay.png'), fullPage: true });

  const play = page.locator('#play');
  const playbackPoint = page.locator('#tracks [data-event][data-chart="dependency-3d"]').first();
  await playbackPoint.locator('circle').click();
  const started = await page.locator('#tracks [data-chart="dependency-3d"] .event-dot.selected').first().evaluate(node => node.parentElement.getAttribute('data-event'));
  await play.click();
  await page.waitForFunction(previous => [...document.querySelectorAll('#tracks [data-event][data-chart="dependency-3d"] .event-dot.selected')].some(node => node.parentElement.dataset.event !== previous), started, { timeout: 10_000 });
  note('自动播放切换到后续历史事件', { from: started, to: await page.locator('#tracks [data-event][data-chart="dependency-3d"] .event-dot.selected').first().evaluate(node => node.parentElement.getAttribute('data-event')) });

  // Select the first authored version to prove its earlier state can be empty.
  const planEvents = historyEvents.filter(event => event.charts.some(chart => chart.id === 'custom-visualization-plan'));
  const firstPlan = planEvents.at(-1);
  if (firstPlan) {
    await page.goto(origin + '/history?id=' + encodeURIComponent(firstPlan.id), { waitUntil: 'domcontentloaded' });
    await page.locator('#tracks [data-event="' + firstPlan.id + '"][data-chart="custom-visualization-plan"] circle').click();
    const afterSrc = await page.locator('iframe#after').getAttribute('src');
    assert.ok(afterSrc?.includes('/after'));
  }

  assert.deepEqual(pageErrors, [], '页面脚本不得抛错');
  // Chrome may log benign WebGL/GPU diagnostics, but broken resources or
  // uncaught site exceptions remain test failures.
  const actionable = consoleErrors.filter(value => !/WebGL.*(context|software)|GPU process/i.test(value.text) && !/favicon\.ico(?:\?|$)/i.test(value.location?.url || ''));
  const actionableResources = failedResources.filter(value => !/favicon\.ico(?:\?|$)/i.test(value.url));
  assert.deepEqual(actionableResources, [], '浏览器不得出现资源请求失败');
  assert.deepEqual(actionable, [], '浏览器不得出现页面资源/脚本错误');
  checksPassed = true;
  note('页面脚本和资源错误为空', { pageErrors, consoleErrors });
} catch (error) {
  if (page) {
    try { await page.screenshot({ path: path.join(evidence, 'failure.png'), fullPage: true, timeout: 10_000 }); } catch {}
  }
  throw error;
} finally {
  const result = {
    result: checksPassed ? 'PASS' : 'FAIL',
    origin, health: typeof health === 'undefined' ? null : health,
    notes, pageErrors, consoleErrors, failedResources,
    checkedAt: new Date().toISOString(),
  };
  await fs.writeFile(path.join(evidence, 'browser-report.json'), JSON.stringify(result, null, 2) + '\n');
  await context?.close().catch(() => {});
  await browser?.close().catch(() => {});
}

console.log(JSON.stringify({ result: 'PASS', notes, evidence }, null, 2));
