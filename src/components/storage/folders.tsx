import { useEffect, useState } from "react";
import { RiFolderLine } from "@remixicon/react";
import { fmt } from "@/lib/download";
import type { FolderStat } from "@/lib/storage-stats";
import { percentLabel } from "./category-colors";

export interface FolderBreakdownProps {
  folders: FolderStat[];
}

/** Stored bytes per destination folder, largest first. Paths truncate
 *  visually but stay selectable and available in full via the title. */
export function FolderBreakdown({ folders }: FolderBreakdownProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  const max = folders[0]?.bytes ?? 0;

  return (
    <section className="rounded-[22px] bg-ridm-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 px-2 pb-2">
        <h2 className="text-ridm-section">Folders</h2>
        <p className="text-ridm-body text-ridm-muted">
          {folders.length} {folders.length === 1 ? "folder" : "folders"}
        </p>
      </div>
      {folders.length === 0 ? (
        <p className="px-2 py-6 text-center text-ridm-body text-ridm-muted">
          No folders yet. Folder breakdown appears after your first
          download.
        </p>
      ) : null}
      <div className="flex flex-col">
        {folders.map((folder) => (
          <div key={folder.path} className="rounded-[14px] px-2 py-3 transition-colors duration-150 hover:bg-ridm-control">
            <div className="flex items-center gap-2.5">
              <RiFolderLine size={18} aria-hidden className="shrink-0 text-ridm-muted" />
              <span className="min-w-0 flex-1 truncate text-item-title select-text" title={folder.path}>
                {folder.path}
              </span>
              <span className="ridm-tabular shrink-0 text-item-title">{fmt(folder.bytes)}</span>
              <span className="ridm-tabular w-12 shrink-0 text-right text-ridm-body text-ridm-muted">
                {percentLabel(folder.percent)}
              </span>
            </div>
            <div className="mt-2 flex items-center gap-2.5 ps-7">
              <span aria-hidden className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-ridm-control">
                <span
                  className="block h-full rounded-full bg-ridm-accent transition-[width] duration-400 ease-out motion-reduce:transition-none"
                  style={{ width: mounted && max > 0 ? `${(folder.bytes / max) * 100}%` : "0%" }}
                />
              </span>
              <span className="ridm-tabular shrink-0 text-ridm-body text-ridm-muted">
                {folder.count} {folder.count === 1 ? "file" : "files"}
              </span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
