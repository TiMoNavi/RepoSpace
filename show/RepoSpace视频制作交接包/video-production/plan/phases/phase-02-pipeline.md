# 阶段 02 · 视频管线

## 目标

把「文案 → 配音 → 时间轴 → 字幕 → 混音 → HyperFrames 合成 → 渲染 → 质检」变成一条可复用、可测试、可回滚的命令链。

## 数据流

```
projects/<slug>/script.md
        │  parse (src/pipeline/script.mjs)
        ▼
TEMP/<slug>/script.json
        │  TTS (src/tts/tts.py via scripts/voice.mjs)
        ▼
projects/<slug>/assets/voice/<lineId>.mp3 + word timings
TEMP/<slug>/tts/*.json
        │  timing (src/pipeline/timing.mjs)
        ▼
projects/<slug>/timing.json  +  captions.srt
        │  compose (src/pipeline/compose.mjs)
        ├─ compositions/captions.html      (字幕子合成)
        ├─ compositions/<scene>.html       (自动补默认场景)
        ├─ assets/audio/mix.mp3            (人声+BGM，ffmpeg)
        ├─ assets/vendor/gsap.min.js
        └─ index.html                      (根合成，场景 hosts + captions host + audio)
        │  render (scripts/render.mjs → node_modules/.bin/hyperframes)
        ▼
output/<slug>/<slug>.mp4 (+ .srt + cover.png + delivery.md)
```

## 模块

| 模块 | 文件 | 责任 |
|---|---|---|
| 文案解析 | `src/pipeline/script.mjs` | 解析 `## 场景id`、段落=配音行、场景标题/编号；校验 slug 唯一、行非空 |
| 时间轴 | `src/pipeline/timing.mjs` | 行时长/场景时长/总时长；字幕分组（字符/词边界）；SRT 输出 |
| 字幕 | `src/pipeline/captions.mjs` | 生成 `captions.html`（HyperFrames 子合成，GSAP 淡入淡出） |
| 合成 | `src/pipeline/compose.mjs` | 生成 `index.html`、调用自动场景生成、复制 vendor/fonts |
| 自动场景 | `src/pipeline/auto-scenes.mjs` + `src/styles/` | 缺省场景 HTML（dark-tech / kinetic / paper） |
| 主题 | `src/pipeline/theme.mjs` | 风格 token、画幅、字体、配色 |
| 混音 | `src/pipeline/audio.mjs` | 人声定位、BGM 淡入淡出/侧链压低、loudnorm |
| 质检 | `src/pipeline/qa.mjs` | HyperFrames check、ffprobe、响度、抽帧、同步检查 |
| TTS | `src/tts/tts.py` + `src/tts/providers/` | edge-tts / openai / recorded；缓存与 word boundary |
| 命令 | `scripts/*.mjs` | 参数解析、日志、退出码 |

## 项目配置（project.json）

```json
{
  "slug": "demo-idea-to-film",
  "title": "把想法放映成视频",
  "language": "zh-CN",
  "aspect": "16:9",
  "fps": 30,
  "style": "mixed",
  "defaultSceneStyle": "dark-tech",
  "voice": { "provider": "edge-tts", "profile": "auto", "tone": "warm", "rate": "+0%", "pitch": "+0Hz" },
  "captions": { "burn": true, "srt": true },
  "bgm": { "mode": "auto", "mood": "calm-tech", "volume": 0.16 },
  "audio": { "leadIn": 0.9, "lineGap": 0.32, "sceneGap": 0.55, "tail": 1.4 },
  "silent": false
}
```

## 验收标准

- `pnpm test` 全绿。
- 给一个只有 script.md 的新项目，`pnpm video:make <slug>` 能出成片且 `video:check --final` 通过。
- 文案/音色变更后重新 voice+compose+render，时长与字幕自动更新。
- 错误（缺配音、缺场景、HyperFrames lint 失败）都有清晰报错与非零退出码，不会静默出片。

## 状态

已完成（2026-12-16）。
