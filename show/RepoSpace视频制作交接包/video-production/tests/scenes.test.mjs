import test from 'node:test';
import assert from 'node:assert/strict';

import { generateAutoScene, AUTO_SCENE_BUILDERS } from '../src/styles/index.mjs';
import { pickMotif } from '../src/styles/pixel-grain.mjs';
import { buildCaptionsHtml } from '../src/pipeline/captions-html.mjs';
import { themeFor } from '../src/pipeline/theme.mjs';
import { makeTimingFixture } from './helpers.mjs';

const FORBIDDEN = [
  'Math.random(',
  'Date.now(',
  'setInterval(',
  'setTimeout(',
  'requestAnimationFrame(',
  'repeat: -1',
  'data-flow',
  'fetch(',
];

function contextFor(style, storyboard = {}) {
  const { project, timing } = makeTimingFixture({ storyboard });
  const scene = timing.scenes[0];
  return {
    scene: { ...scene, style },
    project,
    timing,
    style,
    width: timing.width,
    height: timing.height,
    fps: timing.fps,
  };
}

test('all auto styles produce HyperFrames scene files with a registered timeline', () => {
  for (const style of Object.keys(AUTO_SCENE_BUILDERS)) {
    const ctx = contextFor(style, { 's1-hook': { keywords: ['一个念头', '一支视频'] } });
    const html = generateAutoScene(ctx);
    assert.ok(html.startsWith('<template>'), `${style} should start with <template>`);
    assert.ok(html.includes('<div id="root"'), `${style} should have a #root`);
    assert.ok(html.includes(`data-composition-id="${ctx.scene.id}"`), `${style} root id`);
    assert.ok(html.includes(`window.__timelines["${ctx.scene.id}"] = tl;`), `${style} timeline registration`);
    assert.ok(html.includes('tl.fromTo('), `${style} should animate with fromTo`);
    assert.ok(html.includes(`id="${ctx.scene.id}-`), `${style} should namespace ids`);
    for (const token of FORBIDDEN) {
      assert.ok(!html.includes(token), `${style} must not contain ${token}`);
    }
    assert.ok(!/NaN|undefined/.test(html), `${style} should not contain NaN/undefined`);
  }
});

test('pixel-grain picks its motif from scene keywords and falls back deterministically', () => {
  const project = { title: '测试' };
  const pick = (keywords, index = 0) => pickMotif({ id: `s${index}`, title: '', keywords, index }, project);
  assert.equal(pick(['赵州桥', '敞肩拱']), 'bridge');
  assert.equal(pick(['正太铁路', '京汉铁路']), 'train');
  assert.equal(pick(['正定古城', '隆兴寺']), 'zhengding');
  assert.equal(pick(['西柏坡', '电报']), 'xibaipo');
  assert.equal(pick(['滹沱河', '燕子']), 'river');
  assert.equal(pick([], 2), 'zhengding');
});

test('auto scenes work without keywords (pips / bars / facts fallback)', () => {
  for (const style of Object.keys(AUTO_SCENE_BUILDERS)) {
    const html = generateAutoScene(contextFor(style));
    assert.ok(html.includes(`data-composition-id="s1-hook"`));
    assert.ok(!/NaN|undefined/.test(html));
  }
});

test('auto scene generation is deterministic', () => {
  for (const style of Object.keys(AUTO_SCENE_BUILDERS)) {
    const a = generateAutoScene(contextFor(style, { 's1-hook': { keywords: ['甲', '乙'] } }));
    const b = generateAutoScene(contextFor(style, { 's1-hook': { keywords: ['甲', '乙'] } }));
    assert.equal(a, b, `${style} must be deterministic`);
  }
});

test('anatomy-iso has no automatic builder and fails with guidance', () => {
  assert.throws(() => generateAutoScene(contextFor('anatomy-iso')), /没有自动场景生成器/);
});

test('captions sub-composition contains one timed clip per caption and no opacity fades', () => {
  const { timing } = makeTimingFixture();
  const html = buildCaptionsHtml({
    timing,
    captionTheme: themeFor('dark-tech').caption,
    width: timing.width,
    height: timing.height,
  });
  const clipCount = (html.match(/class="cap clip"/g) || []).length;
  assert.equal(clipCount, timing.captions.length);
  assert.ok(html.includes('window.__timelines["captions"] = tl;'));
  assert.ok(html.includes('data-layout-allow-caption-zone'));
  assert.ok(!html.includes('opacity: 0'), 'captions should not fade via opacity (contrast check)');
  for (const caption of timing.captions) {
    assert.ok(html.includes(`id="${caption.id}"`));
    assert.ok(html.includes(`data-start="${caption.start}"`));
  }
});

test('portrait captions respect the bottom safe zone', () => {
  const { timing } = makeTimingFixture();
  const html = buildCaptionsHtml({
    timing,
    captionTheme: themeFor('paper').caption,
    width: 1080,
    height: 1920,
  });
  assert.ok(html.includes('bottom: 672px'));
});
