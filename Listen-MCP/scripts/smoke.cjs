const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'vscode') return {};
  return originalLoad.call(this, request, parent, isMain);
};

const { mergeCodexSessions, parseCodexFile } = require('../dist/codexCollector.js');
const fixture = path.join(__dirname, 'fixtures', 'codex-session.jsonl');
const parsed = parseCodexFile(fixture, fs.readFileSync(fixture, 'utf8'));

assert.equal(parsed.provider, 'Codex · VS Code');
assert.equal(parsed.model, 'gpt-6.3');
assert.equal(parsed.status, 'completed');
assert.equal(parsed.summary, 'Updated the dashboard and verified the build.');
assert.equal(parsed.context.used, 1100);
assert.equal(parsed.context.max, 4096);
assert.equal(parsed.context.cached, 200);

const subtask = {
  ...parsed,
  summary: 'Subagent update.',
  status: 'working',
  updatedAt: new Date(Date.now() + 1000).toISOString(),
  tools: ['exec_command'],
  context: { ...parsed.context, used: 1800 },
};
const merged = mergeCodexSessions([parsed, subtask], 50);
assert.equal(merged.length, 1);
assert.equal(merged[0].id, parsed.id);
assert.equal(merged[0].status, 'working');
assert.equal(merged[0].summary, 'Subagent update.');
assert.deepEqual(merged[0].tools, ['exec_command']);
assert.equal(merged[0].context.used, 1800);
console.log('Codex session parser smoke test passed.');
