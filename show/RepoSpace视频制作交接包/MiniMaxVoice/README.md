# MiniMax 电台男主播配音

已按你提供的本地工具包部署，使用原包的中国站接口与声音参数。**API Key 尚待填写，未进行真实合成。**

## 声音配置

配置文件 `config/voice-config.json`：模型 `speech-2.8-hd`，音色 `Chinese (Mandarin)_Radio_Host`（电台男主播），语速 `1.0`，MP3、32 kHz、128 kbps、单声道。没有擅自添加其他音高、情绪或音量参数。
这些参数来自原包，当前账号的模型和音色可用性需填入密钥后实测。

## 填写密钥

在本地文本编辑器打开 `.env`，将 MiniMax 中国站 API Key 填到 `MINIMAX_API_KEY=` 后面。
文件管理器按 Ctrl+H 显示隐藏文件。不要把真实密钥发到聊天；此文件权限为 0600。
也可在调用进程设置 MINIMAX_API_KEY 环境变量，优先于本地 .env。

## 调用

```bash
python3 /home/ma/Desktop/MiniMaxVoice/scripts/speak.py --check
python3 /home/ma/Desktop/MiniMaxVoice/scripts/speak.py --file /home/ma/Desktop/MiniMaxVoice/examples/hello.txt
python3 /home/ma/Desktop/MiniMaxVoice/scripts/speak.py --text '欢迎收听今天的节目。'
```

工作区内同样可调用：

```bash
python3 /home/ma/Desktop/pico/minimax-voice/scripts/speak.py --text '欢迎收听今天的节目。'
```

先不联网预览参数可加 `--dry-run`。默认结果保存到桌面工具包 output/ 下的独立目录，stdout 返回 JSON 音频路径。
`--check` 仅检查本地配置，不校验密钥真实性。没有密钥返回 2；其他失败返回 1。

## 文件分类

- `original/`：完整原始工具包备份。
- `vendor/`：原始 API 脚本，未修改。
- `scripts/`：可供其他 AI 调用的配置驱动入口。
- `config/`：与原包参数一致的声音设置。
- `examples/`：原包试听样音和测试文案。
- `output/`：新生成的音频。
- `docs/`：安装及本地验证记录。
- `.env`：本机密钥，不分享。

给其他 AI：请阅读 `/home/ma/Desktop/MiniMaxVoice/AGENTS.md` 并按其调用约定生成语音。
此工具包无需 pip 安装，Python 标准库即可运行；没有额外安装不明来源的 MiniMax 包。
工作区 `minimax-voice` 是符号链接，两处共享同一份配置。迁移到其他电脑时复制真实目录，排除 .env 和 output/，再单独填写密钥。
