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
