import { Button } from "@/components/base/buttons/button";
import { Checkbox } from "@/components/base/checkbox/checkbox";
import { Modal } from "@/components/base/modal/modal";
import { DialogFooter } from "@/components/download/dialog-footer";
import type { Download } from "@/lib/download";

export function DeleteDialog({ download, deleteSource, onDeleteSource, onClose, onDelete }: {
  download: Download; deleteSource: boolean; onDeleteSource: (v: boolean) => void;
  onClose: () => void; onDelete: () => void;
}) {
  return (
    <Modal isOpen role="alertdialog" onOpenChange={(open) => { if (!open) onClose(); }} aria-label="Delete download?">
      <h3 className="text-ridm-title mb-1">Delete download?</h3>
      <p className="text-ridm-body text-ridm-muted break-all mb-2">{download.filename} leaves the list.</p>
      <Checkbox isSelected={deleteSource} onChange={onDeleteSource}>Also delete the file from disk</Checkbox>
      <DialogFooter onCancel={onClose}>
        <Button variant="danger" onClick={onDelete}>Delete</Button>
      </DialogFooter>
    </Modal>
  );
}
