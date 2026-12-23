import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Modal } from "@/components/base/modal/modal";
import { DialogFooter } from "@/components/download/dialog-footer";

export function RenameDialog({ text, onText, onClose, onRename }: {
  text: string; onText: (v: string) => void; onClose: () => void; onRename: () => void;
}) {
  return (
    <Modal isOpen onOpenChange={(open) => { if (!open) onClose(); }} aria-label="Rename file">
      <h3 className="text-ridm-title mb-3">Rename file</h3>
      <span className="mb-1 block text-ridm-body text-ridm-muted">New name</span>
      <Input value={text} onChange={onText} autoFocus aria-label="New name"
        onKeyDown={(e) => { if (e.key === "Enter") onRename(); }} />
      <div className="mt-4">
        <DialogFooter onCancel={onClose}>
          <Button onClick={onRename}>Rename</Button>
        </DialogFooter>
      </div>
    </Modal>
  );
}
