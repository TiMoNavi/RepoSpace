// Archify requires non-empty collections. Preserve the actual JSON in the
// index and in history, even when there isn't enough evidence to draw a graph.
export function emptyView(type, diagram) {
  let message;
  if (type === 'architecture' && diagram.components?.length === 0) message = '尚无可展示的功能模块';
  if (type === 'custom-3d' && diagram.facts?.files?.length === 0) message = '尚无 JS 或 TS 源文件';
  if (type === 'sequence' && diagram.messages?.length === 0) message = '尚未找到这条链路的调用';
  if (type === 'sequence' && diagram.participants?.length < 2) message = '这条链路还没有足够的参与者';
  if (!message) return null;
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>Archify · 空图</title>
    <style>body{margin:0;height:100vh;background:#0a1220;color:#a4b6d1;display:grid;place-content:center;justify-items:center;gap:18px;font:14px system-ui}
    svg{color:#6e96ca}</style>
    <svg width="72" height="58" viewBox="0 0 72 58" fill="none" stroke="currentColor" stroke-width="2">
    <path stroke-dasharray="4 4" d="M36 16V30H10V42M36 30H62V42"/><rect x="27" y="2" width="18" height="14" rx="4"/>
    <rect x="1" y="42" width="18" height="14" rx="4"/><rect x="53" y="42" width="18" height="14" rx="4"/></svg>
    ${message}</html>`;
}
