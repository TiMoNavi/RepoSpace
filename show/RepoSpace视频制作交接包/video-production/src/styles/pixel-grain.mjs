import { displayWidth } from '../pipeline/captions.mjs';
import {
  FONT_MONO,
  FONT_SANS,
  cappedTime,
  esc,
  hashString,
  localStart,
  pad2,
  round,
  sceneRoot,
  seededRandom,
  wrapScene,
  wrapTitle,
} from './shared.mjs';

/**
 * pixel-grain: code-drawn pixel art with ordered dithering, sub-pixel stars and
 * animated grain. Each scene draws one motif from code (no external images):
 *   train    - steam locomotive crossing the North China Plain (railway)
 *   bridge   - Zhaozhou Bridge's open-spandrel stone arch (Zhao County)
 *   zhengding- ancient city wall, gate tower, pagoda and temple roofs
 *   xibaipo  - Taihang hills, stone houses, telegraph pole and wires
 *   river    - Hutuo River, birds, cyclists and a distant bridge/skyline
 *
 * Everything is a function of GSAP timeline time; no timers, random calls at
 * render time, network, or CSS keyframes.
 */

const COLS = 160;
const ROWS = 90;
const CELL = 12;
const CELL_W = COLS * CELL;
const CELL_H = ROWS * CELL;
const BAYER = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

const PAL = {
  skyStops: ['#03060c', '#060b15', '#0a1220', '#0e192a', '#132236', '#192b43', '#23364e', '#33465a', '#4b4f55', '#6b5443'],
  waterStops: ['#06141b', '#081920', '#0a1f29', '#0e2933', '#13343e'],
  star: '#efe7d2',
  starDim: '#8b92a2',
  sun: '#f2c57f',
  sunGlow: '#a66e44',
  moon: '#f3dbae',
  moonGlow: '#8a7a60',
  ridgeFar: '#1a2636',
  ridgeFar2: '#121c2a',
  ridgeMid: '#0d1622',
  ridgeNear: '#080e16',
  ground: '#070b10',
  field: '#0a1318',
  fieldAlt: '#0f1a1c',
  fieldHi: '#17231f',
  trackBed: '#14120f',
  rail: '#8a7a62',
  railDim: '#5b5042',
  sleeper: '#332a21',
  glint: '#8fbfba',
  glintDim: '#3b646a',
  glintWarm: '#d9a66a',
  stone0: '#14161a',
  stone1: '#202123',
  stone2: '#2d2c2a',
  stone3: '#403b34',
  stoneHi: '#8d8069',
  stoneDark: '#0d0f12',
  roof0: '#070a0f',
  roof1: '#10141c',
  roofRim: '#8e5a39',
  wall0: '#11141b',
  wall1: '#1a1d25',
  wallHi: '#2c2f39',
  wallSeam: '#090c12',
  lantern: '#f0a552',
  lanternGlow: '#7f4421',
  window: '#f2b763',
  windowDim: '#8b5d31',
  trainBody: '#1a2027',
  trainDark: '#080c12',
  trainHi: '#5d636b',
  trainRed: '#b24a34',
  trainWarm: '#dda05c',
  smoke: '#928a7e',
  smokeDim: '#5e584f',
  bird: '#0b0e14',
  birdHi: '#565b66',
  teleg: '#1e1813',
  telegHi: '#6e5338',
  houseWall: '#22211f',
  houseWallHi: '#34302a',
  houseRoof: '#0b0e14',
  houseWindow: '#e7a354',
  houseDark: '#05080c',
  path: '#191c1b',
  reed: '#0a0f0f',
};

const SKY_RAMP = makeRamp(PAL.skyStops, 30);

function makeGrid(cols = COLS, rows = ROWS) {
  return Array.from({ length: rows }, () => new Array(cols).fill(null));
}

function setPx(grid, x, y, color) {
  if (y < 0 || y >= grid.length || x < 0 || x >= grid[0].length) return;
  grid[y][x] = color;
}

function rectPx(grid, x, y, w, h, color) {
  for (let yy = y; yy < y + h; yy += 1) {
    for (let xx = x; xx < x + w; xx += 1) setPx(grid, xx, yy, color);
  }
}

function circlePx(grid, cx, cy, r, color) {
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y += 1) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= r * r) setPx(grid, x, y, color);
    }
  }
}

function linePx(grid, x0, y0, x1, y1, color) {
  let x = Math.round(x0);
  let y = Math.round(y0);
  const tx = Math.round(x1);
  const ty = Math.round(y1);
  const sx = x < tx ? 1 : -1;
  const sy = y < ty ? 1 : -1;
  const dx = Math.abs(tx - x);
  const dy = Math.abs(ty - y);
  let err = (dx > dy ? dx : -dy) / 2;
  for (let guard = 0; guard < 2000; guard += 1) {
    setPx(grid, x, y, color);
    if (x === tx && y === ty) break;
    const e2 = err;
    if (e2 > -dx) {
      err -= dy;
      x += sx;
    }
    if (e2 < dy) {
      err += dx;
      y += sy;
    }
  }
}

function gridSvg(grid, { cell = CELL } = {}) {
  const runs = [];
  for (let gy = 0; gy < grid.length; gy += 1) {
    const row = grid[gy];
    let start = 0;
    let color = row[0];
    for (let gx = 1; gx <= row.length; gx += 1) {
      const current = gx < row.length ? row[gx] : null;
      if (current !== color) {
        if (color) {
          runs.push(
            `<rect x="${start * cell}" y="${gy * cell}" width="${(gx - start) * cell}" height="${cell}" fill="${color}"/>`,
          );
        }
        color = current;
        start = gx;
      }
    }
  }
  return runs.join('');
}

function hexToRgb(hex) {
  const value = String(hex).replace('#', '');
  const number = Number.parseInt(value, 16);
  return [(number >> 16) & 255, (number >> 8) & 255, number & 255];
}

function rgbToHex(rgb) {
  return `#${rgb.map((part) => Math.max(0, Math.min(255, Math.round(part))).toString(16).padStart(2, '0')).join('')}`;
}

function mixHex(a, b, t) {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  return rgbToHex(ca.map((value, index) => value + (cb[index] - value) * t));
}

function makeRamp(stops, count) {
  const out = [];
  for (let index = 0; index < count; index += 1) {
    const pos = (index / (count - 1)) * (stops.length - 1);
    const base = Math.min(stops.length - 2, Math.floor(pos));
    out.push(mixHex(stops[base], stops[base + 1], pos - base));
  }
  return out;
}

function bayer(x, y) {
  return (BAYER[y & 3][x & 3] + 0.5) / 16;
}

function drawSky(grid, horizon, ramp = SKY_RAMP) {
  for (let y = 0; y < Math.min(horizon, grid.length); y += 1) {
    const pos = Math.pow(y / horizon, 1.12) * (ramp.length - 1);
    const base = Math.min(ramp.length - 1, Math.floor(pos));
    const frac = pos - base;
    for (let x = 0; x < grid[0].length; x += 1) {
      grid[y][x] = frac > bayer(x, y) ? ramp[Math.min(ramp.length - 1, base + 1)] : ramp[base];
    }
  }
}

function drawCelestial(grid, cx, cy, radius, color, glow) {
  const outer = radius + 6;
  for (let y = Math.floor(cy - outer); y <= Math.ceil(cy + outer); y += 1) {
    for (let x = Math.floor(cx - outer); x <= Math.ceil(cx + outer); x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      const distance = Math.sqrt(dx * dx + dy * dy);
      if (distance <= radius) setPx(grid, x, y, color);
      else if (distance <= outer) {
        const probability = Math.pow(1 - (distance - radius) / (outer - radius), 1.5);
        if (bayer(x, y) < probability * 0.55) setPx(grid, x, y, glow);
      }
    }
  }
}

function drawRidge(grid, { baseY, amp, color, seed, fillTo = ROWS, x0 = 0, x1 = COLS, edge = null }) {
  const rng = seededRandom(hashString(String(seed)));
  const phase1 = rng() * Math.PI * 2;
  const phase2 = rng() * Math.PI * 2;
  const freq1 = 0.035 + rng() * 0.03;
  const freq2 = 0.09 + rng() * 0.05;
  for (let x = Math.max(0, x0); x < Math.min(COLS, x1); x += 1) {
    const h = Math.round(
      baseY - amp * (0.55 + 0.28 * Math.sin(x * freq1 + phase1) + 0.17 * Math.sin(x * freq2 + phase2)),
    );
    for (let y = h; y < Math.min(ROWS, fillTo); y += 1) {
      grid[y][x] = edge && y === h && bayer(x, y) < 0.3 ? edge : color;
    }
  }
}

function fillWater(grid, top, seed) {
  const ramp = makeRamp(PAL.waterStops, 20);
  for (let y = top; y < ROWS; y += 1) {
    const pos = Math.pow((y - top) / Math.max(1, ROWS - top), 0.95) * (ramp.length - 1);
    const base = Math.min(ramp.length - 1, Math.floor(pos));
    const frac = pos - base;
    for (let x = 0; x < COLS; x += 1) {
      grid[y][x] = frac > bayer(x, y) ? ramp[Math.min(ramp.length - 1, base + 1)] : ramp[base];
    }
  }
  const rng = seededRandom(hashString(`${seed}:ripples`));
  for (let index = 0; index < 110; index += 1) {
    const y = top + 1 + Math.floor(rng() * (ROWS - top - 2));
    const x = Math.floor(rng() * COLS);
    const length = 2 + Math.floor(rng() * 7);
    rectPx(grid, x, y, Math.min(length, COLS - x), 1, rng() < 0.35 ? PAL.glintDim : ramp[Math.min(ramp.length - 1, 9 + Math.floor(rng() * 7))]);
  }
}

function glintGrid(seed, top, { count = 150, warmColumn = null } = {}) {
  const grid = makeGrid();
  const rng = seededRandom(hashString(`${seed}:glints`));
  for (let index = 0; index < count; index += 1) {
    const y = top + 1 + Math.floor(rng() * (ROWS - top - 2));
    const x = Math.floor(rng() * (COLS - 8));
    const length = 1 + Math.floor(rng() * 6);
    const color = rng() < 0.16 ? PAL.glint : rng() < 0.72 ? PAL.glintDim : '#7d7667';
    rectPx(grid, x, y, length, 1, color);
  }
  if (warmColumn) {
    const [cx, half] = warmColumn;
    for (let y = top + 2; y < ROWS; y += 3) {
      const width = 2 + Math.round((y - top) / 18);
      if (rng() < 0.72) rectPx(grid, cx - width + Math.floor(rng() * half), y, width + Math.floor(rng() * 3), 1, rng() < 0.4 ? PAL.glintWarm : '#8c6c48');
    }
  }
  return grid;
}

function starLayer(rng, { count, maxY, minSize = 2, maxSize = 4 }) {
  let out = '';
  for (let index = 0; index < count; index += 1) {
    const x = Math.floor(4 + rng() * (CELL_W - 16));
    const y = Math.floor(8 + rng() * (maxY - 12));
    const size = minSize + Math.floor(rng() * (maxSize - minSize + 1));
    const opacity = 0.28 + rng() * 0.62;
    out += `<rect x="${x}" y="${y}" width="${size}" height="${size}" fill="${PAL.star}" opacity="${opacity.toFixed(2)}"/>`;
  }
  return out;
}

function noiseDataUri(seed) {
  const size = 150;
  const rng = seededRandom(hashString(`grain:${seed}`));
  let specks = '';
  for (let index = 0; index < 240; index += 1) {
    const x = Math.floor(rng() * size);
    const y = Math.floor(rng() * size);
    const w = 1 + Math.floor(rng() * 2);
    const h = 1 + Math.floor(rng() * 2);
    const white = rng() < 0.52;
    specks += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${white ? '#ffffff' : '#000000'}" opacity="${(0.14 + rng() * 0.5).toFixed(2)}"/>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">${specks}</svg>`;
  return `url("data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}")`;
}

function repeatCycles(duration, tweenDuration, start = 0.2, margin = 0.35) {
  return Math.max(0, Math.floor((duration - start - margin) / tweenDuration) - 1);
}

export function pickMotif(scene, project) {
  const text = [scene.id, scene.title, ...(scene.keywords || []), project.title].join(' ');
  if (/桥|拱|赵州/.test(text)) return 'bridge';
  if (/火车|铁路|车站|正太|京汉/.test(text)) return 'train';
  if (/正定|古城|隆兴寺|观音|城墙|古建/.test(text)) return 'zhengding';
  if (/西柏坡|太行|电报|山坳|柏坡/.test(text)) return 'xibaipo';
  if (/滹沱|河|水|燕|鸟|骑行/.test(text)) return 'river';
  return ['train', 'bridge', 'zhengding', 'xibaipo', 'river'][scene.index % 5];
}

// ── Motif: train ────────────────────────────────────────────────────────────
function drawTrainSprite() {
  const g = makeGrid(84, 26);
  const carriage = (x) => {
    rectPx(g, x + 1, 6, 23, 11, PAL.trainBody);
    rectPx(g, x + 2, 4, 21, 2, PAL.trainDark);
    rectPx(g, x + 1, 6, 23, 1, PAL.trainHi);
    rectPx(g, x + 2, 17, 21, 2, PAL.trainDark);
    rectPx(g, x + 3, 16, 19, 1, PAL.trainRed);
    for (const wx of [x + 5, x + 8, x + 17, x + 20]) {
      rectPx(g, wx, 9, 3, 4, PAL.window);
      rectPx(g, wx + 2, 9, 1, 4, PAL.windowDim);
      rectPx(g, wx, 8, 3, 1, PAL.trainDark);
    }
    for (const wx of [x + 5, x + 9, x + 17, x + 21]) {
      circlePx(g, wx, 21, 2, PAL.trainDark);
      circlePx(g, wx, 21, 1, PAL.trainHi);
    }
  };
  carriage(0);
  carriage(28);
  rectPx(g, 24, 15, 4, 2, PAL.trainDark);
  // locomotive
  rectPx(g, 55, 18, 26, 2, PAL.trainDark);
  rectPx(g, 55, 3, 12, 15, PAL.trainBody);
  rectPx(g, 54, 2, 15, 2, PAL.trainDark);
  rectPx(g, 55, 3, 1, 15, PAL.trainHi);
  rectPx(g, 58, 5, 5, 4, PAL.window);
  rectPx(g, 58, 5, 5, 1, PAL.windowDim);
  rectPx(g, 66, 7, 13, 10, PAL.trainBody);
  rectPx(g, 66, 7, 13, 1, PAL.trainHi);
  rectPx(g, 66, 16, 14, 2, PAL.trainDark);
  rectPx(g, 73, 7, 1, 10, PAL.trainHi);
  rectPx(g, 69, 0, 4, 7, PAL.trainDark);
  rectPx(g, 68, 0, 6, 1, PAL.trainHi);
  rectPx(g, 74, 4, 3, 3, PAL.trainHi);
  rectPx(g, 77, 8, 2, 3, PAL.trainWarm);
  rectPx(g, 79, 17, 4, 1, PAL.trainDark);
  rectPx(g, 80, 18, 3, 1, PAL.trainDark);
  rectPx(g, 81, 19, 2, 1, PAL.trainDark);
  rectPx(g, 82, 20, 1, 2, PAL.trainDark);
  for (const wx of [60, 68, 76]) {
    circlePx(g, wx, 20, 3, PAL.trainDark);
    circlePx(g, wx, 20, 1, PAL.trainHi);
  }
  rectPx(g, 58, 20, 21, 1, PAL.trainHi);
  return { grid: g, cols: 84, rows: 26 };
}

function smokeSprite(seed) {
  const g = makeGrid(12, 8);
  const rng = seededRandom(hashString(`smoke:${seed}`));
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 12; x += 1) {
      const dx = (x - 5.5) / 5.2;
      const dy = (y - 4) / 3.4;
      const d = dx * dx + dy * dy;
      if (d < 1 && bayer(x, y) < 1.12 - d) setPx(g, x, y, rng() < 0.55 ? PAL.smoke : PAL.smokeDim);
    }
  }
  return gridSvg(g);
}

function trainMotif({ id, T, duration, scene }) {
  const horizon = 46;
  const bg = makeGrid();
  drawSky(bg, horizon);
  drawCelestial(bg, 129, 36, 6, PAL.sun, PAL.sunGlow);
  drawRidge(bg, { baseY: 49, amp: 3.4, color: PAL.ridgeFar2, seed: `${id}-ridge-a`, fillTo: 54 });
  drawRidge(bg, { baseY: 51.5, amp: 2.2, color: PAL.ridgeFar, seed: `${id}-ridge-b`, fillTo: 56 });
  rectPx(bg, 0, 53, COLS, ROWS - 53, PAL.field);
  const r = seededRandom(hashString(`${id}:field`));
  for (let y = 55; y < 80; y += 1) {
    if (y % 3 === 0) {
      for (let x = 0; x < COLS; x += 1) {
        if (r() < 0.42) setPx(bg, x, y, r() < 0.22 ? PAL.fieldHi : PAL.fieldAlt);
      }
    }
  }
  // telegraph poles + sagging wires behind the train
  for (const px of [18, 58, 98, 138]) {
    rectPx(bg, px, 29, 1, 40, PAL.teleg);
    rectPx(bg, px - 3, 33, 7, 1, PAL.teleg);
    rectPx(bg, px - 2, 36, 5, 1, PAL.teleg);
    rectPx(bg, px - 3, 33, 1, 1, PAL.telegHi);
    rectPx(bg, px + 3, 33, 1, 1, PAL.telegHi);
  }
  for (let index = 0; index < 3; index += 1) {
    for (let x = 18; x < 138; x += 1) {
      const phase = ((x - 18) % 40) / 40;
      const y = 30 + Math.round(4 * Math.sin(phase * Math.PI));
      if (x % 2 === 0) setPx(bg, x, y, '#3a3d43');
    }
  }
  // ballast + sleepers + rails
  rectPx(bg, 0, 66, COLS, 13, PAL.trackBed);
  rectPx(bg, 0, 66, COLS, 1, '#201c17');
  for (let x = 0; x < COLS; x += 6) rectPx(bg, x, 70, 2, 9, PAL.sleeper);
  rectPx(bg, 0, 69, COLS, 1, PAL.rail);
  rectPx(bg, 0, 70, COLS, 1, PAL.railDim);
  rectPx(bg, 0, 74, COLS, 1, PAL.railDim);
  rectPx(bg, 0, 75, COLS, 1, PAL.rail);
  rectPx(bg, 0, 79, COLS, ROWS - 79, PAL.ground);
  for (let x = 0; x < COLS; x += 1) {
    if (r() < 0.14) rectPx(bg, x, 81 + Math.floor(r() * 7), 1, 1, '#141c19');
  }
  // train + smoke puffs
  const { grid: trainGrid } = drawTrainSprite();
  const startX = -92;
  const topRow = 53;
  const travelCells = 122;
  const dx = travelCells * CELL;
  const smokeStart = 0.5;
  const puffCount = 5;
  const puffLife = 3.0;
  const puffSpacing = Math.max(1.2, (duration - smokeStart - puffLife - 0.4) / Math.max(1, puffCount - 1));
  let smokeSvg = '';
  const puffTimes = [];
  for (let index = 0; index < puffCount; index += 1) {
    const style = index % 2 === 0 ? smokeSprite(`${id}-a-${index}`) : smokeSprite(`${id}-b-${index}`);
    const left = (66 + index * 1.1) * CELL;
    const top = (-1 - index * 0.35) * CELL;
    smokeSvg += `<g transform="translate(${left} ${top})"><g id="${id}-smoke-${index}" opacity="0">${style}</g></g>`;
    puffTimes.push(smokeStart + index * puffSpacing);
  }
  const inner = `
    <g id="${id}-bg">${gridSvg(bg)}</g>
    <g id="${id}-stars" opacity="0.78">${starLayer(seededRandom(hashString(`${id}:stars`)), { count: 26, maxY: (horizon - 11) * CELL })}</g>
    <g transform="translate(${startX * CELL} ${topRow * CELL})">
      <g id="${id}-train">${gridSvg(trainGrid)}${smokeSvg}</g>
    </g>`;
  const twinkle = repeatCycles(duration, 1.15, 0.3);
  const puffs = puffTimes
    .map(
      (time, index) => `
    tl.fromTo("#${id}-smoke-${index}", { x: 0, y: 0, opacity: 0 }, { x: ${20 + index * 3}, y: -64, opacity: 0.72, duration: 1.7, ease: "power1.out" }, ${round(time, 2)});
    tl.to("#${id}-smoke-${index}", { x: ${40 + index * 5}, y: -104, opacity: 0, duration: 1.3, ease: "power1.in" }, ${round(time + 1.7, 2)});`,
    )
    .join('');
  const script = `
    tl.fromTo("#${id}-train", { x: 0 }, { x: ${dx}, duration: ${round(Math.max(1, duration - 0.35), 2)}, ease: "none" }, 0.15);${puffs}
    tl.to("#${id}-stars", { opacity: 0.34, duration: 1.15, ease: "sine.inOut", yoyo: true, repeat: ${twinkle} }, 0.3);`;
  return { inner, script, motif: 'train' };
}

// ── Motif: Zhaozhou Bridge ──────────────────────────────────────────────────
function stoneColor(x, y) {
  if (y % 5 === 0) return PAL.stone0;
  const n = (x * 7 + y * 13 + (Math.floor(x / 4) + Math.floor(y / 4)) * 5) % 17;
  if (n === 0) return PAL.stone3;
  if (n < 3) return PAL.stone2;
  if (n < 6) return PAL.stone0;
  return PAL.stone1;
}

function bridgeMotif({ id, T, duration }) {
  const horizon = 50;
  const bg = makeGrid();
  drawSky(bg, horizon);
  drawCelestial(bg, 131, 15, 5, PAL.moon, PAL.moonGlow);
  drawRidge(bg, { baseY: 52, amp: 4, color: PAL.ridgeFar2, seed: `${id}-ridge-a`, fillTo: 58 });
  drawRidge(bg, { baseY: 55, amp: 2.5, color: PAL.ridgeFar, seed: `${id}-ridge-b`, fillTo: 59 });
  fillWater(bg, 58, id);

  const bridge = makeGrid();
  // abutments
  for (const [xa, xb] of [
    [8, 40],
    [120, 152],
  ]) {
    for (let x = xa; x < xb; x += 1) {
      for (let y = 40; y < 79; y += 1) bridge[y][x] = stoneColor(x, y);
      bridge[40][x] = PAL.stone3;
      bridge[41][x] = PAL.stoneHi;
    }
  }
  // deck + top
  for (let x = 12; x < 148; x += 1) {
    for (let y = 36; y < 41; y += 1) bridge[y][x] = stoneColor(x, y);
    bridge[36][x] = PAL.stone3;
    bridge[37][x] = PAL.stoneHi;
    bridge[40][x] = PAL.stone0;
  }
  // arch ring
  for (let x = 40; x <= 120; x += 1) {
    const t = (x - 80) / 40;
    const intrados = Math.round(74 - 28 * Math.sqrt(Math.max(0, 1 - t * t)));
    for (let y = 40; y < intrados; y += 1) bridge[y][x] = stoneColor(x, y);
    if (intrados - 1 >= 40) {
      bridge[intrados - 1][x] = PAL.stoneHi;
      if (intrados - 2 >= 40) bridge[intrados - 2][x] = PAL.stone3;
    }
  }
  // railing: posts + top rail
  for (let x = 16; x <= 144; x += 8) {
    rectPx(bridge, x, 31, 2, 5, PAL.stone2);
    setPx(bridge, x, 31, PAL.stoneHi);
    setPx(bridge, x + 1, 45, null);
  }
  rectPx(bridge, 14, 30, 132, 2, PAL.stone1);
  rectPx(bridge, 14, 30, 132, 1, PAL.stone3);
  for (let x = 16; x < 146; x += 2) if (x % 4 === 0) setPx(bridge, x, 30, PAL.stoneHi);

  // four open spandrel arches (two each side), cut holes + bright rims
  const holes = [
    { cx: 48, cy: 49, r: 3.3 },
    { cx: 60, cy: 44.6, r: 2.3 },
    { cx: 100, cy: 44.6, r: 2.3 },
    { cx: 112, cy: 49, r: 3.3 },
  ];
  const rims = makeGrid();
  for (const hole of holes) {
    for (let y = Math.floor(hole.cy - hole.r - 2); y <= Math.ceil(hole.cy + hole.r + 2); y += 1) {
      for (let x = Math.floor(hole.cx - hole.r - 2); x <= Math.ceil(hole.cx + hole.r + 2); x += 1) {
        const d = Math.hypot(x - hole.cx, y - hole.cy);
        if (d <= hole.r) {
          if (y < bridge.length && x < bridge[0].length) bridge[y][x] = null;
        } else if (d <= hole.r + 1.15 && bridge[y]?.[x] !== null) {
          rims[y][x] = PAL.stoneHi;
        }
      }
    }
  }
  // repair the deck where hole cuts may have eaten into it (they should not)
  for (let x = 12; x < 148; x += 1) {
    for (let y = 36; y < 41; y += 1) {
      if (bridge[y][x] === null) bridge[y][x] = stoneColor(x, y);
    }
  }

  const glints = glintGrid(id, 58, { count: 120, warmColumn: [131, 5] });
  const inner = `
    <g id="${id}-bg">${gridSvg(bg)}</g>
    <g id="${id}-stars" opacity="0.78">${starLayer(seededRandom(hashString(`${id}:stars`)), { count: 22, maxY: 38 * CELL })}</g>
    <g id="${id}-glints">${gridSvg(glints)}</g>
    <g id="${id}-bridge" opacity="0">${gridSvg(bridge)}</g>
    <g id="${id}-shoulders" opacity="0">${gridSvg(rims)}</g>`;

  const t1 = cappedTime(T[0] ?? 0.4, duration, 0.8);
  const t2 = cappedTime(T[1] ?? (T[0] ?? 0.4) + 2, duration, 0.8);
  const twinkle = repeatCycles(duration, 1.2, 0.3);
  const script = `
    tl.fromTo("#${id}-bridge", { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 1.25, ease: "power2.out" }, ${round(Math.min(0.35, t1), 2)});
    tl.fromTo("#${id}-shoulders", { opacity: 0 }, { opacity: 1, duration: 0.7, ease: "power2.out" }, ${round(Math.max(0.5, t2 - 0.15), 2)});
    tl.fromTo("#${id}-glints", { x: 0 }, { x: -64, duration: ${round(duration, 2)}, ease: "none" }, 0);
    tl.to("#${id}-stars", { opacity: 0.36, duration: 1.2, ease: "sine.inOut", yoyo: true, repeat: ${twinkle} }, 0.3);`;
  return { inner, script, motif: 'bridge' };
}

// ── Motif: Zhengding (city wall, gate tower, pagoda, temple roof) ───────────
function zhengdingMotif({ id, T, duration }) {
  const horizon = 54;
  const bg = makeGrid();
  drawSky(bg, horizon);
  drawCelestial(bg, 132, 15, 5, PAL.moon, PAL.moonGlow);
  drawRidge(bg, { baseY: 56, amp: 4, color: PAL.ridgeFar2, seed: `${id}-ridge-a`, fillTo: 64 });
  drawRidge(bg, { baseY: 60, amp: 2.5, color: PAL.ridgeFar, seed: `${id}-ridge-b`, fillTo: 68 });
  rectPx(bg, 0, 64, COLS, ROWS - 64, PAL.ground);

  const lightsA = makeGrid();
  const lightsB = makeGrid();
  // left pagoda silhouette
  const pagoda = (x, y, w, color, roofRows) => {
    rectPx(bg, x, y, w, roofRows, color);
  };
  pagoda(30, 58, 12, PAL.wall0, 10);
  rectPx(bg, 26, 54, 20, 4, PAL.roof0);
  rectPx(bg, 27, 53, 18, 1, PAL.roofRim);
  rectPx(bg, 28, 54, 1, 1, PAL.roofRim);
  rectPx(bg, 44, 54, 1, 1, PAL.roofRim);
  rectPx(bg, 32, 46, 8, 8, PAL.wall0);
  rectPx(bg, 28, 42, 16, 4, PAL.roof0);
  rectPx(bg, 30, 41, 12, 1, PAL.roofRim);
  rectPx(bg, 33, 38, 6, 4, PAL.wall0);
  rectPx(bg, 29, 34, 14, 4, PAL.roof0);
  rectPx(bg, 31, 33, 10, 1, PAL.roofRim);
  rectPx(bg, 35, 29, 2, 5, PAL.roof0);
  rectPx(bg, 35, 27, 2, 2, PAL.roofRim);
  // temple hall on the right
  rectPx(bg, 108, 56, 44, 10, PAL.wall0);
  for (let row = 0; row < 6; row += 1) {
    rectPx(bg, 116 - row * 2, 50 + row, 28 + row * 4, 1, PAL.roof0);
  }
  rectPx(bg, 110, 49, 40, 1, PAL.roofRim);
  rectPx(bg, 108, 49, 1, 1, PAL.roofRim);
  rectPx(bg, 151, 49, 1, 1, PAL.roofRim);
  // city wall
  rectPx(bg, 0, 62, COLS, 15, PAL.wall0);
  rectPx(bg, 0, 62, COLS, 1, PAL.wall1);
  for (let x = 0; x < COLS; x += 6) rectPx(bg, x, 60, 3, 2, PAL.wall1);
  for (let x = 0; x < COLS; x += 1) {
    if (x % 11 === 0) rectPx(bg, x, 63, 1, 14, PAL.wallSeam);
  }
  for (let y = 68; y < 78; y += 1) if (y % 3 === 0) rectPx(bg, 0, y, COLS, 1, '#0b0e14');
  // gate tower
  rectPx(bg, 66, 52, 28, 12, PAL.wall1);
  rectPx(bg, 68, 53, 24, 1, PAL.wallHi);
  for (let row = 0; row < 6; row += 1) {
    rectPx(bg, 64 - row * 2, 46 + row, 32 + row * 4, 1, PAL.roof0);
  }
  rectPx(bg, 55, 51, 50, 1, PAL.roofRim);
  rectPx(bg, 54, 50, 1, 2, PAL.roofRim);
  rectPx(bg, 106, 50, 1, 2, PAL.roofRim);
  rectPx(bg, 72, 40, 16, 6, PAL.wall1);
  for (let row = 0; row < 4; row += 1) {
    rectPx(bg, 74 - row * 2, 36 + row, 12 + row * 4, 1, PAL.roof0);
  }
  rectPx(bg, 66, 39, 28, 1, PAL.roofRim);
  rectPx(bg, 65, 38, 1, 2, PAL.roofRim);
  rectPx(bg, 95, 38, 1, 2, PAL.roofRim);
  rectPx(bg, 78, 60, 8, 8, '#05070c');
  for (let y = 61; y < 68; y += 1) rectPx(bg, 81 - Math.floor((y - 61) / 3), y, 5 + Math.floor((y - 61) / 3) * 2, 1, '#070b11');
  // lights overlay A: lanterns under the eaves
  for (const [x, y] of [
    [60, 52],
    [68, 53],
    [90, 53],
    [100, 52],
    [78, 46],
    [86, 46],
    [114, 50],
    [130, 50],
    [146, 50],
  ]) {
    rectPx(lightsA, x, y, 2, 2, PAL.lantern);
    setPx(lightsA, x, y, '#ffd28c');
    rectPx(lightsA, x - 1, y + 2, 1, 1, PAL.lanternGlow);
    rectPx(lightsA, x + 2, y + 2, 1, 1, PAL.lanternGlow);
  }
  // lights overlay B: windows in the halls, pagoda tiers, gate glow
  for (const [x, y] of [
    [35, 50],
    [39, 50],
    [35, 40],
    [37, 41],
    [36, 31],
    [116, 60],
    [124, 60],
    [136, 60],
    [144, 60],
    [75, 42],
    [84, 42],
    [76, 55],
    [84, 55],
    [80, 63],
    [82, 63],
    [80, 65],
    [82, 65],
  ]) {
    rectPx(lightsB, x, y, 2, 2, PAL.window);
    setPx(lightsB, x, y, '#ffd89a');
  }
  // foreground silhouette band + cypress trees
  rectPx(bg, 0, 77, COLS, ROWS - 77, PAL.ground);
  for (const [tx, th] of [
    [8, 18],
    [15, 25],
    [22, 16],
    [139, 21],
    [147, 28],
    [154, 15],
  ]) {
    for (let row = 0; row < th; row += 1) {
      const halfWidth = Math.round((row / th) * 5 + 1);
      rectPx(bg, tx - halfWidth, 78 - th + row, halfWidth * 2 + 1, 1, PAL.ridgeNear);
    }
  }
  // drifting mist
  const mist = makeGrid();
  const mr = seededRandom(hashString(`${id}:mist`));
  for (let y = 56; y < 76; y += 1) {
    for (let x = 0; x < COLS; x += 1) {
      if (mr() < 0.09 + (y - 56) * 0.004) mist[y][x] = `rgba(150,176,196,${(0.05 + mr() * 0.06).toFixed(2)})`;
    }
  }
  const inner = `
    <g id="${id}-bg">${gridSvg(bg)}</g>
    <g id="${id}-stars" opacity="0.78">${starLayer(seededRandom(hashString(`${id}:stars`)), { count: 22, maxY: 40 * CELL })}</g>
    <g id="${id}-mist">${gridSvg(mist)}</g>
    <g id="${id}-lights-a" opacity="0">${gridSvg(lightsA)}</g>
    <g id="${id}-lights-b" opacity="0">${gridSvg(lightsB)}</g>`;
  const t2 = cappedTime(T[1] ?? (T[0] ?? 0.4) + 2, duration, 0.8);
  const twinkle = repeatCycles(duration, 1.15, 0.3);
  const script = `
    tl.fromTo("#${id}-lights-a", { opacity: 0 }, { opacity: 1, duration: 0.55, ease: "power2.out" }, 0.55);
    tl.fromTo("#${id}-lights-b", { opacity: 0 }, { opacity: 1, duration: 0.7, ease: "power2.out" }, ${round(Math.max(0.8, t2 - 0.1), 2)});
    tl.fromTo("#${id}-mist", { x: 0 }, { x: -58, duration: ${round(duration, 2)}, ease: "none" }, 0);
    tl.to("#${id}-stars", { opacity: 0.36, duration: 1.15, ease: "sine.inOut", yoyo: true, repeat: ${twinkle} }, 0.3);`;
  return { inner, script, motif: 'zhengding' };
}

// ── Motif: Xibaipo (Taihang hills, earth houses, telegraph) ─────────────────
function xibaipoMotif({ id, T, duration }) {
  const horizon = 50;
  const bg = makeGrid();
  drawSky(bg, horizon);
  drawCelestial(bg, 131, 17, 5, PAL.moon, PAL.moonGlow);
  drawRidge(bg, { baseY: 54, amp: 8, color: PAL.ridgeFar2, seed: `${id}-far`, fillTo: ROWS });
  drawRidge(bg, { baseY: 63, amp: 10, color: PAL.ridgeFar, seed: `${id}-mid`, fillTo: ROWS });
  drawRidge(bg, { baseY: 68, amp: 9, color: PAL.ridgeMid, seed: `${id}-mid2`, fillTo: ROWS });
  // valley floor
  rectPx(bg, 42, 70, 78, ROWS - 70, PAL.ground);
  rectPx(bg, 52, 71, 58, 1, '#10181a');
  // houses on the slope
  const house = (x, y, w, h) => {
    rectPx(bg, x, y, w, h, PAL.houseWall);
    rectPx(bg, x, y, 1, h, PAL.houseWallHi);
    rectPx(bg, x + 1, y, w - 2, 1, PAL.houseWallHi);
    for (let row = 0; row < 3; row += 1) rectPx(bg, x - row, y - 3 + row, w + row * 2, 1, PAL.houseRoof);
    rectPx(bg, x - 1, y - 1, w + 2, 1, '#1c1e23');
    rectPx(bg, x + 2, y + 3, 1, h - 4, PAL.houseDark);
  };
  house(64, 64, 15, 10);
  house(84, 67, 12, 8);
  house(52, 70, 10, 7);
  // trees / smoke-dark patches
  for (const [tx, ty, th] of [
    [40, 74, 12],
    [44, 76, 16],
    [100, 74, 13],
    [106, 76, 10],
  ]) {
    for (let row = 0; row < th; row += 1) {
      const half = Math.round((row / th) * 3 + 1);
      rectPx(bg, tx - half, ty - th + row, half * 2 + 1, 1, PAL.ridgeNear);
    }
  }
  // telegraph pole + wires
  const poleX = 104;
  rectPx(bg, poleX, 43, 1, 33, PAL.teleg);
  rectPx(bg, poleX - 5, 44, 11, 1, PAL.teleg);
  rectPx(bg, poleX - 3, 47, 7, 1, PAL.teleg);
  for (const inset of [-5, 5]) {
    rectPx(bg, poleX + inset, 44, 1, 1, PAL.telegHi);
    rectPx(bg, poleX + inset, 43, 1, 1, PAL.telegHi);
  }
  for (let x = 0; x < COLS; x += 1) {
    const y1 = 44 + Math.round(2.5 * Math.sin((x / 52) * Math.PI));
    const y2 = 46 + Math.round(2.0 * Math.sin((x / 44) * Math.PI + 1));
    if (x % 2 === 0) {
      setPx(bg, x, y1, '#343840');
      setPx(bg, x, y2, '#282c33');
    }
  }
  // near slopes framing the valley
  drawRidge(bg, { baseY: 72, amp: 8, color: PAL.ridgeNear, seed: `${id}-left`, fillTo: ROWS, x0: 0, x1: 52 });
  drawRidge(bg, { baseY: 76, amp: 8, color: PAL.ridgeNear, seed: `${id}-right`, fillTo: ROWS, x0: 110, x1: COLS });
  rectPx(bg, 0, 84, COLS, ROWS - 84, PAL.ground);
  // lights overlay (windows, door warm)
  const lights = makeGrid();
  for (const [x, y] of [
    [68, 67],
    [72, 67],
    [88, 70],
    [56, 72],
  ]) {
    rectPx(lights, x, y, 3, 3, PAL.window);
    setPx(lights, x, y, '#ffd89a');
    rectPx(lights, x + 1, y + 2, 1, 1, PAL.windowDim);
  }
  // the signal lamp at the pole
  const signal = makeGrid();
  rectPx(signal, poleX - 1, 42, 3, 3, PAL.lantern);
  setPx(signal, poleX, 43, '#fff1c7');
  rectPx(signal, poleX - 2, 45, 1, 1, PAL.lanternGlow);
  rectPx(signal, poleX + 2, 45, 1, 1, PAL.lanternGlow);
  // drifting low mist
  const mist = makeGrid();
  const mr = seededRandom(hashString(`${id}:mist`));
  for (let y = 66; y < 86; y += 1) {
    for (let x = 0; x < COLS; x += 1) {
      if (mr() < 0.07 + (y - 66) * 0.003) mist[y][x] = `rgba(160,178,194,${(0.04 + mr() * 0.06).toFixed(2)})`;
    }
  }
  const inner = `
    <g id="${id}-bg">${gridSvg(bg)}</g>
    <g id="${id}-stars" opacity="0.78">${starLayer(seededRandom(hashString(`${id}:stars`)), { count: 28, maxY: 38 * CELL })}</g>
    <g id="${id}-mist">${gridSvg(mist)}</g>
    <g id="${id}-lights" opacity="0">${gridSvg(lights)}</g>
    <g id="${id}-signal" opacity="0.35">${gridSvg(signal)}</g>`;
  const twinkle = repeatCycles(duration, 1.2, 0.3);
  const blinks = Math.max(2, Math.floor((duration - 0.9) / 0.42));
  const script = `
    tl.fromTo("#${id}-lights", { opacity: 0 }, { opacity: 1, duration: 0.6, ease: "power2.out" }, 0.55);
    tl.to("#${id}-signal", { opacity: 1, duration: 0.18, ease: "steps(1)", yoyo: true, repeat: ${blinks} }, 0.6);
    tl.fromTo("#${id}-mist", { x: 0 }, { x: -54, duration: ${round(duration, 2)}, ease: "none" }, 0);
    tl.to("#${id}-stars", { opacity: 0.36, duration: 1.2, ease: "sine.inOut", yoyo: true, repeat: ${twinkle} }, 0.3);`;
  return { inner, script, motif: 'xibaipo' };
}

// ── Motif: Hutuo River (sun, birds, bridge, cyclists) ───────────────────────
function riverMotif({ id, T, duration }) {
  const horizon = 50;
  const bg = makeGrid();
  drawSky(bg, horizon);
  drawCelestial(bg, 128, 34, 7, PAL.sun, PAL.sunGlow);
  drawRidge(bg, { baseY: 52, amp: 4, color: PAL.ridgeFar2, seed: `${id}-ridge-a`, fillTo: 60, x0: 0, x1: 88 });
  drawRidge(bg, { baseY: 55, amp: 2.5, color: PAL.ridgeFar, seed: `${id}-ridge-b`, fillTo: 62, x0: 0, x1: 76 });
  // skyline on the far right
  const sr = seededRandom(hashString(`${id}:skyline`));
  for (let x = 92; x < COLS; x += 1) {
    const height = 4 + Math.floor(sr() * 12);
    const startY = 58 - height;
    for (let y = startY; y < 60; y += 1) setPx(bg, x, y, y < startY + 2 ? PAL.wall1 : PAL.wall0);
    if (x % 7 === 0) rectPx(bg, x, startY - 2, 1, 2, PAL.wall0);
  }
  // cable-stayed bridge silhouette
  rectPx(bg, 70, 56, 82, 1, PAL.ridgeFar2);
  for (const towerX of [100, 132]) {
    rectPx(bg, towerX, 37, 2, 21, PAL.ridgeMid);
    rectPx(bg, towerX - 2, 36, 6, 2, PAL.ridgeFar2);
    for (let k = 0; k < 9; k += 1) {
      linePx(bg, towerX, 39 + k * 2, towerX - 14 + k * 2, 56, '#111a25');
      linePx(bg, towerX + 1, 39 + k * 2, towerX + 15 - k * 2, 56, '#111a25');
    }
  }
  fillWater(bg, 58, id);
  // foreground bank + cycling path
  rectPx(bg, 0, 80, COLS, ROWS - 80, PAL.ground);
  rectPx(bg, 0, 81, COLS, 1, PAL.path);
  rectPx(bg, 0, 82, COLS, 4, '#111514');
  rectPx(bg, 0, 86, COLS, 1, PAL.path);
  for (let x = 0; x < COLS; x += 3) if ((x / 3) % 4 === 0) rectPx(bg, x, 84, 2, 1, '#30302b');
  // reeds on the left bank
  for (let k = 0; k < 16; k += 1) {
    const rx = 2 + k * 2;
    const rh = 5 + Math.floor(sr() * 9);
    const lean = k % 3 - 1;
    for (let h = 0; h < rh; h += 1) setPx(bg, rx + Math.floor((h * lean) / 5), 82 - h, PAL.reed);
  }
  // birds group (swallows)
  const birds = makeGrid(70, 30);
  const birdShape = (gx, gy, size = 1) => {
    rectPx(birds, gx, gy, 1, 1, PAL.bird);
    rectPx(birds, gx - 1, gy - 1, 1, 1, PAL.bird);
    rectPx(birds, gx - 2, gy - 2, 1, 1, PAL.bird);
    rectPx(birds, gx + 1, gy - 1, 1, 1, PAL.bird);
    rectPx(birds, gx + 2, gy - 2, 1, 1, PAL.bird);
    if (size > 1) {
      rectPx(birds, gx - 3, gy - 3, 1, 1, PAL.bird);
      rectPx(birds, gx + 3, gy - 3, 1, 1, PAL.bird);
      setPx(birds, gx, gy + 1, PAL.birdHi);
    }
  };
  const br = seededRandom(hashString(`${id}:birds`));
  for (let k = 0; k < 9; k += 1) {
    birdShape(8 + Math.floor(br() * 56), 4 + Math.floor(br() * 20), k % 3 === 0 ? 2 : 1);
  }
  const birdLeft = 82 * CELL;
  const birdTop = 20 * CELL;
  // cyclists group
  const cyclistGrid = (seed, color) => {
    const g = makeGrid(16, 10);
    circlePx(g, 3, 7, 2, PAL.bird);
    circlePx(g, 11, 7, 2, PAL.bird);
    setPx(g, 3, 7, PAL.birdHi);
    setPx(g, 11, 7, PAL.birdHi);
    linePx(g, 3, 7, 7, 5, color);
    linePx(g, 7, 5, 11, 7, color);
    linePx(g, 7, 5, 7, 2, color);
    rectPx(g, 6, 0, 2, 2, color);
    rectPx(g, 8, 3, 1, 1, PAL.bird);
    return g;
  };
  const cyclists = `<g transform="translate(${46 * CELL} ${78 * CELL})"><g id="${id}-cyclists">${gridSvg(cyclistGrid('a', '#c08a52'))}</g></g><g transform="translate(${84 * CELL} ${78 * CELL})"><g id="${id}-cyclists2">${gridSvg(cyclistGrid('b', '#7b8b98'))}</g></g>`;
  // warm skyline windows
  const lights = makeGrid();
  const lr = seededRandom(hashString(`${id}:lights`));
  for (let x = 94; x < COLS - 2; x += 1) {
    for (let y = 46; y < 58; y += 1) {
      if (lr() < 0.045) setPx(lights, x, y, lr() < 0.4 ? PAL.window : PAL.windowDim);
    }
  }
  const glints = glintGrid(id, 58, { count: 135, warmColumn: [128, 7] });
  const inner = `
    <g id="${id}-bg">${gridSvg(bg)}</g>
    <g id="${id}-stars" opacity="0.6">${starLayer(seededRandom(hashString(`${id}:stars`)), { count: 14, maxY: 30 * CELL })}</g>
    <g id="${id}-glints">${gridSvg(glints)}</g>
    <g id="${id}-lights" opacity="0">${gridSvg(lights)}</g>
    <g transform="translate(${birdLeft} ${birdTop})"><g id="${id}-birds" opacity="0.92">${gridSvg(birds)}</g></g>
    ${cyclists}`;
  const t2 = cappedTime(T[1] ?? (T[0] ?? 0.4) + 2, duration, 0.8);
  const twinkle = repeatCycles(duration, 1.2, 0.3);
  const script = `
    tl.fromTo("#${id}-glints", { x: 0 }, { x: -70, duration: ${round(duration, 2)}, ease: "none" }, 0);
    tl.fromTo("#${id}-birds", { x: 0, y: 0 }, { x: ${round(16 * CELL, 2)}, y: ${round(-2 * CELL, 2)}, duration: ${round(duration, 2)}, ease: "none" }, 0);
    tl.fromTo("#${id}-cyclists", { x: 0 }, { x: ${round(14 * CELL, 2)}, duration: ${round(duration, 2)}, ease: "none" }, 0);
    tl.fromTo("#${id}-cyclists2", { x: 0 }, { x: ${round(10 * CELL, 2)}, duration: ${round(duration, 2)}, ease: "none" }, 0);
    tl.fromTo("#${id}-lights", { opacity: 0 }, { opacity: 1, duration: 0.9, ease: "power2.out" }, ${round(Math.max(0.8, t2 - 0.1), 2)});
    tl.to("#${id}-stars", { opacity: 0.28, duration: 1.2, ease: "sine.inOut", yoyo: true, repeat: ${twinkle} }, 0.3);`;
  return { inner, script, motif: 'river' };
}

const MOTIFS = {
  train: trainMotif,
  bridge: bridgeMotif,
  zhengding: zhengdingMotif,
  xibaipo: xibaipoMotif,
  river: riverMotif,
};

export const PIXEL_MOTIFS = Object.keys(MOTIFS);

export function buildPixelGrainScene(ctx) {
  const { scene, project, timing, width: W, height: H } = ctx;
  const id = scene.id;
  const duration = scene.duration;
  const portrait = H > W;
  const square = H === W;
  const isLast = scene.index === timing.scenes.length - 1;
  const T = scene.lines.map((line) => localStart(scene, line));
  const rngSeed = hashString(`pixel-grain:${id}:${scene.title}`);
  const motifKey = pickMotif(scene, project);
  const motif = MOTIFS[motifKey]({
    id,
    scene,
    T,
    duration,
    rng: seededRandom(rngSeed),
  });

  const safeX = portrait ? 130 : square ? Math.round(W * 0.1) : 192;
  const copyTop = portrait ? 300 : 160;
  const copyWidth = portrait ? 640 : square ? W - safeX * 2 : Math.min(960, W - safeX * 2);
  const titleBase = portrait ? 74 : square ? 84 : 92;
  const maxChars = Math.max(4, Math.floor(copyWidth / (titleBase * 0.95)));
  const titleLines = wrapTitle(scene.title || project.title || scene.id, maxChars);
  const maxLineWidth = Math.max(1, ...titleLines.map((line) => displayWidth(line)));
  const titleSize = Math.max(50, Math.min(titleBase, Math.floor(copyWidth / maxLineWidth)));
  const chapter = `${project.title || ''}${project.title ? ' · ' : ''}${pad2(scene.index + 1)} / ${pad2(timing.scenes.length)}`;

  const grainA = noiseDataUri(`${id}:a`);
  const grainB = noiseDataUri(`${id}:b`);
  const grainC = noiseDataUri(`${id}:c`);

  const art = `<svg id="${id}-svg" class="pg-svg" viewBox="0 0 ${CELL_W} ${CELL_H}" width="${CELL_W}" height="${CELL_H}" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" aria-hidden="true">${motif.inner}</svg>`;

  const css = `
#root { background: #060a12; color: #f2e8d5; font-family: ${FONT_SANS}; }
.pg-art { position: absolute; inset: 0; z-index: 0; overflow: hidden; background: #060a12; }
.pg-svg { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.pg-vignette { position: absolute; inset: 0; z-index: 3; background: radial-gradient(ellipse at 50% 46%, transparent 42%, rgba(2, 4, 8, 0.6) 100%); pointer-events: none; }
.pg-scan { position: absolute; inset: 0; z-index: 4; background: repeating-linear-gradient(0deg, rgba(0, 0, 0, 0.2) 0 1px, transparent 1px 3px); opacity: 0.35; pointer-events: none; }
.pg-grain { position: absolute; inset: -8%; z-index: 5; background-repeat: repeat; pointer-events: none; }
.pg-grain-a { background-image: ${grainA}; background-size: 150px 150px; opacity: 0.1; }
.pg-grain-b { background-image: ${grainB}; background-size: 165px 165px; opacity: 0.09; }
.pg-grain-c { background-image: ${grainC}; background-size: 135px 135px; opacity: 0.08; }
.pg-copy { position: absolute; left: ${safeX}px; top: ${copyTop}px; width: ${copyWidth}px; z-index: 8; }
.pg-chapter { display: flex; align-items: center; gap: 14px; font-family: ${FONT_MONO}; font-size: 28px; letter-spacing: 2px; color: #e0a15a; }
.pg-chapter .bar { display: block; width: 34px; height: 4px; background: #e0a15a; }
.pg-cursor { display: block; width: 12px; height: 22px; background: #e0a15a; }
.pg-title { margin: 16px 0 0; font-size: ${titleSize}px; line-height: 1.12; font-weight: 700; letter-spacing: 0.015em; color: #f2e8d5; text-shadow: 4px 4px 0 rgba(0, 0, 0, 0.55); }
.pg-line { display: block; overflow: hidden; padding: 0.04em 0; }
.pg-line-in { display: inline-block; }
.pg-curtain { position: absolute; inset: 0; z-index: 12; background: #04060b; opacity: 1; pointer-events: none; }
`;

  const titleMarkup = titleLines
    .map(
      (line, index) =>
        `<span class="pg-line" data-layout-allow-overflow><span class="pg-line-in" id="${id}-title-${index}">${esc(line)}</span></span>`,
    )
    .join('');

  const body = `${sceneRoot({ id, width: W, height: H })}
  <div class="pg-art" id="${id}-art" data-layout-ignore>${art}</div>
  <div class="pg-vignette" data-layout-ignore></div>
  <div class="pg-scan" data-layout-ignore></div>
  <div class="pg-grain pg-grain-a" id="${id}-grain-a" data-layout-ignore></div>
  <div class="pg-grain pg-grain-b" id="${id}-grain-b" data-layout-ignore></div>
  <div class="pg-grain pg-grain-c" id="${id}-grain-c" data-layout-ignore></div>
  <div class="pg-copy" id="${id}-copy">
    <div class="pg-chapter" id="${id}-chapter"><span class="bar"></span><span>${esc(chapter)}</span><span class="pg-cursor" id="${id}-cursor"></span></div>
    <h1 class="pg-title" id="${id}-title">${titleMarkup}</h1>
  </div>
  <div class="pg-curtain" id="${id}-curtain" data-layout-ignore></div>
</div>`;

  const titleTweens = titleLines
    .map(
      (_, index) =>
        `tl.fromTo("#${id}-title-${index}", { y: 40, opacity: 0 }, { y: 0, opacity: 1, duration: 0.85, ease: "power3.out" }, ${round(0.3 + index * 0.09, 2)});`,
    )
    .join('\n    ');
  const grainRepeats = (mult) => Math.max(1, Math.floor((duration - 0.5) / 0.09) - 1 + (mult || 0));
  const curtainOut = isLast
    ? ''
    : `\n    tl.to("#${id}-curtain", { opacity: 1, duration: 0.45, ease: "power1.in" }, ${round(Math.max(0, duration - 0.45), 2)});`;
  const script = `
    ${motif.script}
    tl.fromTo("#${id}-chapter", { opacity: 0, x: -14 }, { opacity: 1, x: 0, duration: 0.5, ease: "power2.out" }, 0.16);
    tl.to("#${id}-cursor", { opacity: 0, duration: 0.5, ease: "steps(1)", yoyo: true, repeat: ${Math.max(1, Math.floor((duration - 1.1) / 0.5) - 1)} }, 0.9);
    ${titleTweens}
    tl.fromTo("#${id}-curtain", { opacity: 1 }, { opacity: 0, duration: 0.7, ease: "power1.out" }, 0);${curtainOut}
    tl.to("#${id}-grain-a", { opacity: 0.23, duration: 0.09, ease: "steps(1)", yoyo: true, repeat: ${grainRepeats(0)} }, 0.12);
    tl.to("#${id}-grain-b", { opacity: 0.17, duration: 0.09, ease: "steps(1)", yoyo: true, repeat: ${grainRepeats(-1)} }, 0.15);
    tl.to("#${id}-grain-c", { opacity: 0.15, duration: 0.09, ease: "steps(1)", yoyo: true, repeat: ${grainRepeats(-2)} }, 0.18);
    tl.to("#${id}-grain-c", { x: -24, duration: ${round(duration, 2)}, ease: "none" }, 0);
`;

  return wrapScene({ id, css, body, script });
}
