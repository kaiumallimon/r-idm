import { Button } from "@/components/base/buttons/button";
import type { Download } from "@/lib/download";
import { FileBadge } from "./file-badge";
import { metaLine, primaryAction, type DownloadCallbacks } from "./meta";

export interface DownloadTileProps extends DownloadCallbacks {
  download: Download;
}

/** design.md s6: surface radius 22, padding 18, gap 10, badge 44. */
export function DownloadTile({ download: d, onPrimary, onContextMenu }: DownloadTileProps) {
  const primary = primaryAction(d);
  return (
    <article
      onContextMenu={onContextMenu ? (e) => { e.preventDefault(); onContextMenu(d, e); } : undefined}
      className="flex flex-col gap-2.5 rounded-[22px] bg-ridm-surface p-[18px] select-none"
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
}
