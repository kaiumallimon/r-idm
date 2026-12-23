const box = document.getElementById("capture");
const tokenInput = document.getElementById("token");
const pairRow = document.getElementById("pairRow");
const pairHelp = document.getElementById("pairHelp");
const pairState = document.getElementById("pairState");
const changeBtn = document.getElementById("change");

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

// The stored code is never rendered back into the DOM. When paired, the
// input vanishes entirely; "Change code" brings back an empty masked field.
function setPairedUI(paired) {
  pairRow.hidden = paired;
  pairHelp.hidden = paired;
  changeBtn.hidden = !paired;
  if (paired) tokenInput.value = "";
}

chrome.storage.local.get({ capture: true, ridmToken: "", lastError: "" }, ({ capture, ridmToken, lastError }) => {
  box.checked = capture;
  setPairedUI(Boolean(ridmToken) && lastError !== "pairing");
  showPairState(ridmToken, lastError);
});
box.addEventListener("change", () => chrome.storage.local.set({ capture: box.checked }));
document.getElementById("save").addEventListener("click", async () => {
  const ridmToken = tokenInput.value.trim();
  if (!ridmToken) return;
  await chrome.storage.local.set({ ridmToken });
  await chrome.storage.local.remove("lastError");
  tokenInput.value = "";
  setPairedUI(true);
  showPairState(ridmToken, "");
});
changeBtn.addEventListener("click", () => {
  setPairedUI(false);
  tokenInput.value = "";
  tokenInput.focus();
});
fetch("http://127.0.0.1:17322/ping")
  .then(() => { document.getElementById("status").textContent = "R-IDM app: running"; })
  .catch(() => { document.getElementById("status").textContent = "R-IDM app: not running"; });
