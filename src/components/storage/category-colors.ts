import type { StorageCategory } from "@/lib/storage-stats";

/** Category fill tokens (theme.css badge colors). `fill` is the Tailwind
 *  background class; `stroke` is the same token as a CSS var for SVG. */
export const CATEGORY_COLORS: Record<
  StorageCategory,
  { fill: string; stroke: string }
> = {
  Video: { fill: "bg-ridm-badge-video", stroke: "var(--ridm-badge-video)" },
  Music: { fill: "bg-ridm-badge-music", stroke: "var(--ridm-badge-music)" },
  Images: { fill: "bg-ridm-badge-images", stroke: "var(--ridm-badge-images)" },
  Documents: {
    fill: "bg-ridm-badge-documents",
    stroke: "var(--ridm-badge-documents)",
  },
  Programs: {
    fill: "bg-ridm-badge-programs",
    stroke: "var(--ridm-badge-programs)",
  },
  Compressed: {
    fill: "bg-ridm-badge-compressed",
    stroke: "var(--ridm-badge-compressed)",
  },
  Others: { fill: "bg-ridm-badge-other", stroke: "var(--ridm-badge-other)" },
};

/** Share label: whole percents, one decimal for small nonzero shares. */
export function percentLabel(percent: number): string {
  const value = percent * 100;
  if (value > 0 && value < 1) return `${value.toFixed(1)}%`;
  return `${Math.round(value)}%`;
}
