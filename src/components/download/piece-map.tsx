import { memo, useEffect, useRef } from "react";
import { cx } from "@/utils/cx";

export type PieceState = 0 | 1 | 2; // empty, live, active

/** design.md s6: split cells into segments.length consecutive blocks;
 * each block fills floor(done/length * block) live cells, next cell
 * active (hero, downloading only), rest empty. */
export function pieceCells(
  total: number,
  segments: [number, number][],
  downloaded: number,
  size: number | null,
  active: boolean,
): PieceState[] {
  const cells: PieceState[] = Array(total).fill(0);
  const blocks: [number, number][] =
    segments.length > 0 ? segments : size ? [[downloaded, size]] : [];
  if (blocks.length === 0) return cells;
  const per = Math.floor(total / blocks.length);
  const extra = total - per * blocks.length;
  let filledTotal = 0;
  let activeTotal = 0;
  blocks.forEach(([done, length], i) => {
    const block = per + (i < extra ? 1 : 0);
    const ratio = length > 0 ? Math.min(1, Math.max(0, done / length)) : 0;
    const filled = Math.floor(ratio * block);
    filledTotal += filled;
    if (active && filled < block && ratio < 1) activeTotal += 1;
  });
  // Spread filled/active cells evenly across the whole grid instead of
  // clustering them in the first column of each segment block, so few
  // segments still read as a full-width piece map.
  const place = (count: number, state: PieceState) => {
    if (count <= 0) return;
    for (let k = 0; k < count; k++) {
      let idx = Math.floor(((k + 0.5) * total) / count);
      while (idx < total && cells[idx] !== 0) idx++;
      if (idx >= total) {
        idx = cells.indexOf(0);
        if (idx === -1) return;
      }
      cells[idx] = state;
    }
  };
  place(Math.min(total, filledTotal), 1);
  place(activeTotal, 2);
  return cells;
}

export interface PieceMapProps {
  segments: [number, number][];
  downloaded: number;
  size: number | null;
  downloading?: boolean;
  variant?: "hero" | "lane";
  className?: string;
}

export const PieceMap = memo(function PieceMap({
  segments,
  downloaded,
  size,
  downloading = false,
  variant = "hero",
  className,
}: PieceMapProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cols = variant === "hero" ? 24 : 12;
  const rows = variant === "hero" ? 7 : 4;
  const percent = size ? Math.min(100, Math.round((downloaded / size) * 100)) : null;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || percent == null) return;
    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.scale(dpr, dpr);
      const styles = getComputedStyle(canvas);
      const colors = [
        styles.getPropertyValue("--ridm-panel-control").trim(),
        styles.getPropertyValue("--ridm-live").trim(),
        styles.getPropertyValue("--ridm-active-piece").trim(),
      ];
      const cells = pieceCells(cols * rows, segments, downloaded, size, downloading);
      const gap = 3;
      const cellW = (rect.width - gap * (cols - 1)) / cols;
      const cellH = variant === "lane" ? 10 : (rect.height - gap * (rows - 1)) / rows;
      cells.forEach((state, i) => {
        const x = (i % cols) * (cellW + gap);
        const y = Math.floor(i / cols) * (cellH + gap);
        ctx.fillStyle = colors[state];
        ctx.beginPath();
        ctx.roundRect(x, y, cellW, cellH, 3);
        ctx.fill();
      });
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [segments, downloaded, size, downloading, variant, cols, rows, percent]);

  if (percent == null) {
    return (
      <div
        role="img"
        aria-label="Piece map, size unknown"
        className={cx(
          "flex w-full items-center",
          variant === "lane" ? "h-[49px]" : "aspect-[24/7]",
          className,
        )}
      >
        <div className="h-2 w-full overflow-hidden rounded-full bg-ridm-panel-control">
          <div className="h-full w-1/3 rounded-full bg-ridm-live" />
        </div>
      </div>
    );
  }
  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={`Piece map, ${percent} percent complete`}
      className={cx("block w-full", variant === "lane" ? "h-[49px]" : "aspect-[24/7]", className)}
    />
  );
});
