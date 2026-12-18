#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

import { parseJsonLoose, hyperframesVersion } from '../src/pipeline/hyperframes.mjs';
import {
  FFMPEG,
  FFPROBE,
  ROOT,
  cli,
  exists,
  findHyperframes,
  findPython,
  info,
  run,
  warn,
} from '../src/pipeline/util.mjs';

function versionOf(command) {
  const result = run(command, ['-version'], { check: false });
  if (result.status !== 0) return null;
  return (result.stdout || result.stderr || '').split('\n')[0].trim();
}

function releaseAtLeast(current, required) {
  const toParts = (value) => value.replace(/^v/, '').split('.').map((part) => Number.parseInt(part, 10) || 0);
  const a = toParts(current);
  const b = toParts(required);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    if ((a[index] || 0) > (b[index] || 0)) return true;
    if ((a[index] || 0) < (b[index] || 0)) return false;
  }
  return true;
}

await cli(async () => {
  const checks = [];
  const add = (name, ok, detail = '', optional = false) => checks.push({ name, ok, detail, optional });

  add('Node.js ≥ 22.19', releaseAtLeast(process.versions.node, '22.19.0'), `v${process.versions.node}`);
  info('检查环境…');

  const ffmpeg = versionOf(FFMPEG);
  add('FFmpeg', Boolean(ffmpeg), ffmpeg || '未找到 ffmpeg');
  const ffprobe = versionOf(FFPROBE);
  add('FFprobe', Boolean(ffprobe), ffprobe || '未找到 ffprobe');

  let cliOk = false;
  let cliDetail = '';
  try {
    const bin = findHyperframes();
    cliOk = true;
    cliDetail = `v${hyperframesVersion()}（${bin}）`;
  } catch (error) {
    cliDetail = error.message;
  }
  add('HyperFrames CLI', cliOk, cliDetail);
  add('GSAP 本地副本', exists(path.join(ROOT, 'node_modules', 'gsap', 'dist', 'gsap.min.js')), 'node_modules/gsap');

  let renderReady = false;
  let chromeDetail = '';
  if (cliOk) {
    const bin = findHyperframes();
    const doctor = run(bin, ['doctor', '--json'], { check: false });
    const parsed = parseJsonLoose(doctor.stdout);
    if (parsed) {
      renderReady = Boolean(parsed.renderReady);
      const chrome = (parsed.checks || []).find((item) => item.name === 'Chrome');
      chromeDetail = chrome ? `${chrome.ok ? 'ok' : 'wn'}` : '';
      add('HyperFrames 渲染就绪', renderReady, `renderReady=${renderReady}，Chrome=${chromeDetail || '未知'}`);
    } else {
      add('HyperFrames 渲染就绪', false, '无法解析 hyperframes doctor --json');
    }
  } else {
    add('HyperFrames 渲染就绪', false, 'CLI 不可用', true);
  }

  const python = findPython();
  const py = run(
    python,
    [
      '-c',
      'import edge_tts, numpy, fontTools, brotli, sys; print(sys.version.split()[0])',
    ],
    { check: false },
  );
  const pythonOk = py.status === 0;
  add('Python 依赖（edge-tts / numpy / fonttools / brotli）', pythonOk, pythonOk ? `${python}（${py.stdout.trim()}）` : (py.stderr || '').trim().split('\n').slice(-1)[0] || '请运行 pnpm run setup');

  add('中文字体（Noto CJK）', exists('/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc') && exists('/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc'), '/usr/share/fonts/opentype/noto/');
  add('requirements.txt', exists(path.join(ROOT, 'requirements.txt')), '');
  add('共享 BGM 索引', exists(path.join(ROOT, 'assets', 'bgm', 'index.json')), 'assets/bgm/index.json', true);

  try {
    const stat = fs.statfsSync(ROOT);
    const freeGb = (stat.bavail * stat.bsize) / 1024 ** 3;
    add('磁盘可用空间 ≥ 2GB', freeGb >= 2, `${freeGb.toFixed(1)} GB`);
  } catch {
    add('磁盘可用空间', true, '无法读取（跳过）', true);
  }

  info('');
  let failed = false;
  let warned = false;
  for (const check of checks) {
    if (check.ok) {
      info(`  ✓ ${check.name}${check.detail ? ` — ${check.detail}` : ''}`);
    } else if (check.optional) {
      warn(`  ~ ${check.name}${check.detail ? ` — ${check.detail}` : ''}（可选）`);
      warned = true;
    } else {
      failed = true;
      console.error(`  ✗ ${check.name}${check.detail ? ` — ${check.detail}` : ''}`);
    }
  }
  info('');
  if (failed) {
    console.error('doctor：存在必须修复的问题。运行 pnpm run setup，或按上面提示安装依赖。');
    return 1;
  }
  if (warned) info('doctor：核心组件可用（有可选组件缺失，不影响本工作台默认流程）。');
  else info('doctor：全部通过。');
  return 0;
});
