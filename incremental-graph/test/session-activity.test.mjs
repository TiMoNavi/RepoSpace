import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { SessionActivityStore } from '../src/lib/session-activity.mjs';

test('stores local Codex snapshots and correlates history by file overlap and time', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'archify-session-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const projectRoot = path.join(root, 'workspace');
  const store = new SessionActivityStore({ dataRoot: path.join(root, 'data'), projectRoot });
  const at = '2026-12-18T08:00:00.000Z';
  assert.equal(store.upsert([{ id: 'session-1', cwd: projectRoot, updatedAt: at, summary: 'Updated order flow', recentFiles: ['src/order.ts'], tools: ['exec_command'] }]), 1);
  assert.equal(store.upsert([{ id: 'other-workspace', cwd: root, updatedAt: at, recentFiles: ['src/order.ts'] }]), 1);
  const linked = store.forHistoryEvent({ at, files: ['src/order.ts'] });
  assert.equal(linked.length, 1);
  assert.equal(linked[0].id, 'session-1');
  assert.match(linked[0].correlation, /file-overlap/);
  assert.equal(store.forHistoryEvent({ at, files: ['src/payment.ts'] }).length, 0);
  assert.equal(store.forHistoryEvent({ at: '2026-12-18T12:00:00.000Z', files: ['src/order.ts'] }).length, 0);
});
