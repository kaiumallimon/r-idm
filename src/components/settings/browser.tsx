import type { Dispatch, SetStateAction } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";

export interface BrowserSettingsProps {
  bridgeToken: string;
  setBridgeToken: Dispatch<SetStateAction<string>>;
  tokenCopied: boolean;
  setTokenCopied: Dispatch<SetStateAction<boolean>>;
  showNotice: (msg: string, kind?: "info" | "error") => void;
}

/** Masked pairing code: first 4 + dots + last 4, never the plain code. */
function maskToken(token: string): string {
  if (!token) return "";
  if (token.length <= 8) return "••••••••";
  return `${token.slice(0, 4)}••••••${token.slice(-4)}`;
}

/** design.md s7 Preferences: pairing code, New code, Copy. */
export function BrowserSettings({
  bridgeToken, setBridgeToken, tokenCopied, setTokenCopied, showNotice,
}: BrowserSettingsProps) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(bridgeToken);
      setTokenCopied(true);
      setTimeout(() => setTokenCopied(false), 1500);
    } catch {
      showNotice("Could not copy the pairing code. Try again.", "error");
    }
  };
  const regenerate = async () => {
    try {
      setBridgeToken(await invoke<string>("regenerate_bridge_token"));
      setTokenCopied(false);
    } catch (e) {
      showNotice(`Could not make a new pairing code. ${String(e)}`, "error");
    }
  };
  return (
    <section className="flex flex-col gap-4 rounded-[24px] bg-ridm-surface p-5">
      <div>
        <h2 className="text-ridm-title">Browser extension</h2>
        <p className="mt-1 text-ridm-body text-ridm-muted">
          Paste this code into the extension popup so it can send downloads to R-IDM.
          A new code disconnects paired extensions until they get the new code.
        </p>
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-ridm-body text-ridm-muted">Pairing code</span>
        <Input aria-label="Pairing code" value={maskToken(bridgeToken)} isReadOnly
          placeholder="Loading…" autoComplete="off" spellCheck="false"
          inputClassName="font-mono" />
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={regenerate}>New code</Button>
        <Button variant="primary" disabled={!bridgeToken} onClick={copy}>
          {tokenCopied ? "Copied" : "Copy"}
        </Button>
      </div>
    </section>
  );
}
