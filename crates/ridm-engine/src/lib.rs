use futures_util::StreamExt;
use std::path::Path;
use tokio::fs::File;
use tokio::io::AsyncWriteExt;

pub struct Progress {
    pub downloaded: u64,
    pub total: Option<u64>,
}

/// Download `url` to `dest` over a single connection, reporting progress.
/// Phase 1.1 only: no resume, no segments (1.3/1.4), no probe (1.2).
pub async fn download_single<F>(
    url: &str,
    dest: &Path,
    mut on_progress: F,
) -> Result<u64, Box<dyn std::error::Error + Send + Sync>>
where
    F: FnMut(Progress),
{
    let response = reqwest::get(url).await?.error_for_status()?;
    let total = response.content_length();
    let mut file = File::create(dest).await?;
    let mut stream = response.bytes_stream();
    let mut downloaded: u64 = 0;

    while let Some(chunk) = stream.next().await {
        let chunk = chunk?;
        file.write_all(&chunk).await?;
        downloaded += chunk.len() as u64;
        on_progress(Progress { downloaded, total });
    }
    file.flush().await?;
    Ok(downloaded)
}
