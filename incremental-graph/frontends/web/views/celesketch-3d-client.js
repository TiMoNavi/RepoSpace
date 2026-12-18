(function () {
  const DATA = window.__CELESKETCH_DATA__;
  if (!DATA || !DATA.document || typeof THREE === 'undefined') return;
  const DOC = DATA.document;

  const THEME_COLORS = {
    'theme-1': 0x58e7ff,
    'theme-2': 0x90a8ff,
    'theme-3': 0xffbf5e,
    'theme-4': 0x45f2c8,
  };
  const CELL_SIZE = 1.7;
  const UNIT = 1.3;
  const HALF = UNIT * 0.5;

  function resolveColor(c) {
    if (!c) return 0xe8edf5;
    if (THEME_COLORS[c]) return THEME_COLORS[c];
    if (typeof c === 'string' && c.startsWith('#')) return parseInt(c.slice(1), 16) || 0x58e7ff;
    return 0x58e7ff;
  }

  const byId = new Map();
  const childrenByParent = new Map();
  for (const comp of DOC.components || []) {
    byId.set(comp.id, comp);
    const p = comp.parent || null;
    if (!childrenByParent.has(p)) childrenByParent.set(p, []);
    childrenByParent.get(p).push(comp);
  }

  function componentPath(id) {
    const out = [];
    const seen = new Set();
    let cur = byId.get(id);
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      out.push(cur);
      cur = cur.parent ? byId.get(cur.parent) : null;
    }
    return out.reverse();
  }

  // Three.js scene setup
  const host = document.getElementById('canvas-host');
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 400);

  // Orbit state (matches source VIEW_DIR = [0.62, 0.68, 0.95])
  let orbitYaw = 0.58;
  let orbitPitch = 0.54;
  let orbitDist = 14;
  let targetDist = 14;
  let targetYaw = orbitYaw;
  let targetPitch = orbitPitch;
  let focusCenter = new THREE.Vector3(0, 0, 0);

  // Starfield backdrop
  (function buildStars() {
    const count = 900;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const r = 70 + Math.random() * 80;
      const u = Math.random() * 2 - 1;
      const t = Math.random() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      pos[i * 3] = r * s * Math.cos(t);
      pos[i * 3 + 1] = r * u;
      pos[i * 3 + 2] = r * s * Math.sin(t);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({ color: 0xfff5dc, size: 0.42, transparent: true, opacity: 0.72, depthWrite: false });
    scene.add(new THREE.Points(geo, mat));
  })();

  // Circular holographic workbench base grid
  const workbenchGroup = new THREE.Group();
  scene.add(workbenchGroup);
  (function buildWorkbench() {
    const radius = 8.4;
    const ringGeo = new THREE.RingGeometry(radius - 0.045, radius + 0.045, 72);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x58e7ff, transparent: true, opacity: 0.42, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    workbenchGroup.add(ring);

    const step = 1.4;
    const pts = [];
    for (let k = -5; k <= 5; k++) {
      const o = k * step;
      if (Math.abs(o) >= radius * 0.94) continue;
      const hc = Math.sqrt(Math.max(0, (radius * 0.92) ** 2 - o * o));
      pts.push(new THREE.Vector3(-hc, 0, o), new THREE.Vector3(hc, 0, o));
      pts.push(new THREE.Vector3(o, 0, -hc), new THREE.Vector3(o, 0, hc));
    }
    const gridGeo = new THREE.BufferGeometry().setFromPoints(pts);
    const gridMat = new THREE.LineBasicMaterial({ color: 0x4bc5ff, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false });
    workbenchGroup.add(new THREE.LineSegments(gridGeo, gridMat));
  })();

  // Radial glow sprite texture cache
  const haloTextures = new Map();
  function getHaloTexture(hex) {
    if (haloTextures.has(hex)) return haloTextures.get(hex);
    const c = document.createElement('canvas');
    c.width = 128; c.height = 128;
    const ctx = c.getContext('2d');
    const r = (hex >> 16) & 255, g = (hex >> 8) & 255, b = hex & 255;
    const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
    grad.addColorStop(0, `rgba(${r},${g},${b},0.88)`);
    grad.addColorStop(0.25, `rgba(${r},${g},${b},0.46)`);
    grad.addColorStop(0.6, `rgba(${r},${g},${b},0.14)`);
    grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    haloTextures.set(hex, tex);
    return tex;
  }

  function makeShellMat(hex) {
    return new THREE.MeshBasicMaterial({
      color: new THREE.Color(hex).multiplyScalar(0.22),
      transparent: true, opacity: 0.42, depthWrite: false,
    });
  }
  function makeEdgeMat(hex, opacity = 0.95) {
    return new THREE.LineBasicMaterial({
      color: hex, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false,
    });
  }

  function buildComponentMesh(comp) {
    const hex = resolveColor(comp.color);
    const group = new THREE.Group();
    const shell = makeShellMat(hex);
    const edge = makeEdgeMat(hex);

    function addBox(w, h, d, y = 0) {
      const geo = new THREE.BoxGeometry(w, h, d);
      const m = new THREE.Mesh(geo, shell);
      m.position.y = y;
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo), edge);
      e.position.y = y;
      group.add(m, e);
    }
    function addCyl(r, h, segs, y = 0) {
      const geo = new THREE.CylinderGeometry(r, r, h, segs);
      const m = new THREE.Mesh(geo, shell);
      m.position.y = y;
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo), edge);
      e.position.y = y;
      group.add(m, e);
    }

    switch (comp.type) {
      case 'sql-database':
      case 'nosql-database':
        for (let i = -1; i <= 1; i++) addCyl(0.46, 0.28, comp.type === 'nosql-database' ? 6 : 24, i * 0.34);
        break;
      case 'cdn': {
        const sGeo = new THREE.SphereGeometry(0.52, 16, 12);
        group.add(new THREE.Mesh(sGeo, shell), new THREE.LineSegments(new THREE.WireframeGeometry(sGeo), makeEdgeMat(hex, 0.72)));
        group.userData.spinY = 0.25;
        break;
      }
      case 'cluster': {
        const offsets = [[-0.28, -0.22, -0.28], [0.28, -0.22, -0.28], [-0.28, -0.22, 0.28], [0.28, -0.22, 0.28], [0, 0.28, -0.32], [0.32, 0.28, 0], [0, 0.28, 0.32], [-0.32, 0.28, 0]];
        const g = new THREE.CylinderGeometry(0.15, 0.15, 0.16, 6);
        const eg = new THREE.EdgesGeometry(g);
        offsets.forEach(([x, y, z]) => {
          const m = new THREE.Mesh(g, shell); m.position.set(x, y, z);
          const l = new THREE.LineSegments(eg, edge); l.position.set(x, y, z);
          group.add(m, l);
        });
        group.userData.spinY = 0.22;
        break;
      }
      case 'queue': {
        const geo = new THREE.CylinderGeometry(0.36, 0.36, 1.05, 20);
        geo.rotateZ(Math.PI / 2);
        group.add(new THREE.Mesh(geo, shell), new THREE.LineSegments(new THREE.EdgesGeometry(geo), edge));
        break;
      }
      case 'client':
      case 'desktop-app':
        addBox(1.12, 0.72, 0.08, 0.08);
        if (comp.type === 'desktop-app') addBox(1.12, 0.08, 0.68, -0.32);
        break;
      case 'cache':
        addBox(0.95, 0.28, 0.68, -0.18);
        addBox(0.18, 0.52, 0.12, 0.25);
        break;
      case 'gpu':
        addBox(1.05, 0.44, 0.72, -0.05);
        addCyl(0.24, 0.06, 20, 0.22);
        break;
      default:
        addBox(0.86, 0.86, 0.86, 0);
        break;
    }

    // Two-tier additive glow halo
    const haloMat = new THREE.SpriteMaterial({ map: getHaloTexture(hex), blending: THREE.AdditiveBlending, transparent: true, opacity: 0.72, depthWrite: false });
    const halo = new THREE.Sprite(haloMat);
    halo.scale.set(2.8, 2.8, 1);
    group.add(halo);

    // Invisible hit box for crisp pointer picking
    const hit = new THREE.Mesh(new THREE.BoxGeometry(1.35, 1.35, 1.35), new THREE.MeshBasicMaterial({ visible: false }));
    hit.userData.componentId = comp.id;
    group.add(hit);

    return { group, hit };
  }

  let currentWorld = null;
  let selectedId = null;
  let worldGroup = null;
  let hitMeshes = [];
  let animatedWisps = [];
  let worldTransition = { active: false, t: 1, fromScale: 1, toScale: 1 };

  function projectWorldConnections(worldId) {
    const worldPath = worldId ? componentPath(worldId).map(c => c.id) : [];
    const kids = childrenByParent.get(worldId) || [];
    const kidById = new Map(kids.map(k => [k.id, k]));

    function resolveEnd(ep) {
      if (!ep || !ep.componentId) return null;
      const p = componentPath(ep.componentId).map(c => c.id);
      if (p.length > worldPath.length && worldPath.every((id, i) => p[i] === id)) {
        const localId = p[worldPath.length];
        if (kidById.has(localId)) return { kind: 'local', id: localId, comp: kidById.get(localId) };
      }
      return { kind: 'external', id: ep.componentId, comp: byId.get(ep.componentId) };
    }

    const out = [];
    for (const conn of DOC.connections || []) {
      const a = resolveEnd(conn.from);
      const b = resolveEnd(conn.to);
      if (!a || !b) continue;
      if (a.kind !== 'local' && b.kind !== 'local') continue;
      if (a.kind === 'local' && b.kind === 'local' && a.id === b.id) continue;
      out.push({ conn, a, b });
    }
    return out;
  }

  function renderWorld(worldId, transitionKind) {
    if (worldGroup) {
      scene.remove(worldGroup);
    }
    worldGroup = new THREE.Group();
    hitMeshes = [];
    animatedWisps = [];
    scene.add(worldGroup);

    const kids = childrenByParent.get(worldId) || [];
    const posMap = new Map();
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;

    for (const comp of kids) {
      const [gx, gy, gz] = comp.position || [0, 0, 0];
      const p = new THREE.Vector3(gx * CELL_SIZE, gy * CELL_SIZE, gz * CELL_SIZE);
      posMap.set(comp.id, p);
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
      minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
    }
    if (!kids.length) { minX = -2; maxX = 2; minY = -1; maxY = 1; minZ = -2; maxZ = 2; }
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const cz = (minZ + maxZ) * 0.5;

    for (const comp of kids) {
      const { group, hit } = buildComponentMesh(comp);
      const p = posMap.get(comp.id);
      group.position.set(p.x - cx, p.y - cy, p.z - cz);
      worldGroup.add(group);
      hitMeshes.push(hit);
    }

    const projectedConns = projectWorldConnections(worldId);
    for (let idx = 0; idx < projectedConns.length; idx++) {
      const { conn, a, b } = projectedConns[idx];
      const pA = a.kind === 'local' ? posMap.get(a.id).clone().sub(new THREE.Vector3(cx, cy, cz)) : null;
      const pB = b.kind === 'local' ? posMap.get(b.id).clone().sub(new THREE.Vector3(cx, cy, cz)) : null;
      let start = pA, end = pB;
      if (!start && end) {
        const dir = end.clone().normalize();
        if (dir.lengthSq() < 0.01) dir.set(-1, 0.3, 0);
        start = end.clone().addScaledVector(dir, 2.2);
      }
      if (!end && start) {
        const dir = start.clone().normalize();
        if (dir.lengthSq() < 0.01) dir.set(1, 0.3, 0);
        end = start.clone().addScaledVector(dir, 2.2);
      }
      if (!start || !end) continue;

      const mid = start.clone().lerp(end, 0.5);
      mid.y += (start.y === end.y ? 0.35 : 0);
      const curve = new THREE.CatmullRomCurve3([start, mid, end]);
      const colA = new THREE.Color(resolveColor(a.comp?.color));
      const colB = new THREE.Color(resolveColor(b.comp?.color));
      const tubeGeo = new THREE.TubeGeometry(curve, 24, 0.055, 8, false);
      const mat = new THREE.MeshBasicMaterial({
        color: colA.clone().lerp(colB, 0.5),
        transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false,
      });
      worldGroup.add(new THREE.Mesh(tubeGeo, mat));

      const coreGeo = new THREE.TubeGeometry(curve, 24, 0.02, 6, false);
      const coreMat = new THREE.MeshBasicMaterial({
        color: colB, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false,
      });
      worldGroup.add(new THREE.Mesh(coreGeo, coreMat));

      // Animated light wisp along the pipe
      const wisp = new THREE.Mesh(
        new THREE.SphereGeometry(0.085, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      worldGroup.add(wisp);
      animatedWisps.push({ mesh: wisp, curve, phase: (idx * 0.27) % 1, speed: 0.22 + (idx % 3) * 0.06 });
    }

    workbenchGroup.position.y = (minY - cy) - 1.15;
    const span = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 4.5);
    targetDist = Math.max(9.5, span * 1.48);

    worldTransition = {
      active: true,
      t: 0,
      fromScale: transitionKind === 'in' ? 0.22 : transitionKind === 'out' ? 1.55 : 0.88,
      toScale: 1,
    };
    worldGroup.scale.setScalar(worldTransition.fromScale);
    updateHud(kids.length, projectedConns.length);
  }

  // HUD bindings
  const elProject = document.getElementById('hud-project');
  const elStats = document.getElementById('hud-stats');
  const elCrumb = document.getElementById('crumb-path');
  const elHint = document.getElementById('crumb-hint');
  const btnBack = document.getElementById('btn-back');
  const btnEnter = document.getElementById('btn-enter');
  const btnReset = document.getElementById('btn-reset');
  const tooltip = document.getElementById('hover-tooltip');

  function updateHud(nodeCount, connCount) {
    elProject.textContent = DOC.name || 'Workspace';
    elStats.textContent = `${nodeCount} COMPONENTS · ${connCount} CONNECTIONS`;
    const path = currentWorld ? [DOC.name, ...componentPath(currentWorld).map(c => c.name)] : [DOC.name];
    elCrumb.textContent = path.join('  ›  ');
    btnBack.classList.toggle('hidden', !currentWorld);

    const sel = selectedId ? byId.get(selectedId) : null;
    const hasKids = sel && (childrenByParent.get(sel.id) || []).length > 0;
    btnEnter.classList.toggle('hidden', !hasKids);
    if (sel) {
      elHint.textContent = hasKids
        ? `${sel.name} · 双击或点击 Enter 递归展开`
        : `${sel.name} · ${sel.type.toUpperCase()}`;
      elHint.classList.add('active');
    } else {
      elHint.textContent = '拖拽旋转 · 滚轮缩放 · 点击节点检查 · 双击递归展开';
      elHint.classList.remove('active');
    }
  }

  btnBack.addEventListener('click', () => {
    if (!currentWorld) return;
    const path = componentPath(currentWorld);
    currentWorld = path.length > 1 ? path[path.length - 2].id : null;
    selectedId = null;
    renderWorld(currentWorld, 'out');
  });
  btnEnter.addEventListener('click', () => {
    if (!selectedId) return;
    if ((childrenByParent.get(selectedId) || []).length > 0) {
      currentWorld = selectedId;
      selectedId = null;
      renderWorld(currentWorld, 'in');
    }
  });
  btnReset.addEventListener('click', () => {
    targetYaw = 0.58; targetPitch = 0.54;
    renderWorld(currentWorld, 'init');
  });

  // Pointer orbit, zoom, hover, click & double-click drill-down
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let dragging = false, moved = 0, lastX = 0, lastY = 0;

  function pickAt(clientX, clientY) {
    pointer.x = (clientX / window.innerWidth) * 2 - 1;
    pointer.y = -(clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(hitMeshes, false);
    return hits.length ? hits[0].object.userData.componentId : null;
  }

  renderer.domElement.addEventListener('pointerdown', e => {
    dragging = true; moved = 0; lastX = e.clientX; lastY = e.clientY;
  });
  window.addEventListener('pointermove', e => {
    if (dragging) {
      const dx = e.clientX - lastX, dy = e.clientY - lastY;
      moved += Math.hypot(dx, dy);
      lastX = e.clientX; lastY = e.clientY;
      targetYaw -= dx * 0.0065;
      targetPitch = Math.max(-0.2, Math.min(1.25, targetPitch + dy * 0.0055));
      tooltip.classList.remove('visible');
    } else {
      const id = pickAt(e.clientX, e.clientY);
      const comp = id ? byId.get(id) : null;
      if (comp) {
        const kids = (childrenByParent.get(comp.id) || []).length;
        tooltip.innerHTML = `<div class="tt-name">${comp.name}</div><div class="tt-meta">${comp.type}${kids ? ` · ${kids} 子模块` : ''}</div>`;
        tooltip.style.left = `${e.clientX}px`;
        tooltip.style.top = `${e.clientY}px`;
        tooltip.classList.add('visible');
        renderer.domElement.style.cursor = 'pointer';
      } else {
        tooltip.classList.remove('visible');
        renderer.domElement.style.cursor = 'grab';
      }
    }
  });
  window.addEventListener('pointerup', e => {
    if (!dragging) return;
    dragging = false;
    if (moved < 6) {
      const id = pickAt(e.clientX, e.clientY);
      if (id) {
        if (selectedId === id && (childrenByParent.get(id) || []).length > 0) {
          currentWorld = id;
          selectedId = null;
          renderWorld(currentWorld, 'in');
        } else {
          selectedId = id;
          updateHud((childrenByParent.get(currentWorld) || []).length, projectWorldConnections(currentWorld).length);
        }
      } else {
        selectedId = null;
        updateHud((childrenByParent.get(currentWorld) || []).length, projectWorldConnections(currentWorld).length);
      }
    }
  });
  renderer.domElement.addEventListener('wheel', e => {
    e.preventDefault();
    targetDist = Math.max(4.5, Math.min(36, targetDist * (1 + e.deltaY * 0.001)));
  }, { passive: false });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  renderWorld(null, 'init');

  let prevTime = performance.now();
  function animate(now) {
    requestAnimationFrame(animate);
    const dt = Math.min((now - prevTime) / 1000, 0.05);
    prevTime = now;

    orbitYaw += (targetYaw - orbitYaw) * Math.min(1, dt * 8);
    orbitPitch += (targetPitch - orbitPitch) * Math.min(1, dt * 8);
    orbitDist += (targetDist - orbitDist) * Math.min(1, dt * 7);

    camera.position.set(
      focusCenter.x + orbitDist * Math.cos(orbitPitch) * Math.sin(orbitYaw),
      focusCenter.y + orbitDist * Math.sin(orbitPitch),
      focusCenter.z + orbitDist * Math.cos(orbitPitch) * Math.cos(orbitYaw),
    );
    camera.lookAt(focusCenter);

    if (worldTransition.active && worldGroup) {
      worldTransition.t = Math.min(1, worldTransition.t + dt * 3.0);
      const ease = 1 - Math.pow(1 - worldTransition.t, 3);
      worldGroup.scale.setScalar(worldTransition.fromScale + (worldTransition.toScale - worldTransition.fromScale) * ease);
      if (worldTransition.t >= 1) worldTransition.active = false;
    }

    if (worldGroup) {
      for (const child of worldGroup.children) {
        if (child.userData.spinY) child.rotation.y += child.userData.spinY * dt;
      }
    }
    for (const w of animatedWisps) {
      const rawPhase = (w.phase + Math.max(0, dt) * w.speed) % 1;
      w.phase = Number.isFinite(rawPhase) ? Math.min(0.9999, Math.max(0, (rawPhase + 1) % 1)) : 0;
      const pt = w.curve?.getPointAt?.(w.phase);
      if (pt) w.mesh.position.copy(pt);
    }

    renderer.render(scene, camera);
  }
  requestAnimationFrame(animate);
})();
