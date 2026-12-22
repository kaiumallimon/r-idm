const box = document.getElementById("capture");
chrome.storage.local.get({ capture: true }, ({ capture }) => { box.checked = capture; });
box.addEventListener("change", () => chrome.storage.local.set({ capture: box.checked }));
fetch("http://127.0.0.1:17322/ping")
  .then(() => { document.getElementById("status").textContent = "R-IDM app: running"; })
  .catch(() => { document.getElementById("status").textContent = "R-IDM app: not running"; });
