const BRIDGE = "http://127.0.0.1:17322";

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
  const res = await fetch(`${BRIDGE}/download`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-RIDM-Token": ridmToken },
    body: JSON.stringify({ url, filename: filename || null, cookie, referer: referer || null, userAgent: navigator.userAgent }),
  });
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
  // Only capture real http(s) downloads, skip tiny/blob/data
  if (!/^https?:\/\//.test(item.url)) { suggest(); return; }
  chrome.storage.local.get({ capture: true }, async ({ capture }) => {
    if (!capture) { suggest(); return; }
    try {
      await sendToRidm(item.finalUrl || item.url, item.filename ? item.filename.split(/[\\/]/).pop() : null, item.referrer || null);
      chrome.downloads.cancel(item.id, () => chrome.downloads.erase({ id: item.id }));
    } catch {
      suggest(); // R-IDM not running, let Chrome download normally
    }
  });
  return true;
});
