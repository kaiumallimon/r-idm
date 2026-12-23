import { RiPauseLine } from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { speedParts } from "./meta";

export interface StatTotalProps {
  totalSpeed: number;
  downloading: number;
  waiting: number;
  onPauseAll?: () => void;
}

/** Total header for 2+ active, design.md s8. */
export function StatTotal({ totalSpeed, downloading, waiting, onPauseAll }: StatTotalProps) {
  const speed = speedParts(totalSpeed);
  return (
    <div className="flex items-end justify-between gap-4 select-none">
      <div>
        <p className="text-stat-total text-ridm-text">
          {speed.value}
          <span className="ms-1.5 text-sm font-normal tracking-normal text-ridm-muted">{speed.unit}</span>
        </p>
        <p className="text-ridm-body text-ridm-muted">
          {downloading} downloading{waiting > 0 ? ` · ${waiting} waiting` : ""}
        </p>
      </div>
      {onPauseAll && (
        <Button variant="secondary-on-ground" leadingIcon={RiPauseLine} onClick={onPauseAll}>
          Pause all
        </Button>
      )}
    </div>
  );
}
