import React, { useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import "./index.css";

const savedTheme = localStorage.getItem("ridm-theme") ?? "dark";
if (savedTheme === "dark" || (savedTheme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches)) {
  document.documentElement.classList.add("dark");
}
const accent = localStorage.getItem("ridm-accent");
if (accent) document.documentElement.style.setProperty("--ridm-accent", accent);

function fmt(bytes: number | null): string {
  if (bytes == null) return "unknown";
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${(bytes / 1073741824).toFixed(2)} GB`;
}

function Capture() {
  const params = new URLSearchParams(location.search);
  const url = params.get("url") ?? "";
  const givenName = params.get("filename") || null;
  const cookie = params.get("cookie") || undefined;
  const [info, setInfo] = useState<{ filename: string; size: number | null; supportsRange: boolean } | null>(null);
  const dir = localStorage.getItem("ridm-dir") ?? "~/Downloads";

  useEffect(() => {
    invoke<{ filename: string; size: number | null; supports_range: boolean }>("probe_url", { url, cookie })
      .then((p) => setInfo({ filename: givenName || p.filename, size: p.size, supportsRange: p.supports_range }))
      .catch(() => setInfo({ filename: givenName || url.split("/").pop() || "download", size: null, supportsRange: false }));
  }, []);

  const close = () => getCurrentWindow().close();
  const start = async () => {
    if (!info) return;
    await emit("capture-confirmed", { url, filename: info.filename, size: info.size, supportsRange: info.supportsRange, cookie });
    close();
  };

  return (
    <div className="h-screen bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100 p-5 select-none flex flex-col">
      <div className="flex items-center gap-2.5"><img src="/r-idm-relay-light.svg" alt="R-IDM" className="size-8 rounded-lg dark:hidden" /><img src="/r-idm-relay-dark.svg" alt="R-IDM" className="size-8 rounded-lg hidden dark:block" /><h1 className="text-base font-semibold">Download with R-IDM</h1></div>
      <p className="text-sm font-medium break-all mt-2">{info ? info.filename : "Probing..."}</p>
      <dl className="space-y-2 text-sm mt-4 flex-1">
        <div className="flex justify-between"><dt className="text-zinc-500">Size</dt><dd>{info ? fmt(info.size) : "..."}</dd></div>
        <div><dt className="text-zinc-500 mb-0.5">Save to</dt><dd className="break-all text-xs">{dir}</dd></div>
      </dl>
      <div className="flex justify-end gap-2">
        <button onClick={close} className="px-4 py-2 rounded-lg text-sm border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900">Cancel</button>
        <button onClick={start} disabled={!info} className="px-4 py-2 rounded-lg text-sm font-semibold bg-[var(--ridm-accent)] text-zinc-950 hover:opacity-90 disabled:opacity-50">Start download</button>
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode><Capture /></React.StrictMode>,
);
