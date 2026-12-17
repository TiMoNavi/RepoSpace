import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as vscode from 'vscode';

const execFileAsync = promisify(execFile);

export type SessionStatus = 'working' | 'completed' | 'idle' | 'interrupted' | 'unknown';

export interface ContextStats {
  used: number;
  max: number;
  input: number;
  output: number;
  reasoning: number;
  cached: number;
}

export interface SessionSnapshot {
  id: string;
  provider: string;
  model: string;
  status: SessionStatus;
  summary: string;
  cwd: string;
  updatedAt: string;
  sourceFile: string;
  context: ContextStats;
  tools: string[];
  skills: string[];
  mcpServers: string[];
  recentFiles: string[];
  confidence: 'high' | 'medium' | 'low';
}

export interface WorkspaceSnapshot {
  skills: Array<{ name: string; path: string; kind: string }>;
  mcpServers: Array<{ name: string; path: string; kind: string }>;
  recentFiles: string[];
  branch: string;
}

export interface MonitorSnapshot {
  sessions: SessionSnapshot[];
  workspace: WorkspaceSnapshot;
  observedAt: string;
  sourcePath: string;
  scanning: boolean;
  error?: string;
}

type JsonRecord = Record<string, any>;

function asText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === undefined || value === null) return '';
  return String(value);
}

function cleanText(value: string): string {
  return value
    .replace(/\u001b\[[0-?]*[ -\/]*[@-~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function shorten(value: string, limit = 180): string {
  const result = cleanText(value);
  return result.length > limit ? result.slice(0, Math.max(0, limit - 1)) + '…' : result;
}

function extractContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((part: any) => {
    if (typeof part === 'string') return part;
    return asText(part?.text ?? part?.content ?? part?.input_text ?? part?.output_text);
  }).filter(Boolean).join(' ');
}

async function readSessionData(filePath: string, maxTailBytes = 512_000): Promise<string> {
  const handle = await fs.promises.open(filePath, 'r');
  try {
    const stat = await handle.stat();
    const firstChunk = Math.min(stat.size, 8_000_000);
    const head = Buffer.alloc(firstChunk);
    await handle.read(head, 0, firstChunk, 0);
    const firstNewline = head.indexOf(0x0a);
    const headText = (firstNewline >= 0 ? head.subarray(0, firstNewline + 1) : head).toString('utf8');
    const tailSize = Math.min(Math.max(0, stat.size - headText.length), maxTailBytes);
    if (!tailSize) return headText;
    const tail = Buffer.alloc(tailSize);
    await handle.read(tail, 0, tailSize, stat.size - tailSize);
    const tailStart = tail.indexOf(0x0a);
    const tailText = (tailStart >= 0 ? tail.subarray(tailStart + 1) : tail).toString('utf8');
    return `${headText}\n${tailText}`;
  } finally {
    await handle.close();
  }
}

async function listJsonl(root: string): Promise<string[]> {
  const result: string[] = [];
  async function walk(current: string, depth: number): Promise<void> {
    if (depth > 5 || result.length > 2_000) return;
    let entries: fs.Dirent[];
    try { entries = await fs.promises.readdir(current, { withFileTypes: true }); } catch { return; }
    entries.sort((left, right) => right.name.localeCompare(left.name));
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) await walk(full, depth + 1);
      else if (entry.isFile() && entry.name.toLowerCase().endsWith('.jsonl')) result.push(full);
    }
  }
  await walk(root, 0);
  return result;
}

export function parseCodexFile(filePath: string, text: string): SessionSnapshot {
  const fileName = path.basename(filePath, '.jsonl');
  const idFromName = fileName.replace(/^rollout-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-/, '');
  let id = idFromName;
  let provider = 'Codex';
  let model = 'Unknown model';
  let cwd = '';
  let summary = '';
  let assistantSummary = '';
  let lastUser = '';
  let status: SessionStatus = 'unknown';
  let lastTimestamp = '';
  let context: ContextStats = { used: 0, max: 0, input: 0, output: 0, reasoning: 0, cached: 0 };
  const tools = new Set<string>();
  const skills = new Set<string>();
  const mcpServers = new Set<string>();
  const recentFiles = new Set<string>();

  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let record: JsonRecord;
    try { record = JSON.parse(line); } catch { continue; }
    const timestamp = asText(record.timestamp);
    if (timestamp) lastTimestamp = timestamp;
    const payload: JsonRecord = record.payload ?? {};
    const type = asText(record.type);
    const payloadType = asText(payload.type);

    if (type === 'session_meta') {
      id = asText(payload.session_id || payload.id) || id;
      cwd = asText(payload.cwd) || cwd;
      provider = payload.source === 'vscode' || payload.originator === 'codex_vscode' ? 'Codex · VS Code' : 'Codex';
    }
    if (type === 'turn_context') {
      model = asText(payload.model) || model;
      if (payload.context_window?.window_id) context.max = Number(payload.context_window.window_id) || context.max;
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
      const message = asText(payload.last_agent_message);
      if (message) assistantSummary = message;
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
        const args = asText(payload.arguments);
        for (const match of args.matchAll(/(?:[A-Za-z]:[\\/]|\/)[^\"\n]+\.(?:ts|tsx|js|jsx|json|kt|java|md|cs|py)/gi)) recentFiles.add(match[0]);
      }
      const haystack = content + " " + asText(payload.arguments);
      for (const match of haystack.matchAll(/(?:[A-Za-z]:[\\/]|\/)[^\s"'`]*SKILL\.md/gi)) skills.add(path.basename(path.dirname(match[0])));
      for (const match of haystack.matchAll(/(?:^|[\s"'`])(?:skills?|SKILL\.md)[^\s"'`]*/gi)) skills.add(shorten(match[0].trim(), 80));
      for (const match of haystack.matchAll(/(?:mcp|server)[\s:_-]*[A-Za-z0-9_.-]+/gi)) mcpServers.add(shorten(match[0], 80));
      for (const match of haystack.matchAll(/(?:[A-Za-z]:[\\/]|\/)[^\"\n]+\.(?:ts|tsx|js|jsx|json|kt|java|md|cs|py)/gi)) recentFiles.add(match[0]);
    }
    if (payloadType === 'item_completed' && payload.item) {
      const item = payload.item;
      const content = extractContent(item.content);
      if (asText(item.type).toLowerCase().includes('user') && content) lastUser = content;
      if (asText(item.type).toLowerCase().includes('agent') && content) assistantSummary = content;
    }
    if (payloadType === 'agent_message' && payload.message) assistantSummary = asText(payload.message);
  }

  const stat = fs.statSync(filePath);
  const age = Date.now() - stat.mtimeMs;
  if (status === 'unknown') status = age < 45_000 ? 'working' : age < 20 * 60_000 ? 'idle' : 'completed';
  if (status === 'working' && age > 10 * 60_000) status = 'idle';
  summary = shorten(assistantSummary || lastUser || 'Codex session activity');
  return {
    id,
    provider,
    model,
    status,
    summary,
    cwd,
    updatedAt: lastTimestamp || stat.mtime.toISOString(),
    sourceFile: filePath,
    context,
    tools: Array.from(tools).slice(-8),
    skills: Array.from(skills).slice(-8),
    mcpServers: Array.from(mcpServers).slice(-8),
    recentFiles: Array.from(recentFiles).slice(-8),
    confidence: context.used || summary ? 'high' : 'medium',
  };
}

export function mergeCodexSessions(records: SessionSnapshot[], limit: number): SessionSnapshot[] {
  const groups = new Map<string, SessionSnapshot[]>();
  for (const session of records) {
    const group = groups.get(session.id) ?? [];
    group.push(session);
    groups.set(session.id, group);
  }

  const merged = Array.from(groups.values()).map(group => {
    const ordered = group.slice().sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    const latest = ordered[0];
    const latestContext = ordered.find(session => session.context.used > 0)?.context ?? latest.context;
    const bestSummary = ordered.find(session => session.summary && session.summary !== 'Codex session activity');
    const combine = (key: 'tools' | 'skills' | 'mcpServers' | 'recentFiles') =>
      Array.from(new Set(ordered.flatMap(session => session[key]))).slice(0, 10);
    return {
      ...latest,
      status: ordered.some(session => session.status === 'working') ? 'working' as const : latest.status,
      summary: bestSummary?.summary ?? latest.summary,
      context: latestContext,
      tools: combine('tools'),
      skills: combine('skills'),
      mcpServers: combine('mcpServers'),
      recentFiles: combine('recentFiles'),
      confidence: ordered.some(session => session.confidence === 'high') ? 'high' as const : latest.confidence,
    };
  });

  return merged
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .slice(0, Math.max(1, limit));
}

async function inspectWorkspace(root: string): Promise<WorkspaceSnapshot> {
  const skills: WorkspaceSnapshot['skills'] = [];
  const mcpServers: WorkspaceSnapshot['mcpServers'] = [];
  const recentFiles: string[] = [];
  if (!root) return { skills, mcpServers, recentFiles, branch: '' };
  let visited = 0;

  async function walk(current: string, depth: number): Promise<void> {
    if (depth > 5 || skills.length > 80 || visited > 4000) return;
    let entries: fs.Dirent[];
    try { entries = await fs.promises.readdir(current, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      visited += 1;
      if (visited > 4000) return;
      if (['node_modules', '.git', 'dist', '.next', 'build', 'out', '.gradle', '.idea', '.venv', 'venv', 'target', 'bin', 'obj', '.cache', 'coverage', 'vendor'].includes(entry.name)) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) await walk(full, depth + 1);
      else if (entry.isFile()) {
        if (/^(SKILL\.md|AGENTS\.md|\.clinerules)$/i.test(entry.name)) skills.push({ name: entry.name === 'SKILL.md' ? path.basename(path.dirname(full)) : entry.name, path: full, kind: 'workspace' });
        if (/^(mcp\.json|\.mcp\.json)$/i.test(entry.name)) {
          try {
            const parsed = JSON.parse(await fs.promises.readFile(full, 'utf8'));
            const servers = parsed.servers ?? parsed.mcpServers ?? {};
            for (const name of Object.keys(servers)) mcpServers.push({ name, path: full, kind: 'workspace' });
          } catch { /* configuration may be templated */ }
        }
      }
    }
  }
  await walk(root, 0);
  const codexHome = path.join(os.homedir(), '.codex');
  const codexSkillRoot = path.join(codexHome, 'skills');
  const codexSkillFiles = await listSkillFiles(codexSkillRoot);
  for (const skillPath of codexSkillFiles) skills.push({ name: path.basename(path.dirname(skillPath)), path: skillPath, kind: 'user' });
  const codexConfig = path.join(codexHome, 'config.toml');
  try {
    const configText = await fs.promises.readFile(codexConfig, 'utf8');
    for (const match of configText.matchAll(/^\s*\[\s*mcp_servers\.([\w.-]+)\s*\]/gmi)) {
      mcpServers.push({ name: match[1], path: codexConfig, kind: 'user' });
    }
  } catch { /* no user Codex config */ }
  let branch = '';
  try {
    const branchResult = await execFileAsync('git', ['-C', root, 'branch', '--show-current'], { windowsHide: true });
    branch = branchResult.stdout.trim();
    const statusResult = await execFileAsync('git', ['-C', root, 'status', '--short'], { windowsHide: true });
    for (const line of statusResult.stdout.split(/\r?\n/).filter(Boolean).slice(0, 12)) recentFiles.push(line.slice(3).trim());
  } catch { /* workspace may not be a git repository */ }
  return { skills, mcpServers, recentFiles, branch };
}

async function listSkillFiles(root: string): Promise<string[]> {
  const result: string[] = [];
  async function walk(current: string, depth: number): Promise<void> {
    if (depth > 4 || result.length >= 60) return;
    let entries: fs.Dirent[];
    try { entries = await fs.promises.readdir(current, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) await walk(full, depth + 1);
      else if (entry.isFile() && entry.name.toLowerCase() === 'skill.md') result.push(full);
    }
  }
  await walk(root, 0);
  return result;
}

export class CodexCollector implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[] = [];
  private watcher?: fs.FSWatcher;
  private timer?: NodeJS.Timeout;
  private snapshot: MonitorSnapshot = {
    sessions: [], workspace: { skills: [], mcpServers: [], recentFiles: [], branch: '' },
    observedAt: new Date().toISOString(), sourcePath: '', scanning: false,
  };
  private readonly listeners = new Set<(snapshot: MonitorSnapshot) => void>();
  private readonly cache = new Map<string, { size: number; mtimeMs: number; session: SessionSnapshot }>();
  private cachedWorkspace?: { root: string; scannedAt: number; value: WorkspaceSnapshot };
  private pending = false;
  private paused = false;

  constructor() {}

  onDidChange(listener: (snapshot: MonitorSnapshot) => void): vscode.Disposable {
    this.listeners.add(listener);
    listener(this.snapshot);
    return new vscode.Disposable(() => this.listeners.delete(listener));
  }

  get current(): MonitorSnapshot { return this.snapshot; }

  get isPaused(): boolean { return this.paused; }

  togglePaused(): boolean {
    this.paused = !this.paused;
    if (!this.paused) void this.refresh();
    return this.paused;
  }

  start(): void {
    const root = this.getRoot();
    this.snapshot.sourcePath = root;
    this.installWatcher(root);
    this.disposables.push(vscode.workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration('listenMcp.codexSessionsPath')) {
        const nextRoot = this.getRoot();
        this.snapshot.sourcePath = nextRoot;
        this.installWatcher(nextRoot);
        void this.refresh();
      }
    }));
    const interval = vscode.workspace.getConfiguration('listenMcp').get<number>('pollIntervalMs', 5000);
    this.timer = setInterval(() => void this.refresh(), interval);
    void this.refresh();
  }

  async refresh(): Promise<void> {
    if (this.paused) return;
    if (this.pending) return;
    this.pending = true;
    this.publish({ ...this.snapshot, scanning: true, error: undefined });
    try {
      const root = this.getRoot();
      const [files, archive] = await Promise.all([
        listJsonl(root),
        listJsonl(path.join(path.dirname(root), 'archived_sessions')),
      ]);
      const allFiles = Array.from(new Set([...files, ...archive]));
      const stats = await Promise.all(allFiles.map(async file => ({ file, stat: await fs.promises.stat(file).catch(() => undefined) })));
      const minutes = vscode.workspace.getConfiguration('listenMcp').get<number>('scanWindowMinutes', 720);
      const maxSessions = vscode.workspace.getConfiguration('listenMcp').get<number>('maxSessions', 50);
      const includeOlder = vscode.workspace.getConfiguration('listenMcp').get<boolean>('includeOlderSessions', false);
      const cutoff = Date.now() - minutes * 60_000;
      const selected = stats.filter(item => item.stat && (includeOlder || item.stat.mtimeMs >= cutoff))
        .sort((a, b) => (b.stat!.mtimeMs - a.stat!.mtimeMs))
        .slice(0, Math.min(2_000, Math.max(maxSessions, maxSessions * 10)));
      const parsedSessions: SessionSnapshot[] = [];
      for (const item of selected) {
        try {
          const cached = this.cache.get(item.file);
          if (cached && cached.size === item.stat!.size && cached.mtimeMs === item.stat!.mtimeMs) {
            parsedSessions.push(cached.session);
          } else {
            const session = parseCodexFile(item.file, await readSessionData(item.file));
            this.cache.set(item.file, { size: item.stat!.size, mtimeMs: item.stat!.mtimeMs, session });
            parsedSessions.push(session);
          }
        } catch { /* a file can be written while it is read */ }
      }
      const sessions = mergeCodexSessions(parsedSessions, maxSessions);
      const livePaths = new Set(selected.map(item => item.file));
      for (const filePath of this.cache.keys()) if (!livePaths.has(filePath)) this.cache.delete(filePath);
      const workspaceRoots = Array.from(new Set([
        ...sessions.map(session => session.cwd).filter(Boolean),
        ...(vscode.workspace.workspaceFolders?.map(folder => folder.uri.fsPath) ?? []),
      ])).slice(0, 4);
      const workspaceKey = workspaceRoots.join('|');
      if (!this.cachedWorkspace || this.cachedWorkspace.root !== workspaceKey || Date.now() - this.cachedWorkspace.scannedAt > 15_000) {
        const workspaceValues = await Promise.all(workspaceRoots.map(rootPath => inspectWorkspace(rootPath)));
        const workspace: WorkspaceSnapshot = {
          skills: Array.from(new Map(workspaceValues.flatMap(value => value.skills).map(item => [item.path, item])).values()),
          mcpServers: Array.from(new Map(workspaceValues.flatMap(value => value.mcpServers).map(item => [`${item.path}:${item.name}`, item])).values()),
          recentFiles: Array.from(new Set(workspaceValues.flatMap(value => value.recentFiles))).slice(0, 20),
          branch: workspaceValues.find(value => value.branch)?.branch ?? '',
        };
        this.cachedWorkspace = { root: workspaceKey, scannedAt: Date.now(), value: workspace };
      }
      const workspace = this.cachedWorkspace.value;
      for (const session of sessions) {
        session.recentFiles = Array.from(new Set([...session.recentFiles, ...workspace.recentFiles])).slice(0, 10);
      }
      this.publish({ sessions, workspace, observedAt: new Date().toISOString(), sourcePath: root, scanning: false });
    } catch (error) {
      this.publish({ ...this.snapshot, scanning: false, error: error instanceof Error ? error.message : String(error), observedAt: new Date().toISOString() });
    } finally {
      this.pending = false;
    }
  }

  private getRoot(): string {
    const configured = vscode.workspace.getConfiguration('listenMcp').get<string>('codexSessionsPath', '');
    return configured ? path.resolve(configured) : path.join(os.homedir(), '.codex', 'sessions');
  }

  private installWatcher(root: string): void {
    this.watcher?.close();
    if (!fs.existsSync(root)) return;
    try {
      this.watcher = fs.watch(root, { recursive: true }, () => {
        void this.refresh();
      });
    } catch { /* polling remains available */ }
  }

  private publish(snapshot: MonitorSnapshot): void {
    this.snapshot = snapshot;
    for (const listener of this.listeners) listener(snapshot);
  }

  dispose(): void {
    this.watcher?.close();
    if (this.timer) clearInterval(this.timer);
    for (const disposable of this.disposables) disposable.dispose();
    this.listeners.clear();
  }
}


