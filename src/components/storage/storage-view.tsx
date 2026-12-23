import { useEffect, useMemo } from "react";
import { Button } from "@/components/base/buttons/button";
import type { Download } from "@/lib/download";
import {
  computeStorageStats,
  type StorageCategory,
} from "@/lib/storage-stats";
import { CategoryBars } from "./category-bars";
import { GrowthChart } from "./growth-chart";
import { StorageHero } from "./storage-hero";

export interface StorageViewProps {
  downloads: Download[];
  baseDir: string;
  onDone: () => void;
  onCategory: (category: StorageCategory) => void;
}

/** Full-window storage analysis, like Settings: Done or Escape returns. */
export function StorageView({
  downloads,
  baseDir,
  onDone,
  onCategory,
}: StorageViewProps) {
  const stats = useMemo(
    () => computeStorageStats(downloads, baseDir),
    [downloads, baseDir],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onDone();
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
          <StorageHero stats={stats} />
          <CategoryBars categories={stats.categories} onCategory={onCategory} />
          <GrowthChart growth={stats.growth} />
        </div>
      )}
    </div>
  );
}
