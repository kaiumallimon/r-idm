# Changelog

All notable changes to R-IDM are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com), versions follow [Semantic Versioning](https://semver.org).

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
