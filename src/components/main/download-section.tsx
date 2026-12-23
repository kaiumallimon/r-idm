import type { MouseEvent } from "react";
import type { Download } from "@/lib/download";
import { DownloadRow, DownloadTile } from "@/components/download";

export interface DownloadSectionProps {
  items: Download[];
  showAll: boolean;
  onShowAll: (show: boolean) => void;
  onPrimary: (d: Download) => void;
  onMenu: (d: Download, e: MouseEvent) => void;
}

/** Main tiles (4 relevant, gap 12) or the full history list (design.md s7). */
export function DownloadSection({ items, showAll, onShowAll, onPrimary, onMenu }: DownloadSectionProps) {
  if (!items.length) return null;
  return (
    <section aria-label="Downloads" className="flex flex-col gap-3">
      {showAll ? (
        <div className="flex flex-col gap-2">
          {items.map((d) => (
            <DownloadRow key={d.id} download={d} onPrimary={onPrimary} onMenu={onMenu} onContextMenu={onMenu} />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-4 gap-3 max-[1000px]:grid-cols-3 max-[900px]:grid-cols-2">
          {items.slice(0, 4).map((d) => (
            <DownloadTile key={d.id} download={d} onPrimary={onPrimary} onContextMenu={onMenu} />
          ))}
        </div>
      )}
      {items.length > 4 && (
        <button
          type="button"
          onClick={() => onShowAll(!showAll)}
          className="h-11 self-start rounded-[22px] bg-ridm-surface px-[18px] text-ridm-button text-ridm-text outline-none hover:bg-ridm-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ridm-accent-text"
        >
          {showAll ? "Show less" : `Show all ${items.length}`}
        </button>
      )}
    </section>
  );
}
