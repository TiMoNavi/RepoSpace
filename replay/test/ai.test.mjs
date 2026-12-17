import test from 'node:test';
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
