import { memo } from "react";
import { Button } from "@/components/base/buttons/button";
import type { Download } from "@/lib/download";
import { FileBadge } from "./file-badge";
import { metaLine, primaryAction, selectionProps, type DownloadCallbacks } from "./meta";

export interface DownloadTileProps extends DownloadCallbacks {
  download: Download;
}

/** design.md s6: surface radius 22, padding 18, gap 10, badge 44. */
export const DownloadTile = memo(function DownloadTile({ download: d, onPrimary, onContextMenu, selected, onSelect }: DownloadTileProps) {
  const primary = primaryAction(d);
  return (
    <article
      {...selectionProps(d, selected, onSelect)}
      onContextMenu={onContextMenu ? (e) => { e.preventDefault(); onSelect?.(d); onContextMenu(d, e); } : undefined}
      className={`flex flex-col gap-2.5 rounded-[22px] bg-ridm-surface p-[18px] select-none outline-none ${selected ? "outline-2 outline-offset-2 outline-ridm-accent-text" : ""}`}
    >
      <FileBadge filename={d.filename} size={44} />
      <div className="min-w-0">
        <p className="truncate text-item-title text-ridm-text" title={d.filename}>{d.filename}</p>
        <p className="truncate text-ridm-body text-ridm-muted">{metaLine(d)}</p>
      </div>
      {primary.action && onPrimary && (
        <Button variant="secondary" className="self-start" onClick={() => onPrimary(d)}>
          {primary.label}
        </Button>
      )}
    </article>
  );
});
