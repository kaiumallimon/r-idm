import React, { useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { RiFolderOpenLine } from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { categoryDir } from "./categories";
import { applyStoredAppearance } from "@/lib/appearance";
import { sanitizeFilename } from "@/lib/download";
import "@fontsource-variable/inter";
import "@fontsource-variable/bricolage-grotesque";
import "./index.css";

// Same stored theme + accent as the main window (data-accent, theme.css).
applyStoredAppearance();

function fmt(bytes: number | null): string {
  if (bytes == null) return "Unknown size";
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${(bytes / 1073741824).toFixed(2).replace(/\.?0+$/, "")} GB`;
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
  const cleanName = sanitizeFilename(filename.trim() || info?.filename || "download");
  const finalDir = categoryDir(folder, cleanName);

  useEffect(() => {
    invoke<{ filename: string; size: number | null; supports_range: boolean }>("probe_url", { url, cookie, referer, userAgent })
      .then((p) => { const name = sanitizeFilename(givenName || p.filename); setInfo({ filename: name, size: p.size, supportsRange: p.supports_range }); setFilename((cur) => cur || name); })
      .catch(() => { const name = sanitizeFilename(givenName || url.split("/").pop() || "download"); setInfo({ filename: name, size: null, supportsRange: false }); setFilename((cur) => cur || name); });
  }, []);

  // design.md s7 Capture: 460x540, growing to 620 high while Later is open.
  useEffect(() => {
    getCurrentWindow().setSize(new LogicalSize(460, scheduleOn ? 620 : 540)).catch(() => {});
  }, [scheduleOn]);

  const close = () => getCurrentWindow().close();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const scheduleInvalid = scheduleOn && scheduleWhen <= Date.now();
  const start = async () => {
    if (!info || scheduleInvalid) return;
    const when = scheduleWhen;
    await emit("capture-confirmed", { url, filename: cleanName, size: info.size, supportsRange: info.supportsRange, cookie, referer, userAgent, folder: finalDir, scheduledAt: when > Date.now() ? when : undefined });
    close();
  };

  const host = (() => { try { return new URL(url).hostname; } catch { return ""; } })();
  const meta = [host, info ? (info.supportsRange ? "resumable" : "not resumable") : "checking link…"]
    .filter(Boolean).join(" · ");

  return (
    <div className="flex h-full flex-col gap-4 overflow-hidden bg-ridm-ground p-5 text-ridm-text select-none">
      <section className="rounded-[24px] bg-ridm-panel p-[22px] text-ridm-panel-text">
        <div className="text-size-hero">{info ? fmt(info.size) : "Checking…"}</div>
        <h1 className="mt-2 truncate text-ridm-title" title={info?.filename ?? givenName ?? undefined}>
          {info?.filename ?? givenName ?? "Checking link…"}
        </h1>
        <p className="mt-0.5 truncate text-ridm-body text-ridm-panel-muted">{meta}</p>
      </section>

      <div className="flex flex-col gap-1">
        <span className="text-ridm-body text-ridm-muted">File name</span>
        <Input size="capture" aria-label="File name" value={filename} onChange={setFilename}
          onBlur={() => { if (filename.trim()) setFilename(sanitizeFilename(filename)); }}
          placeholder={info ? info.filename : "Checking link…"} spellCheck="false"
          fieldClassName="bg-ridm-surface hover:bg-ridm-surface" />
      </div>

      <div className="flex flex-col gap-1">
        <button type="button" aria-label={`Save folder: ${folder || "Downloads"}. Change`}
          onClick={async () => {
            const picked = await openDialog({ directory: true, defaultPath: folder });
            if (typeof picked === "string") setFolder(picked);
          }}
          className="flex h-14 w-full cursor-default items-center justify-between gap-3 rounded-[16px] bg-ridm-surface px-4 text-left transition-colors duration-150 ease-out outline-none hover:bg-ridm-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ridm-accent-text active:scale-[0.98]">
          <span className="min-w-0 truncate text-ridm-body" title={folder}>{folder || "Downloads"}</span>
          <span className="flex shrink-0 items-center gap-1.5 text-ridm-button text-ridm-accent-text">
            <RiFolderOpenLine className="size-4" aria-hidden />Change
          </span>
        </button>
        <p className="text-ridm-body break-all text-ridm-muted select-text">Saves to {finalDir}</p>
      </div>

      <div className="mt-auto flex flex-col gap-3">
        {scheduleOn && (
          <div className="flex flex-col gap-1">
            <div className="grid grid-cols-2 gap-2.5">
              <Input type="date" aria-label="Schedule date" value={schedDate} onChange={setSchedDate}
                fieldClassName="bg-ridm-surface hover:bg-ridm-surface" />
              <Input type="time" aria-label="Schedule time" value={schedTime} onChange={setSchedTime}
                fieldClassName="bg-ridm-surface hover:bg-ridm-surface" />
            </div>
            <p className="text-ridm-body text-ridm-muted" role={scheduleInvalid && schedTime ? "alert" : undefined}>
              {!schedTime
                ? "Pick a time to schedule this download."
                : scheduleInvalid
                  ? "That time has passed. Pick a future time."
                  : `Starts ${new Date(scheduleWhen).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}.`}
            </p>
          </div>
        )}
        <div className="flex gap-2">
          <Button variant="secondary-on-ground" aria-pressed={scheduleOn}
            onClick={() => setScheduleOn((v) => !v)}>
            Later…
          </Button>
          <Button variant="ghost" onClick={close}>Cancel</Button>
          <Button variant="primary" className="flex-1" disabled={!info || scheduleInvalid} onClick={start}>
            {scheduleOn ? "Schedule download" : "Download now"}
          </Button>
        </div>
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode><Capture /></React.StrictMode>,
);
