/* PICO Atlas bridge — browser port of the native PICO spatial dependency-tree builder.
 *
 * Directly derived from:
 *   frontends/pico/app/src/main/java/.../visualization/dependency3d/PicoDependencyAtlas.kt
 *     - DependencyAtlasDecoder.decodeFacts()
 *     - DependencyAtlasSceneBuilder.build()
 *     - moduleColor(), mixColor(), StableRandom, scc + tree layout + point-cloud generation
 *
 * The untouched Kotlin source and the original JSON snapshots live in
 *   reference/pico-source/PicoDependencyAtlas.kt and assets/pico/dependency-3d-atlas.json
 * No PICO source file is modified by this project.
 */
(function () {
  'use strict';

  const PICO = (window.PICO = window.PICO || {});
  const PI = Math.PI;
  const TAU = Math.PI * 2;

  function cmpStr(a, b) {
    a = String(a == null ? '' : a);
    b = String(b == null ? '' : b);
    return a < b ? -1 : a > b ? 1 : 0;
  }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  // ---- PICO StableRandom: exact 32-bit integer equivalent -------------------
  function StableRandom(seed) {
    this.state = (seed + 0x6D2B79F5) | 0;
  }
  StableRandom.prototype.next = function () {
    this.state = (this.state + 0x6D2B79F5) | 0;
    let value = this.state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  StableRandom.prototype.gaussian = function () {
    const first = Math.max(0.000001, this.next());
    const second = this.next();
    return Math.sqrt(-2 * Math.log(first)) * Math.cos(TAU * second);
  };
  function stableUnit(seed) {
    let value = (seed + 0x6D2B79F5) | 0;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  }

  // ---- Decoder -------------------------------------------------------------
  function moduleLabels(paths) {
    // PICO: shortest unambiguous suffix for every module path.
    const slash = paths.map((p) => p.lastIndexOf('/'));
    const labels = paths.map((p, i) => p.substring(slash[i] + 1));
    let active = paths.map((_, i) => i);
    while (active.length) {
      const counts = new Map();
      active.forEach((i) => counts.set(labels[i], (counts.get(labels[i]) || 0) + 1));
      active = active.filter((i) => slash[i] >= 0 && counts.get(labels[i]) > 1);
      active.forEach((i) => {
        slash[i] = paths[i].lastIndexOf('/', slash[i] - 1);
        labels[i] = paths[i].substring(slash[i] + 1);
      });
    }
    return labels.map((label, i) => (paths[i] === '' ? '.' : label));
  }

  function decodeDependencyAtlas(raw) {
    const graph = raw.graph || {};
    const facts = raw.facts || {};
    const graphModules = (graph.modules || []).slice().sort((a, b) => cmpStr(a.path, b.path) || cmpStr(a.id, b.id));
    const fileModule = graph.fileModules || {};
    const factFiles = facts.files || [];

    const byModuleId = new Map();
    let skippedFiles = 0;
    factFiles.forEach((file) => {
      const id = fileModule[file.path];
      if (!id) { skippedFiles++; return; }
      if (!byModuleId.has(id)) byModuleId.set(id, []);
      byModuleId.get(id).push(file);
    });

    const present = graphModules.filter((m) => (byModuleId.get(m.id) || []).length > 0);
    const labels = moduleLabels(present.map((m) => (m.path || (m.label === '(root)' ? '' : m.label || ''))));
    const modules = present.map((m, i) => ({
      id: m.id,
      path: m.path,
      label: labels[i],
      fanIn: Number(m.fanIn || 0),
      fanOut: Number(m.fanOut || 0),
    }));

    const files = [];
    const fileIndexByPath = new Map();
    present.forEach((m, mi) => {
      const rows = (byModuleId.get(m.id) || []).slice().sort((a, b) => cmpStr(a.path, b.path));
      rows.forEach((row) => {
        fileIndexByPath.set(row.path, files.length);
        files.push({
          path: row.path,
          moduleIndex: mi,
          loc: Number(row.loc || 0),
          role: row.role || 'source',
        });
      });
    });

    const imports = (facts.imports || []).map((item) => ({
      fromPath: item.from || '',
      specifier: item.specifier || '',
      toPath: item.to && item.to !== 'null' ? item.to : null,
      line: Number(item.line || 0),
      kind: item.kind || '',
      resolved: !!item.resolved,
      bindings: (item.bindings || []).map(String),
    }));

    const uniqueEdges = new Map();
    imports.forEach((item) => {
      if (!item.resolved) return;
      const from = fileIndexByPath.get(item.fromPath);
      const to = fileIndexByPath.get(item.toPath);
      if (from == null || to == null || from === to) return;
      const key = from + ':' + to;
      uniqueEdges.set(key, (uniqueEdges.get(key) || 0) + 1);
    });
    const edges = Array.from(uniqueEdges.entries())
      .map(([key, count]) => {
        const [fromFile, toFile] = key.split(':').map(Number);
        return { fromFile, toFile, importCount: count };
      })
      .sort((a, b) => a.fromFile - b.fromFile || a.toFile - b.toFile);

    const functions = (facts.functions || []).map((item) => {
      const fileIndex = fileIndexByPath.get(item.file);
      if (fileIndex == null) return null;
      return {
        fileIndex,
        name: item.qualname || item.name || '',
        line: Number(item.line || 0),
        endLine: Number(item.endLine || item.line || 0),
        complexity: Number(item.complexity != null ? item.complexity : 1),
        nesting: Number(item.nesting || 0),
        fingerprint: item.fingerprint || '',
      };
    }).filter(Boolean).sort((a, b) => a.fileIndex - b.fileIndex || a.line - b.line || cmpStr(a.name, b.name));

    return {
      modules,
      files,
      edges,
      functions,
      imports,
      stats: {
        sourceFiles: factFiles.length,
        includedFiles: files.length,
        skippedFiles,
        modules: modules.length,
        imports: imports.length,
        resolvedImports: imports.filter((i) => i.resolved).length,
        functions: functions.length,
        parseErrors: (facts.parse_errors || []).length,
        totalLoc: files.reduce((s, f) => s + f.loc, 0),
      },
    };
  }

  // ---- Build scene data (faithful port of DependencyAtlasSceneBuilder.build) ----
  function buildDependencyAtlas(atlas) {
    const n = atlas.modules.length;
    const fileCount = atlas.files.length;
    const moduleEdges = Array.from({ length: n }, () => new Map());
    atlas.edges.forEach((edge) => {
      const from = atlas.files[edge.fromFile];
      const to = atlas.files[edge.toFile];
      if (!from || !to) return;
      const fm = from.moduleIndex;
      const tm = to.moduleIndex;
      if (fm === tm) return;
      moduleEdges[fm].set(tm, (moduleEdges[fm].get(tm) || 0) + edge.importCount);
    });

    // Tarjan strongly connected components (PICO order)
    const index = new Array(n).fill(-1);
    const low = new Array(n).fill(0);
    const stack = [];
    const onStack = new Array(n).fill(false);
    const components = [];
    let nextIndex = 0;
    function strongConnect(v) {
      index[v] = nextIndex;
      low[v] = nextIndex++;
      stack.push(v);
      onStack[v] = true;
      for (const target of moduleEdges[v].keys()) {
        if (index[target] < 0) {
          strongConnect(target);
          low[v] = Math.min(low[v], low[target]);
        } else if (onStack[target]) {
          low[v] = Math.min(low[v], index[target]);
        }
      }
      if (low[v] === index[v]) {
        const component = [];
        let item;
        do {
          item = stack.pop();
          onStack[item] = false;
          component.push(item);
        } while (item !== v);
        components.push(component);
      }
    }
    for (let v = 0; v < n; v++) if (index[v] < 0) strongConnect(v);

    const componentOf = new Array(n).fill(0);
    components.forEach((members, ci) => members.forEach((m) => { componentOf[m] = ci; }));
    const componentLayer = new Array(components.length).fill(-1);
    function layerOf(component) {
      if (componentLayer[component] >= 0) return componentLayer[component];
      componentLayer[component] = 0;
      components[component].forEach((module) => {
        for (const dependency of moduleEdges[module].keys()) {
          const dc = componentOf[dependency];
          if (dc !== component) componentLayer[component] = Math.max(componentLayer[component], layerOf(dc) + 1);
        }
      });
      return componentLayer[component];
    }
    components.forEach((_, ci) => layerOf(ci));
    const layer = atlas.modules.map((_, i) => componentLayer[componentOf[i]]);

    const locByModule = new Array(n).fill(0);
    atlas.files.forEach((file) => { if (file.moduleIndex >= 0 && file.moduleIndex < n) locByModule[file.moduleIndex] += file.loc; });

    const incoming = Array.from({ length: n }, () => []);
    moduleEdges.forEach((edges, from) => edges.forEach((_, to) => incoming[to].push(from)));
    const reach = atlas.modules.map((_, source) => {
      const visited = new Array(n).fill(false);
      const queue = [source];
      visited[source] = true;
      let count = 0;
      while (queue.length) {
        const node = queue.pop();
        incoming[node].forEach((dependency) => {
          if (!visited[dependency]) { visited[dependency] = true; queue.push(dependency); count++; }
        });
      }
      return count;
    });

    let trunk = -1;
    for (let i = 0; i < n; i++) {
      if (trunk < 0 || reach[i] > reach[trunk] ||
          (reach[i] === reach[trunk] && atlas.modules[i].fanIn > atlas.modules[trunk].fanIn) ||
          (reach[i] === reach[trunk] && atlas.modules[i].fanIn === atlas.modules[trunk].fanIn && locByModule[i] > locByModule[trunk])) {
        trunk = i;
      }
    }

    const parent = new Array(n).fill(-1);
    const inTree = new Array(n).fill(false);
    const order = [];
    function addTree(root) {
      if (inTree[root]) return;
      inTree[root] = true;
      order.push(root);
      while (true) {
        let selected = -1;
        let selectedParent = -1;
        let selectedWeight = -1;
        for (let module = 0; module < n; module++) {
          if (inTree[module]) continue;
          for (const [dependency, weight] of moduleEdges[module]) {
            if (!inTree[dependency]) continue;
            let better = weight > selectedWeight;
            if (!better && weight === selectedWeight) {
              better = reach[dependency] > (selectedParent >= 0 ? reach[selectedParent] : -1) ||
                (reach[dependency] === (selectedParent >= 0 ? reach[selectedParent] : -1) &&
                  cmpStr(atlas.modules[module].label, selected >= 0 ? atlas.modules[selected].label : '\uffff') < 0);
            }
            if (better) {
              selected = module;
              selectedParent = dependency;
              selectedWeight = weight;
            }
          }
        }
        if (selected < 0) break;
        parent[selected] = selectedParent;
        inTree[selected] = true;
        order.push(selected);
      }
    }
    if (n > 0) addTree(trunk);
    while (order.length < n) {
      const rest = [];
      for (let i = 0; i < n; i++) if (!inTree[i]) rest.push(i);
      let roots = rest.filter((module) => {
        for (const dep of moduleEdges[module].keys()) {
          if (rest.includes(dep) && componentOf[dep] !== componentOf[module]) return false;
        }
        return true;
      });
      if (!roots.length) roots = rest;
      let root = -1;
      for (const candidate of roots) {
        if (root < 0 || reach[candidate] > reach[root] ||
            (reach[candidate] === reach[root] && locByModule[candidate] > locByModule[root])) root = candidate;
      }
      if (root < 0) break;
      addTree(root);
    }

    const children = Array.from({ length: n }, () => []);
    order.forEach((module) => { if (parent[module] >= 0) children[parent[module]].push(module); });
    const subtreeWeight = new Array(n).fill(0);
    function weight(module) {
      if (subtreeWeight[module] > 0) return subtreeWeight[module];
      let value = Math.sqrt(locByModule[module] + 400);
      children[module].forEach((child) => { value += weight(child); });
      subtreeWeight[module] = value;
      return value;
    }
    for (let i = 0; i < n; i++) weight(i);

    function rootOf(start) {
      let current = start;
      while (parent[current] >= 0) current = parent[current];
      return current;
    }
    const rank = new Array(n).fill(0);
    order.forEach((module) => {
      const p = parent[module];
      if (p < 0) rank[module] = 0;
      else if (componentOf[module] === componentOf[p]) rank[module] = rank[p] + 1;
      else rank[module] = Math.max(rank[p] + 1, layer[module] - layer[rootOf(module)]);
    });

    const positions = new Float32Array(n * 3);
    const trunkY = 1.7;
    const layerY = (v) => (v <= 0 ? 0 : trunkY + 0.25 + (v - 1) * 0.8);
    const crownRadius = (v) => [0, 1.2, 1.6, 1.55, 1.25, 0.9][clamp(v | 0, 0, 5)];
    function put3(arr, index, x, y, z) { arr[index * 3] = x; arr[index * 3 + 1] = y; arr[index * 3 + 2] = z; }
    function get3(arr, index) { return { x: arr[index * 3], y: arr[index * 3 + 1], z: arr[index * 3 + 2] }; }

    function place(module, a0, a1) {
      const kids = children[module].slice().sort((a, b) => weight(b) - weight(a) || cmpStr(atlas.modules[a].label, atlas.modules[b].label));
      if (!kids.length) return;
      const mixed = [];
      let left = 0, right = kids.length - 1;
      while (left <= right) {
        mixed.push(kids[left++]);
        if (left <= right) mixed.push(kids[right--]);
      }
      const total = Math.max(1, mixed.reduce((s, child) => s + weight(child), 0));
      let angle = a0;
      mixed.forEach((child, index) => {
        const span = (a1 - a0) * weight(child) / total;
        const mid = angle + span / 2;
        const random = new StableRandom(child * 7919 + 13);
        const radius = crownRadius(rank[child]) * (0.86 + 0.28 * random.next());
        const jitter = (random.next() - 0.5) * 0.29;
        put3(positions, child, Math.cos(mid) * radius, layerY(rank[child]) + jitter + (index % 2 === 0 ? -0.13 : 0.35), Math.sin(mid) * radius);
        place(child, angle, angle + span);
        angle += span;
      });
    }
    if (n > 0) {
      put3(positions, trunk, 0, trunkY, 0);
      place(trunk, 0, TAU);
      const roots = [];
      for (let i = 0; i < n; i++) if (parent[i] < 0 && i !== trunk) roots.push(i);
      roots.sort((a, b) => reach[b] - reach[a] || locByModule[b] - locByModule[a]);
      roots.forEach((root, index) => {
        const angle = PI * 0.25 + (index / Math.max(1, roots.length)) * TAU;
        put3(positions, root, Math.cos(angle) * 1.4, 0.2, Math.sin(angle) * 1.4);
        place(root, angle - 0.5, angle + 0.5);
      });
    }

    const filesByModule = Array.from({ length: n }, () => []);
    atlas.files.forEach((file, index) => { if (file.moduleIndex >= 0 && file.moduleIndex < n) filesByModule[file.moduleIndex].push(index); });
    const filePositions = new Float32Array(fileCount * 3);
    filesByModule.forEach((fileList, module) => {
      const center = get3(positions, module);
      const sorted = fileList.slice().sort((a, b) => atlas.files[b].loc - atlas.files[a].loc || cmpStr(atlas.files[a].path, atlas.files[b].path));
      if (module === trunk) {
        sorted.forEach((file, index) => {
          const y = 0.12 + ((index + 0.5) / Math.max(1, sorted.length)) * (trunkY - 0.18);
          const angle = index * 2.39996;
          const radius = (0.27 - 0.13 * (y / trunkY)) * 0.55;
          put3(filePositions, file, Math.cos(angle) * radius, y, Math.sin(angle) * radius);
        });
      } else {
        const radius = 0.30 + 0.0068 * Math.sqrt(locByModule[module]);
        const count = sorted.length;
        sorted.forEach((file, index) => {
          const t = count <= 1 ? 0.5 : (index + 0.5) / count;
          const phi = Math.acos(clamp(1 - 2 * t, -1, 1));
          const theta = index * 2.39996;
          const distance = count <= 1 ? 0 : radius * 0.62 * Math.cbrt((index + 0.6) / count);
          put3(filePositions, file,
            center.x + distance * Math.sin(phi) * Math.cos(theta),
            center.y + distance * Math.cos(phi) * 0.8,
            center.z + distance * Math.sin(phi) * Math.sin(theta));
        });
      }
    });

    const hazes = [];
    atlas.files.forEach((file) => { hazes.push(Math.max(1, Math.floor((file.loc + 3) / 4))); });
    const pointBreakdown = {
      functions: atlas.functions.length,
      files: fileCount,
      modules: n,
      locHaze: hazes.reduce((s, v) => s + v, 0),
      trunkBark: n > 0 ? 5200 : 0,
      branchParticles: 0,
      groundDust: n > 0 ? 900 : 0,
    };
    for (let child = 0; child < n; child++) {
      const p = parent[child];
      if (p >= 0) pointBreakdown.branchParticles += 160 + 30 * (moduleEdges[child].get(p) || 1);
    }
    pointBreakdown.total = pointBreakdown.functions + pointBreakdown.files + pointBreakdown.modules +
      pointBreakdown.locHaze + pointBreakdown.trunkBark + pointBreakdown.branchParticles + pointBreakdown.groundDust;

    // PICO moduleColor (HSV -> RGB, hue = (i*137.508 + 198) % 360)
    function moduleColor(i) {
      const hue = ((Math.max(0, i) * 137.508 + 198) % 360) / 60;
      const saturation = 0.66, light = 0.70;
      const chroma = (1 - Math.abs(2 * light - 1)) * saturation;
      const x = chroma * (1 - Math.abs((hue % 2) - 1));
      let base;
      switch (Math.floor(hue)) {
        case 0: base = [chroma, x, 0]; break;
        case 1: base = [x, chroma, 0]; break;
        case 2: base = [0, chroma, x]; break;
        case 3: base = [0, x, chroma]; break;
        case 4: base = [x, 0, chroma]; break;
        default: base = [chroma, 0, x];
      }
      const offset = light - chroma / 2;
      return [base[0] + offset, base[1] + offset, base[2] + offset];
    }
    function mixColor(source, whiteAmount, saturation) {
      const average = (source[0] + source[1] + source[2]) / 3;
      return [0, 1, 2].map((index) => {
        const vivid = average + (source[index] - average) * saturation;
        return vivid * (1 - whiteAmount) + whiteAmount;
      });
    }
    const colors = Array.from({ length: n }, (_, i) => moduleColor(i));

    const total = pointBreakdown.total;
    const pPos = new Float32Array(total * 3);
    const pCol = new Float32Array(total * 3);
    const pSize = new Float32Array(total);
    const pAlpha = new Float32Array(total);
    const pPhase = new Float32Array(total);
    const pModule = new Float32Array(total);
    const pKind = new Uint8Array(total);
    let pCount = 0;
    function writePoint(x, y, z, color, size, alpha, phase, module, kind) {
      const o = pCount * 3;
      pPos[o] = x; pPos[o + 1] = y; pPos[o + 2] = z;
      pCol[o] = color[0]; pCol[o + 1] = color[1]; pCol[o + 2] = color[2];
      pSize[pCount] = size; pAlpha[pCount] = alpha; pPhase[pCount] = phase; pModule[pCount] = module;
      pKind[pCount] = kind;
      pCount++;
    }

    const functionsByFile = Array.from({ length: fileCount }, () => []);
    atlas.functions.forEach((fn, index) => { functionsByFile[fn.fileIndex].push(index); });
    atlas.files.forEach((file, fileIndex) => {
      const module = file.moduleIndex;
      const center = get3(filePositions, fileIndex);
      const sqrtLoc = Math.sqrt(file.loc);
      const spread = module === trunk ? 0.06 + 0.0015 * sqrtLoc : 0.10 + 0.0036 * sqrtLoc;
      const random = new StableRandom(fileIndex * 31 + 7);
      const scatter = (radius) => ({
        x: center.x + random.gaussian() * radius,
        y: center.y + random.gaussian() * radius,
        z: center.z + random.gaussian() * radius,
      });
      functionsByFile[fileIndex].forEach((fnIndex) => {
        const p = scatter(spread * 0.5);
        const fn = atlas.functions[fnIndex];
        const size = 2.6 + Math.sqrt(Math.max(0, fn.complexity)) * 0.6;
        writePoint(p.x, p.y, p.z, colors[module], size, 0.72, stableUnit(fnIndex * 17 + 19), module, 0);
      });
      const markerColor = mixColor(colors[module], 0.05, 0.8);
      writePoint(center.x, center.y, center.z, markerColor, 5.4 + Math.min(8, sqrtLoc * 0.025), 0.92, stableUnit(fileIndex * 97 + 5), module, 1);
      const hazeColor = mixColor(colors[module], 0.55, 0.58);
      for (let h = 0; h < hazes[fileIndex]; h++) {
        const p = scatter(spread * 0.85);
        writePoint(p.x, p.y, p.z, hazeColor, 1.7 + random.next() * 1.7, 0.15 + random.next() * 0.11, stableUnit((pCount + 1) * 31 + 29), module, 2);
      }
    });
    for (let module = 0; module < n; module++) {
      const c = get3(positions, module);
      writePoint(c.x, c.y, c.z, colors[module], 13 + Math.min(12, Math.sqrt(locByModule[module]) * 0.018), 0.98, stableUnit(module * 173 + 11), module, 3);
    }

    // Trunk bark and root flare
    const trunkRadius = (y) => 0.27 - 0.13 * (y / trunkY);
    const barkRandom = new StableRandom(99);
    const barkColor = [0.74, 0.57, 0.65];
    for (let i = 0; i < pointBreakdown.trunkBark; i++) {
      const y = barkRandom.next() * trunkY;
      const angle = barkRandom.next() * TAU;
      const radiusScale = 0.7 + barkRandom.next() * 0.35;
      const rootSlope = y < 0.25 ? 1.4 * barkRandom.next() : 0;
      const radius = trunkRadius(y) * radiusScale + (0.25 - y) * rootSlope;
      writePoint(Math.cos(angle) * radius, y, Math.sin(angle) * radius, barkColor, 1.3 + barkRandom.next() * 1.1, 0.32, stableUnit(i + 99), trunk, 4);
    }

    // Spanning-tree branches: softly glowing, direction-weighted particle streams.
    function cubic(a, b, c, d, t) {
      const u = 1 - t;
      return {
        x: u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t * t * t * d.x,
        y: u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t * t * t * d.y,
        z: u * u * u * a.z + 3 * u * u * t * b.z + 3 * u * t * t * c.z + t * t * t * d.z,
      };
    }
    // A very fine branch centreline (same PICO cubic control points as the particle streams)
    // is added purely for legibility in the 16:9 frame.
    const branchLinePos = [];
    const branchLineCol = [];
    function writeBranchLine(a, b, c, d, color) {
      const steps = 30;
      for (let s = 0; s < steps; s++) {
        const p0 = cubic(a, b, c, d, s / steps);
        const p1 = cubic(a, b, c, d, (s + 1) / steps);
        branchLinePos.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
        branchLineCol.push(color[0], color[1], color[2], color[0], color[1], color[2]);
      }
    }
    for (let child = 0; child < n; child++) {
      const p = parent[child];
      if (p < 0) continue;
      const target = get3(positions, child);
      const from = p === trunk ? { x: target.x * 0.08, y: trunkY - 0.12, z: target.z * 0.08 } : get3(positions, p);
      const dx = target.x - from.x;
      const dz = target.z - from.z;
      const c1 = { x: from.x + dx * 0.45 * 0.3, y: from.y + (target.y - from.y) * 0.55 + 0.12, z: from.z + dz * 0.45 * 0.3 };
      const c2 = { x: target.x - dx * 0.45 * 0.35, y: target.y - 0.22, z: target.z - dz * 0.45 * 0.35 };
      const random = new StableRandom(child * 104729);
      const edgeWeight = moduleEdges[child].get(p) || 1;
      const thickness = 0.01 + 0.011 * Math.sqrt(edgeWeight);
      const color = mixColor(colors[child], 0.16, 0.72);
      writeBranchLine(from, c1, c2, target, mixColor(colors[child], 0.34, 0.88));
      const count = 160 + 30 * edgeWeight;
      for (let i = 0; i < count; i++) {
        const t = random.next();
        const point = cubic(from, c1, c2, target, t);
        const radius = thickness * (1 - 0.55 * t);
        writePoint(point.x + random.gaussian() * radius, point.y + random.gaussian() * radius, point.z + random.gaussian() * radius,
          color, 1.2 + random.next() * 1.1, 0.36, t, child, 5);
      }
    }

    // Ground dust
    const groundRandom = new StableRandom(7);
    const groundColor = [0.48, 0.43, 0.54];
    for (let i = 0; i < pointBreakdown.groundDust; i++) {
      const angle = groundRandom.next() * TAU;
      const radius = Math.sqrt(groundRandom.next()) * 1.75;
      writePoint(Math.cos(angle) * radius, -0.01 + groundRandom.next() * 0.02, Math.sin(angle) * radius, groundColor, 1.2, 0.14, stableUnit(i + 7), -1, 6);
    }

    // Browser-side summary threads: non-tree module dependencies as quadratic curves.
    const threadPairs = [];
    moduleEdges.forEach((edges, from) => {
      edges.forEach((_, target) => { if (parent[from] !== target) threadPairs.push([from, target]); });
    });
    const THREAD_SEGMENTS = 24;
    const importLinePositions = new Float32Array(threadPairs.length * THREAD_SEGMENTS * 6);
    const importLineColors = new Float32Array(threadPairs.length * THREAD_SEGMENTS * 6);
    function quadratic(a, b, c, t) {
      const u = 1 - t;
      return {
        x: u * u * a.x + 2 * u * t * b.x + t * t * c.x,
        y: u * u * a.y + 2 * u * t * b.y + t * t * c.y,
        z: u * u * a.z + 2 * u * t * b.z + t * t * c.z,
      };
    }
    threadPairs.forEach(([from, to], index) => {
      const a = get3(positions, from);
      const b = get3(positions, to);
      const dist = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
      const control = { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 + 0.15 + dist * 0.12, z: (a.z + b.z) * 0.5 };
      const base = index * THREAD_SEGMENTS * 6;
      for (let s = 0; s < THREAD_SEGMENTS; s++) {
        const t0 = s / THREAD_SEGMENTS;
        const t1 = (s + 1) / THREAD_SEGMENTS;
        const p0 = quadratic(a, control, b, t0);
        const p1 = quadratic(a, control, b, t1);
        const o = base + s * 6;
        importLinePositions[o] = p0.x; importLinePositions[o + 1] = p0.y; importLinePositions[o + 2] = p0.z;
        importLinePositions[o + 3] = p1.x; importLinePositions[o + 4] = p1.y; importLinePositions[o + 5] = p1.z;
        const c = colors[from];
        importLineColors[o] = c[0] * 0.55; importLineColors[o + 1] = c[1] * 0.55; importLineColors[o + 2] = c[2] * 0.55;
        importLineColors[o + 3] = c[0] * 0.55; importLineColors[o + 4] = c[1] * 0.55; importLineColors[o + 5] = c[2] * 0.55;
      }
    });

    return {
      atlas,
      trunkIndex: trunk,
      modulePositions: positions,
      filePositions,
      moduleColors: colors,
      moduleEdges,
      moduleParents: parent,
      moduleRanks: rank,
      threadPairs,
      importLinePositions,
      importLineColors,
      branchLinePositions: new Float32Array(branchLinePos),
      branchLineColors: new Float32Array(branchLineCol),
      pointPositions: pPos,
      pointColors: pCol,
      pointSizes: pSize,
      pointAlphas: pAlpha,
      pointPhases: pPhase,
      pointModules: pModule,
      pointKinds: pKind,
      pointCount: pCount,
      pointBreakdown,
      locByModule,
    };
  }

  // ---- Three.js group -------------------------------------------------------
  function createAtlasTree(raw, THREE, opts) {
    opts = opts || {};
    const atlas = decodeDependencyAtlas(raw);
    const built = buildDependencyAtlas(atlas);
    const group = new THREE.Group();
    group.name = 'pico_dependency_tree';

    // PICO's 81k points include 17.8k function points + 41k LOC haze; keep them as an aura,
    // while giving the planted-tree skeleton (branch particles, bark, module markers) the visual lead.
    // kind 6 (ground dust ring) is disabled: the tree now grows straight from the desktop
    const kindAlpha = [0.34, 0.56, 0.08, 1.0, 0.82, 0.78, 0.0];
    const kindSize = [0.88, 1.12, 0.70, 2.05, 1.85, 2.10, 0.80];
    const adjSize = new Float32Array(built.pointCount);
    const adjAlpha = new Float32Array(built.pointCount);
    for (let i = 0; i < built.pointCount; i++) {
      const k = built.pointKinds[i] || 0;
      adjSize[i] = built.pointSizes[i] * kindSize[k];
      adjAlpha[i] = built.pointAlphas[i] * kindAlpha[k];
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(built.pointPositions, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(built.pointColors, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(adjSize, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(adjAlpha, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(built.pointPhases, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: opts.pixelRatio || 1 },
        uSizeScale: { value: opts.pointScale || 7.2 },
        uOpacity: { value: 1.0 },
        uWarm: { value: 0.0 },
      },
      vertexShader: [
        'attribute vec3 aColor;',
        'attribute float aSize;',
        'attribute float aAlpha;',
        'attribute float aPhase;',
        'uniform float uTime;',
        'uniform float uPixelRatio;',
        'uniform float uSizeScale;',
        'varying vec3 vColor;',
        'varying float vAlpha;',
        'void main() {',
        '  vColor = aColor;',
        '  float pulse = 0.82 + 0.18 * sin(uTime * 1.15 + aPhase * 6.2831);',
        '  vAlpha = aAlpha * pulse;',
        '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
        '  gl_PointSize = clamp(aSize * uPixelRatio * uSizeScale / max(4.0, -mv.z), 1.0, 68.0);',
        '  gl_Position = projectionMatrix * mv;',
        '}',
      ].join('\n'),
      fragmentShader: [
        'uniform float uOpacity;',
        'varying vec3 vColor;',
        'varying float vAlpha;',
        'void main() {',
        '  vec2 c = gl_PointCoord - 0.5;',
        '  float d = length(c);',
        '  if (d > 0.5) discard;',
        '  float core = smoothstep(0.5, 0.0, d);',
        '  float glow = pow(core, 2.4);',
        '  vec3 col = vColor * (0.50 + 0.95 * glow);',
        '  gl_FragColor = vec4(col, vAlpha * (0.26 + 0.74 * core) * uOpacity);',
        '}',
      ].join('\n'),
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    points.renderOrder = 2;
    group.add(points);

    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(built.importLinePositions, 3));
    lineGeo.setAttribute('color', new THREE.BufferAttribute(built.importLineColors, 3));
    const lineMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.10,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const lines = new THREE.LineSegments(lineGeo, lineMat);
    lines.frustumCulled = false;
    lines.renderOrder = 1;
    group.add(lines);

    // PICO branch-centreline overlay: makes the planted spanning tree legible at poster scale.
    const branchGeo = new THREE.BufferGeometry();
    branchGeo.setAttribute('position', new THREE.BufferAttribute(built.branchLinePositions, 3));
    branchGeo.setAttribute('color', new THREE.BufferAttribute(built.branchLineColors, 3));
    const branchLines = new THREE.LineSegments(branchGeo, new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }));
    branchLines.frustumCulled = false;
    branchLines.renderOrder = 1;
    group.add(branchLines);


    function roundRectPath(ctx, x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
    }

    return {
      group,
      atlas,
      built,
      points,
      lines,
      branchLines,
      setPixelRatio(pr) { mat.uniforms.uPixelRatio.value = pr; },
      setSizeScale(scale) { mat.uniforms.uSizeScale.value = scale; },
      update(time) { mat.uniforms.uTime.value = time; },
    };
  }

  PICO.Atlas = {
    decodeDependencyAtlas,
    buildDependencyAtlas,
    createAtlasTree,
    moduleLabels: moduleLabels,
    _StableRandom: StableRandom,
    _stableUnit: stableUnit,
  };
})();
