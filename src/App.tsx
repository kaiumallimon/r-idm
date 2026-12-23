import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Button } from "@/components/base/buttons/button";
import { categoryDir, categoryOf } from "./categories";
import { destDirOf, friendlyError, sanitizeFilename, type Download, type Status } from "@/lib/download";
import { RenameDialog } from "@/components/dialogs/rename-dialog";
import { RefreshLinkDialog } from "@/components/dialogs/refresh-link-dialog";
import { PropertiesDialog } from "@/components/dialogs/properties-dialog";
import { VerifyChecksumDialog } from "@/components/dialogs/verify-checksum-dialog";
import { DeleteDialog } from "@/components/dialogs/delete-dialog";
import { DuplicateDialog } from "@/components/dialogs/duplicate-dialog";
import { ClipboardPrompt } from "@/components/dialogs/clipboard-prompt";
import { SettingsView, type SettingsPage } from "@/components/settings/settings-view";
import { StorageView } from "@/components/storage/storage-view";
import { AddDownloadModal } from "@/components/add-download-modal";
import { CommandBar } from "@/components/main/command-bar";
import { FilterPills } from "@/components/main/filter-pills";
import { ActivityLayout } from "@/components/main/activity-layout";
import { DownloadSection } from "@/components/main/download-section";
import { RowMenu, type RowMenuState } from "@/components/main/row-menu";
import { EmptyState, DropOverlay } from "@/components/download";
import { openPath, revealItemInDir } from "@tauri-apps/plugin-opener";
import { useSettings } from "@/hooks/useSettings";
import { useDownloads, type StartDownload } from "@/hooks/useDownloads";
import { useDownloadActions, type RefreshRestart, type VerifyResult } from "@/hooks/useDownloadActions";
import { useLinkIntake } from "@/hooks/useLinkIntake";
import { useToasts } from "@/hooks/useToasts";
import { ToastViewport } from "@/components/toasts";
import { RiHardDriveLine, RiSettings3Line } from "@remixicon/react";

export default function App() {
  const [url, setUrl] = useState("");
  const [batchMode, setBatchMode] = useState(false);
  const [batchText, setBatchText] = useState("");
  const [expectedChecksum, setExpectedChecksum] = useState("");
  const [verifyFor, setVerifyFor] = useState<Download | null>(null);
  const [verifyText, setVerifyText] = useState("");
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyResult, setVerifyResult] = useState<VerifyResult | null>(null);
  const [propsHashBusy, setPropsHashBusy] = useState(false);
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
  const [showAll, setShowAll] = useState(false);
  const [menu, setMenu] = useState<RowMenuState | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [topIds, setTopIds] = useState<string[]>([]);
  const commandRef = useRef<HTMLInputElement>(null);
  const [category, setCategory] = useState("All");
  const [settingsPage, setSettingsPage] = useState<SettingsPage>("General");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [storageOpen, setStorageOpen] = useState(false);
  const [duplicate, setDuplicate] = useState<Download | null>(null);
  const [deleting, setDeleting] = useState<Download | null>(null);
  const [renaming, setRenaming] = useState<Download | null>(null);
  const [renameText, setRenameText] = useState("");
  const [propsFor, setPropsFor] = useState<Download | null>(null);
  const [refreshing, setRefreshing] = useState<Download | null>(null);
  const [refreshUrl, setRefreshUrl] = useState("");
  const [refreshError, setRefreshError] = useState("");
  const [refreshBusy, setRefreshBusy] = useState(false);
  const [refreshRestart, setRefreshRestart] = useState<RefreshRestart | null>(null);
  const [deleteSource, setDeleteSource] = useState(false);
  // Capture auto-start goes through this ref; useDownloadActions assigns
  // the real start() to it on every render, as the old in-App code did.
  const startRef = useRef<StartDownload>(async () => {});
  const { toasts, showNotice, showError, dismissToast } = useToasts();
  const {
    downloads, setDownloads, dir, setDir, downloadsRef,
    startingRef, pauseIntentRef, addDownload, addUrls,
  } = useDownloads({ startRef, url, scheduleWhen, expectedChecksum, setUrl, setExpectedChecksum, setSchedTime, showNotice, showError });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "n") { e.preventDefault(); setNewOpen(true); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        commandRef.current?.focus(); commandRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const {
    autostart, setAutostart, clipDetect, setClipDetect, segments, setSegments,
    theme, setTheme, bridgeToken, setBridgeToken, tokenCopied, setTokenCopied,
    speedLimit, setSpeedLimit, maxConcurrent, setMaxConcurrent,
    accent, setAccent,
  } = useSettings();
  const { pause, refreshLink, refreshRestartFromZero, verifyChecksum, remove, start } =
    useDownloadActions({
      downloads, setDownloads, downloadsRef, startingRef, pauseIntentRef, startRef,
      dir, segments, maxConcurrent, setDuplicate,
      refreshing, setRefreshing, refreshUrl, setRefreshUrl, setRefreshError,
      setRefreshBusy, refreshRestart, setRefreshRestart,
      verifyFor, verifyText, setVerifyBusy, setVerifyResult, showError,
    });


  const { clipPrompt, dragOver, dismissClipPrompt } = useLinkIntake({
    clipDetect, downloadsRef, addUrls, showNotice, setBatchMode, setUrl, setNewOpen,
  });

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
  const searchText = /^https?:\/\/\S+$/i.test(query.trim()) ? "" : query;
  const visible = downloads
    .filter((d) => (!searchText || `${d.filename} ${d.url}`.toLowerCase().includes(searchText.toLowerCase())) && inCategory(d, category))
    .sort((a, b) => statusOrder[a.status] - statusOrder[b.status]
      || (a.status === "scheduled" ? (a.scheduledAt ?? 0) - (b.scheduledAt ?? 0) : 0)
      || (a.status === "completed" ? (b.completedAt ?? 0) - (a.completedAt ?? 0) : 0));

  const openFile = (d: Download) =>
    openPath(`${destDirOf(d, dir)}/${d.filename}`).catch((e) => showError(friendlyError(e, "open the file")));
  const openFolder = (d: Download) =>
    revealItemInDir(`${destDirOf(d, dir)}/${d.filename}`).catch((e) => showError(friendlyError(e, "open the folder")));
  const onPrimary = (d: Download) => {
    if (d.status === "completed") openFile(d);
    else if (d.status === "failed") { setRefreshing(d); setRefreshUrl(""); setRefreshError(""); setRefreshRestart(null); }
    else if (d.status === "downloading") pause(d);
    else if (d.status === "scheduled") {
      setDownloads((prev) => prev.map((x) => x.id === d.id ? { ...x, scheduledAt: undefined } : x));
      start({ ...d, scheduledAt: undefined });
    } else start(d);
  };
  const onCancel = async (d: Download) => {
    await pause(d);
    setDeleting(d);
    setDeleteSource(false);
  };
  const onPauseAll = () => {
    for (const d of downloadsRef.current) {
      if (d.status === "downloading" || d.status === "probing") pause(d);
    }
    setDownloads((prev) => prev.map((x) =>
      x.status === "queued" ? { ...x, status: "paused" as Status, speed: 0 } : x));
  };
  const onMenu = useCallback((d: Download, e: MouseEvent) => {
    setSelectedId(d.id);
    setMenu({ download: d, x: e.clientX, y: e.clientY });
  }, []);
  const onSelect = useCallback((d: Download) => setSelectedId(d.id), []);
  const onTopIds = useCallback((ids: string[]) => {
    setTopIds((prev) => prev.join(",") === ids.join(",") ? prev : ids);
  }, []);
  const sectionItems = visible.filter((d) => !topIds.includes(d.id));

  // Keyboard selection (design.md s11): arrows move among rendered
  // downloads, Enter primary, Space pause/resume, Del delete dialog,
  // Menu / Shift+F10 context menu, Esc closes menu or settings.
  useEffect(() => {
    const rendered = [
      ...topIds.map((id) => downloads.find((d) => d.id === id)).filter((d): d is Download => !!d),
      ...(showAll ? sectionItems : sectionItems.slice(0, 4)),
    ];
    if (rendered.length && !rendered.some((d) => d.id === selectedId)) {
      setSelectedId(rendered[0].id);
    }
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const editing = !!target?.closest("input, textarea, select, [contenteditable='true']");
      if (e.key === "Escape") {
        if (menu) { setMenu(null); return; }
        if (storageOpen) { setStorageOpen(false); return; }
        if (settingsOpen) { setSettingsOpen(false); return; }
        return;
      }
      if (editing || settingsOpen || storageOpen || menu || newOpen || deleting || renaming || refreshing || propsFor || verifyFor || duplicate) return;
      const index = rendered.findIndex((d) => d.id === selectedId);
      const current = index >= 0 ? rendered[index] : rendered[0];
      const focusDownload = (d: Download) => {
        setSelectedId(d.id);
        requestAnimationFrame(() => {
          document.querySelector<HTMLElement>(`[data-download-id="${d.id}"]`)?.focus();
        });
      };
      if (["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft", "Home", "End"].includes(e.key)) {
        if (!rendered.length) return;
        e.preventDefault();
        const delta = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1;
        const next = e.key === "Home" ? rendered[0]
          : e.key === "End" ? rendered[rendered.length - 1]
          : rendered[Math.min(rendered.length - 1, Math.max(0, (index < 0 ? 0 : index) + delta))];
        focusDownload(next);
        return;
      }
      if (!current) return;
      if (e.key === "Enter" && target?.dataset.downloadId) {
        e.preventDefault();
        onPrimary(current);
      } else if (e.key === " " && target?.dataset.downloadId) {
        e.preventDefault();
        if (current.status === "downloading") pause(current);
        else if (["paused", "queued", "ready", "scheduled"].includes(current.status)) onPrimary(current);
      } else if ((e.key === "Delete" || e.key === "Backspace") && target?.dataset.downloadId) {
        e.preventDefault();
        setDeleting(current);
        setDeleteSource(false);
      } else if ((e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) && target?.dataset.downloadId) {
        e.preventDefault();
        const rect = target.getBoundingClientRect();
        setMenu({ download: current, x: rect.left + 24, y: rect.top + 24 });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });


  return (
    <div className="ridm-scroll h-screen overflow-y-auto bg-ridm-ground text-ridm-text select-none">
      {settingsOpen ? (
        <SettingsView
          page={settingsPage} setPage={setSettingsPage} onDone={() => setSettingsOpen(false)}
          segments={segments} setSegments={setSegments}
          maxConcurrent={maxConcurrent} setMaxConcurrent={setMaxConcurrent}
          speedLimit={speedLimit} setSpeedLimit={setSpeedLimit}
          clipDetect={clipDetect} setClipDetect={setClipDetect}
          autostart={autostart} setAutostart={setAutostart} showNotice={showNotice}
          bridgeToken={bridgeToken} setBridgeToken={setBridgeToken}
          tokenCopied={tokenCopied} setTokenCopied={setTokenCopied}
          theme={theme} setTheme={setTheme}
          accent={accent} setAccent={setAccent}
          dir={dir} setDir={setDir}
        />
      ) : storageOpen ? (
        <StorageView
          downloads={downloads}
          baseDir={dir}
          onDone={() => setStorageOpen(false)}
          onCategory={(c) => { setCategory(c); setShowAll(false); setStorageOpen(false); }}
          onOpenFile={openFile}
          onDelete={(d) => { setDeleting(d); setDeleteSource(false); }}
          onDeleteUnfinished={async (candidates) => {
            let removed = 0;
            let failed = 0;
            for (const d of candidates) {
              // Re-check live state: never remove a download that became
              // active or completed after the confirmation opened.
              const current = downloadsRef.current.find((x) => x.id === d.id);
              if (!current || current.status === "completed" || current.status === "downloading" || current.status === "probing") continue;
              try { await remove(current, true); removed += 1; }
              catch { failed += 1; }
            }
            if (removed) showNotice(`Removed ${removed} unfinished download${removed === 1 ? "" : "s"}.`);
            if (failed) showError(`Could not delete ${failed} unfinished download${failed === 1 ? "" : "s"}. The partial files may be in use.`);
          }}
          onCleanMissing={async (missing) => {
            let removed = 0;
            for (const d of missing) {
              // List entries only, never files. Re-check live state so a
              // download that changed since the scan is left alone.
              const current = downloadsRef.current.find((x) => x.id === d.id);
              if (!current || current.status !== "completed") continue;
              await remove(current, false);
              removed += 1;
            }
            if (removed) showNotice(`Removed ${removed} missing ${removed === 1 ? "entry" : "entries"} from the list.`);
          }}
        />
      ) : (
      <CommandBar
        value={query}
        onValue={setQuery}
        inputRef={commandRef}
        onSubmitUrl={(u) => { setUrl(u); setBatchMode(false); setQuery(""); setNewOpen(true); }}
        onAdd={() => {
          const text = query.trim();
          if (/^https?:\/\/\S+$/i.test(text)) { setUrl(text); setBatchMode(false); setQuery(""); }
          setNewOpen(true);
        }}
        storageTrigger={(
          <Button variant="secondary-on-ground" leadingIcon={RiHardDriveLine} onClick={() => setStorageOpen(true)}>Storage</Button>
        )}
        settingsTrigger={(
          <Button variant="secondary-on-ground" leadingIcon={RiSettings3Line} onClick={() => setSettingsOpen(true)}>Settings</Button>
        )}
      />
      )}
      <AddDownloadModal
        newOpen={newOpen} setNewOpen={setNewOpen}
        url={url} setUrl={setUrl}
        batchMode={batchMode} setBatchMode={setBatchMode}
        batchText={batchText} setBatchText={setBatchText}
        expectedChecksum={expectedChecksum} setExpectedChecksum={setExpectedChecksum}
        dir={dir} segments={segments}
        schedDate={schedDate} setSchedDate={setSchedDate}
        schedTime={schedTime} setSchedTime={setSchedTime}
        scheduleWhen={scheduleWhen}
        addDownload={addDownload} addUrls={addUrls} showNotice={showNotice}
      />
      {!settingsOpen && !storageOpen && (
      <main className="flex flex-col gap-4 px-5 pb-5">
        {downloads.length === 0 ? (
          <EmptyState onAdd={() => setNewOpen(true)} />
        ) : (
          <>
            <ActivityLayout
              downloads={downloads}
              segments={segments}
              onPrimary={onPrimary}
              onPause={pause}
              onCancel={onCancel}
              onPauseAll={onPauseAll}
              onMenu={onMenu}
              onTopIds={onTopIds}
              selectedId={selectedId}
              onSelect={onSelect}
            />
            <div className="pt-2"><FilterPills category={category} allCount={downloads.length} onCategory={(c) => { setCategory(c); setShowAll(false); }} /></div>
            {sectionItems.length === 0 && topIds.length === 0 ? (
              <p className="rounded-[18px] bg-ridm-surface px-4 py-5 text-ridm-body text-ridm-muted">
                No downloads match{searchText ? ` "${searchText}"` : ""} in {category}.
              </p>
            ) : (
              <DownloadSection
                items={sectionItems}
                showAll={showAll}
                onShowAll={setShowAll}
                onPrimary={onPrimary}
                onMenu={onMenu}
                selectedId={selectedId}
                onSelect={onSelect}
              />
            )}
          </>
        )}
      </main>
      )}
      {dragOver && <DropOverlay />}
      {menu && (
        <RowMenu
          state={menu}
          onClose={() => setMenu(null)}
          actions={{
            onOpenFile: openFile,
            onOpenFolder: openFolder,
            onCopyLink: (d) => navigator.clipboard.writeText(d.url),
            onCopyPath: (d) => navigator.clipboard.writeText(`${destDirOf(d, dir)}/${d.filename}`),
            onRename: (d) => { setRenaming(d); setRenameText(d.filename); },
            onRedownload: (d) => setDownloads((prev) => prev.map((x) => x.id === d.id
              ? { ...x, downloaded: 0, segments: [], status: "queued" as Status, checksumStatus: undefined, checksum: undefined }
              : x)),
            onRefreshLink: (d) => { setRefreshing(d); setRefreshUrl(""); setRefreshError(""); setRefreshRestart(null); },
            onVerifyChecksum: (d) => { setVerifyFor(d); setVerifyText(d.expectedChecksum ?? ""); setVerifyResult(null); },
            onProperties: setPropsFor,
            onDelete: (d) => { setDeleting(d); setDeleteSource(false); },
            onRetry: (d) => start(d),
          }}
        />
      )}
      {clipPrompt && (
        <ClipboardPrompt url={clipPrompt} onDismiss={dismissClipPrompt}
          onAdd={async () => { const u = clipPrompt; dismissClipPrompt(); const { added } = await addUrls([u]); if (added) showNotice("Download added from clipboard."); }} />
      )}
      <ToastViewport toasts={toasts} onDismiss={dismissToast} />
      {renaming && (
        <RenameDialog text={renameText} onText={setRenameText} onClose={() => setRenaming(null)}
          onRename={async () => {
            const name = sanitizeFilename(renameText);
            if (!renameText.trim() || name === renaming.filename) { setRenaming(null); return; }
            try {
              await invoke("rename_file", { from: `${destDirOf(renaming, dir)}/${renaming.filename}`, to: `${renaming.saveDir ?? categoryDir(dir, name)}/${name}` });
              setDownloads((prev) => prev.map((x) => x.id === renaming.id ? { ...x, filename: name } : x));
              setRenaming(null);
            } catch (e) { showError(friendlyError(e, "rename the file")); }
          }} />
      )}
      {refreshing && (
        <RefreshLinkDialog download={refreshing} url={refreshUrl}
          onUrl={(v) => { setRefreshUrl(v); setRefreshRestart(null); }}
          error={refreshError} restart={!!refreshRestart} busy={refreshBusy}
          onClose={() => setRefreshing(null)} onRefresh={refreshLink} onRestart={refreshRestartFromZero} />
      )}
      {propsFor && (
        <PropertiesDialog download={propsFor} dir={dir} segments={segments} hashBusy={propsHashBusy}
          onClose={() => setPropsFor(null)}
          onCopyHash={() => navigator.clipboard.writeText(propsFor.checksum!)}
          onCopyLink={() => { navigator.clipboard.writeText(propsFor.url); showNotice("Link copied."); }}
          onCompute={async () => {
            setPropsHashBusy(true);
            try {
              const hash = await invoke<string>("checksum_file", { path: `${destDirOf(propsFor, dir)}/${propsFor.filename}`, algo: "sha256" });
              setDownloads((prev) => prev.map((x) => x.id === propsFor.id ? { ...x, checksum: hash, checksumAlgo: "sha256" } : x));
              setPropsFor({ ...propsFor, checksum: hash, checksumAlgo: "sha256" });
            } catch (e) { showError(friendlyError(e, "compute the checksum")); }
            finally { setPropsHashBusy(false); }
          }} />
      )}
      {verifyFor && (
        <VerifyChecksumDialog download={verifyFor} text={verifyText}
          onText={(v) => { setVerifyText(v); setVerifyResult(null); }}
          result={verifyResult} busy={verifyBusy}
          onClose={() => setVerifyFor(null)} onVerify={verifyChecksum} />
      )}
      {deleting && (
        <DeleteDialog download={deleting} deleteSource={deleteSource} onDeleteSource={setDeleteSource}
          onClose={() => setDeleting(null)}
          onDelete={() => { remove(deleting, deleteSource); setDeleting(null); }} />
      )}
      {duplicate && (
        <DuplicateDialog download={duplicate} dir={dir} onCancel={() => setDuplicate(null)}
          onOverwrite={() => { const d = duplicate; setDuplicate(null); start(d, true, true); }}
          onKeepBoth={() => {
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
          }} />
      )}
    </div>
  );
}
