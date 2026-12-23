import { Button } from "@/components/base/buttons/button";
import { Modal } from "@/components/base/modal/modal";
import { DialogFooter } from "@/components/download/dialog-footer";
import { algoLabel, checksumAlgoFor, destDirOf, fmt, type Download } from "@/lib/download";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="shrink-0 text-ridm-muted">{label}</dt>
      <dd className="min-w-0 text-right">{children}</dd>
    </div>
  );
}

export function PropertiesDialog({ download, dir, segments, hashBusy, onClose, onCompute, onCopyHash, onCopyLink }: {
  download: Download; dir: string; segments: number; hashBusy: boolean;
  onClose: () => void; onCompute: () => void; onCopyHash: () => void; onCopyLink: () => void;
}) {
  let source = download.url;
  try { source = new URL(download.url).host; } catch { /* keep raw */ }
  const status = download.status === "completed" && download.checksumStatus === "mismatch"
    ? "Completed · checksum mismatch"
    : download.status.charAt(0).toUpperCase() + download.status.slice(1);
  return (
    <Modal isOpen onOpenChange={(open) => { if (!open) onClose(); }} aria-label="Properties">
      <h3 className="text-ridm-title mb-3">Properties</h3>
      <p className="mb-3 break-all text-item-title">{download.filename}</p>
      <dl className="space-y-2 text-ridm-body">
        <Row label="Size">{fmt(download.size)}</Row>
        <Row label="Status">{status}</Row>
        <Row label="Path"><span className="break-all select-text">{destDirOf(download, dir)}</span></Row>
        <Row label="Source">{source}</Row>
        <Row label="Connections">{download.segments.length || segments}</Row>
        <div>
          <dt className="mb-0.5 text-ridm-muted">Link</dt>
          <dd className="break-all select-text">{download.url}</dd>
        </div>
        <div>
          <dt className="mb-0.5 text-ridm-muted">SHA-256</dt>
          <dd className="break-all font-mono select-text">
            {download.checksumAlgo === "sha256" && download.checksum ? download.checksum : "Not computed yet"}
          </dd>
          <div className="mt-2 flex gap-2">
            <Button variant="secondary" disabled={hashBusy} onClick={onCompute}>
              {hashBusy ? "Computing..." : "Compute"}
            </Button>
            {download.checksumAlgo === "sha256" && download.checksum && (
              <Button variant="secondary" onClick={onCopyHash}>Copy hash</Button>
            )}
          </div>
          {download.expectedChecksum && (
            <p className="mt-2 break-all">
              <span className="text-ridm-muted">Expected {algoLabel(checksumAlgoFor(download.expectedChecksum) ?? undefined)}:</span>{" "}
              <span className="font-mono select-text">{download.expectedChecksum}</span>
              {download.checksumStatus && (
                <span className={`ml-2 font-semibold ${download.checksumStatus === "verified" ? "text-ridm-accent-text" : "text-ridm-danger"}`}>
                  {download.checksumStatus === "verified" ? "Verified" : "Mismatch"}
                </span>
              )}
            </p>
          )}
        </div>
      </dl>
      <div className="mt-4">
        <DialogFooter cancelLabel="Close" onCancel={onClose}>
          <Button variant="secondary" onClick={onCopyLink}>Copy link</Button>
        </DialogFooter>
      </div>
    </Modal>
  );
}
