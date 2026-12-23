import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/base/buttons/button";
import type { Download } from "@/lib/download";
import {
  computeStorageStats,
  type StorageCategory,
} from "@/lib/storage-stats";
import { CategoryBars } from "./category-bars";
import { DiskScan, type DiskSpace } from "./disk-scan";
import { FolderBreakdown } from "./folders";
import { GrowthChart } from "./growth-chart";
import { LargestFiles } from "./largest-files";
import { StatusCleanup } from "./status-cleanup";
import { StorageHero } from "./storage-hero";

export interface StorageViewProps {
  downloads: Download[];
  baseDir: string;
  onDone: () => void;
  onCategory: (category: StorageCategory) => void;
  onOpenFile: (download: Download) => void;
  onDelete: (download: Download) => void;
  onDeleteUnfinished: (candidates: Download[]) => Promise<void>;
  onCleanMissing: (missing: Download[]) => Promise<void>;
}

/** Full-window storage analysis, like Settings: Done or Escape returns. */
export function StorageView({
  downloads,
  baseDir,
  onDone,
  onCategory,
  onOpenFile,
  onDelete,
  onDeleteUnfinished,
  onCleanMissing,
}: StorageViewProps) {
  const [disk, setDisk] = useState<DiskSpace | null>(null);
  const onDisk = useCallback((d: DiskSpace | null) => setDisk(d), []);
  const stats = useMemo(
    () => computeStorageStats(downloads, baseDir),
    [downloads, baseDir],
  );
  // Cleanup candidates: everything neither completed nor active. Failed
  // partials are included; their bytes are part of reclaimableBytes.
  const candidates = useMemo(
    () => downloads.filter(
      (d) => d.status !== "completed" && d.status !== "downloading" && d.status !== "probing",
    ),
    [downloads],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // A dialog above Storage (delete confirmations) owns Escape.
      if (document.querySelector('[role="alertdialog"], [role="dialog"]')) return;
      onDone();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDone]);

  const empty = downloads.length === 0 || stats.totalBytes === 0;

  return (
    <div className="px-5 pb-5">
      <header className="sticky top-0 z-20 flex items-center gap-1.5 bg-ridm-ground pt-5 pb-4 select-none">
        <h1 className="flex-1 text-app-title">Storage</h1>
        <Button variant="secondary-on-ground" onClick={onDone}>
          Done
        </Button>
      </header>
      {empty ? (
        <p className="rounded-[22px] bg-ridm-surface px-5 py-8 text-center text-ridm-body text-ridm-muted">
          No downloads yet. Storage analysis appears after your first
          download.
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          <StorageHero stats={stats} disk={disk} />
          <DiskScan downloads={downloads} baseDir={baseDir} onDisk={onDisk} onCleanMissing={onCleanMissing} />
          <CategoryBars categories={stats.categories} onCategory={onCategory} />
          <GrowthChart growth={stats.growth} />
          <LargestFiles entries={stats.largest} onOpenFile={onOpenFile} onDelete={onDelete} />
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <FolderBreakdown folders={stats.folders} />
            <StatusCleanup
              stats={stats}
              candidates={candidates}
              onDeleteUnfinished={onDeleteUnfinished}
            />
          </div>
        </div>
      )}
    </div>
  );
}
