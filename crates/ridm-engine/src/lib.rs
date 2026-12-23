mod cancel;
mod disk;
mod progress;
mod state;
mod writer;

use futures_util::StreamExt;
use cancel::CancelToken;
use progress::{BucketCounters, Reporter};
use state::StateWriter;
use writer::{PositionalWriter, WRITE_BUFFER};
use std::path::Path;

pub type Headers = Vec<(String, String)>;
fn client_with(headers: &Headers, timeout_secs: u64) -> Result<reqwest::Client, Box<dyn std::error::Error + Send + Sync>> {
    let mut map = reqwest::header::HeaderMap::new();
    for (k, v) in headers {
        if let (Ok(name), Ok(val)) = (reqwest::header::HeaderName::from_bytes(k.as_bytes()), reqwest::header::HeaderValue::from_str(v)) {
            map.insert(name, val);
        }
    }
    Ok(reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(timeout_secs))
        // A stalled body must error, not hang forever: no bytes for
        // 30 s fails the piece (retry/resume handles it from there).
        .read_timeout(std::time::Duration::from_secs(30))
        .default_headers(map)
        .build()?)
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
    /// Validators for resume safety: if the server file changes between
    /// pause and resume, these detect it even when size is unchanged.
    pub etag: Option<String>,
    pub last_modified: Option<String>,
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
            let mut supports_range = headers
                .get(reqwest::header::ACCEPT_RANGES)
                .and_then(|v| v.to_str().ok())
                .map(|v| v.eq_ignore_ascii_case("bytes"))
                .unwrap_or(false);
            let mut size = size;
            let mut final_url = resp.url().to_string();
            if !supports_range {
                // Many servers support Range but omit Accept-Ranges on
                // HEAD; that used to force a single connection. Confirm
                // with a 1-byte Range GET before giving up on segments.
                if let Ok(confirm) = client
                    .get(url)
                    .header(reqwest::header::RANGE, "bytes=0-0")
                    .send()
                    .await
                {
                    if confirm.status() == reqwest::StatusCode::PARTIAL_CONTENT {
                        supports_range = true;
                        final_url = confirm.url().to_string();
                        if size.is_none() {
                            size = confirm
                                .headers()
                                .get(reqwest::header::CONTENT_RANGE)
                                .and_then(|v| v.to_str().ok())
                                .and_then(|v| v.rsplit('/').next())
                                .and_then(|v| v.parse::<u64>().ok());
                        }
                    }
                }
            }
            return Ok(Probe {
                filename: filename_from(&headers, &final_url),
                size,
                supports_range,
                content_type: header_str(&headers, reqwest::header::CONTENT_TYPE),
                final_url,
                etag: header_str(&headers, reqwest::header::ETAG),
                last_modified: header_str(&headers, reqwest::header::LAST_MODIFIED),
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
        etag: header_str(&headers, reqwest::header::ETAG),
        last_modified: header_str(&headers, reqwest::header::LAST_MODIFIED),
    })
}

fn header_str(
    headers: &reqwest::header::HeaderMap,
    name: reqwest::header::HeaderName,
) -> Option<String> {
    headers.get(name).and_then(|v| v.to_str().ok()).map(|s| s.to_string())
}

/// Parse `Content-Range: bytes start-end/total` (total may be `*`).
fn parse_content_range(value: &str) -> Option<(u64, u64, Option<u64>)> {
    let rest = value.trim().strip_prefix("bytes ")?;
    let (range, total) = rest.split_once('/')?;
    let (start, end) = range.split_once('-')?;
    Some((
        start.trim().parse().ok()?,
        end.trim().parse().ok()?,
        total.trim().parse().ok(),
    ))
}

/// Retry delay for a failed piece attempt: honor Retry-After on
/// 429/503, otherwise exponential backoff 0.5s -> 8s with jitter so
/// workers do not retry in lockstep against a struggling server.
fn retry_delay(attempt: u32, error: &str) -> std::time::Duration {
    if let Some(secs) = error.strip_prefix("retry-after:").and_then(|v| v.parse::<u64>().ok()) {
        return std::time::Duration::from_secs(secs.min(120));
    }
    let base_ms = (500u64 << attempt.min(4)).min(8000);
    let jitter_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| (d.subsec_nanos() as u64) % 250)
        .unwrap_or(0);
    std::time::Duration::from_millis(base_ms + jitter_ms)
}

/// A 206 whose Content-Range does not match the requested piece must
/// never be written at the piece offset: that silently corrupts the
/// file. Missing header is tolerated (some servers omit it on 206).
fn validate_content_range(
    headers: &reqwest::header::HeaderMap,
    start: u64,
    end: u64,
    total: u64,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    if let Some(value) = header_str(headers, reqwest::header::CONTENT_RANGE) {
        match parse_content_range(&value) {
            Some((s, e, t)) if s == start && e == end && t.map(|t| t == total).unwrap_or(true) => Ok(()),
            _ => Err(format!("server returned wrong Content-Range: {value}").into()),
        }
    } else {
        Ok(())
    }
}


/// Reduce an untrusted filename (Content-Disposition, URL, browser bridge)
/// to a safe basename that can never escape the download directory.
/// Strips directory components for both `/` and `\\`, drive/UNC prefixes,
/// control characters and Windows-reserved characters/names, leading dots
/// (no hidden files, no `..`), and trailing dots/spaces. Falls back to
/// "download" when nothing usable remains. Caps length at 200 chars,
/// preserving the extension.
pub fn sanitize_filename(name: &str) -> String {
    // Basename only: last non-empty segment split on either separator.
    // This kills ../../, absolute paths, C:\\ and \\\\server\\share prefixes.
    let base = name
        .split(['/', '\\'])
        .rev()
        .find(|seg| !seg.trim().is_empty())
        .unwrap_or("");
    // Drop control chars (incl. NUL); replace Windows-reserved chars.
    let cleaned: String = base
        .chars()
        .filter(|c| !c.is_control())
        .map(|c| if matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*') { '_' } else { c })
        .collect();
    // No leading dots/spaces (hidden files, "." / ".."), no trailing
    // dots/spaces (Windows strips them, which can change the name).
    let trimmed = cleaned.trim().trim_start_matches('.').trim();
    let trimmed = trimmed.trim_end_matches(['.', ' ']);
    if trimmed.is_empty() {
        return "download".to_string();
    }
    // Windows reserved device names, with or without extension.
    let stem = trimmed.split('.').next().unwrap_or("");
    let reserved = matches!(
        stem.to_ascii_uppercase().as_str(),
        "CON" | "PRN" | "AUX" | "NUL"
            | "COM1" | "COM2" | "COM3" | "COM4" | "COM5" | "COM6" | "COM7" | "COM8" | "COM9"
            | "LPT1" | "LPT2" | "LPT3" | "LPT4" | "LPT5" | "LPT6" | "LPT7" | "LPT8" | "LPT9"
    );
    let name = if reserved { format!("_{trimmed}") } else { trimmed.to_string() };
    // Cap at 200 chars, preserving a short extension.
    if name.chars().count() > 200 {
        if let Some((stem, ext)) = name.rsplit_once('.') {
            if !ext.is_empty() && ext.chars().count() <= 20 {
                let keep = 200 - ext.chars().count() - 1;
                let stem: String = stem.chars().take(keep).collect();
                return format!("{}.{}", stem.trim_end_matches(['.', ' ']), ext);
            }
        }
        return name.chars().take(200).collect::<String>().trim_end_matches(['.', ' ']).to_string();
    }
    name
}

fn filename_from(headers: &reqwest::header::HeaderMap, url: &str) -> String {
    if let Some(cd) = header_str(headers, reqwest::header::CONTENT_DISPOSITION) {
        for part in cd.split(';') {
            let part = part.trim();
            // RFC 5987: filename*=UTF-8''percent-encoded-name
            if let Some(name) = part.strip_prefix("filename*=") {
                let name = name.trim().trim_matches('"');
                let encoded = name.rsplit('\'').next().unwrap_or(name);
                let decoded = percent_decode(encoded);
                if !decoded.trim().is_empty() {
                    return sanitize_filename(&decoded);
                }
            }
            if let Some(name) = part.strip_prefix("filename=") {
                let name = name.trim_matches('"').trim();
                if !name.is_empty() {
                    return sanitize_filename(&percent_decode(name));
                }
            }
        }
    }
    let path = url.split('?').next().unwrap_or(url);
    let last = path.rsplit('/').next().unwrap_or("");
    sanitize_filename(&percent_decode(last))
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
/// No resume without Range support, but pause flag and speed limiter apply.
/// Partial file stays on disk; resuming restarts from zero.
pub async fn download_single<F>(
    url: &str,
    dest: &Path,
    headers: &Headers,
    pause_flag: std::sync::Arc<std::sync::atomic::AtomicBool>,
    on_progress: F,
) -> Result<u64, Box<dyn std::error::Error + Send + Sync>>
where
    F: Fn(Progress) + Send + Sync + 'static,
{
    let response = client_with(headers, 15)?.get(url).send().await?.error_for_status()?;
    let total = response.content_length();
    let reporter = Reporter::new(std::sync::Arc::new(on_progress), total);
    let token = CancelToken::new();
    let pause_watcher = {
        let token = token.clone();
        let pause_flag = pause_flag.clone();
        tokio::spawn(async move {
            loop {
                if pause_flag.load(std::sync::atomic::Ordering::Relaxed) {
                    token.cancel();
                    return;
                }
                if token.is_cancelled() {
                    return;
                }
                tokio::time::sleep(std::time::Duration::from_millis(25)).await;
            }
        })
    };
    // Truncate first: single-connection downloads restart from zero.
    std::fs::File::create(dest)?;
    let writer = PositionalWriter::open(dest)?;
    let mut buffer: Vec<u8> = Vec::with_capacity(WRITE_BUFFER);
    let mut stream = response.bytes_stream();
    let mut downloaded: u64 = 0;

    loop {
        let chunk = tokio::select! {
            _ = token.cancelled() => {
                if !buffer.is_empty() {
                    let _ = writer.write(downloaded - buffer.len() as u64, std::mem::take(&mut buffer)).await;
                }
                let _ = writer.sync().await;
                reporter.report_final(downloaded, Vec::new());
                pause_watcher.abort();
                return Err("paused".into());
            }
            next = stream.next() => match next { Some(c) => c?, None => break },
        };
        downloaded += chunk.len() as u64;
        buffer.extend_from_slice(&chunk);
        if buffer.len() >= WRITE_BUFFER {
            let block = std::mem::replace(&mut buffer, Vec::with_capacity(WRITE_BUFFER));
            writer.write(downloaded - block.len() as u64, block).await?;
        }
        reporter.maybe_report(|| Progress { downloaded, total, segments: Vec::new() });
        throttle(chunk.len() as u64).await;
    }
    if !buffer.is_empty() {
        writer.write(downloaded - buffer.len() as u64, buffer).await?;
    }
    writer.sync().await?;
    pause_watcher.abort();
    reporter.report_final(downloaded, Vec::new());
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
        _ => return download_single(url, dest, &headers, std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false)), on_progress).await,
    };
    let segments = segments.min(32) as u64;
    let part = total / segments;
    disk::ensure_free_space(dest, total)?;
    // Preallocate the file so each task can write at its offset.
    {
        let file = std::fs::File::create(dest)?;
        disk::mark_sparse(&file);
        file.set_len(total)?;
    }
    let downloaded = std::sync::Arc::new(std::sync::atomic::AtomicU64::new(0));
    let reporter = std::sync::Arc::new(Reporter::new(std::sync::Arc::new(on_progress), Some(total)));
    let client = client_with(&headers, 15)?;
    let writer = PositionalWriter::open(dest)?;
    let token = CancelToken::new();
    let mut set = tokio::task::JoinSet::new();
    for i in 0..segments {
        let start = i * part;
        let end = if i == segments - 1 { total - 1 } else { (i + 1) * part - 1 };
        let url = url.to_string();
        let writer = writer.clone();
        let client = client.clone();
        let downloaded = downloaded.clone();
        let reporter = reporter.clone();
        let token = token.clone();
        set.spawn(async move {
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
            validate_content_range(resp.headers(), start, end, total)?;
            let mut stream = resp.bytes_stream();
            let mut buffer: Vec<u8> = Vec::with_capacity(WRITE_BUFFER);
            let mut offset = start;
            loop {
                let chunk = tokio::select! {
                    _ = token.cancelled() => return Err::<(), Box<dyn std::error::Error + Send + Sync>>("cancelled".into()),
                    next = stream.next() => match next { Some(c) => c?, None => break },
                };
                buffer.extend_from_slice(&chunk);
                if buffer.len() >= WRITE_BUFFER {
                    let block = std::mem::replace(&mut buffer, Vec::with_capacity(WRITE_BUFFER));
                    let block_len = block.len() as u64;
                    writer.write(offset, block).await?;
                    offset += block_len;
                }
                let done = downloaded
                    .fetch_add(chunk.len() as u64, std::sync::atomic::Ordering::Relaxed)
                    + chunk.len() as u64;
                reporter.maybe_report(|| Progress { downloaded: done, total: Some(total), segments: Vec::new() });
            }
            if !buffer.is_empty() {
                writer.write(offset, buffer).await?;
            }
            Ok::<(), Box<dyn std::error::Error + Send + Sync>>(())
        });
    }
    let mut first_err: Option<Box<dyn std::error::Error + Send + Sync>> = None;
    while let Some(joined) = set.join_next().await {
        match joined {
            Ok(Ok(())) => {}
            Ok(Err(e)) => {
                if first_err.is_none() && e.to_string() != "cancelled" {
                    first_err = Some(e);
                }
                token.cancel();
            }
            Err(e) => {
                if first_err.is_none() {
                    first_err = Some(Box::new(e));
                }
                token.cancel();
            }
        }
    }
    if let Some(e) = first_err {
        reporter.report_final(downloaded.load(std::sync::atomic::Ordering::Relaxed), Vec::new());
        return Err(e);
    }
    writer.sync().await?;
    reporter.report_final(total, Vec::new());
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
    #[serde(default)]
    segments: u64, // legacy fixed-segment state
    #[serde(default)]
    done: Vec<u64>, // legacy bytes completed per segment
    #[serde(default)]
    piece_size: u64,
    #[serde(default)]
    pieces: Vec<u8>, // 1 = piece fully downloaded
    #[serde(default)]
    etag: Option<String>,
    #[serde(default)]
    last_modified: Option<String>,
}

fn norm_validator(v: &Option<String>) -> Option<&str> {
    v.as_deref().map(str::trim).filter(|v| !v.is_empty())
}
fn norm_etag(v: &str) -> &str {
    v.strip_prefix("W/").unwrap_or(v).trim()
}
/// Decide whether saved pieces still belong to the file the server
/// serves now. ETag is preferred; Last-Modified is the fallback.
/// If a validator was stored but the server no longer sends a
/// comparable one, that is a mismatch: restarting fresh is cheaper
/// than silently mixing pieces from two versions of a file.
/// No validators on either side keeps legacy URL+size behaviour.
/// If-Range is deliberately not sent on piece requests: a validator
/// mismatch there returns 200 with the full body, which piece
/// workers reject, causing retry loops. Comparing validators at
/// resume start, before any piece is reused, is the safe point.
fn validators_match(
    saved_etag: &Option<String>,
    saved_modified: &Option<String>,
    current_etag: &Option<String>,
    current_modified: &Option<String>,
) -> bool {
    let (se, ce) = (norm_validator(saved_etag), norm_validator(current_etag));
    let (sm, cm) = (norm_validator(saved_modified), norm_validator(current_modified));
    if let (Some(se), Some(ce)) = (se, ce) {
        return norm_etag(se) == norm_etag(ce);
    }
    if let (Some(sm), Some(cm)) = (sm, cm) {
        return sm == cm;
    }
    // No comparable pair: match only when neither side ever had a
    // validator. Stored-but-now-missing (or vice versa) is a mismatch.
    se.is_none() && sm.is_none() && ce.is_none() && cm.is_none()
}

/// Point an existing resume state at a fresh URL for the same file
/// (signed links expire; the pieces on disk are still valid). Only the
/// url and validators change; the piece bitmap is preserved. Returns
/// false when there is no state file to update.
pub fn refresh_resume_state(
    dest: &Path,
    new_url: &str,
    etag: Option<&str>,
    last_modified: Option<&str>,
) -> Result<bool, Box<dyn std::error::Error + Send + Sync>> {
    let state_dir = dest.parent().map(|p| p.join(".ridm")).unwrap_or_else(|| std::path::PathBuf::from(".ridm"));
    let state_path = state_dir.join(format!(
        "{}.ridm.json",
        dest.file_name().and_then(|n| n.to_str()).unwrap_or("download")
    ));
    let Ok(text) = std::fs::read_to_string(&state_path) else {
        return Ok(false);
    };
    let mut state: ResumeState = serde_json::from_str(&text)?;
    state.url = new_url.to_string();
    if etag.is_some() {
        state.etag = etag.map(str::to_string);
    }
    if last_modified.is_some() {
        state.last_modified = last_modified.map(str::to_string);
    }
    state::write_state_atomic(&state_path, &serde_json::to_string(&state)?)?;
    Ok(true)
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

/// Dynamic segmentation (IDM-style): the file is split into many small
/// pieces and `segments` workers pull the next piece from a shared queue
/// whenever they finish one. A fast connection therefore downloads more
/// pieces than a slow one, and no single slow segment can hold the whole
/// file at 99%. Resume state is a per-piece bitmap in `.ridm/`.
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
        _ => return download_single(url, dest, &headers, pause_flag, on_progress).await,
    };
    let workers = segments.min(32) as usize;
    // ~16 pieces per worker, clamped so pieces stay between 256 KiB and 4 MiB.
    let piece_size = (total / (workers as u64 * 16)).clamp(256 * 1024, 4 * 1024 * 1024);
    let piece_count = total.div_ceil(piece_size) as usize;
    let piece_range = move |i: usize| -> (u64, u64) {
        let start = i as u64 * piece_size;
        (start, (start + piece_size).min(total) - 1)
    };
    let state_dir = dest.parent().map(|p| p.join(".ridm")).unwrap_or_else(|| std::path::PathBuf::from(".ridm"));
    let _ = std::fs::create_dir_all(&state_dir);
    let state_path = state_dir.join(format!(
        "{}.ridm.json",
        dest.file_name().and_then(|n| n.to_str()).unwrap_or("download")
    ));
    let mut pieces = vec![0u8; piece_count];
    if dest.exists() {
        if let Ok(text) = std::fs::read_to_string(&state_path) {
            if let Ok(saved) = serde_json::from_str::<ResumeState>(&text) {
                if saved.url == url && saved.total == total && validators_match(&saved.etag, &saved.last_modified, &info.etag, &info.last_modified) {
                    if saved.piece_size == piece_size && saved.pieces.len() == piece_count {
                        pieces = saved.pieces;
                    } else if saved.segments > 0 && saved.done.len() == saved.segments as usize {
                        // Convert legacy fixed-segment progress: a piece counts
                        // only when a legacy segment fully covers it.
                        let part = total / saved.segments;
                        for (i, piece) in pieces.iter_mut().enumerate() {
                            let (s, e) = piece_range(i);
                            let seg = (s / part.max(1)).min(saved.segments - 1) as usize;
                            let seg_start = seg as u64 * part;
                            if e < seg_start + saved.done[seg] {
                                *piece = 1;
                            }
                        }
                    }
                }
            }
        }
    }
    disk::ensure_free_space(dest, total)?;
    {
        // Create if missing; set_len also truncates a stale file when
        // resume state was discarded (changed file) or size changed.
        let file = std::fs::OpenOptions::new().write(true).create(true).truncate(false).open(dest)?;
        disk::mark_sparse(&file);
        file.set_len(total)?;
    }
    let completed_bytes: u64 = (0..piece_count)
        .filter(|&i| pieces[i] == 1)
        .map(|i| { let (s, e) = piece_range(i); e - s + 1 })
        .sum();
    // Spread work across the whole file like IDM: pieces are queued
    // round-robin across `workers` regions, so the first pieces each
    // worker pulls come from different parts of the file and every
    // region fills concurrently. Fast workers still steal later pieces.
    let mut ordered: Vec<usize> = (0..piece_count).filter(|&i| pieces[i] == 0).collect();
    ordered.sort_by_key(|&i| {
        let region = (i * workers / piece_count.max(1)).min(workers - 1);
        let region_start = region * piece_count / workers;
        (i - region_start, region)
    });
    let queue = std::sync::Arc::new(std::sync::Mutex::new(
        ordered.into_iter().collect::<std::collections::VecDeque<_>>(),
    ));
    let pieces = std::sync::Arc::new(std::sync::Mutex::new(pieces));
    let completed = std::sync::Arc::new(std::sync::atomic::AtomicU64::new(completed_bytes));
    let partials = std::sync::Arc::new(
        (0..workers).map(|_| std::sync::atomic::AtomicU64::new(0)).collect::<Vec<_>>(),
    );
    let reporter = std::sync::Arc::new(Reporter::new(std::sync::Arc::new(on_progress), Some(total)));
    let buckets = std::sync::Arc::new(BucketCounters::new(total, workers));
    for i in 0..piece_count {
        if pieces.lock().unwrap()[i] == 1 {
            let (s, e) = piece_range(i);
            buckets.add_range(s, e);
        }
    }
    let client = client_with(&headers, 15)?;

    // Piece requests go to the resolved final URL: avoids a redirect
    // round-trip per piece. Resume state still records the original.
    let download_url = if info.final_url.starts_with("http") { info.final_url.clone() } else { url.to_string() };
    let writer = PositionalWriter::open(dest)?;
    let state_writer = {
        let pieces = pieces.clone();
        let url = url.to_string();
        let etag = info.etag.clone();
        let last_modified = info.last_modified.clone();
        StateWriter::spawn(state_path.clone(), writer.clone(), move || {
            let snapshot = ResumeState {
                url: url.clone(),
                total,
                segments: 0,
                done: Vec::new(),
                piece_size,
                pieces: pieces.lock().unwrap().clone(),
                etag: etag.clone(),
                last_modified: last_modified.clone(),
            };
            serde_json::to_string(&snapshot).unwrap_or_default()
        })
    };

    // Pause and first-error both cancel every worker; all workers are
    // joined before returning, so a retry can never overlap orphans
    // still writing to the same file.
    let token = CancelToken::new();
    let pause_watcher = {
        let token = token.clone();
        let pause_flag = pause_flag.clone();
        tokio::spawn(async move {
            loop {
                if pause_flag.load(std::sync::atomic::Ordering::Relaxed) {
                    token.cancel();
                    return;
                }
                if token.is_cancelled() {
                    return;
                }
                tokio::time::sleep(std::time::Duration::from_millis(25)).await;
            }
        })
    };
    let mut set = tokio::task::JoinSet::new();
    for worker in 0..workers {
        let url = download_url.clone();
        let writer = writer.clone();
        let client = client.clone();
        let queue = queue.clone();
        let pieces = pieces.clone();
        let completed = completed.clone();
        let partials = partials.clone();
        let reporter = reporter.clone();
        let buckets = buckets.clone();
        let pause_flag = pause_flag.clone();
        let state_writer = state_writer.clone();
        let token = token.clone();
        set.spawn(async move {
            loop {
                if token.is_cancelled() {
                    return Err::<(), Box<dyn std::error::Error + Send + Sync>>(
                        if pause_flag.load(std::sync::atomic::Ordering::Relaxed) { "paused" } else { "cancelled" }.into(),
                    );
                }
                let piece = { queue.lock().unwrap().pop_front() };
                let Some(piece) = piece else { return Ok(()); };
                let (start, end) = piece_range(piece);
                let len = end - start + 1;
                let mut attempt = 0u32;
                loop {
                    partials[worker].store(0, std::sync::atomic::Ordering::Relaxed);
                    let result: Result<(), Box<dyn std::error::Error + Send + Sync>> = async {
                        let resp = client
                            .get(&url)
                            .header(reqwest::header::RANGE, format!("bytes={start}-{end}"))
                            .send()
                            .await?;
                        if resp.status() == reqwest::StatusCode::TOO_MANY_REQUESTS
                            || resp.status() == reqwest::StatusCode::SERVICE_UNAVAILABLE
                        {
                            let secs = resp
                                .headers()
                                .get(reqwest::header::RETRY_AFTER)
                                .and_then(|v| v.to_str().ok())
                                .and_then(|v| v.trim().parse::<u64>().ok())
                                .unwrap_or(5);
                            return Err(format!("retry-after:{secs}").into());
                        }
                        let resp = resp.error_for_status()?;
                        if resp.status() != reqwest::StatusCode::PARTIAL_CONTENT {
                            return Err("server ignored Range request".into());
                        }
                        validate_content_range(resp.headers(), start, end, total)?;
                        let mut stream = resp.bytes_stream();
                        let mut got = 0u64;
                        let mut buffer: Vec<u8> = Vec::with_capacity(WRITE_BUFFER);
                        loop {
                            // select! so pause/cancel lands even when
                            // the server stalls and no chunk arrives.
                            let chunk = tokio::select! {
                                _ = token.cancelled() => {
                                    return Err(if pause_flag.load(std::sync::atomic::Ordering::Relaxed) { "paused" } else { "cancelled" }.into());
                                }
                                next = stream.next() => match next { Some(c) => c?, None => break },
                            };
                            let take = (len - got).min(chunk.len() as u64) as usize;
                            buffer.extend_from_slice(&chunk[..take]);
                            if buffer.len() >= WRITE_BUFFER {
                                let block = std::mem::replace(&mut buffer, Vec::with_capacity(WRITE_BUFFER));
                                let block_offset = start + got + take as u64 - block.len() as u64;
                                writer.write(block_offset, block).await?;
                            }
                            got += take as u64;
                            partials[worker].store(got, std::sync::atomic::Ordering::Relaxed);
                            throttle(take as u64).await;
                            reporter.maybe_report(|| {
                                let downloaded = completed.load(std::sync::atomic::Ordering::Relaxed)
                                    + partials.iter().map(|p| p.load(std::sync::atomic::Ordering::Relaxed)).sum::<u64>();
                                Progress {
                                    downloaded: downloaded.min(total),
                                    total: Some(total),
                                    segments: buckets.snapshot(),
                                }
                            });
                            if got >= len { break; }
                        }
                        if !buffer.is_empty() {
                            let block_offset = start + got - buffer.len() as u64;
                            writer.write(block_offset, buffer).await?;
                        }
                        if got < len {
                            return Err("connection closed early".into());
                        }
                        Ok(())
                    }.await;
                    match result {
                        Ok(()) => {
                            pieces.lock().unwrap()[piece] = 1;
                            buckets.add_range(start, end);
                            completed.fetch_add(len, std::sync::atomic::Ordering::Relaxed);
                            partials[worker].store(0, std::sync::atomic::Ordering::Relaxed);
                            state_writer.mark_dirty();
                            break;
                        }
                        Err(e) => {
                            partials[worker].store(0, std::sync::atomic::Ordering::Relaxed);
                            if e.to_string() == "paused" || e.to_string() == "cancelled" {
                                state_writer.mark_dirty();
                                return Err(e);
                            }
                            if attempt >= 5 {
                                state_writer.mark_dirty();
                                if e.to_string().starts_with("retry-after:") {
                                    return Err("server is rate limiting downloads (429/503), try again later".into());
                                }
                                return Err(e);
                            }
                            attempt += 1;
                            let delay = retry_delay(attempt, &e.to_string());
                            tokio::select! {
                                _ = token.cancelled() => {
                                    state_writer.mark_dirty();
                                    return Err(if pause_flag.load(std::sync::atomic::Ordering::Relaxed) { "paused" } else { "cancelled" }.into());
                                }
                                _ = tokio::time::sleep(delay) => {}
                            }
                        }
                    }
                }
            }
        });
    }
    let mut first_err: Option<Box<dyn std::error::Error + Send + Sync>> = None;
    while let Some(joined) = set.join_next().await {
        match joined {
            Ok(Ok(())) => {}
            Ok(Err(e)) => {
                let msg = e.to_string();
                if msg != "paused" && msg != "cancelled" && first_err.is_none() {
                    first_err = Some(e);
                }
                token.cancel();
            }
            Err(e) => {
                if first_err.is_none() {
                    first_err = Some(Box::new(e));
                }
                token.cancel();
            }
        }
    }
    pause_watcher.abort();
    // Persist final piece state (data synced first) before reporting
    // pause/error; on success the state file is removed below.
    let state_result = state_writer.flush().await;
    let done = completed.load(std::sync::atomic::Ordering::Relaxed);
    if pause_flag.load(std::sync::atomic::Ordering::Relaxed) {
        reporter.report_final(done, buckets.snapshot());
        return Err("paused".into());
    }
    if let Some(e) = first_err {
        reporter.report_final(done, buckets.snapshot());
        return Err(e);
    }
    state_result?;
    writer.sync().await?;
    reporter.report_final(total, buckets.snapshot());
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

#[cfg(test)]
mod tests {
    use super::{refresh_resume_state, sanitize_filename, validators_match, ResumeState};

    #[test]
    fn strips_unix_traversal() {
        assert_eq!(sanitize_filename("../../etc/passwd"), "passwd");
        assert_eq!(sanitize_filename("../../.config/autostart/x.desktop"), "x.desktop");
        assert_eq!(sanitize_filename("/etc/passwd"), "passwd");
    }

    #[test]
    fn strips_windows_traversal() {
        assert_eq!(sanitize_filename("..\\..\\evil.exe"), "evil.exe");
        assert_eq!(sanitize_filename("C:\\Windows\\evil.dll"), "evil.dll");
        assert_eq!(sanitize_filename("\\\\server\\share\\file.zip"), "file.zip");
    }

    #[test]
    fn dot_only_and_hidden_names() {
        assert_eq!(sanitize_filename(".hidden"), "hidden");
        assert_eq!(sanitize_filename("..."), "download");
        assert_eq!(sanitize_filename(".."), "download");
        assert_eq!(sanitize_filename(""), "download");
        assert_eq!(sanitize_filename("  . .  "), "download");
    }

    #[test]
    fn preserves_normal_names() {
        assert_eq!(sanitize_filename("My File (final) v2.pdf"), "My File (final) v2.pdf");
        assert_eq!(sanitize_filename("বাংলা গান.mp3"), "বাংলা গান.mp3");
        assert_eq!(sanitize_filename("archive.tar.gz"), "archive.tar.gz");
    }

    #[test]
    fn windows_reserved() {
        assert_eq!(sanitize_filename("CON"), "_CON");
        assert_eq!(sanitize_filename("nul.txt"), "_nul.txt");
        assert_eq!(sanitize_filename("a<b>c:d\"e|f?g*h.txt"), "a_b_c_d_e_f_g_h.txt");
        assert_eq!(sanitize_filename("file.txt...  "), "file.txt");
    }

    #[test]
    fn control_chars_removed() {
        assert_eq!(sanitize_filename("ev\0il\nname.txt"), "evilname.txt");
    }

    #[test]
    fn long_names_capped_preserving_extension() {
        let long = format!("{}.zip", "a".repeat(300));
        let out = sanitize_filename(&long);
        assert_eq!(out.chars().count(), 200);
        assert!(out.ends_with(".zip"));
    }

    fn some(v: &str) -> Option<String> { Some(v.to_string()) }

    #[test]
    fn validator_matching() {
        // ETag match / mismatch (weak prefix ignored)
        assert!(validators_match(&some("\"abc\""), &None, &some("W/\"abc\""), &None));
        assert!(!validators_match(&some("\"abc\""), &None, &some("\"xyz\""), &None));
        // Last-Modified fallback when no ETags
        assert!(validators_match(&None, &some("Wed, 23 Dec 2026 08:00:00 GMT"), &None, &some("Wed, 23 Dec 2026 08:00:00 GMT")));
        assert!(!validators_match(&None, &some("Wed, 23 Dec 2026 08:00:00 GMT"), &None, &some("Wed, 23 Dec 2026 09:00:00 GMT")));
        // ETag disappears but Last-Modified still comparable
        assert!(validators_match(&some("\"abc\""), &some("Wed, 23 Dec 2026 08:00:00 GMT"), &None, &some("Wed, 23 Dec 2026 08:00:00 GMT")));
        // Stored validator, server now sends none: mismatch, restart fresh
        assert!(!validators_match(&some("\"abc\""), &None, &None, &None));
        assert!(!validators_match(&None, &some("Wed, 23 Dec 2026 08:00:00 GMT"), &None, &None));
        // Legacy state, no validators anywhere: URL+size behaviour kept
        assert!(validators_match(&None, &None, &None, &None));
        // Empty strings count as missing
        assert!(validators_match(&some(""), &None, &None, &None));
    }

    #[test]
    fn legacy_resume_state_deserializes() {
        let old = r#"{"url":"https://x/f.bin","total":1048576,"segments":8,"done":[1,2],"piece_size":262144,"pieces":[1,0,1]}"#;
        let st: ResumeState = serde_json::from_str(old).unwrap();
        assert!(st.etag.is_none() && st.last_modified.is_none());
        assert_eq!(st.pieces, vec![1, 0, 1]);
    }

    async fn serve_chunks(chunks: usize, chunk_len: usize, delay_ms: u64) -> String {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            let (mut sock, _) = listener.accept().await.unwrap();
            let mut buf = [0u8; 4096];
            let _ = sock.read(&mut buf).await;
            let total = chunks * chunk_len;
            let head = format!("HTTP/1.1 200 OK\r\nContent-Length: {total}\r\nConnection: close\r\n\r\n");
            sock.write_all(head.as_bytes()).await.unwrap();
            for _ in 0..chunks {
                if sock.write_all(&vec![7u8; chunk_len]).await.is_err() { return; }
                tokio::time::sleep(std::time::Duration::from_millis(delay_ms)).await;
            }
        });
        format!("http://{addr}/file.bin")
    }

    #[tokio::test]
    async fn single_pause_and_throttle() {
        use std::sync::atomic::{AtomicBool, Ordering};
        use std::sync::Arc;
        let dir = std::env::temp_dir();
        super::SPEED_LIMIT_BPS.store(0, Ordering::Relaxed);
        let url = serve_chunks(16, 64 * 1024, 30).await;
        let flag = Arc::new(AtomicBool::new(false));
        let flip = flag.clone();
        let dest = dir.join("ridm-single-pause-test.bin");
        let err = super::download_single(&url, &dest, &Vec::new(), flag, move |_| {
            flip.store(true, Ordering::Relaxed);
        })
        .await
        .unwrap_err();
        assert_eq!(err.to_string(), "paused");
        let size = std::fs::metadata(&dest).unwrap().len();
        assert!(size < 16 * 64 * 1024, "partial only, got {size}");
        let _ = std::fs::remove_file(&dest);
        super::SPEED_LIMIT_BPS.store(64 * 1024, Ordering::Relaxed);
        let url = serve_chunks(4, 32 * 1024, 0).await;
        let dest = dir.join("ridm-single-throttle-test.bin");
        let start = std::time::Instant::now();
        let bytes = super::download_single(
            &url,
            &dest,
            &Vec::new(),
            Arc::new(AtomicBool::new(false)),
            |_| {},
        )
        .await
        .unwrap();
        let elapsed = start.elapsed();
        super::SPEED_LIMIT_BPS.store(0, Ordering::Relaxed);
        assert_eq!(bytes, 128 * 1024);
        assert!(elapsed >= std::time::Duration::from_millis(900), "throttled, took {elapsed:?}");
        let _ = std::fs::remove_file(&dest);
    }



    /// Range-capable server whose HEAD omits Accept-Ranges.
    async fn serve_range_no_accept_ranges(total: u64, ignore_range: bool, wrong_range: bool) -> String {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            loop {
                let Ok((mut sock, _)) = listener.accept().await else { return };
                tokio::spawn(async move {
                    let mut buf = [0u8; 4096];
                    let n = sock.read(&mut buf).await.unwrap_or(0);
                    let req = String::from_utf8_lossy(&buf[..n]).to_string();
                    if req.starts_with("HEAD") {
                        let head = format!("HTTP/1.1 200 OK\r\nContent-Length: {total}\r\nConnection: close\r\n\r\n");
                        let _ = sock.write_all(head.as_bytes()).await;
                        return;
                    }
                    if ignore_range {
                        let head = format!("HTTP/1.1 200 OK\r\nContent-Length: {total}\r\nConnection: close\r\n\r\n");
                        let _ = sock.write_all(head.as_bytes()).await;
                        let _ = sock.write_all(&vec![3u8; total as usize]).await;
                        return;
                    }
                    let range = req.lines().find(|l| l.to_lowercase().starts_with("range:")).unwrap_or("").to_string();
                    let (start, end) = range.trim_start_matches(|c: char| !c.is_ascii_digit())
                        .split_once('-').map(|(a, b)| (a.parse::<u64>().unwrap_or(0), b.trim().parse::<u64>().unwrap_or(total - 1)))
                        .unwrap_or((0, total - 1));
                    let (cs, ce) = if wrong_range { (0, end) } else { (start, end) };
                    let head = format!("HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {cs}-{ce}/{total}\r\nConnection: close\r\n\r\n", end - start + 1);
                    let _ = sock.write_all(head.as_bytes()).await;
                    let body: Vec<u8> = (start..=end).map(|i| (i % 251) as u8).collect();
                    let _ = sock.write_all(&body).await;
                });
            }
        });
        format!("http://{addr}/file.bin")
    }

    #[tokio::test]
    async fn probe_confirms_range_without_accept_ranges() {
        let url = serve_range_no_accept_ranges(2 * 1024 * 1024, false, false).await;
        let probe = super::probe(&url).await.unwrap();
        assert!(probe.supports_range, "bytes=0-0 confirm should detect Range");
        assert_eq!(probe.size, Some(2 * 1024 * 1024));
    }

    #[tokio::test]
    async fn server_ignoring_range_falls_back_or_errors_cleanly() {
        // Probe sees no Range support -> single connection, correct file.
        let total = 1024 * 1024u64;
        let url = serve_range_no_accept_ranges(total, true, false).await;
        let probe = super::probe(&url).await.unwrap();
        assert!(!probe.supports_range);
        let dir = std::env::temp_dir().join(format!("ridm-norange-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let dest = dir.join("file.bin");
        let bytes = super::download_resumable(&url, &dest, 4, |_| {}).await.unwrap();
        assert_eq!(bytes, total);
        assert_eq!(std::fs::metadata(&dest).unwrap().len(), total);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn content_range_parsing() {
        assert_eq!(super::parse_content_range("bytes 10-19/100"), Some((10, 19, Some(100))));
        assert_eq!(super::parse_content_range("bytes 0-0/*"), Some((0, 0, None)));
        assert_eq!(super::parse_content_range("nonsense"), None);
    }


    #[tokio::test]
    async fn pause_then_resume_completes_with_correct_bytes() {
        use std::sync::atomic::{AtomicBool, Ordering};
        use std::sync::Arc;
        let total = 8 * 1024 * 1024u64;
        let url = serve_range_no_accept_ranges(total, false, false).await;
        let dir = std::env::temp_dir().join(format!("ridm-resume-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let dest = dir.join("file.bin");
        // First run: pause almost immediately (simulates kill/pause).
        let flag = Arc::new(AtomicBool::new(false));
        let flip = flag.clone();
        let err = super::download_resumable_control(
            &url, &dest, 4, Vec::new(), flag,
            move |p| { if p.downloaded > 0 { flip.store(true, Ordering::Relaxed); } },
        ).await.unwrap_err();
        assert_eq!(err.to_string(), "paused");
        assert!(dir.join(".ridm/file.bin.ridm.json").exists(), "resume state persisted");
        // Resume to completion and verify every byte.
        let bytes = super::download_resumable(&url, &dest, 4, |_| {}).await.unwrap();
        assert_eq!(bytes, total);
        let data = std::fs::read(&dest).unwrap();
        assert!(data.iter().enumerate().all(|(i, b)| *b == (i % 251) as u8),
            "resumed file bytes must match server pattern exactly");
        assert!(!dir.join(".ridm/file.bin.ridm.json").exists(), "state removed on completion");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn one_worker_failing_cancels_others_and_errors() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        // Every piece request gets 503 + Retry-After: 0, so retries
        // exhaust quickly; the download must error, not hang, and no
        // worker may keep running afterwards.
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let total = 4 * 1024 * 1024u64;
        tokio::spawn(async move {
            loop {
                let Ok((mut sock, _)) = listener.accept().await else { return };
                tokio::spawn(async move {
                    let mut buf = [0u8; 4096];
                    let n = sock.read(&mut buf).await.unwrap_or(0);
                    let req = String::from_utf8_lossy(&buf[..n]).to_string();
                    if req.starts_with("HEAD") {
                        let head = format!("HTTP/1.1 200 OK\r\nContent-Length: {total}\r\nAccept-Ranges: bytes\r\nConnection: close\r\n\r\n");
                        let _ = sock.write_all(head.as_bytes()).await;
                    } else {
                        let _ = sock.write_all(b"HTTP/1.1 503 Service Unavailable\r\nRetry-After: 0\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await;
                    }
                });
            }
        });
        let dir = std::env::temp_dir().join(format!("ridm-workerfail-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let dest = dir.join("file.bin");
        let started = std::time::Instant::now();
        let err = super::download_resumable(&format!("http://{addr}/file.bin"), &dest, 4, |_| {})
            .await.unwrap_err();
        assert!(err.to_string().contains("rate limiting"), "got: {err}");
        assert!(started.elapsed() < std::time::Duration::from_secs(10),
            "worker failure took {:?}", started.elapsed());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn pause_during_stall_returns_promptly() {
        use std::sync::atomic::{AtomicBool, Ordering};
        use std::sync::Arc;
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        // Server: HEAD ok with Range, GET sends a little then stalls.
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let total = 4 * 1024 * 1024u64;
        tokio::spawn(async move {
            loop {
                let Ok((mut sock, _)) = listener.accept().await else { return };
                tokio::spawn(async move {
                    let mut buf = [0u8; 4096];
                    let n = sock.read(&mut buf).await.unwrap_or(0);
                    let req = String::from_utf8_lossy(&buf[..n]).to_string();
                    if req.starts_with("HEAD") {
                        let head = format!("HTTP/1.1 200 OK\r\nContent-Length: {total}\r\nAccept-Ranges: bytes\r\nConnection: close\r\n\r\n");
                        let _ = sock.write_all(head.as_bytes()).await;
                        return;
                    }
                    let range = req.lines().find(|l| l.to_lowercase().starts_with("range:"))
                        .unwrap_or("").to_string();
                    let (start, end) = range.trim_start_matches(|c: char| !c.is_ascii_digit())
                        .split_once('-').map(|(a, b)| (a.parse::<u64>().unwrap_or(0), b.trim().parse::<u64>().unwrap_or(total - 1)))
                        .unwrap_or((0, total - 1));
                    let head = format!("HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {start}-{end}/{total}\r\nConnection: close\r\n\r\n", end - start + 1);
                    let _ = sock.write_all(head.as_bytes()).await;
                    let _ = sock.write_all(&vec![1u8; 1024]).await;
                    tokio::time::sleep(std::time::Duration::from_secs(60)).await;
                });
            }
        });
        let dir = std::env::temp_dir().join(format!("ridm-stall-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let dest = dir.join("file.bin");
        let flag = Arc::new(AtomicBool::new(false));
        let flip = flag.clone();
        tokio::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(400)).await;
            flip.store(true, Ordering::Relaxed);
        });
        let started = std::time::Instant::now();
        let err = super::download_resumable_control(
            &format!("http://{addr}/file.bin"), &dest, 4, Vec::new(), flag, |_| {},
        ).await.unwrap_err();
        assert_eq!(err.to_string(), "paused");
        assert!(started.elapsed() < std::time::Duration::from_secs(5),
            "pause during stall took {:?}", started.elapsed());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn refresh_updates_url_keeps_pieces() {
        let dir = std::env::temp_dir().join(format!("ridm-refresh-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join(".ridm")).unwrap();
        let dest = dir.join("file.bin");
        std::fs::write(&dest, vec![0u8; 100]).unwrap();
        let state = ResumeState {
            url: "https://old.example/file?sig=expired".into(),
            total: 100,
            segments: 0,
            done: vec![],
            piece_size: 25,
            pieces: vec![1, 1, 0, 0],
            etag: Some("\"abc\"".into()),
            last_modified: None,
        };
        std::fs::write(dir.join(".ridm/file.bin.ridm.json"), serde_json::to_string(&state).unwrap()).unwrap();
        let updated = refresh_resume_state(&dest, "https://new.example/file?sig=fresh", Some("\"abc\""), None).unwrap();
        assert!(updated);
        let saved: ResumeState = serde_json::from_str(&std::fs::read_to_string(dir.join(".ridm/file.bin.ridm.json")).unwrap()).unwrap();
        assert_eq!(saved.url, "https://new.example/file?sig=fresh");
        assert_eq!(saved.pieces, vec![1, 1, 0, 0]);
        assert_eq!(saved.total, 100);
        assert!(!refresh_resume_state(&dir.join("missing.bin"), "https://x.example/f", None, None).unwrap());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
