import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildCaptionGroups,
  chunkTextWithRanges,
  displayWidth,
  srtTimestamp,
  toSrt,
} from '../src/pipeline/captions.mjs';
import { makeTimingFixture } from './helpers.mjs';

test('displayWidth counts CJK as 1 and ASCII as 0.55', () => {
  assert.equal(displayWidth('中文'), 2);
  assert.ok(Math.abs(displayWidth('abcd') - 2.2) < 1e-9);
});

test('chunkTextWithRanges keeps every chunk under the width budget and preserves the text', () => {
  const text = '这是一个很长的句子，用来测试字幕如何被拆分，而且每一段都不会太长。最后还有一句。';
  const chunks = chunkTextWithRanges(text, 14);
  assert.ok(chunks.length >= 2);
  for (const chunk of chunks) {
    assert.ok(displayWidth(chunk.text) <= 14.001, `chunk too wide: ${chunk.text}`);
    assert.equal(chunk.text, text.slice(chunk.start, chunk.end));
  }
  assert.equal(chunks.map((chunk) => chunk.text).join(''), text);
});

test('buildCaptionGroups stays inside lines, sorts groups and avoids overlap', () => {
  const { timing } = makeTimingFixture();
  const captions = timing.captions;
  assert.ok(captions.length >= 3);
  for (let index = 0; index < captions.length; index += 1) {
    const caption = captions[index];
    const line = timing.lines.find((item) => item.id === caption.lineId);
    assert.ok(caption.start >= line.start - 0.001);
    assert.ok(caption.end <= line.end + 0.001);
    assert.ok(caption.end > caption.start);
    if (index > 0) assert.ok(caption.start >= captions[index - 1].end - 0.001);
    assert.equal(caption.id, `cap-${String(index).padStart(3, '0')}`);
  }
});

test('buildCaptionGroups uses word boundaries when available', () => {
  const lines = [
    {
      id: 'a-L01',
      sceneId: 'a',
      text: '你好世界。',
      start: 1,
      end: 6,
      duration: 5,
      words: [
        { text: '你好', start: 0.1, end: 0.5 },
        { text: '世界', start: 0.6, end: 1.0 },
      ],
    },
  ];
  const captions = buildCaptionGroups(lines, { maxWidth: 14 });
  assert.equal(captions.length, 1);
  assert.ok(Math.abs(captions[0].start - 1.08) < 0.08);
  assert.ok(Math.abs(captions[0].end - 2.06) < 0.2);
});

test('SRT output has sequential indices and valid timestamps', () => {
  assert.equal(srtTimestamp(0), '00:00:00,000');
  assert.equal(srtTimestamp(61.234), '00:01:01,234');
  const { timing } = makeTimingFixture();
  const srt = toSrt(timing.captions);
  assert.match(srt, /^1\n00:00:\d\d,\d{3} --> /);
  const blocks = srt.trim().split('\n\n');
  assert.equal(blocks.length, timing.captions.length);
  assert.ok(blocks.every((block) => block.split('\n').length >= 3));
});
