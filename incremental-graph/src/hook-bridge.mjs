#!/usr/bin/env node
// Lightweight host-hook bridge for Claude Code / Codex / VS Code.
// Reads hook JSON from stdin, posts to local RepoSpace /api/hooks/turn,
// and prints any active drift/watch promptHint to stdout. Never blocks or fails the host IDE.

const port = Number(process.env.ARCHIFY_PORT || 4173);
const baseUrl = (process.env.ARCHIFY_URL || `http://127.0.0.1:${port}`).replace(/\/+$/, '');
const token = String(process.env.ARCHIFY_AUTH_TOKEN || '').trim();
const fallbackEvent = process.argv[2] || 'context';

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { raw += chunk; });
process.stdin.on('end', async () => {
  let payload = {};
  try { payload = raw.trim() ? JSON.parse(raw) : {}; } catch { payload = {}; }
  const body = {
    event: payload.hook_event_name || payload.event || fallbackEvent,
    sessionId: payload.session_id || payload.sessionId || null,
    agent: payload.agent || 'ClaudeCode',
    prompt: payload.prompt || payload.user_prompt || '',
    tool_name: payload.tool_name || null,
    tool_input: payload.tool_input || null,
  };
  try {
    const headers = { 'content-type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    const res = await fetch(baseUrl + '/api/hooks/turn', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(1500),
    });
    if (res.ok) {
      const json = await res.json();
      if (json?.aiContext?.promptHint) {
        process.stdout.write(json.aiContext.promptHint + '\n');
      }
    }
  } catch {
    // Fail open: never interrupt the developer's IDE workflow if watcher is stopped.
  }
});
