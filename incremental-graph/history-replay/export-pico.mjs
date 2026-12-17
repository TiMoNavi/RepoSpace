import { sample } from './sample.mjs';
import { architecture } from './pico.mjs';
import { createReplay } from './turns.mjs';

const fixture = sample();
try {
  const replay = createReplay(fixture.root, { ai: { mode: 'static' } });
  await replay.turnEnded({ sequence: 0 });
  fixture.edit(true);
  const { snapshot } = await replay.turnEnded({ sequence: 1, changedFiles: ['A/index.ts'] });
  console.log(JSON.stringify(architecture(snapshot.graph), null, 2));
} finally {
  fixture.dispose();
}
