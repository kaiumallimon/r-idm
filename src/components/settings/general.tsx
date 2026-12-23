import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  enable as enableAutostart,
  disable as disableAutostart,
  isEnabled as isAutostartEnabled,
} from "@tauri-apps/plugin-autostart";
import { RiFolderOpenLine } from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { Select, SelectItem } from "@/components/base/select/select";
import { Switch } from "@/components/base/switch/switch";
import { SettingCard } from "@/components/download/setting-card";

export interface GeneralSettingsProps {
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
  dir: string;
  setDir: Dispatch<SetStateAction<string>>;
  showNotice: (msg: string, kind?: "info" | "error") => void;
}

const CONNECTION_VALUES = [1, 2, 4, 8, 16, 32];
const CONCURRENT_VALUES = [1, 2, 3, 4, 5, 10];
const SPEED_OPTIONS: [number, string][] = [
  [0, "Off"], [512, "512 KB/s"], [1024, "1 MB/s"],
  [2048, "2 MB/s"], [5120, "5 MB/s"], [10240, "10 MB/s"],
];

/** design.md s6: two 44px circles walking a fixed list of values. */
function Stepper({ label, values, value, onChange }: {
  label: string;
  values: number[];
  value: number;
  onChange: (next: number) => void;
}) {
  const below = [...values].reverse().find((v) => v < value);
  const above = values.find((v) => v > value);
  const circle = "size-11 shrink-0 rounded-full px-0 text-item-title";
  return (
    <span className="flex gap-2">
      <Button variant="secondary" className={circle} disabled={below === undefined}
        aria-label={`Decrease ${label}`} onClick={() => below !== undefined && onChange(below)}>
        −
      </Button>
      <Button variant="secondary" className={circle} disabled={above === undefined}
        aria-label={`Increase ${label}`} onClick={() => above !== undefined && onChange(above)}>
        +
      </Button>
    </span>
  );
}

/** design.md s7 Settings/Preferences: 2x2 cards, Downloads below, About last. */
export function GeneralSettings({
  segments, setSegments, maxConcurrent, setMaxConcurrent,
  speedLimit, setSpeedLimit, clipDetect, setClipDetect,
  autostart, setAutostart, dir, setDir, showNotice,
}: GeneralSettingsProps) {
  const [version, setVersion] = useState("");
  useEffect(() => { getVersion().then(setVersion).catch(() => {}); }, []);
  const speedLabel = SPEED_OPTIONS.find(([n]) => n === speedLimit)?.[1] ?? `${speedLimit} KB/s`;

  const toggleAutostart = async () => {
    const next = !autostart;
    try {
      if (next) await enableAutostart(); else await disableAutostart();
      setAutostart(await isAutostartEnabled());
    } catch (e) {
      showNotice(`Could not ${next ? "enable" : "disable"} start on boot. ${String(e)}`, "error");
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3">
        <SettingCard title="Connections per download" description="More helps on throttled servers"
          value={segments}
          control={<Stepper label="connections per download" values={CONNECTION_VALUES} value={segments}
            onChange={(n) => { setSegments(n); localStorage.setItem("ridm-segments", String(n)); }} />} />
        <SettingCard title="Downloads at once" description="Others wait in the queue"
          value={maxConcurrent}
          control={<Stepper label="downloads at once" values={CONCURRENT_VALUES} value={maxConcurrent}
            onChange={(n) => { setMaxConcurrent(n); localStorage.setItem("ridm-max-concurrent", String(n)); }} />} />
        <SettingCard panel title="Speed limit" description="Shared by all downloads"
          value={speedLabel}
          control={(
            <Select aria-label="Speed limit" selectedKey={String(speedLimit)}
              renderValue={() => "Set limit"}
              triggerClassName="bg-ridm-live text-ridm-live-text hover:bg-ridm-live-hover focus-visible:outline-ridm-live [&_svg]:text-ridm-live-text"
              className="w-[130px] shrink-0"
              onSelectionChange={(key) => { setSpeedLimit(Number(key)); localStorage.setItem("ridm-speed-limit", String(key)); }}>
              {SPEED_OPTIONS.map(([n, label]) => (
                <SelectItem key={n} id={String(n)} textValue={label}>{label}</SelectItem>
              ))}
            </Select>
          )} />
        <SettingCard title="Start on boot" description="Keeps schedules on time"
          value={autostart === null ? "…" : autostart ? "On" : "Off"}
          control={(
            <Button variant="secondary" disabled={autostart === null} aria-pressed={!!autostart}
              onClick={toggleAutostart}>
              {autostart ? "Turn off" : "Turn on"}
            </Button>
          )} />
      </div>

      <section className="flex flex-col gap-4 rounded-[24px] bg-ridm-surface p-5">
        <h2 className="text-ridm-title">Downloads</h2>
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-ridm-body text-ridm-muted">Download folder</p>
            <p className="mt-1 text-item-title break-all select-text">{dir}</p>
          </div>
          <Button variant="primary" leadingIcon={RiFolderOpenLine} className="shrink-0" onClick={async () => {
            const picked = await openDialog({ directory: true, defaultPath: dir });
            if (typeof picked === "string") { setDir(picked); localStorage.setItem("ridm-dir", picked); }
          }}>
            Choose folder
          </Button>
        </div>
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-item-title">Detect copied links</p>
            <p className="mt-1 text-ridm-body text-ridm-muted">
              When R-IDM gains focus and the clipboard holds a new link, offer to add it. Never adds automatically.
            </p>
          </div>
          <Switch aria-label="Detect copied links" isSelected={clipDetect} className="shrink-0"
            onChange={(v) => { setClipDetect(v); localStorage.setItem("ridm-clipboard-detect", v ? "1" : "0"); }} />
        </div>
      </section>

      <section className="rounded-[24px] bg-ridm-surface p-5">
        <div className="flex items-center gap-3">
          <img src="/r-idm-glossy-transparent-light-bg.svg" alt="R-IDM" className="size-9 object-contain dark:hidden" />
          <img src="/r-idm-glossy-transparent.svg" alt="R-IDM" className="hidden size-9 object-contain dark:block" />
          <div>
            <h2 className="text-ridm-title">About R-IDM</h2>
            {version && <p className="text-ridm-body text-ridm-muted">Version {version}</p>}
          </div>
        </div>
        <p className="mt-3 text-ridm-body text-ridm-muted">
          Rust-powered Internet Download Manager. Segmented, resumable downloads for Windows and Linux.
        </p>
      </section>
    </div>
  );
}
