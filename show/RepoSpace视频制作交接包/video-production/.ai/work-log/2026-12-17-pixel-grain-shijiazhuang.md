# 2026-12-17 · 像素颗粒风格与《河北 · 石家庄》纪录片

## 用户需求

上一支 hebei 视频“很多内容和画面对不上”。本次要求：
- 做一支**河北石家庄纪录片**；
- 配音用**男声，音色厚重一些**；
- 画面用**代码生成的像素颗粒风格**，且要与石家庄相关；
- 文案由 AI 写，不要太多；视频时长约 **1 分钟**；基调“娓娓道来”；**不要字幕**；用现有框架完成。

## 方案与实现

### 新自动风格 `pixel-grain`
- 新增 `src/styles/pixel-grain.mjs`（约 850 行）。全部画面由代码生成，无外部图片：
  - 160×90 像素网格（12px 方块，1920×1080）+ 有序抖动（Bayer 4×4）渐变天空/水面；
  - 五种题材生成器，按场景 `关键词`（及标题/id）选择：
    - `train` 正太/京汉铁路、蒸汽机车、铁轨、电线杆、麦田与远山；
    - `bridge` 赵州桥：浅拱、桥肩四个小拱、石砌纹理、河面碎光与月影；
    - `zhengding` 正定古城墙、城楼、古塔、殿宇、灯笼/窗格、薄雾；
    - `xibaipo` 太行山坳、土屋、电报杆与电线、闪烁信号灯；
    - `river` 滹沱河落日、斜拉桥/天际线、燕子、骑行、芦苇、水面反光。
  - GSAP 动效（全部 fromTo/有限 repeat）：火车缓慢驶过、烟团升起、桥体浮入、第二句台词时肩拱亮边、灯火随台词亮起、信号灯闪烁、薄雾/水面/飞鸟/骑行者漂移；章节标签加一个 0.5s 方波光标；三段颗粒层闪烁；除最后一场外淡出黑场。标题与章节号只在左上角显示（不是字幕，不显示关键词芯片）。
  - 注册：`project.mjs` SCENE_STYLES、`theme.mjs` 主题、`audio.mjs` styleMoodHints（→ quiet-paper）、`styles/index.mjs` 构建器与信息。`new-video`、storyboard 模板与文档同步。
- 音频/字幕开关：`captions.burn=false`、`captions.srt=false`；`check-video` 与 `deliver` 在字幕关闭时显示“字幕未启用 / 不输出 SRT”。修复 `loadProject` 返回 `{ project, paths }` 的解构错误。

### 新项目 `projects/shijiazhuang-pixel/`
- 5 场景 11 句；项目标题“河北 · 石家庄”；`style: pixel-grain`、`defaultSceneStyle: pixel-grain`、16:9、30fps。
- 配音：`edge-tts` / `documentary-male`（`zh-CN-YunjianNeural`）/ rate −4% / pitch −4Hz（更慢更低沉）。
- 节奏：`leadIn 0.85 / sceneLead 0.4 / sceneGap 0.5 / lineGap 0.28 / tail 1.5`，成片 **60.27s（时间轴）/ 60.300s（封装实测）**。
- BGM：`Quiet Paper`（原创合成曲库，自动 mood 命中，人声下 0.14）。
- 封面：`cover.at = 22.5`（赵州桥场景，肩拱高亮、月光、水面）。
- 文案（11 句）：
  - s1-rail：石家庄，是一座被火车叫醒的城市。/ 一百多年前，正太铁路与京汉铁路在这里相遇，村庄慢慢长成了省会。
  - s2-bridge：往南到赵县，河面上卧着一座一千四百多年的石桥。/ 李春把桥拱压扁，又在肩上开了四个小拱，让洪水有路可走。/ 桥还在，石头有了耐心。
  - s3-zhengding：再往北，是正定古城。/ 城墙、隆兴寺、千手观音，把北方的古建智慧，藏进一座小城。/ 历史不喧哗，只是一层一层地站着。
  - s4-xibaipo：太行山坳里的西柏坡，土屋里的电报声，曾写下新中国的序章。
  - s5-hutuo：今天的滹沱河，又有了水，有了燕子，也有了沿河骑行的人。/ 石家庄不张扬，它把山河与岁月，安静地穿在身上。
- 事实口径：赵州桥（隋，李春，敞肩四小拱，1400 余年）、“火车拉来的城市”、正定古城/隆兴寺、西柏坡、滹沱河生态回归均为通行表述；口播避免生僻字“洨”（画面/关键词保留“洨河”）。

## 调试记录

1. **Runtime ReferenceError**：烟团 tween 模板里 `x: 20 + index * 3` 的 `index` 未插值 → 生成脚本中残留裸 `index`。改为 `${20 + index * 3}` 等；并把第二段 tween 起点从 +1.6 调到 +1.7，消除 5 个 `overlapping_gsap_tweens` warning。
2. **dead_stretch 5 条**（每场一次，SVG 像素运动未被 keepsMoving 识别）：在章节标签后加一个 0.5s 方波闪烁的像素光标（`pg-cursor`），check 变为 **0 error / 0 warning**；该光标同时是视觉语言的一部分。
3. **水面反光太亮/太杂**：glintGrid 暖色/亮色比例下调（glint 16%、glintDim 72%、暗米色 12%），数量 150→120（桥）/170→135（河）。
4. **骑行者被底边裁切**：外移 y 从 81 行改到 78 行，落回河岸骑行道。
5. **飞鸟叠在标题上**：鸟群本来计算了 `birdLeft/birdTop` 但没加外层 translate；已包上 `translate(82*CELL, 20*CELL)`，飞鸟出现在右侧落日天空。
6. **check-video 崩溃**：`loadProject` 返回对象；改为 `const { project } = loadProject(slug)`。
7. **无字幕时的交付说明**：之前固定输出“27 条字幕已核对”，与“无字幕”矛盾；改为按 `captions.burn/srt` 条件输出“字幕关闭，画面无字幕、不输出 SRT”。（内部仍保留字幕草稿用于时间轴/同步校验，但不烘进画面、不导出。）
8. 视觉抽帧（10 张）人工查看两轮：确认 5 场图案与口播对应、标题不被遮挡、桥拱高亮/灯火/信号灯/飞鸟/骑行均在；9:16 与 1:1 未作为本次验收范围（pixel-grain 目前主要按 16:9 构图，文档已注明）。

## 最终验证（真实数字）

- `pnpm video:make shijiazhuang-pixel` 通过；`pnpm video:check shijiazhuang-pixel --final` 通过。
- HyperFrames check：**errors 0 / warnings 0**。
- 成片：`output/shijiazhuang-pixel/shijiazhuang-pixel.mp4`，1920×1080、30fps、H.264/AAC、**60.300s**、**78.84 MB**；无 SRT、无字幕轨。
- 响度：Integrated **−16.7 LUFS**，LRA 3.5 LU，True Peak **−2.0 dBFS**；11 句配音、内部 27 条字幕草稿与时间轴同步校验通过。
- 抽帧：10 张（`TEMP/shijiazhuang-pixel/qa/snapshots`）+ 成片 10 张（`TEMP/shijiazhuang-pixel/qa/frames`）；联系表复制到 `docs/assets/pixel-shijiazhuang-contact-sheet.jpg`、封面复制到 `docs/assets/pixel-shijiazhuang-cover.jpg`。
- `pnpm test`：**34 项全部通过**（新增 pixel-grain 题材选择测试；通用风格测试自动覆盖新风格）。
- 交付包：`output/shijiazhuang-pixel/{shijiazhuang-pixel.mp4,cover.png,delivery.md}`。

## 备注 / 未做

- 没有给这段视频做真实 BGM 卡点；当前仍是旁白驱动时间轴（BGM 为氛围背景，自动压低）。
- pixel-grain 只做了 16:9 实渲验收；9:16/1:1 是裁切+标题重排，未实渲验收。
- 用户之前的 `projects/hebei` 项目保持上一轮修复后的状态（s2-bridge 用 dark-tech 自动风格，未做赵州桥 Anatomy 自定义场景）。
- 78.84 MB 偏大，是颗粒/像素细节在 delivery 画质下的正常结果；如需更小文件可降低渲染质量或减少颗粒，本次未改。

## 后续可选

- 需要“无任何画面文字”时，可在 pixel-grain 增加配置隐藏章节号/标题。
- 更厚重的男声：改 `voice.pitch` 到 −6~−8Hz 或换 `news-male`，再 `video:voice` + 渲染（约 2 分钟）。
- 让 hebei 的 s2-bridge 真正出现 Anatomy 赵州桥场景（需手写/构建场景）。
- BGM 卡点模式（先做节拍检测，再让场景切点对齐拍点），尚未实现。
