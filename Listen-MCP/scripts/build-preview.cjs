const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, '3d_ai.html'), 'utf8');
const nonce = 'listenmcp-preview-local-only';
const csp = "default-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self';";
const snapshot = {
  sessions: [
    {
      id: 'codex-preview-001', provider: 'Codex · VS Code', model: 'gpt-5-codex', status: 'working',
      summary: '正在将 Three.js 身份卡接入 VS Code 扩展，并连接本地 Codex 会话数据。',
      cwd: 'D:\\VR\\PICO Space Pro\\Repo\\Listen-MCP', updatedAt: new Date().toISOString(),
      context: { used: 149800, max: 258400, input: 142600, cached: 118400, output: 7200, reasoning: 1840 },
      tools: ['exec_command', 'apply_patch', 'npm test'], skills: ['threejs-to-spatial', 'spatial-design-to-app'],
      mcpServers: ['mcp pico-spatial-agentic-tools'], recentFiles: ['src/extension.ts'], confidence: 'high',
    },
    {
      id: 'codex-preview-002', provider: 'Codex · VS Code', model: 'gpt-5-codex', status: 'completed',
      summary: '已完成会话采集器的 JSONL 解析，并运行扩展测试。',
      cwd: 'D:\\VR\\PICO Space Pro\\Repo\\Listen-MCP', updatedAt: new Date(Date.now() - 4 * 60_000).toISOString(),
      context: { used: 68300, max: 258400, input: 65100, cached: 52200, output: 3200, reasoning: 690 },
      tools: ['npm run compile'], skills: ['threejs-to-spatial'], mcpServers: ['filesystem'], recentFiles: ['src/codexCollector.ts'], confidence: 'high',
    },
    {
      id: 'codex-preview-003', provider: 'Codex · VS Code', model: 'gpt-5-codex', status: 'idle',
      summary: '等待下一条指令，上一轮已完成会话状态卡片设计。',
      cwd: 'D:\\VR\\PICO Space Pro\\Repo\\Listen-MCP', updatedAt: new Date(Date.now() - 12 * 60_000).toISOString(),
      context: { used: 34200, max: 258400, input: 33200, cached: 26800, output: 1000, reasoning: 220 },
      tools: ['read_file'], skills: [], mcpServers: [], recentFiles: [], confidence: 'medium',
    },
  ],
  workspace: {
    skills: [
      { name: 'threejs-to-spatial', path: 'D:/Repo/.agents/skills/threejs-to-spatial/SKILL.md', kind: 'user' },
      { name: 'spatial-design-to-app', path: 'D:/Repo/.agents/skills/spatial-design-to-app/SKILL.md', kind: 'user' },
      { name: 'spatial-accessibility', path: 'D:/Repo/.agents/skills/spatial-accessibility/SKILL.md', kind: 'user' },
    ],
    mcpServers: [
      { name: 'pico-spatial-agentic-tools', path: 'D:/Repo/.vscode/mcp.json', kind: 'workspace' },
      { name: 'filesystem', path: 'C:/Users/Administrator/.codex/config.toml', kind: 'user' },
    ],
    recentFiles: ['src/extension.ts', 'src/codexCollector.ts', '3d_ai.html'], branch: 'feature/listen-mcp-dashboard',
  },
  observedAt: new Date().toISOString(), sourcePath: 'C:/Users/Administrator/.codex/sessions', scanning: false,
};

const bridge = `<script nonce="${nonce}">
  window.previewSnapshot = ${JSON.stringify(snapshot)};
  let previewPaused = false;
  window.acquireVsCodeApi = () => ({ postMessage(message) {
    if (message.type === 'togglePause') previewPaused = !previewPaused;
    if (message.type === 'ready' || message.type === 'refresh' || message.type === 'togglePause') {
      setTimeout(() => window.postMessage({ type: 'snapshot', snapshot: window.previewSnapshot, paused: previewPaused }, '*'), 0);
    }
  }});
</script>`;

const html = source
  .replaceAll('{{CSP}}', csp)
  .replaceAll('{{CSP_NONCE}}', nonce)
  .replaceAll('{{TAILWIND_URI}}', '/media/tailwind.css')
  .replaceAll('{{THREE_MODULE_URI}}', '/media/three/build/three.module.js')
  .replaceAll('{{THREE_ADDONS_URI}}', '/media/three/examples/jsm/')
  .replace('</head>', `${bridge}\n</head>`)
  .replace('</body>', '<div style="position:fixed;left:12px;top:12px;z-index:30;padding:5px 8px;border:1px solid #2ee7ff66;background:#081321;color:#2ee7ff;font:9px Consolas,monospace;letter-spacing:1px">SIMULATED CODEX DATA · LOCAL PREVIEW</div></body>');

fs.writeFileSync(path.join(root, 'preview.html'), html, 'utf8');
console.log('Generated preview.html from 3d_ai.html with simulated local session data.');
