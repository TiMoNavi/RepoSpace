// Re-export the 16:9 still from the live WebGL page.
// Usage: node capture.mjs [output.png]
// Optional env overrides: PLAYWRIGHT_CORE, CHROME_PATH
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pwPath = process.env.PLAYWRIGHT_CORE ||
  '/home/ma/Desktop/pico/deployment/RepoSpace-main/incremental-graph/node_modules/playwright-core/index.mjs';
const { chromium } = await import(pwPath);
const executablePath = process.env.CHROME_PATH ||
  '/home/ma/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome';
const output = process.argv[2] ? path.resolve(process.argv[2]) : path.join(here, 'RepoSpace-DeepSeek-16x9.png');

const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 });
const errors = [];
page.on('pageerror', (error) => errors.push(String(error)));
await page.goto(pathToFileURL(path.join(here, 'index.html')).href + '?still=1', { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => window.__REPO_READY__ === true || window.__REPO_ERROR__, null, { timeout: 180000 });
const state = await page.evaluate(() => ({ ready: window.__REPO_READY__, error: window.__REPO_ERROR__ || null }));
if (!state.ready || state.error) {
  await browser.close();
  throw new Error('DeepSeek scene failed to initialise: ' + (state.error || errors.join('\n')));
}
await page.waitForTimeout(1000);
await page.screenshot({ path: output, type: 'png' });
await browser.close();
console.log('Saved ' + output + ' (3840x2160, 16:9)');
if (errors.length) console.warn('Page errors:', errors);
