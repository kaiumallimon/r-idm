// Shared URL extraction for clipboard detection, drag-and-drop and batch add.
const URL_RE = /https?:\/\/[^\s<>"'\u0060]+/gi;

function clean(raw: string): string | null {
  let u = raw.trim();
  // Strip trailing punctuation that is almost never part of a download URL.
  while (/[).,;!?\]}]$/.test(u)) {
    // Keep a balanced closing paren that belongs to the URL path.
    if (u.endsWith(")") && (u.match(/\(/g) ?? []).length >= (u.match(/\)/g) ?? []).length) break;
    u = u.slice(0, -1);
  }
  try {
    const parsed = new URL(u);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (!parsed.hostname) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

/** All unique http/https URLs in free text, in order of appearance. */
export function extractUrls(text: string): string[] {
  if (!text) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const m of text.matchAll(URL_RE)) {
    const u = clean(m[0]);
    if (u && !seen.has(u)) { seen.add(u); out.push(u); }
  }
  return out;
}

/** Batch input: one URL per line (extra text around a URL is tolerated). */
export function parseBatch(text: string): { urls: string[]; invalid: number } {
  const urls: string[] = [];
  const seen = new Set<string>();
  let invalid = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const found = extractUrls(line);
    if (!found.length) { invalid++; continue; }
    for (const u of found) if (!seen.has(u)) { seen.add(u); urls.push(u); }
  }
  return { urls, invalid };
}

/** Short label for prompts: host plus decoded filename when present. */
export function urlLabel(u: string): string {
  try {
    const p = new URL(u);
    const name = decodeURIComponent(p.pathname.split("/").filter(Boolean).pop() ?? "");
    return name ? `${p.hostname} / ${name}` : p.hostname;
  } catch {
    return u;
  }
}
