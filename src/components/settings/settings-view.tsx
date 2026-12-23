import { useEffect, type Dispatch, type SetStateAction } from "react";
import { Button } from "@/components/base/buttons/button";
import { GeneralSettings, type GeneralSettingsProps } from "./general";
import { AppearanceSettings, type AppearanceSettingsProps } from "./appearance";
import { BrowserSettings, type BrowserSettingsProps } from "./browser";
import { cx } from "@/utils/cx";

export type SettingsPage = "General" | "Appearance" | "Browser";
const PAGES: SettingsPage[] = ["General", "Appearance", "Browser"];

export type SettingsViewProps = GeneralSettingsProps & AppearanceSettingsProps & BrowserSettingsProps & {
  page: SettingsPage;
  setPage: Dispatch<SetStateAction<SettingsPage>>;
  onDone: () => void;
};

/** design.md s7 Settings: full-window view, tabs, Done returns. Not a modal. */
export function SettingsView(props: SettingsViewProps) {
  const { page, setPage, onDone } = props;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onDone(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDone]);

  return (
    <div className="px-5 pb-5">
      <header className="sticky top-0 z-20 flex items-center gap-1.5 bg-ridm-ground pt-5 pb-4 select-none">
        <h1 className="flex-1 text-app-title">Settings</h1>
        <nav className="flex items-center gap-1.5" aria-label="Settings sections">
          {PAGES.map((name) => (
            <button key={name} type="button" aria-pressed={page === name} onClick={() => setPage(name)}
              className={cx(
                "h-11 shrink-0 cursor-default rounded-[22px] px-[18px] text-ridm-button whitespace-nowrap",
                "transition-colors duration-150 ease-out active:scale-[0.98]",
                "outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ridm-accent-text",
                page === name
                  ? "bg-ridm-panel text-ridm-panel-text"
                  : "bg-transparent text-ridm-muted hover:bg-ridm-ghost-hover hover:text-ridm-text",
              )}>
              {name}
            </button>
          ))}
        </nav>
        <Button variant="secondary-on-ground" onClick={onDone}>Done</Button>
      </header>
      {page === "General" && <GeneralSettings {...props} />}
      {page === "Appearance" && <AppearanceSettings {...props} />}
      {page === "Browser" && <BrowserSettings {...props} />}
    </div>
  );
}
