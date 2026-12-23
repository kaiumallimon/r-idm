import { useEffect, type Dispatch, type SetStateAction } from "react";
import { invoke } from "@tauri-apps/api/core";
import { checksumAlgoFor, destDirOf, fmt, friendlyError, validatorsMatch, type Download, type Status } from "@/lib/download";
import type { StartDownload } from "@/hooks/useDownloads";

export interface RefreshRestart {
  url: string;
  size: number | null;
  supportsRange: boolean;
  etag: string | null;
  lastModified: string | null;
}

export interface VerifyResult {
  ok: boolean;
  actual: string;
  algo: string;
}

interface UseDownloadActionsParams {
  downloads: Download[];
  setDownloads: Dispatch<SetStateAction<Download[]>>;
  downloadsRef: { current: Download[] };
  startingRef: { current: Set<string> };
  pauseIntentRef: { current: Set<string> };
  startRef: { current: StartDownload };
  dir: string;
  segments: number;
  maxConcurrent: number;
  setDuplicate: Dispatch<SetStateAction<Download | null>>;
  refreshing: Download | null;
  setRefreshing: Dispatch<SetStateAction<Download | null>>;
  refreshUrl: string;
  setRefreshUrl: Dispatch<SetStateAction<string>>;
  setRefreshError: Dispatch<SetStateAction<string>>;
  setRefreshBusy: Dispatch<SetStateAction<boolean>>;
  refreshRestart: RefreshRestart | null;
  setRefreshRestart: Dispatch<SetStateAction<RefreshRestart | null>>;
  verifyFor: Download | null;
  verifyText: string;
  setVerifyBusy: Dispatch<SetStateAction<boolean>>;
  setVerifyResult: Dispatch<SetStateAction<VerifyResult | null>>;
  showError: (msg: string) => void;
}

export function useDownloadActions({
  downloads, setDownloads, downloadsRef, startingRef, pauseIntentRef, startRef,
  dir, segments, maxConcurrent, setDuplicate,
  refreshing, setRefreshing, refreshUrl, setRefreshUrl, setRefreshError,
  setRefreshBusy, refreshRestart, setRefreshRestart,
  verifyFor, verifyText, setVerifyBusy, setVerifyResult, showError,
}: UseDownloadActionsParams) {
  async function pause(d: Download) {
    if (startingRef.current.has(d.id)) {
      // Engine task does not exist yet; start() checks this intent
      // before launching and aborts to paused instead.
      pauseIntentRef.current.add(d.id);
      setDownloads((prev) => prev.map((x) => x.id === d.id ? { ...x, status: "paused" as Status, speed: 0 } : x));
      return;
    }
    pauseIntentRef.current.add(d.id);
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
      showError(friendlyError(e, "compute the checksum"));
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

  return { pause, refreshLink, refreshRestartFromZero, verifyChecksum, remove, start };
}
