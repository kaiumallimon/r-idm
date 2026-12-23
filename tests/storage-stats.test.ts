import assert from "node:assert/strict";
import { computeStorageStats, dailySeries, storedBytes } from "../src/lib/storage-stats.ts";
import type { Download } from "../src/lib/download.ts";

let seq = 0;
function dl(partial: Partial<Download>): Download {
  seq += 1;
  return {
    id: `id-${seq}`,
    url: "https://example.com/file",
    filename: "file.bin",
    size: null,
    supportsRange: true,
    downloaded: 0,
    status: "completed",
    speed: 0,
    segments: [],
    lastTick: 0,
    lastBytes: 0,
    ...partial,
  };
}

const NOW = new Date(2026, 11, 23, 12, 0, 0).getTime();
const day = 86_400_000;

// Empty history: all zeros, categories present, growth zero-filled.
{
  const s = computeStorageStats([], "/dl", NOW);
  assert.equal(s.totalBytes, 0);
  assert.equal(s.fileCount, 0);
  assert.equal(s.categories.length, 7);
  assert.ok(s.categories.every((c) => c.bytes === 0 && c.percent === 0));
  assert.deepEqual(s.largest, []);
  assert.deepEqual(s.folders, []);
  assert.equal(s.growth["7d"].length, 7);
  assert.equal(s.growth["30d"].length, 30);
  assert.equal(s.growth.all.length, 1);
  assert.ok(s.growth["7d"].every((p) => p.bytes === 0));
}

// Categories, status split, partial/reclaimable, unknown size.
{
  const downloads = [
    dl({ filename: "movie.MKV", size: 1000, downloaded: 1000, completedAt: NOW }),
    dl({ filename: "song.mp3", size: 500, downloaded: 200, status: "paused" }),
    dl({ filename: "setup.exe", size: null, downloaded: 300, status: "downloading" }),
    dl({ filename: "notes.xyz", size: 100, downloaded: 40, status: "failed" }),
  ];
  const s = computeStorageStats(downloads, "/dl", NOW);
  assert.equal(s.completedBytes, 1000);
  assert.equal(s.partialBytes, 540);
  assert.equal(s.totalBytes, 1540);
  // Paused 200 + failed 40 reclaimable; active downloading 300 excluded.
  assert.equal(s.reclaimableBytes, 240);
  assert.equal(s.fileCount, 4);
  assert.equal(s.completedCount, 1);
  assert.equal(s.unknownSizeCount, 1);
  const byCat = Object.fromEntries(s.categories.map((c) => [c.category, c]));
  assert.equal(byCat.Video.bytes, 1000);
  assert.equal(byCat.Music.bytes, 200);
  assert.equal(byCat.Programs.bytes, 300);
  assert.equal(byCat.Others.bytes, 40);
  assert.ok(Math.abs(byCat.Video.percent - 1000 / 1540) < 1e-9);
  assert.equal(s.status.completed.count, 1);
  assert.equal(s.status.unfinished.count, 2);
  assert.equal(s.status.unfinished.bytes, 500);
  assert.equal(s.status.failed.bytes, 40);
}

// Largest sorted desc, capped at 10, zero-byte excluded.
{
  const downloads = Array.from({ length: 12 }, (_, i) =>
    dl({ filename: `f${i}.zip`, size: (i + 1) * 10, downloaded: (i + 1) * 10 }),
  );
  downloads.push(dl({ filename: "empty.zip", size: 0, downloaded: 0 }));
  const s = computeStorageStats(downloads, "/dl", NOW);
  assert.equal(s.largest.length, 10);
  assert.equal(s.largest[0].bytes, 120);
  assert.equal(s.largest[9].bytes, 30);
}

// Folders: category subfolder default, saveDir override, sorted desc.
{
  const downloads = [
    dl({ filename: "a.mp4", size: 100, downloaded: 100 }),
    dl({ filename: "b.mp4", size: 50, downloaded: 50 }),
    dl({ filename: "c.pdf", size: 400, downloaded: 400, saveDir: "/custom" }),
    dl({ filename: "d.bin", size: 10, downloaded: 10 }),
  ];
  const s = computeStorageStats(downloads, "/dl", NOW);
  assert.deepEqual(
    s.folders.map((f) => [f.path, f.bytes, f.count]),
    [["/custom", 400, 1], ["/dl/Video", 150, 2], ["/dl", 10, 1]],
  );
}

// Daily series: completedAt bucketing, zero fill, no completedAt excluded.
{
  const downloads = [
    dl({ filename: "a.zip", size: 100, downloaded: 100, completedAt: NOW }),
    dl({ filename: "b.zip", size: 50, downloaded: 50, completedAt: NOW - 2 * day }),
    dl({ filename: "c.zip", size: 999, downloaded: 999 }), // no completedAt
    dl({ filename: "d.zip", size: 70, downloaded: 70, completedAt: NOW - 40 * day }),
    dl({ filename: "e.zip", size: 5, downloaded: 5, status: "paused", completedAt: NOW }),
  ];
  const week = dailySeries(downloads, 7, NOW);
  assert.equal(week.length, 7);
  assert.equal(week[6].date, "2026-12-23");
  assert.equal(week[6].bytes, 100);
  assert.equal(week[4].bytes, 50);
  assert.equal(week.reduce((sum, p) => sum + p.bytes, 0), 150);
  const all = dailySeries(downloads, "all", NOW);
  assert.equal(all.length, 41);
  assert.equal(all[0].bytes, 70);
  assert.equal(all.reduce((sum, p) => sum + p.count, 0), 3);
}

// storedBytes: completed unknown size falls back to downloaded; negatives clamp.
{
  assert.equal(storedBytes(dl({ size: null, downloaded: 42 })), 42);
  assert.equal(storedBytes(dl({ size: 100, downloaded: 42 })), 100);
  assert.equal(storedBytes(dl({ status: "paused", downloaded: -5 })), 0);
}

console.log("storage-stats: all tests passed");
