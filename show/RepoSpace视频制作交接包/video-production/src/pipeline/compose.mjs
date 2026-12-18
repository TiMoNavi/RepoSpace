import fs from 'node:fs';
import path from 'node:path';

import { generateAutoScene, AUTO_SCENE_BUILDERS } from '../styles/index.mjs';
import { mixAudio, chooseBgm } from './audio.mjs';
import { toSrt } from './captions.mjs';
import { buildCaptionsHtml } from './captions-html.mjs';
import { loadProject, resolveSceneStyle } from './project.mjs';
import { parseScript, parseStoryboard } from './script.mjs';
import { captionThemeFor, fontFaceCss, themeFor } from './theme.mjs';
import {
  ROOT,
  WorkshopError,
  ensureDir,
  exists,
  findPython,
  readJson,
  readText,
  run,
  sha256,
  warn,
  writeJson,
  writeText,
} from './util.mjs';
import { selectVoice } from './voices.mjs';

const EXTRA_FONT_CHARS =
  '·—…“”‘’《》「」『』【】（）()、，。！？：；%×+-→↑↓←±/·' +
  'SCENE FRAMES FIELD NOTES KEY THIS LIVE RENDER IDEA TO FILM MOTION SYNC FPS 暗色科技 动态排版 纸质编辑 等距技术解剖 第 幕 段口播 秒 帧画面';

function collectFontChars({ project, timing, scenes, captions }) {
  const parts = [project.title, timing.title, EXTRA_FONT_CHARS];
  for (let code = 0x20; code <= 0x7e; code += 1) parts.push(String.fromCharCode(code));
  for (const scene of scenes) {
    parts.push(scene.title, ...(scene.keywords || []));
    const customScene = path.join(ROOT, "projects", project.slug, "compositions", `${scene.id}.html`);
    if (exists(customScene)) parts.push(readText(customScene));
  }
  for (const line of timing.lines) parts.push(line.text);
  for (const caption of captions || []) parts.push(caption.text);
  return [...new Set([...parts.join('')])].join('');
}

function buildRootHtml({ project, timing, fontsReady, hasCaptions, rootTheme, captionTheme }) {
  const { width: W, height: H, duration, fps } = timing;
  const number = (value) => String(Math.round(Number(value) * 1000) / 1000);
  const sceneHosts = timing.scenes
    .map(
      (scene, index) =>
        `    <div id="host-${scene.id}" class="scene-host" data-composition-id="${scene.id}" data-composition-src="compositions/${scene.id}.html" data-start="${number(scene.start)}" data-duration="${number(scene.duration)}" data-track-index="0" data-width="${W}" data-height="${H}" data-track-kind="graphics" style="position:absolute; inset:0;"></div>`,
    )
    .join('\n');
  const captionsHost = hasCaptions
    ? `\n    <div id="captions-host" data-composition-id="captions" data-composition-src="compositions/captions.html" data-start="0" data-duration="${number(duration)}" data-track-index="2" data-width="${W}" data-height="${H}" data-track-kind="captions" style="position:absolute; inset:0;"></div>`
    : '';
  const progressHost = `\n    <div id="progress" data-layout-ignore style="position:absolute; left:0; right:0; top:0; height:5px; z-index:40; pointer-events:none;"><div id="progress-bar" style="height:100%; width:100%; background:linear-gradient(90deg, ${rootTheme.accent}, ${rootTheme.accent2}); transform-origin:left center;"></div></div>`;
  const audioHost = `\n    <audio id="mix" class="clip" data-start="0" data-duration="${number(duration)}" data-track-index="4" data-volume="1" src="assets/audio/mix.mp3"></audio>`;

  return `<!doctype html>
<html lang="${project.language}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=${W}, height=${H}" />
    <title>${project.title.replace(/[<>&]/g, '')}</title>
    <script src="assets/vendor/gsap.min.js"></script>
    <style>
${fontFaceCss(fontsReady)}
      :root { --ground: ${rootTheme.bg}; }
      * { box-sizing: border-box; }
      html, body { margin: 0; padding: 0; width: ${W}px; height: ${H}px; overflow: hidden; background: ${rootTheme.bg}; }
      #root { position: relative; width: ${W}px; height: ${H}px; overflow: hidden; background: ${rootTheme.bg}; }
      .scene-host { pointer-events: none; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${number(duration)}" data-width="${W}" data-height="${H}">
${sceneHosts}${captionsHost}${progressHost}${audioHost}
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      var tl = gsap.timeline({ paused: true });
      tl.fromTo("#progress-bar", { scaleX: 0 }, { scaleX: 1, duration: ${number(duration)}, ease: "none" }, 0);
      window.__timelines["main"] = tl;
    </script>
  </body>
</html>
`;
}

function loadTiming(paths, slug) {
  if (!exists(paths.timingFile)) {
    throw new WorkshopError(`缺少 timing.json：先运行 pnpm video:voice ${slug}`);
  }
  return readJson(paths.timingFile);
}

function validateTimingAgainstSources(project, paths, timing) {
  if (!timing || timing.version !== 1) throw new WorkshopError('timing.json 版本不兼容，请重新运行 video:voice');
  if (timing.slug !== project.slug) throw new WorkshopError('timing.json 与项目 slug 不一致，请重新运行 video:voice');
  const scriptText = readText(paths.script);
  const scriptHash = sha256(scriptText);
  if (timing.scriptHash !== scriptHash) {
    throw new WorkshopError(
      `script.md 在配音之后被修改过（hash 不一致）。请先重新运行：pnpm video:voice ${project.slug}，再运行 compose`,
    );
  }
  const selection = selectVoice(project);
  const stored = timing.voice || {};
  for (const key of ['provider', 'profile', 'voiceName', 'rate', 'pitch', 'model']) {
    if (String(selection[key] ?? '') !== String(stored[key] ?? '')) {
      throw new WorkshopError(
        `配音配置在配音之后被修改过（${key}: ${stored[key] ?? '空'} → ${selection[key] ?? '空'}）。请重新运行 pnpm video:voice ${project.slug}`,
      );
    }
  }
  const maxWidth = project.captions.maxWidth ?? 14;
  if (Number(timing.captionsMaxWidth ?? maxWidth) !== Number(maxWidth)) {
    throw new WorkshopError('captions.maxWidth 在配音之后被修改过；请重新运行 pnpm video:voice');
  }
  if (project.aspect !== timing.aspect) {
    throw new WorkshopError(`aspect 在配音之后被修改过（${timing.aspect} → ${project.aspect}）；请重新运行 pnpm video:voice`);
  }
  if (Number(project.fps) !== Number(timing.fps)) {
    throw new WorkshopError(`fps 在配音之后被修改过（${timing.fps} → ${project.fps}）；请重新运行 pnpm video:voice`);
  }
  if (project.language !== timing.language) {
    throw new WorkshopError(`language 在配音之后被修改过（${timing.language} → ${project.language}）；请重新运行 pnpm video:voice`);
  }
  return { script: parseScript(scriptText), selection };
}

function checkSceneFile(id, file, label) {
  if (!exists(file)) throw new WorkshopError(`${label} 场景文件不存在：${file}`);
  const html = readText(file);
  if (!html.includes(`data-composition-id="${id}"`)) {
    warn(`场景 ${id}（${path.basename(file)}）没有声明 data-composition-id="${id}"，HyperFrames 可能无法挂载`);
  }
}

export function composeProject(slug, options = {}) {
  const { project, paths } = loadProject(slug);
  const timing = loadTiming(paths, slug);
  const { script, selection } = validateTimingAgainstSources(project, paths, timing);
  const storyboardText = exists(paths.storyboard) ? readText(paths.storyboard) : '';
  const storyboard = parseStoryboard(storyboardText);
  
  ensureDir(paths.compositionsDir);
  ensureDir(paths.assetsDir);
  ensureDir(paths.vendorDir);
  ensureDir(paths.fontsDir);

  // Resolve scene metadata from the current storyboard/script.
  const scenes = timing.scenes.map((timingScene) => {
    const scriptScene = script.scenes.find((item) => item.id === timingScene.id);
    const board = storyboard[timingScene.id] || {};
    const style = resolveSceneStyle(project, board.style);
    return {
      ...timingScene,
      title: board.title || scriptScene?.title || timingScene.title,
      style,
      keywords: board.keywords || [],
      visual: board.visual || '',
      motion: board.motion || '',
      sfx: board.sfx || '',
    };
  });

  // Scene files: keep hand-authored ones; (re)generate missing or previously generated ones.
  const generatedManifestPath = path.join(paths.compositionsDir, '.generated.json');
  let previousGenerated = new Set();
  if (exists(generatedManifestPath)) {
    try {
      previousGenerated = new Set(readJson(generatedManifestPath).scenes || []);
    } catch {
      previousGenerated = new Set();
    }
  }
  // Plan every scene first, so a missing anatomy build or a bad scene file
  // fails before any scene file is written (no half-updated projects).
  const plans = scenes.map((scene) => {
    const file = path.join(paths.compositionsDir, `${scene.id}.html`);
    const isPreviouslyGenerated = previousGenerated.has(scene.id);
    const shouldGenerate = isPreviouslyGenerated || !exists(file);
    if (shouldGenerate) {
      if (!AUTO_SCENE_BUILDERS[scene.style]) {
        throw new WorkshopError(
          `场景 ${scene.id} 需要手写（风格 ${scene.style}）：请按 .ai/rules/styles.md 与 .ai/rules/anatomy-in-video.md 生成 compositions/${scene.id}.html 后重跑 compose`,
        );
      }
      return { scene, file, generate: true };
    }
    checkSceneFile(scene.id, file, '自定义');
    return { scene, file, generate: false };
  });
  // Build all generated scenes in memory first, then write them together.
  const rendered = plans.map((plan) =>
    plan.generate
      ? {
          ...plan,
          html: generateAutoScene({
            scene: plan.scene,
            project,
            timing,
            style: plan.scene.style,
            width: timing.width,
            height: timing.height,
            fps: timing.fps,
          }),
        }
      : plan,
  );
  const generated = new Set();
  const sceneReport = [];
  for (const plan of rendered) {
    if (plan.generate) {
      writeText(plan.file, plan.html);
      generated.add(plan.scene.id);
    }
    sceneReport.push({
      id: plan.scene.id,
      style: plan.scene.style,
      source: plan.generate ? 'generated' : 'authored',
    });
  }
  writeJson(generatedManifestPath, { version: 1, scenes: [...generated] });

  // Captions
  const captionTheme = captionThemeFor(project);
  const captionsHtmlPath = path.join(paths.compositionsDir, 'captions.html');
  if (project.captions.burn) {
    writeText(
      captionsHtmlPath,
      buildCaptionsHtml({ timing, captionTheme, width: timing.width, height: timing.height }),
    );
  } else if (exists(captionsHtmlPath)) {
    fs.rmSync(captionsHtmlPath, { force: true });
  }
  if (project.captions.srt) writeText(paths.captionsSrt, toSrt(timing.captions));
  else if (exists(paths.captionsSrt)) fs.rmSync(paths.captionsSrt, { force: true });

  // Fonts: subset Noto CJK to the characters in use.
  let fontsReady = false;
  try {
    const tempDir = path.join(ROOT, 'TEMP', slug, 'fonts');
    ensureDir(tempDir);
    const charsFile = path.join(tempDir, 'chars.txt');
    writeText(charsFile, collectFontChars({ project, timing, scenes, captions: timing.captions }));
    const python = findPython();
    const result = run(
      python,
      [path.join(ROOT, 'src', 'fonts', 'subset.py'), '--chars-file', charsFile, '--out-dir', paths.fontsDir],
      { check: false },
    );
    fontsReady = ['sans-regular', 'sans-bold', 'serif-regular', 'serif-bold'].every((name) =>
      exists(path.join(paths.fontsDir, `${name}.woff2`)),
    );
    if (!fontsReady) {
      warn(`字体子集化失败，将使用本机字体 local() 回退：${(result.stderr || result.stdout || '').trim().slice(0, 300)}`);
    }
  } catch (error) {
    warn(`字体子集化异常，将使用本机字体回退：${error.message}`);
  }

  // GSAP local copy (avoid CDN during render).
  const gsapSource = path.join(ROOT, 'node_modules', 'gsap', 'dist', 'gsap.min.js');
  if (!exists(gsapSource)) throw new WorkshopError('找不到 node_modules/gsap；请先运行 pnpm install');
  fs.copyFileSync(gsapSource, path.join(paths.vendorDir, 'gsap.min.js'));

  // Audio mix
  const bgm = chooseBgm(project, paths);
  if (!bgm) warn('没有可用 BGM，成片将只有人声（如需音乐请配置 assets/bgm 或 project.json.bgm）');
  const mix = mixAudio({ project, paths, timing, bgm });

  // Root composition
  const baseStyle =
    project.style && !['auto', 'mixed'].includes(project.style) ? project.style : project.defaultSceneStyle;
  const rootTheme = themeFor(baseStyle);
  writeText(
    paths.indexHtml,
    buildRootHtml({
      project,
      timing,
      fontsReady,
      hasCaptions: project.captions.burn,
      rootTheme,
      captionTheme,
    }),
  );

  const report = {
    slug,
    generatedAt: new Date().toISOString(),
    title: project.title,
    duration: timing.duration,
    width: timing.width,
    height: timing.height,
    fps: timing.fps,
    style: project.style,
    defaultSceneStyle: project.defaultSceneStyle,
    voice: selection,
    scenes: sceneReport,
    captions: project.captions,
    fontsReady,
    bgm: mix.bgm,
    mix: { file: mix.file, voiceLines: mix.voiceLines },
    generatedScenes: [...generated],
    files: {
      index: 'index.html',
      captions: project.captions.burn ? 'compositions/captions.html' : null,
      srt: project.captions.srt ? 'captions.srt' : null,
      mix: mix.file,
    },
  };
  writeJson(path.join(ROOT, 'TEMP', slug, 'compose.json'), report);
  return { project, paths, timing, scenes, report, mix };
}
