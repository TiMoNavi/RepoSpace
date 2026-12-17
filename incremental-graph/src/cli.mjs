import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { IncrementalIndex, VIEW_NAMES, build3dHtml } from './lib/incremental-index.mjs';
import { DiagramHistory } from './lib/diagram-history.mjs';
import { emptyView } from './lib/empty-view.mjs';
import { acquireWatcherLock, projectLockDirectory, releaseWatcherLock } from './lib/watcher-lock.mjs';
import { AuthoredDiagrams } from './lib/authored-diagrams.mjs';

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const command = args[0] || 'build';
function option(name, fallback) {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}
const sourceRoot = path.resolve(option('--source', './fixtures/checkout-app'));
const dataRoot = path.resolve(option('--out', './data'));
const flowFile = path.resolve(option('--flow', path.join(APP_ROOT, 'flows/checkout.json')));
const port = Number(option('--port', '4173'));
const enabledViews = option('--views', VIEW_NAMES.join(',')).split(',').map(name => name.trim()).filter(Boolean);
const clients = new Set();
const publishEvent = (event, payload) => {
  const message = 'event: ' + event + '\ndata: ' + JSON.stringify(payload) + '\n\n';
  for (const client of clients) client.write(message);
};
const publishHistory = summary => {
  const message = 'id: ' + summary.cursor + '\nevent: history\ndata: ' + JSON.stringify(summary) + '\n\n';
  for (const client of clients) client.write(message);
};
const diagramHistory = new DiagramHistory({ dataRoot, onRecord: publishHistory });
const authored = new AuthoredDiagrams({ dataRoot, history: diagramHistory, onChange: change => publishEvent('authored', change) });
const readRequestBody = req => new Promise((resolve, reject) => {
  let body = '';
  req.setEncoding('utf8');
  req.on('data', chunk => { body += chunk; if (body.length > 2_000_000) reject(new Error('Request body too large')); });
  req.on('end', () => resolve(body));
  req.on('error', reject);
});
function localRequestAllowed(req) {
  const allowedHosts = new Set(['127.0.0.1:' + port, 'localhost:' + port]);
  if (!allowedHosts.has(req.headers.host)) return false;
  const origin = req.headers.origin;
  return !origin || origin === 'http://127.0.0.1:' + port || origin === 'http://localhost:' + port;
}
const index = new IncrementalIndex({
  projectRoot: sourceRoot,
  dataRoot,
  flowFile,
  enabledViews,
  history: diagramHistory,
  async onUpdate(result) {
    for (const client of clients) client.write(`event: update\ndata: ${JSON.stringify(result)}\n\n`);
    console.log(JSON.stringify({ event: 'update', changedCount: result.changed.length, treeAddedCount: result.treeAdded?.length || 0, treeDeletedCount: result.treeDeleted?.length || 0, rendered: result.rendered, changeSet: result.changeSet, counters: result.counters, files: result.files, projectFiles: result.projectFiles, indexMode: result.indexMode, sourceCandidates: result.sourceCandidates, pathCandidates: result.pathCandidates, settingsChanged: result.settingsChanged, noop: result.noop }));
    try { await authored.refreshTracked(index.graph, new Set([...result.changed, ...result.relinked]), result.changeSet); }
    catch (error) { console.error(`Tracked diagram refresh failed: ${error.stack || error}`); }
  },
});

function dashboardHtml() {
  return fs.readFileSync(path.join(APP_ROOT, 'src/dashboard.html'), 'utf8');
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Archify 增量代码图</title>'
    + '<style>*{box-sizing:border-box}body{margin:0;background:#09111f;color:#e8effa;font:14px system-ui,sans-serif}header{padding:20px 26px;border-bottom:1px solid #25334a;display:flex;gap:20px;align-items:center;flex-wrap:wrap}h1{font-size:18px;margin:0}.status{color:#91a6c4}.tabs{display:flex;gap:8px;flex-wrap:wrap}.action{background:#152239;color:#dbe8fa;border:1px solid #344763;border-radius:9px;padding:9px 13px;text-decoration:none}.action:hover{background:#2858a5}button{background:#152239;color:#dbe8fa;border:1px solid #344763;border-radius:9px;padding:9px 13px;cursor:pointer}button.active{background:#2858a5;border-color:#5591ef}main{padding:14px;height:calc(100vh - 82px)}iframe{width:100%;height:100%;border:1px solid #25334a;border-radius:12px;background:#fff}</style>'
    + '<header><h1>Archify 增量代码图</h1><span class="status" id="status">索引已启动</span><a class="action" href="/reviews">业务线复核</a><a class="action" href="/history">图表历史</a><nav class="tabs"></nav></header>'
    + '<main><iframe id="view" src="/view/dependency-3d.html"></iframe></main>'
    + '<script>const frame=document.querySelector("#view"),status=document.querySelector("#status"),nav=document.querySelector(".tabs");let diagrams=[],active="";function select(id){const item=diagrams.find(x=>x.id===id)||diagrams[0];if(!item)return;active=item.id;history.replaceState(null,"","?view="+encodeURIComponent(active));nav.querySelector(".active")?.classList.remove("active");nav.querySelector("[data-view=\\\""+CSS.escape(active)+"\\\"]")?.classList.add("active");const url=item.id.startsWith("custom:")?"/view/custom/"+item.id.slice(7)+".html":"/view/"+item.id+".html";if(!frame.src.endsWith(url))frame.src=url}async function refresh(){const response=await fetch("/api/catalog",{cache:"no-store"});const value=await response.json();diagrams=value.diagrams;nav.replaceChildren();for(const item of diagrams){const button=document.createElement("button");button.dataset.view=item.id;button.textContent=item.title;button.onclick=()=>select(item.id);nav.append(button)}select(new URLSearchParams(location.search).get("view")||active||"dependency-3d")}refresh().catch(()=>{});const es=new EventSource("/events");es.addEventListener("update",e=>{const x=JSON.parse(e.data);status.textContent=x.noop?"无变化":"已更新 "+x.changed.length+" 个文件，重绘 "+(x.rendered.join("、")||"无视图")+"，模型调用 "+x.counters.tokenCalls+" 次";if(x.settingsChanged)refresh();if(x.rendered.includes(active))frame.src=frame.src.split("?")[0]+"?v="+Date.now()});es.addEventListener("authored",e=>{const x=JSON.parse(e.data);refresh();if(active==="custom:"+x.diagram?.id)frame.src=frame.src.split("?")[0]+"?v="+Date.now()});es.onerror=()=>status.textContent="正在重连监听服务";</script></html>';
}

function historyPageHtml() {
  return fs.readFileSync(path.join(APP_ROOT, 'src/history.html'), 'utf8');
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Archify 图表历史</title>'
    + '<style>*{box-sizing:border-box}body{margin:0;background:#09111f;color:#e8effa;font:14px/1.6 system-ui,sans-serif}header{padding:20px 28px;border-bottom:1px solid #25334a;display:flex;align-items:center;gap:18px}h1{font-size:20px;margin:0}a{color:#9cc5ff}main{max-width:1180px;margin:24px auto;padding:0 20px}.muted{color:#a8bad2}.layout{display:grid;grid-template-columns:minmax(260px,360px) 1fr;gap:18px;align-items:start}.panel,article{background:#101c2e;border:1px solid #30415b;border-radius:12px;padding:16px;margin:12px 0}.event{display:block;width:100%;text-align:left;background:#142139;color:#e8effa;border:1px solid #344763;border-radius:9px;padding:12px;margin:9px 0;cursor:pointer}.event:hover,.event.active{background:#1d3c68;border-color:#5591ef}.chart{border-top:1px solid #30415b;padding:14px 0}.chart h3{margin:0 0 6px}.badge{display:inline-block;background:#1b2b44;color:#b9d4fb;padding:3px 8px;border-radius:999px;margin:2px}.items{margin:6px 0 12px;padding-left:20px;color:#c6d3e5;overflow-wrap:anywhere}.actions{display:flex;gap:12px;flex-wrap:wrap}.empty{padding:26px;background:#101c2e;border:1px solid #30415b;border-radius:12px}@media(max-width:760px){.layout{grid-template-columns:1fr}}</style>'
    + '<header><h1>图表历史</h1><a href="/">返回图表</a></header><main><p class="muted">这里记录图表实际发生变化的版本。可查看变更摘要，也可分别打开变化前后的交互图。历史只读，不会恢复或覆盖当前图表。</p><div class="layout"><section class="panel"><div id="summary" class="muted">正在读取历史记录</div><div id="events"></div></section><section id="detail" class="panel"><p class="muted">选择一条记录查看图表变化。</p></section></div></main>'
    + '<script>const summary=document.querySelector("#summary"),list=document.querySelector("#events"),detail=document.querySelector("#detail");function make(tag,text,className=""){const node=document.createElement(tag);node.textContent=text;if(className)node.className=className;return node}function itemText(item){return item.after?.label||item.after?.name||item.after?.path||item.before?.label||item.before?.name||item.before?.path||item.label||item.name||item.path||item.key||JSON.stringify(item)}async function show(id,button){list.querySelector(".active")?.classList.remove("active");button?.classList.add("active");detail.replaceChildren(make("p","正在读取这次图表变化…","muted"));const response=await fetch("/api/history/"+encodeURIComponent(id),{cache:"no-store"});const event=await response.json();if(!response.ok)throw new Error(event.error||"历史记录读取失败");detail.replaceChildren(make("h2",new Date(event.at).toLocaleString()+" · "+event.diagramCount+" 张图发生变化"));if(event.files?.length)detail.append(make("p","关联文件："+event.files.join("、"),"muted"));for(const chart of event.diagrams){const card=document.createElement("article");card.className="chart";card.append(make("h3",chart.title));for(const diff of chart.diff){card.append(make("span",diff.collection+" · 新增 "+diff.addedCount+" · 删除 "+diff.removedCount+" · 修改 "+diff.modifiedCount,"badge"));for(const [label,values] of [["新增",diff.added],["删除",diff.removed],["修改",diff.modified]])if(values.length){card.append(make("p",label+"（显示 "+values.length+" 项）","muted"));const ul=document.createElement("ul");ul.className="items";for(const value of values.slice(0,12)){const line=label==="修改"?itemText(value.before)+" → "+itemText(value.after):itemText(value);ul.append(make("li",line))}card.append(ul)}if(diff.truncated)card.append(make("p","另有 "+diff.truncated+" 项未展开","muted"))}const actions=document.createElement("div");actions.className="actions";if(chart.beforeUrl){const a=make("a","打开变化前的交互图");a.href=chart.beforeUrl;a.target="_blank";actions.append(a)}const after=make("a","打开变化后的交互图");after.href=chart.afterUrl;after.target="_blank";actions.append(after);card.append(actions);detail.append(card)}}async function load(){const response=await fetch("/api/history?limit=100",{cache:"no-store"});const payload=await response.json();summary.textContent=payload.total?"保留 "+payload.total+" 条图表变化记录":"目前还没有图表变化记录";list.replaceChildren();if(!payload.total){list.append(make("p","代码变化使图表发生更新后，记录会显示在这里。","empty"));return}for(const item of payload.events){const button=make("button",new Date(item.at).toLocaleString()+"\\n"+item.diagramCount+" 张图 · "+(item.files?.length||0)+" 个文件","event");button.onclick=()=>show(item.id,button).catch(error=>detail.replaceChildren(make("p",error.message,"muted")));list.append(button)}const wanted=new URLSearchParams(location.search).get("id");const initial=payload.events.find(item=>item.id===wanted)||payload.events[0];if(initial){const button=[...list.children].find(node=>node.textContent.startsWith(new Date(initial.at).toLocaleString()));show(initial.id,button).catch(error=>detail.replaceChildren(make("p",error.message,"muted")))}}load().catch(error=>summary.textContent=error.message);</script></html>';
}

async function renderHistorySnapshot(eventId, diagramId, side, search = '') {
  const event = diagramHistory.read(eventId);
  const chart = event?.diagrams.find(item => item.id === diagramId);
  let diagram = diagramHistory.snapshot(eventId, diagramId, side);
  if (!chart || !diagram) return null;
  const highlight = new URLSearchParams(search).get('highlight') === '1';
  let markedChanges = 0;
  if (highlight) {
    diagram = structuredClone(diagram);
    const properties = { '组件': 'components', '连接': 'connections', '节点': 'nodes', '边': 'edges', '参与者': 'participants', '消息': 'messages', '步骤': 'steps' };
    const keyOf = item => item?.path != null ? String(item.path)
      : chart.type === 'sequence' && diagram.messages?.includes(item)
        ? JSON.stringify([item?.from, item?.to, item?.label, item?.variant || 'default'])
        : item?.id != null ? String(item.id) : item?.name != null ? String(item.name)
          : item?.label != null ? String(item.label) : null;
    for (const change of chart.diff || []) {
      const property = properties[change.collection];
      if (!property || !Array.isArray(diagram[property])) continue;
      const pairs = side === 'before'
        ? [...(change.removed || []).map(item => [item.key, 'removed']), ...(change.modified || []).map(item => [item.key, 'modified'])]
        : [...(change.added || []).map(item => [item.key, 'added']), ...(change.modified || []).map(item => [item.key, 'modified'])];
      const states = new Map(pairs), occurrences = new Map();
      diagram[property] = diagram[property].map(item => {
        const base = keyOf(item), occurrence = occurrences.get(base) || 0;
        occurrences.set(base, occurrence + 1);
        const state = states.get(occurrence ? base + '#' + occurrence : base);
        if (!state) return item;
        markedChanges++;
        return { ...item, change: state };
      });
    }
  }
  const empty = emptyView(chart.type, diagram);
  let html;
  if (empty) html = empty;
  else if (chart.type === 'custom-3d') html = await build3dHtml(diagram);
  else {
  if (!/^(?:architecture|workflow|sequence|dataflow|lifecycle|erd|class|tree|timeline|waterfall)$/.test(chart.type)) return null;
  const renderer = path.join(APP_ROOT, 'vendor/archify/renderers', chart.type, 'render-' + chart.type + '.mjs');
  if (!fs.existsSync(renderer)) return null;
  const stage = await fs.promises.mkdtemp(path.join(dataRoot, '.history-render-'));
  try {
    const input = path.join(stage, 'diagram.json');
    const output = path.join(stage, 'diagram.html');
    await fs.promises.writeFile(input, JSON.stringify(diagram, null, 2) + '\n');
    await new Promise((resolve, reject) => {
      const child = spawn(process.env.ARCHIFY_NODE || process.execPath, [renderer, input, output], {
        cwd: APP_ROOT, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'],
      });
      let stderr = '';
      child.stderr.on('data', chunk => { stderr += chunk.toString(); });
      child.once('error', reject);
      child.once('close', code => code === 0 ? resolve() : reject(new Error('Historical diagram renderer failed (' + code + '): ' + stderr.trim())));
    });
    html = await fs.promises.readFile(output, 'utf8');
  } finally { await fs.promises.rm(stage, { recursive: true, force: true }); }
  }
  if (highlight && markedChanges && html) {
    const banner = '<div style="position:fixed;z-index:2147483647;top:10px;right:12px;padding:7px 11px;border:1px solid #6385b2;border-radius:9px;background:#101c2eef;color:#e8effa;font:12px system-ui;box-shadow:0 4px 18px #0005">本版本标出 ' + markedChanges + ' 个变化结构</div>';
    html = html.replace(/<body\b[^>]*>/i, match => match + banner);
  }
  return html;
}

function reviewPageHtml() {
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Archify 业务线复核</title>'
    + '<style>*{box-sizing:border-box}body{margin:0;background:#09111f;color:#e8effa;font:14px/1.6 system-ui,sans-serif}header{padding:20px 28px;border-bottom:1px solid #25334a;display:flex;align-items:center;gap:18px}h1{font-size:20px;margin:0}a{color:#9cc5ff}main{max-width:1100px;margin:24px auto;padding:0 20px}article{background:#101c2e;border:1px solid #30415b;border-radius:12px;padding:18px 20px;margin:16px 0}h2{font-size:17px;margin:0 0 6px}.muted{color:#a8bad2}.files{padding-left:20px}.files li{margin:8px 0;overflow-wrap:anywhere}.confirm{background:#2459a8;color:white;border:1px solid #5591ef;border-radius:8px;padding:10px 14px;cursor:pointer}.confirm:hover{background:#326dc4}.empty{padding:26px;background:#101c2e;border:1px solid #30415b;border-radius:12px}</style>'
    + '<header><h1>业务线语义复核</h1><a href="/">返回图表</a></header><main><p id="summary" class="muted">正在读取复核队列</p><div id="reviews"></div></main>'
    + '<script>const summary=document.querySelector("#summary"),list=document.querySelector("#reviews");function make(tag,text,className=""){const node=document.createElement(tag);node.textContent=text;if(className)node.className=className;return node}async function refresh(){const response=await fetch("/api/reviews",{cache:"no-store"});const payload=await response.json();summary.textContent=payload.total?"有 "+payload.total+" 条已追踪业务线需要复核。代码事实由索引确定，业务含义仍需你核对。":"目前没有待复核的业务线。";list.replaceChildren();for(const item of payload.reviews){const card=document.createElement("article");card.append(make("h2",item.title));card.append(make("p","图表 ID "+item.id+" · 变更 "+item.review.changeId+" · "+item.review.detectedAt,"muted"));const files=document.createElement("ul");files.className="files";for(const file of item.review.files){const added=file.functionsAdded.names.join(", ")||"无",removed=file.functionsRemoved.names.join(", ")||"无",modified=file.functionsModified.names.join(", ")||"无",imports=[...file.importsAdded,...file.importsRemoved].join(", ")||"无";files.append(make("li",file.path+"（"+file.kind+"），新增函数 "+added+"，删除函数 "+removed+"，修改函数 "+modified+"，导入变化 "+imports+(file.parseIncomplete?"，语法解析不完整":"")))}card.append(files);card.append(make("p","请先查看相关源码，并检查 AI 提出的图表修改。按钮只记录你已完成复核，不会替你改写流程内容。","muted"));const button=make("button","我已检查并完成这条复核","confirm");button.onclick=async()=>{if(!window.confirm("确认已检查源码证据和业务含义？如果流程图需要修改，请先完成修改后再确认。"))return;button.disabled=true;try{const result=await fetch("/api/reviews/"+encodeURIComponent(item.id)+"/confirm",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({changeId:item.review.changeId,expectedDigest:item.digest})});const value=await result.json();if(!result.ok)throw new Error(value.error||"确认失败");await refresh()}catch(error){summary.textContent=error.message;button.disabled=false}};card.append(button);list.append(card)}if(!payload.total&&payload.featureCoverage.unclassifiedModuleCount){list.append(make("p","另有 "+payload.featureCoverage.unclassifiedModuleCount+" 个目录尚未匹配已配置的功能规则，可让 Archify Skill 按源码证据提出分类建议。","empty"))}}refresh().catch(error=>summary.textContent=error.message);setInterval(()=>refresh().catch(()=>{}),10000);</script></html>';
}
function startServer(onShutdown = () => {}) {
  const server = http.createServer(async (req, res) => {
    if (req.method !== 'GET' && !localRequestAllowed(req)) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Request must come from the local Archify dashboard or MCP client' }));
      return;
    }
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/reviews') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(reviewPageHtml());
      return;
    }
    if (url.pathname === '/history' || url.pathname === '/replay') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(historyPageHtml());
      return;
    }
    if (url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ projectRoot: index.root, dataRoot, flowFile, port, ready: Boolean(index.state?.initialized), pid: process.pid }));
      return;
    }
    if (url.pathname === '/api/status') {
      const state = index.state;
      const pendingSemanticReviews = await authored.pendingReviewCount();
      const lastUpdate = state?.lastUpdate;
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({
        projectRoot: index.root,
        flowFile,
        ready: Boolean(state?.initialized),
        files: index.graph?.files.size || 0,
        projectFiles: state?.treeFiles.length || 0,
        counters: state?.counters || { parsedFiles: 0, renderedViews: 0, tokenCalls: 0 },
        lastUpdate: lastUpdate ? {
          at: lastUpdate.at,
          indexMode: lastUpdate.indexMode,
          changed: (lastUpdate.changed || []).slice(0, 20),
          changedCount: (lastUpdate.changed || []).length,
          truncatedChanged: Math.max(0, (lastUpdate.changed || []).length - 20),
          sourceReads: lastUpdate.sourceReads || 0,
          parsedCount: (lastUpdate.parsed || []).length,
          pathCandidates: lastUpdate.pathCandidates || 0,
          sourceCandidates: lastUpdate.sourceCandidates || 0,
          rendered: lastUpdate.rendered || [],
          changeSetId: lastUpdate.changeSet?.id || null,
        } : null,
        pendingSemanticReviews,
        featureCoverage: index.featureCoverage(),
        views: Object.keys(state?.views || {}),
        enabledViews: state?.enabledViews || VIEW_NAMES,
      }));
      return;
    }
    if (url.pathname === '/api/catalog') {
      const userDiagrams = await authored.list();
      const enabledViews = index.state?.enabledViews || VIEW_NAMES;
      const titles = { 'dependency-3d': '整体代码 3D 依赖图', 'functional-architecture': '功能架构图', 'file-tree': '源码目录概览', 'local-sequence': '局部时序图' };
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({
        diagrams: [
          ...VIEW_NAMES.filter(id => enabledViews.includes(id)).map(id => ({ id, title: titles[id], type: id })),
          ...userDiagrams.filter(item => item.visible).map(item => ({ ...item, title: (item.status ? item.status + ' · ' : '') + item.title, id: 'custom:' + item.id })),
        ],
      }));
      return;
    }
    if (url.pathname === '/api/authored') {
      if (req.method === 'GET') {
        const items = await authored.list();
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ diagrams: items }));
        return;
      }
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'GET, POST' }); res.end(); return; }
      try {
        const payload = JSON.parse(await readRequestBody(req) || '{}');
        const result = await authored.publish(String(payload.id || ''), payload.diagram, payload.visible !== false, payload.mode || 'snapshot', payload.expectedDigest);
        res.writeHead(201, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(result));
      } catch (error) {
        res.writeHead(error.message.startsWith('Diagram already exists') || error.message.startsWith('Diagram changed') ? 409 : 400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (url.pathname === '/api/reviews') {
      if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); res.end(); return; }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({
        reviews: await authored.pendingReviews(10),
        total: await authored.pendingReviewCount(),
        featureCoverage: index.featureCoverage(),
      }));
      return;
    }
    if (url.pathname === '/api/history') {
      if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); res.end(); return; }
      const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 50)));
      const after = url.searchParams.has('after') ? Number(url.searchParams.get('after')) : null;
      const events = after === null ? diagramHistory.list(limit) : diagramHistory.since(after, limit);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      const historyIndex = diagramHistory.index();
      res.end(JSON.stringify({ events, total: events.length, retained: historyIndex.events.length, cursor: historyIndex.cursor }));
      return;
    }
    const historyEventRoute = /^\/api\/history\/(history-[a-z0-9-]{1,64})$/.exec(url.pathname);
    if (historyEventRoute) {
      if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); res.end(); return; }
      const event = diagramHistory.read(historyEventRoute[1]);
      res.writeHead(event ? 200 : 404, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(event || { error: 'History entry not found' }));
      return;
    }
    const historicalViewRoute = /^\/history\/view\/(history-[a-z0-9-]{1,64})\/([a-z0-9-]{1,80})\/(before|after)$/.exec(url.pathname);
    if (historicalViewRoute) {
      try {
        const html = await renderHistorySnapshot(historicalViewRoute[1], historicalViewRoute[2], historicalViewRoute[3], url.search);
        if (!html) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('历史图表版本不可用'); return; }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(html);
      } catch (error) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('无法渲染历史图表：' + error.message);
      }
      return;
    }
    if (url.pathname === '/api/changes') {
      if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); res.end(); return; }
      const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') || 20)));
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ changes: index.recentChanges(limit) }));
      return;
    }
    const reviewRoute = /^\/api\/reviews\/([a-z0-9][a-z0-9-]{0,63})\/confirm$/.exec(url.pathname);
    if (reviewRoute) {
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); res.end(); return; }
      if (!['http://127.0.0.1:' + port, 'http://localhost:' + port].includes(req.headers.origin)) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Semantic review must be confirmed from the local Archify dashboard' }));
        return;
      }
      try {
        const payload = JSON.parse(await readRequestBody(req) || '{}');
        const review = await authored.confirmReview(reviewRoute[1], payload);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ review }));
      } catch (error) {
        res.writeHead(error.message.includes('changed since') || error.message.includes('newer change') ? 409 : 400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (url.pathname === '/api/tracked') {
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); res.end(); return; }
      try {
        const payload = JSON.parse(await readRequestBody(req) || '{}');
        const indexedAtStart = index.revision;
        const result = await authored.publishTracked(String(payload.id || ''), payload.flow, index.graph, payload.visible !== false, payload.expectedDigest);
        if (index.revision !== indexedAtStart) {
          await authored.refreshTracked(index.graph, new Set([...(payload.flow?.sourceFiles || []), ...(result.diagram.scope || [])]));
        }
        res.writeHead(201, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(result));
      } catch (error) {
        res.writeHead(error.message.startsWith('Diagram already exists') || error.message.startsWith('Diagram changed') ? 409 : 400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    const authoredRoute = /^\/api\/authored\/([a-z0-9][a-z0-9-]{0,63})(?:\/visibility)?$/.exec(url.pathname);
    if (authoredRoute) {
      try {
        const id = authoredRoute[1];
        if (url.pathname.endsWith('/visibility')) {
          if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); res.end(); return; }
          const payload = JSON.parse(await readRequestBody(req) || '{}');
          const diagram = await authored.setVisible(id, payload.visible);
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ diagram }));
        } else {
          if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); res.end(); return; }
          const diagram = await authored.read(id);
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify(diagram));
        }
      } catch (error) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (url.pathname === '/api/views') {
      if (req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ enabledViews: index.state?.enabledViews || VIEW_NAMES, views: VIEW_NAMES }));
        return;
      }
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'GET, POST' }); res.end(); return; }
      try {
        const payload = JSON.parse(await readRequestBody(req) || '{}');
        const result = await index.setEnabledViews(payload.enabledViews || payload.views || []);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ enabledViews: index.state.enabledViews, rendered: result.rendered }));
      } catch (error) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (url.pathname === '/api/search') {
      const query = (url.searchParams.get('q') || '').trim().toLowerCase();
      const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 30)));
      const matches = [];
      if (query && index.facts) {
        for (const [file, fact] of Object.entries(index.facts)) {
          for (const fn of fact.functions || []) {
            if (fn.name.toLowerCase().includes(query)) matches.push({ kind: 'function', file, ...fn });
          }
          for (const entry of fact.imports || []) {
            if (entry.specifier.toLowerCase().includes(query)) matches.push({ kind: 'import', file, ...entry });
          }
          if (matches.length >= limit) break;
        }
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ query, matches: matches.slice(0, limit) }));
      return;
    }
    const diagramMatch = /^\/api\/diagrams\/(dependency-3d|functional-architecture|file-tree|local-sequence)\.json$/.exec(url.pathname);
    if (diagramMatch) {
      try {
        const body = await fs.promises.readFile(path.join(dataRoot, 'diagrams', diagramMatch[1] + '.json'));
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(body);
      } catch {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Diagram is not available yet' }));
      }
      return;
    }
    if (url.pathname === '/api/shutdown') {
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); res.end(); return; }
      res.writeHead(202, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ stopping: true }));
      setTimeout(onShutdown, 25);
      return;
    }
    if (url.pathname === '/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write('retry: 1500\n\n');
      clients.add(res);
      const lastEventId = req.headers['last-event-id'];
      const requestedCursor = lastEventId !== undefined
        ? Number(lastEventId)
        : Number(url.searchParams.get('since') || 0);
      for (const event of diagramHistory.since(requestedCursor)) {
        res.write('id: ' + event.cursor + '\nevent: history\ndata: ' + JSON.stringify(event) + '\n\n');
      }
      res.on('close', () => clients.delete(res));
      return;
    }
    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(dashboardHtml()); return;
    }
    const match = /^\/view\/(dependency-3d|functional-architecture|file-tree|local-sequence)\.html$/.exec(url.pathname);
    if (match) {
      const file = path.join(dataRoot, 'views', `${match[1]}.html`);
      try { const body = await fs.promises.readFile(file); res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(body); }
      catch { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('视图尚未生成'); }
      return;
    }
    const customView = /^\/view\/custom\/([a-z0-9][a-z0-9-]{0,63})\.html$/.exec(url.pathname);
    if (customView) {
      try {
        const body = await fs.promises.readFile(authored.htmlPath(customView[1]));
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(body);
      } catch { res.writeHead(404); res.end('图表尚未生成'); }
      return;
    }
    res.writeHead(404); res.end('Not found');
  });
  server.listen(port, '127.0.0.1', () => console.log(`Dashboard: http://127.0.0.1:${port}`));
  return server;
}

async function watchSource() {
  const lock = await acquireWatcherLock(sourceRoot, port, { lockDirectory: projectLockDirectory(sourceRoot) });
  if (!lock.owner) {
    console.log('Watcher already active for ' + sourceRoot + ' on http://127.0.0.1:' + lock.port);
    return;
  }
  let stopWatcher = () => {};
  const server = startServer(() => stopWatcher());
  let timer;
  let maxTimer;
  let updating = false;
  const pending = new Set();
  let needsFullReconcile = false;
  let pendingFlowRead = false;
  const directoryWatchers = new Map();
  const flush = async () => {
    clearTimeout(timer); timer = null;
    clearTimeout(maxTimer); maxTimer = null;
    if (updating) return;
    const fullScan = needsFullReconcile;
    const flowChanged = pendingFlowRead;
    needsFullReconcile = false;
    pendingFlowRead = false;
    const changed = new Set(pending);
    pending.clear();
    if (!fullScan && !flowChanged && !changed.size) return;
    updating = true;
    try { await index.update(fullScan ? null : [...changed], { reconcile: fullScan, flowChanged, force: true }); }
    catch (error) { console.error(`Update failed: ${error.stack || error}`); }
    finally {
      updating = false;
      if (pending.size || pendingFlowRead || needsFullReconcile) {
        timer = setTimeout(flush, 0);
      }
    }
  };
  const reconcile = (rel, full = false, flowChanged = false) => {
    if (rel) pending.add(rel);
    needsFullReconcile ||= full;
    pendingFlowRead ||= flowChanged;
    clearTimeout(timer);
    timer = setTimeout(flush, 180);
    if (!maxTimer) maxTimer = setTimeout(flush, 1500);
  };
  const ignored = new Set(['.git', '.archify-incremental', '.archify-live', 'node_modules', 'Library', 'Temp', 'Obj', 'Logs', 'Build', 'Builds', 'dist', 'coverage', 'vendor']);
  const dataRelative = path.relative(sourceRoot, dataRoot).split(path.sep).join('/');
  if (dataRelative && dataRelative !== '..' && !dataRelative.startsWith('../') && !path.isAbsolute(dataRelative)) ignored.add(dataRelative.split('/')[0]);
  const toRelative = absolute => path.relative(sourceRoot, absolute).split(path.sep).join('/');
  const unwatchTree = directory => {
    const prefix = `${path.resolve(directory)}${path.sep}`;
    for (const [watched, watcher] of directoryWatchers) {
      if (watched === path.resolve(directory) || watched.startsWith(prefix)) {
        watcher.close();
        directoryWatchers.delete(watched);
      }
    }
  };
  const registerTree = async directory => {
    const absolute = path.resolve(directory);
    if (directoryWatchers.has(absolute)) return;
    let entries;
    try { entries = await fs.promises.readdir(absolute, { withFileTypes: true }); }
    catch (error) { if (error.code === 'ENOENT') return; throw error; }
    const watcher = fs.watch(absolute, (_event, filename) => {
      const name = filename?.toString();
      if (!name) {
        const relDirectory = toRelative(absolute);
        // A non-recursive watcher identifies the directory even when Windows
        // omits the filename, so reconcile only that subtree.
        reconcile(relDirectory || null, !relDirectory);
        return;
      }
      const changedPath = path.resolve(absolute, name);
      const rel = toRelative(changedPath);
      if (rel.split('/').some(part => ignored.has(part))) return;
      // New directories need their own watcher. Deleted trees are detached.
      fs.promises.stat(changedPath).then(stat => stat.isDirectory()
        ? registerTree(changedPath)
        : undefined).catch(error => {
        if (error.code === 'ENOENT') unwatchTree(changedPath);
        else console.error(`Watcher path check failed: ${error.message}`);
      });
      // Watch reports can arrive before writes finish, so debounce and then hash.
      reconcile(rel);
    });
    watcher.on('error', error => console.error(`Watcher error (${absolute}): ${error.message}`));
    directoryWatchers.set(absolute, watcher);
    for (const entry of entries) {
      if (!entry.isDirectory() || ignored.has(entry.name)) continue;
      await registerTree(path.join(absolute, entry.name));
    }
  };
  await registerTree(sourceRoot);
  const flowWatcher = fs.watch(path.dirname(flowFile), (_event, filename) => {
    if (filename && filename.toString() !== path.basename(flowFile)) return;
    reconcile(null, false, true);
  });
  flowWatcher.on('error', error => console.error(`Flow watcher error: ${error.message}`));
  console.log(`Watching ${sourceRoot} in ${directoryWatchers.size} directories`);
  const close = () => {
    for (const watcher of directoryWatchers.values()) watcher.close();
    flowWatcher.close();
    server.close();
    clearTimeout(timer); clearTimeout(maxTimer);
    releaseWatcherLock(lock);
    process.exit(0);
  };
  stopWatcher = close;
  process.on('SIGINT', close); process.on('SIGTERM', close);
  await index.initialize();
  console.log('Watch ready');
}

if (command === 'build') {
  const result = await index.initialize();
  console.log(JSON.stringify({ changedCount: result.changed.length, treeAddedCount: result.treeAdded?.length || 0, treeDeletedCount: result.treeDeleted?.length || 0, rendered: result.rendered, counters: result.counters, files: result.files, projectFiles: result.projectFiles, indexMode: result.indexMode, sourceCandidates: result.sourceCandidates, pathCandidates: result.pathCandidates, noop: result.noop }, null, 2));
  console.log(`Generated views in ${path.join(dataRoot, 'views')}`);
} else if (command === 'watch') {
  await watchSource();
} else {
  console.error('Usage: node src/cli.mjs <build|watch> [--source <directory>] [--flow <json>] [--out <directory>] [--port <number>]');
  process.exitCode = 2;
}
