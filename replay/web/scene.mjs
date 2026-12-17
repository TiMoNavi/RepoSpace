// Stable positions for the four synthetic modules. Camera coordinates use +z
// towards the viewer. Perspective and occlusion use the same rotated depth.
const positions = {
  a: [-195, -79, 90], b: [-115, 94, -164],
  c: [121, -42, -90], d: [168, 95, 118],
};
const flat = { a: [165, 110], b: [225, 330], c: [535, 150], d: [610, 330] };

export function project(id, angle, pan = 0) {
  const [x, y, z] = positions[id];
  const t = angle * Math.PI / 180;
  const depth = z * Math.cos(t) - x * Math.sin(t);
  const scale = 830 / (830 - depth);
  return {
    x: 380 + (x * Math.cos(t) + z * Math.sin(t) - pan) * scale,
    y: 222 + y * scale, depth, r: 43 * scale,
  };
}

export function focus(graph, selected) {
  const incoming = graph.edges.filter(e => e.to === selected).map(e => e.from);
  const active = id => !selected || selected === id || incoming.includes(id);
  return { incoming, active };
}

export function renderGraph(svg, snapshot, state) {
  const { graph, drift } = snapshot;
  const spatial = state.view === 'space';
  const { active } = focus(graph, state.selected);
  const nodes = snapshot.space.ids.map(id => {
    const [x, y] = flat[id];
    return { id, ...(spatial ? project(id, state.angle, state.pan) : { x, y, depth: 0, r: 42 }) };
  }).sort((a, b) => a.depth - b.depth);
  const palette = [
    ['normal', '#9dcaff', '#4274d9', '#152e66'],
    ['selected', '#b2ffef', '#0bb198', '#073e4a'],
    ['dim', '#939db1', '#464f66', '#242838'],
    ['accent', '#b4afff', '#7463e2', '#2f226b'],
  ];
  const gradients = palette.map(([name, light, middle, shade]) =>
    `<radialGradient id="${name}" cx=".3" cy=".2" r=".82">
      <stop stop-color="${light}"/><stop offset=".44" stop-color="${middle}"/>
      <stop offset=".95" stop-color="${shade}"/><stop offset="1" stop-color="${middle}"/>
    </radialGradient>`).join('');
  const layers = [];
  for (const edge of [...graph.edges, ...drift.missing]) {
    const a = nodes.find(n => n.id === edge.from);
    const b = nodes.find(n => n.id === edge.to);
    const length = Math.hypot(a.x - b.x, a.y - b.y);
    if (length < a.r + b.r + 22) continue;
    const missing = drift.missing.includes(edge);
    const added = drift.added.some(e => e.from === edge.from && e.to === edge.to);
    const lit = !state.selected || edge.to === state.selected || missing;
    const color = missing ? '#ff8894' : added ? '#56eaca' : '#8ebfff';
    const width = edge.to === state.selected && !missing ? 3.6 : 2.5;
    const end = length - b.r - 12;
    const angle = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
    layers.push({ depth: (a.depth + b.depth) / 2,
      html: `<g data-edge="${a.id}-${b.id}" class="${missing ? 'missing' : added ? 'added' : 'existing'}"
          transform="translate(${a.x} ${a.y}) rotate(${angle})" opacity="${lit ? 1 : .22}">
        <line x1="${a.r + 9}" x2="${end - 12}" stroke="${color}" stroke-width="${width}" stroke-dasharray="${missing ? '8 7' : 'none'}"/>
        <path d="M${end} 0 l-15 -7 2 7 -2 7Z" fill="${color}"/></g>` });
  }
  for (const n of nodes) {
    const selected = state.selected === n.id;
    const dim = !active(n.id);
    const related = state.selected && !selected && !dim;
    const fill = dim ? 'dim' : selected ? 'selected' : n.id === 'c' ? 'accent' : 'normal';
    const ring = selected ? '#6cf7da' : '#a5caff';
    layers.push({ depth: n.depth,
      html: `<g transform="translate(${n.x} ${n.y})" role="button" tabindex="0" aria-pressed="${selected}"
          aria-label="模块 ${n.id.toUpperCase()}" data-node="${n.id}" data-depth="${n.depth}" opacity="${dim ? .5 : 1}">
        <circle r="${n.r + 7}" fill="none" stroke="${ring}" stroke-width="${selected ? 3 : related ? 2 : 1}" opacity="${selected || related ? 1 : .24}"/>
        <circle r="${n.r}" fill="url(#${fill})" stroke="${ring}" stroke-opacity=".6"/>
        ${spatial ? `<path d="M-${n.r} 0 a${n.r} ${n.r * .27} 0 0 0 ${n.r * 2} 0" transform="rotate(-22)" fill="none" stroke="white" opacity=".25"/>` : ''}
        <text text-anchor="middle" y="10" font-size="32" font-weight="650">${n.id.toUpperCase()}</text>
        <text text-anchor="middle" y="${n.y < 220 ? -n.r - 20 : n.r + 32}" font-size="15">${n.id.toUpperCase()}/index.ts</text>
      </g>` });
  }
  // SVG only uses internal style tokens, numeric geometry and fixed sample IDs.
  svg.innerHTML = `<defs>${gradients}</defs>` + layers.sort((a, b) => a.depth - b.depth).map(l => l.html).join('');
}
