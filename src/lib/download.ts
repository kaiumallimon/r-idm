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

/** Human download failure, raw engine text (with signed URL) stays in
 *  Download.error for Properties; toasts/meta show this instead. */
export function downloadFailureMessage(error?: string | null): string {
  const msg = String(error ?? "");
  const code = msg.match(/(4\d\d|5\d\d)/)?.[1];
  if (code === "404" || code === "410") return "Link not found (" + code + "). Refresh the link or check the source.";
  if (code === "401" || code === "403") return "Access denied (" + code + "). The link may have expired; refresh it from the browser.";
  if (code === "429") return "Server is rate limiting (429). Wait a bit, then resume.";
  if (code && code.startsWith("5")) return "Server error (" + code + "). Try again later.";
  if (code) return "Server rejected the download (" + code + "). Refresh the link or check the source.";
  if (/dns|name resolution|failed to lookup/i.test(msg)) return "Could not reach the server. Check your connection and resume.";
  if (/timed? ?out|connection.*(reset|refused|closed)|network|error sending request/i.test(msg)) return "Connection interrupted. Check your network and resume.";
  if (/permission denied|os error 13/i.test(msg)) return "Permission denied. Check the download folder permissions.";
  if (/no space|os error 28/i.test(msg)) return "Not enough disk space to finish this download.";
  const clean = msg.replace(/https?:\/\/\S+/gi, "").replace(/\s+/g, " ").trim();
  return clean && clean.length <= 120 ? clean : "Download failed. Refresh the link or try again.";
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

// Mirror engine sanitize_filename exactly, so a typed name in the list is
// always the name Rust writes to disk (a:b.zip -> a_b.zip).
export function sanitizeFilename(name: string): string {
  const base = name.split(/[\\/]/).reverse().find((seg) => seg.trim()) ?? "";
  const cleaned = [...base]
    .filter((c) => !/\p{Cc}/u.test(c))
    .map((c) => '<>:"|?*'.includes(c) ? "_" : c)
    .join("");
  const trimmed = cleaned.trim().replace(/^\.+/, "").trim().replace(/[. ]+$/, "");
  if (!trimmed) return "download";
  const stem = trimmed.split(".")[0];
  const reserved = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(stem);
  const full = reserved ? `_${trimmed}` : trimmed;
  const chars = [...full];
  if (chars.length > 200) {
    const dot = full.lastIndexOf(".");
    if (dot > 0) {
      const ext = full.slice(dot + 1);
      if (ext && [...ext].length <= 20) {
        const keep = 200 - [...ext].length - 1;
        return `${[...full.slice(0, dot)].slice(0, keep).join("").replace(/[. ]+$/, "")}.${ext}`;
      }
    }
    return chars.slice(0, 200).join("").replace(/[. ]+$/, "");
  }
  return full;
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
