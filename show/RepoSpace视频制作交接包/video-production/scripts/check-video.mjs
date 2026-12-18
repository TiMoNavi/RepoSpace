#!/usr/bin/env node
import { runQa } from '../src/pipeline/qa.mjs';
import { loadProject } from '../src/pipeline/project.mjs';
import { cli, info, parseFlags, validateSlug, warn } from '../src/pipeline/util.mjs';

const { positionals, flags } = parseFlags(process.argv.slice(2));

function short(text, length = 180) {
  const value = String(text || '').replace(/\s+/g, ' ').trim();
  return value.length > length ? `${value.slice(0, length)}…` : value;
}

await cli(async () => {
  const slug = validateSlug(positionals[0], '项目 slug');
  const final = Boolean(flags.final);
  info(`质检：${slug}${final ? '（含成片）' : '（合成 / 抽帧 / 同步）'}`);
  const result = runQa(slug, { final });
  const check = result.hyperframesCheck;
  info('');
  info(`HyperFrames check：${check.ok ? '通过' : '未通过'}（errors ${check.errors.length}，warnings ${check.warnings.length}）`);
  for (const finding of check.errors.slice(0, 12)) {
    console.error(`  ✗ [${finding.section}] ${finding.code} ${short(finding.message)}${finding.selector ? ` @ ${finding.selector}` : ''}${finding.fix ? `\n      Fix: ${short(finding.fix, 220)}` : ''}`);
  }
  if (check.warnings.length) {
    for (const finding of check.warnings.slice(0, 5)) {
      warn(`  [${finding.section}] ${finding.code} ${short(finding.message, 140)}`);
    }
    if (check.warnings.length > 5) info(`  … 其余 ${check.warnings.length - 5} 条 warning 见 ${check.reportFile}`);
  }
  info('');
  info(`抽帧：${result.snapshots.files.length} 张 → ${result.snapshots.dir}`);
  const { project } = loadProject(slug);
  const captionTrackOn = Boolean(project.captions.burn || project.captions.srt);
  info(`同步/一致性：${result.sync.ok ? '通过' : '未通过'}（${result.sync.stats.lines} 句配音${captionTrackOn ? `，${result.sync.stats.captions} 条字幕` : '；字幕未启用'}）`);
  for (const issue of result.sync.issues.slice(0, 12)) console.error(`  ✗ ${issue}`);
  if (final && result.media) {
    const { probe, loudness, contactSheet } = result.media;
    info('');
    info('成片实测：');
    info(`  视频：${probe.video.codec} ${probe.video.width}×${probe.video.height} · ${probe.video.fps} fps · ${probe.video.pixFmt}`);
    info(`  音频：${probe.audio ? `${probe.audio.codec} ${probe.audio.sampleRate}Hz ${probe.audio.channels}ch` : '无'}`);
    info(`  时长：${probe.duration.toFixed(3)}s · 大小 ${(probe.sizeBytes / 1024 / 1024).toFixed(2)} MB`);
    if (loudness) {
      info(
        `  响度：Integrated ${loudness.integratedLufs} LUFS（目标 -16 ±1）· LRA ${loudness.lra ?? '?'} LU · True Peak ${Number.isFinite(loudness.truePeakDbfs) ? `${loudness.truePeakDbfs} dBFS` : '-inf'}`,
      );
    }
    info(`  抽帧：${result.media.frames.length} 张 → TEMP/${slug}/qa/frames/`);
    info(`  联系表：${contactSheet || '（未生成）'}`);
  }
  info('');
  if (result.ok) {
    info('✓ 质检通过。');
    return 0;
  }
  console.error('✗ 质检未通过；请修复上面的问题后重新运行。完整结果：TEMP/' + slug + '/qa/' + (final ? 'qa-final.json' : 'qa.json'));
  return 1;
});
