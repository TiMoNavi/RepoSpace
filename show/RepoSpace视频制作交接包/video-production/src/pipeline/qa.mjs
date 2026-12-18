import fs from 'node:fs';
import path from 'node:path';

import { check, hyperframesVersion, snapshot } from './hyperframes.mjs';
import { loadProject } from './project.mjs';
import {
  FFMPEG,
  FFPROBE,
  ROOT,
  WorkshopError,
  ensureDir,
  exists,
  readJson,
  readText,
  round,
  run,
  writeJson,
} from './util.mjs';

const LOUDNESS_TARGET = -16;
const LOUDNESS_TOLERANCE = 1.0;
const TRUE_PEAK_MAX = -1.4;

export function ffprobeJson(file) {
  const result = run(
    FFPROBE,
    ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file],
    { check: false },
  );
  if (result.status !== 0) {
    throw new WorkshopError(`ffprobe 失败：${path.basename(file)}：${(result.stderr || '').trim().slice(0, 400)}`);
  }
  return JSON.parse(result.stdout);
}

export function probeVideo(file) {
  if (!exists(file)) throw new WorkshopError(`文件不存在：${file}`);
  const data = ffprobeJson(file);
  const video = (data.streams || []).find((stream) => stream.codec_type === 'video');
  const audio = (data.streams || []).find((stream) => stream.codec_type === 'audio');
  if (!video) throw new WorkshopError(`文件里没有视频流：${path.basename(file)}`);
  return {
    file,
    sizeBytes: Number(data.format.size || fs.statSync(file).size),
    duration: Number(data.format.duration),
    bitRate: Number(data.format.bit_rate || 0),
    formatName: data.format.format_name,
    video: {
      codec: video.codec_name,
      width: Number(video.width),
      height: Number(video.height),
      fps: video.r_frame_rate,
      avgFps: video.avg_frame_rate,
      pixFmt: video.pix_fmt,
      nbFrames: Number(video.nb_frames || 0),
    },
    audio: audio
      ? {
          codec: audio.codec_name,
          sampleRate: Number(audio.sample_rate),
          channels: Number(audio.channels),
          bitRate: Number(audio.bit_rate || 0),
        }
      : null,
  };
}

export function probeDuration(file) {
  const data = ffprobeJson(file);
  return Number(data.format.duration);
}

export function parseRate(rate) {
  if (!rate) return 0;
  const [num, den] = String(rate).split('/').map(Number);
  if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return 0;
  return num / den;
}

export function measureLoudness(file) {
  const result = run(
    FFMPEG,
    ['-hide_banner', '-nostats', '-i', file, '-filter_complex', 'ebur128=peak=true', '-f', 'null', '-'],
    { check: false },
  );
  const text = result.stderr || '';
  const summaryAt = text.lastIndexOf('Summary:');
  const summary = summaryAt >= 0 ? text.slice(summaryAt) : text;
  const integrated = /Integrated loudness:\s*\n\s*I:\s*(-?[\d.]+)\s*LUFS/.exec(summary);
  const lra = /Loudness range:\s*\n\s*LRA:\s*(-?[\d.]+)\s*LU/.exec(summary);
  const peak = /True peak:\s*\n\s*Peak:\s*(-?[\d.]+|-inf)\s*dBFS/.exec(summary);
  if (!integrated) {
    throw new WorkshopError(`无法解析响度测量结果：${path.basename(file)}`);
  }
  return {
    integratedLufs: Number(integrated[1]),
    lra: lra ? Number(lra[1]) : null,
    truePeakDbfs: peak && peak[1] !== '-inf' ? Number(peak[1]) : -Infinity,
  };
}

export function qaTimes(timing) {
  const times = [];
  for (const scene of timing.scenes) {
    const first = scene.start + Math.min(2.2, Math.max(0.4, scene.duration * 0.34));
    const second = scene.start + Math.max(0.7, Math.min(scene.duration - 0.35, scene.duration * 0.8));
    for (const time of [first, second]) {
      const value = round(time, 2);
      if (value > 0.15 && value < timing.duration - 0.12) times.push(value);
    }
  }
  if (times.length < 2) times.push(round(timing.duration * 0.5, 2));
  return [...new Set(times)].sort((a, b) => a - b).slice(0, 16);
}

export function extractFrames(videoFile, times, outDir, prefix = 'frame') {
  ensureDir(outDir);
  for (const name of fs.readdirSync(outDir)) {
    if (name.startsWith(`${prefix}-`) && name.endsWith('.png')) fs.rmSync(path.join(outDir, name), { force: true });
  }
  const files = [];
  times.forEach((time, index) => {
    const file = path.join(outDir, `${prefix}-${String(index + 1).padStart(2, '0')}-${Number(time).toFixed(2)}s.png`);
    const result = run(
      FFMPEG,
      ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(time), '-i', videoFile, '-frames:v', '1', '-compression_level', '4', file],
      { check: false },
    );
    if (result.status === 0 && exists(file)) files.push({ time, file });
  });
  return files;
}

export function makeContactSheet(frames, outFile, { cols = 3 } = {}) {
  if (!frames.length) return null;
  const dir = path.join(ROOT, 'TEMP', '.qa-sheet-src');
  fs.rmSync(dir, { recursive: true, force: true });
  ensureDir(dir);
  frames.forEach((frame, index) => {
    fs.copyFileSync(frame.file || frame, path.join(dir, `${String(index + 1).padStart(2, '0')}.png`));
  });
  const rows = Math.ceil(frames.length / cols);
  const result = run(
    FFMPEG,
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-framerate',
      '1',
      '-start_number',
      '1',
      '-i',
      path.join(dir, '%02d.png'),
      '-vf',
      `scale=480:-2,tile=${cols}x${rows}:padding=10:margin=10:color=0x101010`,
      '-frames:v',
      '1',
      outFile,
    ],
    { check: false },
  );
  fs.rmSync(dir, { recursive: true, force: true });
  return result.status === 0 && exists(outFile) ? outFile : null;
}

export function collectFindings(report) {
  const sections = ['lint', 'runtime', 'layout', 'motion', 'contrast', 'craft', 'audio'];
  const findings = [];
  for (const section of sections) {
    const block = report?.[section];
    if (!block || !Array.isArray(block.findings)) continue;
    for (const finding of block.findings) {
      findings.push({
        section,
        severity: finding.severity || 'info',
        code: finding.code || finding.rule || '',
        message: finding.message || '',
        selector: finding.selector || '',
        fix: finding.fix || finding.suggestion || '',
      });
    }
  }
  const errors = findings.filter((finding) => finding.severity === 'error');
  const warnings = findings.filter((finding) => finding.severity === 'warning');
  return { findings, errors, warnings };
}

function audioSyncReport({ project, paths, timing }) {
  const issues = [];
  const linesById = new Map(timing.lines.map((line) => [line.id, line]));
  let probed = 0;
  for (const line of timing.lines) {
    const file = path.resolve(paths.dir, line.audio);
    if (!exists(file)) {
      issues.push(`缺少配音文件：${line.audio}`);
      continue;
    }
    try {
      const duration = probeDuration(file);
      probed += 1;
      if (Math.abs(duration - line.duration) > 0.15) {
        issues.push(`${line.id} 的配音时长与 timing 不一致（实测 ${duration.toFixed(3)}s / timing ${line.duration}s）`);
      }
    } catch (error) {
      issues.push(`${line.id} 配音无法探针：${error.message}`);
    }
    for (const word of line.words || []) {
      if (!Number.isFinite(word.start) || !Number.isFinite(word.end) || word.end < word.start - 0.001) {
        issues.push(`${line.id} 词边界异常：${JSON.stringify(word)}`);
        break;
      }
      if (word.end > line.duration + 0.05) {
        issues.push(`${line.id} 词边界超过配音时长：${word.text}`);
        break;
      }
    }
  }
  for (const caption of timing.captions || []) {
    const line = linesById.get(caption.lineId);
    if (!line) {
      issues.push(`字幕 ${caption.id} 找不到所属台词 ${caption.lineId}`);
      continue;
    }
    if (caption.start < line.start - 0.02) issues.push(`字幕 ${caption.id} 早于台词开始`);
    if (caption.end > line.end + 0.08) issues.push(`字幕 ${caption.id} 晚于台词结束`);
    if (caption.end <= caption.start) issues.push(`字幕 ${caption.id} 时长无效`);
  }
  for (let index = 1; index < timing.scenes.length; index += 1) {
    if (Math.abs(timing.scenes[index].start - timing.scenes[index - 1].end) > 0.002) {
      issues.push(`场景 ${timing.scenes[index - 1].id} 与 ${timing.scenes[index].id} 时间不连续`);
    }
  }
  if (exists(paths.indexHtml)) {
    const html = readText(paths.indexHtml);
    const match = /id="root"[\s\S]{0,400}?data-duration="([\d.]+)"/.exec(html);
    if (!match) issues.push('index.html 缺少根合成的 data-duration');
    else if (Math.abs(Number(match[1]) - timing.duration) > 0.002) {
      issues.push(`index.html 根时长 ${match[1]} 与 timing ${timing.duration} 不一致`);
    }
  } else {
    issues.push('index.html 不存在（先运行 video:compose）');
  }
  const manifestPath = path.join(paths.voiceDir, 'manifest.json');
  if (!exists(manifestPath)) issues.push('缺少 assets/voice/manifest.json');
  return {
    ok: issues.length === 0,
    issues,
    stats: {
      lines: timing.lines.length,
      scenes: timing.scenes.length,
      captions: (timing.captions || []).length,
      voiceFilesProbed: probed,
      manifest: exists(manifestPath),
    },
  };
}

export function runQa(slug, { final = false } = {}) {
  const { project, paths } = loadProject(slug);
  if (!exists(paths.timingFile)) throw new WorkshopError(`缺少 timing.json，先运行 pnpm video:voice ${slug}`);
  const timing = readJson(paths.timingFile);
  const qaDir = path.join(ROOT, 'TEMP', slug, 'qa');
  ensureDir(qaDir);

  const hf = check(paths.dir, { logFile: path.join(qaDir, 'check.json') });
  const report = hf.report;
  const findings = collectFindings(report);
  const hfOk = Boolean(report && report.ok) && findings.errors.length === 0;
  if (!report) {
    findings.errors.push({ section: 'hyperframes', code: 'check_failed', message: (hf.stderr || hf.stdout || '').slice(0, 500) });
  }

  const times = qaTimes(timing);
  const snapshotDir = path.join(qaDir, 'snapshots');
  const snap = snapshot(paths.dir, times, snapshotDir);
  const sync = audioSyncReport({ project, paths, timing });
  const issues = [...sync.issues];
  if (!hfOk) issues.push('HyperFrames check 未通过（见 findings）');

  const result = {
    slug,
    final: Boolean(final),
    generatedAt: new Date().toISOString(),
    hyperframesVersion: hyperframesVersion(),
    hyperframesCheck: {
      ok: hfOk,
      status: hf.status,
      reportOk: report?.ok ?? null,
      errors: findings.errors,
      warnings: findings.warnings,
      reportFile: 'TEMP/' + slug + '/qa/check.json',
    },
    snapshots: {
      times,
      files: snap.files,
      status: snap.status,
      dir: 'TEMP/' + slug + '/qa/snapshots',
    },
    sync,
    media: null,
    issues,
    ok: hfOk && sync.ok,
  };

  if (final) {
    const outputMp4 = path.join(ROOT, 'output', slug, `${slug}.mp4`);
    const mediaIssues = [];
    if (!exists(outputMp4)) {
      mediaIssues.push(`缺少成片：output/${slug}/${slug}.mp4`);
    } else {
      const probe = probeVideo(outputMp4);
      const expectedFps = timing.fps;
      const fps = parseRate(probe.video.fps);
      if (probe.video.width !== timing.width || probe.video.height !== timing.height) {
        mediaIssues.push(`分辨率 ${probe.video.width}×${probe.video.height} 与项目 ${timing.width}×${timing.height} 不一致`);
      }
      if (Math.abs(fps - expectedFps) > 0.05) mediaIssues.push(`帧率 ${fps} 与项目 ${expectedFps} 不一致`);
      if (Math.abs(probe.duration - timing.duration) > 1.5 / timing.fps + 0.08) {
        mediaIssues.push(`时长 ${probe.duration.toFixed(3)}s 与时间轴 ${timing.duration}s 不一致`);
      }
      if (!probe.audio) mediaIssues.push('成片没有音频流');
      if (probe.video.codec !== 'h264') mediaIssues.push(`视频编码为 ${probe.video.codec}（期望 h264）`);
      const framesDir = path.join(qaDir, 'frames');
      const frames = extractFrames(outputMp4, times, framesDir);
      const sheet = makeContactSheet(frames, path.join(qaDir, 'contact-sheet.png'));
      let loudness = null;
      if (probe.audio) {
        loudness = measureLoudness(outputMp4);
        if (Math.abs(loudness.integratedLufs - LOUDNESS_TARGET) > LOUDNESS_TOLERANCE) {
          mediaIssues.push(`响度 ${loudness.integratedLufs} LUFS 偏离目标 ${LOUDNESS_TARGET} ±${LOUDNESS_TOLERANCE}`);
        }
        if (loudness.truePeakDbfs > TRUE_PEAK_MAX) {
          mediaIssues.push(`真峰值 ${loudness.truePeakDbfs} dBFS 高于 ${TRUE_PEAK_MAX}`);
        }
      }
      result.media = {
        file: 'output/' + slug + '/' + slug + '.mp4',
        probe,
        loudness,
        frames: frames.map((frame) => ({ time: frame.time, file: path.relative(ROOT, frame.file) })),
        contactSheet: sheet ? path.relative(ROOT, sheet) : null,
        target: { integratedLufs: LOUDNESS_TARGET, tolerance: LOUDNESS_TOLERANCE, truePeakMaxDbfs: TRUE_PEAK_MAX },
      };
      result.sync.issues.push(...mediaIssues);
      result.sync.ok = result.sync.issues.length === 0;
      result.issues.push(...mediaIssues);
      result.ok = result.ok && mediaIssues.length === 0;
    }
  }

  result.ok = Boolean(result.ok && issues.length === 0 && (!final || (result.media && result.sync.ok)));
  result.issues = [...new Set(result.issues)];
  writeJson(path.join(qaDir, final ? 'qa-final.json' : 'qa.json'), result);
  return result;
}
