import fs from 'node:fs';
import path from 'node:path';

import { ROOT, WorkshopError, ensureDir, findHyperframes, rel, run } from './util.mjs';

export function hyperframesVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules', 'hyperframes', 'package.json'), 'utf8')).version;
  } catch {
    return 'unknown';
  }
}

export function parseJsonLoose(text) {
  if (!text) return null;
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

/**
 * Run the pinned local HyperFrames CLI in a project directory.
 * Never throws on non-zero exit; callers decide based on the returned status.
 */
export function runHyperframes(projectDir, args, options = {}) {
  const bin = findHyperframes();
  const { capture = true, timeout = 0, env = process.env } = options;
  return run(bin, args, { cwd: projectDir, check: false, capture, timeout, env });
}

export function check(projectDir, { logFile = null, capture = true } = {}) {
  const result = runHyperframes(projectDir, ['check', '--json', '--no-cache'], { capture });
  if (logFile) {
    ensureDir(path.dirname(logFile));
    fs.writeFileSync(logFile, result.stdout || '');
    fs.writeFileSync(`${logFile}.stderr`, result.stderr || '');
  }
  const report = parseJsonLoose(result.stdout);
  return { status: result.status, report, stdout: result.stdout || '', stderr: result.stderr || '' };
}

export function snapshot(projectDir, times, outDir, { timeout = 120000 } = {}) {
  ensureDir(outDir);
  const at = times.map((value) => Number(value.toFixed(3))).join(',');
  const args = ['snapshot', '--no-end', '--at', at, '--out', outDir, '--json'];
  const result = runHyperframes(projectDir, args, { timeout });
  const parsed = parseJsonLoose(result.stdout);
  let files = [];
  if (parsed) {
    const candidates = parsed.files || parsed.images || parsed.snapshots || parsed.stills || parsed.frames;
    if (Array.isArray(candidates)) {
      files = candidates
        .map((entry) => (typeof entry === 'string' ? entry : entry.path || entry.file || entry.output))
        .filter(Boolean)
        .map((file) => (path.isAbsolute(file) ? file : path.resolve(projectDir, file)))
        .filter((file) => fs.existsSync(file));
    }
  }
  if (!files.length && fs.existsSync(outDir)) {
    files = fs
      .readdirSync(outDir)
      .filter((name) => /\.(png|jpg|jpeg|webp)$/i.test(name))
      .sort()
      .map((name) => path.join(outDir, name));
  }
  return { status: result.status, files, stdout: result.stdout || '', stderr: result.stderr || '', json: parsed };
}

export function render(projectDir, quality, outFile, { logFile = null, timeout = 0 } = {}) {
  ensureDir(path.dirname(outFile));
  const args = ['render', '--quality', quality, '-o', outFile];
  const started = Date.now();
  const result = runHyperframes(projectDir, args, { timeout });
  const elapsedSeconds = Math.round((Date.now() - started) / 100) / 10;
  if (logFile) {
    ensureDir(path.dirname(logFile));
    fs.writeFileSync(logFile, `$ hyperframes ${args.join(' ')}\n\n${result.stdout || ''}\n\n[stderr]\n${result.stderr || ''}`);
  }
  return {
    status: result.status,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
    elapsedSeconds,
    output: outFile,
    command: `hyperframes ${args.join(' ')}`,
    logFile: logFile ? rel(logFile) : null,
  };
}

export function ensureRenderedFile(file, expectedDuration) {
  if (!fs.existsSync(file) || fs.statSync(file).size === 0) {
    throw new WorkshopError(`渲染没有产出有效文件：${file}`);
  }
  return file;
}
