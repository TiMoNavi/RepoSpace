# RepoSpace 介绍视频工程

用户确认的原文：视频文案设计.md；实际管线文案：script.md。
配音：MiniMax speech-2.8-hd / Chinese (Mandarin)_Radio_Host / speed 1.0。
管线 provider=recorded 表示导入已经生成的 MiniMax 音频，不是现场录音。
音乐：Quiet Structure，原创、76 BPM、克制电子氛围；assets/bgm/source.json 保存来源。
配音片段缓存已保存，无需再次调用付费接口即可重新出片。

在 /home/ma/Desktop/pico/video-production 运行：
```bash
node scripts/voice.mjs pico
python3 scripts/build-repospace-scenes.py
node scripts/compose.mjs pico
node scripts/check-video.mjs pico
node scripts/render.mjs pico --quality delivery
node scripts/check-video.mjs pico --final
```

真实截图来自当前工作区 poster-assets；图结构来自实际 dependency-3d.json。
空间布局使用可编辑镜头编排，并非从头显录制。素材记录见 assets/SOURCES.md。
字幕为音频段时长结合文本分配，不含逐字语音识别对齐。
Node 和 Python 依赖通过链接复用桌面“视频流制作”的已安装环境；移动项目后需重新配置依赖。
