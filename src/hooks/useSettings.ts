import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isEnabled as isAutostartEnabled } from "@tauri-apps/plugin-autostart";
import { migrateAccent, type AccentName } from "@/lib/appearance";

export function useSettings() {
  const [autostart, setAutostart] = useState<boolean | null>(null);
  const [clipDetect, setClipDetect] = useState(() => localStorage.getItem("ridm-clipboard-detect") !== "0");
  const [segments, setSegments] = useState(() => Number(localStorage.getItem("ridm-segments")) || 8);
  const [theme, setTheme] = useState(() => localStorage.getItem("ridm-theme") ?? "dark");
  const [bridgeToken, setBridgeToken] = useState("");
  const [tokenCopied, setTokenCopied] = useState(false);
  useEffect(() => { invoke<string>("get_bridge_token").then(setBridgeToken).catch(() => {}); }, []);
  useEffect(() => { isAutostartEnabled().then(setAutostart).catch(() => setAutostart(false)); }, []);
  const [speedLimit, setSpeedLimit] = useState(() => Number(localStorage.getItem("ridm-speed-limit") ?? 0));
  useEffect(() => { invoke("set_speed_limit", { kbps: speedLimit }).catch(() => {}); }, [speedLimit]);
  const [maxConcurrent, setMaxConcurrent] = useState(() => Number(localStorage.getItem("ridm-max-concurrent")) || 3);
  const [accent, setAccent] = useState<AccentName>(() => migrateAccent(localStorage.getItem("ridm-accent")));
  useEffect(() => {
    document.documentElement.dataset.accent = accent;
    document.documentElement.style.removeProperty("--ridm-accent");
    localStorage.setItem("ridm-accent", accent);
  }, [accent]);
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = theme === "dark" || (theme === "system" && media.matches);
      document.documentElement.classList.toggle("dark", dark);
    };
    apply();
    localStorage.setItem("ridm-theme", theme);
    if (theme !== "system") return;
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);
  return {
    autostart, setAutostart, clipDetect, setClipDetect, segments, setSegments,
    theme, setTheme, bridgeToken, setBridgeToken, tokenCopied, setTokenCopied,
    speedLimit, setSpeedLimit, maxConcurrent, setMaxConcurrent,
    accent, setAccent,
  };
}
