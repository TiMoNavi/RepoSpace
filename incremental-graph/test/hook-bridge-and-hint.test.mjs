import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildPromptHint } from '../src/lib/auto-turn-detector.mjs';
import { watcherLockPath } from '../src/lib/watcher-lock.mjs';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function fakeWatcher(projectRoot, hint) {
  const seen = [];
  const server = http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, ready: true, projectRoot }));
      return;
    }
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      seen.push({ url: req.url, body: JSON.parse(body || '{}') });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, aiContext: { promptHint: hint } }));
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port, seen })));
}

function runBridge(env, payload) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, [path.join(appRoot, 'src', 'hook-bridge.mjs'), 'UserPromptSubmit'], { env: { ...process.env, ARCHIFY_HOOK_HEALTH_MS: '5000', ...env } });  // a loaded CI box must not turn the 400 ms probe into a skipped hint
    let out = '';
    child.stdout.on('data', c => { out += c; });
    child.on('close', code => resolve({ code, out }));
    child.stdin.end(JSON.stringify(payload));
  });
}

test('buildPromptHint names where and why, caps its size, and tells the AI not to defer', () => {
  const alerts = Array.from({ length: 5 }, (_, i) => ({
    id: 'drift-' + i, severity: 'critical', title: `禁止依赖违规 ${i}`,
    reason: 'UI 不应依赖数据层 '.repeat(30), affectedFiles: ['src/ui/a.ts', 'src/data/db.ts', 'a', 'b'],
  }));
  const hint = buildPromptHint(alerts, [{ id: 'w1', title: '支付流程' }]);
  assert.match(hint, /src\/ui\/a\.ts/);
  assert.match(hint, /禁止依赖违规 0/);
  assert.match(hint, /另有 2 条/);
  assert.match(hint, /不要自行暂缓/);
  assert.match(hint, /支付流程/);
  assert.ok(hint.length <= 1200);
  assert.equal(buildPromptHint([], []), null);
});

test('hook bridge finds this project\'s watcher through its lock, never sends the prompt text, and ignores another project\'s watcher', async t => {
  const project = await fs.mkdtemp(path.join(appRoot, 'test', '.case-hook-'));
  t.after(() => fs.rm(project, { recursive: true, force: true }));
  const mine = await fakeWatcher(project, '请先修复 src/ui/a.ts');
  const other = await fakeWatcher(path.join(project, '..', 'some-other-project'), 'WRONG PROJECT');
  t.after(() => { mine.server.close(); other.server.close(); });

  await fs.mkdir(path.dirname(watcherLockPath(project)), { recursive: true });
  await fs.writeFile(watcherLockPath(project), JSON.stringify({ port: mine.port, pid: process.pid }));

  const secret = '我的密钥是 sk-secret-123，请帮我改 src/ui/a.ts';
  const result = await runBridge({ ARCHIFY_PROJECT_ROOT: project, ARCHIFY_PORT: String(other.port) },
    { hook_event_name: 'UserPromptSubmit', session_id: 's1', prompt: secret });
  assert.equal(result.code, 0);
  assert.match(result.out, /请先修复 src\/ui\/a\.ts/);
  assert.equal(other.seen.length, 0, 'the other project\'s watcher must not be contacted');
  assert.equal(mine.seen.length, 1);
  assert.equal(mine.seen[0].url, '/api/hooks/turn');
  assert.equal(mine.seen[0].body.promptChars, secret.length);
  assert.ok(!JSON.stringify(mine.seen[0].body).includes('sk-secret'), 'prompt text is never sent');
  assert.equal(mine.seen[0].body.prompt, undefined);
});

test('hook bridge refuses a watcher that serves a different project even on the configured port, and stays silent', async t => {
  const project = await fs.mkdtemp(path.join(appRoot, 'test', '.case-hook2-'));
  t.after(() => fs.rm(project, { recursive: true, force: true }));
  const other = await fakeWatcher(path.join(project, '..', 'some-other-project'), 'WRONG PROJECT');
  t.after(() => other.server.close());
  const result = await runBridge({ ARCHIFY_PROJECT_ROOT: project, ARCHIFY_PORT: String(other.port) }, { hook_event_name: 'Stop' });
  assert.equal(result.code, 0);
  assert.equal(result.out, '');
  assert.equal(other.seen.length, 0);
});
