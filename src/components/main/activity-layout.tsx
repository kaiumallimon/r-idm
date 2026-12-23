import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { Download } from "@/lib/download";
import {
  DownloadLane, DownloadRow, HeroDownload, ProgressRow, StatTotal,
} from "@/components/download";

export interface ActivityLayoutProps {
  downloads: Download[];
  segments: number;
  onPrimary: (d: Download) => void;
  onPause: (d: Download) => void;
  onCancel: (d: Download) => void;
  onPauseAll: () => void;
  onMenu: (d: Download, e: MouseEvent) => void;
  onTopIds: (ids: string[]) => void;
  selectedId?: string | null;
  onSelect?: (d: Download) => void;
}

/**
 * Activity layouts (design.md s8): 1 hero, 2-3 lanes, 4+ progress rows.
 * A finished item keeps its place for 4s showing Open; layout changes are
 * held while the pointer is over the top area. Lane order is start order.
 */
export function ActivityLayout({
  downloads, segments, onPrimary, onPause, onCancel, onPauseAll, onMenu, onTopIds, selectedId, onSelect,
}: ActivityLayoutProps) {
  const active = useMemo(
    () => downloads.filter((d) => d.status === "downloading")
      .sort((a, b) => a.lastTick - b.lastTick),
    [downloads],
  );
  const activeIds = active.map((d) => d.id);
  const activeKey = activeIds.join(",");
  const [renderedIds, setRenderedIds] = useState<string[]>(activeIds);
  const [hovered, setHovered] = useState(false);
  const hoveredRef = useRef(false);
  const prevActiveRef = useRef<string[]>(activeIds);
  const holdUntilRef = useRef<Map<string, number>>(new Map());
  const [, setTick] = useState(0);
  const reduceMotion = useReducedMotion();

  // Record finished items for the 4s hold.
  useEffect(() => {
    const prev = prevActiveRef.current;
    for (const id of prev) {
      if (!activeIds.includes(id)) {
        const now = downloads.find((d) => d.id === id);
        if (now?.status === "completed") holdUntilRef.current.set(id, Date.now() + 4000);
      }
    }
    prevActiveRef.current = activeIds;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey]);

  const desiredIds = useMemo(() => {
    const now = Date.now();
    const held = renderedIds.filter((id) =>
      !activeIds.includes(id) && (holdUntilRef.current.get(id) ?? 0) > now
      && downloads.some((d) => d.id === id && d.status === "completed"));
    // Held items keep their slot; new active items append in start order.
    const merged = renderedIds.filter((id) => activeIds.includes(id) || held.includes(id));
    for (const id of activeIds) if (!merged.includes(id)) merged.push(id);
    return merged;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey, downloads]);
  const desiredKey = desiredIds.join(",");

  useEffect(() => {
    if (!hoveredRef.current) setRenderedIds(desiredIds);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desiredKey]);

  // Re-check when a hold expires.
  useEffect(() => {
    const expiries = [...holdUntilRef.current.values()].filter((t) => t > Date.now());
    if (!expiries.length) return;
    const timer = setTimeout(() => setTick((n) => n + 1), Math.min(...expiries) - Date.now() + 30);
    return () => clearTimeout(timer);
  }, [desiredKey, downloads]);

  const waitingIds = downloads.filter((d) => d.status === "queued").map((d) => d.id);
  const shownIds = renderedIds.length <= 3 ? [...renderedIds, ...waitingIds] : renderedIds;
  const shownKey = shownIds.join(",");
  useEffect(() => { onTopIds(shownIds); /* eslint-disable-next-line */ }, [shownKey, onTopIds]);

  const top = renderedIds
    .map((id) => downloads.find((d) => d.id === id))
    .filter((d): d is Download => !!d);
  const waiting = downloads.filter((d) => d.status === "queued");
  if (!top.length) return null;

  const totalSpeed = active.reduce((sum, d) => sum + d.speed, 0);
  const setHover = (v: boolean) => {
    hoveredRef.current = v;
    setHovered(v);
    if (!v) setRenderedIds(desiredIds);
  };

  const layoutTransition = reduceMotion
    ? { duration: 0.18 }
    : { duration: 0.22, ease: [0.2, 0, 0, 1] as const };
  const itemMotion = {
    layout: !reduceMotion,
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    exit: { opacity: 0 },
    transition: layoutTransition,
  };
  return (
    <motion.section
      layout={!reduceMotion}
      transition={layoutTransition}
      aria-label="Active downloads"
      className="flex flex-col gap-4"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      data-hovered={hovered || undefined}
    >
      {top.length === 1 ? (
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div key={top[0].id} {...itemMotion}>
            <HeroDownload
              download={top[0]}
              connections={segments}
              onPause={top[0].status === "downloading" ? onPause : undefined}
              onCancel={top[0].status === "downloading" ? onCancel : undefined}
              onPrimary={top[0].status !== "downloading" ? onPrimary : undefined}
              onContextMenu={onMenu}
              selected={selectedId === top[0].id}
              onSelect={onSelect}
            />
          </motion.div>
        </AnimatePresence>
      ) : (
        <>
          <StatTotal
            totalSpeed={totalSpeed}
            downloading={active.length}
            waiting={waiting.length}
            onPauseAll={active.length || waiting.length ? onPauseAll : undefined}
          />
          {top.length <= 3 ? (
            <div className={`grid items-stretch gap-3 ${top.length === 2 ? "grid-cols-2" : "grid-cols-3 max-[900px]:grid-cols-2"}`}>
              <AnimatePresence mode="popLayout" initial={false}>
              {top.map((d) => (
                <motion.div key={d.id} {...itemMotion} className="h-full min-w-0">
                <DownloadLane
                  download={d} connections={segments}
                  onPause={d.status === "downloading" ? onPause : undefined}
                  onCancel={d.status === "downloading" ? onCancel : undefined}
                  onPrimary={d.status !== "downloading" ? onPrimary : undefined}
                  onContextMenu={onMenu}
                  selected={selectedId === d.id}
                  onSelect={onSelect}
                />
                </motion.div>
              ))}
              </AnimatePresence>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <AnimatePresence mode="popLayout" initial={false}>
              {top.map((d) => (
                <motion.div key={d.id} {...itemMotion}>
                <ProgressRow
                  download={d}
                  onPause={d.status === "downloading" ? onPause : undefined}
                  onPrimary={d.status !== "downloading" ? onPrimary : undefined}
                  onContextMenu={onMenu}
                  selected={selectedId === d.id}
                  onSelect={onSelect}
                />
                </motion.div>
              ))}
              </AnimatePresence>
            </div>
          )}
        </>
      )}
      {top.length <= 3 && waiting.length > 0 && (
        <div className="flex flex-col gap-2">
          <h2 className="text-ridm-section text-ridm-text">Up next</h2>
          {waiting.map((d) => (
            <DownloadRow key={d.id} download={d} onPrimary={onPrimary} onMenu={onMenu} onContextMenu={onMenu} selected={selectedId === d.id} onSelect={onSelect} />
          ))}
        </div>
      )}
    </motion.section>
  );
}
