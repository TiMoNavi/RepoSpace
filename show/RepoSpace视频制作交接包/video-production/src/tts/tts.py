#!/usr/bin/env python3
"""Synthesise narration lines for a video project.

Invoked by scripts/voice.mjs (Node). Reads a request JSON, writes audio files
into the project's assets/voice directory, updates the manifest, and writes a
result JSON with measured durations and word timings.

Providers:
  edge-tts  free online Microsoft voices, word boundaries    (default)
  openai    OpenAI-compatible /audio/speech                  (optional key)
  recorded  pre-recorded assets/voice/raw/<lineId>.*         (no key)

All durations are measured with ffprobe; nothing is estimated here.
"""
from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

RAW_EXTENSIONS = (".wav", ".mp3", ".m4a", ".flac", ".ogg", ".opus", ".aac")
MANIFEST_NAME = "manifest.json"
MANIFEST_VERSION = 1


def log(message: str) -> None:
    print(message, file=sys.stderr, flush=True)


def emit_error(message: str) -> None:
    print(f"ERROR: {message}", file=sys.stderr, flush=True)


def run_ffmpeg(ffmpeg: str, args: list[str]) -> None:
    proc = subprocess.run(
        [ffmpeg, "-hide_banner", "-loglevel", "error", "-y", *args],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"ffmpeg 失败：{proc.stderr.strip()[:800]}")


def probe_duration(ffprobe: str, path: Path) -> float:
    proc = subprocess.run(
        [
            ffprobe,
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=nw=1:nk=1",
            str(path),
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"ffprobe 读取时长失败：{path}: {proc.stderr.strip()[:400]}")
    try:
        return float(proc.stdout.strip())
    except ValueError as exc:
        raise RuntimeError(f"ffprobe 返回了无法解析的时长：{proc.stdout!r}") from exc


def audio_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def cache_hash(provider: str, voice: dict, text: str, raw_hash: str | None = None) -> str:
    payload = {
        "provider": provider,
        "voiceName": voice.get("voiceName"),
        "rate": voice.get("rate"),
        "pitch": voice.get("pitch"),
        "model": voice.get("model"),
        "text": text,
        "raw": raw_hash,
    }
    blob = json.dumps(payload, ensure_ascii=False, sort_keys=True)
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()


async def synth_edge_tts(text: str, out_path: Path, voice: dict, ffmpeg: str, ffprobe: str) -> tuple[float, list[dict]]:
    import edge_tts

    attempts = 2
    last_error: Exception | None = None
    for attempt in range(1, attempts + 1):
        try:
            communicate = edge_tts.Communicate(
                text,
                voice["voiceName"],
                rate=voice.get("rate") or "+0%",
                pitch=voice.get("pitch") or "+0Hz",
                boundary="WordBoundary",
            )
            audio = bytearray()
            words: list[dict] = []
            async for chunk in communicate.stream():
                if chunk["type"] == "audio":
                    audio.extend(chunk["data"])
                elif chunk["type"] == "WordBoundary":
                    words.append(
                        {
                            "text": chunk["text"],
                            "start": round(chunk["offset"] / 1e7, 3),
                            "end": round((chunk["offset"] + chunk["duration"]) / 1e7, 3),
                        }
                    )
            if not audio:
                raise RuntimeError("edge-tts 没有返回音频数据")
            out_path.write_bytes(bytes(audio))
            duration = probe_duration(ffprobe, out_path)

            if words:
                speech_end = max(w["end"] for w in words)
                target = round(speech_end + 0.25, 3)
                if duration - target > 0.08:
                    tmp_path = out_path.with_name(f".{out_path.stem}.trim.mp3")
                    run_ffmpeg(
                        ffmpeg,
                        ["-i", str(out_path), "-t", f"{target:.3f}", "-c:a", "libmp3lame", "-b:a", "64k", str(tmp_path)],
                    )
                    os.replace(tmp_path, out_path)
                    duration = probe_duration(ffprobe, out_path)
                for word in words:
                    word["start"] = min(max(word["start"], 0.0), duration)
                    word["end"] = min(max(word["end"], word["start"]), duration)
            return round(duration, 3), words
        except Exception as exc:  # noqa: BLE001 - network errors vary
            last_error = exc
            if attempt < attempts:
                await asyncio.sleep(1.5 * attempt)
    raise RuntimeError(f"edge-tts 合成失败（已重试 {attempts} 次）：{last_error}")


def synth_openai(text: str, out_path: Path, voice: dict, ffmpeg: str, ffprobe: str) -> tuple[float, list[dict]]:
    import urllib.error
    import urllib.request

    api_key = os.environ.get("OPENAI_API_KEY")
    if not api_key:
        raise RuntimeError("provider=openai 需要环境变量 OPENAI_API_KEY（见 .env.example）")
    base = (os.environ.get("OPENAI_BASE_URL") or "https://api.openai.com/v1").rstrip("/")
    model = voice.get("model") or os.environ.get("OPENAI_TTS_MODEL") or "gpt-4o-mini-tts"
    rate_text = (voice.get("rate") or "+0%").strip()
    try:
        speed = 1.0 + int(rate_text.rstrip("%")) / 100.0
    except ValueError:
        speed = 1.0
    if not 0.25 <= speed <= 4.0:
        speed = 1.0
    payload = {
        "model": model,
        "input": text,
        "voice": voice.get("voiceName") or "nova",
        "response_format": "mp3",
        "speed": round(speed, 3),
    }
    request = urllib.request.Request(
        f"{base}/audio/speech",
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    last_error: Exception | None = None
    for attempt in range(1, 3):
        try:
            with urllib.request.urlopen(request, timeout=120) as response:
                data = response.read()
            if not data:
                raise RuntimeError("TTS 服务返回空音频")
            out_path.write_bytes(data)
            duration = probe_duration(ffprobe, out_path)
            return round(duration, 3), []
        except Exception as exc:  # noqa: BLE001
            last_error = exc
    raise RuntimeError(f"OpenAI 兼容 TTS 失败：{last_error}")


def find_raw_audio(project_dir: Path, line_id: str) -> Path | None:
    raw_dir = project_dir / "assets" / "voice" / "raw"
    for extension in RAW_EXTENSIONS:
        candidate = raw_dir / f"{line_id}{extension}"
        if candidate.is_file():
            return candidate
    return None


def synth_recorded(text: str, line_id: str, out_path: Path, project_dir: Path, ffmpeg: str, ffprobe: str) -> tuple[float, list[dict], str]:
    raw = find_raw_audio(project_dir, line_id)
    if raw is None:
        raise RuntimeError(
            f"provider=recorded 找不到自录音频：assets/voice/raw/{line_id}.{{wav,mp3,m4a,flac,ogg,opus,aac}}"
        )
    raw_hash = audio_sha256(raw)
    if raw.suffix.lower() == ".mp3":
        shutil.copyfile(raw, out_path)
    else:
        run_ffmpeg(ffmpeg, ["-i", str(raw), "-vn", "-ar", "48000", "-ac", "2", "-c:a", "libmp3lame", "-b:a", "160k", str(out_path)])
    duration = probe_duration(ffprobe, out_path)
    return round(duration, 3), [], raw_hash


def load_manifest(path: Path) -> dict:
    if not path.is_file():
        return {"version": MANIFEST_VERSION, "lines": {}}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        log(f"manifest 损坏，重新开始：{path}")
        return {"version": MANIFEST_VERSION, "lines": {}}
    if not isinstance(data.get("lines"), dict):
        data["lines"] = {}
    data["version"] = MANIFEST_VERSION
    return data


def atomic_write_json(path: Path, payload: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=str(path.parent), prefix=f".{path.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(payload, handle, ensure_ascii=False, indent=2, sort_keys=False)
            handle.write("\n")
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


async def main_async(args: argparse.Namespace) -> int:
    request_path = Path(args.request).resolve()
    out_path = Path(args.out).resolve()
    request = json.loads(request_path.read_text(encoding="utf-8"))

    provider = request.get("voice", {}).get("provider") or "edge-tts"
    voice_cfg = dict(request.get("voice", {}))
    fresh = bool(args.fresh or request.get("fresh"))
    ffmpeg = request.get("ffmpeg") or "ffmpeg"
    ffprobe = request.get("ffprobe") or "ffprobe"
    project_dir = Path(request.get("projectDir") or ".").resolve()
    voice_dir = Path(request.get("voiceDir") or "assets/voice")
    if not voice_dir.is_absolute():
        voice_dir = project_dir / voice_dir
    voice_dir.mkdir(parents=True, exist_ok=True)

    lines = request.get("lines") or []
    if not lines:
        emit_error("TTS 请求里没有台词行（lines 为空）")
        return 1
    seen: set[str] = set()
    for line in lines:
        line_id = line.get("id")
        if not line_id or not isinstance(line_id, str):
            emit_error("每行台词都需要一个字符串 id")
            return 1
        if line_id in seen:
            emit_error(f"台词 id 重复：{line_id}")
            return 1
        seen.add(line_id)
        if not isinstance(line.get("text"), str) or not line["text"].strip():
            emit_error(f"台词 {line_id} 没有文本")
            return 1

    manifest_path = voice_dir / MANIFEST_NAME
    manifest = load_manifest(manifest_path)
    entries: dict = manifest["lines"]

    concurrency = max(1, int(args.concurrency or 3))
    semaphore = asyncio.Semaphore(concurrency)
    results: dict[str, dict] = {}
    errors: list[str] = []

    if provider not in ("edge-tts", "openai", "recorded"):
        emit_error(f"不支持的 TTS provider：{provider}（可选 edge-tts / openai / recorded）")
        return 1

    async def process(line: dict) -> None:
        line_id = line["id"]
        text = line["text"].strip()
        out_file = voice_dir / f"{line_id}.mp3"
        raw_hash = None
        raw_path = None
        if provider == "recorded":
            raw_path = find_raw_audio(project_dir, line_id)
            if raw_path is None:
                raise RuntimeError(
                    f"找不到自录音频：assets/voice/raw/{line_id}.{{wav,mp3,m4a,flac,ogg,opus,aac}}"
                )
            raw_hash = audio_sha256(raw_path)
        digest = cache_hash(provider, voice_cfg, text, raw_hash)
        cached = entries.get(line_id)
        reusable = (
            not fresh
            and isinstance(cached, dict)
            and cached.get("hash") == digest
            and cached.get("provider") == provider
            and cached.get("file") == f"assets/voice/{line_id}.mp3"
            and out_file.is_file()
            and isinstance(cached.get("duration"), (int, float))
            and cached["duration"] > 0
        )
        if reusable:
            results[line_id] = {**cached, "text": text, "cached": True}
            log(f"  = {line_id} 使用缓存（{cached['duration']:.2f}s）")
            return

        log(f"  + {line_id} 合成中… {text[:28]}")
        async with semaphore:
            try:
                if provider == "edge-tts":
                    duration, words = await synth_edge_tts(text, out_file, voice_cfg, ffmpeg, ffprobe)
                    raw_hash_out = None
                elif provider == "openai":
                    duration, words = await asyncio.to_thread(synth_openai, text, out_file, voice_cfg, ffmpeg, ffprobe)
                    raw_hash_out = None
                else:
                    duration, words, raw_hash_out = await asyncio.to_thread(
                        synth_recorded, text, line_id, out_file, project_dir, ffmpeg, ffprobe
                    )
                if duration <= 0:
                    raise RuntimeError("合成音频时长无效")
                entry = {
                    "id": line_id,
                    "text": text,
                    "file": f"assets/voice/{line_id}.mp3",
                    "hash": digest,
                    "provider": provider,
                    "voiceName": voice_cfg.get("voiceName"),
                    "rate": voice_cfg.get("rate"),
                    "pitch": voice_cfg.get("pitch"),
                    "model": voice_cfg.get("model"),
                    "rawHash": raw_hash_out,
                    "duration": duration,
                    "words": words,
                }
                results[line_id] = {**entry, "cached": False}
                entries[line_id] = entry
                log(f"    ✓ {line_id} {duration:.2f}s，{len(words)} 个词边界")
            except Exception as exc:  # noqa: BLE001
                errors.append(f"{line_id}: {exc}")
                log(f"    ✗ {line_id} 失败：{exc}")

    await asyncio.gather(*[process(line) for line in lines])

    if errors:
        for message in errors:
            emit_error(message)
        return 1

    # Remove stale entries and their audio files.
    current_ids = {line["id"] for line in lines}
    for stale_id in [key for key in list(entries.keys()) if key not in current_ids]:
        stale_file = entries[stale_id].get("file") if isinstance(entries[stale_id], dict) else None
        entries.pop(stale_id, None)
        if stale_file:
            candidate = (project_dir / stale_file).resolve()
            try:
                candidate.relative_to(voice_dir.resolve())
            except ValueError:
                candidate = None
            if candidate and candidate.is_file():
                candidate.unlink()

    manifest["version"] = MANIFEST_VERSION
    manifest["lines"] = entries
    atomic_write_json(manifest_path, manifest)

    result = {
        "provider": provider,
        "voice": voice_cfg,
        "lines": [
            {
                "id": line["id"],
                "text": line["text"].strip(),
                "file": results[line["id"]]["file"],
                "duration": results[line["id"]]["duration"],
                "words": results[line["id"]].get("words") or [],
                "cached": results[line["id"]].get("cached", False),
            }
            for line in lines
        ],
    }
    atomic_write_json(out_path, result)
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Synthesise narration lines for video projects")
    parser.add_argument("--request", required=True, help="request JSON path")
    parser.add_argument("--out", required=True, help="result JSON path")
    parser.add_argument("--fresh", action="store_true", help="ignore cached audio")
    parser.add_argument("--concurrency", type=int, default=3)
    args = parser.parse_args()
    try:
        return asyncio.run(main_async(args))
    except KeyboardInterrupt:
        return 130


if __name__ == "__main__":
    sys.exit(main())
