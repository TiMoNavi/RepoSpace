// Repository identity + citation verification for Archify source evidence.
//
// Archify's architecture HTML embeds `sources` only after the renderer verifies every citation
// against the pinned git revision (see vendor/archify/renderers/shared/repository-evidence.mjs).
// The live watcher reads a working tree that may contain uncommitted edits, so this helper
// checks citations against HEAD first and drops the ones that cannot be verified there.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const FULL_SHA = /^[a-f0-9]{40}$/i;

// Archify accepts only a credential-free HTTP(S) or Git SSH address. A local path, a file:// URL or a URL
// with a token in it makes the renderer reject the whole diagram, so such a remote means "no evidence".
export function isCitableRemote(url) {
  const text = String(url || '').trim();
  if (!text || /\s/.test(text)) return false;
  if (/^https?:\/\//i.test(text)) return /^https?:\/\/[^\/@?#]+\/[^?#]+$/i.test(text);
  return /^(?:ssh:\/\/)?git@[^\/:@?#]+[:\/][^?#]+$/i.test(text);
}

function git(projectRoot, args) {
  const result = spawnSync('git', ['--no-replace-objects', '-C', projectRoot, ...args], {
    encoding: 'utf8',
    timeout: 10_000,
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1' },
  });
  if (result.error || result.status !== 0) return null;
  return result.stdout;
}

export class GitEvidence {
  constructor({ topLevel, prefix, url, revision, linkMode = 'auto' }) {
    this.topLevel = topLevel;
    this.prefix = prefix;
    this.url = url;
    this.revision = revision;
    this.linkMode = linkMode;
    this.paths = null; // Set of repo-relative paths at HEAD
    this.lineCache = new Map();
  }

  /** Repo-relative path for an analysis-root-relative file path. */
  repoPath(relative) {
    const clean = String(relative || '').replace(/\\/g, '/').replace(/^\.\//, '');
    return this.prefix ? `${this.prefix}/${clean}` : clean;
  }

  treePaths() {
    if (this.paths) return this.paths;
    const out = git(this.topLevel, ['ls-tree', '-r', '-z', '--name-only', this.revision]);
    this.paths = new Set(out ? out.split('\0').filter(Boolean) : []);
    return this.paths;
  }

  /**
   * Line counts of many files at the pinned revision in ONE git process. Without this every cited file costs
   * a process of its own, and the calls are synchronous: on Windows a few hundred of them stall the whole
   * server (the dashboard sits on "loading") for tens of seconds.
   */
  prefetchLines(repoPaths) {
    const wanted = [...new Set(repoPaths)].filter(p => !this.lineCache.has(p) && this.existsAtRevision(p));
    if (!wanted.length) return;
    const result = spawnSync('git', ['--no-replace-objects', '-C', this.topLevel, 'cat-file', '--batch'], {
      input: wanted.map(p => `${this.revision}:${p}`).join('\n') + '\n',
      timeout: 30_000,
      maxBuffer: 512 * 1024 * 1024,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1' },
    });
    if (result.error || result.status !== 0 || !Buffer.isBuffer(result.stdout)) return; // lineCount() falls back to one by one
    const out = result.stdout;
    let pos = 0;
    for (const repoPath of wanted) {
      const eol = out.indexOf(10, pos);
      if (eol < 0) return;
      const header = /^[0-9a-f]+ (\w+) (\d+)$/.exec(out.toString('utf8', pos, eol));
      pos = eol + 1;
      if (!header) { this.lineCache.set(repoPath, 0); continue; }
      const size = Number(header[2]);
      let lines = 0;
      for (let i = pos; i < pos + size; i++) if (out[i] === 10) lines += 1;
      if (size > 0 && out[pos + size - 1] !== 10) lines += 1;
      this.lineCache.set(repoPath, header[1] === 'blob' ? lines : 0);
      pos += size + 1;
    }
  }

  existsAtRevision(repoPath) {
    return this.treePaths().has(repoPath);
  }

  lineCount(repoPath) {
    if (this.lineCache.has(repoPath)) return this.lineCache.get(repoPath);
    const out = git(this.topLevel, ['show', `${this.revision}:${repoPath}`]);
    const count = out == null ? 0 : out.length === 0 ? 0 : out.split('\n').length - (out.endsWith('\n') ? 1 : 0);
    this.lineCache.set(repoPath, count);
    return count;
  }

  /**
   * Builds one Archify source reference `{ path, line?, end_line?, label? }` for an
   * analysis-root-relative path, or null when HEAD cannot verify it.
   */
  cite(relative, { line = null, endLine = null, label = null } = {}) {
    const repoPath = this.repoPath(relative);
    if (!this.existsAtRevision(repoPath)) return null;
    const cite = { path: repoPath };
    if (Number.isInteger(line) && line > 0) {
      const count = this.lineCount(repoPath);
      if (!count || line > count) return null;
      cite.line = line;
      if (Number.isInteger(endLine) && endLine >= line) cite.end_line = Math.min(endLine, count);
    }
    if (label) cite.label = String(label).slice(0, 48);
    return cite;
  }

  meta() {
    const repository = { url: this.url, revision: this.revision };
    if (this.linkMode === 'local-only') repository.link_mode = 'local-only';
    return repository;
  }
}

/**
 * Resolves the git identity of an analysis root. Returns null when the root is not inside a git
 * checkout with an origin remote and a pinned commit (evidence is simply omitted then).
 */
const RESOLVED = new Map();
const RESOLVE_TTL_MS = 5_000;

export function resolveGitEvidence(projectRoot, { linkMode = 'auto' } = {}) {
  // Resolving costs five git processes and throws the line-count cache away; every update and every
  // drill-down page used to pay for both.
  const cacheKey = path.resolve(projectRoot) + '\0' + linkMode;
  const hit = RESOLVED.get(cacheKey);
  if (hit && Date.now() - hit.at < RESOLVE_TTL_MS) return hit.evidence;
  const evidence = resolveGitEvidenceUncached(projectRoot, { linkMode });
  RESOLVED.set(cacheKey, { at: Date.now(), evidence });
  return evidence;
}

function resolveGitEvidenceUncached(projectRoot, { linkMode = 'auto' } = {}) {
  const root = path.resolve(projectRoot);
  const top = git(root, ['rev-parse', '--show-toplevel']);
  if (!top || !top.trim()) return null;
  let topLevel;
  try { topLevel = fs.realpathSync(top.trim()); } catch { return null; }
  const prefixOut = git(root, ['rev-parse', '--show-prefix']);
  const prefix = prefixOut == null ? '' : prefixOut.trim().replace(/\/+$/, '');
  const url = (git(root, ['remote', 'get-url', 'origin']) || '').trim();
  const revision = (git(root, ['rev-parse', 'HEAD']) || '').trim();
  if (!url || !FULL_SHA.test(revision) || !isCitableRemote(url)) return null;
  let effectiveLinkMode = linkMode;
  if (effectiveLinkMode === 'auto') {
    // SSH origins are treated as internal checkouts: keep citations local instead of emitting
    // public web links that may point at a private repository.
    effectiveLinkMode = /^(?:ssh:\/\/|git@)/i.test(url) ? 'local-only' : 'web';
  }
  return new GitEvidence({ topLevel, prefix, url, revision: revision.toLowerCase(), linkMode: effectiveLinkMode });
}
