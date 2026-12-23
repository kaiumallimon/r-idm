import { useEffect, useState } from "react";
import { fmt } from "@/lib/download";
import type { StorageStats } from "@/lib/storage-stats";
import { CATEGORY_COLORS, percentLabel } from "./category-colors";
import type { DiskSpace } from "./disk-scan";

const RADIUS = 70;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/** Dark hero panel: total downloaded, completed/partial/file stats, and a
 *  category-share donut with legend. Segments animate on mount. */
export function StorageHero({ stats, disk }: { stats: StorageStats; disk: DiskSpace | null }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  const nonzero = stats.categories.filter((c) => c.bytes > 0);
  let start = 0;
  const segments = nonzero.map((c) => {
    const length = c.percent * CIRCUMFERENCE;
    const segment = { ...c, length, offset: -start };
    start += length;
    return segment;
  });
  const summary =
    `Total downloaded ${fmt(stats.totalBytes)} across ${stats.fileCount} files. ` +
    nonzero
      .map((c) => `${c.category} ${percentLabel(c.percent)}`)
      .join(", ");

  const figures = [
    {
      label: "Completed",
      value: fmt(stats.completedBytes),
      detail: `${stats.completedCount} ${stats.completedCount === 1 ? "file" : "files"}`,
    },
    {
      label: "Partial",
      value: fmt(stats.partialBytes),
      detail: `${stats.fileCount - stats.completedCount} unfinished`,
    },
    {
      label: "Files",
      value: String(stats.fileCount),
      detail: stats.unknownSizeCount
        ? `${stats.unknownSizeCount} unknown size`
        : "all sizes known",
    },
  ];

  return (
    <section className="rounded-[28px] bg-ridm-panel p-[26px] text-ridm-panel-text">
      <div className="flex flex-wrap items-center gap-x-10 gap-y-8">
        <div className="min-w-0 flex-1 basis-72">
          <p className="text-ridm-body font-semibold text-ridm-panel-muted">
            Total downloaded
          </p>
          <p className="ridm-tabular mt-1 text-stat-total">
            {fmt(stats.totalBytes)}
          </p>
          <dl className="mt-7 grid grid-cols-3 gap-4">
            {figures.map((f) => (
              <div key={f.label} className="min-w-0">
                <dt className="text-ridm-body text-ridm-panel-muted">
                  {f.label}
                </dt>
                <dd className="ridm-tabular mt-0.5 truncate text-ridm-title">
                  {f.value}
                </dd>
                <dd className="ridm-tabular truncate text-ridm-body text-ridm-panel-muted">
                  {f.detail}
                </dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-6">
          <div className="relative size-[180px] shrink-0">
            <svg
              viewBox="0 0 180 180"
              role="img"
              aria-label={summary}
              className="size-full -rotate-90"
            >
              <circle
                cx="90"
                cy="90"
                r={RADIUS}
                fill="none"
                strokeWidth="22"
                stroke="var(--ridm-panel-control)"
              />
              {segments.map((s) => {
                const gap = s.percent < 1 && s.length > 6 ? 3 : 0;
                const shown = mounted ? Math.max(0, s.length - gap) : 0;
                return (
                  <circle
                    key={s.category}
                    cx="90"
                    cy="90"
                    r={RADIUS}
                    fill="none"
                    strokeWidth="22"
                    stroke={CATEGORY_COLORS[s.category].stroke}
                    strokeDasharray={`${shown} ${CIRCUMFERENCE}`}
                    strokeDashoffset={s.offset}
                    className="[transition:stroke-dasharray_400ms_ease-out] motion-reduce:transition-none"
                  />
                );
              })}
            </svg>
            <div
              aria-hidden
              className="absolute inset-0 flex flex-col items-center justify-center text-center"
            >
              <span className="ridm-tabular text-ridm-title">
                {fmt(stats.totalBytes)}
              </span>
              <span className="ridm-tabular text-ridm-body text-ridm-panel-muted">
                {stats.fileCount} {stats.fileCount === 1 ? "file" : "files"}
              </span>
            </div>
          </div>

          <ul className="flex flex-col gap-2" aria-label="Category share">
            {nonzero.map((c) => (
              <li key={c.category} className="flex items-center gap-2.5">
                <span
                  aria-hidden
                  className={`size-2.5 shrink-0 rounded-full ${CATEGORY_COLORS[c.category].fill}`}
                />
                <span className="text-ridm-body">{c.category}</span>
                <span className="ridm-tabular text-ridm-body font-semibold text-ridm-panel-muted">
                  {percentLabel(c.percent)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      {disk && disk.total_bytes > 0 && (
        <div className="mt-8">
          <div
            role="img"
            aria-label={`Disk ${fmt(disk.total_bytes - disk.free_bytes)} used of ${fmt(disk.total_bytes)}, ${fmt(disk.free_bytes)} free. R-IDM downloads ${fmt(stats.totalBytes)}.`}
            className="flex h-3 overflow-hidden rounded-full bg-ridm-panel-control"
          >
            <div
              className="h-full bg-ridm-live [transition:width_400ms_ease-out] motion-reduce:transition-none"
              style={{ width: `${Math.min(100, (stats.totalBytes / disk.total_bytes) * 100)}%` }}
            />
            <div
              className="h-full bg-ridm-panel-muted [transition:width_400ms_ease-out] motion-reduce:transition-none"
              style={{ width: `${Math.max(0, Math.min(100, ((disk.total_bytes - disk.free_bytes - stats.totalBytes) / disk.total_bytes) * 100))}%` }}
            />
          </div>
          <p className="ridm-tabular mt-2.5 text-ridm-body text-ridm-panel-muted">
            <span className="font-semibold text-ridm-live">R-IDM {fmt(stats.totalBytes)}</span>
            {" · "}{fmt(disk.free_bytes)} free of {fmt(disk.total_bytes)} on download disk
          </p>
        </div>
      )}
    </section>
  );
}
