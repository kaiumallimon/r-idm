import { memo } from "react";
import { RiExternalLinkLine, RiPauseLine, RiPlayLine } from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { fmt, type Download } from "@/lib/download";
import { PieceMap } from "./piece-map";
import { etaText, selectionProps, speedParts, type DownloadCallbacks } from "./meta";

export interface DownloadLaneProps extends DownloadCallbacks {
  download: Download;
  connections?: number;
}

/** Parallel layout lane, design.md s6: panel radius 24, padding 20, gap 12. */
export const DownloadLane = memo(function DownloadLane({ download: d, connections, onPause, onCancel, onPrimary, onContextMenu, selected, onSelect }: DownloadLaneProps) {
  const speed = speedParts(d.speed);
  const conns = d.segments.length || connections;
  const meta = [
    d.size ? `${fmt(d.downloaded)} of ${fmt(d.size)}` : `${fmt(d.downloaded)} downloaded · size unknown`,
    etaText(d),
    conns ? `${conns} connections` : "",
  ].filter(Boolean).join(" · ");
  return (
    <article
      {...selectionProps(d, selected, onSelect)}
      onContextMenu={onContextMenu ? (e) => { e.preventDefault(); onSelect?.(d); onContextMenu(d, e); } : undefined}
      className={`flex h-full flex-col gap-3 rounded-3xl bg-ridm-panel p-5 text-ridm-panel-text select-none outline-none ${selected ? "outline-2 outline-offset-2 outline-ridm-live" : ""}`}
    >
      <p className="truncate text-item-title" title={d.filename}>{d.filename}</p>
      <p className="text-speed-lane ridm-tabular">
        {speed.value}
        <span className="ms-1.5 text-sm font-normal text-ridm-panel-muted">{speed.unit}</span>
      </p>
      <p className="min-h-5 truncate text-ridm-body text-ridm-panel-muted" title={meta}>{meta}</p>
      <PieceMap
        variant="lane"
        segments={d.segments}
        downloaded={d.downloaded}
        size={d.size}
        downloading={d.status === "downloading"}
      />
      <div className="mt-auto flex gap-2.5 pt-1">
        {onPause && (
          <Button variant="live" leadingIcon={RiPauseLine} onClick={() => onPause(d)}>Pause</Button>
        )}
        {onCancel && (
          <Button variant="panel" onClick={() => onCancel(d)}>Cancel</Button>
        )}
        {onPrimary && (
          <Button variant="live" leadingIcon={d.status === "completed" ? RiExternalLinkLine : RiPlayLine} onClick={() => onPrimary(d)}>
            {d.status === "completed" ? "Open" : "Resume"}
          </Button>
        )}
      </div>
    </article>
  );
});
