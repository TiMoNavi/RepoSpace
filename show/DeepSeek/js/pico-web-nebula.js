/* PICO Web Nebula — the galaxy-nebula look from RepoSpace/PICO Web (`galaxy-3d-client.js`)
 * on top of the original PICO galaxy-3d.json local star-cloud buckets.
 *
 * Copied / adapted from:
 *   deployment/RepoSpace-main/incremental-graph/frontends/web/views/galaxy-3d-client.js
 *     - createPointSourceLayer()            (lines 131-283; star-sprite GLSL, additive blending)
 *     - buildGravityField() shell dust      (lines 1721-1945; 0.80R / 1.00R / 1.28R three-shell dust,
 *       deterministic xorshift RNG, gaussian thickness, palette, gravity-well capture)
 *     - createEquatorialRingMaterial()       (lines 610-661; Web's equatorial holo ring rails/ticks/sweep,
 *       mounted here at R0 + 4.6 web units with band ±0.55 as around the developer)
 * The unmodified Web source is kept at reference/picoweb/galaxy-3d-client.js.
 * DeepSeek art-direction layer on top: a screen-space developer capsule mask that raises
 * transparency only where nebula pixels overlap the person (shader-injected, non-overlap untouched).
 *
 * Scene-scale adaptation: Web's R0=14 unit sphere is shown at 1.512 m around the seated developer.
 * The PICO cluster names, local cloud points, colours, masses and counts are untouched; their six
 * centres are arranged as a halo around the developer (corePositions), and the Web gravity-field
 * dust shells wrap that same centre.
 */
(function () {
  'use strict';
  const PICO = (window.PICO = window.PICO || {});
  const PI = Math.PI, TAU = PI * 2;
  let layers = [];

  // -------------------------------------------------------------------------
  // Copied Web star-point layer (galaxy-3d-client.js: createPointSourceLayer)
  // Presentation-only edits: configurable min point px so 4K/1080p keep visible stars;
  // the returned layer is collected in `layers` for the caller.
  // -------------------------------------------------------------------------
  function createPointSourceLayer(THREE, maxCount, maxPointPx, minPointPx) {
    const geo = new THREE.BufferGeometry();
    const dyn = (k) => new THREE.BufferAttribute(new Float32Array(maxCount * k), k).setUsage(THREE.DynamicDrawUsage);
    const attrs = {
      position: dyn(3), aCol: dyn(3), aTint: dyn(3),
      aSize: dyn(1), aA: dyn(1), aSpike: dyn(1), aHalo: dyn(1), aCoreK: dyn(1), aSeed: dyn(1), aWm: dyn(1),
    };
    Object.keys(attrs).forEach((k) => geo.setAttribute(k, attrs[k]));
    geo.setDrawRange(0, 0);

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uScale: { value: 1000 },
        uTime: { value: 0 },
        uMinPx: { value: minPointPx },
        uMaxPx: { value: maxPointPx },
      },
      vertexShader: `
        attribute vec3 aCol;
        attribute vec3 aTint;
        attribute float aSize;
        attribute float aA;
        attribute float aSpike;
        attribute float aHalo;
        attribute float aCoreK;
        attribute float aSeed;
        attribute float aWm;
        uniform float uScale;
        uniform float uMinPx;
        uniform float uMaxPx;
        varying vec3 vCol;
        varying vec3 vTint;
        varying float vA;
        varying float vSpike;
        varying float vHalo;
        varying float vCoreK;
        varying float vSeed;
        varying float vWm;
        varying float vPx;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vWm = aWm;
          float px = aSize * uScale / max(-mv.z, 0.05);
          vCol = aCol;
          vTint = aTint;
          vA = aA * clamp(px / uMinPx, 0.0, 1.0);
          vSpike = aSpike;
          vHalo = aHalo;
          vCoreK = aCoreK;
          vSeed = aSeed;
          vPx = clamp(px, uMinPx, uMaxPx);
          gl_PointSize = vPx;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        varying vec3 vCol;
        varying vec3 vTint;
        varying float vA;
        varying float vSpike;
        varying float vHalo;
        varying float vCoreK;
        varying float vSeed;
        varying float vWm;
        varying float vPx;
        void main() {
          vec2 p = (gl_PointCoord - 0.5) * 2.0;
          p.y = -p.y;
          float r = length(p);
          if (r >= 1.0) discard;
          float rpx = r * 0.5 * vPx;
          float cr = clamp(0.5 * vPx * 1.9 / sqrt(vCoreK), 1.2, 15.0);
          float q = rpx / cr;
          float gaussCore = exp(-q * q);
          float solidCore = 1.0 - smoothstep(0.65, 1.0, q);
          float core = mix(solidCore, gaussCore, smoothstep(0.10, 0.45, vHalo));
          float edge = 1.0 - smoothstep(0.55, 1.0, r);
          float glow = pow(1.0 - r, 3.6) * edge;
          float mid = exp(-r * r * 26.0) * edge;
          float breathe = 1.0 + 0.03 * sin(uTime * 1.7 + vSeed * 40.0);
          vec3 white = mix(mix(vCol, vTint, 0.30), vec3(1.0), vWm * 0.55);
          vec3 haloCol = mix(white, vCol, smoothstep(0.0, 0.16, r));
          float ax = abs(p.x);
          float ay = abs(p.y);
          float taper = 1.0 - smoothstep(0.10, 0.80, max(ax, ay));
          float wH = 0.004 + 0.010 * ax;
          float wV = 0.004 + 0.010 * ay;
          float spikeH = exp(-(ay * ay) / (wH * wH)) * taper;
          float spikeV = exp(-(ax * ax) / (wV * wV)) * taper;
          vec2 d45 = vec2(p.x + p.y, p.x - p.y) * 0.70710678;
          float diag = (exp(-(d45.y * d45.y) / 0.0004) + exp(-(d45.x * d45.x) / 0.0004))
                     * (1.0 - smoothstep(0.05, 0.42, r)) * 0.18;
          float spikes = (spikeH + spikeV + diag) * vSpike;
          vec3 spikeCol = mix(white, vCol, smoothstep(0.0, 0.6, r));
          float solidW = 1.0 - smoothstep(0.10, 0.45, vHalo);
          vec2 pn = p * (0.5 * vPx / cr);
          float zz = sqrt(max(0.0, 1.0 - dot(pn, pn)));
          vec3 nrm = vec3(pn, zz);
          float diff = max(dot(nrm, normalize(vec3(-0.55, 0.60, 0.58))), 0.0);
          float rim = pow(1.0 - zz, 3.0) * 0.35;
          vec3 planetCol = vCol * (0.20 + 1.15 * diff) + vCol * rim;
          // Web's L1 view suppresses the star-cross term; keep the original 0.0 so the
          // galaxy reads as star dust rather than a field of crosses.
          vec3 col = white * gaussCore * 1.40 * (1.0 - solidW)
                   + planetCol * solidCore * solidW * 1.25
                   + haloCol * (glow * 0.34 + mid * 0.34) * vHalo
                   + spikeCol * spikes * 0.0;
          col *= vA * breathe;
          col = 1.0 - exp(-col * 1.35);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    layers.push(points);
    const layer = {
      points, mat, geo, max: maxCount, k: 0,
      begin() { this.k = 0; },
      add(pos, col, tint, size, alpha, spike, halo, coreK, seed, wm) {
        if (this.k >= this.max) return;
        const i = this.k++;
        attrs.position.setXYZ(i, pos.x, pos.y, pos.z);
        attrs.aCol.setXYZ(i, col.r, col.g, col.b);
        attrs.aTint.setXYZ(i, tint.r, tint.g, tint.b);
        attrs.aSize.setX(i, size);
        attrs.aA.setX(i, alpha);
        attrs.aSpike.setX(i, spike);
        attrs.aHalo.setX(i, halo);
        attrs.aCoreK.setX(i, coreK);
        attrs.aSeed.setX(i, seed || 0);
        attrs.aWm.setX(i, wm === undefined ? 0.65 : wm);
      },
      end() {
        geo.setDrawRange(0, this.k);
        Object.keys(attrs).forEach((k) => { attrs[k].needsUpdate = true; });
      },
    };
    return layer;
  }


  function makeHazeTexture(THREE, color) {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    g.addColorStop(0, 'rgba(255,255,255,0.98)');
    g.addColorStop(0.10, 'rgba(255,255,255,0.72)');
    g.addColorStop(0.26, color + 'd6');
    g.addColorStop(0.55, color + '58');
    g.addColorStop(0.82, color + '16');
    g.addColorStop(1, color + '00');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  // Copied Web equatorial AI-fleet holo ring material (galaxy-3d-client.js, lines 610-661).
  // Double rails + lane glow + 96 radial ticks + travelling sweep.
  function createEquatorialRingMaterial(THREE, innerR, outerR) {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uInnerR: { value: innerR },
        uOuterR: { value: outerR },
        uTime: { value: 0.0 },
        uActiveRatio: { value: 0.6 },
        uConflict: { value: 0.0 },
      },
      vertexShader: `
        varying vec2 vXY;
        void main() {
          vXY = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uInnerR;
        uniform float uOuterR;
        uniform float uTime;
        uniform float uActiveRatio;
        uniform float uConflict;
        varying vec2 vXY;

        void main() {
          float r = length(vXY);
          float t = clamp((r - uInnerR) / max(uOuterR - uInnerR, 0.001), 0.0, 1.0);
          float ang = atan(vXY.y, vXY.x);

          float railInner = exp(-pow((t - 0.16) * 34.0, 2.0));
          float railOuter = exp(-pow((t - 0.84) * 34.0, 2.0));
          float laneGlow = exp(-pow((t - 0.50) * 5.2, 2.0)) * 0.14;
          float ticks = pow(0.5 + 0.5 * cos(ang * 96.0), 18.0)
            * smoothstep(0.18, 0.28, t) * smoothstep(0.82, 0.72, t);
          float sweep = 0.62 + 0.38 * sin(ang * 4.0 - uTime * 1.15);

          vec3 baseCol = mix(vec3(0.24, 0.74, 0.98), vec3(0.96, 0.30, 0.36), uConflict * 0.65);
          vec3 col = mix(baseCol, vec3(0.92, 0.98, 1.0), (railInner + railOuter) * 0.42);
          float alpha = (railInner * 0.42 + railOuter * 0.30 + laneGlow + ticks * 0.26)
            * sweep * (0.24 + 0.76 * uActiveRatio);

          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.85));
        }
      `,
    });
  }

  function makeSparkTexture(THREE) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.22, 'rgba(255,255,255,0.92)');
    g.addColorStop(0.48, 'rgba(255,255,255,0.36)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    return tex;
  }

  // ---------------------------------------------------------------------------
  // Person overlap mask (DeepSeek art-direction layer, not upstream Web code)
  //
  // The Web star shader / haze / rings stay untouched everywhere; only where a nebula
  // fragment lands on the seated developer's screen-space capsule do we raise its
  // transparency (uMaskMin), with a soft shoulder back to full opacity. The capsule is
  // re-projected every frame, so it still follows the developer while orbiting/zooming.
  // ---------------------------------------------------------------------------
  const MASK_GLSL = `
    uniform vec2 uMaskA;
    uniform vec2 uMaskB;
    uniform float uMaskRa;
    uniform float uMaskRb;
    uniform float uMaskSoft;
    uniform float uMaskMin;
    uniform vec2 uMaskRes;
    uniform vec2 uMaskStage;
    float nebulaPersonMask() {
      vec2 s = gl_FragCoord.xy / max(uMaskRes, vec2(1.0));
      s.y = 1.0 - s.y; // gl_FragCoord is bottom-origin; the capsule is in top-left stage pixels
      s *= uMaskStage;
      vec2 pa = s - uMaskA;
      vec2 ba = uMaskB - uMaskA;
      float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1.0), 0.0, 1.0);
      float d = length(pa - ba * h);
      float rad = mix(uMaskRa, uMaskRb, h);
      return mix(uMaskMin, 1.0, smoothstep(rad, rad + uMaskSoft, d));
    }
  `;

  function injectMaskIntoShaderMaterial(mat, maskUniforms, from, to) {
    Object.assign(mat.uniforms, maskUniforms);
    if (mat.fragmentShader.indexOf(from) < 0) throw new Error('nebula mask anchor not found: ' + from);
    mat.fragmentShader = MASK_GLSL + '\n' + mat.fragmentShader.replace(from, to);
    mat.needsUpdate = true;
    return mat;
  }

  // Built-in three r128 materials (SpriteMaterial / MeshBasicMaterial / PointsMaterial) all
  // end their fragment main() with the same outgoingLight line; multiply it by the mask.
  function injectMaskIntoBuiltIn(mat, maskUniforms) {
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, maskUniforms);
      shader.fragmentShader = MASK_GLSL + '\n' + shader.fragmentShader.replace(
        'gl_FragColor = vec4( outgoingLight, diffuseColor.a );',
        'gl_FragColor = vec4( outgoingLight * nebulaPersonMask(), diffuseColor.a );'
      );
    };
    mat.customProgramCacheKey = () => 'pico-web-nebula-person-mask-v1';
    mat.needsUpdate = true;
    return mat;
  }

  function createNebula(raw, THREE, opts) {
    opts = opts || {};
    layers = [];
    const doc = PICO.Galaxy.decodeGalaxy(raw);
    const K = opts.stageScale || 0.108;
    const built = PICO.Galaxy.buildGalaxy(doc, { stageScale: K });
    const R0 = 14 * K; // 1.512 m once the Web R0=14 sphere is placed in the room
    const dpr = opts.pixelRatio || 1;
    const group = new THREE.Group();
    group.name = 'pico_web_galaxy_nebula';

    // person overlap mask (world-space capsule around the seated developer, projected in update)
    const personMask = Object.assign({
      top: [-0.85, 1.62, 0.18], topRadius: 0.30,
      bottom: [-0.85, 0.40, 0.18], bottomRadius: 0.45,
      softRatio: 0.48, min: 0.15,
    }, opts.personMask || {});
    const maskStageW = 1920, maskStageH = 1080;
    const maskUniforms = {
      uMaskA: { value: new THREE.Vector2(0, 0) },
      uMaskB: { value: new THREE.Vector2(0, 0) },
      uMaskRa: { value: 40 },
      uMaskRb: { value: 55 },
      uMaskSoft: { value: 25 },
      uMaskMin: { value: personMask.min },
      uMaskRes: { value: new THREE.Vector2(1920, 1080) },
      uMaskStage: { value: new THREE.Vector2(maskStageW, maskStageH) },
    };
    const maskWorldA = new THREE.Vector3(personMask.top[0], personMask.top[1], personMask.top[2]);
    const maskWorldB = new THREE.Vector3(personMask.bottom[0], personMask.bottom[1], personMask.bottom[2]);
    const maskProj = new THREE.Vector3();
    const maskOffset = new THREE.Vector3();
    const maskCamRight = new THREE.Vector3();
    function projectMaskWorld(world, camera, out) {
      maskProj.copy(world).project(camera);
      out[0] = (maskProj.x * 0.5 + 0.5) * maskStageW;
      out[1] = (-maskProj.y * 0.5 + 0.5) * maskStageH;
    }
    function updatePersonMask(camera) {
      if (!camera) return;
      camera.updateMatrixWorld();
      camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
      const e = camera.matrixWorld.elements;
      maskCamRight.set(e[0], e[1], e[2]).normalize();
      const a = [0, 0], b = [0, 0];
      projectMaskWorld(maskWorldA, camera, a);
      projectMaskWorld(maskWorldB, camera, b);
      maskOffset.copy(maskWorldA).addScaledVector(maskCamRight, personMask.topRadius).project(camera);
      const arx = (maskOffset.x * 0.5 + 0.5) * maskStageW, ary = (-maskOffset.y * 0.5 + 0.5) * maskStageH;
      maskOffset.copy(maskWorldB).addScaledVector(maskCamRight, personMask.bottomRadius).project(camera);
      const brx = (maskOffset.x * 0.5 + 0.5) * maskStageW, bry = (-maskOffset.y * 0.5 + 0.5) * maskStageH;
      const ra = Math.hypot(arx - a[0], ary - a[1]);
      const rb = Math.hypot(brx - b[0], bry - b[1]);
      maskUniforms.uMaskA.value.set(a[0], a[1]);
      maskUniforms.uMaskB.value.set(b[0], b[1]);
      maskUniforms.uMaskRa.value = ra;
      maskUniforms.uMaskRb.value = rb;
      maskUniforms.uMaskSoft.value = (ra + rb) * 0.5 * personMask.softRatio;
      maskUniforms.uMaskMin.value = personMask.min;
    }

    const clusterCount = built.clusters.length;
    const corePositions = opts.corePositions || built.clusters.map((c) => [c.centerScene.x, c.centerScene.y, c.centerScene.z]);
    const clusterColors = [];
    built.clusters.forEach((c) => {
      const hex = c.colorHex || '#38c8ff';
      clusterColors.push(new THREE.Color(hex));
    });

    // Group-local cluster points; source: PICO GalaxyNebulaSceneBuilder via PICO.Galaxy.buildGalaxy.
    const totalClusterPts = built.clusterPointSets.reduce((s, set) => s + set.count, 0);
    const arcCount = built.arcCount || 0;
    const SHELL_BUDGET = 9000;
    const layer = createPointSourceLayer(THREE, totalClusterPts + arcCount + SHELL_BUDGET + 256,
      (opts.maxPointPx || 18) * dpr, (opts.minPointPx || 1.7) * dpr);
    injectMaskIntoShaderMaterial(layer.mat, maskUniforms,
      'gl_FragColor = vec4(col, 1.0);', 'gl_FragColor = vec4(col * nebulaPersonMask(), 1.0);');

    const tmpV = new THREE.Vector3();
    const white = new THREE.Color(1, 1, 1);
    const col = new THREE.Color();
    const tint = new THREE.Color();

    layer.begin();

    // --- PICO cluster clouds (local buckets around each cluster centre) ------
    built.clusters.forEach((cluster, ci) => {
      const set = built.clusterPointSets[ci];
      const off = corePositions[ci] || [cluster.centerScene.x, cluster.centerScene.y, cluster.centerScene.z];
      const base = clusterColors[ci];
      for (let i = 0; i < set.count; i++) {
        tmpV.set(set.positions[i * 3] + off[0], set.positions[i * 3 + 1] + off[1], set.positions[i * 3 + 2] + off[2]);
        col.setRGB(set.colors[i * 3], set.colors[i * 3 + 1], set.colors[i * 3 + 2]);
        tint.copy(col).lerp(white, 0.5);
        const rawSize = set.sizes[i];
        const sizeWorld = 0.0010 + Math.pow(rawSize, 1.2) * 0.00155;
        const alpha = set.alphas[i] * 0.55;
        const halo = rawSize > 4.6 ? 0.72 : 0.12;
        layer.add(tmpV, col, tint, sizeWorld, alpha, 0, halo, rawSize > 4.6 ? 340 : 520,
          set.phases[i], 0.58);
      }
    });

    // --- Web gravity-field shells --------------------------------------------
    // Copied layout from galaxy-3d-client.js buildGravityField (lines 1725-1745).
    const SHELL_LAYERS = [
      { r: R0 * 0.80, sigma: R0 * 0.045, share: 0.26, spin: 0.0045 },
      { r: R0 * 1.00, sigma: R0 * 0.060, share: 0.44, spin: -0.0028 },
      { r: R0 * 1.28, sigma: R0 * 0.070, share: 0.30, spin: 0.0016 },
    ];
    let rs = 0x9e3779b9 ^ (clusterCount * 2654435761);
    const rnd = () => {
      rs ^= rs << 13; rs >>>= 0; rs ^= rs >>> 17; rs ^= rs << 5; rs >>>= 0;
      return rs / 4294967296;
    };
    const gauss = () => {
      let u = 0;
      while (u === 0) u = rnd();
      return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(TAU * rnd());
    };
    const magnitude = () => {
      const m = Math.pow(rnd(), 4.2);
      return { size: 0.12 + m * 0.95, bright: 0.45 + 0.55 * Math.pow(rnd(), 1.3) + m * 0.7 };
    };
    const heavy = corePositions.map((p, i) => {
      const h = 0.35 * (built.clusters[i].rd || 3.6) * K;
      return { home: new THREE.Vector3(p[0], p[1], p[2]), h, mass: (built.clusterPointSets[i].count || 1) / 1800 };
    });
    const palette = ['#8b99b0', '#9fd4f5', '#f3d9ad', '#b9b2ee', '#a6dcc6'].map((c) => new THREE.Color(c));
    const P = new THREE.Vector3();
    SHELL_LAYERS.forEach((L, li) => {
      const count = Math.round(SHELL_BUDGET * L.share);
      for (let k = 0; k < count; k++) {
        const u = rnd() * 2 - 1, a = rnd() * TAU, rr = Math.sqrt(1 - u * u);
        P.set(Math.cos(a) * rr, u, Math.sin(a) * rr).multiplyScalar(L.r + gauss() * L.sigma);
        if (li === 1) {
          let best = -1, bestW = 0;
          for (let e = 0; e < heavy.length; e++) {
            const hn = heavy[e];
            const d = P.distanceTo(hn.home);
            const w = Math.min(1, hn.mass) * 0.55 * Math.exp(-Math.pow(d / (3.0 * hn.h), 2));
            if (w > bestW) { bestW = w; best = e; }
          }
          if (best >= 0 && bestW > 0.05) {
            P.lerp(heavy[best].home, bestW);
            if (bestW > 0.14) P.sub(heavy[best].home);
          }
        }
        const mag = magnitude();
        const depthK = li === 0 ? 0.55 : (li === 2 ? 0.75 : 1.0);
        col.copy(palette[Math.floor(rnd() * palette.length)]);
        tint.copy(col).lerp(white, 0.45);
        const hsize = (0.24 + mag.size * 0.75) * 0.015;
        layer.add(P, col, tint, hsize, mag.bright * 0.66 * depthK, 0,
          mag.size > 0.55 ? 0.42 : 0.10, 420, rnd() * TAU, 0.55);
      }
    });

    // --- PICO structural arcs (also part of the original galaxy builder) -----
    for (let i = 0; i < arcCount; i++) {
      tmpV.set(built.arcPositions[i * 3], built.arcPositions[i * 3 + 1], built.arcPositions[i * 3 + 2]);
      col.setRGB(built.arcColors[i * 3], built.arcColors[i * 3 + 1], built.arcColors[i * 3 + 2]);
      tint.copy(col).lerp(white, 0.35);
      const s = built.arcSizes[i];
      layer.add(tmpV, col, tint, 0.0022 + s * 0.0011, 0.62, 0,
        0.4, 520, i * 0.618, 0.45);
      if (i % 28 === 0) {
        // occasional brighter relay star along an arc
        layer.add(tmpV, col, white, 0.010, 0.9, 0, 0.7, 420, i * 0.37, 0.72);
      }
    }
    layer.end();

    const points = layers[0];
    points.renderOrder = 3;
    group.add(points);

    // --- Soft galaxy cores / nebula gas: Web's haze idea rendered as additive sprites
    const hazeGroup = new THREE.Group();
    function addHaze(x, y, z, colorHex, size, opacity, phase) {
      const mat = new THREE.SpriteMaterial({
        map: makeHazeTexture(THREE, colorHex), color: 0xffffff, transparent: true,
        opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      });
      injectMaskIntoBuiltIn(mat, maskUniforms);
      const sprite = new THREE.Sprite(mat);
      sprite.position.set(x, y, z);
      sprite.scale.set(size, size, 1);
      sprite.userData.baseOpacity = opacity;
      sprite.userData.phase = phase || 0;
      sprite.userData.breath = 0.10;
      hazeGroup.add(sprite);
      return sprite;
    }
    corePositions.forEach((p, i) => {
      const c = built.clusters[i];
      const hex = c.colorHex || '#38c8ff';
      // tight white-hot core + wide coloured cloud (the "核 + 晕 + 团块" of PICO's field)
      addHaze(p[0], p[1], p[2], hex, 0.52 + 0.21 * c.scaleFactor, 0.66 + 0.12 * c.weight, i * 0.9);
      addHaze(p[0], p[1], p[2], hex, 1.42 + 0.33 * c.scaleFactor, 0.25 + 0.06 * c.weight, i * 0.9 + 0.4);
    });
    // large, very faint gas envelope wrapping the developer (cool → warm cloud pockets)
    const gasDirs = [
      [-1.15, 0.55, -0.35, '#5ee6b5', 1.50, 0.115],
      [0.95, 0.95, -0.45, '#ffb347', 1.30, 0.100],
      [-0.55, -0.85, 0.55, '#b388ff', 1.42, 0.105],
      [1.05, -0.35, 0.65, '#ff8fb1', 1.30, 0.085],
      [-1.30, -0.15, -0.85, '#38c8ff', 1.45, 0.105],
      [1.45, 0.25, -0.95, '#70c6d8', 1.35, 0.085],
      [-0.15, 1.40, -0.85, '#c9b8ff', 1.30, 0.100],
    ];
    gasDirs.forEach(([gx, gy, gz, hex, size, op], i) => addHaze(gx, gy, gz, hex, size, op, i * 1.3));
    group.add(hazeGroup);

    // --- Orbital rings, inspired by Web's equatorial imaging bands and PICO structural arcs
    const ringGroup = new THREE.Group();
    ringGroup.rotation.set(0.34, 0.1, -0.10);
    const sparkTex = makeSparkTexture(THREE);
    [
      [R0 * 1.03, 0.0052, 0x70c6d8, 0.25, 0.05, 150],
      [R0 * 1.17, 0.0034, 0xc9b8ff, 0.16, -0.11, 110],
    ].forEach(([rad, tube, colHex, op, tilt, sparkCount], i) => {
      const geo = new THREE.TorusGeometry(rad, tube, 8, 220);
      const mat = new THREE.MeshBasicMaterial({
        color: colHex, transparent: true, opacity: op,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      });
      injectMaskIntoBuiltIn(mat, maskUniforms);
      const ring = new THREE.Mesh(geo, mat);
      ring.rotation.x = PI / 2 + tilt;
      ring.rotation.y = (i - 1) * 0.08;
      ring.userData.baseOpacity = op;
      // PICO Web-style orbit band relays: tiny sparkling nodes riding the ring
      const dpos = new Float32Array(sparkCount * 3);
      const dcol = new Float32Array(sparkCount * 3);
      const baseCol = new THREE.Color(colHex);
      const ccol = new THREE.Color();
      let sr = 0x51ed270b ^ (i * 2654435761 + 17);
      const srnd = () => { sr ^= sr << 13; sr >>>= 0; sr ^= sr >>> 17; sr ^= sr << 5; sr >>>= 0; return sr / 4294967296; };
      for (let k = 0; k < sparkCount; k++) {
        const a = (k + srnd() * 0.65) / sparkCount * TAU;
        const rr = rad + (srnd() - 0.5) * 0.018;
        dpos[k * 3] = Math.cos(a) * rr;
        dpos[k * 3 + 1] = Math.sin(a) * rr;
        dpos[k * 3 + 2] = (srnd() - 0.5) * 0.010;
        ccol.copy(baseCol).lerp(new THREE.Color(1, 1, 1), 0.25 + srnd() * 0.6);
        dcol[k * 3] = ccol.r; dcol[k * 3 + 1] = ccol.g; dcol[k * 3 + 2] = ccol.b;
      }
      const dgeo = new THREE.BufferGeometry();
      dgeo.setAttribute('position', new THREE.BufferAttribute(dpos, 3));
      dgeo.setAttribute('color', new THREE.BufferAttribute(dcol, 3));
      const dmat = new THREE.PointsMaterial({
        map: sparkTex, size: 0.050 + i * 0.006, transparent: true, opacity: 0.78 - i * 0.14,
        vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false,
        sizeAttenuation: true, toneMapped: false,
      });
      injectMaskIntoBuiltIn(dmat, maskUniforms);
      const dots = new THREE.Points(dgeo, dmat);
      dots.frustumCulled = false;
      ring.userData.dotsMat = dmat;
      ring.userData.baseDots = dmat.opacity;
      ring.add(dots);
      ringGroup.add(ring);
    });
    // Web's equatorial holo ring: R_EQUATOR_RING = R0 + 4.6 (web units), band ±0.55.
    const eqRingRadius = R0 + 4.6 * K;
    const eqRingMat = createEquatorialRingMaterial(THREE, eqRingRadius - 0.55 * K, eqRingRadius + 0.55 * K);
    injectMaskIntoShaderMaterial(eqRingMat, maskUniforms,
      'gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.85));',
      'gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.85) * nebulaPersonMask());');
    const eqRing = new THREE.Mesh(new THREE.RingGeometry(eqRingRadius - 0.55 * K, eqRingRadius + 0.55 * K, 180, 1), eqRingMat);
    eqRing.rotation.x = -PI / 2;
    eqRing.name = 'pico_web_equatorial_ring';
    ringGroup.add(eqRing);
    group.add(ringGroup);

    return {
      group, doc, built, points, hazeGroup, ringGroup, corePositions, R0,
      update(time, camera, drawingBufferHeight, drawingBufferWidth) {
        const mat = points.material;
        mat.uniforms.uTime.value = time;
        const h = drawingBufferHeight || 2160;
        const w = drawingBufferWidth || Math.round(h * 16 / 9);
        maskUniforms.uMaskRes.value.set(w, h);
        updatePersonMask(camera);
        mat.uniforms.uScale.value = h / (2 * Math.tan(THREE.MathUtils.degToRad((camera ? camera.fov : 36) * 0.5)));
        ringGroup.rotation.y = 0.1 + Math.sin(time * 0.08) * 0.05;
        ringGroup.children.forEach((ring, i) => {
          if (ring.userData.baseOpacity === undefined) return;
          const pulse = 0.90 + 0.10 * Math.sin(time * 0.55 + i * 1.1);
          ring.material.opacity = ring.userData.baseOpacity * pulse;
          if (ring.userData.dotsMat) ring.userData.dotsMat.opacity = ring.userData.baseDots * (0.85 + 0.15 * Math.sin(time * 0.9 + i * 1.7));
        });
        eqRingMat.uniforms.uTime.value = time;
        // Web drives uActiveRatio/uConflict from live agent state; here the PICO web ring stays calm.
        eqRingMat.uniforms.uActiveRatio.value = 0.82;
        eqRingMat.uniforms.uConflict.value = 0.0;
        hazeGroup.children.forEach((s, i) => {
          const p = s.userData.phase || 0;
          s.material.opacity = s.userData.baseOpacity * (1.0 + 0.10 * Math.sin(time * 0.7 + p * 2.1));
        });
      },
    };
  }

  PICO.Nebula = { createNebula };
})();
