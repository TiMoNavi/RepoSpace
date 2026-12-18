#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

import { render } from '../src/pipeline/hyperframes.mjs';
import { loadProject } from '../src/pipeline/project.mjs';
import { probeVideo } from '../src/pipeline/qa.mjs';
import { ROOT, WorkshopError, cli, ensureDir, exists, info, parseFlags, validateSlug } from '../src/pipeline/util.mjs';

const { positionals, flags } = parseFlags(process.argv.slice(2));

function cleanTail(text, lines = 8) {
  return String(text || '')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.replace(/@hf-progress.*$/, '').trim())
    .filter((line) => line && !/^[█░▓ ]+\d+%/.test(line))
    .slice(-lines)
    .join('\n');
}

await cli(async () => {
  const slug = validateSlug(positionals[0], '项目 slug');
  const quality = typeof flags.quality === 'string' ? flags.quality : process.env.HF_QUALITY || 'looks';
  if (!['draft', 'looks', 'delivery'].includes(quality)) {
    throw new WorkshopError(`--quality 需为 draft / looks / delivery，收到 ${quality}`);
  }
  const { project, paths } = loadProject(slug);
  if (!exists(paths.indexHtml)) throw new WorkshopError(`缺少 index.html：先运行 pnpm video:compose ${slug}`);
  if (!exists(path.join(paths.audioDir, 'mix.mp3'))) {
    throw new WorkshopError(`缺少 assets/audio/mix.mp3：先运行 pnpm video:compose ${slug}`);
  }

  const tempOut = path.join(ROOT, 'TEMP', slug, `render-${quality}.mp4`);
  const logFile = path.join(ROOT, 'TEMP', slug, 'logs', `render-${quality}.log`);
  ensureDir(path.dirname(tempOut));
  info(`渲染：${project.title}（${quality}）…`);
  const result = render(paths.dir, quality, tempOut, { logFile });
  if (result.status !== 0) {
    console.error(cleanTail(result.stderr || result.stdout, 20));
    throw new WorkshopError(`HyperFrames 渲染失败（日志：${path.relative(ROOT, logFile)}）`);
  }
  const finalFile = typeof flags.out === 'string' ? path.resolve(flags.out) : path.join(ROOT, 'output', slug, `${slug}.mp4`);
  ensureDir(path.dirname(finalFile));
  fs.copyFileSync(tempOut, finalFile);
  fs.rmSync(tempOut, { force: true });
  const probe = probeVideo(finalFile);
  info(`✓ 成片：${path.relative(ROOT, finalFile)}`);
  info(
    `  ${probe.video.codec} ${probe.video.width}×${probe.video.height} · ${probe.video.fps} fps · ${probe.duration.toFixed(2)}s · ${(probe.sizeBytes / 1024 / 1024).toFixed(2)} MB · 渲染 ${result.elapsedSeconds}s`,
  );
  info(`  音频：${probe.audio ? `${probe.audio.codec} ${probe.audio.sampleRate}Hz ${probe.audio.channels}ch` : '无'}`);
  info(`  日志：${path.relative(ROOT, logFile)}`);
  info(`  下一步：pnpm video:check ${slug} --final`);
});
