import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { readText as readClipboardText } from "@tauri-apps/plugin-clipboard-manager";
import { extractUrls } from "@/urls";
import type { Download } from "@/lib/download";

interface UseLinkIntakeParams {
  clipDetect: boolean;
  downloadsRef: { current: Download[] };
  addUrls: (urls: string[], when?: number, autoNumber?: boolean) => Promise<{ added: number; skipped: number; renamed: number }>;
  showNotice: (msg: string) => void;
  setBatchMode: Dispatch<SetStateAction<boolean>>;
  setUrl: Dispatch<SetStateAction<string>>;
  setNewOpen: Dispatch<SetStateAction<boolean>>;
}

export function useLinkIntake({ clipDetect, downloadsRef, addUrls, showNotice, setBatchMode, setUrl, setNewOpen }: UseLinkIntakeParams) {
  const [clipPrompt, setClipPrompt] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  // Clipboard detection on window focus: prompt only, never auto-add.
  useEffect(() => {
    if (!clipDetect) { setClipPrompt(null); return; }
    let cancelled = false;
    const check = async () => {
      try {
        const text = await readClipboardText();
        if (cancelled || !text) return;
        const found = extractUrls(text)[0];
        if (!found) return;
        let hash = 5381;
        for (let i = 0; i < found.length; i++) hash = ((hash << 5) + hash + found.charCodeAt(i)) >>> 0;
        const key = String(hash);
        if (localStorage.getItem("ridm-clipboard-seen") === key) return;
        if (downloadsRef.current.some((d) => d.url === found)) {
          localStorage.setItem("ridm-clipboard-seen", key);
          return;
        }
        setClipPrompt(found);
      } catch { /* clipboard unavailable or empty */ }
    };
    const onVisible = () => { if (!document.hidden) void check(); };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", onVisible);
    return () => { cancelled = true; window.removeEventListener("focus", check); document.removeEventListener("visibilitychange", onVisible); };
  }, [clipDetect]);

  function dismissClipPrompt() {
    if (clipPrompt) {
      let hash = 5381;
      for (let i = 0; i < clipPrompt.length; i++) hash = ((hash << 5) + hash + clipPrompt.charCodeAt(i)) >>> 0;
      localStorage.setItem("ridm-clipboard-seen", String(hash));
    }
    setClipPrompt(null);
  }

  // Drag-and-drop URLs, text, or a .txt file full of URLs onto the window.
  useEffect(() => {
    let depth = 0;
    const hasDrop = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).some((t) => ["text/uri-list", "text/plain", "Files"].includes(t));
    const onEnter = (e: DragEvent) => { if (!hasDrop(e)) return; e.preventDefault(); depth++; setDragOver(true); };
    const onOver = (e: DragEvent) => { if (hasDrop(e)) e.preventDefault(); };
    const onLeave = () => { depth = Math.max(0, depth - 1); if (!depth) setDragOver(false); };
    const onDrop = async (e: DragEvent) => {
      if (!hasDrop(e)) return;
      e.preventDefault();
      depth = 0;
      setDragOver(false);
      let text = e.dataTransfer?.getData("text/uri-list") || e.dataTransfer?.getData("text/plain") || "";
      const file = Array.from(e.dataTransfer?.files ?? []).find((f) => /\.txt$/i.test(f.name) || f.type.startsWith("text/"));
      if (!extractUrls(text).length && file) text = await file.text().catch(() => "");
      const urls = extractUrls(text);
      if (!urls.length) { showNotice("No download link found in that drop."); return; }
      if (urls.length === 1) {
        setBatchMode(false);
        setUrl(urls[0]);
        setNewOpen(true);
      } else {
        const { added, skipped, renamed } = await addUrls(urls, 0, true);
        showNotice(`Added ${added} download${added === 1 ? "" : "s"}${renamed ? `, renamed ${renamed} same-named` : ""}${skipped ? `, skipped ${skipped} duplicate${skipped === 1 ? "" : "s"}` : ""}.`);
      }
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  return { clipPrompt, dragOver, dismissClipPrompt };
}
