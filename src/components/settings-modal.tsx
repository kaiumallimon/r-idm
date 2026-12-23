import type { Dispatch, ReactNode, SetStateAction } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { enable as enableAutostart, disable as disableAutostart, isEnabled as isAutostartEnabled } from "@tauri-apps/plugin-autostart";
import { Select, SelectItem } from "@/components/base/select/select";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { Modal, ModalTrigger } from "@/components/base/modal/modal";
import { Button } from "@/components/base/buttons/button";

import { RiSettings3Line, RiPaletteLine, RiFolderLine, RiSunLine, RiMoonLine, RiComputerLine } from "@remixicon/react";

interface SettingsModalProps {
  trigger: ReactNode;
  settingsPage: string;
  setSettingsPage: Dispatch<SetStateAction<string>>;
  segments: number;
  setSegments: Dispatch<SetStateAction<number>>;
  maxConcurrent: number;
  setMaxConcurrent: Dispatch<SetStateAction<number>>;
  speedLimit: number;
  setSpeedLimit: Dispatch<SetStateAction<number>>;
  clipDetect: boolean;
  setClipDetect: Dispatch<SetStateAction<boolean>>;
  autostart: boolean | null;
  setAutostart: Dispatch<SetStateAction<boolean | null>>;
  showNotice: (msg: string, kind?: "info" | "error") => void;
  bridgeToken: string;
  setBridgeToken: Dispatch<SetStateAction<string>>;
  tokenCopied: boolean;
  setTokenCopied: Dispatch<SetStateAction<boolean>>;
  theme: string;
  setTheme: Dispatch<SetStateAction<string>>;
  accents: Record<string, string>;
  accent: string;
  setAccent: Dispatch<SetStateAction<string>>;
  dir: string;
  setDir: Dispatch<SetStateAction<string>>;
}

export function SettingsModal({
  trigger,
  settingsPage, setSettingsPage, segments, setSegments, maxConcurrent, setMaxConcurrent,
  speedLimit, setSpeedLimit, clipDetect, setClipDetect, autostart, setAutostart,
  showNotice, bridgeToken, setBridgeToken, tokenCopied, setTokenCopied,
  theme, setTheme, accents, accent, setAccent, dir, setDir,
}: SettingsModalProps) {
  return (
          <ModalTrigger>
            {trigger}
            <Modal size="xl">
              {({ close }) => (
                <div className="flex h-[520px] max-h-[80vh] -mx-2">
                  <aside className="w-56 shrink-0 border-r border-zinc-200 dark:border-zinc-800 p-4 overflow-y-auto">
                    <p className="text-sm font-medium px-2 mb-3">Settings</p>
                    <nav className="space-y-1">
                      {[
                        { name: "General", Icon: RiSettings3Line },
                        { name: "Appearance", Icon: RiPaletteLine },
                        { name: "Downloads", Icon: RiFolderLine },
                      ].map(({ name, Icon }) => (
                        <button key={name} onClick={() => setSettingsPage(name)}
                          className={`w-full flex items-center gap-2.5 text-left text-sm px-3 py-2 rounded-lg ${settingsPage === name ? "bg-zinc-200 text-zinc-900 dark:bg-zinc-800 dark:text-white" : "text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-900 dark:hover:text-zinc-200"}`}>
                          <Icon className="size-4 shrink-0" />
                          {name}
                        </button>
                      ))}
                    </nav>
                  </aside>
                  <section className="flex-1 min-w-0 p-6 overflow-y-auto">
                    <div className="flex items-center justify-between mb-5">
                      <h3 className="text-lg font-semibold">{settingsPage}</h3>
                      <button onClick={close} aria-label="Close settings" className="size-7 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-500 hover:text-zinc-900 dark:hover:text-white flex items-center justify-center">×</button>
                    </div>
                    {settingsPage === "General" && (
                      <div className="space-y-3">
                        <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 flex items-center justify-between gap-4">
                          <div>
                            <p className="text-sm font-medium">Default segments</p>
                            <p className="text-xs text-zinc-500 mt-0.5">Parallel connections per download. More helps when a server throttles each connection.</p>
                          </div>
                          <Select size="sm" aria-label="Default segments" selectedKey={String(segments)} onSelectionChange={(key) => { setSegments(Number(key)); localStorage.setItem("ridm-segments", String(key)); }} className="w-[90px] shrink-0">
                            {[1, 2, 4, 8, 16, 32].map((n) => (
                              <SelectItem key={n} id={String(n)} textValue={String(n)}>{n}</SelectItem>
                            ))}
                          </Select>
                        </div>
                        <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 flex items-center justify-between gap-4">
                          <div>
                            <p className="text-sm font-medium">Max concurrent downloads</p>
                            <p className="text-xs text-zinc-500 mt-0.5">Extra downloads wait in queue until a slot frees.</p>
                          </div>
                          <Select size="sm" aria-label="Max concurrent downloads" selectedKey={String(maxConcurrent)} onSelectionChange={(key) => { setMaxConcurrent(Number(key)); localStorage.setItem("ridm-max-concurrent", String(key)); }} className="w-[90px] shrink-0">
                            {[1, 2, 3, 4, 5, 10].map((n) => (
                              <SelectItem key={n} id={String(n)} textValue={String(n)}>{n}</SelectItem>
                            ))}
                          </Select>
                        </div>
                        <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 flex items-center justify-between gap-4">
                          <div>
                            <p className="text-sm font-medium">Speed limit</p>
                            <p className="text-xs text-zinc-500 mt-0.5">Cap total download speed across all downloads.</p>
                          </div>
                          <Select size="sm" aria-label="Speed limit" selectedKey={String(speedLimit)} onSelectionChange={(key) => { setSpeedLimit(Number(key)); localStorage.setItem("ridm-speed-limit", String(key)); }} className="w-[130px] shrink-0">
                            {[[0, "Unlimited"], [512, "512 KB/s"], [1024, "1 MB/s"], [2048, "2 MB/s"], [5120, "5 MB/s"], [10240, "10 MB/s"]].map(([n, label]) => (
                              <SelectItem key={n} id={String(n)} textValue={String(label)}>{label}</SelectItem>
                            ))}
                          </Select>
                        </div>
                        <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 flex items-center justify-between gap-4">
                          <div>
                            <p className="text-sm font-medium">Detect download links in clipboard</p>
                            <p className="text-xs text-zinc-500 mt-0.5">When R-IDM gains focus and the clipboard holds a new link, offer to add it. Never adds automatically.</p>
                          </div>
                          <button role="switch" aria-checked={clipDetect} aria-label="Detect download links in clipboard"
                            onClick={() => { const v = !clipDetect; setClipDetect(v); localStorage.setItem("ridm-clipboard-detect", v ? "1" : "0"); }}
                            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${clipDetect ? "bg-[var(--ridm-accent)]" : "bg-zinc-300 dark:bg-zinc-700"}`}>
                            <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${clipDetect ? "left-[22px]" : "left-0.5"}`} />
                          </button>
                        </div>
                        <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 flex items-center justify-between gap-4">
                          <div>
                            <p className="text-sm font-medium">Start R-IDM when system starts</p>
                            <p className="text-xs text-zinc-500 mt-0.5">Launch in the tray at login so scheduled downloads and browser capture are ready.</p>
                          </div>
                          <button role="switch" aria-checked={!!autostart} aria-label="Start R-IDM when system starts" disabled={autostart === null}
                            onClick={async () => {
                              const v = !autostart;
                              try {
                                if (v) await enableAutostart(); else await disableAutostart();
                                setAutostart(await isAutostartEnabled());
                              } catch (e) { showNotice(`Could not ${v ? "enable" : "disable"} start on boot. ${String(e)}`, "error"); }
                            }}
                            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${autostart ? "bg-[var(--ridm-accent)]" : "bg-zinc-300 dark:bg-zinc-700"}`}>
                            <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${autostart ? "left-[22px]" : "left-0.5"}`} />
                          </button>
                        </div>
                        <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4">
                          <p className="text-sm font-medium">Extension pairing code</p>
                          <p className="text-xs text-zinc-500 mt-0.5">Paste this into the R-IDM Chrome extension popup so it can send downloads to the app. Regenerating disconnects paired extensions until they get the new code.</p>
                          <div className="flex items-center gap-2 mt-3">
                            <input type="text" readOnly value={bridgeToken.length > 8 ? bridgeToken.slice(0, 4) + "••••••••" + bridgeToken.slice(-4) : bridgeToken ? "••••••••" : ""} autoComplete="off" spellCheck="false" aria-label="Extension pairing code" className="flex-1 min-w-0 bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono outline-none" />
                            <Button variant="secondary" onClick={() => { navigator.clipboard.writeText(bridgeToken); setTokenCopied(true); setTimeout(() => setTokenCopied(false), 1500); }}>{tokenCopied ? "Copied" : "Copy"}</Button>
                            <Button variant="secondary" onClick={async () => setBridgeToken(await invoke<string>("regenerate_bridge_token"))}>Regenerate</Button>
                          </div>
                        </div>
                        <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4">
                          <div className="flex items-center gap-3 mb-2"><img src="/r-idm-relay-light.svg" alt="R-IDM" className="size-9 rounded-[10px] dark:hidden" /><img src="/r-idm-relay-dark.svg" alt="R-IDM" className="size-9 rounded-[10px] hidden dark:block" /><p className="text-sm font-medium">About R-IDM</p></div>
                          <p className="text-xs text-zinc-500 mt-0.5">Rust-powered Internet Download Manager. Segmented, resumable downloads for Windows and Linux.</p>
                        </div>
                      </div>
                    )}
                    {settingsPage === "Appearance" && (
                      <>
                      <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 flex items-center justify-between gap-4">
                        <div>
                          <p className="text-sm font-medium">Theme</p>
                          <p className="text-xs text-zinc-500 mt-0.5">Light, dark, or follow your system.</p>
                        </div>
                        <SegmentedControl selectedKeys={new Set([theme])} onSelectionChange={(keys) => keys.size > 0 && setTheme([...keys][0] as string)} aria-label="Theme">
                          <SegmentedControlItem id="light"><RiSunLine className="size-4 mr-1.5 inline" />Light</SegmentedControlItem>
                          <SegmentedControlItem id="dark"><RiMoonLine className="size-4 mr-1.5 inline" />Dark</SegmentedControlItem>
                          <SegmentedControlItem id="system"><RiComputerLine className="size-4 mr-1.5 inline" />System</SegmentedControlItem>
                        </SegmentedControl>
                      </div>
                      <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 mt-3">
                        <p className="text-sm font-medium">Accent color</p>
                        <p className="text-xs text-zinc-500 mt-0.5 mb-3">Primary color for buttons and progress bars.</p>
                        <div className="flex gap-2">
                          {Object.entries(accents).map(([name, hex]) => (
                            <button key={name} title={name} onClick={() => setAccent(name)} className={`size-8 rounded-full border-2 ${accent === name ? "border-zinc-900 dark:border-white scale-110" : "border-transparent"}`} style={{ backgroundColor: hex }} />
                          ))}
                        </div>
                      </div>
                      </>
                    )}
                    {settingsPage === "Downloads" && (
                      <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <p className="text-sm font-medium">Download folder</p>
                          <p className="text-xs text-zinc-500 mt-0.5 break-all">{dir}</p>
                        </div>
                        <Button variant="secondary" onClick={async () => {
                          const picked = await openDialog({ directory: true, defaultPath: dir });
                          if (typeof picked === "string") { setDir(picked); localStorage.setItem("ridm-dir", picked); }
                        }}>Choose folder</Button>
                      </div>
                    )}
                  </section>
                </div>
              )}
            </Modal>
          </ModalTrigger>
  );
}
