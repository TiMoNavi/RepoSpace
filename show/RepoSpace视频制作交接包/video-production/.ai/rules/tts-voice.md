# tts-voice.md — 配音 / 音色 / TTS 规则

> 用户问"怎么实现配音"时读 `docs/配音指南.md`；这里是要点与操作边界。

## 1. 工作方式

1. 用户只提供文案 → 写进 `projects/<slug>/script.md`（每个非空行 = 一句）。
2. 项目 `project.json.voice` 决定 provider / 音色。默认 `provider: "edge-tts"`、`profile: "auto"`、`tone: "warm"`。
3. `pnpm video:voice <slug>`：
   - 解析文案 → 调用 `src/tts/tts.py` → 逐行合成到 `assets/voice/<lineId>.mp3`；
   - 同时保存 word boundary（edge-tts）或占位（openai/recorded）；
   - ffprobe 实测时长；ffmpeg 去掉 edge-tts 尾部多余静音（保留最后 word end + 0.25s）；
   - 生成 `timing.json`（场景/行/字幕时间）与 `captions.srt`；缓存清单 `assets/voice/manifest.json`。
4. 之后 `compose` 会把每句按绝对开始时间摆到时间线上，混入 BGM。

## 2. 自动选音色

规则实现在 `src/pipeline/voices.mjs` + `src/tts/voices.json`。

- 明确写 `voice.profile`（如 `warm-female`）→ 用该音色；`auto` → 按 `voice.tone` 从 `tones` 表映射；`tone` 也未知 → 用语言默认 `defaults[lang]`。
- 语言取 `project.language` 前缀（zh / en）。
- 当前预设（label 见 voices.json）：

| profile | 气质 | edge-tts 中文 | edge-tts 英文 | openai |
|---|---|---|---|---|
| `warm-female` | 温暖女声（默认） | zh-CN-XiaoxiaoNeural | en-US-AvaNeural | nova |
| `lively-female` | 活泼女声 | zh-CN-XiaoyiNeural | en-US-EmmaNeural | shimmer |
| `calm-male` | 沉稳男声 | zh-CN-YunxiNeural | en-US-AndrewNeural | onyx |
| `news-male` | 播报男声 | zh-CN-YunyangNeural | en-US-ChristopherNeural | echo |
| `documentary-male` | 纪录片男声 | zh-CN-YunjianNeural | en-US-BrianNeural | fable |

- `tone` 可用：`warm` / `explainer` / `friendly` → warm-female；`lively` / `fun` → lively-female；`calm` / `rational` / `technical` → calm-male；`news` / `professional` → news-male；`documentary` / `story` → documentary-male。
- 也可把 `voice.profile` 直接写成上面的 profile 名。不要编造不存在的音色/voice 名；新增音色要同步改 `voices.json`、本文档、`docs/配音指南.md` 和测试。

## 3. Provider

| provider | 需要 | 说明 |
|---|---|---|
| `edge-tts`（默认） | 联网（首次合成） | 免费，中文自然，有 word boundary；微软在线服务，**文案会发送给微软**，敏感内容改用 recorded |
| `openai` | `OPENAI_API_KEY`；可选 `OPENAI_BASE_URL`、`OPENAI_TTS_MODEL`（默认 `gpt-4o-mini-tts`） | OpenAI 兼容 `/audio/speech`；无 word boundary，字幕按比例分配时间；`voice.rate` 转为 speed（pitch 被忽略）；缺 key 直接报错 |
| `recorded` | 自己录音 | 放在 `assets/voice/raw/<lineId>.{wav,mp3,m4a,flac,ogg,opus,aac}`；按行替换对应音频；无 word boundary，字幕按比例分配。录音时长就是时间轴时钟 |

- 命令行覆盖会写回 `project.json`：`--provider`、`--profile`、`--tone`、`--rate`、`--pitch`（保证下次复现一致）。
- 语速/音高格式：`rate: "+5%"`（-50%～+100% 较安全）、`pitch: "+0Hz"`（如 `-2Hz`、`+3Hz`）。改动后需重新 `video:voice`。
- 缓存：文本+provider+voiceName+rate+pitch+model 的 hash 一致且文件存在就复用；`--fresh` 强制重合成。删除 `assets/voice/<id>.mp3` 或 manifest 会触发重合成。旧行被删后其缓存会清理。
- 配音失败（网络、配额、无 key、找不到录音）：voice 命令非零退出，并保留明确错误；**绝不能**用静音或估算时长继续。修好后重跑 `video:voice`。
- 隐私：脚本里不要放密钥/隐私数据到会发往在线 TTS 的文案里；`.env` 不入库。

## 4. 时间与字幕约束

- `timing.json` 是生成物，不要手改；改 `script.md`、`audio.*`（节奏）、`voice.*`、`captions.maxWidth`、`aspect`、`fps`、`language` 后必须重跑 `video:voice`。
- compose 会校验 timing 与当前 script hash / voice 配置 / maxWidth 一致，否则报错要求重跑 voice。
- 字幕分组宽默认 14 个全角字；竖屏也可用 14（约 14×54px 宽，预留安全区）。组间不重叠、在所属台词窗口内。
- 图片/字幕里不要重复整段语音文本以外的杜撰内容；keyword 与台词不一致时以台词为准。
- 配音时长是成片时长的决定因素：改一句文案 = 改整条时间轴；改完要重新编译所有场景并检查（尤其手写场景里的固定时间动画）。

## 5. 扩展 provider（做之前先看 `src/tts/tts.py`）

1. 在 `tts.py` 加 `synth_<provider>`（返回 audio 文件、duration、words 可空），支持 word boundary 最好。
2. 在 `process()` 加分支；provider 白名单 `("edge-tts","openai","recorded")`。
3. 在 `voices.json.env` 和 `.env.example` 添加环境变量；`src/pipeline/voices.mjs` 不直接读密钥。
4. 在 `docs/配音指南.md` 记录用法与成本/隐私；加测试（至少 `voices`/`timing`；`tts.py` 可加 Python 单测）。
5. 更新本文档与 `docs/许可与来源.md`（如涉及第三方服务）。
