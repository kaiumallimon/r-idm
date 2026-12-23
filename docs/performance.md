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
| IDM | Windows | — | not measured | — | — | — | — |

Targets: throughput >= IDM (unverified, needs Windows), total RAM
incl. WebView2 < 300 MB flat over 10 GB (unverified on Windows),
CPU at 100 Mbps < 5% of machine, write amplification < 1.1.
