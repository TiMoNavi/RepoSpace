import path from 'node:path';

import { ROOT, WorkshopError, deepMerge, exists, readJson, validateSlug, writeJson } from './util.mjs';

export const ASPECTS = {
  '16:9': { width: 1920, height: 1080 },
  '9:16': { width: 1080, height: 1920 },
  '1:1': { width: 1080, height: 1080 },
};

export const SCENE_STYLES = ['dark-tech', 'kinetic', 'paper', 'pixel-grain', 'anatomy-iso'];
export const PROJECT_STYLES = ['auto', 'mixed', ...SCENE_STYLES];
export const VOICE_PROVIDERS = ['edge-tts', 'openai', 'recorded'];
export const BGM_MODES = ['auto', 'none', 'file'];

export const DEFAULT_SETTINGS = {
  version: 1,
  slug: '',
  title: '',
  language: 'zh-CN',
  aspect: '16:9',
  fps: 30,
  style: 'auto',
  defaultSceneStyle: 'dark-tech',
  voice: {
    provider: 'edge-tts',
    profile: 'auto',
    tone: 'warm',
    rate: '+0%',
    pitch: '+0Hz',
  },
  captions: {
    burn: true,
    srt: true,
    style: 'auto',
    maxWidth: 14,
  },
  bgm: {
    mode: 'auto',
    mood: 'auto',
    volume: 0.16,
    file: '',
  },
  audio: {
    leadIn: 0.9,
    sceneLead: 0.4,
    sceneGap: 0.55,
    lineGap: 0.32,
    tail: 2.2,
  },
  cover: {
    at: null,
  },
  silent: false,
};

export function resolveDimensions(aspect) {
  const dims = ASPECTS[aspect];
  if (!dims) throw new WorkshopError(`不支持的画幅：${aspect}（可选 ${Object.keys(ASPECTS).join(' / ')}）`);
  return { ...dims };
}

export function projectPaths(slug) {
  validateSlug(slug);
  const dir = path.join(ROOT, 'projects', slug);
  return {
    dir,
    brief: path.join(dir, 'brief.md'),
    script: path.join(dir, 'script.md'),
    storyboard: path.join(dir, 'storyboard.md'),
    projectFile: path.join(dir, 'project.json'),
    timingFile: path.join(dir, 'timing.json'),
    captionsSrt: path.join(dir, 'captions.srt'),
    indexHtml: path.join(dir, 'index.html'),
    compositionsDir: path.join(dir, 'compositions'),
    assetsDir: path.join(dir, 'assets'),
    voiceDir: path.join(dir, 'assets', 'voice'),
    voiceRawDir: path.join(dir, 'assets', 'voice', 'raw'),
    audioDir: path.join(dir, 'assets', 'audio'),
    imagesDir: path.join(dir, 'assets', 'images'),
    bgmDir: path.join(dir, 'assets', 'bgm'),
    sfxDir: path.join(dir, 'assets', 'sfx'),
    fontsDir: path.join(dir, 'assets', 'fonts'),
    vendorDir: path.join(dir, 'assets', 'vendor'),
  };
}

export function validateProject(project) {
  const problems = [];
  try {
    validateSlug(project.slug);
  } catch {
    problems.push('slug 不合法');
  }
  if (!project.title || typeof project.title !== 'string') problems.push('缺少 title');
  if (!ASPECTS[project.aspect]) problems.push(`aspect 需为 ${Object.keys(ASPECTS).join(' / ')}`);
  if (!Number.isFinite(project.fps) || project.fps < 24 || project.fps > 60) problems.push('fps 需在 24–60 之间');
  if (!PROJECT_STYLES.includes(project.style)) problems.push(`style 需为 ${PROJECT_STYLES.join(' / ')}`);
  if (!SCENE_STYLES.includes(project.defaultSceneStyle)) {
    problems.push(`defaultSceneStyle 需为 ${SCENE_STYLES.join(' / ')}`);
  }
  if (typeof project.language !== 'string' || !/^(zh|en)(-|$)/.test(project.language)) {
    problems.push('language 需以 zh 或 en 开头（如 zh-CN / en-US）');
  }
  const voice = project.voice || {};
  if (!VOICE_PROVIDERS.includes(voice.provider)) problems.push(`voice.provider 需为 ${VOICE_PROVIDERS.join(' / ')}`);
  if (typeof voice.profile !== 'string' || !voice.profile) problems.push('voice.profile 缺失');
  if (voice.rate !== undefined && !/^[+-]\d+%$/.test(String(voice.rate))) problems.push('voice.rate 形如 +0% / -5%');
  if (voice.pitch !== undefined && !/^[+-]\d+Hz$/.test(String(voice.pitch))) problems.push('voice.pitch 形如 +0Hz / -2Hz');
  const captions = project.captions || {};
  if (typeof captions.burn !== 'boolean') problems.push('captions.burn 需为布尔值');
  if (typeof captions.srt !== 'boolean') problems.push('captions.srt 需为布尔值');
  if (!Number.isFinite(captions.maxWidth) || captions.maxWidth < 6 || captions.maxWidth > 30) {
    problems.push('captions.maxWidth 需在 6–30 之间');
  }
  const bgm = project.bgm || {};
  if (!BGM_MODES.includes(bgm.mode)) problems.push(`bgm.mode 需为 ${BGM_MODES.join(' / ')}`);
  if (!Number.isFinite(bgm.volume) || bgm.volume <= 0 || bgm.volume > 1) problems.push('bgm.volume 需在 (0, 1] 之间');
  const audio = project.audio || {};
  for (const key of ['leadIn', 'sceneLead', 'sceneGap', 'lineGap', 'tail']) {
    if (!Number.isFinite(audio[key]) || audio[key] < 0) problems.push(`audio.${key} 需为非负数`);
  }
  if (typeof project.silent !== 'boolean') problems.push('silent 需为布尔值');
  if (problems.length) throw new WorkshopError(`project.json 配置有误：\n  - ${problems.join('\n  - ')}`);
  return project;
}

export function normalizeProject(raw) {
  const merged = deepMerge(DEFAULT_SETTINGS, raw || {});
  merged.voice = deepMerge(DEFAULT_SETTINGS.voice, raw?.voice);
  merged.captions = deepMerge(DEFAULT_SETTINGS.captions, raw?.captions);
  merged.bgm = deepMerge(DEFAULT_SETTINGS.bgm, raw?.bgm);
  merged.audio = deepMerge(DEFAULT_SETTINGS.audio, raw?.audio);
  merged.cover = deepMerge(DEFAULT_SETTINGS.cover, raw?.cover);
  return merged;
}

export function loadProject(slug) {
  validateSlug(slug);
  const paths = projectPaths(slug);
  if (!exists(paths.projectFile)) {
    throw new WorkshopError(`项目不存在：projects/${slug}/project.json（先运行 pnpm video:new ${slug}）`);
  }
  const project = normalizeProject(readJson(paths.projectFile));
  project.slug = slug;
  return { project: validateProject(project), paths };
}

export function saveProject(project, paths) {
  validateProject(normalizeProject(project));
  writeJson(paths.projectFile, project);
}

export function resolveSceneStyle(project, storyboardStyle) {
  const fromStoryboard = storyboardStyle && storyboardStyle !== 'auto' ? storyboardStyle : null;
  if (fromStoryboard && !SCENE_STYLES.includes(fromStoryboard)) {
    throw new WorkshopError(`未知的场景风格：${fromStoryboard}（可选 ${SCENE_STYLES.join(' / ')}）`);
  }
  if (fromStoryboard) return fromStoryboard;
  if (project.style === 'auto' || project.style === 'mixed') return project.defaultSceneStyle;
  return project.style;
}
