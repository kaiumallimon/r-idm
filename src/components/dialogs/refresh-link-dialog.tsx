import { RiErrorWarningLine } from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Modal } from "@/components/base/modal/modal";
import { fmt, type Download } from "@/lib/download";

export function RefreshLinkDialog({ download, url, onUrl, error, restart, busy, onClose, onRefresh, onRestart }: {
  download: Download; url: string; onUrl: (v: string) => void; error: string;
  restart: boolean; busy: boolean; onClose: () => void; onRefresh: () => void; onRestart: () => void;
}) {
  return (
    <Modal isOpen isDismissable={!busy} onOpenChange={(open) => { if (!open && !busy) onClose(); }} aria-label="Refresh link">
      <h3 className="text-ridm-title mb-1">Refresh link</h3>
      <p className="text-ridm-body text-ridm-muted mb-3 break-all">
        Paste a fresh link for <span className="font-medium text-ridm-text">{download.filename}</span>
        {download.size != null ? ` (${fmt(download.size)})` : ""}. Download resumes from {fmt(download.downloaded)} already downloaded.
      </p>
      <Input value={url} onChange={onUrl} autoFocus aria-label="New link" placeholder="https://..." spellCheck="false"
        onKeyDown={(e) => { if (e.key === "Enter" && url.trim() && !busy) onRefresh(); }} />
      {error && (
        <div role="alert" className="mt-3 flex items-center gap-2.5 bg-ridm-danger-soft rounded-[14px] px-3.5 py-2.5 text-ridm-body">
          <RiErrorWarningLine className="size-4 shrink-0" />
          <span className="flex-1">{error}</span>
        </div>
      )}
      <div className="flex justify-end gap-2 mt-4">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        {restart
          ? <Button onClick={onRestart} disabled={busy}>{busy ? "Restarting..." : "Restart from zero with new link"}</Button>
          : <Button onClick={onRefresh} disabled={!url.trim() || busy}>{busy ? "Checking..." : "Refresh and resume"}</Button>}
      </div>
    </Modal>
  );
}
