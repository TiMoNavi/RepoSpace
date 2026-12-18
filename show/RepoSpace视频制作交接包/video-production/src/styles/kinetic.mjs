import { displayWidth } from '../pipeline/captions.mjs';
import {
  FONT_MONO,
  FONT_SANS,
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

/** Kinetic typography scene: poster-like, oversized words, stickers, tight motion. */
export function buildKineticScene(ctx) {
  const { scene, project, timing, theme, width: W, height: H, fps } = ctx;
  const id = scene.id;
  const duration = scene.duration;
  const portrait = H > W;
  const square = H === W;
  const safeX = portrait ? 130 : Math.min(Math.round(W * 0.1), 190);
  const top = portrait ? 300 : square ? Math.round(H * 0.15) : Math.round(H * 0.2);
  const copyWidth = portrait ? 640 : square ? W - safeX * 2 : Math.round(W * 0.62);
  const baseSize = portrait ? 96 : square ? 124 : 166;
  const maxChars = Math.max(4, Math.min(9, Math.floor(copyWidth / (baseSize * 0.94))));
  const titleLines = wrapTitle(scene.title, maxChars);
  const maxLineWidth = Math.max(1, ...titleLines.map((line) => displayWidth(line)));
  const titleSize = Math.max(64, Math.min(baseSize, Math.floor(copyWidth / maxLineWidth)));
  const keywords = (scene.keywords || []).slice(0, 6);
  const lineTimes = scene.lines.map((line) => localStart(scene, line));
  const marqueeText = `${project.title || scene.title}  ·  IDEA TO FILM  ·  `;
  const marqueeHeight = portrait ? 54 : 64;
  const sceneCount = timing.counts.scenes;

  const chips = keywords.length
    ? `<div class="k-chips" id="${id}-chips">${keywords
        .map((keyword, index) => `<span class="k-chip" id="${id}-chip-${index}">${esc(keyword)}</span>`)
        .join('')}</div>`
    : `<div class="k-bars" id="${id}-bars">${lineTimes
        .map((_, index) => `<span class="k-bar" id="${id}-bar-${index}"></span>`)
        .join('')}</div>`;

  const css = `
#root { background: ${theme.bg}; color: ${theme.ink}; font-family: ${FONT_SANS}; }
.k-frame { position: absolute; inset: 24px; border: 2px solid ${hexToRgba(theme.ink, 0.16)}; z-index: 0; pointer-events: none; }
.k-marquee { position: absolute; left: 0; right: 0; top: 0; height: ${marqueeHeight}px; background: ${theme.ink}; color: ${theme.bg}; overflow: hidden; z-index: 1; display: flex; align-items: center; }
.k-marquee-track { display: flex; white-space: nowrap; will-change: transform; font-family: ${FONT_MONO}; font-size: ${portrait ? 21 : 24}px; font-weight: 700; letter-spacing: 3px; text-transform: uppercase; }
.k-marquee-track span { padding-right: 48px; }
.k-circle { position: absolute; z-index: 0; border-radius: 50%; background: ${theme.accent}; width: ${portrait ? 300 : 420}px; height: ${portrait ? 300 : 420}px; right: ${portrait ? -110 : -90}px; top: ${portrait ? 110 : 150}px; opacity: 0.96; }
.k-block { position: absolute; z-index: 0; width: ${portrait ? 150 : 210}px; height: ${portrait ? 420 : 560}px; left: -70px; top: ${round(H * 0.58)}px; background: ${theme.accent2}; transform-origin: 50% 50%; }
.k-ghost { position: absolute; z-index: 0; right: ${portrait ? -20 : 20}px; top: ${portrait ? H * 0.46 : H * 0.17}px; font-family: ${FONT_SANS}; font-weight: 900; font-size: ${portrait ? 360 : square ? 360 : 520}px; line-height: 0.8; letter-spacing: -0.05em; color: transparent; -webkit-text-stroke: 3px ${hexToRgba(theme.ink, 0.2)}; }
.k-copy { position: absolute; z-index: 2; left: ${safeX}px; top: ${top}px; width: ${copyWidth}px; }
.k-eyebrow { display: flex; align-items: center; gap: 14px; font-family: ${FONT_MONO}; font-size: 28px; font-weight: 700; letter-spacing: 3px; text-transform: uppercase; color: ${theme.ink}; }
.k-eyebrow .square { display: block; width: 18px; height: 18px; background: ${theme.accent}; }
.k-title { margin: 26px 0 0; font-weight: 900; font-size: ${titleSize}px; line-height: 0.94; letter-spacing: -0.01em; }
.k-line { display: block; overflow: hidden; padding: 0.02em 0; }
.k-line-in { display: inline-block; }
.k-line-accent .k-line-in { color: ${theme.accent2}; }
.k-rule { height: 12px; width: 190px; background: ${theme.ink}; margin-top: 28px; transform-origin: left center; }
.k-chips { display: flex; flex-wrap: wrap; gap: 18px 18px; margin-top: 36px; max-width: 100%; }
.k-chip { display: inline-block; padding: 12px 22px 10px; font-size: ${portrait ? 30 : 34}px; font-weight: 800; line-height: 1; background: ${theme.ink}; color: ${theme.bg}; box-shadow: 8px 8px 0 ${theme.accent2}; white-space: nowrap; }
.k-chips .k-chip:nth-child(even) { background: ${theme.accent}; color: #101010; box-shadow: 8px 8px 0 ${theme.ink}; }
.k-bars { display: flex; align-items: flex-end; gap: 16px; height: 170px; margin-top: 42px; }
.k-bar { display: block; width: ${portrait ? 30 : 36}px; height: 150px; background: ${theme.ink}; transform-origin: center bottom; opacity: 0.28; }
`;

  const ghostElement = `<div class="k-ghost" id="${id}-ghost" data-layout-ignore>${pad2(scene.index + 1)}</div>`;

  const body = `${sceneRoot({ id, width: W, height: H })}
  <div class="k-frame" data-layout-ignore></div>
  <div class="k-marquee" data-layout-ignore><div class="k-marquee-track" id="${id}-marquee">${[0, 1, 2, 3]
    .map(() => `<span>${esc(marqueeText)}</span>`)
    .join('')}</div></div>
  <div class="k-circle" id="${id}-circle" data-layout-ignore></div>
  <div class="k-block" id="${id}-block" data-layout-ignore></div>
  ${ghostElement}
  <div class="k-copy" id="${id}-copy">
    <div class="k-eyebrow" id="${id}-eyebrow"><span class="square"></span><span>${pad2(scene.index + 1)} / ${pad2(sceneCount)} — ${esc(theme.name)}</span></div>
    <h1 class="k-title" id="${id}-title">
      ${titleLines
        .map(
          (line, index) =>
            `<span class="k-line${index === titleLines.length - 1 && titleLines.length > 1 ? ' k-line-accent' : ''}" data-layout-allow-overflow><span class="k-line-in" id="${id}-title-${index}">${esc(line)}</span></span>`,
        )
        .join('\n      ')}
    </h1>
    <div class="k-rule" id="${id}-rule"></div>
    ${chips}
  </div>
</div>`;

  const chipTimes = [];
  if (keywords.length) {
    const first = lineTimes[0] ?? 0.4;
    const last = Math.max(first + 0.7, duration - 2.3);
    keywords.forEach((_, index) => {
      const time =
        index < lineTimes.length
          ? lineTimes[index]
          : first + ((last - first) * index) / Math.max(1, keywords.length - 1);
      chipTimes.push(cappedTime(time - 0.02, duration, 0.55));
    });
  }

  const script = `
    var d = ${duration};
    tl.fromTo("#${id}-marquee", { xPercent: 0 }, { xPercent: -25, duration: d, ease: "none" }, 0);
    tl.fromTo("#${id}-eyebrow", { opacity: 0, x: -16 }, { opacity: 1, x: 0, duration: 0.45, ease: "power2.out" }, 0.06);
    tl.fromTo("#${id}-circle", { scale: 0.86 }, { scale: 1.06, duration: d, ease: "sine.inOut" }, 0);
    tl.fromTo("#${id}-block", { y: 26 }, { y: -28, duration: d, ease: "sine.inOut" }, 0);
    tl.fromTo("#${id}-ghost", { opacity: 0, x: 30 }, { opacity: 1, x: 0, duration: 0.7, ease: "power3.out" }, 0.1);
    ${titleLines
      .map(
        (_, index) =>
          `tl.fromTo("#${id}-title-${index}", { yPercent: 112, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.82, ease: "power4.out" }, ${round(0.14 + index * 0.1, 2)});`,
      )
      .join('\n    ')}
    tl.fromTo("#${id}-rule", { scaleX: 0 }, { scaleX: 1, duration: 0.65, ease: "power3.out" }, 0.46);
    ${
      keywords.length
        ? chipTimes
            .map(
              (time, index) =>
                `tl.fromTo("#${id}-chip-${index}", { opacity: 0, y: 22 }, { opacity: 1, y: 0, duration: 0.42, ease: "power3.out" }, ${time});`,
            )
            .join('\n    ')
        : lineTimes
            .map(
              (time, index) =>
                `tl.fromTo("#${id}-bar-${index}", { scaleY: 0.18, opacity: 0.25 }, { scaleY: 1, opacity: 1, duration: 0.38, ease: "power3.out" }, ${cappedTime(time - 0.03, duration, 0.3)});`,
            )
            .join('\n    ')
    }
`;

  return wrapScene({ id, css, body, script });
}
