// RepoSpace panel for the galaxy page: architecture drift and the functional layer.
//
// It reads the page's own data (#galaxy-payload and window.__REPOSPACE_DRIFT_OVERLAY, which the
// server injects) and drives the page's own search box, so it needs nothing from the 3D scene.
// Everything written into the page goes through textContent: file names and AI-written text are data.
(function () {
  'use strict';
  var RED = '#ef4444';
  var LIGHT = '#fca5a5';
  var GREY = '#94a3b8';
  var STATUS_TEXT = {
    implemented: '已落地', partial: '部分落地', planned: '未落地（规划）', unplanned: '未规划', 'missing-link': '缺依赖',
  };
  var SOURCE_TEXT = { blueprint: '蓝图', 'branch-spec': '分支说明', watch: '关注' };

  function el(tag, css, text) {
    var node = document.createElement(tag);
    if (css) node.style.cssText = css;
    if (text != null) node.textContent = text;
    return node;
  }

  function readPayload() {
    try { return JSON.parse(document.getElementById('galaxy-payload').textContent); } catch (e) { return null; }
  }

  // Focus the 3D scene on a file by using the page's own search.
  function focusOn(term) {
    var input = document.getElementById('search-input');
    var button = document.getElementById('search-btn');
    if (!input || !button || !term) return;
    input.value = term;
    button.click();
  }
  function baseName(file) { return String(file || '').split('/').pop(); }

  function dot(color, hollow) {
    var d = el('span', 'display:inline-block;width:9px;height:9px;border-radius:50%;flex:none;margin-top:4px;border:2px solid ' + color + ';' + (hollow ? '' : 'background:' + color + ';'));
    return d;
  }

  function row(color, hollow, title, detail, onClick) {
    var item = el('button', 'display:flex;gap:8px;text-align:left;width:100%;padding:7px 8px;margin:0 0 4px;border:1px solid rgba(148,163,184,.25);border-radius:8px;background:rgba(15,23,42,.55);color:#e2e8f0;cursor:pointer;font:12px/1.4 system-ui,sans-serif;');
    item.type = 'button';
    item.appendChild(dot(color, hollow));
    var text = el('div', 'min-width:0;flex:1;');
    text.appendChild(el('div', 'font-weight:600;word-break:break-all;', title));
    if (detail) text.appendChild(el('div', 'color:#94a3b8;margin-top:2px;word-break:break-all;', detail));
    item.appendChild(text);
    if (onClick) item.addEventListener('click', onClick);
    return item;
  }

  function section(title, count) {
    var box = el('div', 'margin-top:8px;');
    box.appendChild(el('div', 'font:700 11px/1.2 system-ui,sans-serif;letter-spacing:.04em;color:#cbd5e1;margin:0 0 5px;', title + (count != null ? '  ' + count : '')));
    return box;
  }

  function build() {
    var payload = readPayload();
    var overlay = window.__REPOSPACE_DRIFT_OVERLAY || null;
    var layer = payload && payload.liveDataset && payload.liveDataset.functionalLayer;
    var entries = (overlay && overlay.entries) || [];
    var features = (layer && layer.featureNodes) || [];
    if (!entries.length && !features.length) return;

    var alerts = entries.filter(function (e) { return e.status === 'alert'; });
    var deferred = entries.filter(function (e) { return e.status === 'deferred'; });
    var grace = entries.filter(function (e) { return e.status === 'grace'; });

    var panel = el('aside', 'position:fixed;z-index:30;right:12px;top:52px;width:300px;max-height:64vh;display:flex;flex-direction:column;border-radius:12px;background:rgba(2,6,23,.86);border:1px solid rgba(148,163,184,.3);box-shadow:0 8px 28px rgba(0,0,0,.5);backdrop-filter:blur(6px);color:#e2e8f0;font:12px/1.4 system-ui,sans-serif;');
    panel.id = 'repospace-functional-panel';

    var head = el('button', 'display:flex;justify-content:space-between;align-items:center;gap:8px;width:100%;padding:9px 11px;border:0;background:transparent;color:#f1f5f9;cursor:pointer;font:700 13px/1.2 system-ui,sans-serif;');
    head.type = 'button';
    var summary = alerts.length ? '深红 ' + alerts.length : '';
    if (deferred.length) summary += (summary ? ' · ' : '') + '浅红 ' + deferred.length;
    if (!summary && grace.length) summary = '缓冲中 ' + grace.length;
    head.appendChild(el('span', '', '架构偏离与功能层'));
    head.appendChild(el('span', 'font-weight:600;color:' + (alerts.length ? RED : deferred.length ? LIGHT : GREY) + ';', summary || features.length + ' 个功能'));
    var body = el('div', 'overflow:auto;padding:0 10px 10px;');
    var open = alerts.length > 0;
    body.style.display = open ? 'block' : 'none';
    head.addEventListener('click', function () { open = !open; body.style.display = open ? 'block' : 'none'; });
    panel.appendChild(head);
    panel.appendChild(body);

    function driftRows(list, color, hollow, label) {
      if (!list.length) return;
      var box = section(label, list.length);
      list.forEach(function (e) {
        var where = (e.files && e.files[0]) || (e.modules && e.modules[0]) || '';
        var detail = (e.reason || '') + (where ? '  ·  ' + where : '') + (e.deferReason ? '  ·  暂缓：' + e.deferReason : '');
        box.appendChild(row(color, hollow, e.title || e.kind, detail, function () { focusOn(baseName(where)); }));
      });
      body.appendChild(box);
    }
    driftRows(alerts, RED, false, '深红 · 待处理偏离');
    driftRows(deferred, LIGHT, true, '浅红 · 已暂缓');
    driftRows(grace, GREY, true, '缓冲中（暂不告警）');

    if (features.length) {
      var box = section('功能层', features.length);
      features.forEach(function (f) {
        var color = f.driftState === 'red' ? RED : f.driftState === 'light_red' ? LIGHT : '#38bdf8';
        var bits = [SOURCE_TEXT[f.source] || f.source];
        if (f.status) bits.push(STATUS_TEXT[f.status] || f.status);
        if (f.matchedFiles) bits.push(f.matchedFiles.length + ' 个文件');
        var first = f.matchedFiles && f.matchedFiles[0];
        box.appendChild(row(color, f.status === 'planned', f.label, bits.join(' · '), first ? function () { focusOn(baseName(first)); } : null));
      });
      body.appendChild(box);
    }
    (layer && layer.ghostSystems || []).length && body.appendChild(el('div', 'margin-top:6px;color:#94a3b8;', '含 ' + layer.ghostSystems.length + ' 个规划中尚未落地的功能'));
    document.body.appendChild(panel);
  }

  // The 3D client initialises on window load; the server-injected overlay is set by then.
  if (document.readyState === 'complete') build();
  else window.addEventListener('load', build);
})();
