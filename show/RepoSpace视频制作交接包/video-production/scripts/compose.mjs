#!/usr/bin/env node
import { composeProject } from '../src/pipeline/compose.mjs';
import { cli, info, parseFlags, validateSlug } from '../src/pipeline/util.mjs';

const { positionals, flags } = parseFlags(process.argv.slice(2));

await cli(async () => {
  const slug = validateSlug(positionals[0], '项目 slug');
  info(`生成合成：projects/${slug}/`);
  const { timing, report } = composeProject(slug, { forceScenes: Boolean(flags['force-scenes']) });
  info(`✓ 根合成 index.html：${timing.width}×${timing.height} · ${timing.fps}fps · ${timing.duration}s · ${timing.counts.scenes} 个场景`);
  for (const scene of report.scenes) {
    info(`  - ${scene.id.padEnd(18)} ${scene.style.padEnd(12)} ${scene.source === 'generated' ? '自动生成' : '手写场景'}`);
  }
  info(`  字幕：${report.captions.burn ? `${timing.captions.length} 组（画面内）` : '不烘进画面'}${report.captions.srt ? '，同时输出 captions.srt' : ''}`);
  info(`  字体子集：${report.fontsReady ? '已生成 woff2' : '未生成（使用 local() 回退）'}`);
  info(`  混音：${report.mix.voiceLines} 句人声${report.bgm ? ` + BGM「${report.bgm.title}」（${report.bgm.source}，音量 ${report.bgm.volume}）` : '（无 BGM）'} → ${report.mix.file}`);
  info('');
  info(`下一步：pnpm video:check ${slug}，然后 pnpm video:render ${slug} --quality delivery`);
});
