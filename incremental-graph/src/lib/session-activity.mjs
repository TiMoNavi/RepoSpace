import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const stable = value => JSON.stringify(value, null, 2) + '\n';

function atomicWrite(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = file + '.next-' + randomUUID();
  fs.writeFileSync(temporary, content);
  fs.renameSync(temporary, file);
}

function normalizePath(value) {
  return path.resolve(String(value || '')).replaceAll('\\', '/').toLowerCase();
}

export class SessionActivityStore {
  constructor({ dataRoot, projectRoot, maxSessions = 200 } = {}) {
    this.file = path.join(path.resolve(dataRoot), 'session-activity.json');
    this.projectRoot = path.resolve(projectRoot);
    this.maxSessions = maxSessions;
  }

  read() {
    try {
      const value = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return Array.isArray(value.sessions) ? value.sessions : [];
    } catch (error) {
      if (error.code === 'ENOENT' || error instanceof SyntaxError) return [];
      throw error;
    }
  }

  upsert(sessions) {
    if (!Array.isArray(sessions)) throw new Error('sessions must be an array');
    const existing = this.read();
    const byId = new Map(existing.map(item => [item.id, item]));
    for (const value of sessions.slice(0, 50)) {
      if (!value || typeof value.id !== 'string' || !value.id || value.id.length > 200 || typeof value.cwd !== 'string' || !value.cwd) continue;
      const cwd = path.resolve(String(value.cwd || ''));
      if (normalizePath(cwd) !== normalizePath(this.projectRoot)) continue;
      const updatedAt = new Date(value.updatedAt || Date.now());
      if (!Number.isFinite(updatedAt.getTime())) continue;
      const ctx = value.context && typeof value.context === 'object' ? {
        used: Math.max(0, Number(value.context.used) || 0),
        max: Math.max(0, Number(value.context.max) || 0),
        input: Math.max(0, Number(value.context.input) || 0),
        output: Math.max(0, Number(value.context.output) || 0),
        reasoning: Math.max(0, Number(value.context.reasoning) || 0),
        cached: Math.max(0, Number(value.context.cached) || 0),
      } : undefined;
      byId.set(value.id, {
        id: value.id,
        provider: String(value.provider || 'Codex').slice(0, 80),
        model: String(value.model || '').slice(0, 100),
        status: String(value.status || 'unknown').slice(0, 30),
        summary: String(value.summary || '').slice(0, 500),
        cwd,
        updatedAt: updatedAt.toISOString(),
        ...(ctx ? { context: ctx } : {}),
        recentFiles: Array.isArray(value.recentFiles) ? value.recentFiles.slice(0, 20).map(String) : [],
        tools: Array.isArray(value.tools) ? value.tools.slice(0, 20).map(String) : [],
        skills: Array.isArray(value.skills) ? value.skills.slice(0, 20).map(String) : [],
        mcpServers: Array.isArray(value.mcpServers) ? value.mcpServers.slice(0, 20).map(String) : [],
      });
    }
    const result = [...byId.values()].sort((a, b) => a.updatedAt.localeCompare(b.updatedAt)).slice(-this.maxSessions);
    atomicWrite(this.file, stable({ version: 1, sessions: result }));
    return result.length;
  }

  forHistoryEvent(event) {
    const eventFiles = new Set((event.files || []).map(file => normalizePath(path.resolve(this.projectRoot, file))));
    const eventTime = Date.parse(event.at);
    if (!eventFiles.size || !Number.isFinite(eventTime)) return [];
    return this.read().filter(session => {
      if (normalizePath(session.cwd) !== normalizePath(this.projectRoot)) return false;
      if (Math.abs(Date.parse(session.updatedAt) - eventTime) > 30 * 60_000) return false;
      return session.recentFiles.some(file => eventFiles.has(normalizePath(path.resolve(session.cwd, file))));
    }).map(({ id, provider, model, status, summary, updatedAt, recentFiles, tools }) => ({
      id, provider, model, status, summary, updatedAt,
      files: recentFiles,
      tools,
      correlation: 'recent-file-overlap-and-30-minute-window',
    }));
  }
}
