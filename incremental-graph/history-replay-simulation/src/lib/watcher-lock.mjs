import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const rootHash = root => createHash('sha256').update(path.resolve(root).toLowerCase()).digest('hex').slice(0, 24);

export function projectLockDirectory(projectRoot) {
  return path.join(path.resolve(projectRoot), '.archify-live', 'locks');
}

export function watcherLockPath(projectRoot, lockDirectory = projectLockDirectory(projectRoot)) {
  return path.join(lockDirectory, rootHash(projectRoot) + '.json');
}

function readLock(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT' || error instanceof SyntaxError) return null; throw error; }
}

export function readWatcherLockRecord(projectRoot, lockDirectory = projectLockDirectory(projectRoot)) {
  return readLock(watcherLockPath(projectRoot, lockDirectory));
}

function processIsAlive(pid) {
  if (!Number.isInteger(pid) || pid < 1) return false;
  try { process.kill(pid, 0); return true; }
  catch (error) { return error.code === 'EPERM'; }
}

async function respondsAsOwner(record) {
  if (!record?.port || !processIsAlive(record.pid)) return false;
  try {
    const response = await fetch('http://127.0.0.1:' + record.port + '/health', {
      signal: AbortSignal.timeout(250),
    });
    if (!response.ok) return false;
    const health = await response.json();
    return health.pid === record.pid && path.resolve(health.projectRoot) === path.resolve(record.projectRoot);
  } catch { return false; }
}

export async function acquireWatcherLock(projectRoot, port, { lockDirectory } = {}) {
  const lockPath = watcherLockPath(projectRoot, lockDirectory);
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  const record = {
    pid: process.pid,
    port,
    projectRoot: path.resolve(projectRoot),
    token: randomUUID(),
    startedAt: new Date().toISOString(),
  };

  for (let attempt = 0; attempt < 200; attempt++) {
    try {
      const descriptor = fs.openSync(lockPath, 'wx');
      try { fs.writeFileSync(descriptor, JSON.stringify(record) + '\n'); }
      finally { fs.closeSync(descriptor); }
      return { owner: true, lockPath, token: record.token, port };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }

    const previous = readLock(lockPath);
    if (previous) {
      if (processIsAlive(previous.pid) && await respondsAsOwner(previous)) {
        return { owner: false, lockPath, port: previous.port, projectRoot: previous.projectRoot };
      }
      // The owner may be between lock creation and HTTP server readiness.
      // Limit this grace period so dead or misconfigured owners can recover.
      if (processIsAlive(previous.pid) && Date.now() - Date.parse(previous.startedAt || 0) < 5000) {
        await delay(50);
        continue;
      }
    }
    let stat;
    try { stat = fs.statSync(lockPath); }
    catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    if (!previous && Date.now() - stat.mtimeMs < 5000) {
      await delay(25);
      continue;
    }
    try { fs.unlinkSync(lockPath); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    await delay(25);
  }
  throw new Error('Could not acquire the Archify watcher lock after clearing stale owners');
}

export function releaseWatcherLock(lock) {
  if (!lock?.owner) return;
  const current = readLock(lock.lockPath);
  if (current?.token === lock.token) fs.rmSync(lock.lockPath, { force: true });
}
