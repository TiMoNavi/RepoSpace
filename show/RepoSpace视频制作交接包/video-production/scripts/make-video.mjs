#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { packageDelivery } from '../src/pipeline/deliver.mjs';
import { ROOT, WorkshopError, cli, info, parseFlags, validateSlug } from '../src/pipeline/util.mjs';

const { positionals, flags } = parseFlags(process.argv.slice(2));

function runStep(script, args, label) {
  info('');
  info(`━━ ${label} ━━`);
  const result = spawnSync(process.execPath, [path.join(ROOT, 'scripts', script), ...args], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  if (result.status !== 0) return false;
  return true;
}

await cli(async () => {
  const slug = validateSlug(positionals[0], '项目 slug');
  const quality = typeof flags.quality === 'string' ? flags.quality : 'delivery';
  if (!['draft', 'looks', 'delivery'].includes(quality)) throw new WorkshopError('--quality 需为 draft / looks / delivery');

  if (!runStep('voice.mjs', [slug, ...(flags.fresh ? ['--fresh'] : [])], '1/6 配音与时间轴')) {
    throw new WorkshopError('配音步骤失败，make 已停止。');
  }
  if (!runStep('compose.mjs', [slug], '2/6 生成合成与混音')) {
    throw new WorkshopError('compose 步骤失败，make 已停止。');
  }
  if (!runStep('check-video.mjs', [slug], '3/6 渲染前检查')) {
    throw new WorkshopError(`渲染前检查未通过，make 已停止（详见 TEMP/${slug}/qa/）。修复后重跑。`);
  }
  if (!runStep('render.mjs', [slug, '--quality', quality], '4/6 渲染 MP4')) {
    throw new WorkshopError('渲染步骤失败，make 已停止。');
  }
  if (!runStep('check-video.mjs', [slug, '--final'], '5/6 成片质检')) {
    throw new WorkshopError('成片质检未通过，未生成交付说明。修复后重跑。');
  }
  info('');
  info('━━ 6/6 交付打包 ━━');
  const delivered = packageDelivery(slug);
  info(`✓ 交付完成：${path.relative(ROOT, delivered.outputDir)}/`);
  info(`  成片：${path.relative(ROOT, delivered.mp4)}`);
  if (delivered.srt) info(`  字幕：${path.relative(ROOT, delivered.srt)}`);
  if (delivered.cover) info(`  封面：${path.relative(ROOT, delivered.cover)}`);
  info(`  说明：${path.relative(ROOT, delivered.delivery)}`);
  info(`  抽帧：TEMP/${slug}/qa/contact-sheet.png`);
  return 0;
});
