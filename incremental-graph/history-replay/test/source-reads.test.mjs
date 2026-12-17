import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { sample, unrelated } from '../sample.mjs';
import { createReplay } from '../turns.mjs';

// Cross-check the analyzer's receipts against real opens of fixture source files.
// Ignore directory enumeration and reads of the TypeScript runtime itself.
test('source reads agree with the file receipts through edit, repeat and undo', async t => {
  const fixture = sample(unrelated(32));
  t.after(fixture.dispose);
  const roots = [fixture.root, fs.realpathSync(fixture.root)];
  const open = fs.openSync;
  const reads = new Set();
  t.mock.method(fs, 'openSync', (file, flags, ...rest) => {
    const fd = open(file, flags, ...rest);
    const reading = typeof flags === 'string' ? flags.startsWith('r') :
      (flags & (fs.constants.O_WRONLY | fs.constants.O_RDWR)) === fs.constants.O_RDONLY;
    if (reading && typeof file === 'string' && file.endsWith('.ts')) {
      const root = roots.find(dir => file.startsWith(dir + path.sep));
      if (root) reads.add(path.relative(root, file).split(path.sep).join('/'));
    }
    return fd;
  });
  const replay = createReplay(fixture.root);
  for (const [sequence, edit] of [[0, null], [1, true], [1, null], [2, false]]) {
    if (edit !== null) fixture.edit(edit);
    reads.clear();
    const { outcome, snapshot } = await replay.turnEnded({ sequence, changedFiles: sequence ? ['A/index.ts'] : [] });
    const recorded = outcome === 'duplicate' ? [] : snapshot.metrics.analyzed;
    assert.deepEqual([...reads].sort(), [...recorded].sort());
    if (sequence === 0) assert.equal(reads.size, 36);
    else assert.deepEqual([...reads], edit === null ? [] : ['A/index.ts']);
  }
});
