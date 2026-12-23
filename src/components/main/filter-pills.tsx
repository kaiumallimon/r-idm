export const FILTERS = [
  "All", "Unfinished", "Completed", "Video", "Music", "Images",
  "Documents", "Programs", "Compressed", "Others",
] as const;

export interface FilterPillsProps {
  category: string;
  allCount: number;
  onCategory: (category: string) => void;
}

/** design.md s6: gap 6, selected panel, others ghost, horizontal scroll. */
export function FilterPills({ category, allCount, onCategory }: FilterPillsProps) {
  return (
    <nav aria-label="Download categories" className="ridm-scroll flex gap-1.5 overflow-x-auto pb-1 select-none">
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
  );
}
