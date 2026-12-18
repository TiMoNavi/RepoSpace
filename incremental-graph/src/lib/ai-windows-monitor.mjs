import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

function asText(value) {
  if (typeof value === 'string') return value;
  if (value === undefined || value === null) return '';
  return String(value);
}

function cleanText(value) {
  return asText(value)
    .replace(/\u001b\[[0-?]*[ -\/]*[@-~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function shorten(value, limit = 200) {
  const text = cleanText(value);
  return text.length > limit ? text.slice(0, Math.max(0, limit - 1)) + '…' : text;
}

function normalizePath(value) {
  if (!value) return '';
  try {
    return path.resolve(String(value)).replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase();
  } catch {
    return String(value).replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase();
  }
}

function isRelatedWorkspace(sessionCwd, projectRoot) {
  const a = normalizePath(sessionCwd);
  const b = normalizePath(projectRoot);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.startsWith(b + '/') || b.startsWith(a + '/')) return true;
  return false;
}

function extractContent(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map(part => {
    if (typeof part === 'string') return part;
    return asText(part?.text ?? part?.content ?? part?.input_text ?? part?.output_text);
  }).filter(Boolean).join(' ');
}

async function readHeadAndTail(filePath, maxHeadBytes = 64_000, maxTailBytes = 384_000) {
  const handle = await fs.promises.open(filePath, 'r');
  try {
    const stat = await handle.stat();
    if (stat.size <= maxHeadBytes + maxTailBytes) {
      const full = Buffer.alloc(stat.size);
      await handle.read(full, 0, stat.size, 0);
      return { text: full.toString('utf8'), stat };
    }
    const headLen = Math.min(stat.size, maxHeadBytes);
    const headBuf = Buffer.alloc(headLen);
    await handle.read(headBuf, 0, headLen, 0);
    const headEnd = headBuf.lastIndexOf(0x0a);
    const headText = (headEnd > 0 ? headBuf.subarray(0, headEnd) : headBuf).toString('utf8');

    const tailLen = Math.min(Math.max(0, stat.size - headLen), maxTailBytes);
    const tailBuf = Buffer.alloc(tailLen);
    await handle.read(tailBuf, 0, tailLen, stat.size - tailLen);
    const tailStart = tailBuf.indexOf(0x0a);
    const tailText = (tailStart >= 0 ? tailBuf.subarray(tailStart + 1) : tailBuf).toString('utf8');
    return { text: `${headText}\n${tailText}`, stat };
  } finally {
    await handle.close();
  }
}

async function listCodexJsonl(root, maxAgeMs) {
  const found = [];
  const cutoff = Date.now() - maxAgeMs;
  async function walk(current, depth) {
    if (depth > 4 || found.length >= 200) return;
    let entries;
    try {
      entries = await fs.promises.readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => b.name.localeCompare(a.name));
    for (const entry of entries) {
      if (found.length >= 200) break;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        await walk(full, depth + 1);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.jsonl')) {
        try {
          const st = await fs.promises.stat(full);
          if (st.mtimeMs >= cutoff) found.push({ filePath: full, stat: st });
        } catch {
          // ignore transient file removal
        }
      }
    }
  }
  await walk(root, 0);
  found.sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs);
  return found.slice(0, 40);
}

function extractPathsAndHints(haystack, { recentFiles, skills, mcpServers }) {
  if (!haystack) return;
  for (const match of haystack.matchAll(/(?:[A-Za-z]:[\\/]|\/)[^\"'\s<>|?*\r\n]+\.(?:mjs|cjs|js|ts|tsx|jsx|json|kt|kts|java|md|html|css|py|cs)/gi)) {
    recentFiles.add(match[0].replaceAll('\\', '/'));
  }
  for (const match of haystack.matchAll(/(?:[A-Za-z]:[\\/]|\/)[^\s"'`]*SKILL\.md/gi)) {
    skills.add(path.basename(path.dirname(match[0])));
  }
  for (const match of haystack.matchAll(/(?:mcp_servers\.|mcp[\s:_-]+)([A-Za-z0-9_.-]{2,48})/gi)) {
    mcpServers.add(match[1]);
  }
}

export function parseCodexSessionText(filePath, text, stat) {
  const fileName = path.basename(filePath, '.jsonl');
  let id = fileName.replace(/^rollout-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-/, '');
  let provider = 'Codex';
  let model = 'gpt-5-codex';
  let cwd = '';
  let assistantSummary = '';
  let lastUser = '';
  let status = 'unknown';
  let lastTimestamp = '';
  const context = { used: 0, max: 0, input: 0, output: 0, reasoning: 0, cached: 0 };
  const tools = new Set();
  const skills = new Set();
  const mcpServers = new Set();
  const recentFiles = new Set();

  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    const ts = asText(record.timestamp);
    if (ts) lastTimestamp = ts;
    const payload = record.payload ?? {};
    const type = asText(record.type);
    const payloadType = asText(payload.type);

    if (type === 'session_meta') {
      id = asText(payload.session_id || payload.id) || id;
      cwd = asText(payload.cwd) || cwd;
      provider = payload.source === 'vscode' || payload.originator === 'codex_vscode'
        ? 'Codex · VS Code'
        : 'Codex';
    }
    if (type === 'turn_context') {
      model = asText(payload.model) || model;
      if (payload.context_window?.window_id) {
        context.max = Number(payload.context_window.window_id) || context.max;
      }
    }
    if (type === 'token_usage_record') {
      model = asText(payload.model) || model;
      const usage = payload.usage ?? payload.last_usage ?? {};
      context.input = Number(usage.input_tokens ?? context.input) || context.input;
      context.output = Number(usage.output_tokens ?? context.output) || context.output;
      context.reasoning = Number(usage.reasoning_output_tokens ?? context.reasoning) || context.reasoning;
      context.cached = Number(usage.cached_input_tokens ?? context.cached) || context.cached;
      context.used = context.input + context.output;
    }
    if (payloadType === 'token_count') {
      const info = payload.info ?? {};
      const last = info.last_token_usage ?? {};
      context.input = Number(last.input_tokens ?? context.input) || context.input;
      context.output = Number(last.output_tokens ?? context.output) || context.output;
      context.reasoning = Number(last.reasoning_output_tokens ?? context.reasoning) || context.reasoning;
      context.cached = Number(last.cached_input_tokens ?? context.cached) || context.cached;
      context.used = context.input + context.output;
      context.max = Number(info.model_context_window ?? context.max) || context.max;
      model = asText(last.model) || model;
    }
    if (payloadType === 'task_started') status = 'working';
    if (payloadType === 'task_complete') {
      status = 'completed';
      const msg = asText(payload.last_agent_message);
      if (msg) assistantSummary = msg;
    }
    if (payloadType === 'turn_aborted') status = 'interrupted';
    if (type === 'response_item') {
      const role = asText(payload.role);
      const content = extractContent(payload.content);
      if (role === 'user' && content) lastUser = content;
      if (role === 'assistant' && content) assistantSummary = content;
      if (payloadType === 'function_call' || payloadType === 'custom_tool_call') {
        const toolName = asText(payload.name);
        if (toolName) tools.add(toolName);
      }
      extractPathsAndHints(`${content} ${asText(payload.arguments)}`, { recentFiles, skills, mcpServers });
    }
    if (payloadType === 'item_completed' && payload.item) {
      const item = payload.item;
      const content = extractContent(item.content);
      if (asText(item.type).toLowerCase().includes('user') && content) lastUser = content;
      if (asText(item.type).toLowerCase().includes('agent') && content) assistantSummary = content;
    }
    if (payloadType === 'agent_message' && payload.message) {
      assistantSummary = asText(payload.message);
    }
  }

  const age = Date.now() - stat.mtimeMs;
  if (status === 'unknown') status = age < 45_000 ? 'working' : age < 20 * 60_000 ? 'idle' : 'completed';
  if (status === 'working' && age > 8 * 60_000) status = 'idle';
  if (!context.max && context.used > 0) context.max = 258_400;

  return {
    id: `codex:${id}`,
    rawId: id,
    sourceKind: 'codex',
    provider,
    model,
    status,
    summary: shorten(assistantSummary || lastUser || 'Codex 对话会话'),
    cwd,
    updatedAt: lastTimestamp || stat.mtime.toISOString(),
    context,
    tools: [...tools].slice(-10),
    skills: [...skills].slice(-8),
    mcpServers: [...mcpServers].slice(-8),
    recentFiles: [...recentFiles].slice(-10),
  };
}

function parseSimpleYaml(yamlText) {
  const out = {};
  for (const rawLine of asText(yamlText).split(/\r?\n/)) {
    const match = /^([a-zA-Z0-9_]+):\s*(.*)$/.exec(rawLine);
    if (!match) continue;
    let val = match[2].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[match[1]] = val;
  }
  return out;
}

function formatModelName(rawModel, fallback = 'Copilot Agent') {
  const clean = cleanText(rawModel);
  if (!clean) return fallback;
  const parts = clean.split('/').filter(Boolean);
  return parts[parts.length - 1] || clean;
}

export function parseCopilotSessionDir(dirPath, yamlMeta, eventsText, stat, hasActiveLock = false) {
  const dirId = path.basename(dirPath);
  const id = yamlMeta.id || dirId;
  let cwd = yamlMeta.cwd || '';
  let model = '';
  let status = 'unknown';
  let lastTimestamp = yamlMeta.updated_at || '';
  let lastUser = '';
  let lastAssistant = '';
  let activeTool = '';
  const context = { used: 0, max: 0, input: 0, output: 0, reasoning: 0, cached: 0 };
  const tools = new Set();
  const skills = new Set();
  const mcpServers = new Set();
  const recentFiles = new Set();

  for (const line of asText(eventsText).split(/\r?\n/)) {
    if (!line.trim()) continue;
    let rec;
    try {
      rec = JSON.parse(line);
    } catch {
      continue;
    }
    if (rec.timestamp) lastTimestamp = asText(rec.timestamp);
    const type = asText(rec.type);
    const data = rec.data ?? {};

    if (type === 'session.start') {
      if (data.selectedModel) model = formatModelName(data.selectedModel, model);
      if (data.context?.cwd) cwd = asText(data.context.cwd) || cwd;
    }
    if (type === 'user.message' || type === 'chat.user_message') {
      const txt = cleanText(data.content || data.prompt || data.text || '');
      if (txt) {
        const stripped = txt.replace(/<current_datetime>.*?<\/current_datetime>/gis, '').trim();
        if (stripped) lastUser = stripped;
      }
      status = 'working';
    }
    if (type === 'hook.start' && data.input) {
      if (data.input.cwd && !cwd) cwd = asText(data.input.cwd);
      if (data.input.initialPrompt && !lastUser) lastUser = cleanText(data.input.initialPrompt);
    }
    if (type === 'assistant.turn_start') {
      status = 'working';
    }
    if (type === 'assistant.message') {
      if (data.model) model = formatModelName(data.model, model);
      const content = cleanText(data.content || '');
      if (content && !content.startsWith('```tool_call')) {
        lastAssistant = content.replace(/```tool_call[\s\S]*$/i, '').trim() || lastAssistant;
      }
      if (Array.isArray(data.toolRequests)) {
        for (const req of data.toolRequests) {
          if (req?.name) {
            tools.add(asText(req.name));
            activeTool = asText(req.name);
          }
          extractPathsAndHints(JSON.stringify(req?.arguments || {}), { recentFiles, skills, mcpServers });
        }
      }
      if (Number(data.outputTokens) > 0) {
        context.output = Math.max(context.output, Number(data.outputTokens));
      }
    }
    if (type === 'tool.execution_start') {
      status = 'working';
      if (data.model) model = formatModelName(data.model, model);
      if (data.toolName) {
        const tName = asText(data.toolName);
        tools.add(tName);
        activeTool = tName;
        if (tName.startsWith('archify_') || tName.includes('mcp')) {
          mcpServers.add(tName.startsWith('archify_') ? 'archify-code-graphs' : tName.split('_')[0]);
        }
      }
      extractPathsAndHints(JSON.stringify(data.arguments || {}), { recentFiles, skills, mcpServers });
    }
    if (type === 'tool.execution_complete') {
      activeTool = '';
    }
    if (type === 'assistant.turn_end') {
      status = 'completed';
      activeTool = '';
    }
    if (type === 'session.usage_record' && data.usage) {
      const u = data.usage;
      const inp = Number(u.inputTokens ?? u.prompt_tokens ?? u.input_tokens ?? 0);
      const out = Number(u.outputTokens ?? u.completion_tokens ?? u.output_tokens ?? 0);
      const cached = Number(u.cacheReadInputTokens ?? u.cached_tokens ?? u.cached_input_tokens ?? 0);
      if (inp > 0) context.input = inp;
      if (out > 0) context.output = out;
      if (cached > 0) context.cached = cached;
      if (inp + out > 0) context.used = inp + out;
      if (Number(u.contextWindow ?? u.maxTokens) > 0) {
        context.max = Number(u.contextWindow ?? u.maxTokens);
      }
    }
  }

  const age = Date.now() - stat.mtimeMs;
  if (status === 'working' && age > 3 * 60_000) {
    status = hasActiveLock && age < 25 * 60_000 ? 'idle' : 'completed';
  } else if (status === 'unknown') {
    status = age < 35_000 ? 'working' : (hasActiveLock && age < 25 * 60_000 ? 'idle' : 'completed');
  }

  if (!context.used && stat.size > 0) {
    // Estimate context footprint from active transcript size when provider omits usage_record tokens
    context.used = Math.min(820_000, Math.round(stat.size / 18));
  }
  if (!context.max && context.used > 0) {
    context.max = model.toLowerCase().includes('1m') || model.toLowerCase().includes('gemini') ? 1_000_000 : 256_000;
  }

  const yamlTitle = cleanText(yamlMeta.name || '');
  const rawSummary = activeTool && status === 'working'
    ? `[调用 ${activeTool}] ${lastAssistant || lastUser || yamlTitle || '正在执行任务'}`
    : (lastAssistant || lastUser || yamlTitle || 'Copilot Agent 会话');

  return {
    id: `copilot:${id}`,
    rawId: id,
    sourceKind: 'copilot',
    provider: yamlMeta.client_name ? `Copilot · ${yamlMeta.client_name}` : 'GitHub Copilot',
    model: model || 'Copilot Agent',
    status,
    summary: shorten(rawSummary, 220),
    cwd,
    updatedAt: lastTimestamp || stat.mtime.toISOString(),
    hasActiveLock,
    context,
    tools: [...tools].slice(-10),
    skills: [...skills].slice(-8),
    mcpServers: [...mcpServers].slice(-8),
    recentFiles: [...recentFiles].slice(-10),
  };
}

async function listSkillFiles(root, maxDepth = 4) {
  const result = [];
  async function walk(current, depth) {
    if (depth > maxDepth || result.length >= 40) return;
    let entries;
    try {
      entries = await fs.promises.readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (['node_modules', '.git', 'dist', 'build', 'vendor', '.gradle'].includes(entry.name)) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) await walk(full, depth + 1);
      else if (entry.isFile() && entry.name.toLowerCase() === 'skill.md') result.push(full);
    }
  }
  await walk(root, 0);
  return result;
}

async function inspectWorkspaceMetadata(projectRoot) {
  const skills = new Map();
  const mcpServers = new Map();
  const candidateRoots = [projectRoot];
  const parent1 = path.dirname(projectRoot);
  const parent2 = path.dirname(parent1);
  if (parent1 && parent1 !== projectRoot) candidateRoots.push(parent1);
  if (parent2 && parent2 !== parent1) candidateRoots.push(parent2);

  for (const root of candidateRoots) {
    for (const rel of ['.agents/skills', '.codex/skills', '.github/skills']) {
      const skillFiles = await listSkillFiles(path.join(root, rel), 3);
      for (const sf of skillFiles) {
        const name = path.basename(path.dirname(sf));
        if (!skills.has(name)) skills.set(name, { name, path: sf, kind: 'workspace' });
      }
    }
    for (const mcpRel of ['.vscode/mcp.json', 'mcp.json', '.mcp.json']) {
      const mcpPath = path.join(root, mcpRel);
      try {
        const parsed = JSON.parse(await fs.promises.readFile(mcpPath, 'utf8'));
        const servers = parsed.servers ?? parsed.mcpServers ?? {};
        for (const name of Object.keys(servers)) {
          if (!mcpServers.has(name)) mcpServers.set(name, { name, path: mcpPath, kind: 'workspace' });
        }
      } catch {
        // optional mcp config
      }
    }
  }

  const home = os.homedir();
  for (const userSkillDir of [path.join(home, '.codex', 'skills'), path.join(home, '.agents', 'skills')]) {
    const userSkills = await listSkillFiles(userSkillDir, 3);
    for (const sf of userSkills) {
      const name = path.basename(path.dirname(sf));
      if (!skills.has(name)) skills.set(name, { name, path: sf, kind: 'user' });
    }
  }
  try {
    const codexToml = await fs.promises.readFile(path.join(home, '.codex', 'config.toml'), 'utf8');
    for (const m of codexToml.matchAll(/^\s*\[\s*mcp_servers\.([\w.-]+)\s*\]/gmi)) {
      if (!mcpServers.has(m[1])) mcpServers.set(m[1], { name: m[1], path: '~/.codex/config.toml', kind: 'user' });
    }
  } catch {
    // optional user codex config
  }
  if (!mcpServers.has('archify-code-graphs')) {
    mcpServers.set('archify-code-graphs', { name: 'archify-code-graphs', path: 'incremental-graph/src/mcp-server.mjs', kind: 'builtin' });
  }

  let branch = '';
  try {
    const res = await execFileAsync('git', ['-C', projectRoot, 'branch', '--show-current'], { windowsHide: true, timeout: 1500 });
    branch = res.stdout.trim();
  } catch {
    // optional git branch
  }

  return {
    branch,
    skills: [...skills.values()].slice(0, 16),
    mcpServers: [...mcpServers.values()].slice(0, 16),
  };
}

export class AiWindowsMonitor {
  constructor({
    projectRoot,
    sessionActivityStore = null,
    turnCoordinator = null,
    codexRoot = process.env.ARCHIFY_CODEX_SESSIONS_DIR || path.join(os.homedir(), '.codex', 'sessions'),
    copilotRoot = process.env.ARCHIFY_COPILOT_SESSIONS_DIR || path.join(os.homedir(), '.copilot', 'session-state'),
    scanWindowMs = 72 * 3600_000,
    maxWindows = 12,
  } = {}) {
    this.projectRoot = path.resolve(projectRoot);
    this.sessionActivityStore = sessionActivityStore;
    this.turnCoordinator = turnCoordinator;
    this.codexRoot = codexRoot;
    this.copilotRoot = copilotRoot;
    this.scanWindowMs = scanWindowMs;
    this.maxWindows = maxWindows;

    this.codexCache = new Map();
    this.copilotCache = new Map();
    this.workspaceCache = { at: 0, value: { branch: '', skills: [], mcpServers: [] } };
    this.lastSnapshot = null;
    this.lastFingerprint = '';
  }

  async #scanCodex() {
    if (!this.codexRoot) return [];
    const files = await listCodexJsonl(this.codexRoot, this.scanWindowMs);
    const byRawId = new Map();

    for (const { filePath, stat } of files) {
      const cached = this.codexCache.get(filePath);
      let parsed;
      if (cached && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs) {
        parsed = { ...cached.session };
        const age = Date.now() - stat.mtimeMs;
        if (parsed.status === 'working' && age > 8 * 60_000) parsed.status = 'idle';
      } else {
        try {
          const { text } = await readHeadAndTail(filePath);
          parsed = parseCodexSessionText(filePath, text, stat);
          this.codexCache.set(filePath, { size: stat.size, mtimeMs: stat.mtimeMs, session: parsed });
        } catch {
          continue;
        }
      }
      const prev = byRawId.get(parsed.rawId);
      if (!prev || Date.parse(parsed.updatedAt) >= Date.parse(prev.updatedAt)) {
        if (prev) {
          parsed.tools = [...new Set([...prev.tools, ...parsed.tools])].slice(-10);
          parsed.skills = [...new Set([...prev.skills, ...parsed.skills])].slice(-8);
          parsed.mcpServers = [...new Set([...prev.mcpServers, ...parsed.mcpServers])].slice(-8);
          parsed.recentFiles = [...new Set([...prev.recentFiles, ...parsed.recentFiles])].slice(-10);
          if (prev.status === 'working') parsed.status = 'working';
          if (!parsed.context.used && prev.context.used) parsed.context = prev.context;
        }
        byRawId.set(parsed.rawId, parsed);
      }
    }
    return [...byRawId.values()];
  }

  async #scanCopilot() {
    if (!this.copilotRoot) return [];
    let entries;
    try {
      entries = await fs.promises.readdir(this.copilotRoot, { withFileTypes: true });
    } catch {
      return [];
    }
    const cutoff = Date.now() - this.scanWindowMs;
    const dirs = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const fullDir = path.join(this.copilotRoot, entry.name);
      const eventsPath = path.join(fullDir, 'events.jsonl');
      try {
        const st = await fs.promises.stat(eventsPath);
        if (st.mtimeMs >= cutoff) dirs.push({ fullDir, eventsPath, stat: st });
      } catch {
        // skip incomplete session directories
      }
    }
    dirs.sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs);

    const sessions = [];
    for (const { fullDir, eventsPath, stat } of dirs.slice(0, 18)) {
      const cached = this.copilotCache.get(eventsPath);
      let hasActiveLock = false;
      try {
        const dirFiles = await fs.promises.readdir(fullDir);
        hasActiveLock = dirFiles.some(name => /^inuse\.\d+\.(lock|hold)$/i.test(name));
      } catch {
        // ignore
      }
      if (cached && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs && cached.hasActiveLock === hasActiveLock) {
        const cloned = { ...cached.session };
        const age = Date.now() - stat.mtimeMs;
        if (cloned.status === 'working' && age > 3 * 60_000) {
          cloned.status = hasActiveLock && age < 25 * 60_000 ? 'idle' : 'completed';
        }
        sessions.push(cloned);
        continue;
      }
      try {
        let yamlMeta = {};
        try {
          yamlMeta = parseSimpleYaml(await fs.promises.readFile(path.join(fullDir, 'workspace.yaml'), 'utf8'));
        } catch {
          // workspace.yaml is optional
        }
        const { text } = await readHeadAndTail(eventsPath, 32_000, 260_000);
        const parsed = parseCopilotSessionDir(fullDir, yamlMeta, text, stat, hasActiveLock);
        this.copilotCache.set(eventsPath, { size: stat.size, mtimeMs: stat.mtimeMs, hasActiveLock, session: parsed });
        sessions.push(parsed);
      } catch {
        // ignore unreadable session
      }
    }
    return sessions;
  }

  #collectTurnWindows() {
    if (!this.turnCoordinator) return { activeWindows: [], recentTurnWindows: [], turnStatus: null };
    const turnStatus = this.turnCoordinator.status();
    const activeWindows = (turnStatus.activeTurns || []).map(turn => ({
      id: `turn:${turn.windowId || turn.turnId}`,
      rawId: turn.sessionId || turn.turnId,
      sourceKind: 'archify-turn',
      provider: 'Archify Turn · MCP',
      model: turn.agent || 'AI Turn',
      status: 'working',
      summary: turn.summary || `AI 对话轮次进行中（已暂存 ${turn.touchedFileCount || 0} 个文件）`,
      cwd: this.projectRoot,
      updatedAt: turn.startedAt || new Date().toISOString(),
      turnActive: true,
      windowId: turn.windowId || 'default',
      turnId: turn.turnId,
      bufferedFileCount: turn.touchedFileCount || turnStatus.bufferedFileCount || 0,
      context: { used: 0, max: 0, input: 0, output: 0, reasoning: 0, cached: 0 },
      tools: ['archify_turn_begin'],
      skills: ['archify'],
      mcpServers: ['archify-code-graphs'],
      recentFiles: turn.touchedFiles || [],
    }));

    const recentTurnWindows = (this.turnCoordinator.recentTurns(8) || []).map(turn => ({
      id: `turn-history:${turn.windowId || turn.turnId}`,
      rawId: turn.sessionId || turn.turnId,
      sourceKind: 'archify-turn',
      provider: 'Archify Turn · MCP',
      model: turn.agent || 'AI Turn',
      status: turn.status === 'auto-closed' ? 'interrupted' : 'completed',
      summary: turn.summary || `已完成对话轮次（涉及 ${(turn.files || []).length} 个文件）`,
      cwd: this.projectRoot,
      updatedAt: turn.endedAt || turn.startedAt || new Date().toISOString(),
      turnActive: false,
      windowId: turn.windowId || 'default',
      turnId: turn.turnId,
      bufferedFileCount: (turn.files || []).length,
      context: { used: 0, max: 0, input: 0, output: 0, reasoning: 0, cached: 0 },
      tools: ['archify_turn_end'],
      skills: ['archify'],
      mcpServers: ['archify-code-graphs'],
      recentFiles: (turn.files || []).slice(0, 10),
    }));

    return { activeWindows, recentTurnWindows, turnStatus };
  }

  async collect({ forceWorkspace = false } = {}) {
    const now = Date.now();
    if (forceWorkspace || now - this.workspaceCache.at > 20_000) {
      this.workspaceCache = {
        at: now,
        value: await inspectWorkspaceMetadata(this.projectRoot),
      };
    }

    const [codexSessions, copilotSessions] = await Promise.all([
      this.#scanCodex(),
      this.#scanCopilot(),
    ]);

    const pushedSessions = (this.sessionActivityStore?.read() || []).map(item => ({
      id: item.id.includes(':') ? item.id : `codex:${item.id}`,
      rawId: item.id,
      sourceKind: 'listen-mcp',
      provider: item.provider || 'Codex · Listen-MCP',
      model: item.model || item.provider || 'Codex',
      status: item.status || 'unknown',
      summary: item.summary || 'Listen-MCP 上报会话',
      cwd: item.cwd || this.projectRoot,
      updatedAt: item.updatedAt || new Date().toISOString(),
      context: item.context || { used: 0, max: 0, input: 0, output: 0, reasoning: 0, cached: 0 },
      tools: item.tools || [],
      skills: item.skills || [],
      mcpServers: item.mcpServers || [],
      recentFiles: item.recentFiles || [],
    }));

    const { activeWindows, recentTurnWindows, turnStatus } = this.#collectTurnWindows();

    const mergedByKey = new Map();
    for (const s of [...codexSessions, ...copilotSessions, ...pushedSessions]) {
      const key = `${s.sourceKind === 'copilot' ? 'copilot' : 'codex'}:${s.rawId}`;
      const existing = mergedByKey.get(key);
      if (!existing || Date.parse(s.updatedAt) >= Date.parse(existing.updatedAt)) {
        mergedByKey.set(key, {
          ...existing,
          ...s,
          context: s.context?.used ? s.context : (existing?.context || s.context),
          tools: [...new Set([...(existing?.tools || []), ...(s.tools || [])])].slice(0, 10),
          skills: [...new Set([...(existing?.skills || []), ...(s.skills || [])])].slice(0, 8),
          mcpServers: [...new Set([...(existing?.mcpServers || []), ...(s.mcpServers || [])])].slice(0, 8),
          recentFiles: [...new Set([...(existing?.recentFiles || []), ...(s.recentFiles || [])])].slice(0, 10),
        });
      }
    }

    // Enrich matching sessions with active TurnCoordinator state or keep standalone active turn cards
    for (const activeTurn of activeWindows) {
      let matched = false;
      for (const session of mergedByKey.values()) {
        if (
          (activeTurn.rawId && session.rawId === activeTurn.rawId) ||
          (session.status === 'working' && isRelatedWorkspace(session.cwd, this.projectRoot))
        ) {
          session.turnActive = true;
          session.turnId = activeTurn.turnId;
          session.windowId = activeTurn.windowId;
          session.bufferedFileCount = activeTurn.bufferedFileCount;
          session.mcpServers = [...new Set(['archify-code-graphs', ...(session.mcpServers || [])])].slice(0, 8);
          session.recentFiles = [...new Set([...(activeTurn.recentFiles || []), ...(session.recentFiles || [])])].slice(0, 10);
          matched = true;
          break;
        }
      }
      if (!matched) {
        mergedByKey.set(activeTurn.id, activeTurn);
      }
    }

    if (mergedByKey.size === 0) {
      for (const recentTurn of recentTurnWindows.slice(0, 4)) {
        mergedByKey.set(recentTurn.id, recentTurn);
      }
    }

    const statusRank = status => {
      if (status === 'working') return 0;
      if (status === 'idle') return 1;
      if (status === 'interrupted') return 2;
      if (status === 'completed') return 3;
      return 4;
    };

    const allCandidates = [...mergedByKey.values()].map(session => ({
      ...session,
      workspaceMatched: isRelatedWorkspace(session.cwd, this.projectRoot),
    }));

    // Prefer workspace-related sessions first, but include other active local AI windows so multi-card dashboard is rich
    allCandidates.sort((a, b) => {
      if (Boolean(a.turnActive) !== Boolean(b.turnActive)) return a.turnActive ? -1 : 1;
      const rankDiff = statusRank(a.status) - statusRank(b.status);
      if (rankDiff !== 0 && (a.status === 'working' || b.status === 'working')) return rankDiff;
      if (a.workspaceMatched !== b.workspaceMatched) return a.workspaceMatched ? -1 : 1;
      return (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0);
    });

    const sessions = allCandidates.slice(0, this.maxWindows);
    const snapshot = {
      sessions,
      workspace: this.workspaceCache.value,
      turnStatus,
      projectRoot: this.projectRoot,
      observedAt: new Date().toISOString(),
    };

    this.lastSnapshot = snapshot;
    this.lastFingerprint = JSON.stringify(sessions.map(s => [
      s.id,
      s.status,
      s.turnActive,
      s.bufferedFileCount,
      s.updatedAt,
      s.summary,
      s.context?.used,
    ]));
    return snapshot;
  }
}
