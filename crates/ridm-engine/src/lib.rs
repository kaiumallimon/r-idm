use futures_util::StreamExt;
use std::path::Path;
use tokio::fs::File;
use tokio::io::AsyncWriteExt;

pub struct Progress {
    pub downloaded: u64,
    pub total: Option<u64>,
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
pub async fn probe(url: &str) -> Result<Probe, Box<dyn std::error::Error + Send + Sync>> {
    let client = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(10))
        .build()?;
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
