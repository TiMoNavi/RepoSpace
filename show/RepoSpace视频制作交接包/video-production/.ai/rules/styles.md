# styles.md — 风格、自动场景与扩展

## 1. 风格解析顺序

对每个场景：

1. `storyboard.md` 该场景的 `风格`（`style`）字段，且不是 `auto` → 用它；
2. 否则看 `project.json.style`：`auto` / `mixed` → 用 `project.defaultSceneStyle`；具体风格 → 用它。

可用风格：`dark-tech`、`kinetic`、`paper`、`pixel-grain`、`anatomy-iso`。`project.style` 还接受 `auto` / `mixed`（等价于"用 defaultSceneStyle，允许逐场景覆盖"）。

## 2. 风格一览

| 风格 id | 气质 | 自动生成 | 适合 |
|---|---|---|---|
| `dark-tech` | 暗色科技：深色网格、光晕、HUD 环、关键词芯片、进度数据（分辨率/帧率/帧数） | 是 | 数据、技术、成果展示、机制总览 |
| `kinetic` | 动态排版：大字、撞色、95 号幽灵数字、贴纸式关键词、顶部跑马灯 | 是 | 观点、开场、收尾、节奏段 |
| `paper` | 纸质编辑：暖白纸感、衬线标题、手绘下划线、编号笔记、页码 | 是 | 知识、叙事、方法步骤 |
| `pixel-grain` | 像素颗粒：代码绘制的 12px 像素画（有序抖动渐层、胶片颗粒、细星点）；按关键词选铁路/石桥/古城/山坳/河流五种题材，配章节标题与 GSAP 微动效 | 是 | 纪录片、历史、城市、山河；16:9 为主（竖屏/方屏居中裁切） |
| `anatomy-iso` | Anatomy 等距技术插画：精密机械/仪器 + 轻量数据 HUD，Appendix 手绘式质感 | **否**（需 AI 构建场景） | 原理、结构、因果机制；用户明确要"精密的等距插画"时 |

主题色与字体定义在 `src/pipeline/theme.mjs`；自动场景生成器在 `src/styles/{dark-tech,kinetic,paper,pixel-grain}.mjs`。

### 各自动风格的关键词表现

- `dark-tech`：关键词是带发光圆点的胶囊芯片，在第 i 句台词开始时出现；多出的关键词在场景内均匀补齐（不晚于结束前 2.3s）。没有关键词时显示一排"节拍条"，每句亮一格。
- `kinetic`：关键词是方形贴纸（黑/橙交替、偏移阴影）；没有关键词时显示"节拍柱"。
- `paper`：关键词是编号笔记列表；没有关键词时显示本场真实数据（段数、时长、帧数、第几幕）。
- `pixel-grain`：不显示关键词芯片，只显示章节号与场景标题；关键词用来选画面：桥/拱 → 赵州桥；火车/铁路 → 蒸汽机车；正定/古城/寺/城墙 → 古城楼阁；西柏坡/太行/电报 → 山坳土屋；河/水/燕/骑行 → 滹沱河。没有关键词时按场景序号循环五种题材。另外该风格以 16:9 构图为主；9:16/1:1 会居中裁切画面，标题/章节按安全区重排。
- 标题：三种风格都会按安全宽度把标题折成 1–3 行；长标题自动缩小字号。关键词与标题来自 `storyboard.md`（缺省时 `paper` 用事实数据，其他用标题本身）。

字幕配色取 `project.captions.style`：`auto` 时用 `project.style`（混剪时用 `defaultSceneStyle`）的主题；也可显式写某个风格 id。字幕胶囊为不透明底色（避免对比度检查在淡入时误判）。

## 3. 自动场景的约束（改生成器时必须守）

- 必须是纯函数：同样入参 → 同样输出；不要在生成器里读时间/随机数。随机感用固定常量或 `hashString(scene.id)`。
- 场景文件必须是 HyperFrames 场景：`<template>` 包住 `<style>`、`<div id="root" data-composition-id="...">`、`<script>`；脚本最后 `window.__timelines["<id>"] = tl`；只用 `fromTo`；不加根时间轴；动画全在场景时长内（用 `cappedTime` 夹住时间）。
- 所有 id 以场景 id 为前缀，防止跨场景冲突。样式类也要加前缀（`dt-` / `k-` / `p-`）。
- 文字要在 90% 安全区；装饰性层用 `data-layout-ignore`；有意的裁切用 `data-layout-allow-overflow`（只在裁剪用的最小 wrapper 上）；动画元素初始隐藏用 CSS `opacity:0` + GSAP `fromTo` 在目标时间出现（不要让它一直可见到动画开始才闪掉）。
- 不要引入新的字体 family（只用 `Workshop Sans` / `Workshop Serif` / `JetBrains Mono`，或 HyperFrames 内置拉丁字体）。
- 不要用 CSS animation/keyframes 做可见动画（包括 Anatomy 的 `data-flow`/pulse）；不要用 `repeat: -1`。
- 画面文案（标题、关键词）来自 `timing.json` 的场景字段（由 `voice` 写入），生成器只负责排版，不要写死具体视频的文案。

修改生成器后：跑 `pnpm test`；用受影响的项目 `video:compose` → `video:check` 看抽帧；检查首帧、每句关键词、零关键词路径、长标题、16:9 / 9:16 / 1:1。

## 4. 手写场景（通用）

任何风格都可以手写场景文件 `compositions/<场景id>.html` 覆盖自动生成：

- 不要把文件放进 `compositions/.generated.json`（compose 只会把它当作手写场景保留）。
- 手写场景不要登记进 `compositions/.generated.json`（当前版本不使用文件头标记）。
- 遵循 `.ai/rules/hyperframes-local.md` 的契约；时间从 `projects/<slug>/timing.json` 查（场景相对时间 = 全局时间 - scene.start）。
- 手写场景后必须重跑 `compose`（刷新字体子集/根合成/字幕/混音），再 `check`。

## 5. Anatomy 场景

读 `.ai/rules/anatomy-in-video.md`。要点：AI 读 Anatomy Skill，把概念做成一台机器/仪器；用 `kit/` 在**构建期**生成静态 SVG，写进 HyperFrames 场景；用 GSAP 时间轴让零件动起来（位移/透明度/2D 仪表指针/预计算帧）。示例：`projects/demo-idea-to-film/scenes/s2-studio/build.mjs`（约 500 行，含完整投影、排序、组件和动画）。

## 6. 新增自动风格（步骤）

1. `src/pipeline/theme.mjs`：加 `THEMES.<id>`（含 caption 配色）并更新 `SCENE_STYLES`（在 `src/pipeline/project.mjs`）。
2. `src/styles/<id>.mjs` 导出 `build<Name>Scene(ctx)`；在 `src/styles/index.mjs` 的 `AUTO_SCENE_BUILDERS` 与 `SCENE_STYLE_INFO` 注册。
3. 更新 `src/pipeline/audio.mjs` 的 `styleMoodHints` 给 BGM 选型；必要时给 `assets/bgm/index.json` 加匹配 mood 的曲目。
4. `tests/scenes.test.mjs` 自动覆盖所有注册风格（无需改，但必须跑过）。
5. 更新本文档、`docs/风格指南.md`、`docs/制作手册.md` 的风格表；写 work-log。
6. 验证：`pnpm test`；用一个新项目或临时项目 `video:new` + `video:voice` + `video:compose` + `video:check`，看抽帧（16:9 与 9:16 至少各一次）。
