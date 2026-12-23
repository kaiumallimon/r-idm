import { RiLinksLine } from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { urlLabel } from "@/urls";

export function ClipboardPrompt({ url, onDismiss, onAdd }: {
  url: string; onDismiss: () => void; onAdd: () => void;
}) {
  return (
    <div className="fixed bottom-5 left-1/2 z-50 w-[min(360px,calc(100vw-40px))] -translate-x-1/2 rounded-[18px] bg-ridm-panel text-ridm-panel-text px-[18px] py-3.5 animate-[ridm-toast-in_180ms_ease-out] motion-reduce:animate-[ridm-fade-in_180ms_ease-out]">
      <p className="text-item-title flex items-center gap-2">
        <RiLinksLine className="size-4 text-ridm-live" />Link copied
      </p>
      <p className="text-ridm-body text-ridm-panel-muted mt-1 truncate" title={url}>{urlLabel(url)}</p>
      <div className="flex justify-end gap-2 mt-3">
        <Button variant="panel" onClick={onDismiss}>Dismiss</Button>
        <Button variant="live" onClick={onAdd}>Add</Button>
      </div>
    </div>
  );
}
