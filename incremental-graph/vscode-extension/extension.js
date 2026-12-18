const vscode = require('vscode');
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const { spawn } = require('node:child_process');

let watcher;
let watcherUrl;
let frontendUrl;
let watcherPid;
let watcherOwner = false;
let workspaceRoot;
let watcherPromise;

function setting(name, fallback) {
  return vscode.workspace.getConfiguration('archify').get(name, fallback);
}

function resolveConfigured(value) {
  return path.isAbsolute(value) ? value : path.resolve(workspaceRoot, value);
}

function backendRoot() {
  const bundled = path.join(__dirname, 'backend');
  return fs.existsSync(path.join(bundled, 'src', 'cli.mjs')) ? bundled : path.resolve(__dirname, '..');
}

async function fetchHealth(url) {
  try {
    const response = await fetch(url + '/health', { signal: AbortSignal.timeout(400) });
    return response.ok ? response.json() : null;
  } catch { return null; }
}

async function waitForHealth(url, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const health = await fetchHealth(url);
    if (health?.ready) return health;
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error('Archify watcher did not become ready at ' + url);
}

function resolveFrontendUrl(health, apiPort, configuredUiPort) {
  const activeUiPort = Number(health?.uiPort ?? configuredUiPort ?? 0);
  if (activeUiPort > 0 && activeUiPort !== apiPort) {
    return 'http://127.0.0.1:' + activeUiPort + '/?api=' + encodeURIComponent('http://127.0.0.1:' + apiPort);
  }
  return 'http://127.0.0.1:' + apiPort + '/';
}

async function startWatcher() {
  const host = String(setting('host', '127.0.0.1') || '127.0.0.1').trim();
  const port = Number(setting('port', 4173));
  const uiPort = Number(setting('uiPort', 4174));
  const syncMode = String(setting('syncMode', 'hybrid') || 'hybrid');
  watcherUrl = 'http://127.0.0.1:' + port;
  const sourceRoot = resolveConfigured(setting('projectRoot', '.'));
  const appRoot = backendRoot();
  const configuredFlow = setting('flowFile', '');
  const flowFile = configuredFlow ? resolveConfigured(configuredFlow) : path.join(appRoot, 'flows', 'unconfigured.json');
  const dataRoot = resolveConfigured(setting('dataRoot', '.archify-live'));
  const existing = await fetchHealth(watcherUrl);
  if (existing) {
    if (path.resolve(existing.projectRoot).toLowerCase() !== path.resolve(sourceRoot).toLowerCase()) {
      throw new Error('端口 ' + port + ' 已被其他项目的 Archify 监听器占用。请为此工作区设置不同的 archify.port。');
    }
    if (existing.dataRoot && path.resolve(existing.dataRoot).toLowerCase() !== path.resolve(dataRoot).toLowerCase()) throw new Error('Archify 监听器正在使用其他输出目录，请保持 archify.dataRoot 一致。');
    if (existing.flowFile && path.resolve(existing.flowFile).toLowerCase() !== path.resolve(flowFile).toLowerCase()) throw new Error('Archify 监听器正在使用其他流程配置，请保持 archify.flowFile 一致。');
    const readyHealth = existing.ready ? existing : await waitForHealth(watcherUrl);
    frontendUrl = resolveFrontendUrl(readyHealth, port, uiPort);
    return readyHealth;
  }
  const projectHash = crypto.createHash('sha256').update(path.resolve(sourceRoot).toLowerCase()).digest('hex').slice(0, 24);
  const lockFile = path.join(sourceRoot, '.archify-live', 'locks', projectHash + '.json');
  try {
    const lock = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
    const ownerUrl = 'http://127.0.0.1:' + lock.port;
    const ownerHealth = await fetchHealth(ownerUrl);
    if (ownerHealth?.pid === lock.pid && path.resolve(ownerHealth.projectRoot).toLowerCase() === path.resolve(sourceRoot).toLowerCase()) {
      if (lock.port !== port) throw new Error('此项目的 Archify 监听器已使用端口 ' + lock.port + '，请让所有 VS Code 窗口保持相同的 archify.port。');
      if (ownerHealth.dataRoot && path.resolve(ownerHealth.dataRoot).toLowerCase() !== path.resolve(dataRoot).toLowerCase()) throw new Error('其他窗口正在使用不同的 archify.dataRoot，请保持设置一致。');
      if (ownerHealth.flowFile && path.resolve(ownerHealth.flowFile).toLowerCase() !== path.resolve(flowFile).toLowerCase()) throw new Error('其他窗口正在使用不同的 archify.flowFile，请保持设置一致。');
      const readyHealth = ownerHealth.ready ? ownerHealth : await waitForHealth(ownerUrl);
      frontendUrl = resolveFrontendUrl(readyHealth, lock.port, uiPort);
      return readyHealth;
    }
  } catch (error) {
    if (/已使用端口|different archify|不同的 archify/.test(error.message)) throw error;
  }
  const nodePath = setting('nodePath', 'node');
  const views = setting('enabledViews', ['dependency-3d', 'functional-architecture', 'file-tree']);
  const cliArgs = [
    path.join(appRoot, 'src/cli.mjs'), 'watch', '--source', sourceRoot,
    '--flow', flowFile, '--out', dataRoot, '--host', host, '--port', String(port),
    '--ui-port', String(uiPort), '--sync-mode', syncMode, '--views', views.join(','),
  ];
  watcher = spawn(nodePath, cliArgs, { cwd: appRoot, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ARCHIFY_NODE: nodePath } });
  watcherPid = watcher.pid;
  watcherOwner = true;
  watcher.stderr.on('data', chunk => console.error('[Archify]', chunk.toString().trim()));
  watcher.on('exit', code => {
    if (code && watcherOwner) vscode.window.showWarningMessage('Archify watcher stopped with code ' + code);
  });
  const health = await waitForHealth(watcherUrl);
  if (health.pid !== watcherPid) watcherOwner = false;
  frontendUrl = resolveFrontendUrl(health, port, uiPort);
  return health;
}

function ensureWatcher() {
  if (!watcherPromise) watcherPromise = startWatcher().catch(error => { watcherPromise = null; throw error; });
  return watcherPromise;
}

function dashboardHtml() {
  const targetUrl = frontendUrl || (watcherUrl + '/');
  const targetOrigin = new URL(targetUrl).origin;
  const apiOrigin = new URL(watcherUrl).origin;
  const allowedFrames = [...new Set([targetOrigin, apiOrigin])].join(' ');
  const safeSrc = targetUrl.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
  return '<!doctype html><html><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; frame-src '
    + allowedFrames + '; connect-src ' + allowedFrames + '; script-src \'unsafe-inline\'; style-src \'unsafe-inline\';"><style>html,body,iframe{width:100%;height:100%;padding:0;margin:0;border:0;overflow:hidden;background:#09111f}</style>'
    + '</head><body><iframe title="Archify live graphs" src="' + safeSrc + '"></iframe></body></html>';
}

class ArchifyViewProvider {
  resolveWebviewView(view) {
    view.webview.options = { enableScripts: true, retainContextWhenHidden: true };
    view.webview.html = '<!doctype html><html><body style="font:13px sans-serif;padding:16px">正在启动 Archify…</body></html>';
    ensureWatcher().then(() => { view.webview.html = dashboardHtml(); })
      .catch(error => { view.webview.html = '<!doctype html><html><body style="font:13px sans-serif;padding:16px">Archify 启动失败<br>' + escapeHtml(error.message) + '</body></html>'; });
  }
}

function escapeHtml(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

async function openGraphs() {
  try {
    await ensureWatcher();
    const panel = vscode.window.createWebviewPanel('archify.liveGraphs', 'Archify Live Graphs',
      vscode.ViewColumn.Beside, { enableScripts: true, retainContextWhenHidden: true });
    panel.webview.html = dashboardHtml();
  } catch (error) {
    vscode.window.showErrorMessage('Archify 启动失败: ' + error.message);
  }
}

async function stopSharedWatcher() {
  watcherUrl = 'http://127.0.0.1:' + Number(setting('port', 4173));
  if (!await fetchHealth(watcherUrl)) {
    vscode.window.showInformationMessage('当前没有运行中的 Archify 监听器');
    return;
  }
  try {
    await fetch(watcherUrl + '/api/shutdown', { method: 'POST' });
    vscode.window.showInformationMessage('Archify 共享监听器已停止');
  } catch (error) {
    vscode.window.showErrorMessage('无法停止 Archify 监听器: ' + error.message);
  }
}

async function installCodexSkills() {
  const bundledSkills = path.join(__dirname, 'skills');
  const source = fs.existsSync(bundledSkills) ? bundledSkills : path.join(backendRoot(), '.agents', 'skills');
  const target = path.join(workspaceRoot, '.agents', 'skills');
  const installed = [];
  for (const name of ['archify', 'archify-live']) {
    const from = path.join(source, name);
    const to = path.join(target, name);
    if (!fs.existsSync(from)) continue;
    if (fs.existsSync(to)) continue;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.cpSync(from, to, { recursive: true, errorOnExist: true, force: false });
    installed.push(name);
  }
  const appRoot = backendRoot();
  const installedBackend = path.join(workspaceRoot, '.archify-live', 'backend');
  fs.mkdirSync(installedBackend, { recursive: true });
  for (const name of ['src', 'flows']) fs.cpSync(path.join(appRoot, name), path.join(installedBackend, name), { recursive: true, force: true });
  if (!fs.existsSync(path.join(installedBackend, 'vendor', 'archify'))) {
    fs.cpSync(path.join(appRoot, 'vendor', 'archify'), path.join(installedBackend, 'vendor', 'archify'), { recursive: true });
  }
  const sourceRoot = resolveConfigured(setting('projectRoot', '.'));
  const flowSetting = setting('flowFile', '');
  const flowFile = flowSetting ? resolveConfigured(flowSetting) : path.join(installedBackend, 'flows', 'unconfigured.json');
  const dataRoot = resolveConfigured(setting('dataRoot', '.archify-live'));
  const nodePath = setting('nodePath', 'node');
  const apiHost = String(setting('host', '127.0.0.1') || '127.0.0.1');
  const apiPort = String(setting('port', 4173));
  const uiPort = String(setting('uiPort', 4174));
  const syncMode = String(setting('syncMode', 'hybrid') || 'hybrid');
  const views = setting('enabledViews', ['dependency-3d', 'functional-architecture', 'file-tree']).join(',');
  const mcpEntryScript = path.join(installedBackend, 'src', 'mcp-server.mjs');
  const mcpEnv = {
    ARCHIFY_PROJECT_ROOT: sourceRoot,
    ARCHIFY_FLOW: flowFile,
    ARCHIFY_OUT: dataRoot,
    ARCHIFY_HOST: apiHost,
    ARCHIFY_PORT: apiPort,
    ARCHIFY_UI_PORT: uiPort,
    ARCHIFY_SYNC_MODE: syncMode,
    ARCHIFY_VIEWS: views,
  };

  const configFile = path.join(workspaceRoot, '.codex', 'config.toml');
  fs.mkdirSync(path.dirname(configFile), { recursive: true });
  const configText = fs.existsSync(configFile) ? fs.readFileSync(configFile, 'utf8') : '';
  if (!/^\[mcp_servers\.archify-live\]/m.test(configText)) {
    const quote = value => JSON.stringify(String(value).replaceAll('\\', '/'));
    const envPairs = Object.entries(mcpEnv).map(([k, v]) => k + ' = ' + quote(v)).join(', ');
    const block = [
      '[mcp_servers.archify-live]',
      'command = ' + quote(nodePath),
      'args = [' + quote(mcpEntryScript) + ']',
      'env = { ' + envPairs + ' }',
      '',
    ].join('\n');
    fs.writeFileSync(configFile, configText + (configText.endsWith('\n') || !configText ? '' : '\n\n') + block, 'utf8');
  }

  const vscodeMcpFile = path.join(workspaceRoot, '.vscode', 'mcp.json');
  fs.mkdirSync(path.dirname(vscodeMcpFile), { recursive: true });
  let vscodeMcp = { servers: {} };
  if (fs.existsSync(vscodeMcpFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(vscodeMcpFile, 'utf8'));
      if (parsed && typeof parsed === 'object') vscodeMcp = { ...parsed, servers: { ...(parsed.servers || {}) } };
    } catch { /* Keep clean fallback if invalid */ }
  }
  if (!vscodeMcp.servers['archify-live']) {
    vscodeMcp.servers['archify-live'] = {
      type: 'stdio',
      command: nodePath,
      args: [mcpEntryScript],
      env: mcpEnv,
    };
    fs.writeFileSync(vscodeMcpFile, JSON.stringify(vscodeMcp, null, 2) + '\n', 'utf8');
  }

  // Configure host hooks (.claude/settings.json) for frictionless turn sync & drift alert injection
  const hookBridgeScript = path.join(installedBackend, 'src', 'hook-bridge.mjs').replaceAll('\\', '/');
  const claudeSettingsFile = path.join(workspaceRoot, '.claude', 'settings.json');
  fs.mkdirSync(path.dirname(claudeSettingsFile), { recursive: true });
  let claudeSettings = {};
  if (fs.existsSync(claudeSettingsFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(claudeSettingsFile, 'utf8'));
      if (parsed && typeof parsed === 'object') claudeSettings = parsed;
    } catch { /* keep clean fallback */ }
  }
  claudeSettings.hooks = { ...(claudeSettings.hooks || {}) };
  const makeHookEntry = eventName => ({
    hooks: [{ type: 'command', command: `${JSON.stringify(nodePath)} ${JSON.stringify(hookBridgeScript)} ${eventName}` }],
  });
  for (const eventName of ['UserPromptSubmit', 'PostToolUse', 'Stop']) {
    const existingList = Array.isArray(claudeSettings.hooks[eventName]) ? claudeSettings.hooks[eventName] : [];
    const alreadyConfigured = existingList.some(item => JSON.stringify(item).includes('hook-bridge.mjs'));
    if (!alreadyConfigured) {
      claudeSettings.hooks[eventName] = [...existingList, makeHookEntry(eventName)];
    }
  }
  fs.writeFileSync(claudeSettingsFile, JSON.stringify(claudeSettings, null, 2) + '\n', 'utf8');

  // Initialize .repospace/ workspace contract folder if absent
  const repospaceRoot = path.join(workspaceRoot, '.repospace');
  if (!fs.existsSync(repospaceRoot)) {
    fs.mkdirSync(path.join(repospaceRoot, 'branches'), { recursive: true });
    fs.mkdirSync(path.join(repospaceRoot, '.local'), { recursive: true });
    fs.writeFileSync(path.join(repospaceRoot, '.gitignore'), '.local/\n', 'utf8');
    fs.writeFileSync(
      path.join(repospaceRoot, 'branches', 'main.md'),
      '# 主分支功能线说明\n\n在此填写当前分支重点追踪的功能线、模块路径与禁止依赖规则，保存后 RepoSpace 会自动解析并持续追踪。\n\n## 功能线\n- 核心业务主链路\n\n## 架构约束（示例）\n- 禁止依赖: src/ui -> src/data : UI 层不直接访问数据层\n',
      'utf8',
    );
  }

  vscode.window.showInformationMessage(installed.length
    ? '已安装 Archify Skills，初始化 .repospace/，并配置 VS Code MCP、Codex 与 Claude Hooks：' + installed.join('、')
    : '已更新后端运行包，并同步检查 .repospace/、.vscode/mcp.json、.codex/config.toml 与 .claude/settings.json Hooks');
}

function activate(context) {
  workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (!workspaceRoot) {
    vscode.window.showWarningMessage('Archify 需要先打开一个工作区');
    return;
  }
  context.subscriptions.push(
    vscode.commands.registerCommand('archify.openLiveGraphs', openGraphs),
    vscode.commands.registerCommand('archify.stopSharedWatcher', stopSharedWatcher),
    vscode.commands.registerCommand('archify.installCodexSkills', installCodexSkills),
    vscode.window.registerWebviewViewProvider('archify.liveGraphs', new ArchifyViewProvider()),
  );
}

function deactivate() {
  // Keep the shared owner alive for other VS Code windows and AI MCP clients.
}

module.exports = { activate, deactivate };
