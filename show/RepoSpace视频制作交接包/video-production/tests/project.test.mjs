import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_SETTINGS,
  loadProject,
  normalizeProject,
  resolveDimensions,
  resolveSceneStyle,
  validateProject,
} from '../src/pipeline/project.mjs';
import { validateSlug } from '../src/pipeline/util.mjs';
import { makeProject } from './helpers.mjs';

test('normalizeProject fills nested defaults', () => {
  const project = normalizeProject({ slug: 'abc', title: 'T' });
  assert.equal(project.audio.tail, 2.2);
  assert.equal(project.voice.provider, 'edge-tts');
  assert.equal(project.captions.maxWidth, 14);
  assert.equal(project.bgm.mode, 'auto');
  assert.equal(project.style, 'auto');
  assert.equal(DEFAULT_SETTINGS.fps, 30);
});

test('validateProject reports invalid settings', () => {
  const base = makeProject();
  assert.doesNotThrow(() => validateProject(base));
  const broken = { ...base, fps: 10, aspect: '4:3', style: 'neon' };
  assert.throws(() => validateProject(broken), /fps|aspect|style/);
  assert.throws(() => validateProject({ ...base, voice: { ...base.voice, rate: 'fast' } }), /voice\.rate/);
  assert.throws(() => validateProject({ ...base, bgm: { ...base.bgm, volume: 2 } }), /bgm\.volume/);
});

test('resolveDimensions and resolveSceneStyle follow project rules', () => {
  assert.deepEqual(resolveDimensions('9:16'), { width: 1080, height: 1920 });
  assert.deepEqual(resolveDimensions('1:1'), { width: 1080, height: 1080 });
  assert.throws(() => resolveDimensions('21:9'));

  const auto = makeProject({ style: 'auto', defaultSceneStyle: 'paper' });
  assert.equal(resolveSceneStyle(auto, undefined), 'paper');
  assert.equal(resolveSceneStyle(auto, 'kinetic'), 'kinetic');
  const concrete = makeProject({ style: 'dark-tech' });
  assert.equal(resolveSceneStyle(concrete, null), 'dark-tech');
  assert.equal(resolveSceneStyle(concrete, 'auto'), 'dark-tech');
  assert.throws(() => resolveSceneStyle(auto, 'unknown-style'));
});

test('slug validation', () => {
  assert.equal(validateSlug('demo-01'), 'demo-01');
  assert.throws(() => validateSlug('Demo'), /不合法/);
  assert.throws(() => validateSlug('../escape'), /不合法/);
  assert.throws(() => slug('x'), /不合法/);
  function slug(value) {
    return validateSlug(value);
  }
});

test('loadProject rejects missing projects', () => {
  assert.throws(() => loadProject('no-such-video-project'), /项目不存在/);
});
