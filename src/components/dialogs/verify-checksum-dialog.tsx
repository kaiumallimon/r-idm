import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Modal } from "@/components/base/modal/modal";
import { DialogFooter } from "@/components/download/dialog-footer";
import { algoLabel, checksumAlgoFor, type Download } from "@/lib/download";

export interface VerifyResult { ok: boolean; algo: string; actual: string }

export function VerifyChecksumDialog({ download, text, onText, result, busy, onClose, onVerify }: {
  download: Download; text: string; onText: (v: string) => void;
  result: VerifyResult | null; busy: boolean; onClose: () => void; onVerify: () => void;
}) {
  return (
    <Modal isOpen isDismissable={!busy} onOpenChange={(open) => { if (!open && !busy) onClose(); }} aria-label="Verify checksum">
      <h3 className="text-ridm-title mb-1">Verify checksum</h3>
      <p className="text-ridm-body text-ridm-muted mb-3 break-all">
        Paste the expected hash for <span className="font-medium text-ridm-text">{download.filename}</span>. MD5, SHA-1 and SHA-256 are detected by length.
      </p>
      <span className="mb-1 block text-ridm-body text-ridm-muted">Expected hash</span>
      <Input value={text} onChange={onText} autoFocus aria-label="Expected hash" placeholder="Expected hash" spellCheck="false"
        inputClassName="font-mono"
        onKeyDown={(e) => { if (e.key === "Enter" && checksumAlgoFor(text) && !busy) onVerify(); }} />
      {text.trim() && !checksumAlgoFor(text) && (
        <p className="text-ridm-body text-ridm-danger mt-1.5">Not a valid MD5 (32), SHA-1 (40) or SHA-256 (64) hex hash.</p>
      )}
      {result && (
        <div className={`mt-3 rounded-[14px] px-3.5 py-2.5 text-ridm-body ${result.ok ? "bg-ridm-success-soft" : "bg-ridm-danger-soft"}`}>
          <p className="font-semibold">{result.ok ? `✓ ${algoLabel(result.algo)} matches` : `${algoLabel(result.algo)} mismatch`}</p>
          <p className="mt-1.5 break-all font-mono select-text"><span className="font-sans font-medium">Expected:</span> {text.trim().toLowerCase()}</p>
          <p className="break-all font-mono select-text"><span className="font-sans font-medium">Actual:</span> {result.actual}</p>
        </div>
      )}
      <div className="mt-4">
        <DialogFooter cancelLabel="Close" onCancel={onClose}>
          <Button onClick={onVerify} disabled={!checksumAlgoFor(text) || busy}>{busy ? "Computing..." : "Verify"}</Button>
        </DialogFooter>
      </div>
    </Modal>
  );
}
