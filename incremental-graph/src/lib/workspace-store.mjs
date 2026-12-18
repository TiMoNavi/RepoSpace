import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const stable = value => JSON.stringify(value, null, 2) + '\n';

function atomicWrite(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = file + '.next-' + process.pid + '-' + randomUUID().slice(0, 8);
  fs.writeFileSync(temporary, content);
  fs.renameSync(temporary, file);
}

export function sanitizeBranchSlug(branch) {
  const clean = String(branch || '').trim();
  if (!clean) return 'default';
  return clean
    .replaceAll('\\', '/')
    .replace(/^refs\/heads\//, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '--')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'default';
}

export function detectGitBranch(projectRoot) {
  if (!projectRoot) return { branch: 'default', branchSlug: 'default', gitDetected: false };
  let dir = path.resolve(projectRoot);
  for (let depth = 0; depth < 8; depth++) {
    const dotGit = path.join(dir, '.git');
    try {
      const stat = fs.statSync(dotGit);
      let gitDir = dotGit;
      if (stat.isFile()) {
        const content = fs.readFileSync(dotGit, 'utf8');
        const match = /^gitdir:\s*(.+)$/im.exec(content);
        if (match) gitDir = path.resolve(dir, match[1].trim());
      }
      const headFile = path.join(gitDir, 'HEAD');
      if (fs.existsSync(headFile)) {
        const head = fs.readFileSync(headFile, 'utf8').trim();
        const refMatch = /^ref:\s*refs\/heads\/(.+)$/i.exec(head);
        if (refMatch) {
          const branch = refMatch[1].trim();
          return { branch, branchSlug: sanitizeBranchSlug(branch), gitDetected: true, headFile };
        }
        if (/^[0-9a-f]{7,40}$/i.test(head)) {
          const branch = 'detached-' + head.slice(0, 8);
          return { branch, branchSlug: sanitizeBranchSlug(branch), gitDetected: true, headFile };
        }
      }
    } catch {
      // Walk up to parent directory.
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return { branch: 'default', branchSlug: 'default', gitDetected: false, headFile: null };
}

function normalizePosix(value) {
  if (typeof value !== 'string') return '';
  const clean = value.trim().replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '');
  if (!clean || clean === '.' || clean.startsWith('../') || path.posix.isAbsolute(clean)) return '';
  return path.posix.normalize(clean);
}

function parseArrowRule(text) {
  const match = /([a-zA-Z0-9_./@-]+)\s*(?:->|→)\s*([a-zA-Z0-9_./@-]+)(?:\s*[:：\-—]\s*(.+))?$/.exec(text.trim());
  if (!match) return null;
  return {
    from: normalizePosix(match[1]) || match[1].trim(),
    to: normalizePosix(match[2]) || match[2].trim(),
    ...(match[3]?.trim() ? { reason: match[3].trim() } : {}),
  };
}

export function parseBranchSpecMarkdown(raw, { branch = 'default', branchSlug = 'default', filePath = null } = {}) {
  const text = String(raw || '').replace(/^\uFEFF/, '');
  const lines = text.split(/\r\n|\r|\n/);
  let title = '';
  const featureLines = [];
  const focusPaths = new Set();
  const forbidden = [];
  const layers = [];
  let inFrontmatter = false;
  let frontmatterDone = false;
  let currentSection = '';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (i === 0 && trimmed === '---') {
      inFrontmatter = true;
      continue;
    }
    if (inFrontmatter) {
      if (trimmed === '---') {
        inFrontmatter = false;
        frontmatterDone = true;
        continue;
      }
      const kv = /^([a-zA-Z0-9_-]+)\s*:\s*(.+)$/.exec(trimmed);
      if (kv) {
        const key = kv[1].toLowerCase();
        const val = kv[2].trim().replace(/^['"]|['"]$/g, '');
        if (key === 'title' && !title) title = val;
        if (key === 'feature' || key === 'feature_line' || key === 'featureline') featureLines.push(val);
        if (key === 'paths' || key === 'focus' || key === 'focus_paths') {
          for (const part of val.replace(/^\[|\]$/g, '').split(/[,;]+/)) {
            const norm = normalizePosix(part.replace(/^['"`]|['"`]$/g, ''));
            if (norm) focusPaths.add(norm);
          }
        }
        if (key === 'layers') {
          const parsed = val.replace(/^\[|\]$/g, '').split(/\s*(?:->|→|,)\s*/).map(s => s.trim().replace(/^['"`]|['"`]$/g, '')).filter(Boolean);
          if (parsed.length >= 2) layers.push(...parsed);
        }
      }
      continue;
    }

    const heading = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (heading) {
      const headingText = heading[2].trim();
      if (heading[1].length === 1 && !title) title = headingText;
      currentSection = headingText.toLowerCase();
      continue;
    }

    for (const codeMatch of trimmed.matchAll(/`([^`]+)`/g)) {
      const candidate = codeMatch[1].trim();
      if (candidate.includes('/') || /\.(?:[cm]?[jt]sx?|kts?)$/i.test(candidate)) {
        const norm = normalizePosix(candidate);
        if (norm) focusPaths.add(norm);
      }
    }

    const bullet = /^[-*+]\s+(.+)$/.exec(trimmed);
    if (!bullet) continue;
    const item = bullet[1].trim();

    const forbiddenPrefix = /^(?:forbidden|forbid|disallow|禁止(?:依赖)?)\s*[:：]\s*(.+)$/i.exec(item);
    if (forbiddenPrefix || /forbidden|禁止/.test(currentSection)) {
      const rule = parseArrowRule(forbiddenPrefix ? forbiddenPrefix[1] : item);
      if (rule) {
        forbidden.push(rule);
        continue;
      }
    }

    const layerPrefix = /^(?:layers?|分层(?:方向)?)\s*[:：]\s*(.+)$/i.exec(item);
    if (layerPrefix || /layer|分层/.test(currentSection)) {
      const seq = (layerPrefix ? layerPrefix[1] : item).split(/\s*(?:->|→|,)\s*/).map(s => s.replace(/`/g, '').trim()).filter(Boolean);
      if (seq.length >= 2 && layers.length === 0) {
        layers.push(...seq);
        continue;
      }
    }

    if (/feature|功能线|关注|追踪|scope|focus/.test(currentSection) || !frontmatterDone) {
      featureLines.push(item);
    }
  }

  return {
    exists: true,
    branch,
    branchSlug,
    path: filePath,
    title: title || `Branch ${branch}`,
    featureLines: [...new Set(featureLines)].slice(0, 50),
    focusPaths: [...focusPaths].sort(),
    rules: {
      forbidden,
      layers,
    },
    raw: text,
  };
}

export class WorkspaceStore {
  constructor({ projectRoot, repospaceRoot = null } = {}) {
    this.projectRoot = path.resolve(projectRoot);
    this.root = repospaceRoot ? path.resolve(repospaceRoot) : path.join(this.projectRoot, '.repospace');
    this.localRoot = path.join(this.root, '.local');
  }

  currentBranch() {
    return detectGitBranch(this.projectRoot);
  }

  branchDir(branchSlug = this.currentBranch().branchSlug) {
    return path.join(this.root, 'branches', branchSlug);
  }

  branchSpecPath(branchSlug = this.currentBranch().branchSlug) {
    return path.join(this.root, 'branches', branchSlug + '.md');
  }

  plansDir(branchSlug = this.currentBranch().branchSlug) {
    return path.join(this.branchDir(branchSlug), 'plans');
  }

  proposalsPath(branchSlug = this.currentBranch().branchSlug) {
    return path.join(this.branchDir(branchSlug), 'proposals.json');
  }

  watchesPath(branchSlug = this.currentBranch().branchSlug) {
    return path.join(this.branchDir(branchSlug), 'watches.json');
  }

  driftLedgerPath(branchSlug = this.currentBranch().branchSlug) {
    return path.join(this.branchDir(branchSlug), 'drift-ledger.json');
  }

  rulesPath(branchSlug = this.currentBranch().branchSlug) {
    return path.join(this.branchDir(branchSlug), 'rules.json');
  }

  featuresPath(branchSlug = this.currentBranch().branchSlug) {
    return path.join(this.branchDir(branchSlug), 'features.json');
  }

  agentRunsDir() {
    return path.join(this.localRoot, 'agent-runs');
  }

  ensureInitialized() {
    fs.mkdirSync(this.root, { recursive: true });
    fs.mkdirSync(this.localRoot, { recursive: true });
    const gitignoreFile = path.join(this.root, '.gitignore');
    if (!fs.existsSync(gitignoreFile)) {
      atomicWrite(gitignoreFile, '.local/\n');
    }
  }

  exists() {
    return fs.existsSync(this.root);
  }

  readBranchSpec(branchInfo = this.currentBranch()) {
    const candidates = [
      this.branchSpecPath(branchInfo.branchSlug),
      path.join(this.branchDir(branchInfo.branchSlug), 'spec.md'),
      path.join(this.root, branchInfo.branchSlug + '.md'),
      ...(branchInfo.branchSlug !== 'default' ? [this.branchSpecPath('default')] : []),
    ];
    // Also discover any user-dropped .md file directly inside .repospace/ or .repospace/branches/
    if (fs.existsSync(this.root)) {
      try {
        const rootMds = fs.readdirSync(this.root)
          .filter(name => /\.md$/i.test(name) && !name.startsWith('.'))
          .sort()
          .map(name => path.join(this.root, name));
        candidates.push(...rootMds);
      } catch { /* ignore */ }
    }
    const branchesDir = path.join(this.root, 'branches');
    if (fs.existsSync(branchesDir)) {
      try {
        const branchMds = fs.readdirSync(branchesDir)
          .filter(name => /\.md$/i.test(name) && !name.startsWith('.'))
          .sort()
          .map(name => path.join(branchesDir, name));
        candidates.push(...branchMds);
      } catch { /* ignore */ }
    }
    for (const file of [...new Set(candidates)]) {
      if (fs.existsSync(file)) {
        try {
          const raw = fs.readFileSync(file, 'utf8');
          const relPath = path.relative(this.projectRoot, file).split(path.sep).join('/');
          return parseBranchSpecMarkdown(raw, {
            branch: branchInfo.branch,
            branchSlug: branchInfo.branchSlug,
            filePath: relPath,
          });
        } catch {
          // Ignore unreadable file.
        }
      }
    }
    return {
      exists: false,
      branch: branchInfo.branch,
      branchSlug: branchInfo.branchSlug,
      path: path.relative(this.projectRoot, this.branchSpecPath(branchInfo.branchSlug)).split(path.sep).join('/'),
      title: `Branch ${branchInfo.branch}`,
      featureLines: [],
      focusPaths: [],
      rules: { forbidden: [], layers: [] },
      raw: '',
    };
  }

  writeBranchSpec(markdown, branchInfo = this.currentBranch()) {
    this.ensureInitialized();
    const file = this.branchSpecPath(branchInfo.branchSlug);
    atomicWrite(file, String(markdown || ''));
    return this.readBranchSpec(branchInfo);
  }

  readRules(branchInfo = this.currentBranch()) {
    const spec = this.readBranchSpec(branchInfo);
    let fileRules = { forbidden: [], layers: [], strictLayers: false };
    try {
      const parsed = JSON.parse(fs.readFileSync(this.rulesPath(branchInfo.branchSlug), 'utf8'));
      if (parsed && typeof parsed === 'object') {
        fileRules = {
          forbidden: Array.isArray(parsed.forbidden) ? parsed.forbidden : [],
          layers: Array.isArray(parsed.layers) ? parsed.layers : [],
          strictLayers: Boolean(parsed.strictLayers),
        };
      }
    } catch (error) {
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
    }
    // `branches/default.md` holds the rules every branch shares; a branch spec adds to them, it does not replace them.
    // (Otherwise writing a spec for `main` would silently switch the team's layer rules off on main.)
    let shared = { forbidden: [], layers: [] };
    const sharedFile = this.branchSpecPath('default');
    if (branchInfo.branchSlug !== 'default' && fs.existsSync(sharedFile)) {
      try { shared = parseBranchSpecMarkdown(fs.readFileSync(sharedFile, 'utf8'), { branch: 'default', branchSlug: 'default', filePath: 'default.md' }).rules; }
      catch { /* an unreadable shared spec adds nothing */ }
    }
    const mergedForbidden = [...(shared.forbidden || []), ...(spec.rules?.forbidden || []), ...fileRules.forbidden];
    const seenForbidden = new Set();
    const forbidden = mergedForbidden.filter(rule => {
      if (!rule?.from || !rule?.to) return false;
      const key = `${rule.from}\0${rule.to}`;
      if (seenForbidden.has(key)) return false;
      seenForbidden.add(key);
      return true;
    });
    const layers = fileRules.layers.length ? fileRules.layers : (spec.rules?.layers?.length ? spec.rules.layers : (shared.layers || []));
    return { forbidden, layers, strictLayers: fileRules.strictLayers };
  }

  writeRules(rules, branchInfo = this.currentBranch()) {
    this.ensureInitialized();
    const normalized = {
      version: 1,
      branch: branchInfo.branch,
      updatedAt: new Date().toISOString(),
      forbidden: Array.isArray(rules?.forbidden) ? rules.forbidden : [],
      layers: Array.isArray(rules?.layers) ? rules.layers : [],
      strictLayers: Boolean(rules?.strictLayers),
    };
    atomicWrite(this.rulesPath(branchInfo.branchSlug), stable(normalized));
    return normalized;
  }

  mirrorPlan(id, diagram, bindings = null, meta = {}, branchInfo = this.currentBranch()) {
    this.ensureInitialized();
    const dir = this.plansDir(branchInfo.branchSlug);
    const planFile = path.join(dir, id + '.json');
    atomicWrite(planFile, stable(diagram));
    const bpFile = path.join(dir, id + '.blueprint.json');
    if (bindings) {
      atomicWrite(bpFile, stable({
        id,
        branch: branchInfo.branch,
        version: meta.version || 1,
        updatedAt: meta.updatedAt || new Date().toISOString(),
        bindings,
      }));
    } else {
      fs.rmSync(bpFile, { force: true });
    }
    return {
      planFile: path.relative(this.projectRoot, planFile).split(path.sep).join('/'),
      branch: branchInfo.branch,
      branchSlug: branchInfo.branchSlug,
    };
  }

  readJson(file, fallback) {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT' || error instanceof SyntaxError) return fallback;
      throw error;
    }
  }

  writeJson(file, value) {
    this.ensureInitialized();
    atomicWrite(file, stable(value));
  }

  // `.repospace/features.json` is a shared, tracked baseline (what the team agrees the modules are);
  // a branch's own `branches/<branch>/features.json` (written by AI classification) wins per path.
  readFeatures(branchInfo = this.currentBranch()) {
    const own = this.readJson(this.featuresPath(branchInfo.branchSlug), { version: 1, branch: branchInfo.branch, features: [] });
    const shared = this.readJson(path.join(this.root, 'features.json'), { version: 1, features: [] });
    const ownList = Array.isArray(own.features) ? own.features : [];
    const sharedList = Array.isArray(shared.features) ? shared.features : [];
    const taken = new Set(ownList.map(item => item?.path));
    return [...sharedList.filter(item => item && !taken.has(item.path)), ...ownList];
  }

  upsertFeature({ path: targetPath, label, domain = '', summary = '', kind = 'module' } = {}, branchInfo = this.currentBranch()) {
    const cleanPath = normalizePosix(targetPath);
    const cleanLabel = String(label || '').trim();
    if (!cleanPath || !cleanLabel) throw new Error('Feature classification requires path and label');
    const current = this.readFeatures(branchInfo);
    const now = new Date().toISOString();
    const existing = current.find(item => item.path === cleanPath);
    const entry = {
      path: cleanPath,
      label: cleanLabel,
      ...(String(domain || '').trim() ? { domain: String(domain).trim() } : {}),
      ...(String(summary || '').trim() ? { summary: String(summary).trim() } : {}),
      kind: String(kind || 'module'),
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    const next = [...current.filter(item => item.path !== cleanPath), entry].sort((a, b) => a.path.localeCompare(b.path));
    this.writeJson(this.featuresPath(branchInfo.branchSlug), {
      version: 1,
      branch: branchInfo.branch,
      updatedAt: now,
      features: next,
    });
    return { feature: entry, features: next };
  }

  // The ideal architecture the team keeps in the repository: `.repospace/ideal/*.json`, each an Archify
  // architecture diagram, optionally wrapped as { id, title, diagram, bindings }.
  readIdealFiles() {
    const dir = path.join(this.root, 'ideal');
    let names = [];
    try { names = fs.readdirSync(dir).filter(name => /\.json$/i.test(name) && !name.startsWith('.')).sort(); } catch { return []; }
    const plans = [];
    for (const name of names) {
      try {
        const data = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
        const diagram = Array.isArray(data?.components) ? data : data?.diagram;
        if (!Array.isArray(diagram?.components)) continue;
        const id = String(data?.id || name.replace(/\.json$/i, ''));
        plans.push({ id, title: data?.title || diagram?.meta?.title || id, source: 'workspace', diagram, bindings: data?.bindings || null });
      } catch { /* a half-written file is ignored until it parses */ }
    }
    return plans;
  }

  readProposals(branchInfo = this.currentBranch()) {
    const data = this.readJson(this.proposalsPath(branchInfo.branchSlug), { version: 1, branch: branchInfo.branch, proposals: [] });
    return Array.isArray(data.proposals) ? data : { version: 1, branch: branchInfo.branch, proposals: [] };
  }

  writeProposals(data, branchInfo = this.currentBranch()) {
    this.writeJson(this.proposalsPath(branchInfo.branchSlug), {
      version: 1,
      branch: branchInfo.branch,
      updatedAt: new Date().toISOString(),
      proposals: Array.isArray(data.proposals) ? data.proposals : [],
    });
  }

  readDriftLedger(branchInfo = this.currentBranch()) {
    const data = this.readJson(this.driftLedgerPath(branchInfo.branchSlug), { version: 1, branch: branchInfo.branch, entries: [] });
    return Array.isArray(data.entries) ? data : { version: 1, branch: branchInfo.branch, entries: [] };
  }

  writeDriftLedger(data, branchInfo = this.currentBranch()) {
    this.writeJson(this.driftLedgerPath(branchInfo.branchSlug), {
      version: 1,
      branch: branchInfo.branch,
      updatedAt: new Date().toISOString(),
      entries: Array.isArray(data.entries) ? data.entries : [],
    });
  }

  recordAgentRun(run) {
    this.ensureInitialized();
    const id = run?.id || ('run-' + randomUUID().slice(0, 8));
    const at = run?.at || new Date().toISOString();
    const stamp = at.replace(/[:.]/g, '-');
    const file = path.join(this.agentRunsDir(), `${stamp}-${id}.json`);
    const record = {
      id,
      at,
      branch: this.currentBranch().branch,
      ...run,
    };
    atomicWrite(file, stable(record));
    return { id, file: path.relative(this.projectRoot, file).split(path.sep).join('/'), record };
  }

  listAgentRuns(limit = 20) {
    const dir = this.agentRunsDir();
    if (!fs.existsSync(dir)) return [];
    const files = fs.readdirSync(dir).filter(name => name.endsWith('.json')).sort().reverse().slice(0, limit);
    return files.map(name => this.readJson(path.join(dir, name), null)).filter(Boolean);
  }

  summary() {
    const branchInfo = this.currentBranch();
    const spec = this.readBranchSpec(branchInfo);
    const rules = this.readRules(branchInfo);
    const proposals = this.readProposals(branchInfo);
    const ledger = this.readDriftLedger(branchInfo);
    return {
      root: path.relative(this.projectRoot, this.root).split(path.sep).join('/') || '.repospace',
      exists: this.exists(),
      branch: branchInfo.branch,
      branchSlug: branchInfo.branchSlug,
      gitDetected: branchInfo.gitDetected,
      branchSpec: {
        exists: spec.exists,
        path: spec.path,
        title: spec.title,
        featureLineCount: spec.featureLines.length,
        featureLines: spec.featureLines.slice(0, 10),
        focusPaths: spec.focusPaths.slice(0, 20),
      },
      rules,
      pendingProposals: proposals.proposals.filter(p => p.status === 'pending_approval').length,
      driftCounts: {
        grace: ledger.entries.filter(e => e.status === 'grace').length,
        alert: ledger.entries.filter(e => e.status === 'alert').length,
        deferred: ledger.entries.filter(e => e.status === 'deferred').length,
        resolved: ledger.entries.filter(e => e.status === 'resolved').length,
      },
    };
  }
}
