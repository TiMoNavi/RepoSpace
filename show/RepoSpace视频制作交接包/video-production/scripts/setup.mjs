#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

import {
  ROOT,
  cli,
  ensureDir,
  exists,
  findPython,
  info,
  parseFlags,
  run,
  warn,
} from '../src/pipeline/util.mjs';

const { flags } = parseFlags(process.argv.slice(2));

await cli(async () => {
  info('==> 视频工作台环境安装');
  info('');

  info('[1/5] Node 依赖（pnpm install）');
  if (!exists(path.join(ROOT, 'node_modules', 'hyperframes')) || flags.force) {
    const install = run('pnpm', ['install'], { capture: false, check: false });
    if (install.status !== 0) throw new Error('pnpm install 失败；请检查网络与 pnpm（package.json 锁定了 hyperframes / gsap）');
  } else {
    info('  已安装（加 --force 可重装）');
  }
  if (!exists(path.join(ROOT, 'node_modules', 'gsap', 'dist', 'gsap.min.js'))) {
    throw new Error('缺少 gsap；请运行 pnpm install');
  }

  info('[2/5] Python 虚拟环境（.venv）');
  const venvPython = path.join(ROOT, '.venv', 'bin', 'python');
  if (!exists(venvPython) || flags.force) {
    const uv = run('uv', ['--version'], { check: false });
    if (uv.status === 0) {
      const created = run('uv', ['venv', '--python', '3.12', '.venv'], { capture: false, check: false });
      if (created.status !== 0) throw new Error('uv venv 创建 .venv 失败');
    } else {
      const created = run('python3', ['-m', 'venv', '.venv'], { capture: false, check: false });
      if (created.status !== 0) throw new Error('创建 .venv 失败；需要 Python 3.10+ 或安装 uv');
    }
  }
  const uvAvailable = run('uv', ['--version'], { check: false }).status === 0;
  const installDeps = uvAvailable
    ? run('uv', ['pip', 'install', '--python', venvPython, '-r', 'requirements.txt'], { capture: false, check: false })
    : run(venvPython, ['-m', 'pip', 'install', '-r', 'requirements.txt'], { capture: false, check: false });
  if (installDeps.status !== 0) throw new Error('Python 依赖安装失败（requirements.txt：edge-tts / numpy / fonttools / brotli）');

  info('[3/5] HyperFrames 无头浏览器');
  const bin = path.join(ROOT, 'node_modules', '.bin', 'hyperframes');
  const browser = run(bin, ['browser', 'ensure'], { capture: false, check: false });
  if (browser.status !== 0) warn('hyperframes browser ensure 失败；渲染前可手动重试');

  info('[4/5] 字体与共享素材');
  const bgmIndex = path.join(ROOT, 'assets', 'bgm', 'index.json');
  info(`  BGM 库：${exists(bgmIndex) ? '已配置' : '未配置（将只输出人声）'}`);
  const noto = '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc';
  if (exists(noto)) info('  中文字体：Noto CJK 可用（compose 时子集化进项目）');
  else warn('未找到 Noto CJK，compose 将回退到 local() 字体');

  info('[5/5] 自检（video:doctor）');
  const doctor = run(process.execPath, [path.join(ROOT, 'scripts', 'doctor.mjs')], { capture: false, check: false });
  return doctor.status;
});
