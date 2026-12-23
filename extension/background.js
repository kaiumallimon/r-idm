const BRIDGE = "http://127.0.0.1:17322";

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

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: "ridm-link", title: "Download with R-IDM", contexts: ["link"] });
  chrome.contextMenus.create({ id: "ridm-media", title: "Download with R-IDM", contexts: ["image", "video", "audio"] });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const url = info.linkUrl || info.srcUrl;
  if (!url) return;
  try { await sendToRidm(url, null, info.frameUrl || info.pageUrl || (tab && tab.url) || null); } catch { /* app not running */ }
});

chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  // Drive and similar sites often start the download from a blob: URL
  // while finalUrl is the real https link (or the reverse after a
  // redirect). Capture if EITHER is http(s); only skip when neither is.
  const candidate = [item.finalUrl, item.url].find((u) => /^https?:\/\//.test(u || ""));
  const filename = item.filename ? item.filename.split(/[\\/]/).pop() : null;
  if (!candidate) {
    recordCapture("skipped-non-http", item.finalUrl || item.url, filename);
    suggest(); return;
  }
  chrome.storage.local.get({ capture: true }, async ({ capture }) => {
    if (!capture) { recordCapture("toggle-off", candidate, filename); suggest(); return; }
    try {
      await sendToRidm(candidate, filename, item.referrer || null);
      recordCapture("captured", candidate, filename);
      chrome.downloads.cancel(item.id, () => chrome.downloads.erase({ id: item.id }));
    } catch (e) {
      const pairing = /pairing/i.test((e && e.message) || "");
      recordCapture(pairing ? "pairing" : "bridge-error", candidate, filename, e && e.message);
      suggest(); // R-IDM not running / unpaired, let Chrome download normally
    }
  });
  return true;
});
