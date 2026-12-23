import { useEffect, useMemo, useState } from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/components/base/segmented-control/segmented-control";
import { fmt } from "@/lib/download";
import type { DailyPoint, StorageStats } from "@/lib/storage-stats";

type RangeKey = "7d" | "30d" | "all";

const W = 720;
const H = 220;
const PAD = { top: 16, right: 12, bottom: 8, left: 12 };

function smoothPath(pts: { x: number; y: number }[]): string {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${c1x} ${c1y}, ${c2x} ${c2y}, ${p2.x} ${p2.y}`;
  }
  return d;
}

function dateLabel(point: DailyPoint): string {
  return new Date(point.timestamp).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function fullDate(point: DailyPoint): string {
  return new Date(point.timestamp).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/** Daily downloaded bytes as a smooth area chart, 7d / 30d / all. */
export function GrowthChart({ growth }: { growth: StorageStats["growth"] }) {
  const [range, setRange] = useState<RangeKey>("30d");
  const [active, setActive] = useState<number | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const frame = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  const points = growth[range];
  const summary = useMemo(() => {
    const total = points.reduce((sum, p) => sum + p.bytes, 0);
    const best = points.reduce<DailyPoint | null>(
      (top, p) => (top === null || p.bytes > top.bytes ? p : top),
      null,
    );
    return {
      total,
      best,
      average: points.length ? total / points.length : 0,
      max: Math.max(0, ...points.map((p) => p.bytes)),
    };
  }, [points]);

  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const coords = points.map((p, i) => ({
    x: PAD.left + (points.length <= 1 ? innerW / 2 : (i / (points.length - 1)) * innerW),
    y: PAD.top + innerH - (summary.max ? (p.bytes / summary.max) * innerH : 0),
  }));
  const line = smoothPath(coords);
  const area =
    coords.length > 0
      ? `${line} L ${coords[coords.length - 1].x} ${PAD.top + innerH} L ${coords[0].x} ${PAD.top + innerH} Z`
      : "";
  const labelEvery = Math.max(1, Math.ceil(points.length / 6));
  const activePoint = active !== null ? points[active] : null;
  const hasData = summary.total > 0;

  return (
    <section className="rounded-[22px] bg-ridm-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 px-2 pb-2">
        <div>
          <h2 className="text-ridm-section">Download growth</h2>
          <p className="text-ridm-body text-ridm-muted">
            Completed downloads per day
          </p>
        </div>
        <SegmentedControl
          aria-label="Growth range"
          selectedKeys={new Set([range])}
          onSelectionChange={(keys) => {
            if (keys.size > 0) {
              setRange([...keys][0] as RangeKey);
              setActive(null);
            }
          }}
        >
          <SegmentedControlItem id="7d">7d</SegmentedControlItem>
          <SegmentedControlItem id="30d">30d</SegmentedControlItem>
          <SegmentedControlItem id="all">All</SegmentedControlItem>
        </SegmentedControl>
      </div>

      {!hasData ? (
        <p className="px-2 py-10 text-center text-ridm-body text-ridm-muted">
          No completed downloads in this range yet. Growth appears after a
          download finishes.
        </p>
      ) : (
        <>
          <div className="relative px-2">
            <span className="ridm-tabular absolute top-0 left-2 text-ridm-body text-ridm-muted">
              {fmt(summary.max)}
            </span>
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="block w-full"
              role="group"
              aria-label={`Download growth, ${fmt(summary.total)} total in range, best day ${summary.best ? `${fmt(summary.best.bytes)} on ${fullDate(summary.best)}` : "none"}`}
              onMouseLeave={() => setActive(null)}
            >
              {[0, 0.25, 0.5, 0.75, 1].map((t) => (
                <line
                  key={t}
                  x1={PAD.left}
                  x2={W - PAD.right}
                  y1={PAD.top + innerH * t}
                  y2={PAD.top + innerH * t}
                  stroke="var(--ridm-control)"
                  strokeWidth={1}
                />
              ))}
              <path
                d={area}
                fill="var(--ridm-live)"
                opacity={mounted ? 0.22 : 0}
                className="transition-opacity duration-400 motion-reduce:transition-none"
              />
              <path
                d={line}
                fill="none"
                stroke="var(--ridm-accent)"
                strokeWidth={2.5}
                strokeLinecap="round"
                opacity={mounted ? 1 : 0}
                className="transition-opacity duration-400 motion-reduce:transition-none"
              />
              {coords.map((c, i) => (
                <circle
                  key={points[i].date}
                  cx={c.x}
                  cy={c.y}
                  r={active === i ? 6 : 3}
                  fill={active === i ? "var(--ridm-live)" : "var(--ridm-accent)"}
                  stroke="var(--ridm-surface)"
                  strokeWidth={active === i ? 3 : 1.5}
                  tabIndex={0}
                  role="button"
                  aria-label={`${fullDate(points[i])}, ${fmt(points[i].bytes)}, ${points[i].count} ${points[i].count === 1 ? "file" : "files"}`}
                  className="cursor-pointer outline-none"
                  onMouseEnter={() => setActive(i)}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                  onClick={() => setActive(i)}
                />
              ))}
            </svg>
            {activePoint && active !== null && (
              <div
                aria-hidden
                className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-[14px] bg-ridm-panel px-3 py-2 text-center whitespace-nowrap"
                style={{
                  left: `${(coords[active].x / W) * 100}%`,
                  top: 0,
                }}
              >
                <p className="text-ridm-body text-ridm-panel-muted">
                  {fullDate(activePoint)}
                </p>
                <p className="ridm-tabular text-item-title text-ridm-panel-text">
                  {fmt(activePoint.bytes)} · {activePoint.count}{" "}
                  {activePoint.count === 1 ? "file" : "files"}
                </p>
              </div>
            )}
            <div className="flex justify-between px-1 pt-1">
              {points
                .filter((_, i) => i % labelEvery === 0 || i === points.length - 1)
                .map((p) => (
                  <span
                    key={p.date}
                    className="text-ridm-body text-ridm-muted"
                  >
                    {dateLabel(p)}
                  </span>
                ))}
            </div>
          </div>
          <dl className="grid grid-cols-1 gap-3 px-2 pt-4 min-[560px]:grid-cols-3">
            {[
              ["Range total", fmt(summary.total)],
              [
                "Best day",
                summary.best
                  ? `${fmt(summary.best.bytes)} · ${dateLabel(summary.best)}`
                  : "—",
              ],
              ["Average / day", fmt(summary.average)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-[14px] bg-ridm-control px-3 py-2.5">
                <dt className="text-ridm-body text-ridm-muted">{label}</dt>
                <dd className="ridm-tabular truncate text-item-title">{value}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </section>
  );
}
