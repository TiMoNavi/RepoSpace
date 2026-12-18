import { displayWidth } from '../pipeline/captions.mjs';
import {
  FONT_MONO,
  FONT_SANS,
  cappedTime,
  esc,
  hexToRgba,
  hudSvg,
  localStart,
  pad2,
  round,
  sceneRoot,
  wrapScene,
  wrapTitle,
} from './shared.mjs';

/**
 * Dark tech / data scene: deep navy, grid, glows, HUD rings, oversized title and
 * keyword chips that land on the narration lines.
 */
export function buildDarkTechScene(ctx) {
  const { scene, project, timing, theme, width: W, height: H, fps } = ctx;
  const id = scene.id;
  const duration = scene.duration;
  const portrait = H > W;
  const square = H === W;
  const safeX = portrait ? 130 : Math.round(W * 0.1);
  const top = portrait ? 300 : round(H * 0.16);
  const copyWidth = portrait ? 640 : square ? W - safeX * 2 : Math.round(W * 0.5);
  const maxChars = portrait ? 7 : 9;
  const titleLines = wrapTitle(scene.title, maxChars);
  const maxLineWidth = Math.max(1, ...titleLines.map((line) => displayWidth(line)));
  const baseSize = portrait ? 100 : square ? 112 : 128;
  const titleSize = Math.max(54, Math.min(baseSize, Math.floor(copyWidth / maxLineWidth)));
  const keywords = (scene.keywords || []).slice(0, 6);
  const lineTimes = scene.lines.map((line) => localStart(scene, line));
  const sceneFrames = Math.round(duration * fps);
  const sceneCount = timing.counts.scenes;
  const hudSize = portrait ? 430 : square ? 400 : 540;
  const hudLeft = W - hudSize - (portrait ? 26 : 56);
  const hudTop = portrait
    ? H - 672 - hudSize - 90
    : square
      ? H - 84 - hudSize - 110
      : round((H - hudSize) / 2) - 6;

  const chipsOrPips = keywords.length
    ? `<div class="dt-chips" id="${id}-chips">${keywords
        .map(
          (keyword, index) =>
            `<span class="dt-chip" id="${id}-chip-${index}"><i style="background:${index % 2 === 0 ? theme.accent : theme.accent2}"></i><span>${esc(keyword)}</span></span>`,
        )
        .join('')}</div>`
    : `<div class="dt-pips" id="${id}-pips">${lineTimes
        .map((_, index) => `<span class="dt-pip" id="${id}-pip-${index}"></span>`)
        .join('')}</div>`;

  const css = `
.dt-bg { position: absolute; inset: 0; z-index: 0; background:
  radial-gradient(60% 55% at 78% 20%, ${hexToRgba(theme.accent, 0.22)}, transparent 62%),
  radial-gradient(52% 50% at 10% 88%, ${hexToRgba(theme.accent2, 0.14)}, transparent 66%),
  ${theme.bg}; }
.dt-grid { position: absolute; inset: -18%; background-image:
  linear-gradient(${theme.grid} 1px, transparent 1px),
  linear-gradient(90deg, ${theme.grid} 1px, transparent 1px);
  background-size: 76px 76px; }
.dt-glow { position: absolute; border-radius: 50%; filter: none; }
.dt-glow-a { width: 760px; height: 760px; right: -150px; top: -260px; background: radial-gradient(closest-side, ${hexToRgba(theme.accent, 0.28)}, transparent 72%); }
.dt-glow-b { width: 680px; height: 680px; left: -220px; bottom: -300px; background: radial-gradient(closest-side, ${hexToRgba(theme.accent2, 0.18)}, transparent 72%); }
.dt-scan { position: absolute; inset: 0; background: repeating-linear-gradient(180deg, rgba(255,255,255,0.022) 0 1px, transparent 1px 5px); opacity: 0.5; }
.dt-hud { position: absolute; z-index: 1; width: ${hudSize}px; height: ${hudSize}px; }
.dt-hud-svg { width: 100%; height: 100%; display: block; }
.dt-pulse { position: absolute; inset: 12%; border-radius: 50%; border: 2px solid ${hexToRgba(theme.accent, 0.65)}; box-shadow: 0 0 40px ${hexToRgba(theme.accent, 0.28)}; opacity: 0; }
.dt-copy { position: absolute; z-index: 2; left: ${safeX}px; top: ${top}px; width: ${copyWidth}px; color: ${theme.ink}; font-family: ${FONT_SANS}; }
.dt-eyebrow { display: flex; align-items: center; gap: 14px; font-family: ${FONT_MONO}; font-size: 28px; letter-spacing: 3px; color: ${theme.accent2}; text-transform: uppercase; }
.dt-eyebrow .bar { width: 38px; height: 3px; background: ${theme.accent}; border-radius: 2px; }
.dt-meta { margin-top: 10px; margin-left: 52px; font-family: ${FONT_MONO}; font-size: 20px; letter-spacing: 2px; color: ${theme.muted}; }
.dt-title { margin: 26px 0 0; font-size: ${titleSize}px; line-height: 1.12; font-weight: 700; letter-spacing: 0.005em; color: ${theme.ink}; text-shadow: 0 6px 50px ${hexToRgba(theme.bg, 0.6)}; }
.dt-line { display: block; overflow: hidden; padding: 0.06em 0; }
.dt-line-in { display: inline-block; }
.dt-rule { width: 132px; height: 5px; margin-top: 26px; border-radius: 4px; background: linear-gradient(90deg, ${theme.accent}, ${theme.accent2}); box-shadow: 0 0 22px ${hexToRgba(theme.accent, 0.45)}; transform-origin: left center; }
.dt-chips { display: flex; flex-wrap: wrap; gap: 16px 16px; margin-top: 30px; max-width: 100%; }
.dt-chip { display: inline-flex; align-items: center; gap: 12px; padding: 12px 22px; border-radius: 999px; border: 1px solid ${theme.border}; background: ${theme.panel}; color: ${theme.ink}; font-size: ${portrait ? 28 : 32}px; font-weight: 700; line-height: 1; white-space: nowrap; box-shadow: 0 12px 30px rgba(0,0,0,0.22); }
.dt-chip i { display: block; width: 10px; height: 10px; border-radius: 50%; box-shadow: 0 0 14px currentColor; }
.dt-pips { display: flex; gap: 14px; margin-top: 34px; height: 18px; align-items: center; }
.dt-pip { display: block; width: 46px; height: 8px; border-radius: 6px; background: ${theme.accent}; opacity: 0.22; }
`;

  const body = `${sceneRoot({ id, width: W, height: H })}
  <div class="dt-bg" data-layout-ignore>
    <div class="dt-grid" id="${id}-grid"></div>
    <div class="dt-glow dt-glow-a" id="${id}-glow-a"></div>
    <div class="dt-glow dt-glow-b" id="${id}-glow-b"></div>
    <div class="dt-scan"></div>
  </div>
  <div class="dt-hud" id="${id}-hud" data-layout-ignore style="left:${round(hudLeft)}px; top:${round(hudTop)}px">
    ${hudSvg({ id: `${id}-hud`, theme, size: hudSize, centerText: pad2(scene.index + 1), label: 'SCENE SYNC' })}
    ${lineTimes.map((_, index) => `<div class="dt-pulse" id="${id}-pulse-${index}"></div>`).join('\n    ')}
  </div>
  <div class="dt-copy" id="${id}-copy">
    <div class="dt-eyebrow" id="${id}-eyebrow"><span class="bar"></span><span>SCENE ${pad2(scene.index + 1)} / ${pad2(sceneCount)}</span></div>
    <div class="dt-meta" id="${id}-meta" data-layout-ignore>${W} × ${H} · ${fps} FPS · ${sceneFrames} FRAMES</div>
    <h1 class="dt-title" id="${id}-title">
      ${titleLines.map((line, index) => `<span class="dt-line" data-layout-allow-overflow><span class="dt-line-in" id="${id}-title-${index}">${esc(line)}</span></span>`).join('\n      ')}
    </h1>
    <div class="dt-rule" id="${id}-rule"></div>
    ${chipsOrPips}
  </div>
</div>`;

  const chipTimes = [];
  if (keywords.length) {
    const first = lineTimes[0] ?? 0.4;
    const last = Math.max(first + 0.6, duration - 2.3);
    keywords.forEach((_, index) => {
      const time =
        index < lineTimes.length
          ? lineTimes[index]
          : first + ((last - first) * index) / Math.max(1, keywords.length - 1);
      chipTimes.push(cappedTime(time - 0.04, duration, 0.6));
    });
  }

  const script = `
    var d = ${duration};
    tl.fromTo("#${id}-eyebrow", { opacity: 0, x: -18 }, { opacity: 1, x: 0, duration: 0.5, ease: "power2.out" }, 0.06);
    tl.fromTo("#${id}-meta", { opacity: 0 }, { opacity: 1, duration: 0.5, ease: "power1.out" }, 0.2);
    tl.fromTo("#${id}-hud", { opacity: 0, scale: 0.92 }, { opacity: 1, scale: 1, duration: 1.05, ease: "power3.out" }, 0.08);
    tl.fromTo("#${id}-grid", { x: 0, y: 0 }, { x: -76, y: -76, duration: d, ease: "none" }, 0);
    tl.fromTo("#${id}-glow-a", { scale: 1 }, { scale: 1.12, duration: d, ease: "sine.inOut" }, 0);
    tl.fromTo("#${id}-glow-b", { scale: 1 }, { scale: 1.08, duration: d, ease: "sine.inOut" }, 0);
    tl.fromTo("#${id}-hud-ring-outer", { rotation: 0 }, { rotation: 72, duration: d, ease: "none" }, 0);
    tl.fromTo("#${id}-hud-ring-sweep", { rotation: 0 }, { rotation: ${round((360 * duration) / 12, 1)}, duration: d, ease: "none" }, 0);
    tl.fromTo("#${id}-rule", { scaleX: 0 }, { scaleX: 1, duration: 0.75, ease: "power3.out" }, 0.4);
    ${titleLines
      .map(
        (_, index) =>
          `tl.fromTo("#${id}-title-${index}", { y: 46, opacity: 0 }, { y: 0, opacity: 1, duration: 0.72, ease: "power3.out" }, ${round(0.14 + index * 0.09, 2)});`,
      )
      .join('\n    ')}
    ${
      keywords.length
        ? chipTimes
            .map(
              (time, index) =>
                `tl.fromTo("#${id}-chip-${index}", { y: 18, opacity: 0, scale: 0.94 }, { y: 0, opacity: 1, scale: 1, duration: 0.42, ease: "power2.out" }, ${time});`,
            )
            .join('\n    ')
        : lineTimes
            .map(
              (time, index) =>
                `tl.fromTo("#${id}-pip-${index}", { opacity: 0.2, scaleX: 0.5 }, { opacity: 1, scaleX: 1, duration: 0.35, ease: "power2.out" }, ${cappedTime(time - 0.03, duration, 0.3)});`,
            )
            .join('\n    ')
    }
    ${lineTimes
      .map(
        (time, index) =>
          `tl.fromTo("#${id}-pulse-${index}", { opacity: 0, scale: 0.94 }, { opacity: 0.85, scale: 1.05, duration: 0.3, ease: "power2.out", yoyo: true, repeat: 1 }, ${cappedTime(time - 0.05, duration, 0.7)});`,
      )
      .join('\n    ')}
`;

  return wrapScene({ id, css, body, script });
}
