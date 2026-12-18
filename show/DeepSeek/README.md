# DeepSeek · RepoSpace 空间代码工作台 16:9

这是工作区里新增的独立分区 **`DeepSeek/`**。它把 RepoSpace / PICO 的空间端可视化组合成一间可进入的 3D 房间：一位开发者坐在三联屏工位前，左屏是 PICO 源码目录，中屏是功能架构，右屏是局部时序图；紧靠他的桌面上长着一棵直接从桌面长出的 PICO 代码依赖树；PICO Web 端星系视图的星云、引力壳层与赤道环围绕在开发者身边；画面左半边铺着深色点阵 / 斜纹底纹，并从左向右渐隐。

> 所有改动与生成物都在 `DeepSeek/` 内；原有 RepoSpace / PICO 源文件未被修改。复制件与原件逐字节一致，见 [PROVENANCE.md](PROVENANCE.md)。

## 成品

| 文件 | 用途 |
|---|---|
| [RepoSpace-DeepSeek-16x9.png](RepoSpace-DeepSeek-16x9.png) | **16:9 主成图，3840×2160**（实际 WebGL 渲染后截取，非拼贴） |
| [RepoSpace-DeepSeek-16x9-preview.jpg](RepoSpace-DeepSeek-16x9-preview.jpg) | 1920×1080 快速预览 |
| [index.html](index.html) | 可交互 3D 画面（离线可用） |
| [KEYWORDS.md](KEYWORDS.md) | 画面核心词的中英文对照与出处 |
| [PROVENANCE.md](PROVENANCE.md) | PICO / RepoSpace 来源、保护范围与校验 |
| [capture.mjs](capture.mjs) | 重新导出 3840×2160 静帧 |
| [serve.sh](serve.sh) | 可选本地静态服务 |

### 打开方式

**最简单：直接双击 `index.html`**。全部脚本、数据、字体和 Three.js 都在本地，运行时不需要联网。

也可以起一个本地服务（可选）：

```bash
cd /home/ma/Desktop/pico/DeepSeek
./serve.sh 4180
# 浏览器打开 http://127.0.0.1:4180/
```

### 画面与交互

- **16:9 固定舞台**：内部坐标 1920×1080，按窗口等比缩放并居中黑边。
- **三联屏**：参考 `3d_ctos (1).html` 中 `nDeck` 的「宽中屏 + 两侧内折」三屏几何；左屏向右、右屏向左折，面向开发者。
  - 左屏：**源码目录 / SOURCE TREE** —— 使用 PICO `file-tree.json` 原始节点（33 节点；画面展示根节点 + 16 个精选节点，含 635 文件计数）。
  - 中屏：**功能架构 / FUNCTIONAL ARCHITECTURE** —— 使用 PICO `functional-architecture.json` 的 5 个组件、12 条连接、原始标签与五点布局。
  - 右屏：**局部时序图 / LOCAL SEQUENCE** —— 使用 PICO `local-sequence.json` 的 9 个参与者、10 条消息，按 PICO 时序列表的配色（默认粉、返回青、异常红）重排为时序图。
  - 三块屏幕都以 PICO 的 `functional-architecture.json` / `file-tree.json` / `local-sequence.json` 和 `diagramPalette` 绘制，再贴到 3D 显示器平面上。
- **桌面上的代码依赖树**：PICO `PicoDependencyAtlas.kt` 的浏览器移植结果（438 文件、22 模块、81,493 个点）现在种在桌面右端、紧靠开发者的位置，**直接从桌面长出来**——原先的圆形盆栽、盆沿光环、桌面底座和地面尘环都已去掉（地面尘 `kind6` 透明度置 0，树根由桌面遮挡）。桌子右侧也缩短（宽 5.4 → 4.75 m，右缘从 x=2.5 收到 x=1.80），让树更靠近人物；树干落在桌面上、树冠在桌面上方展开，标签写明 `ON DESKTOP`。原来落在地板上的树已经移除。
- **围绕人物的星系星云**：**不再使用实体星球 / 行星环 / 卫星**。六组 PICO 星系簇的局部星云点云被摆成围绕开发者的星云光环；其底层使用从 RepoSpace Web 端 `galaxy-3d-client.js` 复制 / 移植的星点着色器、三层引力壳层算法与赤道全息环着色器，颜色、质量、名称、簇内点云仍来自 PICO `galaxy-3d.json` 与 `PicoGalaxyNebula.kt` 的浏览器移植。**星云与人物重叠的部分**由一套屏幕空间人物遮罩额外降低不透明度（保留约 15%），非重叠区域不变；详见下文。
- **左半边深色底纹 + 渐变**：`.left-pattern` 用双层点阵、45°/135° 细斜纹叠加从左到右的深蓝黑渐变，并通过 mask 从画面左侧向右渐隐；本版进一步加深了深色底纹（最左侧不透明度约 0.985，0.48 处渐隐为 0；点阵 / 斜纹对比度也略提高）。后墙另有一块 3D 深色纹理面板 `left_dark_texture_gradient` 藏在显示器、人物和树后面，不压暗前景主体。
- **镜头入场**（约 4.2 秒）：从房间外侧高处推进，穿过开放切面进入房间，落到人物 / 三联屏 / 桌面 / 依赖树 / 星云同框的 16:9 最终机位。
- **进入后**：可拖拽旋转、滚轮缩放；右下角有「重播镜头」「隐藏标注」按钮；进入前显示加载页。
- **`?still=1`**：跳过镜头动画、隐藏交互控件与提示，用于稳定导出成图。`RepoSpace-DeepSeek-16x9.png` 即由此模式导出。
- 画面是实时 3D：树点云呼吸闪烁、星云星点闪烁、轨道星点与赤道环扫光缓慢转动、星云雾气轻微呼吸、房间尘埃漂移。

## 画面文字

核心词均以中英对照出现在画面上，完整依据见 [KEYWORDS.md](KEYWORDS.md)：

| 中文 | 画面英文 | 位置 |
|---|---|---|
| 空间代码工作台 | SPATIAL CODE WORKSPACE | 左上标题区 |
| 实时代码可视化 | REAL-TIME CODE VISUALIZATION | 左上关键词行 |
| 架构守卫 | ARCHITECTURE GUARD | 左上关键词行 |
| 功能架构 | FUNCTIONAL ARCHITECTURE | 中屏 + 上方 02 标注 |
| 源码目录 | SOURCE TREE | 左屏标题 |
| 局部时序图 | LOCAL SEQUENCE | 右屏标题 |
| 代码依赖树 | CODE DEPENDENCY TREE | 桌面右端直接长出的依赖树 + 01 标注 |
| 星系星云 | GALAXY NEBULA | 人物周围星云 + 顶部 03 标注 |

`空间代码工作台`、`功能架构`、`代码依赖树` 沿用工作区原 `RepoSpace-poster/文案.md`；`实时代码可视化`、`架构守卫` 来自 RepoSpace README 的产品定位；`源码目录`、`局部时序图` 来自 PICO 导航；`星系星云` 来自 PICO 导航「星系星云」与 Web 端「功能-代码混合星云 3D」视图名。上一版的「代码星系 / CODE GALAXY」标注已按本轮“星球改星云”的要求替换为「星系星云 / GALAXY NEBULA」。

## PICO 原始代码怎么用在了核心效果里

先说明边界：PICO 原生端是 Android + Compose + Filament/ECS 的 Kotlin 工程，浏览器不能直接运行它的 APK / Filament 二进制。因此这里做的是：

1. 把 PICO 原生构建器按函数移植到浏览器 JS，并直接消费原始 PICO JSON 数据；
2. 把 RepoSpace Web 端的 PICO 星系 WebGL 效果代码（`galaxy-3d-client.js`）抽取 / 移植到同一场景中；
3. 未修改的 Kotlin、JSON、Web 源码都原样复制在 `reference/` 与 `assets/pico/`。

| 画面核心 | 原始来源 | 本分区实现 | 复用的内容 |
|---|---|---|---|
| **桌面代码依赖树** | PICO `PicoDependencyAtlas.kt`（`DependencyAtlasDecoder`、`DependencyAtlasSceneBuilder`） | [js/pico-atlas.js](js/pico-atlas.js) + `scene.js` 中的桌面树位置 | 完整解码 `dependency-3d-atlas.json`；模块标签消歧、SCC 分层、主干选择、生成树父子关系、树布局、文件 / 函数 / LOC 雾点、树干树皮、分枝粒子、`moduleColor` / `mixColor`；共 **81,493 个点**（438 文件、22 模块、2,390 条导入、17,837 个函数）。为桌面近景调整了点类型权重 / 分枝中线透明度；本版把 `kind6` 地面尘（900 点）透明度置 0，让树直接从桌面长出、不再有底部尘环；其余点位、颜色与数据未改。 |
| **围绕人物的星系星云** | RepoSpace Web `frontends/web/views/galaxy-3d-client.js` + PICO `PicoGalaxyNebula.kt` | [js/pico-web-nebula.js](js/pico-web-nebula.js)（新）+ [js/pico-galaxy.js](js/pico-galaxy.js) | 从 Web 客户端**复制 / 移植** `createPointSourceLayer()` 星点 GLSL（原文件 131–283 行）、`buildGravityField()` 三层引力壳层星尘（原文件 1721–1945 行：xorshift 确定性随机、高斯壳厚、Plummer 采样、重力井吸附、星等幂律）以及 `createEquatorialRingMaterial()` 赤道全息环（原文件 610–661 行：双轨、刻度、扫光）；原封不动的 Web 文件保存在 `reference/picoweb/`。PICO `PicoGalaxyNebula.kt` 的浏览器移植提供六组星系的 **50,955** 个局部星云点、颜色、名称与质量。 |
| **左屏源码目录** | PICO `file-tree.json`（`PlanarDiagrams.kt` 的 `TreeGraphView` 列表语义） | [js/scene.js](js/scene.js) `createTreePanel()` | 33 个节点的根 / 子关系、`label`、`sublabel` 文件计数；画面显示根节点 + 16 个精选目录 / 文件（`modules/code-analysis`、`renderers/*` 展开、`bin/cli` 等）；PICO 四色调色板。 |
| **中屏功能架构** | PICO `PlanarDiagrams.kt`（`ArchitectureGraphView`、`architecturePosition`、`diagramPalette`）+ `functional-architecture.json` | [js/scene.js](js/scene.js) `createArchitecturePanel()` | 5 个节点、12 条连接、原始中英文标题 / 子标签（文件数 / 行数）、PICO 的五点布局坐标（0.50,0.18 / 0.18,0.44 / 0.82,0.44 / 0.30,0.78 / 0.70,0.78）与 PICO 四色调色板；输出为 1600×900 Canvas 纹理。 |
| **右屏局部时序图** | PICO `local-sequence.json`（`PlanarDiagrams.kt` 的 `SequenceGraphView` 消息列表与配色） | [js/scene.js](js/scene.js) `createSequencePanel()` | 9 个参与者、10 条消息及 `from` / `to` / `label` / `variant`；按 PICO 调色板区分默认（粉 `#FF8FB1`）、return / response（青 `#70C6D8`）、error / warning（红 `#FF3B6B`）；输出为 1280×720 Canvas 纹理。 |
| **地面工作台圆盘** | PICO `SharedWorkbenchStage.kt`、`CelesketchWorkbench.kt` | `scene.js` `buildRoom()` | 径向网格与外圈环的半径比例、主 / 次 / 十字网格分层、随半径衰减的顶点色；降低透明度避免抢人物与显示器。 |

### 星系星云的具体组合

`js/pico-web-nebula.js` 把 Web 端星云效果包在开发者周围：

- **中心**：`NEBULA.center = [-0.85, 1.85, -0.25]`，即开发者胸肩位置；Web 的 `R0 = 14` 单位球缩放为 `14 × 0.108 = 1.512 m`。
- **六组 PICO 星云簇**：从 PICO 构建器得到 50,955 个局部点（6 个簇），簇心围绕人物重新布置成上、右上、左中、左下、左下前、右侧的星云环（`NEBULA.corePositions`），每簇同时叠加白热核心光晕与宽幅彩色云气精灵。
- **Web 引力壳层**：9,000 个按 Web `SHELL_LAYERS` 采样的星尘，三层半径 `0.80R / 1.00R / 1.28R`，壳厚 `0.045R / 0.060R / 0.070R`，属于 PICO 星团中心的星尘会被“重力井”吸附；中间壳参与吸附，与 Web 逻辑一致。
- **PICO 结构弧线**：`GalaxyNebulaSceneBuilder` 的 1,161 个结构弧点继续以更亮的尺度挂入，另加 42 颗中继星。
- **轨道环**：两道内圈点状轨道（青色 / 淡紫，带闪烁星点）+ 一条复制自 Web 的赤道全息环（`R0 + 4.6` Web 单位，带宽 `±0.55`，双轨、96 刻度与扫光）。
- **无星球**：上一版的球体 / 行星环 / 卫星创建代码已从 `pico-galaxy.js` 删除，画面中没有实体星球。
- **人物重叠遮罩（DeepSeek 新增层）**：`pico-web-nebula.js` 在全部星云材质（星点 / 星尘 / 结构弧点着色器、核心与云气精灵、两道环面、环上星点、Web 赤道环着色器）中注入同一段屏幕空间函数 `nebulaPersonMask()`。它把开发者身上从头顶到腰腿的一段世界空间胶囊（顶点 `[-0.85,1.62,0.18]` 半径 0.30 m，底点 `[-0.85,0.40,0.18]` 半径 0.45 m）每帧投影成 1920×1080 舞台坐标下的胶囊，胶囊内星云只保留约 15% 亮度，沿半径 48% 的软边平滑回到 100%。镜头入场、拖拽旋转、缩放时遮罩随人物重新投影；胶囊之外的星云、三联屏、树都不受影响。

### 左半边深色底纹

- [index.html](index.html) 的 `.left-pattern`：双层点阵（22px / 44px，透明度 0.25 / 0.12）、135° 与 45° 细斜纹（0.085 / 0.045）、深蓝黑横向渐变；本版从 0% 的 `rgba(0,2,6,0.985)` 经 10% 0.94、19% 0.76、27% 0.48、34% 0.23、41% 0.06，到 48% 处渐隐为 0，再由 `mask-image` 从 30% 到 56% 做第二次渐隐。
- `scene.js` 的 3D 后墙 `left_dark_texture_gradient`：Canvas 生成的点阵 / 斜纹 / 等高线纹理贴在人物、桌子和显示器后方的墙面上，随左右方向渐隐，不压暗前景；本版把底色渐变的左半进一步压深（0% `rgba(0,2,6,0.99)`、45% 0.88、65% 0.56）。

### 组合与新增部分（不是 PICO 原代码）

- 房间、地面、后墙 / 左墙、服务器剪影、顶灯、镜头入场与 OrbitControls 交互。
- 坐在电脑前的开发者、椅子、缩短的低特效深色桌子（4.75 m 宽，右端不再有盆栽）、三联屏外壳 / 支架、键盘、鼠标、杯子、数据平板；树直接长在桌面右端。
- 星云的构图摆放：六簇中心位置、白热核心 / 彩色云气精灵、云气团、两道内圈点状轨道、整体色调与亮度；以及本版新增的人物重叠屏幕空间透明遮罩（不修改星云在人物之外的样子）。
- 三联屏的显示器摆位、标题 / 标注排版、字体、HUD、左侧深色底纹与渐变。

> 说明：`file-tree.json` 的根节点计数为「635 个文件 · 16 个顶层目录」，是 PICO 原始数据附带的全量索引口径；画面左上 / 页脚统计中的「438 文件」来自 `dependency-3d-atlas.json` 与 `galaxy-3d.json` 的源文件口径。两者均为原始数据，未做修改。

### 数据与数量

| 项目 | 数值 | 来源 |
|---|---:|---|
| 源文件 | 438 | PICO `dependency-3d-atlas.json` / `galaxy-3d.json` |
| 模块 | 22 | 同上 |
| 导入记录 | 2,390（1,465 条已解析） | `dependency-3d-atlas.json` |
| 函数 | 17,837 | 同上 |
| 代码依赖树渲染点数 | 81,493（含 900 个 `kind6` 地面尘点，本版透明度 0、不再绘制） | 本分区按 PICO 构建器生成 |
| 星系簇 | 6 | `galaxy-3d.json` |
| 星云渲染点数 | 约 61,158 | 50,955 个 PICO 簇点 + 9,000 个 Web 壳层尘点 + 1,161 个 PICO 结构弧点 + 42 颗中继星 |
| 功能架构组件 / 连接 | 5 / 12 | `functional-architecture.json` |
| 源码目录节点 | 33（画面展示根 + 16 个精选节点） | `file-tree.json` |
| 局部时序参与者 / 消息 | 9 / 10 | `local-sequence.json` |
| 三联屏画布 | 左 1280×720；中 1600×900；右 1280×720 | 由 `scene.js` 绘制 |

## 目录结构

```text
DeepSeek/
├── index.html                       # 16:9 舞台 + UI + 左侧底纹 / 渐变
├── RepoSpace-DeepSeek-16x9.png      # 3840×2160 成图
├── RepoSpace-DeepSeek-16x9-preview.jpg
├── README.md / KEYWORDS.md / PROVENANCE.md / PROVENANCE.sha256
├── capture.mjs / serve.sh
├── js/
│   ├── data.js                      # 从 assets/pico/*.json 原样打包的离线数据（含 localSequence）
│   ├── pico-atlas.js                # PICO 依赖树构建器 JS 移植 + Three 点云 + 细枝中线
│   ├── pico-galaxy.js               # PICO 星系构建器 JS 移植（仅解码 / 局部星云数据）
│   ├── pico-web-nebula.js           # Web 星点着色器 / 引力壳层 / 赤道环 + 六簇星云组合
│   └── scene.js                     # 房间、人物、桌子、三联屏、桌面树、星云、镜头、标注
├── assets/pico/                     # 未修改的 PICO JSON 与上游 README（含 local-sequence.json）
├── reference/
│   ├── pico-source/*.kt             # 未修改的 PICO Kotlin 来源
│   ├── picoweb/galaxy-3d-client.js  # 未修改的 RepoSpace Web 端星系视图源码
│   ├── picoweb/galaxy-3d-client.css
│   ├── RepoSpace-README.md
│   ├── incremental-graph-product.md
│   ├── architecture-and-status.md
│   └── previous-poster-assets-README.md
├── vendor/three/                    # 本地 Three.js r128 + OrbitControls
└── fonts/                           # 本地拉丁字体 woff2
```

## 重新导出成图

依赖本机已有的 Playwright-core 与 Chromium。默认路径写死在 `capture.mjs`，也可通过环境变量覆盖：

```bash
cd /home/ma/Desktop/pico/DeepSeek
node capture.mjs
# Saved .../DeepSeek/RepoSpace-DeepSeek-16x9.png (3840x2160, 16:9)

# 可选：自定义 Playwright-core / Chromium / 输出路径
PLAYWRIGHT_CORE=/path/to/playwright-core/index.mjs \
CHROME_PATH=/path/to/chrome \
node capture.mjs /tmp/my-16x9.png
```

- 导出脚本以 `1920×1080` 视口、`deviceScaleFactor=2`、`?still=1` 打开页面，等待 `window.__REPO_READY__` 后截取，所以像素结果是 3840×2160。
- 截图脚本故意保留与成图同一套分辨率策略；不要用普通 1080p 浏览器直接拖拽截图，否则只会得到 1920×1080。

## 验证记录

- 2026-12-18 用本机 Chromium（1248）+ SwiftShader 无头渲染验证：`?still=1` 页面无 `pageerror`，`window.__REPO_READY__ === true`，成图 3840×2160。
- 交互模式验证：加载页消失 → 约 4.2 秒入场镜头 → 标注淡入 → OrbitControls 启用；「隐藏标注 / 显示标注」「重播镜头」均可点击，重播会重新播放整段入场并恢复标注。拖拽旋转镜头后，人物遮罩随人物重新投影，无着色器错误。
- `file://` 直接打开测试：运行时**零外部网络请求**（无 CDN）。
- 成图是页面实际渲染结果的直接截图，没有在图像软件中拼贴、重绘数据或伪造元素。
- 复制件校验：`sha256sum -c PROVENANCE.sha256` 全部 OK（20 个逐字节相同的复制件）。

## 已知边界

- 这是 **浏览器展示移植**，不是 PICO 原生 APK / Filament 工程的构建产物，也不会替换 PICO 原生客户端的实时数据链路（原项目 `deployment/RepoSpace-main` 不受影响，仍可在 4173/4174 运行）。
- 移植覆盖的是本次画面使用的构建器路径和 Web 端星云视觉路径；PICO 代码中的交互式面板、3DGS、实时 SSE 数据流、AI 飞船等未纳入本分区。
- 参考 `3d_ctos (1).html` 只用于三联屏的几何参考（宽中屏 + 两侧内折）；没有复制其代码或素材。
- 字体：拉丁字体本地打包；中文依赖系统已装的 Noto Sans CJK SC，未打包 CJK 字体以控制体积。
- 画面文字为海报术语排版，`Spatial Code Workspace`、`Architecture Guard` 等为对照文案，不是上游发布的官方英文品牌名。
- 已在 Chromium 上测试；未在 Safari / Firefox 上做完整交互回归。
