import React, { useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { categoryDir } from "./categories";
import "@fontsource-variable/inter";
import "@fontsource-variable/bricolage-grotesque";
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
  const referer = params.get("referer") || undefined;
  const userAgent = params.get("userAgent") || undefined;
  const [scheduleOn, setScheduleOn] = useState(false);
  const [schedDate, setSchedDate] = useState(() => new Date().toLocaleDateString("en-CA"));
  const [schedTime, setSchedTime] = useState("");
  const scheduleWhen = (() => {
    if (!scheduleOn || !schedTime) return 0;
    const today = new Date().toLocaleDateString("en-CA");
    let when = new Date(`${schedDate || today}T${schedTime}`).getTime();
    if (when <= Date.now() && (schedDate || today) === today) when += 86400000;
    return when;
  })();
  const [info, setInfo] = useState<{ filename: string; size: number | null; supportsRange: boolean } | null>(null);
  const [filename, setFilename] = useState("");
  const [folder, setFolder] = useState(() => localStorage.getItem("ridm-dir") ?? "");
  useEffect(() => {
    // Never use a literal "~/Downloads": relative paths resolve against
    // the app working directory and create a real "~" folder there.
    invoke<string>("default_download_dir").then((def) => {
      const home = def.replace(/\/Downloads$/, "");
      setFolder((cur) => {
        if (!cur) return def;
        if (cur === "~") return home;
        if (cur.startsWith("~/") || cur.startsWith("~\\")) return home + cur.slice(1).replace(/\\/g, "/");
        return cur;
      });
    }).catch(() => {});
  }, []);
  const finalDir = categoryDir(folder, filename.trim() || info?.filename || "download");

  useEffect(() => {
    invoke<{ filename: string; size: number | null; supports_range: boolean }>("probe_url", { url, cookie, referer, userAgent })
      .then((p) => { const name = givenName || p.filename; setInfo({ filename: name, size: p.size, supportsRange: p.supports_range }); setFilename((cur) => cur || name); })
      .catch(() => { const name = givenName || url.split("/").pop() || "download"; setInfo({ filename: name, size: null, supportsRange: false }); setFilename((cur) => cur || name); });
  }, []);

  const close = () => getCurrentWindow().close();
  const start = async () => {
    if (!info) return;
    const when = scheduleWhen;
    await emit("capture-confirmed", { url, filename: filename.trim() || info.filename, size: info.size, supportsRange: info.supportsRange, cookie, referer, userAgent, folder: finalDir, scheduledAt: when > Date.now() ? when : undefined });
    close();
  };

  return (
    <div className="h-full overflow-hidden bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100 select-none flex flex-col">
      <div className="flex items-center gap-3 px-5 py-4 border-b border-zinc-200 dark:border-zinc-800">
        <img src="/r-idm-relay-light.svg" alt="R-IDM" className="size-10 rounded-xl dark:hidden" /><img src="/r-idm-relay-dark.svg" alt="R-IDM" className="size-10 rounded-xl hidden dark:block" />
        <div className="min-w-0">
          <h1 className="text-base font-semibold leading-tight">Download with R-IDM</h1>
          <p className="text-xs text-zinc-500 truncate">{(() => { try { return new URL(url).hostname; } catch { return info ? "Ready" : "Probing..."; } })()}</p>
        </div>
      </div>
      <div className="px-5 py-4 flex-1">
        <label className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">File name</label>
        <input value={filename} onChange={(e) => setFilename(e.target.value)} placeholder={info ? info.filename : "Probing..."} aria-label="File name"
          className="mt-1.5 mb-3 w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2 text-sm outline-none focus:border-[var(--ridm-accent)]" />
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
        <div className="mt-3">
          <label className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Save to</label>
          <div className="mt-1.5 flex gap-2">
            <input value={folder} onChange={(e) => setFolder(e.target.value)} aria-label="Save folder"
              className="flex-1 min-w-0 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2 text-sm outline-none focus:border-[var(--ridm-accent)]" />
            <button onClick={async () => { const picked = await openDialog({ directory: true, defaultPath: folder }); if (typeof picked === "string") setFolder(picked); }}
              className="shrink-0 px-3.5 py-2 rounded-xl text-sm font-medium bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700">Browse</button>
          </div>
          <p className="text-xs text-zinc-500 mt-1.5 break-all">{finalDir}</p>
        </div>
      </div>
      <div className="px-5 pb-4">
        <button onClick={() => setScheduleOn((v) => !v)} aria-pressed={scheduleOn} className="flex items-center gap-2.5 text-sm font-medium">
          <span className={`relative w-9 h-5 rounded-full transition-colors ${scheduleOn ? "bg-[var(--ridm-accent)]" : "bg-zinc-300 dark:bg-zinc-700"}`}>
            <span className={`absolute top-0.5 size-4 rounded-full bg-white transition-all ${scheduleOn ? "left-[18px]" : "left-0.5"}`} />
          </span>
          Schedule for later
        </button>
        {scheduleOn && (
        <div className="mt-2 grid grid-cols-2 gap-3">
                      <input type="date" aria-label="Schedule date" value={schedDate} onChange={(e) => setSchedDate(e.target.value)} className="mt-1.5 w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2 text-sm outline-none focus:border-[var(--ridm-accent)] dark:[color-scheme:dark]" />
                      <input type="time" aria-label="Schedule time" value={schedTime} onChange={(e) => setSchedTime(e.target.value)} className="mt-1.5 w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2 text-sm outline-none focus:border-[var(--ridm-accent)] dark:[color-scheme:dark]" />
                    </div>
        )}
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
