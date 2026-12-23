import { memo } from "react";
import { RiExternalLinkLine, RiPauseLine, RiPlayLine } from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { fmt, type Download } from "@/lib/download";
import { etaText, percentOf, selectionProps, type DownloadCallbacks } from "./meta";

export interface ProgressRowProps extends DownloadCallbacks {
  download: Download;
}

/** Busy layout row, design.md s6: grid 240 1fr 190 auto, gap 16,
 * padding 10x16, 8px bar track/accent. Name column 180 below 1000px. */
export const ProgressRow = memo(function ProgressRow({ download: d, onPause, onPrimary, onContextMenu, selected, onSelect }: ProgressRowProps) {
  const pct = percentOf(d);
  const meta = [`${fmt(d.speed)}/s`, etaText(d).replace(" left", "")].filter(Boolean).join(" · ");
  return (
    <article
      {...selectionProps(d, selected, onSelect)}
      onContextMenu={onContextMenu ? (e) => { e.preventDefault(); onSelect?.(d); onContextMenu(d, e); } : undefined}
      className={`grid grid-cols-[240px_1fr_190px_auto] items-center gap-4 rounded-[18px] bg-ridm-surface px-4 py-2.5 select-none outline-none max-[1000px]:grid-cols-[180px_1fr_190px_auto] ${selected ? "outline-2 outline-offset-2 outline-ridm-accent-text" : ""}`}
    >
      <p className="truncate text-item-title text-ridm-text" title={d.filename}>{d.filename}</p>
      <div
        role="progressbar"
        aria-label={`${d.filename} progress`}
        aria-valuenow={pct ?? undefined}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-2 overflow-hidden rounded-full bg-ridm-track"
      >
        <div
          className="h-full rounded-full bg-ridm-accent transition-[width] duration-[400ms] ease-linear"
          style={{ width: pct == null ? "33%" : `${pct}%` }}
        />
      </div>
      <p className="text-ridm-body text-ridm-muted ridm-tabular">{meta}</p>
      {onPause ? (
        <Button variant="secondary" leadingIcon={RiPauseLine} onClick={() => onPause(d)}>Pause</Button>
      ) : onPrimary ? (
        <Button variant="secondary" leadingIcon={d.status === "completed" ? RiExternalLinkLine : RiPlayLine} onClick={() => onPrimary(d)}>
          {d.status === "completed" ? "Open" : "Resume"}
        </Button>
      ) : (
        <span />
      )}
    </article>
  );
});
