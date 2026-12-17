import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { sample } from './sample.mjs';
import { createReplay, project } from './turns.mjs';
import { reviewOptions } from './ai.mjs';

const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/app.mjs', ['app.mjs', 'text/javascript']],
  ['/scene.mjs', ['scene.mjs', 'text/javascript']],
  ['/styles.css', ['styles.css', 'text/css']],
]);

// Development preview only. No repository path, source code, model command,
// or event payload can be specified by an HTTP client.
export async function preview(ai) {
  const fixture = sample();
  let failOnce = false;
  const replay = createReplay(fixture.root, { ai, generate(...args) {
    if (failOnce) { failOnce = false; throw new Error('模拟生成失败'); }
    return project(...args);
  } });
  let event = { sequence: 0 };
  try {
    await replay.turnEnded(event);
  } catch (error) {
    fixture.dispose();
    throw error;
  }
  let busy = false;
  const server = createServer(async (req, res) => {
    const origin = `http://127.0.0.1:${server.address().port}`;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'");
    function reply(status, value) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(value));
    }
    if ('http://' + req.headers.host !== origin || (req.method === 'POST' && req.headers.origin !== origin))
      return reply(403, { error: '仅允许本机预览页访问' });
    if (req.url === '/favicon.ico') {
      res.writeHead(204);
      return res.end();
    }
    if (req.method === 'GET' && assets.has(req.url)) {
      const [file, type] = assets.get(req.url);
      const source = readFileSync(new URL('./web/' + file, import.meta.url));
      res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' });
      return res.end(source);
    }
    if (req.method === 'GET' && req.url === '/api/snapshot')
      return reply(200, { snapshot: replay.current, retry: replay.current.sequence < event.sequence });
    if (req.method !== 'POST' || !['/api/edit', '/api/undo', '/api/fail', '/api/retry', '/api/repeat'].includes(req.url))
      return reply(404, { error: '未知操作' });
    if (busy) return reply(409, { error: '正在生成，请稍后重试' });
    busy = true;
    try {
      if (!['/api/retry', '/api/repeat'].includes(req.url)) {
        failOnce = req.url === '/api/fail';
        fixture.edit(failOnce ? !replay.current.drift.added.length : req.url === '/api/edit');
        event = { sequence: event.sequence + 1, changedFiles: ['A/index.ts'] };
      }
      reply(200, await replay.turnEnded(event));
    } catch {
      reply(503, { error: '生成失败，保留上次完整快照', retry: true, snapshot: replay.current });
    } finally {
      busy = false;
    }
  });
  server.once('close', fixture.dispose);
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await preview(reviewOptions(process.argv.slice(2)));
  server.listen(Number(process.env.PORT ?? 4173), '127.0.0.1', () => {
    console.log(`RepoSpace · http://127.0.0.1:${server.address().port}/`);
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close());
}
