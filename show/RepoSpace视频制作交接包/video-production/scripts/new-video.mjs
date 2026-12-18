#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

import {
  ASPECTS,
  PROJECT_STYLES,
  normalizeProject,
  projectPaths,
  saveProject,
  validateProject,
} from '../src/pipeline/project.mjs';
import {
  ROOT,
  WorkshopError,
  cli,
  ensureDir,
  exists,
  info,
  parseFlags,
  readText,
  validateSlug,
  writeJson,
  writeText,
} from '../src/pipeline/util.mjs';

const { positionals, flags } = parseFlags(process.argv.slice(2));

await cli(async () => {
  const slug = validateSlug(positionals[0], '项目 slug');
  const paths = projectPaths(slug);
  if (exists(paths.projectFile)) {
    throw new WorkshopError(`项目已存在：projects/${slug}/（换个 slug，或直接编辑已有项目）`);
  }
  if (exists(paths.dir) && fs.readdirSync(paths.dir).length > 0) {
    throw new WorkshopError(`projects/${slug}/ 已存在且非空；请换一个 slug`);
  }

  const title = typeof flags.title === 'string' && flags.title.trim() ? flags.title.trim() : slug;
  const aspect = typeof flags.aspect === 'string' ? flags.aspect : '16:9';
  const style = typeof flags.style === 'string' ? flags.style : 'auto';
  const language = typeof flags.language === 'string' ? flags.language : 'zh-CN';
  if (!ASPECTS[aspect]) throw new WorkshopError(`不支持的画幅 ${aspect}（可选 ${Object.keys(ASPECTS).join(' / ')}）`);
  if (!PROJECT_STYLES.includes(style)) throw new WorkshopError(`不支持的风格 ${style}`);

  const base = normalizeProject({ slug, title, aspect, style, language });
  saveProject(validateProject(base), paths);

  const dirs = [
    paths.compositionsDir,
    paths.voiceDir,
    paths.voiceRawDir,
    paths.audioDir,
    paths.imagesDir,
    paths.bgmDir,
    paths.sfxDir,
    paths.fontsDir,
    paths.vendorDir,
  ];
  for (const dir of dirs) ensureDir(dir);

  const templateDir = path.join(ROOT, 'src', 'templates', 'project');
  const replace = (text) =>
    text
      .replaceAll('{{title}}', title)
      .replaceAll('{{slug}}', slug)
      .replaceAll('{{style}}', style === 'auto' ? `auto（默认场景风格：${base.defaultSceneStyle}）` : style)
      .replaceAll('{{aspect}}', aspect);
  writeText(paths.brief, replace(readText(path.join(templateDir, 'brief.md.tpl'))));
  writeText(paths.script, replace(readText(path.join(templateDir, 'script.md.tpl'))));
  writeText(paths.storyboard, replace(readText(path.join(templateDir, 'storyboard.md.tpl'))));

  writeText(
    path.join(paths.dir, 'hyperframes.json'),
    `${JSON.stringify(
      {
        $schema: 'https://hyperframes.heygen.com/schema/hyperframes.json',
        registry: 'https://raw.githubusercontent.com/heygen-com/hyperframes/main/registry',
        paths: { blocks: 'compositions', components: 'compositions/components', assets: 'assets' },
        media: { autoProxy: true },
      },
      null,
      2,
    )}\n`,
  );
  writeJson(path.join(paths.dir, 'meta.json'), {
    id: slug,
    name: title,
    createdAt: new Date().toISOString(),
  });

  info(`✓ 已创建视频项目：projects/${slug}/`);
  info('');
  info('文件：');
  info('  brief.md        需求、受众、事实来源');
  info('  script.md       口播文案（## 场景id · 标题；每个非空行 = 一句配音）');
  info('  storyboard.md   每场景的风格 / 关键词 / 画面 / 动效 / 音效');
  info('  project.json    机器配置（画幅、风格、音色、字幕、BGM、节奏）');
  info('  compositions/   场景文件（不写也可以，compose 会自动生成）');
  info('');
  info('下一步：');
  info('  1) 写 brief.md / script.md / storyboard.md（把 script.md 里的 > 提示行换成真正文案）');
  info(`  2) pnpm video:voice ${slug}`);
  info(`  3) pnpm video:compose ${slug}`);
  info(`  4) pnpm video:check ${slug}`);
  info(`  5) pnpm video:render ${slug} --quality delivery`);
  info(`  或一步到位：pnpm video:make ${slug}`);
  info('');
  info('风格可选：auto / mixed / dark-tech / kinetic / paper / pixel-grain / anatomy-iso（当前：' + style + '）');
  info('配音默认：edge-tts，音色按 tone 自动选（project.json.voice.profile=auto）。');
});
