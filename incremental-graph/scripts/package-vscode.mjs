import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const extensionRoot = path.join(workspaceRoot, 'vscode-extension');
const executable = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const args = ['--yes', '@vscode/vsce', 'package', '--allow-missing-repository', '--out', '../archify-live-graphs.vsix'];
const result = process.platform === 'win32'
  ? spawnSync('cmd.exe', ['/d', '/s', '/c', 'npx.cmd ' + args.join(' ')], {
      cwd: extensionRoot, stdio: 'inherit', windowsHide: true,
    })
  : spawnSync(executable, args, {
      cwd: extensionRoot, stdio: 'inherit',
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
