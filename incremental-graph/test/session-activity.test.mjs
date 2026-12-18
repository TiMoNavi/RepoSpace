import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { SessionActivityStore } from '../src/lib/session-activity.mjs';
import { AiWindowsMonitor } from '../src/lib/ai-windows-monitor.mjs';
import { TurnCoordinator } from '../src/lib/turn-coordinator.mjs';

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

test('AiWindowsMonitor scans local Codex/Copilot sessions and fuses active TurnCoordinator turns', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'archify-ai-windows-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));

  const projectRoot = path.join(root, 'repo', 'subproject');
  const codexRoot = path.join(root, 'codex-sessions');
  const copilotRoot = path.join(root, 'copilot-sessions');
  const dataRoot = path.join(root, 'data');
  await fs.mkdir(projectRoot, { recursive: true });
  await fs.mkdir(path.join(codexRoot, '2026', '12', '18'), { recursive: true });
  await fs.mkdir(path.join(copilotRoot, 'sess-copilot-1'), { recursive: true });

  const codexFile = path.join(codexRoot, '2026', '12', '18', 'rollout-2026-12-18T08-00-00-codex-win-1.jsonl');
  await fs.writeFile(codexFile, [
    JSON.stringify({ timestamp: '2026-12-18T08:00:01.000Z', type: 'session_meta', payload: { session_id: 'codex-win-1', cwd: path.join(root, 'repo'), source: 'vscode' } }),
    JSON.stringify({ timestamp: '2026-12-18T08:00:02.000Z', type: 'turn_context', payload: { model: 'gpt-5-codex' } }),
    JSON.stringify({ timestamp: '2026-12-18T08:00:03.000Z', type: 'token_usage_record', payload: { model: 'gpt-5-codex', usage: { input_tokens: 48000, output_tokens: 3200 } } }),
    JSON.stringify({ timestamp: '2026-12-18T08:00:04.000Z', type: 'event_msg', payload: { type: 'task_started' } }),
    JSON.stringify({ timestamp: '2026-12-18T08:00:05.000Z', type: 'response_item', payload: { role: 'assistant', content: '正在重构多前端连接层', type: 'function_call', name: 'apply_patch', arguments: '{"file":"D:/repo/subproject/src/index.ts"}' } }),
  ].join('\n') + '\n');

  const copilotDir = path.join(copilotRoot, 'sess-copilot-1');
  await fs.writeFile(path.join(copilotDir, 'workspace.yaml'), `id: sess-copilot-1\ncwd: ${projectRoot}\nclient_name: vscode-agent-host\nname: Copilot 架构优化\n`);
  await fs.writeFile(path.join(copilotDir, 'inuse.1234.lock'), '1234');
  await fs.writeFile(path.join(copilotDir, 'events.jsonl'), [
    JSON.stringify({ type: 'session.start', timestamp: '2026-12-18T08:01:00.000Z', data: { sessionId: 'sess-copilot-1', selectedModel: 'custom/gemini-4-carbon', context: { cwd: projectRoot } } }),
    JSON.stringify({ type: 'assistant.turn_start', timestamp: '2026-12-18T08:01:01.000Z', data: { turnId: '1' } }),
    JSON.stringify({ type: 'assistant.message', timestamp: '2026-12-18T08:01:02.000Z', data: { model: 'custom/gemini-4-carbon', content: '正在接入 AI 对话窗口 3D 全息多卡阵列', toolRequests: [{ name: 'edit', arguments: { path: 'D:/repo/subproject/src/cli.mjs' } }] } }),
    JSON.stringify({ type: 'session.usage_record', timestamp: '2026-12-18T08:01:03.000Z', data: { usage: { inputTokens: 120000, outputTokens: 4500, contextWindow: 1000000 } } }),
  ].join('\n') + '\n');

  const turns = new TurnCoordinator({ dataRoot, projectRoot, syncMode: 'hybrid' });
  t.after(() => turns.close());
  turns.startTurn({ turnId: 'turn-live-1', windowId: 'win-extra', agent: 'Claude Code', summary: '核对空间舞台布局' });
  turns.notifyFileChange('src/stage.kt');

  const store = new SessionActivityStore({ dataRoot, projectRoot });
  const monitor = new AiWindowsMonitor({
    projectRoot,
    sessionActivityStore: store,
    turnCoordinator: turns,
    codexRoot,
    copilotRoot,
  });

  const snapshot = await monitor.collect({ forceWorkspace: true });
  assert.ok(snapshot.sessions.length >= 2);
  const copilotCard = snapshot.sessions.find(s => s.rawId === 'sess-copilot-1');
  const codexCard = snapshot.sessions.find(s => s.rawId === 'codex-win-1');
  assert.ok(copilotCard);
  assert.ok(codexCard);
  assert.equal(copilotCard.model, 'gemini-4-carbon');
  assert.equal(copilotCard.context.used, 124500);
  assert.equal(codexCard.provider, 'Codex · VS Code');
  assert.ok(snapshot.sessions.some(s => s.turnActive && s.bufferedFileCount >= 1));
});
