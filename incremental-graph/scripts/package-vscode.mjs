import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const extensionRoot = path.join(workspaceRoot, 'vscode-extension');
const outputVsix = path.join(workspaceRoot, 'archify-live-graphs.vsix');

function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function buildOfflineVsix() {
  const pkg = JSON.parse(fs.readFileSync(path.join(extensionRoot, 'package.json'), 'utf8'));
  const manifest = `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="${escapeXml(pkg.name)}" Version="${escapeXml(pkg.version)}" Publisher="${escapeXml(pkg.publisher)}" />
    <DisplayName>${escapeXml(pkg.displayName || pkg.name)}</DisplayName>
    <Description xml:space="preserve">${escapeXml(pkg.description || '')}</Description>
    <Tags></Tags>
    <Categories>${escapeXml((pkg.categories || ['Other']).join(','))}</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="${escapeXml(pkg.engines?.vscode || '^1.90.0')}" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionDependencies" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionPack" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace" />
      <Property Id="Microsoft.VisualStudio.Code.LocalizedLanguages" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.EnabledApiProposals" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExecutesCode" Value="true" />
      <Property Id="Microsoft.VisualStudio.Services.GitHubFlavoredMarkdown" Value="true" />
      <Property Id="Microsoft.VisualStudio.Services.Content.Pricing" Value="Free" />
    </Properties>
    <License>extension/LICENSE.txt</License>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code" />
  </Installation>
  <Dependencies />
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE.txt" Addressable="true" />
  </Assets>
</PackageManifest>
`;

  const pyScript = `
import os, sys, zipfile
ext_root = sys.argv[1]
out_vsix = sys.argv[2]
manifest = sys.argv[3]

mime_map = {
    '.cjs': 'application/octet-stream',
    '.css': 'text/css',
    '.go': 'application/octet-stream',
    '.html': 'text/html',
    '.java': 'text/x-java-source',
    '.js': 'application/javascript',
    '.json': 'application/json',
    '.jsx': 'text/jsx',
    '.license': 'application/octet-stream',
    '.lock': 'application/octet-stream',
    '.md': 'text/markdown',
    '.mjs': 'application/javascript',
    '.py': 'application/octet-stream',
    '.rs': 'application/rls-services+xml',
    '.svg': 'image/svg+xml',
    '.toml': 'application/octet-stream',
    '.ts': 'video/mp2t',
    '.txt': 'text/plain',
    '.vsixmanifest': 'text/xml',
    '.xml': 'application/xml',
}

files = []
exts = {'.vsixmanifest', '.xml', '.txt'}
readme_arc = 'extension/README.md'
license_arc = 'extension/LICENSE.txt'
for root, dirs, filenames in os.walk(ext_root):
    dirs[:] = sorted([d for d in dirs if d not in {'.git', 'node_modules', '.archify-live'}])
    for name in sorted(filenames):
        if name.endswith('.vsix') or name == '.vscodeignore':
            continue
        full = os.path.join(root, name)
        rel = os.path.relpath(full, ext_root).replace('\\\\', '/')
        if rel.lower() == 'readme.md':
            readme_arc = 'extension/' + rel
            files.append((full, readme_arc))
            exts.add('.md')
            continue
        if rel.lower() in {'license', 'license.txt'}:
            files.append((full, license_arc))
            continue
        ext = os.path.splitext(name)[1].lower()
        if ext:
            exts.add(ext)
        files.append((full, 'extension/' + rel))

manifest = manifest.replace('extension/README.md', readme_arc)
defaults = ''.join(
    f'<Default Extension="{ext}" ContentType="{mime_map.get(ext, "application/octet-stream")}"/>'
    for ext in sorted(exts)
)
content_types = f'<?xml version="1.0" encoding="utf-8"?>\\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">{defaults}</Types>'

tmp_vsix = out_vsix + '.tmp'
with zipfile.ZipFile(tmp_vsix, 'w', compression=zipfile.ZIP_DEFLATED) as zf:
    zf.writestr('extension.vsixmanifest', manifest.encode('utf-8'))
    zf.writestr('[Content_Types].xml', content_types.encode('utf-8'))
    for full, arc in files:
        zf.write(full, arc)
os.replace(tmp_vsix, out_vsix)
print(f'Packaged {len(files)} files into {out_vsix}')
`;
  const py = spawnSync('python', ['-c', pyScript, extensionRoot, outputVsix, manifest], {
    cwd: workspaceRoot,
    stdio: 'inherit',
    windowsHide: true,
  });
  if (py.error) throw py.error;
  if (py.status !== 0) process.exitCode = py.status ?? 1;
}

const args = ['--offline', '@vscode/vsce', 'package', '--allow-missing-repository', '--out', '../archify-live-graphs.vsix'];
const result = process.platform === 'win32'
  ? spawnSync('cmd.exe', ['/d', '/s', '/c', 'npx.cmd ' + args.join(' ')], {
      cwd: extensionRoot, stdio: 'pipe', encoding: 'utf8', windowsHide: true,
    })
  : spawnSync('npx', args, {
      cwd: extensionRoot, stdio: 'pipe', encoding: 'utf8',
    });

if (result.status === 0) {
  process.stdout.write(result.stdout || '');
} else {
  buildOfflineVsix();
}
