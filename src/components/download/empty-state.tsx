import { RiAddLine } from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";

export interface EmptyStateProps {
  onAdd?: () => void;
}

/** design.md s7 Empty: dashed 2px area radius 28, centered. */
export function EmptyState({ onAdd }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-[28px] border-2 border-dashed border-ridm-empty-border px-5 py-16 text-center select-none">
      <p className="text-empty-title text-ridm-text">No downloads yet</p>
      <p className="text-ridm-body text-ridm-muted">
        Paste a link above, or drop links or a .txt file here.
      </p>
      {onAdd && (
        <Button variant="primary" leadingIcon={RiAddLine} onClick={onAdd}>Add download</Button>
      )}
    </div>
  );
}
