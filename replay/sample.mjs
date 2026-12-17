import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function forward(name, dependency) {
  return `import { ${dependency} } from '../${dependency}/index';\nexport function ${name}() { return ${dependency}(); }\n`;
}

export const original = {
  'A/index.ts': forward('A', 'B'),
  'B/index.ts': forward('B', 'C'),
  'C/index.ts': "export function C() { return 42; }\n",
  'D/index.ts': "export function D() { return 7; }\n",
};
export const changed = { ...original, 'A/index.ts': forward('A', 'C') };
export const alternateD = "export function D() { return 8; }\n";

// Keep the extra modules in the patcher's simple TypeScript subset. Their
// names, paths and contents are deterministic, including the allowed sizes.
export const growth = [0, 8, 32];
export function unrelated(count) {
  if (!growth.includes(count)) throw new RangeError('不支持的样例规模');
  return Object.fromEntries(Array.from({ length: count }, (_, i) => {
    const name = 'Extra' + String.fromCharCode(65 + Math.floor(i / 26), 65 + i % 26);
    return [`${name}/index.ts`, `export function ${name}() { return ${i}; }\n`];
  }));
}

export const noise = {
  'vendor/util.ts': forward('util', 'C'),
  'dist/app.ts': forward('app', 'C'),
  'code.generated.ts': "import { C } from './C/index';\nexport const copy = C;\n",
};

export function sample(extra = {}) {
  const root = mkdtempSync(join(tmpdir(), 'repospace-'));
  function write(file, source) {
    mkdirSync(join(root, file, '..'), { recursive: true });
    writeFileSync(join(root, file), source);
  }
  for (const [file, source] of Object.entries({ ...original, ...extra })) write(file, source);
  return {
    root,
    write,
    edit: (direct) => write('A/index.ts', (direct ? changed : original)['A/index.ts']),
    dispose: () => rmSync(root, { force: true, recursive: true }),
  };
}
