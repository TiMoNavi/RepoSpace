# 来源、保护范围与校验

制作日期：2026-12-18。作业根目录：`/home/ma/Desktop/pico`。

## 1. 范围约定

- 所有新增、改动、生成物都在 **`DeepSeek/`** 内。
- 没有修改 `deployment/RepoSpace-main/`、`runtime/`、`poster-assets/`、`RepoSpace-poster/`、`video-production/`、`部署说明.md` 或任何原有文件。
- 下列原始 PICO / RepoSpace 文件只被 **读取与复制**；复制件的 SHA-256 与原件逐一相同（见第 3 节，共 20 个）。

## 2. 原始来源

| 来源 | 路径 |
|---|---|
| RepoSpace README | `deployment/RepoSpace-main/README.md` |
| RepoSpace 产品说明 | `deployment/RepoSpace-main/docs/incremental-graph-product.md` |
| RepoSpace 架构与模块状态 | `deployment/RepoSpace-main/docs/architecture-and-status.md` |
| PICO 前端根目录 | `deployment/RepoSpace-main/incremental-graph/frontends/pico/` |
| PICO 内置图数据 | `.../pico/app/src/main/assets/diagrams/`（含本版新增所需 `local-sequence.json`） |
| PICO 3D 依赖树构建器 | `.../visualization/dependency3d/PicoDependencyAtlas.kt` |
| PICO 3D 依赖点云网格 | `.../visualization/dependency3d/AtlasPointMesh.kt` |
| PICO 星系星云构建器 | `.../visualization/galaxy3d/PicoGalaxyNebula.kt` |
| PICO 引力壳层参考 | `.../visualization/galaxy3d/GravityFieldShells.kt` |
| PICO 平面图与功能架构布局 | `.../visualization/planar2d/PlanarDiagrams.kt` |
| PICO 共享暗雾工作台 | `.../visualization/stage/SharedWorkbenchStage.kt` |
| PICO 径向桌面网格 | `.../visualization/celesketch/CelesketchWorkbench.kt` |
| RepoSpace Web/PICO 星系 3D 客户端 | `deployment/RepoSpace-main/incremental-graph/frontends/web/views/galaxy-3d-client.js`、`galaxy-3d-client.css` |
| 既有海报术语对照 | `RepoSpace-poster/文案.md`（只读参考） |
| 既有海报素材说明 | `poster-assets/README.md` |
| 3D 参考网页 | `/home/ma/Documents/xwechat_files/wxid_t7zyvnzxak2s22_5934/msg/file/2026-12/3d_ctos (1).html`（只读参考，未复制、未改） |

说明：`galaxy-3d-client.js` 是 RepoSpace Web 端的 PICO 星系知识图谱 3D 视图实现；本分区把它作为「PICO Web 星系星云效果」的直接来源。未修改的完整文件已复制到 `reference/picoweb/`，运行时实际抽取 / 移植的模块是 `js/pico-web-nebula.js`。

## 3. 逐字节相同的复制件

复制件路径相对于 `DeepSeek/`；原件路径相对于工作区根目录。以下 20 个复制件均已用 `sha256sum` 与原件逐一比对一致。

| DeepSeek 复制件 | 原件 | SHA-256（二者相同） |
|---|---|---|
| `assets/pico/celesketch-3d.json` | `deployment/RepoSpace-main/incremental-graph/frontends/pico/app/src/main/assets/diagrams/celesketch-3d.json` | `8e39dd770154e3505c4d71809b1cd4cbb5f91243b41c6fea1117612edb3fcae6` |
| `assets/pico/dependency-3d-atlas.json` | `.../pico/app/src/main/assets/diagrams/dependency-3d-atlas.json` | `c5459916e76fe1033d01f681c08f419ce3ca2b85d8198a1935c1fa8b43168548` |
| `assets/pico/file-tree.json` | `.../pico/app/src/main/assets/diagrams/file-tree.json` | `f8f16e96189eb69ab601fe849c20ef408dec7a42fa6f1f12a94a822f27ff4656` |
| `assets/pico/functional-architecture.json` | `.../pico/app/src/main/assets/diagrams/functional-architecture.json` | `9a0ef221be4f231028dcdbcc683cb60fb12c74e5171287629fdf9e0eb1a3652a` |
| `assets/pico/galaxy-3d.json` | `.../pico/app/src/main/assets/diagrams/galaxy-3d.json` | `7d799a68f533fffd38f5ab8b4e0bde5a67a70826e20adb4cc2c05613ebfab73b` |
| `assets/pico/local-sequence.json` | `.../pico/app/src/main/assets/diagrams/local-sequence.json` | `f3e65891e7d0db6e3cc8ced57f75f32a7148717e3165afaf84f42bd2f0e7d5b4` |
| `assets/pico/README-upstream.md` | `.../pico/app/src/main/assets/diagrams/README.md` | `ae5f877758911d8474ec6f421e17f62b5e78c6951dbb3c31a53741cd9e247528` |
| `reference/pico-source/AtlasPointMesh.kt` | `.../pico/app/src/main/java/com/example/codegraphvolumetric/p4c71ae29/visualization/dependency3d/AtlasPointMesh.kt` | `af9a88c0d44ec0fa8758b8ffe6666018cd47983b47598f7e30ea9be38e927c24` |
| `reference/pico-source/CelesketchWorkbench.kt` | `.../visualization/celesketch/CelesketchWorkbench.kt` | `0daab09174af7563cc814c5a1456eafa4338b91279f50795f8abbc626717f5e4` |
| `reference/pico-source/GravityFieldShells.kt` | `.../visualization/galaxy3d/GravityFieldShells.kt` | `b0e9b0e505cceca75d33ca068144cae107c5c65e6a54b0de874ac82db6fc9ec9` |
| `reference/pico-source/PicoDependencyAtlas.kt` | `.../visualization/dependency3d/PicoDependencyAtlas.kt` | `36a821f1a356293fd562f2192a373d037789fc627a912890fd8b008f42ceefb0` |
| `reference/pico-source/PicoGalaxyNebula.kt` | `.../visualization/galaxy3d/PicoGalaxyNebula.kt` | `95a4cb5f6751c5dd6dd1fa4e8d4c239205da40d76c00bbc70461e27791758c23` |
| `reference/pico-source/PlanarDiagrams.kt` | `.../visualization/planar2d/PlanarDiagrams.kt` | `20e148cf34a6af7229117b6a2c4ec65008dc50f115e154da5729ad707db4327c` |
| `reference/pico-source/SharedWorkbenchStage.kt` | `.../visualization/stage/SharedWorkbenchStage.kt` | `623b6cab20ae22687e8c8bd940379b3e263ba07338ecb04631a3d17e011d31dc` |
| `reference/picoweb/galaxy-3d-client.js` | `deployment/RepoSpace-main/incremental-graph/frontends/web/views/galaxy-3d-client.js` | `886f90c48ddd5433e95d7b12e93704b5dafd6e294cdf27e9f9a1835ca659e1a6` |
| `reference/picoweb/galaxy-3d-client.css` | `.../frontends/web/views/galaxy-3d-client.css` | `478f6de009acc57471c39dc3259fa018ba294f19aba2322165a3271b3e9c0ec7` |
| `reference/RepoSpace-README.md` | `deployment/RepoSpace-main/README.md` | `6feb759c0874aa09fd784e83cc95185d19b62d633cd214563f888eb80c951bf0` |
| `reference/incremental-graph-product.md` | `deployment/RepoSpace-main/docs/incremental-graph-product.md` | `7e53d08b2c3dec6000ce9f93e3ae77a7440144e5915613b0f725211883bd4385` |
| `reference/architecture-and-status.md` | `deployment/RepoSpace-main/docs/architecture-and-status.md` | `1a4b4e0eff3e2b72f8e2647fff395cb85973cca10481c7e97592100c8483ca92` |
| `reference/previous-poster-assets-README.md` | `poster-assets/README.md` | `4b0c060a6c8eaaee901a77e11cd72624776a019b0ebd470f784e7da0a2ff3743` |

## 4. 新生成 / 移植的内容

| 文件 | 性质 |
|---|---|
| `js/data.js` | 将 PICO 原始 JSON 原样打包为浏览器离线可用的 `window.PICO_RAW`；本版新增 `localSequence`，数字未改。 |
| `js/pico-atlas.js` | PICO `PicoDependencyAtlas.kt` 的浏览器 JS 移植 + 适配 16:9 的渲染权重与细枝中线；按桌面近景调整点类型权重并降低分枝中线透明度；本版把 `kind6` 地面尘（900 点）透明度置 0，使树从桌面直接长出且无底部尘环；其余点位与数据未改。 |
| `js/pico-galaxy.js` | PICO `PicoGalaxyNebula.kt` 的浏览器 JS 移植，仅保留解码 / 局部星云点云 / 结构弧线构建器，作为 Web 星云模块的数据源；上一版的行星、行星环、卫星等实体星球构建代码已移除。 |
| `js/pico-web-nebula.js` | 抽取 / 移植 `galaxy-3d-client.js` 的 `createPointSourceLayer()`（星点顶点 / 片元着色器）、`buildGravityField()` 的三层壳层尘点采样与引力吸附逻辑、`createEquatorialRingMaterial()`（赤道全息环着色器）；在其上叠加 PICO 六星系簇星云、云气精灵、两道内圈点状轨道和中继星；并新增 DeepSeek 人物重叠屏幕空间遮罩（对全部星云材质注入 `nebulaPersonMask()`，胶囊内保留约 15% 亮度、软边过渡，随镜头每帧重投影）。 |
| `js/scene.js` | 新增构图与呈现层：房间、后墙左侧纹理、人物、缩短的桌面（4.75 m 宽）与直接长在桌面上的树、三联屏显示器、星云摆放、人物遮罩参数、镜头入场、灯光、文字标注；包含三块 PICO 画布的 Canvas 2D 绘制（源码目录 / 功能架构 / 局部时序图）。 |
| `index.html` | 16:9 舞台（内部坐标 1920×1080）、双语 UI、`.left-pattern` 左侧深色底纹与渐变（本版进一步加深）、加载页与 HUD。 |
| `RepoSpace-DeepSeek-16x9.png` | 由 `index.html?still=1` 在 3840×2160 实际 WebGL 渲染后直接截取，无后期合成。 |
| `RepoSpace-DeepSeek-16x9-preview.jpg` | 同一画面的 1920×1080 JPEG 预览。 |
| `vendor/three/` | 本地 Three.js r128（取自工作区 Archify 已包含的 `three.min.js`）与 r128 `OrbitControls.js`；运行时零 CDN。 |
| `fonts/` | Chakra Petch 500/600/700、JetBrains Mono 400/700 的 woff2 本地子集（Google Fonts，OFL）；中文使用系统已装 Noto Sans CJK SC，未打包 CJK 字体。 |
| `README.md` / `KEYWORDS.md` / 本文件 / `capture.mjs` / `serve.sh` | 说明、术语与复现工具。 |

## 5. 第三方许可

- RepoSpace 与其 `vendor/archify`：见原仓 README 与许可证；本分区只读取 / 复制了 PICO 前端片段、RepoSpace Web 星系视图文件及原始 JSON 作为事实来源与移植依据。
- Three.js r128：MIT。
- Chakra Petch / JetBrains Mono：SIL Open Font License 1.1。
- 参考网页 `3d_ctos (1).html` 仅用于理解「线框房间 + 镜头进入 + 三联屏」的空间构图与三联屏几何，没有复制其代码或素材。

## 6. 如何验证复制件

在本分区父目录执行（仅比对第 3 节列出的文件，共 20 行）：

```bash
cd /home/ma/Desktop/pico
sha256sum -c DeepSeek/PROVENANCE.sha256
```

`PROVENANCE.sha256` 中只收录第 3 节的原始数据 / 源码复制件，不包含会继续编辑的说明、JS 或成图。

## 7. 2026-12-18 后续修订记录

在初版（单屏、实体星球、树在右侧地板）基础上，按用户追加要求完成以下修订；全部改动仍在 `DeepSeek/` 内：

1. **依赖树长到桌面上**：`js/scene.js` 中 `TREE.position` 从右侧地板改为桌面圆形盆栽位置 `[2.15, 0.8735, -1.0]`；三围缩放 `[0.40, 0.44, 0.40]`、`rotationY: 1.05`；`buildDesk()` 增加桌面盆栽（`potX=2.15, potZ=-1.00`）与桌面底座；树旁 01 标注改为 `ON DESKTOP · 22 MODULES · 438 FILES`。原来的地面树与地面树晕移除。
2. **星球改为 PICO Web 星云围绕人物**：删除实体星球层，`js/pico-galaxy.js` 只保留 PICO 原生星系构建器数据路径；新增 `js/pico-web-nebula.js`，复制 / 移植 `reference/picoweb/galaxy-3d-client.js` 的星点着色器、三层引力壳层尘点、赤道全息环着色器；六组 PICO 星云簇的簇心按人物周围重新排布；`NEBULA.center = [-0.85, 1.85, -0.25]`；03 标注改为「星系星云 / GALAXY NEBULA」。
3. **左半边深色底纹 + 渐变**：新增 `index.html` 的 `.left-pattern`（双层点阵、45°/135° 斜纹、深蓝黑横向渐变、`mask-image` 二次渐隐）与 `scene.js` 的 3D 后墙纹理面板 `left_dark_texture_gradient`；左侧底纹在人物、屏幕和树的后方，避免压暗前景。
4. **单屏改为三联屏**：`buildDesk()` 参考 `3d_ctos (1).html` 的 `nDeck` 三联屏几何（宽中屏 1.56 m + 两侧 1.28 m 屏幕，左折 +0.34 rad、右折 −0.285 rad）；屏幕内容分别由 `createTreePanel()`（`file-tree.json`）、`createArchitecturePanel()`（`functional-architecture.json`）和 `createSequencePanel()`（`local-sequence.json`）绘制。新增 `assets/pico/local-sequence.json` 复制件，并重新生成包含 `localSequence` 的 `js/data.js`。
5. **镜头与标注**：最终机位改为 `HERO_POS = [3.4, 2.4, 5.1]`、`HERO_TARGET = [-0.05, 1.52, -0.5]`、`FOV 36`；02 标注移到中屏上方；新增三联屏视图统计 `3 VIEWS`；重播时重置 `window.__REPO_INTRO_DONE__`。
6. **验证**：`?still=1` 模式下 `window.__REPO_READY__ === true`、无 `pageerror`、零外部请求；交互模式完成入场动画、「隐藏标注 / 显示标注」「重播镜头」测试；输出 3840×2160 PNG 与 1920×1080 JPEG 预览。

## 8. 2026-12-18 第三轮微调记录

按用户追加的三处微调完成；全部仍在 `DeepSeek/` 内，未新增 / 修改任何复制件，源文件校验值不变：

1. **桌子缩短、树靠近人物、去掉树底圆环**：
   - `scene.js` 桌面参数从 `{ cx:-0.2, w:5.4 }`（x=-2.9…2.5）改为 `{ cx:-0.575, w:4.75, d:1.28 }`（x=-2.95…1.80），桌腿、横梁、接触阴影随动。
   - `buildDesk()` 中整段圆形盆栽（花盆、盆沿 Torus 环、盆内光环、土面与根部装饰线）删除；`pico-atlas.js` 把 `kind6` 地面尘埃的 `kindAlpha` 设为 0，去掉树底 900 点尘环。
   - `TREE.position` 从 `[2.15, 0.8735, -1.0]` 改为 `[1.52, 0.7745, -0.82]`（桌面高度 0.7725 + 0.002 m），树根由桌面遮挡，树干直接从桌面长出；`treeGlow` 精灵和 `TREE.glowOpacity` 删除；树点云不透明度调为 0.84 以补偿无盆栽后的可见度。树旁 01 标注仍为 `ON DESKTOP · 22 MODULES · 438 FILES`。
2. **星云与人物重叠处提高透明度**：
   - `pico-web-nebula.js` 新增 `MASK_GLSL` / `nebulaPersonMask()`、`injectMaskIntoShaderMaterial()`、`injectMaskIntoBuiltIn()`；对星点着色器、赤道环着色器直接注入，对 SpriteMaterial（核心 / 云气精灵）、MeshBasicMaterial（两道环）、PointsMaterial（轨道星点）通过 `onBeforeCompile` 注入。
   - 遮罩为屏幕空间锥形胶囊：世界坐标顶点 `[-0.85, 1.62, 0.18]` 半径 0.30 m、底点 `[-0.85, 0.40, 0.18]` 半径 0.45 m；`NEBULA.personMask` 设置 `softRatio: 0.48`、`min: 0.15`。每帧在 `update()` 中按当前相机投影至 1920×1080 舞台并更新 uniforms；胶囊内星云只保留 15%，软边过渡到 100%，胶囊外完全不变。
   - `scene.js` 的 `updateTimeUniforms()` 把渲染缓冲区宽高传给星云，`init()` 首次渲染前调用 `updateTimeUniforms(0)`，保证首帧遮罩已就绪；拖拽旋转 / 入场动画时遮罩随人物重投影。
3. **左边底纹再加深**：
   - `index.html` `.left-pattern`：点阵透明度 0.20/0.10 → 0.25/0.12，斜纹 0.075/0.04 → 0.085/0.045；横向渐变改为 `rgba(0,2,6,0.985)` 0% → 0.94 10% → 0.76 19% → 0.48 27% → 0.23 34% → 0.06 41% → 0 48%；`mask-image` 改为 30%→56%。
   - `scene.js` 的 `left_dark_texture_gradient` 底色渐变加深为 `rgba(0,2,6,0.99)` → 0.88（45%）→ 0.56（65%）→ 0.18（84%）→ 0（100%）。
4. **验证**：`?still=1` 页面无 `pageerror`、无外部请求；交互模式入场、隐藏 / 显示标注、重播、拖拽旋转（遮罩随动）均通过；重新导出 3840×2160 PNG 与 1920×1080 JPEG 预览；20 个复制件 `sha256sum -c PROVENANCE.sha256` 全部 OK。
