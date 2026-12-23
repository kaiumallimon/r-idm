import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { openPath, revealItemInDir } from "@tauri-apps/plugin-opener";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import { Chip } from "@/components/base/badges/chip";
import { SearchField } from "@/components/base/search-field/search-field";
import { Dropdown, DropdownItem, DropdownPopover, DropdownTrigger } from "@/components/base/dropdown/dropdown";
import { Select, SelectItem } from "@/components/base/select/select";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { Modal, ModalTrigger } from "@/components/base/modal/modal";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { readText as readClipboardText } from "@tauri-apps/plugin-clipboard-manager";
import { enable as enableAutostart, disable as disableAutostart, isEnabled as isAutostartEnabled } from "@tauri-apps/plugin-autostart";
import { extractUrls, parseBatch, urlLabel } from "./urls";
import { CATEGORY_EXTS, categoryDir, categoryOf } from "./categories";
import { Button } from "@/components/base/buttons/button";
import {
  RiAppsLine, RiDownloadLine, RiCheckLine, RiFilmLine, RiMusicLine,
  RiFileTextLine, RiWindowLine, RiArchiveLine, RiSettings3Line, RiMoreLine, RiMore2Line, RiPaletteLine, RiFolderLine, RiSunLine, RiMoonLine, RiComputerLine, RiPlayLine, RiPauseLine, RiFolderOpenLine, RiDeleteBinLine, RiLinksLine, RiFileCopyLine, RiEditLine, RiRestartLine, RiInformationLine, RiAddLine, RiFileLine, RiErrorWarningLine, RiTimeLine, RiImageLine, RiExternalLinkLine, RiShieldCheckLine,
} from "@remixicon/react";

type Status = "probing" | "ready" | "queued" | "scheduled" | "downloading" | "paused" | "completed" | "failed";
interface Download {
  id: string;
  url: string;
  filename: string;
  size: number | null;
  supportsRange: boolean;
  downloaded: number;
  status: Status;
  error?: string;
  speed: number;
  scheduledAt?: number;
  completedAt?: number;
  segments: [number, number][];
  tempOverwrite?: boolean;
  saveDir?: string;
  cookie?: string;
  referer?: string;
  userAgent?: string;
  etag?: string;
  lastModified?: string;
  expectedChecksum?: string;
  checksum?: string;
  checksumAlgo?: string;
  checksumStatus?: "verified" | "mismatch";
  speedHistory?: number[];
  lastTick: number;
  lastBytes: number;
}

function fmt(bytes: number | null): string {
  if (bytes == null) return "unknown";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${(bytes / 1073741824).toFixed(2)} GB`;
}


function friendlyError(e: unknown, action: string): string {
  const msg = String(e);
  if (/No such file or directory|os error 2|not found/i.test(msg))
    return `Could not ${action}. The file may have been moved, renamed, or deleted.`;
  if (/Permission denied|os error 13/i.test(msg))
    return `Could not ${action}. Permission denied, check the folder permissions.`;
  if (/already exists|os error 17/i.test(msg))
    return `Could not ${action}. A file with that name already exists.`;
  return `Could not ${action}. ${msg}`;
}

function fmtEta(seconds: number | null): string {
  if (seconds == null || !isFinite(seconds)) return "";
  if (seconds < 1) return "almost done";
  const s = Math.round(seconds);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const parts: string[] = [];
  if (d > 0) parts.push(`${d}d`);
  if (h > 0) parts.push(`${h}h`);
  if (m > 0) parts.push(`${m}m`);
  if (sec > 0 || parts.length === 0) parts.push(`${sec}s`);
  return parts.slice(0, 2).join(" ");
}

function SpeedGraph({ history, pct, status, speed, segments }: { history: number[]; pct: number; status: string; speed: number; segments: [number, number][] }) {
  const [, force] = useState(0);
  const shown = useRef<number[]>([]);
  const target = useRef<number[]>([]);
  const maxRef = useRef(1);
  useEffect(() => {
    const padded = [...Array(Math.max(0, 30 - history.length)).fill(history[0] ?? 0), ...history].slice(-30);
    target.current = padded;
    if (!shown.current.length) shown.current = [...padded];
    maxRef.current = Math.max(maxRef.current * 0.995, ...padded, 1);
  }, [history]);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const t = target.current;
      if (t.length) {
        shown.current = shown.current.map((v, i) => v + ((t[i] ?? v) - v) * 0.08);
        force((n) => n + 1);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  const vals = shown.current.length ? shown.current : Array(30).fill(0);
  const max = maxRef.current;
  const pts = vals.map((v, i) => [(i / (vals.length - 1)) * 100, 36 - (v / max) * 32] as const);
  let d = `M ${pts[0][0]} ${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[i + 1];
    const cx = (x1 + x2) / 2;
    d += ` C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`;
  }
  return (
    <div className="relative mt-3 h-20 rounded-lg bg-zinc-100 dark:bg-zinc-800/60 overflow-hidden">
      <div className="absolute inset-y-0 left-0 bg-[var(--ridm-accent)] opacity-15 transition-[width] duration-500 ease-linear" style={{ width: `${pct}%` }} />
      <svg className="absolute inset-0 w-full h-full" viewBox="0 0 100 40" preserveAspectRatio="none">
        {[10, 20, 30].map((y) => (
          <line key={y} x1="0" x2="100" y1={y} y2={y} stroke="currentColor" strokeWidth="0.3" className="text-zinc-400/40 dark:text-zinc-500/40" vectorEffect="non-scaling-stroke" />
        ))}
        <path d={`${d} L 100 40 L 0 40 Z`} fill="var(--ridm-accent)" opacity="0.35" stroke="none" />
        <path d={d} fill="none" stroke="var(--ridm-accent)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
      </svg>
      <span className="absolute left-3 top-2 text-sm font-bold text-zinc-900 dark:text-white">{status === "downloading" ? `${fmt(Math.round(speed))}/s` : status}</span>
      {segments.length > 1 && (
        <div className="absolute inset-x-3 bottom-2 flex gap-[3px]">
          {segments.map(([done, len], i) => (
            <div key={i} className="h-1.5 flex-1 rounded-full bg-zinc-400/30 dark:bg-zinc-500/30 overflow-hidden" title={`Segment ${i + 1}: ${len ? Math.round((done / len) * 100) : 0}%`}>
              <div className="h-full rounded-full bg-[var(--ridm-accent)] transition-[width] duration-500 ease-linear" style={{ width: `${len ? (done / len) * 100 : 0}%` }} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function RowMenu({ onOpenFolder, onOpenFile, onDelete, showFolder, onCopyUrl, onCopyPath, onRename, onRedownload, onProperties, onRefreshLink, onVerifyChecksum }: { onOpenFolder: () => void; onOpenFile?: () => void; onDelete: () => void; showFolder: boolean; onCopyUrl: () => void; onCopyPath: () => void; onRename: () => void; onRedownload: () => void; onProperties: () => void; onRefreshLink?: () => void; onVerifyChecksum?: () => void }) {
  const [open, setOpen] = useState(false);
  const item = (icon: React.ReactNode, label: string, fn: () => void, danger = false) => (
    <DropdownItem onSelect={() => { setOpen(false); fn(); }} className={`px-2 py-1.5 ${danger ? "text-red-500" : ""}`}>
      {icon}
      <span className="text-sm">{label}</span>
    </DropdownItem>
  );
  return (
    <Dropdown isOpen={open} onOpenChange={setOpen}>
      <DropdownTrigger aria-label="More actions" className="flex size-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-200 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-white">
        <RiMore2Line className="size-5" />
      </DropdownTrigger>
      <DropdownPopover aria-label="Download actions" className="w-52 p-1.5">
        {showFolder && onOpenFile && item(<RiExternalLinkLine className="size-4 shrink-0" />, "Open file", onOpenFile)}
        {showFolder && item(<RiFolderOpenLine className="size-4 shrink-0" />, "Open folder", onOpenFolder)}
        {item(<RiLinksLine className="size-4 shrink-0" />, "Copy download URL", onCopyUrl)}
        {item(<RiFileCopyLine className="size-4 shrink-0" />, "Copy file path", onCopyPath)}
        {showFolder && item(<RiEditLine className="size-4 shrink-0" />, "Rename file", onRename)}
        {onRefreshLink && item(<RiLinksLine className="size-4 shrink-0" />, "Refresh link", onRefreshLink)}
        {item(<RiRestartLine className="size-4 shrink-0" />, "Redownload", onRedownload)}
        {onVerifyChecksum && item(<RiShieldCheckLine className="size-4 shrink-0" />, "Verify checksum", onVerifyChecksum)}
        {item(<RiInformationLine className="size-4 shrink-0" />, "Properties", onProperties)}
        {item(<RiDeleteBinLine className="size-4 shrink-0" />, "Delete", onDelete, true)}
      </DropdownPopover>
    </Dropdown>
  );
}

function FileIcon({ filename, completed }: { filename: string; completed: boolean }) {
  const cat = categoryOf(filename);
  const conf: Record<string, [typeof RiFileLine, string]> = {
    Video: [RiFilmLine, "bg-violet-500/15 text-violet-500"],
    Music: [RiMusicLine, "bg-pink-500/15 text-pink-500"],
    Images: [RiImageLine, "bg-teal-500/15 text-teal-500"],
    Documents: [RiFileTextLine, "bg-blue-500/15 text-blue-500"],
    Programs: [RiWindowLine, "bg-amber-500/15 text-amber-500"],
    Compressed: [RiArchiveLine, "bg-orange-500/15 text-orange-500"],
  };
  const [Icon, cls] = conf[cat ?? ""] ?? [RiFileLine, "bg-zinc-500/15 text-zinc-500"];
  return (
    <div className={`relative size-11 shrink-0 rounded-full flex items-center justify-center ${cls}`}>
      <Icon className="size-5" />
      {completed && <span className="absolute -bottom-1 -right-1 size-4 rounded-full bg-emerald-500 text-white flex items-center justify-center animate-[ridm-pop_.3s_ease]"><RiCheckLine className="size-3" /></span>}
    </div>
  );
}

// Mirror engine validators_match: ETag preferred (weak prefix ignored),
// Last-Modified fallback, stored-but-now-missing is a mismatch. No stored
// validators is legacy accept: refresh_resume_url records the new ones
// into the resume state, so the engine then compares equal.
function validatorsMatch(se?: string, sm?: string, ce?: string | null, cm?: string | null): boolean {
  const norm = (v?: string | null) => { const t = v?.trim(); return t ? t : undefined; };
  const [a, b, c, d] = [norm(se), norm(sm), norm(ce), norm(cm)];
  if (!a && !b) return true;
  if (a && c) return a.replace(/^W\//, "").trim() === c.replace(/^W\//, "").trim();
  if (b && d) return b === d;
  return false;
}

function destDirOf(d: Download, base: string): string {
  return d.saveDir ?? categoryDir(base, d.filename);
}


function numberedName(filename: string, n: number): string {
  const compound = filename.match(/^(.*?)\.(tar\.(?:gz|bz2|xz|zst|lz4)|tgz)$/i);
  let base = filename;
  let ext = "";
  if (compound) {
    base = compound[1];
    ext = `.${compound[2]}`;
  } else {
    const dot = filename.lastIndexOf(".");
    if (dot > 0) {
      base = filename.slice(0, dot);
      ext = filename.slice(dot);
    }
  }
  // file (1).zip colliding again becomes file (2).zip, not file (1) (1).zip.
  base = base.replace(/ \(\d+\)$/, "");
  return `${base} (${n})${ext}`;
}

function checksumAlgoFor(hash: string): string | null {
  const h = hash.trim().toLowerCase();
  if (!/^[0-9a-f]+$/.test(h)) return null;
  if (h.length === 32) return "md5";
  if (h.length === 40) return "sha1";
  if (h.length === 64) return "sha256";
  return null;
}
const algoLabel = (a?: string) => a === "sha256" ? "SHA-256" : a === "sha1" ? "SHA-1" : a === "md5" ? "MD5" : "Checksum";

export default function App() {
  const [url, setUrl] = useState("");
  const [batchMode, setBatchMode] = useState(false);
  const [batchText, setBatchText] = useState("");
  const [expectedChecksum, setExpectedChecksum] = useState("");
  const [autostart, setAutostart] = useState<boolean | null>(null);
  const [verifyFor, setVerifyFor] = useState<Download | null>(null);
  const [verifyText, setVerifyText] = useState("");
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyResult, setVerifyResult] = useState<{ ok: boolean; actual: string; algo: string } | null>(null);
  const [propsHashBusy, setPropsHashBusy] = useState(false);
  const [clipDetect, setClipDetect] = useState(() => localStorage.getItem("ridm-clipboard-detect") !== "0");
  const [clipPrompt, setClipPrompt] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [notice, setNotice] = useState("");
  const [newOpen, setNewOpen] = useState(false);
  const [schedDate, setSchedDate] = useState(() => new Date().toLocaleDateString("en-CA"));
  const [schedTime, setSchedTime] = useState("");
  const scheduleWhen = (() => {
    if (!schedTime) return 0;
    const today = new Date().toLocaleDateString("en-CA");
    let when = new Date(`${schedDate || today}T${schedTime}`).getTime();
    if (when <= Date.now() && (schedDate || today) === today) when += 86400000;
    return when;
  })();
  const [query, setQuery] = useState("");
  const [segments, setSegments] = useState(() => Number(localStorage.getItem("ridm-segments")) || 8);
  const [downloads, setDownloads] = useState<Download[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("ridm-downloads") ?? "[]") as Download[];
      return saved.map((d) => ({
        ...d,
        cookie: undefined,
        status: d.status === "downloading" || d.status === "probing" ? "paused" : d.status,
        speed: 0,
        lastTick: Date.now(),
        lastBytes: d.downloaded,
      }));
    } catch {
      return [];
    }
  });
  useEffect(() => {
    localStorage.setItem("ridm-downloads", JSON.stringify(downloads.map((d) => ({ ...d, cookie: undefined }))));
  }, [downloads]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "n") { e.preventDefault(); setNewOpen(true); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        document.querySelector<HTMLInputElement>('input[placeholder="Search downloads"]')?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    const tick = () => {
      const now = Date.now();
      setDownloads((prev) => {
        if (!prev.some((d) => d.status === "scheduled" && d.scheduledAt && d.scheduledAt <= now)) return prev;
        return prev.map((d) => d.status === "scheduled" && d.scheduledAt && d.scheduledAt <= now
          ? { ...d, status: "queued" as Status, scheduledAt: undefined } : d);
      });
    };
    tick();
    const t = setInterval(tick, 15000);
    return () => clearInterval(t);
  }, []);
  const [dir, setDir] = useState("");
  const [category, setCategory] = useState("All");
  const [theme, setTheme] = useState(() => localStorage.getItem("ridm-theme") ?? "dark");
  const [settingsPage, setSettingsPage] = useState("General");
  const [bridgeToken, setBridgeToken] = useState("");
  const [tokenCopied, setTokenCopied] = useState(false);
  useEffect(() => { invoke<string>("get_bridge_token").then(setBridgeToken).catch(() => {}); }, []);
  useEffect(() => { isAutostartEnabled().then(setAutostart).catch(() => setAutostart(false)); }, []);
  const [speedLimit, setSpeedLimit] = useState(() => Number(localStorage.getItem("ridm-speed-limit") ?? 0));
  useEffect(() => { invoke("set_speed_limit", { kbps: speedLimit }).catch(() => {}); }, [speedLimit]);
  const [maxConcurrent, setMaxConcurrent] = useState(() => Number(localStorage.getItem("ridm-max-concurrent")) || 3);
  const [duplicate, setDuplicate] = useState<Download | null>(null);
  const [deleting, setDeleting] = useState<Download | null>(null);
  const [renaming, setRenaming] = useState<Download | null>(null);
  const [renameText, setRenameText] = useState("");
  const [propsFor, setPropsFor] = useState<Download | null>(null);
  const [refreshing, setRefreshing] = useState<Download | null>(null);
  const [refreshUrl, setRefreshUrl] = useState("");
  const [refreshError, setRefreshError] = useState("");
  const [refreshBusy, setRefreshBusy] = useState(false);
  const [refreshRestart, setRefreshRestart] = useState<{ url: string; size: number | null; supportsRange: boolean; etag: string | null; lastModified: string | null } | null>(null);
  const [deleteSource, setDeleteSource] = useState(false);
  const accents: Record<string, string> = { Emerald: "#10b981", Blue: "#3b82f6", Violet: "#8b5cf6", Rose: "#f43f5e", Amber: "#f59e0b", Cyan: "#06b6d4" };
  const [accent, setAccent] = useState(() => localStorage.getItem("ridm-accent") ?? "Emerald");
  useEffect(() => {
    document.documentElement.style.setProperty("--ridm-accent", accents[accent] ?? accents.Emerald);
    localStorage.setItem("ridm-accent", accent);
  }, [accent]);
  useEffect(() => {
    const dark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("ridm-theme", theme);
  }, [theme]);
  const downloadsRef = useRef<Download[]>([]);
  downloadsRef.current = downloads;
  const dirRef = useRef(dir);
  dirRef.current = dir;
  // Synchronous start guard: ids between start() entry and the engine
  // handoff. Status alone cannot cover this window (a queued item stays
  // "queued" while check_file is awaited), so queue ticks, scheduler,
  // capture auto-start, batch and double-clicks all check this set.
  const startingRef = useRef<Set<string>>(new Set());
  // Pause/delete pressed while an id is still starting: honoured before
  // the engine is launched, or immediately after if it already was.
  const pauseIntentRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const savedDir = localStorage.getItem("ridm-dir");
    invoke<string>("default_download_dir").then((def) => {
      const home = def.replace(/\/Downloads$/, "");
      const expand = (p?: string) => p === "~" ? home : p && (p.startsWith("~/") || p.startsWith("~\\")) ? home + p.slice(1).replace(/\\/g, "/") : p;
      setDir(expand(savedDir ?? undefined) ?? def);
      // Migrate entries saved with a literal "~/..." folder (old capture bug).
      setDownloads((prev) => prev.map((d) => d.saveDir && expand(d.saveDir) !== d.saveDir ? { ...d, saveDir: expand(d.saveDir) } : d));
    }).catch(() => { if (savedDir) setDir(savedDir); });
    const unlisten = listen<{ id: string; downloaded: number; total: number | null; segments: [number, number][]; status: string; error: string | null }>(
      "download-progress",
      (event) => {
        const { id, downloaded, segments: segs, status, error } = event.payload;
        setDownloads((prev) =>
          prev.map((d) => {
            if (d.id !== id) return d;
            if (status === "completed") {
              void (async () => {
                let title = "Download complete";
                try {
                  if (d.tempOverwrite) {
                    await invoke("replace_file", { from: `${destDirOf(d, dirRef.current)}/${d.filename}.ridm-part`, to: `${destDirOf(d, dirRef.current)}/${d.filename}` });
                  }
                  const algo = d.expectedChecksum ? checksumAlgoFor(d.expectedChecksum) : null;
                  if (algo && d.expectedChecksum) {
                    const actual = await invoke<string>("checksum_file", { path: `${destDirOf(d, dirRef.current)}/${d.filename}`, algo });
                    const ok = actual.toLowerCase() === d.expectedChecksum.trim().toLowerCase();
                    title = ok ? "Download complete, checksum verified" : "Checksum mismatch";
                    setDownloads((prev) => prev.map((x) => x.id === d.id ? { ...x, checksum: actual, checksumAlgo: algo, checksumStatus: ok ? "verified" as const : "mismatch" as const } : x));
                  }
                } catch (e) { alert(friendlyError(e, "finish the download")); }
                try { let ok = await isPermissionGranted(); if (!ok) ok = (await requestPermission()) === "granted"; if (ok) sendNotification({ title, body: d.filename }); } catch { /* notifications optional */ }
              })();
              return { ...d, status: "completed", downloaded: d.size ?? d.downloaded, speed: 0, tempOverwrite: false, completedAt: Date.now(), cookie: undefined };
            }
            if (status === "failed") return { ...d, status: "failed", error: error ?? "failed", speed: 0 };
            if (status === "paused") return { ...d, status: "paused", speed: 0 };
            const now = Date.now();
            const dt = (now - d.lastTick) / 1000;
            let speed = d.speed;
            let lastTick = d.lastTick;
            let lastBytes = d.lastBytes;
            if (dt >= 0.5) {
              const instant = (downloaded - d.lastBytes) / dt;
              speed = speed === 0 ? instant : speed * 0.7 + instant * 0.3;
              lastTick = now;
              lastBytes = downloaded;
            }
            return { ...d, downloaded, segments: segs.length ? segs : d.segments, speed, lastTick, lastBytes, speedHistory: [...(d.speedHistory ?? []), speed].slice(-30) };
          })
        );
      }
    );
    return () => { unlisten.then((f) => f()); };
  }, []);

  useEffect(() => {
    const unlisten = listen<{ url: string; filename: string; size: number | null; supportsRange: boolean; cookie?: string; referer?: string; userAgent?: string; scheduledAt?: number; folder?: string }>("capture-confirmed", (event) => {
      const d: Download = { id: crypto.randomUUID(), url: event.payload.url, filename: event.payload.filename, size: event.payload.size, supportsRange: event.payload.supportsRange, cookie: event.payload.cookie, referer: event.payload.referer, userAgent: event.payload.userAgent, saveDir: event.payload.folder, downloaded: 0, status: event.payload.scheduledAt ? "scheduled" : "ready", scheduledAt: event.payload.scheduledAt, speed: 0, segments: [], lastTick: Date.now(), lastBytes: 0 };
      setDownloads((prev) => [d, ...prev]);
      if (!event.payload.scheduledAt) setTimeout(() => startRef.current(d), 50);
    });
    return () => { unlisten.then((f) => f()); };
  }, []);

  async function addDownload() {
    const trimmed = url.trim();
    if (!trimmed) return;
    const id = crypto.randomUUID();
    const when = scheduleWhen;
    const scheduled = when > Date.now();
    const expected = expectedChecksum.trim().toLowerCase();
    setDownloads((prev) => [
      { id, url: trimmed, filename: "Probing...", size: null, supportsRange: false, downloaded: 0, status: "probing", speed: 0, segments: [], lastTick: Date.now(), lastBytes: 0, scheduledAt: scheduled ? when : undefined, expectedChecksum: checksumAlgoFor(expected) ? expected : undefined },
      ...prev,
    ]);
    setUrl("");
    setExpectedChecksum("");
    setSchedTime("");
    try {
      const probe = await invoke<{ filename: string; size: number | null; supports_range: boolean; etag: string | null; last_modified: string | null }>("probe_url", { url: trimmed });
      setDownloads((prev) => prev.map((d) => d.id === id ? { ...d, filename: probe.filename, size: probe.size, supportsRange: probe.supports_range, etag: probe.etag ?? undefined, lastModified: probe.last_modified ?? undefined, status: scheduled ? "scheduled" : "ready" } : d));
    } catch (e) {
      setDownloads((prev) => prev.map((d) => d.id === id ? { ...d, filename: trimmed, status: "failed", error: String(e) } : d));
    }
  }

  // Batch/clipboard/drop add: probe each, queue respecting max concurrent
  // (the queue effect starts them), skip URLs already in the list.
  // Batch and multi-drop auto-number same-named files (file (1).zip) so
  // they never stall on the duplicate dialog; clipboard single add keeps
  // the dialog behaviour, like manual and capture adds.
  async function addUrls(urls: string[], when = 0, autoNumber = false): Promise<{ added: number; skipped: number; renamed: number }> {
    const existing = new Set(downloadsRef.current.map((d) => d.url));
    const fresh = urls.filter((u) => !existing.has(u));
    const scheduled = when > Date.now();
    const entries: Download[] = fresh.map((u) => ({
      id: crypto.randomUUID(), url: u, filename: "Probing...", size: null, supportsRange: false,
      downloaded: 0, status: "probing" as Status, speed: 0, segments: [],
      lastTick: Date.now(), lastBytes: 0, scheduledAt: scheduled ? when : undefined,
    }));
    if (entries.length) setDownloads((prev) => [...entries, ...prev]);
    const probes = await Promise.all(entries.map(async (entry) => {
      try {
        const probe = await invoke<{ filename: string; size: number | null; supports_range: boolean; etag: string | null; last_modified: string | null }>("probe_url", { url: entry.url });
        return { entry, probe, error: null as string | null };
      } catch (e) {
        return { entry, probe: null, error: String(e) };
      }
    }));
    let renamed = 0;
    if (autoNumber) {
      // Assign names sequentially, in batch order, after parallel probing:
      // collisions against the existing list, earlier batch entries, and
      // files already on disk all get the next free number. Names are
      // unique before anything is queued, so start() never dialogs.
      const base = dirRef.current;
      const entryIds = new Set(entries.map((e) => e.id));
      const taken = new Set(
        downloadsRef.current
          .filter((d) => !entryIds.has(d.id) && d.filename !== "Probing...")
          .map((d) => `${destDirOf(d, base)}/${d.filename}`.toLowerCase()),
      );
      // start() also clashes on bare filename against active downloads,
      // whatever their folder, so those names are taken too.
      const takenNames = new Set(
        downloadsRef.current
          .filter((d) => !entryIds.has(d.id) && ["downloading", "queued", "paused"].includes(d.status))
          .map((d) => d.filename.toLowerCase()),
      );
      for (const { probe } of probes) {
        if (!probe) continue;
        let name = probe.filename;
        const destOf = (n: string) => `${categoryDir(base, n)}/${n}`;
        let clash = taken.has(destOf(name).toLowerCase()) || takenNames.has(name.toLowerCase());
        if (!clash) {
          const check = await invoke<{ exists: boolean }>("check_file", { dest: destOf(name) }).catch(() => ({ exists: false }));
          clash = check.exists;
        }
        if (clash) {
          for (let n = 1; ; n++) {
            const candidate = numberedName(probe.filename, n);
            if (taken.has(destOf(candidate).toLowerCase()) || takenNames.has(candidate.toLowerCase())) continue;
            const check = await invoke<{ exists: boolean }>("check_file", { dest: destOf(candidate) }).catch(() => ({ exists: false }));
            if (!check.exists) { name = candidate; break; }
          }
          renamed++;
        }
        probe.filename = name;
        taken.add(destOf(name).toLowerCase());
        takenNames.add(name.toLowerCase());
      }
    }
    for (const { entry, probe, error } of probes) {
      if (probe) {
        setDownloads((prev) => prev.map((d) => d.id === entry.id ? { ...d, filename: probe.filename, size: probe.size, supportsRange: probe.supports_range, etag: probe.etag ?? undefined, lastModified: probe.last_modified ?? undefined, status: scheduled ? "scheduled" : "queued" } : d));
      } else {
        setDownloads((prev) => prev.map((d) => d.id === entry.id ? { ...d, filename: entry.url, status: "failed", error: error ?? "Probe failed" } : d));
      }
    }
    return { added: entries.length, skipped: urls.length - fresh.length, renamed };
  }

  function showNotice(msg: string) {
    setNotice(msg);
    setTimeout(() => setNotice(""), 6000);
  }

  // Clipboard detection on window focus: prompt only, never auto-add.
  useEffect(() => {
    if (!clipDetect) { setClipPrompt(null); return; }
    let cancelled = false;
    const check = async () => {
      try {
        const text = await readClipboardText();
        if (cancelled || !text) return;
        const found = extractUrls(text)[0];
        if (!found) return;
        let hash = 5381;
        for (let i = 0; i < found.length; i++) hash = ((hash << 5) + hash + found.charCodeAt(i)) >>> 0;
        const key = String(hash);
        if (localStorage.getItem("ridm-clipboard-seen") === key) return;
        if (downloadsRef.current.some((d) => d.url === found)) {
          localStorage.setItem("ridm-clipboard-seen", key);
          return;
        }
        setClipPrompt(found);
      } catch { /* clipboard unavailable or empty */ }
    };
    const onVisible = () => { if (!document.hidden) void check(); };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", onVisible);
    return () => { cancelled = true; window.removeEventListener("focus", check); document.removeEventListener("visibilitychange", onVisible); };
  }, [clipDetect]);

  function dismissClipPrompt() {
    if (clipPrompt) {
      let hash = 5381;
      for (let i = 0; i < clipPrompt.length; i++) hash = ((hash << 5) + hash + clipPrompt.charCodeAt(i)) >>> 0;
      localStorage.setItem("ridm-clipboard-seen", String(hash));
    }
    setClipPrompt(null);
  }

  // Drag-and-drop URLs, text, or a .txt file full of URLs onto the window.
  useEffect(() => {
    let depth = 0;
    const hasDrop = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).some((t) => ["text/uri-list", "text/plain", "Files"].includes(t));
    const onEnter = (e: DragEvent) => { if (!hasDrop(e)) return; e.preventDefault(); depth++; setDragOver(true); };
    const onOver = (e: DragEvent) => { if (hasDrop(e)) e.preventDefault(); };
    const onLeave = () => { depth = Math.max(0, depth - 1); if (!depth) setDragOver(false); };
    const onDrop = async (e: DragEvent) => {
      if (!hasDrop(e)) return;
      e.preventDefault();
      depth = 0;
      setDragOver(false);
      let text = e.dataTransfer?.getData("text/uri-list") || e.dataTransfer?.getData("text/plain") || "";
      const file = Array.from(e.dataTransfer?.files ?? []).find((f) => /\.txt$/i.test(f.name) || f.type.startsWith("text/"));
      if (!extractUrls(text).length && file) text = await file.text().catch(() => "");
      const urls = extractUrls(text);
      if (!urls.length) { showNotice("No download link found in that drop."); return; }
      if (urls.length === 1) {
        setBatchMode(false);
        setUrl(urls[0]);
        setNewOpen(true);
      } else {
        const { added, skipped, renamed } = await addUrls(urls, 0, true);
        showNotice(`Added ${added} download${added === 1 ? "" : "s"}${renamed ? `, renamed ${renamed} same-named` : ""}${skipped ? `, skipped ${skipped} duplicate${skipped === 1 ? "" : "s"}` : ""}.`);
      }
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  async function pause(d: Download) {
    if (startingRef.current.has(d.id)) {
      // Engine task does not exist yet; start() checks this intent
      // before launching and aborts to paused instead.
      pauseIntentRef.current.add(d.id);
      setDownloads((prev) => prev.map((x) => x.id === d.id ? { ...x, status: "paused" as Status, speed: 0 } : x));
      return;
    }
    await invoke("pause_download", { id: d.id });
  }

  // Refresh an expired (signed) link: probe the fresh URL, verify it is
  // the same file, point the resume state at it, then auto-resume via
  // the queue so existing pieces are reused.
  async function refreshLink() {
    if (!refreshing) return;
    const d = refreshing;
    const newUrl = refreshUrl.trim();
    if (!/^https?:\/\//i.test(newUrl)) { setRefreshError("Paste a valid http or https link."); return; }
    setRefreshBusy(true);
    setRefreshError("");
    try {
      const probe = await invoke<{ filename: string; size: number | null; supports_range: boolean; etag: string | null; last_modified: string | null }>(
        "probe_url", { url: newUrl, cookie: d.cookie, referer: d.referer, userAgent: d.userAgent });
      if (d.size != null && probe.size != null && probe.size !== d.size) {
        setRefreshError(`That link is a different file: ${fmt(probe.size)} instead of ${fmt(d.size)}. Nothing was changed.`);
        return;
      }
      if (d.downloaded > 0 && !validatorsMatch(d.etag, d.lastModified, probe.etag, probe.last_modified)) {
        setRefreshRestart({ url: newUrl, size: probe.size, supportsRange: probe.supports_range, etag: probe.etag, lastModified: probe.last_modified });
        setRefreshError("That link cannot be verified as the same version (validator mismatch), so resuming would silently restart from zero and lose " + fmt(d.downloaded) + " of progress. Nothing was changed yet.");
        return;
      }
      if (d.downloaded > 0 && probe.size == null) {
        setRefreshError("Could not verify the new link's file size, so resuming would be unsafe. Nothing was changed.");
        return;
      }
      if (d.downloaded > 0 && !probe.supports_range) {
        setRefreshError("That link does not support resume (no Range), so existing progress would be lost. Nothing was changed.");
        return;
      }
      const destName = d.tempOverwrite && d.status !== "completed" ? `${d.filename}.ridm-part` : d.filename;
      await invoke("refresh_resume_url", {
        dest: `${destDirOf(d, dir)}/${destName}`,
        newUrl,
        etag: probe.etag,
        lastModified: probe.last_modified,
      });
      setDownloads((prev) => prev.map((x) => x.id === d.id ? {
        ...x,
        url: newUrl,
        size: probe.size ?? x.size,
        supportsRange: probe.supports_range,
        etag: probe.etag ?? x.etag,
        lastModified: probe.last_modified ?? x.lastModified,
        status: "queued" as Status,
        error: undefined,
        scheduledAt: undefined,
      } : x));
      setRefreshing(null);
      setRefreshUrl("");
    } catch (e) {
      setRefreshError(`Could not check that link. ${String(e)}`);
    } finally {
      setRefreshBusy(false);
    }
  }

  async function refreshRestartFromZero() {
    if (!refreshing || !refreshRestart) return;
    const d = refreshing;
    setRefreshBusy(true);
    try {
      const destName = d.tempOverwrite && d.status !== "completed" ? d.filename + ".ridm-part" : d.filename;
      // Removes the partial file and its .ridm resume state; a
      // tempOverwrite original is never touched.
      await invoke("delete_download", { dest: destDirOf(d, dir) + "/" + destName });
      setDownloads((prev) => prev.map((x) => x.id === d.id ? {
        ...x,
        url: refreshRestart.url,
        size: refreshRestart.size ?? x.size,
        supportsRange: refreshRestart.supportsRange,
        etag: refreshRestart.etag ?? undefined,
        lastModified: refreshRestart.lastModified ?? undefined,
        downloaded: 0,
        segments: [],
        speed: 0,
        status: "queued" as Status,
        error: undefined,
        scheduledAt: undefined,
      } : x));
      setRefreshing(null);
      setRefreshUrl("");
      setRefreshRestart(null);
    } catch (e) {
      setRefreshError("Could not restart that download. " + String(e));
    } finally {
      setRefreshBusy(false);
    }
  }

  async function verifyChecksum() {
    if (!verifyFor) return;
    const expected = verifyText.trim().toLowerCase();
    const algo = checksumAlgoFor(expected);
    if (!algo) return;
    setVerifyBusy(true);
    setVerifyResult(null);
    try {
      const actual = await invoke<string>("checksum_file", { path: `${destDirOf(verifyFor, dir)}/${verifyFor.filename}`, algo });
      const ok = actual.toLowerCase() === expected;
      setVerifyResult({ ok, actual, algo });
      setDownloads((prev) => prev.map((x) => x.id === verifyFor.id ? { ...x, expectedChecksum: expected, checksum: actual, checksumAlgo: algo, checksumStatus: ok ? "verified" as const : "mismatch" as const } : x));
    } catch (e) {
      alert(friendlyError(e, "compute the checksum"));
    } finally { setVerifyBusy(false); }
  }

  async function remove(d: Download, deleteFile: boolean) {
    if (startingRef.current.has(d.id)) pauseIntentRef.current.add(d.id);
    if (d.status === "downloading") await invoke("pause_download", { id: d.id });
    if (deleteFile) {
      // Unfinished safe-overwrite: the partial lives in .ridm-part and the
      // original file must never be touched. delete_download also removes
      // the matching resume state for whichever name it is given.
      const destName = d.tempOverwrite && d.status !== "completed" ? `${d.filename}.ridm-part` : d.filename;
      await invoke("delete_download", { dest: `${destDirOf(d, dir)}/${destName}` });
    }
    setDownloads((prev) => prev.filter((x) => x.id !== d.id));
  }

  const startRef = useRef(start);
  startRef.current = start;
  async function start(d: Download, force = false, tempOverwrite = false) {
    // Claim the id synchronously, before any await, so a second call
    // (queue effect, scheduler tick, capture timer, double-click)
    // can never launch a duplicate engine task for the same file.
    if (startingRef.current.has(d.id)) return;
    const current = downloadsRef.current.find((x) => x.id === d.id);
    if (current?.status === "downloading") return;
    startingRef.current.add(d.id);
    pauseIntentRef.current.delete(d.id);
    try {
      if (!force) {
        const clash = downloadsRef.current.find((x) => x.id !== d.id && x.filename === d.filename && (x.status === "downloading" || x.status === "queued" || x.status === "paused"));
        if (clash) {
          setDuplicate(d);
          return;
        }
      }
      if (!force && d.status !== "paused") {
        const check = await invoke<{ exists: boolean; resumable: boolean; size: number }>("check_file", { dest: `${destDirOf(d, dir)}/${d.filename}` });
        if (check.exists && !check.resumable) {
          setDuplicate(d);
          return;
        }
      }
      // Paused or deleted while check_file was in flight: do not launch.
      if (pauseIntentRef.current.has(d.id) || !downloadsRef.current.some((x) => x.id === d.id)) {
        if (downloadsRef.current.some((x) => x.id === d.id)) {
          setDownloads((prev) => prev.map((x) => x.id === d.id ? { ...x, status: "paused" as Status, speed: 0 } : x));
        }
        return;
      }
      const active = downloadsRef.current.filter((x) => x.id !== d.id && (x.status === "downloading" || startingRef.current.has(x.id))).length;
      if (active >= maxConcurrent) {
        setDownloads((prev) => prev.map((x) => x.id === d.id ? { ...x, status: "queued" } : x));
        return;
      }
      setDownloads((prev) => prev.map((x) => x.id === d.id ? { ...x, status: "downloading", lastTick: Date.now(), lastBytes: x.downloaded } : x));
      const destName = tempOverwrite || d.tempOverwrite ? `${d.filename}.ridm-part` : d.filename;
      if (tempOverwrite) setDownloads((prev) => prev.map((x) => x.id === d.id ? { ...x, tempOverwrite: true } : x));
      await invoke("start_download", { id: d.id, url: d.url, dest: `${destDirOf(d, dir)}/${destName}`, segments, cookie: d.cookie, referer: d.referer, userAgent: d.userAgent });
      // Pause pressed during the handoff, before the engine registered
      // its control flag: apply it now that the task exists.
      if (pauseIntentRef.current.has(d.id)) await invoke("pause_download", { id: d.id });
    } catch (e) {
      setDownloads((prev) => prev.map((x) => x.id === d.id && x.status === "downloading" ? { ...x, status: "failed" as Status, error: String(e), speed: 0 } : x));
    } finally {
      startingRef.current.delete(d.id);
      pauseIntentRef.current.delete(d.id);
    }
  }

  useEffect(() => {
    const active = downloads.filter((d) => d.status === "downloading" || startingRef.current.has(d.id)).length;
    const next = downloads.find((d) => d.status === "queued" && !startingRef.current.has(d.id) && !downloads.some((x) => x.id !== d.id && x.filename === d.filename && (x.status === "paused" || x.status === "downloading")));
    if (next && active < maxConcurrent) start(next);
  }, [downloads, maxConcurrent]);

  const categories: Record<string, string[]> = {
    All: [],
    Unfinished: [],
    Completed: [],
    ...CATEGORY_EXTS,
    Others: [],
  };
  const inCategory = (d: Download, c: string) => {
    if (c === "All") return true;
    if (c === "Unfinished") return ["downloading", "paused", "scheduled", "queued", "ready", "probing"].includes(d.status);
    if (c === "Completed") return d.status === "completed";
    if (c === "Others") return categoryOf(d.filename) === null;
    return categoryOf(d.filename) === c;
  };
  const statusOrder: Record<Status, number> = {
    downloading: 0, probing: 1, ready: 2, queued: 3,
    scheduled: 4, paused: 5, failed: 6, completed: 7,
  };
  const visible = downloads
    .filter((d) => (!query || `${d.filename} ${d.url}`.toLowerCase().includes(query.toLowerCase())) && inCategory(d, category))
    .sort((a, b) => statusOrder[a.status] - statusOrder[b.status]
      || (a.status === "scheduled" ? (a.scheduledAt ?? 0) - (b.scheduledAt ?? 0) : 0)
      || (a.status === "completed" ? (b.completedAt ?? 0) - (a.completedAt ?? 0) : 0));
  const totalSpeed = downloads.filter((d) => d.status === "downloading").reduce((sum, d) => sum + d.speed, 0);

  return (
    <div className="h-screen overflow-hidden bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100 flex select-none">
      <aside className="w-52 shrink-0 border-r border-zinc-200 dark:border-zinc-800 p-4 flex flex-col h-full">
        <div className="flex items-center gap-2.5 -mx-4 px-6 pb-4 mb-4 border-b border-zinc-200 dark:border-zinc-800"><img src="/r-idm-relay-light.svg" alt="R-IDM" className="size-9 rounded-[10px] dark:hidden" /><img src="/r-idm-relay-dark.svg" alt="R-IDM" className="size-9 rounded-[10px] hidden dark:block" /><h1 className="text-lg font-bold tracking-tight leading-tight">R-IDM</h1></div>
        <nav className="space-y-1">
          {Object.keys(categories).map((c) => {
            const Icon = {
              All: RiAppsLine, Unfinished: RiDownloadLine, Completed: RiCheckLine,
              Video: RiFilmLine, Music: RiMusicLine, Images: RiImageLine, Documents: RiFileTextLine,
              Programs: RiWindowLine, Compressed: RiArchiveLine, Others: RiMoreLine, RiMore2Line,
            }[c] ?? RiAppsLine;
            return (
              <button key={c} onClick={() => setCategory(c)}
                className={`w-full flex items-center gap-2.5 text-left text-sm px-3 py-2 rounded-lg ${category === c ? "bg-zinc-200 text-zinc-900 dark:bg-zinc-800 dark:text-white" : "text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-900 dark:hover:text-zinc-200"}`}>
                <Icon className="size-4 shrink-0" />
                {c}
                {downloads.filter((d) => inCategory(d, c)).length > 0 && (
                  <span className="ml-auto text-[11px] tabular-nums text-zinc-400 dark:text-zinc-500">{downloads.filter((d) => inCategory(d, c)).length}</span>
                )}
              </button>
            );
          })}
        </nav>
        <div className="mt-auto -mx-4 px-4 pt-4 border-t border-zinc-200 dark:border-zinc-800">
          <button onClick={() => setNewOpen(true)} title="New download (Ctrl+N)" className="w-full flex items-center gap-2.5 text-left text-sm px-3 py-2 rounded-lg text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-900 dark:hover:text-zinc-200">
            <RiDownloadLine className={`size-4 shrink-0 ${totalSpeed > 0 ? "animate-bounce text-[var(--ridm-accent)]" : ""}`} />
            <span className={totalSpeed > 0 ? "font-semibold text-zinc-900 dark:text-white tabular-nums" : ""}>{totalSpeed > 0 ? `${fmt(Math.round(totalSpeed))}/s` : "Idle"}</span>
          </button>
          <ModalTrigger>
            <button className="w-full flex items-center gap-2.5 text-left text-sm px-3 py-2 rounded-lg text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-900 dark:hover:text-zinc-200"><RiSettings3Line className="size-4 shrink-0" />Settings</button>
            <Modal size="xl">
              {({ close }) => (
                <div className="flex h-[520px] max-h-[80vh] -mx-2">
                  <aside className="w-56 shrink-0 border-r border-zinc-200 dark:border-zinc-800 p-4 overflow-y-auto">
                    <p className="text-sm font-medium px-2 mb-3">Settings</p>
                    <nav className="space-y-1">
                      {[
                        { name: "General", Icon: RiSettings3Line },
                        { name: "Appearance", Icon: RiPaletteLine },
                        { name: "Downloads", Icon: RiFolderLine },
                      ].map(({ name, Icon }) => (
                        <button key={name} onClick={() => setSettingsPage(name)}
                          className={`w-full flex items-center gap-2.5 text-left text-sm px-3 py-2 rounded-lg ${settingsPage === name ? "bg-zinc-200 text-zinc-900 dark:bg-zinc-800 dark:text-white" : "text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-900 dark:hover:text-zinc-200"}`}>
                          <Icon className="size-4 shrink-0" />
                          {name}
                        </button>
                      ))}
                    </nav>
                  </aside>
                  <section className="flex-1 min-w-0 p-6 overflow-y-auto">
                    <div className="flex items-center justify-between mb-5">
                      <h3 className="text-lg font-semibold">{settingsPage}</h3>
                      <button onClick={close} aria-label="Close settings" className="size-7 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-500 hover:text-zinc-900 dark:hover:text-white flex items-center justify-center">×</button>
                    </div>
                    {settingsPage === "General" && (
                      <div className="space-y-3">
                        <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 flex items-center justify-between gap-4">
                          <div>
                            <p className="text-sm font-medium">Default segments</p>
                            <p className="text-xs text-zinc-500 mt-0.5">Parallel connections per download. More helps when a server throttles each connection.</p>
                          </div>
                          <Select size="sm" aria-label="Default segments" selectedKey={String(segments)} onSelectionChange={(key) => { setSegments(Number(key)); localStorage.setItem("ridm-segments", String(key)); }} className="w-[90px] shrink-0">
                            {[1, 2, 4, 8, 16, 32].map((n) => (
                              <SelectItem key={n} id={String(n)} textValue={String(n)}>{n}</SelectItem>
                            ))}
                          </Select>
                        </div>
                        <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 flex items-center justify-between gap-4">
                          <div>
                            <p className="text-sm font-medium">Max concurrent downloads</p>
                            <p className="text-xs text-zinc-500 mt-0.5">Extra downloads wait in queue until a slot frees.</p>
                          </div>
                          <Select size="sm" aria-label="Max concurrent downloads" selectedKey={String(maxConcurrent)} onSelectionChange={(key) => { setMaxConcurrent(Number(key)); localStorage.setItem("ridm-max-concurrent", String(key)); }} className="w-[90px] shrink-0">
                            {[1, 2, 3, 4, 5, 10].map((n) => (
                              <SelectItem key={n} id={String(n)} textValue={String(n)}>{n}</SelectItem>
                            ))}
                          </Select>
                        </div>
                        <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 flex items-center justify-between gap-4">
                          <div>
                            <p className="text-sm font-medium">Speed limit</p>
                            <p className="text-xs text-zinc-500 mt-0.5">Cap total download speed across all downloads.</p>
                          </div>
                          <Select size="sm" aria-label="Speed limit" selectedKey={String(speedLimit)} onSelectionChange={(key) => { setSpeedLimit(Number(key)); localStorage.setItem("ridm-speed-limit", String(key)); }} className="w-[130px] shrink-0">
                            {[[0, "Unlimited"], [512, "512 KB/s"], [1024, "1 MB/s"], [2048, "2 MB/s"], [5120, "5 MB/s"], [10240, "10 MB/s"]].map(([n, label]) => (
                              <SelectItem key={n} id={String(n)} textValue={String(label)}>{label}</SelectItem>
                            ))}
                          </Select>
                        </div>
                        <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 flex items-center justify-between gap-4">
                          <div>
                            <p className="text-sm font-medium">Detect download links in clipboard</p>
                            <p className="text-xs text-zinc-500 mt-0.5">When R-IDM gains focus and the clipboard holds a new link, offer to add it. Never adds automatically.</p>
                          </div>
                          <button role="switch" aria-checked={clipDetect} aria-label="Detect download links in clipboard"
                            onClick={() => { const v = !clipDetect; setClipDetect(v); localStorage.setItem("ridm-clipboard-detect", v ? "1" : "0"); }}
                            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${clipDetect ? "bg-[var(--ridm-accent)]" : "bg-zinc-300 dark:bg-zinc-700"}`}>
                            <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${clipDetect ? "left-[22px]" : "left-0.5"}`} />
                          </button>
                        </div>
                        <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 flex items-center justify-between gap-4">
                          <div>
                            <p className="text-sm font-medium">Start R-IDM when system starts</p>
                            <p className="text-xs text-zinc-500 mt-0.5">Launch in the tray at login so scheduled downloads and browser capture are ready.</p>
                          </div>
                          <button role="switch" aria-checked={!!autostart} aria-label="Start R-IDM when system starts" disabled={autostart === null}
                            onClick={async () => {
                              const v = !autostart;
                              try {
                                if (v) await enableAutostart(); else await disableAutostart();
                                setAutostart(await isAutostartEnabled());
                              } catch (e) { showNotice(`Could not ${v ? "enable" : "disable"} start on boot. ${String(e)}`); }
                            }}
                            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${autostart ? "bg-[var(--ridm-accent)]" : "bg-zinc-300 dark:bg-zinc-700"}`}>
                            <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${autostart ? "left-[22px]" : "left-0.5"}`} />
                          </button>
                        </div>
                        <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4">
                          <p className="text-sm font-medium">Extension pairing code</p>
                          <p className="text-xs text-zinc-500 mt-0.5">Paste this into the R-IDM Chrome extension popup so it can send downloads to the app. Regenerating disconnects paired extensions until they get the new code.</p>
                          <div className="flex items-center gap-2 mt-3">
                            <input type="text" readOnly value={bridgeToken.length > 8 ? bridgeToken.slice(0, 4) + "••••••••" + bridgeToken.slice(-4) : bridgeToken ? "••••••••" : ""} autoComplete="off" spellCheck={false} aria-label="Extension pairing code" className="flex-1 min-w-0 bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono outline-none" />
                            <Button variant="secondary" onClick={() => { navigator.clipboard.writeText(bridgeToken); setTokenCopied(true); setTimeout(() => setTokenCopied(false), 1500); }}>{tokenCopied ? "Copied" : "Copy"}</Button>
                            <Button variant="secondary" onClick={async () => setBridgeToken(await invoke<string>("regenerate_bridge_token"))}>Regenerate</Button>
                          </div>
                        </div>
                        <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4">
                          <div className="flex items-center gap-3 mb-2"><img src="/r-idm-relay-light.svg" alt="R-IDM" className="size-9 rounded-[10px] dark:hidden" /><img src="/r-idm-relay-dark.svg" alt="R-IDM" className="size-9 rounded-[10px] hidden dark:block" /><p className="text-sm font-medium">About R-IDM</p></div>
                          <p className="text-xs text-zinc-500 mt-0.5">Rust-powered Internet Download Manager. Segmented, resumable downloads for Windows and Linux.</p>
                        </div>
                      </div>
                    )}
                    {settingsPage === "Appearance" && (
                      <>
                      <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 flex items-center justify-between gap-4">
                        <div>
                          <p className="text-sm font-medium">Theme</p>
                          <p className="text-xs text-zinc-500 mt-0.5">Light, dark, or follow your system.</p>
                        </div>
                        <SegmentedControl selectedKeys={new Set([theme])} onSelectionChange={(keys) => keys.size > 0 && setTheme([...keys][0] as string)} aria-label="Theme">
                          <SegmentedControlItem id="light"><RiSunLine className="size-4 mr-1.5 inline" />Light</SegmentedControlItem>
                          <SegmentedControlItem id="dark"><RiMoonLine className="size-4 mr-1.5 inline" />Dark</SegmentedControlItem>
                          <SegmentedControlItem id="system"><RiComputerLine className="size-4 mr-1.5 inline" />System</SegmentedControlItem>
                        </SegmentedControl>
                      </div>
                      <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 mt-3">
                        <p className="text-sm font-medium">Accent color</p>
                        <p className="text-xs text-zinc-500 mt-0.5 mb-3">Primary color for buttons and progress bars.</p>
                        <div className="flex gap-2">
                          {Object.entries(accents).map(([name, hex]) => (
                            <button key={name} title={name} onClick={() => setAccent(name)} className={`size-8 rounded-full border-2 ${accent === name ? "border-zinc-900 dark:border-white scale-110" : "border-transparent"}`} style={{ backgroundColor: hex }} />
                          ))}
                        </div>
                      </div>
                      </>
                    )}
                    {settingsPage === "Downloads" && (
                      <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <p className="text-sm font-medium">Download folder</p>
                          <p className="text-xs text-zinc-500 mt-0.5 break-all">{dir}</p>
                        </div>
                        <Button variant="secondary" onClick={async () => {
                          const picked = await openDialog({ directory: true, defaultPath: dir });
                          if (typeof picked === "string") { setDir(picked); localStorage.setItem("ridm-dir", picked); }
                        }}>Choose folder</Button>
                      </div>
                    )}
                  </section>
                </div>
              )}
            </Modal>
          </ModalTrigger>
        </div>
      </aside>
      <div className="flex-1 min-w-0 flex flex-col h-full relative">
      <header className="absolute inset-x-0 top-0 z-10 px-6 pt-4 pb-10 flex items-center justify-between gap-4 bg-gradient-to-b from-white via-white/90 to-transparent dark:from-zinc-950 dark:via-zinc-950/90 pointer-events-none [&>*]:pointer-events-auto">
        <h2 className="text-base font-semibold">{category}</h2>
        <div className="flex items-center gap-3">
          <SearchField aria-label="Search downloads" placeholder="Search downloads" value={query} onChange={setQuery} className="w-64" />
          <button onClick={() => setNewOpen(true)} title="New download (Ctrl+N)" className="flex items-center gap-1.5 bg-[var(--ridm-accent)] hover:opacity-90 text-zinc-950 font-semibold text-sm px-4 py-2 rounded-lg shrink-0"><RiAddLine className="size-4" />New download</button>
          <Modal size="md" isOpen={newOpen} onOpenChange={setNewOpen}>
              {({ close }) => (
                <div className="-m-2">
                  <div className="flex items-start justify-between px-6 pt-6 pb-5 border-b border-zinc-200 dark:border-zinc-800">
                    <div className="flex items-center gap-3">
                      <img src="/r-idm-relay-light.svg" alt="R-IDM" className="size-11 rounded-xl dark:hidden" /><img src="/r-idm-relay-dark.svg" alt="R-IDM" className="size-11 rounded-xl hidden dark:block" />
                      <div>
                        <h3 className="text-base font-semibold leading-tight">New download</h3>
                        <p className="text-xs text-zinc-500 mt-0.5">Segmented, resumable, fast.</p>
                      </div>
                    </div>
                    <button onClick={close} aria-label="Close" className="size-7 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-500 hover:text-zinc-900 dark:hover:text-white flex items-center justify-center">×</button>
                  </div>
                  <div className="px-6 py-5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{batchMode ? "Download URLs" : "Download URL"}</label>
                      <div className="flex rounded-lg bg-zinc-100 dark:bg-zinc-900 p-0.5 text-xs font-medium">
                        <button onClick={() => setBatchMode(false)} className={`px-3 py-1 rounded-md ${!batchMode ? "bg-white dark:bg-zinc-800 shadow-sm" : "text-zinc-500"}`}>Single</button>
                        <button onClick={() => setBatchMode(true)} className={`px-3 py-1 rounded-md ${batchMode ? "bg-white dark:bg-zinc-800 shadow-sm" : "text-zinc-500"}`}>Batch</button>
                      </div>
                    </div>
                    {batchMode ? (
                      <>
                        <textarea autoFocus value={batchText} onChange={(e) => setBatchText(e.target.value)}
                          placeholder={"https://example.com/a.zip\nhttps://example.com/b.zip"} rows={6} spellCheck={false}
                          className="mt-2 w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-3 text-sm outline-none focus:border-[var(--ridm-accent)] placeholder:text-zinc-400 dark:placeholder:text-zinc-600 resize-none" />
                        <p className="text-xs text-zinc-500 mt-1.5">One link per line. {parseBatch(batchText).urls.length} valid{parseBatch(batchText).invalid ? `, ${parseBatch(batchText).invalid} invalid line${parseBatch(batchText).invalid === 1 ? "" : "s"} will be skipped` : ""}. Duplicates already in the list are skipped.</p>
                      </>
                    ) : (
                      <div className="relative mt-2">
                        <RiLinksLine className="size-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input autoFocus value={url} onChange={(e) => setUrl(e.target.value)}
                          onKeyDown={(e) => { if (e.key === "Enter" && url.trim()) { addDownload(); close(); } }}
                          placeholder="https://example.com/file.zip"
                          className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl pl-10 pr-4 py-3 text-sm outline-none focus:border-[var(--ridm-accent)] placeholder:text-zinc-400 dark:placeholder:text-zinc-600" />
                      </div>
                    )}
                    {!batchMode && (
                      <div className="mt-3">
                        <label className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Expected checksum (optional)</label>
                        <input value={expectedChecksum} onChange={(e) => setExpectedChecksum(e.target.value)}
                          placeholder="SHA-256, SHA-1 or MD5 hash, verified automatically on completion" spellCheck={false}
                          className="mt-2 w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2.5 text-xs font-mono outline-none focus:border-[var(--ridm-accent)] placeholder:text-zinc-400 dark:placeholder:text-zinc-600" />
                        {expectedChecksum.trim() && !checksumAlgoFor(expectedChecksum) && <p className="text-xs text-red-500 mt-1.5">Not a valid MD5 (32), SHA-1 (40) or SHA-256 (64) hex hash, it will be ignored.</p>}
                      </div>
                    )}
                    <div className="mt-4 grid grid-cols-2 gap-3">
                      <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-3 min-w-0">
                        <p className="text-[11px] font-medium text-zinc-500 flex items-center gap-1.5"><RiFolderLine className="size-3.5" />Saving to</p>
                        <p className="text-xs font-medium mt-1 truncate" title={dir}>{dir}</p>
                      </div>
                      <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-3">
                        <p className="text-[11px] font-medium text-zinc-500 flex items-center gap-1.5"><RiDownloadLine className="size-3.5" />Segments</p>
                        <p className="text-xs font-medium mt-1">{segments} parallel connections</p>
                      </div>
                    </div>
                  </div>
                  <div className="px-6 pb-5 -mt-1">
                    <label className="text-xs font-semibold uppercase tracking-wide text-zinc-500 flex items-center gap-1.5"><RiTimeLine className="size-3.5" />Schedule for later (optional)</label>
                    <div className="mt-2 grid grid-cols-2 gap-3">
                      <input type="date" aria-label="Schedule date" value={schedDate} onChange={(e) => setSchedDate(e.target.value)} className="mt-2 w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-[var(--ridm-accent)] dark:[color-scheme:dark]" />
                      <input type="time" aria-label="Schedule time" value={schedTime} onChange={(e) => setSchedTime(e.target.value)} className="mt-2 w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-[var(--ridm-accent)] dark:[color-scheme:dark]" />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2 px-6 py-4 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900/40 rounded-b-3xl">
                    <button onClick={close} className="px-4 py-2 rounded-lg text-sm border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 hover:bg-zinc-100 dark:hover:bg-zinc-900">Cancel</button>
                    <button onClick={async () => {
                      if (batchMode) {
                        const { urls, invalid } = parseBatch(batchText);
                        const when = scheduleWhen;
                        setBatchText(""); setSchedTime(""); close();
                        const { added, skipped, renamed } = await addUrls(urls, when, true);
                        showNotice(`Added ${added} download${added === 1 ? "" : "s"}${renamed ? `, renamed ${renamed} same-named` : ""}${skipped ? `, skipped ${skipped} duplicate${skipped === 1 ? "" : "s"}` : ""}${invalid ? `, ${invalid} invalid line${invalid === 1 ? "" : "s"}` : ""}.`);
                      } else { addDownload(); close(); }
                    }} disabled={batchMode ? !parseBatch(batchText).urls.length : !url.trim()} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold bg-[var(--ridm-accent)] text-zinc-950 hover:opacity-90 disabled:opacity-50"><RiDownloadLine className="size-4" />{batchMode ? (scheduleWhen > Date.now() ? `Schedule ${parseBatch(batchText).urls.length} downloads` : `Add ${parseBatch(batchText).urls.length} downloads`) : scheduleWhen > Date.now() ? "Schedule download" : "Add download"}</button>
                  </div>
                </div>
              )}
          </Modal>
        </div>
      </header>


      <main className="ridm-scroll px-6 pt-24 pb-4 space-y-3 flex-1 overflow-y-auto">
        {visible.length === 0 && (
          <div className="flex flex-col items-center justify-center py-24 text-center">
            <img src="/r-idm-relay-light.svg" alt="R-IDM" className="size-16 rounded-2xl mb-5 dark:hidden" /><img src="/r-idm-relay-dark.svg" alt="R-IDM" className="size-16 rounded-2xl mb-5 hidden dark:block" />
            <h3 className="text-base font-semibold mb-1">No downloads yet</h3>
            <p className="text-sm text-zinc-500 max-w-xs">Segmented, resumable downloads with dynamic pieces.</p>
            <button onClick={() => setNewOpen(true)} className="mt-5 flex items-center gap-1.5 bg-[var(--ridm-accent)] hover:opacity-90 text-zinc-950 font-semibold text-sm px-4 py-2 rounded-lg"><RiAddLine className="size-4" />New download</button>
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
                    onDelete={() => { setDeleting(d); setDeleteSource(false); }}
                    onCopyUrl={() => navigator.clipboard.writeText(d.url)}
                    onCopyPath={() => navigator.clipboard.writeText(`${destDirOf(d, dir)}/${d.filename}`)}
                    onRename={() => { setRenaming(d); setRenameText(d.filename); }}
                    onRedownload={() => { setDownloads((prev) => prev.map((x) => x.id === d.id ? { ...x, downloaded: 0, segments: [], status: "queued" as Status, checksumStatus: undefined, checksum: undefined } : x)); }}
                    onVerifyChecksum={() => { setVerifyFor(d); setVerifyText(d.expectedChecksum ?? ""); setVerifyResult(null); }}
                    onProperties={() => setPropsFor(d)} />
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
                    <button title="Delete" onClick={() => { setDeleting(d); setDeleteSource(false); }} className="size-8 rounded-lg flex items-center justify-center text-zinc-500 hover:bg-red-500/10 hover:text-red-500"><RiDeleteBinLine className="size-4" /></button>
                  </div>
                  {d.status !== "paused" && <Chip color={d.status === "failed" ? "rose" : d.status === "downloading" ? "cyan" : "neutral"}>{d.status}</Chip>}
                  <RowMenu showFolder={false}
                    onRefreshLink={["paused", "failed", "ready", "scheduled"].includes(d.status) ? () => { setRefreshing(d); setRefreshUrl(""); setRefreshError(""); setRefreshRestart(null); } : undefined}
                    onOpenFolder={() => revealItemInDir(`${destDirOf(d, dir)}/${d.filename}`).catch((e) => alert(friendlyError(e, "open the folder")))}
                    onDelete={() => { setDeleting(d); setDeleteSource(false); }}
                    onCopyUrl={() => navigator.clipboard.writeText(d.url)}
                    onCopyPath={() => navigator.clipboard.writeText(`${destDirOf(d, dir)}/${d.filename}`)}
                    onRename={() => { setRenaming(d); setRenameText(d.filename); }}
                    onRedownload={() => { setDownloads((prev) => prev.map((x) => x.id === d.id ? { ...x, downloaded: 0, segments: [], status: "queued" as Status } : x)); }}
                    onProperties={() => setPropsFor(d)} />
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
                  <button onClick={() => { setRefreshing(d); setRefreshUrl(""); setRefreshError(""); setRefreshRestart(null); }} title="Paste a fresh link for the same file and resume"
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
      {dragOver && (
        <div className="fixed inset-0 z-[60] bg-zinc-950/60 flex items-center justify-center pointer-events-none">
          <div className="border-2 border-dashed border-[var(--ridm-accent)] rounded-3xl px-12 py-10 text-center bg-zinc-950/40">
            <RiDownloadLine className="size-10 mx-auto text-[var(--ridm-accent)]" />
            <p className="mt-3 text-lg font-semibold text-white">Drop to add download</p>
            <p className="text-sm text-zinc-300 mt-1">Links, text with links, or a .txt file of links</p>
          </div>
        </div>
      )}
      {clipPrompt && (
        <div className="fixed bottom-5 right-5 z-50 w-[360px] rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-xl p-4 animate-[ridm-in_.25s_ease]">
          <p className="text-sm font-semibold flex items-center gap-2"><RiLinksLine className="size-4 text-[var(--ridm-accent)]" />Download link detected</p>
          <p className="text-xs text-zinc-500 mt-1 truncate" title={clipPrompt}>{urlLabel(clipPrompt)}</p>
          <div className="flex justify-end gap-2 mt-3">
            <Button variant="secondary" onClick={dismissClipPrompt}>Dismiss</Button>
            <Button onClick={async () => { const u = clipPrompt; dismissClipPrompt(); const { added } = await addUrls([u]); if (added) showNotice("Download added from clipboard."); }}>Add download</Button>
          </div>
        </div>
      )}
      {notice && !clipPrompt && (
        <div className="fixed bottom-5 right-5 z-50 max-w-[360px] rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-xl px-4 py-3 text-sm animate-[ridm-in_.25s_ease]">{notice}</div>
      )}
      {renaming && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={() => setRenaming(null)}>
          <div className="w-[420px] rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-semibold mb-3">Rename file</h3>
            <input value={renameText} onChange={(e) => setRenameText(e.target.value)} autoFocus className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 text-sm outline-none focus:border-[var(--ridm-accent)]" />
            <div className="flex justify-end gap-2 mt-4">
              <Button variant="secondary" onClick={() => setRenaming(null)}>Cancel</Button>
              <Button onClick={async () => {
                const name = renameText.trim();
                if (!name || name === renaming.filename) { setRenaming(null); return; }
                try {
                  await invoke("rename_file", { from: `${destDirOf(renaming, dir)}/${renaming.filename}`, to: `${renaming.saveDir ?? categoryDir(dir, name)}/${name}` });
                  setDownloads((prev) => prev.map((x) => x.id === renaming.id ? { ...x, filename: name } : x));
                  setRenaming(null);
                } catch (e) { alert(friendlyError(e, "rename the file")); }
              }}>Rename</Button>
            </div>
          </div>
        </div>
      )}
      {refreshing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={() => !refreshBusy && setRefreshing(null)}>
          <div className="w-[460px] rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-semibold mb-1">Refresh link</h3>
            <p className="text-sm text-zinc-500 mb-3 break-all">
              Paste a fresh link for <span className="font-medium text-zinc-700 dark:text-zinc-300">{refreshing.filename}</span>
              {refreshing.size != null ? ` (${fmt(refreshing.size)})` : ""}. Download resumes from {fmt(refreshing.downloaded)} already downloaded.
            </p>
            <input value={refreshUrl} onChange={(e) => { setRefreshUrl(e.target.value); setRefreshRestart(null); }} autoFocus
              placeholder="https://..." spellCheck={false}
              onKeyDown={(e) => { if (e.key === "Enter" && refreshUrl.trim() && !refreshBusy) refreshLink(); }}
              className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 text-sm outline-none focus:border-[var(--ridm-accent)]" />
            {refreshError && (
              <div className="mt-3 flex items-center gap-2.5 bg-red-500/10 border border-red-500/25 text-red-600 dark:text-red-400 rounded-xl px-3.5 py-2.5 text-xs">
                <RiErrorWarningLine className="size-4 shrink-0" />
                <span className="flex-1">{refreshError}</span>
              </div>
            )}
            <div className="flex justify-end gap-2 mt-4">
              <Button variant="secondary" onClick={() => setRefreshing(null)}>Cancel</Button>
              {refreshRestart
                ? <Button onClick={refreshRestartFromZero} disabled={refreshBusy}>{refreshBusy ? "Restarting..." : "Restart from zero with new link"}</Button>
                : <Button onClick={refreshLink} disabled={!refreshUrl.trim() || refreshBusy}>{refreshBusy ? "Checking..." : "Refresh and resume"}</Button>}
            </div>
          </div>
        </div>
      )}
      {propsFor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={() => setPropsFor(null)}>
          <div className="w-[460px] rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-semibold mb-3 break-all">{propsFor.filename}</h3>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between gap-4"><dt className="text-zinc-500">Size</dt><dd>{fmt(propsFor.size)}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-zinc-500">Status</dt><dd className="capitalize">{propsFor.status}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-zinc-500">Segments</dt><dd>{propsFor.segments.length || segments}</dd></div>
              <div><dt className="text-zinc-500 mb-0.5">Save path</dt><dd className="break-all text-xs">{destDirOf(propsFor, dir)}/{propsFor.filename}</dd></div>
              <div><dt className="text-zinc-500 mb-0.5">URL</dt><dd className="break-all text-xs">{propsFor.url}</dd></div>
              <div>
                <dt className="text-zinc-500 mb-0.5">SHA-256</dt>
                <dd className="break-all text-xs font-mono">{propsFor.checksumAlgo === "sha256" && propsFor.checksum ? propsFor.checksum : "Not computed yet"}</dd>
                <div className="flex gap-2 mt-2">
                  <Button variant="secondary" disabled={propsHashBusy} onClick={async () => {
                    setPropsHashBusy(true);
                    try {
                      const hash = await invoke<string>("checksum_file", { path: `${destDirOf(propsFor, dir)}/${propsFor.filename}`, algo: "sha256" });
                      setDownloads((prev) => prev.map((x) => x.id === propsFor.id ? { ...x, checksum: hash, checksumAlgo: "sha256" } : x));
                      setPropsFor({ ...propsFor, checksum: hash, checksumAlgo: "sha256" });
                    } catch (e) { alert(friendlyError(e, "compute the checksum")); }
                    finally { setPropsHashBusy(false); }
                  }}>{propsHashBusy ? "Computing..." : "Compute"}</Button>
                  {propsFor.checksumAlgo === "sha256" && propsFor.checksum && (
                    <Button variant="secondary" onClick={() => navigator.clipboard.writeText(propsFor.checksum!)}>Copy</Button>
                  )}
                </div>
                {propsFor.expectedChecksum && <p className="text-xs mt-2 break-all"><span className="text-zinc-500">Expected {algoLabel(checksumAlgoFor(propsFor.expectedChecksum) ?? undefined)}:</span> <span className="font-mono">{propsFor.expectedChecksum}</span>{propsFor.checksumStatus && <span className={`ml-2 font-semibold ${propsFor.checksumStatus === "verified" ? "text-emerald-500" : "text-red-500"}`}>{propsFor.checksumStatus === "verified" ? "Verified" : "Mismatch"}</span>}</p>}
              </div>
            </dl>
            <div className="flex justify-end mt-4"><Button variant="secondary" onClick={() => setPropsFor(null)}>Close</Button></div>
          </div>
        </div>
      )}
      {verifyFor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={() => !verifyBusy && setVerifyFor(null)}>
          <div className="w-[500px] rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-semibold mb-1">Verify checksum</h3>
            <p className="text-sm text-zinc-500 mb-3 break-all">Paste the expected hash for <span className="font-medium text-zinc-700 dark:text-zinc-300">{verifyFor.filename}</span>. MD5, SHA-1 and SHA-256 are detected by length.</p>
            <input value={verifyText} onChange={(e) => { setVerifyText(e.target.value); setVerifyResult(null); }} autoFocus
              placeholder="Expected hash" spellCheck={false}
              onKeyDown={(e) => { if (e.key === "Enter" && checksumAlgoFor(verifyText) && !verifyBusy) verifyChecksum(); }}
              className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono outline-none focus:border-[var(--ridm-accent)]" />
            {verifyText.trim() && !checksumAlgoFor(verifyText) && <p className="text-xs text-red-500 mt-1.5">Not a valid MD5 (32), SHA-1 (40) or SHA-256 (64) hex hash.</p>}
            {verifyResult && (
              <div className={`mt-3 rounded-xl px-3.5 py-2.5 text-xs border ${verifyResult.ok ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-600 dark:text-emerald-400" : "bg-red-500/10 border-red-500/25 text-red-600 dark:text-red-400"}`}>
                <p className="font-semibold text-sm">{verifyResult.ok ? `✓ ${algoLabel(verifyResult.algo)} matches` : `${algoLabel(verifyResult.algo)} mismatch`}</p>
                <p className="mt-1.5 break-all font-mono"><span className="font-sans font-medium">Expected:</span> {verifyText.trim().toLowerCase()}</p>
                <p className="break-all font-mono"><span className="font-sans font-medium">Actual:</span> {verifyResult.actual}</p>
              </div>
            )}
            <div className="flex justify-end gap-2 mt-4">
              <Button variant="secondary" onClick={() => setVerifyFor(null)}>Close</Button>
              <Button onClick={verifyChecksum} disabled={!checksumAlgoFor(verifyText) || verifyBusy}>{verifyBusy ? "Computing..." : "Verify"}</Button>
            </div>
          </div>
        </div>
      )}
      {deleting && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 w-full max-w-md shadow-xl">
            <h3 className="text-base font-semibold mb-1">Delete this download?</h3>
            <p className="text-sm text-zinc-500 break-all mb-4">{deleting.filename} will be removed from the list.</p>
            <label className="flex items-center gap-2.5 text-sm mb-5 cursor-pointer">
              <input type="checkbox" checked={deleteSource} onChange={(e) => setDeleteSource(e.target.checked)} className="size-4 accent-red-500" />
              Also delete the file from disk
            </label>
            <div className="flex gap-2 justify-end">
              <Button variant="secondary" onClick={() => setDeleting(null)}>Cancel</Button>
              <Button onClick={() => { remove(deleting, deleteSource); setDeleting(null); }}>Delete</Button>
            </div>
          </div>
        </div>
      )}
      {duplicate && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 w-full max-w-md shadow-xl">
            <h3 className="text-base font-semibold mb-1">File already exists</h3>
            <p className="text-sm text-zinc-500 break-all mb-5">{duplicate.filename} already exists in {destDirOf(duplicate, dir)}. What do you want to do?</p>
            <div className="flex flex-col gap-2">
              <Button onClick={() => { const d = duplicate; setDuplicate(null); start(d, true, true); }}>Overwrite safely</Button>
              <Button variant="secondary" onClick={() => {
                const d = duplicate;
                const dot = d.filename.lastIndexOf(".");
                const base = dot > 0 ? d.filename.slice(0, dot) : d.filename;
                const ext = dot > 0 ? d.filename.slice(dot) : "";
                let n = 1;
                const taken = new Set(downloadsRef.current.map((x) => x.filename));
                while (taken.has(`${base} (${n})${ext}`)) n++;
                const renamed = { ...d, filename: `${base} (${n})${ext}` };
                setDownloads((prev) => prev.map((x) => x.id === d.id ? renamed : x));
                setDuplicate(null);
                setTimeout(() => start(renamed, true), 0);
              }}>Keep both (rename copy)</Button>
              <Button variant="secondary" onClick={() => setDuplicate(null)}>Cancel</Button>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
