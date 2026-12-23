# Changelog

All notable changes to R-IDM are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com), versions follow [Semantic Versioning](https://semver.org).

## [0.5.0] - 2026-12-23

Download-path performance and reliability release (see docs/performance.md).
Progress events drop about 50x in the local benchmark, engine memory stays
flat around 33 MB, and capture windows no longer leave WebView processes
behind.

### Added
- Repeatable local benchmark (`scripts/bench.py`) with the v0.4.0 baseline
  recorded before optimizing, plus `docs/performance.md` results
- Free-space check before a download starts, with a clear error when the
  disk cannot hold the file

### Changed
- Piece retries honor Retry-After on 429/503 and use jittered exponential backoff instead of fixed multi-second sleeps
- The download list persists on status changes and at most every 5 seconds during progress, instead of serializing to localStorage on every progress tick
- The output file is marked sparse on Windows so scattered piece writes do not trigger NTFS zero-filling
- Servers that omit Accept-Ranges on HEAD are confirmed with a 1-byte Range GET instead of forcing one connection; every 206 Content-Range is validated against the requested piece; piece requests use the resolved final URL
- Resume state is persisted by one writer task, batched to once per second, syncing file data before marking pieces done, with unique temp files and surfaced errors; existing .ridm.json format unchanged
- Downloads write through one positional writer thread with 256 KiB buffered blocks and a bounded channel for backpressure; the file is opened once instead of per piece through tokio::fs

### Fixed
- Stalled connections now fail after 30 s without bytes instead of hanging forever, and single-connection pause also lands during a stall
- Workers run in a JoinSet with a cancellation token: pause or the first error cancels and joins every worker before status is reported, so retries never overlap orphaned writers; pause lands even during a server stall
- Progress events are throttled to one per 250 ms per download from a single reporter (final state always delivered), and the segment strip uses per-bucket counters instead of scanning all pieces per chunk
- Capture windows are destroyed on close instead of hidden; only the main window hides to the tray, so each captured download no longer leaves a WebView process behind

## [0.4.0] - 2026-12-23

Complete interface redesign, storage analysis, and reliability fixes since
0.3.0.

### Added
- Complete UI redesign: one command bar (paste a link or type to search),
  live download hero with huge speed readout and piece map, parallel
  download lanes, progress rows for many downloads, and download tiles
- Pause all, finished downloads hold their slot briefly with an Open action,
  filter pills with scroll arrows, and full keyboard support (arrows, Enter,
  Space pause/resume, Delete, context menu key) with right-click menus on
  every download surface
- Settings as a full-window view with General, Appearance and Browser tabs:
  steppers for connections and concurrency, speed limit, theme and accent
  colors (Cobalt default, Emerald, Violet, Rose, Amber, Cyan)
- Redesigned capture window: dark header with file size, editable filename
  and folder, and a Later option that reveals scheduling
- Storage analysis: category donut and bars, download growth chart
  (7 days, 30 days, all time), largest files, folder breakdown, status
  split, disk free-space bar, missing-file scan with clean-up, and
  reclaimable partial-download cleanup
- New R-IDM logo and icons across the app, extension, favicon and README
- Extension popup redesign with bundled fonts and connected, pairing and
  app-not-running states; capture now covers any http/https file type,
  extension, MIME type or size, including unknown and missing extensions
- Scroll-linked gradual fade under the header, pointer cursor on clickables

### Changed
- Sidebar removed; categories and status are filter pills under the
  activity area, Settings and Storage open from the command bar
- Dialogs and toasts redesigned; failure messages are humanized (for
  example a 404 reads as link not found) and no longer show raw signed
  URLs or overflow the window
- Parallel download lanes are consistent in size, piece map and metadata
- Batch downloads with the same filename auto-number instead of stalling,
  and a download can no longer be started twice
- Refresh-link validation: if a fresh link does not match the stored
  validators, restarting from zero is an explicit choice instead of a
  silent restart

### Removed
- Old logo, sidebar navigation, and browser-style alert dialogs

### Fixed
- Blank screen when the first download started (hooks order in the
  activity layout)
- Negative speed shown briefly when a download started or resumed
- Extension bridge now reads requests until Content-Length, so large or
  split requests with long cookies are no longer cut off
- Typed filenames are sanitized the same way as the file on disk, so the
  list name always matches and Open file works
- Pair button text invisible on the lime button in the extension popup
- Header fade tail no longer blocks clicks on the filter row

## [0.3.0] - 2026-12-23

### Added
- Refresh an expired link: paste a fresh signed URL for a paused or failed
  download and resume the same file from existing pieces, with size and ETag
  validation so a different file cannot be mixed in
- Browser Referer and User-Agent forwarding from the extension, for hosts
  that reject requests without them
- Clipboard link detection with an Add/Dismiss prompt (Settings toggle),
  drag-and-drop of links or a .txt list of URLs onto the window, and batch
  downloads from a multi-line URL list
- Checksum verification: SHA-256, SHA-1 and MD5, optional expected hash on
  add with auto-verify on completion, Verify checksum on completed files
- Start on system boot toggle in Settings
- Images category with its own subfolder; extension matching is now
  case-insensitive
- Capture dialog: editable filename and folder with live category path
  preview, schedule fields behind a "Schedule for later" toggle
- Open file action on completed downloads

### Changed
- Sidebar "Downloading" renamed to "Unfinished"
- Paused cards decluttered: status and percentage shown once, speed graph
  collapses when nothing is downloading, index watermark removed
- Card subtitle shows host and size; full URL lives in Properties
- Pairing code masked in Settings (first/last characters) and in the
  extension popup, which hides the input after saving

### Fixed
- Extension capture now uses the final URL, so Drive downloads that start
  as blob URLs (rar, xlsx) are captured like PDFs; popup shows the last
  capture decision for diagnosis
- Download paths with a leading ~ expand to the real home folder instead
  of creating a literal ~ folder inside the app directory

## [0.2.0] - 2026-12-23

Security and reliability hardening before first public release.

### Security
- Extension pairing: the local bridge now requires a pairing code (shown in
  Settings, pasted into the extension popup) and rejects web-page origins,
  so other local programs and web pages cannot push download dialogs
- Download filenames from servers, URLs and the extension are sanitized to a
  safe basename, preventing path traversal outside the download folder
- Site cookies passed by the extension are held in memory only and never
  written to disk; after an app restart a paused logged-in download may need
  a fresh capture from the browser to resume

### Fixed
- Pause and speed limit now work on single-connection downloads (servers
  without range support, small files, unknown size)
- Renaming a download no longer silently overwrites an existing file, and
  deleting an unfinished overwrite download removes only the temporary
  partial file, never the original
- Resume validates the server file with ETag/Last-Modified; if it changed,
  the download restarts cleanly instead of corrupting the file by mixing
  old and new pieces
- App description in installers and launchers now reads "Rust-powered
  Internet Download Manager" instead of the Tauri template text

## [0.1.0] - 2026-12-23

First public release.

### Added
- Segmented parallel downloads with dynamic piece queue, fast workers steal pieces from slow ones
- Pause, resume, and persistent resume state across restarts
- Download queue with configurable max concurrent downloads
- Speed limiter and live speed graph with per-segment strip
- Categories sidebar with counts, IDM-style category subfolders, file-type icons
- Scheduler: start downloads at a chosen date and time
- Chrome extension: captures browser downloads, context menu, always-on-top dialog, cookie passthrough for logged-in downloads
- Themes (light, dark, system) and accent colors
- System tray, completion notifications, search, keyboard shortcuts
- Duplicate handling with safe overwrite
- Linux (AppImage, deb, rpm) and Windows builds
- Active-first download list sorting: downloading, queued, scheduled, paused and failed above completed, newest completed first
