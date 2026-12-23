import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { motion, useReducedMotion } from "motion/react";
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

/** Section entrance: fade with a small rise, staggered by index.
 *  Reduced motion keeps the fade only. */
function Entrance({
  index,
  reduceMotion,
  children,
}: {
  index: number;
  reduceMotion: boolean | null;
  children: ReactNode;
}) {
  return (
    <motion.div
      initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
      animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay: index * 0.05 }}
    >
      {children}
    </motion.div>
  );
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
  const reduceMotion = useReducedMotion();
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Move focus to the heading on open so keyboard and screen-reader
  // users start at the top of the view.
  useEffect(() => {
    headingRef.current?.focus();
  }, []);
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
        <h1 ref={headingRef} tabIndex={-1} className="flex-1 text-app-title outline-none">
          Storage
        </h1>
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
          <Entrance index={0} reduceMotion={reduceMotion}>
            <StorageHero stats={stats} disk={disk} />
          </Entrance>
          <Entrance index={1} reduceMotion={reduceMotion}>
            <DiskScan downloads={downloads} baseDir={baseDir} onDisk={onDisk} onCleanMissing={onCleanMissing} />
          </Entrance>
          <Entrance index={2} reduceMotion={reduceMotion}>
            <CategoryBars categories={stats.categories} onCategory={onCategory} />
          </Entrance>
          <Entrance index={3} reduceMotion={reduceMotion}>
            <GrowthChart growth={stats.growth} />
          </Entrance>
          <Entrance index={4} reduceMotion={reduceMotion}>
            <LargestFiles entries={stats.largest} onOpenFile={onOpenFile} onDelete={onDelete} />
          </Entrance>
          <Entrance index={5} reduceMotion={reduceMotion}>
            <div className="grid items-start gap-4 lg:grid-cols-2">
              <FolderBreakdown folders={stats.folders} />
              <StatusCleanup
                stats={stats}
                candidates={candidates}
                onDeleteUnfinished={onDeleteUnfinished}
              />
            </div>
          </Entrance>
        </div>
      )}
    </div>
  );
}
