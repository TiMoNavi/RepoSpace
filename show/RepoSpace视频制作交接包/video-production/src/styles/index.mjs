import { themeFor } from '../pipeline/theme.mjs';
import { WorkshopError } from '../pipeline/util.mjs';
import { buildDarkTechScene } from './dark-tech.mjs';
import { buildKineticScene } from './kinetic.mjs';
import { buildPaperScene } from './paper.mjs';
import { buildPixelGrainScene } from './pixel-grain.mjs';

export const AUTO_SCENE_BUILDERS = {
  'dark-tech': buildDarkTechScene,
  kinetic: buildKineticScene,
  paper: buildPaperScene,
  'pixel-grain': buildPixelGrainScene,
};

export const SCENE_STYLE_INFO = {
  'dark-tech': { label: '暗色科技', auto: true, description: '深色网格、光晕、HUD 环与关键词芯片，数据/技术讲解' },
  kinetic: { label: '动态排版', auto: true, description: '大字、撞色、胶带贴纸式关键词，观点/开场/收尾' },
  paper: { label: '纸质编辑', auto: true, description: '暖白纸感、衬线标题、手绘下划线与编号笔记，知识/叙事' },
  'pixel-grain': {
    label: '像素颗粒',
    auto: true,
    description: '代码绘制的像素画 + 有序抖动 + 动态颗粒，铁路/古桥/古城/山坳/河流等题材',
  },
  'anatomy-iso': {
    label: '等距技术解剖',
    auto: false,
    description: 'Anatomy kit 生成的等距机械/仪器插画 + GSAP 时间轴，需 AI 根据 Skill 构建场景',
  },
};

export function generateAutoScene(ctx) {
  const { scene, project, timing, width, height, fps } = ctx;
  const style = ctx.style || 'dark-tech';
  const builder = AUTO_SCENE_BUILDERS[style];
  if (!builder) {
    throw new WorkshopError(
      `风格 ${style} 没有自动场景生成器（anatomy-iso 需要 AI 手写场景，见 .ai/rules/styles.md 与 .ai/rules/anatomy-in-video.md）`,
    );
  }
  return builder({
    scene,
    project,
    timing,
    width,
    height,
    fps,
    theme: themeFor(style),
    isPortrait: height > width,
    isSquare: height === width,
  });
}
