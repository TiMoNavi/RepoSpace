import test from 'node:test';
import assert from 'node:assert/strict';

import { parseScript } from '../src/pipeline/script.mjs';
import { buildTiming, frameCeil } from '../src/pipeline/timing.mjs';
import { makeProject, makeTts, SAMPLE_SELECTION, SAMPLE_SCRIPT, makeTimingFixture } from './helpers.mjs';

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('frameCeil rounds up to a full frame boundary', () => {
  assert.equal(frameCeil(1.01, 30), 31 / 30);
  assert.equal(frameCeil(1.0, 30), 1.0);
});

test('buildTiming lays scenes and lines out with measured durations', () => {
  const { timing } = makeTimingFixture();
  const [s1, s2] = timing.scenes;
  assert.equal(s1.start, 0);
  assert.equal(s1.lines[0].start, 0.9);
  close(s1.lines[1].start, s1.lines[0].end + 0.32);
  close(s2.start, s1.lines[1].end + 0.55);
  close(s1.end, s2.start);
  close(s2.lines[0].start, s2.start + 0.4);
  const raw = s2.lines[0].end + 2.2;
  assert.equal(timing.duration, frameCeil(raw, 30));
  assert.equal(s2.end, timing.duration);
  assert.equal(timing.frames, Math.round(timing.duration * 30));
  assert.equal(timing.width, 1920);
  assert.equal(timing.height, 1080);
  assert.equal(timing.counts.scenes, 2);
  assert.equal(timing.counts.lines, 3);
  assert.ok(timing.captions.length >= 3);
});

test('buildTiming inserts the pauseAfter gap instead of lineGap', () => {
  const script = parseScript('## a · A\n甲。\n{{停顿 1.5s}}\n乙。\n');
  const project = makeProject({ audio: { lineGap: 0.32 } });
  const timing = buildTiming({
    project,
    script,
    scriptHash: 'x',
    tts: makeTts(script, [1.2, 2.0]),
    selection: SAMPLE_SELECTION,
  });
  close(timing.lines[0].end, timing.lines[0].start + 1.2);
  assert.equal(timing.lines[0].pauseAfter, 1.5);
  close(timing.lines[1].start, timing.lines[0].end + 1.5);
  assert.equal(timing.lines[1].pauseAfter, undefined);
});

test('buildTiming applies storyboard titles and keywords', () => {
  const { timing } = makeTimingFixture({
    storyboard: { 's1-hook': { title: '新的标题', keywords: ['甲', '乙'], style: 'kinetic' } },
  });
  assert.equal(timing.scenes[0].title, '新的标题');
  assert.deepEqual(timing.scenes[0].keywords, ['甲', '乙']);
  assert.equal(timing.scenes[0].style, 'kinetic');
});

test('buildTiming fails clearly when a TTS line is missing', () => {
  const project = makeProject();
  const script = parseScript(SAMPLE_SCRIPT);
  const tts = makeTts(script, [2, 2.5, 3]);
  tts.lines = tts.lines.slice(0, 1);
  assert.throws(
    () => buildTiming({ project, script, scriptHash: 'x', tts, selection: SAMPLE_SELECTION }),
    /TTS 结果缺少台词/,
  );
});

test('buildTiming validates invalid durations', () => {
  const project = makeProject();
  const script = parseScript(SAMPLE_SCRIPT);
  const tts = makeTts(script, [2, 2.5, 3]);
  tts.lines[0].duration = 0;
  assert.throws(
    () => buildTiming({ project, script, scriptHash: 'x', tts, selection: SAMPLE_SELECTION }),
    /配音时长无效/,
  );
});
