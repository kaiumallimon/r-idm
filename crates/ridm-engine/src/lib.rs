use futures_util::StreamExt;
use std::path::Path;
use tokio::fs::File;
use tokio::io::AsyncWriteExt;

pub type Headers = Vec<(String, String)>;
fn client_with(headers: &Headers, timeout_secs: u64) -> Result<reqwest::Client, Box<dyn std::error::Error + Send + Sync>> {
    let mut map = reqwest::header::HeaderMap::new();
    for (k, v) in headers {
        if let (Ok(name), Ok(val)) = (reqwest::header::HeaderName::from_bytes(k.as_bytes()), reqwest::header::HeaderValue::from_str(v)) {
            map.insert(name, val);
        }
    }
    Ok(reqwest::Client::builder().connect_timeout(std::time::Duration::from_secs(timeout_secs)).default_headers(map).build()?)
}

pub struct Progress {
    pub downloaded: u64,
    pub total: Option<u64>,
    /// Per-segment (done, length) when segmented; empty for single connection.
    pub segments: Vec<(u64, u64)>,
}

pub struct Probe {
    pub filename: String,
    pub size: Option<u64>,
    pub supports_range: bool,
    pub content_type: Option<String>,
    pub final_url: String,
}

/// Phase 1.2: inspect a URL without downloading the body.
/// Uses HEAD first; some servers refuse HEAD, then falls back to a
/// 1-byte Range GET, which also proves Range support directly.
pub async fn probe(url: &str) -> Result<Probe, Box<dyn std::error::Error + Send + Sync>> { probe_with(url, &Vec::new()).await }
pub async fn probe_with(url: &str, headers: &Headers) -> Result<Probe, Box<dyn std::error::Error + Send + Sync>> {
    let client = client_with(headers, 10)?;
    let head = tokio::time::timeout(
        std::time::Duration::from_secs(10),
        client.head(url).send(),
    )
    .await;
    if let Ok(Ok(resp)) = head {
        if resp.status().is_success() {
            let headers = resp.headers().clone();
            let size = headers
                .get(reqwest::header::CONTENT_LENGTH)
                .and_then(|v| v.to_str().ok())
                .and_then(|v| v.parse::<u64>().ok());
            let supports_range = headers
                .get(reqwest::header::ACCEPT_RANGES)
                .and_then(|v| v.to_str().ok())
                .map(|v| v.eq_ignore_ascii_case("bytes"))
                .unwrap_or(false);
            return Ok(Probe {
                filename: filename_from(&headers, resp.url().as_str()),
                size,
                supports_range,
                content_type: header_str(&headers, reqwest::header::CONTENT_TYPE),
                final_url: resp.url().to_string(),
            });
        }
    }
    // Fallback: Range GET for the first byte.
    let resp = client
        .get(url)
        .header(reqwest::header::RANGE, "bytes=0-0")
        .send()
        .await?
        .error_for_status()?;
    let headers = resp.headers().clone();
    let supports_range = resp.status() == reqwest::StatusCode::PARTIAL_CONTENT;
    let size = if supports_range {
        headers
            .get(reqwest::header::CONTENT_RANGE)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.rsplit('/').next())
            .and_then(|v| v.parse::<u64>().ok())
    } else {
        headers
            .get(reqwest::header::CONTENT_LENGTH)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.parse::<u64>().ok())
    };
    Ok(Probe {
        filename: filename_from(&headers, resp.url().as_str()),
        size,
        supports_range,
        content_type: header_str(&headers, reqwest::header::CONTENT_TYPE),
        final_url: resp.url().to_string(),
    })
}

fn header_str(
    headers: &reqwest::header::HeaderMap,
    name: reqwest::header::HeaderName,
) -> Option<String> {
    headers.get(name).and_then(|v| v.to_str().ok()).map(|s| s.to_string())
}

fn filename_from(headers: &reqwest::header::HeaderMap, url: &str) -> String {
    if let Some(cd) = header_str(headers, reqwest::header::CONTENT_DISPOSITION) {
        for part in cd.split(';') {
            let part = part.trim();
            if let Some(name) = part.strip_prefix("filename=") {
                let name = name.trim_matches('"').trim();
                if !name.is_empty() {
                    return name.to_string();
                }
            }
        }
    }
    let path = url.split('?').next().unwrap_or(url);
    let last = path.rsplit('/').next().unwrap_or("");
    if last.is_empty() {
        "download".to_string()
    } else {
        percent_decode(last)
    }
}

fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(byte) = u8::from_str_radix(hex, 16) {
                    out.push(byte);
                    i += 3;
                    continue;
                }
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Download `url` to `dest` over a single connection, reporting progress.
/// Phase 1.1: no resume, no segments yet (1.3/1.4).
pub async fn download_single<F>(
    url: &str,
    dest: &Path,
    headers: &Headers,
    mut on_progress: F,
) -> Result<u64, Box<dyn std::error::Error + Send + Sync>>
where
    F: FnMut(Progress),
{
    let response = client_with(headers, 15)?.get(url).send().await?.error_for_status()?;
    let total = response.content_length();
    let mut file = File::create(dest).await?;
    let mut stream = response.bytes_stream();
    let mut downloaded: u64 = 0;

    while let Some(chunk) = stream.next().await {
        let chunk = chunk?;
        file.write_all(&chunk).await?;
        downloaded += chunk.len() as u64;
        on_progress(Progress { downloaded, total, segments: Vec::new() });
    }
    file.flush().await?;
    Ok(downloaded)
}

/// Phase 1.3: segmented parallel download.
/// Probes first; falls back to single connection when the server
/// has no Range support or the size is unknown/small.
pub async fn download_segmented<F>(
    url: &str,
    dest: &Path,
    segments: u32,
    on_progress: F,
) -> Result<u64, Box<dyn std::error::Error + Send + Sync>>
where
    F: Fn(Progress) + Send + Sync + 'static,
{
    let headers: Headers = Vec::new();
    let info = probe_with(url, &headers).await?;
    let total = match info.size {
        Some(size) if info.supports_range && size >= 1024 * 1024 && segments > 1 => size,
        _ => return download_single(url, dest, &headers, on_progress).await,
    };
    let segments = segments.min(32) as u64;
    let part = total / segments;
    // Preallocate the file so each task can write at its offset.
    {
        let file = std::fs::File::create(dest)?;
        file.set_len(total)?;
    }
    let downloaded = std::sync::Arc::new(std::sync::atomic::AtomicU64::new(0));
    let on_progress = std::sync::Arc::new(on_progress);
    let client = client_with(&headers, 15)?;
    let mut handles = Vec::new();
    for i in 0..segments {
        let start = i * part;
        let end = if i == segments - 1 { total - 1 } else { (i + 1) * part - 1 };
        let url = url.to_string();
        let dest = dest.to_path_buf();
        let client = client.clone();
        let downloaded = downloaded.clone();
        let on_progress = on_progress.clone();
        handles.push(tokio::spawn(async move {
            let resp = client
                .get(&url)
                .header(reqwest::header::RANGE, format!("bytes={start}-{end}"))
                .send()
                .await?
                .error_for_status()?;
            if resp.status() != reqwest::StatusCode::PARTIAL_CONTENT {
                return Err::<(), Box<dyn std::error::Error + Send + Sync>>(
                    "server ignored Range request".into(),
                );
            }
            let mut file = tokio::fs::OpenOptions::new().write(true).open(&dest).await?;
            tokio::io::AsyncSeekExt::seek(&mut file, std::io::SeekFrom::Start(start)).await?;
            let mut stream = resp.bytes_stream();
            while let Some(chunk) = stream.next().await {
                let chunk = chunk?;
                file.write_all(&chunk).await?;
                let done = downloaded
                    .fetch_add(chunk.len() as u64, std::sync::atomic::Ordering::Relaxed)
                    + chunk.len() as u64;
                on_progress(Progress { downloaded: done, total: Some(total), segments: Vec::new() });
            }
            file.flush().await?;
            Ok::<(), Box<dyn std::error::Error + Send + Sync>>(())
        }));
    }
    for handle in handles {
        handle.await??;
    }
    Ok(total)
}

/// Phase 1.4/1.5: resumable segmented download.
/// Progress per segment is saved to `<dest>.ridm.json` as it goes, so
/// pausing, killing the app, or a crash all resume from saved offsets.
/// State file is deleted on completion. SQLite replaces JSON in the app layer later.
#[derive(serde::Serialize, serde::Deserialize)]
struct ResumeState {
    url: String,
    total: u64,
    segments: u64,
    done: Vec<u64>, // bytes completed per segment
}

pub static SPEED_LIMIT_BPS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
static LIMITER: std::sync::Mutex<Option<(std::time::Instant, u64)>> = std::sync::Mutex::new(None);
pub async fn throttle(bytes: u64) {
    let limit = SPEED_LIMIT_BPS.load(std::sync::atomic::Ordering::Relaxed);
    if limit == 0 { return; }
    let wait = {
        let mut g = LIMITER.lock().unwrap();
        let now = std::time::Instant::now();
        let (next_free, _) = g.get_or_insert((now, 0));
        let base = if *next_free > now { *next_free } else { now };
        let cost = std::time::Duration::from_micros(bytes * 1_000_000 / limit);
        *next_free = base + cost;
        base.duration_since(now)
    };
    if !wait.is_zero() { tokio::time::sleep(wait).await; }
}

pub async fn download_resumable_control<F>(
    url: &str,
    dest: &Path,
    segments: u32,
    headers: Headers,
    pause_flag: std::sync::Arc<std::sync::atomic::AtomicBool>,
    on_progress: F,
) -> Result<u64, Box<dyn std::error::Error + Send + Sync>>
where
    F: Fn(Progress) + Send + Sync + 'static,
{
    let info = probe_with(url, &headers).await?;
    let total = match info.size {
        Some(size) if info.supports_range && size >= 1024 * 1024 && segments > 1 => size,
        _ => return download_single(url, dest, &headers, on_progress).await,
    };
    let segments = segments.min(32) as u64;
    let part = total / segments;
    let state_dir = dest.parent().map(|p| p.join(".ridm")).unwrap_or_else(|| std::path::PathBuf::from(".ridm"));
    let _ = std::fs::create_dir_all(&state_dir);
    let state_path = state_dir.join(format!(
        "{}.ridm.json",
        dest.file_name().and_then(|n| n.to_str()).unwrap_or("download")
    ));
    let mut done = vec![0u64; segments as usize];
    if let Ok(text) = std::fs::read_to_string(&state_path) {
        if let Ok(saved) = serde_json::from_str::<ResumeState>(&text) {
            if saved.url == url && saved.total == total && saved.segments == segments && dest.exists() {
                done = saved.done;
            }
        }
    }
    if !dest.exists() {
        let file = std::fs::File::create(dest)?;
        file.set_len(total)?;
        done = vec![0u64; segments as usize];
    }
    let done = std::sync::Arc::new(
        done.into_iter()
            .map(|d| std::sync::atomic::AtomicU64::new(d))
            .collect::<Vec<_>>(),
    );
    let on_progress = std::sync::Arc::new(on_progress);
    let client = client_with(&headers, 15)?;
    let mut handles = Vec::new();
    for i in 0..segments {
        let seg_start = i * part;
        let seg_end = if i == segments - 1 { total - 1 } else { (i + 1) * part - 1 };
        let already = done[i as usize].load(std::sync::atomic::Ordering::Relaxed);
        if seg_start + already > seg_end {
            continue;
        }
        let url = url.to_string();
        let dest = dest.to_path_buf();
        let state_path = state_path.clone();
        let client = client.clone();
        let done = done.clone();
        let on_progress = on_progress.clone();
        let pause_flag = pause_flag.clone();
        handles.push(tokio::spawn(async move {
          let mut attempt = 0u32;
          loop {
            let already = done[i as usize].load(std::sync::atomic::Ordering::Relaxed);
            if seg_start + already > seg_end { break Ok::<(), Box<dyn std::error::Error + Send + Sync>>(()); }
            let start = seg_start + already;
            let result: Result<(), Box<dyn std::error::Error + Send + Sync>> = async {
            let resp = client
                .get(&url)
                .header(reqwest::header::RANGE, format!("bytes={start}-{seg_end}"))
                .send()
                .await?
                .error_for_status()?;
            if resp.status() != reqwest::StatusCode::PARTIAL_CONTENT {
                return Err::<(), Box<dyn std::error::Error + Send + Sync>>(
                    "server ignored Range request".into(),
                );
            }
            let mut file = tokio::fs::OpenOptions::new().write(true).open(&dest).await?;
            tokio::io::AsyncSeekExt::seek(&mut file, std::io::SeekFrom::Start(start)).await?;
            let mut stream = resp.bytes_stream();
            let mut since_save = 0u64;
            while let Some(chunk) = stream.next().await {
                if pause_flag.load(std::sync::atomic::Ordering::Relaxed) {
                    file.flush().await?;
                    let snapshot = ResumeState {
                        url: url.clone(),
                        total,
                        segments,
                        done: done.iter().map(|d| d.load(std::sync::atomic::Ordering::Relaxed)).collect(),
                    };
                    let _ = std::fs::write(&state_path, serde_json::to_string(&snapshot).unwrap_or_default());
                    return Err::<(), Box<dyn std::error::Error + Send + Sync>>("paused".into());
                }
                let chunk = chunk?;
                file.write_all(&chunk).await?;
                done[i as usize].fetch_add(chunk.len() as u64, std::sync::atomic::Ordering::Relaxed);
                throttle(chunk.len() as u64).await;
                since_save += chunk.len() as u64;
                if since_save >= 512 * 1024 {
                    since_save = 0;
                    file.flush().await?;
                    let snapshot = ResumeState {
                        url: url.clone(),
                        total,
                        segments,
                        done: done.iter().map(|d| d.load(std::sync::atomic::Ordering::Relaxed)).collect(),
                    };
                    let _ = std::fs::write(&state_path, serde_json::to_string(&snapshot).unwrap_or_default());
                }
                let all: u64 = done.iter().map(|d| d.load(std::sync::atomic::Ordering::Relaxed)).sum();
                let snapshot: Vec<(u64, u64)> = (0..segments)
                    .map(|j| {
                        let s = j * part;
                        let e = if j == segments - 1 { total - 1 } else { s + part - 1 };
                        (done[j as usize].load(std::sync::atomic::Ordering::Relaxed), e - s + 1)
                    })
                    .collect();
                on_progress(Progress { downloaded: all, total: Some(total), segments: snapshot });
            }
            file.flush().await?;
            Ok::<(), Box<dyn std::error::Error + Send + Sync>>(())
            }.await;
            match result {
                Ok(()) => break Ok(()),
                Err(e) => {
                    if e.to_string() == "paused" || attempt >= 5 { break Err(e); }
                    attempt += 1;
                    tokio::time::sleep(std::time::Duration::from_secs(1u64 << attempt.min(4))).await;
                }
            }
          }
        }));
    }
    for handle in handles {
        handle.await??;
    }
    let _ = std::fs::remove_file(&state_path);
    Ok(total)
}

pub async fn download_resumable<F>(
    url: &str,
    dest: &Path,
    segments: u32,
    on_progress: F,
) -> Result<u64, Box<dyn std::error::Error + Send + Sync>>
where
    F: Fn(Progress) + Send + Sync + 'static,
{
    download_resumable_control(
        url,
        dest,
        segments,
        Vec::new(),
        std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false)),
        on_progress,
    )
    .await
}
