const box = document.getElementById("capture");
const tokenInput = document.getElementById("token");
const pairState = document.getElementById("pairState");

function showPairState(ridmToken, lastError) {
  if (lastError === "pairing") {
    pairState.textContent = "Pairing required: code missing or outdated.";
    pairState.style.color = "#f87171";
  } else if (ridmToken) {
    pairState.textContent = "Paired with R-IDM app.";
    pairState.style.color = "#34d399";
  } else {
    pairState.textContent = "Not paired yet.";
    pairState.style.color = "#a1a1aa";
  }
}

chrome.storage.local.get({ capture: true, ridmToken: "", lastError: "" }, ({ capture, ridmToken, lastError }) => {
  box.checked = capture;
  if (ridmToken) tokenInput.value = ridmToken;
  showPairState(ridmToken, lastError);
});
box.addEventListener("change", () => chrome.storage.local.set({ capture: box.checked }));
document.getElementById("save").addEventListener("click", async () => {
  const ridmToken = tokenInput.value.trim();
  await chrome.storage.local.set({ ridmToken });
  await chrome.storage.local.remove("lastError");
  showPairState(ridmToken, "");
});
fetch("http://127.0.0.1:17322/ping")
  .then(() => { document.getElementById("status").textContent = "R-IDM app: running"; })
  .catch(() => { document.getElementById("status").textContent = "R-IDM app: not running"; });
