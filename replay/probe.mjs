// Independent receiver for the transport benchmark. No model call.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reviewInput, validateReview } from './ai.mjs';
import recording from './agent-review.json' with { type: 'json' };

const data = readFileSync(0);
const input = JSON.parse(data);
assert.deepEqual(input, { ...reviewInput, snapshotId: input.snapshotId });
console.log(JSON.stringify({
  snapshotId: input.snapshotId, entries: validateReview(recording),
  usage: { receivedBytes: data.length, modelCalls: 0, modelFiles: [], promptBytes: 0 },
}));
