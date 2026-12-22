import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { openPath } from "@tauri-apps/plugin-opener";
import { ProgressBar } from "@/components/base/progress/progress";
import { Chip } from "@/components/base/badges/chip";

type Status = "probing" | "ready" | "downloading" | "paused" | "completed" | "failed";
interface Download {
  id: string;
  url: string;
  filename: string;
  size: number | null;
  supportsRange: boolean;
  downloaded: number;
  status: Status;
  error?: string;
  speed: number;
  lastTick: number;
  lastBytes: number;
}

function fmt(bytes: number | null): string {
  if (bytes == null) return "unknown";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${(bytes / 1073741824).toFixed(2)} GB`;
}

export default function App() {
  const [url, setUrl] = useState("");
  const [segments, setSegments] = useState(8);
  const [downloads, setDownloads] = useState<Download[]>([]);
  const [dir, setDir] = useState("");
  const [category, setCategory] = useState("All");
  const downloadsRef = useRef<Download[]>([]);
  downloadsRef.current = downloads;

  useEffect(() => {
    invoke<string>("default_download_dir").then(setDir);
    const unlisten = listen<{ id: string; downloaded: number; total: number | null; status: string; error: string | null }>(
      "download-progress",
      (event) => {
        const { id, downloaded, status, error } = event.payload;
        setDownloads((prev) =>
          prev.map((d) => {
            if (d.id !== id) return d;
            if (status === "completed") return { ...d, status: "completed", downloaded: d.size ?? d.downloaded, speed: 0 };
            if (status === "failed") return { ...d, status: "failed", error: error ?? "failed", speed: 0 };
            if (status === "paused") return { ...d, status: "paused", speed: 0 };
            const now = Date.now();
            const dt = (now - d.lastTick) / 1000;
            let speed = d.speed;
            let lastTick = d.lastTick;
            let lastBytes = d.lastBytes;
            if (dt >= 0.5) {
              const instant = (downloaded - d.lastBytes) / dt;
              speed = speed === 0 ? instant : speed * 0.7 + instant * 0.3;
              lastTick = now;
              lastBytes = downloaded;
            }
            return { ...d, downloaded, speed, lastTick, lastBytes };
          })
        );
      }
    );
    return () => { unlisten.then((f) => f()); };
  }, []);

  async function addDownload() {
    const trimmed = url.trim();
    if (!trimmed) return;
    const id = crypto.randomUUID();
    setDownloads((prev) => [
      { id, url: trimmed, filename: "Probing...", size: null, supportsRange: false, downloaded: 0, status: "probing", speed: 0, lastTick: Date.now(), lastBytes: 0 },
      ...prev,
    ]);
    setUrl("");
    try {
      const probe = await invoke<{ filename: string; size: number | null; supports_range: boolean }>("probe_url", { url: trimmed });
      setDownloads((prev) => prev.map((d) => d.id === id ? { ...d, filename: probe.filename, size: probe.size, supportsRange: probe.supports_range, status: "ready" } : d));
    } catch (e) {
      setDownloads((prev) => prev.map((d) => d.id === id ? { ...d, filename: trimmed, status: "failed", error: String(e) } : d));
    }
  }

  async function pause(d: Download) {
    await invoke("pause_download", { id: d.id });
  }

  async function remove(d: Download, deleteFile: boolean) {
    if (d.status === "downloading") await invoke("pause_download", { id: d.id });
    if (deleteFile) await invoke("delete_download", { dest: `${dir}/${d.filename}` });
    setDownloads((prev) => prev.filter((x) => x.id !== d.id));
  }

  async function start(d: Download) {
    setDownloads((prev) => prev.map((x) => x.id === d.id ? { ...x, status: "downloading", lastTick: Date.now(), lastBytes: x.downloaded } : x));
    await invoke("start_download", { id: d.id, url: d.url, dest: `${dir}/${d.filename}`, segments });
  }

  const categories: Record<string, string[]> = {
    All: [],
    Downloading: [],
    Completed: [],
    Video: ["mp4", "mkv", "avi", "mov", "webm"],
    Music: ["mp3", "flac", "wav", "m4a", "ogg"],
    Documents: ["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt"],
    Programs: ["exe", "msi", "dmg", "deb", "AppImage", "apk"],
    Compressed: ["zip", "rar", "7z", "tar", "gz"],
  };
  const visible = downloads.filter((d) => {
    if (category === "All") return true;
    if (category === "Downloading") return d.status === "downloading" || d.status === "paused";
    if (category === "Completed") return d.status === "completed";
    const ext = d.filename.split(".").pop() ?? "";
    return categories[category].includes(ext);
  });

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex">
      <aside className="w-52 shrink-0 border-r border-zinc-800 p-4 hidden md:block">
        <h1 className="text-lg font-bold tracking-tight px-2">R-IDM</h1>
        <p className="text-[11px] text-zinc-500 px-2 mb-5">Rust-powered downloads</p>
        <nav className="space-y-1">
          {Object.keys(categories).map((c) => (
            <button key={c} onClick={() => setCategory(c)}
              className={`w-full text-left text-sm px-3 py-2 rounded-lg ${category === c ? "bg-zinc-800 text-white" : "text-zinc-400 hover:bg-zinc-900"}`}>
              {c}
            </button>
          ))}
        </nav>
      </aside>
      <div className="flex-1 min-w-0">
      <header className="border-b border-zinc-800 px-6 py-4 flex items-center justify-between">
        <h2 className="text-base font-semibold">{category}</h2>
        <label className="text-xs text-zinc-400 flex items-center gap-2">
          Segments
          <select value={segments} onChange={(e) => setSegments(Number(e.target.value))} className="appearance-none bg-zinc-900 border border-zinc-700 rounded-md pl-3 pr-8 py-1.5 text-zinc-100 outline-none focus:border-emerald-500 cursor-pointer bg-[url('data:image/svg+xml;charset=utf-8,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2212%22 height=%2212%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%23a1a1aa%22 stroke-width=%222%22%3E%3Cpath d=%22m6 9 6 6 6-6%22/%3E%3C/svg%3E')] bg-no-repeat bg-[position:right_0.6rem_center]">
            {[1, 2, 4, 8, 16, 32].map((n) => <option key={n} value={n} className="bg-zinc-900 text-zinc-100">{n}</option>)}
          </select>
        </label>
      </header>

      <div className="px-6 py-4 flex gap-2">
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && addDownload()}
          placeholder="Paste download URL..."
          className="flex-1 bg-zinc-900 border border-zinc-800 rounded-lg px-4 py-2.5 text-sm outline-none focus:border-emerald-500 placeholder:text-zinc-600"
        />
        <button onClick={addDownload} className="bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold text-sm px-5 rounded-lg">
          Add
        </button>
      </div>
      <p className="px-6 text-xs text-zinc-600">Saving to {dir}</p>

      <main className="px-6 py-4 space-y-3">
        {visible.length === 0 && (
          <div className="text-center py-20 text-zinc-600">
            <p className="text-4xl mb-3">↓</p>
            <p className="text-sm">No downloads yet. Paste a URL above to start.</p>
          </div>
        )}
        {visible.map((d) => {
          const pct = d.size ? Math.min(100, (d.downloaded / d.size) * 100) : 0;
          const eta = d.speed > 0 && d.size ? Math.round((d.size - d.downloaded) / d.speed) : null;
          return (
            <div key={d.id} className="bg-zinc-900 border border-zinc-800 rounded-xl p-4">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="font-medium text-sm truncate">{d.filename}</p>
                  <p className="text-xs text-zinc-500 truncate">{d.url}</p>
                </div>
                <Chip color={d.status === "completed" ? "lime" : d.status === "failed" ? "rose" : d.status === "downloading" ? "cyan" : "neutral"}>{d.status}</Chip>
              </div>
              <div className="mt-3"><ProgressBar aria-label={d.filename} value={d.status === "completed" ? 100 : pct} /></div>
              <div className="mt-2 flex items-center justify-between text-xs text-zinc-500">
                <span>{fmt(d.downloaded)} / {fmt(d.size)} · {pct.toFixed(1)}%{d.supportsRange ? " · segmented" : ""}</span>
                <span>
                  {d.status === "downloading" && `${fmt(Math.round(d.speed))}/s${eta != null ? ` · ETA ${eta}s` : ""}`}
                  {d.status === "failed" && <span className="text-red-400">{d.error}</span>}
                </span>
              </div>
              <div className="mt-3 flex gap-2">
                {(d.status === "ready" || d.status === "paused" || d.status === "failed") && (
                  <button onClick={() => start(d)} className="bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-sm font-semibold px-4 py-1.5 rounded-lg">
                    {d.status === "paused" ? "Resume" : d.status === "failed" ? "Retry" : "Start download"}
                  </button>
                )}
                {d.status === "downloading" && (
                  <button onClick={() => pause(d)} className="bg-zinc-800 hover:bg-zinc-700 text-sm font-medium px-4 py-1.5 rounded-lg">Pause</button>
                )}
                {d.status === "completed" && (
                  <>
                    <button onClick={() => openPath(`${dir}/${d.filename}`)} className="bg-zinc-800 hover:bg-zinc-700 text-sm font-medium px-4 py-1.5 rounded-lg">Open file</button>
                    <button onClick={() => openPath(dir)} className="bg-zinc-800 hover:bg-zinc-700 text-sm font-medium px-4 py-1.5 rounded-lg">Open folder</button>
                  </>
                )}
                <button onClick={() => remove(d, false)} className="text-zinc-500 hover:text-zinc-300 text-sm px-3 py-1.5">Remove</button>
                <button onClick={() => remove(d, true)} className="text-red-500/80 hover:text-red-400 text-sm px-3 py-1.5">Delete file</button>
              </div>
            </div>
          );
        })}
      </main>
      </div>
    </div>
  );
}
