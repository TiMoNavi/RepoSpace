import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import * as http from 'node:http';
import { URL } from 'node:url';
import { CodexCollector, MonitorSnapshot } from './codexCollector';

function shareSessionActivity(snapshot: MonitorSnapshot): void {
  const configured = vscode.workspace.getConfiguration('listenMcp').get<string>('incrementalGraphUrl', 'http://127.0.0.1:4173').trim();
  if (!configured || !snapshot.sessions.length) return;
  let endpoint: URL;
  try { endpoint = new URL('/api/session-activity', configured); }
  catch { return; }
  if (endpoint.hostname !== '127.0.0.1' && endpoint.hostname !== 'localhost' && endpoint.hostname !== '[::1]') return;
  const body = JSON.stringify({ sessions: snapshot.sessions.map(session => ({
    id: session.id, provider: session.provider, model: session.model, status: session.status,
    summary: session.summary, cwd: session.cwd, updatedAt: session.updatedAt,
    recentFiles: session.recentFiles, tools: session.tools,
  })) });
  const request = http.request(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), host: endpoint.host },
    timeout: 1500,
  }, response => response.resume());
  request.on('error', () => {});
  request.on('timeout', () => request.destroy());
  request.end(body);
}

class DashboardPanel implements vscode.Disposable {
  private panel?: vscode.WebviewPanel;
  private ready = false;
  private snapshot: MonitorSnapshot = {
    sessions: [],
    workspace: { skills: [], mcpServers: [], recentFiles: [], branch: '' },
    observedAt: new Date().toISOString(),
    sourcePath: '',
    scanning: false,
  };
  private paused = false;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly onRefresh: () => void,
    private readonly onTogglePause: () => void,
  ) {}

  open(): void {
    if (this.panel) {
      this.panel.reveal(vscode.ViewColumn.One);
      this.push();
      return;
    }

    this.panel = vscode.window.createWebviewPanel(
      'listenMcp.aiActivity',
      'AI Activity · 3D',
      vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [this.extensionUri],
      },
    );
    this.ready = false;
    this.panel.webview.html = this.html(this.panel.webview);
    this.panel.webview.onDidReceiveMessage(message => {
      if (message?.type === 'ready') {
        this.ready = true;
        this.push();
      } else if (message?.type === 'refresh') {
        this.onRefresh();
      } else if (message?.type === 'togglePause') {
        this.onTogglePause();
      }
    });
    this.panel.onDidDispose(() => {
      this.panel = undefined;
      this.ready = false;
    });
  }

  update(snapshot: MonitorSnapshot, paused: boolean): void {
    this.snapshot = snapshot;
    this.paused = paused;
    this.push();
  }

  private push(): void {
    if (!this.panel || !this.ready) return;
    void this.panel.webview.postMessage({ type: 'snapshot', snapshot: this.snapshot, paused: this.paused });
  }

  private html(webview: vscode.Webview): string {
    const nonce = getNonce();
    const csp = [
      "default-src 'none'",
      `style-src 'unsafe-inline' ${webview.cspSource}`,
      `script-src 'nonce-${nonce}' ${webview.cspSource}`,
      `img-src ${webview.cspSource} data: blob:`,
      `font-src ${webview.cspSource} data:`,
      "connect-src 'none'",
      "object-src 'none'",
      "base-uri 'none'",
    ].join('; ');
    const templatePath = path.join(this.extensionUri.fsPath, '3d_ai.html');
    const template = fs.readFileSync(templatePath, 'utf8');
    const stylesheet = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'tailwind.css'));
    const threeModule = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'three', 'build', 'three.module.js'));
    const addons = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'three', 'examples', 'jsm'));
    return template
      .replaceAll('{{CSP}}', csp)
      .replaceAll('{{CSP_NONCE}}', nonce)
      .replaceAll('{{TAILWIND_URI}}', stylesheet.toString())
      .replaceAll('{{THREE_MODULE_URI}}', threeModule.toString())
      .replaceAll('{{THREE_ADDONS_URI}}', `${addons.toString()}/`);
  }

  dispose(): void {
    this.panel?.dispose();
  }
}

function getNonce(): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let result = '';
  for (let index = 0; index < 32; index += 1) result += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
  return result;
}

export function activate(context: vscode.ExtensionContext): void {
  const collector = new CodexCollector();
  let dashboard: DashboardPanel;
  dashboard = new DashboardPanel(
    context.extensionUri,
    () => { void collector.refresh(); },
    () => {
      collector.togglePaused();
      dashboard.update(collector.current, collector.isPaused);
    },
  );

  context.subscriptions.push(collector, dashboard);
  let lastSharedSnapshot = '';
  collector.onDidChange(snapshot => {
    dashboard.update(snapshot, collector.isPaused);
    if (snapshot.scanning) return;
    const fingerprint = JSON.stringify(snapshot.sessions.map(session => [session.id, session.status, session.updatedAt, session.summary, session.recentFiles, session.tools]));
    if (fingerprint === lastSharedSnapshot) return;
    lastSharedSnapshot = fingerprint;
    shareSessionActivity(snapshot);
  });
  collector.start();

  context.subscriptions.push(vscode.commands.registerCommand('listenMcp.openDashboard', () => dashboard.open()));
  context.subscriptions.push(vscode.commands.registerCommand('listenMcp.refresh', () => collector.refresh()));
  context.subscriptions.push(vscode.commands.registerCommand('listenMcp.togglePause', () => {
    collector.togglePaused();
    dashboard.update(collector.current, collector.isPaused);
  }));

  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBar.text = '$(pulse) AI Monitor';
  statusBar.tooltip = 'Open the 3D AI Activity card';
  statusBar.command = 'listenMcp.openDashboard';
  statusBar.show();
  context.subscriptions.push(statusBar);
}

export function deactivate(): void { /* collector and dashboard are disposed by VS Code */ }
