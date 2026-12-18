# anatomy-in-video.md — 用 Anatomy 做视频里的等距技术插画

## 为什么要"改造"Anatomy

Anatomy 原版是**交互式网页**：零件由鼠标/键盘驱动，用 `requestAnimationFrame` 实时跑弹簧。HyperFrames 的渲染是**逐帧 seek**，要求所有可见运动都是时间轴（GSAP）的函数。直接把 Anatomy 页面/内联脚本放进视频场景会：
- 触发 `rAF`/时钟依赖，渲染结果不可复现；
- CSS `@keyframes`（`data-flow`、pulse）不可 seek，检查可能不报但成片会漂；
- 自带 CDN/字体/CSS 与工作台字体策略冲突。

**做法：保留 Anatomy 的"美术"（kit + 构图/零件/材质/投影/光），把"动"改成 GSAP 时间轴。**

1. 阅读 `.ai/skills/anatomy/SKILL.md` 的工作流与工艺规则（至少"物体即解释""workflow""parts list"这些部分），再读 `references/kit.md` / `references/craft.md` 的相关章节。
2. 选定一个**真实可识别的机器/仪器**，让它的工作方式等于要讲的机制；写零件清单与尺寸（先想清楚再写代码）。
3. 写构建脚本：**约定路径** `projects/<slug>/scenes/<场景id>/build.mjs`。
   - `import * as k from '../../../../.ai/skills/anatomy/kit/iso-kit.mjs'`（从 `projects/<slug>/scenes/<id>/build.mjs` 到工作区根是 4 层）
   - 需要旋转体/管道时 `import * as G from '.../kit/lathe.mjs'`、`tube.mjs`
   - 读 `projects/<slug>/timing.json` 获取场景时长与每句台词的本地开始时间（构建前必须先 `pnpm video:voice`）。
   - 用 `k.fitProjection(points, FIG_W, FIG_H, { azimuth, elevation, pad })` 取景；`k.solidSvg` / `k.lineSvg` / `k.dotsSvg` 出 SVG 标记；`G.lathe`/`G.disc`/`G.solidOf`/`G.spokesOf` 做圆件；`k.wireSvg` 画线缆（注意它接收的是 **2D 投影后的点**）。
   - 用显式或深度排序（`k.depthOf`）决定绘制顺序；重叠的移动件要有稳定分组。
   - 将静态图与手写 HTML/CSS 包进 `<template>`，生成 `projects/<slug>/compositions/<场景id>.html`（含 `#root`、`data-composition-id`、`window.__timelines[<id>]`）。脚本里带 `ISO_CSS`（`import { ISO_CSS } from kit/iso-kit.mjs`）和自定义主题变量/纸卡/镜片等 CSS。
4. 用 GSAP 给零件加时间驱动的运动：
   - 位移：给**组**加 `id`，用 `tl.fromTo("#group", {x,y}, {...}, t)`；世界方向的位移量在构建期用 `k.iso` 算成像素差值（例：`input-card` 沿轴滑入槽位）。
   - 出现/点亮：`led-1..n`、`beam`、`screen-lit`、`screen-content` 等组/元素 opacity。
   - 2D 仪表：独立 SVG 里指针 `<g id="needle">` 用 `gsap.set(..., {svgOrigin:"95 96"})` + `rotation`；弧线用 `strokeDashoffset`。
   - 透明/发光叠加（光束、屏幕亮起）直接作为 SVG 覆盖层放在场景上方，用 `opacity` 控制。
   - 旋转的 3D 圆件（卷盘、齿轮）如果无法用屏幕旋转正确表达：**在构建期预计算 N 帧**（不同角度的 `spokesOf` 等）作为并列的 `<g>`，时间轴分步切换 opacity（或每帧重建的路线仅在确有必要时使用）；不要用 rAF/onUpdate 里手写实时逻辑。
   - 所有时间用 `timing.json` 里的台词本地时间推导，并夹在场景时长内；留 0.3–0.5s 的入场/收束余量。
5. 工艺与校验：
   - `p.` 画面里避免小字（<28px）和没有 `@font-face` 的字体族；不要在 SVG 里放需要阅读的长文本（交给 HTML 侧栏/字幕）；要给图注就用场景里的大字号 HTML 或 `data-layout-ignore` 的装饰。
   - 遵循 Anatomy 的工艺规则（四色阴影、零件有落点、遮挡有序、线端落在面上）；视频里不跑它的专用 audit/line 脚本，但依赖它的 kit 保证几何正确。若有时间可跑 `.ai/skills/anatomy/scripts/lines.mjs` 自检（针对生成的 HTML）。
   - 不要使用 `lineSvg(..., {flow:true})`、`dotsSvg(..., {pulse:true})`（会带 `data-flow`/`data-pulse` 的 CSS 循环动画）；不要引入 Anatomy 的交互 JS、rAF 逻辑、`@keyframes`。
   - 用 `data-layout-ignore` 包住整个等距图（它是美术层）；左侧 HUD/标题/步骤仍然接受布局检查；避免用 ignore 藏正文。
6. 校验循环：
   - `node projects/<slug>/scenes/<场景id>/build.mjs`（可重复执行，确定性写入）
   - `pnpm video:compose <slug>`（re-font-subset + 根/字幕/混音）
   - `pnpm video:check <slug>`：0 error；看 `TEMP/<slug>/qa/snapshots/` 中该场景的早/晚两帧（应覆盖关键动画前后）。
   - `pnpm video:render <slug> --quality draft` 再抽帧/看视频，确认没有穿帮、遮挡和时序错位。
7. 限制：WebGL 层（火焰/水/光效）和 3D 模式未纳入自动流程；目前以静态 SVG + GSAP 变换/透明度/2D 仪表/预计算帧为主。需要 WebGL 时，先作为单独研究任务，验证 HyperFrames 的 seekable 支持后再写进规则。

## 参考

- 已落地示例：`projects/demo-idea-to-film/scenes/s2-studio/build.mjs` → `projects/demo-idea-to-film/compositions/s2-studio.html`。
  - 机器组成：底座、脚、刻度尺；输入托盘与三张纸卡；机身/底盘；顶板、散热槽、滑槽；双卷盘（lathe 圆盘 + 辐条 + 孔位）；镜头（沿 +x 的 lathe 回转体 + 玻璃）；前脸表盘/旋钮/三颗指示灯；线缆；屏幕（带细边框）；屏幕内容与光束覆盖层；左侧 HTML 标题/三步骤；2D SYNC 仪表（指针 + 弧线）。
  - 动画：`input-card` 滑入滑槽并淡出；三颗 LED 按三句台词点亮；T3 后光束/屏幕亮起并出现画面内容；仪表指针/弧线全场景推进。
- 上游工艺：`.ai/skills/anatomy/SKILL.md`、`references/kit.md`、`references/craft.md`、`examples/raptor-engine/`（密集管路与排序）、`examples/dial-indicator/`（最小例子）。
- 终端/字体：场景使用工作台字体族 `Workshop Sans / Workshop Serif / JetBrains Mono`（由 compose 子集化）；图中的自定义 CSS 不得引入未声明的字体族。
