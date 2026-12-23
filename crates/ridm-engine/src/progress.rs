//! Throttled progress reporting.
//!
//! Workers update cheap atomics per network chunk and call
//! `maybe_report`, which emits at most once per interval (250 ms).
//! The segment snapshot is computed only when an event is actually
//! emitted, from per-bucket counters maintained on piece completion,
//! never by scanning all pieces per chunk. `report_final` always
//! delivers the terminal state.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use crate::Progress;

pub const REPORT_INTERVAL: Duration = Duration::from_millis(250);

pub struct Reporter<F> {
    on_progress: Arc<F>,
    total: Option<u64>,
    last_emit: Mutex<Option<Instant>>,
    interval: Duration,
}

impl<F: Fn(Progress) + Send + Sync> Reporter<F> {
    pub fn new(on_progress: Arc<F>, total: Option<u64>) -> Self {
        Self::with_interval(on_progress, total, REPORT_INTERVAL)
    }

    pub fn with_interval(on_progress: Arc<F>, total: Option<u64>, interval: Duration) -> Self {
        Self { on_progress, total, last_emit: Mutex::new(None), interval }
    }

    /// Emit if the interval has elapsed. `build` runs only on emit,
    /// so per-chunk callers pay one mutex + clock check.
    pub fn maybe_report(&self, build: impl FnOnce() -> Progress) {
        let now = Instant::now();
        {
            let mut last = self.last_emit.lock().unwrap();
            if let Some(t) = *last {
                if now.duration_since(t) < self.interval {
                    return;
                }
            }
            *last = Some(now);
        }
        (self.on_progress)(build());
    }

    /// Always emit (completion, pause, error): the final state must
    /// reach the UI/CLI even inside the throttle window.
    pub fn report_final(&self, downloaded: u64, segments: Vec<(u64, u64)>) {
        *self.last_emit.lock().unwrap() = Some(Instant::now());
        (self.on_progress)(Progress { downloaded, total: self.total, segments });
    }
}

/// Per-bucket completed-byte counters for the UI segment strip.
/// Buckets split the file into `workers` equal ranges; a finished
/// piece adds its overlap to each bucket it spans (once per piece,
/// not per chunk).
pub struct BucketCounters {
    total: u64,
    workers: usize,
    done: Vec<AtomicU64>,
}

impl BucketCounters {
    pub fn new(total: u64, workers: usize) -> Self {
        Self {
            total,
            workers: workers.max(1),
            done: (0..workers.max(1)).map(|_| AtomicU64::new(0)).collect(),
        }
    }

    fn bucket_range(&self, b: usize) -> (u64, u64) {
        (
            self.total * b as u64 / self.workers as u64,
            self.total * (b as u64 + 1) / self.workers as u64,
        )
    }

    /// Record a completed byte range [start, end] inclusive.
    pub fn add_range(&self, start: u64, end: u64) {
        for b in 0..self.workers {
            let (bs, be) = self.bucket_range(b);
            let overlap = (end + 1).min(be).saturating_sub(start.max(bs));
            if overlap > 0 {
                self.done[b].fetch_add(overlap, Ordering::Relaxed);
            }
        }
    }

    pub fn snapshot(&self) -> Vec<(u64, u64)> {
        (0..self.workers)
            .map(|b| {
                let (bs, be) = self.bucket_range(b);
                (self.done[b].load(Ordering::Relaxed).min(be - bs), be - bs)
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;

    #[test]
    fn reporter_throttles_and_always_delivers_final() {
        let count = Arc::new(AtomicUsize::new(0));
        let last = Arc::new(AtomicU64::new(0));
        let (c, l) = (count.clone(), last.clone());
        let reporter = Reporter::with_interval(
            Arc::new(move |p: Progress| {
                c.fetch_add(1, Ordering::Relaxed);
                l.store(p.downloaded, Ordering::Relaxed);
            }),
            Some(1000),
            Duration::from_millis(250),
        );
        // A burst of per-chunk calls emits once.
        for i in 0..10_000u64 {
            reporter.maybe_report(|| Progress { downloaded: i, total: Some(1000), segments: Vec::new() });
        }
        assert_eq!(count.load(Ordering::Relaxed), 1);
        // Final state always goes through, even inside the window.
        reporter.report_final(1000, Vec::new());
        assert_eq!(count.load(Ordering::Relaxed), 2);
        assert_eq!(last.load(Ordering::Relaxed), 1000);
    }

    #[test]
    fn bucket_counters_track_overlaps() {
        let buckets = BucketCounters::new(1000, 4);
        buckets.add_range(0, 249);
        buckets.add_range(200, 499); // spans buckets 0 and 1
        let snap = buckets.snapshot();
        assert_eq!(snap[0], (250, 250)); // clamped at bucket length
        assert_eq!(snap[1], (250, 250));
        assert_eq!(snap[2], (0, 250));
    }
}
