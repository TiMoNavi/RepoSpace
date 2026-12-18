"""Read frame presentation intervals while CodeGraph's Android 3D tab is visible.

Run: python sample-gl-latency.py --serial emulator-5572 --seconds 5
Requires adb on PATH. Only reads SurfaceFlinger, leaving frame history untouched.
"""

import argparse
import json
import math
import re
import shlex
import statistics
import subprocess
import time


PACKAGE = "com.example.codegraphandroid"
PENDING = (1 << 63) - 1


def dump(serial, *args):
    command = shlex.join(["dumpsys", "SurfaceFlinger", *args])
    result = subprocess.run(
        ["adb", "-s", serial, "shell", command],
        capture_output=True, encoding="utf-8", errors="replace", timeout=10,
    )
    if result.returncode:
        raise RuntimeError(result.stderr.strip() or result.stdout.strip() or "ADB query failed")
    return result.stdout.splitlines()


def read_latency(serial, layer):
    rows = dump(serial, "--latency", layer)
    if not rows or not rows[0].isdigit() or int(rows[0]) <= 0:
        raise RuntimeError(f"No refresh period from SurfaceFlinger: {rows[:1]}")
    # Columns are desired presentation, actual presentation and frame ready (ns).
    times = set()
    for row in rows[1:]:
        fields = row.split()
        if len(fields) == 3 and fields[1].isdigit():
            timestamp = int(fields[1])
            if 0 < timestamp < PENDING:
                times.add(timestamp)
    return int(rows[0]), times


def sample(serial, seconds):
    candidates = []
    for row in dump(serial, "--list"):
        # Newer Android versions wrap the real layer name in RequestedLayerState.
        layer = re.sub(r"^RequestedLayerState\{(.*?#\d+).*", r"\1", row.strip())
        if layer.startswith("SurfaceView") and PACKAGE + "/" in layer:
            candidates.append(layer)
    for layer in sorted(candidates, key=lambda name: "BLAST" not in name):
        period, baseline = read_latency(serial, layer)
        if baseline:
            break
    else:
        raise RuntimeError(f"No active CodeGraph SurfaceView. Keep the 3D view visible. Found {candidates}")

    # Poll the ~127-frame ring and keep only fresh, unique presentations.
    latest = max(baseline)
    samples = []
    deadline = time.monotonic() + seconds
    while (remaining := deadline - time.monotonic()) > 0:
        time.sleep(min(0.5, remaining))
        current_period, times = read_latency(serial, layer)
        if current_period != period or not times:
            raise RuntimeError("Display refresh changed or layer disappeared. Retry with a stable 3D view.")
        if latest not in times:
            raise RuntimeError("SurfaceFlinger history lost overlap. Retry with less host load.")
        samples.extend(sorted(t for t in times if t > latest))
        latest = max(times)

    if len(samples) < 2:
        raise RuntimeError("Too few new presentations. Check for a paused renderer or increase --seconds.")
    intervals = sorted(b - a for a, b in zip(samples, samples[1:]))
    span = samples[-1] - samples[0]
    return {
        "serial": serial,
        "layer": layer,
        "refresh_hz": round(1e9 / period, 2),
        "presentations": len(samples),
        "span_seconds": round(span / 1e9, 3),
        "presented_fps": round(len(intervals) * 1e9 / span, 2),
        "interval_ms": {
            "median": round(statistics.median(intervals) / 1e6, 3),
            "p95": round(intervals[math.ceil(0.95 * len(intervals)) - 1] / 1e6, 3),
            "max": round(intervals[-1] / 1e6, 3),
        },
        "intervals_over_1_5_refresh_periods": sum(dt > 1.5 * period for dt in intervals),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--serial", default="emulator-5572")
    parser.add_argument("--seconds", type=float, default=5.0)
    args = parser.parse_args()
    if not math.isfinite(args.seconds) or args.seconds <= 0:
        parser.error("--seconds must be finite and positive")
    try:
        print(json.dumps(sample(args.serial, args.seconds), indent=2))
    except (OSError, RuntimeError, subprocess.TimeoutExpired) as error:
        parser.exit(1, f"{error}\n")
