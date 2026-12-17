const vscode = require('vscode');
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const { spawn } = require('node:child_process');

let watcher;
let watcherUrl;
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

async function startWatcher() {
  const port = Number(setting('port', 4173));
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
    return existing.ready ? existing : waitForHealth(watcherUrl);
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
      return ownerHealth.ready ? ownerHealth : waitForHealth(ownerUrl);
    }
  } catch (error) {
    if (/已使用端口|different archify|不同的 archify/.test(error.message)) throw error;
  }
  const nodePath = setting('nodePath', 'node');
  const views = setting('enabledViews', ['dependency-3d', 'functional-architecture', 'file-tree']);
  watcher = spawn(nodePath, [
    path.join(appRoot, 'src/cli.mjs'), 'watch', '--source', sourceRoot,
    '--flow', flowFile, '--out', dataRoot, '--port', String(port), '--views', views.join(','),
  ], { cwd: appRoot, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ARCHIFY_NODE: nodePath } });
  watcherPid = watcher.pid;
  watcherOwner = true;
  watcher.stderr.on('data', chunk => console.error('[Archify]', chunk.toString().trim()));
  watcher.on('exit', code => {
    if (code && watcherOwner) vscode.window.showWarningMessage('Archify watcher stopped with code ' + code);
  });
  const health = await waitForHealth(watcherUrl);
  if (health.pid !== watcherPid) watcherOwner = false;
  return health;
}

function ensureWatcher() {
  if (!watcherPromise) watcherPromise = startWatcher().catch(error => { watcherPromise = null; throw error; });
  return watcherPromise;
}

function dashboardHtml() {
  const safeUrl = watcherUrl.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
  return '<!doctype html><html><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; frame-src '
    + safeUrl + '; script-src \'unsafe-inline\'; style-src \'unsafe-inline\';"><style>html,body,iframe{width:100%;height:100%;padding:0;margin:0;border:0;overflow:hidden;background:#09111f}</style>'
    + '</head><body><iframe title="Archify live graphs" src="' + safeUrl + '/"></iframe></body></html>';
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
  if (!fs.existsSync(path.join(installedBackend, 'src', 'mcp-server.mjs'))) {
    fs.mkdirSync(installedBackend, { recursive: true });
    for (const name of ['src', 'flows']) fs.cpSync(path.join(appRoot, name), path.join(installedBackend, name), { recursive: true });
    fs.cpSync(path.join(appRoot, 'vendor', 'archify'), path.join(installedBackend, 'vendor', 'archify'), { recursive: true });
  }
  const configFile = path.join(workspaceRoot, '.codex', 'config.toml');
  fs.mkdirSync(path.dirname(configFile), { recursive: true });
  const configText = fs.existsSync(configFile) ? fs.readFileSync(configFile, 'utf8') : '';
  if (!/^\[mcp_servers\.archify-live\]/m.test(configText)) {
    const quote = value => JSON.stringify(value.replaceAll('\\', '/'));
    const sourceRoot = resolveConfigured(setting('projectRoot', '.'));
    const flowSetting = setting('flowFile', '');
    const flowFile = flowSetting ? resolveConfigured(flowSetting) : path.join(installedBackend, 'flows', 'unconfigured.json');
    const dataRoot = resolveConfigured(setting('dataRoot', '.archify-live'));
    const nodePath = setting('nodePath', 'node');
    const views = setting('enabledViews', ['dependency-3d', 'functional-architecture', 'file-tree']).join(',');
    const block = [
      '[mcp_servers.archify-live]',
      'command = ' + quote(nodePath),
      'args = [' + quote(path.join(installedBackend, 'src', 'mcp-server.mjs')) + ']',
      'env = { ARCHIFY_PROJECT_ROOT = ' + quote(sourceRoot) + ', ARCHIFY_FLOW = ' + quote(flowFile) + ', ARCHIFY_OUT = ' + quote(dataRoot) + ', ARCHIFY_PORT = ' + quote(String(setting('port', 4173))) + ', ARCHIFY_VIEWS = ' + quote(views) + ' }',
      '',
    ].join('\n');
    fs.writeFileSync(configFile, configText + (configText.endsWith('\n') || !configText ? '' : '\n\n') + block, 'utf8');
  }
  vscode.window.showInformationMessage(installed.length
    ? '已安装 Codex Skills 并配置本工作区 MCP：' + installed.join('、')
    : 'Archify Skills 已存在，未覆盖现有文件；检查了本工作区 MCP 配置');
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
