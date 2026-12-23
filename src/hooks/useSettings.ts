import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isEnabled as isAutostartEnabled } from "@tauri-apps/plugin-autostart";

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
  const accents: Record<string, string> = { Emerald: "#10b981", Blue: "#3b82f6", Violet: "#8b5cf6", Rose: "#f43f5e", Amber: "#f59e0b", Cyan: "#06b6d4" };
  const [accent, setAccent] = useState(() => localStorage.getItem("ridm-accent") ?? "Emerald");
  useEffect(() => {
    document.documentElement.style.setProperty("--ridm-accent", accents[accent] ?? accents.Emerald);
    localStorage.setItem("ridm-accent", accent);
  }, [accent]);
  useEffect(() => {
    const dark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("ridm-theme", theme);
  }, [theme]);
  return {
    autostart, setAutostart, clipDetect, setClipDetect, segments, setSegments,
    theme, setTheme, bridgeToken, setBridgeToken, tokenCopied, setTokenCopied,
    speedLimit, setSpeedLimit, maxConcurrent, setMaxConcurrent,
    accents, accent, setAccent,
  };
}
