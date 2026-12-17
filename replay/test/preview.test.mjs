import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { preview } from '../demo.mjs';
import { focus, project, renderGraph } from '../web/scene.mjs';

test('preview edits, focuses, handles generation failure, retries and undoes atomically', async t => {
  const server = await preview();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const origin = `http://127.0.0.1:${server.address().port}`;
  const post = async (action, status = 200) => {
    const response = await fetch(origin + '/api/' + action, { method: 'POST', headers: { origin } });
    assert.equal(response.status, status);
    return response.json();
  };
  for (const path of ['/', '/app.mjs', '/scene.mjs', '/styles.css']) {
    assert.equal((await fetch(origin + path)).status, 200);
  }
  assert.equal((await fetch(origin + '/api/edit', { method: 'POST' })).status, 403);
  assert.equal((await fetch(origin + '/sample.mjs')).status, 404);
  const { snapshot: baseline } = await (await fetch(origin + '/api/snapshot')).json();
  assert.deepEqual(focus(baseline.graph, 'c').incoming, ['b']);
  const { snapshot: edited } = await post('edit');
  assert.deepEqual(edited.metrics.analyzed, ['A/index.ts']);
  const selection = focus(edited.graph, 'c');
  assert.deepEqual(selection.incoming, ['a', 'b']);
  assert.deepEqual(edited.space.ids.filter(selection.active), ['a', 'b', 'c']);
  const target = {};
  for (const angle of [0, 90, 180]) {
    renderGraph(target, edited, { view: 'space', angle, pan: 0, selected: 'c' });
    assert.match(target.innerHTML, /data-edge="a-c" class="added"/);
    assert.match(target.innerHTML, /data-edge="a-b" class="missing"/);
    assert.match(target.innerHTML, /data-edge="b-c" class="existing"/);
    assert.match(target.innerHTML, /data-node="d"[^>]*opacity="0.5"/);
  }
  assert.equal((await post('repeat')).outcome, 'duplicate');
  assert.deepEqual((await post('undo')).snapshot.graph, baseline.graph);
  const failed = await post('fail', 503);
  assert.ok(failed.retry);
  assert.equal(failed.snapshot.snapshotId, baseline.snapshotId);
  const retried = await post('retry');
  assert.deepEqual(retried.snapshot.graph, edited.graph);
  assert.equal(retried.snapshot.tree.snapshotId, edited.snapshotId);
});

test('camera depth controls perspective scale, parallax and occlusion order', () => {
  const offset = id => Math.abs(project(id, 0).x - project(id, 0, 33).x);
  assert.ok(project('a', 0).r > project('b', 0).r);
  assert.ok(offset('a') > offset('b'));
  for (const [angle, front, back] of [[62, 'a', 'c'], [239, 'c', 'a']]) {
    const a = project(front, angle), b = project(back, angle);
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r);
    assert.ok(a.depth > b.depth);
    const target = {};
    renderGraph(target, { graph: { edges: [] }, space: { ids: ['a', 'c'] }, drift: { missing: [] } },
      { view: 'space', angle, pan: 0 });
    assert.ok(target.innerHTML.indexOf(`data-node="${front}"`) > target.innerHTML.indexOf(`data-node="${back}"`));
  }
  for (const id of ['a', 'b', 'c', 'd']) {
    for (let angle = 0; angle < 360; angle++) {
      const { y, r } = project(id, angle);
      assert.ok(y - r - 34 > 0 && y + r + 38 < 454, `${id} label at ${angle}°`);
    }
  }
});
