import type { ReactNode } from "react";
import { cx } from "@/utils/cx";

export interface SettingCardProps {
  title: string;
  description?: string;
  value?: ReactNode;
  control?: ReactNode;
  panel?: boolean;
  className?: string;
}

/** design.md s6: surface radius 22 padding 18; value stepper-value
 * bottom-left, control bottom-right. Panel variant for speed limit. */
export function SettingCard({ title, description, value, control, panel, className }: SettingCardProps) {
  return (
    <section
      className={cx(
        "flex flex-col gap-2.5 rounded-[22px] p-[18px] select-none",
        panel ? "bg-ridm-panel text-ridm-panel-text" : "bg-ridm-surface text-ridm-text",
        className,
      )}
    >
      <div>
        <h3 className="text-ridm-section">{title}</h3>
        {description && (
          <p className={cx("text-ridm-body opacity-75", panel ? "text-ridm-panel-muted" : "text-ridm-muted")}>
            {description}
          </p>
        )}
      </div>
      {(value !== undefined || control) && (
        <div className="mt-auto flex items-end justify-between gap-4">
          <div className="text-stepper-value">{value}</div>
          {control}
        </div>
      )}
    </section>
  );
}
