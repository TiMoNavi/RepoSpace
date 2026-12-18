import { buildCaptionGroups } from './captions.mjs';
import { resolveDimensions } from './project.mjs';
import { WorkshopError, round } from './util.mjs';

export function frameCeil(seconds, fps) {
  return Math.ceil(seconds * fps - 1e-6) / fps;
}

/**
 * Turn measured TTS durations into the full timeline: scene windows, absolute
 * line windows, word timings and caption groups. Pure function (no I/O) so it
 * can be unit-tested.
 */
export function buildTiming({ project, script, scriptHash, tts, selection, storyboard = {} }) {
  const settings = project.audio;
  const fps = project.fps;
  const dims = resolveDimensions(project.aspect);
  const ttsById = new Map((tts.lines || []).map((line) => [line.id, line]));
  const scenes = [];
  const allLines = [];
  let cursorBoundary = 0;
  let total = 0;

  script.scenes.forEach((scene, sceneIndex) => {
    const isLastScene = sceneIndex === script.scenes.length - 1;
    const start = round(cursorBoundary, 3);
    let cursor = start + (sceneIndex === 0 ? settings.leadIn : settings.sceneLead);
    const lines = [];
    scene.lines.forEach((line, lineIndex) => {
      const result = ttsById.get(line.id);
      if (!result) throw new WorkshopError(`TTS 结果缺少台词：${line.id}（请重新运行 pnpm video:voice ${project.slug}）`);
      const duration = Number(result.duration);
      if (!Number.isFinite(duration) || duration <= 0) {
        throw new WorkshopError(`台词 ${line.id} 的配音时长无效：${result.duration}`);
      }
      const lineStart = round(cursor, 3);
      const lineEnd = round(lineStart + duration, 3);
      const entry = {
        id: line.id,
        sceneId: scene.id,
        index: line.index,
        text: line.text,
        audio: result.file,
        duration: round(duration, 3),
        start: lineStart,
        end: lineEnd,
        ...(line.pauseAfter != null ? { pauseAfter: line.pauseAfter } : {}),
        words: (result.words || []).map((word) => ({
          text: word.text,
          start: round(Number(word.start), 3),
          end: round(Number(word.end), 3),
        })),
      };
      lines.push(entry);
      allLines.push(entry);
      // A {{停顿 X}} directive replaces the normal line gap after this line.
      const gap = lineIndex < scene.lines.length - 1 ? line.pauseAfter ?? settings.lineGap : 0;
      cursor = lineEnd + gap;
    });
    const lastLineEnd = lines[lines.length - 1].end;
    if (!isLastScene) {
      cursorBoundary = round(lastLineEnd + settings.sceneGap, 3);
    } else {
      const raw = round(lastLineEnd + settings.tail, 3);
      total = round(frameCeil(raw, fps), 3);
    }
    const end = isLastScene ? total : cursorBoundary;
    const board = storyboard[scene.id] || {};
    scenes.push({
      id: scene.id,
      index: sceneIndex,
      title: board.title || scene.title || `场景 ${sceneIndex + 1}`,
      style: board.style || null,
      keywords: board.keywords || [],
      visual: board.visual || '',
      motion: board.motion || '',
      sfx: board.sfx || '',
      start,
      end,
      duration: round(end - start, 3),
      lines,
    });
  });

  if (!total) throw new WorkshopError('无法计算视频总时长：没有台词');

  for (let index = 1; index < scenes.length; index += 1) {
    if (Math.abs(scenes[index].start - scenes[index - 1].end) > 0.002) {
      throw new WorkshopError(`场景时间不连续：${scenes[index - 1].id} 与 ${scenes[index].id}`);
    }
  }

  const captions = buildCaptionGroups(allLines, { maxWidth: project.captions.maxWidth ?? 14 });

  return {
    version: 1,
    slug: project.slug,
    title: project.title || script.title || project.slug,
    language: project.language,
    aspect: project.aspect,
    width: dims.width,
    height: dims.height,
    fps,
    duration: total,
    frames: Math.round(total * fps),
    scriptHash,
    voice: selection,
    settings: { ...settings },
    captionsMaxWidth: project.captions.maxWidth ?? 14,
    scenes,
    lines: allLines,
    captions,
    counts: {
      scenes: scenes.length,
      lines: allLines.length,
      captions: captions.length,
      words: allLines.reduce((sum, line) => sum + line.words.length, 0),
    },
  };
}
