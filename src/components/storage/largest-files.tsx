import { useEffect, useState } from "react";
import { RiDeleteBinLine, RiExternalLinkLine } from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { FileBadge } from "@/components/download/file-badge";
import { fmt, type Download } from "@/lib/download";
import type { LargestEntry } from "@/lib/storage-stats";
import { percentLabel } from "./category-colors";

export interface LargestFilesProps {
  entries: LargestEntry[];
  onOpenFile: (download: Download) => void;
  onDelete: (download: Download) => void;
}

/** Top downloads by stored bytes. Bar width is relative to the largest
 *  entry; the label shows the share of all stored bytes. Delete goes
 *  through the app's existing confirmation dialog. */
export function LargestFiles({ entries, onOpenFile, onDelete }: LargestFilesProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  const max = entries[0]?.bytes ?? 0;

  return (
    <section className="rounded-[22px] bg-ridm-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 px-2 pb-2">
        <h2 className="text-ridm-section">Largest files</h2>
        <p className="text-ridm-body text-ridm-muted">Top {entries.length} by stored size</p>
      </div>
      {entries.length === 0 ? (
        <p className="px-2 py-6 text-center text-ridm-body text-ridm-muted">
          No files yet. Largest files appear after your first download.
        </p>
      ) : null}
      <ol className="flex flex-col">
        {entries.map((entry, index) => {
          const d = entry.download;
          const completed = d.status === "completed";
          return (
            <li key={d.id} className="flex min-w-0 items-center gap-3 rounded-[14px] px-2 py-2.5 transition-colors duration-150 hover:bg-ridm-control">
              <span className="ridm-tabular w-6 shrink-0 text-right text-ridm-body text-ridm-muted">{index + 1}</span>
              <FileBadge filename={d.filename} size={40} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-item-title" title={d.filename}>{d.filename}</span>
                <span className="mt-1.5 flex items-center gap-2">
                  <span aria-hidden className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-ridm-control">
                    <span
                      className="block h-full rounded-full bg-ridm-accent transition-[width] duration-400 ease-out motion-reduce:transition-none"
                      style={{ width: mounted && max > 0 ? `${(entry.bytes / max) * 100}%` : "0%" }}
                    />
                  </span>
                  <span className="shrink-0 text-ridm-body capitalize text-ridm-muted">{d.status}</span>
                </span>
              </span>
              <span className="ridm-tabular w-20 shrink-0 text-right text-item-title sm:w-24">{fmt(entry.bytes)}</span>
              <span className="ridm-tabular hidden w-12 shrink-0 text-right text-ridm-body text-ridm-muted sm:block">
                {percentLabel(entry.percent)}
              </span>
              <Button
                variant="ghost"
                iconOnly
                leadingIcon={RiExternalLinkLine}
                disabled={!completed}
                onClick={() => onOpenFile(d)}
                aria-label={`Open ${d.filename}`}
                title={completed ? "Open file" : "Open file after it completes"}
              />
              <Button
                variant="ghost"
                iconOnly
                leadingIcon={RiDeleteBinLine}
                onClick={() => onDelete(d)}
                aria-label={`Delete ${d.filename}`}
                title="Delete"
              />
            </li>
          );
        })}
      </ol>
    </section>
  );
}
