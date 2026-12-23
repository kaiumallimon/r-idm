import type { ReactNode, Ref } from "react";
import { RiAddLine } from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";

export interface CommandBarProps {
  value: string;
  onValue: (value: string) => void;
  onSubmitUrl: (url: string) => void;
  onAdd: () => void;
  settingsTrigger: ReactNode;
  inputRef: Ref<HTMLInputElement>;
}

/** design.md s6: title, 48px pill input (radius 24), Add, Settings; gap 10. */
export function CommandBar({ value, onValue, onSubmitUrl, onAdd, settingsTrigger, inputRef }: CommandBarProps) {
  return (
    <header className="sticky top-0 z-20 flex items-center gap-2.5 bg-gradient-to-b from-ridm-ground via-ridm-ground/95 via-60% to-transparent px-5 pt-5 pb-14 -mb-10 select-none">
      <h1 className="me-2 shrink-0">
        <img src="/r-idm-glossy-transparent-light-bg.svg" alt="R-IDM" className="size-9 object-contain dark:hidden" />
        <img src="/r-idm-glossy-transparent.svg" alt="" aria-hidden className="hidden size-9 object-contain dark:block" />
      </h1>
      <Input
        ref={inputRef}
        size="capture"
        aria-label="Paste a link to download, or type to search"
        placeholder="Paste a link to download, or type to search…"
        value={value}
        onChange={onValue}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          const text = value.trim();
          if (/^https?:\/\/\S+$/i.test(text)) {
            e.preventDefault();
            onSubmitUrl(text);
          }
        }}
        fieldClassName="h-12 rounded-[24px] bg-ridm-surface px-5 hover:bg-ridm-surface"
        className="min-w-0 flex-1"
      />
      <Button variant="primary" leadingIcon={RiAddLine} onClick={onAdd} title="Add download (Ctrl+N)">
        Add download
      </Button>
      {settingsTrigger}
    </header>
  );
}
