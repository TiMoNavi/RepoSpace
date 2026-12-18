#!/usr/bin/env node
import path from 'node:path';

import { packageDelivery } from '../src/pipeline/deliver.mjs';
import { ROOT, WorkshopError, cli, exists, info, parseFlags, readJson, validateSlug } from '../src/pipeline/util.mjs';

const { positionals } = parseFlags(process.argv.slice(2));

await cli(async () => {
  const slug = validateSlug(positionals[0], '项目 slug');
  const qaPath = path.join(ROOT, 'TEMP', slug, 'qa', 'qa-final.json');
  if (!exists(qaPath)) throw new WorkshopError(`还没有成片质检结果：先运行 pnpm video:check ${slug} --final`);
  const qa = readJson(qaPath);
  if (!qa.ok) throw new WorkshopError(`成片质检未通过（TEMP/${slug}/qa/qa-final.json）；修复后重跑 video:render 与 video:check --final`);
  const delivered = packageDelivery(slug);
  info(`✓ 交付包已更新：${path.relative(ROOT, delivered.outputDir)}/`);
  info(`  成片：${path.relative(ROOT, delivered.mp4)}`);
  if (delivered.srt) info(`  字幕：${path.relative(ROOT, delivered.srt)}`);
  if (delivered.cover) info(`  封面：${path.relative(ROOT, delivered.cover)}`);
  info(`  说明：${path.relative(ROOT, delivered.delivery)}`);
});
