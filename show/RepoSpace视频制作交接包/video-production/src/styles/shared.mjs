import { FONT_MONO, FONT_SANS, FONT_SERIF, hexToRgba } from '../pipeline/theme.mjs';
import { displayWidth } from '../pipeline/captions.mjs';

export { FONT_MONO, FONT_SANS, FONT_SERIF, hexToRgba };

export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function hashString(text) {
  let hash = 2166136261;
  const input = String(text);
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function seededRandom(seed) {
  let state = (Number(seed) >>> 0) || 1;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function pad2(value) {
  return String(value).padStart(2, '0');
}

export function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** Split a title into balanced display lines for the given width budget. */
export function wrapTitle(title, maxChars) {
  const text = String(title ?? '').trim();
  if (!text) return [''];
  if (displayWidth(text) <= maxChars) return [text];
  const lines = [];
  let rest = text;
  let guard = 0;
  while (displayWidth(rest) > maxChars && guard < 4) {
    guard += 1;
    const chars = [...rest];
    const total = displayWidth(rest);
    const count = Math.ceil(total / maxChars);
    const target = total / count;
    let width = 0;
    let cut = 0;
    let separatorCut = 0;
    for (let index = 0; index < chars.length - 1; index += 1) {
      width += displayWidth(chars[index]);
      if (!cut && width > target) cut = index + 1;
      if (/[，,。、；;：:！？!?·]/.test(chars[index]) && width <= maxChars) separatorCut = index + 1;
      if (width > maxChars) break;
    }
    if (!cut) cut = Math.min(chars.length - 1, Math.floor(chars.length / 2));
    if (separatorCut && separatorCut >= Math.max(1, cut - 2) && separatorCut <= maxChars) cut = separatorCut;
    lines.push(chars.slice(0, cut).join('').trim());
    rest = chars.slice(cut).join('').trim();
  }
  if (rest) lines.push(rest);
  return lines.slice(0, 4);
}

export function localStart(scene, line) {
  return round(Math.max(0, line.start - scene.start), 3);
}

export function wrapScene({ id, css, body, script }) {
  return `<template>
<style>
#root {
  position: absolute;
  inset: 0;
  overflow: hidden;
}
html, body { margin: 0; padding: 0; }
${css}
</style>
${body}
<script>
(function () {
  window.__timelines = window.__timelines || {};
  var tl = gsap.timeline({ paused: true });
${script}
  window.__timelines[${JSON.stringify(id)}] = tl;
})();
</script>
</template>
`;
}

export function sceneRoot({ id, width, height, className = '' }) {
  const klass = className ? ` class="${className}"` : '';
  return `<div id="root"${klass} data-composition-id="${esc(id)}" data-width="${width}" data-height="${height}">`;
}

/** Build a deterministic SVG HUD (circles, ticks, sweep) for dark-tech scenes. */
export function hudSvg({ id, theme, size = 520, centerText = '', label = 'FRAME SYNC' }) {
  const c = size / 2;
  const rOuter = size * 0.47;
  const rMid = size * 0.37;
  const rInner = size * 0.27;
  const ticks = [];
  for (let index = 0; index < 60; index += 1) {
    const angle = (index / 60) * Math.PI * 2;
    const long = index % 5 === 0;
    const r1 = rOuter + 6;
    const r2 = rOuter + (long ? 26 : 14);
    ticks.push(
      `<line x1="${round(c + Math.sin(angle) * r1, 1)}" y1="${round(c - Math.cos(angle) * r1, 1)}" x2="${round(c + Math.sin(angle) * r2, 1)}" y2="${round(c - Math.cos(angle) * r2, 1)}" stroke="${hexToRgba(theme.ink, long ? 0.42 : 0.2)}" stroke-width="${long ? 2 : 1.2}" />`,
    );
  }
  return `<svg class="dt-hud-svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <radialGradient id="${id}-hud-bg" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${hexToRgba(theme.accent, 0.16)}" />
      <stop offset="62%" stop-color="${hexToRgba(theme.bg, 0.2)}" />
      <stop offset="100%" stop-color="${hexToRgba(theme.bg, 0)}" />
    </radialGradient>
  </defs>
  <circle cx="${c}" cy="${c}" r="${rOuter + 34}" fill="url(#${id}-hud-bg)" />
  <g id="${id}-ring-outer" style="transform-origin:${c}px ${c}px">
    <circle cx="${c}" cy="${c}" r="${rOuter}" fill="none" stroke="${hexToRgba(theme.ink, 0.22)}" stroke-width="1.5" />
    ${ticks.join('\n')}
  </g>
  <g id="${id}-ring-sweep" style="transform-origin:${c}px ${c}px">
    <line x1="${c}" y1="${c}" x2="${c}" y2="${round(c - rMid - 34, 1)}" stroke="${hexToRgba(theme.accent2, 0.75)}" stroke-width="2" />
    <circle cx="${c}" cy="${round(c - rMid - 34, 1)}" r="5" fill="${theme.accent2}" />
  </g>
  <circle cx="${c}" cy="${c}" r="${rMid}" fill="none" stroke="${hexToRgba(theme.accent, 0.55)}" stroke-width="1.5" stroke-dasharray="10 16" />
  <circle cx="${c}" cy="${c}" r="${rInner}" fill="${hexToRgba(theme.bg, 0.64)}" stroke="${hexToRgba(theme.ink, 0.28)}" stroke-width="1.2" />
  <line x1="${c - rMid}" y1="${c}" x2="${c + rMid}" y2="${c}" stroke="${hexToRgba(theme.ink, 0.12)}" stroke-width="1" />
  <line x1="${c}" y1="${c - rMid}" x2="${c}" y2="${c + rMid}" stroke="${hexToRgba(theme.ink, 0.12)}" stroke-width="1" />
  <text x="${c}" y="${c + 6}" text-anchor="middle" font-family='${FONT_MONO}' font-size="${Math.round(size * 0.2)}" font-weight="700" fill="${hexToRgba(theme.ink, 0.92)}">${esc(centerText)}</text>
  <text x="${c}" y="${round(c + rInner * 0.48, 1)}" text-anchor="middle" font-family='${FONT_MONO}' font-size="${Math.round(size * 0.035)}" letter-spacing="3" fill="${hexToRgba(theme.ink, 0.46)}">${esc(label)}</text>
  <text x="${c}" y="${round(c - rInner * 0.5, 1)}" text-anchor="middle" font-family='${FONT_MONO}' font-size="${Math.round(size * 0.035)}" letter-spacing="2" fill="${hexToRgba(theme.accent2, 0.8)}">LIVE RENDER</text>
</svg>`;
}

/** Render keyword chips or a beat-pips row (one mark per narration line). */
export function keywordChips({ prefix, keywords, theme, fontSize = 34, beatCount = 0 }) {
  if (keywords && keywords.length) {
    return keywords
      .map(
        (keyword, index) =>
          `<span class="chip" id="${prefix}-chip-${index}"><i class="chip-dot" style="background:${index % 2 === 0 ? theme.accent : theme.accent2}"></i><span>${esc(keyword)}</span></span>`,
      )
      .join('');
  }
  const count = Math.max(1, beatCount);
  return Array.from({ length: count }, (_, index) => `<span class="pip" id="${prefix}-pip-${index}"></span>`).join('');
}

export function cappedTime(value, duration, margin = 0.15) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return round(Math.max(0, Math.min(number, Math.max(0, duration - margin))), 3);
}
