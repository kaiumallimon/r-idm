import { categoryOf } from "@/categories";
import { cx } from "@/utils/cx";

const FILL: Record<string, string> = {
  Video: "bg-ridm-badge-video",
  Images: "bg-ridm-badge-images",
  Compressed: "bg-ridm-badge-compressed",
  Documents: "bg-ridm-badge-documents",
  Music: "bg-ridm-badge-music",
  Programs: "bg-ridm-badge-programs",
};

export function extensionLabel(filename: string): string {
  const dot = filename.lastIndexOf(".");
  if (dot <= 0 || dot === filename.length - 1) return "FILE";
  return filename.slice(dot + 1).toUpperCase().slice(0, 4);
}

export interface FileBadgeProps {
  filename: string;
  size?: 44 | 40;
  className?: string;
}

/** design.md s3/s5/s6: 44px (tile) or 40px (row), radius 14-16,
 * category fill token, badge type (10px on the 40px badge), dark text. */
export function FileBadge({ filename, size = 44, className }: FileBadgeProps) {
  const category = categoryOf(filename);
  const ext = extensionLabel(filename).toLowerCase();
  const fill =
    ext === "iso" || ext === "img"
      ? "bg-ridm-badge-images"
      : category
        ? FILL[category]
        : "bg-ridm-badge-other";
  return (
    <span
      aria-hidden
      className={cx(
        "inline-flex shrink-0 items-center justify-center text-ridm-badge-text select-none",
        size === 44 ? "size-11 rounded-2xl text-ridm-badge" : "size-10 rounded-[14px] text-[10px] leading-[14px] font-bold",
        fill,
        className,
      )}
    >
      {extensionLabel(filename)}
    </span>
  );
}
