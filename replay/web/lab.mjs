// The server owns the plan, draft, subscriptions and published snapshot. Only
// the selected editor tab and unconfirmed plan choice are local UI state.
const $ = selector => document.querySelector(selector);
const names = { dependencies:'依赖关系', features:'功能分组', coupling:'模块耦合', callers:'直接调用方' };
const sources = { static:'静态分析', replay:'离线审阅', process:'本机进程', probe:'计量探针', unavailable:'模型不可用', idle:'未发起' };
const outcomes = { published:'已发布', duplicate:'重复事件，未重算', unchanged:'无变化', editing:'编辑中', cancelled:'已取消',
  planned:'已更新计划', subscribed:'已调整视图', focused:'已切换范围', failed:'未发布' };
let state;
let file = 'a';
let busy = false;
const upper = id => id.toUpperCase();
const editing = id => state.draft?.file === upper(id) + '/index.ts';
const count = (value, unit = '') => value == null ? '未知' : value + unit;
const list = values => values == null ? '未知' : values.join('、') || '无';
function add(parent, tag, text, klass) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (klass) node.className = klass;
  parent.append(node);
  return node;
}
function option(parent, value, text) {
  parent.add(new Option(text, value));
}
function notice(text, problem = false) {
  $('#notice').hidden = !text;
  $('#notice').classList.toggle('problem', problem);
  $('#notice').textContent = text;
}
function svgNode(parent, name, attributes, text) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (text != null) node.textContent = text;
  parent.append(node);
  return node;
}
const same = (a,b) => a.from === b.from && a.to === b.to;
function diagram(root, view) {
  const local = view.id === 'callers';
  const svg = svgNode(root,'svg',{viewBox:'0 0 396 178',class:'diagram',role:'img'});
  const facts = view.edges.map(e => upper(e.from) + ' 调用 ' + upper(e.to));
  svg.setAttribute('aria-label',facts.join('，') || '没有直接调用方');
  const pos = { a:[52,62], b:[175,120], c:[302,62], d:[345,133] };
  if (local) {
    const incoming = view.nodes.filter(n => n.id !== view.scope);
    pos[view.scope] = [incoming.length ? 281 : 198,86];
    incoming.forEach((n,i) => { pos[n.id] = [109, incoming.length === 1 ? 86 : 42 + i*86]; });
  }
  const colors = { normal:'#8eaaff', added:'#69e6c6', missing:'#ff8e9f' };
  const edges = [...view.edges,...(view.drift?.missing ?? [])];
  for (const edge of edges) {
    const missing = view.drift?.missing.some(e=>same(edge,e));
    const added = view.drift?.added.some(e=>same(edge,e));
    const color = missing ? colors.missing : added ? colors.added : colors.normal;
    const [x,y] = pos[edge.from], [x2,y2] = pos[edge.to];
    const line = svgNode(svg,'g',{transform:'translate('+x+' '+y+') rotate('+Math.atan2(y2-y,x2-x)*180/Math.PI+')'});
    const stop = Math.hypot(x2-x,y2-y) - 28;
    svgNode(line,'line',{x1:27,x2:stop-8,stroke:color,'stroke-width':2.2,'stroke-dasharray':missing ? '5 5':'none'});
    svgNode(line,'path',{d:'M'+stop+' 0l-11 -5 2 5 -2 5Z',fill:color});
  }
  for (const n of view.nodes) {
    const [x,y] = pos[n.id];
    const group = svgNode(svg,'g',{transform:'translate('+x+' '+y+')'});
    const focus = local && n.id === view.scope;
    const color = editing(n.id) ? '#ffcd79' : focus ? '#6fe3cb' : n.id === 'd' ? '#7586a0' : '#97aeff';
    const fill = editing(n.id) ? '#493313' : focus ? '#12473e' : n.id === 'd' ? '#1b263c' : '#24396a';
    svgNode(group,'title',{},n.label+' · '+n.revision);
    svgNode(group,'circle',{r:24,fill:'none',stroke:color,opacity:.36,class:editing(n.id)?'pulse':''});
    svgNode(group,'circle',{r:20,fill,stroke:color,'stroke-width':1.4});
    svgNode(group,'text',{'text-anchor':'middle',y:6},n.label);
    const note = n.value != null ? '返回 '+n.value : focus ? '关注模块' : '';
    if (note) svgNode(group,'text',{'text-anchor':'middle',y:39,class:'note'},note);
  }
}
function rows(root,view) {
  const body = add(root,'div',null,'rows');
  for (const n of view.nodes) {
    const row = add(body,'div',null,'row line');
    add(row,'b',n.label,editing(n.id) ? 'letter active':'letter');
    if (view.id === 'features') {
      add(row,'strong',n.file);
      add(row,'span',n.category,'category');
      if (n.value != null) add(row,'small','→ '+n.value);
      row.title = n.summary+' · '+n.revision;
    } else {
      const bars = add(row,'div',null,'bar-plot');
      const left = add(bars,'div',null,'cells in');
      const right = add(bars,'div',null,'cells out');
      add(left,'span',n.fanIn);
      for (let i=0;i<n.fanIn;i++) add(left,'i');
      for (let i=0;i<n.fanOut;i++) add(right,'i');
      add(right,'span',n.fanOut);
      bars.setAttribute('aria-label','入度 '+n.fanIn+'，出度 '+n.fanOut);
      add(row,'small',n.revision);
    }
  }
}
function panel(root,view) {
  const card = add(root,'article',null,'panel');
  card.dataset.view = view.id;
  card.dataset.snapshot = view.snapshotId;
  const head = add(card,'div',null,'row panel-head');
  add(head,'h2',names[view.id]);
  if (view.id === 'callers') {
    const select = add(head,'select');
    select.setAttribute('aria-label','关注模块');
    for (const n of state.snapshot.graph.modules) option(select,n.id,'模块 '+n.label);
    select.value = view.scope;
    select.onchange = () => send({action:'focus',id:select.value});
  } else add(head,'span','全仓','scope');
  const close = add(head,'button','×');
  close.setAttribute('aria-label','关闭'+names[view.id]);
  close.onclick = () => send({action:'subscribe',id:view.id,open:false});
  if (view.id==='dependencies' || view.id==='callers') diagram(card,view);
  else rows(card,view);
  const footer = add(card,'div',null,'meta');
  if (view.id==='dependencies') {
    const edge = e => upper(e.from)+' → '+upper(e.to);
    for (const e of view.drift.added) add(footer,'span','＋ 新增 '+edge(e),'ok');
    for (const e of view.drift.missing) add(footer,'span','− 缺失 '+edge(e),'warn');
    if (!view.drift.added.length && !view.drift.missing.length) add(footer,'span','与计划一致','ok');
  } else if (view.id==='callers') {
    add(footer,'span',upper(view.scope)+' 的直接调用方');
    add(footer,'b',list(view.edges.map(e=>upper(e.from))),'ok');
  } else if (view.id==='features') {
    add(footer,'span',sources[state.snapshot.ai.status]+' · '+view.nodes.length+' 个模块');
  } else {
    add(footer,'span','◀ 入度','ok');
    add(footer,'span','出度 ▶');
  }
  add(footer,'code',view.snapshotId.slice(0,8));
}
function drawViews() {
  const root = $('#panels');
  root.replaceChildren();
  const switches = $('#switches');
  switches.replaceChildren();
  for (const [id,name] of Object.entries(names)) {
    const open = state.views.some(v => v.id === id);
    const b = add(switches,'button',(open?'✓ ':'＋ ')+name);
    b.setAttribute('aria-label',name);
    b.setAttribute('aria-pressed',open);
    b.onclick = () => send({action:'subscribe',id,open:!open});
  }
  for (const v of state.views) panel(root,v);
  if (!state.views.length) add(root,'p','点击上方图名，重新订阅视图。','empty');
}
function drawEditor() {
  const {draft, disk, retry, plan, history} = state;
  if (draft) file=draft.file[0].toLowerCase();
  for (const tab of document.querySelectorAll('[data-file]')) {
    tab.disabled = !!draft && tab.dataset.file !== file;
    tab.setAttribute('aria-pressed',file === tab.dataset.file);
  }
  const a = file === 'a';
  const value = draft?.value ?? disk[file];
  $('#stage').classList.toggle('active',!!draft || retry);
  $('#stage').textContent = retry ? '已落盘 · 待发布' : draft ? upper(file)+' 编辑中' : '已保存';
  $('#symbol').textContent = upper(file);
  $('#token').value = value;
  $('#token').disabled = retry;
  $('#token').title = a ? '输入 B 或 C' : '输入 7 或 8';
  $('#suffix').textContent = a ? '()' : '';
  $('#choice-label').textContent = a ? '调用目标' : '返回常量';
  const choice = $('#choice');
  choice.replaceChildren();
  for (const v of a ? ['B','C'] : [7,8]) option(choice,v,a?'调用 '+v:String(v));
  choice.value=value;
  choice.disabled=retry;
  $('#save').disabled=$('#fail').disabled=!draft || value===disk[file];
  $('#cancel').disabled=!draft;
  $('#retry').hidden=!retry;
  $('#save').hidden=$('#cancel').hidden=retry;
  $('#undo').disabled=!!draft || retry || disk.a==='B';
  $('#repeat').disabled=$('#plan').disabled=retry || !!draft;
  $('#hint-edit').textContent = retry ? '文件已保存，视图保留上一次成功的结果。' :
    draft ? '编辑中只标记文件，保存后再发布新快照。' : '在代码中输入 '+(a?'B 或 C':'7 或 8')+'，也可以从列表选择。保存后更新所有已订阅的图。';
  $('#version').textContent='v'+plan.version;
  $('#intent').textContent='A → '+plan.target+'　·　B → C';
  $('#intent').title='查看计划版本';
  const versions=$('#history ol');
  versions.replaceChildren();
  for (const p of [...history].reverse()) add(versions,'li','v'+p.version+'　A → '+p.target+'　·　B → C');
  $('#plan').value=plan.target;
  updatePlanButton();
}
function updatePlanButton() {
  $('#apply').disabled=$('#plan').disabled || $('#plan').value===state.plan.target;
}
function drawMetrics() {
  const {metrics:m,outcome} = state;
  const mode = {full:'全量',baseline:'初次全量',incremental:'增量',reused:'复用'}[m.mode] ?? m.mode;
  $('#brief').textContent=[outcomes[outcome] ?? outcome,mode,m.analysisCount+' 次分析',m.views.length+' 张图更新',m.elapsedMs+' ms'].join('　·　');
  const dl=$('#usage');
  dl.replaceChildren();
  const values = [
    ['分析文件',list(m.analyzed)],['更新视图',list(m.views.map(id=>names[id]))],
    ['回退原因',m.fallback || '无'],['审阅方式',sources[m.status]],['进程输入文件',list(m.processFiles)],
    ['进程发送 / 接收',count(m.inputBytes,' B')+' / '+count(m.receivedBytes,' B')],
    ['模型调用',count(m.modelCalls,' 次')],['模型文件',list(m.modelFiles)],
    ['提示文本 / Token',count(m.promptBytes,' B')+' / '+count(m.tokens)],
    ['分析耗时',m.analysisMs+' ms'],['进程次数',count(m.processCalls)],['审阅说明',m.reason || '无']
  ];
  for (const [key,value] of values) {
    const field=add(dl,'div'); add(field,'dt',key); add(field,'dd',value);
  }
}
function draw() {
  $('#caption').textContent='已发布第 '+state.snapshot.sequence+' 轮　·　'+state.snapshot.snapshotId.slice(0,8)+'　·　'+state.views.length+' 张视图';
  drawViews();
  drawEditor();
  drawMetrics();
}
async function send(body) {
  if (busy) return;
  busy=true;
  $('main').inert=true;
  const waiting = setTimeout(()=>notice('正在处理本次操作，已发布的视图保持可见。'),350);
  try {
    const response=await fetch('/api/lab', body ? {
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
    } : {});
    const next=await response.json();
    if (!response.ok && !next.snapshot) throw new Error(next.error || '无法更新');
    if (next.views.some(v=>v.snapshotId!==next.snapshot.snapshotId)) throw new Error('快照版本不一致');
    state=next;
    draw();
    notice(state.error || (state.retry ? '等待重试发布。' : ''),state.retry || !!state.error);
  } catch (error) {
    if (state) draw();
    notice(error.message+'，请刷新后重试。',true);
  } finally {
    clearTimeout(waiting);
    $('main').inert=false;
    busy=false;
  }
}
for (const tab of document.querySelectorAll('[data-file]')) {
  tab.onclick=()=>{ if (state) { file=tab.dataset.file; drawEditor(); } };
}
$('#plan').onchange=updatePlanButton;
$('#apply').onclick=()=>send({action:'plan',target:$('#plan').value});
function edit(value) {
  return send({action:'edit',file:upper(file)+'/index.ts',value:file==='a'?value:Number(value)});
}
$('#choice').onchange=()=>edit($('#choice').value);
const token=$('#token');
token.onfocus=token.onclick=()=>token.select();
token.oninput=()=>{
  const input=token.value.toUpperCase();
  if (!(file==='a'?['B','C']:['7','8']).includes(input)) {
    token.value=state.draft?.value ?? state.disk[file];
    token.select();
    notice('此样例只允许'+token.title+'。',true);
    return;
  }
  edit(input);
};
for (const id of ['save','cancel','retry','undo','repeat','fail']) $('#'+id).onclick=()=>send({action:id});
send();
