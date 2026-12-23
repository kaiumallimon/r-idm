import { useCallback, useEffect, useRef, useState } from "react";
import { RiArrowLeftLine, RiArrowRightLine } from "@remixicon/react";

export const FILTERS = [
  "All", "Unfinished", "Completed", "Video", "Music", "Images",
  "Documents", "Programs", "Compressed", "Others",
] as const;

export interface FilterPillsProps {
  category: string;
  allCount: number;
  onCategory: (category: string) => void;
}

const reducedMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** design.md s6: gap 6, selected panel, others ghost, horizontal scroll
 *  with no visible scrollbar; a rightmost arrow scrolls the row. */
export function FilterPills({ category, allCount, onCategory }: FilterPillsProps) {
  const rowRef = useRef<HTMLElement>(null);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [canScrollLeft, setCanScrollLeft] = useState(false);

  const updateArrow = useCallback(() => {
    const row = rowRef.current;
    if (!row) return;
    setCanScrollRight(row.scrollLeft + row.clientWidth < row.scrollWidth - 1);
    setCanScrollLeft(row.scrollLeft > 1);
  }, []);

  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    updateArrow();
    const observer = new ResizeObserver(updateArrow);
    observer.observe(row);
    return () => observer.disconnect();
  }, [updateArrow, allCount]);

  // Keep the selected pill fully in view when selection changes.
  useEffect(() => {
    const row = rowRef.current;
    const pill = row?.querySelector<HTMLElement>("[aria-pressed=\"true\"]");
    if (!row || !pill) return;
    const left = pill.offsetLeft;
    const right = left + pill.offsetWidth;
    const behavior: ScrollBehavior = reducedMotion() ? "auto" : "smooth";
    if (left < row.scrollLeft) row.scrollTo({ left, behavior });
    else if (right > row.scrollLeft + row.clientWidth)
      row.scrollTo({ left: right - row.clientWidth, behavior });
    updateArrow();
  }, [category, updateArrow]);

  const scrollBy = (left: number) => {
    rowRef.current?.scrollBy({
      left,
      behavior: reducedMotion() ? "auto" : "smooth",
    });
  };

  return (
    <div className="flex items-center gap-1.5 select-none">
      {canScrollLeft && (
        <button
          type="button"
          aria-label="Scroll filters left"
          onClick={() => scrollBy(-240)}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ridm-surface text-ridm-muted outline-none transition-colors hover:text-ridm-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ridm-accent-text"
        >
          <RiArrowLeftLine size={18} aria-hidden />
        </button>
      )}
      <nav
        ref={rowRef}
        aria-label="Download categories"
        onScroll={updateArrow}
        className="ridm-no-scrollbar flex min-w-0 flex-1 gap-1.5 overflow-x-auto"
      >
        {FILTERS.map((name) => {
          const selected = category === name;
          return (
            <button
              key={name}
              type="button"
              aria-pressed={selected}
              onClick={() => onCategory(name)}
              className={`h-11 shrink-0 rounded-[22px] px-[18px] text-ridm-button outline-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ridm-accent-text ${
                selected
                  ? "bg-ridm-panel text-ridm-panel-text"
                  : "bg-transparent text-ridm-muted hover:bg-ridm-surface hover:text-ridm-text"
              }`}
            >
              {name === "All" ? `All ${allCount}` : name}
            </button>
          );
        })}
      </nav>
      {canScrollRight && (
        <button
          type="button"
          aria-label="Scroll filters right"
          onClick={() => scrollBy(240)}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ridm-surface text-ridm-muted outline-none transition-colors hover:text-ridm-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ridm-accent-text"
        >
          <RiArrowRightLine size={18} aria-hidden />
        </button>
      )}
    </div>
  );
}
