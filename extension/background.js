const BRIDGE = "http://127.0.0.1:17322";

// Capture policy: ANY file Chrome downloads over http(s) is captured,
// regardless of extension, MIME type, or size (zip, exe, iso, unknown
// or missing extension, tiny files, query-string URLs, uppercase
// extensions). The only automatic-capture exclusions are downloads
// with no http(s) source at all (blob:/data:/file:/magnet: generated
// or local content the app cannot fetch, which Chrome keeps), the
// user capture toggle, and downloads started by this extension
// itself (loop prevention). If the bridge is unreachable or pairing
// is missing, Chrome downloads normally via suggest().
function isHttpUrl(url) {
  return /^https?:\/\//i.test(url || "");
}

function baseFilename(filename) {
  if (!filename) return null;
  const name = String(filename).split(/[\\/]/).pop().trim();
  return name && name !== "." && name !== ".." ? name : null;
}

// Drive and similar sites often start the download from a blob: URL
// while finalUrl is the real https link (or the reverse after a
// redirect). Capture if EITHER is http(s); only skip when neither is.
function candidateUrl(item) {
  return [item && item.finalUrl, item && item.url].find(isHttpUrl) || null;
}

function captureDecision(item, options) {
  const opts = options || {};
  const filename = baseFilename(item && item.filename);
  const url = candidateUrl(item || {});
  if (opts.ownExtensionId && item && item.byExtensionId === opts.ownExtensionId) {
    return { action: "skip", reason: "skipped-own-extension", url, filename };
  }
  if (!url) return { action: "skip", reason: "skipped-non-http", url: null, filename };
  if (opts.capture === false) return { action: "skip", reason: "toggle-off", url, filename };
  return { action: "capture", reason: "captured", url, filename };
}

function contextMenuUrl(info) {
  const url = info && (info.linkUrl || info.srcUrl);
  return isHttpUrl(url) ? url : null;
}

// Exposed for the node decision tests; harmless in the service worker.
globalThis.RIDM_CAPTURE = { isHttpUrl, baseFilename, candidateUrl, captureDecision, contextMenuUrl };

// Privacy-safe capture diagnostic: time, host, scheme, extension and
// decision only. Never the full URL (signed links), token or cookies.
async function recordCapture(decision, url, filename, error) {
  let host = "", scheme = "", ext = "";
  try {
    const u = new URL(url || "");
    host = u.hostname;
    scheme = u.protocol.replace(":", "");
    const name = filename || u.pathname;
    const m = /\.([A-Za-z0-9]{1,10})$/.exec(name.split("/").pop() || "");
    if (m) ext = m[1].toLowerCase();
  } catch { /* unparseable url, keep blanks */ }
  try {
    await chrome.storage.local.set({
      lastCapture: { at: Date.now(), decision, host, scheme, ext, error: error ? String(error).slice(0, 120) : "" },
    });
  } catch { /* diagnostics must never break capture */ }
}

async function sendToRidm(url, filename, referer) {
  let cookie = null;
  try {
    const cookies = await chrome.cookies.getAll({ url });
    if (cookies.length) cookie = cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  } catch { /* no cookie access */ }
  const { ridmToken } = await chrome.storage.local.get({ ridmToken: "" });
  if (!ridmToken) {
    await chrome.storage.local.set({ lastError: "pairing" });
    throw new Error("R-IDM pairing required");
  }
  // 3s timeout so a hung bridge lets Chrome fall back promptly via
  // suggest() instead of leaving the download stuck in limbo.
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3000);
  let res;
  try {
    res = await fetch(`${BRIDGE}/download`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-RIDM-Token": ridmToken },
      body: JSON.stringify({ url, filename: filename || null, cookie, referer: referer || null, userAgent: navigator.userAgent }),
      signal: ctrl.signal,
    });
  } finally { clearTimeout(timer); }
  if (res.status === 401) {
    await chrome.storage.local.set({ lastError: "pairing" });
    throw new Error("R-IDM pairing required");
  }
  if (!res.ok) throw new Error("R-IDM rejected the download");
  await chrome.storage.local.remove("lastError");
}

if (typeof chrome !== "undefined" && chrome.downloads) {
  chrome.runtime.onInstalled.addListener(() => {
    chrome.contextMenus.removeAll(() => {
      chrome.contextMenus.create({ id: "ridm-link", title: "Download with R-IDM", contexts: ["link"] });
      chrome.contextMenus.create({ id: "ridm-media", title: "Download with R-IDM", contexts: ["image", "video", "audio"] });
    });
  });

  // Explicit user action: sent even when automatic capture is off,
  // but only for http(s) links/media the app can actually fetch.
  chrome.contextMenus.onClicked.addListener(async (info, tab) => {
    const url = contextMenuUrl(info);
    if (!url) {
      recordCapture("skipped-non-http", (info && (info.linkUrl || info.srcUrl)) || "", null);
      return;
    }
    try {
      await sendToRidm(url, null, info.frameUrl || info.pageUrl || (tab && tab.url) || null);
      recordCapture("captured", url, null);
    } catch (e) {
      const pairing = /pairing/i.test((e && e.message) || "");
      recordCapture(pairing ? "pairing" : "bridge-error", url, null, e && e.message);
    }
  });

  chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
    const ownExtensionId = chrome.runtime && chrome.runtime.id;
    const preliminary = captureDecision(item, { capture: true, ownExtensionId });
    if (preliminary.action === "skip") {
      recordCapture(preliminary.reason, item.finalUrl || item.url, preliminary.filename);
      suggest();
      return;
    }
    chrome.storage.local.get({ capture: true }, async ({ capture }) => {
      const decision = captureDecision(item, { capture, ownExtensionId });
      if (decision.action === "skip") {
        recordCapture(decision.reason, decision.url, decision.filename);
        suggest();
        return;
      }
      try {
        await sendToRidm(decision.url, decision.filename, item.referrer || null);
        recordCapture("captured", decision.url, decision.filename);
        chrome.downloads.cancel(item.id, () => chrome.downloads.erase({ id: item.id }));
      } catch (e) {
        const pairing = /pairing/i.test((e && e.message) || "");
        recordCapture(pairing ? "pairing" : "bridge-error", decision.url, decision.filename, e && e.message);
        suggest(); // R-IDM not running / unpaired, let Chrome download normally
      }
    });
    return true;
  });
}
