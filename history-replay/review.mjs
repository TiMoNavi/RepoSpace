import { reviewInput, review, reviewOptions } from './ai.mjs';

const args = process.argv.slice(2);
const result = args.includes('--input') ? reviewInput : await review(reviewInput.snapshotId, reviewOptions(args));
console.log(JSON.stringify(result, null, 2));
if (result.status === 'unavailable') process.exitCode = 1;
