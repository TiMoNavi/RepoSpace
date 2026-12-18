// Decides which "module" a file belongs to. A module id is always a real directory path, so
// path-prefix matching (blueprint bindings, features.json, drift tinting) keeps working.
//
// Default rule: the first two directory levels. That is fine for a JS/TS repo laid out as
// `src/<area>/...`, but it puts a whole Android/Kotlin app (`app/src/main/java/com/x/...`) into
// ONE module, so a layering rule between `ui`, `domain` and `data` could never fire and one red
// drift would tint the entire app. For Gradle source sets we look inside the package tree:
// module = source root + the package prefix every file shares + the next package level.

export function legacyModuleOf(file) {
  const parts = String(file || '').replaceAll('\\', '/').split('/');
  return parts.length > 1 ? parts.slice(0, -1).slice(0, 2).join('/') : '(root)';
}

const SOURCE_SET_FILE = /\.(?:kt|java)$/i;
// <gradle module>/src/<source set>/(kotlin|java)/<package dirs>/<File>
const SOURCE_ROOT = /^((?:.*\/)?src\/[^/]+\/(?:kotlin|java))\/(.+)$/;

export function sourceRootOf(file) {
  const clean = String(file || '').replaceAll('\\', '/');
  if (!SOURCE_SET_FILE.test(clean)) return null;
  const match = SOURCE_ROOT.exec(clean);
  if (!match) return null;
  const rest = match[2].split('/');
  rest.pop(); // the file name
  return { root: match[1], dirs: rest };
}

function commonPrefix(lists) {
  if (!lists.length) return [];
  const first = lists[0];
  let length = first.length;
  for (const list of lists) {
    let i = 0;
    while (i < length && i < list.length && list[i] === first[i]) i++;
    length = i;
  }
  return first.slice(0, length);
}

export class ModuleResolver {
  constructor() {
    this.prefixes = new Map(); // source root -> shared package prefix (array of dirs)
    this.signature = '';
  }

  // Recompute the shared package prefixes. Returns true when any module id may have changed.
  rebuild(files) {
    const byRoot = new Map();
    for (const file of files) {
      const info = sourceRootOf(file);
      if (!info) continue;
      if (!byRoot.has(info.root)) byRoot.set(info.root, []);
      byRoot.get(info.root).push(info.dirs);
    }
    const next = new Map();
    for (const [root, lists] of byRoot) next.set(root, commonPrefix(lists));
    const signature = [...next].sort(([a], [b]) => a.localeCompare(b)).map(([root, prefix]) => root + '|' + prefix.join('/')).join('\n');
    const changed = signature !== this.signature;
    this.prefixes = next;
    this.signature = signature;
    return changed;
  }

  moduleOf(file) {
    const info = sourceRootOf(file);
    if (!info || !this.prefixes.has(info.root)) return legacyModuleOf(file);
    const prefix = this.prefixes.get(info.root);
    const startsWithPrefix = prefix.every((segment, i) => info.dirs[i] === segment);
    if (!startsWithPrefix) return legacyModuleOf(file);
    const depth = Math.min(info.dirs.length, prefix.length + 1);
    return [info.root, ...info.dirs.slice(0, depth)].join('/');
  }
}
