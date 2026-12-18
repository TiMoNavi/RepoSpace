import { FONT_SANS } from './theme.mjs';
import { round } from './util.mjs';

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Build the captions sub-composition (compositions/captions.html).
 * Groups are written as static .clip elements so they stay editable, and GSAP
 * drives the fade in/out; timing comes straight from timing.json.
 */
export function buildCaptionsHtml({ timing, captionTheme, width, height }) {
  const portrait = height > width;
  const bottom = portrait ? 672 : 84;
  const fontSize = portrait ? 42 : width === height ? 48 : 52;
  const groups = timing.captions || [];
  const items = groups
    .map((caption) => {
      const duration = round(Math.max(0.2, caption.end - caption.start), 3);
      return `<div class="cap clip" id="${caption.id}" data-start="${caption.start}" data-duration="${duration}"><span class="cap-text">${esc(caption.text)}</span></div>`;
    })
    .join('\n    ');

  const capSpan = portrait ? 'left: 130px; right: 300px; padding: 0;' : 'left: 0; right: 0; padding: 0 7%;';
  const capPadding = portrait ? '8px 18px 10px' : '10px 28px 12px';
  const css = `
#root { position: absolute; inset: 0; pointer-events: none; font-family: ${FONT_SANS}; }
.cap { position: absolute; ${capSpan} bottom: ${bottom}px; display: flex; justify-content: center; align-items: flex-end; box-sizing: border-box; }
.cap-text { display: inline-block; max-width: 100%; box-sizing: border-box; padding: ${capPadding}; border-radius: 16px; background: ${captionTheme.background}; color: ${captionTheme.color}; border: 1px solid ${captionTheme.border}; border-bottom: 4px solid ${captionTheme.accent}; box-shadow: 0 14px 40px rgba(0, 0, 0, 0.32); font-family: ${FONT_SANS}; font-weight: 700; font-size: ${fontSize}px; line-height: 1.34; letter-spacing: 0.01em; text-align: center; white-space: pre-wrap; overflow-wrap: anywhere; }
`;

  const timelineItems = groups
    .map((caption) => {
      const duration = round(Math.max(0.2, caption.end - caption.start), 3);
      return `{ sel: "#${caption.id}", start: ${caption.start}, end: ${round(caption.start + duration, 3)} }`;
    })
    .join(',\n    ');

  const script = `
    var groups = [
    ${timelineItems}
    ];
    groups.forEach(function (g) {
      tl.set(g.sel, { visibility: "visible" }, g.start);
      tl.fromTo(g.sel + " .cap-text", { y: 12 }, { y: 0, duration: 0.18, ease: "power2.out" }, g.start);
      tl.set(g.sel, { visibility: "hidden" }, g.end);
    });
`;

  return `<template>
<style>
#root {
  position: absolute;
  inset: 0;
  overflow: hidden;
}
${css}
</style>
<div id="root" data-composition-id="captions" data-width="${width}" data-height="${height}" data-layout-allow-caption-zone>
    ${items}
</div>
<script>
(function () {
  window.__timelines = window.__timelines || {};
  var tl = gsap.timeline({ paused: true });
${script}
  window.__timelines["captions"] = tl;
})();
</script>
</template>
`;
}
