import { RiExternalLinkLine, RiPauseLine, RiPlayLine } from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { fmt, type Download } from "@/lib/download";
import { PieceMap } from "./piece-map";
import { etaText, speedParts, type DownloadCallbacks } from "./meta";

export interface HeroDownloadProps extends DownloadCallbacks {
  download: Download;
  connections?: number;
}

/** design.md s6: panel radius 28, padding 26, gap 32, two columns,
 * piece map 520 wide (360 below 1000px window, s9). */
export function HeroDownload({ download: d, connections, onPause, onCancel, onPrimary }: HeroDownloadProps) {
  const speed = speedParts(d.speed);
  const conns = connections ?? (d.segments.length || undefined);
  const meta = [
    d.size ? `${fmt(d.downloaded)} of ${fmt(d.size)}` : fmt(d.downloaded),
    etaText(d),
    conns ? `${conns} connections` : "",
  ].filter(Boolean).join(" · ");
  return (
    <article className="flex items-center gap-8 rounded-[28px] bg-ridm-panel p-[26px] text-ridm-panel-text select-none [@media(max-height:620px)]:p-[18px]">
      <div className="min-w-0 flex-1">
        <p className="truncate text-ridm-title" title={d.filename}>{d.filename}</p>
        <p className="text-speed-hero [@media(max-height:620px)]:text-[64px] [@media(max-height:620px)]:leading-[70px]">
          {speed.value}
          <span className="ms-2 text-[22px] font-normal tracking-normal text-ridm-panel-muted">{speed.unit}</span>
        </p>
        <p className="mt-1 mb-5 text-ridm-body text-ridm-panel-muted">{meta}</p>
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
      </div>
      <PieceMap
        variant="hero"
        segments={d.segments}
        downloaded={d.downloaded}
        size={d.size}
        downloading={d.status === "downloading"}
        className="w-[520px] shrink-0 max-[1000px]:w-[360px]"
      />
    </article>
  );
}
