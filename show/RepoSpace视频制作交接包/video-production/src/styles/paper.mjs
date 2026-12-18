import { displayWidth } from '../pipeline/captions.mjs';
import {
  FONT_MONO,
  FONT_SANS,
  FONT_SERIF,
  cappedTime,
  esc,
  hexToRgba,
  localStart,
  pad2,
  round,
  sceneRoot,
  wrapScene,
  wrapTitle,
} from './shared.mjs';

/** Editorial paper scene: warm paper, serif title, hand-drawn underline, notes list. */
export function buildPaperScene(ctx) {
  const { scene, project, timing, theme, width: W, height: H, fps } = ctx;
  const id = scene.id;
  const duration = scene.duration;
  const portrait = H > W;
  const square = H === W;
  const safeX = portrait ? 130 : Math.round(W * 0.1);
  const safeY = Math.round(H * 0.1);
  const top = portrait ? 300 : square ? Math.round(H * 0.15) : Math.round(H * 0.17);
  const landscape = !portrait && !square;
  const leftWidth = landscape ? Math.round(W * 0.5) : portrait ? 640 : W - safeX * 2;
  const baseSize = portrait ? 92 : landscape ? 118 : 110;
  const maxChars = landscape ? 7 : portrait ? 7 : 8;
  const titleLines = wrapTitle(scene.title, maxChars);
  const maxLineWidth = Math.max(1, ...titleLines.map((line) => displayWidth(line)));
  const titleSize = Math.max(62, Math.min(baseSize, Math.floor(leftWidth / maxLineWidth)));
  const lineTimes = scene.lines.map((line) => localStart(scene, line));
  const sceneFrames = Math.round(duration * fps);
  const sceneCount = timing.counts.scenes;
  const keywords = (scene.keywords || []).slice(0, 5);
  const items = keywords.length
    ? keywords
    : [
        `${scene.lines.length} 段口播`,
        `${round(duration, 1)} 秒`,
        `${sceneFrames} 帧画面`,
        `第 ${pad2(scene.index + 1)} 幕`,
      ];
  const itemFont = items.length > 4 ? 28 : 31;
  const underlineWidth = Math.max(180, Math.min(leftWidth, Math.round(titleSize * maxLineWidth * 0.92)));
  const underlinePath = `M 6 14 Q ${round(underlineWidth * 0.22, 1)} 3 ${round(underlineWidth * 0.42, 1)} 12 T ${round(underlineWidth * 0.78, 1)} 11 T ${round(underlineWidth - 8, 1)} 8`;

  const css = `
#root { background: ${theme.bg}; color: ${theme.ink}; font-family: ${FONT_SANS}; }
.p-paper { position: absolute; inset: 0; z-index: 0; background:
  radial-gradient(90% 70% at 78% 10%, ${hexToRgba('#FFFFFF', 0.55)}, transparent 62%),
  radial-gradient(70% 60% at 8% 100%, ${hexToRgba(theme.accent2, 0.08)}, transparent 60%),
  ${theme.bg}; }
.p-grain { position: absolute; inset: 0; z-index: 0; background-image:
  repeating-linear-gradient(0deg, ${hexToRgba(theme.ink, 0.028)} 0 1px, transparent 1px 4px),
  repeating-linear-gradient(90deg, ${hexToRgba(theme.ink, 0.02)} 0 1px, transparent 1px 5px); opacity: 0.8; }
.p-page { position: absolute; z-index: 0; right: ${safeX - 10}px; bottom: ${portrait ? 760 : 150}px; font-family: ${FONT_SERIF}; font-weight: 700; font-size: ${portrait ? 300 : 420}px; line-height: 0.8; color: ${hexToRgba(theme.ink, 0.055)}; }
.p-quote { position: absolute; z-index: 0; left: ${safeX - 12}px; top: ${top - 86}px; font-family: ${FONT_SERIF}; font-weight: 700; font-size: 220px; line-height: 1; color: ${hexToRgba(theme.accent, 0.12)}; }
.p-copy { position: absolute; z-index: 2; left: ${safeX}px; top: ${top}px; width: ${leftWidth}px; }
.p-eyebrow { display: flex; align-items: center; gap: 14px; font-family: ${FONT_MONO}; font-size: 28px; letter-spacing: 3px; text-transform: uppercase; color: ${theme.muted}; }
.p-eyebrow .square { display: block; width: 14px; height: 14px; background: ${theme.accent}; }
.p-title { margin: 28px 0 0; font-family: ${FONT_SERIF}; font-weight: 700; font-size: ${titleSize}px; line-height: 1.14; letter-spacing: 0.005em; color: ${theme.ink}; }
.p-line { display: block; overflow: hidden; padding: 0.04em 0; }
.p-line-in { display: inline-block; }
.p-underline { display: block; margin-top: 18px; overflow: visible; }
.p-underline path { fill: none; stroke: ${theme.accent}; stroke-width: 6; stroke-linecap: round; stroke-dasharray: 1500; stroke-dashoffset: 1500; }
.p-notes { position: absolute; z-index: 2; }
.p-notes-head { font-family: ${FONT_MONO}; font-size: 28px; letter-spacing: 2px; text-transform: uppercase; color: ${theme.muted}; padding-bottom: 14px; border-bottom: 2px solid ${theme.ink}; }
.p-item { display: flex; align-items: baseline; gap: 18px; padding: 18px 0 16px; border-bottom: 1px solid ${theme.border}; }
.p-num { flex: none; font-family: ${FONT_MONO}; font-size: 28px; font-weight: 700; letter-spacing: 1px; color: ${theme.accent}; }
.p-text { font-family: ${FONT_SANS}; font-weight: 600; font-size: ${itemFont}px; line-height: 1.35; color: ${theme.ink}; overflow-wrap: anywhere; }
`;

  const notesLeft = landscape ? Math.round(W * 0.64) : safeX;
  const notesTop = landscape
    ? round(H * 0.34)
    : round(top + 34 + 28 + Math.ceil(titleLines.length * titleSize * 1.14) + 18 + 26 + 46);
  const notesWidth = landscape ? W - Math.round(W * 0.64) - safeX : leftWidth;
  const notesMarkup = `<div class="p-notes" id="${id}-notes" style="left:${notesLeft}px; top:${notesTop}px; width:${notesWidth}px;">
      <div class="p-notes-head" id="${id}-notes-head">${keywords.length ? 'Key Notes' : 'This Scene'}</div>
      ${items
        .map(
          (item, index) =>
            `<div class="p-item" id="${id}-item-${index}"><span class="p-num">${pad2(index + 1)}</span><span class="p-text">${esc(item)}</span></div>`,
        )
        .join('\n      ')}
    </div>`;

  const body = `${sceneRoot({ id, width: W, height: H })}
  <div class="p-paper" data-layout-ignore></div>
  <div class="p-grain" data-layout-ignore></div>
  <div class="p-quote" data-layout-ignore>“</div>
  <div class="p-page" data-layout-ignore>${pad2(scene.index + 1)}</div>
  <div class="p-copy" id="${id}-copy">
    <div class="p-eyebrow" id="${id}-eyebrow"><span class="square"></span><span>Field Notes — ${pad2(scene.index + 1)} / ${pad2(sceneCount)}</span></div>
    <h1 class="p-title" id="${id}-title">
      ${titleLines.map((line, index) => `<span class="p-line" data-layout-allow-overflow><span class="p-line-in" id="${id}-title-${index}">${esc(line)}</span></span>`).join('\n      ')}
    </h1>
    <svg class="p-underline" id="${id}-underline" width="${underlineWidth}" height="26" viewBox="0 0 ${underlineWidth} 26" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path id="${id}-underline-path" d="${underlinePath}" />
    </svg>
  </div>
  ${notesMarkup}
</div>`;

  const itemTimes = items.map((_, index) => {
    if (index < lineTimes.length) return lineTimes[index];
    const first = lineTimes[0] ?? 0.4;
    const last = Math.max(first + 0.7, duration - 2.3);
    return first + ((last - first) * index) / Math.max(1, items.length - 1);
  });

  const script = `
    var d = ${duration};
    tl.fromTo("#${id}-eyebrow", { opacity: 0, x: -14 }, { opacity: 1, x: 0, duration: 0.5, ease: "power2.out" }, 0.05);
    ${titleLines
      .map(
        (_, index) =>
          `tl.fromTo("#${id}-title-${index}", { yPercent: 64, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.72, ease: "power3.out" }, ${round(0.12 + index * 0.09, 2)});`,
      )
      .join('\n    ')}
    tl.fromTo("#${id}-underline-path", { strokeDashoffset: 1500 }, { strokeDashoffset: 0, duration: 0.85, ease: "power2.inOut" }, 0.52);
    tl.fromTo("#${id}-notes-head", { opacity: 0 }, { opacity: 1, duration: 0.5, ease: "power1.out" }, 0.4);
    ${itemTimes
      .map(
        (time, index) =>
          `tl.fromTo("#${id}-item-${index}", { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.45, ease: "power2.out" }, ${cappedTime(time - 0.02, duration, 0.5)});`,
      )
      .join('\n    ')}
`;

  return wrapScene({ id, css, body, script });
}
