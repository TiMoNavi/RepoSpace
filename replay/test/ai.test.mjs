import test from 'node:test';
import { chmodSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { review, reviewInput, validateReview } from '../ai.mjs';
import { sample } from '../sample.mjs';
import { createReplay } from '../turns.mjs';

test('review evidence is bound to the file, symbol, snapshot and affected modules', async () => {
  const recording = await review(reviewInput.snapshotId);
  assert.equal(recording.status, 'replay');
  for (const entry of recording.entries) {
    const { source, file, symbol } = reviewInput.modules.find(m => m.id === entry.id);
    assert.equal(file, entry.file);
    assert.equal(symbol, entry.symbol);
    assert.ok(source.includes(`function ${symbol}()`));
  }
  assert.throws(() => validateReview({ ...recording, snapshotId: 'old' }));
  const forged = structuredClone(recording);
  forged.entries[0].file = 'D/index.ts';
  assert.throws(() => validateReview(forged));
  assert.equal((await review('other', { mode: 'process', command: '/missing' })).status, 'static');
});

test('unavailable model degrades to static content with working graph', async t => {
  const fixture = sample();
  t.after(fixture.dispose);
  const replay = createReplay(fixture.root, { ai: { mode: 'process', command: '/missing-repospace-model' } });
  await replay.turnEnded({ sequence: 0 });
  fixture.edit(true);
  const { snapshot } = await replay.turnEnded({ sequence: 1, changedFiles: ['A/index.ts'] });
  assert.equal(snapshot.ai.status, 'unavailable');
  assert.equal(snapshot.graph.modules[2].fanIn, 2);
  assert.ok(snapshot.tree.nodes.every(n => n.source === 'static'));
  assert.match(snapshot.tree.nodes[2].summary, /2 个直接依赖方/);
});

test('unexpected graph directions block the sample review', async () => {
  assert.equal((await review(reviewInput.snapshotId, { mode: 'process', command: '/missing' },
    [{ from: 'c', to: 'a' }])).status, 'static');
});

test('a synthetic graph with an unknown source never reaches the process', async t => {
  const fixture = sample();
  t.after(fixture.dispose);
  // D is not in the payload. Even an unseen change there invalidates the allowlist.
  fixture.write('D/index.ts', 'export function D() { return 999; }\n');
  const replay = createReplay(fixture.root, { ai: { mode: 'probe' } });
  await replay.turnEnded({ sequence: 0 });
  fixture.edit(true);
  const { snapshot } = await replay.turnEnded({ sequence: 1, changedFiles: ['A/index.ts'] });
  assert.equal(snapshot.ai.status, 'static');
  assert.match(snapshot.ai.reason, /白名单/);
  assert.equal(snapshot.ai.usage.processCalls, 0);
  assert.equal(snapshot.ai.usage.inputBytes, 0);
  assert.equal(snapshot.graph.modules[2].fanIn, 2);
});

// These two temporary commands use a POSIX shebang. The actual transport
// benchmark invokes Node directly and runs on Windows as well.
function testCommand(t, body) {
  const fixture = sample();
  t.after(fixture.dispose);
  fixture.write('review.cjs', `#!/usr/bin/env node\n${body}`);
  const command = join(fixture.root, 'review.cjs');
  chmodSync(command, 0o700);
  return command;
}
const posix = { skip: process.platform === 'win32' };

test('partial process failure preserves counters but never publishes incomplete entries', posix, async t => {
  const command = testCommand(t, `
    const receivedBytes = require('node:fs').readFileSync(0).length;
    console.log(JSON.stringify({ error: 'failed', usage: {
      receivedBytes, modelCalls: 1, modelFiles: ['A/index.ts'], promptBytes: 125
    }}));
    process.exitCode = 1;
  `);
  const result = await review(reviewInput.snapshotId, { mode: 'process', command });
  assert.equal(result.status, 'unavailable');
  assert.deepEqual(result.entries, []);
  assert.equal(result.usage.modelCalls, 1);
  assert.equal(result.usage.promptBytes, 125);
  assert.deepEqual(result.usage.modelFiles, ['A/index.ts']);
  assert.equal(result.usage.tokens, null);
  assert.equal(result.usage.receivedBytes, result.usage.inputBytes);
  assert.ok(result.usage.receivedBytes > 0);
});

test('a process without usage reports unknown counters rather than invented calls', posix, async t => {
  const recording = await review(reviewInput.snapshotId);
  const command = testCommand(t, `
    require('node:fs').readFileSync(0);
    console.log(JSON.stringify(${JSON.stringify({ snapshotId: recording.snapshotId, entries: recording.entries })}));
  `);
  const legacy = await review(reviewInput.snapshotId, { mode: 'process', command });
  assert.equal(legacy.status, 'process');
  assert.equal(legacy.usage.processCalls, 1);
  assert.equal(legacy.usage.receivedBytes, null);
  assert.equal(legacy.usage.modelCalls, null);
  assert.equal(legacy.usage.tokens, null);
});
