import test from 'node:test';
import assert from 'node:assert/strict';
import { applyTintToDiagram } from '../src/lib/view-tint.mjs';

// The JSON API must carry the same exact tint the HTML views use, because hashed ids
// (domain-<sha>, dir-<sha>) cannot be matched by text; PICO and Android read only this JSON.
test('applyTintToDiagram writes node and edge drift state into the served JSON', () => {
  const diagram = {
    diagram_type: 'architecture',
    components: [{ id: 'domain-aaa', label: 'UI' }, { id: 'domain-bbb', label: 'Data' }, { id: 'domain-ccc', label: 'Core' }],
    connections: [{ from: 'domain-aaa', to: 'domain-bbb' }, { from: 'domain-bbb', to: 'domain-ccc' }],
    nodes: [{ id: 'dir-1' }, { id: 'file-2' }],
    participants: [{ id: 'ui', driftState: 'red' }],
  };
  const tint = {
    nodes: { 'domain-aaa': 'red', 'domain-bbb': 'light_red', 'dir-1': 'light_red' },
    edges: { 'domain-aaa\0domain-bbb': 'red' },
  };
  const out = applyTintToDiagram(diagram, tint);
  assert.equal(out.components[0].driftState, 'red');
  assert.equal(out.components[1].driftState, 'light_red');
  assert.equal(out.components[2].driftState, undefined);
  assert.equal(out.connections[0].driftState, 'red');
  assert.equal(out.connections[1].driftState, undefined);
  assert.equal(out.nodes[0].driftState, 'light_red');
  assert.equal(out.participants[0].driftState, 'red');
  assert.equal(diagram.components[0].driftState, undefined, 'input must not be mutated');
});

test('applyTintToDiagram never downgrades a stronger state already on the node', () => {
  const out = applyTintToDiagram(
    { components: [{ id: 'a', driftState: 'red' }, { id: 'b', driftState: 'light_red' }] },
    { nodes: { a: 'light_red', b: 'red' }, edges: {} },
  );
  assert.equal(out.components[0].driftState, 'red');
  assert.equal(out.components[1].driftState, 'red');
});

test('applyTintToDiagram is a no-op for an empty tint', () => {
  const diagram = { components: [{ id: 'a' }] };
  assert.deepEqual(applyTintToDiagram(diagram, { nodes: {}, edges: {} }), diagram);
  assert.deepEqual(applyTintToDiagram(diagram, null), diagram);
});
