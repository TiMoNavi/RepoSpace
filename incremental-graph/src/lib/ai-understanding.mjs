// Incremental AI code understanding.
//
// Static analysis (CodeGraph / IncrementalIndex) provides the dependency facts. This module
// asks a *real* language model for the functional classification and explanation of modules and
// keeps results cached per module. Only modules whose static facts changed are sent to the model
// again; unchanged modules keep their cached records. When no provider is reachable the status
// is recorded as unavailable and the functional architecture stays explicitly static.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const sha256 = value => createHash('sha256').update(value).digest('hex');

export const AI_STATE_FILE = 'ai-understanding.json';
export const AI_PROVIDERS = ['auto', 'ollama', 'command', 'off'];
export const AI_SYSTEM_PROMPT = [
  '你是资深软件架构分析助手。下面给出一个 TS/JS 模块的静态事实（模块路径、文件、函数名、导入与被依赖的模块）和部分源码节选。',
  '只根据给定信息，用简体中文回答，并输出一个 JSON 对象，字段如下：',
  'domain：2~8 个字的中文功能域名称，用来给模块分组。请按模块的业务职责起名（例如：核心引擎、界面视图、公共工具、测试）；必须用简短中文名词，不要包含斜杠、路径、下划线或函数名；不同职责的模块应归入不同的功能域，不要把所有模块都放进同一个域。',
  'title：不超过 16 个字的模块短标题；',
  'explanation：40~90 字的功能解释，说明该模块负责什么、与哪些模块协作，不要编造未出现的功能；不要使用 Markdown 或反引号；',
  'keyFunctions：数组，从给定函数名中挑选最多 4 个最能代表职责的函数名（必须与给定函数名完全一致）。',
  '只输出 JSON，不要输出任何其他文字。',
].join('\n');

function cleanLine(value, max) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function cleanText(value, max) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function parseModelJson(text) {
  const raw = String(text ?? '').trim();
  if (!raw) throw new Error('模型返回为空');
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [raw, fenced?.[1], raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)].filter(Boolean);
  for (const candidate of candidates) {
    try {
      const value = JSON.parse(candidate);
      if (value && typeof value === 'object' && !Array.isArray(value)) return value;
    } catch { /* try next shape */ }
  }
  throw new Error('模型返回不是有效 JSON');
}

function fileRank(file) {
  if (/\.d\.[cm]?ts$/.test(file)) return 2;
  if (/(?:^|\/)(?:tests?|__tests__)(?:\/|$)/.test(file) || /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(file)) return 1;
  return 0;
}

function readSource(projectRoot, relative, maxChars) {
  try {
    const text = fs.readFileSync(path.join(projectRoot, relative), 'utf8');
    const trimmed = text.trim();
    return trimmed.length > maxChars ? trimmed.slice(0, maxChars) + '\n…（截断）' : trimmed;
  } catch {
    return '';
  }
}

function moduleEntries(graph) {
  const byModule = new Map();
  for (const [file, fact] of graph.files) {
    const parts = file.split('/');
    const id = parts.length > 1 ? parts.slice(0, -1).slice(0, 2).join('/') : '(root)';
    if (!byModule.has(id)) byModule.set(id, []);
    byModule.get(id).push({ file, fact });
  }
  for (const list of byModule.values()) {
    list.sort((a, b) => (fileRank(a.file) - fileRank(b.file)) || (b.fact.loc - a.fact.loc) || a.file.localeCompare(b.file));
  }
  return byModule;
}

function moduleDigest(files) {
  const rows = files
    .map(({ file, fact }) => [
      file,
      fact.hash,
      fact.loc,
      (fact.functions || []).map(fn => `${fn.name}:${fn.line}:${fn.endLine}`),
      (fact.imports || []).map(entry => entry.specifier),
    ])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  return sha256(JSON.stringify(rows));
}

function moduleNeighbors(graph) {
  const outgoing = new Map();
  const incoming = new Map();
  for (const key of graph.edges.keys()) {
    const [from, to] = key.split('\0');
    if (!outgoing.has(from)) outgoing.set(from, []);
    if (!incoming.has(to)) incoming.set(to, []);
    outgoing.get(from).push(to);
    incoming.get(to).push(from);
  }
  for (const list of outgoing.values()) list.sort();
  for (const list of incoming.values()) list.sort();
  return { outgoing, incoming };
}

/** Prompt for one module. Kept compact (~<= 7 KB) so small local models still fit. */
export function buildModulePrompt(graph, moduleId, files, neighbors, { projectRoot = '', existingDomains = [], maxExcerptChars = 900 } = {}) {
  const mod = graph.modules.get(moduleId) || { files: files.length, loc: 0 };
  const lines = [];
  lines.push(`模块：${moduleId}`);
  lines.push(`规模：${mod.files} 个文件，${mod.loc} 行`);
  const fileRows = files.slice(0, 8).map(({ file, fact }) => {
    const fns = (fact.functions || []).filter(fn => fn.nesting === 0 && fn.name && !/^<.*>$/.test(fn.name)).map(fn => fn.name + '()');
    return `- ${file}（${fact.loc} 行${fns.length ? '；顶层函数：' + fns.slice(0, 8).join('、') : ''}）`;
  });
  if (files.length > 8) fileRows.push(`- …其余 ${files.length - 8} 个文件`);
  lines.push('文件：', ...fileRows);
  const out = neighbors.outgoing.get(moduleId) || [];
  const inc = neighbors.incoming.get(moduleId) || [];
  lines.push(`依赖的模块：${out.join('、') || '无'}`);
  lines.push(`被这些模块依赖：${inc.join('、') || '无'}`);
  if (existingDomains.length) lines.push(`已有功能域（仅职责相近时复用）：${existingDomains.slice(0, 16).join('、')}`);
  const excerpts = files.slice(0, 2).map(({ file }) => {
    const text = readSource(projectRoot, file, maxExcerptChars);
    return text ? `--- ${file} ---\n${text}` : null;
  }).filter(Boolean);
  if (excerpts.length) lines.push('源码节选：', ...excerpts);
  lines.push('请输出 JSON：{"domain": "...", "title": "...", "explanation": "...", "keyFunctions": ["..."]}');
  return lines.join('\n');
}

export function validateModuleResult(raw, moduleFns) {
  if (!raw || typeof raw !== 'object') throw new Error('模型结果缺少字段');
  const domain = cleanLine(raw.domain, 24).replace(/[\/\\]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^["“”'']+|["“”'']+$/g, '');
  const title = cleanLine(raw.title, 40);
  const explanation = cleanText(raw.explanation, 400).replace(/`/g, '');
  if (!domain) throw new Error('缺少 domain');
  if (explanation.length < 4) throw new Error('缺少 explanation');
  const names = new Set(moduleFns);
  const keyFunctions = (Array.isArray(raw.keyFunctions) ? raw.keyFunctions : [])
    .map(name => cleanLine(name, 80).replace(/\(\)$/, ''))
    .filter(name => names.has(name));
  return { domain, title, explanation, keyFunctions: [...new Set(keyFunctions)].slice(0, 4) };
}

async function probeOllama(endpoint) {
  try {
    const response = await fetch(`${endpoint.replace(/\/+$/, '')}/api/tags`, { signal: AbortSignal.timeout(2500) });
    if (!response.ok) return null;
    const payload = await response.json();
    const models = (payload.models || []).map(item => item.name || item.model).filter(Boolean);
    return models;
  } catch {
    return null;
  }
}

async function callOllama({ endpoint, model, prompt, timeoutMs }) {
  const body = {
    model,
    stream: false,
    format: 'json',
    messages: [
      { role: 'system', content: AI_SYSTEM_PROMPT },
      { role: 'user', content: prompt },
    ],
    options: { temperature: 0, num_ctx: 8192, num_predict: 480 },
  };
  const response = await fetch(`${endpoint.replace(/\/+$/, '')}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await response.text();
  let payload = null;
  try { payload = JSON.parse(text); } catch { /* handled below */ }
  if (!response.ok) throw new Error(payload?.error || `Ollama HTTP ${response.status}`);
  const content = payload?.message?.content;
  if (typeof content !== 'string' || !content.trim()) throw new Error('Ollama 返回为空');
  return {
    raw: content,
    promptBytes: (AI_SYSTEM_PROMPT.length + prompt.length),
    stats: {
      promptEvalCount: payload.prompt_eval_count ?? null,
      evalCount: payload.eval_count ?? null,
    },
  };
}

function runCommand(command, request, { timeoutMs, cwd }) {
  return new Promise((resolve, reject) => {
    const parts = command.trim().split(/\s+/);
    const child = spawn(parts[0], parts.slice(1), { cwd, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      reject(new Error(`AI 命令超时（${timeoutMs} ms）`));
    }, timeoutMs);
    child.once('error', error => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`无法启动 AI 命令：${error.message}`));
    });
    child.stdout.on('data', chunk => { if (stdout.length < 2_000_000) stdout += chunk.toString(); });
    child.stderr.on('data', chunk => { if (stderr.length < 20_000) stderr += chunk.toString(); });
    child.once('close', code => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(`AI 命令退出码 ${code}${stderr.trim() ? '：' + stderr.trim().slice(0, 300) : ''}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch {
        reject(new Error('AI 命令输出不是有效 JSON'));
      }
    });
    child.stdin.end(JSON.stringify(request));
  });
}

// ---- Stable functional-domain keys --------------------------------------------------------------
// A small local model names domains differently from run to run ("核心引擎" / "引擎核心"). Everything
// downstream (red tint, timeline, frozen slots, drill-down links) hangs on the domain id, so the id must
// not follow the wording: a module keeps its domain key, a new label that is only a re-wording of an
// existing one snaps onto it, and the displayed name is the majority wording of the key's modules.
const normLabel = label => String(label || '').toLowerCase().replace(/[\s·・,，、\-_/\\()（）]+/g, '');
export function sameDomainLabel(a, b) {
  const x = normLabel(a);
  const y = normLabel(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  if (short.length >= 2 && long.includes(short)) return true;
  const sa = new Set(x);
  const sb = new Set(y);
  let shared = 0;
  for (const ch of sa) if (sb.has(ch)) shared += 1;
  return shared / (sa.size + sb.size - shared) >= 0.6;
}

export function assignDomains(records, previous = { keys: {}, names: {} }) {
  const keys = {};
  const names = { ...(previous.names || {}) };
  const ids = Object.keys(records || {}).filter(id => records[id]?.domain).sort();
  const keyOfLabel = label => Object.keys(names).sort().find(key => sameDomainLabel(names[key], label)) || null;
  for (const id of ids) {
    const label = records[id].domain;
    const before = previous.keys?.[id] || null;
    const snapped = keyOfLabel(label);
    let key = snapped || before;
    if (!key) {
      key = 'dom-' + createHash('sha256').update(normLabel(label)).digest('hex').slice(0, 8);
      while (names[key] && !sameDomainLabel(names[key], label)) key += 'x';
      names[key] = label;
    }
    keys[id] = key;
  }
  // The shown name of a key is the wording most of its modules use; a tie keeps the name it already had.
  const votes = {};
  for (const id of ids) (votes[keys[id]] ||= {})[records[id].domain] = ((votes[keys[id]] || {})[records[id].domain] || 0) + 1;
  const finalNames = {};
  for (const [key, tally] of Object.entries(votes)) {
    const top = Math.max(...Object.values(tally));
    const leaders = Object.keys(tally).filter(label => tally[label] === top).sort();
    finalNames[key] = leaders.includes(names[key]) ? names[key] : leaders[0];
  }
  return { keys, names: finalNames };
}

export class AiUnderstanding {
  constructor({ projectRoot, dataRoot, provider = 'off', command = null, model = null, endpoint = null, timeoutMs = 120_000, log = () => {} } = {}) {
    this.projectRoot = path.resolve(projectRoot);
    this.dataRoot = path.resolve(dataRoot);
    this.stateFile = path.join(this.dataRoot, AI_STATE_FILE);
    this.provider = AI_PROVIDERS.includes(provider) ? provider : (provider ? 'auto' : 'off');
    this.command = command || null;
    this.model = model || null;
    this.endpoint = endpoint || process.env.ARCHIFY_AI_ENDPOINT || 'http://127.0.0.1:11434';
    this.timeoutMs = Number(timeoutMs) > 0 ? Number(timeoutMs) : 120_000;
    this.log = log;
    this.state = null;
    this.resolved = { provider: null, model: null };
  }

  get enabled() {
    return this.provider !== 'off';
  }

  load() {
    if (this.state) return this.state;
    let loaded = null;
    try {
      loaded = JSON.parse(fs.readFileSync(this.stateFile, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
    }
    this.state = {
      version: 1,
      provider: loaded?.provider || null,
      model: loaded?.model || null,
      health: loaded?.health || null,
      modules: loaded?.modules && typeof loaded.modules === 'object' ? loaded.modules : {},
      domains: loaded?.domains && typeof loaded.domains === 'object' ? { keys: loaded.domains.keys || {}, names: loaded.domains.names || {} } : { keys: {}, names: {} },
      lastRun: loaded?.lastRun || null,
      totals: loaded?.totals && typeof loaded.totals === 'object' ? loaded.totals : { runs: 0, calls: 0, promptBytes: 0, generated: 0, failed: 0 },
    };
    return this.state;
  }

  persist() {
    fs.mkdirSync(this.dataRoot, { recursive: true });
    const tmp = this.stateFile + '.tmp-' + process.pid;
    fs.writeFileSync(tmp, JSON.stringify(this.load(), null, 2) + '\n');
    fs.renameSync(tmp, this.stateFile);
  }

  /** Shape consumed by buildFunctionalArchitecture. */
  view() {
    const state = this.load();
    const health = state.health;
    const ready = this.enabled ? (health ? health.ok === true : false) : false;
    return {
      enabled: this.enabled,
      ready,
      provider: this.resolved.provider || state.provider || (this.enabled ? this.provider : null),
      model: this.resolved.model || state.model || this.model || null,
      status: !this.enabled ? 'disabled' : ready ? 'ready' : (health ? 'unavailable' : 'pending'),
      reason: health && health.ok === false ? health.reason || 'unavailable' : null,
      modules: state.modules,
      domains: Object.fromEntries(Object.entries(state.domains.keys)
        .filter(([id]) => state.modules[id])
        .map(([id, key]) => [id, { key, label: state.domains.names[key] || state.modules[id].domain }])),
    };
  }

  status() {
    const state = this.load();
    const view = this.view();
    const ids = Object.keys(state.modules);
    return {
      enabled: this.enabled,
      provider: this.provider,
      resolvedProvider: view.provider,
      model: view.model,
      ready: view.ready,
      status: view.status,
      reason: view.reason,
      health: state.health || null,
      modules: ids.length,
      aiModules: ids.filter(id => state.modules[id]?.source === 'ai').length,
      lastRun: state.lastRun || null,
      totals: state.totals,
    };
  }

  async #resolveProvider() {
    if (!this.enabled) return { ok: false, reason: 'disabled' };
    let kind = this.provider;
    if (kind === 'auto') {
      if (this.command) kind = 'command';
      else if (await probeOllama(this.endpoint)) kind = 'ollama';
      else return { ok: false, reason: '未找到可用的本地模型（设置 --ai-command 或启动 ollama）' };
    }
    if (kind === 'command') {
      if (!this.command) return { ok: false, reason: '未提供 --ai-command' };
      const exe = this.command.trim().split(/\s+/)[0];
      if (exe.includes('/') && !fs.existsSync(path.resolve(this.projectRoot, exe))) {
        return { ok: false, reason: `AI 命令不存在：${exe}` };
      }
      return { ok: true, provider: 'command', model: this.model || 'command' };
    }
    if (kind === 'ollama') {
      const models = await probeOllama(this.endpoint);
      if (!models) return { ok: false, reason: `无法连接本地模型服务 ${this.endpoint}` };
      if (!models.length) return { ok: false, reason: '本地模型服务已启动，但尚未安装模型（例如 ollama pull qwen2.5:1.5b）' };
      const wanted = this.model;
      const match = wanted
        ? models.find(name => name === wanted || name.startsWith(wanted + ':') || name.split(':')[0] === wanted)
        : models[0];
      if (!match) return { ok: false, reason: `本地未安装模型 ${wanted}（可用：${models.join('、')}）` };
      return { ok: true, provider: 'ollama', model: match };
    }
    return { ok: false, reason: `不支持的 AI provider：${this.provider}` };
  }

  /**
   * Incrementally refreshes AI understanding for modules whose static facts changed (or all
   * modules when `force` is true). Returns a summary; never throws for provider/format failures.
   */
  async refresh(graph, { trigger = 'change', snapshotId = null, force = false, skip = null } = {}) {
    if (!this.enabled) return { ok: false, skipped: true, reason: 'disabled', requested: [], generated: [], unchanged: [], removed: [], failed: [] };
    const state = this.load();
    const started = performance.now();
    const resolved = await this.#resolveProvider();
    if (!resolved.ok) {
      state.health = { ok: false, reason: resolved.reason, at: new Date().toISOString() };
      state.lastRun = {
        at: state.health.at, trigger, snapshotId, ok: false, error: resolved.reason,
        requested: [], generated: [], unchanged: Object.keys(state.modules).length, removed: [], failed: [],
        usage: { calls: 0, promptBytes: 0 }, elapsedMs: Math.round(performance.now() - started),
      };
      this.persist();
      return { ok: false, error: resolved.reason, requested: [], generated: [], unchanged: Object.keys(state.modules).length, removed: [], failed: [], usage: { calls: 0, promptBytes: 0 }, elapsedMs: state.lastRun.elapsedMs };
    }
    this.resolved = resolved;
    const byModule = moduleEntries(graph);
    const neighbors = moduleNeighbors(graph);
    const moduleIds = [...graph.modules.keys()].sort();
    const live = new Set(moduleIds);
    const removed = Object.keys(state.modules).filter(id => !live.has(id));
    for (const id of removed) delete state.modules[id];

    const digests = new Map(moduleIds.map(id => [id, moduleDigest(byModule.get(id) || [])]));
    const requested = [];
    const unchanged = [];
    // Modules that the user's own architecture (flow / ideal) already names are never sent to the model:
    // what the user said outranks a guess, and a small model must not be asked to second-guess it.
    const skipped = [];
    for (const id of moduleIds) {
      const record = state.modules[id];
      if (skip && skip.has(id)) { skipped.push(id); continue; }
      if (force || !record || record.digest !== digests.get(id)) requested.push(id);
      else unchanged.push(id);
    }
    const usage = { calls: 0, promptBytes: 0 };
    const generated = [];
    const failed = [];

    for (const id of requested) {
      const files = byModule.get(id) || [];
      const moduleFns = files.flatMap(({ fact }) => (fact.functions || []).map(fn => fn.name).filter(name => name && !/^<.*>$/.test(name)));
      // Do not inject previously assigned domains: small local models tend to copy them for every module.
      const prompt = buildModulePrompt(graph, id, files, neighbors, { projectRoot: this.projectRoot });
      const moduleStart = performance.now();
      try {
        let raw;
        let promptBytes;
        let modelStats = null;
        if (resolved.provider === 'command') {
          const payload = await runCommand(
            this.command,
            { version: 1, system: AI_SYSTEM_PROMPT, modules: [{ id, prompt }] },
            { timeoutMs: this.timeoutMs, cwd: this.projectRoot }
          );
          const first = Array.isArray(payload?.results) ? payload.results[0] : Array.isArray(payload?.entries) ? payload.entries[0] : payload;
          if (!first || typeof first !== 'object') throw new Error('AI 命令未返回结果');
          raw = first;
          promptBytes = Number(first.promptBytes) > 0 ? Number(first.promptBytes) : AI_SYSTEM_PROMPT.length + prompt.length;
          modelStats = first.stats || null;
          usage.calls += 1;
          if (!payload?.usage || Number(payload.usage.calls) !== 1) { /* command counted as one call */ }
        } else {
          const result = await callOllama({ endpoint: this.endpoint, model: resolved.model, prompt, timeoutMs: this.timeoutMs });
          raw = parseModelJson(result.raw);
          promptBytes = result.promptBytes;
          modelStats = result.stats;
          usage.calls += 1;
        }
        const valid = validateModuleResult(raw, moduleFns);
        usage.promptBytes += promptBytes;
        state.modules[id] = {
          id,
          digest: digests.get(id),
          domain: valid.domain,
          title: valid.title,
          explanation: valid.explanation,
          keyFunctions: valid.keyFunctions,
          source: 'ai',
          provider: resolved.provider,
          model: resolved.model,
          snapshotId,
          promptBytes,
          elapsedMs: Number((performance.now() - moduleStart).toFixed(1)),
          at: new Date().toISOString(),
          ...(modelStats ? { modelStats } : {}),
        };
        generated.push(id);
      } catch (error) {
        failed.push({ id, error: String(error?.message || error).slice(0, 300) });
      }
    }

    state.domains = assignDomains(state.modules, state.domains);
    const elapsedMs = Math.round(performance.now() - started);
    const ok = failed.length === 0 || generated.length > 0;
    state.provider = resolved.provider;
    state.model = resolved.model;
    state.health = { ok: failed.length === 0, ...(failed.length ? { reason: `${failed.length} 个模块理解失败：${failed[0].error}` } : {}), at: new Date().toISOString() };
    state.lastRun = {
      at: state.health.at, trigger, snapshotId, ok: failed.length === 0,
      requested, generated, unchanged, skipped, removed, failed, usage, elapsedMs,
      ...(failed.length ? { error: state.health.reason } : {}),
    };
    state.totals = {
      runs: (state.totals.runs || 0) + 1,
      calls: (state.totals.calls || 0) + usage.calls,
      promptBytes: (state.totals.promptBytes || 0) + usage.promptBytes,
      generated: (state.totals.generated || 0) + generated.length,
      failed: (state.totals.failed || 0) + failed.length,
    };
    this.persist();
    return {
      ok,
      provider: resolved.provider,
      model: resolved.model,
      requested,
      generated,
      unchanged,
      skipped,
      removed,
      failed,
      usage,
      elapsedMs,
    };
  }
}

export function aiOptionsFromEnv(env = process.env) {
  const provider = String(env.ARCHIFY_AI_PROVIDER || '').trim();
  return {
    provider: provider || (env.ARCHIFY_AI_COMMAND ? 'command' : provider === '' ? 'off' : provider),
    command: env.ARCHIFY_AI_COMMAND || null,
    model: env.ARCHIFY_AI_MODEL || null,
    endpoint: env.ARCHIFY_AI_ENDPOINT || null,
    timeoutMs: Number(env.ARCHIFY_AI_TIMEOUT_MS || 120_000),
  };
}
