#!/usr/bin/env python3
"""Subset Noto CJK fonts to the characters a video actually uses (WOFF2).

Used by video:compose so every project carries its own small, portable fonts.
If the system fonts are missing this exits non-zero; the caller falls back to
local() font faces.
"""
from __future__ import annotations

import argparse
import os
import subprocess
import sys
from pathlib import Path

FACES = [
    ("sans-regular", "NotoSansCJK-Regular.ttc", 2, "WORKSHOP_FONT_SANS_REGULAR"),
    ("sans-bold", "NotoSansCJK-Bold.ttc", 2, "WORKSHOP_FONT_SANS_BOLD"),
    ("serif-regular", "NotoSerifCJK-Regular.ttc", 2, "WORKSHOP_FONT_SERIF_REGULAR"),
    ("serif-bold", "NotoSerifCJK-Bold.ttc", 2, "WORKSHOP_FONT_SERIF_BOLD"),
]
DEFAULT_DIR = "/usr/share/fonts/opentype/noto"


def main() -> int:
    parser = argparse.ArgumentParser(description="Subset CJK fonts for a video project")
    parser.add_argument("--chars-file", required=True)
    parser.add_argument("--out-dir", required=True)
    parser.add_argument("--font-dir", default=os.environ.get("WORKSHOP_FONT_DIR", DEFAULT_DIR))
    args = parser.parse_args()

    chars_path = Path(args.chars_file)
    if not chars_path.is_file():
        print(f"ERROR: chars file not found: {chars_path}", file=sys.stderr)
        return 1
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    for name, filename, number, env_key in FACES:
        font_path = Path(os.environ.get(env_key) or (Path(args.font_dir) / filename))
        if not font_path.is_file():
            print(f"ERROR: font not found for {name}: {font_path}", file=sys.stderr)
            return 1
        out_path = out_dir / f"{name}.woff2"
        command = [
            sys.executable,
            "-m",
            "fontTools.subset",
            str(font_path),
            f"--font-number={number}",
            f"--text-file={chars_path}",
            "--flavor=woff2",
            f"--output-file={out_path}",
        ]
        result = subprocess.run(command, capture_output=True, text=True)
        if result.returncode != 0 or not out_path.is_file() or out_path.stat().st_size == 0:
            print(f"ERROR: subset failed for {name}: {result.stderr.strip()[:800]}", file=sys.stderr)
            return 1
        print(f"  font {name}: {out_path.stat().st_size} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
