import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { createLab } from './lab.mjs';
import { growth } from './sample.mjs';
import { reviewOptions } from './ai.mjs';
import { kinds } from './views.mjs';

export async function measure(ai = { mode: 'probe' }) {
  const rows = [];
  for (const extra of growth) {
    const lab = await createLab({ ai, extra });
    function record(step, { outcome, snapshot, metrics }) {
      const { sequence, snapshotId, graph } = snapshot;
      rows.push({ modules: graph.modules.length, step, outcome, sequence, snapshotId, ...metrics });
    }
    try {
      record('baseline', lab.state());
      await lab.dispatch({ action: 'edit', file: 'A/index.ts', value: 'C' });
      record('edit', await lab.dispatch({ action: 'save' }));
      record('repeat', await lab.dispatch({ action: 'repeat' }));
      record('undo', await lab.dispatch({ action: 'undo' }));
    } finally {
      lab.dispose();
    }
  }
  return rows;
}

export function verifyGrowth(rows, mode) {
  const affected = ['A/index.ts', 'B/index.ts', 'C/index.ts'];
  assert.equal(rows.length, growth.length * 4);
  for (const [i, extra] of growth.entries()) {
    const group = rows.slice(i * 4, i * 4 + 4);
    const [baseline, edit, repeat, undo] = group;
    assert.equal(baseline.modules, extra + 4);
    assert.equal(baseline.analyzed.length, baseline.modules);
    assert.deepEqual(group.map(row => row.outcome), ['published', 'published', 'duplicate', 'published']);
    assert.deepEqual([edit.analyzed, repeat.analyzed, undo.analyzed], [['A/index.ts'], [], ['A/index.ts']]);
    assert.equal(repeat.snapshotId, edit.snapshotId);
    assert.equal(undo.snapshotId, baseline.snapshotId);
    for (const row of group) {
      assert.equal(row.analysisCount, row === repeat ? 0 : 1);
      assert.deepEqual(row.views, row === repeat ? [] : kinds);
      assert.equal(row.fallback, null);
      if (row !== edit || ['static', 'replay'].includes(mode)) {
        assert.equal(row.processCalls, 0);
        assert.equal(row.inputBytes, 0);
        assert.equal(row.modelCalls, 0);
      }
    }
    assert.equal(edit.status, mode, edit.reason ?? '审阅模式不一致');
    if (mode === 'probe' || mode === 'process') {
      assert.equal(edit.processCalls, 1);
      assert.deepEqual(edit.processFiles, affected);
      assert.ok(edit.inputBytes > 0);
      assert.equal(edit.receivedBytes, edit.inputBytes, '需要进程报告实际接收的字节数');
      assert.equal(edit.receivedBytes, rows[1].receivedBytes);
      if (mode === 'probe') {
        assert.equal(edit.modelCalls, 0);
        assert.deepEqual(edit.modelFiles, []);
      } else {
        assert.deepEqual(edit.modelFiles, affected);
        assert.ok(edit.modelCalls > 0 && edit.promptBytes > 0, '需要本机程序提供模型调用和文本字节计量');
        assert.equal(edit.modelCalls, rows[1].modelCalls);
        assert.equal(edit.promptBytes, rows[1].promptBytes);
      }
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (!(args.length === 0 || (args.length === 1 && ['--static', '--replay'].includes(args[0]))
      || (args.length === 2 && args[0] === '--ai-command'))) {
    throw new Error('用法：node history-replay/measure.mjs [--static | --replay | --ai-command 本机程序路径]');
  }
  const ai = args.length ? reviewOptions(args) : { mode: 'probe' };
  const rows = await measure(ai);
  // Emit every receipt before verification so an unavailable model is diagnosable.
  for (const row of rows) console.log(JSON.stringify(row));
  try {
    verifyGrowth(rows, ai.mode);
  } catch (error) {
    console.error('计量未通过。', error.message);
    process.exitCode = 1;
  }
}
