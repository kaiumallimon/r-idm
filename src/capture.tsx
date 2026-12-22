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
const accents: Record<string, string> = { Emerald: "#10b981", Blue: "#3b82f6", Violet: "#8b5cf6", Rose: "#f43f5e", Amber: "#f59e0b", Cyan: "#06b6d4" };
document.documentElement.style.setProperty("--ridm-accent", accents[localStorage.getItem("ridm-accent") ?? "Emerald"] ?? accents.Emerald);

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
  const [schedDate, setSchedDate] = useState(() => new Date().toLocaleDateString("en-CA"));
  const [schedTime, setSchedTime] = useState("");
  const scheduleWhen = (() => {
    if (!schedTime) return 0;
    const today = new Date().toLocaleDateString("en-CA");
    let when = new Date(`${schedDate || today}T${schedTime}`).getTime();
    if (when <= Date.now() && (schedDate || today) === today) when += 86400000;
    return when;
  })();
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
    const when = scheduleWhen;
    await emit("capture-confirmed", { url, filename: info.filename, size: info.size, supportsRange: info.supportsRange, cookie, scheduledAt: when > Date.now() ? when : undefined });
    close();
  };

  return (
    <div className="h-full overflow-hidden bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100 select-none flex flex-col">
      <div className="flex items-center gap-3 px-5 py-4 border-b border-zinc-200 dark:border-zinc-800">
        <img src="/r-idm-relay-light.svg" alt="R-IDM" className="size-10 rounded-xl dark:hidden" /><img src="/r-idm-relay-dark.svg" alt="R-IDM" className="size-10 rounded-xl hidden dark:block" />
        <div className="min-w-0">
          <h1 className="text-base font-semibold leading-tight">Download with R-IDM</h1>
          <p className="text-xs text-zinc-500 truncate">{info ? info.filename : "Probing..."}</p>
        </div>
      </div>
      <div className="px-5 py-4 flex-1">
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-3">
            <p className="text-[11px] font-medium text-zinc-500">Size</p>
            <p className="text-sm font-semibold mt-1">{info ? fmt(info.size) : "..."}</p>
          </div>
          <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-3">
            <p className="text-[11px] font-medium text-zinc-500">Resume support</p>
            <p className="text-sm font-semibold mt-1">{info ? (info.supportsRange ? "Yes" : "No") : "..."}</p>
          </div>
        </div>
        <div className="mt-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-3">
          <p className="text-[11px] font-medium text-zinc-500">Save to</p>
          <p className="text-xs font-medium mt-1 break-all">{dir}</p>
        </div>
      </div>
      <div className="px-5 pb-4">
        <label className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Schedule for later (optional)</label>
        <div className="mt-2 grid grid-cols-2 gap-3">
                      <input type="date" aria-label="Schedule date" value={schedDate} onChange={(e) => setSchedDate(e.target.value)} className="mt-1.5 w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2 text-sm outline-none focus:border-[var(--ridm-accent)] dark:[color-scheme:dark]" />
                      <input type="time" aria-label="Schedule time" value={schedTime} onChange={(e) => setSchedTime(e.target.value)} className="mt-1.5 w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2 text-sm outline-none focus:border-[var(--ridm-accent)] dark:[color-scheme:dark]" />
                    </div>
      </div>
      <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900/40">
        <button onClick={close} className="px-4 py-2 rounded-lg text-sm border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 hover:bg-zinc-100 dark:hover:bg-zinc-900">Cancel</button>
        <button onClick={start} disabled={!info} className="px-4 py-2 rounded-lg text-sm font-semibold bg-[var(--ridm-accent)] text-zinc-950 hover:opacity-90 disabled:opacity-50">{scheduleWhen > Date.now() ? "Schedule download" : "Start download"}</button>
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode><Capture /></React.StrictMode>,
);
