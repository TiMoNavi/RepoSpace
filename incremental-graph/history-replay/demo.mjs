import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { sample } from './sample.mjs';
import { createReplay, project } from './turns.mjs';
import { reviewOptions } from './ai.mjs';
import { createLab, LabError } from './lab.mjs';

const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/lab', ['lab.html', 'text/html']],
  ['/lab.mjs', ['lab.mjs', 'text/javascript']],
  ['/lab.css', ['lab.css', 'text/css']],
  ['/app.mjs', ['app.mjs', 'text/javascript']],
  ['/scene.mjs', ['scene.mjs', 'text/javascript']],
  ['/styles.css', ['styles.css', 'text/css']],
]);

async function readAction(req) {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json')
    throw new LabError(415, '请使用 JSON');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1024) throw new LabError(413, '请求过大');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new LabError(400, '无效的 JSON');
  }
}

// Development preview only. HTTP clients can select fixture variants,
// never supply repository paths, arbitrary sources or model commands.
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
  let lab;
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
      let source;
      try {
        source = readFileSync(new URL('./web/' + file, import.meta.url));
      } catch {
        return reply(404, { error: '资源不存在' });
      }
      res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' });
      return res.end(source);
    }
    if (req.url === '/api/lab' && ['GET', 'POST'].includes(req.method)) {
      try {
        const workspace = await (lab ??= createLab({ ai }));
        if (req.method === 'GET') return reply(200, workspace.state());
        const state = await workspace.dispatch(await readAction(req));
        return reply(state.outcome === 'failed' ? 503 : 200, state);
      } catch (error) {
        if (error instanceof LabError) return reply(error.status, { error: error.message });
        return reply(503, { error: '工作台暂不可用' });
      }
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
  server.once('close', () => lab?.then(workspace => workspace.dispose(), () => {}));
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await preview(reviewOptions(process.argv.slice(2)));
  server.listen(Number(process.env.PORT ?? 4173), '127.0.0.1', () => {
    console.log(`RepoSpace · http://127.0.0.1:${server.address().port}/`);
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close());
}
