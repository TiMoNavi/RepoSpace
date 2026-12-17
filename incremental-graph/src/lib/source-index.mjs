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


// Keep alternatives even for missing targets. Adding a file can change an
// existing importer's resolution without changing that importer's source.
function candidates(from, specifier) {
  if (!specifier.startsWith('.')) return [];
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), specifier));
  const paths = CANDIDATES.map(suffix => base + suffix);
  if (/\.js$/i.test(base)) paths.push(base.slice(0, -3) + '.ts', base.slice(0, -3) + '.tsx', base.slice(0, -3) + '.mts', base.slice(0, -3) + '.cts');
  if (/\.[mc]js$/i.test(base)) paths.push(base.slice(0, -2) + 'ts');
  return paths;
}

function moduleOf(file) {
  const parts = file.split('/');
  return parts.length > 1 ? parts.slice(0, -1).slice(0, 2).join('/') : '(root)';
}

function adjust(counts, key, difference) {
  const count = (counts.get(key) || 0) + difference;
  if (count) counts.set(key, count);
  else counts.delete(key);
}

export class CodeGraph {
  constructor(files) {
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
      for (const target of candidates(file, entry.specifier)) {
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
        const to = candidates(file, entry.specifier).find(p => this.files.has(p)) || null;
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
    for (const edge of imports) if (!edge.to) unresolved[edge.specifier.startsWith('.') ? 'unknown' : 'external']++;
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

export function buildTreeDiagram(paths) {
  const files = [...new Set(paths.map(file => file.replaceAll('\\', '/').replace(/^\.\//, '')))]
    .filter(file => file && !file.startsWith('../') && !path.posix.isAbsolute(file))
    .sort();
  const topLevel = new Set();
  const subtreeFiles = new Map();
  const childDirectories = new Map();
  const subtreeDirectories = new Map();
  for (const file of files) {
    const parts = file.split('/');
    if (parts.length < 2) continue;
    topLevel.add(parts[0]);
    for (let depth = 1; depth < parts.length; depth++) {
      const directory = parts.slice(0, depth).join('/');
      subtreeFiles.set(directory, (subtreeFiles.get(directory) || 0) + 1);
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

  const childSelections = new Map([
    ['bin', ['archify.mjs', 'cli']],
    ['modules', ['code-analysis']],
    ['modules/code-analysis', ['core', 'extract', 'evaluate', 'graphs']],
    ['renderers', ['architecture', 'shared', 'sequence', 'tree', 'workflow']],
  ]);
  const selectedFiles = [
    'bin/archify.mjs',
    'modules/code-analysis/core/index.mjs',
    'renderers/architecture/render-architecture.mjs',
    'renderers/shared/cli.mjs',
    'renderers/tree/render-tree.mjs',
  ];
  const descriptions = new Map([
    ['assets', '界面资源'], ['bin', '命令行入口'], ['brand-marks', '品牌资源'],
    ['delta', '增量变更'], ['examples', '图表示例'], ['explainer', '图表解说'],
    ['locales', '界面语言'], ['migrations', '格式迁移'], ['modules', '分析与索引'],
    ['pr', '仓库检视工具'], ['recipes', '分析规则'], ['references', '规则与参考资料'],
    ['renderers', '交互图表渲染器'], ['schemas', '图表数据规范'], ['scripts', '构建与验证'],
    ['story', '可视化讲解'],
  ]);
  const idForDirectory = relative => 'dir-' + sha256(relative).slice(0, 16);
  const nodes = [{
    id: 'root', label: 'Archify 源码',
    sublabel: files.length + ' 个文件 · ' + topLevel.size + ' 个顶层目录',
  }];
  const addDirectory = (relative, parent) => {
    const description = descriptions.get(relative) || descriptions.get(path.posix.basename(relative));
    nodes.push({
      id: idForDirectory(relative),
      label: path.posix.basename(relative) + '/',
      parent: parent ? idForDirectory(parent) : 'root',
      sublabel: (subtreeFiles.get(relative) || 0) + ' 个文件 · '
        + (subtreeDirectories.get(relative) || 0) + ' 个子目录'
        + (description ? ' · ' + description : ''),
    });
  };
  const addSelectedChildren = parent => {
    for (const childName of childSelections.get(parent) || []) {
      const child = parent + '/' + childName;
      if (!subtreeFiles.has(child)) continue;
      addDirectory(child, parent);
      addSelectedChildren(child);
    }
  };
  for (const directory of [...topLevel].sort()) {
    addDirectory(directory, '');
    addSelectedChildren(directory);
  }
  for (const file of selectedFiles) {
    if (!files.includes(file)) continue;
    const parent = file.slice(0, file.lastIndexOf('/'));
    if (!subtreeFiles.has(parent)) continue;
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
        const label = [...base].slice(0, 13).join('');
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
