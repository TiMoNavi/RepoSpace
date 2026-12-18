import fs from 'node:fs';
import path from 'node:path';

import { FFMPEG, ROOT, WorkshopError, exists, readJson, run, warn } from './util.mjs';

const AUDIO_EXTENSIONS = ['.mp3', '.wav', '.m4a', '.aac', '.flac', '.ogg'];

function isAudioFile(file) {
  return AUDIO_EXTENSIONS.includes(path.extname(file).toLowerCase());
}

function listAudioFiles(dir) {
  if (!exists(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => !name.startsWith('.') && isAudioFile(name))
    .sort()
    .map((name) => path.join(dir, name));
}

export function loadBgmLibrary() {
  const dir = path.join(ROOT, 'assets', 'bgm');
  const indexPath = path.join(dir, 'index.json');
  let entries = [];
  if (exists(indexPath)) {
    try {
      const data = readJson(indexPath);
      entries = (data.beds || [])
        .filter((entry) => entry && entry.file)
        .map((entry) => {
          const file = path.resolve(dir, entry.file);
          return {
            id: entry.id || path.basename(file, path.extname(file)),
            file,
            title: entry.title || path.basename(file),
            mood: Array.isArray(entry.mood) ? entry.mood : String(entry.mood || '').split(/[\s,]+/).filter(Boolean),
            license: entry.license || '',
            attribution: entry.attribution || '',
          };
        });
    } catch {
      warn('assets/bgm/index.json 解析失败，按目录扫描 BGM');
    }
  }
  if (!entries.length) {
    entries = listAudioFiles(dir).map((file) => ({
      id: path.basename(file, path.extname(file)),
      file,
      title: path.basename(file),
      mood: [],
      license: '',
      attribution: '',
    }));
  }
  return entries.filter((entry) => exists(entry.file));
}

function styleMoodHints(project) {
  const style = project.style && !['auto', 'mixed'].includes(project.style) ? project.style : project.defaultSceneStyle;
  return (
    {
      'dark-tech': ['tech', 'data', 'cool', 'corporate'],
      kinetic: ['energetic', 'upbeat', 'pop', 'bright'],
      paper: ['calm', 'warm', 'acoustic', 'reflective'],
      'pixel-grain': ['calm', 'warm', 'reflective', 'acoustic', 'ambient'],
      'anatomy-iso': ['tech', 'calm', 'ambient'],
    }[style] || ['calm']
  );
}

/**
 * Decide which BGM to use: project file > project assets/bgm > shared library by mood.
 * Returns null when bgm.mode is none or no music is available.
 */
export function chooseBgm(project, paths) {
  if (project.silent || project.bgm.mode === 'none') return null;
  if (project.bgm.mode === 'file') {
    const configured = project.bgm.file;
    if (!configured) throw new WorkshopError('bgm.mode=file 时必须在 project.json 里填写 bgm.file');
    const candidates = [path.resolve(ROOT, configured), path.resolve(paths.dir, configured)];
    const found = candidates.find((candidate) => exists(candidate));
    if (!found) throw new WorkshopError(`找不到指定的 BGM：${configured}`);
    return { file: found, id: path.basename(found, path.extname(found)), title: path.basename(found), mood: [], license: 'user-provided', attribution: '', source: 'project' };
  }

  const projectFiles = listAudioFiles(paths.bgmDir);
  if (projectFiles.length) {
    const file = projectFiles[0];
    return { file, id: path.basename(file, path.extname(file)), title: path.basename(file), mood: [], license: 'user-provided', attribution: '', source: 'project' };
  }

  const library = loadBgmLibrary();
  if (!library.length) return null;
  const wanted = String(project.bgm.mood || 'auto').toLowerCase();
  const hints = wanted === 'auto' ? styleMoodHints(project) : [wanted];
  const scored = library
    .map((entry) => ({
      entry,
      score: entry.mood.filter((tag) => hints.includes(String(tag).toLowerCase())).length,
    }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);
  const chosen = scored[0]?.entry || library[0];
  return { ...chosen, source: 'library' };
}

function buildFilter({ lineInputs, total, bgm, bgmVolume }) {
  const filters = [];
  lineInputs.forEach((line, index) => {
    const delayMs = Math.max(0, Math.round(line.start * 1000));
    filters.push(
      `[${index}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,adelay=${delayMs}|${delayMs},volume=1.0[v${index}]`,
    );
  });
  const labels = lineInputs.map((_, index) => `[v${index}]`).join('');
  filters.push(
    `${labels}amix=inputs=${lineInputs.length}:normalize=0:dropout_transition=0,apad=whole_dur=${total},atrim=0:${total}[vo]`,
  );

  if (bgm) {
    const bgIndex = lineInputs.length;
    const fadeIn = Math.min(1.8, Math.max(0.4, total * 0.08));
    const fadeOut = Math.min(2.8, Math.max(0.5, total * 0.14));
    const fadeOutStart = Math.max(0, total - fadeOut);
    filters.push(
      `[${bgIndex}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=0:${total},asetpts=PTS-STARTPTS,volume=${bgmVolume},afade=t=in:st=0:d=${fadeIn},afade=t=out:st=${fadeOutStart}:d=${fadeOut}[bg]`,
    );
    filters.push('[vo]asplit=2[voSide][voMix]');
    filters.push('[bg][voSide]sidechaincompress=threshold=0.02:ratio=8:attack=15:release=320:makeup=1[duck]');
    filters.push(
      '[duck][voMix]amix=inputs=2:normalize=0:dropout_transition=0,loudnorm=I=-16:TP=-2.0:LRA=11,alimiter=limit=0.82:level=false[out]',
    );
  } else {
    filters.push('[vo]loudnorm=I=-16:TP=-2.0:LRA=11,alimiter=limit=0.82:level=false[out]');
  }
  return filters.join(';');
}

/**
 * Place each voice line at its absolute start, duck the BGM under the voice,
 * normalise loudness and encode assets/audio/mix.mp3.
 */
export function mixAudio({ project, paths, timing, bgm = null }) {
  const lines = (timing.lines || []).filter((line) => line.audio);
  if (!lines.length) throw new WorkshopError('没有可混音的配音（silent 项目暂不支持自动混音）');
  if (timing.duration <= 0) throw new WorkshopError('视频时长无效');
  const outputFile = path.join(paths.audioDir, 'mix.mp3');
  fs.mkdirSync(paths.audioDir, { recursive: true });

  const args = ['-hide_banner', '-loglevel', 'error', '-y'];
  for (const line of lines) {
    const file = path.resolve(paths.dir, line.audio);
    if (!exists(file)) throw new WorkshopError(`找不到配音文件：${line.audio}（请重新运行 pnpm video:voice ${project.slug}）`);
    args.push('-i', file);
  }
  if (bgm) args.push('-stream_loop', '-1', '-i', bgm.file);
  const filter = buildFilter({ lineInputs: lines, total: timing.duration, bgm, bgmVolume: project.bgm.volume });
  args.push(
    '-filter_complex',
    filter,
    '-map',
    '[out]',
    '-c:a',
    'libmp3lame',
    '-b:a',
    '192k',
    '-ar',
    '48000',
    '-ac',
    '2',
    '-t',
    String(timing.duration),
    outputFile,
  );
  run(FFMPEG, args, { cwd: ROOT });
  return {
    output: outputFile,
    file: path.relative(paths.dir, outputFile).split(path.sep).join('/'),
    bgm: bgm
      ? { id: bgm.id, title: bgm.title, source: bgm.source, license: bgm.license || '', mood: bgm.mood || [], volume: project.bgm.volume }
      : null,
    voiceLines: lines.length,
    duration: timing.duration,
  };
}
