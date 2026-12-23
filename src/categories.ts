export const CATEGORY_EXTS: Record<string, string[]> = {
  Video: ["mp4", "mkv", "avi", "mov", "webm", "flv", "wmv", "ts"],
  Music: ["mp3", "flac", "wav", "m4a", "ogg"],
  Images: ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "ico", "avif", "tiff"],
  Documents: ["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt"],
  Programs: ["exe", "msi", "dmg", "deb", "rpm", "appimage", "apk", "iso", "img"],
  Compressed: ["zip", "rar", "7z", "tar", "gz", "xz", "bz2", "zst"],
};

export function categoryOf(filename: string): string | null {
  const ext = (filename.split(".").pop() ?? "").toLowerCase();
  if (!ext || ext === filename.toLowerCase()) return null;
  return Object.keys(CATEGORY_EXTS).find((c) => CATEGORY_EXTS[c].includes(ext)) ?? null;
}

export function categoryDir(base: string, filename: string): string {
  const cat = categoryOf(filename);
  return cat ? `${base}/${cat}` : base;
}
