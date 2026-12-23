import type { Dispatch, SetStateAction } from "react";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { Modal } from "@/components/base/modal/modal";
import { Button } from "@/components/base/buttons/button";
import { CloseButton } from "@/components/base/buttons/close-button";
import { Input } from "@/components/base/input/input";
import { Textarea } from "@/components/base/textarea/textarea";
import { parseBatch } from "@/urls";
import { checksumAlgoFor } from "@/lib/download";
import { RiDownloadLine, RiFolderLine, RiLinksLine, RiTimeLine } from "@remixicon/react";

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

export function AddDownloadModal({
  newOpen, setNewOpen, url, setUrl, batchMode, setBatchMode, batchText, setBatchText,
  expectedChecksum, setExpectedChecksum, dir, segments,
  schedDate, setSchedDate, schedTime, setSchedTime, scheduleWhen,
  addDownload, addUrls, showNotice,
}: AddDownloadModalProps) {
  return (
          <Modal size="md" isOpen={newOpen} onOpenChange={setNewOpen}>
              {({ close }) => (
                <div>
                  <div className="flex items-start justify-between pb-4">
                    <div className="flex items-center gap-3">
                      <img src="/r-idm-relay-light.svg" alt="R-IDM" className="size-11 rounded-xl dark:hidden" /><img src="/r-idm-relay-dark.svg" alt="R-IDM" className="size-11 rounded-xl hidden dark:block" />
                      <div>
                        <h3 className="text-ridm-title">New download</h3>
                        <p className="text-xs text-zinc-500 mt-0.5">Segmented, resumable, fast.</p>
                      </div>
                    </div>
                    <CloseButton onClick={close} aria-label="Close" />
                  </div>
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-ridm-body font-semibold text-ridm-muted">{batchMode ? "Download URLs" : "Download URL"}</span>
                      <SegmentedControl aria-label="Download mode" selectedKeys={batchMode ? ["batch"] : ["single"]} onSelectionChange={(keys) => setBatchMode([...keys].includes("batch"))}>
                        <SegmentedControlItem id="single">Single</SegmentedControlItem>
                        <SegmentedControlItem id="batch">Batch</SegmentedControlItem>
                      </SegmentedControl>
                    </div>
                    {batchMode ? (
                      <>
                        <Textarea autoFocus value={batchText} onChange={setBatchText} aria-label="Download URLs"
                          placeholder={"https://example.com/a.zip\nhttps://example.com/b.zip"} rows={6} spellCheck="false" resize="none" className="mt-2" />
                        <p className="text-xs text-zinc-500 mt-1.5">One link per line. {parseBatch(batchText).urls.length} valid{parseBatch(batchText).invalid ? `, ${parseBatch(batchText).invalid} invalid line${parseBatch(batchText).invalid === 1 ? "" : "s"} will be skipped` : ""}. Duplicates already in the list are skipped.</p>
                      </>
                    ) : (
                      <Input autoFocus value={url} onChange={setUrl} aria-label="Download URL" leadingIcon={RiLinksLine}
                        onKeyDown={(e) => { if (e.key === "Enter" && url.trim()) { addDownload(); close(); } }}
                        placeholder="https://example.com/file.zip" className="mt-2" />
                    )}
                    {!batchMode && (
                      <div className="mt-3">
                        <span className="text-ridm-body font-semibold text-ridm-muted">Expected checksum (optional)</span>
                        <Input value={expectedChecksum} onChange={setExpectedChecksum} aria-label="Expected checksum"
                          placeholder="SHA-256, SHA-1 or MD5 hash, verified automatically on completion" spellCheck="false"
                          className="mt-2" inputClassName="font-mono" />
                        {expectedChecksum.trim() && !checksumAlgoFor(expectedChecksum) && <p className="text-xs text-red-500 mt-1.5">Not a valid MD5 (32), SHA-1 (40) or SHA-256 (64) hex hash, it will be ignored.</p>}
                      </div>
                    )}
                    <div className="mt-4 grid grid-cols-2 gap-3">
                      <div className="bg-ridm-control rounded-[14px] px-3.5 py-3 min-w-0">
                        <p className="text-[11px] font-medium text-zinc-500 flex items-center gap-1.5"><RiFolderLine className="size-3.5" />Saving to</p>
                        <p className="text-xs font-medium mt-1 truncate" title={dir}>{dir}</p>
                      </div>
                      <div className="bg-ridm-control rounded-[14px] px-3.5 py-3">
                        <p className="text-[11px] font-medium text-zinc-500 flex items-center gap-1.5"><RiDownloadLine className="size-3.5" />Segments</p>
                        <p className="text-xs font-medium mt-1">{segments} parallel connections</p>
                      </div>
                    </div>
                  </div>
                  <div className="pt-4">
                    <span className="text-ridm-body font-semibold text-ridm-muted flex items-center gap-1.5"><RiTimeLine className="size-4" />Schedule for later (optional)</span>
                    <div className="mt-2 grid grid-cols-2 gap-3">
                      <Input type="date" aria-label="Schedule date" value={schedDate} onChange={setSchedDate} />
                      <Input type="time" aria-label="Schedule time" value={schedTime} onChange={setSchedTime} />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2 pt-5">
                    <Button variant="secondary" onClick={close}>Cancel</Button>
                    <Button leadingIcon={RiDownloadLine} onClick={async () => {
                      if (batchMode) {
                        const { urls, invalid } = parseBatch(batchText);
                        const when = scheduleWhen;
                        setBatchText(""); setSchedTime(""); close();
                        const { added, skipped, renamed } = await addUrls(urls, when, true);
                        showNotice(`Added ${added} download${added === 1 ? "" : "s"}${renamed ? `, renamed ${renamed} same-named` : ""}${skipped ? `, skipped ${skipped} duplicate${skipped === 1 ? "" : "s"}` : ""}${invalid ? `, ${invalid} invalid line${invalid === 1 ? "" : "s"}` : ""}.`);
                      } else { addDownload(); close(); }
                    }} disabled={batchMode ? !parseBatch(batchText).urls.length : !url.trim()}>{batchMode ? (scheduleWhen > Date.now() ? `Schedule ${parseBatch(batchText).urls.length} downloads` : `Add ${parseBatch(batchText).urls.length} downloads`) : scheduleWhen > Date.now() ? "Schedule download" : "Add download"}</Button>
                  </div>
                </div>
              )}
          </Modal>
  );
}
