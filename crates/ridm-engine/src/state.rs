//! Single resume-state writer.
//!
//! Previously every worker wrote the same `.tmp` path concurrently
//! and ignored errors. Now one task owns persistence: workers only
//! mark dirty, the writer batches to at most one save per second,
//! syncs the data file first (so persisted pieces are really on
//! disk), then writes a unique temp file and renames it over the
//! state file. Errors surface on `flush()`.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};
use tokio::sync::{mpsc, oneshot};

use crate::writer::PositionalWriter;

static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

pub fn write_state_atomic(state_path: &Path, json: &str) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let tmp = state_path.with_extension(format!(
        "tmp-{}-{}",
        std::process::id(),
        TMP_COUNTER.fetch_add(1, Ordering::Relaxed)
    ));
    std::fs::write(&tmp, json)?;
    std::fs::rename(&tmp, state_path)?;
    Ok(())
}

enum Msg {
    Dirty,
    Flush(oneshot::Sender<Result<(), String>>),
}

#[derive(Clone)]
pub struct StateWriter {
    tx: mpsc::Sender<Msg>,
}

impl StateWriter {
    /// `snapshot` builds the state JSON at save time (latest pieces).
    pub fn spawn<F>(state_path: PathBuf, writer: PositionalWriter, snapshot: F) -> Self
    where
        F: Fn() -> String + Send + Sync + 'static,
    {
        let (tx, mut rx) = mpsc::channel::<Msg>(64);
        tokio::spawn(async move {
            let mut dirty = false;
            let mut last_save = Instant::now() - Duration::from_secs(2);
            let mut last_error: Option<String> = None;
            loop {
                let wait = Duration::from_millis(250);
                match tokio::time::timeout(wait, rx.recv()).await {
                    Ok(Some(Msg::Dirty)) => dirty = true,
                    Ok(Some(Msg::Flush(reply))) => {
                        if dirty {
                            last_error = save(&state_path, &writer, &snapshot).await.err();
                            dirty = false;
                            last_save = Instant::now();
                        }
                        let _ = reply.send(match &last_error {
                            Some(e) => Err(e.clone()),
                            None => Ok(()),
                        });
                    }
                    Ok(None) => {
                        if dirty {
                            let _ = save(&state_path, &writer, &snapshot).await;
                        }
                        return;
                    }
                    Err(_) => {}
                }
                if dirty && last_save.elapsed() >= Duration::from_secs(1) {
                    last_error = save(&state_path, &writer, &snapshot).await.err();
                    dirty = false;
                    last_save = Instant::now();
                }
            }
        });
        Self { tx }
    }

    pub fn mark_dirty(&self) {
        let _ = self.tx.try_send(Msg::Dirty);
    }

    pub async fn flush(&self) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let (reply, wait) = oneshot::channel();
        self.tx.send(Msg::Flush(reply)).await.map_err(|_| "state writer stopped".to_string())?;
        wait.await.map_err(|_| "state writer stopped".to_string())??;
        Ok(())
    }
}

async fn save<F: Fn() -> String>(
    state_path: &Path,
    writer: &PositionalWriter,
    snapshot: &F,
) -> Result<(), String> {
    // Data before metadata: never persist a piece as done until its
    // bytes are synced to disk.
    writer.sync().await.map_err(|e| e.to_string())?;
    write_state_atomic(state_path, &snapshot()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn atomic_write_replaces_state() {
        let dir = std::env::temp_dir().join(format!("ridm-state-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("f.ridm.json");
        write_state_atomic(&path, "{\"a\":1}").unwrap();
        write_state_atomic(&path, "{\"a\":2}").unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "{\"a\":2}");
        // No temp files left behind.
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
