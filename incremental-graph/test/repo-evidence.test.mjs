// Source evidence must never make the dashboard slow or a diagram unrenderable.
//  - the line counts of every cited file come from ONE git process (a process per file, synchronously,
//    stalled the whole server on Windows: the dashboard sat on "loading")
//  - a remote Archify would reject (a local path, a token in the URL) means "no evidence", not a notice page
//  - a diagram whose evidence the renderer rejects is still rendered, without the evidence
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { GitEvidence, isCitableRemote, resolveGitEvidence } from '../src/lib/repo-evidence.mjs';
import { IncrementalIndex } from '../src/lib/incremental-index.mjs';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENV = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' };

async function repoWith(files, origin) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'evidence-'));
  for (const [file, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(dir, file)), { recursive: true });
    await fs.writeFile(path.join(dir, file), text);
  }
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore', env: ENV });
  git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'base');
  if (origin) git('remote', 'add', 'origin', origin);
  return dir;
}

test('which remotes Archify can cite', () => {
  for (const ok of ['https://github.com/o/r.git', 'https://gitlab.com/g/s/r', 'git@github.com:o/r.git', 'ssh://git@host.example/o/r.git']) {
    assert.equal(isCitableRemote(ok), true, ok);
  }
  for (const bad of ['', '/d/VR/repo', 'D:\\VR\\repo', '../repo', 'file:///tmp/r', 'https://user:token@github.com/o/r.git', 'https://github.com', 'https://github.com/o/r?x=1', 'not a url']) {
    assert.equal(isCitableRemote(bad), false, bad);
  }
});

test('line counts of many files come from one batch and equal the one-by-one counts', async t => {
  const dir = await repoWith({
    'a.ts': 'one\ntwo\nthree\n', 'b.ts': 'no trailing newline', 'c.ts': '', 'd.ts': '\n', 'sub/e.ts': 'x\r\ny\r\n', 'f.ts': 'é中文\nline2\n',
  }, 'https://github.com/o/r.git');
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const make = () => resolveGitEvidence(dir) && new GitEvidence({ ...Object.assign({}, resolveGitEvidence(dir)) });
  const batch = make();
  const single = make();
  const paths = ['a.ts', 'b.ts', 'c.ts', 'd.ts', 'sub/e.ts', 'f.ts', 'missing.ts'];
  batch.prefetchLines(paths);
  for (const p of paths.filter(p => p !== 'missing.ts')) {
    assert.ok(batch.lineCache.has(p), p + ' was fetched by the batch');
    assert.equal(batch.lineCount(p), single.lineCount(p), p);
  }
  assert.deepEqual(['a.ts', 'b.ts', 'c.ts', 'd.ts', 'sub/e.ts', 'f.ts'].map(p => batch.lineCount(p)), [3, 1, 0, 1, 2, 2]);
  assert.equal(batch.lineCache.has('missing.ts'), false, 'a path that is not at the revision is left alone');
  assert.deepEqual(batch.cite('a.ts', { line: 2 }), { path: 'a.ts', line: 2 });
  assert.equal(batch.cite('a.ts', { line: 4 }), null, 'a line beyond the end cannot be cited');
});

test('a remote Archify would reject means no evidence; a good one is resolved once and reused', async t => {
  const local = await repoWith({ 'a.ts': 'x\n' }, '/some/local/path');
  const token = await repoWith({ 'a.ts': 'x\n' }, 'https://user:secret@github.com/o/r.git');
  const good = await repoWith({ 'a.ts': 'x\n' }, 'https://github.com/o/r.git');
  t.after(async () => { for (const d of [local, token, good]) await fs.rm(d, { recursive: true, force: true }); });
  assert.equal(resolveGitEvidence(local), null);
  assert.equal(resolveGitEvidence(token), null);
  const first = resolveGitEvidence(good);
  assert.ok(first);
  assert.equal(resolveGitEvidence(good), first, 'the same object: its line-count cache survives between updates');
});

test('a diagram whose source evidence the renderer rejects is still rendered, without the evidence', async t => {
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'evidence-render-'));
  t.after(() => fs.rm(scratch, { recursive: true, force: true }));
  const index = new IncrementalIndex({ projectRoot: appRoot, dataRoot: path.join(scratch, 'data'), render: true });
  const diagram = {
    schema_version: 1, diagram_type: 'architecture',
    meta: { title: 'demo', subtitle: 's', output: 'demo.html', repository: { url: '/not/a/remote', revision: 'a'.repeat(40) } },
    layout: { mode: 'auto' },
    components: [
      { id: 'a', type: 'backend', label: 'A', explanation: 'x', sources: [{ path: 'src/cli.mjs', line: 1 }] },
      { id: 'b', type: 'backend', label: 'B', explanation: 'y' },
    ],
    connections: [{ from: 'a', to: 'b', label: 'calls' }],
  };
  const html = await index.renderDiagramHtml('architecture', diagram);
  assert.doesNotMatch(html, /暂时无法渲染/, 'the diagram is shown, not a notice');
  assert.match(html, /demo/);
});

test('the web clients say which request came back as a web page instead of JSON', async () => {
  const client = await fs.readFile(path.join(appRoot, 'frontends', 'web', 'connection', 'archify-client.js'), 'utf8');
  const dashboard = await fs.readFile(path.join(appRoot, 'frontends', 'web', 'pages', 'dashboard.html'), 'utf8');
  for (const [name, source] of [['archify-client.js', client], ['dashboard.html', dashboard]]) {
    assert.match(source, /网页（HTML）/, name + ' names the failure');
    assert.match(source, /重启后端/, name + ' says what to do');
  }
  assert.doesNotMatch(dashboard, /await (res|response|stRes|catalogResponse|historyResponse)\.json\(\)/, 'no bare .json() left on the dashboard');
});
