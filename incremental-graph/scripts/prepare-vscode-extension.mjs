import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const extensionRoot = path.join(workspaceRoot, 'vscode-extension');
const backendTarget = path.join(extensionRoot, 'backend');
const skillsTarget = path.join(extensionRoot, 'skills');

function replaceDirectory(source, target) {
  const resolved = path.resolve(target);
  if (!resolved.startsWith(extensionRoot + path.sep)) throw new Error('Generated package path escaped vscode-extension');
  fs.rmSync(resolved, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const sourceRoot = path.resolve(source);
  fs.cpSync(sourceRoot, resolved, {
    recursive: true,
    filter(candidate) {
      const relative = path.relative(sourceRoot, candidate);
      return relative.split(path.sep).every(part => part !== '.archify-live');
    },
  });
}

replaceDirectory(path.join(workspaceRoot, 'src'), path.join(backendTarget, 'src'));
replaceDirectory(path.join(workspaceRoot, 'frontends', 'web'), path.join(backendTarget, 'frontends', 'web'));
replaceDirectory(path.join(workspaceRoot, 'flows'), path.join(backendTarget, 'flows'));
replaceDirectory(path.join(workspaceRoot, 'vendor', 'archify'), path.join(backendTarget, 'vendor', 'archify'));
replaceDirectory(path.join(workspaceRoot, '.agents', 'skills'), skillsTarget);
console.log('Prepared VS Code extension runtime and both Archify skills.');
