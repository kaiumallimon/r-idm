import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { SearchField } from "@/components/base/search-field/search-field";
import { Button } from "@/components/base/buttons/button";
import { CATEGORY_EXTS, categoryDir, categoryOf } from "./categories";
import { destDirOf, friendlyError, type Download, type Status } from "@/lib/download";
import { RenameDialog } from "@/components/dialogs/rename-dialog";
import { RefreshLinkDialog } from "@/components/dialogs/refresh-link-dialog";
import { PropertiesDialog } from "@/components/dialogs/properties-dialog";
import { VerifyChecksumDialog } from "@/components/dialogs/verify-checksum-dialog";
import { DeleteDialog } from "@/components/dialogs/delete-dialog";
import { DuplicateDialog } from "@/components/dialogs/duplicate-dialog";
import { ClipboardPrompt } from "@/components/dialogs/clipboard-prompt";
import { Sidebar } from "@/components/sidebar";
import { AddDownloadModal } from "@/components/add-download-modal";
import { DownloadList } from "@/components/download-list";
import { useSettings } from "@/hooks/useSettings";
import { useDownloads, type StartDownload } from "@/hooks/useDownloads";
import { useDownloadActions, type RefreshRestart, type VerifyResult } from "@/hooks/useDownloadActions";
import { useLinkIntake } from "@/hooks/useLinkIntake";
import { RiAddLine, RiDownloadLine } from "@remixicon/react";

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
  const [category, setCategory] = useState("All");
  const [settingsPage, setSettingsPage] = useState("General");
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
  const {
    downloads, setDownloads, dir, setDir, downloadsRef,
    startingRef, pauseIntentRef, addDownload, addUrls,
  } = useDownloads({ startRef, url, scheduleWhen, expectedChecksum, setUrl, setExpectedChecksum, setSchedTime });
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
  const {
    autostart, setAutostart, clipDetect, setClipDetect, segments, setSegments,
    theme, setTheme, bridgeToken, setBridgeToken, tokenCopied, setTokenCopied,
    speedLimit, setSpeedLimit, maxConcurrent, setMaxConcurrent,
    accents, accent, setAccent,
  } = useSettings();
  const { pause, refreshLink, refreshRestartFromZero, verifyChecksum, remove, start } =
    useDownloadActions({
      downloads, setDownloads, downloadsRef, startingRef, pauseIntentRef, startRef,
      dir, segments, maxConcurrent, setDuplicate,
      refreshing, setRefreshing, refreshUrl, setRefreshUrl, setRefreshError,
      setRefreshBusy, refreshRestart, setRefreshRestart,
      verifyFor, verifyText, setVerifyBusy, setVerifyResult,
    });

  function showNotice(msg: string) {
    setNotice(msg);
    setTimeout(() => setNotice(""), 6000);
  }

  const { clipPrompt, dragOver, dismissClipPrompt } = useLinkIntake({
    clipDetect, downloadsRef, addUrls, showNotice, setBatchMode, setUrl, setNewOpen,
  });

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
      <Sidebar
        categories={categories} category={category} onCategory={setCategory}
        downloads={downloads} inCategory={inCategory} totalSpeed={totalSpeed}
        onNewDownload={() => setNewOpen(true)}
        settingsPage={settingsPage} setSettingsPage={setSettingsPage}
        segments={segments} setSegments={setSegments}
        maxConcurrent={maxConcurrent} setMaxConcurrent={setMaxConcurrent}
        speedLimit={speedLimit} setSpeedLimit={setSpeedLimit}
        clipDetect={clipDetect} setClipDetect={setClipDetect}
        autostart={autostart} setAutostart={setAutostart} showNotice={showNotice}
        bridgeToken={bridgeToken} setBridgeToken={setBridgeToken}
        tokenCopied={tokenCopied} setTokenCopied={setTokenCopied}
        theme={theme} setTheme={setTheme}
        accents={accents} accent={accent} setAccent={setAccent}
        dir={dir} setDir={setDir}
      />
      <div className="flex-1 min-w-0 flex flex-col h-full relative">
      <header className="absolute inset-x-0 top-0 z-10 px-6 pt-4 pb-10 flex items-center justify-between gap-4 bg-gradient-to-b from-white via-white/90 to-transparent dark:from-zinc-950 dark:via-zinc-950/90 pointer-events-none [&>*]:pointer-events-auto">
        <h2 className="text-base font-semibold">{category}</h2>
        <div className="flex items-center gap-3">
          <SearchField aria-label="Search downloads" placeholder="Search downloads" value={query} onChange={setQuery} className="w-64" />
          <Button onClick={() => setNewOpen(true)} title="New download (Ctrl+N)" leadingIcon={RiAddLine} className="shrink-0">New download</Button>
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
        </div>
      </header>

      <DownloadList
        visible={visible} dir={dir} onNewDownload={() => setNewOpen(true)}
        start={start} pause={pause} setDownloads={setDownloads}
        onDeleteRequest={(d) => { setDeleting(d); setDeleteSource(false); }}
        onRenameRequest={(d) => { setRenaming(d); setRenameText(d.filename); }}
        onVerifyRequest={(d) => { setVerifyFor(d); setVerifyText(d.expectedChecksum ?? ""); setVerifyResult(null); }}
        onRefreshRequest={(d) => { setRefreshing(d); setRefreshUrl(""); setRefreshError(""); setRefreshRestart(null); }}
        onProperties={setPropsFor}
      />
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
        <ClipboardPrompt url={clipPrompt} onDismiss={dismissClipPrompt}
          onAdd={async () => { const u = clipPrompt; dismissClipPrompt(); const { added } = await addUrls([u]); if (added) showNotice("Download added from clipboard."); }} />
      )}
      {notice && !clipPrompt && (
        <div role="status" className="fixed bottom-5 right-5 z-50 max-w-[360px] rounded-[18px] bg-ridm-panel text-ridm-panel-text px-[18px] py-3.5 text-ridm-body animate-[ridm-in_.25s_ease]">{notice}</div>
      )}
      {renaming && (
        <RenameDialog text={renameText} onText={setRenameText} onClose={() => setRenaming(null)}
          onRename={async () => {
            const name = renameText.trim();
            if (!name || name === renaming.filename) { setRenaming(null); return; }
            try {
              await invoke("rename_file", { from: `${destDirOf(renaming, dir)}/${renaming.filename}`, to: `${renaming.saveDir ?? categoryDir(dir, name)}/${name}` });
              setDownloads((prev) => prev.map((x) => x.id === renaming.id ? { ...x, filename: name } : x));
              setRenaming(null);
            } catch (e) { alert(friendlyError(e, "rename the file")); }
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
          onCompute={async () => {
            setPropsHashBusy(true);
            try {
              const hash = await invoke<string>("checksum_file", { path: `${destDirOf(propsFor, dir)}/${propsFor.filename}`, algo: "sha256" });
              setDownloads((prev) => prev.map((x) => x.id === propsFor.id ? { ...x, checksum: hash, checksumAlgo: "sha256" } : x));
              setPropsFor({ ...propsFor, checksum: hash, checksumAlgo: "sha256" });
            } catch (e) { alert(friendlyError(e, "compute the checksum")); }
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
    </div>
  );
}
