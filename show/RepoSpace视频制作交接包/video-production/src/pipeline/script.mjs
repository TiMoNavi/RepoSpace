import { WorkshopError } from './util.mjs';

export function stripInlineMarkdown(text) {
  return text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\[[^\]]*\]/g, '$1')
    .replace(/<https?:\/\/[^>]+>/g, '')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseSceneHeading(line) {
  if (!line.startsWith('## ')) {
    if (line.startsWith('###')) {
      throw new WorkshopError(`不支持的标题层级（只支持 # 标题 与 ## 场景id · 标题）：${line}`);
    }
    return null;
  }
  const body = line.slice(3).trim();
  const match = /^([a-z0-9][a-z0-9-]*)\s*(?:[·|]\s*(.*))?$/.exec(body);
  if (!match) {
    throw new WorkshopError(`场景标题格式应为「## 场景id · 标题」（id 用小写字母/数字/连字符）：${line}`);
  }
  return { id: match[1], title: (match[2] || '').trim() };
}

const PAUSE_DIRECTIVE = /^\{\{\s*(?:停顿|pause)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(?:s|秒)?\s*\}\}$/i;
const PAUSE_PREFIX = /^\{\{\s*(?:停顿|pause)(?=[\s:：]|$)/i;

/**
 * Recognize a standalone pause directive: {{停顿 1.5s}} / {{pause: 1.5s}}.
 * Returns seconds, or null when the line is not a pause directive. It does not
 * become a TTS line: it sets `pauseAfter` on the previous narration line.
 */
export function parsePauseDirective(line) {
  const trimmed = String(line || '').trim();
  const match = PAUSE_DIRECTIVE.exec(trimmed);
  if (!match) return null;
  const seconds = Number(match[1]);
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 30) {
    throw new WorkshopError(`停顿秒数需在 0–30 秒之间：${trimmed}`);
  }
  return seconds;
}

/**
 * Parse script.md. One scene heading per scene; every non-empty line inside a
 * scene is one narration line (and one TTS unit). HTML comments and lines
 * starting with ">" are notes and are ignored. A standalone {{停顿 1.5s}}
 * directive adds silence after the preceding narration line without becoming
 * a narration/TTS line itself.
 */
export function parseScript(markdown, sourceLabel = 'script.md') {
  if (typeof markdown !== 'string') throw new WorkshopError('script.md 内容无效');
  const cleaned = markdown.replace(/\r\n?/g, '\n').replace(/<!--[\s\S]*?-->/g, '');
  const lines = cleaned.split('\n');
  let title = '';
  let current = null;
  const scenes = [];

  lines.forEach((rawLine, index) => {
    const lineNo = index + 1;
    const trimmed = rawLine.trim();
    if (!trimmed) return;
    if (trimmed.startsWith('>')) return;
    if (trimmed.startsWith('##')) {
      let heading;
      try {
        heading = parseSceneHeading(trimmed);
      } catch (error) {
        throw new WorkshopError(`${sourceLabel}:${lineNo} ${error.message}`);
      }
      if (!heading) return;
      if (current && current.lines.length && current.lines[current.lines.length - 1].pauseAfter != null) {
        throw new WorkshopError(`${sourceLabel}:${lineNo} 停顿指令后必须有下一句台词（场景 ${current.id}）`);
      }
      if (scenes.some((scene) => scene.id === heading.id)) {
        throw new WorkshopError(`${sourceLabel}:${lineNo} 场景 id 重复：${heading.id}`);
      }
      current = { id: heading.id, title: heading.title, lines: [] };
      scenes.push(current);
      return;
    }
    if (/^#\s/.test(trimmed)) {
      title = title || stripInlineMarkdown(trimmed.slice(2));
      return;
    }
    if (/^###/.test(trimmed)) {
      throw new WorkshopError(`${sourceLabel}:${lineNo} 不支持的标题层级（只支持 # 与 ##）`);
    }
    if (PAUSE_PREFIX.test(trimmed)) {
      if (!current) {
        throw new WorkshopError(`${sourceLabel}:${lineNo} 停顿指令出现在第一个「## 场景」之前`);
      }
      if (!current.lines.length) {
        throw new WorkshopError(`${sourceLabel}:${lineNo} 停顿指令必须放在某句台词之后`);
      }
      const seconds = parsePauseDirective(trimmed);
      if (seconds == null) {
        throw new WorkshopError(`${sourceLabel}:${lineNo} 停顿格式应为「{{{{停顿 1.5s}}}}」`);
      }
      const previous = current.lines[current.lines.length - 1];
      if (previous.pauseAfter != null) {
        throw new WorkshopError(`${sourceLabel}:${lineNo} 同一句台词后面只能有一个停顿指令`);
      }
      previous.pauseAfter = seconds;
      return;
    }
    const text = stripInlineMarkdown(trimmed.replace(/^[-*+]\s+/, ''));
    if (!text) return;
    if (!current) {
      throw new WorkshopError(`${sourceLabel}:${lineNo} 台词出现在第一个「## 场景」之前：${text.slice(0, 30)}`);
    }
    const sequence = current.lines.length + 1;
    current.lines.push({
      id: `${current.id}-L${String(sequence).padStart(2, '0')}`,
      text,
      index: sequence - 1,
    });
  });

  if (current && current.lines.length && current.lines[current.lines.length - 1].pauseAfter != null) {
    throw new WorkshopError(`${sourceLabel} 停顿指令后必须有下一句台词（场景 ${current.id}）`);
  }
  if (!scenes.length) {
    throw new WorkshopError(`${sourceLabel} 里没有场景：至少需要一个「## 场景id · 标题」和一句台词`);
  }
  scenes.forEach((scene, sceneIndex) => {
    scene.index = sceneIndex;
    if (!scene.lines.length) {
      throw new WorkshopError(`${sourceLabel} 场景 ${scene.id} 里没有台词行（每个非空行是一句配音）`);
    }
  });

  return {
    title,
    scenes,
    lines: scenes.flatMap((scene) =>
      scene.lines.map((line) => ({ ...line, sceneId: scene.id, sceneIndex: scene.index })),
    ),
  };
}

/**
 * Parse storyboard.md. Scenes are matched by id. Supported fields:
 * 风格/style, 关键词/keywords, 标题/title, 画面/visual, 动效/motion, 音效/sfx, 备注/note.
 */
export function parseStoryboard(markdown) {
  const result = {};
  if (!markdown || typeof markdown !== 'string') return result;
  const lines = markdown.replace(/\r\n?/g, '\n').replace(/<!--[\s\S]*?-->/g, '').split('\n');
  let current = null;
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('## ')) {
      const heading = parseSceneHeading(trimmed);
      if (!heading) continue;
      current = { style: undefined, title: undefined, keywords: [], visual: '', motion: '', sfx: '', note: '' };
      result[heading.id] = current;
      if (heading.title) current.title = heading.title;
      continue;
    }
    if (!current) continue;
    const match = /^[-*+]\s*([^：:]+?)\s*[：:]\s*(.*)$/.exec(trimmed);
    if (!match) continue;
    const key = match[1].trim().toLowerCase();
    const value = stripInlineMarkdown(match[2]);
    if (['风格', 'style'].includes(key)) current.style = value || undefined;
    else if (['关键词', 'keywords'].includes(key)) current.keywords = value.split(/[、,，|]/).map((item) => item.trim()).filter(Boolean);
    else if (['标题', 'title'].includes(key)) current.title = value || current.title;
    else if (['画面', 'visual'].includes(key)) current.visual = value;
    else if (['动效', 'motion'].includes(key)) current.motion = value;
    else if (['音效', 'sfx'].includes(key)) current.sfx = value;
    else if (['备注', 'note'].includes(key)) current.note = value;
  }
  return result;
}
