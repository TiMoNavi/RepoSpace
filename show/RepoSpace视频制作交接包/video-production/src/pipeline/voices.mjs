import path from 'node:path';

import { ROOT, WorkshopError, readJson } from './util.mjs';

let cached;

export function loadVoices() {
  if (!cached) cached = readJson(path.join(ROOT, 'src', 'tts', 'voices.json'));
  return cached;
}

export function listProfiles() {
  return Object.entries(loadVoices().profiles).map(([id, value]) => ({
    id,
    label: value.label,
    description: value.description,
  }));
}

function languageBase(language) {
  const base = String(language || 'zh-CN').split('-')[0].toLowerCase();
  if (!['zh', 'en'].includes(base)) {
    throw new WorkshopError(`目前音色表只支持中文（zh）与英文（en），收到：${language}`);
  }
  return base;
}

export function resolveProfile(project, overrides = {}) {
  const voices = loadVoices();
  const tone = overrides.tone || project.voice?.tone || 'warm';
  const configured = overrides.profile || project.voice?.profile || 'auto';
  let profileId;
  if (configured && configured !== 'auto') {
    profileId = configured;
  } else if (voices.tones[tone]) {
    profileId = voices.tones[tone];
  } else if (voices.profiles[tone]) {
    profileId = tone;
  } else {
    const lang = languageBase(project.language);
    profileId = voices.defaults[lang] || 'warm-female';
  }
  const profile = voices.profiles[profileId];
  if (!profile) {
    throw new WorkshopError(
      `未知音色：${profileId}。可选：${Object.keys(voices.profiles).join(' / ')}；或 profile="auto" 用 tone（${Object.keys(voices.tones).join(' / ')}）自动选`,
    );
  }
  return { profileId, profile, tone };
}

export function selectVoice(project, overrides = {}) {
  const provider = overrides.provider || project.voice?.provider || 'edge-tts';
  const lang = languageBase(project.language);
  const { profileId, profile, tone } = resolveProfile(project, overrides);
  if (provider === 'recorded') {
    return {
      provider,
      profile: profileId,
      label: '自录人声',
      description: profile.description,
      language: project.language,
      voiceName: null,
      rate: overrides.rate || project.voice?.rate || '+0%',
      pitch: overrides.pitch || project.voice?.pitch || '+0Hz',
      tone,
      model: null,
    };
  }
  const name = profile[provider]?.[lang];
  if (!name) {
    throw new WorkshopError(`音色 ${profileId} 没有 ${provider} / ${lang} 的映射，请编辑 src/tts/voices.json`);
  }
  return {
    provider,
    profile: profileId,
    label: profile.label,
    description: profile.description,
    language: project.language,
    voiceName: name,
    rate: overrides.rate || project.voice?.rate || '+0%',
    pitch: overrides.pitch || project.voice?.pitch || '+0Hz',
    tone,
    model:
      provider === 'openai'
        ? overrides.model || project.voice?.model || process.env.OPENAI_TTS_MODEL || 'gpt-4o-mini-tts'
        : null,
  };
}
