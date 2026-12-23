import { categoryDir } from "@/categories";

export type Status = "probing" | "ready" | "queued" | "scheduled" | "downloading" | "paused" | "completed" | "failed";
export interface Download {
  id: string;
  url: string;
  filename: string;
  size: number | null;
  supportsRange: boolean;
  downloaded: number;
  status: Status;
  error?: string;
  speed: number;
  scheduledAt?: number;
  completedAt?: number;
  segments: [number, number][];
  tempOverwrite?: boolean;
  saveDir?: string;
  cookie?: string;
  referer?: string;
  userAgent?: string;
  etag?: string;
  lastModified?: string;
  expectedChecksum?: string;
  checksum?: string;
  checksumAlgo?: string;
  checksumStatus?: "verified" | "mismatch";
  speedHistory?: number[];
  lastTick: number;
  lastBytes: number;
}

export function fmt(bytes: number | null): string {
  if (bytes == null) return "unknown";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${(bytes / 1073741824).toFixed(2)} GB`;
}


export function friendlyError(e: unknown, action: string): string {
  const msg = String(e);
  if (/No such file or directory|os error 2|not found/i.test(msg))
    return `Could not ${action}. The file may have been moved, renamed, or deleted.`;
  if (/Permission denied|os error 13/i.test(msg))
    return `Could not ${action}. Permission denied, check the folder permissions.`;
  if (/already exists|os error 17/i.test(msg))
    return `Could not ${action}. A file with that name already exists.`;
  return `Could not ${action}. ${msg}`;
}

export function fmtEta(seconds: number | null): string {
  if (seconds == null || !isFinite(seconds)) return "";
  if (seconds < 1) return "almost done";
  const s = Math.round(seconds);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const parts: string[] = [];
  if (d > 0) parts.push(`${d}d`);
  if (h > 0) parts.push(`${h}h`);
  if (m > 0) parts.push(`${m}m`);
  if (sec > 0 || parts.length === 0) parts.push(`${sec}s`);
  return parts.slice(0, 2).join(" ");
}

// Mirror engine validators_match: ETag preferred (weak prefix ignored),
// Last-Modified fallback, stored-but-now-missing is a mismatch. No stored
// validators is legacy accept: refresh_resume_url records the new ones
// into the resume state, so the engine then compares equal.
export function validatorsMatch(se?: string, sm?: string, ce?: string | null, cm?: string | null): boolean {
  const norm = (v?: string | null) => { const t = v?.trim(); return t ? t : undefined; };
  const [a, b, c, d] = [norm(se), norm(sm), norm(ce), norm(cm)];
  if (!a && !b) return true;
  if (a && c) return a.replace(/^W\//, "").trim() === c.replace(/^W\//, "").trim();
  if (b && d) return b === d;
  return false;
}

export function destDirOf(d: Download, base: string): string {
  return d.saveDir ?? categoryDir(base, d.filename);
}


export function numberedName(filename: string, n: number): string {
  const compound = filename.match(/^(.*?)\.(tar\.(?:gz|bz2|xz|zst|lz4)|tgz)$/i);
  let base = filename;
  let ext = "";
  if (compound) {
    base = compound[1];
    ext = `.${compound[2]}`;
  } else {
    const dot = filename.lastIndexOf(".");
    if (dot > 0) {
      base = filename.slice(0, dot);
      ext = filename.slice(dot);
    }
  }
  // file (1).zip colliding again becomes file (2).zip, not file (1) (1).zip.
  base = base.replace(/ \(\d+\)$/, "");
  return `${base} (${n})${ext}`;
}

export function checksumAlgoFor(hash: string): string | null {
  const h = hash.trim().toLowerCase();
  if (!/^[0-9a-f]+$/.test(h)) return null;
  if (h.length === 32) return "md5";
  if (h.length === 40) return "sha1";
  if (h.length === 64) return "sha256";
  return null;
}
export const algoLabel = (a?: string) => a === "sha256" ? "SHA-256" : a === "sha1" ? "SHA-1" : a === "md5" ? "MD5" : "Checksum";

