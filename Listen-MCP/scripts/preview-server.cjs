const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const previewFile = path.join(root, 'preview.html');
const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
};

const server = http.createServer((request, response) => {
  const pathname = new URL(request.url || '/', 'http://127.0.0.1').pathname;
  if (pathname === '/health') {
    response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    response.end('Listen MCP 3D preview is running');
    return;
  }

  if (pathname.startsWith('/media/')) {
    const assetPath = path.resolve(root, `.${decodeURIComponent(pathname)}`);
    if (!assetPath.startsWith(path.join(root, 'media') + path.sep) || !fs.existsSync(assetPath) || !fs.statSync(assetPath).isFile()) {
      response.writeHead(404);
      response.end('Not found');
      return;
    }
    response.writeHead(200, {
      'content-type': contentTypes[path.extname(assetPath)] || 'application/octet-stream',
      'cache-control': 'public, max-age=3600',
      'x-content-type-options': 'nosniff',
    });
    fs.createReadStream(assetPath).pipe(response);
    return;
  }

  if (pathname !== '/' && pathname !== '/index.html') {
    response.writeHead(404);
    response.end('Not found');
    return;
  }
  response.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  fs.createReadStream(previewFile).pipe(response);
});

const port = Number(process.env.PORT || 4174);
server.listen(port, '127.0.0.1', () => console.log(`Listen MCP 3D preview at http://127.0.0.1:${port}/`));
