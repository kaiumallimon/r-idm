import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Modal } from "@/components/base/modal/modal";

export function RenameDialog({ text, onText, onClose, onRename }: {
  text: string; onText: (v: string) => void; onClose: () => void; onRename: () => void;
}) {
  return (
    <Modal isOpen onOpenChange={(open) => { if (!open) onClose(); }} aria-label="Rename file">
      <h3 className="text-ridm-title mb-3">Rename file</h3>
      <Input value={text} onChange={onText} autoFocus aria-label="New name"
        onKeyDown={(e) => { if (e.key === "Enter") onRename(); }} />
      <div className="flex justify-end gap-2 mt-4">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button onClick={onRename}>Rename</Button>
      </div>
    </Modal>
  );
}
