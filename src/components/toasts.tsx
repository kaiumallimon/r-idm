import { RiCloseLine } from "@remixicon/react";
import type { Toast } from "@/hooks/useToasts";

/** Bottom-center toast stack. Errors: danger-soft, role=alert, manual dismiss. */
export function ToastViewport({ toasts, onDismiss }: {
  toasts: Toast[]; onDismiss: (id: number) => void;
}) {
  if (!toasts.length) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-5 z-50 flex flex-col items-center gap-2 px-5">
      {toasts.map((toast) => toast.kind === "error" ? (
        <div key={toast.id} role="alert"
          className="pointer-events-auto flex w-full max-w-[min(560px,calc(100vw-40px))] items-center gap-2 rounded-[18px] bg-ridm-danger-soft px-[18px] py-3.5 text-ridm-body text-ridm-text animate-[ridm-toast-in_180ms_ease-out] motion-reduce:animate-[ridm-fade-in_180ms_ease-out]">
          <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">{toast.message}</span>
          <button type="button" aria-label="Dismiss" onClick={() => onDismiss(toast.id)}
            className="flex size-11 shrink-0 items-center justify-center rounded-full outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ridm-accent-text">
            <RiCloseLine className="size-4" />
          </button>
        </div>
      ) : (
        <div key={toast.id} role="status" aria-live="polite"
          className="pointer-events-auto w-full max-w-[min(560px,calc(100vw-40px))] rounded-[18px] bg-ridm-panel px-[18px] py-3.5 break-words text-center text-ridm-body [overflow-wrap:anywhere] text-ridm-panel-text animate-[ridm-toast-in_180ms_ease-out] motion-reduce:animate-[ridm-fade-in_180ms_ease-out]">
          {toast.message}
        </div>
      ))}
    </div>
  );
}
