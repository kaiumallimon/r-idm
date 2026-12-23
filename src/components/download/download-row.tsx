import { memo } from "react";
import { RiMoreLine } from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import type { Download } from "@/lib/download";
import { FileBadge } from "./file-badge";
import { metaLine, primaryAction, selectionProps, type DownloadCallbacks } from "./meta";

export interface DownloadRowProps extends DownloadCallbacks {
  download: Download;
}

/** History row, design.md s6: surface radius 18, padding 10x14, gap 12. */
export const DownloadRow = memo(function DownloadRow({ download: d, onPrimary, onMenu, onContextMenu, selected, onSelect }: DownloadRowProps) {
  const primary = primaryAction(d);
  return (
    <article
      {...selectionProps(d, selected, onSelect)}
      onContextMenu={onContextMenu ? (e) => { e.preventDefault(); onSelect?.(d); onContextMenu(d, e); } : undefined}
      className={`flex items-center gap-3 rounded-[18px] bg-ridm-surface px-3.5 py-2.5 select-none outline-none ${selected ? "outline-2 outline-offset-2 outline-ridm-accent-text" : ""}`}
    >
      <FileBadge filename={d.filename} size={40} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-item-title text-ridm-text" title={d.filename}>{d.filename}</p>
        <p className="truncate text-ridm-body text-ridm-muted">{metaLine(d)}</p>
      </div>
      {primary.action && onPrimary && (
        <Button variant="secondary" onClick={() => onPrimary(d)}>{primary.label}</Button>
      )}
      {onMenu && (
        <Button
          variant="ghost"
          iconOnly
          aria-label={`More actions for ${d.filename}`}
          leadingIcon={RiMoreLine}
          onClick={(e) => onMenu(d, e)}
        />
      )}
    </article>
  );
});
