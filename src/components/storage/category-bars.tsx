import { useEffect, useState } from "react";
import { fmt } from "@/lib/download";
import type { CategoryStat, StorageCategory } from "@/lib/storage-stats";
import { CATEGORY_COLORS, percentLabel } from "./category-colors";

export interface CategoryBarsProps {
  categories: CategoryStat[];
  onCategory: (category: StorageCategory) => void;
}

/** Per-category share bars. Selecting a category returns to the main list
 *  filtered to it; empty categories are disabled. */
export function CategoryBars({ categories, onCategory }: CategoryBarsProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  const allEmpty = categories.every((c) => c.count === 0);

  return (
    <section className="rounded-[22px] bg-ridm-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 px-2 pb-2">
        <h2 className="text-ridm-section">Categories</h2>
        <p className="text-ridm-body text-ridm-muted">
          Select a category to filter downloads
        </p>
      </div>
      {allEmpty ? (
        <p className="px-2 py-6 text-center text-ridm-body text-ridm-muted">
          No downloads in any category yet.
        </p>
      ) : null}
      <div className="flex flex-col">
        {categories.map((c) => (
          <button
            key={c.category}
            type="button"
            disabled={c.count === 0}
            onClick={() => onCategory(c.category)}
            aria-label={`Show ${c.category} downloads, ${fmt(c.bytes)}, ${percentLabel(c.percent)}, ${c.count} ${c.count === 1 ? "file" : "files"}`}
            className="flex cursor-pointer items-center gap-3 rounded-[14px] px-2 py-3 text-left outline-none transition-colors duration-150 hover:bg-ridm-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ridm-accent-text disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent"
          >
            <span className="flex w-24 shrink-0 items-center gap-2.5 sm:w-28">
              <span
                aria-hidden
                className={`size-2.5 shrink-0 rounded-full ${CATEGORY_COLORS[c.category].fill}`}
              />
              <span className="truncate text-item-title">{c.category}</span>
            </span>
            <span
              aria-hidden
              className="h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-ridm-control"
            >
              <span
                className={`block h-full rounded-full transition-[width] duration-400 ease-out motion-reduce:transition-none ${CATEGORY_COLORS[c.category].fill}`}
                style={{ width: mounted ? `${c.percent * 100}%` : "0%" }}
              />
            </span>
            <span className="ridm-tabular w-20 shrink-0 text-right text-item-title sm:w-24">
              {fmt(c.bytes)}
            </span>
            <span className="ridm-tabular w-12 shrink-0 text-right text-ridm-body text-ridm-muted">
              {percentLabel(c.percent)}
            </span>
            <span className="ridm-tabular hidden w-20 shrink-0 text-right text-ridm-body text-ridm-muted sm:block">
              {c.count} {c.count === 1 ? "file" : "files"}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
