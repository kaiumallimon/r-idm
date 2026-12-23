import type { Dispatch, SetStateAction } from "react";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { Modal } from "@/components/base/modal/modal";
import { Button } from "@/components/base/buttons/button";
import { CloseButton } from "@/components/base/buttons/close-button";
import { Input } from "@/components/base/input/input";
import { Textarea } from "@/components/base/textarea/textarea";
import { DialogFooter } from "@/components/download/dialog-footer";
import { parseBatch } from "@/urls";
import { checksumAlgoFor } from "@/lib/download";
import { RiDownloadLine, RiLinksLine } from "@remixicon/react";

interface AddDownloadModalProps {
  newOpen: boolean;
  setNewOpen: Dispatch<SetStateAction<boolean>>;
  url: string;
  setUrl: Dispatch<SetStateAction<string>>;
  batchMode: boolean;
  setBatchMode: Dispatch<SetStateAction<boolean>>;
  batchText: string;
  setBatchText: Dispatch<SetStateAction<string>>;
  expectedChecksum: string;
  setExpectedChecksum: Dispatch<SetStateAction<string>>;
  dir: string;
  segments: number;
  schedDate: string;
  setSchedDate: Dispatch<SetStateAction<string>>;
  schedTime: string;
  setSchedTime: Dispatch<SetStateAction<string>>;
  scheduleWhen: number;
  addDownload: () => Promise<void>;
  addUrls: (urls: string[], when?: number, autoNumber?: boolean) => Promise<{ added: number; skipped: number; renamed: number }>;
  showNotice: (msg: string) => void;
}

function FieldLabel({ children }: { children: string }) {
  return <span className="text-ridm-body text-ridm-muted">{children}</span>;
}

/** design.md s7 Add: 480 dialog, One / Many switch. */
export function AddDownloadModal({
  newOpen, setNewOpen, url, setUrl, batchMode, setBatchMode, batchText, setBatchText,
  expectedChecksum, setExpectedChecksum, dir, segments,
  schedDate, setSchedDate, schedTime, setSchedTime, scheduleWhen,
  addDownload, addUrls, showNotice,
}: AddDownloadModalProps) {
  const batch = parseBatch(batchText);
  const scheduled = scheduleWhen > Date.now();
  return (
    <Modal size="md" isOpen={newOpen} onOpenChange={setNewOpen}>
      {({ close }) => (
        <div className="flex flex-col gap-2.5">
          <div className="flex items-start justify-between gap-3">
            <h3 className="text-ridm-title">{batchMode ? "Add many links" : "Add download"}</h3>
            <CloseButton onClick={close} aria-label="Close" className="-mt-2 -me-2 shrink-0" />
          </div>
          <SegmentedControl aria-label="Download mode" selectedKeys={batchMode ? ["many"] : ["one"]}
            onSelectionChange={(keys) => setBatchMode([...keys].includes("many"))}>
            <SegmentedControlItem id="one">One</SegmentedControlItem>
            <SegmentedControlItem id="many">Many</SegmentedControlItem>
          </SegmentedControl>
          {batchMode ? (
            <div className="flex flex-col gap-1">
              <FieldLabel>Links</FieldLabel>
              <Textarea autoFocus value={batchText} onChange={setBatchText} aria-label="Links"
                placeholder={"https://example.com/part1.zip\nhttps://example.com/part2.zip"}
                rows={8} spellCheck="false" resize="none" className="[&_textarea]:h-[230px]" />
              <p className="text-ridm-body text-ridm-muted">
                {batch.urls.length} link{batch.urls.length === 1 ? "" : "s"} found · duplicates are skipped
                {batch.invalid ? ` · ${batch.invalid} invalid line${batch.invalid === 1 ? "" : "s"} skipped` : ""}
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-1">
                <FieldLabel>Link</FieldLabel>
                <Input autoFocus value={url} onChange={setUrl} aria-label="Link" leadingIcon={RiLinksLine}
                  onKeyDown={(e) => { if (e.key === "Enter" && url.trim()) { addDownload(); close(); } }}
                  placeholder="https://example.com/file.zip" />
              </div>
              <div className="flex flex-col gap-1">
                <FieldLabel>Save to</FieldLabel>
                <div className="flex min-h-11 items-center justify-between gap-3 rounded-[14px] bg-ridm-control px-3.5 py-2">
                  <span className="min-w-0 truncate text-ridm-body" title={dir}>{dir}</span>
                  <span className="shrink-0 text-ridm-body text-ridm-muted">{segments} connections</span>
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <FieldLabel>Checksum (optional)</FieldLabel>
                <Input value={expectedChecksum} onChange={setExpectedChecksum} aria-label="Checksum (optional)"
                  placeholder="SHA-256, SHA-1 or MD5" spellCheck="false" inputClassName="font-mono" />
                {expectedChecksum.trim() && !checksumAlgoFor(expectedChecksum) && (
                  <p className="text-ridm-body text-ridm-danger">Not a valid MD5 (32), SHA-1 (40) or SHA-256 (64) hex hash. It will be ignored.</p>
                )}
              </div>
            </>
          )}
          <div className="flex flex-col gap-1">
            <FieldLabel>Start at (optional)</FieldLabel>
            <div className="grid grid-cols-2 gap-2.5">
              <Input type="date" aria-label="Start date" value={schedDate} onChange={setSchedDate} />
              <Input type="time" aria-label="Start time" value={schedTime} onChange={setSchedTime} />
            </div>
            <p className="text-ridm-body text-ridm-muted">Empty time means start now.</p>
          </div>
          <DialogFooter onCancel={close}>
            <Button leadingIcon={RiDownloadLine} onClick={async () => {
              if (batchMode) {
                const { urls, invalid } = batch;
                const when = scheduleWhen;
                setBatchText(""); setSchedTime(""); close();
                const { added, skipped, renamed } = await addUrls(urls, when, true);
                showNotice(`Added ${added} download${added === 1 ? "" : "s"}${renamed ? `, renamed ${renamed} same-named` : ""}${skipped ? `, skipped ${skipped} duplicate${skipped === 1 ? "" : "s"}` : ""}${invalid ? `, ${invalid} invalid line${invalid === 1 ? "" : "s"}` : ""}.`);
              } else { addDownload(); close(); }
            }} disabled={batchMode ? !batch.urls.length : !url.trim()}>
              {batchMode
                ? scheduled ? `Schedule ${batch.urls.length} downloads` : `Add ${batch.urls.length} downloads`
                : scheduled ? "Schedule download" : "Add download"}
            </Button>
          </DialogFooter>
        </div>
      )}
    </Modal>
  );
}
