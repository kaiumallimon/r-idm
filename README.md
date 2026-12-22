<p align="center"><img src="public/r-idm-relay-dark.svg" width="128" alt="R-IDM logo"></p>

# R-IDM

Rust-powered Internet Download Manager. Segmented, resumable downloads for Windows and Linux, with Chrome download capture.

## Features

- **Dynamic segmentation** - file split into pieces, workers pull from a shared queue, fast connections download more, no slow segment holding 99%
- **Pause and resume** - resume state survives app restarts
- **Browser capture** - Chrome extension intercepts downloads and shows an always-on-top dialog, with cookie passthrough for logged-in downloads
- **Scheduler** - start downloads at a chosen date and time
- **Queue** - configurable max concurrent downloads
- **Speed limiter** - strict cap, live speed graph with per-segment strip
- **Categories** - sidebar with counts, files auto-sorted into category subfolders
- **Themes** - light, dark, system, with accent colors
- Tray icon, completion notifications, search, keyboard shortcuts, duplicate handling with safe overwrite

## Install

Download the latest build from [Releases](https://github.com/kaiumallimon/r-idm/releases):

- **Windows**: `R-IDM_x.y.z_x64-setup.exe`
- **Linux**: `R-IDM_x.y.z_amd64.AppImage` (any distro), `.deb` (Debian/Ubuntu), `.rpm` (Fedora)

### Chrome extension

The extension is not on the Chrome Web Store, install it manually:

1. Download [extension.zip](https://github.com/kaiumallimon/r-idm/releases/latest/download/extension.zip) and unzip it
2. Open `chrome://extensions`, enable **Developer mode**
3. Click **Load unpacked** and select the unzipped folder
4. Keep R-IDM running, downloads in Chrome will offer the R-IDM dialog

## Privacy

Everything stays on your computer. The extension sends the download URL and site cookies only to the R-IDM app running locally on `127.0.0.1`, so logged-in downloads work. Nothing is sent to any server.

## Build from source

Requirements: Rust stable, Node 22, and [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your OS.

```bash
npm ci
npm run tauri dev    # development
npm run tauri build  # release bundle
```

## Releases

Versioning follows [Semantic Versioning](https://semver.org). Changes are tracked in [CHANGELOG.md](CHANGELOG.md).
Pushing a `v*` tag runs CI tests, builds Linux and Windows, and publishes a GitHub Release with notes from the changelog.

## License

MIT
