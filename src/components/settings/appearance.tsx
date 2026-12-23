import type { Dispatch, SetStateAction } from "react";
import { RiCheckLine, RiComputerLine, RiMoonLine, RiSunLine } from "@remixicon/react";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { ACCENTS, type AccentName } from "@/lib/appearance";
import { cx } from "@/utils/cx";

export interface AppearanceSettingsProps {
  theme: string;
  setTheme: Dispatch<SetStateAction<string>>;
  accent: AccentName;
  setAccent: Dispatch<SetStateAction<AccentName>>;
}

/** design.md s3/s7 Preferences: theme segmented, accent swatches. */
export function AppearanceSettings({ theme, setTheme, accent, setAccent }: AppearanceSettingsProps) {
  return (
    <section className="flex flex-col gap-5 rounded-[24px] bg-ridm-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-ridm-title">Theme</h2>
          <p className="mt-1 text-ridm-body text-ridm-muted">Light, dark, or follow your system.</p>
        </div>
        <SegmentedControl aria-label="Theme" selectedKeys={new Set([theme])}
          onSelectionChange={(keys) => keys.size > 0 && setTheme([...keys][0] as string)}>
          <SegmentedControlItem id="system">
            <RiComputerLine className="me-1.5 inline size-4" aria-hidden />System
          </SegmentedControlItem>
          <SegmentedControlItem id="light">
            <RiSunLine className="me-1.5 inline size-4" aria-hidden />Light
          </SegmentedControlItem>
          <SegmentedControlItem id="dark">
            <RiMoonLine className="me-1.5 inline size-4" aria-hidden />Dark
          </SegmentedControlItem>
        </SegmentedControl>
      </div>
      <div>
        <h2 className="text-ridm-title">Accent color</h2>
        <p className="mt-1 text-ridm-body text-ridm-muted">
          Primary color for buttons and progress bars · {accent}
        </p>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Accent color">
          {ACCENTS.map((name) => {
            const selected = accent === name;
            return (
              <button key={name} type="button" title={name} aria-label={`Accent color: ${name}`}
                aria-pressed={selected} onClick={() => setAccent(name)}
                className={cx(
                  "flex size-11 shrink-0 cursor-default items-center justify-center rounded-full",
                  "transition-transform duration-150 ease-out active:scale-[0.98]",
                  "outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ridm-accent-text",
                  selected && "outline-2 outline-offset-2 outline-ridm-text",
                )}
                style={{
                  backgroundColor: `var(--ridm-swatch-${name.toLowerCase()})`,
                  color: `var(--ridm-swatch-${name.toLowerCase()}-on)`,
                }}>
                {selected && <RiCheckLine className="size-5" aria-hidden />}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
