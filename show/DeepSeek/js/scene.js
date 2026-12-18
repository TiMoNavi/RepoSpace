/* RepoSpace × DeepSeek — 16:9 spatial room composition.
 *
 * Core data + layout come from PICO (js/pico-atlas.js, js/pico-galaxy.js).
 * The hero nebula uses RepoSpace/PICO Web's galaxy-3d point shader + gravity shells
 * (js/pico-web-nebula.js, copied reference at reference/picoweb/galaxy-3d-client.js).
 * Room, seated developer, wide desk, six floating PICO displays and desktop tree are the
 * DeepSeek composition layer. All changes live under DeepSeek/; no upstream source
 * file is modified.
 */
(function () {
  'use strict';
  const PICO = window.PICO;
  const W = 1920, H = 1080;
  const params = new URLSearchParams(location.search);
  const STILL = params.has('still');
  const $ = (sel) => document.querySelector(sel);
  const HERO_POS = [3.4, 2.4, 5.1];
  const HERO_TARGET = [-0.05, 1.52, -0.5];
  const HERO_FOV = 36;
  // Final art-direction constants for the 16:9 composition
  const TREE = {
    // the PICO dependency tree is placed inside the right-hand nebula cluster
    position: [1.60, 1.50, 0.20],
    rotationY: 1.05,
    scale: [0.45, 0.50, 0.45],
    pointScale: 3.5,
    opacity: 0.84,
  };
  const NEBULA = {
    // PICO's six galaxy clusters are re-composed as a star-dust halo around the developer.
    // Local core offsets around NEBULA.center; [代码分析, 验证域, 图表渲染, 解说演示, 命令入口, 工具迁移].
    center: [-0.25, 1.72, 0.0],
    corePositions: [
      [-2.0, 0.14, 0.15],
      [-1.28, 0.04, 1.72],
      [0.42, -0.48, 2.08],
      [1.92, 0.08, 0.35],
      [1.18, 0.58, -1.78],
      [-0.76, 0.48, -1.98],
    ],
    stageScale: 0.108,
    // screen-space capsule around the seated developer; nebula overlapping it turns more transparent
    personMask: {
      top: [-0.50, 1.62, -0.02], topRadius: 0.30,
      bottom: [-0.50, 0.40, -0.02], bottomRadius: 0.45,
      softRatio: 0.48, min: 0.15,
    },
  };
  const PI = Math.PI, TAU = PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => t * t * (3 - 2 * t);
  const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  const COLORS = {
    bg: 0x02050c,
    cyan: 0x5ce8ff,
    ice: 0xcaf8ff,
    teal: 0x35ffd0,
    amber: 0xffb35c,
    violet: 0xbda8ff,
    magenta: 0xff8fb1,
    wall: 0x05111d,
    steel: 0x183044,
  };

  const KEYFRAMES = [
    { t: 0.00, pos: [10.8, 6.5, 12.8], target: [-0.1, 2.0, -0.75], fov: 31 },
    { t: 0.56, pos: [6.1, 3.95, 8.7], target: [-0.08, 1.78, -0.55], fov: 34 },
    { t: 1.00, pos: HERO_POS, target: HERO_TARGET, fov: HERO_FOV },
  ];

  const state = {
    labelsHidden: false,
    introStart: 0,
    introDone: STILL,
    startTime: performance.now(),
    labelsShown: STILL,
  };

  let renderer, scene, camera, controls;
  let atlasTree, nebula, codeTagGroup, treeAnchorVec, archAnchorVec, nebulaAnchorVec;
  let labelDefs = [];
  let dustGroup;
  let clockStart = performance.now();

  // -------------------------------------------------------------------------
  // Canvas 2D helpers
  // -------------------------------------------------------------------------
  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function hexToRgb(hex) {
    const n = parseInt(hex.replace('#', ''), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgba(hex, a) {
    const [r, g, b] = hexToRgb(hex);
    return `rgba(${r},${g},${b},${a})`;
  }
  function drawSpacedText(ctx, text, x, y, spacing) {
    let cursor = x;
    for (const ch of text) {
      ctx.fillText(ch, cursor, y);
      cursor += ctx.measureText(ch).width + spacing;
    }
    return cursor;
  }

  // -------------------------------------------------------------------------
  // PICO Web/PICO 2D panels — source tree, functional architecture, local sequence
  // Triggered by the same PICO PlanarDiagrams.kt source data and palette.
  // -------------------------------------------------------------------------
  const PICO_PALETTE = ['#C9B8FF', '#FF8FB1', '#70C6D8', '#FF3B6B'];
  const FONT_CN = '"Noto Sans CJK SC", "Noto Sans SC", sans-serif';
  const FONT_MONO = '"JetBrains Mono", "Chakra Petch", monospace';

  function fitText(ctx, text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let out = text;
    while (out.length > 1 && ctx.measureText(out + '…').width > maxWidth) out = out.slice(0, -1);
    return out + '…';
  }

  function drawScreenBase(ctx, opts) {
    const accent = opts.accent || PICO_PALETTE[2];
    const bg = ctx.createRadialGradient(660, 330, 30, 640, 360, 820);
    bg.addColorStop(0, '#071b2e');
    bg.addColorStop(0.58, '#04111f');
    bg.addColorStop(1, '#020812');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1280, 720);

    ctx.strokeStyle = 'rgba(95,204,232,0.045)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= 1280; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 720); ctx.stroke(); }
    for (let y = 0; y <= 720; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(1280, y); ctx.stroke(); }

    ctx.save();
    ctx.strokeStyle = 'rgba(92,232,255,0.30)';
    ctx.lineWidth = 2;
    roundRect(ctx, 5, 5, 1270, 710, 16);
    ctx.stroke();
    ctx.restore();

    // header (larger type so the angled side screens stay legible in 4K)
    ctx.save();
    ctx.shadowColor = accent;
    ctx.shadowBlur = 14;
    ctx.fillStyle = accent;
    ctx.beginPath(); ctx.arc(48, 58, 6, 0, TAU); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#ecfcff';
    ctx.font = `700 49px ${FONT_CN}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(opts.cn, 66, 74);
    ctx.fillStyle = accent;
    ctx.font = `600 17px ${FONT_MONO}`;
    drawSpacedText(ctx, opts.en, 68, 102, 2.4);

    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(211,244,252,0.9)';
    ctx.font = `600 14px ${FONT_MONO}`;
    ctx.fillText(opts.badge || '', 1236, 57);
    ctx.fillStyle = 'rgba(146,210,229,0.7)';
    ctx.font = `500 12px ${FONT_MONO}`;
    ctx.fillText(opts.badge2 || '', 1236, 81);
    ctx.textAlign = 'left';

    ctx.strokeStyle = 'rgba(104,210,236,0.24)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(44, 124); ctx.lineTo(1236, 124); ctx.stroke();
    ctx.fillStyle = accent; ctx.fillRect(44, 122, 92, 4);
    // corner ticks
    ctx.strokeStyle = 'rgba(143,233,252,0.45)'; ctx.lineWidth = 1.5;
    [[23, 23, 1, 1], [1257, 23, -1, 1], [23, 697, 1, -1], [1257, 697, -1, -1]].forEach(([x, y, sx, sy]) => {
      ctx.beginPath(); ctx.moveTo(x + 18 * sx, y); ctx.lineTo(x, y); ctx.lineTo(x, y + 18 * sy); ctx.stroke();
    });

    ctx.strokeStyle = 'rgba(104,210,236,0.22)';
    ctx.beginPath(); ctx.moveTo(44, 680); ctx.lineTo(1236, 680); ctx.stroke();
    ctx.fillStyle = 'rgba(170,224,239,0.62)';
    ctx.font = `500 13.5px ${FONT_MONO}`;
    ctx.fillText(opts.footerL || '', 46, 703);
    ctx.textAlign = 'right';
    ctx.fillStyle = accent;
    ctx.fillText(opts.footerR || '', 1234, 703);
    ctx.textAlign = 'left';
  }

  function drawNodeCard(ctx, x, y, w, h, accent, title, detail, indexLabel, opts) {
    opts = opts || {};
    const titleSize = opts.titleSize || 26;
    const detailSize = opts.detailSize || 13;
    const indexSize = opts.indexSize || 12;
    const titleDy = opts.titleDy || (detail ? 44 : h / 2 + titleSize * 0.34);
    const detailDy = opts.detailDy || 68;
    const indexDy = opts.indexDy || 21;
    ctx.save();
    ctx.shadowColor = rgba(accent, 0.38);
    ctx.shadowBlur = 12;
    const grad = ctx.createLinearGradient(x, y, x, y + h);
    grad.addColorStop(0, 'rgba(11,37,58,0.97)');
    grad.addColorStop(1, 'rgba(4,17,31,0.98)');
    ctx.fillStyle = grad;
    roundRect(ctx, x, y, w, h, 10); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = rgba(accent, 0.82); ctx.lineWidth = Math.max(1.8, h * 0.018);
    roundRect(ctx, x, y, w, h, 10); ctx.stroke();
    ctx.fillStyle = accent; ctx.fillRect(x + 14, y, w - 28, 3.4);
    ctx.fillStyle = 'rgba(255,255,255,0.055)';
    roundRect(ctx, x + 8, y + 8, w - 16, h - 16, 6); ctx.fill();
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#f0fdff';
    ctx.font = `700 ${titleSize}px ${FONT_CN}`;
    ctx.fillText(fitText(ctx, title, w - 64), x + 16, y + titleDy);
    if (detail) {
      ctx.fillStyle = 'rgba(166,226,243,0.82)';
      ctx.font = `500 ${detailSize}px ${FONT_MONO}`;
      ctx.fillText(fitText(ctx, detail, w - 30), x + 16, y + detailDy);
    }
    if (indexLabel) {
      ctx.fillStyle = rgba(accent, 0.85);
      ctx.font = `600 ${indexSize}px ${FONT_MONO}`;
      ctx.textAlign = 'right';
      ctx.fillText(indexLabel, x + w - 12, y + indexDy);
      ctx.textAlign = 'left';
    }
  }

  function createTreePanel(data) {
    const canvas = document.createElement('canvas');
    canvas.width = 1280; canvas.height = 720;
    const ctx = canvas.getContext('2d');
    drawScreenBase(ctx, {
      accent: PICO_PALETTE[2], cn: '源码目录', en: 'SOURCE TREE',
      badge: 'PICO · 33 NODES · FILE TREE', badge2: 'ARCHIFY SOURCE TREE',
      footerL: '635 FILES · SELECTED STRUCTURE · FULL INDEX LOCAL', footerR: 'PICO / REPOSPACE',
    });
    const nodes = data.nodes || [];
    if (!nodes.length) return canvas;
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const root = nodes[0];
    const depthOf = (n) => { let d = 0, p = n.parent; while (p && byId.has(p)) { d++; p = byId.get(p).parent; } return d; };
    const wantedLabels = ['assets/', 'bin/', 'modules/', 'renderers/', 'schemas/', 'scripts/', 'story/', 'explainer/', 'examples/', 'pr/',
      'cli/', 'code-analysis/', 'extract/', 'architecture/', 'shared/', 'sequence/'];
    const picked = nodes.filter((n) => wantedLabels.includes(n.label));

    ctx.fillStyle = 'rgba(6,20,35,0.84)';
    roundRect(ctx, 44, 135, 1192, 524, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(92,210,238,0.15)'; ctx.lineWidth = 1;
    roundRect(ctx, 44, 135, 1192, 524, 12); ctx.stroke();

    drawNodeCard(ctx, 430, 136, 420, 54, PICO_PALETTE[2], root.label, root.sublabel, 'ROOT',
      { titleSize: 28, detailSize: 12.5, indexSize: 11.5, titleDy: 34, detailDy: 48, indexDy: 20 });
    ctx.strokeStyle = 'rgba(112,198,216,0.5)'; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(640, 190); ctx.lineTo(640, 198); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(322, 198); ctx.lineTo(958, 198); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(322, 198); ctx.lineTo(322, 206); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(958, 198); ctx.lineTo(958, 206); ctx.stroke();

    const colLeft = 58, colRight = 650, colW = 568;
    picked.forEach((n, i) => {
      const col = i < 8 ? 0 : 1, row = i % 8;
      const x0 = col === 0 ? colLeft : colRight;
      const depth = depthOf(n);
      const indent = Math.min(3, Math.max(0, depth - 1)) * 22;
      const ry = 208 + row * 48;
      const accent = PICO_PALETTE[depth % PICO_PALETTE.length];
      const x = x0 + 10 + indent, w = colW - 20 - indent;
      ctx.fillStyle = 'rgba(10,34,54,0.78)';
      roundRect(ctx, x, ry, w, 41, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(108,204,230,0.16)'; ctx.lineWidth = 1.2;
      roundRect(ctx, x, ry, w, 41, 7); ctx.stroke();
      ctx.fillStyle = accent; ctx.fillRect(x, ry, 3, 41);
      if (depth > 1) {
        ctx.fillStyle = rgba(accent, 0.72);
        ctx.font = `600 24px ${FONT_MONO}`;
        ctx.fillText('└', x - 20, ry + 29);
      }
      const meta = (n.sublabel || '').split(' · ')[0];
      ctx.font = `500 13.5px ${FONT_MONO}`;
      const metaW = meta ? ctx.measureText(meta).width + 12 : 0;
      ctx.fillStyle = '#ecfcff';
      ctx.font = `500 27px ${FONT_CN}`;
      ctx.fillText(fitText(ctx, n.label, w - 34 - metaW), x + 15, ry + 29);
      if (meta) {
        ctx.fillStyle = 'rgba(154,219,237,0.62)';
        ctx.font = `500 13.5px ${FONT_MONO}`;
        ctx.textAlign = 'right';
        ctx.fillText(meta, x + w - 12, ry + 28);
        ctx.textAlign = 'left';
      }
    });
    ctx.fillStyle = 'rgba(150,217,236,0.55)';
    ctx.font = `500 13px ${FONT_MONO}`;
    ctx.fillText('ROOT + 16 SELECTED NODES · MODULES / RENDERERS EXPANDED', 48, 674);
    return canvas;
  }

  function createArchitecturePanel(data, immersive3d) {
    const canvas = document.createElement('canvas');
    canvas.width = 1600; canvas.height = 900;
    const s = 1600 / 1280;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(s, 0, 0, s, 0, 0);
    drawScreenBase(ctx, {
      accent: PICO_PALETTE[2], cn: '功能架构', en: 'FUNCTIONAL ARCHITECTURE',
      badge: 'PICO · 6 COMPONENTS · 15 DEPENDENCIES', badge2: 'LIVE ARCHITECTURE GRAPH',
      footerL: 'REAL-TIME FUNCTIONAL ARCHITECTURE', footerR: 'REPOSPACE / ARCHIFY',
    });
    const components = data.components.concat([{ id: 'derived-shared-core', type: 'derived', label: '\u5171\u4eab\u6838\u5fc3', sublabel: 'Shared Runtime · derived view' }]);
    const connections = data.connections.concat([
      { from: 'feature-c29939d99d54', to: 'derived-shared-core', label: 'shared services' },
      { from: 'feature-47301e8ef731', to: 'derived-shared-core', label: 'shared render core' },
      { from: 'feature-3110003a15f1', to: 'derived-shared-core', label: 'shared runtime' },
    ]);
    const layout = [[0.25, 0.24], [0.50, 0.24], [0.75, 0.24], [0.25, 0.76], [0.50, 0.76], [0.75, 0.76]];
    const bodyX = 150, bodyY = 145, bodyW = 980, bodyH = 474;
    const pos = components.map((_, i) => ({
      x: bodyX + layout[i % layout.length][0] * bodyW,
      y: bodyY + layout[i % layout.length][1] * bodyH,
    }));
    const cardW = 236, cardH = 100;
    if (!immersive3d) connections.forEach((edge, idx) => {
      const a = pos[components.findIndex((c) => c.id === edge.from)];
      const b = pos[components.findIndex((c) => c.id === edge.to)];
      if (!a || !b) return;
      const accent = PICO_PALETTE[idx % PICO_PALETTE.length];
      ctx.save();
      ctx.strokeStyle = rgba(accent, 0.58); ctx.lineWidth = 2.8;
      ctx.shadowColor = accent; ctx.shadowBlur = 10;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.restore();
      const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
      const t = Math.min(0.46, 160 / len);
      ctx.fillStyle = accent;
      ctx.beginPath(); ctx.arc(a.x + dx * t, a.y + dy * t, 3.4, 0, TAU); ctx.fill();
    });
    if (!immersive3d) components.forEach((component, idx) => {
      const p = pos[idx];
      drawNodeCard(ctx, p.x - cardW / 2, p.y - cardH / 2, cardW, cardH,
        PICO_PALETTE[idx % PICO_PALETTE.length], component.label, component.sublabel, '0' + (idx + 1),
        { titleSize: 34, detailSize: 14.5, indexSize: 15, titleDy: 55, detailDy: 85, indexDy: 24 });
    });
    return canvas;
  }

  function createSequencePanel(data) {
    const canvas = document.createElement('canvas');
    canvas.width = 1280; canvas.height = 720;
    const ctx = canvas.getContext('2d');
    drawScreenBase(ctx, {
      accent: PICO_PALETTE[1], cn: '局部时序图', en: 'LOCAL SEQUENCE',
      badge: `PICO · ${data.participants.length} PARTICIPANTS · ${data.messages.length} MESSAGES`, badge2: 'CALL FLOW',
      footerL: 'ARCHIFY CLI → INTERACTIVE HTML', footerR: 'PICO / REPOSPACE',
    });
    const participants = data.participants || [];
    const messages = (data.messages || []).slice().sort((a, b) => a.y - b.y);
    if (!participants.length) return canvas;
    const labels = new Map(participants.map((p) => [p.id, p.label]));
    const x0 = 84, x1 = 1196;
    const step = (x1 - x0) / Math.max(1, participants.length - 1);
    const xs = participants.map((_, i) => x0 + i * step);

    // participant cards
    participants.forEach((p, i) => {
      const accent = PICO_PALETTE[i % PICO_PALETTE.length];
      const cx = xs[i], y = 136, w = Math.min(130, step - 8), h = 48;
      ctx.fillStyle = 'rgba(7,27,44,0.97)';
      roundRect(ctx, cx - w / 2, y, w, h, 8); ctx.fill();
      ctx.strokeStyle = rgba(accent, 0.74); ctx.lineWidth = 1.6;
      roundRect(ctx, cx - w / 2, y, w, h, 8); ctx.stroke();
      ctx.fillStyle = accent; ctx.fillRect(cx - w / 2 + 9, y, w - 18, 2.6);
      ctx.fillStyle = 'rgba(144,214,233,0.6)';
      ctx.font = `500 10px ${FONT_MONO}`;
      ctx.fillText('0' + (i + 1), cx - w / 2 + 8, y + 15);
      const ascii = /^[\x20-\x7E]+$/.test(p.label);
      ctx.font = ascii ? `600 16.5px ${FONT_MONO}` : `700 19px ${FONT_CN}`;
      ctx.fillStyle = '#edfdff'; ctx.textAlign = 'center';
      ctx.fillText(fitText(ctx, p.label, w - 14), cx, y + 31);
      if (p.sublabel) {
        ctx.fillStyle = 'rgba(151,214,233,0.62)';
        ctx.font = `500 9.5px ${FONT_MONO}`;
        ctx.fillText(fitText(ctx, p.sublabel, w - 12), cx, y + 43);
      }
      ctx.textAlign = 'left';
    });

    // lifelines
    ctx.save();
    ctx.setLineDash([4, 5]);
    participants.forEach((p, i) => {
      ctx.strokeStyle = rgba(PICO_PALETTE[i % PICO_PALETTE.length], 0.38);
      ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(xs[i], 190); ctx.lineTo(xs[i], 656); ctx.stroke();
    });
    ctx.restore();

    const yMin = 180, yMax = 702;
    const yA = 238, yB = 634;
    messages.forEach((m) => {
      const fi = participants.findIndex((p) => p.id === m.from);
      const ti = participants.findIndex((p) => p.id === m.to);
      if (fi < 0 || ti < 0) return;
      const ax = xs[fi], bx = xs[ti];
      const ay = yA + (m.y - yMin) / (yMax - yMin) * (yB - yA);
      const accent = (m.variant === 'return' || m.variant === 'response') ? PICO_PALETTE[2] :
        ((m.variant === 'error' || m.variant === 'warning') ? PICO_PALETTE[3] : PICO_PALETTE[1]);
      ctx.strokeStyle = rgba(accent, 0.9); ctx.fillStyle = accent; ctx.lineWidth = 2.8;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, ay); ctx.stroke();
      const dir = bx >= ax ? 1 : -1;
      ctx.beginPath();
      ctx.moveTo(bx, ay); ctx.lineTo(bx - dir * 12, ay - 6.4); ctx.lineTo(bx - dir * 12, ay + 6.4); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.arc(ax, ay, 3.8, 0, TAU); ctx.fill();

      const isAscii = /^[\x20-\x7E]+$/.test(m.label || '');
      ctx.font = isAscii ? `500 14.5px ${FONT_MONO}` : `500 16.5px ${FONT_CN}`;
      const tw = ctx.measureText(m.label).width;
      const cx = (ax + bx) / 2;
      const labelY = ay - 10;
      ctx.fillStyle = 'rgba(3,13,24,0.9)';
      roundRect(ctx, cx - tw / 2 - 8, labelY - 17, tw + 16, 24, 5); ctx.fill();
      ctx.strokeStyle = rgba(accent, 0.26); ctx.lineWidth = 1;
      roundRect(ctx, cx - tw / 2 - 8, labelY - 17, tw + 16, 24, 5); ctx.stroke();
      ctx.fillStyle = 'rgba(224,248,255,0.95)';
      ctx.textAlign = 'center';
      ctx.fillText(m.label, cx, labelY);
      ctx.textAlign = 'left';
    });
    return canvas;
  }

  function createPicoScreen(kind, immersive3d) {
    if (kind === 'tree') return createTreePanel(PICO_RAW.fileTree);
    if (kind === 'sequence') return createSequencePanel(PICO_RAW.localSequence);
    return createArchitecturePanel(PICO_RAW.functionalArchitecture, immersive3d);
  }

  function buildArchitectureHologram(parent, sw, sh, data) {
    const components = data.components.concat([{ id: 'derived-shared-core', label: '\u5171\u4eab\u6838\u5fc3', sublabel: 'SHARED RUNTIME · DERIVED' }]);
    const connections = data.connections.concat([
      { from: 'feature-c29939d99d54', to: 'derived-shared-core' },
      { from: 'feature-47301e8ef731', to: 'derived-shared-core' },
      { from: 'feature-3110003a15f1', to: 'derived-shared-core' },
    ]);
    const layout = [[-0.30, 0.14], [0, 0.14], [0.30, 0.14], [-0.30, -0.14], [0, -0.14], [0.30, -0.14]];
    const positions = layout.map(([x, y], i) => new THREE.Vector3(x * sw, y * sh, 0.052 + (i % 2) * 0.055));

    connections.forEach((edge, i) => {
      const from = components.findIndex((component) => component.id === edge.from);
      const to = components.findIndex((component) => component.id === edge.to);
      if (from < 0 || to < 0) return;
      const a = positions[from].clone();
      const b = positions[to].clone();
      const accent = PICO_PALETTE[i % PICO_PALETTE.length];
      addCylinderBetween(parent, a, b, 0.0032, 0.0032,
        basicMat(parseInt(accent.slice(1), 16), { transparent: true, opacity: 0.68, additive: true }), 6);
      const pulse = new THREE.Mesh(new THREE.SphereGeometry(0.009, 8, 6), basicMat(0xbaf8ff, { additive: true }));
      pulse.position.copy(a).lerp(b, 0.48);
      parent.add(pulse);
    });

    components.forEach((component, index) => {
      const accent = PICO_PALETTE[index % PICO_PALETTE.length];
      const p = positions[index];
      const nodeW = sw * 0.255, nodeH = sh * 0.145;
      const body = addBox(parent, nodeW, nodeH, 0.032, p.x, p.y, p.z,
        stdMat(0x062139, { roughness: 0.26, metalness: 0.62, emissive: parseInt(accent.slice(1), 16), emissiveIntensity: 0.22, transparent: true, opacity: 0.96 }),
        parseInt(accent.slice(1), 16), 0.8, 1.018);
      body.name = 'architecture_node_' + index;

      const labelCanvas = document.createElement('canvas');
      labelCanvas.width = 512; labelCanvas.height = 192;
      const ctx = labelCanvas.getContext('2d');
      ctx.fillStyle = 'rgba(2,14,27,0.88)'; ctx.fillRect(0, 0, 512, 192);
      ctx.fillStyle = accent; ctx.fillRect(0, 0, 512, 7);
      ctx.fillStyle = '#edfbff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `700 47px ${FONT_CN}`; ctx.fillText(component.label, 256, 78);
      ctx.fillStyle = 'rgba(173,224,240,0.86)'; ctx.font = '500 23px ' + FONT_MONO;
      ctx.fillText(index === 5 ? 'SHARED RUNTIME · DERIVED' : component.sublabel, 256, 143);
      const texture = new THREE.CanvasTexture(labelCanvas); texture.encoding = THREE.sRGBEncoding;
      const label = new THREE.Mesh(new THREE.PlaneGeometry(nodeW * 0.93, nodeH * 0.86),
        new THREE.MeshBasicMaterial({ map: texture, transparent: true, toneMapped: false, depthWrite: false }));
      label.position.set(p.x, p.y, p.z + 0.018);
      parent.add(label);
    });
  }

  function buildNebulaCodeTags(fileTree) {
    const group = new THREE.Group();
    group.name = 'nebula_code_tree_labels';
    group.position.set(TREE.position[0], TREE.position[1] + 0.28, TREE.position[2] + 0.18);
    const positions = {
      // Root above the directories, followed by nested folders and source files.
      'Archify 源码': [0, 0.62, 0.20],
      'bin/': [-0.98, 0.32, 0.08], 'modules/': [-0.33, 0.32, -0.02],
      'renderers/': [0.33, 0.32, 0.08], 'schemas/': [0.98, 0.32, -0.02],
      'scripts/': [-0.98, 0.02, 0.10], 'story/': [-0.33, 0.02, 0.12],
      'examples/': [0.33, 0.02, 0.16], 'references/': [0.98, 0.02, 0.16],
      'cli/': [-0.98, -0.27, 0.14], 'code-analysis/': [-0.33, -0.27, 0.14],
      'core/': [-0.33, -0.45, 0.22], 'architecture/': [0.18, -0.27, 0.16],
      'shared/': [0.73, -0.27, 0.18], 'tree/': [1.28, -0.27, 0.18],
      'archify.mjs': [-0.98, -0.53, 0.24], 'index.mjs': [-0.33, -0.63, 0.28],
      'render-architecture.mjs': [0.18, -0.53, 0.24], 'cli.mjs': [0.73, -0.53, 0.27],
      'render-tree.mjs': [1.28, -0.53, 0.25],
    };
    const labels = Object.keys(positions);
    const nodeByLabel = new Map(fileTree.nodes.map((node) => [node.label, node]));
    const selected = labels.map((label) => nodeByLabel.get(label)).filter(Boolean);
    const selectedIds = new Set(selected.map((node) => node.id));
    const colorFor = (node) => node.label === 'Archify 源码' ? 0xffc779 :
      (node.label.endsWith('.mjs') ? 0x7deaff : (node.label.endsWith('/') ? 0x61e7d1 : 0xc7b5ff));

    const links = [];
    selected.forEach((node) => {
      if (!node.parent || !selectedIds.has(node.parent)) return;
      const parent = fileTree.nodes.find((candidate) => candidate.id === node.parent);
      if (!parent) return;
      const a = positions[parent.label], b = positions[node.label];
      if (!a || !b) return;
      links.push(a[0], a[1], a[2] - 0.03, b[0], b[1], b[2] - 0.03);
    });
    addLineSegments(group, links, 0x64dcff, 0.62);

    selected.forEach((node, index) => {
      const [x, y, z] = positions[node.label];
      const isRoot = node.label === 'Archify 源码';
      const width = isRoot ? 0.52 : clamp(0.21 + node.label.length * 0.014, 0.27, 0.60);
      const height = isRoot ? 0.076 : 0.060;
      const color = colorFor(node);
      const canvas = document.createElement('canvas');
      canvas.width = 512; canvas.height = 128;
      const ctx = canvas.getContext('2d');
      const accent = '#' + color.toString(16).padStart(6, '0');
      ctx.save();
      ctx.shadowColor = accent; ctx.shadowBlur = 18;
      const fill = ctx.createLinearGradient(0, 18, 0, 108);
      fill.addColorStop(0, 'rgba(9,30,46,0.94)');
      fill.addColorStop(1, 'rgba(2,12,23,0.96)');
      ctx.fillStyle = fill;
      roundRect(ctx, 8, 14, 496, 88, 44);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = accent; ctx.lineWidth = 3;
      ctx.shadowColor = accent; ctx.shadowBlur = 9;
      roundRect(ctx, 8, 14, 496, 88, 44);
      ctx.stroke(); ctx.shadowBlur = 0;
      // Small pointer makes each chip read as a bubble pinned to its tree branch.
      ctx.beginPath(); ctx.moveTo(246, 98); ctx.lineTo(256, 116); ctx.lineTo(267, 98);
      ctx.closePath(); ctx.fillStyle = 'rgba(4,18,31,0.98)'; ctx.fill();
      ctx.strokeStyle = accent; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(247, 99); ctx.lineTo(266, 99);
      ctx.strokeStyle = 'rgba(4,18,31,0.98)'; ctx.lineWidth = 4; ctx.stroke();
      ctx.beginPath(); ctx.arc(37, 58, 7, 0, TAU);
      ctx.fillStyle = accent; ctx.shadowColor = accent; ctx.shadowBlur = 12; ctx.fill(); ctx.shadowBlur = 0;
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#effcff';
      ctx.font = `${isRoot ? '700 31px' : '600 30px'} ${isRoot ? FONT_CN : FONT_MONO}`;
      ctx.fillText(node.label, 58, 59, 428);
      const texture = new THREE.CanvasTexture(canvas); texture.encoding = THREE.sRGBEncoding;
      const surface = new THREE.Mesh(new THREE.PlaneGeometry(width * 0.94, height * 1.10),
        new THREE.MeshBasicMaterial({ map: texture, transparent: true, toneMapped: false, depthWrite: false, side: THREE.DoubleSide }));
      surface.name = 'code_bubble_' + index + '_' + node.label;
      surface.position.set(x, y, z + 0.014);
      group.add(surface);
    });
    return group;
  }

  // -------------------------------------------------------------------------
  // Geometry helpers
  // -------------------------------------------------------------------------
  function stdMat(color, opts) {
    opts = opts || {};
    return new THREE.MeshStandardMaterial({
      color: color,
      roughness: opts.roughness != null ? opts.roughness : 0.62,
      metalness: opts.metalness != null ? opts.metalness : 0.35,
      emissive: opts.emissive != null ? opts.emissive : 0x000000,
      emissiveIntensity: opts.emissiveIntensity != null ? opts.emissiveIntensity : 0,
      transparent: !!opts.transparent,
      opacity: opts.opacity != null ? opts.opacity : 1,
      side: opts.side || THREE.FrontSide,
      depthWrite: opts.depthWrite !== false,
    });
  }
  function basicMat(color, opts) {
    opts = opts || {};
    return new THREE.MeshBasicMaterial({
      color: color,
      transparent: !!opts.transparent,
      opacity: opts.opacity != null ? opts.opacity : 1,
      blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthWrite: opts.depthWrite !== false,
      side: opts.side || THREE.FrontSide,
      toneMapped: opts.toneMapped === true,
    });
  }
  function addBox(parent, w, h, d, x, y, z, mat, edgeColor, edgeOpacity, edgeScale) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    if (edgeColor != null) {
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(mesh.geometry),
        new THREE.LineBasicMaterial({ color: edgeColor, transparent: true, opacity: edgeOpacity != null ? edgeOpacity : 0.35, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      edges.scale.setScalar(edgeScale || 1.001);
      mesh.add(edges);
    }
    return mesh;
  }
  function addLineSegments(parent, points, color, opacity, additive) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    const mat = new THREE.LineBasicMaterial({
      color: color, transparent: true, opacity: opacity,
      blending: additive === false ? THREE.NormalBlending : THREE.AdditiveBlending,
      depthWrite: false,
    });
    const lines = new THREE.LineSegments(geo, mat);
    parent.add(lines);
    return lines;
  }
  function addGrid(parent, x0, x1, y, z0, z1, stepX, stepZ, color, opacity) {
    const pts = [];
    for (let x = x0; x <= x1 + 1e-4; x += stepX) { pts.push(x, y, z0, x, y, z1); }
    for (let z = z0; z <= z1 + 1e-4; z += stepZ) { pts.push(x0, y, z, x1, y, z); }
    return addLineSegments(parent, pts, color, opacity);
  }
  function addCylinderBetween(parent, a, b, ra, rb, material, radialSegments) {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    const geo = new THREE.CylinderGeometry(rb, ra, len, radialSegments || 12);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.copy(a).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    parent.add(mesh);
    return mesh;
  }
  function addJointSphere(parent, pos, radius, material, seg) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, seg || 16, seg ? seg - 4 : 12), material);
    mesh.position.copy(pos);
    parent.add(mesh);
    return mesh;
  }
  function addRimShell(mesh, color, opacity, scale) {
    const mat = new THREE.MeshBasicMaterial({
      color: color, transparent: true, opacity: opacity, side: THREE.BackSide,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    const shell = new THREE.Mesh(mesh.geometry, mat);
    shell.scale.setScalar(scale || 1.045);
    mesh.add(shell);
    return shell;
  }
  function makeRadialTexture(THREE, color, power) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, rgba(color, 0.9));
    g.addColorStop(0.22, rgba(color, 0.38));
    g.addColorStop(0.55, rgba(color, 0.1));
    g.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  // -------------------------------------------------------------------------
  // Renderer / scene / camera
  // -------------------------------------------------------------------------
  function initEngine() {
    const canvas = $('#scene');
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(W, H, false);
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setClearColor(COLORS.bg, 1);

    scene = new THREE.Scene();
    scene.background = new THREE.Color(COLORS.bg);
    scene.fog = new THREE.FogExp2(0x020611, 0.018);

    camera = new THREE.PerspectiveCamera(HERO_FOV, W / H, 0.1, 120);
    camera.position.set(HERO_POS[0], HERO_POS[1], HERO_POS[2]);
    camera.lookAt(HERO_TARGET[0], HERO_TARGET[1], HERO_TARGET[2]);

    // Restrained studio lighting: cool key, warm rim, low ambient. The monitor gets its own local light.
    scene.add(new THREE.HemisphereLight(0x24556d, 0x010305, 0.18));
    const keyLight = new THREE.DirectionalLight(0xd6efff, 0.36);
    keyLight.position.set(5.5, 6.2, 7.0);
    scene.add(keyLight);
    const warmRim = new THREE.DirectionalLight(0xffb978, 0.27);
    warmRim.position.set(-5.0, 3.4, 2.2);
    scene.add(warmRim);
    const monitorLight = new THREE.PointLight(0x49d8ff, 0.9, 4.2, 2);
    monitorLight.position.set(0.18, 1.58, -0.48);
    scene.add(monitorLight);

    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.target.set(HERO_TARGET[0], HERO_TARGET[1], HERO_TARGET[2]);
    controls.enableDamping = true;
    controls.dampingFactor = 0.055;
    controls.enablePan = true;
    controls.minDistance = 5.2;
    controls.maxDistance = 17;
    controls.minPolarAngle = 0.7;
    controls.maxPolarAngle = 1.48;
    controls.rotateSpeed = 0.42;
    controls.zoomSpeed = 0.7;
    controls.enabled = STILL;
    controls.update();
  }

  // -------------------------------------------------------------------------
  // Room
  // -------------------------------------------------------------------------
  function buildRoom() {
    const room = new THREE.Group();
    room.name = 'room';
    scene.add(room);

    // Floor
    const floorMat = stdMat(0x02060d, { roughness: 0.4, metalness: 0.55, emissive: 0x01060c, emissiveIntensity: 0.35 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(14.4, 12.4), floorMat);
    floor.rotation.x = -PI / 2;
    floor.position.set(0, 0, 0.4);
    room.add(floor);

    addGrid(room, -7.2, 7.2, 0.012, -5.8, 6.6, 1.0, 1.0, 0x1b5b76, 0.22);
    addGrid(room, -7.2, 7.2, 0.016, -5.8, 6.6, 2.0, 2.0, 0x3ea6c8, 0.10);

    // PICO-style circular workbench grid under the composition (ported from CelesketchWorkbench)
    const workbench = new THREE.Group();
    workbench.name = 'pico_workbench_floor_grid';
    workbench.position.set(-0.1, 0.021, -0.18);
    room.add(workbench);
    const R = 3.85;
    const gridR = R * 0.90, step = gridR / 6.5, halfSteps = 6;
    const pts = [], cols = [];
    function pushSeg(ax, az, bx, bz, col) {
      pts.push(ax, 0, az, bx, 0, bz);
      cols.push(col[0], col[1], col[2], col[0], col[1], col[2]);
    }
    for (let k = -halfSteps; k <= halfSteps; k++) {
      const offset = k * step;
      if (Math.abs(offset) >= gridR * 0.96) continue;
      const halfChord = Math.sqrt(Math.max(0, gridR * gridR - offset * offset));
      const isMajor = k % 3 === 0;
      const subCount = 5, subLen = (halfChord * 2) / subCount;
      for (let s = 0; s < subCount; s++) {
        const centerCoord = -halfChord + subLen * (s + 0.5);
        const radialDist = Math.hypot(offset, centerCoord);
        const fade = 1 - smooth(clamp((radialDist - gridR * 0.48) / (gridR * 0.52), 0, 1));
        if (fade <= 0.05) continue;
        const col = isMajor ? [0.84 * fade, 0.94 * fade, 1.0 * fade] : [0.28 * fade, 0.78 * fade, 1.0 * fade];
        pushSeg(-halfChord, offset, halfChord, offset, col);
        pushSeg(offset, -halfChord, offset, halfChord, col);
      }
    }
    const gridGeo = new THREE.BufferGeometry();
    gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    gridGeo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    const gridMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.30, blending: THREE.AdditiveBlending, depthWrite: false });
    workbench.add(new THREE.LineSegments(gridGeo, gridMat));
    // outer rim ring (PICO radiusMeters * .95)
    const rimGeo = new THREE.RingGeometry(R * 0.945, R * 0.952, 128);
    const rim = new THREE.Mesh(rimGeo, basicMat(0x44d8ff, { transparent: true, opacity: 0.26, additive: true, depthWrite: false, side: THREE.DoubleSide }));
    rim.rotation.x = -PI / 2;
    rim.position.y = 0.002;
    workbench.add(rim);
    const rim2 = new THREE.Mesh(new THREE.RingGeometry(R * 0.985, R * 0.988, 128), basicMat(0x8aeaff, { transparent: true, opacity: 0.12, additive: true, depthWrite: false, side: THREE.DoubleSide }));
    rim2.rotation.x = -PI / 2; rim2.position.y = 0.002; workbench.add(rim2);

    // Back wall
    const wallMat = stdMat(0x02070e, { roughness: 0.86, metalness: 0.12, emissive: 0x01050a, emissiveIntensity: 0.4 });
    const back = new THREE.Mesh(new THREE.PlaneGeometry(13.0, 4.8), wallMat);
    back.position.set(0, 2.4, -5.0);
    room.add(back);
    addLineSegments(room, [-6.5, 0, -4.98, 6.5, 0, -4.98, -6.5, 4.8, -4.98, 6.5, 4.8, -4.98, -6.5, 0, -4.98, -6.5, 4.8, -4.98, 6.5, 0, -4.98, 6.5, 4.8, -4.98], 0x3b9fc2, 0.28);
    // back-wall grid
    const bwg = [];
    for (let x = -6; x <= 6; x += 1) bwg.push(x, 0.02, -4.965, x, 4.78, -4.965);
    for (let y = 0; y <= 4.8; y += 0.8) bwg.push(-6.5, y, -4.965, 6.5, y, -4.965);
    addLineSegments(room, bwg, 0x1c6b88, 0.13);
    // wall seams + conduits
    addLineSegments(room, [-5.2, 0, -4.95, -5.2, 4.78, -4.95, -2.42, 0, -4.95, -2.42, 4.78, -4.95, 3.88, 0, -4.95, 3.88, 4.78, -4.95, -6.46, 1.12, -4.95, 6.46, 1.12, -4.95], 0x55cfee, 0.26);
    // vertical data strips on the back wall
    const stripSeeds = [-5.92, -4.62, 2.75, 4.52];
    stripSeeds.forEach((x, si) => {
      const segs = [];
      for (let y = 0.28; y < 3.6; y += 0.24) {
        if (((y * 10 + si * 3) % 5) < 2) segs.push(x, y, -4.94, x, y + 0.12, -4.94);
      }
      addLineSegments(room, segs, si % 2 ? 0xffb35c : 0x56e6ff, 0.18);
    });

    // Left wall
    const left = new THREE.Mesh(new THREE.PlaneGeometry(12.0, 4.8), wallMat);
    left.rotation.y = PI / 2;
    left.position.set(-6.5, 2.4, 0.2);
    room.add(left);
    addLineSegments(room, [-6.48, 0, -5.0, -6.48, 0, 5.8, -6.48, 4.8, -5.0, -6.48, 4.8, 5.8], 0x3b9fc2, 0.28);
    const lwg = [];
    for (let z = -5; z <= 5.8; z += 1) lwg.push(-6.475, 0.02, z, -6.475, 4.78, z);
    for (let y = 0; y <= 4.8; y += 0.8) lwg.push(-6.475, y, -5.0, -6.475, y, 5.8);
    addLineSegments(room, lwg, 0x1c6b88, 0.12);

    // Ceiling beams / conduits, low-key
    const beamMat = stdMat(0x07131f, { roughness: 0.5, metalness: 0.65 });
    // ceiling strip lights (soft, high above the cutaway; no heavy beams across the title area)
    addBox(room, 3.4, 0.018, 0.05, 0.5, 4.66, -1.55, basicMat(0x9af3ff, { opacity: 0.22, transparent: true }), null);
    addBox(room, 2.2, 0.018, 0.045, -2.8, 4.64, 1.1, basicMat(0x67dfff, { opacity: 0.18, transparent: true }), null);

    // Server / storage silhouettes in back-left and back-right corners
    const rackMat = stdMat(0x06121d, { roughness: 0.45, metalness: 0.55, emissive: 0x04121d, emissiveIntensity: 0.4 });
    const rackL = new THREE.Group(); rackL.position.set(-5.62, 0, -4.1); room.add(rackL);
    addBox(rackL, 1.15, 2.75, 0.72, 0, 1.375, 0, rackMat, 0x4eb5d4, 0.28);
    for (let i = 0; i < 5; i++) {
      addBox(rackL, 0.92, 0.025, 0.04, 0, 0.35 + i * 0.48, 0.375, basicMat(i % 2 ? 0x4adfff : 0x8fffe0, { opacity: 0.32, transparent: true }), null);
    }
    const rackR = new THREE.Group(); rackR.position.set(5.35, 0, -4.25); room.add(rackR);
    addBox(rackR, 1.35, 3.2, 0.8, 0, 1.6, 0, rackMat, 0x4eb5d4, 0.3);
    for (let i = 0; i < 6; i++) {
      addBox(rackR, 1.08, 0.025, 0.04, 0, 0.35 + i * 0.47, 0.415, basicMat(i % 3 === 0 ? 0xffb35c : 0x4adfff, { opacity: 0.30, transparent: true }), null);
    }
    // rack indicator dots
    const dotPts = [];
    for (let i = 0; i < 22; i++) {
      dotPts.push(-5.95 + (i % 4) * 0.14, 0.45 + Math.floor(i / 4) * 0.38, -3.72);
    }
    const dotGeo = new THREE.BufferGeometry();
    dotGeo.setAttribute('position', new THREE.Float32BufferAttribute(dotPts, 3));
    const dotMat = new THREE.PointsMaterial({ color: 0x72f2ff, size: 0.035, sizeAttenuation: true, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, map: makeRadialTexture(THREE, '#72f2ff') });
    rackL.add(new THREE.Points(dotGeo, dotMat));

    // Left-half dark textured backdrop with a left→right fade (behind the workstation).
    // A large graphic plane sits just in front of the rear wall so it stays behind the person,
    // monitors and tree instead of dimming them.
    {
      const pc = document.createElement('canvas'); pc.width = 1600; pc.height = 900;
      const px = pc.getContext('2d');
      const base = px.createLinearGradient(0, 0, 1600, 0);
      base.addColorStop(0.0, 'rgba(0,2,6,0.99)');
      base.addColorStop(0.24, 'rgba(0,4,9,0.97)');
      base.addColorStop(0.45, 'rgba(1,6,12,0.88)');
      base.addColorStop(0.65, 'rgba(1,7,13,0.56)');
      base.addColorStop(0.84, 'rgba(2,8,15,0.18)');
      base.addColorStop(1.0, 'rgba(2,8,15,0)');
      px.fillStyle = base; px.fillRect(0, 0, 1600, 900);
      // deep dot matrix
      for (let yy = 14; yy < 900; yy += 26) {
        for (let xx = 12; xx < 1600; xx += 26) {
          const d = ((xx / 26) | 0) % 2 === ((yy / 26) | 0) % 2;
          px.fillStyle = d ? 'rgba(102,191,214,0.19)' : 'rgba(76,145,172,0.09)';
          px.beginPath(); px.arc(xx + (yy % 52 ? 0 : 13), yy, d ? 1.35 : 1.0, 0, Math.PI * 2); px.fill();
        }
      }
      // fine diagonal hatch
      px.save();
      for (let off = -900; off < 1600; off += 26) {
        px.strokeStyle = 'rgba(89,168,196,0.085)'; px.lineWidth = 1;
        px.beginPath(); px.moveTo(off, 900); px.lineTo(off + 900, 0); px.stroke();
      }
      for (let off = 0; off < 2500; off += 44) {
        px.strokeStyle = 'rgba(89,168,196,0.045)'; px.lineWidth = 1;
        px.beginPath(); px.moveTo(off, 0); px.lineTo(off - 900, 900); px.stroke();
      }
      px.restore();
      // large faint contour arcs around the left third
      for (let rr = 150; rr < 860; rr += 74) {
        px.strokeStyle = `rgba(92,190,220,${(0.10 - rr * 0.000085).toFixed(3)})`;
        px.lineWidth = 1.2;
        px.beginPath(); px.arc(360, 430, rr, 0, Math.PI * 2); px.stroke();
      }
      // sparse data bars (kept quiet, like etched panel marks)
      for (let i = 0; i < 24; i++) {
        const yy = 84 + i * 29;
        const len = 110 + ((i * 73) % 230);
        px.fillStyle = i % 5 === 0 ? 'rgba(255,179,92,0.20)' : 'rgba(93,211,240,0.13)';
        px.fillRect(70, yy, len, 2);
      }
      // fade texture to transparent on the right
      px.globalCompositeOperation = 'destination-in';
      const fade = px.createLinearGradient(0, 0, 1600, 0);
      fade.addColorStop(0, 'rgba(0,0,0,1)');
      fade.addColorStop(0.52, 'rgba(0,0,0,0.97)');
      fade.addColorStop(0.72, 'rgba(0,0,0,0.66)');
      fade.addColorStop(0.90, 'rgba(0,0,0,0.16)');
      fade.addColorStop(1, 'rgba(0,0,0,0)');
      px.fillStyle = fade; px.fillRect(0, 0, 1600, 900);
      px.globalCompositeOperation = 'source-over';
      const patTex = new THREE.CanvasTexture(pc);
      patTex.encoding = THREE.sRGBEncoding;
      patTex.minFilter = THREE.LinearFilter;
      patTex.generateMipmaps = false;
      const pat = new THREE.Mesh(
        new THREE.PlaneGeometry(8.8, 4.95),
        new THREE.MeshBasicMaterial({ map: patTex, transparent: true, opacity: 0.96, depthWrite: false, toneMapped: false })
      );
      pat.name = 'left_dark_texture_gradient';
      pat.position.set(-2.18, 2.42, -4.932);
      pat.renderOrder = -2;
      room.add(pat);
    }

    // low platform strip along the back wall
    addBox(room, 12.8, 0.08, 0.16, 0, 0.06, -4.86, beamMat, 0x2d7994, 0.22);
  }

  // -------------------------------------------------------------------------
  // Shortened low-profile desk, six floating PICO displays and keyboard
  // -------------------------------------------------------------------------
  function buildDesk() {
    const desk = new THREE.Group();
    desk.name = 'low_profile_desk';
    scene.add(desk);

    // right edge trimmed from 2.5 to 1.80; left edge kept at -2.95 for the left monitor
    const DESK = { cx: -0.575, cz: -0.48, w: 4.75, d: 1.28, top: 0.7725 };
    const topMat = stdMat(0x071522, { roughness: 0.30, metalness: 0.72, emissive: 0x03101b, emissiveIntensity: 0.65 });
    addBox(desk, DESK.w, 0.055, DESK.d, DESK.cx, 0.745, DESK.cz, topMat, 0x5bdcff, 0.22);
    addBox(desk, DESK.w - 0.16, 0.018, DESK.d - 0.16, DESK.cx, 0.708, DESK.cz,
      stdMat(0x030c15, { roughness: 0.5, metalness: 0.5 }), 0x2a87a5, 0.13);

    // low-profile legs
    const legMat = stdMat(0x0a1b29, { roughness: 0.32, metalness: 0.78 });
    [-2.72, 1.57].forEach((x) => {
      [-0.92, -0.06].forEach((z) => {
        addBox(desk, 0.045, 0.715, 0.045, x, 0.357, z, legMat, 0x3b9dbc, 0.16);
      });
      addBox(desk, 0.045, 0.035, 0.9, x, 0.04, DESK.cz, legMat, 0x3b9dbc, 0.14);
      addBox(desk, 0.03, 0.03, 0.86, x, 0.69, DESK.cz, legMat, 0x3b9dbc, 0.13);
    });
    addBox(desk, DESK.w - 0.2, 0.03, 0.035, DESK.cx, 0.22, -0.92, legMat, 0x3b9dbc, 0.12);

    // contact shadow under desk
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(5.5, 1.8),
      new THREE.MeshBasicMaterial({ map: makeRadialTexture(THREE, '#000000'), transparent: true, opacity: 0.78, depthWrite: false })
    );
    shadow.rotation.x = -PI / 2; shadow.position.set(DESK.cx, 0.022, DESK.cz + 0.04);
    desk.add(shadow);

    // -----------------------------------------------------------------------
    // Triple screen array — reference ctOS nDeck arc: wide centre + two angled sides.
    // Left: 源码目录 / SOURCE TREE      (PICO file-tree.json)
    // Mid:  功能架构 / FUNCTIONAL ARCH  (PICO functional-architecture.json)
    // Right: 局部时序图 / LOCAL SEQUENCE (PICO local-sequence.json)
    // -----------------------------------------------------------------------
    const monitors = [];
    function buildMonitor(kind, x, y, z, rotY, sw, sh, accent, immersive3d) {
      const group = new THREE.Group();
      group.name = 'monitor_' + kind;
      group.position.set(x, y, z);
      group.rotation.y = rotY;
      scene.add(group);

      const canvas = createPicoScreen(kind, immersive3d);
      const tex = new THREE.CanvasTexture(canvas);
      tex.encoding = THREE.sRGBEncoding;
      tex.anisotropy = renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 4;
      const screenMat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, color: new THREE.Color(1.04, 1.08, 1.10), transparent: true, opacity: 0.91, side: THREE.DoubleSide, depthWrite: false });
      const bw = sw + 0.045, bh = sh + 0.045;
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh),
        new THREE.MeshBasicMaterial({ color: 0x0b2940, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }));
      glass.position.z = -0.012;
      group.add(glass);
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), screenMat);
      screen.position.z = 0.028;
      group.add(screen);
      const sheen = new THREE.Mesh(
        new THREE.PlaneGeometry(sw, sh),
        new THREE.MeshBasicMaterial({ color: 0x2b8db5, transparent: true, opacity: 0.04, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
      );
      sheen.position.z = 0.0292;
      group.add(sheen);
      // The thin luminous perimeter marks each screen as a projected interface.
      const hw = bw / 2, hh = bh / 2, zf = 0.033;
      addLineSegments(group, [
        -hw,-hh,zf, hw,-hh,zf,  hw,-hh,zf, hw,hh,zf,
        hw,hh,zf, -hw,hh,zf,  -hw,hh,zf, -hw,-hh,zf,
        -hw,hh*0.78,zf, -hw+0.075,hh*0.78,zf,
        hw,hh*0.78,zf, hw-0.075,hh*0.78,zf,
        -hw,-hh*0.78,zf, -hw+0.075,-hh*0.78,zf,
        hw,-hh*0.78,zf, hw-0.075,-hh*0.78,zf,
      ], accent, 0.78);
      if (immersive3d) buildArchitectureHologram(group, sw, sh, PICO_RAW.functionalArchitecture);

      // soft back glow
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: makeRadialTexture(THREE, '#' + accent.toString(16).padStart(6, '0')), color: 0xffffff, transparent: true, opacity: 0.11,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      }));
      glow.position.set(x, y, z - 0.16);
      glow.scale.set(sw * 2.15, sh * 2.25, 1);
      scene.add(glow);
      monitors.push({ kind, group, screen, screenMat, x, y, z, sw, sh });
    }

    // centre monitor (功能架构) is the tallest; sides angle inward toward the seated developer
    [
      ['tree', -3.02, 1.83, -0.84, 0.44, 1.02, 0.574, 0x70c6d8, false],
      ['architecture', -1.91, 2.03, -1.10, 0.27, 1.06, 0.596, 0xffb35c, false],
      ['sequence', -0.80, 2.14, -1.30, 0.10, 1.10, 0.619, 0xff8fb1, false],
      ['architecture', 0.31, 2.14, -1.30, -0.10, 1.10, 0.619, 0x70c6d8, true],
      ['tree', 1.42, 2.03, -1.10, -0.27, 1.06, 0.596, 0xc9b8ff, false],
      ['sequence', 2.53, 1.83, -0.84, -0.44, 1.02, 0.574, 0xff8fb1, false],
    ].forEach((spec) => buildMonitor(...spec));

    // a single restrained cyan spill behind the monitor arc
    const arrayGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: makeRadialTexture(THREE, '#48d9ff'), color: 0xffffff, transparent: true, opacity: 0.19,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    }));
    arrayGlow.position.set(-0.25, 1.95, -1.35);
    arrayGlow.scale.set(6.2, 2.1, 1);
    desk.add(arrayGlow);

    // -----------------------------------------------------------------------
    // Keyboard + mouse under the developer's hands
    // -----------------------------------------------------------------------
    const kbCanvas = document.createElement('canvas'); kbCanvas.width = 1024; kbCanvas.height = 320;
    const kctx = kbCanvas.getContext('2d');
    kctx.fillStyle = '#04101a'; kctx.fillRect(0, 0, 1024, 320);
    for (let row = 0; row < 5; row++) {
      const cols = row === 4 ? 12 : 14;
      for (let col = 0; col < cols; col++) {
        const kw = 960 / cols - 10;
        const x = 32 + col * (960 / cols), y = 28 + row * 54;
        kctx.fillStyle = 'rgba(12,44,64,0.95)';
        roundRect(kctx, x, y, kw, 40, 6); kctx.fill();
        kctx.strokeStyle = 'rgba(98,220,250,0.28)'; kctx.lineWidth = 2; kctx.stroke();
        kctx.fillStyle = 'rgba(140,235,255,0.28)'; kctx.fillRect(x + 10, y + 27, kw - 20, 2);
      }
    }
    const kbTex = new THREE.CanvasTexture(kbCanvas); kbTex.encoding = THREE.sRGBEncoding;
    const kb = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.022, 0.29), [
      stdMat(0x0a1a28, { roughness: 0.5, metalness: 0.5 }),
      stdMat(0x0a1a28, { roughness: 0.5, metalness: 0.5 }),
      stdMat(0x0a1a28, { roughness: 0.5, metalness: 0.5 }),
      stdMat(0x0a1a28, { roughness: 0.5, metalness: 0.5 }),
      new THREE.MeshBasicMaterial({ map: kbTex, toneMapped: false }),
      stdMat(0x0a1a28, { roughness: 0.5, metalness: 0.5 }),
    ]);
    kb.position.set(-0.50, 0.787, -0.34);
    kb.rotation.y = -0.03;
    desk.add(kb);
    const mouse = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 10), stdMat(0x0b1c2b, { roughness: 0.35, metalness: 0.5 }));
    mouse.scale.set(0.85, 0.45, 1.25);
    mouse.position.set(0.07, 0.795, -0.34);
    desk.add(mouse);
    addLineSegments(desk, [0.07, 0.818, -0.29, 0.07, 0.818, -0.39], 0x5ce8ff, 0.55);
    // cable back to the centre monitor
    addLineSegments(desk, [-0.52, 0.792, -0.44, -0.58, 0.79, -0.70, -0.74, 0.79, -0.86, -0.84, 0.82, -0.96], 0x3f9fc4, 0.30);

    // small desk objects: cup + stacked data tablets (left end, kept out of screen faces)
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.048, 0.11, 20), stdMat(0x102b3a, { roughness: 0.4, metalness: 0.45 }));
    cup.position.set(-1.52, 0.828, -0.33);
    desk.add(cup);
    const coffee = new THREE.Mesh(new THREE.CircleGeometry(0.045, 20), basicMat(0x5b3b20, { transparent: true, opacity: 0.85 }));
    coffee.rotation.x = -PI / 2; coffee.position.set(-1.52, 0.884, -0.33); desk.add(coffee);
    addBox(desk, 0.36, 0.025, 0.24, -2.38, 0.786, -0.40, stdMat(0x0a1d2c), 0x52c2df, 0.28).rotation.y = 0.18;
    addBox(desk, 0.30, 0.018, 0.20, -2.37, 0.808, -0.40, stdMat(0x0d2436), 0x52c2df, 0.22).rotation.y = -0.1;

    return { desk, monitors, topMat, deskSpec: DESK };
  }

  // -------------------------------------------------------------------------
  // Seated developer and chair
  // -------------------------------------------------------------------------
  function buildPerson() {
    const root = new THREE.Group();
    root.name = 'developer_seated';
    root.position.set(-0.50, 0, -0.02);
    scene.add(root);

    const cloth = stdMat(0x07131e, { roughness: 0.78, metalness: 0.14, emissive: 0x01070d, emissiveIntensity: 0.35 });
    const clothDark = stdMat(0x040d16, { roughness: 0.8, metalness: 0.12, emissive: 0x01050a, emissiveIntensity: 0.3 });
    const skin = stdMat(0x785846, { roughness: 0.88, metalness: 0.01, emissive: 0x0d0603, emissiveIntensity: 0.10 });
    const hair = stdMat(0x05090e, { roughness: 0.76, metalness: 0.20 });
    const metal = stdMat(0x173247, { roughness: 0.3, metalness: 0.82, emissive: 0x03121d, emissiveIntensity: 0.7 });
    const cyan = basicMat(0x63e8ff, { transparent: true, opacity: 0.85, additive: true });
    const warm = basicMat(0xffb35c, { transparent: true, opacity: 0.8, additive: true });

    // chair first (behind person)
    const chair = new THREE.Group();
    chair.position.set(0, 0, 0.16);
    root.add(chair);
    const chairMat = stdMat(0x07121d, { roughness: 0.48, metalness: 0.55, emissive: 0x031019, emissiveIntensity: 0.7 });
    const seat = addBox(chair, 0.62, 0.075, 0.58, 0, 0.545, -0.01, chairMat, 0x4fc7e4, 0.34);
    const back = addBox(chair, 0.60, 0.55, 0.065, 0, 0.84, 0.36, chairMat, 0x4fc7e4, 0.36);
    back.rotation.x = -0.09;
    // headrest small
    addBox(chair, 0.28, 0.18, 0.055, 0, 1.18, 0.405, chairMat, 0x4fc7e4, 0.26).rotation.x = -0.11;
    // armrests
    [-0.36, 0.36].forEach((x) => {
      addBox(chair, 0.055, 0.28, 0.30, x, 0.66, 0.0, chairMat, 0x4fc7e4, 0.24);
      addBox(chair, 0.085, 0.04, 0.38, x, 0.81, -0.02, chairMat, 0x4fc7e4, 0.28);
    });
    // base
    const post = addCylinderBetween(chair, new THREE.Vector3(0, 0.05, 0), new THREE.Vector3(0, 0.52, 0), 0.035, 0.045, metal, 12);
    for (let i = 0; i < 5; i++) {
      const a = i * TAU / 5 + 0.4;
      addCylinderBetween(chair, new THREE.Vector3(0, 0.075, 0), new THREE.Vector3(Math.cos(a) * 0.36, 0.045, Math.sin(a) * 0.36), 0.028, 0.018, metal, 8);
      addJointSphere(chair, new THREE.Vector3(Math.cos(a) * 0.36, 0.035, Math.sin(a) * 0.36), 0.035, clothDark, 10);
    }
    // glowing seam on chair back
    addLineSegments(chair, [-0.21, 0.62, 0.39, -0.21, 1.02, 0.38, 0.21, 0.62, 0.39, 0.21, 1.02, 0.38], 0x5ce8ff, 0.25);

    // torso: lathe profile (shoulders, hoodie)
    const profile = [
      [0.185, 0.62], [0.205, 0.68], [0.205, 0.84], [0.235, 1.02],
      [0.252, 1.17], [0.225, 1.27], [0.145, 1.315],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    const torsoGeo = new THREE.LatheGeometry(profile, 28);
    const torso = new THREE.Mesh(torsoGeo, cloth);
    torso.scale.z = 0.70;
    root.add(torso);
    addRimShell(torso, 0x2b9dc4, 0.055, 1.04);

    // legs (mostly hidden by desk/chair)
    const legs = new THREE.Group(); root.add(legs);
    const legMat = clothDark;
    const hips = [new THREE.Vector3(-0.11, 0.6, 0.0), new THREE.Vector3(0.11, 0.6, 0.0)];
    const knees = [new THREE.Vector3(-0.12, 0.6, -0.32), new THREE.Vector3(0.12, 0.6, -0.32)];
    const ankles = [new THREE.Vector3(-0.12, 0.11, -0.34), new THREE.Vector3(0.12, 0.11, -0.34)];
    for (let i = 0; i < 2; i++) {
      addCylinderBetween(legs, hips[i], knees[i], 0.085, 0.07, legMat, 12);
      addJointSphere(legs, knees[i], 0.075, legMat, 12);
      addCylinderBetween(legs, knees[i], ankles[i], 0.065, 0.048, legMat, 12);
      addBox(legs, 0.11, 0.055, 0.25, ankles[i].x, 0.05, -0.41, clothDark, 0x3b9dbc, 0.18);
    }

    // arms and hands
    const armR = [
      new THREE.Vector3(0.245, 1.225, 0.0),
      new THREE.Vector3(0.315, 1.02, -0.19),
      new THREE.Vector3(0.195, 0.865, -0.41),
    ];
    const armL = [
      new THREE.Vector3(-0.245, 1.225, 0.0),
      new THREE.Vector3(-0.315, 1.02, -0.19),
      new THREE.Vector3(-0.075, 0.865, -0.41),
    ];
    [armR, armL].forEach((arm, idx) => {
      addJointSphere(root, arm[0], 0.085, cloth, 16);
      addCylinderBetween(root, arm[0], arm[1], 0.072, 0.060, cloth, 14);
      addJointSphere(root, arm[1], 0.062, cloth, 14);
      addCylinderBetween(root, arm[1], arm[2], 0.058, 0.044, cloth, 14);
      const hand = addJointSphere(root, arm[2].clone().add(new THREE.Vector3(idx === 0 ? 0.02 : 0.02, -0.005, -0.055)), 0.048, skin, 14);
      hand.scale.set(0.95, 0.6, 1.35);
      // glowing cuff accent
      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.047, 0.007, 6, 18), cyan);
      cuff.position.copy(arm[2]);
      cuff.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3().subVectors(arm[2], arm[1]).normalize());
      root.add(cuff);
    });

    // neck, head, hair, headphones
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.062, 0.12, 16), skin);
    neck.position.set(0, 1.345, 0.0); root.add(neck);
    // raised hoodie collar hides the neck seam from the reverse camera
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.112, 0.095, 18, 1, true), cloth);
    collar.position.set(0, 1.345, 0.0);
    root.add(collar);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.132, 32, 24), skin);
    head.position.set(0, 1.49, -0.005);
    head.scale.set(0.95, 1.08, 0.96);
    root.add(head);
    addRimShell(head, 0x69e8ff, 0.07, 1.03);
    // hair cap
    const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.139, 28, 18, 0, TAU, 0, PI * 0.66), hair);
    hairCap.position.set(0, 1.495, 0.006);
    hairCap.scale.set(0.98, 1.06, 1.0);
    root.add(hairCap);
    // lower hair wrap (covers the back/sides of the head that face the room camera)
    const hairLow = new THREE.Mesh(new THREE.SphereGeometry(0.136, 28, 16, 0, TAU, PI * 0.36, PI * 0.46), hair);
    hairLow.position.set(0, 1.49, 0.012);
    hairLow.scale.set(0.97, 1.04, 0.98);
    root.add(hairLow);
    // ears
    [-0.13, 0.13].forEach((x) => addJointSphere(root, new THREE.Vector3(x, 1.485, 0.0), 0.03, skin, 10));
    // hoodie hood around neck
    const hood = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.038, 10, 26), cloth);
    hood.rotation.x = PI / 2 + 0.12;
    hood.position.set(0, 1.31, 0.025);
    hood.scale.set(1.1, 1.0, 0.9);
    root.add(hood);
    addRimShell(hood, 0x2b9dc4, 0.05, 1.035);
    // headphones
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.018, 8, 36, PI), metal);
    band.position.set(0, 1.49, 0);
    band.rotation.z = 0; root.add(band);
    [-0.143, 0.143].forEach((x) => {
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.045, 20), metal);
      cup.rotation.z = PI / 2; cup.position.set(x, 1.46, 0.0); root.add(cup);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.043, 0.007, 6, 20), cyan);
      ring.rotation.y = PI / 2; ring.position.set(x + Math.sign(x) * 0.026, 1.46, 0.0); root.add(ring);
    });
    // tiny glowing back seam + developer tag on the hoodie
    addLineSegments(root, [0, 1.28, 0.146, 0, 0.72, 0.143], 0x56dcff, 0.28);
    const tagCanvas = document.createElement('canvas'); tagCanvas.width = 256; tagCanvas.height = 96;
    const tctx = tagCanvas.getContext('2d');
    tctx.fillStyle = '#06131e'; roundRect(tctx, 4, 4, 248, 88, 14); tctx.fill();
    tctx.strokeStyle = 'rgba(90,225,255,0.65)'; tctx.lineWidth = 3; roundRect(tctx, 4, 4, 248, 88, 14); tctx.stroke();
    tctx.fillStyle = '#9aeeff'; tctx.font = '700 42px "JetBrains Mono", monospace'; tctx.textAlign = 'center';
    tctx.fillText('</>', 128, 62);
    const tagTex = new THREE.CanvasTexture(tagCanvas); tagTex.encoding = THREE.sRGBEncoding;
    const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.068), new THREE.MeshBasicMaterial({ map: tagTex, transparent: true, toneMapped: false }));
    tag.position.set(0, 1.09, 0.154);
    root.add(tag);

    return root;
  }

  // -------------------------------------------------------------------------
  // Camera intro, labels, background dust
  // -------------------------------------------------------------------------
  function createDust() {
    const count = 720;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const alphas = new Float32Array(count);
    const phases = new Float32Array(count);
    let seed = 1234567;
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < count; i++) {
      pos[i * 3] = -6.2 + rnd() * 12.4;
      pos[i * 3 + 1] = 0.15 + rnd() * 4.3;
      pos[i * 3 + 2] = -4.7 + rnd() * 9.0;
      const c = rnd() < 0.18 ? [1.0, 0.70, 0.38] : [0.40, 0.85, 1.0];
      col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
      sizes[i] = 0.6 + Math.pow(rnd(), 4) * 3.2;
      alphas[i] = 0.18 + rnd() * 0.42;
      phases[i] = rnd();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) }, uSizeScale: { value: 3.0 } },
      vertexShader: [
        'attribute vec3 aColor; attribute float aSize; attribute float aAlpha; attribute float aPhase;',
        'uniform float uTime; uniform float uPixelRatio; uniform float uSizeScale;',
        'varying vec3 vColor; varying float vAlpha;',
        'void main(){',
        ' vColor=aColor; vAlpha=aAlpha*(0.55+0.45*sin(uTime*0.7+aPhase*6.2831));',
        ' vec4 mv=modelViewMatrix*vec4(position,1.0);',
        ' gl_PointSize=clamp(aSize*uPixelRatio*uSizeScale/max(4.0,-mv.z),1.0,14.0);',
        ' gl_Position=projectionMatrix*mv;',
        '}',
      ].join('\n'),
      fragmentShader: [
        'varying vec3 vColor; varying float vAlpha;',
        'void main(){ float d=length(gl_PointCoord-0.5); if(d>0.5) discard; float a=smoothstep(0.5,0.0,d); gl_FragColor=vec4(vColor,a*vAlpha); }',
      ].join('\n'),
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    points.name = 'room_dust';
    points.userData.mat = mat;
    scene.add(points);
    return points;
  }

  // -------------------------------------------------------------------------
  // Labels
  // -------------------------------------------------------------------------
  function setupLabels(labels) {
    labelDefs = labels;
    const container = $('#labels');
    const svg = $('#leaders');
    labels.forEach((def) => {
      const el = document.createElement('div');
      el.className = 'scene-label';
      el.id = 'label-' + def.id;
      el.style.left = def.x + 'px';
      el.style.top = def.y + 'px';
      el.style.setProperty('--accent', def.accent || '#5ce8ff');
      el.innerHTML = `
        <div class="scene-label__top"><span class="scene-label__num">${def.num}</span><span class="scene-label__cn">${def.cn}</span></div>
        <div class="scene-label__en">${def.en}</div>
        <div class="scene-label__meta">${def.meta}</div>`;
      container.appendChild(el);
      def.el = el;
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.setAttribute('class', 'leader');
      const halo = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      halo.setAttribute('r', '8'); halo.setAttribute('class', 'leader-halo');
      const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      dot.setAttribute('r', '3.2'); dot.setAttribute('class', 'leader-dot');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('class', 'leader-path');
      g.appendChild(path); g.appendChild(halo); g.appendChild(dot);
      svg.appendChild(g);
      def.leader = { g, path, halo, dot };
    });
  }

  function projectToStage(vec, out) {
    const v = vec.clone().project(camera);
    out.x = (v.x * 0.5 + 0.5) * W;
    out.y = (-v.y * 0.5 + 0.5) * H;
    out.visible = v.z < 1;
    return out;
  }

  function updateLabels() {
    if (!labelDefs.length) return;
    const tmp = { x: 0, y: 0, visible: true };
    const svg = $('#leaders');
    svg.style.opacity = state.labelsShown && !state.labelsHidden ? 1 : 0;
    labelDefs.forEach((def) => {
      const anchor = projectToStage(def.anchor(), tmp);
      const visible = state.labelsShown && !state.labelsHidden;
      def.el.style.opacity = visible ? 1 : 0;
      def.el.style.transform = visible ? 'translateY(0)' : 'translateY(8px)';
      def.leader.g.style.opacity = visible ? 1 : 0;
      if (!visible) return;
      def.leader.dot.setAttribute('cx', anchor.x); def.leader.dot.setAttribute('cy', anchor.y);
      def.leader.halo.setAttribute('cx', anchor.x); def.leader.halo.setAttribute('cy', anchor.y);
      const rect = def.el.getBoundingClientRect();
      const stageRect = $('#stage').getBoundingClientRect();
      const scale = stageRect.width / W;
      const left = (rect.left - stageRect.left) / scale;
      const top = (rect.top - stageRect.top) / scale;
      const width = rect.width / scale;
      const height = rect.height / scale;
      // connect from the label side facing the anchor
      const onLeft = left + width / 2 < anchor.x;
      const pointerX = onLeft ? left + width + 13 : left - 13;
      const pointerY = top + 24;
      const elbowX = pointerX + (onLeft ? 34 : -34);
      def.leader.path.setAttribute('d', `M${pointerX.toFixed(1)} ${pointerY.toFixed(1)} L${elbowX.toFixed(1)} ${pointerY.toFixed(1)} L${anchor.x.toFixed(1)} ${anchor.y.toFixed(1)}`);
    });
  }

  function bindUI() {
    const replay = $('#btn-replay');
    const toggle = $('#btn-labels');
    if (replay) replay.addEventListener('click', () => startIntro());
    if (toggle) toggle.addEventListener('click', () => {
      state.labelsHidden = !state.labelsHidden;
      toggle.classList.toggle('is-off', state.labelsHidden);
      toggle.querySelector('.btn-label').textContent = state.labelsHidden ? '显示标注' : '隐藏标注';
      toggle.querySelector('.btn-sub').textContent = state.labelsHidden ? 'SHOW LABELS' : 'HIDE LABELS';
    });
    const hint = $('#hint');
    if (STILL) {
      if (hint) hint.style.display = 'none';
      document.querySelectorAll('.ui-control').forEach((el) => { el.style.display = 'none'; });
    }
    if (replay) replay.addEventListener('pointerdown', (e) => e.stopPropagation());
    window.addEventListener('keydown', (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.target.closest('button, input, textarea, select, [contenteditable="true"]')) return;
      const key = event.key.toLowerCase();
      if (key === 'a' || key === 'arrowleft') {
        event.preventDefault();
        if (controls.enabled) panCameraHorizontally(-0.22);
      } else if (key === 'd' || key === 'arrowright') {
        event.preventDefault();
        if (controls.enabled) panCameraHorizontally(0.22);
      }
    });
  }

  function panCameraHorizontally(distance) {
    const right = new THREE.Vector3();
    camera.updateMatrixWorld();
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    right.y = 0;
    if (right.lengthSq() < 1e-6) return;
    right.normalize().multiplyScalar(distance);
    camera.position.add(right);
    controls.target.add(right);
    controls.update();
  }

  function startIntro() {
    if (STILL) return;
    state.introStart = performance.now();
    state.introDone = false;
    state.labelsShown = false;
    state.labelsHidden = false;
    window.__REPO_INTRO_DONE__ = false;
    controls.enabled = false;
    document.body.classList.remove('labels-in');
    const toggle = $('#btn-labels');
    if (toggle) {
      toggle.classList.remove('is-off');
      toggle.querySelector('.btn-label').textContent = '隐藏标注';
      toggle.querySelector('.btn-sub').textContent = 'HIDE LABELS';
    }
  }

  function applyCameraAt(t) {
    const u = easeInOut(clamp(t, 0, 1));
    // piecewise smoothed keyframes
    let a = KEYFRAMES[0], b = KEYFRAMES[1], k = 0;
    if (u > 0.56) { a = KEYFRAMES[1]; b = KEYFRAMES[2]; k = (u - 0.56) / 0.44; } else { k = u / 0.56; }
    k = smooth(clamp(k, 0, 1));
    const px = lerp(a.pos[0], b.pos[0], k), py = lerp(a.pos[1], b.pos[1], k), pz = lerp(a.pos[2], b.pos[2], k);
    const tx = lerp(a.target[0], b.target[0], k), ty = lerp(a.target[1], b.target[1], k), tz = lerp(a.target[2], b.target[2], k);
    camera.position.set(px, py, pz);
    controls.target.set(tx, ty, tz);
    camera.fov = lerp(a.fov, b.fov, k);
    camera.updateProjectionMatrix();
    camera.lookAt(tx, ty, tz);
  }

  // -------------------------------------------------------------------------
  // Init + render loop
  // -------------------------------------------------------------------------
  function resizeStage() {
    const stage = $('#stage');
    const scale = Math.min(window.innerWidth / W, window.innerHeight / H);
    stage.style.transform = `translate(-50%, -50%) scale(${scale})`;
    const loading = $('#loading');
    if (loading) loading.style.setProperty('--stage-scale', scale);
  }

  function updateTimeUniforms(t) {
    if (atlasTree) atlasTree.update(t);
    if (nebula) nebula.update(t, camera, renderer.domElement.height, renderer.domElement.width);
    if (dustGroup && dustGroup.userData.mat) dustGroup.userData.mat.uniforms.uTime.value = t;
  }

  function loop() {
    requestAnimationFrame(loop);
    const now = performance.now();
    const t = (now - clockStart) / 1000;
    if (!STILL) {
      if (!state.introDone) {
        const p = clamp((now - state.introStart) / 4200, 0, 1);
        applyCameraAt(p);
        if (p >= 0.86 && !state.labelsShown) {
          state.labelsShown = true;
          document.body.classList.add('labels-in');
        }
        if (p >= 1) {
          state.introDone = true;
          controls.enabled = true;
          controls.target.set(HERO_TARGET[0], HERO_TARGET[1], HERO_TARGET[2]);
          controls.update();
          window.__REPO_INTRO_DONE__ = true;
        }
      } else {
        controls.update();
      }
    } else {
      camera.position.set(HERO_POS[0], HERO_POS[1], HERO_POS[2]);
      controls.target.set(HERO_TARGET[0], HERO_TARGET[1], HERO_TARGET[2]);
      camera.fov = HERO_FOV; camera.updateProjectionMatrix();
      camera.lookAt(HERO_TARGET[0], HERO_TARGET[1], HERO_TARGET[2]);
    }
    updateTimeUniforms(t);
    updateLabels();
    renderer.render(scene, camera);
  }

  async function init() {
    try {
      resizeStage();
      window.addEventListener('resize', resizeStage);
      initEngine();
      buildRoom();
      // make sure the local JetBrains Mono / Chakra Petch / CJK faces are ready before
      // drawing the PICO panel canvases into their textures
      if (document.fonts && document.fonts.ready) { await document.fonts.ready; }
      buildDesk();
      buildPerson();
      // PICO tree
      atlasTree = PICO.Atlas.createAtlasTree(PICO_RAW.dependencyAtlas, THREE, {
        pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
        pointScale: TREE.pointScale,
      });
      atlasTree.points.material.uniforms.uOpacity.value = TREE.opacity;
      atlasTree.group.position.set(TREE.position[0], TREE.position[1], TREE.position[2]);
      atlasTree.group.scale.set(TREE.scale[0], TREE.scale[1], TREE.scale[2]);
      atlasTree.group.rotation.y = TREE.rotationY;
      scene.add(atlasTree.group);
      // PICO Web galaxy nebula around the developer
      // Star sprites + 3-shell gravity dust are copied/adapted from RepoSpace Web's
      // galaxy-3d-client.js; cluster clouds and arcs come from PICO's galaxy builder.
      nebula = PICO.Nebula.createNebula(PICO_RAW.galaxy, THREE, {
        pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
        stageScale: NEBULA.stageScale,
        corePositions: NEBULA.corePositions,
        personMask: NEBULA.personMask,
      });
      nebula.group.position.set(NEBULA.center[0], NEBULA.center[1], NEBULA.center[2]);
      scene.add(nebula.group);
      codeTagGroup = buildNebulaCodeTags(PICO_RAW.fileTree);
      scene.add(codeTagGroup);
      // Room dust
      dustGroup = createDust();
      // Labels
      scene.updateMatrixWorld(true);
      treeAnchorVec = new THREE.Vector3(0.0, 0.92, 0.22).applyMatrix4(codeTagGroup.matrixWorld);
      archAnchorVec = new THREE.Vector3(0.31, 2.14, -1.24);
      nebulaAnchorVec = new THREE.Vector3(
        NEBULA.center[0] + NEBULA.corePositions[3][0],
        NEBULA.center[1] + NEBULA.corePositions[3][1] + 0.1,
        NEBULA.center[2] + NEBULA.corePositions[3][2]
      );
      setupLabels([
        {
          id: 'tree', num: '01', x: 1440, y: 838, accent: '#57e6ff',
          cn: '代码依赖树', en: 'CODE DEPENDENCY TREE', meta: 'IN NEBULA · 22 MODULES · 438 FILES',
          anchor: () => treeAnchorVec,
        },
        {
          id: 'arch', num: '02', x: 716, y: 42, accent: '#ffcf8f',
          cn: '功能架构', en: 'FUNCTIONAL ARCHITECTURE', meta: '6 NODES · 15 LINKS · 3 DERIVED',
          anchor: () => archAnchorVec,
        },
        {
          id: 'nebula', num: '03', x: 1152, y: 42, accent: '#c9b8ff',
          cn: '星系星云', en: 'GALAXY NEBULA', meta: '6 CLUSTERS · PICO WEB GRAVITY SHELLS',
          anchor: () => nebulaAnchorVec,
        },
      ]);
      bindUI();
      if (!STILL) { state.introStart = performance.now(); controls.enabled = false; }
      // initial frame + loader dismissal
      applyCameraAt(STILL ? 1 : 0);
      updateTimeUniforms(0);
      updateLabels();
      renderer.render(scene, camera);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await new Promise((resolve) => setTimeout(resolve, 120));
      document.body.classList.add('loaded');
      if (STILL) document.body.classList.add('labels-in');
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      window.__REPO_READY__ = true;
      requestAnimationFrame(loop);
    } catch (err) {
      console.error('[RepoSpace DeepSeek scene]', err);
      const loading = $('#loading');
      if (loading) {
        loading.classList.add('is-error');
        const msg = loading.querySelector('.loading-sub');
        if (msg) msg.textContent = 'SCENE ERROR · ' + (err && err.message ? err.message : String(err));
      }
      window.__REPO_ERROR__ = String(err && err.stack ? err.stack : err);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
