const ACTIVE_SESSION_STATES = new Set(['running', 'active', 'thinking', 'editing', 'streaming', 'in_progress']);
const IDLE_SESSION_STATES = new Set(['completed', 'idle', 'done', 'finished', 'stopped', 'waiting']);

function normalizeHookEvent(rawEvent) {
  const value = String(rawEvent || '').trim().toLowerCase();
  if (['start', 'begin', 'userpromptsubmit', 'prompt-start', 'turn-start'].includes(value)) return 'start';
  if (['edit', 'posttooluse', 'file-edit', 'write'].includes(value)) return 'edit';
  if (['end', 'stop', 'turn-end', 'complete', 'completed', 'response-end'].includes(value)) return 'end';
  return 'context';
}

const HINT_BUDGET = 1200;

// What the AI reads at the start of a turn: where the drift is and why, within a fixed budget.
// Deferring is the user's decision, so the AI is told to fix the code or propose a blueprint
// change instead.
export function buildPromptHint(alerts = [], watches = []) {
  const lines = [];
  if (alerts.length) {
    lines.push(`存在 ${alerts.length} 条未暂缓的架构偏离告警（深红），请优先修复，或用蓝图提案说明为何理想架构应改变；暂缓只能由用户决定，不要自行暂缓：`);
    for (const alert of alerts.slice(0, 3)) {
      const where = (alert.affectedFiles || []).slice(0, 3).join('、') || (alert.affectedModules || []).slice(0, 3).join('、');
      lines.push(`- [${alert.severity || 'high'}] ${alert.title || alert.kind}${where ? `（${where}）` : ''}：${String(alert.reason || '').slice(0, 140)}`);
    }
    if (alerts.length > 3) lines.push(`- 另有 ${alerts.length - 3} 条，见 archify_get_alerts`);
  }
  if (watches.length) {
    const names = watches.slice(0, 4).map(w => w.title || w.id).filter(Boolean).join('、');
    lines.push(`用户重点关注 ${watches.length} 个逻辑区域${names ? `（${names}）` : ''}，改动相关文件时请留意影响。`);
  }
  if (!lines.length) return null;
  const text = lines.join('\n');
  return text.length > HINT_BUDGET ? text.slice(0, HINT_BUDGET - 1) + '…' : text;
}

export class AutoTurnDetector {
  constructor({ turnCoordinator, onAutoCommit = () => {} } = {}) {
    this.turnCoordinator = turnCoordinator;
    this.onAutoCommit = onAutoCommit;
    this.sessionStates = new Map();
    this.autoTurnsBySession = new Map();
  }

  async processSessionSnapshot(snapshot) {
    const sessions = Array.isArray(snapshot?.sessions) ? snapshot.sessions : [];
    const committed = [];
    for (const session of sessions) {
      const id = String(session?.id || session?.sessionId || '').trim();
      if (!id) continue;
      const status = String(session?.status || '').trim().toLowerCase();
      const prev = this.sessionStates.get(id);
      this.sessionStates.set(id, { status, updatedAt: session.updatedAt || null });

      // Detect transition from active -> completed/idle, or a newly completed session with pending edits
      const wasActive = prev && ACTIVE_SESSION_STATES.has(prev.status);
      const isNowIdle = IDLE_SESSION_STATES.has(status);
      const newlyCompleted = isNowIdle && (!prev || prev.updatedAt !== session.updatedAt);

      if ((wasActive && isNowIdle) || (newlyCompleted && status === 'completed')) {
        const turnStatus = this.turnCoordinator?.status?.();
        const hasPending = (turnStatus?.bufferedFileCount || 0) > 0 || Boolean(turnStatus?.pendingFullReconcile);
        const hasExplicitTurn = (turnStatus?.activeTurns || []).some(t => t.sessionId === id);
        if (!hasExplicitTurn && hasPending) {
          const outcome = await this.turnCoordinator.commitTurn({
            sessionId: id,
            windowId: session.windowId || ('session-' + id.slice(0, 12)),
            agent: session.provider || session.agent || 'AI',
            summary: session.summary || '自动检测 AI 会话轮次结束并同步',
            files: Array.isArray(session.recentFiles) ? session.recentFiles : null,
          });
          committed.push({ sessionId: id, outcome });
          this.onAutoCommit({ sessionId: id, session, outcome });
        }
      }
    }
    return committed;
  }

  async handleHook(payload = {}, { driftEngine = null, watchlistStore = null, workspaceStore = null, graph = null } = {}) {
    const event = normalizeHookEvent(payload.event || payload.hook_event_name || payload.hookEvent);
    const sessionId = payload.sessionId || payload.session_id || null;
    const windowId = payload.windowId || payload.window_id || (sessionId ? 'hook-' + String(sessionId).slice(0, 16) : 'hook-default');
    const agent = payload.agent || payload.provider || payload.tool_name || 'AI-Hook';
    const summary = String(payload.summary || payload.prompt || '').trim();
    const files = Array.isArray(payload.files)
      ? payload.files
      : (payload.file ? [payload.file] : (payload.tool_input?.file_path ? [payload.tool_input.file_path] : []));

    let action = 'context';
    let turn = null;
    let outcome = null;

    if (event === 'start' && this.turnCoordinator) {
      turn = this.turnCoordinator.startTurn({
        turnId: payload.turnId || null,
        windowId,
        sessionId,
        agent,
        summary: summary || 'Host hook turn started',
      });
      if (sessionId) this.autoTurnsBySession.set(sessionId, turn.turnId);
      action = 'turn-started';
    } else if (event === 'edit' && this.turnCoordinator) {
      for (const file of files) {
        if (typeof file === 'string' && file.trim()) this.turnCoordinator.notifyFileChange(file.trim());
      }
      action = 'buffered';
    } else if (event === 'end' && this.turnCoordinator) {
      const trackedTurnId = payload.turnId || (sessionId ? this.autoTurnsBySession.get(sessionId) : null);
      if (trackedTurnId && this.turnCoordinator.activeTurns?.has(trackedTurnId)) {
        outcome = await this.turnCoordinator.endTurn({
          turnId: trackedTurnId,
          windowId,
          sessionId,
          agent,
          summary: summary || 'Host hook turn completed',
          files: files.length ? files : null,
        });
        if (sessionId) this.autoTurnsBySession.delete(sessionId);
        action = 'turn-ended';
      } else {
        outcome = await this.turnCoordinator.commitTurn({
          windowId,
          sessionId,
          agent,
          summary: summary || 'Host hook turn committed',
          files: files.length ? files : null,
        });
        action = 'turn-committed';
      }
    }

    const driftOverlays = driftEngine ? driftEngine.getOverlays() : null;
    const activeAlerts = driftOverlays?.activeAlerts || [];
    const activeWatches = watchlistStore ? watchlistStore.contextSummary(graph) : [];
    const workspace = workspaceStore ? workspaceStore.summary() : null;

    return {
      ok: true,
      event,
      action,
      ...(turn ? { turn } : {}),
      ...(outcome ? { outcome } : {}),
      aiContext: {
        branch: workspace?.branch || 'default',
        branchSpecTitle: workspace?.branchSpec?.title || null,
        featureLines: workspace?.branchSpec?.featureLines || [],
        driftAlerts: activeAlerts,
        activeWatches,
        promptHint: buildPromptHint(activeAlerts, activeWatches),
      },
    };
  }
}
