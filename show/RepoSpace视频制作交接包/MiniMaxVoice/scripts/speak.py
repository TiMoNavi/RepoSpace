#!/usr/bin/env python3
"""MiniMax voice toolkit; stdout JSON, config-driven, Python stdlib only."""
import argparse
import importlib.util
import json
import os
from pathlib import Path
import sys
import tempfile
from http.client import HTTPException

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("minimax_vendor", ROOT / "vendor/minimax_tts.py")
vendor = importlib.util.module_from_spec(spec)
spec.loader.exec_module(vendor)


def emit(value):
    print(json.dumps(value, ensure_ascii=False))


def load_key():
    # Keep credentials local to this kit, independent of the caller's directory.
    key = os.environ.get("MINIMAX_API_KEY", "").strip()
    if not key and (ROOT / ".env").is_file():
        for line in (ROOT / ".env").read_text(encoding="utf-8-sig").splitlines():
            if line.strip().startswith("#") or "=" not in line:
                continue
            name, value = line.split("=", 1)
            if name.strip() == "MINIMAX_API_KEY":
                key = value.strip().strip('"').strip("'")
    if key in ("your-key-here", "sk-your-key-here", "你的 MiniMax API Key"):
        key = ""
    if key and (not key.isascii() or not key.isprintable() or " " in key):
        raise ValueError("密钥格式无效，请在本地重新填写 .env。")
    if key:
        os.environ["MINIMAX_API_KEY"] = key
    return bool(key)


def settings():
    config = json.loads((ROOT / "config/voice-config.json").read_text(encoding="utf-8-sig"))
    if config["api_endpoint"] != "https://api.minimax.cn/v1/t2a_v2":
        raise ValueError("此工具包仅支持配置中的 MiniMax 中国站接口。")
    if config["api_key_environment_variable"] != "MINIMAX_API_KEY":
        raise ValueError("密钥环境变量必须是 MINIMAX_API_KEY。")
    if not isinstance(config["voice_id"], str) or not config["voice_id"].strip():
        raise ValueError("voice_id 不能为空。")
    if config["model"] not in ("speech-2.8-hd", "speech-2.8-turbo"):
        raise ValueError("模型必须是工具包支持的 speech-2.8-hd 或 speech-2.8-turbo。")
    if not isinstance(config["speed"], (int, float)) or not 0.5 <= config["speed"] <= 2:
        raise ValueError("语速必须介于 0.5 和 2。")
    audio = config["audio"]
    if audio["format"] != "mp3":
        raise ValueError("此工具包只支持 MP3 输出。")
    for name in ("sample_rate", "bitrate", "channels"):
        if type(audio[name]) is not int or audio[name] <= 0:
            raise ValueError("音频参数必须是正整数：" + name)
    return config


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    src = parser.add_mutually_exclusive_group()
    src.add_argument("--text")
    src.add_argument("--file", type=Path)
    src.add_argument("--stdin", action="store_true")
    parser.add_argument("--check", action="store_true", help="Offline configuration check; not server verification")
    parser.add_argument("--dry-run", action="store_true", help="Print request without sending")
    parser.add_argument("--out", type=Path, help="New .mp3 file; existing paths are never overwritten")
    args = parser.parse_args()
    config = settings()
    key_present = load_key()
    if args.check:
        emit({"ok": key_present, "installed": True, "credential_status": "set" if key_present else "not-set",
              "server_verified": False, "config": config, "root": str(ROOT)})
        return 0 if key_present else 2
    text = args.file.read_text(encoding="utf-8-sig") if args.file else (sys.stdin.read() if args.stdin else args.text)
    if not text or not text.strip() or len(text) >= 10000:
        raise ValueError("请输入非空文本，单次最多 9999 个字符。")
    audio = config["audio"]
    payload = {
        "model": config["model"], "text": text, "stream": False, "output_format": "hex",
        "voice_setting": {"voice_id": config["voice_id"], "speed": config["speed"]},
        "audio_setting": {"format": audio["format"], "sample_rate": audio["sample_rate"],
                          "bitrate": audio["bitrate"], "channel": audio["channels"]}}
    if args.dry_run:
        emit({"ok": True, "dry_run": True, "endpoint": config["api_endpoint"], "request": payload})
        return 0
    if not key_present:
        emit({"ok": False, "error": "missing_api_key", "hint": "请在本地填写 " + str(ROOT / ".env")})
        return 2
    if args.out:
        out = args.out.expanduser().absolute()
        if out.suffix.lower() != ".mp3":
            raise ValueError("输出文件必须以 .mp3 结尾。")
        if os.path.lexists(out):
            raise ValueError("输出路径已存在，请选择新文件名。")
        out.parent.mkdir(parents=True, exist_ok=True)
    else:
        (ROOT / "output").mkdir(exist_ok=True)
        job = Path(tempfile.mkdtemp(prefix="speech_", dir=ROOT / "output"))
        out = job / "speech_1.mp3"
    # Reserve output before sending a potentially billable request.
    with out.open("xb") as target:
        try:
            result = vendor.post("t2a_v2", payload)
            data = vendor.mp3_bytes(result)
            target.write(data)
        except BaseException:
            out.unlink(missing_ok=True)
            raise
    emit({"ok": True, "audio_file": str(out), "bytes": len(data), "model": config["model"],
          "voice_id": config["voice_id"], "speed": config["speed"], "audio": audio})
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ValueError, KeyError, TypeError, OSError, HTTPException, EOFError) as exc:
        message = str(exc)
        key = os.environ.get("MINIMAX_API_KEY")
        if key:
            message = message.replace(key, "[REDACTED]")
        emit({"ok": False, "error": type(exc).__name__, "detail": message})
        sys.exit(1)
