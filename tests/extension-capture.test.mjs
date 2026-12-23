// Decision-logic tests for extension capture: any http(s) file type
// is captured; only non-http sources, the toggle, and this
// extension's own downloads are skipped.
// Run: node tests/extension-capture.test.mjs
import { readFileSync } from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const source = readFileSync(new URL("../extension/background.js", import.meta.url), "utf8");
const sandbox = { console, URL, setTimeout, clearTimeout };
sandbox.globalThis = sandbox;
vm.runInNewContext(source, sandbox);
const { captureDecision, contextMenuUrl } = sandbox.RIDM_CAPTURE;
assert.ok(captureDecision && contextMenuUrl, "helpers exposed");

const own = "abcdefghijklmnopabcdefghijklmnop";
const decide = (item, capture = true) => captureDecision(item, { capture, ownExtensionId: own });
const captured = (item) => assert.equal(decide(item).action, "capture", JSON.stringify(item));
const skipped = (item, reason, capture = true) => {
  const d = decide(item, capture);
  assert.equal(d.action, "skip", JSON.stringify(item));
  assert.equal(d.reason, reason, JSON.stringify(item));
};

// Any extension / MIME / size captures.
for (const name of ["a.zip", "setup.exe", "disk.iso", "weird.xyz", "noext", "REPORT.PDF", "song.MP3", "archive.tar.gz", "photo.heic", ".hidden"]) {
  captured({ url: `https://example.com/files/${name}`, finalUrl: `https://example.com/files/${name}`, filename: name, mime: "application/octet-stream", fileSize: 12 });
}
captured({ url: "https://example.com/dl?id=42&token=x", finalUrl: "https://example.com/dl?id=42&token=x", filename: "", mime: "text/html", fileSize: -1 });
captured({ url: "http://example.com/tiny.txt", finalUrl: "http://example.com/tiny.txt", filename: "tiny.txt", fileSize: 1 });
captured({ url: "HTTPS://example.com/UPPER.ZIP", finalUrl: "", filename: "UPPER.ZIP" });
// blob start with https final (Drive), and https start redirecting via blob final.
captured({ url: "blob:https://drive.example.com/123", finalUrl: "https://download.example.com/file.rar", filename: "file.rar" });
captured({ url: "https://example.com/file.xlsx", finalUrl: "blob:https://example.com/456", filename: "file.xlsx" });
// Windows path filename reduces to basename; missing filename stays null for app probe.
assert.equal(decide({ url: "https://e.com/a.zip", filename: "C:\\Users\\x\\Downloads\\a.zip" }).filename, "a.zip");
assert.equal(decide({ url: "https://e.com/a.zip", filename: "" }).filename, null);

// Non-http only sources stay with Chrome.
skipped({ url: "blob:https://example.com/123", finalUrl: "blob:https://example.com/123", filename: "generated.csv" }, "skipped-non-http");
skipped({ url: "data:text/csv;base64,YSxi", finalUrl: "", filename: "data.csv" }, "skipped-non-http");
skipped({ url: "file:///home/user/file.zip", finalUrl: "", filename: "file.zip" }, "skipped-non-http");
skipped({ url: "magnet:?xt=urn:btih:abc", finalUrl: "", filename: "" }, "skipped-non-http");
skipped({ url: "", finalUrl: "", filename: "x.zip" }, "skipped-non-http");
// Toggle off and own-extension downloads skip; other extensions' downloads capture.
skipped({ url: "https://e.com/a.zip", filename: "a.zip" }, "toggle-off", false);
skipped({ url: "https://e.com/a.zip", filename: "a.zip", byExtensionId: own }, "skipped-own-extension");
captured({ url: "https://e.com/a.zip", filename: "a.zip", byExtensionId: "otherextensionotherextension12" });

// Context menu: any http(s) link/media, nothing else.
assert.equal(contextMenuUrl({ linkUrl: "https://e.com/unknown.xyz" }), "https://e.com/unknown.xyz");
assert.equal(contextMenuUrl({ srcUrl: "https://e.com/video" }), "https://e.com/video");
assert.equal(contextMenuUrl({ linkUrl: "magnet:?xt=urn:btih:abc" }), null);
assert.equal(contextMenuUrl({ linkUrl: "javascript:alert(1)" }), null);
assert.equal(contextMenuUrl({ srcUrl: "blob:https://e.com/1" }), null);
assert.equal(contextMenuUrl({}), null);

console.log("extension-capture: all tests passed");
