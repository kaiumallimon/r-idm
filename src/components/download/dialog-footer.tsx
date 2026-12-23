import type { ReactNode } from "react";
import { Button } from "@/components/base/buttons/button";

export interface DialogFooterProps {
  cancelLabel?: string;
  onCancel?: () => void;
  children?: ReactNode;
}

/** design.md s6 Dialog actions: right-aligned, Cancel secondary first. */
export function DialogFooter({ cancelLabel = "Cancel", onCancel, children }: DialogFooterProps) {
  return (
    <div className="flex items-center justify-end gap-2.5">
      {onCancel && (
        <Button variant="secondary" onClick={onCancel}>{cancelLabel}</Button>
      )}
      {children}
    </div>
  );
}
