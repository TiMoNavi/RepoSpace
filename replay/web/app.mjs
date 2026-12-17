import { focus, renderGraph } from './scene.mjs';

const $ = selector => document.querySelector(selector);
const all = selector => document.querySelectorAll(selector);
const state = { view: 'graph', angle: 0, pan: 0, selected: null };
const graph = $('#graph');
let snapshot;
let busy = false;
let retry = false;
const source = { static: '静态分析', replay: 'Agent 离线回放', process: '本机模型', unavailable: '模型不可用 · 静态分析' };
function add(parent, tag, text, className = '') {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  parent.append(el);
  return el;
}

function detail() {
  const panel = $('#detail');
  const { incoming } = focus(snapshot.graph, state.selected);
  const entry = snapshot.tree.nodes.find(n => n.id === state.selected);
  panel.replaceChildren();
  add(panel, 'small', entry ? '选中模块' : '项目概览');
  add(panel, 'h2', entry ? entry.symbol + ' · ' + entry.category : '4 个模块　2 条依赖');
  if (entry) {
    add(panel, 'code', `${entry.file}  #${entry.symbol}`);
    const list = add(panel, 'div', '直接依赖方', 'incoming');
    for (const id of incoming) add(list, 'button', id.toUpperCase()).dataset.select = id;
    if (!incoming.length) add(list, 'span', '无');
    add(panel, 'p', entry.summary);
    add(panel, 'small', source[snapshot.ai.status === 'unavailable' ? 'unavailable' : entry.source]);
    add(panel, 'button', '取消选择', 'clear').id = 'clear';
  } else {
    add(panel, 'p', '点选模块，查看哪些模块直接依赖它。');
    add(panel, 'small', source[snapshot.ai.status]);
  }
  add(panel, 'h3', '架构偏差');
  const { added, missing } = snapshot.drift;
  if (!added.length && !missing.length) add(panel, 'p', '当前依赖与初始架构一致。');
  for (const [kind, edges, label] of [['added', added, '＋ 新增'], ['missing', missing, '− 缺失']]) {
    for (const e of edges) add(panel, 'div', `${label}　 ${e.from.toUpperCase()} → ${e.to.toUpperCase()}`, 'diff ' + kind);
  }
}

function tree() {
  const root = $('#tree');
  const { active } = focus(snapshot.graph, state.selected);
  root.replaceChildren();
  const groups = Map.groupBy(snapshot.tree.nodes, n => n.category);
  for (const [category, rows] of groups) {
    const group = add(root, 'section', '');
    add(group, 'h3', category);
    for (const n of rows) {
      const button = add(group, 'button', '', active(n.id) ? '' : 'dim');
      button.dataset.node = n.id;
      button.setAttribute('aria-pressed', n.id === state.selected);
      add(button, 'b', n.symbol);
      add(button, 'code', n.file);
      add(button, 'span', n.summary);
    }
  }
}

function draw() {
  const spatial = state.view === 'space';
  const listing = state.view === 'tree';
  graph.toggleAttribute('hidden', listing);
  graph.classList.toggle('space', spatial);
  $('#tree').hidden = !listing;
  $('#camera').hidden = !spatial;
  $('.legend').hidden = listing;
  $('#hint').textContent = spatial ? '拖动旋转 · 左右键横移' : '箭头指向被依赖的模块';
  for (const b of all('[data-view]')) b.setAttribute('aria-pressed', b.dataset.view === state.view);
  for (const b of all('[data-angle]')) b.setAttribute('aria-pressed', Number(b.dataset.angle) === state.angle);
  if (listing) { tree(); graph.replaceChildren(); }
  else { $('#tree').replaceChildren(); renderGraph(graph, snapshot, state); }
  detail();
}

function controls() {
  const changed = Boolean(snapshot?.drift.added.length);
  for (const b of all('[data-action]')) {
    const action = b.dataset.action;
    b.disabled = busy || (action === 'edit' && changed) || (action === 'undo' && !changed) || (retry && action !== 'retry');
    if (action === 'retry') b.hidden = !retry;
  }
}

async function request(action) {
  if (busy) return;
  busy = true;
  controls();
  $('#status').textContent = '正在生成完整快照…';
  try {
    const response = await fetch('/api/' + action, { method: action === 'snapshot' ? 'GET' : 'POST' });
    const body = await response.json();
    const next = body.snapshot;
    if (!next || [next.graph.repository, next.tree, next.space, next.ai].some(v => v.snapshotId !== next.snapshotId))
      throw new Error('快照不可用');
    if (snapshot && next.sequence < snapshot.sequence) return;
    snapshot = next;
    retry = !!body.retry;
    const { metrics, sequence, snapshotId, drift } = snapshot;
    $('#description').textContent = drift.added.length ? 'A 直接调用 C，B 仍然调用 C。' : 'A 通过 B 调用 C，D 独立运行。';
    const computed = body.outcome === 'duplicate' ? '重复事件 · 无需重算' :
      `${metrics.mode === 'incremental' ? '增量' : '全量'} · ${metrics.analyzed.length === 1 ? metrics.analyzed[0] : metrics.analyzed.length + ' 个文件'} · ${metrics.elapsedMs} ms`;
    $('#status').textContent = `第 ${sequence} 轮　${snapshotId.slice(0, 8)}　 ${body.error || (retry ? '等待重试' : computed)}`;
    draw();
  } catch {
    retry = true;
    $('#status').textContent = '加载失败，请重试。';
  } finally {
    busy = false;
    controls();
  }
}

let drag = null;
let moved = false;
graph.addEventListener('pointerdown', e => {
  moved = false;
  if (state.view === 'space') drag = { x: e.clientX, angle: state.angle };
});
window.addEventListener('pointermove', e => {
  if (!drag || Math.abs(e.clientX - drag.x) < 3 && !moved) return;
  moved = true;
  state.angle = (drag.angle + (e.clientX - drag.x) * .55 + 360) % 360;
  draw();
});
for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => { drag = null; });
document.addEventListener('click', e => {
  const target = e.target.closest('button,[data-node]');
  if (!target) return;
  const d = target.dataset;
  if (d.action) return request(snapshot ? d.action : 'snapshot');
  if (!snapshot) return;
  if (target.id === 'clear') state.selected = null;
  if (d.node && target.closest('svg') && moved) return;
  if (d.node || d.select) state.selected = d.node || d.select;
  if (d.view) state.view = d.view;
  if (d.angle) { state.angle = Number(d.angle); state.pan = 0; }
  if (d.pan) state.pan = Math.max(-66, Math.min(66, state.pan + Number(d.pan) * 33));
  draw();
});
document.addEventListener('keydown', e => {
  if (!snapshot) return;
  if (['Enter', ' '].includes(e.key) && e.target.closest('svg [data-node]')) {
    e.preventDefault();
    state.selected = e.target.closest('[data-node]').dataset.node;
    draw();
    $(`svg [data-node="${state.selected}"]`).focus();
  }
  if (state.view === 'space' && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
    e.preventDefault();
    $(`[data-pan="${e.key === 'ArrowLeft' ? -1 : 1}"]`).click();
  }
});
request('snapshot');
