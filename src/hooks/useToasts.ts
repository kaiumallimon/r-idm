import { useCallback, useRef, useState } from "react";

export type ToastKind = "info" | "error";
export interface Toast { id: number; kind: ToastKind; message: string }

/** design.md s6 Toast: info auto-dismisses after 6s, errors stay. */
export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);
  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);
  const showNotice = useCallback((message: string, kind: ToastKind = "info") => {
    const id = nextId.current++;
    setToasts((prev) => [...prev.filter((t) => !(t.kind === kind && t.message === message)).slice(-2), { id, kind, message }]);
    if (kind === "info") setTimeout(() => dismissToast(id), 6000);
  }, [dismissToast]);
  const showError = useCallback((message: string) => showNotice(message, "error"), [showNotice]);
  return { toasts, showNotice, showError, dismissToast };
}
