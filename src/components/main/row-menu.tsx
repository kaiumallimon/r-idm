import { useEffect, useRef, type ComponentType } from "react";
import {
  RiDeleteBinLine, RiEditLine, RiExternalLinkLine, RiFileCopyLine,
  RiFolderOpenLine, RiInformationLine, RiLinksLine, RiRestartLine,
  RiShieldCheckLine,
} from "@remixicon/react";
import type { Download } from "@/lib/download";

export interface RowMenuState {
  download: Download;
  x: number;
  y: number;
}

export interface RowMenuActions {
  onOpenFile: (d: Download) => void;
  onOpenFolder: (d: Download) => void;
  onCopyLink: (d: Download) => void;
  onCopyPath: (d: Download) => void;
  onRename: (d: Download) => void;
  onRedownload: (d: Download) => void;
  onRefreshLink: (d: Download) => void;
  onVerifyChecksum: (d: Download) => void;
  onProperties: (d: Download) => void;
  onDelete: (d: Download) => void;
  onRetry?: (d: Download) => void;
}

type Icon = ComponentType<{ className?: string }>;
interface Item { label: string; Icon: Icon; run: (d: Download) => void; danger?: boolean }

function itemsFor(d: Download, a: RowMenuActions): Item[] {
  const completed = d.status === "completed";
  const refreshable = ["paused", "failed", "ready", "scheduled"].includes(d.status);
  return [
    ...(completed ? [{ label: "Open file", Icon: RiExternalLinkLine, run: a.onOpenFile }] : []),
    { label: "Open folder", Icon: RiFolderOpenLine, run: a.onOpenFolder },
    { label: "Copy link", Icon: RiLinksLine, run: a.onCopyLink },
    { label: "Copy path", Icon: RiFileCopyLine, run: a.onCopyPath },
    ...(completed ? [{ label: "Rename", Icon: RiEditLine, run: a.onRename }] : []),
    ...(d.status === "failed" && a.onRetry ? [{ label: "Retry", Icon: RiRestartLine, run: a.onRetry }] : []),
    { label: "Redownload", Icon: RiRestartLine, run: a.onRedownload },
    ...(refreshable ? [{ label: "Refresh link", Icon: RiLinksLine, run: a.onRefreshLink }] : []),
    ...(completed ? [{ label: "Verify checksum", Icon: RiShieldCheckLine, run: a.onVerifyChecksum }] : []),
    { label: "Properties", Icon: RiInformationLine, run: a.onProperties },
    { label: "Delete", Icon: RiDeleteBinLine, run: a.onDelete, danger: true },
  ];
}

/** design.md s6 RowMenu: panel, radius 18, padding 8, 44px items. */
export function RowMenu({ state, actions, onClose }: {
  state: RowMenuState;
  actions: RowMenuActions;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const items = itemsFor(state.download, actions);
  const width = 232;
  const height = items.length * 44 + 16;
  const left = Math.max(8, Math.min(state.x, window.innerWidth - width - 8));
  const top = Math.max(8, Math.min(state.y, window.innerHeight - height - 8));

  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }} />
      <div
        ref={ref}
        role="menu"
        aria-label={`Actions for ${state.download.filename}`}
        className="fixed z-50 rounded-[18px] bg-ridm-panel p-2 text-ridm-panel-text select-none"
        style={{ left, top, width }}
      >
        {items.map(({ label, Icon, run, danger }) => (
          <button
            key={label}
            type="button"
            role="menuitem"
            onClick={() => { onClose(); run(state.download); }}
            className={`flex h-11 w-full items-center gap-2 rounded-[12px] px-3 text-left text-ridm-button outline-none hover:bg-ridm-panel-control focus-visible:outline-2 focus-visible:outline-ridm-live ${
              danger ? "text-ridm-danger-on-panel" : ""
            }`}
          >
            <Icon className="size-4 shrink-0" />
            {label}
          </button>
        ))}
      </div>
    </>
  );
}
