import { Button } from "@/components/base/buttons/button";
import { Modal } from "@/components/base/modal/modal";
import { DialogFooter } from "@/components/download/dialog-footer";
import { destDirOf, type Download } from "@/lib/download";

export function DuplicateDialog({ download, dir, onOverwrite, onKeepBoth, onCancel }: {
  download: Download; dir: string;
  onOverwrite: () => void; onKeepBoth: () => void; onCancel: () => void;
}) {
  return (
    <Modal isOpen role="alertdialog" onOpenChange={(open) => { if (!open) onCancel(); }} aria-label="File already exists">
      <h3 className="text-ridm-title mb-1">File already exists</h3>
      <p className="text-ridm-body text-ridm-muted break-all mb-5">
        {download.filename} is in {destDirOf(download, dir)}.
      </p>
      <DialogFooter onCancel={onCancel}>
        <Button variant="secondary" onClick={onKeepBoth}>Keep both</Button>
        <Button onClick={onOverwrite}>Overwrite safely</Button>
      </DialogFooter>
    </Modal>
  );
}
