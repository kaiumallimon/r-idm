#!/usr/bin/env python3
"""Repeatable R-IDM download benchmark against a local Range server.

Removes internet noise: serves a deterministic file over loopback with
optional per-connection throttling (to model a ~100 Mbps line split
across connections), runs ridm-cli, and reports wall time, throughput,
child CPU time, peak RSS, bytes written (Linux /proc/<pid>/io), and
progress-callback count (the CLI prints once per progress event).

Usage:
  python3 scripts/bench.py [--size-mb 128] [--connections 8]
      [--per-conn-mbps 12] [--runs 5] [--cli path] [--label baseline]

per-conn-mbps 0 = unthrottled loopback.
Compare against IDM manually on Windows with the same file/connection
count, alternating order, median of >=5 runs (see docs/performance.md).
"""
import argparse, hashlib, json, os, re, resource, statistics, subprocess
import sys, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PATTERN = bytes(range(251))

def file_bytes(start, length):
    # Deterministic content: byte at offset i is i % 251.
    out = bytearray()
    pos = start
    while len(out) < length:
        off = pos % 251
        take = min(length - len(out), 251 - off)
        out += PATTERN[off:off + take]
        pos += take
    return bytes(out)

def expected_sha256(size):
    h = hashlib.sha256()
    pos = 0
    while pos < size:
        chunk = file_bytes(pos, min(1 << 20, size - pos))
        h.update(chunk)
        pos += len(chunk)
    return h.hexdigest()

class Handler(BaseHTTPRequestHandler):
    size = 0
    throttle_bps = 0  # per connection
    protocol_version = "HTTP/1.1"
    def log_message(self, *a):
        pass
    def do_HEAD(self):
        self.send_response(200)
        self.send_header("Content-Length", str(self.size))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("ETag", '"bench-v1"')
        self.end_headers()
    def do_GET(self):
        rng = self.headers.get("Range", "")
        m = re.match(r"bytes=(\d+)-(\d*)", rng)
        if m:
            start = int(m.group(1))
            end = int(m.group(2)) if m.group(2) else self.size - 1
            end = min(end, self.size - 1)
            self.send_response(206)
            self.send_header("Content-Range", f"bytes {start}-{end}/{self.size}")
        else:
            start, end = 0, self.size - 1
            self.send_response(200)
        length = end - start + 1
        self.send_header("Content-Length", str(length))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("ETag", '"bench-v1"')
        self.end_headers()
        pos = start
        deadline = time.monotonic()
        sent = 0
        try:
            while pos <= end:
                chunk = file_bytes(pos, min(64 * 1024, end - pos + 1))
                self.wfile.write(chunk)
                pos += len(chunk)
                sent += len(chunk)
                if self.throttle_bps:
                    deadline += len(chunk) / self.throttle_bps
                    wait = deadline - time.monotonic()
                    if wait > 0:
                        time.sleep(wait)
        except (BrokenPipeError, ConnectionResetError):
            pass

def child_io_write_bytes(pid):
    try:
        with open(f"/proc/{pid}/io") as f:
            for line in f:
                if line.startswith("wchar:"):
                    return int(line.split()[1])
    except OSError:
        pass
    return None

def run_once(cli, url, size, connections, workdir):
    dest = os.path.join(workdir, "bench.bin")
    for p in (dest, os.path.join(workdir, ".ridm", "bench.bin.ridm.json")):
        try:
            os.remove(p)
        except OSError:
            pass
    before = resource.getrusage(resource.RUSAGE_CHILDREN)
    t0 = time.monotonic()
    proc = subprocess.Popen(
        [cli, "seg", url, dest, str(connections)],
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
    )
    write_bytes = 0
    out_chunks = []
    def drain():
        while True:
            data = proc.stdout.read(65536)
            if not data:
                break
            out_chunks.append(data)
    reader = threading.Thread(target=drain, daemon=True)
    reader.start()
    while proc.poll() is None:
        wb = child_io_write_bytes(proc.pid)
        if wb:
            write_bytes = max(write_bytes, wb)
        time.sleep(0.05)
    reader.join(timeout=5)
    wall = time.monotonic() - t0
    after = resource.getrusage(resource.RUSAGE_CHILDREN)
    out = b"".join(out_chunks)
    cpu = (after.ru_utime - before.ru_utime) + (after.ru_stime - before.ru_stime)
    ok = proc.returncode == 0 and os.path.getsize(dest) == size
    sha_ok = False
    if ok:
        h = hashlib.sha256()
        with open(dest, "rb") as f:
            for chunk in iter(lambda: f.read(1 << 20), b""):
                h.update(chunk)
        sha_ok = h.hexdigest() == expected_sha256(size)
    return {
        "wall_s": round(wall, 3),
        "throughput_MBps": round(size / wall / 1e6, 2),
        "cpu_s": round(cpu, 3),
        "cpu_pct_of_wall": round(100 * cpu / wall, 1),
        "peak_rss_MB": round(after.ru_maxrss / 1024, 1),
        "write_bytes": write_bytes or None,
        "write_amplification": round(write_bytes / size, 3) if write_bytes else None,
        "progress_events": out.count(b"\r"),
        "ok": ok,
        "sha256_ok": sha_ok,
    }

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--size-mb", type=int, default=128)
    ap.add_argument("--connections", type=int, default=8)
    ap.add_argument("--per-conn-mbps", type=float, default=12.0,
                    help="per-connection throttle in Mbps; 0 = unthrottled")
    ap.add_argument("--runs", type=int, default=5)
    ap.add_argument("--cli", default="crates/ridm-engine/target/release/ridm-cli")
    ap.add_argument("--label", default="run")
    args = ap.parse_args()

    size = args.size_mb * 1024 * 1024
    Handler.size = size
    Handler.throttle_bps = int(args.per_conn_mbps * 1e6 / 8)
    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_address[1]}/bench.bin"
    results = []
    with tempfile.TemporaryDirectory(prefix="ridm-bench-") as workdir:
        for i in range(args.runs):
            r = run_once(args.cli, url, size, args.connections, workdir)
            results.append(r)
            print(f"run {i + 1}: {json.dumps(r)}", flush=True)
    server.shutdown()
    def median(key):
        vals = [r[key] for r in results if r[key] is not None]
        return round(statistics.median(vals), 3) if vals else None
    summary = {
        "label": args.label,
        "size_MB": args.size_mb,
        "connections": args.connections,
        "per_conn_Mbps": args.per_conn_mbps,
        "runs": args.runs,
        "median_wall_s": median("wall_s"),
        "median_throughput_MBps": median("throughput_MBps"),
        "median_cpu_s": median("cpu_s"),
        "median_cpu_pct_of_wall": median("cpu_pct_of_wall"),
        "peak_rss_MB": max(r["peak_rss_MB"] for r in results),
        "median_write_amplification": median("write_amplification"),
        "median_progress_events": median("progress_events"),
        "all_ok": all(r["ok"] and r["sha256_ok"] for r in results),
    }
    print("SUMMARY " + json.dumps(summary))
    return 0 if summary["all_ok"] else 1

if __name__ == "__main__":
    sys.exit(main())
