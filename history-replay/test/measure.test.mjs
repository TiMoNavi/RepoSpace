import test from 'node:test';
import assert from 'node:assert/strict';
import { measure, verifyGrowth } from '../measure.mjs';
import { reviewInput } from '../ai.mjs';

test('receiver checks exact request and reports constant bytes across growing workspaces', async () => {
  const rows = await measure();
  verifyGrowth(rows, 'probe');
  const edits = rows.filter(r => r.step === 'edit');
  assert.deepEqual(edits.map(r => r.modules), [4, 12, 36]);
  const expectedBytes = Buffer.byteLength(JSON.stringify(reviewInput) + '\n');
  assert.ok(edits.every(r => r.receivedBytes === expectedBytes && r.modelCalls === 0));
  assert.equal(new Set(edits.map(r => r.snapshotId)).size, 3);
  assert.ok(rows.every(r => r.elapsedMs >= r.analysisMs && r.analysisMs >= 0));
  edits.at(-1).receivedBytes++;
  assert.throws(() => verifyGrowth(rows, 'probe'));
});

test('static mode and offline sample do not start a process or spend model calls', async () => {
  for (const mode of ['static', 'replay']) {
    const rows = await measure({ mode });
    verifyGrowth(rows, mode);
    assert.ok(rows.every(row => row.processCalls === 0 && row.modelCalls === 0 && row.promptBytes === 0));
  }
});
