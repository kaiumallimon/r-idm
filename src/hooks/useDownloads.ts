import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import { categoryDir } from "@/categories";
import { checksumAlgoFor, destDirOf, downloadFailureMessage, friendlyError, numberedName, sanitizeFilename, type Download, type Status } from "@/lib/download";

export type StartDownload = (d: Download, force?: boolean, tempOverwrite?: boolean) => Promise<void>;

interface UseDownloadsParams {
  // Assigned by useDownloadActions each render; the capture listener
  // auto-starts through it, exactly as the old in-App startRef did.
  startRef: { current: StartDownload };
  url: string;
  scheduleWhen: number;
  expectedChecksum: string;
  setUrl: Dispatch<SetStateAction<string>>;
  setExpectedChecksum: Dispatch<SetStateAction<string>>;
  setSchedTime: Dispatch<SetStateAction<string>>;
  showNotice: (msg: string) => void;
  showError: (msg: string) => void;
}

export function useDownloads({ startRef, url, scheduleWhen, expectedChecksum, setUrl, setExpectedChecksum, setSchedTime, showNotice, showError }: UseDownloadsParams) {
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
  // Persist on structural/status changes immediately; progress-only
  // updates (downloaded/speed/segments ticking ~4x/s) persist at most
  // every 5 s, plus on unload. Serializing the whole list per tick
  // was pure churn on the main thread.
  const persistRef = useRef<Download[]>(downloads);
  persistRef.current = downloads;
  const persistSignatureRef = useRef("");
  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const persist = () => {
      persistTimerRef.current = null;
      try {
        localStorage.setItem("ridm-downloads", JSON.stringify(persistRef.current.map((d) => ({ ...d, cookie: undefined }))));
      } catch { /* storage full/unavailable: list still works in memory */ }
    };
    const signature = JSON.stringify(downloads.map((d) => [
      d.id, d.status, d.filename, d.size, d.url, d.saveDir, d.scheduledAt,
      d.completedAt, d.error, d.checksumStatus, d.tempOverwrite,
    ]));
    if (signature !== persistSignatureRef.current) {
      persistSignatureRef.current = signature;
      if (persistTimerRef.current) clearTimeout(persistTimerRef.current);
      persist();
    } else if (!persistTimerRef.current) {
      persistTimerRef.current = setTimeout(persist, 5000);
    }
  }, [downloads]);
  useEffect(() => {
    const onUnload = () => {
      try {
        localStorage.setItem("ridm-downloads", JSON.stringify(persistRef.current.map((d) => ({ ...d, cookie: undefined }))));
      } catch { /* ignore */ }
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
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
    type ProgressPayload = { id: string; downloaded: number; total: number | null; segments: [number, number][]; status: string; error: string | null };
    // Throttle progress to ~4 updates/sec (design.md s10/s11): keep only
    // the latest event per download and flush on a 250ms timer. Terminal
    // states (completed/failed/paused) apply immediately.
    const pendingProgress = new Map<string, ProgressPayload>();
    let progressTimer: ReturnType<typeof setTimeout> | null = null;
    const applyProgress = (payload: ProgressPayload) => {
        const { id, downloaded, segments: segs, status, error } = payload;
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
                } catch (e) { showError(friendlyError(e, "finish the download")); }
                if (title === "Checksum mismatch") showError(`Completed · checksum mismatch · ${d.filename}`);
                else showNotice(`Completed · ${d.filename}`);
                try { let ok = await isPermissionGranted(); if (!ok) ok = (await requestPermission()) === "granted"; if (ok) sendNotification({ title, body: d.filename }); } catch { /* notifications optional */ }
              })();
              return { ...d, status: "completed", downloaded: d.size ?? d.downloaded, speed: 0, tempOverwrite: false, completedAt: Date.now(), cookie: undefined };
            }
            if (status === "failed") {
              if (pauseIntentRef.current.delete(id)) return { ...d, status: "paused" as Status, speed: 0 };
              if (d.status !== "failed") showError("Failed · " + d.filename + " · " + downloadFailureMessage(error));
              return { ...d, status: "failed", error: error ?? "failed", speed: 0 };
            }
            if (status === "paused") { pauseIntentRef.current.delete(id); return { ...d, status: "paused", speed: 0 }; }
            const now = Date.now();
            const dt = (now - d.lastTick) / 1000;
            let speed = d.speed;
            let lastTick = d.lastTick;
            let lastBytes = d.lastBytes;
            if (downloaded < d.lastBytes) {
              // Resume can first report fewer bytes than the persisted
              // count; reset the baseline instead of negative speed.
              speed = 0;
              lastTick = now;
              lastBytes = downloaded;
            } else if (dt >= 0.5) {
              const instant = Math.max(0, (downloaded - d.lastBytes) / dt);
              speed = Math.max(0, speed === 0 ? instant : speed * 0.7 + instant * 0.3);
              lastTick = now;
              lastBytes = downloaded;
            }
            return { ...d, downloaded, segments: segs.length ? segs : d.segments, speed, lastTick, lastBytes, speedHistory: [...(d.speedHistory ?? []), speed].slice(-30) };
          })
        );
    };
    const flushProgress = () => {
      progressTimer = null;
      const batch = [...pendingProgress.values()];
      pendingProgress.clear();
      for (const payload of batch) applyProgress(payload);
    };
    const unlisten = listen<ProgressPayload>("download-progress", (event) => {
      const payload = event.payload;
      if (payload.status === "completed" || payload.status === "failed" || payload.status === "paused") {
        pendingProgress.delete(payload.id);
        applyProgress(payload);
        return;
      }
      pendingProgress.set(payload.id, payload);
      if (!progressTimer) progressTimer = setTimeout(flushProgress, 250);
    });
    return () => {
      if (progressTimer) clearTimeout(progressTimer);
      unlisten.then((f) => f());
    };
  }, []);

  useEffect(() => {
    const unlisten = listen<{ url: string; filename: string; size: number | null; supportsRange: boolean; cookie?: string; referer?: string; userAgent?: string; scheduledAt?: number; folder?: string }>("capture-confirmed", (event) => {
      const d: Download = { id: crypto.randomUUID(), url: event.payload.url, filename: sanitizeFilename(event.payload.filename), size: event.payload.size, supportsRange: event.payload.supportsRange, cookie: event.payload.cookie, referer: event.payload.referer, userAgent: event.payload.userAgent, saveDir: event.payload.folder, downloaded: 0, status: event.payload.scheduledAt ? "scheduled" : "ready", scheduledAt: event.payload.scheduledAt, speed: 0, segments: [], lastTick: Date.now(), lastBytes: 0 };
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
      setDownloads((prev) => prev.map((d) => d.id === id ? { ...d, filename: sanitizeFilename(probe.filename), size: probe.size, supportsRange: probe.supports_range, etag: probe.etag ?? undefined, lastModified: probe.last_modified ?? undefined, status: scheduled ? "scheduled" : "ready" } : d));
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
        probe.filename = sanitizeFilename(probe.filename);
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
        setDownloads((prev) => prev.map((d) => d.id === entry.id ? { ...d, filename: sanitizeFilename(probe.filename), size: probe.size, supportsRange: probe.supports_range, etag: probe.etag ?? undefined, lastModified: probe.last_modified ?? undefined, status: scheduled ? "scheduled" : "queued" } : d));
      } else {
        setDownloads((prev) => prev.map((d) => d.id === entry.id ? { ...d, filename: entry.url, status: "failed", error: error ?? "Probe failed" } : d));
      }
    }
    return { added: entries.length, skipped: urls.length - fresh.length, renamed };
  }

  return {
    downloads, setDownloads, dir, setDir,
    downloadsRef, dirRef, startingRef, pauseIntentRef,
    addDownload, addUrls,
  };
}
