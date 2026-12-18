import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolveCelesketchDistDir } from './lib/celesketch-3d.mjs';
import { serveCelesketchStaticAsset } from './lib/celesketch-service.mjs';

const SRC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const WEB_ROOT = path.resolve(SRC_ROOT, '..', 'frontends', 'web');
const WEB_PAGES_ROOT = path.join(WEB_ROOT, 'pages');
const WEB_CONNECTION_ROOT = path.join(WEB_ROOT, 'connection');
const WEB_MEDIA_ROOT = path.join(WEB_ROOT, 'media');
const WEB_VIEWS_ROOT = path.join(WEB_ROOT, 'views');

const MEDIA_MIME = {
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
};

function normalizeApiBase(value) {
  return String(value || '').trim().replace(/\/+$/, '');
}

function escapeHtmlAttr(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function injectApiMeta(html, apiBase) {
  const clean = normalizeApiBase(apiBase);
  if (!clean) return html;
  const metaTag = `<meta name="archify-api-base" content="${escapeHtmlAttr(clean)}">`;
  if (/<meta\s+name=["']archify-api-base["'][^>]*>/i.test(html)) {
    return html.replace(/<meta\s+name=["']archify-api-base["'][^>]*>/i, metaTag);
  }
  if (/<head\b[^>]*>/i.test(html)) {
    return html.replace(/<head\b[^>]*>/i, match => `${match}\n${metaTag}`);
  }
  if (/<meta\s+charset=[^>]*>/i.test(html)) {
    return html.replace(/<meta\s+charset=[^>]*>/i, match => `${match}\n${metaTag}`);
  }
  if (/<html\b[^>]*>/i.test(html)) {
    return html.replace(/<html\b[^>]*>/i, match => `${match}\n${metaTag}`);
  }
  return `${metaTag}\n${html}`;
}

async function readHtmlPage(filename, apiBase) {
  const filePath = path.join(WEB_PAGES_ROOT, filename);
  const html = await fs.promises.readFile(filePath, 'utf8');
  return injectApiMeta(html, apiBase);
}

export async function startFrontendServer({
  host = '127.0.0.1',
  port = 4174,
  apiBase = 'http://127.0.0.1:4173',
  onShutdown,
} = {}) {
  const normalizedApiBase = normalizeApiBase(apiBase);
  const numericPort = Number(port);

  const server = http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const activePort = server.address()?.port || numericPort;

    if (url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({
        role: 'frontend',
        ready: true,
        port: activePort,
        host,
        apiBase: normalizedApiBase,
        pid: process.pid,
      }));
      return;
    }

    if (url.pathname === '/api/shutdown') {
      if (req.method !== 'POST') {
        res.writeHead(405, { Allow: 'POST' });
        res.end();
        return;
      }
      res.writeHead(202, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ stopping: true, role: 'frontend' }));
      setTimeout(() => {
        if (typeof onShutdown === 'function') onShutdown();
        else server.close();
      }, 25);
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      res.end();
      return;
    }

    if (await serveCelesketchStaticAsset(url.pathname, req, res, resolveCelesketchDistDir())) {
      return;
    }

    if (url.pathname.startsWith('/media/')) {
      const rel = url.pathname.slice('/media/'.length);
      if (!rel || rel.includes('..') || rel.includes('\\')) {
        res.writeHead(400); res.end('Invalid media path'); return;
      }
      const target = path.resolve(WEB_MEDIA_ROOT, rel);
      if (!target.startsWith(WEB_MEDIA_ROOT + path.sep)) {
        res.writeHead(403); res.end('Forbidden'); return;
      }
      try {
        const data = await fs.promises.readFile(target);
        const ext = path.extname(target).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MEDIA_MIME[ext] || 'application/octet-stream',
          'Cache-Control': 'public, max-age=3600',
        });
        res.end(req.method === 'HEAD' ? undefined : data);
      } catch {
        res.writeHead(404); res.end('Media not found');
      }
      return;
    }

    if (url.pathname === '/connection/archify-client.js') {
      try {
        const script = await fs.promises.readFile(path.join(WEB_CONNECTION_ROOT, 'archify-client.js'), 'utf8');
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(req.method === 'HEAD' ? undefined : script);
      } catch (error) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Frontend connection layer load failed: ' + error.message);
      }
      return;
    }

    const effectiveApiBase = url.searchParams.has('api')
      ? normalizeApiBase(url.searchParams.get('api'))
      : normalizedApiBase;

    if (url.pathname === '/view/ai-windows-3d.html') {
      try {
        const raw = await fs.promises.readFile(path.join(WEB_VIEWS_ROOT, 'ai-windows-3d.html'), 'utf8');
        const body = injectApiMeta(raw, effectiveApiBase);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(req.method === 'HEAD' ? undefined : body);
      } catch (error) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Frontend view load failed: ' + error.message);
      }
      return;
    }

    if (url.pathname === '/view/celesketch-3d.html') {
      try {
        const upstream = await fetch(`${effectiveApiBase}/view/celesketch-3d.html`);
        if (!upstream.ok) {
          res.writeHead(upstream.status, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end(await upstream.text());
          return;
        }
        const raw = await upstream.text();
        const body = injectApiMeta(raw, effectiveApiBase);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(req.method === 'HEAD' ? undefined : body);
      } catch (error) {
        res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Frontend Celesketch proxy failed: ' + error.message);
      }
      return;
    }

    let pageFile = null;
    if (url.pathname === '/' || url.pathname === '/index.html') pageFile = 'dashboard.html';
    else if (url.pathname === '/history' || url.pathname === '/replay') pageFile = 'history.html';
    else if (url.pathname === '/reviews') pageFile = 'reviews.html';

    if (pageFile) {
      try {
        const body = await readHtmlPage(pageFile, effectiveApiBase);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(req.method === 'HEAD' ? undefined : body);
      } catch (error) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Frontend page load failed: ' + error.message);
      }
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Not found', role: 'frontend', apiBase: normalizedApiBase }));
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(numericPort, host, () => {
      server.removeListener('error', reject);
      resolve();
    });
  });

  const bound = server.address();
  const actualPort = typeof bound === 'object' && bound ? bound.port : numericPort;
  return {
    server,
    host,
    port: actualPort,
    apiBase: normalizedApiBase,
    url: `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${actualPort}`,
    close: () => new Promise(resolve => server.close(() => resolve())),
  };
}

function parseCliOption(args, names, fallback) {
  for (const name of names) {
    const eqPrefix = `${name}=`;
    const inline = args.find(arg => arg.startsWith(eqPrefix));
    if (inline) return inline.slice(eqPrefix.length);
    const idx = args.indexOf(name);
    if (idx >= 0 && args[idx + 1] !== undefined) return args[idx + 1];
  }
  return fallback;
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    console.log('Usage: node src/frontend-server.mjs [--port 4174] [--host 127.0.0.1] [--api http://127.0.0.1:4173]');
    process.exit(0);
  }
  const host = parseCliOption(args, ['--host'], process.env.ARCHIFY_FRONTEND_HOST || '127.0.0.1');
  const port = Number(parseCliOption(args, ['--port'], process.env.ARCHIFY_FRONTEND_PORT || '4174'));
  const apiBase = parseCliOption(args, ['--api', '--api-base'], process.env.ARCHIFY_API_BASE || 'http://127.0.0.1:4173');

  const handle = await startFrontendServer({
    host,
    port,
    apiBase,
    onShutdown: () => {
      handle.close().then(() => process.exit(0));
    },
  });
  console.log(`Frontend UI ready: http://${host}:${handle.port} -> API ${handle.apiBase || '(same-origin)'}`);
  const shutdown = () => {
    handle.close().then(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
