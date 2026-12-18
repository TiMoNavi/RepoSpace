"""Run a disposable Archify watcher and replay real source edits for the PICO demo."""
import argparse
import json
from pathlib import Path
import subprocess
import tempfile
import time
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[3]
URL = "http://127.0.0.1:4173"


def api(path, body=None):
    data = None if body is None else json.dumps(body).encode()
    request = Request(URL + path, data, {"Content-Type": "application/json"})
    with urlopen(request, timeout=3) as response:
        return json.load(response)


def wait_for(check, timeout=45):
    until = time.monotonic() + timeout
    while time.monotonic() < until:
        try:
            if value := check():
                return value
        except OSError:
            pass
        time.sleep(0.15)
    raise TimeoutError("Watcher did not reach expected state")


def prepare(repo):
    modules = {"cli": "命令入口", "service": "订单服务", "data": "数据存储", "audit": "审计日志"}
    for name in modules:
        (repo / "src" / name).mkdir(parents=True)
    ideal = repo / ".repospace" / "ideal"
    ideal.mkdir(parents=True)
    plan = {"diagram_type": "architecture", "components": [
        {"id": name, "label": label, "type": "service", "sublabel": "src/" + name,
         "sources": [{"path": "src/" + name}]} for name, label in modules.items()
    ], "connections": [{"from": "cli", "to": "service"}, {"from": "service", "to": "data"},
                       {"from": "service", "to": "audit"}]}
    (ideal / "orders.json").write_text(json.dumps(plan), encoding="utf-8")
    (repo / "src/data/db.ts").write_text("export function read() { return 42; }\n")
    (repo / "src/audit/log.ts").write_text("export function log(n: number) { return n; }\n")
    (repo / "src/service/orders.ts").write_text(
        "import { read } from '../data/db.ts';\nimport { log } from '../audit/log.ts';\n"
        "export function order() { return log(read()); }\n")
    entry = repo / "src/cli/run.ts"
    entry.write_text("import { order } from '../service/orders.ts';\nexport const total = order();\n")
    return entry


def start(folder):
    repo = folder / "repo"
    entry = prepare(repo)
    process = subprocess.Popen([
        "node", "src/cli.mjs", "watch", "--source", str(repo), "--out", str(folder / "data"),
        "--port", "4173", "--views", "functional-architecture,dependency-3d,galaxy-3d,file-tree",
        "--drift-grace-ms", "0", "--drift-grace-turns", "1",
    ], cwd=ROOT)
    try:
        wait_for(lambda: process.poll() is None and api("/health")["ready"])
        api("/api/workspace/spec", {"markdown": "# Orders\n- 禁止依赖: src/cli -> src/data : 入口须通过订单服务访问数据\n"})
        return process, entry
    except BaseException:
        process.terminate()
        raise


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="pico-orders-") as tmp:
        process, entry = start(Path(tmp))
        print("READY", entry, flush=True)
        try:
            time.sleep(10800)
        finally:
            process.terminate()
            process.wait()
