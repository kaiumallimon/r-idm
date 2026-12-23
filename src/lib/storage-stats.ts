import { categoryDir, categoryOf } from "../categories.ts";
import type { Download } from "./download.ts";

/** Storage analysis data layer: pure computation over download history.
 *  No disk access, no fake data. Bytes on disk are estimated from history:
 *  completed files count their full size (or downloaded when size unknown),
 *  everything else counts bytes downloaded so far. */

export const STORAGE_CATEGORIES = [
  "Video", "Music", "Images", "Documents", "Programs", "Compressed", "Others",
] as const;
export type StorageCategory = (typeof STORAGE_CATEGORIES)[number];

export interface CategoryStat {
  category: StorageCategory;
  bytes: number;
  count: number;
  /** Share of totalBytes, 0..1. */
  percent: number;
}

export interface StatusStat {
  bytes: number;
  count: number;
  percent: number;
}

export interface LargestEntry {
  download: Download;
  bytes: number;
  percent: number;
}

export interface FolderStat {
  path: string;
  bytes: number;
  count: number;
  percent: number;
}

export interface DailyPoint {
  /** Local calendar day, YYYY-MM-DD. */
  date: string;
  /** Local midnight timestamp for that day. */
  timestamp: number;
  bytes: number;
  count: number;
}

export type GrowthRange = 7 | 30 | "all";

export interface StorageStats {
  totalBytes: number;
  completedBytes: number;
  /** Bytes held by unfinished/failed downloads. */
  partialBytes: number;
  /** Partial bytes not actively downloading; safe cleanup candidates. */
  reclaimableBytes: number;
  fileCount: number;
  completedCount: number;
  /** Downloads whose total size is unknown. */
  unknownSizeCount: number;
  categories: CategoryStat[];
  status: { completed: StatusStat; unfinished: StatusStat; failed: StatusStat };
  largest: LargestEntry[];
  folders: FolderStat[];
  growth: Record<"7d" | "30d" | "all", DailyPoint[]>;
}

const clampBytes = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);

/** Bytes this download occupies: full size when completed, else progress. */
export function storedBytes(d: Download): number {
  if (d.status === "completed") return clampBytes(d.size ?? d.downloaded);
  return clampBytes(d.downloaded);
}

const pct = (bytes: number, total: number) => (total > 0 ? bytes / total : 0);

function dayStart(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function dayKey(ts: number): string {
  const d = new Date(ts);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

/** Completed bytes per local day. Downloads without completedAt are
 *  excluded; gaps are zero-filled. "all" starts at the earliest completion. */
export function dailySeries(
  downloads: Download[],
  range: GrowthRange,
  now: number = Date.now(),
): DailyPoint[] {
  const byDay = new Map<number, { bytes: number; count: number }>();
  let earliest = Infinity;
  for (const d of downloads) {
    if (d.status !== "completed" || !d.completedAt) continue;
    const day = dayStart(d.completedAt);
    earliest = Math.min(earliest, day);
    const entry = byDay.get(day) ?? { bytes: 0, count: 0 };
    entry.bytes += storedBytes(d);
    entry.count += 1;
    byDay.set(day, entry);
  }
  const today = dayStart(now);
  const start =
    range === "all"
      ? earliest === Infinity
        ? today
        : Math.min(earliest, today)
      : today - (range - 1) * 86_400_000;
  const points: DailyPoint[] = [];
  // Step by calendar day so DST transitions do not skip/duplicate days.
  const cursor = new Date(start);
  while (cursor.getTime() <= today) {
    const ts = cursor.getTime();
    const entry = byDay.get(ts);
    points.push({
      date: dayKey(ts),
      timestamp: ts,
      bytes: entry?.bytes ?? 0,
      count: entry?.count ?? 0,
    });
    cursor.setDate(cursor.getDate() + 1);
  }
  return points;
}

export function computeStorageStats(
  downloads: Download[],
  baseDir: string,
  now: number = Date.now(),
): StorageStats {
  let completedBytes = 0;
  let partialBytes = 0;
  let reclaimableBytes = 0;
  let completedCount = 0;
  let unknownSizeCount = 0;

  const catMap = new Map<StorageCategory, { bytes: number; count: number }>(
    STORAGE_CATEGORIES.map((c) => [c, { bytes: 0, count: 0 }]),
  );
  const statusRaw = {
    completed: { bytes: 0, count: 0 },
    unfinished: { bytes: 0, count: 0 },
    failed: { bytes: 0, count: 0 },
  };
  const folderMap = new Map<string, { bytes: number; count: number }>();

  for (const d of downloads) {
    const bytes = storedBytes(d);
    if (d.size == null) unknownSizeCount += 1;
    if (d.status === "completed") {
      completedBytes += bytes;
      completedCount += 1;
    } else {
      partialBytes += bytes;
      if (d.status !== "downloading" && d.status !== "probing") {
        reclaimableBytes += bytes;
      }
    }

    const cat = (categoryOf(d.filename) ?? "Others") as StorageCategory;
    const catEntry = catMap.get(cat)!;
    catEntry.bytes += bytes;
    catEntry.count += 1;

    const bucket =
      d.status === "completed"
        ? statusRaw.completed
        : d.status === "failed"
          ? statusRaw.failed
          : statusRaw.unfinished;
    bucket.bytes += bytes;
    bucket.count += 1;

    // Mirrors destDirOf(d, baseDir) without importing download.ts at runtime.
    const folder = d.saveDir ?? categoryDir(baseDir, d.filename);
    const folderEntry = folderMap.get(folder) ?? { bytes: 0, count: 0 };
    folderEntry.bytes += bytes;
    folderEntry.count += 1;
    folderMap.set(folder, folderEntry);
  }

  const totalBytes = completedBytes + partialBytes;

  return {
    totalBytes,
    completedBytes,
    partialBytes,
    reclaimableBytes,
    fileCount: downloads.length,
    completedCount,
    unknownSizeCount,
    categories: STORAGE_CATEGORIES.map((category) => {
      const e = catMap.get(category)!;
      return { category, bytes: e.bytes, count: e.count, percent: pct(e.bytes, totalBytes) };
    }),
    status: {
      completed: { ...statusRaw.completed, percent: pct(statusRaw.completed.bytes, totalBytes) },
      unfinished: { ...statusRaw.unfinished, percent: pct(statusRaw.unfinished.bytes, totalBytes) },
      failed: { ...statusRaw.failed, percent: pct(statusRaw.failed.bytes, totalBytes) },
    },
    largest: [...downloads]
      .map((download) => ({ download, bytes: storedBytes(download) }))
      .filter((e) => e.bytes > 0)
      .sort((a, b) => b.bytes - a.bytes)
      .slice(0, 10)
      .map((e) => ({ ...e, percent: pct(e.bytes, totalBytes) })),
    folders: [...folderMap.entries()]
      .map(([path, e]) => ({ path, bytes: e.bytes, count: e.count, percent: pct(e.bytes, totalBytes) }))
      .sort((a, b) => b.bytes - a.bytes),
    growth: {
      "7d": dailySeries(downloads, 7, now),
      "30d": dailySeries(downloads, 30, now),
      all: dailySeries(downloads, "all", now),
    },
  };
}
