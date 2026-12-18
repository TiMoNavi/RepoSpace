import { normalizeProject } from '../src/pipeline/project.mjs';
import { parseScript } from '../src/pipeline/script.mjs';
import { buildTiming } from '../src/pipeline/timing.mjs';

export const SAMPLE_SCRIPT = `# 测试视频

## s1-hook · 开场

第一句话。
第二句话，稍微长一点。

## s2-body · 主体

第三句话。
`;

export function makeProject(overrides = {}) {
  return normalizeProject({
    slug: 'test-video',
    title: '测试视频',
    style: 'mixed',
    defaultSceneStyle: 'dark-tech',
    ...overrides,
  });
}

export const SAMPLE_SELECTION = {
  provider: 'edge-tts',
  profile: 'warm-female',
  label: '温暖女声',
  language: 'zh-CN',
  voiceName: 'zh-CN-XiaoxiaoNeural',
  rate: '+0%',
  pitch: '+0Hz',
  tone: 'warm',
  model: null,
};

export function makeTts(script, durations = [2, 2.5, 3]) {
  return {
    lines: script.lines.map((line, index) => ({
      id: line.id,
      text: line.text,
      file: `assets/voice/${line.id}.mp3`,
      duration: durations[index % durations.length],
      words: [],
    })),
  };
}

export function makeTimingFixture(overrides = {}) {
  const project = makeProject(overrides.project);
  const script = parseScript(SAMPLE_SCRIPT);
  const timing = buildTiming({
    project,
    script,
    scriptHash: 'test-hash',
    tts: makeTts(script, [2, 2.5, 3]),
    selection: SAMPLE_SELECTION,
    storyboard: overrides.storyboard || {},
  });
  return { project, script, timing };
}
