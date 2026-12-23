<p align="center">
  <img src="public/r-idm-glossy-transparent-light-bg.svg" width="128" alt="R-IDM logo">
</p>

<h1 align="center">R-IDM</h1>

<p align="center">
  <strong>Rust-powered Internet Download Manager</strong><br>
  Fast, segmented, resumable downloads for Windows and Linux, with Chrome download capture.
</p>

<p align="center">
  <a href="https://github.com/kaiumallimon/r-idm/actions/workflows/ci.yml"><img src="https://github.com/kaiumallimon/r-idm/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
  <a href="https://github.com/kaiumallimon/r-idm/releases/latest"><img src="https://img.shields.io/github/v/release/kaiumallimon/r-idm" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20Linux-lightgrey.svg" alt="Windows and Linux">
</p>

R-IDM is a free and open source download manager in the spirit of classic
download managers, rebuilt with a modern Rust core. It splits files into many
small pieces and downloads them in parallel through a shared work queue, so a
fast connection does more work and one slow connection cannot hold a file
hostage at 99%.

Downloads can be paused and resumed across app restarts, queued, scheduled for
later, capped with a strict speed limiter, and sorted automatically into
category folders. A companion Chrome extension can capture browser downloads
and hand them to R-IDM, including downloads that need you to be logged in.

> **Project status:** R-IDM is young (current release: 0.5.0) and under active
> development. It is usable for everyday HTTP/HTTPS downloads, but expect
> rough edges, and please report the ones you find.

## Table of contents

- [Features](#features)
- [Performance](#performance)
- [How it works](#how-it-works)
- [Install](#install)
- [Chrome extension](#chrome-extension)
- [Using R-IDM](#using-r-idm)
- [Settings](#settings)
- [Privacy and security](#privacy-and-security)
- [Known limitations](#known-limitations)
- [Roadmap](#roadmap)
- [Build from source](#build-from-source)
- [Project structure](#project-structure)
- [Tech stack](#tech-stack)
- [Contributing](#contributing)
- [Releases and versioning](#releases-and-versioning)
- [FAQ](#faq)
- [Acknowledgements](#acknowledgements)
- [License](#license)

## Features

### Download engine

- **Dynamic segmentation** - the file is split into many small pieces and a
  pool of workers pulls pieces from a shared queue. Fast workers naturally
  download more pieces than slow ones, so there is no fixed "slow segment"
  dragging at the end.
- **Adjustable connections** - 1 to 32 workers per download (default: 8),
  configurable in Settings.
- **Pause and resume** - resume state is saved as the download progresses, so
  pausing, closing the app, or even a crash does not lose finished pieces.
- **Automatic retry** - a failed piece is retried up to 5 times with
  jittered exponential backoff honoring Retry-After, which also rides out
  temporary rate limiting (HTTP 429/503) from servers.
- **Strict speed limiter** - cap total download speed across all running
  downloads combined (512 KB/s, 1, 2, 5 or 10 MB/s, or unlimited). The cap is
  a leaky bucket with no bursting, so the limit you set is the limit you get.
- **Safe duplicate handling** - if a file with the same name already exists,
  R-IDM asks: overwrite, keep both (saved as `file (1).ext`), or cancel.
  Overwrite is safe: the new file downloads to a temporary `.ridm-part` file
  and only replaces the original once it completes, so a failed download
  never destroys your existing file.
- **Graceful fallback** - if a server does not support byte-range requests,
  or the file is small, R-IDM simply downloads it over a single connection.
  Pause and the speed limiter work there too.

### App

- **Download queue** - limit how many downloads run at once (default: 3).
  Extra downloads wait in the queue and start automatically as slots free up.
- **Scheduler** - pick a date and time and the download starts by itself.
  Scheduled downloads survive app restarts; if the time passed while R-IDM
  was closed, the download starts on next launch.
- **Categories** - Video, Music, Images, Documents, Programs and Compressed
  downloads are sorted into matching subfolders inside your download folder,
  IDM-style. Filter pills under the activity area filter by category and
  status (Unfinished, Completed), with counts. Extension matching is
  case-insensitive.
- **Refresh expired links** - signed URLs expire; paste a fresh link for a
  paused or failed download and it resumes the same file from existing
  pieces. Size and ETag are checked so a different file cannot sneak in.
- **Clipboard, drag-and-drop and batch** - copy a download link and R-IDM
  offers to add it (toggle in Settings, never auto-adds), drag links or a
  .txt list onto the window, or paste many URLs in batch mode.
- **Checksum verification** - SHA-256, SHA-1 and MD5. Add an expected hash
  when creating a download for auto-verify on completion, or verify a
  completed file from its menu.
- **Start on boot** - optional Settings toggle to launch R-IDM with the
  system, so scheduled downloads and capture are always ready.
- **Live activity view** - one download gets a hero panel with a huge speed
  readout and piece map, two or three get parallel lanes, and many get
  compact progress rows. Pause all stops everything at once.
- **Storage analysis** - category donut and bars, download growth chart,
  largest files, folder breakdown, disk free-space bar, missing-file scan
  and reclaimable partial-download cleanup.
- **Active-first sorting** - downloading, queued, scheduled and paused
  downloads stay at the top of the list; completed downloads settle below
  them, newest first.
- **Command bar** - paste a link to add it, or type to search by filename
  or URL (`Ctrl+F` focuses it).
- **Keyboard shortcuts** - `Ctrl+N` new download, `Ctrl+F` search, arrows to
  select, Enter open, Space pause/resume, Delete, right-click menus.
- **Themes** - light, dark or system theme, with a choice of accent colors.
- **System tray** - closing the window keeps downloads running in the tray.
  Quit from the tray menu when you really want to exit.
- **Completion notifications** - a desktop notification when a download
  finishes.
- **File actions** - open file, open folder, copy download URL, copy file
  path, rename, redownload, refresh link, verify checksum, properties, and
  delete (with an optional "also delete the file from disk" checkbox).
- **Persistence** - your download list and settings survive restarts.
  Downloads that were mid-flight come back paused, ready to resume.

### Browser capture

- **Chrome extension** (Manifest V3) that captures any http/https browser
  download, whatever the file type, extension, MIME type or size, and
  shows an always-on-top R-IDM dialog with editable filename and folder,
  size, live category path and an optional schedule, before anything starts.
  It forwards cookies, Referer and User-Agent for hosts that require them,
  and the popup reports the last capture decision.
- **Right-click capture** - "Download with R-IDM" on links, images, video and
  audio.
- **Logged-in downloads work** - the extension passes the site's cookies to
  the local R-IDM app, so downloads behind a login do not fail or save a
  login page instead of your file.
- **Safe fallback** - if R-IDM is not running, capture is switched off in
  the extension popup, or the extension is not paired yet, Chrome downloads
  normally. Nothing breaks.

## Performance

v0.5.0 reworked the download path: progress events throttled to one per
250 ms, a single buffered positional writer, one resume-state writer that
syncs data before marking pieces done, cancellable workers with no orphans,
30 s stall detection, and capture windows that are destroyed on close
instead of leaving WebView processes behind. A repeatable local benchmark
lives in `scripts/bench.py`; baseline and current numbers are recorded in
[docs/performance.md](docs/performance.md).

## How it works

R-IDM is three pieces that talk to each other locally:

```mermaid
flowchart LR
    subgraph Browser
        EXT[Chrome extension<br/>Manifest V3]
    end
    subgraph "R-IDM app (Tauri)"
        UI[React UI]
        CORE[Rust app core<br/>commands, tray, bridge]
        ENGINE[ridm-engine<br/>Rust download engine]
    end
    EXT -- "POST 127.0.0.1:17322/download<br/>URL + filename + cookies" --> CORE
    UI -- "Tauri commands / events" --> CORE
    CORE --> ENGINE
    ENGINE -- "parallel HTTP range requests" --> SERVER[File server]
    ENGINE --> DISK[(Download folder<br/>category subfolders)]
```

1. **The UI** (React + TypeScript) is only a view. It sends commands such as
   "start", "pause" and "set speed limit" to the Rust side and renders the
   progress events that come back.
2. **The app core** (Rust, inside Tauri) owns the window, tray icon,
   notifications, file operations, and a small HTTP bridge listening on
   `127.0.0.1:17322`. That bridge is how the Chrome extension hands over a
   download. It only listens on localhost, so nothing outside your computer
   can reach it.
3. **The engine** (`crates/ridm-engine`) is a standalone Rust crate that does
   the actual downloading. It has no UI dependencies and is tested on its own
   in CI.

### A download, step by step

1. **Probe.** Before downloading, the engine inspects the URL: filename, file
   size, content type, final URL after redirects, and whether the server
   supports byte-range requests. It tries a `HEAD` request first and falls
   back to a 1-byte range request for servers that refuse `HEAD`.
2. **Split into pieces.** If the server supports ranges and the file is at
   least 1 MiB, the file is divided into pieces sized between 256 KiB and
   4 MiB, roughly 16 pieces per worker. Pieces are queued round-robin across
   the whole file, so progress spreads over the entire file instead of
   filling one region at a time.
3. **Workers pull from the queue.** Each worker (connection) takes the next
   unfinished piece, downloads that byte range, writes it at the correct
   offset in the file, then takes another. A worker on a fast connection
   simply completes more pieces. This is the key difference from old-style
   fixed segmentation, where each connection owns one fixed slice and the
   slowest slice decides when you are done.
4. **Resume state is saved continuously.** A per-piece bitmap records which
   pieces are finished. It lives in a hidden `.ridm/` folder inside the
   category folder, keeping your Downloads folder clean, and is deleted when
   the download completes. Pausing, quitting, or crashing loses at most the
   pieces that were in flight.
5. **Retries and throttling.** A piece that fails is retried with backoff
   instead of killing the whole download. If a speed limit is set, every
   worker passes through one shared leaky-bucket limiter, so the cap applies
   to the combined speed of everything R-IDM is downloading.
6. **Finish.** When every piece is in, the resume state is cleaned up, the
   card switches to its completed state, and you get a notification. Clicking
   a completed download opens its folder.

### Browser capture, step by step

1. You click a download in Chrome. The extension sees it before Chrome
   starts saving the file.
2. If capture is on, the extension collects the cookies for that site and
   sends the URL, filename and cookies to the R-IDM bridge at
   `127.0.0.1:17322`, proving itself with the pairing code you pasted into
   the extension popup (see Chrome extension below). Requests without the
   code, or from web-page origins, are rejected. This is a local connection on your own machine; the
   cookies go to your R-IDM app, which uses them only as a header on the
   download request to the original server.
3. R-IDM shows its capture dialog on top of Chrome. You can start now,
   schedule it for later, or cancel.
4. If R-IDM is not running, the extension steps aside and Chrome downloads
   the file the normal way.

## Install

Download the latest build from the
[Releases page](https://github.com/kaiumallimon/r-idm/releases/latest):

| Platform | File | Notes |
| --- | --- | --- |
| Windows | `R-IDM_x.y.z_x64-setup.exe` | NSIS installer |
| Linux (any distro) | `R-IDM_x.y.z_amd64.AppImage` | Make it executable first: `chmod +x R-IDM_*.AppImage` |
| Debian / Ubuntu | `R-IDM_x.y.z_amd64.deb` | `sudo apt install ./R-IDM_*.deb` |
| Fedora / RHEL | `R-IDM_x.y.z_x86_64.rpm` | `sudo dnf install ./R-IDM_*.rpm` |

Builds are produced by GitHub Actions from the tagged source. They are not
code-signed yet, so Windows SmartScreen may warn on first run ("More info"
then "Run anyway"), and some Linux setups need FUSE installed for the
AppImage to start.

There is no macOS build yet. The codebase is Tauri, so macOS support is
possible, but it is untested and not part of the release pipeline.

## Chrome extension

The extension is not on the Chrome Web Store, so it is installed manually.
It takes about a minute:

1. Download
   [extension.zip](https://github.com/kaiumallimon/r-idm/releases/latest/download/extension.zip)
   from the latest release and unzip it somewhere permanent (Chrome loads it
   from that folder, so do not delete it afterwards).
2. Open `chrome://extensions` and enable **Developer mode** (top right).
3. Click **Load unpacked** and select the unzipped folder.
4. Pair the extension: in R-IDM open **Settings**, copy the extension
   pairing code, click the R-IDM extension icon in Chrome, paste the code
   and Save. The popup should say it is paired.
5. Keep R-IDM running. Downloads in Chrome will now offer the R-IDM dialog,
   and right-clicking a link gives you **Download with R-IDM**. Until the
   extension is paired, Chrome downloads normally.

The extension popup has a capture on/off toggle, the pairing code field,
and shows whether the R-IDM app is reachable and paired. To update the extension later, download the new
`extension.zip`, unzip it over the same folder, and click the reload icon on
the extension card in `chrome://extensions`.

The extension asks for these permissions, and here is exactly why:

| Permission | Why R-IDM needs it |
| --- | --- |
| `downloads` | Notice when Chrome is about to download a file, so it can offer R-IDM instead |
| `contextMenus` | The "Download with R-IDM" right-click menu |
| `storage` | Remember the capture on/off toggle and the pairing code |
| `cookies` + host access | Read the download site's cookies so logged-in downloads work when R-IDM fetches the file |
| `http://127.0.0.1:17322/*` | Talk to the R-IDM app running on your own computer |

## Using R-IDM

- **Add a download:** click **New download** (or press `Ctrl+N`), paste the
  URL, check the filename, size and save folder, then start it now or set a
  date and time to schedule it. Batch mode accepts one URL per line; you can
  also drag links onto the window or copy a link and accept the prompt.
- **Expired link:** on a paused or failed download, choose **Refresh link**,
  paste a fresh URL for the same file, and it resumes from existing pieces.
- **Pause / resume:** use the buttons on the download card. Paused downloads
  keep their finished pieces, even across app restarts.
- **Queue:** downloads beyond your max-concurrent limit wait automatically
  and start as running downloads finish.
- **Categories:** new downloads land in a subfolder of your download folder
  based on file type, for example `~/Downloads/Video/`. Files that match no
  category go in the main folder. Existing files are never moved.
- **Search:** `Ctrl+F`, then type part of a filename or URL.
- **Card menu (three dots):** open file/folder, copy URL, copy file path,
  rename, redownload, refresh link, verify checksum, properties, delete.
- **Tray:** closing the window hides R-IDM to the system tray and downloads
  keep running. Use **Quit** in the tray menu to exit fully. Scheduled
  downloads need the app (or its tray icon) running to start on time.

## Settings

Settings open from the command bar as a full-window view with General,
Appearance and Browser tabs, and persist across restarts.

| Setting | Default | What it does |
| --- | --- | --- |
| Download folder | `~/Downloads` | Base folder; category subfolders are created inside it |
| Default segments | 8 | Workers per download, 1 to 32. More is not always faster; see the FAQ |
| Max concurrent downloads | 3 | How many downloads run at once before the rest queue |
| Speed limit | Unlimited | Combined cap for all downloads: 512 KB/s, 1, 2, 5 or 10 MB/s |
| Extension pairing code | Generated on first run | Masked display; Copy copies the real code into the Chrome extension popup to pair; regenerate to disconnect paired extensions |
| Detect clipboard links | On | Prompt when a copied download link is detected on focus |
| Start on system boot | Off | Launch R-IDM when the system starts |
| Theme | Dark | Light, dark, or follow the system |
| Accent color | Cobalt | Highlight color used across the UI |

## Privacy and security

- **Everything stays on your computer.** R-IDM has no account, no telemetry,
  no analytics and no server of its own. The only network requests it makes
  are the downloads you ask for.
- **The extension bridge is localhost-only.** The app listens on
  `127.0.0.1:17322`, which is reachable only from your own machine.
  It only accepts download requests from the paired extension, proven by a
  pairing code shown in Settings, and rejects web-page origins.
- **Cookies stay local.** When the extension passes site cookies to R-IDM,
  they travel over that localhost connection and are used only as a header on
  the request to the original download server, the same request your browser
  would have made. They are never sent anywhere else, held in memory only,
  and never written to disk: not in the download list, not in resume state.
  They are dropped when the download completes or the app closes, so after
  an app restart a paused logged-in download may need a fresh capture from
  the browser to resume.
- **Your data is local files.** The download list and settings are stored in
  the app's local storage; resume state is a small JSON file in the hidden
  `.ridm/` folder next to your downloads. Deleting those deletes the data.
- **Safe overwrite.** Replacing an existing file only happens after the new
  download completes successfully. Renaming a download never overwrites an
  existing file, and deleting an unfinished overwrite removes only the
  temporary partial file, never your original.
- **Filenames are sanitized.** Names suggested by servers or the browser are
  reduced to a safe basename, so a hostile `../../` filename cannot write
  outside your download folder.
- **Resume is validated.** Saved pieces are reused only if the file on the
  server still matches (ETag or Last-Modified). If it changed, the download
  restarts cleanly instead of mixing old and new pieces.

If you find a security issue, please do not post cookies, tokens or private
URLs in a public issue. Contact the maintainer through their
[GitHub profile](https://github.com/kaiumallimon) first.

## Known limitations

Honest list, so you know what you are getting:

- HTTP/HTTPS downloads only. No FTP, BitTorrent, or HLS/DASH video stream
  grabbing yet.
- Servers without byte-range support, and files under 1 MiB, download over a
  single connection. That is a server limitation, not a bug.
- The Chrome extension is manual-install only, and only tested in Chrome.
  Other Chromium browsers may work but are untested.
- Scheduled downloads need R-IDM running (tray is fine) to start on time.
- Release builds are not code-signed yet.
- No macOS build.

## Roadmap

Ideas being considered, roughly in order of interest. None of these are
promised, and community input in issues genuinely helps prioritize:

- Numbered URL patterns in batch downloads (`file01` to `file20`)
- Video grabber for pages with downloadable media
- Straggler hedging: duplicate-request the last slow pieces on a second
  connection and keep whichever finishes first
- macOS build in the release pipeline
- Signed Windows installer

## Build from source

### Requirements

- [Rust](https://rustup.rs) stable
- [Node.js](https://nodejs.org) 22
- The [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your
  operating system

On Debian/Ubuntu, the system libraries Tauri needs are:

```bash
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev \
  libappindicator3-dev librsvg2-dev patchelf
```

### Run and build

```bash
git clone https://github.com/kaiumallimon/r-idm.git
cd r-idm
npm ci

npm run tauri dev     # development build with hot reload
npm run tauri build   # release bundle for your OS
```

Release bundles land in `src-tauri/target/release/bundle/`. Tauri builds for
the operating system you run it on: build on Windows for the Windows
installer, on Linux for AppImage/deb/rpm. The release workflow does both in
CI, so you do not need both machines to cut a release.

Note that changing Rust code requires restarting `tauri dev`; frontend
changes hot-reload, engine changes do not.

### Run the checks

These are the same checks CI runs on every push and pull request:

```bash
npm run build                                          # frontend typecheck + build
cargo test --manifest-path crates/ridm-engine/Cargo.toml
cargo check --manifest-path src-tauri/Cargo.toml
node --check extension/background.js && node --check extension/popup.js
```

### Test the extension from source

1. Run the app: `npm run tauri dev`
2. In Chrome, open `chrome://extensions`, enable **Developer mode**, click
   **Load unpacked**, and select the `extension/` folder.
3. Pair it: copy the pairing code from R-IDM Settings into the extension
   popup and Save.
4. Download any file in Chrome, or right-click a link and choose
   **Download with R-IDM**. After changing extension code, click the reload
   icon on the extension card.

## Project structure

```text
r-idm/
├── crates/
│   └── ridm-engine/        # Standalone Rust download engine
│       └── src/
│           ├── lib.rs      # Probe, piece queue, resume, retry, limiter
│           └── main.rs     # ridm-cli, a small command-line test harness
├── src-tauri/              # Tauri app shell (Rust)
│   ├── src/lib.rs          # Commands, tray, notifications, extension bridge
│   └── tauri.conf.json     # App name, version, bundle settings
├── src/                    # Frontend (React + TypeScript)
│   ├── App.tsx             # Main window: list, queue, scheduler, settings
│   ├── capture.tsx         # Always-on-top capture dialog window
│   └── components/         # BoardUI components (source-owned)
├── extension/              # Chrome extension (Manifest V3, vanilla JS)
│   ├── background.js       # Download capture, context menus, cookie handoff
│   ├── popup.html/.js      # Capture toggle and app status
│   └── manifest.json
├── public/                 # Logo assets
├── .github/workflows/
│   ├── ci.yml              # Tests on every push and pull request
│   └── release.yml         # Builds and drafts a release on version tags
├── CHANGELOG.md
└── LICENSE                 # MIT
```

## Tech stack

| Layer | Technology |
| --- | --- |
| Download engine | Rust, tokio, reqwest (rustls) |
| App shell | Tauri 2 |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4 |
| UI components | BoardUI, React Aria Components, Remix Icon, Motion |
| Browser extension | Chrome Manifest V3, vanilla JavaScript |
| CI/CD | GitHub Actions |

## Contributing

Contributions are welcome: bug reports, fixes, features, documentation,
testing on hardware and distros the maintainer does not have, and ideas.
R-IDM is MIT licensed, and by contributing you agree that your contribution
is licensed under the same terms.

### Reporting bugs

Open an issue and include:

- R-IDM version, operating system and version
- What you did, what you expected, and what happened instead
- For download problems: the kind of server (for example, "file host that
  needs login"), file size, and segment count. **Never paste cookies, tokens
  or private/signed URLs** into an issue.
- A screenshot if the problem is visual

### Suggesting features

Open an issue describing the problem you want solved, not only the solution
you have in mind. For anything large, please discuss it in an issue before
writing code, so you do not spend hours on something that does not fit the
project's direction.

### Pull requests

1. Fork the repo and create a branch from `main`, for example
   `fix/resume-after-crash` or `feat/batch-download`.
2. Set up the project with the [build instructions](#build-from-source) and
   make your change. Keep it focused: one fix or feature per pull request.
3. Run all four checks listed under
   [Run the checks](#run-the-checks). CI runs them again on your pull
   request, on Linux.
4. If your change is user-visible, add a line under **Unreleased** in
   [CHANGELOG.md](CHANGELOG.md).
5. Open the pull request against `main`. Describe what changed, why, and how
   you tested it, including which operating system you tested on. Screenshots
   or a short clip help a lot for UI changes.

### Code guidelines

- **Rust:** follow the existing style of the crate you are touching. The
  engine (`crates/ridm-engine`) must stay UI-independent: no Tauri types, no
  window or notification logic in there. New engine behavior should come with
  a test where practical.
- **Frontend:** UI is built with BoardUI components. Prefer an existing
  component from `src/components/` over hand-building a lookalike, use the
  semantic color tokens instead of raw palette classes or hex values, and use
  the composite typography utilities. The full rules are in
  [AGENTS.md](AGENTS.md), and they apply to humans and AI assistants alike.
- **Extension:** plain JavaScript, no build step, no new permissions without
  a clear justification in the pull request. Every permission the extension
  asks for must be explainable to users in one sentence, like the table
  above.
- **Commits:** short conventional-style messages, matching the existing
  history: `feat: scheduler for downloads`, `fix: resume state after crash`,
  `ci: attach extension zip to releases`, `docs: rewrite readme`.
- **Scope:** please do not reformat or refactor unrelated code in the same
  pull request. It makes review slow and history hard to follow.

### Community expectations

Be kind and constructive. Assume good faith, critique code and ideas rather
than people, and remember this is a small project maintained in spare time:
reviews and replies may take a few days.

Good first contributions: testing a release on your distro or Windows
version and reporting back, improving this README, fixing a small UI papercut,
or picking up an issue labeled `good first issue` if one is available.

## Releases and versioning

R-IDM follows [Semantic Versioning](https://semver.org), and changes are
tracked in [CHANGELOG.md](CHANGELOG.md) in
[Keep a Changelog](https://keepachangelog.com) format.

Releases are automated with GitHub Actions:

1. After a version is published, the first change that follows bumps the
   version for the next release (kept in sync in `package.json`,
   `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`,
   `crates/ridm-engine/Cargo.toml` and `extension/manifest.json`), and every
   change adds its changelog entry in the same commit, under an
   **Unreleased** heading added with the first such entry (no empty
   placeholder is kept). Before tagging, that section is renamed to the
   version and date.
2. Pushing a `v*` tag (for example `v0.2.0`) starts the release workflow. It
   first verifies the tag matches the app version, and fails if it does not.
3. Linux and Windows builds run in parallel: AppImage, deb and rpm on Linux,
   NSIS installer on Windows.
4. The changelog section for that version becomes the release notes, and the
   Chrome extension is zipped and attached as `extension.zip`.
5. The release is created as a **draft**. The maintainer reviews the assets
   and notes, then publishes. Nothing reaches users unreviewed.

CI also runs on every push and pull request to `main`: frontend build,
engine tests, Tauri compile check, and extension syntax check.

## FAQ

**Why is the extension not on the Chrome Web Store?**
Manual installation keeps distribution simple and under the project's
control while R-IDM is young. The extension source is right here in the
`extension/` folder, and the release zip is built from it by CI, so you can
audit exactly what you are loading.

**More segments did not make my download faster. Why?**
Segmentation helps when a single connection cannot fill your line, for
example when a server throttles per connection. If one connection already
saturates your bandwidth, more workers add nothing, and too many can trigger
server rate limiting (HTTP 429). The default of 8 is a good balance; the
engine's piece queue already makes those 8 work as hard as possible.

**A download saved a login page instead of my file.**
That happens when the file needs your logged-in session and R-IDM did not get
the cookies, for example when pasting a URL by hand instead of capturing it
from Chrome. Install the extension and start the download from the browser so
the cookies are passed along.

**What happens if R-IDM or my computer crashes mid-download?**
Finished pieces are recorded in the resume state as they complete. When you
reopen R-IDM, the download comes back paused; resume it and only the missing
pieces are fetched again.

**Where do my files go?**
Into your download folder (default `~/Downloads`), sorted into `Video`,
`Music`, `Documents`, `Programs` or `Compressed` subfolders by file type.
Everything else goes in the main folder. You can change the base folder in
Settings.

**Closing the window did not stop my downloads. Is that a bug?**
No, that is the tray behavior: closing hides R-IDM and downloads continue.
Quit from the tray icon menu to exit completely.

**The AppImage will not start.**
Make sure it is executable (`chmod +x`), and that FUSE is installed on your
distro. If it still fails, run it from a terminal and include the output in a
bug report.

**Is R-IDM affiliated with Internet Download Manager (IDM)?**
No. R-IDM is an independent open source project inspired by the classic
download-manager workflow. It is not affiliated with or endorsed by Tonec
Inc., the makers of IDM.

## Acknowledgements

- [Tauri](https://tauri.app) for making a small, fast Rust desktop app
  possible
- [tokio](https://tokio.rs) and [reqwest](https://github.com/seanmonstar/reqwest)
  for the async engine underneath
- [BoardUI](https://www.boardui.com) for the component system behind the UI
- Everyone who tests builds, reports bugs, and contributes

## License

MIT, see [LICENSE](LICENSE). Copyright (c) 2026
[Kaium Al Limon](https://github.com/kaiumallimon).
