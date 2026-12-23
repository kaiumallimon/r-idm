import { Button } from "@/components/base/buttons/button";
import { Modal } from "@/components/base/modal/modal";
import { algoLabel, checksumAlgoFor, destDirOf, fmt, type Download } from "@/lib/download";

export function PropertiesDialog({ download, dir, segments, hashBusy, onClose, onCompute, onCopyHash }: {
  download: Download; dir: string; segments: number; hashBusy: boolean;
  onClose: () => void; onCompute: () => void; onCopyHash: () => void;
}) {
  return (
    <Modal isOpen onOpenChange={(open) => { if (!open) onClose(); }} aria-label="Properties">
      <h3 className="text-ridm-title mb-3 break-all">{download.filename}</h3>
      <dl className="space-y-2 text-ridm-body">
        <div className="flex justify-between gap-4"><dt className="text-ridm-muted">Size</dt><dd>{fmt(download.size)}</dd></div>
        <div className="flex justify-between gap-4"><dt className="text-ridm-muted">Status</dt><dd className="capitalize">{download.status}</dd></div>
        <div className="flex justify-between gap-4"><dt className="text-ridm-muted">Segments</dt><dd>{download.segments.length || segments}</dd></div>
        <div><dt className="text-ridm-muted mb-0.5">Save path</dt><dd className="break-all select-text">{destDirOf(download, dir)}/{download.filename}</dd></div>
        <div><dt className="text-ridm-muted mb-0.5">URL</dt><dd className="break-all select-text">{download.url}</dd></div>
        <div>
          <dt className="text-ridm-muted mb-0.5">SHA-256</dt>
          <dd className="break-all font-mono select-text">{download.checksumAlgo === "sha256" && download.checksum ? download.checksum : "Not computed yet"}</dd>
          <div className="flex gap-2 mt-2">
            <Button variant="secondary" disabled={hashBusy} onClick={onCompute}>{hashBusy ? "Computing..." : "Compute"}</Button>
            {download.checksumAlgo === "sha256" && download.checksum && (
              <Button variant="secondary" onClick={onCopyHash}>Copy</Button>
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
      <div className="flex justify-end mt-4"><Button variant="secondary" onClick={onClose}>Close</Button></div>
    </Modal>
  );
}
