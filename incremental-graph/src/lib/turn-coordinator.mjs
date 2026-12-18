import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export const SYNC_MODES = new Set(['turn', 'hybrid', 'save']);
export const DEFAULT_MAX_TURN_DURATION_MS = 10 * 60_000;
export const DEFAULT_MAX_LOGGED_TURNS = 500;

const stable = value => JSON.stringify(value, null, 2) + '\n';

function atomicWrite(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = file + '.next-' + randomUUID();
  fs.writeFileSync(temporary, content);
  fs.renameSync(temporary, file);
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return null;
    throw error;
  }
}

function normalizeRelPath(file, projectRoot = null) {
  if (!file || typeof file !== 'string') return null;
  const trimmed = file.trim();
  if (!trimmed) return null;
  if (projectRoot && path.isAbsolute(trimmed)) {
    const rel = path.relative(projectRoot, trimmed).split(path.sep).join('/');
    if (!rel || rel === '..' || rel.startsWith('../') || path.isAbsolute(rel)) return null;
    return rel;
  }
  return trimmed.replaceAll('\\', '/').replace(/^\.\//, '');
}

function sanitizeText(value, maxLen = 200) {
  if (value == null) return null;
  const str = String(value).trim();
  return str ? str.slice(0, maxLen) : null;
}

export class TurnCoordinator {
  constructor({
    dataRoot,
    projectRoot = null,
    syncMode = 'hybrid',
    debounceMs = 180,
    maxWaitMs = 1500,
    maxTurnDurationMs = DEFAULT_MAX_TURN_DURATION_MS,
    maxLoggedTurns = DEFAULT_MAX_LOGGED_TURNS,
    onFlush = async () => null,
    onStateChange = () => {},
  } = {}) {
    if (!dataRoot) throw new Error('TurnCoordinator requires dataRoot');
    if (!SYNC_MODES.has(syncMode)) {
      throw new Error(`Invalid syncMode "${syncMode}". Must be one of: turn, hybrid, save`);
    }
    this.dataRoot = path.resolve(dataRoot);
    this.projectRoot = projectRoot ? path.resolve(projectRoot) : null;
    this.turnsFile = path.join(this.dataRoot, 'turns.json');
    this.syncMode = syncMode;
    this.debounceMs = Math.max(10, Number(debounceMs) || 180);
    this.maxWaitMs = Math.max(this.debounceMs, Number(maxWaitMs) || 1500);
    this.maxTurnDurationMs = Math.max(100, Number(maxTurnDurationMs) || DEFAULT_MAX_TURN_DURATION_MS);
    this.maxLoggedTurns = Math.max(10, Number(maxLoggedTurns) || DEFAULT_MAX_LOGGED_TURNS);
    this.onFlush = onFlush;
    this.onStateChange = onStateChange;

    this.activeTurns = new Map();
    this.pendingBuffer = new Set();
    this.pendingFullReconcile = false;
    this.pendingFlowChanged = false;

    this.#debounceTimer = null;
    this.#maxWaitTimer = null;
    this.#flushQueue = Promise.resolve();
    this.#closed = false;

    const persisted = this.#readLog();
    if (persisted.syncMode && SYNC_MODES.has(persisted.syncMode) && arguments[0]?.syncMode === undefined) {
      this.syncMode = persisted.syncMode;
    }
    this.lastTurn = persisted.turns.length ? persisted.turns[persisted.turns.length - 1] : null;
  }

  #debounceTimer;
  #maxWaitTimer;
  #flushQueue;
  #closed;

  #readLog() {
    const data = readJson(this.turnsFile);
    if (!data || typeof data !== 'object') return { version: 1, syncMode: this.syncMode, turns: [] };
    return {
      version: 1,
      syncMode: SYNC_MODES.has(data.syncMode) ? data.syncMode : this.syncMode,
      turns: Array.isArray(data.turns) ? data.turns : [],
    };
  }

  #writeLog(updater) {
    const current = this.#readLog();
    const next = updater(current) || current;
    next.version = 1;
    next.syncMode = this.syncMode;
    next.turns = (Array.isArray(next.turns) ? next.turns : []).slice(-this.maxLoggedTurns);
    atomicWrite(this.turnsFile, stable(next));
    return next;
  }

  #appendTurnRecord(turnRecord) {
    this.lastTurn = turnRecord;
    this.#writeLog(state => {
      const filtered = state.turns.filter(item => item.turnId !== turnRecord.turnId);
      filtered.push(turnRecord);
      return { ...state, turns: filtered };
    });
  }

  #emitState(reason, extra = {}) {
    try {
      this.onStateChange({ reason, ...this.status(), ...extra });
    } catch (error) {
      console.error(`TurnCoordinator state notification failed: ${error.stack || error}`);
    }
  }

  #clearDebounceTimers() {
    if (this.#debounceTimer) {
      clearTimeout(this.#debounceTimer);
      this.#debounceTimer = null;
    }
    if (this.#maxWaitTimer) {
      clearTimeout(this.#maxWaitTimer);
      this.#maxWaitTimer = null;
    }
  }

  #scheduleDebouncedFlush() {
    if (this.#closed) return;
    if (this.#debounceTimer) clearTimeout(this.#debounceTimer);
    this.#debounceTimer = setTimeout(() => {
      this.#flushBuffered({ turn: null, trigger: 'file-save' }).catch(error => {
        console.error(`TurnCoordinator debounced flush failed: ${error.stack || error}`);
      });
    }, this.debounceMs);
    if (!this.#maxWaitTimer) {
      this.#maxWaitTimer = setTimeout(() => {
        this.#flushBuffered({ turn: null, trigger: 'max-wait' }).catch(error => {
          console.error(`TurnCoordinator max-wait flush failed: ${error.stack || error}`);
        });
      }, this.maxWaitMs);
    }
  }

  #hasBufferedWork() {
    return this.pendingBuffer.size > 0 || this.pendingFullReconcile || this.pendingFlowChanged;
  }

  #enqueueFlush(fn) {
    const run = this.#flushQueue.then(fn);
    this.#flushQueue = run.catch(() => {});
    return run;
  }

  async #flushBuffered({ turn = null, explicitPaths = null, forceFlush = false, trigger = 'turn' } = {}) {
    this.#clearDebounceTimers();
    return this.#enqueueFlush(async () => {
      const pathsSet = new Set(this.pendingBuffer);
      if (Array.isArray(explicitPaths)) {
        for (const item of explicitPaths) {
          const rel = normalizeRelPath(item, this.projectRoot);
          if (rel) pathsSet.add(rel);
        }
      }
      if (turn?.files) {
        for (const item of turn.files) {
          const rel = normalizeRelPath(item, this.projectRoot);
          if (rel) pathsSet.add(rel);
        }
      }
      const fullReconcile = Boolean(this.pendingFullReconcile || turn?.fullReconcile);
      const flowChanged = Boolean(this.pendingFlowChanged || turn?.flowChanged);

      this.pendingBuffer.clear();
      this.pendingFullReconcile = false;
      this.pendingFlowChanged = false;

      // Clear already-flushed paths from any other still-open concurrent window turns
      for (const otherTurn of this.activeTurns.values()) {
        for (const flushedPath of pathsSet) otherTurn.touchedFiles.delete(flushedPath);
        if (fullReconcile) otherTurn.fullReconcile = false;
        if (flowChanged) otherTurn.flowChanged = false;
      }

      const paths = [...pathsSet].sort();
      if (!forceFlush && !fullReconcile && !flowChanged && paths.length === 0) {
        return null;
      }

      const turnMeta = turn ? {
        turnId: turn.turnId,
        ...(turn.windowId ? { windowId: turn.windowId } : {}),
        ...(turn.sessionId ? { sessionId: turn.sessionId } : {}),
        ...(turn.agent ? { agent: turn.agent } : {}),
        ...(turn.summary ? { summary: turn.summary } : {}),
        ...(turn.startedAt ? { startedAt: turn.startedAt } : {}),
        ...(turn.endedAt ? { endedAt: turn.endedAt } : {}),
        ...(turn.autoClosed ? { autoClosed: true } : {}),
      } : null;

      return this.onFlush({
        paths: fullReconcile ? null : paths,
        changedPaths: paths,
        fullReconcile,
        flowChanged,
        turn: turnMeta,
        trigger,
      });
    });
  }

  setSyncMode(mode) {
    if (!SYNC_MODES.has(mode)) {
      throw new Error(`Invalid syncMode "${mode}". Must be one of: turn, hybrid, save`);
    }
    const previous = this.syncMode;
    this.syncMode = mode;
    this.#writeLog(state => ({ ...state, syncMode: mode }));
    if (mode === 'turn') {
      this.#clearDebounceTimers();
    } else if ((mode === 'save' || (mode === 'hybrid' && this.activeTurns.size === 0)) && this.#hasBufferedWork()) {
      this.#scheduleDebouncedFlush();
    }
    if (previous !== mode) this.#emitState('sync-mode-changed', { previousSyncMode: previous });
    return this.status();
  }

  notifyFileChange(relPath = null, { full = false, flowChanged = false } = {}) {
    if (this.#closed) return { buffered: false, activeTurns: this.activeTurns.size };
    const normalized = normalizeRelPath(relPath, this.projectRoot);
    if (normalized) this.pendingBuffer.add(normalized);
    if (full) this.pendingFullReconcile = true;
    if (flowChanged) this.pendingFlowChanged = true;

    for (const active of this.activeTurns.values()) {
      if (normalized) active.touchedFiles.add(normalized);
      if (full) active.fullReconcile = true;
      if (flowChanged) active.flowChanged = true;
    }

    if (this.syncMode === 'save') {
      this.#scheduleDebouncedFlush();
      return { buffered: false, scheduled: true, syncMode: this.syncMode, activeTurns: this.activeTurns.size };
    }

    if (this.syncMode === 'turn' || this.activeTurns.size > 0) {
      this.#clearDebounceTimers();
      return {
        buffered: true,
        scheduled: false,
        syncMode: this.syncMode,
        activeTurns: this.activeTurns.size,
        bufferedFileCount: this.pendingBuffer.size,
      };
    }

    // syncMode === 'hybrid' and no active AI turn -> live debounced save sync
    this.#scheduleDebouncedFlush();
    return { buffered: false, scheduled: true, syncMode: this.syncMode, activeTurns: 0 };
  }

  startTurn({
    turnId = null,
    windowId = null,
    sessionId = null,
    agent = 'AI',
    summary = '',
    startedAt = null,
    timeoutMs = null,
  } = {}) {
    if (this.#closed) throw new Error('TurnCoordinator is closed');
    const resolvedId = sanitizeText(turnId, 128) || 'turn-' + Date.now().toString(36) + '-' + randomUUID().slice(0, 8);
    const existing = this.activeTurns.get(resolvedId);
    if (existing?.timer) clearTimeout(existing.timer);

    if (this.syncMode !== 'save') {
      this.#clearDebounceTimers();
    }

    const duration = Math.max(100, Number(timeoutMs) || this.maxTurnDurationMs);
    const entry = {
      turnId: resolvedId,
      windowId: sanitizeText(windowId, 128) || existing?.windowId || 'default',
      sessionId: sanitizeText(sessionId, 200) || existing?.sessionId || null,
      agent: sanitizeText(agent, 100) || existing?.agent || 'AI',
      summary: sanitizeText(summary, 1000) || existing?.summary || '',
      startedAt: sanitizeText(startedAt, 64) || existing?.startedAt || new Date().toISOString(),
      touchedFiles: existing?.touchedFiles || new Set(),
      fullReconcile: Boolean(existing?.fullReconcile),
      flowChanged: Boolean(existing?.flowChanged),
      timer: null,
    };

    entry.timer = setTimeout(() => {
      this.#autoExpireTurn(resolvedId).catch(error => {
        console.error(`TurnCoordinator auto-expire failed for ${resolvedId}: ${error.stack || error}`);
      });
    }, duration);
    if (typeof entry.timer.unref === 'function') entry.timer.unref();

    this.activeTurns.set(resolvedId, entry);
    this.#emitState('turn-started', { turnId: resolvedId });
    return this.#serializeActiveTurn(entry);
  }

  async #autoExpireTurn(turnId) {
    const active = this.activeTurns.get(turnId);
    if (!active) return null;
    const autoSummary = active.summary
      ? `${active.summary} (auto-closed)`
      : 'AI turn timed out (auto-closed)';
    return this.endTurn({
      turnId,
      summary: autoSummary,
      status: 'auto-closed',
      autoClosed: true,
    });
  }

  async endTurn({
    turnId,
    windowId = null,
    sessionId = null,
    agent = null,
    summary = null,
    files = null,
    endedAt = null,
    status = 'completed',
    autoClosed = false,
  } = {}) {
    const resolvedId = sanitizeText(turnId, 128);
    if (!resolvedId) throw new Error('endTurn requires turnId');
    const active = this.activeTurns.get(resolvedId);
    if (active) {
      if (active.timer) clearTimeout(active.timer);
      this.activeTurns.delete(resolvedId);
    }

    const explicitFiles = Array.isArray(files)
      ? files.map(file => normalizeRelPath(file, this.projectRoot)).filter(Boolean)
      : [];
    const combinedFiles = new Set([
      ...(active ? active.touchedFiles : []),
      ...this.pendingBuffer,
      ...explicitFiles,
    ]);

    const nowIso = sanitizeText(endedAt, 64) || new Date().toISOString();
    const turnRecord = {
      turnId: resolvedId,
      windowId: sanitizeText(windowId, 128) || active?.windowId || 'default',
      sessionId: sanitizeText(sessionId, 200) || active?.sessionId || null,
      agent: sanitizeText(agent, 100) || active?.agent || 'AI',
      summary: sanitizeText(summary, 1000) ?? active?.summary ?? '',
      status: autoClosed ? 'auto-closed' : (sanitizeText(status, 32) || 'completed'),
      ...(autoClosed ? { autoClosed: true } : {}),
      startedAt: active?.startedAt || nowIso,
      endedAt: nowIso,
      files: [...combinedFiles].sort(),
      fullReconcile: Boolean(active?.fullReconcile || this.pendingFullReconcile),
      flowChanged: Boolean(active?.flowChanged || this.pendingFlowChanged),
    };

    const updateResult = await this.#flushBuffered({
      turn: turnRecord,
      explicitPaths: explicitFiles,
      trigger: autoClosed ? 'turn-timeout' : 'turn-end',
    });

    turnRecord.rendered = updateResult?.rendered || [];
    turnRecord.changedCount = updateResult?.changed?.length ?? turnRecord.files.length;
    turnRecord.noop = updateResult ? Boolean(updateResult.noop) : true;

    this.#appendTurnRecord(turnRecord);
    this.#emitState(autoClosed ? 'turn-auto-closed' : 'turn-ended', { turn: turnRecord });
    return { turn: turnRecord, updateResult };
  }

  async commitTurn({
    turnId = null,
    windowId = null,
    sessionId = null,
    agent = 'AI',
    summary = '',
    paths = null,
    files = null,
    startedAt = null,
    endedAt = null,
    fullReconcile = false,
    flowChanged = false,
  } = {}) {
    const resolvedId = sanitizeText(turnId, 128) || 'turn-' + Date.now().toString(36) + '-' + randomUUID().slice(0, 8);
    const explicitInput = Array.isArray(paths) ? paths : (Array.isArray(files) ? files : null);
    if (fullReconcile) this.pendingFullReconcile = true;
    if (flowChanged) this.pendingFlowChanged = true;
    if (this.activeTurns.has(resolvedId)) {
      return this.endTurn({
        turnId: resolvedId,
        windowId,
        sessionId,
        agent,
        summary,
        files: explicitInput,
        endedAt,
      });
    }
    const nowIso = sanitizeText(endedAt, 64) || new Date().toISOString();
    const explicitFiles = Array.isArray(explicitInput)
      ? explicitInput.map(file => normalizeRelPath(file, this.projectRoot)).filter(Boolean)
      : [];
    const combinedFiles = new Set([...this.pendingBuffer, ...explicitFiles]);
    const turnRecord = {
      turnId: resolvedId,
      windowId: sanitizeText(windowId, 128) || 'default',
      sessionId: sanitizeText(sessionId, 200) || null,
      agent: sanitizeText(agent, 100) || 'AI',
      summary: sanitizeText(summary, 1000) || '',
      status: 'completed',
      startedAt: sanitizeText(startedAt, 64) || nowIso,
      endedAt: nowIso,
      files: [...combinedFiles].sort(),
      fullReconcile: Boolean(fullReconcile || this.pendingFullReconcile),
      flowChanged: Boolean(flowChanged || this.pendingFlowChanged),
    };

    const updateResult = await this.#flushBuffered({
      turn: turnRecord,
      explicitPaths: explicitFiles,
      forceFlush: Boolean(fullReconcile || flowChanged || combinedFiles.size > 0),
      trigger: 'turn-commit',
    });

    turnRecord.rendered = updateResult?.rendered || [];
    turnRecord.changedCount = updateResult?.changed?.length ?? turnRecord.files.length;
    turnRecord.noop = updateResult ? Boolean(updateResult.noop) : true;

    this.#appendTurnRecord(turnRecord);
    this.#emitState('turn-committed', { turn: turnRecord });
    return { turn: turnRecord, updateResult };
  }

  async flushManual({ summary = 'Manual sync', paths = null, fullReconcile = false, flowChanged = false } = {}) {
    if (fullReconcile) this.pendingFullReconcile = true;
    if (flowChanged) this.pendingFlowChanged = true;
    const explicitFiles = Array.isArray(paths)
      ? paths.map(file => normalizeRelPath(file, this.projectRoot)).filter(Boolean)
      : null;
    const updateResult = await this.#flushBuffered({
      turn: summary ? {
        turnId: 'manual-' + Date.now().toString(36) + '-' + randomUUID().slice(0, 6),
        windowId: 'manual',
        agent: 'user',
        summary: sanitizeText(summary, 1000) || 'Manual sync',
        startedAt: new Date().toISOString(),
        endedAt: new Date().toISOString(),
      } : null,
      explicitPaths: explicitFiles,
      forceFlush: true,
      trigger: 'manual',
    });
    this.#emitState('manual-flush');
    return { updateResult, status: this.status() };
  }

  flushNow(options = {}) {
    return this.flushManual(options);
  }

  #serializeActiveTurn(entry) {
    return {
      turnId: entry.turnId,
      windowId: entry.windowId,
      sessionId: entry.sessionId,
      agent: entry.agent,
      summary: entry.summary,
      startedAt: entry.startedAt,
      touchedFileCount: entry.touchedFiles.size,
      touchedFiles: [...entry.touchedFiles].sort(),
      fullReconcile: entry.fullReconcile,
      flowChanged: entry.flowChanged,
    };
  }

  status() {
    const bufferedFiles = [...this.pendingBuffer].sort();
    return {
      syncMode: this.syncMode,
      activeTurnCount: this.activeTurns.size,
      activeTurns: [...this.activeTurns.values()].map(entry => this.#serializeActiveTurn(entry)),
      bufferedFileCount: bufferedFiles.length,
      bufferedFiles,
      pendingFullReconcile: this.pendingFullReconcile,
      pendingFlowChanged: this.pendingFlowChanged,
      lastTurn: this.lastTurn,
    };
  }

  recentTurns(limit = 50) {
    const safeLimit = Math.max(1, Math.min(this.maxLoggedTurns, Math.floor(Number(limit) || 50)));
    const { turns } = this.#readLog();
    return turns.slice(-safeLimit).reverse();
  }

  close() {
    this.#closed = true;
    this.#clearDebounceTimers();
    for (const active of this.activeTurns.values()) {
      if (active.timer) clearTimeout(active.timer);
    }
    this.activeTurns.clear();
  }
}
