import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const FFMPEG = process.env.FFMPEG || 'ffmpeg';
export const FFPROBE = process.env.FFPROBE || 'ffprobe';

export class WorkshopError extends Error {}

export async function cli(main) {
  try {
    const code = await main();
    if (typeof code === 'number') process.exitCode = code;
  } catch (error) {
    console.error(`✗ ${error.message || error}`);
    if (process.env.DEBUG) console.error(error.stack || '');
    process.exitCode = 1;
  }
}

export function fail(message, code = 1) {
  console.error(`✗ ${message}`);
  process.exit(code);
}

export function info(message) {
  console.log(message);
}

export function warn(message) {
  console.warn(`! ${message}`);
}

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

export function readText(file) {
  return fs.readFileSync(file, 'utf8');
}

export function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function writeText(file, text) {
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, text);
}

export function writeJson(file, value) {
  writeText(file, `${JSON.stringify(value, null, 2)}\n`);
}

export function exists(file) {
  return fs.existsSync(file);
}

export function rel(file) {
  return path.relative(ROOT, file);
}

export function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

export function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function deepMerge(base, extra) {
  const out = { ...base };
  for (const [key, value] of Object.entries(extra || {})) {
    if (isPlainObject(value) && isPlainObject(out[key])) out[key] = deepMerge(out[key], value);
    else if (value !== undefined) out[key] = value;
  }
  return out;
}

export function round(value, digits = 3) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function validateSlug(slug, label = 'slug') {
  if (typeof slug !== 'string' || !/^[a-z0-9][a-z0-9-]{1,47}$/.test(slug)) {
    throw new WorkshopError(`${label} 不合法：${JSON.stringify(slug)}（需为 2–48 位小写字母/数字/连字符，且不以连字符开头）`);
  }
  return slug;
}

export function parseFlags(argv) {
  const positionals = [];
  const flags = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith('--')) {
      positionals.push(arg);
      continue;
    }
    const body = arg.slice(2);
    if (body.includes('=')) {
      const at = body.indexOf('=');
      flags[body.slice(0, at)] = body.slice(at + 1);
      continue;
    }
    const next = argv[index + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags[body] = next;
      index += 1;
    } else {
      flags[body] = true;
    }
  }
  return { positionals, flags };
}

export function run(command, args, options = {}) {
  const { cwd = ROOT, env = process.env, check = true, capture = true, timeout = 0 } = options;
  const result = spawnSync(command, args, {
    cwd,
    env,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: timeout || undefined,
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  });
  if (result.error) {
    if (check) throw new WorkshopError(`无法执行 ${command}：${result.error.message}`);
    return { status: -1, stdout: '', stderr: String(result.error.message) };
  }
  if (check && result.status !== 0) {
    const stderr = (result.stderr || '').trim();
    const stdout = (result.stdout || '').trim();
    throw new WorkshopError(
      `命令失败（${result.status}）：${command} ${args.join(' ')}\n${stderr.slice(-1500) || stdout.slice(-1500)}`,
    );
  }
  return { status: result.status ?? 0, stdout: result.stdout || '', stderr: result.stderr || '' };
}

export function findPython() {
  const venv = path.join(ROOT, '.venv', 'bin', 'python');
  if (fs.existsSync(venv)) return venv;
  if (process.env.PYTHON) return process.env.PYTHON;
  return 'python3';
}

export function findHyperframes() {
  const bin = path.join(ROOT, 'node_modules', '.bin', 'hyperframes');
  if (!fs.existsSync(bin)) {
    throw new WorkshopError('找不到 HyperFrames CLI：请先运行 pnpm install（需要根 package.json 的依赖）');
  }
  return bin;
}

export function slugFromArgs(positionals, what = 'slug') {
  const slug = positionals[0];
  if (!slug) throw new WorkshopError(`缺少参数：${what}`);
  return validateSlug(slug);
}
