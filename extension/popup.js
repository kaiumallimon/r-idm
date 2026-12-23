const title = document.getElementById("title");
const connectedView = document.getElementById("connectedView");
const pairView = document.getElementById("pairView");
const captureBtn = document.getElementById("capture");
const tokenInput = document.getElementById("token");
const pairState = document.getElementById("pairState");
const appState = document.getElementById("appState");
const statusEl = document.getElementById("status");

let capture = true;
let paired = false;
let pairingError = false;
let changingCode = false;
let appRunning = null;

const DECISIONS = {
  captured: "captured",
  "skipped-non-http": "skipped, not an http(s) link",
  "skipped-own-extension": "skipped, started by R-IDM extension",
  "toggle-off": "skipped, capture is off",
  pairing: "not captured, pairing required",
  "bridge-error": "not captured, app unreachable",
};

function showLastCapture(lc) {
  const el = document.getElementById("lastCapture");
  if (!lc || !lc.at) {
    el.textContent = "No downloads captured yet.";
    return;
  }
  const time = new Date(lc.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const what = [lc.host, lc.ext ? "." + lc.ext : ""].filter(Boolean).join(" ");
  el.textContent = "Last: " + (DECISIONS[lc.decision] || lc.decision) + (what ? " " + what : "") + " · " + time;
}

function render() {
  const showPair = !paired || pairingError || changingCode;
  connectedView.hidden = showPair;
  pairView.hidden = !showPair;
  title.textContent = showPair ? "Pair R-IDM" : appRunning ? "R-IDM · Connected" : "R-IDM";
  captureBtn.textContent = capture ? "On" : "Off";
  captureBtn.setAttribute("aria-checked", String(capture));

  if (appRunning === null) {
    statusEl.textContent = "Checking app…";
    statusEl.hidden = false;
  } else if (appRunning) {
    statusEl.hidden = true;
  } else {
    statusEl.textContent = "App not running. Start R-IDM, then try again.";
    statusEl.hidden = false;
  }

  appState.hidden = true;
  if (pairingError) {
    pairState.textContent = "Pairing required. Paste the current code from Settings › Browser.";
    pairState.hidden = false;
  } else {
    pairState.hidden = true;
  }
  if (showPair) tokenInput.value = "";
}

// The stored code is never rendered back into the DOM. When paired, the
// input vanishes entirely; "Change code" brings back an empty masked field.
chrome.storage.local.get(
  { capture: true, ridmToken: "", lastError: "", lastCapture: null },
  ({ capture: storedCapture, ridmToken, lastError, lastCapture }) => {
    capture = storedCapture;
    paired = Boolean(ridmToken);
    pairingError = lastError === "pairing";
    showLastCapture(lastCapture);
    render();
  },
);

captureBtn.addEventListener("click", async () => {
  capture = !capture;
  render();
  await chrome.storage.local.set({ capture });
});

async function saveCode() {
  const ridmToken = tokenInput.value.trim();
  if (!ridmToken) return;
  await chrome.storage.local.set({ ridmToken });
  await chrome.storage.local.remove("lastError");
  tokenInput.value = "";
  paired = true;
  pairingError = false;
  changingCode = false;
  render();
}

document.getElementById("save").addEventListener("click", saveCode);
tokenInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") saveCode();
});

document.getElementById("change").addEventListener("click", () => {
  changingCode = true;
  tokenInput.value = "";
  render();
  tokenInput.focus();
});

fetch("http://127.0.0.1:17322/ping")
  .then((res) => {
    appRunning = res.ok;
    render();
  })
  .catch(() => {
    appRunning = false;
    render();
  });
