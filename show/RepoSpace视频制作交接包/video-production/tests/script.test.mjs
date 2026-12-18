import test from 'node:test';
import assert from 'node:assert/strict';

import { parseScript, parseStoryboard, stripInlineMarkdown } from '../src/pipeline/script.mjs';
import { SAMPLE_SCRIPT } from './helpers.mjs';

test('parseScript parses scenes, lines, ids and ignores notes/comments', () => {
  const script = parseScript(SAMPLE_SCRIPT);
  assert.equal(script.title, '测试视频');
  assert.deepEqual(
    script.scenes.map((scene) => scene.id),
    ['s1-hook', 's2-body'],
  );
  assert.equal(script.scenes[0].title, '开场');
  assert.equal(script.lines.length, 3);
  assert.deepEqual(
    script.lines.map((line) => line.id),
    ['s1-hook-L01', 's1-hook-L02', 's2-body-L01'],
  );
  assert.equal(script.lines[1].text, '第二句话，稍微长一点。');
  assert.equal(script.lines[2].sceneId, 's2-body');

  const withNotes = parseScript(`# T\n\n## a · A\n<!-- 注释不读 -->\n> 备注不读\n**加粗**的句子。\n`);
  assert.equal(withNotes.lines.length, 1);
  assert.equal(withNotes.lines[0].text, '加粗的句子。');
});

test('stripInlineMarkdown removes empty-label citation links (common when copying from web)', () => {
  assert.equal(
    stripInlineMarkdown('两条铁轨在这里碰出了这座城。[](https://example.com/a#1)'),
    '两条铁轨在这里碰出了这座城。',
  );
  assert.equal(stripInlineMarkdown('正文[资料](https://example.com)继续。'), '正文资料继续。');
  assert.equal(stripInlineMarkdown('看[参考文献][1]。'), '看参考文献。');
  assert.equal(stripInlineMarkdown('网址 <https://example.com> 结束。'), '网址 结束。');
});

test('parseScript turns pause directives into pauseAfter on the previous line', () => {
  const script = parseScript(`# T\n\n## s1 · 开场\n\n石家庄\n{{停顿 1.5s}}\n是一座被火车叫醒的城市。\n\n## s2 · 主体\n甲。\n{{pause: 0.8s}}\n乙。\n{{Pause 2秒}}\n丙。\n`);
  assert.equal(script.lines.length, 5);
  assert.equal(script.lines[0].text, '石家庄');
  assert.equal(script.lines[0].pauseAfter, 1.5);
  assert.equal(script.lines[1].text, '是一座被火车叫醒的城市。');
  assert.equal(script.lines[1].pauseAfter, undefined);
  assert.equal(script.lines[2].pauseAfter, 0.8);
  assert.equal(script.lines[3].text, '乙。');
  assert.equal(script.lines[3].pauseAfter, 2);
  assert.equal(script.lines[4].text, '丙。');
  assert.ok(!script.lines.some((line) => line.text.includes('停顿')));
});

test('parseScript rejects misplaced or malformed pause directives', () => {
  assert.throws(() => parseScript('## a\n{{停顿 1s}}\n甲。\n'), /必须放在某句台词之后/);
  assert.throws(() => parseScript('## a\n甲。\n{{停顿 1s}}\n'), /停顿指令后必须有下一句台词/);
  assert.throws(() => parseScript('## a\n甲。\n{{停顿 0s}}\n乙。\n'), /0–30 秒/);
  assert.throws(() => parseScript('## a\n甲。\n{{停顿 1.5m}}\n乙。\n'), /停顿格式/);
  assert.throws(() => parseScript('## a\n甲。\n{{停顿 1s}}\n{{停顿 2s}}\n乙。\n'), /只能有一个停顿/);
});

test('parseScript rejects malformed structures', () => {
  assert.throws(() => parseScript('## a\n台词\n\n## a\n第二句\n'), /场景 id 重复/);
  assert.throws(() => parseScript('没有场景\n'), /没有场景/);
  assert.throws(() => parseScript('台词没有场景\n'), /第一个/);
  assert.throws(() => parseScript('## a\n\n## b\n有台词\n'), /没有台词行/);
  assert.throws(() => parseScript('## Bad_ID\n台词\n'), /场景标题格式/);
  assert.throws(() => parseScript('### 三级标题\n'), /不支持的标题层级/);
});

test('stripInlineMarkdown removes emphasis and links', () => {
  assert.equal(stripInlineMarkdown('**重点**和 `code` 以及 [链接](https://x.test)'), '重点和 code 以及 链接');
});

test('parseStoryboard reads style, keywords and titles per scene', () => {
  const board = parseStoryboard(`# 分镜\n\n## s1-hook\n- 风格：kinetic\n- 关键词：一个念头、一支视频\n- 标题：一句话\n\n## s2-body\n- style: paper\n- keywords: 声音, 画面\n`);
  assert.equal(board['s1-hook'].style, 'kinetic');
  assert.deepEqual(board['s1-hook'].keywords, ['一个念头', '一支视频']);
  assert.equal(board['s1-hook'].title, '一句话');
  assert.equal(board['s2-body'].style, 'paper');
  assert.deepEqual(board['s2-body'].keywords, ['声音', '画面']);
});
