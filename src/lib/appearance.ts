/** Accent choices (design.md s3). Cobalt is the default. */
export const ACCENTS = ["Cobalt", "Emerald", "Violet", "Rose", "Amber", "Cyan"] as const;
export type AccentName = (typeof ACCENTS)[number];

/**
 * Migrate a stored `ridm-accent` value to a current accent name.
 * Old values were capitalised names (Emerald default, Blue, Violet, Rose,
 * Amber, Cyan). Explicit choices are preserved, Blue becomes Cobalt, and a
 * missing or unknown value becomes Cobalt. Note: the old hook persisted
 * its Emerald default on first run, so a stored Emerald cannot be told
 * apart from an explicit Emerald choice and is preserved as Emerald.
 */
export function migrateAccent(stored: string | null | undefined): AccentName {
  switch (stored?.trim().toLowerCase()) {
    case "emerald": return "Emerald";
    case "violet": return "Violet";
    case "rose": return "Rose";
    case "amber": return "Amber";
    case "cyan": return "Cyan";
    case "cobalt":
    case "blue":
    default: return "Cobalt";
  }
}

/**
 * Apply the stored theme + accent to <html> before first paint, shared by
 * the main and capture windows so both read the same appearance. The
 * accent is wired through the data-accent attribute (theme.css), never an
 * inline --ridm-accent property.
 */
export function applyStoredAppearance() {
  const theme = localStorage.getItem("ridm-theme") ?? "dark";
  const dark = theme === "dark"
    || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  const accent = migrateAccent(localStorage.getItem("ridm-accent"));
  document.documentElement.dataset.accent = accent;
  document.documentElement.style.removeProperty("--ridm-accent");
  localStorage.setItem("ridm-accent", accent);
}
