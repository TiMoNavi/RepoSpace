import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import fs from 'node:fs/promises';
import { acquireWatcherLock, releaseWatcherLock } from '../src/lib/watcher-lock.mjs';

test('concurrent windows reuse one ready watcher for a project', async t => {
  const projectRoot = path.join(os.tmpdir(), 'archify-lock-test-' + process.pid);
  const lockDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'archify-lock-directory-'));
  t.after(() => fs.rm(lockDirectory, { recursive: true, force: true }));
  const server = http.createServer((req, res) => {
    if (req.url !== '/health') { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ pid: process.pid, projectRoot }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const port = server.address().port;
  const owner = await acquireWatcherLock(projectRoot, port, { lockDirectory });
  const second = await acquireWatcherLock(projectRoot, port, { lockDirectory });
  assert.equal(owner.owner, true);
  assert.equal(second.owner, false);
  assert.equal(second.port, port);
  releaseWatcherLock(second);
  releaseWatcherLock(owner);
  assert.equal(await fs.access(owner.lockPath).then(() => true, () => false), false);
});
