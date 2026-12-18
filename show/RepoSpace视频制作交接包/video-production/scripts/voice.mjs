#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

import { toSrt } from '../src/pipeline/captions.mjs';
import { loadProject, saveProject } from '../src/pipeline/project.mjs';
import { parseScript, parseStoryboard } from '../src/pipeline/script.mjs';
import { buildTiming } from '../src/pipeline/timing.mjs';
import { FFMPEG, FFPROBE, ROOT, WorkshopError, cli, ensureDir, exists, findPython, info, parseFlags, readJson, readText, run, sha256, validateSlug, writeJson, writeText } from '../src/pipeline/util.mjs';
import { selectVoice } from '../src/pipeline/voices.mjs';

const { positionals, flags } = parseFlags(process.argv.slice(2));

await cli(async () => {
  const slug = validateSlug(positionals[0], '项目 slug');
  const { project, paths } = loadProject(slug);

  let voiceChanged = false;
  for (const key of ['provider', 'profile', 'tone', 'rate', 'pitch']) {
    const value = flags[key];
    if (typeof value === 'string' && project.voice[key] !== value) {
      project.voice[key] = value;
      voiceChanged = true;
    }
  }
  if (voiceChanged) {
    saveProject(project, paths);
    info('已将配音参数写回 project.json（保证可复现）');
  }

  const selection = selectVoice(project);
  if (selection.provider === 'openai' && !process.env.OPENAI_API_KEY) {
    throw new WorkshopError('provider=openai 需要先设置环境变量 OPENAI_API_KEY（见 .env.example 与 docs/配音指南.md）');
  }

  const scriptText = readText(paths.script);
  const script = parseScript(scriptText, 'script.md');
  const storyboard = exists(paths.storyboard) ? parseStoryboard(readText(paths.storyboard)) : {};
  const tempDir = path.join(ROOT, 'TEMP', slug, 'tts');
  ensureDir(tempDir);
  const requestPath = path.join(tempDir, 'request.json');
  const resultPath = path.join(tempDir, 'result.json');
  writeJson(requestPath, {
    projectDir: paths.dir,
    voiceDir: 'assets/voice',
    lines: script.lines.map((line) => ({ id: line.id, text: line.text })),
    voice: selection,
    ffmpeg: FFMPEG,
    ffprobe: FFPROBE,
    fresh: Boolean(flags.fresh),
  });
  if (exists(resultPath)) fs.rmSync(resultPath, { force: true });

  info(`配音：${selection.provider} · ${selection.label}（${selection.voiceName || '自录人声'}）· ${script.lines.length} 句`);
  const python = findPython();
  const args = [path.join(ROOT, 'src', 'tts', 'tts.py'), '--request', requestPath, '--out', resultPath];
  if (flags.fresh) args.push('--fresh');
  const py = run(python, args, { check: false, capture: false });
  if (py.status !== 0) {
    throw new WorkshopError(
      `配音失败（退出码 ${py.status}）。网络问题请重试；自录人声请放到 assets/voice/raw/<lineId>.{wav,mp3,m4a,flac,ogg}；详情见上面输出`,
    );
  }
  if (!exists(resultPath)) throw new WorkshopError('配音脚本没有写出 result.json');
  const tts = readJson(resultPath);
  const timing = buildTiming({
    project,
    script,
    scriptHash: sha256(scriptText),
    tts,
    selection,
    storyboard,
  });
  writeJson(paths.timingFile, timing);
  if (project.captions.srt) writeText(paths.captionsSrt, toSrt(timing.captions));
  else if (exists(paths.captionsSrt)) fs.rmSync(paths.captionsSrt, { force: true });
  writeJson(path.join(ROOT, 'TEMP', slug, 'voice-report.json'), {
    slug,
    provider: selection.provider,
    voice: selection,
    lines: tts.lines.map((line) => ({ id: line.id, duration: line.duration, cached: line.cached })),
    cached: tts.lines.filter((line) => line.cached).length,
    synthesized: tts.lines.filter((line) => !line.cached).length,
    totalDuration: timing.duration,
  });

  info(`✓ 配音与时间轴完成：${timing.lines.length} 句，成片时长 ${timing.duration}s，字幕 ${timing.captions.length} 组`);
  info(`  ${tts.lines.filter((line) => line.cached).length} 句命中缓存，${tts.lines.filter((line) => !line.cached).length} 句新合成`);
  info(`  已写入 projects/${slug}/timing.json 与 captions.srt`);
  info(`  下一步：pnpm video:compose ${slug}`);
});
