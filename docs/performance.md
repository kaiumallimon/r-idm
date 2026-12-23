# Download performance

Benchmark: `scripts/bench.py` — local Range server on loopback,
deterministic content verified by SHA-256, ridm-cli release build.
Throttled mode caps each connection (8 x 12 Mbps ≈ 96 Mbps line,
matching the observed Windows case); unthrottled shows engine ceiling.
CPU % is percent of one core over wall time. RSS is the CLI process
only (no WebView2). Write amplification is wchar/file size (Linux).

IDM comparison must be run on Windows on the same machine, files,
connection count and time window, alternating order, median of >=5.
That has not been done yet; no claim vs IDM is made here.

## Results (Linux, CachyOS, 2026-12-23)

| Stage | Mode | Size | Median throughput | CPU | Peak RSS | Write amp | Progress events |
|---|---|---|---|---|---|---|---|
| Baseline v0.4.0 (3e5db65) | throttled 8x12Mbps, 5 runs | 128 MB | 12.01 MB/s | 4.7% core | 33 MB | 1.00 | 2217 / 11.2s |
| Baseline v0.4.0 | unthrottled, 3 runs | 256 MB | 1043 MB/s | 72% core | 34 MB | 0.92 | 7534 / 0.26s |
| After P0 (reporter/cancel/timeout) | throttled, 5 runs | 128 MB | 11.80 MB/s | 4.3% core | 33 MB | 1.00 | 45 / 11.4s |
| Final (P0+P1+retry) | throttled, 5 runs | 128 MB | 11.80 MB/s | 4.1% core | 34 MB | 1.00 | 45 / 11.4s |
| Final | unthrottled, 3 runs | 256 MB | 1043 MB/s | 55% core | 33 MB | 0.98 | 2 / 0.26s |
| Final | unthrottled, 2 runs | 1 GB | 1297 MB/s | 56% core | 33 MB | 0.99 | 5 / 0.83s |
| IDM | Windows | — | not measured | — | — | — | — |

Throughput in throttled mode is line-bound (8 x 12 Mbps), so the
wins are CPU and event count, not MB/s: progress events fell ~50x,
engine CPU at ~100 Mbps fell from 4.7% to 4.1% of one core
(~0.35% of a 12-thread machine; the Windows observation of 24.5%
included WebView2 capture windows that never died and per-chunk
IPC events, both fixed). Unthrottled engine ceiling is unchanged
at ~1.0-1.3 GB/s loopback with lower CPU (72% -> 55% of a core).
RSS stayed ~33 MB from 128 MB to 1 GB files. One 1 GB run reported
1.68 GB RSS via RUSAGE_CHILDREN; repeat runs measured 32.8 MB, so
that reading is treated as a measurement artifact, not reproduced.

Targets: throughput >= IDM (unverified, needs Windows), total RAM
incl. WebView2 < 300 MB flat over 10 GB (engine flat at 33 MB to
1 GB; WebView2/Windows unverified), CPU at 100 Mbps < 5% of machine
(engine ~0.35% of 12 threads on Linux; Windows unverified), write
amplification < 1.1 (measured ~1.0).

## Not done / unverified

- IDM head-to-head and all Windows/WebView2/NTFS measurements:
  need the Windows install. Sparse marking code follows the
  documented FSCTL_SET_SPARSE pattern but was not compile-checked
  for Windows (ring/MSVC unavailable in the Linux environment).
- Split-largest-in-flight-range: not implemented. Pieces are at
  most 4 MiB, so the tail is bounded by one piece (~0.3 s at
  12 MB/s); measured throttled throughput is line-bound, so the
  complexity/risk is not justified yet.
- Adaptive connection count / per-host limits: not implemented.
  Retry-After and jittered backoff are in; connection count stays
  user-controlled with the app-level concurrency queue.
