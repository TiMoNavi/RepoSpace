import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readWatcherLockRecord } from './lib/watcher-lock.mjs';

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const projectRoot = path.resolve(process.env.ARCHIFY_PROJECT_ROOT || path.join(APP_ROOT, 'vendor/archify'));
const port = Number(process.env.ARCHIFY_PORT || 4173);
const flowFile = path.resolve(process.env.ARCHIFY_FLOW || path.join(APP_ROOT, 'flows/archify-render.json'));
const dataRoot = path.resolve(process.env.ARCHIFY_OUT || path.join(APP_ROOT, 'data'));
const enabledViews = (process.env.ARCHIFY_VIEWS || 'dependency-3d,functional-architecture,file-tree,local-sequence').split(',').map(name => name.trim()).filter(Boolean);
const baseUrl = process.env.ARCHIFY_URL || 'http://127.0.0.1:' + port;
let watcherProcess;

const send = message => process.stdout.write(JSON.stringify(message) + '\n');
const result = (id, value) => send({ jsonrpc: '2.0', id, result: value });
const error = (id, code, message) => send({ jsonrpc: '2.0', id, error: { code, message } });

async function getJson(endpoint) {
  const response = await fetch(baseUrl + endpoint, { signal: AbortSignal.timeout(1000) });
  if (!response.ok) throw new Error('Archify service returned HTTP ' + response.status);
  return response.json();
}

function samePath(left, right) {
  const a = path.resolve(left).replaceAll('\\', '/');
  const b = path.resolve(right).replaceAll('\\', '/');
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

function summarizeDiagram(value) {
  if (value.graph?.modules) return {
    diagram_type: 'dependency-3d', title: '整体代码 3D 依赖图',
    modules: value.graph.modules.length, files: value.facts?.files?.length || 0,
    imports: value.facts?.imports?.length || 0, functions: value.facts?.functions?.length || 0,
    unresolved: value.facts?.unresolved || {},
    modulePreview: value.graph.modules.slice(0, 20).map(item => ({ label: item.label, files: item.files, loc: item.loc })),
    hint: '传入 detail=true 读取完整数据，或调用 archify_open_dashboard 查看交互图。',
  };
  const base = { diagram_type: value.diagram_type, title: value.meta?.title, subtitle: value.meta?.subtitle };
  if (Array.isArray(value.nodes)) return { ...base, nodes: value.nodes.length, preview: value.nodes.slice(0, 18), hint: '传入 detail=true 读取完整结构。' };
  if (Array.isArray(value.components)) return { ...base, components: value.components.length, connections: value.connections?.length || 0, preview: value.components.slice(0, 20).map(item => item.label), hint: '传入 detail=true 读取完整结构。' };
  if (Array.isArray(value.messages)) return { ...base, participants: value.participants?.length || 0, messages: value.messages.length, preview: value.messages.slice(0, 20), hint: '传入 detail=true 读取完整结构。' };
  return base;
}

async function ensureWatcher() {
  let existing = null;
  try {
    existing = await getJson('/health');
  } catch { /* Start the shared owner below. */ }
  if (existing) {
    if (!samePath(existing.projectRoot, projectRoot)) throw new Error('A different project is using ' + baseUrl + '. Set ARCHIFY_PORT and ARCHIFY_PROJECT_ROOT to the same values in every client.');
    if (existing.dataRoot && !samePath(existing.dataRoot, dataRoot)) throw new Error('The shared watcher uses a different output directory. Set ARCHIFY_OUT to ' + existing.dataRoot + ' in this MCP client.');
    if (existing.flowFile && !samePath(existing.flowFile, flowFile)) throw new Error('The shared watcher uses a different default flow file. Set ARCHIFY_FLOW to ' + existing.flowFile + ' in this MCP client.');
    if (existing.ready) return;
  }
  const lock = readWatcherLockRecord(projectRoot);
  if (lock) {
    try {
      const health = await fetch('http://127.0.0.1:' + lock.port + '/health', { signal: AbortSignal.timeout(500) }).then(response => response.ok ? response.json() : null);
      if (health?.pid === lock.pid && samePath(health.projectRoot, projectRoot)) {
        if (lock.port !== port) throw new Error('This project already has one Archify watcher on port ' + lock.port + '. Configure ARCHIFY_PORT=' + lock.port + ' in every client.');
        if (health.dataRoot && !samePath(health.dataRoot, dataRoot)) throw new Error('The shared watcher uses a different output directory. Set ARCHIFY_OUT to ' + health.dataRoot + '.');
        if (health.flowFile && !samePath(health.flowFile, flowFile)) throw new Error('The shared watcher uses a different default flow file. Set ARCHIFY_FLOW to ' + health.flowFile + '.');
      }
    } catch (error) {
      if (/already has one Archify watcher|different output directory|different default flow/.test(error.message)) throw error;
    }
  }
  if (!watcherProcess) {
    watcherProcess = spawn(process.execPath, [
      path.join(APP_ROOT, 'src/cli.mjs'), 'watch',
      '--source', projectRoot,
      '--flow', flowFile,
      '--out', dataRoot,
      '--views', enabledViews.join(','),
      '--port', String(port),
    ], { cwd: APP_ROOT, detached: true, stdio: 'ignore', windowsHide: true });
    watcherProcess.unref();
  }
  for (let attempt = 0; attempt < 600; attempt++) {
    try {
      const health = await getJson('/health');
      if (!samePath(health.projectRoot, projectRoot)) throw new Error('Port belongs to a different project at ' + health.projectRoot);
      if (health.dataRoot && !samePath(health.dataRoot, dataRoot)) throw new Error('Shared watcher uses a different output directory at ' + health.dataRoot);
      if (health.flowFile && !samePath(health.flowFile, flowFile)) throw new Error('Shared watcher uses a different default flow file at ' + health.flowFile);
      if (health.ready) return;
    } catch (error) {
      if (/different project|different output directory|different default flow/.test(error.message)) throw error;
      await new Promise(resolve => setTimeout(resolve, 200));
    }
  }
  throw new Error('Archify watcher did not become ready at ' + baseUrl);
}

async function callTool(name, args = {}) {
  await ensureWatcher();
  if (name === 'archify_status') return getJson('/api/status');
  if (name === 'archify_pending_reviews') return getJson('/api/reviews');
  if (name === 'archify_recent_changes') {
    const limit = Math.min(50, Math.max(1, Number(args.limit || 20)));
    return getJson('/api/changes?limit=' + limit);
  }
  if (name === 'archify_list_diagrams') {
    const [catalog, authored] = await Promise.all([getJson('/api/catalog'), getJson('/api/authored')]);
    return { diagrams: catalog.diagrams, savedDrafts: authored.diagrams };
  }
  if (name === 'archify_diagram') {
    const diagram = String(args.diagram || 'file-tree');
    if (diagram.startsWith('custom:')) {
      const id = diagram.slice(7);
      if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) throw new Error('Invalid custom diagram id');
      const value = await getJson('/api/authored/' + id);
      return args.detail ? value : summarizeDiagram(value);
    }
    if (!['dependency-3d', 'functional-architecture', 'file-tree', 'local-sequence'].includes(diagram)) {
      throw new Error('diagram must identify a listed Archify graph');
    }
    const value = await getJson('/api/diagrams/' + diagram + '.json');
    return args.detail ? value : summarizeDiagram(value);
  }
  if (name === 'archify_set_views') {
    const enabledViews = [...new Set(args.enabledViews || args.views || [])];
    const response = await fetch(baseUrl + '/api/views', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabledViews }),
      signal: AbortSignal.timeout(2000),
    });
    const value = await response.json();
    if (!response.ok) throw new Error(value.error || 'Unable to change enabled views');
    return value;
  }
  if (name === 'archify_set_diagram_visibility') {
    const id = String(args.id || '');
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) throw new Error('Invalid diagram id');
    const response = await fetch(baseUrl + '/api/authored/' + id + '/visibility', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ visible: Boolean(args.visible) }),
      signal: AbortSignal.timeout(2000),
    });
    const value = await response.json();
    if (!response.ok) throw new Error(value.error || 'Unable to update diagram visibility');
    return value;
  }
  if (name === 'archify_publish_diagram') {
    const response = await fetch(baseUrl + '/api/authored', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: String(args.id || ''), diagram: args.diagram, visible: args.visible !== false, mode: args.mode || 'snapshot', expectedDigest: args.expectedDigest }),
      signal: AbortSignal.timeout(30_000),
    });
    const value = await response.json();
    if (!response.ok) throw new Error(value.error || 'Archify did not accept the diagram');
    return value;
  }
  if (name === 'archify_track_user_flow') {
    const response = await fetch(baseUrl + '/api/tracked', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: String(args.id || ''), flow: args.flow, visible: args.visible !== false, expectedDigest: args.expectedDigest }),
      signal: AbortSignal.timeout(30_000),
    });
    const value = await response.json();
    if (!response.ok) throw new Error(value.error || 'Archify could not compile the tracked user flow');
    return value;
  }
  if (name === 'archify_search') {
    const query = encodeURIComponent(String(args.query || ''));
    return getJson('/api/search?q=' + query + '&limit=' + Math.min(100, Math.max(1, Number(args.limit || 30))));
  }
  if (name === 'archify_open_dashboard') {
    const view = String(args.view || 'dependency-3d');
    if (!/^(?:history|reviews|dependency-3d|functional-architecture|file-tree|local-sequence|custom:[a-z0-9][a-z0-9-]{0,63})$/.test(view)) throw new Error('Unknown Archify view');
    return { url: baseUrl + (view === 'reviews' ? '/reviews' : view === 'history' ? '/history' : '/?view=' + encodeURIComponent(view)), views: ['dependency-3d', 'functional-architecture', 'file-tree', 'local-sequence', 'custom:<diagram-id>', 'reviews', 'history'] };
  }
  throw new Error('Unknown tool ' + name);
}

const tools = [
  { name: 'archify_status', description: '读取共享 Archify 索引状态、最近一次增量更新和 token 计数。', inputSchema: { type: 'object', properties: {} } },
  { name: 'archify_pending_reviews', description: '读取受代码结构变化影响的已追踪业务流程。返回确定性变更事实和源码摘要，语义含义仍需人工或 Archify Skill 复核。', inputSchema: { type: 'object', properties: {} } },
  { name: 'archify_recent_changes', description: '读取最近持久化的增量变更摘要，适合查看新建或大幅修改的模块。仅返回路径、函数名、导入差异和源码摘要，不返回源码全文。', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 50, default: 20 } } } },
  { name: 'archify_list_diagrams', description: '列出仪表盘正在显示的图和已保存的独立 Archify 图表。', inputSchema: { type: 'object', properties: {} } },
  { name: 'archify_diagram', description: '读取图表摘要，完整结构通过 detail=true 显式请求。创作新图前使用原版 Archify Skill。', inputSchema: { type: 'object', required: ['diagram'], properties: { diagram: { type: 'string', description: '内置图表 ID 或 custom:<id>。使用 archify_list_diagrams 获取。' }, detail: { type: 'boolean', description: '返回完整图表 JSON。' } } } },
  { name: 'archify_set_views', description: '选择要持续增量生成的内置代码视图。至少保留一张。多个窗口共享更新队列。', inputSchema: { type: 'object', required: ['enabledViews'], properties: { enabledViews: { type: 'array', items: { type: 'string', enum: ['dependency-3d', 'functional-architecture', 'file-tree', 'local-sequence'] }, minItems: 1 } } } },
  { name: 'archify_set_diagram_visibility', description: '显示或隐藏 Archify Skill 创作的独立图表，隐藏时保留文件。', inputSchema: { type: 'object', required: ['id', 'visible'], properties: { id: { type: 'string' }, visible: { type: 'boolean' } } } },
  { name: 'archify_publish_diagram', description: '发布原版 Archify Skill 创作的 diagram JSON。未实现的想法使用 mode=plan 标记。更新已有 ID 时须先读取当前图表 digest 并传为 expectedDigest，避免覆盖其他窗口的修改。', inputSchema: { type: 'object', required: ['id', 'diagram'], properties: { id: { type: 'string', pattern: '^[a-z0-9][a-z0-9-]{0,63}$' }, diagram: { type: 'object' }, mode: { type: 'string', enum: ['snapshot', 'plan'], default: 'snapshot' }, visible: { type: 'boolean', default: true }, expectedDigest: { type: 'string', description: '更新已存在图表时必填。使用 archify_list_diagrams 返回的 digest。' } } } },
  { name: 'archify_search', description: '在已解析的函数和导入事实中按名称检索，返回有限结果。', inputSchema: { type: 'object', required: ['query'], properties: { query: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 100 } } } },
  { name: 'archify_open_dashboard', description: '返回实时仪表盘地址，能以一个内置图表或 custom:<id> 为初始页签。', inputSchema: { type: 'object', properties: { view: { type: 'string' } } } },
  {
    name: 'archify_track_user_flow',
    description: '登记由原版 Archify Skill 根据 repository-authoring 证据创作的用户操作流程。flow 提供 sourceFiles、participants、steps 和 trace 点。仅在作用范围或相关导入变化时更新，共享代码图谱且不调用模型。更新已有 ID 时须传 digest。未实现内容使用 archify_publish_diagram mode=plan。',
    inputSchema: { type: 'object', required: ['id', 'flow'], properties: { id: { type: 'string', pattern: '^[a-z0-9][a-z0-9-]{0,63}$' }, flow: { type: 'object' }, visible: { type: 'boolean', default: true }, expectedDigest: { type: 'string', description: '更新已存在追踪图时必填，取自 archify_list_diagrams。' } } },
  },
];
tools.push({
  name: 'archify_track_user_flow',
  description: '登记由原版 Archify Skill 根据 repository-authoring 证据创作的用户操作流程配置。flow 应含 sourceFiles、participants、steps 和 trace 点。共享代码图索引只在作用范围或相关导入变化时重新追踪并更新，不调用模型。未实现内容请使用 archify_publish_diagram mode=plan。',
  inputSchema: { type: 'object', required: ['id', 'flow'], properties: { id: { type: 'string', pattern: '^[a-z0-9][a-z0-9-]{0,63}$' }, flow: { type: 'object' }, visible: { type: 'boolean', default: true } } },
});

let line = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  line += chunk;
  const parts = line.split(/\r?\n/);
  line = parts.pop();
  for (const raw of parts) if (raw.trim()) {
    let request;
    try { request = JSON.parse(raw); }
    catch { error(null, -32700, 'Parse error'); continue; }
    handle(request).catch(exception => error(request.id ?? null, -32000, exception.message));
  }
});

async function handle(request) {
  if (request.method === 'notifications/initialized') return;
  if (request.method === 'initialize') {
    return result(request.id, {
      protocolVersion: request.params?.protocolVersion || '2024-11-05',
      capabilities: { tools: {} },
      serverInfo: { name: 'archify-incremental-code-graphs', version: '0.2.0' },
      instructions: 'The file watcher and incremental index are deterministic and do not call an AI model. Structural changes in a tracked flow create a pending semantic review with source digests. Use archify_pending_reviews and the Archify authoring Skill to inspect relevant source. Treat model conclusions as proposals. A review can only be cleared from the local dashboard after the user checks it. For a new real user workflow or an unimplemented idea, gather source evidence or mark it as a plan. Do not infer runtime behavior from planned content. All clients share one watcher.',
    });
  }
  if (request.method === 'tools/list') return result(request.id, { tools });
  if (request.method === 'tools/call') {
    try {
      const value = await callTool(request.params?.name, request.params?.arguments || {});
      return result(request.id, { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }], structuredContent: value });
    } catch (exception) {
      return error(request.id, -32000, exception.message);
    }
  }
  if (request.method === 'ping') return result(request.id, {});
  if (request.id !== undefined) return error(request.id, -32601, 'Method not found');
}
