import { WorkshopError, round } from './util.mjs';

const PUNCTUATION = '，,。．.!！?？；;：:、…';
const PUNCTUATION_RE = new RegExp(`[${PUNCTUATION}]`);

/** Width in full-width character units: CJK = 1, Latin/ASCII = 0.55. */
export function displayWidth(text) {
  let width = 0;
  for (const char of String(text)) {
    width += /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFF60\uFFE0-\uFFE6\u3000-\u303F]/.test(char) ? 1 : 0.55;
  }
  return width;
}

function isWide(char) {
  return /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFF60\uFFE0-\uFFE6\u3000-\u303F]/.test(char);
}

function splitByWidth(text, start, end, maxWidth) {
  const pieces = [];
  let cursor = start;
  while (cursor < end) {
    let width = 0;
    let index = cursor;
    let lastBreak = -1;
    while (index < end) {
      const char = text[index];
      const charWidth = isWide(char) ? 1 : 0.55;
      if (width + charWidth > maxWidth + 0.001 && index > cursor) break;
      width += charWidth;
      if (/\s/.test(char)) lastBreak = index;
      index += 1;
    }
    if (index >= end) {
      pieces.push({ start: cursor, end });
      break;
    }
    let cut = index;
    if (lastBreak > cursor) cut = lastBreak + 1;
    pieces.push({ start: cursor, end: cut });
    cursor = cut;
  }
  return pieces;
}

function splitClauses(text) {
  const clauses = [];
  const regex = new RegExp(`[^${PUNCTUATION}\\s][^${PUNCTUATION}]*[${PUNCTUATION}]*`, 'g');
  let match;
  while ((match = regex.exec(text)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    // Trim trailing whitespace from the clause (keep indices accurate).
    let trimmedEnd = end;
    while (trimmedEnd > start && /\s/.test(text[trimmedEnd - 1])) trimmedEnd -= 1;
    if (trimmedEnd > start) clauses.push({ start, end: trimmedEnd });
  }
  return clauses;
}

/**
 * Split a narration line into caption-sized chunks, returning character ranges
 * into the original text so timings can be derived from word boundaries.
 */
export function chunkTextWithRanges(text, maxWidth = 14) {
  const clauses = splitClauses(text);
  if (!clauses.length) return [{ text: text.trim(), start: 0, end: text.length }];

  const pieces = [];
  for (const clause of clauses) {
    const clauseText = text.slice(clause.start, clause.end);
    if (displayWidth(clauseText) > maxWidth) {
      for (const piece of splitByWidth(text, clause.start, clause.end, maxWidth)) {
        let start = piece.start;
        let end = piece.end;
        while (start < end && /\s/.test(text[start])) start += 1;
        while (end > start && /\s/.test(text[end - 1])) end -= 1;
        if (end > start) pieces.push({ start, end });
      }
    } else {
      pieces.push(clause);
    }
  }

  const groups = [];
  for (const piece of pieces) {
    const pieceText = text.slice(piece.start, piece.end);
    if (!pieceText.trim()) continue;
    const last = groups[groups.length - 1];
    if (last) {
      const combined = `${text.slice(last.start, last.end)}${pieceText}`;
      const isOnlyPunctuation = /^[\s，,。．.!！?？；;：:、…]+$/.test(pieceText);
      if (isOnlyPunctuation) {
        last.end = piece.end;
        continue;
      }
      if (displayWidth(combined) <= maxWidth + 0.001) {
        last.end = piece.end;
        continue;
      }
    }
    groups.push({ start: piece.start, end: piece.end });
  }

  return groups
    .map((group) => {
      let start = group.start;
      let end = group.end;
      while (start < end && /\s/.test(text[start])) start += 1;
      while (end > start && /\s/.test(text[end - 1])) end -= 1;
      return { text: text.slice(start, end), start, end };
    })
    .filter((group) => group.text.length > 0);
}

/**
 * Map each character of the line to a start/end time (relative to the line),
 * using TTS word boundaries when available.
 */
export function buildCharTimings(text, words) {
  const times = new Array(text.length).fill(null);
  let cursor = 0;
  for (const word of words || []) {
    const token = String(word.text ?? '');
    if (!token) continue;
    let found = text.indexOf(token, cursor);
    if (found === -1) found = text.indexOf(token.trim(), cursor);
    if (found === -1) continue;
    for (let offset = 0; offset < token.length; offset += 1) {
      const index = found + offset;
      if (index < text.length) times[index] = { start: word.start, end: word.end };
    }
    cursor = found + token.length;
  }
  return times;
}

function chunkTiming(text, chunk, charTimes, duration) {
  let start = null;
  let end = null;
  for (let index = chunk.start; index < chunk.end; index += 1) {
    const time = charTimes[index];
    if (!time) continue;
    if (start === null || time.start < start) start = time.start;
    if (end === null || time.end > end) end = time.end;
  }
  if (start === null || end === null || end <= start) {
    const ratioStart = chunk.start / Math.max(1, text.length);
    const ratioEnd = chunk.end / Math.max(1, text.length);
    start = duration * ratioStart;
    end = duration * ratioEnd;
  }
  return { start, end };
}

/**
 * Build caption groups for all lines. Each line is { id, sceneId, text, start,
 * end, duration, words: [{text,start,end}] } with word times relative to the
 * line audio start and start/end absolute on the video timeline.
 */
export function buildCaptionGroups(lines, options = {}) {
  const maxWidth = options.maxWidth ?? 14;
  if (!Array.isArray(lines)) throw new WorkshopError('buildCaptionGroups 需要 lines 数组');
  const captions = [];
  for (const line of lines) {
    const chunks = chunkTextWithRanges(line.text, maxWidth);
    if (!chunks.length) continue;
    const charTimes = buildCharTimings(line.text, line.words);
    const lineGroups = [];
    for (const chunk of chunks) {
      let local = chunkTiming(line.text, chunk, charTimes, line.duration ?? line.end - line.start);
      local = {
        start: Math.max(0, Math.min(local.start, line.duration ?? local.end)),
        end: Math.max(0, Math.min(local.end, line.duration ?? local.end)),
      };
      let start = line.start + local.start;
      let end = line.start + local.end + 0.06;
      start = Math.max(line.start + 0.02, start);
      end = Math.min(line.end, end);
      if (end <= start) end = Math.min(line.end, start + 0.3);
      lineGroups.push({ text: chunk.text, start, end });
    }
    // Enforce minimum duration and no overlap within the line.
    for (let index = 0; index < lineGroups.length; index += 1) {
      const group = lineGroups[index];
      const next = lineGroups[index + 1];
      const limit = next ? next.start - 0.04 : line.end;
      if (group.end < group.start + 0.35) group.end = Math.min(limit, group.start + 0.4);
      if (group.end <= group.start + 0.05) group.end = Math.min(line.end, group.start + 0.12);
      group.start = Math.max(line.start, group.start);
      group.end = Math.min(line.end, Math.max(group.end, group.start + 0.05));
      if (next && next.start < group.end + 0.02) next.start = Math.min(line.end, group.end + 0.02);
    }
    for (const group of lineGroups) {
      if (group.end - group.start < 0.15) continue;
      captions.push({
        index: captions.length,
        id: `cap-${String(captions.length).padStart(3, '0')}`,
        lineId: line.id,
        sceneId: line.sceneId,
        text: group.text,
        start: round(Math.max(0.1, group.start), 3),
        end: round(Math.max(group.start + 0.2, group.end), 3),
      });
    }
  }
  // Safety: never let a group start before the previous one ends.
  for (let index = 1; index < captions.length; index += 1) {
    if (captions[index].start < captions[index - 1].end) {
      captions[index - 1].end = round(captions[index].start, 3);
    }
  }
  return captions;
}

export function srtTimestamp(seconds) {
  const totalMs = Math.round(Math.max(0, seconds) * 1000);
  const ms = totalMs % 1000;
  const totalSeconds = Math.floor(totalMs / 1000);
  const s = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const m = totalMinutes % 60;
  const h = Math.floor(totalMinutes / 60);
  const pad = (value, length) => String(value).padStart(length, '0');
  return `${pad(h, 2)}:${pad(m, 2)}:${pad(s, 2)},${pad(ms, 3)}`;
}

export function toSrt(captions) {
  return captions
    .map((caption, index) => {
      const start = srtTimestamp(caption.start);
      const end = srtTimestamp(Math.max(caption.end, caption.start + 0.2));
      return `${index + 1}\n${start} --> ${end}\n${caption.text}\n`;
    })
    .join('\n');
}
