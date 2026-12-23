import type { Dispatch, SetStateAction } from "react";
import { openPath, revealItemInDir } from "@tauri-apps/plugin-opener";
import { Chip } from "@/components/base/badges/chip";
import { categoryOf } from "@/categories";
import { algoLabel, destDirOf, fmt, fmtEta, friendlyError, type Download, type Status } from "@/lib/download";
import { FileIcon, RowMenu, SpeedGraph } from "@/components/download-bits";
import type { StartDownload } from "@/hooks/useDownloads";
import {
  RiAddLine, RiPauseLine, RiPlayLine, RiFolderOpenLine, RiDeleteBinLine,
  RiLinksLine, RiErrorWarningLine, RiTimeLine, RiExternalLinkLine,
} from "@remixicon/react";

interface DownloadListProps {
  visible: Download[];
  dir: string;
  onNewDownload: () => void;
  start: StartDownload;
  pause: (d: Download) => Promise<void>;
  setDownloads: Dispatch<SetStateAction<Download[]>>;
  onDeleteRequest: (d: Download) => void;
  onRenameRequest: (d: Download) => void;
  onVerifyRequest: (d: Download) => void;
  onRefreshRequest: (d: Download) => void;
  onProperties: (d: Download) => void;
}

export function DownloadList({
  visible, dir, onNewDownload, start, pause, setDownloads,
  onDeleteRequest, onRenameRequest, onVerifyRequest, onRefreshRequest, onProperties,
}: DownloadListProps) {
  return (
      <main className="ridm-scroll px-6 pt-24 pb-4 space-y-3 flex-1 overflow-y-auto">
        {visible.length === 0 && (
          <div className="flex flex-col items-center justify-center py-24 text-center">
            <img src="/r-idm-relay-light.svg" alt="R-IDM" className="size-16 rounded-2xl mb-5 dark:hidden" /><img src="/r-idm-relay-dark.svg" alt="R-IDM" className="size-16 rounded-2xl mb-5 hidden dark:block" />
            <h3 className="text-base font-semibold mb-1">No downloads yet</h3>
            <p className="text-sm text-zinc-500 max-w-xs">Segmented, resumable downloads with dynamic pieces.</p>
            <button onClick={() => onNewDownload()} className="mt-5 flex items-center gap-1.5 bg-[var(--ridm-accent)] hover:opacity-90 text-zinc-950 font-semibold text-sm px-4 py-2 rounded-lg"><RiAddLine className="size-4" />New download</button>
          </div>
        )}
        {visible.map((d) => {
          const pct = d.size ? Math.min(100, (d.downloaded / d.size) * 100) : 0;
          const eta = d.speed > 0 && d.size ? (d.size - d.downloaded) / d.speed : null;
          if (d.status === "completed") {
            const cat = categoryOf(d.filename) ?? "Others";
            let host = "";
            try { host = new URL(d.url).hostname; } catch { /* ignore */ }
            const openFolder = () => revealItemInDir(`${destDirOf(d, dir)}/${d.filename}`).catch((e) => alert(friendlyError(e, "open the folder")));
            const openFile = () => openPath(`${destDirOf(d, dir)}/${d.filename}`).catch((e) => alert(friendlyError(e, "open the file")));
            return (
              <div key={d.id} onClick={openFolder} title="Open folder"
                className="group relative overflow-hidden bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-3 flex items-center gap-3 cursor-pointer hover:border-zinc-300 dark:hover:border-zinc-700 animate-[ridm-in_.25s_ease]">
                <FileIcon filename={d.filename} completed />
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-[15px] truncate">{d.filename}</p>
                  <p className="text-xs text-zinc-500 truncate mt-0.5">
                    {fmt(d.size)} · {cat}{host ? ` · ${host}` : ""}{d.completedAt ? ` · ${new Date(d.completedAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : ""}
                    {d.checksumStatus === "verified" && <span className="ml-2 font-semibold text-emerald-500">✓ {algoLabel(d.checksumAlgo)} verified</span>}
                    {d.checksumStatus === "mismatch" && <span className="ml-2 font-semibold text-red-500">Checksum mismatch</span>}
                  </p>
                </div>
                <button onClick={(e) => { e.stopPropagation(); openFile(); }}
                  className="shrink-0 inline-flex items-center gap-1.5 text-sm font-semibold px-3 py-1.5 rounded-lg bg-[var(--ridm-accent)] text-zinc-950 hover:opacity-90">
                  <RiExternalLinkLine className="size-4" />Open file
                </button>
                <button onClick={(e) => { e.stopPropagation(); openFolder(); }}
                  className="shrink-0 inline-flex items-center gap-1.5 text-sm font-medium px-3 py-1.5 rounded-lg bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700">
                  <RiFolderOpenLine className="size-4" />Open folder
                </button>
                <div onClick={(e) => e.stopPropagation()}>
                  <RowMenu showFolder
                    onOpenFile={openFile}
                    onOpenFolder={openFolder}
                    onDelete={() => onDeleteRequest(d)}
                    onCopyUrl={() => navigator.clipboard.writeText(d.url)}
                    onCopyPath={() => navigator.clipboard.writeText(`${destDirOf(d, dir)}/${d.filename}`)}
                    onRename={() => onRenameRequest(d)}
                    onRedownload={() => { setDownloads((prev) => prev.map((x) => x.id === d.id ? { ...x, downloaded: 0, segments: [], status: "queued" as Status, checksumStatus: undefined, checksum: undefined } : x)); }}
                    onVerifyChecksum={() => onVerifyRequest(d)}
                    onProperties={() => onProperties(d)} />
                </div>
              </div>
            );
          }
          return (
            <div key={d.id} className="group relative overflow-hidden bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 animate-[ridm-in_.25s_ease]">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <FileIcon filename={d.filename} completed={false} />
                  <div className="min-w-0">
                    <p className="relative font-bold text-base truncate">{d.filename}</p>
                    <p className="text-xs text-zinc-500 truncate">{(() => { let host = ""; try { host = new URL(d.url).hostname; } catch { /* ignore */ } return [host, d.size != null ? fmt(d.size) : ""].filter(Boolean).join(" \u00b7 "); })()}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                    {d.status === "downloading" && <button title="Pause" onClick={() => pause(d)} className="size-8 rounded-lg flex items-center justify-center text-zinc-500 hover:bg-zinc-200 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-white"><RiPauseLine className="size-4" /></button>}
                    {(d.status === "paused" || d.status === "ready" || d.status === "failed" || d.status === "scheduled") && <button title={d.status === "paused" ? "Resume" : "Start"} onClick={() => start(d)} className="size-8 rounded-lg flex items-center justify-center text-zinc-500 hover:bg-zinc-200 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-white"><RiPlayLine className="size-4" /></button>}
                    <button title="Delete" onClick={() => onDeleteRequest(d)} className="size-8 rounded-lg flex items-center justify-center text-zinc-500 hover:bg-red-500/10 hover:text-red-500"><RiDeleteBinLine className="size-4" /></button>
                  </div>
                  {d.status !== "paused" && <Chip color={d.status === "failed" ? "rose" : d.status === "downloading" ? "cyan" : "neutral"}>{d.status}</Chip>}
                  <RowMenu showFolder={false}
                    onRefreshLink={["paused", "failed", "ready", "scheduled"].includes(d.status) ? () => onRefreshRequest(d) : undefined}
                    onOpenFolder={() => revealItemInDir(`${destDirOf(d, dir)}/${d.filename}`).catch((e) => alert(friendlyError(e, "open the folder")))}
                    onDelete={() => onDeleteRequest(d)}
                    onCopyUrl={() => navigator.clipboard.writeText(d.url)}
                    onCopyPath={() => navigator.clipboard.writeText(`${destDirOf(d, dir)}/${d.filename}`)}
                    onRename={() => onRenameRequest(d)}
                    onRedownload={() => { setDownloads((prev) => prev.map((x) => x.id === d.id ? { ...x, downloaded: 0, segments: [], status: "queued" as Status } : x)); }}
                    onProperties={() => onProperties(d)} />
                </div>
              </div>
              {d.status === "failed" && (
                <div className="mt-3 flex items-center gap-2.5 bg-red-500/10 border border-red-500/25 text-red-600 dark:text-red-400 rounded-xl px-3.5 py-2.5 text-xs">
                  <RiErrorWarningLine className="size-4 shrink-0" />
                  <span className="flex-1 break-all">{d.error || "Download failed"}</span>
                  <button onClick={() => start(d)} className="shrink-0 font-semibold bg-red-500 text-white px-3 py-1 rounded-lg hover:opacity-90">Retry</button>
                </div>
              )}
              {d.status === "downloading" && <SpeedGraph history={d.speedHistory ?? []} pct={pct} status={d.status} speed={d.speed} segments={d.segments} />}
              <div className="mt-2 flex items-center justify-between text-xs text-zinc-500">
                <span><span className="text-sm font-semibold text-zinc-900 dark:text-white">{pct.toFixed(1)}%</span> · {fmt(d.downloaded)} of {fmt(d.size)}{d.size ? ` · ${fmt(d.size - d.downloaded)} left` : ""}</span>
                <span>
                  {d.status === "downloading" && `${fmt(Math.round(d.speed))}/s${eta != null ? ` · ETA ${fmtEta(eta)}` : ""}`}
                </span>
              </div>
              <div className="mt-3 flex gap-2">
                {d.status === "scheduled" && (
                  <>
                    <span className="inline-flex items-center gap-1.5 text-sm text-zinc-500"><RiTimeLine className="size-4" />Starts {d.scheduledAt ? new Date(d.scheduledAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "later"}</span>
                    <button onClick={() => { setDownloads((prev) => prev.map((x) => x.id === d.id ? { ...x, scheduledAt: undefined } : x)); start(d); }} className="bg-[var(--ridm-accent)] hover:opacity-90 text-zinc-950 text-sm font-semibold px-4 py-1.5 rounded-lg inline-flex items-center gap-1.5"><RiPlayLine className="size-4" />Start now</button>
                  </>
                )}
                {(d.status === "ready" || d.status === "paused" || d.status === "failed") && (
                  <button onClick={() => start(d)} className="bg-[var(--ridm-accent)] hover:opacity-90 text-zinc-950 text-sm font-semibold px-4 py-1.5 rounded-lg inline-flex items-center gap-1.5">
                    <RiPlayLine className="size-4" />{d.status === "paused" ? "Resume" : d.status === "failed" ? "Retry" : "Start download"}
                  </button>
                )}
                {(d.status === "paused" || d.status === "failed") && (
                  <button onClick={() => onRefreshRequest(d)} title="Paste a fresh link for the same file and resume"
                    className="bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700 text-sm font-medium px-4 py-1.5 rounded-lg inline-flex items-center gap-1.5">
                    <RiLinksLine className="size-4" />Refresh link
                  </button>
                )}
                {d.status === "downloading" && (
                  <button onClick={() => pause(d)} className="bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700 text-sm font-medium px-4 py-1.5 rounded-lg inline-flex items-center gap-1.5"><RiPauseLine className="size-4" />Pause</button>
                )}

              </div>
            </div>
          );
        })}
      </main>
  );
}
