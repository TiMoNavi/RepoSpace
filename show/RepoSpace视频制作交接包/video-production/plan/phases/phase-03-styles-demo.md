# 阶段 03 · 风格与样片

## 目标

落地「动画风格可选」，并用一个真实样片验证整条链路：

- 自动风格至少 3 个：`dark-tech`（暗色科技数据风）、`kinetic`（动态排版）、`paper`（纸质编辑风）。
- `anatomy-iso`（Anatomy 等距技术插画）用于机制/原理类画面：AI 读 Anatomy skill，构建期用 kit 生成 SVG，GSAP 驱动时间轴。
- 样片主题：**「把想法放映成视频」**（自指：介绍这个工作流本身）。60 秒左右，16:9，中文配音 + 字幕 + BGM，混合风格：
  - 开场：动态大字 + 一张纸/一句话的动画；
  - 机制：Anatomy 等距「知识放映机/视频工坊」；
  - 数据：60s / 30fps / 1800 帧 / 1920×1080 / 音轨 3 条等真实数字；
  - 收尾：把「文案 → 配音 → 画面 → 成片」四步压成一个节奏收束。

## 风格定义（写入 `.ai/rules/styles.md` 与 `src/styles/`）

| id | 气质 | 适用 | 自动场景生成 |
|---|---|---|---|
| `dark-tech` | 深色、网格/粒子、发光强调、数据感 | 数据、成果展示、技术讲解 | 支持 |
| `kinetic` | 大字、撞色、节奏快、排版驱动 | 观点、金句、开场/收尾 | 支持 |
| `paper` | 暖白、衬线标题、留白、编辑感 | 知识、叙事、教程 | 支持 |
| `anatomy-iso` | 等距机械/仪器插画、四色阴影、精密细节 | 原理、机制、系统结构 | 需 AI 构建（引导） |
| `mixed` | 逐场景指定（默认 dark-tech，指定场景可 anatomy-iso） | 综合型样片 | 按场景配置 |

## 交付物

- `src/styles/` 主题与生成器；`docs/风格指南.md`。
- 示例项目 `projects/demo-idea-to-film/`：brief、script、storyboard、project.json、场景文件。
- `output/demo-idea-to-film/`：mp4、srt、cover.png、delivery.md（不提交 git）。
- 一个 Anatomy 等距场景落地（含构建脚本，或直接在 `compositions/` 里嵌入由 kit 生成的 SVG）。
- 抽帧截图检查记录（work-log 记录关键帧结论）。

## 验收标准

- 样片 55–70 秒，画面无明显穿帮/文字截断，配音自然，字幕与口播同步。
- 自动风格切换只需改 `project.json.style` / 同场景 `style`，重跑 `video:compose` 即可出对应版本。
- Anatomy 场景满足 HyperFrames seekable 契约；`hyperframes check` 0 error。

## 状态

已完成（2026-12-16）。
