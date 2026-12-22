# Changelog

All notable changes to R-IDM are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com), versions follow [Semantic Versioning](https://semver.org).

## [Unreleased]

### Changed
- Download list sorts active downloads first (downloading, queued, scheduled, paused, failed), with completed downloads below them, newest completed first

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
