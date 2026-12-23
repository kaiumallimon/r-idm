import { downloadFailureMessage, fmt, fmtEta, type Download } from "@/lib/download";

export function percentOf(d: Download): number | null {
  if (!d.size || d.size <= 0) return null;
  return Math.min(100, Math.round((d.downloaded / d.size) * 100));
}

export function speedParts(bytesPerSecond: number): { value: string; unit: string } {
  const text = `${fmt(Math.max(0, bytesPerSecond))}/s`;
  const split = text.lastIndexOf(" ");
  return split > 0
    ? { value: text.slice(0, split), unit: text.slice(split + 1) }
    : { value: text, unit: "" };
}

export function etaText(d: Download): string {
  if (d.status !== "downloading" || !d.size || d.speed <= 0) return "";
  const eta = fmtEta((d.size - d.downloaded) / d.speed);
  return eta ? `${eta} left` : "";
}

export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

export function stateLabel(d: Download): string {
  const pct = percentOf(d);
  switch (d.status) {
    case "downloading":
      return pct == null ? "Downloading" : `Downloading · ${pct}%`;
    case "paused":
      return pct == null ? "Paused" : `Paused at ${pct}%`;
    case "queued":
      return "Queued · waiting for a slot";
    case "scheduled":
      return d.scheduledAt
        ? `Scheduled · ${new Date(d.scheduledAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
        : "Scheduled";
    case "probing":
      return "Checking link…";
    case "ready":
      return "Ready";
    case "failed":
      return "Failed · " + downloadFailureMessage(d.error);
    case "completed":
      if (d.checksumStatus === "mismatch") return "Completed · checksum mismatch";
      if (d.checksumStatus === "verified") return "Completed · checksum verified";
      return "Completed";
  }
}

export function metaLine(d: Download): string {
  const parts: string[] = [stateLabel(d)];
  if (d.size) parts.push(fmt(d.size));
  const host = hostOf(d.url);
  if (host) parts.push(host);
  return parts.join(" · ");
}

export type PrimaryAction = "pause" | "resume" | "start" | "open" | "refresh" | null;

export function primaryAction(d: Download): { action: PrimaryAction; label: string } {
  switch (d.status) {
    case "downloading":
      return { action: "pause", label: "Pause" };
    case "paused":
      return { action: "resume", label: "Resume" };
    case "completed":
      return { action: "open", label: "Open" };
    case "failed":
      return { action: "refresh", label: "Refresh link" };
    case "scheduled":
      return { action: "start", label: "Start now" };
    case "queued":
    case "ready":
      return { action: "start", label: "Start" };
    case "probing":
      return { action: null, label: "Checking link…" };
  }
}

export interface DownloadCallbacks {
  onPause?: (d: Download) => void;
  onCancel?: (d: Download) => void;
  onPrimary?: (d: Download) => void;
  onMenu?: (d: Download, event: React.MouseEvent) => void;
  onContextMenu?: (d: Download, event: React.MouseEvent) => void;
  selected?: boolean;
  onSelect?: (d: Download) => void;
}

/** Roving-selection props shared by every download surface (design.md s11). */
export function selectionProps(d: Download, selected?: boolean, onSelect?: (d: Download) => void) {
  return {
    "data-download-id": d.id,
    tabIndex: selected ? 0 : -1,
    role: "option" as const,
    "aria-selected": !!selected,
    "aria-label": `${d.filename}, ${stateLabel(d)}`,
    onClick: () => onSelect?.(d),
    onFocus: () => onSelect?.(d),
  };
}
