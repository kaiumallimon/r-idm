/** design.md s7 Overlays: 3px dashed accent on drop-soft. */
export function DropOverlay() {
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-4 z-50 flex items-center justify-center rounded-[28px] border-[3px] border-dashed border-ridm-accent bg-ridm-drop-soft/80 select-none"
    >
      <p className="text-ridm-title text-ridm-text">Drop to download</p>
    </div>
  );
}
