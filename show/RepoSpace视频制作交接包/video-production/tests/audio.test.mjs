import test from 'node:test';
import assert from 'node:assert/strict';

import { chooseBgm, loadBgmLibrary } from '../src/pipeline/audio.mjs';
import { makeProject } from './helpers.mjs';

const paths = { dir: '/nonexistent', bgmDir: '/nonexistent/bgm' };

test('shared BGM library loads original beds with moods', () => {
  const library = loadBgmLibrary();
  assert.ok(library.length >= 3);
  const calm = library.find((entry) => entry.id === 'calm-tech');
  assert.ok(calm);
  assert.ok(calm.mood.includes('tech'));
  assert.match(calm.license, /原创/);
});

test('auto BGM choice follows the style and mood tags', () => {
  const dark = chooseBgm(makeProject({ style: 'mixed', defaultSceneStyle: 'dark-tech' }), paths);
  assert.equal(dark.id, 'calm-tech');
  const kinetic = chooseBgm(makeProject({ style: 'kinetic' }), paths);
  assert.equal(kinetic.id, 'bright-kinetic');
  const paper = chooseBgm(makeProject({ style: 'paper' }), paths);
  assert.equal(paper.id, 'quiet-paper');
  const explicit = chooseBgm(makeProject({ bgm: { mode: 'auto', mood: 'energetic' } }), paths);
  assert.equal(explicit.id, 'bright-kinetic');
});

test('bgm.mode none returns null and missing file mode throws', () => {
  const none = chooseBgm(makeProject({ bgm: { mode: 'none' } }), paths);
  assert.equal(none, null);
  assert.throws(
    () => chooseBgm(makeProject({ bgm: { mode: 'file', file: 'missing-bgm.mp3' } }), paths),
    /找不到指定的 BGM/,
  );
});
