const fs = require('node:fs');
const path = require('node:path');

const packageRoot = path.dirname(path.dirname(require.resolve('three')));
const examplesRoot = path.join(packageRoot, 'examples', 'jsm');
const outputRoot = path.join(__dirname, '..', 'media', 'three');
const entryModules = [
  'controls/OrbitControls.js',
  'loaders/SVGLoader.js',
  'postprocessing/EffectComposer.js',
  'postprocessing/RenderPass.js',
  'postprocessing/UnrealBloomPass.js',
  'postprocessing/OutputPass.js',
];

const discovered = new Set();
const pending = [...entryModules];
const relativeImport = /(?:from\s*|import\s*)['"](\.[^'"]+)['"]/g;

while (pending.length) {
  const relativePath = pending.pop();
  if (discovered.has(relativePath)) continue;
  discovered.add(relativePath);
  const absolutePath = path.resolve(examplesRoot, relativePath);
  if (!absolutePath.startsWith(examplesRoot + path.sep)) throw new Error(`Unexpected Three.js module path: ${relativePath}`);
  const source = fs.readFileSync(absolutePath, 'utf8');
  for (const match of source.matchAll(relativeImport)) {
    const dependency = path.posix.normalize(path.posix.join(path.posix.dirname(relativePath), match[1]));
    if (!dependency.endsWith('.js')) continue;
    pending.push(dependency);
  }
}

fs.rmSync(outputRoot, { recursive: true, force: true });
fs.mkdirSync(path.join(outputRoot, 'build'), { recursive: true });
fs.copyFileSync(path.join(packageRoot, 'build', 'three.module.js'), path.join(outputRoot, 'build', 'three.module.js'));
fs.copyFileSync(path.join(packageRoot, 'LICENSE'), path.join(outputRoot, 'LICENSE'));

for (const relativePath of discovered) {
  const from = path.join(examplesRoot, relativePath);
  const to = path.join(outputRoot, 'examples', 'jsm', relativePath);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

const version = require(path.join(packageRoot, 'package.json')).version;
fs.writeFileSync(path.join(outputRoot, 'VERSION'), `${version}\n`);
console.log(`Vendored Three.js ${version} with ${discovered.size} addon modules.`);
