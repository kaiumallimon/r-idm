# R-IDM Chrome extension

1. Run R-IDM (`npm run tauri dev`).
2. Chrome: open `chrome://extensions`, enable Developer mode.
3. Load unpacked, select this `extension/` folder.
4. Pair the extension: in R-IDM open Settings, copy the pairing code, click the R-IDM extension icon in Chrome, paste the code and Save.
5. Download any file in Chrome, or right-click a link: "Download with R-IDM".
6. R-IDM shows the download dialog. If R-IDM is not running or not paired, Chrome downloads normally.

The pairing code proves to the app that requests come from your extension.
If you regenerate the code in R-IDM Settings, paste the new code here again.
