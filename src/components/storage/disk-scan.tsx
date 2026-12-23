import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { RiRefreshLine } from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { Modal } from "@/components/base/modal/modal";
import { DialogFooter } from "@/components/download/dialog-footer";
import { destDirOf, fmt, type Download } from "@/lib/download";
import { storedBytes } from "@/lib/storage-stats";

export interface DiskSpace {
  free_bytes: number;
  total_bytes: number;
}

interface FileState {
  exists: boolean;
  size: number;
}

interface ScanResult {
  actualBytes: number;
  recordedBytes: number;
  missing: Download[];
  scanned: number;
  completedTotal: number;
}

export interface DiskScanProps {
  downloads: Download[];
  baseDir: string;
  onDisk: (disk: DiskSpace | null) => void;
  onCleanMissing: (missing: Download[]) => Promise<void>;
}

const SCAN_CAP = 500;

/** Actual disk check: free space on the download drive, completed files
 *  verified against disk, missing entries listed for list-only cleanup. */
export function DiskScan({ downloads, baseDir, onDisk, onCleanMissing }: DiskScanProps) {
  const [disk, setDisk] = useState<DiskSpace | null>(null);
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState<Download[] | null>(null);
  const [busy, setBusy] = useState(false);
  const startedRef = useRef(false);
  const downloadsRef = useRef(downloads);
  downloadsRef.current = downloads;

  const runScan = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const completed = downloadsRef.current.filter((d) => d.status === "completed");
      const batch = completed.slice(0, SCAN_CAP);
      const [space, states] = await Promise.all([
        invoke<DiskSpace>("disk_space", { dir: baseDir }),
        invoke<FileState[]>("file_states", {
          paths: batch.map((d) => `${destDirOf(d, baseDir)}/${d.filename}`),
        }),
      ]);
      setDisk(space);
      onDisk(space);
      setScan({
        actualBytes: states.reduce((sum, s) => sum + (s.exists ? s.size : 0), 0),
        recordedBytes: batch.reduce((sum, d) => sum + storedBytes(d), 0),
        missing: batch.filter((_, i) => !states[i]?.exists),
        scanned: batch.length,
        completedTotal: completed.length,
      });
    } catch (e) {
      setError(`Could not scan the disk. ${String(e)}`);
      onDisk(null);
    } finally {
      setLoading(false);
    }
  }, [baseDir, onDisk]);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void runScan();
  }, [runScan]);

  const confirmClean = async () => {
    if (!confirming || busy) return;
    setBusy(true);
    try {
      await onCleanMissing(confirming);
      setConfirming(null);
      await runScan();
    } finally {
      setBusy(false);
    }
  };

  const rows = scan && disk ? [
    { label: "Free space", value: `${fmt(disk.free_bytes)} of ${fmt(disk.total_bytes)}` },
    { label: "Completed on disk", value: fmt(scan.actualBytes) },
    { label: "Recorded completed", value: fmt(scan.recordedBytes) },
    {
      label: "Missing files",
      value: `${scan.missing.length} of ${scan.scanned} scanned${scan.completedTotal > scan.scanned ? ` (${scan.completedTotal} completed, first ${SCAN_CAP} checked)` : ""}`,
    },
  ] : [];

  return (
    <section className="rounded-[22px] bg-ridm-surface p-[22px]">
      <div className="flex items-center gap-3">
        <h2 className="flex-1 text-ridm-section">Disk and files</h2>
        <Button variant="secondary" leadingIcon={RiRefreshLine} onClick={() => void runScan()} disabled={loading}>
          {loading ? "Scanning…" : "Rescan"}
        </Button>
      </div>

      {error ? (
        <p role="alert" className="mt-4 rounded-[14px] bg-ridm-danger-soft px-4 py-3 text-ridm-body text-ridm-danger">
          {error}
        </p>
      ) : loading && !scan ? (
        <p role="status" className="mt-4 text-ridm-body text-ridm-muted">Checking completed files on disk…</p>
      ) : scan && disk ? (
        <>
          <dl className="mt-4 grid grid-cols-1 gap-4 min-[560px]:grid-cols-2 lg:grid-cols-4">
            {rows.map((r) => (
              <div key={r.label} className="min-w-0">
                <dt className="text-ridm-body text-ridm-muted">{r.label}</dt>
                <dd className="ridm-tabular mt-0.5 truncate text-ridm-title" title={r.value}>{r.value}</dd>
              </div>
            ))}
          </dl>

          {scan.missing.length > 0 ? (
            <div className="mt-5">
              <p className="text-ridm-body font-semibold">
                {scan.missing.length} completed {scan.missing.length === 1 ? "file is" : "files are"} missing from disk
              </p>
              <ul className="mt-2 flex flex-col gap-1">
                {scan.missing.slice(0, 8).map((d) => (
                  <li key={d.id} className="truncate text-ridm-body text-ridm-muted" title={d.filename}>
                    {d.filename} · {fmt(storedBytes(d))}
                  </li>
                ))}
                {scan.missing.length > 8 && (
                  <li className="text-ridm-body text-ridm-muted">and {scan.missing.length - 8} more</li>
                )}
              </ul>
              <Button variant="danger" className="mt-4" onClick={() => setConfirming(scan.missing)}>
                Clean missing entries
              </Button>
            </div>
          ) : scan.completedTotal === 0 ? (
            <p className="mt-5 text-ridm-body text-ridm-muted">
              No completed downloads to check yet.
            </p>
          ) : (
            <p className="mt-5 text-ridm-body text-ridm-muted">
              All scanned completed files are present on disk.
            </p>
          )}
        </>
      ) : null}

      {confirming && (
        <Modal isOpen role="alertdialog" onOpenChange={(open) => { if (!open && !busy) setConfirming(null); }} aria-label="Clean missing entries">
          <h3 className="text-ridm-title mb-1">Clean missing entries?</h3>
          <p className="text-ridm-body text-ridm-muted mb-5">
            Remove {confirming.length} missing {confirming.length === 1 ? "entry" : "entries"} from the
            download list. No files are deleted; these files are already gone from disk.
          </p>
          <DialogFooter onCancel={() => { if (!busy) setConfirming(null); }}>
            <Button variant="danger" onClick={() => void confirmClean()} disabled={busy}>
              {busy ? "Cleaning…" : "Clean entries"}
            </Button>
          </DialogFooter>
        </Modal>
      )}
    </section>
  );
}
