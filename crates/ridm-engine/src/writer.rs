//! Single positional writer thread.
//!
//! Workers buffer network chunks into 256 KiB blocks and send them
//! over a bounded channel (backpressure: a slow disk slows workers
//! instead of growing memory). One blocking thread owns the file
//! handle, opened once, and writes at offsets — no per-piece open,
//! no tokio::fs thread-pool hop per small chunk.
//!
//! `sync()` flushes the channel and `sync_data`s the file; resume
//! state is only persisted after a sync, so a crash cannot mark
//! pieces done whose bytes never reached disk.

use std::fs::File;
#[cfg(not(unix))]
use std::io::{Seek, SeekFrom, Write};
use std::path::Path;
use std::sync::{Arc, Mutex};
use tokio::sync::{mpsc, oneshot};

pub const WRITE_BUFFER: usize = 256 * 1024;
const CHANNEL_CAPACITY: usize = 32; // 32 x 256 KiB = 8 MiB max queued

enum Msg {
    Write { offset: u64, data: Vec<u8> },
    Sync(oneshot::Sender<Result<(), String>>),
}

#[derive(Clone)]
pub struct PositionalWriter {
    tx: mpsc::Sender<Msg>,
    error: Arc<Mutex<Option<String>>>,
}

impl PositionalWriter {
    /// Open (create/truncate handled by caller via set_len) and spawn
    /// the writer thread. The thread exits when all senders drop.
    pub fn open(path: &Path) -> Result<Self, Box<dyn std::error::Error + Send + Sync>> {
        let mut file = std::fs::OpenOptions::new().write(true).create(true).truncate(false).open(path)?;
        let (tx, mut rx) = mpsc::channel::<Msg>(CHANNEL_CAPACITY);
        let error = Arc::new(Mutex::new(None));
        let thread_error = error.clone();
        std::thread::Builder::new()
            .name("ridm-writer".into())
            .spawn(move || {
                let record = |e: std::io::Error| {
                    let mut slot = thread_error.lock().unwrap();
                    if slot.is_none() {
                        *slot = Some(e.to_string());
                    }
                };
                while let Some(msg) = rx.blocking_recv() {
                    match msg {
                        Msg::Write { offset, data } => {
                            if let Err(e) = write_at(&mut file, offset, &data) {
                                record(e);
                            }
                        }
                        Msg::Sync(reply) => {
                            let result = file.sync_data().map_err(|e| e.to_string());
                            if let Err(e) = &result {
                                let mut slot = thread_error.lock().unwrap();
                                if slot.is_none() {
                                    *slot = Some(e.clone());
                                }
                            }
                            let _ = reply.send(result);
                        }
                    }
                }
            })?;
        Ok(Self { tx, error })
    }

    pub fn error(&self) -> Option<String> {
        self.error.lock().unwrap().clone()
    }

    /// Queue one buffered block. Awaits when the channel is full
    /// (backpressure) or fails fast once the writer has errored.
    pub async fn write(&self, offset: u64, data: Vec<u8>) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        if let Some(e) = self.error() {
            return Err(format!("write failed: {e}").into());
        }
        self.tx
            .send(Msg::Write { offset, data })
            .await
            .map_err(|_| "writer thread stopped".to_string())?;
        Ok(())
    }

    /// Wait until every queued block is written and synced to disk.
    pub async fn sync(&self) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let (reply, wait) = oneshot::channel();
        self.tx
            .send(Msg::Sync(reply))
            .await
            .map_err(|_| "writer thread stopped".to_string())?;
        wait.await.map_err(|_| "writer thread stopped".to_string())??;
        if let Some(e) = self.error() {
            return Err(format!("write failed: {e}").into());
        }
        Ok(())
    }
}

#[cfg(unix)]
fn write_at(file: &mut File, offset: u64, data: &[u8]) -> std::io::Result<()> {
    use std::os::unix::fs::FileExt;
    file.write_all_at(data, offset)
}

#[cfg(not(unix))]
fn write_at(file: &mut File, offset: u64, data: &[u8]) -> std::io::Result<()> {
    // Single writer thread owns the handle, so seek+write is race-free.
    file.seek(SeekFrom::Start(offset))?;
    file.write_all(data)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn positional_writes_and_sync() {
        let dir = std::env::temp_dir().join(format!("ridm-writer-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("f.bin");
        {
            let f = File::create(&path).unwrap();
            f.set_len(1000).unwrap();
        }
        let writer = PositionalWriter::open(&path).unwrap();
        writer.write(500, vec![2u8; 500]).await.unwrap();
        writer.write(0, vec![1u8; 500]).await.unwrap();
        writer.sync().await.unwrap();
        let data = std::fs::read(&path).unwrap();
        assert!(data[..500].iter().all(|&b| b == 1));
        assert!(data[500..].iter().all(|&b| b == 2));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
