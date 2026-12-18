#!/usr/bin/env node
// Lightweight host-hook bridge for Claude Code / Codex / VS Code.
// Reads hook JSON from stdin, posts to the RepoSpace watcher of THIS project, and prints any
// active drift/watch hint to stdout. Never blocks or fails the host IDE.
import path from 'node:path';
import { readWatcherLockRecord } from './lib/watcher-lock.mjs';

const token = String(process.env.ARCHIFY_AUTH_TOKEN || '').trim();
const fallbackEvent = process.argv[2] || 'context';
const samePath = (a, b) => path.resolve(String(a || '')).toLowerCase() === path.resolve(String(b || '')).toLowerCase();

// Several projects can run a watcher at once, so a fixed port would talk to the wrong one.
// Find the watcher through the project's own lock record and confirm it serves this project.
async function resolveBaseUrl(projectRoot) {
  if (process.env.ARCHIFY_URL) return process.env.ARCHIFY_URL.replace(/\/+$/, '');
  const candidates = [];
  try {
    const lock = readWatcherLockRecord(projectRoot);
    if (lock?.port) candidates.push(Number(lock.port));
  } catch { /* unreadable lock: fall through */ }
  if (process.env.ARCHIFY_PORT) candidates.push(Number(process.env.ARCHIFY_PORT));
  for (const port of [...new Set(candidates)].filter(Number.isInteger)) {
    try {
      const health = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(Number(process.env.ARCHIFY_HOOK_HEALTH_MS) || 400) }).then(r => (r.ok ? r.json() : null));
      if (health && (!health.projectRoot || samePath(health.projectRoot, projectRoot))) return `http://127.0.0.1:${port}`;
    } catch { /* try next */ }
  }
  return null;
}

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { raw += chunk; });
process.stdin.on('end', async () => {
  let payload = {};
  try { payload = raw.trim() ? JSON.parse(raw) : {}; } catch { payload = {}; }
  const projectRoot = path.resolve(process.env.ARCHIFY_PROJECT_ROOT || process.env.CLAUDE_PROJECT_DIR || payload.cwd || process.cwd());
  // The prompt text stays on the developer's machine: only its length is reported.
  const prompt = String(payload.prompt || payload.user_prompt || '');
  const body = {
    event: payload.hook_event_name || payload.event || fallbackEvent,
    sessionId: payload.session_id || payload.sessionId || null,
    agent: payload.agent || 'ClaudeCode',
    promptChars: prompt.length,
    tool_name: payload.tool_name || null,
    tool_input: payload.tool_input || null,
  };
  try {
    const baseUrl = await resolveBaseUrl(projectRoot);
    if (!baseUrl) return;
    const headers = { 'content-type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    const res = await fetch(baseUrl + '/api/hooks/turn', {
      method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(1500),
    });
    if (res.ok) {
      const json = await res.json();
      if (json?.aiContext?.promptHint) process.stdout.write(json.aiContext.promptHint + '\n');
    }
  } catch {
    // Fail open: never interrupt the developer's IDE workflow if the watcher is stopped.
  }
});
