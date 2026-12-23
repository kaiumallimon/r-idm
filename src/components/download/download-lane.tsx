import { RiExternalLinkLine, RiPauseLine, RiPlayLine } from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { fmt, type Download } from "@/lib/download";
import { PieceMap } from "./piece-map";
import { etaText, speedParts, type DownloadCallbacks } from "./meta";

export interface DownloadLaneProps extends DownloadCallbacks {
  download: Download;
}

/** Parallel layout lane, design.md s6: panel radius 24, padding 20, gap 12. */
export function DownloadLane({ download: d, onPause, onCancel, onPrimary }: DownloadLaneProps) {
  const speed = speedParts(d.speed);
  const meta = [
    d.size ? `${fmt(d.downloaded)} of ${fmt(d.size)}` : fmt(d.downloaded),
    etaText(d),
  ].filter(Boolean).join(" · ");
  return (
    <article className="flex flex-col gap-3 rounded-3xl bg-ridm-panel p-5 text-ridm-panel-text select-none">
      <p className="truncate text-item-title" title={d.filename}>{d.filename}</p>
      <p className="text-speed-lane">
        {speed.value}
        <span className="ms-1.5 text-sm font-normal text-ridm-panel-muted">{speed.unit}</span>
      </p>
      <p className="text-ridm-body text-ridm-panel-muted">{meta}</p>
      <PieceMap
        variant="lane"
        segments={d.segments}
        downloaded={d.downloaded}
        size={d.size}
        downloading={d.status === "downloading"}
      />
      <div className="flex gap-2.5">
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
}
