import test from 'node:test';
import assert from 'node:assert/strict';

import { selectVoice, listProfiles } from '../src/pipeline/voices.mjs';
import { makeProject } from './helpers.mjs';

test('auto voice selection maps tone to a profile for Chinese', () => {
  const warm = selectVoice(makeProject({ voice: { tone: 'warm', profile: 'auto' } }));
  assert.equal(warm.profile, 'warm-female');
  assert.equal(warm.voiceName, 'zh-CN-XiaoxiaoNeural');
  assert.equal(warm.provider, 'edge-tts');

  const lively = selectVoice(makeProject({ voice: { tone: 'lively', profile: 'auto' } }));
  assert.equal(lively.profile, 'lively-female');
  assert.equal(lively.voiceName, 'zh-CN-XiaoyiNeural');

  const news = selectVoice(makeProject({ voice: { tone: 'news', profile: 'auto' } }));
  assert.equal(news.profile, 'news-male');
  assert.equal(news.voiceName, 'zh-CN-YunyangNeural');
});

test('explicit profile wins over tone and maps English voices', () => {
  const calm = selectVoice(makeProject({ voice: { tone: 'warm', profile: 'calm-male' } }));
  assert.equal(calm.profile, 'calm-male');
  assert.equal(calm.voiceName, 'zh-CN-YunxiNeural');

  const english = selectVoice(
    makeProject({ language: 'en-US', voice: { tone: 'warm', profile: 'auto' } }),
  );
  assert.equal(english.profile, 'warm-female');
  assert.equal(english.voiceName, 'en-US-AvaNeural');
});

test('openai and recorded providers resolve different voice identifiers', () => {
  const openai = selectVoice(makeProject({ voice: { provider: 'openai', profile: 'calm-male' } }));
  assert.equal(openai.voiceName, 'onyx');
  assert.ok(openai.model);

  const recorded = selectVoice(makeProject({ voice: { provider: 'recorded' } }));
  assert.equal(recorded.voiceName, null);
  assert.equal(recorded.label, '自录人声');
});

test('unknown profile throws a helpful error and profiles are listed', () => {
  assert.throws(
    () => selectVoice(makeProject({ voice: { profile: 'does-not-exist' } })),
    /未知音色/,
  );
  const ids = listProfiles().map((profile) => profile.id);
  assert.ok(ids.includes('warm-female'));
  assert.ok(ids.includes('calm-male'));
});
