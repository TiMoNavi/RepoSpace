
    /**
     * 星系知识图谱 · Celestial Galaxy KG
     * 核心视觉与严格 4 级层级架构（星系 ⊃ 星团 ⊃ 恒星系 ⊃ 行星 ⊃ 卫星）：
     * 1. 无可视化外壳：球面仅为隐形流形（R0 = 14）；内层设置 3 级隐形同心球壳供异常红线与系内连线穿行。
     * 2. 反向稀疏占位星尘：主星团之外的稀疏空域星尘更丰盈，主星团附近自动避让衰减，突出 7 大椭圆星系主体。
     * 3. 7 大椭圆星系 · 19 星团 · 37 恒星系（无虚线外框，彻底打散共线排布，引入立体径向起伏）。
     * 4. 统一光学亮度曲线 + 分辨率无关 GPU 光学辉光与衍射星芒：默认 1.00x 下 L1 清晰不曝、L2/L3 锐利细腻。
     * 5. 严格 4 级递归：
     *    - L1 星系全览：7 大椭圆星系与其内部星团 + 穿透可见的黑洞/红线/赤道 AI 飞船；零常态连线、零行星。
     *    - L2 点进星系：球面鱼眼舒展，浮现星团与星系内关系弧，恒星周围微缩紧绕行星（不展开灰球带与行星连线）。
     *    - L3 点进恒星系：其余星团与同级恒星立刻压暗并收回未展开态；当前恒星系绽放全尺寸渐变行星、90 颗灰球小行星带与行星间动态关系弧。
     *    - L4 点进具体行星：展开环绕卫星（关键符号 / SKILL.md），高亮关联行星弧并同步右侧 Archify 2D 切片。
     * 6. 球体外围赤道全息环带 + 0~5 艘巡航 AI 飞船：实时指示正在修改代码的 Agent 数量、写入光束与写冲突预警。
     */
    (function () {
      'use strict';

      const R0 = 14.0;
      const R_EQUATOR_RING = R0 + 4.6;
      const INNER_SHELLS = [R0 * 0.76, R0 * 0.60, R0 * 0.45];
      const UP = new THREE.Vector3(0, 1, 0);
      const DIM_COLOR = new THREE.Color('#b8c6d8');
      const AMBER_COLOR = new THREE.Color('#f59e0b');
      const RED_COLOR = new THREE.Color('#ef4444');
      // RepoSpace 偏离告警：恒星自己的辉光变红变亮（不再叠加实心球）。深红=未暂缓，浅红=用户已暂缓
      const DRIFT_GLOW_RED = new THREE.Color('#ff1414');
      const DRIFT_GLOW_LIGHT = new THREE.Color('#ff9a9a');
      // 没人处理的时间越长，红色恒星越大（3 分钟 ×1.55，9 分钟 ×2.1，一小时封顶 ×3）；暂缓后不再长大
      const driftGrowth = (since) => (since ? Math.min(3.0, 1 + 0.55 * Math.log2(1 + Math.max(0, Date.now() - since) / 180000)) : 1.0);
      // 下层红星越多，上层（星团、星系）越红；一颗约 0.4，三颗约 0.75，更多趋近 1
      const driftWeight = (red, light) => 1 - Math.exp(-((red || 0) + 0.4 * (light || 0)) / 2.2);

      // =========================================================================
      // 1. 通用工具函数与程序化柔光贴图
      // =========================================================================
      let toastTimer = null;
      function showToast(msg) {
        const box = document.getElementById('toast-box');
        if (!box) return;
        box.textContent = msg;
        box.style.opacity = '1';
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
          box.style.opacity = '0';
        }, 2600);
      }

      function clamp01(v) {
        return Math.max(0.0, Math.min(1.0, v));
      }

      // 确定性伪随机（保证相同 ID 每次加载空间位置稳定）
      function seededRand(str) {
        let h = 2166136261 >>> 0;
        for (let i = 0; i < str.length; i++) {
          h ^= str.charCodeAt(i);
          h = Math.imul(h, 16777619);
        }
        return ((h >>> 0) % 10000) / 10000;
      }

      // Box-Muller 高斯采样（用于 3D 椭圆星系密度分布）
      function randGauss() {
        let u = 0;
        let v = 0;
        while (u === 0) u = Math.random();
        while (v === 0) v = Math.random();
        return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
      }

      function sphToUnit(latDeg, lonDeg) {
        const lat = THREE.MathUtils.degToRad(latDeg);
        const lon = THREE.MathUtils.degToRad(lonDeg);
        return new THREE.Vector3(
          Math.cos(lat) * Math.sin(lon),
          Math.sin(lat),
          Math.cos(lat) * Math.cos(lon)
        ).normalize();
      }

      function offsetOnSphere(centerUnit, dx, dy) {
        const ref = Math.abs(centerUnit.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UP;
        const right = new THREE.Vector3().crossVectors(ref, centerUnit).normalize();
        const up = new THREE.Vector3().crossVectors(centerUnit, right).normalize();
        return centerUnit.clone()
          .addScaledVector(right, dx)
          .addScaledVector(up, dy)
          .normalize();
      }

      function createBloomTexture() {
        const size = 128;
        const c = document.createElement('canvas');
        c.width = c.height = size;
        const ctx = c.getContext('2d');
        const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        g.addColorStop(0.0, 'rgba(255,255,255,1.0)');
        g.addColorStop(0.18, 'rgba(255,255,255,0.75)');
        g.addColorStop(0.45, 'rgba(255,255,255,0.22)');
        g.addColorStop(1.0, 'rgba(255,255,255,0.0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, size, size);
        return new THREE.CanvasTexture(c);
      }

      function createCircleRing(radius, colorHex, opacity, segments) {
        const seg = segments || 64;
        const pts = [];
        for (let i = 0; i <= seg; i++) {
          const a = (i / seg) * Math.PI * 2;
          pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
        }
        const geo = new THREE.BufferGeometry().setFromPoints(pts);
        const mat = new THREE.LineBasicMaterial({
          color: colorHex,
          transparent: true,
          opacity: opacity,
          depthWrite: false
        });
        return new THREE.Line(geo, mat);
      }

      // =========================================================================
      // 2. 自定义 GPU 着色器集合（WebGL1 兼容，纯数学无低清色带）
      // =========================================================================

      // 点源渲染层：整个场景的恒星、行星、卫星、小行星、星系中心亮星共用一个 THREE.Points（一次绘制）。
      // 不使用任何球体/网格：每个点是一张解析着色的发光精灵（白热内核 + 平滑晕 + 衍射十字星芒），
      // 屏幕大小 = 世界直径 × 焦距 / 距离，所以放大时自然变大、缩小时变小，不再需要把恒星“缩得非常小”。
      function createPointSourceLayer(maxCount, maxPointPx) {
        const geo = new THREE.BufferGeometry();
        const dyn = (k) => new THREE.BufferAttribute(new Float32Array(maxCount * k), k).setUsage(THREE.DynamicDrawUsage);
        const attrs = {
          position: dyn(3), aCol: dyn(3), aTint: dyn(3),
          aSize: dyn(1), aA: dyn(1), aSpike: dyn(1), aHalo: dyn(1), aCoreK: dyn(1), aSeed: dyn(1), aWm: dyn(1)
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
            uMaxPx: { value: maxPointPx }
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
              // 极小的点保底 3px 并按比例衰减亮度（远处自然变暗而不是消失）
              vA = aA * clamp(px / 3.0, 0.0, 1.0);
              vSpike = aSpike;
              vHalo = aHalo;
              vCoreK = aCoreK;
              vSeed = aSeed;
              vPx = clamp(px, 3.0, uMaxPx);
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

              // 内核半径按“屏幕像素”算（而不是占精灵的比例）：无论放大缩小，白热核心始终是锐利的小点
              float rpx = r * 0.5 * vPx;
              float cr = clamp(0.5 * vPx * 1.9 / sqrt(vCoreK), 1.2, 15.0);
              float q = rpx / cr;
              float gaussCore = exp(-q * q);
              float solidCore = 1.0 - smoothstep(0.65, 1.0, q);
              // 光晕很弱的点（行星/卫星/小行星）画成实心小圆盘，不发辉光；有光晕的（恒星）画成高斯亮核
              float core = mix(solidCore, gaussCore, smoothstep(0.10, 0.45, vHalo));

              // 紧凑的指数式外晕 + 中间的柔和过渡，最后平滑归零（边缘导数为 0）
              float edge = 1.0 - smoothstep(0.55, 1.0, r);
              float glow = pow(1.0 - r, 3.6) * edge;
              float mid = exp(-r * r * 26.0) * edge;
              float breathe = 1.0 + 0.03 * sin(uTime * 1.7 + vSeed * 40.0);

              vec3 white = mix(mix(vCol, vTint, 0.30), vec3(1.0), vWm * 0.55);
              // 由内到外：白热 → 光谱色 → 主题色，平滑过渡
              vec3 haloCol = mix(white, vCol, smoothstep(0.0, 0.16, r));

              // 衍射十字：细、短、从中心向末端逐渐变细变淡（只给较亮的恒星）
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
              vec3 col = white * gaussCore * 1.40 * (1.0 - solidW)
                       + planetCol * solidCore * solidW * 1.25
                       + haloCol * (glow * 0.34 + mid * 0.34) * vHalo
                       + spikeCol * spikes * 0.0;
              col *= vA * breathe;
              col = 1.0 - exp(-col * 1.35);
              gl_FragColor = vec4(col, 1.0);
            }
          `
        });

        const points = new THREE.Points(geo, mat);
        points.frustumCulled = false;
        const layer = {
          points: points, mat: mat, geo: geo, max: maxCount, k: 0,
          begin() { this.k = 0; },
          // pos: Vector3；col/tint: Color；size: 世界直径；alpha: 亮度；spike: 星芒强度；halo: 晕强度；coreK: 内核锐度（越大越小越亮）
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
          }
        };
        return layer;
      }

      // 行星彗尾渐隐轨道着色器
      function createOrbitalTrailMaterial(colorHex) {
        return new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          uniforms: {
            uColor: { value: new THREE.Color(colorHex) },
            uAngle: { value: 0.0 },
            uOpacity: { value: 0.42 }
          },
          vertexShader: `
            attribute float aTheta;
            varying float vTheta;
            void main() {
              vTheta = aTheta;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `,
          fragmentShader: `
            uniform vec3 uColor;
            uniform float uAngle;
            uniform float uOpacity;
            varying float vTheta;
            void main() {
              float diff = mod(uAngle - vTheta + 6.2831853, 6.2831853);
              float tail = exp(-diff * 1.45);
              float base = 0.14 + 0.86 * tail;
              gl_FragColor = vec4(mix(uColor, vec3(1.0), tail * 0.35), base * uOpacity);
            }
          `
        });
      }

      // 卡冈图雅风格黑洞相对论吸积盘着色器（多普勒聚束效应）
      function createBlackholeDiskMaterial() {
        return new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          uniforms: {
            uTime: { value: 0.0 },
            uOpacity: { value: 1.0 }
          },
          vertexShader: `
            varying vec2 vUv;
            void main() {
              vUv = uv;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `,
          fragmentShader: `
            uniform float uTime;
            uniform float uOpacity;
            varying vec2 vUv;

            void main() {
              vec2 p = vUv * 2.0 - 1.0;
              float r = length(p);
              if (r < 0.24 || r > 1.0) discard;
              float ang = atan(p.y, p.x);

              // 高速涡旋差速条纹
              float spiral1 = 0.55 + 0.45 * sin(ang * 5.0 - uTime * 3.4 + r * 16.0);
              float spiral2 = 0.65 + 0.35 * cos(ang * 9.0 - uTime * 2.1 - r * 22.0);
              float swirl = spiral1 * spiral2;

              // 多普勒聚束：一侧炽白金红，另一侧暗红余烬
              float doppler = 0.55 + 0.45 * cos(ang + 0.65);

              float innerRing = smoothstep(0.24, 0.31, r) * (1.0 - smoothstep(0.32, 0.44, r));
              float mainDisk = smoothstep(0.27, 0.38, r) * (1.0 - smoothstep(0.50, 1.0, r));

              vec3 deepRed = vec3(0.55, 0.04, 0.06);
              vec3 brightOrange = vec3(1.0, 0.34, 0.14);
              vec3 hotWhite = vec3(1.0, 0.88, 0.72);

              vec3 col = mix(deepRed, brightOrange, clamp(swirl * 0.75 + doppler * 0.45, 0.0, 1.0));
              col = mix(col, hotWhite, innerRing * 0.85 + pow(doppler, 3.0) * mainDisk * 0.45);

              float alpha = (innerRing * 0.98 + mainDisk * (0.52 + 0.48 * swirl) * (0.55 + 0.45 * doppler)) * uOpacity;
              gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
            }
          `
        });
      }

      // 黑洞面向镜头的引力透镜时空扭曲 + 上下弯折爱因斯坦光子环
      function createBlackholeLensMaterial() {
        return new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          uniforms: {
            uTime: { value: 0.0 },
            uOpacity: { value: 1.0 }
          },
          vertexShader: `
            varying vec2 vUv;
            void main() {
              vUv = uv;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `,
          fragmentShader: `
            uniform float uTime;
            uniform float uOpacity;
            varying vec2 vUv;

            void main() {
              vec2 p = vUv * 2.0 - 1.0;
              float r = length(p);
              if (r > 1.0) discard;
              float ang = atan(p.y, p.x);

              // 锐利爱因斯坦光子环
              float photonRing = exp(-pow((r - 0.34) * 28.0, 2.0));
              // 上下引力弯折光拱（卡冈图雅经典剪影）
              float archMask = pow(abs(sin(ang)), 1.6);
              float bentArch = exp(-pow((r - 0.42) * 14.0, 2.0)) * archMask;
              // 外围微弱时空涟漪畸变
              float ripple = (0.5 + 0.5 * sin(r * 26.0 - uTime * 2.5 + sin(ang * 3.0)))
                * smoothstep(0.36, 0.52, r) * (1.0 - smoothstep(0.62, 1.0, r)) * 0.24;

              vec3 col = vec3(1.0, 0.42, 0.22) * (photonRing * 1.15 + bentArch * 0.85)
                + vec3(1.0, 0.88, 0.76) * photonRing * 0.65
                + vec3(0.88, 0.14, 0.18) * ripple;
              float alpha = (photonRing * 0.95 + bentArch * 0.72 + ripple) * uOpacity;
              gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
            }
          `
        });
      }

      // 规划未实现（幽灵）全息虚线轮廓壳着色器
      function createGhostShellMaterial(colorHex) {
        return new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          uniforms: {
            uColor: { value: new THREE.Color(colorHex) },
            uAlpha: { value: 0.9 },
            uTime: { value: 0.0 }
          },
          vertexShader: `
            varying vec3 vNormalW;
            varying vec3 vViewDir;
            varying vec3 vLocal;
            void main() {
              vLocal = normalize(position);
              vec4 wp = modelMatrix * vec4(position, 1.0);
              vNormalW = normalize(mat3(modelMatrix) * normal);
              vViewDir = normalize(cameraPosition - wp.xyz);
              gl_Position = projectionMatrix * viewMatrix * wp;
            }
          `,
          fragmentShader: `
            uniform vec3 uColor;
            uniform float uAlpha;
            uniform float uTime;
            varying vec3 vNormalW;
            varying vec3 vViewDir;
            varying vec3 vLocal;

            void main() {
              float ndv = abs(dot(normalize(vNormalW), normalize(vViewDir)));
              float rim = pow(max(0.0001, 1.0 - ndv), 2.1);

              float theta = atan(vLocal.z, vLocal.x);
              float phi = asin(clamp(vLocal.y, -1.0, 1.0));
              float dashA = step(0.0, sin(theta * 12.0 + uTime * 0.9));
              float dashB = step(0.0, sin(phi * 10.0 - uTime * 0.6));
              float gridRim = rim * (0.45 + 0.55 * max(dashA, dashB));
              float faintFill = 0.07;

              float alpha = (gridRim * 0.95 + faintFill) * uAlpha;
              vec3 col = mix(uColor, vec3(1.0), rim * 0.25);
              gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
            }
          `
        });
      }

      // GPU 三次贝塞尔等离子管道（零每帧 CPU 几何体分配，支持内层球壳弯曲走线与光流脉冲）
      let sharedPlasmaTubeGeo = null;
      function getSharedPlasmaTubeGeometry() {
        if (sharedPlasmaTubeGeo) return sharedPlasmaTubeGeo;
        const segLen = 40;
        const segRad = 6;
        const positions = [];
        const aT = [];
        const aAngle = [];
        const indices = [];

        for (let i = 0; i <= segLen; i++) {
          const t = i / segLen;
          for (let j = 0; j <= segRad; j++) {
            const ang = (j / segRad) * Math.PI * 2;
            positions.push(0, 0, 0);
            aT.push(t);
            aAngle.push(ang);
          }
        }
        const stride = segRad + 1;
        for (let i = 0; i < segLen; i++) {
          for (let j = 0; j < segRad; j++) {
            const a = i * stride + j;
            const b = (i + 1) * stride + j;
            const c = (i + 1) * stride + (j + 1);
            const d = i * stride + (j + 1);
            indices.push(a, b, d, b, c, d);
          }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('aT', new THREE.Float32BufferAttribute(aT, 1));
        geo.setAttribute('aAngle', new THREE.Float32BufferAttribute(aAngle, 1));
        geo.setIndex(indices);
        geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 120);
        sharedPlasmaTubeGeo = geo;
        return geo;
      }

      function createPlasmaArcMesh(colorHex, radius, speed) {
        const mat = new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          uniforms: {
            uStart: { value: new THREE.Vector3() },
            uCtrl1: { value: new THREE.Vector3() },
            uCtrl2: { value: new THREE.Vector3() },
            uEnd: { value: new THREE.Vector3() },
            uColor: { value: new THREE.Color(colorHex) },
            uRadius: { value: radius || 0.042 },
            uTime: { value: 0.0 },
            uSpeed: { value: speed || 2.4 },
            uOpacity: { value: 0.85 }
          },
          vertexShader: `
            attribute float aT;
            attribute float aAngle;
            uniform vec3 uStart;
            uniform vec3 uCtrl1;
            uniform vec3 uCtrl2;
            uniform vec3 uEnd;
            uniform float uRadius;
            varying float vT;
            varying float vRim;

            vec3 bezierPos(float t) {
              float it = 1.0 - t;
              return it * it * it * uStart
                + 3.0 * it * it * t * uCtrl1
                + 3.0 * it * t * t * uCtrl2
                + t * t * t * uEnd;
            }
            vec3 bezierDeriv(float t) {
              float it = 1.0 - t;
              return 3.0 * it * it * (uCtrl1 - uStart)
                + 6.0 * it * t * (uCtrl2 - uCtrl1)
                + 3.0 * t * t * (uEnd - uCtrl2);
            }

            void main() {
              vT = aT;
              vec3 center = bezierPos(aT);
              vec3 deriv = bezierDeriv(aT);
              float dLen = length(deriv);
              vec3 tanDir = dLen > 0.0001 ? deriv / dLen : vec3(0.0, 1.0, 0.0);
              vec3 refUp = abs(tanDir.y) > 0.92 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
              vec3 side = normalize(cross(refUp, tanDir));
              vec3 upVec = cross(tanDir, side);

              float taper = sin(aT * 3.14159265) * 0.55 + 0.45;
              vec3 radial = side * cos(aAngle) + upVec * sin(aAngle);
              vec3 worldPos = center + radial * (uRadius * taper);

              vec3 viewDir = normalize(cameraPosition - worldPos);
              vRim = abs(dot(normalize(radial), viewDir));
              gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
            }
          `,
          fragmentShader: `
            uniform vec3 uColor;
            uniform float uTime;
            uniform float uSpeed;
            uniform float uOpacity;
            varying float vT;
            varying float vRim;

            void main() {
              float headFade = smoothstep(0.0, 0.08, vT) * smoothstep(1.0, 0.92, vT);
              float pulse1 = pow(0.5 + 0.5 * sin(vT * 14.0 - uTime * uSpeed), 5.0);
              float pulse2 = exp(-pow(mod(vT - uTime * (uSpeed * 0.14) + 1.0, 1.0) - 0.5, 2.0) * 55.0);
              float core = 0.40 + 0.60 * vRim;
              vec3 col = mix(uColor, vec3(1.0, 0.97, 0.95), clamp(pulse2 * 0.85 + pulse1 * 0.35, 0.0, 1.0));
              float alpha = (0.36 + 0.42 * pulse1 + 0.65 * pulse2) * core * headFade * uOpacity;
              gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
            }
          `
        });
        const mesh = new THREE.Mesh(getSharedPlasmaTubeGeometry(), mat);
        mesh.frustumCulled = false;
        return mesh;
      }

      // 将三次贝塞尔弧线路由到指定的内层隐形球壳（优雅潜入球体内部，不遮挡表层星体）
      function setInnerShellArcUniforms(mat, pA, pB, shellRadius) {
        const c1 = pA.clone().lerp(pB, 0.32);
        const c2 = pA.clone().lerp(pB, 0.68);
        if (c1.lengthSq() < 0.01) c1.set(0, 1, 0);
        if (c2.lengthSq() < 0.01) c2.set(0, -1, 0);
        c1.normalize().multiplyScalar(shellRadius);
        c2.normalize().multiplyScalar(shellRadius);
        mat.uniforms.uStart.value.copy(pA);
        mat.uniforms.uCtrl1.value.copy(c1);
        mat.uniforms.uCtrl2.value.copy(c2);
        mat.uniforms.uEnd.value.copy(pB);
      }

      // 赤道 AI 舰队全息轨道环着色器（克制精致的双轨 + 刻度 + 能量扫光）
      function createEquatorialRingMaterial(innerR, outerR) {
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
            uConflict: { value: 0.0 }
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
          `
        });
      }

      // =========================================================================
      // 3. 7 大椭圆星系 · 19 嵌套迷你子星系/星团 · 37 恒星系（全面打破线性排布）
      // =========================================================================
      const DEMO_CLUSTERS_DEF = [
        {
          id: 'auth', name: '认证与网关椭圆星系', color: '#38c8ff', lat: 26, lon: -42,
          scaleFactor: 1.12, ellipticity: 1.24, tilt: 0.32, starCount: 340,
          internalLinks: [
            ['sys-gateway', 'sys-oauth'],
            ['sys-gateway', 'sys-rate'],
            ['sys-oauth', 'sys-user'],
            ['sys-oauth', 'sys-session'],
            ['sys-session', 'sys-user'],
            ['sys-rate', 'sys-waf']
          ],
          groups: [
            {
              id: 'auth-gw', name: '入口网关星团', dx: -0.16, dy: 0.11, dr: 0.72, subScale: 0.78, miniStars: 75,
              systems: [
                { id: 'sys-gateway', name: 'API Gateway', star: 'gateway.ts', size: 0.46, dx: -0.07, dy: 0.08, dr: 0.52,
                  planets: ['routeTable.ts', 'corsGuard.ts', 'tlsBridge.ts'], planetLinks: [[0, 1], [1, 2], [0, 2]], skills: ['security-audit.skill'] },
                { id: 'sys-rate', name: '限流熔断系', star: 'rateLimiter.ts', size: 0.38, dx: 0.09, dy: 0.02, dr: -0.46,
                  planets: ['tokenBucket.ts', 'circuitBreaker.ts', 'ipFilter.ts'], planetLinks: [[0, 1], [2, 0]], skills: ['ddos-guard.skill'] },
                { id: 'sys-waf', name: '边缘防火墙系', star: 'edgeWaf.ts', size: 0.35, dx: -0.04, dy: -0.08, dr: -0.18,
                  planets: ['sigMatch.ts', 'geoBlock.ts'], planetLinks: [[0, 1]], skills: ['waf-rules.skill'] }
              ]
            },
            {
              id: 'auth-tok', name: '鉴权令牌星团', dx: 0.17, dy: 0.08, dr: -0.58, subScale: 0.66, miniStars: 60,
              systems: [
                { id: 'sys-oauth', name: 'JWT 鉴权系', star: 'authService.ts', size: 0.42, dx: 0.02, dy: 0.07, dr: 0.36,
                  planets: ['tokenSigner.ts', 'oidcClient.ts', 'rbacPolicy.ts'], planetLinks: [[0, 1], [0, 2], [1, 2]], skills: ['jwt-rotation.skill'] }
              ]
            },
            {
              id: 'auth-id', name: '身份会话星团', dx: 0.02, dy: -0.17, dr: 0.25, subScale: 0.74, miniStars: 70,
              systems: [
                { id: 'sys-user', name: '用户身份系', star: 'userRepo.ts', size: 0.40, dx: -0.08, dy: -0.03, dr: -0.40,
                  planets: ['profileModel.ts', 'auditLog.ts', 'mfaFactor.ts'], planetLinks: [[0, 1], [0, 2]], skills: ['pii-masking.skill'] },
                { id: 'sys-session', name: '会话票据系', star: 'sessionHub.ts', size: 0.37, dx: 0.09, dy: -0.05, dr: 0.48,
                  planets: ['redisSession.ts', 'revokeList.ts', 'refreshKey.ts'], planetLinks: [[0, 1], [1, 2]], skills: ['session-ttl.skill'] }
              ]
            }
          ]
        },
        {
          id: 'order', name: '交易与订单大椭圆星系', color: '#ffb347', lat: 4, lon: 22,
          isGrand: true, scaleFactor: 1.50, ellipticity: 1.28, tilt: -0.22, starCount: 560,
          internalLinks: [
            ['sys-checkout', 'sys-pricing'],
            ['sys-checkout', 'sys-inventory'],
            ['sys-checkout', 'sys-payment'],
            ['sys-payment', 'sys-risk'],
            ['sys-payment', 'sys-settlement'],
            ['sys-inventory', 'sys-fulfill'],
            ['sys-checkout', 'sys-ghost-refund']
          ],
          groups: [
            {
              id: 'order-trade', name: '交易核心星团', dx: -0.14, dy: 0.02, dr: 0.20, subScale: 1.10, miniStars: 40,
              systems: [],
              groups: [

                {
                  id: 'order-core', name: '下单履约星团', dx: -0.22, dy: 0.14, dr: 0.82, subScale: 0.92, miniStars: 95,
                  systems: [
                    { id: 'sys-checkout', name: '订单编排系', star: 'checkoutFlow.ts', size: 0.48, dx: -0.08, dy: 0.08, dr: 0.62,
                      planets: ['orderSchema.ts', 'stateMachine.ts', 'idempotency.ts', 'eventEmitter.ts'],
                      planetLinks: [[0, 1], [1, 2], [1, 3], [2, 3]], skills: ['idempotency.skill'] },
                    { id: 'sys-pricing', name: '计价促销系', star: 'pricingCore.ts', size: 0.40, dx: 0.10, dy: 0.05, dr: -0.52,
                      planets: ['couponRule.ts', 'taxEngine.ts', 'currencyFx.ts'], planetLinks: [[0, 1], [1, 2]], skills: ['price-precision.skill'] },
                    { id: 'sys-inventory', name: '库存锁扣系', star: 'inventoryLock.ts', size: 0.41, dx: -0.01, dy: -0.09, dr: 0.15,
                      planets: ['stockLedger.ts', 'warehouseSync.ts', 'reservePool.ts'], planetLinks: [[0, 1], [0, 2], [1, 2]], skills: ['distributed-lock.skill'] }
                  ]
                },
                {
                  id: 'order-pay', name: '清算风控星团', dx: -0.06, dy: -0.21, dr: -0.76, subScale: 0.88, miniStars: 88,
                  systems: [
                    { id: 'sys-payment', name: '支付清算系', star: 'paymentBridge.ts', size: 0.45, dx: -0.09, dy: 0.06, dr: 0.42,
                      planets: ['webhookVerify.ts', 'ledgerWriter.ts', 'channelMux.ts'], planetLinks: [[0, 1], [0, 2], [2, 1]], skills: ['stripe-retry.skill'] },
                    { id: 'sys-risk', name: '反欺诈风控系', star: 'riskEngine.ts', size: 0.39, dx: 0.10, dy: 0.03, dr: -0.48,
                      planets: ['velocityRule.ts', 'deviceHash.ts', 'blacklistSync.ts'], planetLinks: [[0, 1], [1, 2]], skills: ['fraud-guard.skill'] },
                    { id: 'sys-settlement', name: '对账分账系', star: 'reconcileJob.ts', size: 0.38, dx: 0.02, dy: -0.09, dr: 0.58,
                      planets: ['batchDiff.ts', 'payoutSplit.ts', 'clearingCsv.ts'], planetLinks: [[0, 1], [1, 2]], skills: ['ledger-audit.skill'] }
                  ]
                }
              ]
            },
            {
              id: 'order-fulfill', name: '履约物流星团', dx: 0.23, dy: 0.16, dr: 0.45, subScale: 0.72, miniStars: 68,
              systems: [
                { id: 'sys-fulfill', name: '物流履约系', star: 'fulfillRouter.ts', size: 0.40, dx: -0.06, dy: 0.05, dr: 0.48,
                  planets: ['carrierApi.ts', 'parcelTrack.ts', 'etaCalc.ts'], planetLinks: [[0, 1], [1, 2]], skills: ['sla-monitor.skill'] },
                { id: 'sys-ghost-refund', name: 'RefundSaga（规划中）', star: 'refundOrchestrator.ts', size: 0.41, dx: 0.09, dy: -0.05, dr: -0.35,
                  isGhost: true,
                  planets: ['compensateJob.ts', 'refundEvent.ts', 'notifyQueue.ts', 'auditTrail.ts'], planetLinks: [[0, 1], [1, 2], [2, 3]], skills: ['saga-spec.skill'] }
              ]
            },
            {
              id: 'order-legacy', name: '遗留畸变星团', dx: 0.21, dy: -0.14, dr: -0.42, subScale: 0.68, miniStars: 52,
              systems: [
                { id: 'sys-blackhole', name: 'LegacyOrderHub', star: 'monolithRouter.ts', size: 0.54, dx: 0.01, dy: -0.02, dr: -0.46,
                  isBlackhole: true,
                  planets: ['godController.ts', 'rawSqlPatch.ts', 'circRefAdapter.ts'], planetLinks: [[0, 1], [1, 2], [2, 0]], skills: ['refactor-plan.skill'] }
              ]
            }
          ]
        },
        {
          id: 'graph', name: '图谱与索引椭圆星系', color: '#5ee6b5', lat: -36, lon: -10,
          scaleFactor: 1.18, ellipticity: 1.26, tilt: 0.20, starCount: 380,
          internalLinks: [
            ['sys-coco', 'sys-parser'],
            ['sys-parser', 'sys-kgstore'],
            ['sys-coco', 'sys-kgstore'],
            ['sys-kgstore', 'sys-vector'],
            ['sys-kgstore', 'sys-db']
          ],
          groups: [
            {
              id: 'graph-idx', name: 'CocoIndex 增量星团', dx: -0.16, dy: 0.11, dr: 0.68, subScale: 0.80, miniStars: 76,
              systems: [
                { id: 'sys-coco', name: '增量流水线系', star: 'cocoPipeline.py', size: 0.46, dx: -0.07, dy: 0.08, dr: 0.50,
                  planets: ['fileWatcher.py', 'hashCache.py', 'deltaEmit.py'], planetLinks: [[0, 1], [1, 2], [0, 2]], skills: ['coco-incremental.skill'] },
                { id: 'sys-parser', name: '多语言 AST 系', star: 'treeSitterHub.ts', size: 0.40, dx: 0.09, dy: 0.01, dr: -0.44,
                  planets: ['tsExtractor.ts', 'pyExtractor.ts', 'importGraph.ts'], planetLinks: [[0, 2], [1, 2]], skills: ['ast-grammar.skill'] },
                { id: 'sys-kgstore', name: '知识图谱库', star: 'graphStore.ts', size: 0.44, dx: -0.02, dy: -0.09, dr: 0.28,
                  planets: ['leidenCluster.ts', 'impactQuery.ts', 'sqliteBridge.ts'], planetLinks: [[0, 1], [1, 2], [0, 2]], skills: ['graph-schema.skill'] }
              ]
            },
            {
              id: 'graph-vec', name: '语义检索星团', dx: 0.17, dy: 0.07, dr: -0.52, subScale: 0.66, miniStars: 58,
              systems: [
                { id: 'sys-vector', name: '语义向量系', star: 'embedIndex.py', size: 0.39, dx: 0.04, dy: 0.04, dr: 0.42,
                  planets: ['hnswStore.py', 'hybridRank.py', 'reranker.py'], planetLinks: [[0, 1], [1, 2]], skills: ['embedding-budget.skill'] }
              ]
            },
            {
              id: 'graph-db', name: '事务持久星团', dx: 0.06, dy: -0.16, dr: -0.25, subScale: 0.68, miniStars: 62,
              systems: [
                { id: 'sys-db', name: '事务落库系', star: 'txPool.ts', size: 0.41, dx: -0.03, dy: -0.04, dr: -0.38,
                  planets: ['orderTable.sql', 'outboxWorker.ts', 'snapshotIo.ts'], planetLinks: [[0, 1], [1, 2]], skills: ['migration-guard.skill'] }
              ]
            }
          ]
        },
        {
          id: 'agent', name: 'AI 编排与 Skill 星系', color: '#b388ff', lat: 24, lon: 108,
          scaleFactor: 1.20, ellipticity: 1.25, tilt: -0.40, starCount: 390,
          internalLinks: [
            ['sys-acp', 'sys-skills'],
            ['sys-acp', 'sys-mcp'],
            ['sys-skills', 'sys-mcp'],
            ['sys-acp', 'sys-sandbox'],
            ['sys-acp', 'sys-ghost-mem']
          ],
          groups: [
            {
              id: 'agent-acp', name: 'ACP 接入星团', dx: -0.16, dy: 0.12, dr: 0.66, subScale: 0.80, miniStars: 78,
              systems: [
                { id: 'sys-acp', name: 'Agent 总线系', star: 'acpHost.ts', size: 0.46, dx: -0.08, dy: 0.06, dr: 0.46,
                  planets: ['hookSpool.ts', 'ptyBridge.ts', 'contextPruner.ts'], planetLinks: [[0, 1], [1, 2], [0, 2]], skills: ['acp-protocol.skill'] },
                { id: 'sys-skills', name: 'Skill 注册中心', star: 'skillRegistry.ts', size: 0.43, dx: 0.09, dy: 0.04, dr: -0.48,
                  planets: ['skillLoader.ts', 'policyCheck.ts', 'versionPin.ts'], planetLinks: [[0, 1], [0, 2]], skills: ['skill-creator.skill'] },
                { id: 'sys-mcp', name: 'MCP 工具网关', star: 'mcpRouter.ts', size: 0.40, dx: 0.00, dy: -0.09, dr: 0.30,
                  planets: ['toolSchema.ts', 'streamRpc.ts', 'authScope.ts'], planetLinks: [[0, 1], [2, 1]], skills: ['mcp-interop.skill'] }
              ]
            },
            {
              id: 'agent-mem', name: '沙箱记忆星团', dx: 0.17, dy: -0.10, dr: -0.62, subScale: 0.74, miniStars: 68,
              systems: [
                { id: 'sys-sandbox', name: '执行沙箱系', star: 'diffGuard.ts', size: 0.39, dx: -0.06, dy: 0.07, dr: -0.34,
                  planets: ['fileLock.ts', 'checkpointGit.ts', 'rollbackCli.ts'], planetLinks: [[0, 1], [1, 2]], skills: ['safe-edit.skill'] },
                { id: 'sys-ghost-mem', name: 'MemoryCompactor（规划）', star: 'memoryFold.ts', size: 0.39, dx: 0.08, dy: -0.05, dr: 0.52,
                  isGhost: true,
                  planets: ['episodeMerge.ts', 'decayScorer.ts', 'vectorSnap.ts', 'evalHook.ts'], planetLinks: [[0, 1], [1, 2], [2, 3]], skills: ['memory-ttl.skill'] }
              ]
            }
          ]
        },
        {
          id: 'render', name: '3D 星图与 Archify 域', color: '#c6e65a', lat: -10, lon: -118,
          scaleFactor: 1.12, ellipticity: 1.22, tilt: 0.28, starCount: 340,
          internalLinks: [
            ['sys-shell', 'sys-shader'],
            ['sys-shell', 'sys-label'],
            ['sys-shell', 'sys-archify'],
            ['sys-label', 'sys-archify'],
            ['sys-shader', 'sys-camera']
          ],
          groups: [
            {
              id: 'render-3d', name: '光学渲染星团', dx: -0.15, dy: 0.11, dr: 0.60, subScale: 0.76, miniStars: 72,
              systems: [
                { id: 'sys-shell', name: '球面流形布局', star: 'fisheyeLayout.ts', size: 0.45, dx: -0.07, dy: 0.07, dr: 0.44,
                  planets: ['elasticPull.ts', 'orbitClamp.ts', 'innerShells.ts'], planetLinks: [[0, 1], [0, 2], [1, 2]], skills: ['webgl-budget.skill'] },
                { id: 'sys-shader', name: '光学辉光管线', star: 'bloomPipeline.glsl', size: 0.40, dx: 0.09, dy: 0.01, dr: -0.44,
                  planets: ['starCorona.glsl', 'blackholeLens.glsl', 'plasmaArc.glsl'], planetLinks: [[0, 2], [1, 2]], skills: ['shader-lint.skill'] },
                { id: 'sys-camera', name: '运镜轨迹系', star: 'slerpCam.ts', size: 0.36, dx: -0.02, dy: -0.08, dr: -0.22,
                  planets: ['dampingCtrl.ts', 'focusPull.ts'], planetLinks: [[0, 1]], skills: ['cam-easing.skill'] }
              ]
            },
            {
              id: 'render-2d', name: '2D 切片出口星团', dx: 0.16, dy: -0.10, dr: -0.55, subScale: 0.70, miniStars: 64,
              systems: [
                { id: 'sys-label', name: '防碰撞路标系', star: 'labelCuller.ts', size: 0.38, dx: -0.06, dy: 0.06, dr: 0.36,
                  planets: ['boxCollision.ts', 'rearRadar.ts', 'fontScale.ts'], planetLinks: [[0, 1], [0, 2]], skills: ['a11y-contrast.skill'] },
                { id: 'sys-archify', name: 'Archify 2D 桥', star: 'archifyBridge.ts', size: 0.41, dx: 0.08, dy: -0.05, dr: -0.36,
                  planets: ['sliceExporter.ts', 'elkLayout.ts', 'sourceJump.ts'], planetLinks: [[0, 1], [1, 2]], skills: ['archify-sync.skill'] }
              ]
            }
          ]
        },
        {
          id: 'observability', name: '实时监控与事件总线域', color: '#ff7eb6', lat: -26, lon: 146,
          scaleFactor: 1.08, ellipticity: 1.24, tilt: -0.20, starCount: 320,
          internalLinks: [
            ['sys-bus', 'sys-trace'],
            ['sys-bus', 'sys-anomaly'],
            ['sys-trace', 'sys-replay'],
            ['sys-anomaly', 'sys-replay']
          ],
          groups: [
            {
              id: 'obs-stream', name: '状态流采集星团', dx: -0.15, dy: 0.10, dr: 0.56, subScale: 0.72, miniStars: 66,
              systems: [
                { id: 'sys-bus', name: 'WebSocket 态势总线', star: 'eventBus.ts', size: 0.44, dx: -0.07, dy: 0.06, dr: 0.42,
                  planets: ['wsBroadcast.ts', 'throttleQueue.ts', 'heartbeat.ts'], planetLinks: [[0, 1], [0, 2]], skills: ['backpressure.skill'] },
                { id: 'sys-trace', name: 'OpenTelemetry 追踪', star: 'otelIngest.ts', size: 0.39, dx: 0.08, dy: -0.05, dr: -0.44,
                  planets: ['spanMapper.ts', 'hotPathAgg.ts', 'metricExport.ts'], planetLinks: [[0, 1], [1, 2]], skills: ['trace-sampling.skill'] }
              ]
            },
            {
              id: 'obs-diag', name: '异常诊断与回放星团', dx: 0.15, dy: -0.11, dr: -0.54, subScale: 0.72, miniStars: 66,
              systems: [
                { id: 'sys-anomaly', name: '架构腐化检测', star: 'driftDetector.ts', size: 0.41, dx: -0.06, dy: 0.06, dr: 0.35,
                  planets: ['cycleFinder.ts', 'layerRule.ts', 'godClassScore.ts'], planetLinks: [[0, 1], [1, 2], [0, 2]], skills: ['arch-guard.skill'] },
                { id: 'sys-replay', name: '时间轴快照系', star: 'spoolReplay.ts', size: 0.38, dx: 0.08, dy: -0.05, dr: -0.34,
                  planets: ['jsonlSpool.ts', 'frameDiff.ts', 'timelineSeek.ts'], planetLinks: [[0, 1], [1, 2]], skills: ['audit-retention.skill'] }
              ]
            }
          ]
        },
        {
          id: 'infra', name: '基础设施与消息域', color: '#4d8dff', lat: 52, lon: 34,
          scaleFactor: 1.05, ellipticity: 1.22, tilt: 0.48, starCount: 310,
          internalLinks: [
            ['sys-mq', 'sys-cache'],
            ['sys-mq', 'sys-scheduler'],
            ['sys-cache', 'sys-config'],
            ['sys-scheduler', 'sys-config']
          ],
          groups: [
            {
              id: 'infra-msg', name: '消息与缓存星团', dx: -0.15, dy: 0.09, dr: 0.54, subScale: 0.70, miniStars: 62,
              systems: [
                { id: 'sys-mq', name: '事件队列系', star: 'brokerClient.ts', size: 0.42, dx: -0.06, dy: 0.07, dr: 0.38,
                  planets: ['topicRouter.ts', 'deadLetter.ts', 'ackWorker.ts'], planetLinks: [[0, 1], [0, 2]], skills: ['mq-retry.skill'] },
                { id: 'sys-cache', name: '多级缓存系', star: 'cacheLayer.ts', size: 0.38, dx: 0.08, dy: -0.05, dr: -0.42,
                  planets: ['lruMemory.ts', 'invalidator.ts', 'warmLoader.ts'], planetLinks: [[0, 1], [2, 0]], skills: ['cache-stampede.skill'] }
              ]
            },
            {
              id: 'infra-ops', name: '调度与配置星团', dx: 0.15, dy: -0.10, dr: -0.52, subScale: 0.70, miniStars: 62,
              systems: [
                { id: 'sys-scheduler', name: '定时任务系', star: 'cronEngine.ts', size: 0.38, dx: -0.06, dy: 0.06, dr: 0.34,
                  planets: ['leaderElect.ts', 'jobRunner.ts', 'retryPolicy.ts'], planetLinks: [[0, 1], [1, 2]], skills: ['cron-idempotent.skill'] },
                { id: 'sys-config', name: '配置中心系', star: 'featureFlag.ts', size: 0.37, dx: 0.08, dy: -0.05, dr: -0.34,
                  planets: ['envSchema.ts', 'secretVault.ts', 'hotReload.ts'], planetLinks: [[0, 1], [0, 2]], skills: ['zero-secret-leak.skill'] }
              ]
            }
          ]
        }
      ];

      // 严重偏差泛红分支（分别潜入内层 3 级隐形同心球壳穿行）
      const DEMO_RED_VIOLATIONS = [
        { from: 'sys-blackhole', to: 'sys-user', shellIdx: 0, reason: '跨层越权：遗留路由直连认证数据层' },
        { from: 'sys-blackhole', to: 'sys-db', shellIdx: 1, reason: '循环依赖：事务回调反向强耦合上帝模块' },
        { from: 'sys-blackhole', to: 'sys-cache', shellIdx: 2, reason: '隐式状态污染：绕过缓存失效总线直写内存' }
      ];

      // 预设查询链路（验证大圆转向 + 前景弹性重排 + 静止高亮编号）
      const DEMO_QUERY_PRESETS = {
        'order-flow': {
          label: '下单鉴权与落库链路',
          ids: ['sys-gateway', 'sys-oauth', 'sys-checkout', 'sys-payment', 'sys-db']
        },
        'skill-flow': {
          label: 'Skill 触发与图谱增量同步',
          ids: ['sys-skills', 'sys-acp', 'sys-coco', 'sys-kgstore', 'sys-shell']
        },
        'anomaly': {
          label: '黑洞与越权红线影响面',
          ids: ['sys-blackhole', 'sys-user', 'sys-db', 'sys-cache']
        }
      };

      // 赤道 AI 飞船编队配置（支持 0~5 艘实时增减，指示当前正在修改代码库的 Agent 数）
      const DEMO_AI_FLEET_DEFS = [
        { id: 'ship-1', name: 'Claude-01', color: '#38bdf8', targetId: 'sys-checkout', orbitAngle: 0.35, speed: 0.14 },
        { id: 'ship-2', name: 'Codex-02', color: '#a78bfa', targetId: 'sys-coco', orbitAngle: 2.15, speed: 0.12 },
        { id: 'ship-3', name: 'Gemini-03', color: '#34d399', targetId: 'sys-gateway', orbitAngle: 3.65, speed: 0.13 },
        { id: 'ship-4', name: 'Cursor-04', color: '#22d3ee', targetId: 'sys-shell', orbitAngle: 4.95, speed: 0.11 },
        { id: 'ship-5', name: 'Aider-05', color: '#818cf8', targetId: 'sys-acp', orbitAngle: 1.25, speed: 0.15 }
      ];

      // 多彩柔和行星双色调色板（避开纯红/纯琥珀/纯黑告警通道）

      let PAYLOAD = null;
      try {
        const payloadEl = document.getElementById('galaxy-payload');
        if (payloadEl && payloadEl.textContent) {
          PAYLOAD = JSON.parse(payloadEl.textContent);
        }
      } catch (e) {
        console.warn('Failed to parse galaxy-payload:', e);
      }

      const urlParams = new URLSearchParams(window.location.search);
      const liveClusters = PAYLOAD && PAYLOAD.liveDataset && Array.isArray(PAYLOAD.liveDataset.clustersDef)
        ? PAYLOAD.liveDataset.clustersDef
        : [];
      const hasLive = liveClusters.length > 0;
      const savedMode = (function () {
        try { return sessionStorage.getItem('archify-galaxy-dataset'); } catch (_) { return null; }
      })();
      const activeDatasetMode = urlParams.get('dataset') === 'demo'
        ? 'demo'
        : (urlParams.get('dataset') === 'live' ? (hasLive ? 'live' : 'demo') : (savedMode === 'demo' ? 'demo' : (hasLive ? 'live' : 'demo')));

      const CLUSTERS_DEF = activeDatasetMode === 'live' ? liveClusters : DEMO_CLUSTERS_DEF;
      const RED_VIOLATIONS = activeDatasetMode === 'live'
        ? (PAYLOAD.liveDataset.redViolations || [])
        : DEMO_RED_VIOLATIONS;
      const QUERY_PRESETS = activeDatasetMode === 'live'
        ? (PAYLOAD.liveDataset.queryPresets || {})
        : DEMO_QUERY_PRESETS;
      const AI_FLEET_DEFS = activeDatasetMode === 'live' && Array.isArray(PAYLOAD.liveDataset.aiFleetDefs) && PAYLOAD.liveDataset.aiFleetDefs.length > 0
        ? PAYLOAD.liveDataset.aiFleetDefs
        : DEMO_AI_FLEET_DEFS;
      const INITIAL_AGENT_COUNT = activeDatasetMode === 'live' && typeof PAYLOAD.liveDataset.initialAgents === 'number'
        ? Math.max(1, PAYLOAD.liveDataset.initialAgents)
        : 2;

      const PLANET_PALETTE = [
        ['#ffd08a', '#8a5a1c'],
        ['#8fd8ff', '#1d4ed8'],
        ['#ff9f86', '#9a3412'],
        ['#c4b5fd', '#5b21b6'],
        ['#86efc0', '#047857'],
        ['#f9a8d4', '#9d174d']
      ];

      // =========================================================================
      // 4. 主入口初始化（含 WebGL 与 CDN 异常兜底）
      // =========================================================================
      let initialized = false;

      function init() {
        if (initialized) return;
        initialized = true;

        try {
          if (typeof THREE === 'undefined') {
            showToast('Three.js 库未能加载，请检查网络连接后刷新重试。');
            return;
          }

          const container = document.getElementById('canvas-container');
          const width = Math.max(container.clientWidth, window.innerWidth);
          const height = Math.max(container.clientHeight, window.innerHeight);
          const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

          const scene = new THREE.Scene();
          const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 260);

          const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
          renderer.setSize(width, height);
          renderer.setPixelRatio(pixelRatio);
          renderer.toneMapping = THREE.ACESFilmicToneMapping;
          renderer.toneMappingExposure = 1.18;
          container.appendChild(renderer.domElement);

          // 画布保持不透明：此前 alpha:true 时，辉光片 alpha=1 的加法混合会把像素写成不透明纯黑，
          // 在 CSS 渐变背景上形成每颗恒星周围一圈黑色圆盘。深空渐变改由场景背景绘制。
          (function createSceneBackdrop() {
            const bc = document.createElement('canvas');
            bc.width = 512;
            bc.height = 512;
            const bctx = bc.getContext('2d');
            const bg = bctx.createRadialGradient(268, 236, 0, 256, 256, 400);
            bg.addColorStop(0.0, '#070b14');
            bg.addColorStop(0.45, '#04060c');
            bg.addColorStop(1.0, '#020307');
            bctx.fillStyle = bg;
            bctx.fillRect(0, 0, 512, 512);
            scene.background = new THREE.CanvasTexture(bc);
          })();

          // 灯光体系（柔和全局光 + L3 动态局部恒星点光，用于照亮 90 颗 3D 灰球小行星带）
          scene.add(new THREE.AmbientLight(0xdbeafe, 0.58));
          const dirLight = new THREE.DirectionalLight(0xe0f2fe, 0.85);
          dirLight.position.set(24, 32, 28);
          scene.add(dirLight);
          const localStarLight = new THREE.PointLight(0xffffff, 2.2, 22, 1.3);
          scene.add(localStarLight);

          const bloomTex = createBloomTexture();
          // 点源渲染层：所有恒星/行星/卫星/小行星/星系中心亮星共用，一次绘制
          const glCtx = renderer.getContext();
          const pointRange = glCtx.getParameter(glCtx.ALIASED_POINT_SIZE_RANGE);
          const pointLayer = createPointSourceLayer(3600, Math.min(pointRange ? pointRange[1] : 256, 900));
          scene.add(pointLayer.points);

          // =====================================================================
          // 4.1 球心锁定阻尼轨道控制器（支持鼠标/滚轮与移动端单指旋转、双指缩放）
          // =====================================================================
          const orbit = {
            theta: 0.12,
            phi: Math.PI * 0.43,
            radius: 38.0,
            targetTheta: 0.12,
            targetPhi: Math.PI * 0.43,
            targetRadius: 38.0,
            minRadius: R0 + 2.4,
            maxRadius: 56.0,
            inside: 0.0,        // 0 = 球外环绕，1 = 站在球心向外看天穹（聚焦模式）
            targetInside: 0.0,
            isDragging: false,
            lastX: 0,
            lastY: 0,
            pinchDist: 0
          };

          function applyOrbitToCamera() {
            const sinP = Math.sin(orbit.phi);
            const uX = sinP * Math.sin(orbit.theta);
            const uY = Math.cos(orbit.phi);
            const uZ = sinP * Math.cos(orbit.theta);
            // 外部在 +u*radius 看向 -u；进入球心（inside=1）时沿同一视线滑到 (0,0,0) 向外看天穹，零翻转
            const dist = orbit.radius * (1.0 - orbit.inside);
            camera.position.set(uX * dist, uY * dist, uZ * dist);
            camera.lookAt(-uX * R0, -uY * R0, -uZ * R0);
          }

          function flyCameraTo(unitDir, dist) {
            const d = unitDir.clone().normalize();
            const desiredPhi = THREE.MathUtils.clamp(Math.acos(THREE.MathUtils.clamp(d.y, -0.97, 0.97)), 0.22, Math.PI - 0.22);
            const desiredTheta = Math.atan2(d.x, d.z);

            // 最短大圆方位角插值（避免跨 ±π 绕远路）
            let delta = desiredTheta - orbit.targetTheta;
            while (delta > Math.PI) delta -= Math.PI * 2;
            while (delta < -Math.PI) delta += Math.PI * 2;

            orbit.targetTheta += delta;
            orbit.targetPhi = desiredPhi;
            if (typeof dist === 'number') {
              orbit.targetRadius = THREE.MathUtils.clamp(dist, orbit.minRadius, orbit.maxRadius);
            }
          }

          applyOrbitToCamera();

          const domEl = renderer.domElement;
          let pointerDownPos = { x: 0, y: 0 };

          domEl.addEventListener('pointerdown', (e) => {
            if (e.button !== undefined && e.button !== 0) return;
            orbit.isDragging = true;
            orbit.lastX = e.clientX;
            orbit.lastY = e.clientY;
            pointerDownPos = { x: e.clientX, y: e.clientY };
          });

          window.addEventListener('pointermove', (e) => {
            if (orbit.isDragging) {
              const dx = e.clientX - orbit.lastX;
              const dy = e.clientY - orbit.lastY;
              orbit.lastX = e.clientX;
              orbit.lastY = e.clientY;
              const dragSign = orbit.inside > 0.5 ? 0.0042 : -0.0055;
              orbit.targetTheta += dx * dragSign;
              orbit.targetPhi = THREE.MathUtils.clamp(orbit.targetPhi + dy * dragSign, 0.20, Math.PI - 0.20);
            }
          });

          window.addEventListener('pointerup', (e) => {
            if (!orbit.isDragging) return;
            orbit.isDragging = false;
            const moveDist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
            if (moveDist <= 5) {
              handlePickClick(e.clientX, e.clientY);
            }
          });

          domEl.addEventListener('wheel', (e) => {
            e.preventDefault();
            orbit.targetRadius = THREE.MathUtils.clamp(
              orbit.targetRadius + e.deltaY * 0.018,
              orbit.minRadius,
              orbit.maxRadius
            );
          }, { passive: false });

          // 移动端双指捏合缩放
          domEl.addEventListener('touchstart', (e) => {
            if (e.touches.length === 2) {
              orbit.isDragging = false;
              orbit.pinchDist = Math.hypot(
                e.touches[0].clientX - e.touches[1].clientX,
                e.touches[0].clientY - e.touches[1].clientY
              );
            }
          }, { passive: true });

          domEl.addEventListener('touchmove', (e) => {
            if (e.touches.length === 2) {
              const dist = Math.hypot(
                e.touches[0].clientX - e.touches[1].clientX,
                e.touches[0].clientY - e.touches[1].clientY
              );
              const diff = orbit.pinchDist - dist;
              orbit.pinchDist = dist;
              orbit.targetRadius = THREE.MathUtils.clamp(
                orbit.targetRadius + diff * 0.08,
                orbit.minRadius,
                orbit.maxRadius
              );
            }
          }, { passive: true });

          // =====================================================================
          // 4.2 远景深空背景星群 + 反向稀疏分布的球面占位星尘
          // =====================================================================
          (function createDeepBackdrop() {
            const count = 1400;
            const pos = new Float32Array(count * 3);
            for (let i = 0; i < count; i++) {
              const r = 74 + Math.random() * 58;
              const u = Math.random() * 2 - 1;
              const th = Math.random() * Math.PI * 2;
              const s = Math.sqrt(1 - u * u);
              pos[i * 3] = r * s * Math.cos(th);
              pos[i * 3 + 1] = r * u;
              pos[i * 3 + 2] = r * s * Math.sin(th);
            }
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
            scene.add(new THREE.Points(geo, new THREE.PointsMaterial({
              color: 0x94a3b8,
              size: 0.30,
              transparent: true,
              opacity: 0.26,
              depthWrite: false
            })));
          })();

          // =====================================================================
          // 4.3 构建 7 大椭圆星系 -> 19 星团 -> 37 恒星系 -> 行星/卫星/灰球带
          // =====================================================================
          const clusters = [];
          const subClusters = [];
          const subClusterById = new Map();
          const systems = [];
          const systemById = new Map();
          const pickables = [];

          // ---------------------------------------------------------------------
          // 星系布局：每个星系是“致密亮核 + 多层球面点云”的椭球星系。
          // 星团落在同心球层上，恒星系环绕在各自星团旁。展开星系（L2）时整盘等比放大 GAL_L2 倍，
          // 星团与恒星随星系一起放大，不再各自缩得很小。
          // ---------------------------------------------------------------------
          const GAL_L2 = 1.45;
          const COMPACT_K = 0.5;  // 恒星在“缩略”状态下相对所属星团中心的紧凑系数
          const SUB_K = 1.9;      // 进入星团后，恒星散开成主体时的系数
          const FLAT_Y = 0.62;
          // 旋涡星系：倾斜的盘面 + 对数螺旋臂。θ(r) = 相位 + 臂序·2π/臂数 + ln(r/r0)/tan(螺距)
          // 星团沿旋臂排布（臂上的亮结），点云在建场时按“核球 + 旋臂 + 盘面”三种成分采样。
          function makeSpiral(cDef, cUnit, axX, Rd) {
            const inc = (cDef.tilt || 0) * 0.9 + (seededRand(cDef.id + 'inc') - 0.5) * 0.5;   // 盘面倾角
            const diskX = axX.clone();
            const diskN = cUnit.clone().applyAxisAngle(axX, inc).normalize();
            const diskZ = new THREE.Vector3().crossVectors(diskX, diskN).normalize();
            const arms = cDef.isGrand ? 3 : 2;
            // 收紧螺距角（约 8°~11°），让旋臂绕核盘旋 1.5~2 圈，形成紧凑的螺旋圆盘
            const pitch = 0.14 + seededRand(cDef.id + 'pitch') * 0.05;
            return {
              arms, b: Math.tan(pitch), phase: seededRand(cDef.id + 'arm') * Math.PI * 2,
              r0: 0.22 * Rd, Rd, diskX, diskZ, diskN,
              // 盘面局部 (r, 臂序, 角度偏移, 盘面高度) → 相对星系中心的世界偏移
              at(r, arm, dTheta, y, out) {
                const th = this.phase + arm * Math.PI * 2 / this.arms + Math.log(Math.max(r, 1e-3) / this.r0) / this.b + (dTheta || 0);
                return (out || new THREE.Vector3())
                  .copy(this.diskX).multiplyScalar(Math.cos(th) * r)
                  .addScaledVector(this.diskZ, Math.sin(th) * r)
                  .addScaledVector(this.diskN, y || 0);
              },
              flat(r, th, y, out) {
                return (out || new THREE.Vector3())
                  .copy(this.diskX).multiplyScalar(Math.cos(th) * r)
                  .addScaledVector(this.diskZ, Math.sin(th) * r)
                  .addScaledVector(this.diskN, y || 0);
              }
            };
          }
          // 顶层星团在旋臂上的位置：轮流分配到各条臂，沿臂由内向外均匀排开
          function armSlot(sp, k, n, seed) {
            const arm = k % sp.arms;
            const onArm = Math.ceil((n - arm) / sp.arms);
            const t = (Math.floor(k / sp.arms) + 0.55) / Math.max(1, onArm);
            // 星团散落在核心周围的紧凑盘面内，跟随收紧后的旋臂
            const r = sp.Rd * (0.20 + 0.40 * t) * (0.90 + seededRand(seed) * 0.20);
            return sp.at(r, arm, (seededRand(seed + 'th') - 0.5) * 0.85, (seededRand(seed + 'y') - 0.5) * sp.Rd * 0.11);
          }
          // 星团的局部轨道平面：贴着球面切平面（进入星团时镜头沿法线看，整圈都朝向镜头、不会沉到球面背后），
          // 按星团 ID 稳定地倾斜一点，不呆板
          function ringBasis(sub) {
            if (sub._ring) return sub._ring;
            const sp = sub.cluster.spiral;
            const tilt = (seededRand(sub.id + 'ring') - 0.5) * 0.5;
            const n = sub.homeUnit.clone().applyAxisAngle(sp.diskX, tilt).normalize();
            const u = sp.diskX.clone().projectOnPlane(n).normalize();
            const v = new THREE.Vector3().crossVectors(n, u).normalize();
            sub._ring = { u, v, n, phase: seededRand(sub.id + 'ph') * Math.PI * 2 };
            return sub._ring;
          }
          const tmpV = new THREE.Vector3();
          const IDENTITY_Q = new THREE.Quaternion();
          const WHITE = new THREE.Color(1, 1, 1);

          CLUSTERS_DEF.forEach((cDef, cIdx) => {
            const cColor = new THREE.Color(cDef.color);
            const cUnit = sphToUnit(cDef.lat, cDef.lon);
            const cDr = (seededRand(cDef.id) - 0.5) * 0.7;
            const sf = cDef.scaleFactor || 1.0;
            const Rd = 3.0 * sf;
            const centerPos = cUnit.clone().multiplyScalar(R0 + cDr);

            // 切平面基：与运行时 group.quaternion = setFromUnitVectors(UP, unit) 一致
            const qBasis = new THREE.Quaternion().setFromUnitVectors(UP, cUnit);
            const axX = new THREE.Vector3(1, 0, 0).applyQuaternion(qBasis);
            const axZ = new THREE.Vector3(0, 0, 1).applyQuaternion(qBasis);
            const spiral = makeSpiral(cDef, cUnit, axX, Rd);

            const clusterGroup = new THREE.Group();
            clusterGroup.position.copy(centerPos);
            scene.add(clusterGroup);

            const clusterObj = {
              ...cDef,
              baseColor: cColor,
              homeUnit: cUnit.clone(),
              currentUnit: cUnit.clone(),
              targetUnit: cUnit.clone(),
              cDr: cDr,
              centerPos: centerPos.clone(),
              Rd: Rd,
              group: clusterGroup,
              axX: axX.clone(),
              axZ: axZ.clone(),
              spiral: spiral,
              wCur: 1.0,
              subClusters: [],
              topSubs: [],
              systems: [],
              internalArcObjs: []
            };

            // 星系拾取热区（L1 直接点选进入 L2）
            const cHit = new THREE.Mesh(
              new THREE.SphereGeometry(Rd * 0.95, 16, 12),
              new THREE.MeshBasicMaterial({ visible: false })
            );
            cHit.userData = { kind: 'cluster', ref: clusterObj };
            clusterGroup.add(cHit);
            pickables.push(cHit);

            // 2) 星系内的星团（落在同心球层上，球对称 King 分布）-> 恒星系
            //    层级：星系(多层球面点云、大尺度) ⊃ 星团(圆形致密) ⊃ 恒星系(点源) ⊃ 行星(点源) ⊃ 卫星(点源)
            const buildGroup = (gDef, gIdx, parentSub) => {
              let gHomePos;
              if (!parentSub) {
                gHomePos = centerPos.clone().add(armSlot(spiral, gIdx, cDef.groups.length, gDef.id));
              } else {
                // 嵌套星团：等角排在父星团外围一圈略倾斜的轨道上（父星团越大、兄弟越多，轨道越大），
                // 父星团自己的恒星留在内圈 —— 内核 / 外环两层，不再随机散成一团
                const nSib = (parentSub.groups || []).length || 1;
                const ring = ringBasis(parentSub);
                const nR = parentSub.subScale * (0.45 + 0.12 * Math.sqrt(nSib)) + (gDef.subScale || 0.6) * 0.30;
                const nAz = ring.phase + gIdx / nSib * Math.PI * 2;
                const nEl = (seededRand(gDef.id + 'el') - 0.5) * 0.30;
                gHomePos = parentSub.homePos.clone()
                  .addScaledVector(ring.u, Math.cos(nEl) * Math.cos(nAz) * nR)
                  .addScaledVector(ring.v, Math.cos(nEl) * Math.sin(nAz) * nR)
                  .addScaledVector(ring.n, Math.sin(nEl) * nR);
              }
              const gUnit = gHomePos.clone().normalize();
              const subSf = gDef.subScale || 0.72;
              const subTilt = seededRand(gDef.id) * Math.PI;

              const subGroup = new THREE.Group();
              subGroup.position.copy(gHomePos);
              scene.add(subGroup);


              const subObj = {
                ...gDef,
                cluster: clusterObj,
                homeUnit: gUnit.clone(),
                homePos: gHomePos.clone(),
                currentPos: gHomePos.clone(),
                targetPos: gHomePos.clone(),
                subScale: subSf,
                group: subGroup,
                parent: parentSub || null,
                depth: parentSub ? parentSub.depth + 1 : 1,
                children: [],
                directSystems: [],
                allSystems: [],
                wCur: 0.8,
                cloudScale: 1.0
              };
              subObj.chainSubs = parentSub ? parentSub.chainSubs.concat([subObj]) : [subObj];
              if (parentSub) parentSub.children.push(subObj); else clusterObj.topSubs.push(subObj);
              clusterObj.subClusters.push(subObj);
              subClusters.push(subObj);
              subClusterById.set(subObj.id, subObj);
              // 星团命中体（不可见）：在星系展开时点击星团 → 进入星团层
              const hasChildGroups = Array.isArray(gDef.groups) && gDef.groups.length > 0;
              const subHit = new THREE.Mesh(new THREE.SphereGeometry(1.25 * subSf * (hasChildGroups ? 1.55 : 1.0), 12, 10), new THREE.MeshBasicMaterial({ visible: false }));
              subHit.userData = { kind: 'sub', ref: subObj };
              subGroup.add(subHit);
              pickables.push(subHit);

              // 星团内部恒星系：按黄金角均匀铺在压扁的球壳上（大恒星靠内），壳半径随星团大小与成员数增长；
              // 有子星团时恒星收在内核，子星团在外环
              const sysList = gDef.systems || [];
              const nSys = sysList.length || 1;
              const sysOrder = sysList.map((x, i) => i).sort((a, b) => (sysList[b].size || 0) - (sysList[a].size || 0));
              const shellR = subSf * (0.48 + 0.20 * Math.sqrt(nSys)) * (hasChildGroups ? 0.72 : 1.0);
              const sysRing = ringBasis(subObj);
              sysList.forEach((sDef, sk) => {
                const rank = sysOrder.indexOf(sk);
                const t = nSys === 1 ? 0 : (rank + 0.5) / nSys * 2 - 1;      // -1..1
                const sAz = sysRing.phase + rank * 2.399963;
                const ringK = Math.sqrt(1 - t * t * 0.86);
                let sRr = shellR * (nSys === 1 ? 0 : (0.55 + 0.45 * rank / Math.max(1, nSys - 1))) * (0.92 + 0.16 * seededRand(sDef.id + 'r'));
                if (sDef.id === 'sys-blackhole') sRr = shellR * 2.2; // 黑洞放在星团外缘，不压在其他恒星前面
                let offX = Math.cos(sAz) * ringK * sRr;
                let offZ = Math.sin(sAz) * ringK * sRr;
                let offY = t * sRr * 0.55;
                // 黑洞沉向球心一侧（远离外部镜头），不挡在其他恒星前面
                if (sDef.id === 'sys-blackhole') { offX *= 0.35; offZ *= 0.35; offY = -sRr; }
                const homePos = gHomePos.clone()
                  .addScaledVector(sysRing.u, offX)
                  .addScaledVector(sysRing.v, offZ)
                  .addScaledVector(sysRing.n, offY);
                const sUnit = homePos.clone().normalize();
                const sRadial = homePos.length();

                const sysGroup = new THREE.Group();
                sysGroup.position.copy(homePos);
                scene.add(sysGroup);

                // 光谱色温：蓝白 → 白 → 黄 → 橙，按恒星 ID 稳定分配；仅微调内核色，主题色仍标识所属星系
                const SPECTRAL = ['#ffffff', '#fff1d6', '#ffe0a8', '#ffd0a0', '#e6f0ff'];
                const starTint = new THREE.Color(SPECTRAL[Math.floor(seededRand(sDef.id + 'T') * SPECTRAL.length) % SPECTRAL.length]);

                const sysObj = {
                  ...sDef,
                  cluster: clusterObj,
                  subCluster: subObj,
                  groupName: gDef.name,
                  baseColor: cColor.clone(),
                  starTint: starTint,
                  seed: seededRand(sDef.id),
                  homeUnit: sUnit.clone(),
                  homeRadial: sRadial,
                  homePos: homePos.clone(),
                  currentPos: homePos.clone(),
                  targetPos: homePos.clone(),
                  group: sysGroup,
                  planetsObjs: [],
                  planetArcObjs: [],
                  ghostFillCount: sDef.isGhost ? 1 : 4,
                  ghostSubMeshes: [],
                  beltRot: 0
                };

                // 恒星形态：黑洞（保留相对论吸积盘） / 幽灵（全息轮廓壳 + 点源种子） / 普通恒星（纯点源，无网格）
                if (sDef.isBlackhole) {
                  const coreMesh = new THREE.Mesh(
                    new THREE.SphereGeometry(sDef.size * 0.85, 28, 28),
                    new THREE.MeshBasicMaterial({ color: 0x010104 })
                  );
                  sysGroup.add(coreMesh);

                  const bhDiskMat = createBlackholeDiskMaterial();
                  const bhDiskMesh = new THREE.Mesh(
                    new THREE.PlaneGeometry(sDef.size * 5.6, sDef.size * 5.6),
                    bhDiskMat
                  );
                  bhDiskMesh.rotation.x = -Math.PI * 0.5 + 0.34;
                  sysGroup.add(bhDiskMesh);

                  const bhLensMat = createBlackholeLensMaterial();
                  const bhLensMesh = new THREE.Mesh(
                    new THREE.PlaneGeometry(sDef.size * 5.2, sDef.size * 5.2),
                    bhLensMat
                  );
                  bhLensMesh.renderOrder = 4;
                  sysGroup.add(bhLensMesh);

                  sysObj.bhDiskMat = bhDiskMat;
                  sysObj.bhLensMat = bhLensMat;
                  sysObj.bhLensMesh = bhLensMesh;
                } else if (sDef.isGhost) {
                  const ghostMat = createGhostShellMaterial(cDef.color);
                  const ghostSphere = new THREE.Mesh(
                    new THREE.SphereGeometry(sDef.size * 1.45, 24, 24),
                    ghostMat
                  );
                  sysGroup.add(ghostSphere);

                  // 内部 4 颗待逐个落盘点亮的点源种子星（只存局部偏移，渲染走点源层）
                  [[-0.19, 0.09, -0.13], [0.19, -0.06, 0.14], [-0.11, -0.15, 0.17], [0.13, 0.16, -0.14]].forEach((o) => {
                    sysObj.ghostSubMeshes.push(new THREE.Vector3(o[0], o[1], o[2]));
                  });

                  sysObj.ghostMat = ghostMat;
                  sysObj.ghostSphere = ghostSphere;
                }

                // RepoSpace 偏离告警 3D 着色：深红（#ef4444）未暂缓告警 / 浅红（#fca5a5）用户暂缓
                const overlay = window.__REPOSPACE_DRIFT_OVERLAY;
                const starDrift = sDef.driftState
                  || (overlay && overlay.byFile && overlay.byFile[sDef.star] && overlay.byFile[sDef.star].visualState)
                  || cDef.driftState
                  || null;
                if (starDrift === 'red' || starDrift === 'light_red') {
                  // 颜色与亮度在每帧的点源层里处理：见 sys.driftState
                  sysObj.driftState = starDrift;
                  if (starDrift === 'red' && overlay && Array.isArray(overlay.entries)) {
                    const ids = (overlay.byFile && overlay.byFile[sDef.star] && overlay.byFile[sDef.star].driftIds) || overlay.entries.map((e) => e.id);
                    let since = null;
                    overlay.entries.forEach((e) => {
                      const at = Date.parse(e.alertedAt || e.firstSeenAt || '');
                      if (e.status === 'alert' && ids.indexOf(e.id) >= 0 && at && (since === null || at < since)) since = at;
                    });
                    sysObj.driftSince = since;
                  }
                }

                // 恒星系拾取热区
                const sHit = new THREE.Mesh(
                  new THREE.SphereGeometry(Math.max(sDef.size * 2.1, 0.72), 12, 12),
                  new THREE.MeshBasicMaterial({ visible: false })
                );
                sHit.userData = { kind: 'system', ref: sysObj };
                sysGroup.add(sHit);
                pickables.push(sHit);

                // ===============================================================
                // 行星系容器：行星 / 卫星 / 小行星全部是点源（L2 紧绕 -> L3 全尺寸 + 小行星带 + 行星关系弧）
                // ===============================================================
                const detailGroup = new THREE.Group();
                detailGroup.visible = false;
                sysGroup.add(detailGroup);
                sysObj.detailGroup = detailGroup;

                const planetList = sDef.planets || [];
                // 模块越大，展开（行星轨道、小行星带）的范围越大：size 0.34 → 0.6，0.54 → 1.4
                const szK = 0.6 + THREE.MathUtils.clamp(((sDef.size || 0.4) - 0.34) / 0.20, 0, 1) * 0.8;
                sysObj.szK = szK;
                planetList.forEach((pName, pIdx) => {
                  const fullOrbitR = (1.12 + pIdx * 0.46) * szK;
                  const compactOrbitR = (0.50 + pIdx * 0.16) * (0.75 + 0.25 * szK);
                  const [palA, palB] = PLANET_PALETTE[(cIdx + pIdx * 2) % PLANET_PALETTE.length];
                  const colA = new THREE.Color(palA);
                  const colB = new THREE.Color(palB);

                  // 彗尾渐隐轨道圆环
                  const seg = 72;
                  const tPos = new Float32Array((seg + 1) * 3);
                  const tTheta = new Float32Array(seg + 1);
                  for (let k = 0; k <= seg; k++) {
                    const ang = (k / seg) * Math.PI * 2;
                    tPos[k * 3] = Math.cos(ang);
                    tPos[k * 3 + 1] = 0;
                    tPos[k * 3 + 2] = Math.sin(ang);
                    tTheta[k] = ang;
                  }
                  const trailGeo = new THREE.BufferGeometry();
                  trailGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3));
                  trailGeo.setAttribute('aTheta', new THREE.BufferAttribute(tTheta, 1));
                  const trailMat = createOrbitalTrailMaterial(palA);
                  const trailLine = new THREE.Line(trailGeo, trailMat);
                  trailLine.scale.setScalar(compactOrbitR);
                  detailGroup.add(trailLine);

                  // 行星：空容器（承载位置/缩放/热区），外观由点源层绘制
                  const pRadius = 0.165 + (pIdx % 2) * 0.045;
                  const pMesh = new THREE.Group();
                  detailGroup.add(pMesh);

                  // 第 2 颗行星带一圈淡淡的光环线
                  let planetRingMesh = null;
                  if (pIdx === 1) {
                    planetRingMesh = createCircleRing(pRadius * 2.0, palA, 0.34, 56);
                    planetRingMesh.rotation.x = Math.PI * 0.42;
                    pMesh.add(planetRingMesh);
                  }

                  // L4 卫星容器（关键符号 + 绑定 SKILL.md，仅在 L4 展开；卫星是点源）
                  const satGroup = new THREE.Group();
                  satGroup.visible = false;
                  pMesh.add(satGroup);
                  const satCount = pIdx === 0 ? 3 : 2;
                  for (let m = 0; m < satCount; m++) {
                    const satOrbit = pRadius * 2.3 + m * 0.11;
                    const satMarker = new THREE.Object3D();
                    satMarker.userData.orbitR = satOrbit;
                    satMarker.userData.angle = (m / satCount) * Math.PI * 2;
                    satMarker.userData.speed = 1.6 - m * 0.25;
                    satMarker.userData.color = m === 0 ? new THREE.Color('#e0f2fe') : new THREE.Color('#c4b5fd');
                    satGroup.add(satMarker);
                    satGroup.add(createCircleRing(satOrbit, m === 0 ? '#7dd3fc' : '#c4b5fd', 0.28, 32));
                  }

                  // 行星点击热区
                  const pHit = new THREE.Mesh(
                    new THREE.SphereGeometry(0.28, 10, 10),
                    new THREE.MeshBasicMaterial({ visible: false })
                  );
                  pMesh.add(pHit);

                  const initAngle = seededRand(sDef.id + pName) * Math.PI * 2;
                  const planetObj = {
                    index: pIdx,
                    name: pName,
                    system: sysObj,
                    colorHex: palA,
                    colA: colA,
                    colB: colB,
                    pRadius: pRadius,
                    seed: seededRand(sDef.id + pName + 'P'),
                    fullOrbitR: fullOrbitR,
                    compactOrbitR: compactOrbitR,
                    currentOrbitR: compactOrbitR,
                    angle: initAngle,
                    orbitSpeed: 0.26 / (1.0 + pIdx * 0.35),
                    mesh: pMesh,
                    trailLine: trailLine,
                    trailMat: trailMat,
                    ringMesh: planetRingMesh,
                    satGroup: satGroup,
                    worldPos: new THREE.Vector3()
                  };
                  pHit.userData = { kind: 'planet', ref: planetObj };
                  pickables.push(pHit);
                  sysObj.planetsObjs.push(planetObj);
                });

                // L3 专属：行星间动态关系弧（随行星公转实时弯曲连接）
                const pLinks = sDef.planetLinks || [];
                pLinks.forEach(([idxA, idxB]) => {
                  if (idxA < sysObj.planetsObjs.length && idxB < sysObj.planetsObjs.length) {
                    const arcMesh = createPlasmaArcMesh(cDef.color, 0.022, 3.0);
                    arcMesh.visible = false;
                    scene.add(arcMesh);
                    sysObj.planetArcObjs.push({ idxA: idxA, idxB: idxB, mesh: arcMesh });
                  }
                });

                // L3 专属：90 颗小行星带（点源，收编 utils/types/config 杂鱼碎片）。只存极坐标，渲染走点源层。
                const beltCount = 90;
                const beltInnerR = (1.25 + planetList.length * 0.46 + 0.18) * szK;
                const ROCK_TINTS = ['#9aa6b4', '#b0a290', '#8e99a8', '#b8aa98', '#a2a8b0'];
                sysObj.belt = [];
                for (let b = 0; b < beltCount; b++) {
                  sysObj.belt.push({
                    a: (b / beltCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.22,
                    r: beltInnerR + (Math.random() - 0.5) * 0.46,
                    y: (Math.random() - 0.5) * 0.18,
                    size: 0.07 + Math.random() * 0.09,
                    col: new THREE.Color(ROCK_TINTS[Math.floor(Math.random() * ROCK_TINTS.length)]).multiplyScalar(0.7 + Math.random() * 0.4)
                  });
                }

                // 查询态静止外圈 + 回溯原生星团锚点虚线
                const qRing = createCircleRing(sDef.size * 2.1, '#38bdf8', 0.0, 48);
                sysGroup.add(qRing);
                sysObj.queryRingMat = qRing.material;
                sysObj.queryRing = qRing;
                qRing.visible = false;

                const tetherGeo = new THREE.BufferGeometry().setFromPoints([homePos.clone(), homePos.clone()]);
                const tetherMat = new THREE.LineDashedMaterial({
                  color: cDef.color,
                  dashSize: 0.24,
                  gapSize: 0.18,
                  transparent: true,
                  opacity: 0.0,
                  depthWrite: false
                });
                const tetherLine = new THREE.Line(tetherGeo, tetherMat);
                tetherLine.computeLineDistances();
                scene.add(tetherLine);
                sysObj.tetherLine = tetherLine;
                sysObj.tetherMat = tetherMat;
                tetherLine.visible = false;

                // 多 Agent 写冲突红色警戒圈
                const conflictRing = createCircleRing(sDef.size * 2.8, '#ef4444', 0.0, 48);
                sysGroup.add(conflictRing);
                sysObj.conflictRingMat = conflictRing.material;
                sysObj.conflictRing = conflictRing;
                conflictRing.visible = false;

                sysObj.chainSubs = subObj.chainSubs;
                sysObj.wCur = 0.5;
                sysObj.dustScale = 1.0;
                subObj.directSystems.push(sysObj);
                subObj.chainSubs.forEach((cs) => cs.allSystems.push(sysObj));
                if (sysObj.driftState) {
                  const dk = sysObj.driftState === 'red' ? 'driftRed' : 'driftLight';
                  const upper = [clusterObj].concat(subObj.chainSubs);
                  upper.forEach((u) => {
                    u[dk] = (u[dk] || 0) + 1;
                    if (sysObj.driftSince && (!u.driftSince || sysObj.driftSince < u.driftSince)) u.driftSince = sysObj.driftSince;
                  });
                }
                clusterObj.systems.push(sysObj);
                systems.push(sysObj);
                systemById.set(sDef.id, sysObj);
              });
              (gDef.groups || []).forEach((g2, i2) => buildGroup(g2, i2, subObj));
            };
            cDef.groups.forEach((gDef, gIdx) => buildGroup(gDef, gIdx, null));

            clusters.push(clusterObj);
          });


          // =====================================================================
          // 引力场占位点云 v2（三端统一的数据模型：节点 + 静态点）
          //   · 点只在建场时采样一次：每个点存“归属节点下标 + 相对偏移 + 颜色/大小/亮度”，之后永不改写；
          //   · 每帧 CPU 只写 ≈ 节点数 × 8 个浮点到一张小 Float 纹理（位置、缩放、权重），
          //     顶点着色器按归属下标取节点变换 → 无逐点 CPU 循环、无大缓冲上传；
          //     PICO / Android 同构：每个节点 = 一个实体（或一段 drawRange），点云是静态子网格，只动 transform；
          //   · 总点数有预算（桌面 ≈ 2.4 万 / 移动 ≈ 1.4 万），按质量的平方根分配，大模块不会把画面淹没；
          //   · 亮度分布服从幂律：大多数是暗弱细尘，少数是亮星；星系核偏暖白、外晕回到主题色并略去饱和，
          //     读起来是“核 + 晕 + 团块”，而不是一团均匀噪点；
          //   · 外围星尘分 3 层厚壳（0.80R / 1.00R / 1.28R，按厚度高斯分布），各层缓慢反向自转产生视差；
          //   · 景深：按点到相机的距离（不是球面半径）近暖亮、远冷暗；
          //   · LOD：权重低的节点只保留一小部分点作为暗淡背景（在顶点着色器里直接丢弃，零片元开销）；
          //   · 体积感：每个星系 / 顶层星团额外有少量大号柔光“星云雾”精灵（PICO 对应 3DGS 体积星核）。
          // =====================================================================
          const gravityField = (function buildGravityField() {
            const lowPower = /Android|iPhone|iPad|Mobile|PICO/i.test(navigator.userAgent || '');
            const BUDGET = lowPower ? 14000 : 24000;
            const SHELL_LAYERS = [
              { r: R0 * 0.80, sigma: R0 * 0.045, share: 0.26, spin: 0.0045 },
              { r: R0 * 1.00, sigma: R0 * 0.060, share: 0.44, spin: -0.0028 },
              { r: R0 * 1.28, sigma: R0 * 0.070, share: 0.30, spin: 0.0016 }
            ];
            const SHELL_BUDGET = Math.round(BUDGET * 0.26);
            const CELL = 0.30, CAP = 5;
            const grid = new Map();
            const cellKey = (x, y, z) => ((Math.floor(x / CELL) + 512) * 1024 + (Math.floor(y / CELL) + 512)) * 1024 + (Math.floor(z / CELL) + 512);
            const tryPlace = (x, y, z, cap) => {
              const k = cellKey(x, y, z);
              const n = grid.get(k) || 0;
              if (n >= (cap || CAP)) return false;
              grid.set(k, n + 1);
              return true;
            };
            // 确定性随机：同一份数据每次加载点云完全一致（三端可复现）
            let rs = 0x9e3779b9 ^ (CLUSTERS_DEF.length * 2654435761);
            const rnd = () => {
              rs ^= rs << 13; rs >>>= 0; rs ^= rs >>> 17; rs ^= rs << 5; rs >>>= 0;
              return rs / 4294967296;
            };
            const gauss = () => {
              let u = 0;
              while (u === 0) u = rnd();
              return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * rnd());
            };

            // 1) 节点表（星系 g / 星团 s / 恒星系 y），质量 → 点数，h → Plummer 半径
            const nodes = [];
            const addNode = (kind, ref, home, h, mass, col, flat, axes) => {
              nodes.push({ kind, ref, home, h, mass, col, flat, axes, pts: 0 });
              return nodes.length - 1;
            };
            clusters.forEach((c) => {
              addNode('g', c, c.centerPos.clone(), c.Rd * 0.40, c.starCount || 340, c.baseColor, true, c);
            });
            subClusters.forEach((sc) => {
              const kids = sc.children.length + sc.directSystems.length;
              // 星团 = 致密球状星团：半径小、核心亮，靠集中度而不是点数区分于星系背景
              // 半径随复杂度（subScale）超线性增长，大星团一眼看得出更大
              const h = (0.44 + 0.05 * Math.sqrt(kids)) * Math.pow(sc.subScale || 0.72, 1.3) * (sc.parent ? 0.8 : 1.0);
              addNode('s', sc, sc.homePos.clone(), h, Math.pow(sc.subScale || 0.72, 3) * 400, sc.cluster.baseColor, false);
            });
            systems.forEach((sys) => {
              addNode('y', sys, sys.homePos.clone(), 0.16 + 0.22 * sys.size, 20 + sys.size * 40, sys.cluster.baseColor, false);
            });
            // 预算按 √质量 分配：星系 46%、星团 36%、恒星系 18%
            const SHARE = { g: 0.50, s: 0.40, y: 0.10 };
            const LIMITS = { g: [1300, 4200], s: [80, 760], y: [6, 36] };
            ['g', 's', 'y'].forEach((kind) => {
              const list = nodes.filter((n) => n.kind === kind);
              const tot = list.reduce((a, n) => a + Math.sqrt(n.mass), 0) || 1;
              const pool = (BUDGET - SHELL_BUDGET) * SHARE[kind];
              list.forEach((n) => {
                n.pts = Math.round(THREE.MathUtils.clamp(pool * Math.sqrt(n.mass) / tot, LIMITS[kind][0], LIMITS[kind][1]));
              });
            });

            // 2) 采样缓冲（主点云 + 星云雾）
            const maxN = nodes.reduce((a, n) => a + n.pts, 0) + SHELL_BUDGET + 16;
            const posArr = new Float32Array(maxN * 3);
            const colArr = new Float32Array(maxN * 3);
            const sizeArr = new Float32Array(maxN);
            const aArr = new Float32Array(maxN);
            const phaseArr = new Float32Array(maxN);
            const ownerArr = new Float32Array(maxN);   // ≥0 节点下标；-1/-2/-3 外围壳层
            let N = 0;
            const WARM = new THREE.Color('#fff2dc');
            const DUSK = new THREE.Color('#7f8fa8');
            const col = new THREE.Color();
            const push = (x, y, z, owner, size, color, alpha) => {
              const i = N++;
              posArr[i * 3] = x; posArr[i * 3 + 1] = y; posArr[i * 3 + 2] = z;
              colArr[i * 3] = color.r; colArr[i * 3 + 1] = color.g; colArr[i * 3 + 2] = color.b;
              sizeArr[i] = size;
              aArr[i] = alpha;
              phaseArr[i] = rnd() * Math.PI * 2;
              ownerArr[i] = owner;
            };
            // 恒星“星等”：幂律，绝大多数暗弱，极少数明亮
            const magnitude = () => {
              const m = Math.pow(rnd(), 4.2);
              return { size: 0.12 + m * 0.95, bright: 0.45 + 0.55 * Math.pow(rnd(), 1.3) + m * 0.7 };
            };

            // 2a) 节点质量点：Plummer 球（星系压扁成椭球），偏移相对节点 home 存储
            const order = [];
            nodes.forEach((n, i) => { for (let k = 0; k < n.pts; k++) order.push(i); });
            for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = order[i]; order[i] = order[j]; order[j] = t; }
            const sampleOffset = (n) => {
              for (let tries = 0; tries < 8; tries++) {
                const u = Math.max(0.02, rnd());
                const r = n.h / Math.sqrt(Math.pow(u, -2 / 3) - 1);
                if (r > (n.kind === 's' ? 2.4 : 3.0) * n.h) continue;
                const a = rnd() * Math.PI * 2, v = rnd() * 2 - 1, rr = Math.sqrt(1 - v * v);
                let dx = Math.cos(a) * rr * r, dy = v * r, dz = Math.sin(a) * rr * r;
                if (n.flat) dy *= FLAT_Y;
                return { r, dx, dy, dz };
              }
              return null;
            };
            // 星系 = 完整旋涡星系的“中心特写”：按完整星系（核球 20% / 旋臂 62% / 盘面 18%）采样，
            // 只保留半径 < CROP 的部分，再放大 1/CROP 填满星系尺寸。裁切后核球自然占主导，旋臂只剩根部。
            // （sp.r0 = 0.26Rd 即完整星系的 0.12 × 放大倍数，星团在臂上的位置与点云一致）
            const CROP = 0.45, ZK = 1 / CROP;
            const ARM_MAX = CROP * 0.84;
            const DISK_MAX = CROP * 0.80;
            const SV = new THREE.Vector3();
            const sampleGalaxy = (n) => {
              const sp = n.ref.spiral;
              const Rd = sp.Rd, Rf = Rd;                 // Rf：完整星系（放大前）的半径；裁切半径 CROP·Rf 放大后正好是 Rd
              for (let tries = 0; tries < 24; tries++) {
                const u = rnd();
                if (u < 0.18) {
                  const o = sampleOffset({ h: Rf * 0.10, flat: false });
                  if (!o || o.r > Rf * DISK_MAX) continue;
                  SV.copy(sp.diskX).multiplyScalar(o.dx).addScaledVector(sp.diskZ, o.dz).addScaledVector(sp.diskN, o.dy * 0.45).multiplyScalar(ZK);
                  return { x: SV.x, y: SV.y, z: SV.z, comp: 0, rn: o.r * ZK / Rd };
                }
                if (u < 0.78) {
                  // 收紧后的螺旋臂：外缘收短并平滑淡出，角度抖动收窄以保留清晰螺旋纹
                  const rnF = 0.06 + (ARM_MAX - 0.06) * Math.pow(rnd(), 1.35);
                  if (rnd() < Math.pow(rnF / ARM_MAX, 2.6)) continue;
                  const rF = rnF * Rf + gauss() * Rf * 0.02;
                  sp.at(Math.max(0.02, rF * ZK), Math.floor(rnd() * sp.arms), gauss() * (0.12 + 0.08 * rnF), gauss() * Rf * 0.024 * ZK, SV);
                  return { x: SV.x, y: SV.y, z: SV.z, comp: 1, rn: rF * ZK / Rd };
                }
                const rnF = -Math.log(Math.max(1e-4, rnd())) * 0.17;
                if (rnF > DISK_MAX) continue;
                sp.flat(rnF * Rf * ZK, rnd() * Math.PI * 2, gauss() * Rf * 0.028 * ZK, SV);
                return { x: SV.x, y: SV.y, z: SV.z, comp: 2, rn: rnF * ZK };
              }
              return null;
            };
            const ARM_TINT = new THREE.Color('#d8e8ff');
            order.forEach((ni) => {
              const n = nodes[ni];
              if (n.kind === 'g') {
                for (let attempt = 0; attempt < 6; attempt++) {
                  const o = sampleGalaxy(n);
                  if (!o) return;
                  // 星系核心本来就该致密：上限放宽到 28，只防极端堆叠；上限过低会把核心挤空、点被推到外圈成环
                  if (!tryPlace(n.home.x + o.x, n.home.y + o.y, n.home.z + o.z, 28)) continue;
                  const mag = magnitude();
                  let bright;
                  if (o.comp === 0) {
                    col.copy(n.col).lerp(WARM, 0.78);
                    bright = 0.80 + 0.35 * (1 - Math.min(1, o.rn / 0.45));
                  } else if (o.comp === 1) {
                    col.copy(n.col).lerp(ARM_TINT, 0.18).lerp(WARM, Math.max(0, 0.45 - o.rn) * 0.9);
                    bright = 0.85 + 0.45 * (1 - Math.min(1, o.rn));
                  } else {
                    col.copy(n.col).lerp(DUSK, 0.45);
                    bright = 0.22;
                  }
                  push(o.x, o.y, o.z, ni, mag.size * (o.comp === 2 ? 0.8 : 1.0), col, mag.bright * bright);
                  return;
                }
                return;
              }
              for (let attempt = 0; attempt < 6; attempt++) {
                const o = sampleOffset(n);
                if (!o) return;
                let dx = o.dx, dy = o.dy, dz = o.dz;
                if (n.axes) {      // 星系：椭球局部坐标 → 世界朝向（偏移仍相对 home）
                  const A = n.axes;
                  const wx = A.axX.x * dx + A.homeUnit.x * dy + A.axZ.x * dz;
                  const wy = A.axX.y * dx + A.homeUnit.y * dy + A.axZ.y * dz;
                  const wz = A.axX.z * dx + A.homeUnit.z * dy + A.axZ.z * dz;
                  dx = wx; dy = wy; dz = wz;
                }
                // 密度上限只约束大尺度星系/壳层；星团与恒星系本来就要致密，不受限
                if (n.kind === 'g' && !tryPlace(n.home.x + dx, n.home.y + dy, n.home.z + dz)) continue;
                const core = Math.exp(-Math.pow(o.r / n.h, 2) * 1.1);
                const mag = magnitude();
                if (n.kind === 'g') {
                  // 核：暖白；外晕：主题色并稍向冷灰去饱和
                  col.copy(n.col).lerp(DUSK, (1 - core) * 0.28).lerp(WARM, core * 0.72);
                } else if (n.kind === 's') {
                  col.copy(n.col).lerp(WHITE, 0.12 + core * 0.30).lerp(WARM, core * 0.25);
                } else {
                  col.copy(n.col).lerp(WARM, 0.25);
                }
                const radial = 0.42 + 0.58 * core;                       // 外晕整体更暗
                const kindK = n.kind === 's' ? 1.35 : (n.kind === 'y' ? 0.9 : 1.0);
                push(dx, dy, dz, ni, mag.size * (n.kind === 's' ? 1.05 : 1.0), col, mag.bright * (n.kind === 's' ? (0.55 + 0.55 * core) : radial) * kindK);
                return;
              }
            });

            // 2b) 3 层厚壳星尘 + 引力吸引：均匀铺在各层，附近的重节点把点拉向自己
            const heavy = nodes.map((n, i) => ({ n, i })).filter((e) => e.n.kind === 'g' || (e.n.kind === 's' && !e.n.ref.parent));
            const palette = ['#8b99b0', '#9fd4f5', '#f3d9ad', '#b9b2ee', '#a6dcc6'].map((c) => new THREE.Color(c));
            const P = new THREE.Vector3();
            SHELL_LAYERS.forEach((L, li) => {
              const count = Math.round(SHELL_BUDGET * L.share);
              for (let k = 0; k < count; k++) {
                const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2, rr = Math.sqrt(1 - u * u);
                P.set(Math.cos(a) * rr, u, Math.sin(a) * rr).multiplyScalar(L.r + gauss() * L.sigma);
                let owner = -(li + 1);
                if (li === 1) {     // 只有与星系同层的壳参与引力吸引
                  let best = -1, bestW = 0;
                  for (let e = 0; e < heavy.length; e++) {
                    const hn = heavy[e].n;
                    const d = P.distanceTo(hn.home);
                    const w = Math.min(1, hn.pts / 1800) * 0.55 * Math.exp(-Math.pow(d / (3.0 * hn.h), 2));
                    if (w > bestW) { bestW = w; best = heavy[e].i; }
                  }
                  if (best >= 0 && bestW > 0.05) {
                    const hn = nodes[best];
                    P.lerp(hn.home, bestW);
                    if (bestW > 0.14) {
                      owner = best;
                      P.sub(hn.home);
                    }
                  }
                }
                const mag = magnitude();
                const depthK = li === 0 ? 0.55 : (li === 2 ? 0.75 : 1.0);
                push(P.x, P.y, P.z, owner, (0.20 + mag.size * 0.75) * (li === 2 ? 1.15 : 1.0), palette[Math.floor(rnd() * palette.length)], mag.bright * 0.8 * depthK);
              }
            });

            // 2c) 星云雾：大号柔光精灵（数量极少，只给星系与顶层星团），提供体积与色彩过渡
            const haze = [];
            nodes.forEach((n, ni) => {
              if (n.kind === 'g') {
                const sp = n.ref.spiral;
                const Rd = sp.Rd;
                // 核球暖光（完整星系核球光晕的放大）
                for (let k = 0; k < 4; k++) {
                  haze.push({
                    x: gauss() * Rd * 0.10, y: gauss() * Rd * 0.06, z: gauss() * Rd * 0.10,
                    owner: ni, size: Rd * (1.05 + rnd() * 0.35),
                    col: n.col.clone().lerp(WARM, 0.6), a: 0.20
                  });
                }
                // 紧绕旋臂的柔光：贴合收紧后的圆盘半径
                const perArm = 11;
                for (let arm = 0; arm < sp.arms; arm++) {
                  for (let k = 0; k < perArm; k++) {
                    const rnF = 0.10 + (ARM_MAX * 0.94 - 0.10) * (k + rnd() * 0.7) / perArm;
                    const v = sp.at(rnF * ZK * Rd, arm, gauss() * 0.05, gauss() * Rd * 0.035);
                    haze.push({
                      x: v.x, y: v.y, z: v.z, owner: ni,
                      size: Rd * (0.40 + rnd() * 0.15),
                      col: n.col.clone().lerp(WARM, Math.max(0, 0.36 - rnF) * 0.8),
                      a: 0.12
                    });
                  }
                }
              } else if (n.kind === 's' && !n.ref.parent) {
                // 星团：一团紧凑的亮光晕
                haze.push({ x: 0, y: 0, z: 0, owner: ni, size: n.h * 4.2, col: n.col.clone().lerp(WHITE, 0.25), a: 0.30 });
              }
            });

            // 3) 节点变换纹理：每个节点 2 个 texel（xyz+scale / weight），宽 512
            const TEX_W = 512;
            const TEX_H = Math.max(3, Math.ceil(nodes.length / TEX_W) * 3);   // 每个节点 3 行：位置+缩放 / 权重 / 旋转四元数
            const nodeData = new Float32Array(TEX_W * TEX_H * 4);
            const nodeTex = new THREE.DataTexture(nodeData, TEX_W, TEX_H, THREE.RGBAFormat, THREE.FloatType);
            nodeTex.magFilter = THREE.NearestFilter;
            nodeTex.minFilter = THREE.NearestFilter;
            nodeTex.generateMipmaps = false;
            nodeTex.needsUpdate = true;

            const sharedUniforms = {
              uTime: { value: 0 },
              uPixelRatio: { value: pixelRatio },
              uNodeTex: { value: nodeTex },
              uTexSize: { value: new THREE.Vector2(TEX_W, TEX_H) },
              uCamPos: { value: new THREE.Vector3() },
              uCamDist: { value: 38 },
              uCamDir: { value: new THREE.Vector3(0, 0, 1) },
              uDustG: { value: 1 },
              uAmbient: { value: 1 },
              uCloudGain: { value: 1 },
              uShellRot: { value: [0, 0, 0] }
            };
            const NODE_GLSL = `
              attribute float aOwner;
              uniform sampler2D uNodeTex;
              uniform vec2 uTexSize;
              uniform vec3 uCamPos;
              uniform float uCamDist;
              uniform vec3 uCamDir;
              uniform float uDustG;
              uniform float uAmbient;
              uniform float uCloudGain;
              uniform float uShellRot[3];
              float vHemi = 1.0;
              // 返回世界坐标；w = 节点权重（壳层点为 -1）
              vec4 placeNode(vec3 p) {
                if (aOwner >= 0.0) {
                  float cx = mod(aOwner, ${TEX_W}.0);
                  float cy = floor(aOwner / ${TEX_W}.0) * 3.0;
                  vec4 n0 = texture2D(uNodeTex, (vec2(cx, cy) + 0.5) / uTexSize);
                  vec4 n1 = texture2D(uNodeTex, (vec2(cx, cy + 1.0) + 0.5) / uTexSize);
                  vec4 n2 = texture2D(uNodeTex, (vec2(cx, cy + 2.0) + 0.5) / uTexSize);
                  vHemi = n1.y;
                  // 节点旋转（四元数）：聚焦模式把星系盘面转到正对镜头；平时为单位四元数
                  vec3 pr = p + 2.0 * cross(n2.xyz, cross(n2.xyz, p) + n2.w * p);
                  return vec4(n0.xyz + pr * n0.w, n1.x);
                }
                float ang = aOwner > -1.5 ? uShellRot[0] : (aOwner > -2.5 ? uShellRot[1] : uShellRot[2]);
                float c = cos(ang), s = sin(ang);
                return vec4(c * p.x + s * p.z, p.y, -s * p.x + c * p.z, -1.0);
              }
              // 景深：近暖亮、远冷暗（按点到相机的真实距离）
              float depthN(vec3 wp) {
                return clamp((distance(wp, uCamPos) - (uCamDist - ${(R0 * 1.3).toFixed(2)})) / ${(R0 * 2.6).toFixed(2)}, 0.0, 1.0);
              }
            `;

            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.BufferAttribute(posArr.subarray(0, N * 3), 3));
            geo.setAttribute('aCol', new THREE.BufferAttribute(colArr.subarray(0, N * 3), 3));
            geo.setAttribute('aSize', new THREE.BufferAttribute(sizeArr.subarray(0, N), 1));
            geo.setAttribute('aA', new THREE.BufferAttribute(aArr.subarray(0, N), 1));
            geo.setAttribute('aPhase', new THREE.BufferAttribute(phaseArr.subarray(0, N), 1));
            geo.setAttribute('aOwner', new THREE.BufferAttribute(ownerArr.subarray(0, N), 1));
            const mat = new THREE.ShaderMaterial({
              transparent: true,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
              uniforms: sharedUniforms,
              vertexShader: NODE_GLSL + `
                attribute vec3 aCol;
                attribute float aSize;
                attribute float aA;
                attribute float aPhase;
                uniform float uTime;
                uniform float uPixelRatio;
                varying vec3 vColor;
                varying float vAlpha;
                void main() {
                  vec4 wp = placeNode(position);
                  float a;
                  if (wp.w >= 0.0) {
                    // LOD：权重低的节点只留下少量点做背景
                    // 背面的节点只留极少数点（递归忽略 + 背面隐藏）
                    float keep = mix(0.22, 1.0, smoothstep(0.08, 0.40, wp.w)) * mix(0.25, 1.0, vHemi);
                    if (fract(aPhase * 7.137) > keep) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
                    a = (0.06 * mix(0.35, 1.0, vHemi) + 0.84 * wp.w) * aA * uCloudGain;
                  } else {
                    float f = dot(normalize(wp.xyz), uCamDir);
                    // 占位星尘：正面更亮；球面轮廓处（f≈0）再加一圈，让空白区域也能看出球面
                    a = (0.26 + 0.55 * smoothstep(-0.28, 0.35, f) + 0.22 * (1.0 - abs(f))) * aA * uDustG * uAmbient;
                  }
                  float dn = depthN(wp.xyz);
                  a *= mix(1.18, 0.42, dn);
                  vColor = mix(aCol * vec3(1.06, 1.0, 0.92), aCol * vec3(0.78, 0.88, 1.08), dn);
                  vec4 mv = viewMatrix * vec4(wp.xyz, 1.0);
                  float px = aSize * uPixelRatio * (175.0 / max(-mv.z, 1.0));
                  float minPx = 1.35 * uPixelRatio;
                  float maxPx = 5.5 * uPixelRatio;
                  a *= 0.88 + 0.12 * sin(uTime * 1.3 + aPhase);
                  a *= clamp(px / minPx, 0.0, 1.0);
                  a *= mix(1.0, min(1.0, maxPx / max(px, 0.001)), 0.7);
                  if (a < 0.004) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
                  vAlpha = a;
                  gl_PointSize = clamp(px, minPx, maxPx);
                  gl_Position = projectionMatrix * mv;
                }
              `,
              fragmentShader: `
                varying vec3 vColor;
                varying float vAlpha;
                void main() {
                  vec2 q = gl_PointCoord - vec2(0.5);
                  float d2 = dot(q, q);
                  if (d2 > 0.25) discard;
                  float core = exp(-d2 * 46.0);
                  float glow = exp(-d2 * 12.0) * (1.0 - d2 * 4.0);
                  vec3 col = mix(vColor, vec3(1.0), core * 0.28);
                  gl_FragColor = vec4(col * (core * 0.95 + glow * 0.22) * vAlpha, 1.0);
                }
              `
            });
            // 加法混合直接输出预乘颜色
            mat.blending = THREE.CustomBlending;
            mat.blendSrc = THREE.OneFactor;
            mat.blendDst = THREE.OneFactor;
            const points = new THREE.Points(geo, mat);
            points.frustumCulled = false;
            scene.add(points);

            // 星云雾层（共享节点纹理，柔和高斯，亮度很低）
            const hN = haze.length;
            const hPos = new Float32Array(hN * 3), hCol = new Float32Array(hN * 3), hSize = new Float32Array(hN), hA = new Float32Array(hN), hOwner = new Float32Array(hN), hPhase = new Float32Array(hN);
            haze.forEach((h, i) => {
              hPos[i * 3] = h.x; hPos[i * 3 + 1] = h.y; hPos[i * 3 + 2] = h.z;
              hCol[i * 3] = h.col.r; hCol[i * 3 + 1] = h.col.g; hCol[i * 3 + 2] = h.col.b;
              hSize[i] = h.size; hA[i] = h.a; hOwner[i] = h.owner; hPhase[i] = rnd() * 6.28;
            });
            const hazeGeo = new THREE.BufferGeometry();
            hazeGeo.setAttribute('position', new THREE.BufferAttribute(hPos, 3));
            hazeGeo.setAttribute('aCol', new THREE.BufferAttribute(hCol, 3));
            hazeGeo.setAttribute('aSize', new THREE.BufferAttribute(hSize, 1));
            hazeGeo.setAttribute('aA', new THREE.BufferAttribute(hA, 1));
            hazeGeo.setAttribute('aOwner', new THREE.BufferAttribute(hOwner, 1));
            hazeGeo.setAttribute('aPhase', new THREE.BufferAttribute(hPhase, 1));
            const maxHazePx = (lowPower ? 90 : 150) * pixelRatio;
            const hazeMat = new THREE.ShaderMaterial({
              transparent: true,
              depthWrite: false,
              blending: THREE.CustomBlending,
              blendSrc: THREE.OneFactor,
              blendDst: THREE.OneFactor,
              uniforms: sharedUniforms,
              vertexShader: NODE_GLSL + `
                attribute vec3 aCol;
                attribute float aSize;
                attribute float aA;
                attribute float aPhase;
                uniform float uTime;
                uniform float uPixelRatio;
                varying vec3 vColor;
                varying float vAlpha;
                void main() {
                  vec4 wp = placeNode(position);
                  float a = aA * smoothstep(0.10, 0.55, wp.w) * uCloudGain;
                  float dn = depthN(wp.xyz);
                  a *= mix(1.1, 0.5, dn) * (0.92 + 0.08 * sin(uTime * 0.6 + aPhase));
                  vec4 mv = viewMatrix * vec4(wp.xyz, 1.0);
                  float px = aSize * uPixelRatio * 520.0 / max(-mv.z, 1.0);
                  // 超过上限时按面积降低亮度，近距离不会糊屏
                  float cl = min(px, ${maxHazePx.toFixed(1)});
                  a *= (cl * cl) / max(px * px, 1.0) * 0.6 + 0.4 * cl / max(px, 1.0);
                  if (a < 0.002) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
                  vColor = mix(aCol, aCol * vec3(0.8, 0.9, 1.1), dn);
                  vAlpha = a;
                  gl_PointSize = cl;
                  gl_Position = projectionMatrix * mv;
                }
              `,
              fragmentShader: `
                varying vec3 vColor;
                varying float vAlpha;
                void main() {
                  vec2 q = gl_PointCoord - vec2(0.5);
                  float d2 = dot(q, q) * 4.0;
                  if (d2 > 1.0) discard;
                  float g = exp(-d2 * 3.2) * (1.0 - d2);
                  gl_FragColor = vec4(vColor * g * vAlpha, 1.0);
                }
              `
            });
            const hazePoints = new THREE.Points(hazeGeo, hazeMat);
            hazePoints.frustumCulled = false;
            hazePoints.renderOrder = -1;
            scene.add(hazePoints);

            const nodePos = (n) => {
              const r = n.ref;
              if (n.kind === 'g') return { p: r.group.position, s: r.group.scale.x };
              if (n.kind === 's') return { p: r.currentPos, s: r.cloudScale };
              return { p: r.currentPos, s: r.dustScale };
            };

            // 每帧：只写节点（≈ 数百个）→ 纹理；dustG = 占位星尘亮度滑块；ambientDim = 展开后外围壳层整体压暗
            function update(t, camDir, dustG, ambientDim) {
              sharedUniforms.uTime.value = t;
              sharedUniforms.uCamPos.value.copy(camera.position);
              sharedUniforms.uCamDist.value = camera.position.length();
              sharedUniforms.uCamDir.value.copy(camDir);
              sharedUniforms.uDustG.value = dustG;
              sharedUniforms.uAmbient.value = ambientDim;
              sharedUniforms.uCloudGain.value = 0.62 + 0.40 * dustG;
              const rot = sharedUniforms.uShellRot.value;
              for (let l = 0; l < 3; l++) rot[l] = t * SHELL_LAYERS[l].spin;
              for (let i = 0; i < nodes.length; i++) {
                const n = nodes[i];
                const np = nodePos(n);
                const L = Math.hypot(np.p.x, np.p.y, np.p.z) || 1;
                const facing = (np.p.x * camDir.x + np.p.y * camDir.y + np.p.z * camDir.z) / L;
                const hemi = THREE.MathUtils.smoothstep(facing, -0.22, 0.28);
                const base = Math.floor(i / TEX_W) * 3 * TEX_W + (i % TEX_W);
                const o0 = base * 4, o1 = (base + TEX_W) * 4, o2 = (base + 2 * TEX_W) * 4;
                nodeData[o0] = np.p.x; nodeData[o0 + 1] = np.p.y; nodeData[o0 + 2] = np.p.z; nodeData[o0 + 3] = np.s;
                nodeData[o1] = n.ref.wCur * hemi;
                nodeData[o1 + 1] = hemi;
                const q = n.kind === 'g' && n.ref.focusQuat ? n.ref.focusQuat : null;
                nodeData[o2] = q ? q.x : 0; nodeData[o2 + 1] = q ? q.y : 0; nodeData[o2 + 2] = q ? q.z : 0; nodeData[o2 + 3] = q ? q.w : 1;
              }
              nodeTex.needsUpdate = true;
            }
            return { nodes, update, count: () => N + hN };
          })();

          // L2 展开：以星系中心为原点整体放大（星团、恒星系随星系等比放大）
          function expandAboutCenter(cluster, homePos) {
            return cluster.centerPos.clone().addScaledVector(homePos.clone().sub(cluster.centerPos), GAL_L2);
          }

          // 为每个椭圆星系及各级嵌套星团建立按“当前激活容器”分层浮现的关系弧（沿内层隐形球壳穿行）
          const resolveArcNode = (id) => systemById.get(id) || subClusterById.get(id) || null;
          clusters.forEach((c) => {
            const hasScopedLinks = c.containerLinks && Object.keys(c.containerLinks).length > 0;
            if (hasScopedLinks) {
              Object.keys(c.containerLinks).forEach((containerId) => {
                const pairs = c.containerLinks[containerId] || [];
                // 第三个元素是 import 权重（后端 v2）；按容器内最大权重归一，强依赖更粗更亮
                const maxW = Math.max(1, ...pairs.map((pr) => pr[2] || 1));
                pairs.forEach(([fromId, toId, w], idx) => {
                  const fromNode = resolveArcNode(fromId);
                  const toNode = resolveArcNode(toId);
                  if (!fromNode || !toNode || fromNode === toNode) return;
                  const isClusterLevel = containerId === c.id;
                  const k = Math.sqrt((w || maxW) / maxW);
                  const arcMesh = createPlasmaArcMesh(c.color, (isClusterLevel ? 0.016 : 0.018) + 0.016 * k, 2.1);
                  arcMesh.visible = false;
                  scene.add(arcMesh);
                  c.internalArcObjs.push({
                    containerId: containerId,
                    fromNode: fromNode,
                    toNode: toNode,
                    shellR: INNER_SHELLS[idx % INNER_SHELLS.length] * (isClusterLevel ? 1.14 : 1.18),
                    baseOpacity: (isClusterLevel ? 0.56 : 0.64) * (0.35 + 0.65 * k),
                    weight: w || 0,
                    mesh: arcMesh
                  });
                });
              });
            } else {
              (c.internalLinks || []).forEach(([fromId, toId], idx) => {
                const fromSys = systemById.get(fromId);
                const toSys = systemById.get(toId);
                if (!fromSys || !toSys) return;
                const arcMesh = createPlasmaArcMesh(c.color, 0.032, 2.2);
                arcMesh.visible = false;
                scene.add(arcMesh);
                c.internalArcObjs.push({
                  containerId: null,
                  fromNode: fromSys,
                  toNode: toSys,
                  shellR: INNER_SHELLS[idx % INNER_SHELLS.length] * 1.12,
                  baseOpacity: 0.72,
                  mesh: arcMesh
                });
              });
            }
          });

          // L1 星系间依赖主干（后端 v2 galaxyLinks：[from, to, weight]，from 依赖 to）
          const clusterById = new Map(clusters.map((c) => [c.id, c]));
          const GALAXY_LINKS = activeDatasetMode === 'live' && Array.isArray(PAYLOAD.liveDataset.galaxyLinks) ? PAYLOAD.liveDataset.galaxyLinks : [];
          const galaxyMaxW = Math.max(1, ...GALAXY_LINKS.map((l) => l[2] || 1));
          const galaxyArcObjs = GALAXY_LINKS.map(([a, b, w], idx) => {
            const from = clusterById.get(a);
            const to = clusterById.get(b);
            if (!from || !to) return null;
            const k = Math.sqrt((w || 1) / galaxyMaxW);
            const mesh = createPlasmaArcMesh(from.color, 0.006 + 0.010 * k, 1.1);
            mesh.visible = false;
            scene.add(mesh);
            return { from, to, k, mesh, shellR: R0 * (0.80 + 0.06 * (idx % 3)) };
          }).filter(Boolean);

          // =====================================================================
          // 4.4 内层隐形球壳泛红越权分支 + 查询定向光流管道池
          // =====================================================================
          const redArcObjects = RED_VIOLATIONS.filter((v) => systemById.has(v.from) && systemById.has(v.to)).map((v) => {
            const fromSys = systemById.get(v.from);
            const toSys = systemById.get(v.to);
            const arcMesh = createPlasmaArcMesh('#ef4444', 0.052, 3.2);
            scene.add(arcMesh);
            return {
              ...v,
              fromSys: fromSys,
              toSys: toSys,
              shellR: INNER_SHELLS[v.shellIdx % INNER_SHELLS.length],
              mesh: arcMesh
            };
          });

          const queryArcGroup = new THREE.Group();
          scene.add(queryArcGroup);
          let queryArcObjects = [];

          // 独立生成的星座聚焦图层（不移动背景星系，只在 60° 聚焦天穹上生成纯净的星座星图与定向星轨）
          const constellationGroup = new THREE.Group();
          scene.add(constellationGroup);
          let constellationState = { nodes: [], edges: [], pickables: [] };

          function clearConstellation() {
            while (constellationGroup.children.length > 0) {
              const obj = constellationGroup.children[0];
              constellationGroup.remove(obj);
              if (obj.geometry) obj.geometry.dispose();
              if (obj.material) {
                if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
                else obj.material.dispose();
              }
            }
            constellationState = { nodes: [], edges: [], pickables: [] };
          }

          function rebuildQueryArcs(orderedSystems) {
            queryArcObjects.forEach((o) => {
              queryArcGroup.remove(o.mesh);
              o.mesh.material.dispose();
            });
            queryArcObjects = [];
            for (let i = 0; i < orderedSystems.length - 1; i++) {
              const mesh = createPlasmaArcMesh('#38bdf8', 0.044, 3.8);
              queryArcGroup.add(mesh);
              queryArcObjects.push({ a: orderedSystems[i], b: orderedSystems[i + 1], mesh: mesh });
            }
          }

          // =====================================================================
          // 4.5 球体外部赤道圆环带 + 巡航 AI 飞船编队（实时指示修改中的 Agent 数量）
          // =====================================================================
          const equatorGroup = new THREE.Group();
          scene.add(equatorGroup);

          const eqRingMat = createEquatorialRingMaterial(R_EQUATOR_RING - 0.55, R_EQUATOR_RING + 0.55);
          const eqRingMesh = new THREE.Mesh(
            new THREE.RingGeometry(R_EQUATOR_RING - 0.55, R_EQUATOR_RING + 0.55, 180, 1),
            eqRingMat
          );
          eqRingMesh.rotation.x = -Math.PI * 0.5;
          equatorGroup.add(eqRingMesh);

          equatorGroup.add(createCircleRing(R_EQUATOR_RING - 0.36, '#38bdf8', 0.20, 144));
          equatorGroup.add(createCircleRing(R_EQUATOR_RING + 0.36, '#38bdf8', 0.14, 144));

          function createAIShipUnit(def) {
            const shipGroup = new THREE.Group();
            const baseCol = new THREE.Color(def.color);

            // 流线型三角翼机身
            const hullMat = new THREE.MeshStandardMaterial({
              color: 0xe2e8f0,
              emissive: baseCol.clone(),
              emissiveIntensity: 0.35,
              roughness: 0.25,
              metalness: 0.78
            });
            const nose = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.05, 4), hullMat);
            nose.rotation.x = Math.PI * 0.5;
            nose.scale.set(1.25, 1.0, 0.38);
            shipGroup.add(nose);

            // 后掠双翼与垂直尾鳍
            const wing = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.04, 0.34), hullMat);
            wing.position.set(0, 0, -0.18);
            shipGroup.add(wing);

            const fin = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.28, 0.34), hullMat);
            fin.position.set(0, 0.12, -0.24);
            shipGroup.add(fin);

            // 能量驾驶舱光条
            const cockpitMat = new THREE.MeshBasicMaterial({ color: def.color });
            const cockpit = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.06, 0.36), cockpitMat);
            cockpit.position.set(0, 0.07, 0.12);
            shipGroup.add(cockpit);

            // 双推进器光学尾焰
            const engineLeftMat = new THREE.SpriteMaterial({
              map: bloomTex,
              color: def.color,
              transparent: true,
              opacity: 0.92,
              blending: THREE.AdditiveBlending,
              depthWrite: false
            });
            const engineRightMat = engineLeftMat.clone();
            const engL = new THREE.Sprite(engineLeftMat);
            const engR = new THREE.Sprite(engineRightMat);
            engL.position.set(-0.22, 0, -0.56);
            engR.position.set(0.22, 0, -0.56);
            engL.scale.setScalar(0.68);
            engR.scale.setScalar(0.68);
            shipGroup.add(engL, engR);

            // 飞船外部微型状态光环
            const haloRing = createCircleRing(0.68, def.color, 0.42, 32);
            shipGroup.add(haloRing);

            // 飞船可点击热区（点击直接飞镜到它正在修改的恒星系）
            const shipHit = new THREE.Mesh(
              new THREE.SphereGeometry(0.95, 10, 10),
              new THREE.MeshBasicMaterial({ visible: false })
            );
            shipGroup.add(shipHit);
            scene.add(shipGroup);

            // 从赤道飞船射向目标恒星系的弯曲等离子作业光束
            const beamArc = createPlasmaArcMesh(def.color, 0.036, 3.6);
            scene.add(beamArc);

            const targetSys = systemById.get(def.targetId);
            const shipObj = {
              ...def,
              baseColor: baseCol,
              defaultTargetSys: targetSys,
              targetSys: targetSys,
              group: shipGroup,
              hullMat: hullMat,
              cockpitMat: cockpitMat,
              engineMats: [engineLeftMat, engineRightMat],
              engineSprites: [engL, engR],
              haloRingMat: haloRing.material,
              beamArc: beamArc,
              pos: new THREE.Vector3(Math.cos(def.orbitAngle) * R_EQUATOR_RING, 0, Math.sin(def.orbitAngle) * R_EQUATOR_RING),
              angle: def.orbitAngle,
              active: false
            };
            shipHit.userData = { kind: 'ship', ref: shipObj };
            pickables.push(shipHit);
            return shipObj;
          }

          const aiShips = AI_FLEET_DEFS.map(createAIShipUnit);

          // =====================================================================
          // 4.6 交互状态机：严格 4 级递归 + 弹性前景重排 + 统一光学与赤道 AI 舰队
          // =====================================================================
          const state = {
            level: 'galaxy', // 'galaxy'(L1 全局) | 'cluster'(L2 星系) | 'sub'(L3 星团) | 'system'(L4 恒星) | 'planet'(L5 行星)
            activeCluster: null,
            activeSub: null,
            activeSystem: null,
            activePlanet: null,
            queryIds: [],
            queryLabel: '',
            focus: null,        // 聚焦模式：{ label, sysSet, subSet, galSet, C, R, U }
            focusMode: true,    // 预设链路与检索走聚焦模式（关闭则回到旧的“弧列重排”）
            focusExpand: true,  // 聚焦时补上一跳依赖邻居
            focusContext: true, // 聚焦时显示星团 / 星系容器
            focusHover: null,   // 星座聚焦中当前悬停的恒星
            activeAgentCount: 2,
            writeConflict: false,
            ghostTurns: 2,
            historyProgress: 0.85,
            bloomGain: 1.00,
            dustGain: 1.59
          };


          // 当前“容器”：星系层 = 该星系，星团层 = 该星团（可嵌套），其余层级 = 无
          function activeContainer() {
            if (state.queryIds.length) return null;
            if (state.level === 'cluster' && state.activeCluster) return state.activeCluster;
            if (state.level === 'sub' && state.activeSub) return state.activeSub;
            return null;
          }
          const isGalaxyObj = (o) => o && o.centerPos !== undefined;
          // 一个节点相对当前容器的关系：in（在容器内，d = 相对深度）/ self / anc（祖先）/ side（同星系的旁支）/ out（别的星系）/ none（无容器）
          function tierInfo(kind, ref) {
            const act = activeContainer();
            const depth = kind === 'g' ? 0 : (kind === 's' ? ref.depth : ref.subCluster.depth + 1);
            if (!act) return { rel: 'none', d: depth };
            const gal = kind === 'g' ? ref : ref.cluster;
            if (isGalaxyObj(act)) {
              if (gal !== act) return { rel: 'out', d: depth };
              return { rel: depth === 0 ? 'self' : 'in', d: depth };
            }
            if (gal !== act.cluster) return { rel: 'out', d: depth };
            if (kind === 'g') return { rel: 'anc', d: -act.depth };
            const chain = ref.chainSubs;
            if (chain.includes(act)) return { rel: (kind === 's' && ref === act) ? 'self' : 'in', d: depth - act.depth };
            if (kind === 's' && act.chainSubs.includes(ref)) return { rel: 'anc', d: depth - act.depth };
            return { rel: 'side', d: depth };
          }
          // 占位点云与节点的“显示权重”：当前一级为主体，下一级缩略，更深的更淡，祖先与旁支被压暗
          function nodeWeight(kind, ref) {
            if (state.queryIds.length) return kind === 'y' ? (state.queryIds.includes(ref.id) ? 0.9 : 0.08) : (kind === 'g' ? 0.12 : 0.10);
            if (state.focus) {
              // 球心星座聚焦：背景星系保留微弱深空轮廓，被聚焦的真实恒星保持高亮并飞入星座队列
              if (kind === 'g') return 0.12;
              if (kind === 's') return 0.05;
              return state.focus.sysSet.has(ref) ? (state.focus.core.has(ref) ? 0.95 : 0.65) : 0.04;
            }
            if (state.level === 'system' || state.level === 'planet') return kind === 'y' ? (ref === state.activeSystem ? 0.8 : 0.08) : 0.10;
            const ti = tierInfo(kind, ref);
            // L1：只有顶层星团是主体，第二层缩略，更深层完全忽略
            if (ti.rel === 'none') {
              if (kind === 'g') return 1.0;
              if (kind === 's') return ref.depth === 1 ? 0.95 : (ref.depth === 2 ? 0.35 : 0.0);
              return ref.subCluster.depth === 1 ? 0.45 : (ref.subCluster.depth === 2 ? 0.18 : 0.0);
            }
            if (ti.rel === 'out') return kind === 'g' ? 0.10 : (kind === 's' ? 0.08 : 0.06);
            // 进入星系后，星系自身的旋臂作为暗背景保留，让星团“长在旋臂上”
            if (ti.rel === 'self') return kind === 'g' ? 0.40 : 0.28;
            if (ti.rel === 'anc') return kind === 'g' ? 0.10 : 0.12;
            if (ti.rel === 'side') return kind === 'y' ? 0.22 : 0.25;
            // 容器内：直接子级为主体，下一级缩略，再深一层起完全忽略（不画点、不画恒星）
            return ti.d <= 1 ? 1.0 : (ti.d === 2 ? (isGalaxyObj(activeContainer()) ? 0.62 : 0.45) : 0.0);
          }
          // 相对父级的展开系数：容器的直接子级散开成主体，下一级紧凑缩略，更深更紧
          function offsetMult(kind, ref) {
            const act = activeContainer();
            const ti = tierInfo(kind, ref);
            if (ti.rel === 'in') {
              if (ti.d === 1) {
                if (isGalaxyObj(act)) return 1.0;
                return kind === 's' ? (SUB_K * 1.25) : SUB_K;
              }
              // 在星系层看星团：成员恒星与子星团散在星团核心周围，读得出“核心 + 成员”的结构，而不是一团
              if (ti.d === 2) return isGalaxyObj(act) ? 0.85 : COMPACT_K;
              return 0.36;
            }
            if (ti.rel === 'anc') return 0.72;
            if (ti.rel === 'side') return 0.85;
            if (kind === 'y') return ref.isBlackhole ? 1.0 : COMPACT_K;
            if (kind === 's' && !act && ref.parent) return 0.58;
            return 1.0;
          }
          // 点击某个节点时，应该进入“当前容器的哪个直接子级”
          function childOfActive(kind, ref) {
            const act = activeContainer();
            const actDepth = !act ? 0 : (isGalaxyObj(act) ? 0 : act.depth);
            const chain = kind === 's' ? ref.chainSubs : ref.subCluster.chainSubs;
            const ti = tierInfo(kind, ref);
            if (ti.rel === 'in') {
              if (kind === 'y' && ref.subCluster.depth === actDepth) return { type: 'y', node: ref };
              return { type: 's', node: chain[actDepth] };
            }
            return { type: 's', node: kind === 's' ? ref : ref.subCluster };
          }

          function syncFleetState() {
            const cnt = state.activeAgentCount;
            aiShips.forEach((ship, idx) => {
              ship.active = idx < cnt;
              ship.group.visible = ship.active;
              ship.beamArc.visible = ship.active;

              // 写冲突模式：若至少 2 艘飞船在线，2 号船改道汇入 sys-checkout 并亮红
              const isConflictShip = state.writeConflict && idx === 1 && cnt >= 2;
              ship.targetSys = isConflictShip ? systemById.get('sys-checkout') : ship.defaultTargetSys;
              const col = isConflictShip ? RED_COLOR : ship.baseColor;
              ship.hullMat.emissive.copy(col);
              ship.cockpitMat.color.copy(col);
              ship.haloRingMat.color.copy(col);
              ship.engineMats.forEach((m) => m.color.copy(col));
              ship.beamArc.material.uniforms.uColor.value.copy(col);
            });

            const countEl = document.getElementById('agent-count-val');
            if (countEl) countEl.textContent = `${cnt} 艘`;
          }
          syncFleetState();

          function recomputeTargets() {
            const hasQuery = state.queryIds.length > 0;
            const isL2 = !hasQuery && (state.level === 'cluster' || state.level === 'sub') && state.activeCluster;
            const isL3orL4 = !hasQuery && (state.level === 'system' || state.level === 'planet') && state.activeSystem;
            const isSubLv = !hasQuery && state.level === 'sub' && state.activeSub;

            let qCenter = null;
            let qRight = null;
            let qUp = null;
            if (hasQuery) {
              qCenter = new THREE.Vector3();
              state.queryIds.forEach((id) => {
                const s = systemById.get(id);
                if (s) qCenter.add(s.homeUnit);
              });
              if (qCenter.lengthSq() < 0.001) qCenter.copy(camera.position).normalize();
              qCenter.normalize();

              const ref = Math.abs(qCenter.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UP;
              qRight = new THREE.Vector3().crossVectors(ref, qCenter).normalize();
              qUp = new THREE.Vector3().crossVectors(qCenter, qRight).normalize();

              flyCameraTo(qCenter, 30.5);
            }

            // 1) 更新 7 大椭圆星系目标位（仅 L2 触发邻域退让；进入 L3 后其余星团立刻恢复原位）
            clusters.forEach((c) => {
              if (isL2 && c !== state.activeCluster) {
                const C = state.activeCluster.homeUnit;
                const dot = THREE.MathUtils.clamp(c.homeUnit.dot(C), -1, 1);
                const ang = Math.acos(dot);
                if (ang > 0.001 && ang < 1.75) {
                  const tan = c.homeUnit.clone().addScaledVector(C, -dot).normalize();
                  const pushed = Math.min(ang + (1.75 - ang) * 0.28, Math.PI - 0.12);
                  c.targetUnit.copy(C).multiplyScalar(Math.cos(pushed)).addScaledVector(tan, Math.sin(pushed)).normalize();
                } else {
                  c.targetUnit.copy(c.homeUnit);
                }
              } else {
                c.targetUnit.copy(c.homeUnit);
              }
            });

            // 2) 更新 19 个星团位置
            subClusters.forEach((sc) => {
              if (isL2 && sc.cluster === state.activeCluster) {
                const parT = sc.parent ? sc.parent.targetPos : sc.cluster.centerPos;
                const parH = sc.parent ? sc.parent.homePos : sc.cluster.centerPos;
                sc.targetPos.copy(parT).addScaledVector(tmpV.copy(sc.homePos).sub(parH), GAL_L2 * offsetMult('s', sc));
              } else if (isL2) {
                const C = state.activeCluster.homeUnit;
                const dot = THREE.MathUtils.clamp(sc.homeUnit.dot(C), -1, 1);
                const ang = Math.acos(dot);
                if (ang < 0.0005) {
                  sc.targetPos.copy(sc.homePos);
                } else {
                  const tan = sc.homeUnit.clone().addScaledVector(C, -dot).normalize();
                  let newAng = ang;
                  if (sc.cluster === state.activeCluster) {
                    newAng = Math.min(ang * 1.65, 0.72);
                  } else if (ang < 1.72) {
                    newAng = Math.min(ang + (1.72 - ang) * 0.28, Math.PI - 0.12);
                  }
                  const unit = C.clone().multiplyScalar(Math.cos(newAng)).addScaledVector(tan, Math.sin(newAng)).normalize();
                  sc.targetPos.copy(unit.multiplyScalar(sc.homePos.length()));
                }
              } else if (sc.parent) {
                sc.targetPos.copy(sc.parent.targetPos).addScaledVector(tmpV.copy(sc.homePos).sub(sc.parent.homePos), offsetMult('s', sc));
              } else {
                sc.targetPos.copy(sc.homePos);
              }
            });

            // 3) 更新 37 个恒星系目标位置
            systems.forEach((sys) => {
              const qIdx = state.queryIds.indexOf(sys.id);
              if (hasQuery && qIdx !== -1) {
                // 查询前景弹性重排：浮离球壳并排成从左至右的有序弧列
                const n = state.queryIds.length;
                const t = n === 1 ? 0 : (qIdx / (n - 1)) * 2 - 1;
                const span = Math.min(0.46, 0.138 * (n - 1));
                const theta = t * span;
                const arcUp = (Math.cos(t * Math.PI * 0.5) - 0.52) * 0.10;
                const dir = qCenter.clone().multiplyScalar(Math.cos(theta))
                  .addScaledVector(qRight, Math.sin(theta))
                  .addScaledVector(qUp, arcUp)
                  .normalize();
                sys.targetPos.copy(dir.multiplyScalar(R0 + 1.65));
              } else if (isL2 && sys.cluster === state.activeCluster) {
                // 当前星系内：星团为主体，恒星只是紧凑缩略；进入某个星团后，该星团的恒星散开成主体
                const par = sys.subCluster;
                sys.targetPos.copy(par.targetPos)
                  .addScaledVector(tmpV.copy(sys.homePos).sub(par.homePos), GAL_L2 * offsetMult('y', sys));
              } else if (isL2) {
                const C = state.activeCluster.homeUnit;
                const U = sys.homeUnit;
                const dot = THREE.MathUtils.clamp(U.dot(C), -1, 1);
                const ang = Math.acos(dot);
                if (ang < 0.0005) {
                  sys.targetPos.copy(sys.homePos);
                } else {
                  const tan = U.clone().addScaledVector(C, -dot).normalize();
                  let newAng = ang;
                  if (sys.cluster === state.activeCluster) {
                    newAng = Math.min(ang * 1.72, 0.78);
                  } else if (ang < 1.72) {
                    newAng = Math.min(ang + (1.72 - ang) * 0.28, Math.PI - 0.12);
                  }
                  const unit = C.clone().multiplyScalar(Math.cos(newAng)).addScaledVector(tan, Math.sin(newAng)).normalize();
                  sys.targetPos.copy(unit.multiplyScalar(sys.homeRadial));
                }
              } else if (isL3orL4 && state.activeSystem === sys) {
                // L3/L4 聚焦恒星系微微向观察者抬升，营造干净的独立观察视窗
                sys.targetPos.copy(sys.homeUnit).multiplyScalar(R0 + 1.15);
              } else {
                // L1 全览或 L4 中非聚焦恒星：恒星紧凑地缩在所属星团里（缩略）
                const par = sys.subCluster;
                sys.targetPos.copy(par.targetPos).addScaledVector(tmpV.copy(sys.homePos).sub(par.homePos), offsetMult('y', sys));
              }
            });

            if (state.focus) {
              layoutFocus();
              rebuildFocusArcs();
            } else if (hasQuery) {
              rebuildQueryArcs(state.queryIds.map((id) => systemById.get(id)).filter(Boolean));
            } else {
              rebuildQueryArcs([]);
            }

            updateHUD();
          }

          // =====================================================================
          // 聚焦模式（类 Archify 搜索 / 查询）
          // 区域：从球心看，是镜头正前方一个 60° 视场角的圆锥与球面相交的那块；区域内用“球心视角”的切平面坐标
          //       (x, y) 排布（gnomonic 投影：切平面上的直线在球面上是大圆），镜头自动拉远/拉近到区域刚好铺满可见屏幕。
          // 展开：
          //   · relation（给了文件 / 恒星）：命中恒星为主体，补一跳依赖邻居；横向按依赖层（左 = 调用方，右 = 被依赖），
          //     纵向按星系分泳道，泳道头是缩小的星系；星团是恒星身后的淡容器；连线全部来自真实 import（starLinks）
          //   · structure（给了星团 / 星系）：星系分列 → 星团嵌套成框 → 恒星在框内成网格
          // 其余全部压暗。只改节点目标位与旋转（每帧写节点纹理），点云不重建。
          // =====================================================================
          const FOCUS = { lift: 0.7, halfCone: Math.PI / 6, maxCore: 28, maxNear: 14, maxEdges: 70 };
          const STAR_LINKS = activeDatasetMode === 'live' && PAYLOAD && PAYLOAD.liveDataset && Array.isArray(PAYLOAD.liveDataset.starLinks)
            ? PAYLOAD.liveDataset.starLinks : [];
          const focusDir = (f, x, y, out) => (out || new THREE.Vector3()).copy(f.C).addScaledVector(f.R, x).addScaledVector(f.U, y).normalize();
          const focusPos = (f, x, y, out, dr) => focusDir(f, x, y, out).multiplyScalar(R0 + FOCUS.lift + (dr || 0));
          const escHtml = (t) => String(t == null ? '' : t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

          // 屏幕上没被面板 / 抽屉挡住的那块（ndc）
          function focusScreenRect(drawerOpen) {
            const W = window.innerWidth, H = window.innerHeight;
            const boxOf = (id) => {
              const el = document.getElementById(id);
              if (!el || getComputedStyle(el).display === 'none') return null;
              const r = el.getBoundingClientRect();
              return r.width > 0 && r.height > 0 ? r : null;
            };
            let xL = 24, xR = W - 24;
            ['top-left-panel', 'bottom-left-panel'].forEach((id) => {
              const r = boxOf(id);
              if (r && r.left < W * 0.4) xL = Math.max(xL, r.right + 24);
            });
            if (drawerOpen) xR = Math.min(xR, W - Math.min(354, W - 24) - 40);
            if (xR - xL < W * 0.35) { xL = 24; xR = W - 24; }
            const yT = 58, yB = H - 50;
            return { x0: xL / W * 2 - 1, x1: xR / W * 2 - 1, y0: 1 - yB / H * 2, y1: 1 - yT / H * 2, aspect: (xR - xL) / (yB - yT) };
          }

          // 环绕相机（world-up = Y）在给定方向上的最终朝向
          function orbitBasis(dir) {
            const phi = THREE.MathUtils.clamp(Math.acos(THREE.MathUtils.clamp(dir.y, -0.97, 0.97)), 0.22, Math.PI - 0.22);
            const theta = Math.atan2(dir.x, dir.z);
            const Ccam = new THREE.Vector3(Math.sin(phi) * Math.sin(theta), Math.cos(phi), Math.sin(phi) * Math.cos(theta));
            const fwd = Ccam.clone().negate();
            const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
            const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
            return { Ccam, fwd, right, up };
          }

          // 球心视角下的聚焦投影：相机站在 (0,0,0) 沿当前视线向外看，60° 星座天穹精准落在左侧面板之外的可见区
          function fitFocusView(f, rect) {
            const sinP = Math.sin(orbit.targetPhi);
            const fwd = new THREE.Vector3(
              -sinP * Math.sin(orbit.targetTheta),
              -Math.cos(orbit.targetPhi),
              -sinP * Math.cos(orbit.targetTheta)
            ).normalize();
            const right = new THREE.Vector3().crossVectors(fwd, UP).normalize();
            const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
            const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
            const tanH = tanV * camera.aspect;
            const cx = (rect.x0 + rect.x1) * 0.5;
            const cy = (rect.y0 + rect.y1) * 0.5;
            const C = fwd.clone().addScaledVector(right, cx * tanH).addScaledVector(up, cy * tanV).normalize();
            const R = right.clone().projectOnPlane(C).normalize();
            const U = new THREE.Vector3().crossVectors(R, C).normalize();
            const halfW = Math.min(Math.tan(FOCUS.halfCone), (rect.x1 - rect.x0) * 0.5 * tanH * 0.86);
            const halfH = Math.min(Math.tan(FOCUS.halfCone) * 0.84, (rect.y1 - rect.y0) * 0.5 * tanV * 0.84);
            return { D: 0.01, C, R, U, Ccam: fwd.clone().negate(), halfW, halfH };
          }

          function resolveFocusSpec(spec) {
            const norm = (x) => String(x || '').trim().toLowerCase();
            const core = new Set(), subs = new Set(), gals = new Set();
            const keys = [].concat(spec.systems || [], spec.files || [], spec.ids || []);
            keys.forEach((key) => {
              if (key && typeof key === 'object') { if (systems.includes(key)) core.add(key); return; }
              const k = norm(key);
              if (!k) return;
              const direct = systemById.get(key);
              if (direct) { core.add(direct); return; }
              const pathHit = (p) => { const x = norm(p); return x && (x === k || x.endsWith('/' + k) || k.endsWith('/' + x)); };
              systems.forEach((s) => {
                if (norm(s.name) === k || pathHit(s.star) || (Array.isArray(s.companionFiles) && s.companionFiles.some(pathHit))) core.add(s);
              });
            });
            [].concat(spec.clusters || []).forEach((key) => {
              const sc = subClusterById.get(key) || subClusters.find((x) => norm(x.name) === norm(key));
              if (sc) subs.add(sc);
            });
            [].concat(spec.galaxies || []).forEach((key) => {
              const c = clusters.find((x) => x.id === key || norm(x.name) === norm(key));
              if (c) gals.add(c);
            });
            return { core, subs, gals };
          }

          const sysOrder = new Map();
          systems.forEach((s, i) => sysOrder.set(s, i));
          const subOrder = new Map();
          subClusters.forEach((sc, i) => subOrder.set(sc, i));

          // ---------- relation：泳道（星系）× 依赖层 ----------
          function buildRelationFocus(f, spec, sel) {
            const core = [...sel.core].sort((a, b) => sysOrder.get(a) - sysOrder.get(b)).slice(0, FOCUS.maxCore);
            const coreSet = new Set(core);
            const nearScore = new Map();
            if (f.expand) STAR_LINKS.forEach(([a, b, w]) => {
              const A = systemById.get(a), B = systemById.get(b);
              if (!A || !B) return;
              if (coreSet.has(A) && !coreSet.has(B)) nearScore.set(B, (nearScore.get(B) || 0) + (w || 1));
              else if (coreSet.has(B) && !coreSet.has(A)) nearScore.set(A, (nearScore.get(A) || 0) + (w || 1));
            });
            const near = [...nearScore.entries()].sort((x, y) => y[1] - x[1])
              .slice(0, Math.max(4, Math.min(FOCUS.maxNear, 32 - core.length))).map((e) => e[0]);
            const nodes = [...core, ...near];
            const set = new Set(nodes);
            nodes.forEach((s) => { s.focusRole = coreSet.has(s) ? 'core' : 'near'; });

            const edges = [];
            const seen = new Set();
            const addE = (A, B, w, kind) => {
              if (!A || !B || A === B || !set.has(A) || !set.has(B)) return;
              const k = A.id + '>' + B.id;
              if (seen.has(k)) return;
              seen.add(k);
              edges.push({ a: A, b: B, w: w || 1, kind: kind || 'import' });
            };
            STAR_LINKS.forEach(([a, b, w]) => addE(systemById.get(a), systemById.get(b), w));
            (spec.links || []).forEach(([a, b, w]) => addE(systemById.get(a), systemById.get(b), w || 1, 'given'));
            // 预设链路：按给定顺序补成链（两颗星之间已有真实关系的不重复画）
            if (spec.chain) for (let i = 0; i + 1 < core.length; i++) {
              if (!seen.has(core[i].id + '>' + core[i + 1].id) && !seen.has(core[i + 1].id + '>' + core[i].id)) addE(core[i], core[i + 1], 1, 'chain');
            }

            // 分层：DFS 去环（回边标成环），再按最长路径分层；from 依赖 to → from 在左
            const n = nodes.length;
            const idx = new Map(nodes.map((x, i) => [x, i]));
            const outs = nodes.map(() => []);
            edges.forEach((e, ei) => outs[idx.get(e.a)].push([idx.get(e.b), ei]));
            const mark = new Array(n).fill(0);
            const dag = nodes.map(() => []);
            const dfs = (u) => {
              mark[u] = 1;
              outs[u].forEach(([v, ei]) => {
                if (mark[v] === 1) { edges[ei].back = true; return; }
                dag[u].push(v);
                if (mark[v] === 0) dfs(v);
              });
              mark[u] = 2;
            };
            nodes.forEach((_, i) => { if (mark[i] === 0) dfs(i); });
            const indeg = new Array(n).fill(0);
            dag.forEach((l) => l.forEach((v) => { indeg[v]++; }));
            const layer = new Array(n).fill(0);
            const q = [];
            indeg.forEach((d, i) => { if (d === 0) q.push(i); });
            while (q.length) {
              const u = q.shift();
              dag[u].forEach((v) => { layer[v] = Math.max(layer[v], layer[u] + 1); if (--indeg[v] === 0) q.push(v); });
            }
            const linked = new Array(n).fill(false);
            edges.forEach((e) => { linked[idx.get(e.a)] = true; linked[idx.get(e.b)] = true; });
            let L = Math.max(1, ...layer.map((l, i) => (linked[i] ? l + 1 : 1)));
            if (!linked.some(Boolean)) {
              // 完全没有关系（如纯检索结果）：按长宽比铺成网格
              L = Math.max(1, Math.min(n, Math.round(Math.sqrt(n * f.halfW / f.halfH * 0.8))));
              nodes.forEach((_, i) => { layer[i] = i % L; });
            } else {
              const mid = Math.floor((L - 1) / 2);
              nodes.forEach((_, i) => { if (!linked[i]) layer[i] = mid; });
            }
            if (L > 8) { nodes.forEach((_, i) => { layer[i] = Math.round(layer[i] * 7 / (L - 1)); }); L = 8; }

            // 泳道：一个星系一条，保持它们原本的上下顺序
            const gals = [...new Set(nodes.map((s) => s.cluster))].sort((a, b) => b.homeUnit.dot(f.U) - a.homeUnit.dot(f.U));
            const lanes = gals.map((g) => {
              const cells = Array.from({ length: L }, () => []);
              nodes.forEach((s, i) => { if (s.cluster === g) cells[layer[i]].push(s); });
              return { g, cells, rows: Math.max(1, ...cells.map((c) => c.length)) };
            });
            const W2 = 2 * f.halfW, H2 = 2 * f.halfH;
            const gutter = W2 * (lanes.length > 1 ? 0.15 : 0.11);
            const x0 = -f.halfW + gutter;
            const colW = (W2 - gutter) / L;
            const lanePad = 0.75;
            const totRows = lanes.reduce((acc, l) => acc + l.rows + lanePad, 0);
            const rowH = Math.min((H2 * 0.92) / totRows, colW * 0.55);
            let yCur = rowH * totRows / 2;
            const xy = new Map();
            f.labels = [];
            lanes.forEach((lane) => {
              const laneH = rowH * (lane.rows + lanePad);
              const yMid = yCur - laneH / 2;
              lane.cells.forEach((cell, k) => {
                // 同一格内：先按前驱的平均高度（减少交叉），再按星团聚在一起
                const bary = (s) => {
                  const ys = edges.filter((e) => e.b === s && xy.has(e.a)).map((e) => xy.get(e.a)[1]);
                  return ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : yMid;
                };
                cell.sort((a, b) => (bary(b) - bary(a)) || (subOrder.get(a.subCluster) - subOrder.get(b.subCluster)) || (sysOrder.get(a) - sysOrder.get(b)));
                cell.forEach((s, j) => {
                  const stagger = (cell.length > 1 ? ((j % 2) - 0.5) * colW * 0.10 : 0);
                  xy.set(s, [x0 + (k + 0.5) * colW + stagger, yMid + ((cell.length - 1) / 2 - j) * rowH]);
                });
              });
              lane.yMid = yMid;
              lane.h = laneH;
              yCur -= laneH;
            });

            const Rs = R0 + FOCUS.lift;
            const targets = new Map();
            nodes.forEach((s) => targets.set(s, focusPos(f, xy.get(s)[0], xy.get(s)[1])));
            const subsUsed = new Map();
            nodes.forEach((s) => { if (!subsUsed.has(s.subCluster)) subsUsed.set(s.subCluster, []); subsUsed.get(s.subCluster).push(xy.get(s)); });

            // 星座引导线：左侧泳道分隔线 + 依赖层竖向刻度经线
            f.guides = [];
            const topY = rowH * totRows / 2;
            const botY = -topY;
            let yLine = topY;
            lanes.forEach((lane, li) => {
              const g = lane.g;
              const gx = -f.halfW + gutter * 0.36;
              const nCore = nodes.filter((s) => s.cluster === g && s.focusRole === 'core').length;
              f.labels.push({
                x: gx, y: lane.yMid, prio: 95, w: 46 + g.name.length * 12, h: 22,
                cls: 'space-label cluster-tag',
                html: `<span class="dot-swatch" style="background:${g.color}"></span><span>${escHtml(g.name)}</span><span style="opacity:.55;margin-left:6px">${nCore}</span>`
              });
              if (li > 0) {
                f.guides.push({ type: 'line', x0: -f.halfW, y0: yLine, x1: f.halfW, y1: yLine, color: '#64748b', op: 0.16 });
              }
              yLine -= lane.h;
            });
            for (let k = 0; k < L; k++) {
              const cx = x0 + (k + 0.5) * colW;
              f.guides.push({ type: 'line', x0: cx, y0: botY - rowH * 0.15, x1: cx, y1: topY + rowH * 0.15, color: '#38bdf8', op: 0.10 });
              if (L > 1) {
                const tag = k === 0 ? '调用入口' : (k === L - 1 ? '底层依赖 →' : `第 ${k + 1} 层`);
                f.labels.push({
                  x: cx, y: topY + rowH * 0.32, prio: 52, w: 86, h: 18,
                  cls: 'space-label',
                  html: `<span style="opacity:.58;font-size:10px;letter-spacing:.04em">${tag}</span>`
                });
              }
            }

            edges.sort((a, b) => (b.kind === 'chain') - (a.kind === 'chain') || b.w - a.w);
            const finalEdges = edges.slice(0, FOCUS.maxEdges);
            const inOut = new Map();
            nodes.forEach((s) => inOut.set(s, { up: 0, down: 0, cycle: false }));
            finalEdges.forEach((e) => {
              inOut.get(e.a).down++;
              inOut.get(e.b).up++;
              if (e.back) { inOut.get(e.a).cycle = true; inOut.get(e.b).cycle = true; }
            });
            Object.assign(f, {
              sysSet: set, core: coreSet, subSet: new Set(subsUsed.keys()), galSet: new Set(gals),
              edges: finalEdges, targets, xy, inOut, layers: L,
              wG: 0.40, wS: 0.42
            });
          }

          // ---------- structure：星系分列 → 星团嵌套成框 → 恒星网格 ----------
          function buildStructureFocus(f, spec, sel) {
            // 根容器：给定的星团（祖先也被给定的不重复算）+ 给定星系的顶层星团
            const roots = new Set(sel.subs);
            sel.gals.forEach((g) => g.topSubs.forEach((sc) => roots.add(sc)));
            [...roots].forEach((sc) => { if (sc.chainSubs.some((a) => a !== sc && roots.has(a))) roots.delete(sc); });
            const gals = [...new Set([...roots].map((sc) => sc.cluster))].sort((a, b) => a.homeUnit.dot(f.R) - b.homeUnit.dot(f.R));
            const rootsOf = new Map(gals.map((g) => [g, [...roots].filter((sc) => sc.cluster === g).sort((a, b) => subOrder.get(a) - subOrder.get(b))]));
            const weightOf = (sc) => Math.max(1, sc.allSystems.length);
            const wts = gals.map((g) => Math.sqrt(rootsOf.get(g).reduce((a, sc) => a + weightOf(sc), 0)) + 1.2);
            const tot = wts.reduce((a, b) => a + b, 0);
            const W2 = 2 * f.halfW, H2 = 2 * f.halfH;
            const gap = gals.length > 1 ? W2 * 0.025 : 0;
            const usable = W2 - gap * (gals.length - 1);
            const headH = H2 * 0.13;
            const Rs = R0 + FOCUS.lift;
            const targets = new Map(), sysSet = new Set(), subSet = new Set(), xy = new Map();
            f.labels = [];
            f.guides = [];
            const placeStars = (list, bx0, by0, bx1, by1) => {
              const n = list.length;
              if (!n) return;
              const w = bx1 - bx0, h = by1 - by0;
              const cols = Math.max(1, Math.min(n, Math.round(Math.sqrt(n * w / h))));
              const rows = Math.ceil(n / cols);
              const cw = w / cols, ch = h / rows;
              list.forEach((s, k) => {
                const r = Math.floor(k / cols), inRow = r === rows - 1 ? n - r * cols : cols;
                const x = (bx0 + bx1) / 2 + ((k % cols) - (inRow - 1) / 2) * cw;
                const y = by1 - (r + 0.5) * ch;
                xy.set(s, [x, y]);
                targets.set(s, focusPos(f, x, y));
                sysSet.add(s);
                s.focusRole = 'core';
              });
            };
            const placeBox = (sc, bx0, by0, bx1, by1, depth) => {
              subSet.add(sc);
              const w = bx1 - bx0, h = by1 - by0;
              const cxm = (bx0 + bx1) / 2, cym = (by0 + by1) / 2;
              f.guides.push({ type: 'rect', x0: bx0, y0: by0, x1: bx1, y1: by1, color: sc.cluster.color, op: depth === 0 ? 0.30 : 0.18 });
              f.labels.push({
                x: cxm, y: by1 - h * 0.02, prio: 88 - depth * 8, w: 40 + sc.name.length * 11, h: 20, cls: 'space-label',
                html: `<span class="dot-swatch" style="background:${sc.cluster.color}"></span><span>${escHtml(sc.name)}</span><span style="opacity:.55;margin-left:4px">${sc.fileCount || sc.allSystems.length}</span>`
              });
              const inner = [bx0 + w * 0.06, by0 + h * 0.06, bx1 - w * 0.06, by1 - h * 0.16];
              const kids = depth < 2 ? sc.children.slice().sort((a, b) => subOrder.get(a) - subOrder.get(b)) : [];
              const stars = depth < 2 ? sc.directSystems : sc.allSystems;
              if (!kids.length) { placeStars(stars, ...inner); return; }
              // 直属恒星占上面一条，子星团并排在下面（各自再递归成框）
              const starFrac = stars.length ? THREE.MathUtils.clamp(stars.length / (stars.length + kids.reduce((a, k) => a + weightOf(k), 0)), 0.22, 0.45) : 0;
              const ySplit = inner[3] - (inner[3] - inner[1]) * starFrac;
              placeStars(stars, inner[0], ySplit, inner[2], inner[3]);
              const kw = kids.map((k) => Math.sqrt(weightOf(k)) + 0.5), kt = kw.reduce((a, b) => a + b, 0);
              let kx = inner[0];
              kids.forEach((k, i) => {
                const ww = (inner[2] - inner[0]) * kw[i] / kt;
                placeBox(k, kx + ww * 0.03, inner[1], kx + ww * 0.97, ySplit, depth + 1);
                kx += ww;
              });
            };
            let x = -f.halfW;
            gals.forEach((g, gi) => {
              const w = usable * wts[gi] / tot;
              const xMid = x + w / 2;
              const list = rootsOf.get(g);
              // 星系头：顶部边框与标题
              f.guides.push({ type: 'rect', x0: x, y0: -f.halfH, x1: x + w, y1: f.halfH - headH * 0.35, color: g.color, op: 0.22 });
              f.labels.push({
                x: xMid, y: f.halfH - headH * 0.12, prio: 97, w: 46 + g.name.length * 12, h: 22, cls: 'space-label cluster-tag',
                html: `<span class="dot-swatch" style="background:${g.color}"></span><span>${escHtml(g.name)}</span><span style="opacity:.55;margin-left:6px">${list.length} 星团</span>`
              });
              // 根星团：在本列内按权重成网格
              const top = f.halfH - headH, bot = -f.halfH;
              const n = list.length;
              const cols = Math.max(1, Math.min(n, Math.round(Math.sqrt(n * w / (top - bot)))));
              const rows = Math.ceil(n / cols);
              const ch = (top - bot) / rows;
              for (let r = 0; r < rows; r++) {
                const row = list.slice(r * cols, (r + 1) * cols);
                const rw = row.map((sc) => Math.sqrt(weightOf(sc)) + 0.6), rt = rw.reduce((a, b) => a + b, 0);
                let rx = x;
                row.forEach((sc, i) => {
                  const ww = w * rw[i] / rt;
                  placeBox(sc, rx + ww * 0.02, top - (r + 1) * ch + ch * 0.02, rx + ww * 0.98, top - r * ch - ch * 0.02, 0);
                  rx += ww;
                });
              }
              x += w + gap;
            });
            const edges = [];
            STAR_LINKS.forEach(([a, b, w]) => {
              const A = systemById.get(a), B = systemById.get(b);
              if (A && B && sysSet.has(A) && sysSet.has(B)) edges.push({ a: A, b: B, w: w || 1, kind: 'import' });
            });
            edges.sort((p, q) => q.w - p.w);
            const finalEdges = edges.slice(0, 36);
            const inOut = new Map();
            sysSet.forEach((s) => inOut.set(s, { up: 0, down: 0, cycle: false }));
            finalEdges.forEach((e) => { inOut.get(e.a).down++; inOut.get(e.b).up++; });
            Object.assign(f, {
              sysSet, core: sysSet, subSet, galSet: new Set(gals), edges: finalEdges, targets, xy, inOut, layers: 0,
              wG: 0.32, wS: 0.45
            });
          }

          // 让真实的命中恒星与一跳邻居从各自星系平滑飞入星座位置（背景星系留在深空原位）
          function layoutFocus() {
            const f = state.focus;
            f.targets.forEach((v, node) => {
              if (node.targetPos) node.targetPos.copy(v);
            });
          }

          function rebuildFocusArcs() {
            rebuildQueryArcs([]);
            clearConstellation();
            const f = state.focus;
            if (!f) return;

            const addDomeLine = (pts, color, opacity) => {
              const geo = new THREE.BufferGeometry().setFromPoints(pts);
              const mat = new THREE.LineBasicMaterial({
                color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending
              });
              const line = new THREE.Line(geo, mat);
              constellationGroup.add(line);
              return line;
            };

            // 1) 星座参考线 / 嵌套边界框（受“▣ 容器”开关控制）
            if (f.context && Array.isArray(f.guides)) {
              const sampleSeg = (x0, y0, x1, y1, segs) => {
                const pts = [];
                for (let i = 0; i <= segs; i++) {
                  const u = i / segs;
                  pts.push(focusPos(f, x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, null, 0.08));
                }
                return pts;
              };
              f.guides.forEach((g) => {
                if (g.type === 'line') {
                  addDomeLine(sampleSeg(g.x0, g.y0, g.x1, g.y1, 14), g.color, g.op);
                } else if (g.type === 'rect') {
                  const pts = [
                    ...sampleSeg(g.x0, g.y0, g.x1, g.y0, 8),
                    ...sampleSeg(g.x1, g.y0, g.x1, g.y1, 8).slice(1),
                    ...sampleSeg(g.x1, g.y1, g.x0, g.y1, 8).slice(1),
                    ...sampleSeg(g.x0, g.y1, g.x0, g.y0, 8).slice(1),
                  ];
                  addDomeLine(pts, g.color, g.op);
                }
              });
            }

            // 2) 星座星环与拾取球（局部坐标建环，每帧实时跟随真实恒星 sys.currentPos 飞行）
            const pickGeo = new THREE.SphereGeometry(0.45, 10, 10);
            const pickMat = new THREE.MeshBasicMaterial({ visible: false });
            f.sysSet.forEach((s) => {
              const isCore = f.core.has(s);
              const info = (f.inOut && f.inOut.get(s)) || { up: 0, down: 0, cycle: false };
              const col = new THREE.Color(s.cluster.color);
              const ringR = isCore ? 0.30 : 0.17;
              const ringPts = [];
              const seg = 28;
              for (let i = 0; i <= seg; i++) {
                const a = (i / seg) * Math.PI * 2;
                ringPts.push(new THREE.Vector3(Math.cos(a) * ringR, 0, Math.sin(a) * ringR));
              }
              const ringColor = info.cycle ? '#f87171' : (isCore ? s.cluster.color : '#94a3b8');
              const ringBaseOp = info.cycle ? 0.82 : (isCore ? 0.56 : 0.24);
              const ringLine = addDomeLine(ringPts, ringColor, ringBaseOp);
              ringLine.position.copy(s.currentPos);

              const picker = new THREE.Mesh(pickGeo, pickMat);
              picker.position.copy(s.currentPos);
              picker.userData = { kind: 'constellation-star', ref: s };
              constellationGroup.add(picker);
              constellationState.pickables.push(picker);

              constellationState.nodes.push({
                sys: s, col, isCore, isCycle: info.cycle,
                ringLine, picker, ringBaseOp, ringColor: new THREE.Color(ringColor),
                deg: info.up + info.down
              });
            });

            // 3) 星座定向星轨连线 + 终点箭头（每帧动态跟随真实恒星飞行轨迹更新顶点）
            const maxW = Math.max(1, ...f.edges.map((e) => e.w));
            const SEGS = 22;
            f.edges.forEach((e, idx) => {
              const strong = f.core.has(e.a) && f.core.has(e.b);
              const k = Math.sqrt(e.w / maxW);
              const baseHex = e.back ? '#f87171' : (e.kind === 'chain' ? '#38bdf8' : (strong ? '#7dd3fc' : '#94a3b8'));
              const baseCol = new THREE.Color(baseHex);
              const baseOp = ((strong ? 0.52 : 0.24) + 0.34 * k) * (f.layout === 'structure' ? 0.65 : 1.0);

              const xyA = f.xy && f.xy.get(e.a);
              const xyB = f.xy && f.xy.get(e.b);
              const sameCol = xyA && xyB && Math.abs(xyB[0] - xyA[0]) < 0.04;
              const bowSign = e.back ? 0.20 : (sameCol ? 0.14 : 0.035 * (idx % 2 === 0 ? 1 : -1));

              const linePos = new Float32Array((SEGS + 1) * 3);
              const lineGeo = new THREE.BufferGeometry();
              lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
              const lineMat = new THREE.LineBasicMaterial({
                color: baseHex, transparent: true, opacity: baseOp, depthWrite: false, blending: THREE.AdditiveBlending
              });
              const line = new THREE.Line(lineGeo, lineMat);
              line.frustumCulled = false;
              constellationGroup.add(line);

              const arrowPos = new Float32Array(3 * 3);
              const arrowGeo = new THREE.BufferGeometry();
              arrowGeo.setAttribute('position', new THREE.BufferAttribute(arrowPos, 3));
              const arrowMat = new THREE.LineBasicMaterial({
                color: baseHex, transparent: true, opacity: Math.min(0.95, baseOp + 0.22), depthWrite: false, blending: THREE.AdditiveBlending
              });
              const arrow = new THREE.Line(arrowGeo, arrowMat);
              arrow.frustumCulled = false;
              constellationGroup.add(arrow);

              constellationState.edges.push({
                a: e.a, b: e.b, w: e.w, back: Boolean(e.back), strong, bowSign,
                segs: SEGS, line, arrow, baseCol, baseOp,
                phase: (idx * 0.37) % 1,
                speed: e.back ? 0.48 : (strong ? 0.36 + 0.14 * k : 0.24)
              });
            });
          }

          // 进入聚焦：spec = { label, systems|files|ids, clusters, galaxies, links: [[a, b, w]], layout: 'relation'|'structure',
          //                   expand: 一跳邻居, context: 显示星团/星系容器, chain: 按 systems 顺序补链, drawer: 打开 2D 抽屉 }
          function focusOn(spec) {
            if (!spec) { selectGalaxy(); return false; }
            const sel = resolveFocusSpec(spec);
            if (!sel.core.size && !sel.subs.size && !sel.gals.size) {
              showToast(`聚焦：没有匹配到 “${spec.label || '指定节点'}” 的相关模块`);
              return false;
            }
            clearFocusState();
            const layout = spec.layout === 'structure' || (!sel.core.size && spec.layout !== 'relation') ? 'structure' : 'relation';
            const drawerOpen = spec.drawer === true;
            const rect = focusScreenRect(drawerOpen);
            const a = THREE.MathUtils.clamp(rect.aspect, 0.9, 2.0);
            const tc = Math.tan(FOCUS.halfCone);
            const f = {
              spec, label: spec.label || '聚焦', layout,
              expand: spec.expand != null ? Boolean(spec.expand) : state.focusExpand,
              context: spec.context != null ? Boolean(spec.context) : state.focusContext,
              halfW: tc * a / Math.sqrt(1 + a * a), halfH: tc / Math.sqrt(1 + a * a),
              camDir: camera.position.clone().normalize(), labels: []
            };
            const view = fitFocusView(f, rect);
            Object.assign(f, { C: view.C, R: view.R, U: view.U, halfW: view.halfW, halfH: view.halfH });
            if (layout === 'relation') buildRelationFocus(f, spec, sel);
            else buildStructureFocus(f, spec, sel);
            state.level = 'galaxy';
            state.activeCluster = null;
            state.activeSub = null;
            state.activeSystem = null;
            state.activePlanet = null;
            state.queryIds = [];
            state.queryLabel = f.label;
            state.focus = f;
            // 平滑飞入球心，站在球心向外看真实恒星飞入星座队列
            orbit.targetInside = 1.0;
            recomputeTargets();
            if (drawerOpen) {
              const list = [...f.core];
              if (list.length) openArchifyDrawer(list[0], null, list);
            } else {
              closeDrawer();
            }
            return true;
          }
          function clearFocusState() {
            if (state.focus) state.focus.sysSet.forEach((s) => { s.focusRole = null; });
            state.focus = null;
            state.focusHover = null;
            orbit.targetInside = 0.0;
            clearConstellation();
            clusters.forEach((c) => { c.focusQuatT = null; });
          }

          function selectGalaxy() {
            clearFocusState();
            state.level = 'galaxy';
            state.activeCluster = null;
            state.activeSub = null;
            state.activeSystem = null;
            state.activePlanet = null;
            state.queryIds = [];
            state.queryLabel = '';
            closeDrawer();
            orbit.targetRadius = 38.0;
            recomputeTargets();
          }

          function selectCluster(cluster) {
            clearFocusState();
            state.level = 'cluster';
            state.activeCluster = cluster;
            state.activeSub = null;
            state.activeSystem = null;
            state.activePlanet = null;
            state.queryIds = [];
            state.queryLabel = '';
            closeDrawer();
            flyCameraTo(cluster.homeUnit, cluster.isGrand ? 28.5 : 25.5);
            recomputeTargets();
          }

          function selectSub(sc) {
            clearFocusState();
            state.level = 'sub';
            state.activeCluster = sc.cluster;
            state.activeSub = sc;
            state.activeSystem = null;
            state.activePlanet = null;
            state.queryIds = [];
            state.queryLabel = '';
            closeDrawer();
            recomputeTargets();
            flyCameraTo(sc.targetPos.clone().normalize(), 22.8 - Math.min(4.2, (sc.depth - 1) * 1.8));
          }

          function selectSystem(sys) {
            clearFocusState();
            state.level = 'system';
            state.activeCluster = sys.cluster;
            state.activeSub = sys.subCluster;
            state.activeSystem = sys;
            state.activePlanet = null;
            if (state.queryIds.length === 0) {
              recomputeTargets();
              flyCameraTo(sys.homeUnit, 20.6);
            } else {
              updateHUD();
            }
            openArchifyDrawer(sys, null, null);
          }

          function selectPlanet(planet) {
            clearFocusState();
            state.level = 'planet';
            state.activeCluster = planet.system.cluster;
            state.activeSystem = planet.system;
            state.activePlanet = planet;
            recomputeTargets();
            flyCameraTo(planet.system.homeUnit, 18.4);
            openArchifyDrawer(planet.system, planet, null);
          }

          function runQuery(keyOrText) {
            clearFocusState();
            let matched = [];
            let label = '';
            if (QUERY_PRESETS[keyOrText]) {
              matched = QUERY_PRESETS[keyOrText].ids;
              label = QUERY_PRESETS[keyOrText].label;
            } else {
              const q = (keyOrText || '').trim().toLowerCase();
              if (!q) return;
              matched = systems
                .filter((s) =>
                  s.name.toLowerCase().includes(q) ||
                  s.star.toLowerCase().includes(q) ||
                  s.cluster.name.toLowerCase().includes(q) ||
                  s.groupName.toLowerCase().includes(q) ||
                  s.planets.some((p) => p.toLowerCase().includes(q)) ||
                  s.skills.some((sk) => sk.toLowerCase().includes(q))
                )
                .slice(0, 5)
                .map((s) => s.id);
              label = `检索：${keyOrText}`;
            }

            if (matched.length === 0) {
              showToast(`未找到与 “${keyOrText}” 匹配的模块、文件或 Skill`);
              return;
            }
            if (state.focusMode) {
              focusOn({ label, systems: matched, chain: Boolean(QUERY_PRESETS[keyOrText]) });
              return;
            }

            state.level = 'galaxy';
            state.activeSub = null;
            state.queryIds = matched;
            state.queryLabel = label;
            state.activeCluster = null;
            state.activeSystem = null;
            state.activePlanet = null;
            recomputeTargets();
            openArchifyDrawer(
              systemById.get(matched[0]),
              null,
              matched.map((id) => systemById.get(id)).filter(Boolean)
            );
          }

          // =====================================================================
          // 4.7 右侧 Archify 2D 局部切片出口（3D 定方位 -> 2D 精读逻辑）
          // =====================================================================
          const drawer = document.getElementById('archify-drawer');
          const drawerTitle = document.getElementById('drawer-title');
          const drawerMeta = document.getElementById('drawer-meta');
          const drawerSvg = document.getElementById('archify-svg-wrap');
          const drawerList = document.getElementById('drawer-list');

          function closeDrawer() {
            drawer.classList.remove('open');
          }

          function openArchifyDrawer(sys, planet, queryChain) {
            if (!sys) return;
            drawer.classList.add('open');

            if (queryChain && queryChain.length > 1) {
              drawerTitle.textContent = 'Archify 2D 链路切片';
              drawerMeta.textContent = `${state.queryLabel} · 命中 ${queryChain.length} 个核心节点`;
              const h = 44 * queryChain.length + 12;
              const nodesSvg = queryChain.map((s, idx) => {
                const y = 10 + idx * 44;
                const stroke = s.isBlackhole ? '#ef4444' : s.cluster.color;
                const arrow = idx < queryChain.length - 1
                  ? `<line x1="150" y1="${y + 30}" x2="150" y2="${y + 44}" stroke="#38bdf8" stroke-width="1.5" stroke-dasharray="3 2"/>`
                  : '';
                return `
                  <rect x="20" y="${y}" width="260" height="30" rx="7" fill="#0f172a" stroke="${stroke}" stroke-width="1.2"/>
                  <circle cx="38" cy="${y + 15}" r="8.5" fill="#38bdf8"/>
                  <text x="38" y="${y + 19}" text-anchor="middle" font-size="10" font-weight="700" fill="#04101d">${idx + 1}</text>
                  <text x="54" y="${y + 19}" font-size="11" fill="#f8fafc">${s.name} · ${s.star}</text>
                  ${arrow}
                `;
              }).join('');
              drawerSvg.innerHTML = `<svg viewBox="0 0 300 ${h}" width="100%">${nodesSvg}</svg>`;
              drawerList.innerHTML = queryChain.map((s, idx) => `
                <div class="d-card">
                  <div class="d-title">#${idx + 1} ${s.name}（${s.star}）</div>
                  <div class="d-sub">${s.cluster.name} / ${s.groupName}</div>
                  <div class="d-skill">Skill：${s.skills.join(', ')}</div>
                </div>
              `).join('');
              return;
            }

            drawerTitle.textContent = planet ? `${planet.name}` : `${sys.name}`;
            drawerMeta.textContent = `${sys.cluster.name} / ${sys.groupName} · Archify 2D 平面图`;

            const strokeCol = sys.isBlackhole
              ? '#ef4444'
              : (sys.isGhost && state.ghostTurns >= 5 && sys.ghostFillCount < 4 ? '#f59e0b' : sys.cluster.color);

            const pCount = Math.min(sys.planets.length, 4);
            const pCoords = [];
            for (let i = 0; i < pCount; i++) {
              const w = Math.floor((280 - (pCount - 1) * 8) / pCount);
              const x = 10 + i * (w + 8);
              pCoords.push({ x: x, y: 80, w: w, cx: x + w * 0.5 });
            }

            const pBoxes = pCoords.map((c, i) => {
              const pName = sys.planets[i];
              const isActive = planet && planet.index === i;
              return `
                <line x1="150" y1="46" x2="${c.cx}" y2="${c.y}" stroke="${isActive ? '#38bdf8' : '#475569'}" stroke-width="1.2"/>
                <rect x="${c.x}" y="${c.y}" width="${c.w}" height="28" rx="5" fill="${isActive ? '#164e63' : '#0f172a'}" stroke="${isActive ? '#38bdf8' : '#64748b'}" stroke-width="1.2"/>
                <text x="${c.cx}" y="${c.y + 18}" text-anchor="middle" font-size="8.8" fill="#e2e8f0">${pName.replace(/\.(ts|py|sql|glsl)$/, '')}</text>
              `;
            }).join('');

            // 同步绘制行星之间的内部依赖弧
            const pArcLines = (sys.planetLinks || []).map(([a, b]) => {
              if (!pCoords[a] || !pCoords[b]) return '';
              const x1 = pCoords[a].cx;
              const x2 = pCoords[b].cx;
              const midX = (x1 + x2) * 0.5;
              const activeLink = planet && (planet.index === a || planet.index === b);
              return `<path d="M ${x1} 108 Q ${midX} 126 ${x2} 108" fill="none" stroke="${activeLink ? '#38bdf8' : strokeCol}" stroke-width="${activeLink ? 1.8 : 1.1}" stroke-dasharray="3 2" opacity="${activeLink ? 1 : 0.7}"/>`;
            }).join('');

            drawerSvg.innerHTML = `
              <svg viewBox="0 0 300 132" width="100%">
                <rect x="74" y="10" width="152" height="36" rx="7" fill="#0f172a" stroke="${strokeCol}" stroke-width="1.6" ${sys.isGhost ? 'stroke-dasharray="4 3"' : ''}/>
                <text x="150" y="32" text-anchor="middle" font-size="11" font-weight="600" fill="#f8fafc">${sys.star}</text>
                ${pBoxes}
                ${pArcLines}
              </svg>
            `;

            const statusBanner = sys.isBlackhole
              ? `<div class="d-card alert-red">
                  <div class="d-title">严重架构偏差（黑洞腐化核）</div>
                  <div class="d-sub">检测到 3 条潜入内层球壳的越权与循环依赖红线，建议拆解。</div>
                </div>`
              : sys.isGhost
                ? `<div class="d-card alert-amber">
                    <div class="d-title">幽灵规划节点（${sys.ghostFillCount}/4 已实现）</div>
                    <div class="d-sub">当前挂起 ${state.ghostTurns} 轮对话${state.ghostTurns >= 5 && sys.ghostFillCount < 4 ? ' · 已转琥珀色提示可能遗漏' : ''}</div>
                  </div>`
                : '';

            drawerList.innerHTML = statusBanner + `
              <div class="d-card">
                <div class="d-title">恒星主入口 · ${sys.star}</div>
                <div class="d-skill">绑定 Skill：${sys.skills.join(' / ')}</div>
              </div>
              ${sys.planets.map((p, idx) => `
                <div class="d-card ${planet && planet.index === idx ? 'active' : ''}">
                  <div class="d-title">行星文件 · ${p}</div>
                  <div class="d-sub">${planet && planet.index === idx ? 'L4 卫星已展开：导出接口符号 & 规范 Skill' : '点击 3D 行星进入 L4 展开卫星与关联弧'}</div>
                </div>
              `).join('')}
              <div class="d-card">
                <div class="d-title">90 颗 3D 灰球小行星带（长尾碎片）</div>
                <div class="d-sub">已收编 utils / types / config 零散引用，杜绝毛线球干扰</div>
              </div>
            `;
          }

          // =====================================================================
          // 4.8 HUD 刷新与控制台事件绑定
          // =====================================================================

          const btnLive = document.getElementById('btn-ds-live');
          const btnDemo = document.getElementById('btn-ds-demo');
          if (btnLive && btnDemo) {
            if (PAYLOAD && PAYLOAD.liveDataset && PAYLOAD.liveDataset.label) {
              btnLive.textContent = PAYLOAD.liveDataset.label;
            }
            if (!hasLive) {
              btnLive.disabled = true;
              btnLive.style.opacity = '0.45';
            }
            btnLive.classList.toggle('active', activeDatasetMode === 'live');
            btnDemo.classList.toggle('active', activeDatasetMode === 'demo');
            const switchMode = (nextMode) => {
              if (nextMode === activeDatasetMode) return;
              if (nextMode === 'live' && !hasLive) return;
              try { sessionStorage.setItem('archify-galaxy-dataset', nextMode); } catch (_) {}
              const u = new URL(window.location.href);
              u.searchParams.set('dataset', nextMode);
              window.location.href = u.toString();
            };
            btnLive.onclick = () => switchMode('live');
            btnDemo.onclick = () => switchMode('demo');
          }

          const chipsWrap = document.getElementById('query-chips');
          if (chipsWrap) {
            chipsWrap.innerHTML = '';
            Object.keys(QUERY_PRESETS).forEach((key) => {
              const preset = QUERY_PRESETS[key];
              if (!preset || !Array.isArray(preset.ids) || preset.ids.length === 0) return;
              const b = document.createElement('button');
              b.type = 'button';
              b.className = 'chip';
              b.dataset.query = key;
              b.textContent = preset.label;
              chipsWrap.appendChild(b);
            });
          }
          state.activeAgentCount = Math.min(aiShips.length, INITIAL_AGENT_COUNT);
          syncFleetState();

          function updateHUD() {
            const pill = document.getElementById('mode-pill');
            if (state.focus) {
              const f = state.focus;
              pill.textContent = f.layout === 'relation'
                ? `聚焦·关系 · ${f.core.size} 命中 + ${f.sysSet.size - f.core.size} 邻居 · ${f.edges.length} 关系`
                : `聚焦·结构 · ${f.subSet.size} 星团 · ${f.sysSet.size} 恒星`;
            } else if (state.queryIds.length > 0) {
              pill.textContent = `查询重排 · ${state.queryIds.length} 节点`;
            } else if (state.level === 'planet' && state.activePlanet) {
              pill.textContent = `L5 行星卫星 · ${state.activePlanet.name}`;
            } else if (state.level === 'system' && state.activeSystem) {
              pill.textContent = `L4 恒星 · ${state.activeSystem.name}`;
            } else if (state.level === 'sub' && state.activeSub) {
              const subTag = state.activeSub.depth > 1 ? `L3.${state.activeSub.depth} 子星团` : 'L3 星团';
              pill.textContent = `${subTag} · ${state.activeSub.name}`;
            } else if (state.level === 'cluster' && state.activeCluster) {
              pill.textContent = `L2 星系 · ${state.activeCluster.name}`;
            } else {
              pill.textContent = `L1 全览 · ${state.activeAgentCount} 艘 AI 飞船`;
            }

            const bc = document.getElementById('breadcrumb');
            const items = [{ label: 'L1 星系全览', fn: selectGalaxy }];
            if (state.activeCluster) items.push({ label: `L2 ${state.activeCluster.name}`, fn: () => selectCluster(state.activeCluster) });
            if (state.activeSub) {
              state.activeSub.chainSubs.forEach((cs) => {
                const tierPrefix = cs.depth > 1 ? `L3.${cs.depth}` : 'L3';
                items.push({ label: `${tierPrefix} ${cs.name}`, fn: () => selectSub(cs) });
              });
            }
            if (state.activeSystem) items.push({ label: `L4 ${state.activeSystem.name}`, fn: () => selectSystem(state.activeSystem) });
            if (state.activePlanet) items.push({ label: `L5 ${state.activePlanet.name}`, fn: null });
            if (state.focus) items.push({ label: `聚焦 · ${state.focus.label}`, fn: null });

            bc.innerHTML = '';
            items.forEach((it, idx) => {
              if (idx > 0) {
                const sep = document.createElement('span');
                sep.className = 'bc-sep';
                sep.textContent = '/';
                bc.appendChild(sep);
              }
              const el = document.createElement('span');
              const isLast = idx === items.length - 1;
              el.className = isLast ? 'bc-current' : 'bc-link';
              el.textContent = it.label;
              if (!isLast && it.fn) el.onclick = it.fn;
              bc.appendChild(el);
            });

            document.querySelectorAll('.chip').forEach((ch) => {
              const key = ch.dataset.query;
              const active = QUERY_PRESETS[key] && state.queryLabel === QUERY_PRESETS[key].label; ch.classList.toggle('active', Boolean(active));
            });
          }

          document.querySelectorAll('.chip').forEach((ch) => {
            ch.addEventListener('click', () => {
              const key = ch.dataset.query;
              if (state.queryLabel === QUERY_PRESETS[key].label) selectGalaxy();
              else runQuery(key);
            });
          });

          const searchInput = document.getElementById('search-input');
          document.getElementById('search-btn').onclick = () => runQuery(searchInput.value);
          searchInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') runQuery(searchInput.value); });

          // 聚焦模式开关（预设链路与检索结果走聚焦 / 旧的弧列重排）
          if (chipsWrap) {
            const tg = document.createElement('button');
            tg.type = 'button';
            tg.className = 'chip chip-toggle';
            const syncTg = () => { tg.textContent = state.focusMode ? '◎ 聚焦模式：开' : '◎ 聚焦模式：关'; tg.classList.toggle('active', state.focusMode); };
            tg.onclick = () => { state.focusMode = !state.focusMode; syncTg(); };
            syncTg();
            chipsWrap.appendChild(tg);
            const mkToggle = (key, label) => {
              const b = document.createElement('button');
              b.type = 'button';
              b.className = 'chip chip-toggle';
              const sync = () => { b.textContent = `${label}：${state[key] ? '开' : '关'}`; b.classList.toggle('active', state[key]); };
              b.onclick = () => {
                state[key] = !state[key];
                sync();
                if (state.focus) { const sp = Object.assign({}, state.focus.spec); delete sp.expand; delete sp.context; focusOn(sp); }
              };
              sync();
              chipsWrap.appendChild(b);
            };
            mkToggle('focusExpand', '⊕ 一跳邻居');
            mkToggle('focusContext', '▣ 容器');
          }
          // 外部入口：查看某张代码图时由宿主调用，或通过 postMessage({ type: 'galaxy-focus', spec }) 触发；spec 为空则退出聚焦
          window.GalaxyFocus = {
            focus: (spec) => focusOn(spec),
            clear: () => selectGalaxy(),
            get view() {
              const f = state.focus;
              return { cameraDistance: camera.position.length(), targetDistance: orbit.targetRadius, region: f ? { halfW: f.halfW, halfH: f.halfH, layers: f.layers } : null };
            },
            get active() {
              const f = state.focus;
              return f ? {
                label: f.label, layout: f.layout, layers: f.layers,
                galaxies: [...f.galSet].map((x) => x.id), clusters: [...f.subSet].map((x) => x.id),
                core: [...f.core].map((x) => x.id), near: [...f.sysSet].filter((x) => !f.core.has(x)).map((x) => x.id),
                edges: f.edges.map((e) => [e.a.id, e.b.id, e.w, e.kind + (e.back ? ':cycle' : '')])
              } : null;
            }
          };
          window.addEventListener('message', (e) => {
            const d = e && e.data;
            if (!d || typeof d !== 'object' || d.type !== 'galaxy-focus') return;
            if (d.spec && typeof d.spec === 'object') focusOn(d.spec); else selectGalaxy();
          });
          document.getElementById('reset-btn').onclick = selectGalaxy;
          document.getElementById('close-drawer').onclick = closeDrawer;

          const mobileToggle = document.getElementById('mobile-toggle');
          const bottomPanel = document.getElementById('bottom-left-panel');
          mobileToggle.onclick = () => {
            bottomPanel.classList.toggle('mobile-hidden');
          };

          const bloomSlider = document.getElementById('bloom-slider');
          const bloomVal = document.getElementById('bloom-val');
          bloomSlider.oninput = () => {
            state.bloomGain = Number(bloomSlider.value) / 100;
            bloomVal.textContent = `${state.bloomGain.toFixed(2)}x`;
          };

          const dustSlider = document.getElementById('dust-slider');
          const dustVal = document.getElementById('dust-val');
          dustSlider.oninput = () => {
            state.dustGain = Number(dustSlider.value) / 100;
            dustVal.textContent = `${dustSlider.value}%`;
          };

          document.getElementById('agent-minus').onclick = () => {
            state.activeAgentCount = Math.max(0, state.activeAgentCount - 1);
            if (state.activeAgentCount < 2 && state.writeConflict) {
              state.writeConflict = false;
              const btn = document.getElementById('toggle-conflict');
              btn.classList.remove('conflict-active');
            }
            syncFleetState();
            updateHUD();
          };

          document.getElementById('agent-plus').onclick = () => {
            state.activeAgentCount = Math.min(aiShips.length, state.activeAgentCount + 1);
            syncFleetState();
            updateHUD();
          };

          const toggleConflictBtn = document.getElementById('toggle-conflict');
          toggleConflictBtn.onclick = () => {
            state.writeConflict = !state.writeConflict;
            if (state.writeConflict && state.activeAgentCount < 2) {
              state.activeAgentCount = 2;
            }
            toggleConflictBtn.classList.toggle('conflict-active', state.writeConflict);
            syncFleetState();
            updateHUD();
          };

          const stepGhostBtn = document.getElementById('step-ghost');
          stepGhostBtn.onclick = () => {
            const gSys = systemById.get('sys-ghost-refund') || systems.find((s) => s.isGhost);
            if (!gSys) return;
            gSys.ghostFillCount = (gSys.ghostFillCount + 1) % 5;
            stepGhostBtn.textContent = gSys.ghostFillCount === 4
              ? '已实心完工（4/4）· 重置'
              : `填充 +1（${gSys.ghostFillCount}/4）`;
          };

          const ghostTurnsSlider = document.getElementById('ghost-turns');
          const ghostTurnsVal = document.getElementById('ghost-turns-val');
          ghostTurnsSlider.oninput = () => {
            state.ghostTurns = Number(ghostTurnsSlider.value);
            ghostTurnsVal.textContent = state.ghostTurns >= 5 ? `${state.ghostTurns} 轮·预警` : `${state.ghostTurns} 轮`;
            ghostTurnsVal.classList.toggle('amber', state.ghostTurns >= 5);
          };

          const historySlider = document.getElementById('history-slider');
          const historyVal = document.getElementById('history-val');
          historySlider.oninput = () => {
            state.historyProgress = Number(historySlider.value) / 100;
            historyVal.textContent = `v${(1.0 + state.historyProgress * 2.8).toFixed(1)}`;
          };

          // =====================================================================
          // 4.9 严格按当前递归层级的射线拾取（杜绝跨层误触）
          // =====================================================================
          const raycaster = new THREE.Raycaster();
          const pointerNDC = new THREE.Vector2();

          function getActivePickables() {
            if (state.focus) return constellationState.pickables;
            const hasQuery = state.queryIds.length > 0;
            return pickables.filter((mesh) => {
              const kind = mesh.userData.kind;
              const ref = mesh.userData.ref;
              if (kind === 'ship') return ref.active;
              if (hasQuery) {
                return kind === 'system' && state.queryIds.includes(ref.id);
              }
              if (state.level === 'galaxy') {
                if (kind === 'cluster') return true;
                if (kind === 'system') return Boolean(ref.isBlackhole || ref.isGhost);
                return false;
              }
              if (state.level === 'cluster' || state.level === 'sub') {
                if (kind === 'cluster') return ref !== state.activeCluster;
                if (kind === 'planet') return state.level === 'sub' && ref.system.subCluster === state.activeSub;
                if (ref.cluster !== state.activeCluster) return false;
                if (kind === 'system' && (ref.isBlackhole || ref.isGhost)) return true;
                const ti = tierInfo(kind === 'sub' ? 's' : 'y', ref);
                return (ti.rel === 'in' && ti.d <= 2) || ti.rel === 'side';
              }
              if (state.level === 'system' || state.level === 'planet') {
                if (kind === 'planet' && ref.system === state.activeSystem) return true;
                if (kind === 'system' && ref === state.activeSystem) return true;
                return false;
              }
              return false;
            });
          }

          function castRay(clientX, clientY) {
            const rect = domEl.getBoundingClientRect();
            pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
            pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
            raycaster.setFromCamera(pointerNDC, camera);
            return raycaster.intersectObjects(getActivePickables(), false);
          }

          function handlePickClick(clientX, clientY) {
            const hits = castRay(clientX, clientY);
            if (hits.length === 0) return;

            const cHit = hits.find((h) => h.object.userData.kind === 'constellation-star');
            if (cHit && state.focus) {
              const sRef = cHit.object.userData.ref;
              openArchifyDrawer(sRef, null, [...state.focus.core]);
              return;
            }

            const shipHit = hits.find((h) => h.object.userData.kind === 'ship');
            if (shipHit) {
              const ship = shipHit.object.userData.ref;
              if (ship && ship.targetSys) {
                selectSystem(ship.targetSys);
                showToast(`${ship.name} 正在写入：${ship.targetSys.name}`);
              }
              return;
            }

            const planetHit = hits.find((h) => h.object.userData.kind === 'planet');
            if (planetHit) {
              const pObj = planetHit.object.userData.ref;
              if (state.level === 'system' || state.level === 'planet') {
                selectPlanet(pObj);
              } else {
                // 在 L2 误点到微缩行星时，优雅进入其所属的 L3 恒星系
                selectSystem(pObj.system);
              }
              return;
            }

            const sysHits = hits.filter((h) => h.object.userData.kind === 'system');
            const sysHit = sysHits.find((h) => {
              const s = h.object.userData.ref;
              if (state.level === 'sub' && state.activeSub) return s.subCluster === state.activeSub || s.subCluster.chainSubs.includes(state.activeSub);
              if (state.level === 'cluster' && state.activeCluster) return s.cluster === state.activeCluster;
              return true;
            }) || sysHits[0];
            if (sysHit) {
              const sRef = sysHit.object.userData.ref;
              // 星系层里恒星只是缩略，点它等于点开所属星团；星团层里才点进恒星
              if ((state.level === 'cluster' || state.level === 'sub') && !sRef.isBlackhole && !sRef.isGhost) {
                const c = childOfActive('y', sRef);
                if (c.type === 'y') selectSystem(c.node); else selectSub(c.node);
              } else selectSystem(sRef);
              return;
            }

            const subHits = hits.filter((h) => h.object.userData.kind === 'sub');
            const subHit = subHits.find((h) => {
              const sc = h.object.userData.ref;
              if (state.level === 'sub' && state.activeSub) return sc.chainSubs.includes(state.activeSub) && sc !== state.activeSub;
              if (state.level === 'cluster' && state.activeCluster) return sc.cluster === state.activeCluster;
              return true;
            }) || subHits[0];
            if (subHit) {
              selectSub(childOfActive('s', subHit.object.userData.ref).node);
              return;
            }

            const clusterHit = hits.find((h) => h.object.userData.kind === 'cluster');
            if (clusterHit) {
              selectCluster(clusterHit.object.userData.ref);
            }
          }

          domEl.addEventListener('pointermove', (e) => {
            if (orbit.isDragging) return;
            const hits = castRay(e.clientX, e.clientY);
            domEl.style.cursor = hits.length > 0 ? 'pointer' : 'grab';
            if (state.focus) {
              const cHit = hits.find((h) => h.object.userData.kind === 'constellation-star');
              state.focusHover = cHit ? cHit.object.userData.ref : null;
            } else {
              state.focusHover = null;
            }
          });

          domEl.addEventListener('dblclick', (e) => {
            if (!state.focus) return;
            const hits = castRay(e.clientX, e.clientY);
            const cHit = hits.find((h) => h.object.userData.kind === 'constellation-star');
            if (cHit) {
              const sRef = cHit.object.userData.ref;
              focusOn({ label: sRef.name, systems: [sRef] });
            }
          });

          window.addEventListener('resize', () => {
            const w = Math.max(container.clientWidth, window.innerWidth);
            const h = Math.max(container.clientHeight, window.innerHeight);
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
            renderer.setSize(w, h);
          });

          // =====================================================================
          // 4.10 复用的 2D 防碰撞路标池 + 持久背面方位雷达池（避免每帧销毁 DOM）
          // =====================================================================
          const labelLayer = document.getElementById('label-layer');
          const radarLayer = document.getElementById('radar-layer');
          const MAX_LABELS = 24;
          const labelPool = [];
          for (let i = 0; i < MAX_LABELS; i++) {
            const div = document.createElement('div');
            div.className = 'space-label';
            div.style.display = 'none';
            labelLayer.appendChild(div);
            labelPool.push(div);
          }

          const radarDefs = [
            { id: 'bh', label: '◉ 黑洞异常', color: '#ef4444', getSys: () => systemById.get('sys-blackhole'), isOn: () => state.historyProgress > 0.35 },
            { id: 'gh', label: '◉ 超时幽灵', color: '#f59e0b', getSys: () => systemById.get('sys-ghost-refund') || systems.find((s) => s.isGhost), isOn: () => { const gs = systemById.get('sys-ghost-refund') || systems.find((s) => s.isGhost); return Boolean(gs && state.ghostTurns >= 5 && gs.ghostFillCount < 4); } },
            { id: 'ai', label: '◉ AI 作业目标', color: '#38bdf8', getSys: () => (aiShips[0] && aiShips[0].targetSys) || null, isOn: () => Boolean(state.activeAgentCount > 0 && aiShips[0] && aiShips[0].targetSys) }
          ];
          const radarEls = radarDefs.map((rd) => {
            const pip = document.createElement('div');
            pip.className = 'radar-pip';
            pip.style.color = rd.color;
            pip.style.display = 'none';
            pip.textContent = rd.label;
            pip.onclick = () => {
              const target = rd.getSys();
              if (target) flyCameraTo(target.homeUnit, 28.0);
            };
            radarLayer.appendChild(pip);
            return { def: rd, el: pip };
          });

          const projVec = new THREE.Vector3();
          function projectToScreen(worldPos) {
            projVec.copy(worldPos).project(camera);
            return {
              x: (projVec.x * 0.5 + 0.5) * window.innerWidth,
              y: (-projVec.y * 0.5 + 0.5) * window.innerHeight,
              z: projVec.z
            };
          }

          function updateOverlayLabels(camDir) {
            const hasQuery = state.queryIds.length > 0;
            const candidates = [];

            // 0) 聚焦模式：星座泳道 / 层级标题，以及星座中每颗恒星（悬停时高亮上下游关系）
            if (state.focus) {
              const f = state.focus;
              const hov = state.focusHover;
              const hovRel = new Set();
              if (hov) {
                f.edges.forEach((e) => {
                  if (e.a === hov) hovRel.add(e.b);
                  else if (e.b === hov) hovRel.add(e.a);
                });
              }
              const v = new THREE.Vector3();
              f.labels.forEach((L) => {
                const p = projectToScreen(focusPos(f, L.x, L.y, v));
                if (p.z < 1.0) candidates.push({ prio: L.prio, x: p.x, y: p.y, w: L.w, h: L.h, cls: L.cls, html: L.html });
              });
              f.sysSet.forEach((s) => {
                const p = projectToScreen(s.currentPos);
                if (p.z >= 1.0) return;
                const isCore = s.focusRole !== 'near';
                const isHov = hov === s;
                const isRel = hov && hovRel.has(s);
                const info = (f.inOut && f.inOut.get(s)) || { up: 0, down: 0 };
                const extra = isHov
                  ? `<span style="color:#fbbf24;margin-left:6px">↑${info.up}</span><span style="color:#38bdf8;margin-left:4px">↓${info.down}</span>`
                  : (f.layout === 'relation' && isCore ? `<span style="opacity:.5;margin-left:5px">${escHtml(s.subCluster.name)}</span>` : '');
                const opStyle = hov && !isHov && !isRel ? 'opacity:.32' : (isCore || isHov || isRel ? '' : 'opacity:.68');
                candidates.push({
                  prio: isHov ? 99 : (isRel ? 86 : (isCore ? 66 : 46)),
                  x: p.x, y: p.y - 16,
                  w: 28 + String(s.name).length * 7 + (extra ? 44 : 0), h: 20,
                  cls: isHov ? 'space-label query-tag' : 'space-label',
                  html: `<span class="dot-swatch" style="background:${s.cluster.color}"></span><span style="${opStyle}">${escHtml(s.name)}</span>${extra}`
                });
              });
            }

            // 1) 查询命中序号标签（最高优先级）
            state.queryIds.forEach((id, idx) => {
              const s = systemById.get(id);
              if (!s) return;
              const p = projectToScreen(s.currentPos);
              candidates.push({
                prio: 100 - idx, x: p.x, y: p.y - 18, w: 148, h: 24,
                cls: 'space-label query-tag',
                html: `<span class="seq-badge">${idx + 1}</span><span>${s.name}</span>`
              });
            });

            // 2) 黑洞与超时琥珀幽灵（始终穿透可见）
            systems.forEach((s) => {
              if (state.queryIds.includes(s.id)) return;
              if (state.focus) return;
              const facing = s.currentPos.clone().normalize().dot(camDir);
              if (facing < 0.04) return;
              const p = projectToScreen(s.currentPos);

              if (s.isBlackhole && state.historyProgress > 0.35) {
                candidates.push({
                  prio: 90, x: p.x, y: p.y - 22, w: 158, h: 24,
                  cls: 'space-label alert-red',
                  html: `<span class="dot-swatch" style="background:#ef4444"></span><span>黑洞 · ${s.name}</span>`
                });
              } else if (s.isGhost && s.ghostFillCount < 4) {
                const stale = state.ghostTurns >= 5;
                candidates.push({
                  prio: stale ? 84 : 50, x: p.x, y: p.y - 18, w: 162, h: 24,
                  cls: stale ? 'space-label alert-amber' : 'space-label',
                  html: `<span class="dot-swatch" style="border:1.5px dashed ${stale ? '#f59e0b' : s.cluster.color}"></span><span>${s.name}${stale ? ' · 疑遗漏' : ''}</span>`
                });
              } else if (state.level === 'sub' && s.subCluster === state.activeSub) {
                candidates.push({
                  prio: 62, x: p.x, y: p.y - 15, w: 124, h: 22,
                  cls: 'space-label',
                  html: `<span class="dot-swatch" style="background:${s.cluster.color}"></span><span>${s.name}</span>`
                });
              }
            });

            // 3) L3/L4 聚焦恒星系与行星标签
            if (!hasQuery && (state.level === 'system' || state.level === 'planet') && state.activeSystem) {
              const s = state.activeSystem;
              const sp = projectToScreen(s.currentPos);
              candidates.push({
                prio: 92, x: sp.x, y: sp.y - 20, w: 146, h: 24,
                cls: 'space-label query-tag',
                html: `<span class="dot-swatch" style="background:${s.cluster.color}"></span><span>${s.name}</span>`
              });
              s.planetsObjs.forEach((po) => {
                const pp = projectToScreen(po.worldPos);
                candidates.push({
                  prio: state.activePlanet === po ? 95 : 74, x: pp.x, y: pp.y - 12, w: 118, h: 20,
                  cls: state.activePlanet === po ? 'space-label query-tag' : 'space-label',
                  html: `<span class="dot-swatch" style="background:${po.colorHex}"></span><span>${po.name}</span>`
                });
              });
            }

            // 4) L1 椭圆星系大标题 & L2 星系内星团名称
            if (!hasQuery && !state.focus && state.level === 'galaxy') {
              clusters.forEach((c) => {
                const facing = c.currentUnit.dot(camDir);
                if (facing < 0.12) return;
                const pos = c.currentUnit.clone().multiplyScalar(R0 + 0.9);
                const p = projectToScreen(pos);
                candidates.push({
                  prio: c.isGrand ? 64 : 46, x: p.x, y: p.y - 14, w: 152, h: 24,
                  cls: 'space-label cluster-tag',
                  html: `<span class="dot-swatch" style="background:${c.color}"></span><span>${c.name}</span>`
                });
              });
            } else if (!hasQuery && (state.level === 'cluster' || state.level === 'sub') && state.activeCluster) {
              state.activeCluster.subClusters.forEach((sc) => {
                const ti = tierInfo('s', sc);
                const isDirectChild = ti.rel === 'in' && ti.d === 1;
                const isDirectSibling = state.level === 'sub' && state.activeSub && sc.parent === state.activeSub.parent && sc !== state.activeSub;
                if (!isDirectChild && !isDirectSibling) return;
                const facing = sc.currentPos.clone().normalize().dot(camDir);
                if (facing < 0.05) return;
                const p = projectToScreen(sc.currentPos);
                candidates.push({
                  prio: isDirectChild ? 65 : 34, x: p.x, y: p.y - 16, w: 128, h: 20,
                  cls: 'space-label sub-tag',
                  html: `<span class="dot-swatch" style="background:${sc.cluster.color};opacity:${isDirectChild ? '0.9' : '0.55'}"></span><span>${sc.name}</span>${sc.fileCount ? `<span style="opacity:.55;margin-left:4px">${sc.fileCount}</span>` : ''}`
                });
              });
            }

            // 4.5) 赤道 AI 飞船标签
            aiShips.forEach((ship, sIdx) => {
              if (!ship.active) return;
              const facing = ship.pos.clone().normalize().dot(camDir);
              if (facing < -0.05) return;
              const p = projectToScreen(ship.pos);
              const isConflictShip = state.writeConflict && sIdx === 1;
              candidates.push({
                prio: 66 - sIdx, x: p.x, y: p.y - 14, w: 136, h: 20,
                cls: isConflictShip ? 'space-label alert-red' : 'space-label ship-tag',
                html: `<span class="dot-swatch" style="background:${isConflictShip ? '#ef4444' : ship.color}"></span><span>✈ ${ship.name}</span>`
              });
            });

            // 碰撞剔除并复写到 DOM 池
            candidates.sort((a, b) => b.prio - a.prio);
            const placedBoxes = [];
            let poolIdx = 0;

            for (let i = 0; i < candidates.length && poolIdx < MAX_LABELS; i++) {
              const c = candidates[i];
              if (c.x < 24 || c.x > window.innerWidth - 24 || c.y < 24 || c.y > window.innerHeight - 24) continue;
              const box = { l: c.x - c.w * 0.5, r: c.x + c.w * 0.5, t: c.y - c.h, b: c.y + 4 };
              let overlaps = false;
              for (let j = 0; j < placedBoxes.length; j++) {
                const b = placedBoxes[j];
                if (!(box.r < b.l || box.l > b.r || box.b < b.t || box.t > b.b)) {
                  overlaps = true;
                  break;
                }
              }
              if (overlaps) continue;
              placedBoxes.push(box);

              const el = labelPool[poolIdx++];
              el.style.display = 'inline-flex';
              el.className = c.cls;
              el.style.left = `${c.x.toFixed(1)}px`;
              el.style.top = `${c.y.toFixed(1)}px`;
              if (el.dataset.lastHtml !== c.html) {
                el.innerHTML = c.html;
                el.dataset.lastHtml = c.html;
              }
            }
            for (let k = poolIdx; k < MAX_LABELS; k++) {
              labelPool[k].style.display = 'none';
            }

            // 背面异常与活跃目标外缘方位雷达更新
            const camDist = camera.position.length();
            const halfFov = THREE.MathUtils.degToRad(camera.fov * 0.5);
            const projR = Math.min(window.innerWidth, window.innerHeight) * 0.5 * ((R0 / camDist) / Math.tan(halfFov));
            const rimR = Math.min(projR + 30, Math.min(window.innerWidth, window.innerHeight) * 0.43);
            const cx = window.innerWidth * 0.5;
            const cy = window.innerHeight * 0.5;

            radarEls.forEach((rItem, idx) => {
              const targetSys = rItem.def.getSys();
              if (!rItem.def.isOn() || !targetSys || (state.focus && !state.focus.sysSet.has(targetSys))) {
                rItem.el.style.display = 'none';
                return;
              }
              const facing = targetSys.currentPos.clone().normalize().dot(camDir);
              if (facing >= 0.0) {
                rItem.el.style.display = 'none';
                return;
              }
              const localDir = targetSys.currentPos.clone().applyMatrix4(camera.matrixWorldInverse);
              let dx = localDir.x;
              let dy = -localDir.y;
              const len = Math.hypot(dx, dy) || 1;
              dx /= len;
              dy /= len;
              const ang = Math.atan2(dy, dx) + idx * 0.14;
              rItem.el.style.display = 'inline-flex';
              rItem.el.style.left = `${(cx + Math.cos(ang) * rimR).toFixed(1)}px`;
              rItem.el.style.top = `${(cy + Math.sin(ang) * rimR).toFixed(1)}px`;
            });
          }

          // =====================================================================
          // 4.11 主渲染循环
          // =====================================================================
          recomputeTargets();
          const clock = new THREE.Clock();

          function animate() {
            requestAnimationFrame(animate);
            const dt = Math.min(clock.getDelta(), 0.05);
            const t = clock.getElapsedTime();

            // 1) 相机轨道阻尼更新（支持平滑滑入球心向外看天穹）
            orbit.theta += (orbit.targetTheta - orbit.theta) * 0.09;
            orbit.phi += (orbit.targetPhi - orbit.phi) * 0.09;
            orbit.radius += (orbit.targetRadius - orbit.radius) * 0.09;
            orbit.inside += (orbit.targetInside - orbit.inside) * 0.085;
            applyOrbitToCamera();

            const sinP = Math.sin(orbit.phi);
            const lookDir = new THREE.Vector3(
              -sinP * Math.sin(orbit.theta),
              -Math.cos(orbit.phi),
              -sinP * Math.cos(orbit.theta)
            ).normalize();
            const camDir = orbit.inside > 0.5 ? lookDir : lookDir.clone().negate();
            const hasQuery = state.queryIds.length > 0;
            const inFocus = Boolean(state.focus);
            const isL1 = !hasQuery && !inFocus && state.level === 'galaxy';
            const isL2 = !hasQuery && (state.level === 'cluster' || state.level === 'sub');
            const isSubLv = !hasQuery && state.level === 'sub';
            const isL3orL4 = !hasQuery && (state.level === 'system' || state.level === 'planet');
            const hist = state.historyProgress;
            const bloomG = state.bloomGain;
            const dustG = state.dustGain;
            const slowBreath = 0.5 + 0.5 * Math.sin(t * 2.8);


            // 点源层：每帧重建（≈ 数百个点），统一一次绘制
            pointLayer.begin();
            pointLayer.mat.uniforms.uTime.value = t;
            pointLayer.mat.uniforms.uScale.value = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)));

            // 2) 更新 7 大椭圆星系及 L2 内部关系连线
            clusters.forEach((c) => {
              c.currentUnit.lerp(c.targetUnit, 0.085).normalize();
              c.group.position.copy(c.currentUnit).multiplyScalar(R0 + c.cDr);
              c.group.quaternion.setFromUnitVectors(UP, c.currentUnit);

              const facing = c.currentUnit.dot(camDir);
              const hemi = THREE.MathUtils.smoothstep(facing, -0.22, 0.28);
              let focus = 1.0;
              if (hasQuery) focus = 0.0;
              else if (inFocus) focus = 0.0;
              else if (isL2) focus = c === state.activeCluster ? 1.0 : 0.0;
              else if (isL3orL4) focus = 0.0; // 进入 L3 后所有椭圆底雾与其余星团均压暗
              const vis = clamp01(focus * hemi);

              c.wCur += (nodeWeight('g', c) - c.wCur) * 0.10;
              const isActiveGalaxy = isL2 && c === state.activeCluster;
              const targetScale = isActiveGalaxy ? GAL_L2 : 1.0;
              c.group.scale.lerp(new THREE.Vector3(targetScale, 1.0, targetScale), 0.08);
              if (c.focusQuat) {
                c.focusQuat.slerp(IDENTITY_Q, 0.08);
                if (1 - Math.abs(c.focusQuat.dot(IDENTITY_Q)) < 1e-5) c.focusQuat = null;
              }

              // 星系中心亮星（点源）：螺旋银河的“核”，随焦点明暗；展开时随星系等比变大
              const cs = c.group.scale.x;
              const centerEnergy = (isL1 ? 0.95 : (isActiveGalaxy ? 0.85 : 0.42)) * bloomG;
              tmpV.copy(c.group.position);
              const upW = driftWeight(c.driftRed, c.driftLight);
              pointLayer.add(
                tmpV,
                upW > 0 ? c.baseColor.clone().lerp(DRIFT_GLOW_RED, 0.25 + 0.7 * upW) : c.baseColor.clone().lerp(DIM_COLOR, (1 - vis) * 0.88),
                upW > 0 ? new THREE.Color('#fff1d6').lerp(DRIFT_GLOW_RED, 0.3 + 0.65 * upW) : new THREE.Color('#fff1d6').lerp(DIM_COLOR, (1 - vis) * 0.8),
                1.5 * (c.scaleFactor || 1.0) * Math.sqrt(cs) * (1 + 0.8 * upW * driftGrowth(c.driftSince)),
                THREE.MathUtils.lerp(0.10 * hemi, centerEnergy * (1 + 0.9 * upW), upW > 0 ? Math.max(vis, 0.8) : vis),
                0.55, 0.6, 360, seededRand(c.id),
                upW > 0 ? 0.15 : undefined
              );

              // 星系/星团内部关系连线：当存在 containerId 时，严格只显示“当前激活容器”直接子级之间的主干弧，杜绝跨层线团叠加
              const activeCont = activeContainer();
              const activeContId = activeCont ? activeCont.id : null;
              const inThisGalaxy = isL2 && c === state.activeCluster;
              c.internalArcObjs.forEach((arcObj) => {
                const showArc = inThisGalaxy && (arcObj.containerId ? arcObj.containerId === activeContId : true);
                arcObj.mesh.visible = showArc;
                if (showArc) {
                  setInnerShellArcUniforms(arcObj.mesh.material, arcObj.fromNode.currentPos, arcObj.toNode.currentPos, arcObj.shellR);
                  arcObj.mesh.material.uniforms.uTime.value = t;
                  arcObj.mesh.material.uniforms.uOpacity.value = (arcObj.baseOpacity || 0.68) * Math.max(0.35, hemi);
                }
              });
            });

            galaxyArcObjs.forEach((arc) => {
              const show = isL1;
              arc.mesh.visible = show;
              if (!show) return;
              const ha = THREE.MathUtils.smoothstep(arc.from.currentUnit.dot(camDir), -0.25, 0.3);
              const hb = THREE.MathUtils.smoothstep(arc.to.currentUnit.dot(camDir), -0.25, 0.3);
              setInnerShellArcUniforms(arc.mesh.material, arc.from.group.position, arc.to.group.position, arc.shellR);
              arc.mesh.material.uniforms.uTime.value = t;
              // 两端都在背面时几乎不可见
              // L1 的星系间依赖只是淡淡的背景脉络，不抢星系本体；两端都朝向镜头时才明显
              arc.mesh.material.uniforms.uOpacity.value = (0.05 + 0.16 * arc.k) * ha * hb;
            });

            // 3) 更新 19 个星团
            subClusters.forEach((sc) => {
              sc.currentPos.lerp(sc.targetPos, 0.085);
              sc.group.position.copy(sc.currentPos);
              const scNormal = sc.currentPos.clone().normalize();
              sc.group.quaternion.setFromUnitVectors(UP, scNormal);

              const facing = scNormal.dot(camDir);
              const hemi = THREE.MathUtils.smoothstep(facing, -0.22, 0.28);
              const isInActiveL2 = isL2 && sc.cluster === state.activeCluster;
              const isActiveSub = isSubLv && sc === state.activeSub;
              sc.wCur += (nodeWeight('s', sc) - sc.wCur) * 0.10;
              const vis = clamp01(Math.max(0.05, sc.wCur) * hemi);

              // 星团中心：柔和的暖白点源（无星芒），标示“这里是一个星团”；忽略层级与背面的星团不画
              const subW = driftWeight(sc.driftRed, sc.driftLight);
              if (sc.wCur * hemi > 0.02 || subW > 0) pointLayer.add(
                sc.currentPos,
                subW > 0 ? sc.cluster.baseColor.clone().lerp(DRIFT_GLOW_RED, 0.3 + 0.65 * subW) : sc.cluster.baseColor.clone().lerp(DIM_COLOR, (1 - vis) * 0.88),
                subW > 0 ? new THREE.Color('#fff3dc').lerp(DRIFT_GLOW_RED, 0.35 + 0.6 * subW) : new THREE.Color('#fff3dc').lerp(DIM_COLOR, (1 - vis) * 0.8),
                0.62 * sc.subScale * (isInActiveL2 ? Math.min(GAL_L2 * 0.9 * 1.6, sc.cloudScale) : (inFocus ? Math.sqrt(sc.cloudScale) * 0.7 : 1.0)) * (1 + 1.1 * subW * driftGrowth(sc.driftSince)),
                subW > 0
                  ? (isL1 ? 0.75 : 0.85) * (0.8 + 0.6 * subW)
                  : THREE.MathUtils.lerp(0.05 * hemi, isL1 ? 0.62 : 0.70, vis) * (0.6 + dustG * 0.5) * (inFocus ? 0.35 : 1.0),
                0.28, 0.5, 300, 0.5,
                subW > 0 ? 0.0 : undefined
              );

              // 星团点云的扩散尺度：当前容器内的星团随展开系数变化；容器自身整体撑大
              const targetSubScale = isInActiveL2 ? GAL_L2 * 0.9 * (isActiveSub ? 2.0 : Math.max(0.85, offsetMult('s', sc)))
                : ((inFocus && state.focus.subSet.has(sc) && sc.focusCloud) ? sc.focusCloud : 1.0);
              sc.cloudScale += (targetSubScale - sc.cloudScale) * 0.085;
              sc.group.scale.set(sc.cloudScale, 1.0, sc.cloudScale);
            });

            // 统计当前正被活跃 AI 飞船写入的目标恒星系集合
            const aiEditedSet = new Set();
            aiShips.forEach((sh) => {
              if (sh.active && sh.targetSys) aiEditedSet.add(sh.targetSys.id);
            });

            // 4) 更新 37 个恒星系（统一光学亮度基准 + 严格 4 级递归展收）
            systems.forEach((sys) => {
              sys.currentPos.lerp(sys.targetPos, 0.09);
              sys.group.position.copy(sys.currentPos);
              const normal = sys.currentPos.clone().normalize();
              sys.group.quaternion.setFromUnitVectors(UP, normal);

              const facing = normal.dot(camDir);
              const hemi = THREE.MathUtils.smoothstep(facing, -0.18, 0.26);

              const inQuery = state.queryIds.includes(sys.id);
              const inFocusSys = inFocus && state.focus.sysSet.has(sys);
              const inL2Active = isL2 && sys.cluster === state.activeCluster;
              const inSubActive = isSubLv && sys.subCluster === state.activeSub;
              const sysTier = inL2Active ? tierInfo('y', sys) : null;
              const topSub = sys.subCluster.chainSubs[0];
              const isTopRep = topSub && topSub.allSystems[0] === sys;
              const subRep = sys.subCluster.directSystems[0] === sys;
              const clusterStarTotal = Math.max(1, sys.cluster.systems.length);
              const denseGalaxy = clusterStarTotal > 10;
              const crowdDamp = 1.0 / Math.sqrt(Math.max(1, sys.subCluster.allSystems.length * 0.45));
              const isDirectStar = Boolean(sysTier && sysTier.rel === 'in' && sysTier.d === 1);
              const isNextTierStar = Boolean(sysTier && sysTier.rel === 'in' && sysTier.d === 2);
              const deepSys = Boolean(sysTier && ((sysTier.rel === 'in' && sysTier.d >= 3) || sysTier.rel === 'side' || sysTier.rel === 'anc'));
              sys.wCur += (nodeWeight('y', sys) - sys.wCur) * 0.10;
              sys.dustScale += ((inSubActive ? 1.8 : (inL2Active ? 0.9 : 1.0)) - sys.dustScale) * 0.08;
              const isL3Focus = isL3orL4 && state.activeSystem === sys;
              const isAiTarget = aiEditedSet.has(sys.id);
              const isConflictTarget = state.writeConflict && state.activeAgentCount >= 2 && sys.id === 'sys-checkout';

              let focusWeight = 1.0;
              if (hasQuery) {
                focusWeight = inQuery ? 1.0 : 0.0;
              } else if (inFocus) {
                focusWeight = 0.0;
              } else if (isL3orL4) {
                focusWeight = isL3Focus ? 1.0 : 0.0;
              } else if (isL2) {
                if (!inL2Active) focusWeight = 0.0;
                else if (isDirectStar) focusWeight = 1.0;
                else if (isNextTierStar) focusWeight = denseGalaxy ? (subRep ? 0.72 : 0.34) : 0.92;
                else focusWeight = denseGalaxy ? 0.16 : 0.55;
              } else {
                focusWeight = (!denseGalaxy || isTopRep || isAiTarget) ? 1.0 : 0.24;
              }
              const vis = clamp01(focusWeight * hemi);
              const finalOpacity = THREE.MathUtils.lerp(0.15, 1.0, vis);
              const displayColor = sys.baseColor.clone().lerp(DIM_COLOR, (1 - vis) * 0.88);
              const growthScale = 0.80 + hist * 0.26;

              if (isL3Focus) {
                localStarLight.position.copy(sys.currentPos);
                localStarLight.color.copy(sys.baseColor).lerp(new THREE.Color('#fff6e8'), 0.6);
              }

              // 形态分支：黑洞 / 幽灵 / 精细光球 + GPU 程序化光学衍射星芒
              if (sys.isBlackhole) {
                const bhScale = THREE.MathUtils.lerp(0.38, 1.24, Math.max(0, (hist - 0.2) / 0.8));
                sys.group.scale.setScalar(bhScale);
                sys.bhDiskMat.uniforms.uTime.value = t;
                sys.bhLensMat.uniforms.uTime.value = t;
                const bhAlpha = inFocus ? 0.05 : Math.max(0.40, hemi) * (hist > 0.25 ? 1.0 : 0.22);
                sys.bhDiskMat.uniforms.uOpacity.value = bhAlpha;
                sys.bhLensMat.uniforms.uOpacity.value = bhAlpha;
                sys.bhLensMesh.lookAt(camera.position);
              } else if (sys.isGhost) {
                sys.group.scale.setScalar(growthScale);
                const completed = sys.ghostFillCount >= 4;
                const stale = !completed && state.ghostTurns >= 5;
                const outlineColor = stale ? AMBER_COLOR.clone() : displayColor;
                sys.ghostMat.uniforms.uTime.value = t;
                sys.ghostMat.uniforms.uColor.value.copy(outlineColor);
                sys.ghostMat.uniforms.uAlpha.value = (completed || inFocus) ? 0.0 : Math.max(0.24, finalOpacity * 0.94);

                sys.ghostSubMeshes.forEach((off, idx) => {
                  if (idx >= sys.ghostFillCount) return;
                  tmpV.copy(off).applyQuaternion(sys.group.quaternion).multiplyScalar(sys.group.scale.x).add(sys.currentPos);
                  pointLayer.add(
                    tmpV,
                    displayColor.clone().lerp(WHITE, 0.35),
                    WHITE,
                    0.55 * sys.group.scale.x,
                    finalOpacity * 0.9,
                    0.0, 0.8, 120, 0.3 + idx * 0.2
                  );
                });
              } else {
                const starBodyScale = isL1
                  ? growthScale * 0.80
                  : (inSubActive ? growthScale * 1.0 : (inL2Active ? growthScale * 0.78 : (isL3Focus ? growthScale * 1.0 : growthScale * 0.72)));
                sys.group.scale.setScalar(starBodyScale);

                const baseEnergy = isL1
                  ? ((!denseGalaxy || isTopRep || isAiTarget) ? 0.54 : 0.18 * crowdDamp)
                  : (inSubActive ? 1.08 : (inL2Active ? (isDirectStar ? 0.95 : (isNextTierStar ? (denseGalaxy ? 0.42 * crowdDamp : 0.78) : 0.16 * crowdDamp)) : (isL3Focus ? 1.18 : (inQuery ? 1.20 : (inFocusSys ? (sys.focusRole === 'near' ? 0.58 : 1.02) : 0.32)))));
                const energy = (isAiTarget ? baseEnergy * (0.95 + slowBreath * 0.52) : baseEnergy) * bloomG;

                const opticalDiameter = sys.size * (
                  isL1
                    ? ((!denseGalaxy || isTopRep || isAiTarget) ? 2.7 : 1.35)
                    : (inSubActive ? 6.8 : (inL2Active ? (isDirectStar ? 5.6 : (isNextTierStar ? (denseGalaxy ? 2.2 : 3.1) : 1.35)) : (isL3Focus ? 8.0 : (inQuery ? 7.0 : (inFocusSys ? (sys.focusRole === 'near' ? 3.0 : 5.2) : 2.6)))))
                ) * (isAiTarget ? (1.0 + slowBreath * 0.18) : 1.0);

                // 相机贴近恒星时自动收敛辉光，避免整屏过曝
                const camD = camera.position.distanceTo(sys.currentPos);
                const nearFade = THREE.MathUtils.clamp((camD - 0.8) / 6.0, 0.0, 1.0);
                // 递归忽略：比当前层深两级以上的恒星、背面的恒星直接不画（不再保留 0.12 的底亮）
                const hideDeep = (isL1 && sys.subCluster.depth >= 3) || (inL2Active && sysTier && sysTier.rel === 'in' && sysTier.d >= 3) || (inFocus && !inFocusSys);
                const presence = hideDeep ? 0 : hemi;
                const spike = isL1
                  ? ((!denseGalaxy || isTopRep) ? 0.50 : 0.12)
                  : (inSubActive ? 0.82 : (inL2Active ? (isDirectStar ? 0.75 : (isNextTierStar ? 0.35 : 0.10)) : 0.85));
                // 偏离告警：红色本体 + 红色辉光（核心也是红的，不是白热），没人处理的时间越长越大，
                // 并且突破递归层级的折叠：任何层级、任何焦点下都看得见
                const driftRed = sys.driftState === 'red';
                const drifting = driftRed || sys.driftState === 'light_red';
                const driftColor = driftRed ? DRIFT_GLOW_RED : DRIFT_GLOW_LIGHT;
                const glowColor = drifting ? driftColor : displayColor;
                const glowTint = drifting ? driftColor : sys.starTint.clone().lerp(DIM_COLOR, (1 - vis) * 0.85);
                const glowVis = drifting ? 1.0 : vis;
                const growth = driftRed ? driftGrowth(sys.driftSince) : (drifting ? 1.1 : 1.0);
                const glowEnergy = drifting
                  ? Math.max(energy, driftRed ? 0.85 : 0.55) * (driftRed ? 1.45 * (0.92 + 0.14 * Math.sin(t * 2.4)) : 1.15)
                  : energy;
                if (drifting || ((!hideDeep || isAiTarget) && (presence > 0.02 || vis > 0.02))) pointLayer.add(
                  sys.currentPos,
                  glowColor,
                  glowTint,
                  opticalDiameter * starBodyScale * (drifting ? 1.0 : (0.50 + 0.50 * nearFade)) * (drifting ? 1.3 * growth : 1.0),
                  drifting ? glowEnergy : THREE.MathUtils.lerp(0.12 * presence, glowEnergy, glowVis) * (0.45 + 0.55 * nearFade),
                  spike * glowVis, drifting ? 1.0 : (isL3Focus ? 0.8 : 0.55), 520, sys.seed,
                  drifting ? 0.0 : undefined
                );
              }

              // 查询静止外环与原生星团锚点回溯虚线
              // 透明度为 0 的对象一律 visible=false：191 个恒星系 × 3 个隐藏圆环/虚线曾占每帧近 600 次 draw call
              sys.queryRingMat.opacity = inQuery ? 0.90 : 0.0;
              sys.queryRing.visible = inQuery;
              sys.tetherLine.visible = inQuery;
              if (inQuery) {
                const arr = sys.tetherLine.geometry.attributes.position.array;
                arr[0] = sys.homePos.x; arr[1] = sys.homePos.y; arr[2] = sys.homePos.z;
                arr[3] = sys.currentPos.x; arr[4] = sys.currentPos.y; arr[5] = sys.currentPos.z;
                sys.tetherLine.geometry.attributes.position.needsUpdate = true;
                sys.tetherLine.computeLineDistances();
                sys.tetherMat.opacity = 0.28;
              } else {
                sys.tetherMat.opacity = 0.0;
              }

              // 多 Agent 写冲突红色警戒环
              sys.conflictRingMat.opacity = isConflictTarget
                ? (0.45 + 0.55 * Math.abs(Math.sin(t * 7.2)))
                : 0.0;
              sys.conflictRing.visible = isConflictTarget;

              // 递归行星与灰球小行星带控制：
              // L1：完全隐藏；L2：微缩紧密环绕（无灰球带、无行星弧）；L3/L4：全尺寸展开 + 90 颗灰球带 + 行星动态弧
              const showPlanets = !hasQuery && (inSubActive || isL3Focus);
              sys.detailGroup.visible = showPlanets;

              if (showPlanets) {
                const isCompactL2 = inSubActive && !isL3Focus;
                sys.planetsObjs.forEach((p) => {
                  const targetOrbitR = isCompactL2 ? p.compactOrbitR : p.fullOrbitR;
                  p.currentOrbitR += (targetOrbitR - p.currentOrbitR) * 0.10;
                  p.angle += p.orbitSpeed * dt * (isCompactL2 ? 1.25 : 0.85);

                  p.mesh.position.set(
                    Math.cos(p.angle) * p.currentOrbitR,
                    0,
                    Math.sin(p.angle) * p.currentOrbitR
                  );
                  const targetPScale = isCompactL2 ? 0.56 : (state.activePlanet === p ? 1.32 : 1.0);
                  p.mesh.scale.lerp(new THREE.Vector3(targetPScale, targetPScale, targetPScale), 0.10);
                  p.mesh.getWorldPosition(p.worldPos);

                  // 行星：点源（色彩来自调色板，激活时更亮更大）
                  const isActiveP = state.activePlanet === p;
                  pointLayer.add(
                    p.worldPos,
                    p.colA,
                    p.colA.clone(),
                    p.pRadius * 2.3 * p.mesh.scale.x * sys.group.scale.x * (isActiveP ? 1.25 : 1.0),
                    (isCompactL2 ? 0.80 * Math.max(0.35, hemi) : 1.0) * (isActiveP ? 1.35 : 1.0),
                    0.0, 0.04, 46, p.seed, 0.08
                  );

                  p.trailLine.scale.setScalar(p.currentOrbitR);
                  p.trailMat.uniforms.uAngle.value = p.angle;
                  p.trailMat.uniforms.uOpacity.value = isCompactL2 ? 0.22 * hemi : 0.54;

                  if (p.ringMesh) {
                    p.ringMesh.visible = !isCompactL2;
                  }

                  // L4 卫星：仅在聚焦该行星时展开
                  const showSat = (state.level === 'planet' && state.activePlanet === p) || (state.level === 'system' && isL3Focus);
                  p.satGroup.visible = showSat;
                  if (showSat) {
                    p.satGroup.children.forEach((child) => {
                      if (child.userData.orbitR) {
                        child.userData.angle += child.userData.speed * dt;
                        const lx = Math.cos(child.userData.angle) * child.userData.orbitR;
                        const lz = Math.sin(child.userData.angle) * child.userData.orbitR;
                        child.position.set(lx, 0, lz);
                        tmpV.set(lx, 0, lz).applyQuaternion(sys.group.quaternion)
                          .multiplyScalar(sys.group.scale.x * p.mesh.scale.x).add(p.worldPos);
                        pointLayer.add(tmpV, child.userData.color, child.userData.color, 0.09 * sys.group.scale.x, 0.95, 0.0, 0.04, 40, child.userData.angle, 0.15);
                      }
                    });
                  }
                });

                // 90 颗小行星（点源）：严格仅在 L3/L4 聚焦恒星系时展现，整体缓慢公转
                if (isL3Focus) {
                  sys.beltRot += dt * 0.08;
                  const ca = Math.cos(sys.beltRot), sa = Math.sin(sys.beltRot);
                  for (let bi = 0; bi < sys.belt.length; bi++) {
                    const rock = sys.belt[bi];
                    const ang = rock.a + sys.beltRot;
                    tmpV.set(Math.cos(ang) * rock.r, rock.y, Math.sin(ang) * rock.r)
                      .applyQuaternion(sys.group.quaternion)
                      .multiplyScalar(sys.group.scale.x)
                      .add(sys.currentPos);
                    pointLayer.add(tmpV, rock.col, rock.col, rock.size * sys.group.scale.x * 1.0, 0.85, 0.0, 0.10, 18, rock.a, 0.12);
                  }
                }
              }

              // L3/L4 行星间动态发光关系弧（实时跟随公转行星世界坐标）
              sys.planetArcObjs.forEach((pArc) => {
                pArc.mesh.visible = isL3Focus;
                if (isL3Focus) {
                  const pA = sys.planetsObjs[pArc.idxA].worldPos;
                  const pB = sys.planetsObjs[pArc.idxB].worldPos;
                  const mid = pA.clone().add(pB).multiplyScalar(0.5);
                  const liftDir = sys.currentPos.clone().normalize();
                  const lift = 0.28 + pA.distanceTo(pB) * 0.14;
                  const c1 = pA.clone().lerp(mid, 0.65).addScaledVector(liftDir, lift);
                  const c2 = pB.clone().lerp(mid, 0.65).addScaledVector(liftDir, lift);

                  pArc.mesh.material.uniforms.uStart.value.copy(pA);
                  pArc.mesh.material.uniforms.uCtrl1.value.copy(c1);
                  pArc.mesh.material.uniforms.uCtrl2.value.copy(c2);
                  pArc.mesh.material.uniforms.uEnd.value.copy(pB);
                  pArc.mesh.material.uniforms.uTime.value = t;

                  const isRelatedL4 = state.level !== 'planet'
                    || (state.activePlanet && (state.activePlanet.index === pArc.idxA || state.activePlanet.index === pArc.idxB));
                  pArc.mesh.material.uniforms.uOpacity.value = isRelatedL4 ? 0.88 : 0.16;
                }
              });
            });

            // 引力场占位点云：统一更新位置与亮度（展开后外围球面整体压暗）
            gravityField.update(t, camDir, dustG, isL1 ? 1.0 : (inFocus ? 0.32 : 0.6));

            // 5) 更新潜入内层隐形球壳的泛红严重偏差分支
            const redVis = THREE.MathUtils.smoothstep(hist, 0.30, 0.72);
            redArcObjects.forEach((arc) => {
              setInnerShellArcUniforms(arc.mesh.material, arc.fromSys.currentPos, arc.toSys.currentPos, arc.shellR);
              arc.mesh.material.uniforms.uTime.value = t;
              const dimRed = (hasQuery && !state.queryIds.includes(arc.fromSys.id)) || (isL3orL4 && state.activeSystem !== arc.fromSys);
              const offFocus = inFocus && !(state.focus.sysSet.has(arc.fromSys) && state.focus.sysSet.has(arc.toSys));
              arc.mesh.material.uniforms.uOpacity.value = offFocus ? 0.0 : (dimRed ? 0.18 : 0.90) * redVis;
            });

            // 6) 更新查询前景定向光流弧
            queryArcObjects.forEach((qa) => {
              const pA = qa.a.currentPos;
              const pB = qa.b.currentPos;
              const lift = qa.focus ? R0 + FOCUS.lift + 0.10 + 0.06 * pA.distanceTo(pB) : R0 + 1.2;
              const c1 = pA.clone().lerp(pB, 0.33).normalize().multiplyScalar(lift);
              const c2 = pA.clone().lerp(pB, 0.67).normalize().multiplyScalar(lift);
              qa.mesh.material.uniforms.uStart.value.copy(pA);
              qa.mesh.material.uniforms.uCtrl1.value.copy(c1);
              qa.mesh.material.uniforms.uCtrl2.value.copy(c2);
              qa.mesh.material.uniforms.uEnd.value.copy(pB);
              qa.mesh.material.uniforms.uTime.value = t;
              qa.mesh.material.uniforms.uOpacity.value = qa.focus ? qa.op : 0.90;
            });

            // 6b) 渲染星座聚焦图层：实时跟随真实恒星的飞行轨迹更新星环、定向星轨、箭头与星光脉冲
            constellationGroup.visible = inFocus;
            if (inFocus) {
              const hov = state.focusHover;
              const upCol = new THREE.Color('#fbbf24');
              const downCol = new THREE.Color('#38bdf8');
              const hovUp = new Set();
              const hovDown = new Set();
              if (hov) {
                constellationState.edges.forEach((ce) => {
                  if (ce.b === hov) hovUp.add(ce.a);
                  if (ce.a === hov) hovDown.add(ce.b);
                });
              }
              constellationState.nodes.forEach((cn) => {
                const pos = cn.sys.currentPos;
                const isHov = hov === cn.sys;
                const isUp = hov && hovUp.has(cn.sys);
                const isDown = hov && hovDown.has(cn.sys);
                const dim = hov && !isHov && !isUp && !isDown;
                const starOp = dim ? 0.22 : (isHov ? 1.0 : (cn.isCore ? 0.98 : 0.72));
                const starScale = (isHov ? 1.38 : (cn.isCore ? 1.05 : 0.62)) * (dim ? 0.72 : 1.0);
                const coreTint = isUp ? upCol : (isDown ? downCol : cn.col);
                pointLayer.add(
                  pos,
                  coreTint.clone().lerp(WHITE, isHov ? 0.55 : 0.25),
                  WHITE,
                  starScale,
                  starOp,
                  cn.isCore || isHov ? 0.78 : 0.35,
                  cn.isCore || isHov ? 1.0 : 0.65,
                  180,
                  0.5
                );
                cn.ringLine.position.copy(pos);
                cn.ringLine.quaternion.setFromUnitVectors(UP, pos.clone().normalize());
                cn.picker.position.copy(pos);
                cn.ringLine.material.opacity = dim ? 0.06 : (isHov ? 0.95 : (isUp || isDown ? 0.85 : cn.ringBaseOp));
                cn.ringLine.material.color.copy(isUp ? upCol : (isDown ? downCol : cn.ringColor));
              });
              const pA = new THREE.Vector3(), pB = new THREE.Vector3(), pMid = new THREE.Vector3();
              const pCur = new THREE.Vector3(), pTip = new THREE.Vector3(), pPrev = new THREE.Vector3();
              const eDir = new THREE.Vector3(), eSide = new THREE.Vector3(), eNorm = new THREE.Vector3();
              const Rs = R0 + FOCUS.lift;
              constellationState.edges.forEach((ce) => {
                pA.copy(ce.a.currentPos);
                pB.copy(ce.b.currentPos);
                const chord = pA.distanceTo(pB);
                if (chord < 1e-4) return;
                pMid.copy(pA).add(pB).multiplyScalar(0.5);
                eNorm.copy(pMid).normalize();
                eDir.copy(pB).sub(pA).normalize();
                eSide.crossVectors(eNorm, eDir).normalize();
                pMid.addScaledVector(eSide, chord * ce.bowSign);
                pMid.normalize().multiplyScalar(Rs - (ce.back ? 0.14 : 0.02));

                const posArr = ce.line.geometry.attributes.position.array;
                const segs = ce.segs;
                const rEdge = Rs - (ce.back ? 0.06 : 0.01);
                for (let i = 0; i <= segs; i++) {
                  const u = i / segs;
                  const inv = 1 - u;
                  pCur.set(
                    inv * inv * pA.x + 2 * inv * u * pMid.x + u * u * pB.x,
                    inv * inv * pA.y + 2 * inv * u * pMid.y + u * u * pB.y,
                    inv * inv * pA.z + 2 * inv * u * pMid.z + u * u * pB.z
                  ).normalize().multiplyScalar(rEdge);
                  posArr[i * 3] = pCur.x;
                  posArr[i * 3 + 1] = pCur.y;
                  posArr[i * 3 + 2] = pCur.z;
                  if (i === segs - 2) pTip.copy(pCur);
                  if (i === segs - 3) pPrev.copy(pCur);
                }
                ce.line.geometry.attributes.position.needsUpdate = true;

                // 更新终点方向箭头（紧贴内天穹指向被依赖方）
                eDir.copy(pTip).sub(pPrev).normalize();
                eNorm.copy(pTip).normalize();
                eSide.crossVectors(eNorm, eDir).normalize();
                const aLen = ce.strong ? 0.24 : 0.17;
                const aWid = ce.strong ? 0.10 : 0.075;
                const aArr = ce.arrow.geometry.attributes.position.array;
                aArr[0] = pTip.x - eDir.x * aLen + eSide.x * aWid;
                aArr[1] = pTip.y - eDir.y * aLen + eSide.y * aWid;
                aArr[2] = pTip.z - eDir.z * aLen + eSide.z * aWid;
                aArr[3] = pTip.x; aArr[4] = pTip.y; aArr[5] = pTip.z;
                aArr[6] = pTip.x - eDir.x * aLen - eSide.x * aWid;
                aArr[7] = pTip.y - eDir.y * aLen - eSide.y * aWid;
                aArr[8] = pTip.z - eDir.z * aLen - eSide.z * aWid;
                ce.arrow.geometry.attributes.position.needsUpdate = true;

                const isUpEdge = hov && ce.b === hov;
                const isDownEdge = hov && ce.a === hov;
                const dim = hov && !isUpEdge && !isDownEdge;
                const col = isUpEdge ? upCol : (isDownEdge ? downCol : ce.baseCol);
                const op = dim ? 0.06 : (isUpEdge || isDownEdge ? 0.95 : ce.baseOp);
                ce.line.material.color.copy(col);
                ce.line.material.opacity = op;
                ce.arrow.material.color.copy(col);
                ce.arrow.material.opacity = dim ? 0.05 : Math.min(1.0, op + 0.18);

                // 定向星光脉冲：沿 调用方 -> 被依赖方 流动
                if (!dim && (ce.strong || isUpEdge || isDownEdge || ce.back)) {
                  const u = (t * ce.speed + ce.phase) % 1;
                  const inv = 1 - u;
                  pCur.set(
                    inv * inv * pA.x + 2 * inv * u * pMid.x + u * u * pB.x,
                    inv * inv * pA.y + 2 * inv * u * pMid.y + u * u * pB.y,
                    inv * inv * pA.z + 2 * inv * u * pMid.z + u * u * pB.z
                  ).normalize().multiplyScalar(rEdge);
                  pointLayer.add(
                    pCur,
                    col,
                    WHITE,
                    (isUpEdge || isDownEdge) ? 0.42 : (ce.strong ? 0.30 : 0.22),
                    (isUpEdge || isDownEdge) ? 0.95 : 0.75,
                    0.0, 0.7, 120, 0.2
                  );
                }
              });
            }

            // 7) 更新赤道 AI 舰队环带、巡航飞船与弯曲作业光束（聚焦时隐去，避免横穿星座图）
            equatorGroup.visible = !inFocus;
            eqRingMat.uniforms.uTime.value = t;
            eqRingMat.uniforms.uActiveRatio.value = state.activeAgentCount / aiShips.length;
            eqRingMat.uniforms.uConflict.value = state.writeConflict ? 1.0 : 0.0;

            const activeShipList = aiShips.filter((s) => s.active);
            const activeCount = Math.max(activeShipList.length, 1);
            aiShips.forEach((ship, idx) => {
              ship.group.visible = ship.active && !inFocus;
              if (!ship.active || !ship.targetSys) return;

              const slotIndex = activeShipList.indexOf(ship);
              const baseAngle = (slotIndex / activeCount) * Math.PI * 2 + t * ship.speed;
              const bobY = Math.sin(t * 1.8 + idx * 1.7) * 0.24;
              const nextAngle = baseAngle + 0.04;

              ship.pos.set(
                Math.cos(baseAngle) * R_EQUATOR_RING,
                bobY,
                Math.sin(baseAngle) * R_EQUATOR_RING
              );
              const aheadPos = new THREE.Vector3(
                Math.cos(nextAngle) * R_EQUATOR_RING,
                Math.sin(t * 1.8 + idx * 1.7 + 0.08) * 0.24,
                Math.sin(nextAngle) * R_EQUATOR_RING
              );

              ship.group.position.copy(ship.pos);
              ship.group.lookAt(aheadPos);
              ship.group.rotateZ(0.18);

              const thrusterPulse = 0.62 + 0.26 * Math.sin(t * 9.0 + idx * 2.1);
              ship.engineSprites.forEach((sp) => sp.scale.setScalar(thrusterPulse));

              const targetPos = ship.targetSys.currentPos;
              const c1 = ship.pos.clone().lerp(targetPos, 0.34).normalize().multiplyScalar(R0 + 3.4);
              const c2 = ship.pos.clone().lerp(targetPos, 0.72).normalize().multiplyScalar(R0 + 2.2);
              ship.beamArc.material.uniforms.uStart.value.copy(ship.pos);
              ship.beamArc.material.uniforms.uCtrl1.value.copy(c1);
              ship.beamArc.material.uniforms.uCtrl2.value.copy(c2);
              ship.beamArc.material.uniforms.uEnd.value.copy(targetPos);
              ship.beamArc.material.uniforms.uTime.value = t;
              const dimBeam = isL3orL4 && state.activeSystem !== ship.targetSys;
              ship.beamArc.material.uniforms.uOpacity.value = inFocus ? 0.0 : (dimBeam ? 0.16 : (0.58 + slowBreath * 0.34));
            });

            pointLayer.end();

            // 8) 刷新防碰撞路标与背面雷达
            updateOverlayLabels(camDir);
            renderer.render(scene, camera);
          }

          animate();
        } catch (err) {
          console.error('Celestial KG init error:', err);
          showToast('渲染初始化失败：' + (err && err.message ? err.message : '未知错误'));
        }
      }

      if (document.readyState === 'complete') {
        init();
      } else {
        window.addEventListener('load', init);
      }
    })();
  