# MiniMax 电台男主播配音工具包

使用 scripts/speak.py，Python 3.9+，无需第三方包。读取 config/voice-config.json 了解声音设置。
默认模型 speech-2.8-hd，音色 Chinese (Mandarin)_Radio_Host，语速 1.0；MP3 / 32000 Hz / 128000 bps / 单声道。

- 检查：`python3 /home/ma/Desktop/MiniMaxVoice/scripts/speak.py --check`。
- 合成：`python3 /home/ma/Desktop/MiniMaxVoice/scripts/speak.py --text "待朗读的文本"`。
- 文件：`--file /绝对路径/旁白.txt`；标准输入：`--stdin`；预览：`--dry-run`。
- stdout 为 JSON。仅 ok=true 且 audio_file 存在时可报告合成成功；--check 和 --dry-run 不代表线上成功。
- 缺少密钥时提醒用户在本地填写 .env，不读取、输出、索要真实密钥。退出码 2 表示缺少密钥。
- 输出默认位于 output/speech_*/speech_1.mp3，也可指定 --out /绝对路径/新文件.mp3，禁止覆盖。
- 不自动提交用户未授权的合成请求。单次最多 9999 字符，不自动拆分长文本或重试付费请求。
- examples/试听样音-电台男主播.mp3 来自用户原包，不是本次调用生成的结果。
- 工作区 /home/ma/Desktop/pico/minimax-voice 是桌面工具包的链接；修改其中配置等同修改桌面配置。
- 本工具包仅用于按需语音合成，不会自动读取或朗读主聊天。
