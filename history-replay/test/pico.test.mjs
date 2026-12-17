import test from 'node:test';
import assert from 'node:assert/strict';
import { architecture } from '../pico.mjs';
import { sample } from '../sample.mjs';
import { createReplay } from '../turns.mjs';

test('PICO architecture payload uses current graph IDs, excluding the missing edge', async t => {
  const example = {
    schema_version: 1,
    diagram_type: 'architecture',
    components: [{ id: 'client' }, { id: 'gateway' }, { id: 'service' }, { id: 'store' }],
    connections: [{ from: 'client', to: 'gateway' }, { from: 'gateway', to: 'service' }, { from: 'service', to: 'store' }],
  };
  assert.deepEqual(example.components.map(c => c.id), ['client', 'gateway', 'service', 'store']);
  assert.deepEqual(example.connections.map(c => c.from + '-' + c.to), ['client-gateway', 'gateway-service', 'service-store']);
  const fixture = sample();
  t.after(fixture.dispose);
  const replay = createReplay(fixture.root);
  await replay.turnEnded({ sequence: 0 });
  fixture.edit(true);
  const { snapshot } = await replay.turnEnded({ sequence: 1, changedFiles: ['A/index.ts'] });
  const diagram = architecture(snapshot.graph);
  assert.equal(diagram.schema_version, example.schema_version);
  assert.equal(diagram.diagram_type, example.diagram_type);
  assert.equal(diagram.meta.snapshotId, snapshot.snapshotId);
  assert.deepEqual(diagram.components.map(c => c.id), snapshot.space.ids);
  assert.deepEqual(diagram.components.map(c => c.sublabel), snapshot.tree.nodes.map(n => n.file));
  assert.deepEqual(diagram.connections.map(c => [c.from, c.to]), [['a', 'c'], ['b', 'c']]);
});
