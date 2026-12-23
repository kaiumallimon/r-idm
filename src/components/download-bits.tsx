import { useEffect, useRef, useState, type ReactNode } from "react";
import { Dropdown, DropdownItem, DropdownPopover, DropdownTrigger } from "@/components/base/dropdown/dropdown";
import { categoryOf } from "@/categories";
import { fmt } from "@/lib/download";
import {
  RiCheckLine, RiFilmLine, RiMusicLine, RiFileTextLine, RiWindowLine, RiArchiveLine,
  RiMore2Line, RiFolderOpenLine, RiLinksLine, RiFileCopyLine, RiEditLine, RiRestartLine,
  RiInformationLine, RiDeleteBinLine, RiImageLine, RiExternalLinkLine, RiShieldCheckLine, RiFileLine,
} from "@remixicon/react";

export function SpeedGraph({ history, pct, status, speed, segments }: { history: number[]; pct: number; status: string; speed: number; segments: [number, number][] }) {
  const [, force] = useState(0);
  const shown = useRef<number[]>([]);
  const target = useRef<number[]>([]);
  const maxRef = useRef(1);
  useEffect(() => {
    const padded = [...Array(Math.max(0, 30 - history.length)).fill(history[0] ?? 0), ...history].slice(-30);
    target.current = padded;
    if (!shown.current.length) shown.current = [...padded];
    maxRef.current = Math.max(maxRef.current * 0.995, ...padded, 1);
  }, [history]);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const t = target.current;
      if (t.length) {
        shown.current = shown.current.map((v, i) => v + ((t[i] ?? v) - v) * 0.08);
        force((n) => n + 1);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  const vals = shown.current.length ? shown.current : Array(30).fill(0);
  const max = maxRef.current;
  const pts = vals.map((v, i) => [(i / (vals.length - 1)) * 100, 36 - (v / max) * 32] as const);
  let d = `M ${pts[0][0]} ${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[i + 1];
    const cx = (x1 + x2) / 2;
    d += ` C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`;
  }
  return (
    <div className="relative mt-3 h-20 rounded-lg bg-zinc-100 dark:bg-zinc-800/60 overflow-hidden">
      <div className="absolute inset-y-0 left-0 bg-[var(--ridm-accent)] opacity-15 transition-[width] duration-500 ease-linear" style={{ width: `${pct}%` }} />
      <svg className="absolute inset-0 w-full h-full" viewBox="0 0 100 40" preserveAspectRatio="none">
        {[10, 20, 30].map((y) => (
          <line key={y} x1="0" x2="100" y1={y} y2={y} stroke="currentColor" strokeWidth="0.3" className="text-zinc-400/40 dark:text-zinc-500/40" vectorEffect="non-scaling-stroke" />
        ))}
        <path d={`${d} L 100 40 L 0 40 Z`} fill="var(--ridm-accent)" opacity="0.35" stroke="none" />
        <path d={d} fill="none" stroke="var(--ridm-accent)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
      </svg>
      <span className="absolute left-3 top-2 text-sm font-bold text-zinc-900 dark:text-white">{status === "downloading" ? `${fmt(Math.round(speed))}/s` : status}</span>
      {segments.length > 1 && (
        <div className="absolute inset-x-3 bottom-2 flex gap-[3px]">
          {segments.map(([done, len], i) => (
            <div key={i} className="h-1.5 flex-1 rounded-full bg-zinc-400/30 dark:bg-zinc-500/30 overflow-hidden" title={`Segment ${i + 1}: ${len ? Math.round((done / len) * 100) : 0}%`}>
              <div className="h-full rounded-full bg-[var(--ridm-accent)] transition-[width] duration-500 ease-linear" style={{ width: `${len ? (done / len) * 100 : 0}%` }} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function RowMenu({ onOpenFolder, onOpenFile, onDelete, showFolder, onCopyUrl, onCopyPath, onRename, onRedownload, onProperties, onRefreshLink, onVerifyChecksum }: { onOpenFolder: () => void; onOpenFile?: () => void; onDelete: () => void; showFolder: boolean; onCopyUrl: () => void; onCopyPath: () => void; onRename: () => void; onRedownload: () => void; onProperties: () => void; onRefreshLink?: () => void; onVerifyChecksum?: () => void }) {
  const [open, setOpen] = useState(false);
  const item = (icon: ReactNode, label: string, fn: () => void, danger = false) => (
    <DropdownItem onSelect={() => { setOpen(false); fn(); }} className={`px-2 py-1.5 ${danger ? "text-red-500" : ""}`}>
      {icon}
      <span className="text-sm">{label}</span>
    </DropdownItem>
  );
  return (
    <Dropdown isOpen={open} onOpenChange={setOpen}>
      <DropdownTrigger aria-label="More actions" className="flex size-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-200 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-white">
        <RiMore2Line className="size-5" />
      </DropdownTrigger>
      <DropdownPopover aria-label="Download actions" className="w-52 p-1.5">
        {showFolder && onOpenFile && item(<RiExternalLinkLine className="size-4 shrink-0" />, "Open file", onOpenFile)}
        {showFolder && item(<RiFolderOpenLine className="size-4 shrink-0" />, "Open folder", onOpenFolder)}
        {item(<RiLinksLine className="size-4 shrink-0" />, "Copy download URL", onCopyUrl)}
        {item(<RiFileCopyLine className="size-4 shrink-0" />, "Copy file path", onCopyPath)}
        {showFolder && item(<RiEditLine className="size-4 shrink-0" />, "Rename file", onRename)}
        {onRefreshLink && item(<RiLinksLine className="size-4 shrink-0" />, "Refresh link", onRefreshLink)}
        {item(<RiRestartLine className="size-4 shrink-0" />, "Redownload", onRedownload)}
        {onVerifyChecksum && item(<RiShieldCheckLine className="size-4 shrink-0" />, "Verify checksum", onVerifyChecksum)}
        {item(<RiInformationLine className="size-4 shrink-0" />, "Properties", onProperties)}
        {item(<RiDeleteBinLine className="size-4 shrink-0" />, "Delete", onDelete, true)}
      </DropdownPopover>
    </Dropdown>
  );
}

export function FileIcon({ filename, completed }: { filename: string; completed: boolean }) {
  const cat = categoryOf(filename);
  const conf: Record<string, [typeof RiFileLine, string]> = {
    Video: [RiFilmLine, "bg-violet-500/15 text-violet-500"],
    Music: [RiMusicLine, "bg-pink-500/15 text-pink-500"],
    Images: [RiImageLine, "bg-teal-500/15 text-teal-500"],
    Documents: [RiFileTextLine, "bg-blue-500/15 text-blue-500"],
    Programs: [RiWindowLine, "bg-amber-500/15 text-amber-500"],
    Compressed: [RiArchiveLine, "bg-orange-500/15 text-orange-500"],
  };
  const [Icon, cls] = conf[cat ?? ""] ?? [RiFileLine, "bg-zinc-500/15 text-zinc-500"];
  return (
    <div className={`relative size-11 shrink-0 rounded-full flex items-center justify-center ${cls}`}>
      <Icon className="size-5" />
      {completed && <span className="absolute -bottom-1 -right-1 size-4 rounded-full bg-emerald-500 text-white flex items-center justify-center animate-[ridm-pop_.3s_ease]"><RiCheckLine className="size-3" /></span>}
    </div>
  );
}
