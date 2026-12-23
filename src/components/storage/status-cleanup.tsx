import { useState } from "react";
import { RiDeleteBinLine } from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { Modal } from "@/components/base/modal/modal";
import { DialogFooter } from "@/components/download/dialog-footer";
import { fmt, type Download } from "@/lib/download";
import { storedBytes, type StorageStats } from "@/lib/storage-stats";
import { percentLabel } from "./category-colors";

export interface StatusCleanupProps {
  stats: StorageStats;
  /** Non-completed, non-active downloads safe to clean up. */
  candidates: Download[];
  onDeleteUnfinished: (candidates: Download[]) => Promise<void>;
}

const ROWS = [
  { key: "completed", label: "Completed", fill: "bg-ridm-accent" },
  { key: "unfinished", label: "Unfinished", fill: "bg-ridm-badge-compressed" },
  { key: "failed", label: "Failed", fill: "bg-ridm-danger" },
] as const;

/** Completed / unfinished / failed split as a stacked bar, plus reclaimable
 *  partial cleanup. Active downloads are never cleanup candidates. */
export function StatusCleanup({ stats, candidates, onDeleteUnfinished }: StatusCleanupProps) {
  const [confirming, setConfirming] = useState<Download[] | null>(null);
  const [busy, setBusy] = useState(false);
  const reclaimable = candidates.reduce((sum, d) => sum + storedBytes(d), 0);

  const confirmDelete = async () => {
    if (!confirming || busy) return;
    setBusy(true);
    try {
      await onDeleteUnfinished(confirming);
      setConfirming(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-[22px] bg-ridm-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 px-2 pb-2">
        <h2 className="text-ridm-section">Status</h2>
        <p className="text-ridm-body text-ridm-muted">Share of stored bytes</p>
      </div>

      <div
        role="img"
        aria-label={ROWS.map((row) => `${row.label} ${percentLabel(stats.status[row.key].percent)}`).join(", ")}
        className="mx-2 flex h-3.5 overflow-hidden rounded-full bg-ridm-control"
      >
        {ROWS.map((row) => (
          <span
            key={row.key}
            aria-hidden
            className={`h-full transition-[width] duration-500 ease-out motion-reduce:transition-none ${row.fill}`}
            style={{ width: `${stats.status[row.key].percent * 100}%` }}
          />
        ))}
      </div>

      <div className="flex flex-col pt-1">
        {ROWS.map((row) => {
          const stat = stats.status[row.key];
          return (
            <div key={row.key} className="flex items-center gap-3 rounded-[14px] px-2 py-2.5">
              <span aria-hidden className={`size-2.5 shrink-0 rounded-full ${row.fill}`} />
              <span className="flex-1 text-item-title">{row.label}</span>
              <span className="ridm-tabular text-item-title">{fmt(stat.bytes)}</span>
              <span className="ridm-tabular w-12 text-right text-ridm-body text-ridm-muted">
                {percentLabel(stat.percent)}
              </span>
              <span className="ridm-tabular hidden w-20 text-right text-ridm-body text-ridm-muted sm:block">
                {stat.count} {stat.count === 1 ? "file" : "files"}
              </span>
            </div>
          );
        })}
      </div>

      <div className="mx-2 mt-3 flex flex-wrap items-center gap-3 rounded-[18px] bg-ridm-control px-4 py-3">
        <p className="min-w-0 flex-1 text-ridm-body">
          <span className="ridm-tabular font-semibold">{fmt(reclaimable)}</span>{" "}
          reclaimable from {candidates.length}{" "}
          {candidates.length === 1 ? "unfinished download" : "unfinished downloads"}.
          Active downloads are excluded.
        </p>
        <Button
          variant="danger"
          leadingIcon={RiDeleteBinLine}
          disabled={candidates.length === 0}
          onClick={() => setConfirming(candidates)}
        >
          Delete unfinished
        </Button>
      </div>

      {confirming && (
        <Modal
          isOpen
          role="alertdialog"
          onOpenChange={(open) => { if (!open && !busy) setConfirming(null); }}
          aria-label="Delete unfinished downloads?"
        >
          <h3 className="text-ridm-title mb-1">Delete unfinished downloads?</h3>
          <p className="text-ridm-body text-ridm-muted mb-2">
            {confirming.length}{" "}
            {confirming.length === 1 ? "download" : "downloads"} ·{" "}
            <span className="ridm-tabular">
              {fmt(confirming.reduce((sum, d) => sum + storedBytes(d), 0))}
            </span>{" "}
            of partial data will be removed from the list and disk. Completed
            and actively downloading files are not touched.
          </p>
          <DialogFooter onCancel={busy ? undefined : () => setConfirming(null)}>
            <Button variant="danger" disabled={busy} onClick={confirmDelete}>
              {busy ? "Deleting…" : "Delete unfinished"}
            </Button>
          </DialogFooter>
        </Modal>
      )}
    </section>
  );
}
