import { Button } from "@/components/base/buttons/button";
import { Modal } from "@/components/base/modal/modal";
import { destDirOf, type Download } from "@/lib/download";

export function DuplicateDialog({ download, dir, onOverwrite, onKeepBoth, onCancel }: {
  download: Download; dir: string;
  onOverwrite: () => void; onKeepBoth: () => void; onCancel: () => void;
}) {
  return (
    <Modal isOpen role="alertdialog" onOpenChange={(open) => { if (!open) onCancel(); }} aria-label="File already exists">
      <h3 className="text-ridm-title mb-1">File already exists</h3>
      <p className="text-ridm-body text-ridm-muted break-all mb-5">
        {download.filename} already exists in {destDirOf(download, dir)}. What do you want to do?
      </p>
      <div className="flex flex-col gap-2">
        <Button onClick={onOverwrite}>Overwrite safely</Button>
        <Button variant="secondary" onClick={onKeepBoth}>Keep both (rename copy)</Button>
        <Button variant="secondary" onClick={onCancel}>Cancel</Button>
      </div>
    </Modal>
  );
}
