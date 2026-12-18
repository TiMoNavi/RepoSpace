import fs from 'node:fs';
import path from 'node:path';

import { loadProject, resolveSceneStyle } from './project.mjs';
import { parseStoryboard } from './script.mjs';
import {
  FFMPEG,
  ROOT,
  WorkshopError,
  ensureDir,
  exists,
  readJson,
  readText,
  run,
  warn,
  writeText,
} from './util.mjs';

function fmtSeconds(value) {
  return `${Math.round(Number(value) * 100) / 100}s`;
}

function coverTimeChoice({ project, timing, storyboard }) {
  if (Number.isFinite(project.cover?.at)) return Math.max(0, Math.min(project.cover.at, timing.duration - 0.1));
  const preferred = timing.scenes.find((scene) => resolveSceneStyle(project, storyboard[scene.id]?.style) === 'anatomy-iso');
  const scene = preferred || timing.scenes[Math.min(1, timing.scenes.length - 1)];
  return Math.max(0.2, Math.min(timing.duration - 0.15, scene.start + scene.duration * 0.58));
}

/**
 * Assemble the delivery folder: copy SRT, extract cover, write delivery.md.
 * Requires output/<slug>/<slug>.mp4 and TEMP/<slug>/qa/qa-final.json to exist.
 */
export function packageDelivery(slug) {
  const { project, paths } = loadProject(slug);
  const timing = readJson(paths.timingFile);
  const outputDir = path.join(ROOT, 'output', slug);
  ensureDir(outputDir);
  const sourceMp4 = path.join(outputDir, `${slug}.mp4`);
  if (!exists(sourceMp4)) throw new WorkshopError(`缺少成片：output/${slug}/${slug}.mp4（先运行 video:render ${slug}）`);
  const qaFinalPath = path.join(ROOT, 'TEMP', slug, 'qa', 'qa-final.json');
  const qaFinal = exists(qaFinalPath) ? readJson(qaFinalPath) : null;
  const composeReportPath = path.join(ROOT, 'TEMP', slug, 'compose.json');
  const composeReport = exists(composeReportPath) ? readJson(composeReportPath) : null;
  const storyboard = exists(paths.storyboard) ? parseStoryboard(readText(paths.storyboard)) : {};

  let srtFile = null;
  if (project.captions.srt && exists(paths.captionsSrt)) {
    srtFile = path.join(outputDir, `${slug}.srt`);
    fs.copyFileSync(paths.captionsSrt, srtFile);
  }

  const coverFile = path.join(outputDir, 'cover.png');
  const time = Number(coverTimeChoice({ project, timing, storyboard }).toFixed(2));
  const coverResult = run(
    FFMPEG,
    ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(time), '-i', sourceMp4, '-frames:v', '1', '-compression_level', '4', coverFile],
    { check: false },
  );
  if (coverResult.status !== 0) warn(`封面抽帧失败：${(coverResult.stderr || '').trim().slice(0, 200)}`);

  const probe = qaFinal?.media?.probe || null;
  const loudness = qaFinal?.media?.loudness || null;
  const voice = timing.voice || {};
  const bgm = composeReport?.bgm || null;
  const hf = qaFinal?.hyperframesCheck || null;
  const sync = qaFinal?.sync || null;
  const lines = [];
  lines.push(`# 交付说明 · ${project.title}`);
  lines.push('');
  lines.push(`- 项目：\`projects/${slug}/\``);
  lines.push(`- 生成时间：${new Date().toISOString()}`);
  lines.push(`- 画幅：${timing.aspect}（${timing.width}×${timing.height}，${timing.fps} fps）`);
  lines.push(`- 时长：${fmtSeconds(timing.duration)}（${timing.frames} 帧）`);
  lines.push('');
  lines.push('## 交付文件');
  lines.push('');
  lines.push('| 文件 | 说明 |');
  lines.push('|---|---|');
  lines.push(`| \`${slug}.mp4\` | 成片（H.264 + AAC） |`);
  if (srtFile) lines.push(`| \`${slug}.srt\` | 字幕文件（与画面内字幕分组一致） |`);
  if (exists(coverFile)) lines.push('| `cover.png` | 封面帧（来自成片） |');
  lines.push('| `delivery.md` | 本文件 |');
  lines.push('');
  lines.push('## 技术参数（ffprobe 实测）');
  lines.push('');
  if (probe) {
    lines.push(`- 视频：${probe.video.codec} ${probe.video.width}×${probe.video.height}，${probe.video.fps} fps，${probe.video.pixFmt}`);
    lines.push(`- 音频：${probe.audio ? `${probe.audio.codec} / ${probe.audio.sampleRate} Hz / ${probe.audio.channels} 声道` : '无'}`);
    lines.push(`- 时长：${probe.duration.toFixed(3)}s；文件大小：${(probe.sizeBytes / 1024 / 1024).toFixed(2)} MB`);
  } else {
    lines.push('- 最终 QA 尚未运行：请先执行 `pnpm video:check <slug> --final`。');
  }
  lines.push('');
  lines.push('## 声音');
  lines.push('');
  lines.push(`- 配音 provider：\`${voice.provider || '?'}\`，音色：${voice.label || '?'}（profile \`${voice.profile || '?'}\` / voice \`${voice.voiceName || '自录'}\`），语速 ${voice.rate || '?'}，音高 ${voice.pitch || '?'}`);
  lines.push(`- BGM：${bgm ? `${bgm.title}（${bgm.source}${bgm.license ? `，${bgm.license}` : ''}；人声下音量 ${bgm.volume}）` : '无（或静音）'}`);
  if (loudness) {
    const peak = Number.isFinite(loudness.truePeakDbfs) ? `${loudness.truePeakDbfs} dBFS` : '-inf';
    lines.push(`- 响度（ebur128 实测）：Integrated ${loudness.integratedLufs} LUFS，LRA ${loudness.lra ?? '?'} LU，True Peak ${peak}`);
  }
  lines.push('');
  lines.push('## 分镜与风格');
  lines.push('');
  lines.push('| # | 场景 | 风格 | 时间 | 关键词 |');
  lines.push('|---|---|---|---|---|');
  timing.scenes.forEach((scene) => {
    const style = resolveSceneStyle(project, storyboard[scene.id]?.style);
    const title = storyboard[scene.id]?.title || scene.title;
    lines.push(
      `| ${scene.index + 1} | ${title}（\`${scene.id}\`） | ${style} | ${scene.start.toFixed(2)}–${scene.end.toFixed(2)}s | ${(scene.keywords || []).join('、') || '-'} |`,
    );
  });
  lines.push('');
  lines.push('## 质检摘要');
  lines.push('');
  if (hf) {
    lines.push(`- HyperFrames check：${hf.ok ? '通过' : '未通过'}（errors ${hf.errors?.length ?? 0}，warnings ${hf.warnings?.length ?? 0}）`);
  }
  if (sync) {
    const captionTrackOn = Boolean(project.captions?.burn || project.captions?.srt);
    lines.push(
      `- 音画/字幕/时长一致性：${sync.ok ? '通过' : '未通过'}（${sync.stats?.lines ?? 0} 句配音${captionTrackOn ? `、${sync.stats?.captions ?? 0} 条字幕已核对` : '；字幕关闭，画面无字幕、不输出 SRT'}）`,
    );
  }
  lines.push(`- 抽帧：${qaFinal?.media?.contactSheet ? `\`${qaFinal.media.contactSheet}\`，单帧在 \`TEMP/${slug}/qa/frames/\`` : `TEMP/${slug}/qa/frames/`}`);
  lines.push('');
  lines.push('## 复现命令');
  lines.push('');
  lines.push('```bash');
  lines.push(`pnpm video:voice ${slug}`);
  lines.push(`pnpm video:compose ${slug}`);
  lines.push(`pnpm video:check ${slug}`);
  lines.push(`pnpm video:render ${slug} --quality delivery`);
  lines.push(`pnpm video:check ${slug} --final`);
  lines.push('```');
  lines.push('');
  lines.push('一键全流程（配音 → 合成 → 检查 → 渲染 → 最终质检 → 交付打包）：');
  lines.push('');
  lines.push('```bash');
  lines.push(`pnpm video:make ${slug}`);
  lines.push('```');
  lines.push('');
  lines.push('> 质检以实测为准：HyperFrames check、ffprobe、ebur128、抽帧。音频的听感请播放成片确认。');
  lines.push('');
  const deliveryFile = path.join(outputDir, 'delivery.md');
  writeText(deliveryFile, `${lines.join('\n')}\n`);
  return { outputDir, mp4: sourceMp4, srt: srtFile, cover: exists(coverFile) ? coverFile : null, delivery: deliveryFile };
}
