/* PICO Galaxy builder — data model for the Web gravity-field nebula.
 *
 * Directly derived from:
 *   frontends/pico/app/src/main/java/.../visualization/galaxy3d/PicoGalaxyNebula.kt
 *     - GalaxyNebulaDecoder
 *     - GalaxyNebulaSceneBuilder (Plummer clouds, clumps, systems, halo, structural arcs)
 *
 * This module keeps only the pure data/point-cloud builder. The 16:9 room's hero nebula is
 * rendered by js/pico-web-nebula.js, which uses RepoSpace Web's galaxy-3d point-source shader
 * and three-shell gravity dust on top of these PICO cluster buckets.
 */
(function () {
  'use strict';

  const PICO = (window.PICO = window.PICO || {});
  const PI = Math.PI;
  const TAU = Math.PI * 2;
  const GALAXY_WEB_R0 = 14.0;
  const FLAT_Y = 0.62;
  const SHELL_R = [1.0, 0.76, 0.60];
  const INNER_ARC_SHELLS = [0.76 * GALAXY_WEB_R0, 0.60 * GALAXY_WEB_R0, 0.45 * GALAXY_WEB_R0];
  const SPECTRAL_TINTS = [
    [1.0, 1.0, 1.0], [1.0, 0.945, 0.84], [1.0, 0.88, 0.66],
    [1.0, 0.815, 0.63], [0.90, 0.94, 1.0],
  ];
  const WARM_CORE = [1.0, 0.78, 0.44];
  const GRAVITY_DUST_PALETTE = [
    [0.58, 0.64, 0.72], [0.56, 0.85, 1.0], [1.0, 0.85, 0.63],
    [0.77, 0.71, 0.99], [0.61, 0.91, 0.78],
  ];

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function safeNormalize(v) {
    const len = Math.hypot(v.x, v.y, v.z);
    return len > 1e-5 ? { x: v.x / len, y: v.y / len, z: v.z / len } : { x: 0, y: 1, z: 0 };
  }
  function cross(a, b) { return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x }; }
  function dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
  function add(a, b) { return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }; }
  function sub(a, b) { return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }; }
  function mul(a, s) { return { x: a.x * s, y: a.y * s, z: a.z * s }; }

  function seededRand(str) {
    let h = 2166136261;
    str = String(str);
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return ((h >>> 0) % 10000) / 10000;
  }
  function makeRng(seed) {
    let a = seed >>> 0;
    function next() {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    return { next, int: (n) => Math.floor(next() * n) };
  }

  function parseHexRgb(hex) {
    const cleaned = String(hex || '#38c8ff').trim().replace(/^#/, '');
    const rgb = parseInt(cleaned, 16) || 0x38c8ff;
    return [((rgb >>> 16) & 255) / 255, ((rgb >>> 8) & 255) / 255, (rgb & 255) / 255];
  }
  function sphToUnit(latDeg, lonDeg) {
    const lat = latDeg * PI / 180;
    const lon = lonDeg * PI / 180;
    return safeNormalize({ x: Math.cos(lat) * Math.sin(lon), y: Math.sin(lat), z: Math.cos(lat) * Math.cos(lon) });
  }
  function tangentBasisFromUp(cUnit, tiltRad) {
    const ref = Math.abs(cUnit.y) > 0.92 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
    const rawX = safeNormalize(cross(ref, cUnit));
    const rawZ = safeNormalize(cross(cUnit, rawX));
    if (Math.abs(tiltRad) < 1e-4) return [rawX, rawZ];
    const ct = Math.cos(tiltRad), st = Math.sin(tiltRad);
    return [safeNormalize(add(mul(rawX, ct), mul(rawZ, st))), safeNormalize(sub(mul(rawZ, ct), mul(rawX, st)))];
  }

  // ---- Decoder -------------------------------------------------------------
  function decodeGroups(arr) {
    if (!Array.isArray(arr)) return [];
    return arr.map((g, i) => ({
      id: g.id || ('grp-' + i),
      name: g.name || ('星团 ' + (i + 1)),
      dx: Number(g.dx || 0), dy: Number(g.dy || 0), dr: Number(g.dr || 0),
      subScale: clamp(Number(g.subScale != null ? g.subScale : 0.72), 0.4, 1.35),
      miniStars: clamp(Number(g.miniStars != null ? g.miniStars : 65), 20, 240),
      systems: (g.systems || []).map((s, si) => ({
        id: s.id || ('sys-' + i + '-' + si),
        name: s.name || s.id || ('sys-' + i + '-' + si),
        dx: Number(s.dx || 0), dy: Number(s.dy || 0), dr: Number(s.dr || 0),
        size: clamp(Number(s.size != null ? s.size : 0.55), 0.25, 1.5),
        isBlackhole: !!(s.isBlackhole || s.id === 'sys-blackhole'),
        isGhost: !!s.isGhost,
        planetCount: (s.planets || []).length,
      })),
      childGroups: decodeGroups(g.groups || []),
    }));
  }
  function decodeGalaxy(raw) {
    const live = raw.liveDataset || raw;
    const meta0 = raw.meta || {};
    const clusters = (live.clustersDef || []).map((c, i) => ({
      id: c.id || ('gal-' + i),
      name: c.name || ('星系 ' + (i + 1)),
      colorHex: c.color || '#38c8ff',
      colorRgb: parseHexRgb(c.color),
      latDeg: Number(c.lat || 0), lonDeg: Number(c.lon || 0),
      isGrand: !!c.isGrand,
      scaleFactor: clamp(Number(c.scaleFactor != null ? c.scaleFactor : 1), 0.5, 2.2),
      ellipticity: clamp(Number(c.ellipticity != null ? c.ellipticity : 1.15), 0.7, 1.8),
      tilt: Number(c.tilt || 0),
      starCount: clamp(Number(c.starCount != null ? c.starCount : 340), 80, 1400),
      groups: decodeGroups(c.groups || []),
      internalArcs: (c.internalArcs || []).filter((p) => Array.isArray(p) && p.length >= 2),
    }));
    const redViolations = (live.redViolations || []).filter((r) => r.from && r.to).map((r) => ({
      from: r.from, to: r.to, label: r.label || '循环越权依赖',
    }));
    return {
      meta: {
        title: meta0.title || '星系知识图谱 3D',
        projectName: meta0.projectName || 'archify',
        fileCount: Number(meta0.fileCount || 0),
        galaxyCount: Number(meta0.galaxyCount || clusters.length),
        starCount: Number(meta0.starCount || 0),
        cycleCount: Number(meta0.cycleCount || redViolations.length),
        datasetLabel: live.label || '星系图谱',
      },
      clusters,
      redViolations,
    };
  }

  // ---- Galaxy scene data (PICO sampling port, scaled for 16:9 composition) ----
  function buildGalaxy(doc, opts) {
    opts = opts || {};
    const K = opts.stageScale || 0.108; // PICO uses 0.0145 for its 0.2 m tabletop; enlarged for room.
    const rng = makeRng(20260417);
    const clusters = doc.clusters;
    const galaxyCount = clusters.length;
    const cellSize = 0.30, cellCap = 6;
    const voxel = new Map();
    function voxelKey(x, y, z) {
      const ix = Math.floor(x / cellSize) + 512, iy = Math.floor(y / cellSize) + 512, iz = Math.floor(z / cellSize) + 512;
      return ix + ',' + iy + ',' + iz;
    }
    function tryPlace(x, y, z) {
      const key = voxelKey(x, y, z);
      const cur = voxel.get(key) || 0;
      if (cur >= cellCap) return false;
      voxel.set(key, cur + 1);
      return true;
    }

    const centersWeb = [], centersScene = [], units = [], galaxyRd = [], rawMass = new Array(galaxyCount).fill(0);
    const clusterPointSets = clusters.map(() => ({ positions: [], colors: [], sizes: [], alphas: [], phases: [], count: 0 }));
    const entityPos = new Map();
    const backboneArcs = [];
    const nodes = [];
    let pointSeq = 0;
    function pushPoint(x, y, z, c, size, alpha, clusterIndex) {
      // PICO stores each galaxy bucket in its own local frame around cluster center;
      // keeping that frame lets the DeepSeek composition arrange PICO's six clusters on orbits.
      const cw = centersWeb[clusterIndex];
      if (!cw) return;
      const set = clusterPointSets[clusterIndex];
      set.positions.push((x - cw.x) * K, (y - cw.y) * K, (z - cw.z) * K);
      set.colors.push(c[0], c[1], c[2]);
      set.sizes.push(size);
      set.alphas.push(alpha == null ? 0.86 : alpha);
      set.phases.push((pointSeq * 0.61803398875) % 1);
      set.count++;
      pointSeq++;
    }

    function addNode(node) { nodes.push(node); }

    clusters.forEach((cDef, cIdx) => {
      const cUnit = sphToUnit(cDef.latDeg, cDef.lonDeg);
      const cDr = (seededRand(cDef.id) - 0.5) * 0.7;
      const rd = 3.0 * cDef.scaleFactor;
      const phase = seededRand(cDef.id + 'shell') * TAU;
      const centerWeb = mul(cUnit, GALAXY_WEB_R0 + cDr);
      centersWeb[cIdx] = centerWeb;
      centersScene[cIdx] = mul(centerWeb, K);
      units[cIdx] = cUnit;
      galaxyRd[cIdx] = rd;
      entityPos.set(cDef.id, centerWeb);
      const [axX, axZ] = tangentBasisFromUp(cUnit, cDef.tilt);

      const galaxyPts = clamp(Math.floor(cDef.starCount * 2.5), 450, 1800);
      addNode({
        kind: 'g', galaxyIndex: cIdx, homeWeb: centerWeb, h: rd * 0.38, pts: galaxyPts,
        col: cDef.colorRgb, warm: 1.0, flat: true, axX, homeUnit: cUnit, axZ, ellipticity: cDef.ellipticity,
      });
      rawMass[cIdx] += galaxyPts;

      for (let k = 0; k < 12; k++) {
        const f = SHELL_R[k % 3] + (seededRand(cDef.id + 'cl' + k) - 0.5) * 0.14;
        const u = seededRand(cDef.id + 'cu' + k) * 2 - 1;
        const a = seededRand(cDef.id + 'ca' + k) * TAU;
        const r = Math.sqrt(Math.max(0, 1 - u * u));
        const clumpHome = add(add(add(centerWeb,
          mul(axX, Math.cos(a) * r * f * rd * cDef.ellipticity)),
          mul(cUnit, u * f * rd * FLAT_Y)),
          mul(axZ, Math.sin(a) * r * f * rd));
        addNode({
          kind: 'c', galaxyIndex: cIdx, homeWeb: clumpHome,
          h: rd * (0.055 + seededRand(cDef.id + 'ch' + k) * 0.045), pts: 28,
          col: cDef.colorRgb, warm: 0.24, flat: false, axX: null, homeUnit: null, axZ: null, ellipticity: 1,
        });
      }

      function traverseGroup(gDef, gIdx, topCount, parentHome, depth) {
        let gHomeWeb;
        if (!parentHome) {
          const f = SHELL_R[gIdx % 3] + ((Math.floor(gIdx / 3)) % 2) * 0.05;
          const t = ((gIdx + 0.5) / topCount) * 2 - 1;
          const az = gIdx * 2.399963 + phase;
          const rxz = Math.sqrt(Math.max(0, 1 - t * t));
          const slot = [Math.cos(az) * rxz * f * rd, t * f * rd * FLAT_Y, Math.sin(az) * rxz * f * rd];
          gHomeWeb = add(add(add(centerWeb, mul(axX, slot[0])), mul(axZ, slot[2])), mul(cUnit, slot[1] + gDef.dr * 0.30));
        } else {
          const depthScale = Math.pow(0.74, Math.max(0, depth - 2));
          const nAz = Math.atan2(Math.abs(gDef.dy) < 1e-4 ? 0.001 : gDef.dy, Math.abs(gDef.dx) < 1e-4 ? 0.001 : gDef.dx);
          const hypotDxDy = Math.hypot(gDef.dx, gDef.dy);
          const nR = Math.max(0.78 * depthScale, (hypotDxDy * GALAXY_WEB_R0 * 0.62 * 1.15 + Math.abs(gDef.dr) * 0.35) * 0.55 * depthScale);
          const nEl = (seededRand(gDef.id + 'el') - 0.5) * PI * 0.80;
          gHomeWeb = add(parentHome, add(add(mul(axX, Math.cos(nEl) * Math.cos(nAz) * nR), mul(axZ, Math.cos(nEl) * Math.sin(nAz) * nR)), mul(cUnit, Math.sin(nEl) * nR)));
        }
        entityPos.set(gDef.id, gHomeWeb);
        backboneArcs.push([parentHome || centerWeb, gHomeWeb, cDef.colorRgb]);

        const kids = gDef.childGroups.length;
        const subPts = clamp(Math.floor((gDef.miniStars + kids * 26) * 5.2), 140, 960);
        addNode({
          kind: 's', galaxyIndex: cIdx, homeWeb: gHomeWeb, h: (0.50 + kids * 0.14) * gDef.subScale,
          pts: subPts, col: cDef.colorRgb, warm: 0.38, flat: false, axX: null, homeUnit: null, axZ: null, ellipticity: 1,
        });
        rawMass[cIdx] += subPts * 0.7;

        const sysDepthScale = Math.pow(0.82, Math.max(0, depth - 1));
        gDef.systems.forEach((sDef) => {
          const sAz = Math.atan2(Math.abs(sDef.dy) < 1e-4 ? 0.001 : sDef.dy, Math.abs(sDef.dx) < 1e-4 ? 0.001 : sDef.dx);
          let sRr = Math.max(0.50 * sysDepthScale, (Math.hypot(sDef.dx, sDef.dy) * GALAXY_WEB_R0 * 0.62 * 1.15 + Math.abs(sDef.dr) * 0.35) * sysDepthScale);
          if (sDef.isBlackhole) sRr *= 2.4;
          const sEl = (seededRand(sDef.id + 'el') - 0.5) * PI * 0.95;
          let offX = Math.cos(sEl) * Math.cos(sAz) * sRr;
          let offZ = Math.cos(sEl) * Math.sin(sAz) * sRr;
          let offY = Math.sin(sEl) * sRr;
          if (sDef.isBlackhole) { offX *= 0.35; offZ *= 0.35; offY = -sRr; }
          const sHomeWeb = add(add(add(gHomeWeb, mul(axX, offX)), mul(axZ, offZ)), mul(cUnit, offY));
          entityPos.set(sDef.id, sHomeWeb);
          const spectral = SPECTRAL_TINTS[Math.floor(seededRand(sDef.id + 'T') * SPECTRAL_TINTS.length) % SPECTRAL_TINTS.length];
          const sysPts = clamp(Math.floor(sDef.size * 58), 22, 110);
          addNode({
            kind: 'y', galaxyIndex: cIdx, homeWeb: sHomeWeb, h: 0.18 + 0.28 * sDef.size,
            pts: sysPts, col: cDef.colorRgb, warm: 0.25, flat: false, axX: null, homeUnit: null, axZ: null, ellipticity: 1,
          });
          rawMass[cIdx] += sysPts * 0.5;
          // PICO adds a bright spectral core for every star system; keep it as extra crisp star dust.
          const brightness = sDef.isBlackhole ? 1.6 : (7.0 + sDef.size * 4.5) / 10;
          const coreColor = [
            cDef.colorRgb[0] * 0.42 + spectral[0] * 0.58,
            cDef.colorRgb[1] * 0.42 + spectral[1] * 0.58,
            cDef.colorRgb[2] * 0.42 + spectral[2] * 0.58,
          ];
          pushPoint(sHomeWeb.x, sHomeWeb.y, sHomeWeb.z, coreColor, (sDef.isBlackhole ? 12.0 : 7.0 + sDef.size * 4.5), 0.95 * brightness, cIdx);
          if (sDef.isBlackhole) {
            const diskR = sDef.size * 1.45;
            for (let rp = 0; rp < 42; rp++) {
              const ang = (rp / 42) * TAU;
              const band = 1 + ((rp % 3) - 1) * 0.16;
              const rx = axX.x * Math.cos(ang) * diskR * band + axZ.x * Math.sin(ang) * diskR * band;
              const ry = axX.y * Math.cos(ang) * diskR * band + axZ.y * Math.sin(ang) * diskR * band;
              const rz = axX.z * Math.cos(ang) * diskR * band + axZ.z * Math.sin(ang) * diskR * band;
              const doppler = 0.72 + 0.38 * Math.cos(ang);
              pushPoint(sHomeWeb.x + rx, sHomeWeb.y + ry, sHomeWeb.z + rz,
                [Math.min(1, doppler), Math.min(1, 0.58 * doppler), Math.min(1, 0.24 * doppler)], 10.5, 0.9, cIdx);
            }
          }
        });

        gDef.childGroups.forEach((child, childIdx) => traverseGroup(child, childIdx, gDef.childGroups.length, gHomeWeb, depth + 1));
      }

      cDef.groups.forEach((gDef, gIdx) => traverseGroup(gDef, gIdx, cDef.groups.length, null, 1));
      cDef.internalArcs.forEach(([fromId, toId]) => {
        const a = entityPos.get(fromId), b = entityPos.get(toId);
        if (a && b) backboneArcs.push([a, b, cDef.colorRgb]);
      });
    });

    // Gravity wells (cluster-scale mass) for the three PICO gravity shells
    const maxRawMass = Math.max(1, ...rawMass);
    const gravityWells = clusters.map((cDef, i) => ({
      dirX: units[i].x, dirY: units[i].y, dirZ: units[i].z,
      mass: 0.52 + 0.48 * (rawMass[i] / maxRawMass),
      r: cDef.colorRgb[0], g: cDef.colorRgb[1], b: cDef.colorRgb[2],
    }));

    // Fair interleaved Plummer sampling across all PICO nodes
    const totalOrderCount = nodes.reduce((s, n) => s + n.pts, 0);
    const order = new Array(totalOrderCount);
    let cursor = 0;
    nodes.forEach((node, nodeIdx) => { for (let i = 0; i < node.pts; i++) order[cursor++] = nodeIdx; });
    for (let i = order.length - 1; i > 0; i--) {
      const j = rng.int(i + 1);
      const tmp = order[i]; order[i] = order[j]; order[j] = tmp;
    }
    for (const nodeIdx of order) {
      const n = nodes[nodeIdx];
      for (let attempt = 0; attempt < 6; attempt++) {
        const u = Math.max(0.02, rng.next());
        const denom = Math.sqrt(Math.max(1e-5, Math.pow(u, -2 / 3) - 1));
        const r = n.h / denom;
        if (r > 3.2 * n.h) continue;
        const a = rng.next() * TAU;
        const v = rng.next() * 2 - 1;
        const rr = Math.sqrt(Math.max(0, 1 - v * v));
        const dx = Math.cos(a) * rr * r * n.ellipticity;
        const dy = v * r * (n.flat ? FLAT_Y : 1);
        const dz = Math.sin(a) * rr * r;
        let wx, wy, wz;
        if (n.axX && n.homeUnit && n.axZ) {
          wx = n.homeWeb.x + n.axX.x * dx + n.homeUnit.x * dy + n.axZ.x * dz;
          wy = n.homeWeb.y + n.axX.y * dx + n.homeUnit.y * dy + n.axZ.y * dz;
          wz = n.homeWeb.z + n.axX.z * dx + n.homeUnit.z * dy + n.axZ.z * dz;
        } else {
          wx = n.homeWeb.x + dx; wy = n.homeWeb.y + dy; wz = n.homeWeb.z + dz;
        }
        if (!tryPlace(wx, wy, wz)) continue;
        const core = Math.exp(-Math.pow(r / n.h, 2) * 1.2);
        const warmBlend = clamp(n.warm * core * 0.80, 0, 0.85);
        const whiteJitter = rng.next() * 0.12;
        let cr = lerp(n.col[0], WARM_CORE[0], warmBlend);
        let cg = lerp(n.col[1], WARM_CORE[1], warmBlend);
        let cb = lerp(n.col[2], WARM_CORE[2], warmBlend);
        cr = lerp(cr, 1, whiteJitter); cg = lerp(cg, 1, whiteJitter); cb = lerp(cb, 1, whiteJitter);
        const bright = 0.55 + 0.45 * rng.next();
        const kindMult = n.kind === 's' ? 1.65 : 1.0;
        const sizeVal = (0.16 + Math.pow(rng.next(), 3.2) * 0.88) * kindMult * 4.6;
        pushPoint(wx, wy, wz, [cr * bright, cg * bright, cb * bright], sizeVal, 0.86, n.galaxyIndex);
        break;
      }
    }

    // Gravity-captured thick-shell halo stars (PICO 2,400 -> 1,200 for web frame budget)
    const heavyNodes = nodes.filter((n) => n.kind === 'g' || n.kind === 's');
    const haloSamples = 1200;
    const golden = PI * (3 - Math.sqrt(5));
    for (let k = 0; k < haloSamples; k++) {
      const yy = 1 - ((k + 0.5) / haloSamples) * 2;
      const rr = Math.sqrt(Math.max(0, 1 - yy * yy));
      const th = golden * k;
      const gaussThickness = ((rng.next() + rng.next() + rng.next()) / 1.5 - 1) * 1.45;
      const shellR = GALAXY_WEB_R0 + gaussThickness;
      let px = Math.cos(th) * rr * shellR, py = yy * shellR, pz = Math.sin(th) * rr * shellR;
      let bestNode = null, bestW = 0;
      for (const hn of heavyNodes) {
        const ddx = px - hn.homeWeb.x, ddy = py - hn.homeWeb.y, ddz = pz - hn.homeWeb.z;
        const dist2 = ddx * ddx + ddy * ddy + ddz * ddz;
        const reach = 3.3 * hn.h;
        const mass = Math.min(1, hn.pts / 1600);
        const w = mass * 0.68 * Math.exp(-dist2 / (reach * reach));
        if (w > bestW) { bestW = w; bestNode = hn; }
      }
      if (!bestNode || bestW < 0.08) continue;
      px = lerp(px, bestNode.homeWeb.x, bestW);
      py = lerp(py, bestNode.homeWeb.y, bestW);
      pz = lerp(pz, bestNode.homeWeb.z, bestW);
      const pal = GRAVITY_DUST_PALETTE[rng.int(GRAVITY_DUST_PALETTE.length)];
      const bright = 0.45 + 0.55 * rng.next();
      pushPoint(px, py, pz, [
        lerp(pal[0], bestNode.col[0], 0.45) * bright,
        lerp(pal[1], bestNode.col[1], 0.45) * bright,
        lerp(pal[2], bestNode.col[2], 0.45) * bright,
      ], 2.2 + rng.next() * 3.0, 0.78, bestNode.galaxyIndex);
    }

    // Structural arcs (PICO: equatorial reference ring, internal backbone arcs, red cycle arc)
    const arcPositions = [], arcColors = [], arcSizes = [], arcAlphas = [];
    let arcSeq = 0;
    function pushArc(x, y, z, c, size, alpha) {
      arcPositions.push(x * K, y * K, z * K);
      arcColors.push(c[0], c[1], c[2]);
      arcSizes.push(size); arcAlphas.push(alpha); arcSeq++;
    }
    for (let i = 0; i < 180; i++) {
      const ang = (i / 180) * TAU;
      pushArc(Math.cos(ang) * GALAXY_WEB_R0, 0, Math.sin(ang) * GALAXY_WEB_R0, [0.24, 0.46, 0.72], 2.5, 0.8);
    }
    backboneArcs.forEach(([aWeb, bWeb, rgb], idx) => {
      const midShell = INNER_ARC_SHELLS[idx % INNER_ARC_SHELLS.length];
      const midDir = safeNormalize(mul(add(aWeb, bWeb), 0.5));
      const ctrlWeb = mul(midDir, midShell);
      const steps = 12;
      for (let s = 1; s < steps; s++) {
        const t = s / steps, omt = 1 - t;
        const wx = omt * omt * aWeb.x + 2 * omt * t * ctrlWeb.x + t * t * bWeb.x;
        const wy = omt * omt * aWeb.y + 2 * omt * t * ctrlWeb.y + t * t * bWeb.y;
        const wz = omt * omt * aWeb.z + 2 * omt * t * ctrlWeb.z + t * t * bWeb.z;
        pushArc(wx, wy, wz, [rgb[0] * 0.55, rgb[1] * 0.55, rgb[2] * 0.62], 2.6, 0.6);
      }
    });
    doc.redViolations.forEach((rv, idx) => {
      const aWeb = entityPos.get(rv.from), bWeb = entityPos.get(rv.to);
      if (!aWeb || !bWeb) return;
      const deepShell = INNER_ARC_SHELLS[(idx + 2) % 3] * 0.85;
      const ctrlWeb = mul(safeNormalize(mul(add(aWeb, bWeb), 0.5)), deepShell);
      const steps = 34;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps, omt = 1 - t;
        const wx = omt * omt * aWeb.x + 2 * omt * t * ctrlWeb.x + t * t * bWeb.x;
        const wy = omt * omt * aWeb.y + 2 * omt * t * ctrlWeb.y + t * t * bWeb.y;
        const wz = omt * omt * aWeb.z + 2 * omt * t * ctrlWeb.z + t * t * bWeb.z;
        pushArc(wx, wy, wz, [1.0, 0.24, 0.30], 6.6, 0.98);
      }
    });

    return {
      doc, K,
      clusters: clusters.map((c, i) => ({
        ...c,
        centerScene: centersScene[i],
        centerWeb: centersWeb[i],
        rd: galaxyRd[i],
        weight: rawMass[i] / maxRawMass,
        colors: c.colorRgb,
      })),
      centersScene,
      gravityWells,
      clusterPointSets: clusterPointSets.map((set) => ({
        positions: new Float32Array(set.positions),
        colors: new Float32Array(set.colors),
        sizes: new Float32Array(set.sizes),
        alphas: new Float32Array(set.alphas),
        phases: new Float32Array(set.phases),
        count: set.count,
      })),
      pointCount: pointSeq,
      arcPositions: new Float32Array(arcPositions),
      arcColors: new Float32Array(arcColors),
      arcSizes: new Float32Array(arcSizes),
      arcAlphas: new Float32Array(arcAlphas),
      arcCount: arcSizes.length,
      nodeCount: nodes.length,
      haloCount: haloSamples,
    };
  }

  // ---- Three.js building ---------------------------------------------------
  PICO.Galaxy = {
    decodeGalaxy,
    buildGalaxy,
  };
})();
