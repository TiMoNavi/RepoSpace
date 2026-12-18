import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const ts = require(path.resolve(here, '../../vendor/archify/modules/code-analysis/vendor/typescript.cjs'));
export const SOURCE = /\.(?:[cm]?[jt]sx?)$/i;
export const IGNORED = new Set(['.git', '.archify-incremental', '.archify-live', 'node_modules', 'Library', 'Temp', 'Obj', 'Logs', 'Build', 'Builds', 'dist', 'coverage', 'vendor']);
const CANDIDATES = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '/index.ts', '/index.tsx', '/index.js', '/index.jsx', '/index.mjs', '/index.cjs'];

function stripJsonc(text) {
  let out = '';
  let i = 0;
  let inString = false;
  let escaped = false;
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      i++;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      i++;
      continue;
    }
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < text.length && text[i] !== '\n' && text[i] !== '\r') i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    out += ch;
    i++;
  }
  let cleaned = '';
  inString = false;
  escaped = false;
  for (let j = 0; j < out.length; j++) {
    const ch = out[j];
    if (inString) {
      cleaned += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      cleaned += ch;
      continue;
    }
    if (ch === ',') {
      let k = j + 1;
      while (k < out.length && /\s/.test(out[k])) k++;
      if (out[k] === '}' || out[k] === ']') continue;
    }
    cleaned += ch;
  }
  return cleaned;
}

function normalizePosix(value) {
  const normalized = path.posix.normalize(String(value || '').replaceAll('\\', '/').replace(/^\/+/, ''));
  return normalized === '.' ? '' : normalized.replace(/\/+$/, '');
}

export function loadPathAliases(projectRoot) {
  if (!projectRoot) return null;
  const root = path.resolve(projectRoot);
  for (const name of ['tsconfig.json', 'jsconfig.json']) {
    const configFile = path.join(root, name);
    if (!fs.existsSync(configFile)) continue;
    try {
      const raw = fs.readFileSync(configFile, 'utf8').replace(/^\uFEFF/, '');
      const parsed = JSON.parse(stripJsonc(raw));
      const compilerOptions = parsed?.compilerOptions;
      if (!compilerOptions || typeof compilerOptions !== 'object') return null;
      const baseUrlRaw = typeof compilerOptions.baseUrl === 'string' ? compilerOptions.baseUrl : '';
      const baseUrl = baseUrlRaw ? normalizePosix(baseUrlRaw) : '';
      const hasBaseUrl = typeof compilerOptions.baseUrl === 'string' && compilerOptions.baseUrl.trim().length > 0;
      const rawPaths = compilerOptions.paths && typeof compilerOptions.paths === 'object' ? compilerOptions.paths : {};
      const mappings = [];
      for (const [pattern, targets] of Object.entries(rawPaths)) {
        if (!Array.isArray(targets) || !targets.length) continue;
        const starIndex = pattern.indexOf('*');
        const prefix = starIndex >= 0 ? pattern.slice(0, starIndex) : pattern;
        const suffix = starIndex >= 0 ? pattern.slice(starIndex + 1) : '';
        const normalizedTargets = targets
          .filter(target => typeof target === 'string' && target.trim())
          .map(target => {
            const cleanTarget = target.replaceAll('\\', '/').replace(/^\.\//, '');
            const joined = baseUrl ? path.posix.join(baseUrl, cleanTarget) : cleanTarget;
            return path.posix.normalize(joined).replace(/^\.\//, '');
          })
          .filter(target => target && !target.startsWith('../') && !path.posix.isAbsolute(target));
        if (!normalizedTargets.length) continue;
        mappings.push({
          pattern,
          wildcard: starIndex >= 0,
          prefix,
          suffix,
          targets: normalizedTargets,
        });
      }
      mappings.sort((a, b) => (b.prefix.length - a.prefix.length) || a.pattern.localeCompare(b.pattern));
      if (!mappings.length && !hasBaseUrl) return null;
      return { configFile: name, baseUrl, hasBaseUrl, paths: rawPaths, mappings };
    } catch {
      continue;
    }
  }
  return null;
}

export function relativePath(root, absolute) {
  return path.relative(root, absolute).split(path.sep).join('/');
}

export async function listProjectFiles(root, relative = '') {
  const result = [];
  async function visit(directory) {
    let entries;
    try { entries = await fs.promises.readdir(directory, { withFileTypes: true }); }
    catch (error) { if (error.code === 'ENOENT') return; throw error; }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!IGNORED.has(entry.name)) await visit(path.join(directory, entry.name));
      } else if (entry.isFile()) {
        result.push(relativePath(root, path.join(directory, entry.name)));
      }
    }
  }
  const start = relative ? path.resolve(root, relative) : path.resolve(root);
  if (start !== path.resolve(root) && !start.startsWith(`${path.resolve(root)}${path.sep}`)) throw new Error('Scan path escapes the project root');
  await visit(start);
  return result;
}

function sha256(text) { return createHash('sha256').update(text).digest('hex'); }
function structuralFingerprint(node, source) {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, node.getText(source));
  const tokens = [];
  for (let token = scanner.scan(); token !== ts.SyntaxKind.EndOfFileToken; token = scanner.scan()) {
    tokens.push([token, scanner.getTokenText()]);
  }
  return sha256(JSON.stringify(tokens));
}
function declaredFunctionName(node, parent, index) {
  if (node.name) return node.name.getText();
  if (parent && ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) return parent.name.text;
  if (parent && ts.isPropertyAssignment(parent) && (ts.isIdentifier(parent.name) || ts.isStringLiteral(parent.name))) return parent.name.text;
  return `anonymous${index + 1}`;
}

export function parseSourceFile(rel, text, hash = sha256(text)) {
  const source = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true,
    /\.tsx$/i.test(rel) ? ts.ScriptKind.TSX : /\.(?:jsx)$/i.test(rel) ? ts.ScriptKind.JSX : /\.(?:[cm]?js)$/i.test(rel) ? ts.ScriptKind.JS : ts.ScriptKind.TS);
  const imports = [];
  const functions = [];
  const topCalls = [];
  let functionSerial = 0;

  function addImport(specifier, node, kind = 'static') {
    if (!specifier) return;
    const bindings = [];
    const named = node.importClause?.namedBindings;
    if (node.importClause?.name && !node.importClause.isTypeOnly) bindings.push({ local: node.importClause.name.text, original: 'default' });
    if (named && ts.isNamedImports(named)) {
      for (const item of named.elements) {
        if (!item.isTypeOnly) bindings.push({ local: item.name.text, original: item.propertyName?.text || item.name.text });
      }
    } else if (named && ts.isNamespaceImport(named)) {
      bindings.push({ local: named.name.text, original: '*' });
    }
    imports.push({ specifier, bindings, line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, kind });
  }

  function visit(node, owner = null, parent = null) {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      addImport(node.moduleSpecifier.text, node, 'static');
    }
    if (ts.isCallExpression(node)) {
      if ((node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText(source) === 'require')
        && node.arguments.length && ts.isStringLiteral(node.arguments[0])) addImport(node.arguments[0].text, node, 'dynamic');
      if (ts.isIdentifier(node.expression)) {
        (owner?.calls || topCalls).push({ name: node.expression.text, line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1 });
      } else if (ts.isPropertyAccessExpression(node.expression) && ts.isIdentifier(node.expression.expression)) {
        (owner?.calls || topCalls).push({ name: node.expression.name.text, namespace: node.expression.expression.text, line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1 });
      }
    }
    if (owner && (ts.isIfStatement(node) || ts.isConditionalExpression(node) || ts.isCaseClause(node)
      || ts.isIterationStatement(node, false) || ts.isCatchClause(node))) owner.complexity++;
    const isFunction = ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)
      || ts.isConstructorDeclaration(node) || ts.isArrowFunction(node) || ts.isFunctionExpression(node);
    let nextOwner = owner;
    if (isFunction) {
      const fn = {
        name: declaredFunctionName(node, parent, functionSerial++),
        line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
        endLine: source.getLineAndCharacterOfPosition(Math.max(node.getStart(source), node.end - 1)).line + 1,
        complexity: 1,
        nesting: owner ? owner.nesting + 1 : 0,
        fingerprint: structuralFingerprint(node, source),
        calls: [],
      };
      functions.push(fn);
      nextOwner = fn;
    }
    ts.forEachChild(node, child => visit(child, nextOwner, node));
  }
  visit(source);

  return {
    path: rel,
    hash, topCalls,
    structureFingerprint: structuralFingerprint(source, source),
    loc: text.length ? text.split(/\r\n|\r|\n/).length : 0,
    imports,
    functions,
    parseErrors: source.parseDiagnostics.length,
  };
}


function expandBaseCandidates(base) {
  const clean = base.replace(/^\.\//, '');
  if (!clean || clean === '.' || clean.startsWith('../') || path.posix.isAbsolute(clean)) return [];
  const paths = CANDIDATES.map(suffix => clean + suffix);
  if (/\.js$/i.test(clean)) paths.push(clean.slice(0, -3) + '.ts', clean.slice(0, -3) + '.tsx', clean.slice(0, -3) + '.mts', clean.slice(0, -3) + '.cts');
  if (/\.[mc]js$/i.test(clean)) paths.push(clean.slice(0, -2) + 'ts');
  return paths;
}

function normalizeAliasConfig(aliasConfig) {
  if (!aliasConfig || typeof aliasConfig !== 'object') return null;
  if (Array.isArray(aliasConfig.mappings)) return aliasConfig;
  const source = aliasConfig.compilerOptions && typeof aliasConfig.compilerOptions === 'object'
    ? aliasConfig.compilerOptions
    : aliasConfig;
  const baseUrlRaw = typeof source.baseUrl === 'string' ? source.baseUrl : '';
  const baseUrl = baseUrlRaw ? normalizePosix(baseUrlRaw) : '';
  const hasBaseUrl = typeof source.baseUrl === 'string' && source.baseUrl.trim().length > 0;
  const rawPaths = source.paths && typeof source.paths === 'object' ? source.paths : {};
  const mappings = [];
  for (const [pattern, targets] of Object.entries(rawPaths)) {
    if (!Array.isArray(targets) || !targets.length) continue;
    const starIndex = pattern.indexOf('*');
    const prefix = starIndex >= 0 ? pattern.slice(0, starIndex) : pattern;
    const suffix = starIndex >= 0 ? pattern.slice(starIndex + 1) : '';
    const normalizedTargets = targets
      .filter(target => typeof target === 'string' && target.trim())
      .map(target => {
        const cleanTarget = target.replaceAll('\\', '/').replace(/^\.\//, '');
        const joined = baseUrl ? path.posix.join(baseUrl, cleanTarget) : cleanTarget;
        return path.posix.normalize(joined).replace(/^\.\//, '');
      })
      .filter(target => target && !target.startsWith('../') && !path.posix.isAbsolute(target));
    if (normalizedTargets.length) {
      mappings.push({ pattern, wildcard: starIndex >= 0, prefix, suffix, targets: normalizedTargets });
    }
  }
  mappings.sort((a, b) => (b.prefix.length - a.prefix.length) || a.pattern.localeCompare(b.pattern));
  if (!mappings.length && !hasBaseUrl) return null;
  return { baseUrl, hasBaseUrl, paths: rawPaths, mappings };
}

function matchesAliasSpecifier(specifier, aliasConfig) {
  const normalized = normalizeAliasConfig(aliasConfig);
  if (!normalized || !specifier || specifier.startsWith('.')) return false;
  for (const mapping of normalized.mappings) {
    if (!mapping.wildcard) {
      if (specifier === mapping.pattern) return true;
    } else if (specifier.startsWith(mapping.prefix) && specifier.endsWith(mapping.suffix)
      && specifier.length >= mapping.prefix.length + mapping.suffix.length) {
      return true;
    }
  }
  return false;
}

// Keep alternatives even for missing targets. Adding a file can change an
// existing importer's resolution without changing that importer's source.
export function candidates(from, specifier, aliasConfig = null) {
  if (!specifier) return [];
  if (specifier.startsWith('.')) {
    const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), specifier));
    return expandBaseCandidates(base);
  }
  const normalized = normalizeAliasConfig(aliasConfig);
  if (!normalized) return [];
  const results = new Set();
  for (const mapping of normalized.mappings) {
    if (!mapping.wildcard) {
      if (specifier !== mapping.pattern) continue;
      for (const target of mapping.targets) {
        for (const candidate of expandBaseCandidates(path.posix.normalize(target))) results.add(candidate);
      }
      continue;
    }
    if (!specifier.startsWith(mapping.prefix) || !specifier.endsWith(mapping.suffix)) continue;
    if (specifier.length < mapping.prefix.length + mapping.suffix.length) continue;
    const matched = specifier.slice(mapping.prefix.length, specifier.length - mapping.suffix.length);
    for (const target of mapping.targets) {
      const replaced = target.includes('*') ? target.replace('*', matched) : path.posix.join(target, matched);
      const base = path.posix.normalize(replaced);
      for (const candidate of expandBaseCandidates(base)) results.add(candidate);
    }
  }
  return [...results];
}

export function moduleOf(file) {
  const parts = file.split('/');
  return parts.length > 1 ? parts.slice(0, -1).slice(0, 2).join('/') : '(root)';
}

function adjust(counts, key, difference) {
  const count = (counts.get(key) || 0) + difference;
  if (count) counts.set(key, count);
  else counts.delete(key);
}

export class CodeGraph {
  constructor(files = {}, { aliases = null, projectRoot = null } = {}) {
    this.aliases = normalizeAliasConfig(aliases) || (projectRoot ? loadPathAliases(projectRoot) : null);
    this.files = new Map();
    this.users = new Map();
    this.links = new Map();
    this.modules = new Map();
    this.edges = new Map();
    this.apply(files, Object.keys(files));
  }

  track(file, fact, sign) {
    const id = moduleOf(file);
    const group = this.modules.get(id) || { id, path: id === '(root)' ? '' : id, label: id, files: 0, loc: 0 };
    group.files += sign;
    group.loc += sign * fact.loc;
    if (group.files) this.modules.set(id, group);
    else this.modules.delete(id);
    for (const entry of fact.imports) {
      for (const target of candidates(file, entry.specifier, this.aliases)) {
        if (sign > 0) {
          if (!this.users.has(target)) this.users.set(target, new Set());
          this.users.get(target).add(file);
        } else {
          const users = this.users.get(target);
          users?.delete(file);
          if (!users?.size) this.users.delete(target);
        }
      }
    }
  }

  apply(files, changed) {
    const affected = new Set(changed);
    for (const file of changed) {
      const old = this.files.get(file);
      const next = files[file];
      if (!old || !next) for (const user of this.users.get(file) || []) affected.add(user);
      if (old) this.track(file, old, -1);
      if (next) {
        this.track(file, next, 1);
        this.files.set(file, next);
      } else this.files.delete(file);
    }
    for (const file of affected) {
      const from = moduleOf(file);
      const tally = (to, n) => {
        if (to && moduleOf(to) !== from) adjust(this.edges, from + '\0' + moduleOf(to), n);
      };
      for (const edge of this.links.get(file) || []) tally(edge.to, -1);
      if (!this.files.has(file)) { this.links.delete(file); continue; }
      const links = this.files.get(file).imports.map(entry => {
        const to = candidates(file, entry.specifier, this.aliases).find(p => this.files.has(p)) || null;
        tally(to, 1);
        return { from: file, ...entry, to, resolved: Boolean(to) };
      });
      this.links.set(file, links);
    }
    return affected;
  }

  // Atlas uses dense numeric positions, so materialize them at export only.
  atlasInput() {
    const paths = [...this.files.keys()].sort();
    const modules = new Map([...this.modules].map(([id, group]) => [id, { ...group, fanIn: 0, fanOut: 0 }]));
    for (const key of this.edges.keys()) {
      const [from, to] = key.split('\0');
      modules.get(from).fanOut++;
      modules.get(to).fanIn++;
    }
    const imports = paths.flatMap(p => this.links.get(p));
    const unresolved = { external: 0, unknown: 0 };
    for (const edge of imports) {
      if (!edge.to) {
        const isInternal = edge.specifier.startsWith('.') || matchesAliasSpecifier(edge.specifier, this.aliases);
        unresolved[isInternal ? 'unknown' : 'external']++;
      }
    }
    return {
      graph: { modules: [...modules.values()], fileModules: Object.fromEntries(paths.map(p => [p, moduleOf(p)])) },
      facts: {
        repository: { language: 'ts' }, imports, unresolved,
        files: paths.map(path => ({ path, loc: this.files.get(path).loc, role: 'source' })),
        functions: paths.flatMap(file => this.files.get(file).functions.map(({ calls, ...fn }) => ({ ...fn, file }))),
        parse_errors: paths.filter(path => this.files.get(path).parseErrors),
      },
    };
  }
}

const ANY_CODE_FILE = /\.(?:[cm]?[jt]sx?|py|go|rs|java|kt|kts|cs|cpp|cc|cxx|c|h|hpp|vue|svelte|rb|php|swift)$/i;
const LOW_PRIORITY_DIRS = new Set(['test', 'tests', '__tests__', 'fixtures', 'fixture', 'vendor', 'examples', 'example', 'docs', 'doc', 'locales', 'assets', 'brand-marks']);
const HIGH_PRIORITY_DIRS = new Set([
  'src', 'lib', 'core', 'app', 'packages', 'modules', 'services', 'service',
  'api', 'server', 'client', 'ui', 'components', 'features', 'domain', 'data',
  'renderers', 'architecture', 'sequence', 'tree', 'workflow', 'shared',
  'extract', 'evaluate', 'graphs', 'cli', 'bin', 'commands', 'routes', 'store',
]);

export function buildTreeDiagram(paths, options = {}) {
  const files = [...new Set(paths.map(file => file.replaceAll('\\', '/').replace(/^\.\//, '')))]
    .filter(file => file && !file.startsWith('../') && !path.posix.isAbsolute(file))
    .sort();
  const topLevel = new Set();
  const subtreeFiles = new Map();
  const subtreeCodeFiles = new Map();
  const directCodeFiles = new Map();
  const childDirectories = new Map();
  const subtreeDirectories = new Map();
  for (const file of files) {
    const parts = file.split('/');
    if (parts.length < 2) continue;
    const isCode = ANY_CODE_FILE.test(file);
    topLevel.add(parts[0]);
    const immediateDir = parts.slice(0, -1).join('/');
    if (isCode) directCodeFiles.set(immediateDir, (directCodeFiles.get(immediateDir) || 0) + 1);
    for (let depth = 1; depth < parts.length; depth++) {
      const directory = parts.slice(0, depth).join('/');
      subtreeFiles.set(directory, (subtreeFiles.get(directory) || 0) + 1);
      if (isCode) subtreeCodeFiles.set(directory, (subtreeCodeFiles.get(directory) || 0) + 1);
      if (depth > 1) {
        const parent = parts.slice(0, depth - 1).join('/');
        const children = childDirectories.get(parent) || new Set();
        children.add(directory);
        childDirectories.set(parent, children);
      }
    }
  }
  for (const [parent, children] of childDirectories) {
    for (const _child of children) {
      for (let ancestor = parent; ancestor;) {
        subtreeDirectories.set(ancestor, (subtreeDirectories.get(ancestor) || 0) + 1);
        const separator = ancestor.lastIndexOf('/');
        ancestor = separator < 0 ? '' : ancestor.slice(0, separator);
      }
    }
  }

  const descriptions = new Map([
    ['src', '核心源码'], ['lib', '共享库'], ['core', '核心模块'], ['app', '应用入口'],
    ['api', '接口层'], ['server', '服务端'], ['client', '客户端'], ['ui', '界面视图'],
    ['components', '界面组件'], ['services', '业务服务'], ['service', '业务服务'],
    ['data', '数据访问'], ['domain', '领域模型'], ['utils', '工具函数'], ['util', '工具函数'],
    ['assets', '界面资源'], ['bin', '命令行入口'], ['cli', '命令行模块'], ['brand-marks', '品牌资源'],
    ['delta', '增量变更'], ['examples', '图表示例'], ['explainer', '图表解说'],
    ['locales', '界面语言'], ['migrations', '格式迁移'], ['modules', '分析与索引'],
    ['pr', '仓库检视工具'], ['recipes', '分析规则'], ['references', '规则与参考资料'],
    ['renderers', '交互图表渲染器'], ['schemas', '图表数据规范'], ['scripts', '构建与验证'],
    ['story', '可视化讲解'], ['test', '测试套件'], ['tests', '测试套件'], ['docs', '项目文档'],
  ]);

  // Budget keeps nodes compact across tiny & huge repos while guaranteeing
  // nodes.length < paths.length * 2 whenever paths.length >= 4.
  const totalBudget = files.length >= 4 ? Math.min(36, Math.max(6, files.length * 2 - 1)) : 32;
  const sortedTopLevel = [...topLevel].sort();
  const includedDirs = new Set(sortedTopLevel);
  const minFileSlots = files.length >= 4 ? Math.min(7, Math.max(2, files.length - 2)) : 4;
  const maxDirectoryNodes = Math.max(sortedTopLevel.length, Math.min(26, totalBudget - 1 - minFileSlots));

  const scoreDirectory = dir => {
    const parts = dir.split('/');
    const name = parts[parts.length - 1].toLowerCase();
    const hasLowAncestor = parts.some(part => LOW_PRIORITY_DIRS.has(part.toLowerCase()));
    const codeCount = subtreeCodeFiles.get(dir) || 0;
    const totalCount = subtreeFiles.get(dir) || 0;
    const childDirCount = (childDirectories.get(dir)?.size || 0);
    let score = Math.min(40, codeCount * 2) + Math.min(20, totalCount) + Math.min(12, childDirCount * 2);
    if (HIGH_PRIORITY_DIRS.has(name)) score += 28;
    if (codeCount > 0) score += 12;
    if (parts.length === 2) score += 8;
    if (hasLowAncestor) score -= 35;
    return score;
  };

  for (const targetDepth of [2, 3]) {
    if (includedDirs.size >= maxDirectoryNodes) break;
    const candidatesAtDepth = [...subtreeFiles.keys()]
      .filter(dir => {
        const parts = dir.split('/');
        if (parts.length !== targetDepth) return false;
        const parent = parts.slice(0, -1).join('/');
        return includedDirs.has(parent);
      })
      .sort((a, b) => (scoreDirectory(b) - scoreDirectory(a)) || a.localeCompare(b));

    // Round-robin one top candidate per parent first so multiple top-level modules get represented,
    // then fill remaining slots by global score.
    const byParent = new Map();
    for (const dir of candidatesAtDepth) {
      const parent = dir.slice(0, dir.lastIndexOf('/'));
      if (!byParent.has(parent)) byParent.set(parent, []);
      byParent.get(parent).push(dir);
    }
    const parentOrder = [...byParent.keys()].sort((a, b) => (scoreDirectory(byParent.get(b)[0]) - scoreDirectory(byParent.get(a)[0])) || a.localeCompare(b));
    let round = 0;
    let addedInRound = true;
    while (addedInRound && includedDirs.size < maxDirectoryNodes) {
      addedInRound = false;
      const limitPerParent = targetDepth === 2 ? 4 : 4;
      if (round >= limitPerParent) break;
      for (const parent of parentOrder) {
        if (includedDirs.size >= maxDirectoryNodes) break;
        const candidate = byParent.get(parent)[round];
        if (!candidate) continue;
        if (scoreDirectory(candidate) < 0 && files.length > 20) continue;
        includedDirs.add(candidate);
        addedInRound = true;
      }
      round++;
    }
  }

  const orderedDirs = [...includedDirs].sort();
  const remainingForFiles = Math.max(0, Math.min(7, totalBudget - 1 - orderedDirs.length));

  const scoreFile = file => {
    const parts = file.split('/');
    if (parts.length < 2) return -1;
    const parent = parts.slice(0, -1).join('/');
    if (!includedDirs.has(parent)) return -1;
    const base = parts[parts.length - 1];
    if (/^(?:readme|license|notice|changelog|contributing|third_party)/i.test(base)) return -1;
    if (!ANY_CODE_FILE.test(base)) return -1;
    if (parts.some(part => LOW_PRIORITY_DIRS.has(part.toLowerCase())) && files.length > 12) return -1;
    const stem = base.replace(/\.[^.]+$/, '').toLowerCase();
    let score = 10;
    if (SOURCE.test(base)) score += 10;
    if (['index', 'main', 'cli', 'app', 'server', 'entry', 'archify'].includes(stem)) score += 30;
    else if (/^(?:render-|build-|create-|parse-|run-|start-)/.test(stem) || /(?:[-_](?:cli|index|main|server|entry))$/.test(stem)) score += 26;
    if (parts[0] === 'bin' || parts[0] === 'src') score += 12;
    if (HIGH_PRIORITY_DIRS.has(parts[parts.length - 2].toLowerCase())) score += 8;
    return score;
  };

  const fileCandidates = files
    .map(file => ({ file, score: scoreFile(file), parent: file.slice(0, file.lastIndexOf('/')), top: file.split('/')[0] }))
    .filter(item => item.score >= 0)
    .sort((a, b) => (b.score - a.score) || a.file.localeCompare(b.file));

  const selectedFiles = [];
  const usedParents = new Set();
  for (const item of fileCandidates) {
    if (selectedFiles.length >= remainingForFiles) break;
    if (usedParents.has(item.parent)) continue;
    selectedFiles.push(item.file);
    usedParents.add(item.parent);
  }
  for (const item of fileCandidates) {
    if (selectedFiles.length >= remainingForFiles) break;
    if (!selectedFiles.includes(item.file)) selectedFiles.push(item.file);
  }
  selectedFiles.sort();

  const projectName = typeof options?.projectName === 'string' && options.projectName.trim()
    ? options.projectName.trim()
    : '';
  const idForDirectory = relative => 'dir-' + sha256(relative).slice(0, 16);
  const nodes = [{
    id: 'root',
    label: projectName ? projectName + ' 源码' : '项目源码',
    sublabel: files.length + ' 个文件 · ' + topLevel.size + ' 个顶层目录',
  }];
  for (const relative of orderedDirs) {
    const separator = relative.lastIndexOf('/');
    const parent = separator < 0 ? '' : relative.slice(0, separator);
    const description = descriptions.get(relative) || descriptions.get(path.posix.basename(relative));
    nodes.push({
      id: idForDirectory(relative),
      label: path.posix.basename(relative) + '/',
      parent: parent ? idForDirectory(parent) : 'root',
      sublabel: (subtreeFiles.get(relative) || 0) + ' 个文件 · '
        + (subtreeDirectories.get(relative) || 0) + ' 个子目录'
        + (description ? ' · ' + description : ''),
    });
  }
  for (const file of selectedFiles) {
    const parent = file.slice(0, file.lastIndexOf('/'));
    if (!includedDirs.has(parent)) continue;
    nodes.push({
      id: 'file-' + sha256(file).slice(0, 16),
      label: path.posix.basename(file),
      parent: idForDirectory(parent),
      sublabel: file,
    });
  }

  return {
    schema_version: 1,
    diagram_type: 'tree',
    meta: {
      title: '源码目录概览',
      subtitle: '沿用 Archify 的精选式结构，展示关键目录与代码入口；全部文件名仍保存在本地索引中。',
      output: 'file-tree.html', locale: 'zh-CN', animation: 'trace', quality_profile: 'standard',
    },
    layout: { direction: 'down' },
    nodes,
  };
}


// Feature rules are explicit, ordered path prefixes. Modules unclaimed by
// any rule remain visible under their directory name.
export function buildArchitectureDiagram(graph, features = []) {
  const feature = id => features.find(g => g.paths.some(p => id === p || id.startsWith(p + '/')))?.label || '待归类 · ' + id;
  const groups = new Map();
  for (const mod of graph.modules.values()) {
    const name = feature(mod.id);
    const group = groups.get(name) || { files: 0, loc: 0 };
    group.files += mod.files;
    group.loc += mod.loc;
    groups.set(name, group);
  }
  const edges = new Map();
  for (const [pair, weight] of graph.edges) {
    const [from, to] = pair.split('\0').map(feature);
    if (from !== to) adjust(edges, from + '\0' + to, weight);
  }
  const id = label => 'feature-' + sha256(label).slice(0, 12);
  const components = [...groups.keys()].sort().map(label => ({
    id: id(label), type: 'backend', label, sublabel: groups.get(label).files + ' 个文件 · ' + groups.get(label).loc + ' 行',
  }));
  const connections = [...edges.keys()].sort().map(pair => {
    const [from, to] = pair.split('\0');
    return { id: 'edge-' + sha256(pair).slice(0, 12), from: id(from), to: id(to), label: edges.get(pair) + ' 次导入' };
  });
  return {
    schema_version: 1, diagram_type: 'architecture',
    meta: { title: '功能架构与依赖', output: 'functional-architecture.html', locale: 'zh-CN', animation: 'trace', quality_profile: 'standard' },
    layout: { mode: 'auto' }, components, connections,
  };
}

function clampSequenceLabel(text, maxUnits = 13) {
  const raw = String(text || '').trim();
  let units = 0;
  let out = '';
  for (const ch of raw) {
    const w = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(ch) ? 2 : 1;
    if (units + w > maxUnits) return out.trimEnd() + '…';
    out += ch;
    units += w;
  }
  return raw;
}

function textUnits(text) {
  let units = 0;
  for (const ch of String(text || '')) {
    units += /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(ch) ? 2 : 1;
  }
  return units;
}

export function buildSequenceDiagram(flow, graph) {
  const participants = flow.participants.map(({ sourceFile, ...person }) => ({ ...person }));
  const fileParticipants = new Map(flow.participants.filter(person => person.sourceFile).map(person => [person.sourceFile, person.id]));
  const autoParticipants = new Map();
  const scope = new Set(flow.sourceFiles);
  const messages = [];
  const push = (from, to, label, variant = 'default') => {
    messages.push({ id: 'step-' + (messages.length + 1), from, to, label, variant, y: 180 + messages.length * 58 });
  };
  // A configured trace point expands to direct imported function calls
  // in lexical order. No speculative runtime path or name-only global lookup.
  function trace(file, name, from, depth, stack = new Set()) {
    const key = file + '#' + name;
    if (depth < 1 || stack.has(key)) return;
    scope.add(file);
    const fact = graph.files.get(file);
    if (!fact) return;
    const calls = name === '<module>' ? fact.topCalls : fact.functions.find(f => f.name === name && !f.nesting)?.calls;
    if (!calls) return;
    const bindings = new Map();
    for (const edge of graph.links.get(file)) {
      if (edge.to) for (const b of edge.bindings) bindings.set(b.local, { target: edge.to, name: b.original, namespace: b.original === '*' });
    }
    stack.add(key);
    for (const call of calls) {
      const binding = bindings.get(call.namespace || call.name);
      if (!binding) continue;
      if (call.namespace && !binding.namespace) continue;
      const { target } = binding;
      scope.add(target);
      const targetName = binding.namespace || binding.name === 'default' ? call.name : binding.name;
      const found = participants.find(p => p.sublabel === target);
      const to = found?.id || fileParticipants.get(target) || 'auto-' + sha256(target).slice(0, 12);
      if (!found && !fileParticipants.has(target) && !autoParticipants.has(target)) {
        const base = path.posix.parse(target).name;
        const label = clampSequenceLabel(base, 13);
        autoParticipants.set(target, to);
        participants.push({ id: to, type: 'backend', label });
      }
      push(from, to, targetName + '()');
      trace(target, targetName, to, depth - 1, stack);
    }
    stack.delete(key);
  }
  for (const step of flow.steps) {
    if (step.trace) trace(step.trace.file, step.trace.function, step.from, step.trace.depth ?? 1);
    else push(step.from, step.to, step.label, step.variant);
  }
  // Prevent Archify sequence layout overflow as participant count grows across turns
  const maxSafeUnits = participants.length >= 7 ? 13 : participants.length >= 5 ? 16 : 22;
  for (const person of participants) {
    if (person.label && textUnits(person.label) > maxSafeUnits) {
      const fullLabel = person.label;
      person.label = clampSequenceLabel(fullLabel, maxSafeUnits - 1);
      if (!person.sublabel) person.sublabel = clampSequenceLabel(fullLabel, 18);
    }
  }
  const missing = [...scope].filter(p => !graph.files.has(p));
  const diagram = {
    schema_version: 1, diagram_type: 'sequence',
    meta: {
      title: flow.title, subtitle: missing.length ? '缺少源码文件 ' + missing.join(', ') : flow.description,
      output: flow.id + '.html', locale: 'zh-CN', animation: 'trace', quality_profile: 'standard',
    },
    participants, messages,
  };
  return { scope: [...scope], diagram };
}
