export const FONT_SANS = '"Workshop Sans", sans-serif';
export const FONT_SERIF = '"Workshop Serif", serif';
export const FONT_MONO = '"JetBrains Mono", "Workshop Sans", monospace';

export const THEMES = {
  'dark-tech': {
    id: 'dark-tech',
    name: '暗色科技',
    bg: '#05070D',
    ink: '#F2F6FF',
    muted: '#8EA2BF',
    accent: '#5B8CFF',
    accent2: '#39E0C8',
    accent3: '#FFB454',
    panel: 'rgba(12, 18, 32, 0.72)',
    border: 'rgba(140, 170, 220, 0.22)',
    grid: 'rgba(120, 160, 230, 0.09)',
    light: false,
    caption: {
      background: '#070A12',
      color: '#F7FAFF',
      accent: '#5B8CFF',
      border: 'rgba(160, 190, 240, 0.26)',
    },
  },
  kinetic: {
    id: 'kinetic',
    name: '动态排版',
    bg: '#F2ECDF',
    ink: '#111111',
    muted: '#6E675C',
    accent: '#FF4D2E',
    accent2: '#1F4BFF',
    accent3: '#111111',
    panel: 'rgba(255, 255, 255, 0.68)',
    border: 'rgba(17, 17, 17, 0.16)',
    grid: 'rgba(17, 17, 17, 0.06)',
    light: true,
    caption: {
      background: '#0F0F0F',
      color: '#F8F3E9',
      accent: '#FF4D2E',
      border: 'rgba(255, 255, 255, 0.18)',
    },
  },
  paper: {
    id: 'paper',
    name: '纸质编辑',
    bg: '#F4EEE1',
    ink: '#211C16',
    muted: '#74695B',
    accent: '#B23A2B',
    accent2: '#2F4858',
    accent3: '#8C7A5B',
    panel: 'rgba(255, 252, 245, 0.72)',
    border: 'rgba(33, 28, 22, 0.16)',
    grid: 'rgba(33, 28, 22, 0.05)',
    light: true,
    caption: {
      background: '#FFF9EE',
      color: '#211C16',
      accent: '#B23A2B',
      border: 'rgba(33, 28, 22, 0.18)',
    },
  },
  'pixel-grain': {
    id: 'pixel-grain',
    name: '像素颗粒',
    bg: '#070B14',
    ink: '#F2E8D5',
    muted: '#9AA7B8',
    accent: '#E0A15A',
    accent2: '#6FA9A8',
    accent3: '#C97B5A',
    panel: 'rgba(10, 16, 27, 0.78)',
    border: 'rgba(214, 182, 130, 0.25)',
    grid: 'rgba(150, 170, 200, 0.08)',
    light: false,
    caption: {
      background: '#070F18',
      color: '#F2E8D5',
      accent: '#E0A15A',
      border: 'rgba(224, 161, 90, 0.36)',
    },
  },
  'anatomy-iso': {
    id: 'anatomy-iso',
    name: '等距技术解剖',
    bg: '#0B0F0D',
    ink: '#EEF3EC',
    muted: '#93A292',
    accent: '#8FD4A0',
    accent2: '#D8AE62',
    accent3: '#E46F55',
    panel: 'rgba(22, 30, 25, 0.72)',
    border: 'rgba(170, 200, 175, 0.22)',
    grid: 'rgba(150, 190, 160, 0.07)',
    light: false,
    caption: {
      background: '#080C0A',
      color: '#F2F7F1',
      accent: '#8FD4A0',
      border: 'rgba(180, 210, 185, 0.25)',
    },
  },
};

export function themeFor(style) {
  return THEMES[style] || THEMES['dark-tech'];
}

export function captionThemeFor(project) {
  const configured = project.captions?.style;
  if (configured && configured !== 'auto' && THEMES[configured]) return THEMES[configured].caption;
  const base = project.style && project.style !== 'auto' && project.style !== 'mixed'
    ? project.style
    : project.defaultSceneStyle || 'dark-tech';
  return themeFor(base).caption;
}

export function hexToRgba(hex, alpha = 1) {
  let value = String(hex || '').replace('#', '');
  if (value.length === 3) value = value.split('').map((char) => char + char).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(value)) return `rgba(0, 0, 0, ${alpha})`;
  const number = Number.parseInt(value, 16);
  const r = (number >> 16) & 255;
  const g = (number >> 8) & 255;
  const b = number & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function fontFaceCss(fontsReady = true) {
  if (!fontsReady) {
    return [
      '@font-face { font-family: "Workshop Sans"; font-style: normal; font-weight: 400; src: local("Noto Sans CJK SC"), local("Noto Sans SC"), local("Microsoft YaHei"); }',
      '@font-face { font-family: "Workshop Sans"; font-style: normal; font-weight: 700; src: local("Noto Sans CJK SC Bold"), local("Noto Sans SC Bold"), local("Microsoft YaHei"); }',
      '@font-face { font-family: "Workshop Serif"; font-style: normal; font-weight: 400; src: local("Noto Serif CJK SC"), local("Noto Serif SC"); }',
      '@font-face { font-family: "Workshop Serif"; font-style: normal; font-weight: 700; src: local("Noto Serif CJK SC Bold"), local("Noto Serif SC Bold"); }',
    ].join('\n');
  }
  return [
    '@font-face { font-family: "Workshop Sans"; font-style: normal; font-weight: 400; font-display: swap; src: url("assets/fonts/sans-regular.woff2") format("woff2"); }',
    '@font-face { font-family: "Workshop Sans"; font-style: normal; font-weight: 700; font-display: swap; src: url("assets/fonts/sans-bold.woff2") format("woff2"); }',
    '@font-face { font-family: "Workshop Serif"; font-style: normal; font-weight: 400; font-display: swap; src: url("assets/fonts/serif-regular.woff2") format("woff2"); }',
    '@font-face { font-family: "Workshop Serif"; font-style: normal; font-weight: 700; font-display: swap; src: url("assets/fonts/serif-bold.woff2") format("woff2"); }',
  ].join('\n');
}

export function baseFontCss() {
  return `html, body { margin: 0; padding: 0; background: #000; overflow: hidden; }`;
}
