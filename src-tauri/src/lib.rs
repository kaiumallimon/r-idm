use serde::Serialize;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{Emitter, Manager};

#[derive(Default)]
struct Controls(Mutex<HashMap<String, Arc<AtomicBool>>>);

/// Pairing token shared with the browser extension. The bridge rejects
/// any /download request that does not present it, so local programs
/// and web pages cannot push download dialogs into the app.
struct BridgeToken {
    token: Mutex<String>,
    path: PathBuf,
}

fn generate_token() -> String {
    use rand::RngCore;
    let mut bytes = [0u8; 24];
    rand::rng().fill_bytes(&mut bytes);
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn save_token(path: &PathBuf, token: &str) {
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    #[cfg(unix)]
    {
        use std::io::Write;
        use std::os::unix::fs::OpenOptionsExt;
        if let Ok(mut f) = std::fs::OpenOptions::new()
            .write(true).create(true).truncate(true).mode(0o600).open(path)
        {
            let _ = f.write_all(token.as_bytes());
        }
    }
    #[cfg(not(unix))]
    {
        let _ = std::fs::write(path, token);
    }
}

fn load_or_create_token(path: PathBuf) -> BridgeToken {
    let existing = std::fs::read_to_string(&path)
        .map(|t| t.trim().to_string())
        .unwrap_or_default();
    let token = if existing.len() >= 32 {
        existing
    } else {
        let t = generate_token();
        save_token(&path, &t);
        t
    };
    BridgeToken { token: Mutex::new(token), path }
}

fn token_matches(provided: Option<&str>, expected: &str) -> bool {
    let Some(provided) = provided else { return false };
    let (a, b) = (provided.as_bytes(), expected.as_bytes());
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for i in 0..a.len() {
        diff |= a[i] ^ b[i];
    }
    diff == 0
}

/// Only browser-extension origins may talk to the bridge. Requests with
/// no Origin (curl, local tools) still need the pairing token.
fn origin_allowed(origin: Option<&str>) -> bool {
    match origin {
        None => true,
        Some(o) => o.starts_with("chrome-extension://") || o.starts_with("moz-extension://"),
    }
}

#[tauri::command]
fn get_bridge_token(state: tauri::State<'_, Arc<BridgeToken>>) -> String {
    state.token.lock().unwrap().clone()
}

#[tauri::command]
fn regenerate_bridge_token(state: tauri::State<'_, Arc<BridgeToken>>) -> String {
    let token = generate_token();
    save_token(&state.path, &token);
    *state.token.lock().unwrap() = token.clone();
    token
}

#[derive(Serialize, Clone)]
struct ProbeResult {
    filename: String,
    size: Option<u64>,
    supports_range: bool,
    content_type: Option<String>,
    final_url: String,
    etag: Option<String>,
    last_modified: Option<String>,
}

#[derive(Serialize, Clone)]
struct ProgressEvent {
    id: String,
    downloaded: u64,
    total: Option<u64>,
    segments: Vec<(u64, u64)>,
    status: String,
    error: Option<String>,
}


/// Validate a frontend-supplied destination path: reject any `..`
/// component (path traversal out of the chosen download directory) and
/// basename-sanitize the final component. The parent directory itself is
/// the user's chosen download folder plus category, so it is kept as-is.
/// Expand a leading "~" so a literal tilde folder is never created
/// relative to the app working directory.
fn expand_tilde(dest: &str) -> Option<String> {
    if dest == "~" || dest.starts_with("~/") || dest.starts_with("~\\") {
        let home = std::env::var("HOME").or_else(|_| std::env::var("USERPROFILE")).unwrap_or_default();
        if home.is_empty() { return None; }
        Some(format!("{}{}", home, dest[1..].replace('\\', "/")))
    } else {
        Some(dest.to_string())
    }
}

/// Directory form of safe_dest: tilde-expanded, ".." rejected, no
/// filename sanitizing (the path itself is the directory).
fn safe_dir(dir: &str) -> Option<PathBuf> {
    use std::path::Component;
    let path = PathBuf::from(expand_tilde(dir)?);
    if path.components().any(|c| matches!(c, Component::ParentDir)) {
        return None;
    }
    Some(path)
}

fn safe_dest(dest: &str) -> Option<PathBuf> {
    use std::path::Component;
    let expanded = expand_tilde(dest)?;
    let path = PathBuf::from(&expanded);
    if path.components().any(|c| matches!(c, Component::ParentDir)) {
        return None;
    }
    let name = path.file_name().and_then(|n| n.to_str())?;
    let safe = ridm_engine::sanitize_filename(name);
    Some(match path.parent() {
        Some(parent) if !parent.as_os_str().is_empty() => parent.join(safe),
        _ => PathBuf::from(safe),
    })
}

/// Strip CR/LF and other control characters so a forwarded header value
/// can never inject extra headers, trim, and cap its length.
fn clean_header_value(value: Option<String>, max_len: usize) -> Option<String> {
    let cleaned: String = value?.chars().filter(|c| !c.is_control()).take(max_len).collect();
    let cleaned = cleaned.trim().to_string();
    if cleaned.is_empty() { None } else { Some(cleaned) }
}

/// Referer is only forwarded when it is a plain http(s) URL.
fn clean_referer(value: Option<String>) -> Option<String> {
    let v = clean_header_value(value, 2048)?;
    if v.starts_with("http://") || v.starts_with("https://") { Some(v) } else { None }
}

fn build_headers(cookie: Option<String>, referer: Option<String>, user_agent: Option<String>) -> Vec<(String, String)> {
    let mut headers = Vec::new();
    if let Some(c) = clean_header_value(cookie, 16384) { headers.push(("Cookie".to_string(), c)); }
    if let Some(r) = clean_referer(referer) { headers.push(("Referer".to_string(), r)); }
    if let Some(u) = clean_header_value(user_agent, 512) { headers.push(("User-Agent".to_string(), u)); }
    headers
}

#[tauri::command]
async fn probe_url(url: String, cookie: Option<String>, referer: Option<String>, user_agent: Option<String>) -> Result<ProbeResult, String> {
    let headers = build_headers(cookie, referer, user_agent);
    let p = ridm_engine::probe_with(&url, &headers).await.map_err(|e| e.to_string())?;
    Ok(ProbeResult {
        filename: ridm_engine::sanitize_filename(&p.filename),
        size: p.size,
        supports_range: p.supports_range,
        content_type: p.content_type,
        final_url: p.final_url,
        etag: p.etag,
        last_modified: p.last_modified,
    })
}

#[tauri::command]
async fn start_download(
    app: tauri::AppHandle,
    controls: tauri::State<'_, Controls>,
    id: String,
    url: String,
    dest: String,
    segments: u32,
    cookie: Option<String>,
    referer: Option<String>,
    user_agent: Option<String>,
) -> Result<(), String> {
    let dest = safe_dest(&dest).ok_or("Invalid download path")?;
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let flag = Arc::new(AtomicBool::new(false));
    controls.0.lock().unwrap().insert(id.clone(), flag.clone());
    tokio::spawn(async move {
        let app2 = app.clone();
        let id2 = id.clone();
        let result = ridm_engine::download_resumable_control(&url, &dest, segments, build_headers(cookie, referer, user_agent), flag, move |p| {
            let _ = app2.emit(
                "download-progress",
                ProgressEvent {
                    id: id2.clone(),
                    downloaded: p.downloaded,
                    total: p.total,
                    segments: p.segments,
                    status: "downloading".into(),
                    error: None,
                },
            );
        })
        .await;
        let (status, error) = match result {
            Ok(_) => ("completed".to_string(), None),
            Err(e) if e.to_string() == "paused" => ("paused".to_string(), None),
            Err(e) => ("failed".to_string(), Some(e.to_string())),
        };
        let _ = app.emit(
            "download-progress",
            ProgressEvent { id, downloaded: 0, total: None, segments: Vec::new(), status, error },
        );
    });
    Ok(())
}

/// Refresh an expired link: point the resume state for `dest` at a new
/// URL for the same file so existing pieces are reused. Validation that
/// the new URL is the same file (size/ETag) happens in the frontend
/// after probing; here we only guard the path and URL scheme.
#[tauri::command]
fn refresh_resume_url(dest: String, new_url: String, etag: Option<String>, last_modified: Option<String>) -> Result<bool, String> {
    if !(new_url.starts_with("http://") || new_url.starts_with("https://")) {
        return Err("Only http and https links are supported".into());
    }
    let dest = safe_dest(&dest).ok_or("Invalid download path")?;
    ridm_engine::refresh_resume_state(&dest, &new_url, etag.as_deref(), last_modified.as_deref())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn set_speed_limit(kbps: u64) {
    ridm_engine::SPEED_LIMIT_BPS.store(kbps * 1024, Ordering::Relaxed);
}

#[tauri::command]
fn pause_download(controls: tauri::State<'_, Controls>, id: String) {
    if let Some(flag) = controls.0.lock().unwrap().get(&id) {
        flag.store(true, Ordering::Relaxed);
    }
}

#[tauri::command]
fn delete_download(dest: String) -> Result<(), String> {
    let path = safe_dest(&dest).ok_or("Invalid download path")?;
    let _ = std::fs::remove_file(&path);
    let state = path.parent().map(|p| p.join(".ridm")).unwrap_or_default().join(format!(
        "{}.ridm.json",
        path.file_name().and_then(|n| n.to_str()).unwrap_or("download")
    ));
    let _ = std::fs::remove_file(state);
    Ok(())
}

#[derive(Serialize)]
struct FileCheck {
    exists: bool,
    resumable: bool,
    size: u64,
}

#[tauri::command]
fn check_file(dest: String) -> FileCheck {
    let Some(path) = safe_dest(&dest) else {
        return FileCheck { exists: false, resumable: false, size: 0 };
    };
    let meta = std::fs::metadata(&path).ok();
    let state = path.parent().map(|p| p.join(".ridm")).unwrap_or_default().join(format!(
        "{}.ridm.json",
        path.file_name().and_then(|n| n.to_str()).unwrap_or("download")
    ));
    FileCheck {
        exists: meta.is_some(),
        resumable: state.exists(),
        size: meta.map(|m| m.len()).unwrap_or(0),
    }
}


#[derive(Serialize)]
struct DiskSpace {
    free_bytes: u64,
    total_bytes: u64,
}

/// Free/total bytes of the filesystem holding `dir`. Walks up to the
/// nearest existing ancestor so a not-yet-created download folder works.
#[tauri::command]
fn disk_space(dir: String) -> Result<DiskSpace, String> {
    let mut path = safe_dir(&dir).ok_or("Invalid download folder")?;
    while !path.exists() {
        if !path.pop() {
            return Err("Download folder not found".into());
        }
    }
    disk_space_at(&path)
}

#[cfg(unix)]
fn disk_space_at(path: &std::path::Path) -> Result<DiskSpace, String> {
    use std::os::unix::ffi::OsStrExt;
    let c_path = std::ffi::CString::new(path.as_os_str().as_bytes())
        .map_err(|_| "Invalid download folder")?;
    // SAFETY: statvfs writes into the zeroed struct; c_path is a valid
    // NUL-terminated string for the duration of the call.
    let mut stat: libc::statvfs = unsafe { std::mem::zeroed() };
    let rc = unsafe { libc::statvfs(c_path.as_ptr(), &mut stat) };
    if rc != 0 {
        return Err(std::io::Error::last_os_error().to_string());
    }
    let block = stat.f_frsize as u64;
    Ok(DiskSpace {
        free_bytes: stat.f_bavail as u64 * block,
        total_bytes: stat.f_blocks as u64 * block,
    })
}

#[cfg(windows)]
fn disk_space_at(path: &std::path::Path) -> Result<DiskSpace, String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    let mut free_to_caller: u64 = 0;
    let mut total: u64 = 0;
    let mut free: u64 = 0;
    // SAFETY: wide is NUL-terminated; out-pointers are valid locals.
    let ok = unsafe {
        GetDiskFreeSpaceExW(
            wide.as_ptr(),
            &mut free_to_caller,
            &mut total,
            &mut free,
        )
    };
    if ok == 0 {
        return Err(std::io::Error::last_os_error().to_string());
    }
    Ok(DiskSpace { free_bytes: free_to_caller, total_bytes: total })
}

#[cfg(not(any(unix, windows)))]
fn disk_space_at(_path: &std::path::Path) -> Result<DiskSpace, String> {
    Err("Disk space is not supported on this platform".into())
}

#[derive(Serialize)]
struct FileState {
    exists: bool,
    size: u64,
}

/// Batch existence/size check for the storage scan. Paths go through
/// safe_dest (tilde expansion, ".." rejected, filename sanitized) and
/// symlink_metadata, so a symlink is reported as itself, never followed.
/// At most 500 paths per call; extras are ignored.
#[tauri::command]
fn file_states(paths: Vec<String>) -> Vec<FileState> {
    paths
        .into_iter()
        .take(500)
        .map(|dest| {
            let Some(path) = safe_dest(&dest) else {
                return FileState { exists: false, size: 0 };
            };
            match std::fs::symlink_metadata(&path) {
                Ok(meta) => FileState {
                    exists: true,
                    size: if meta.is_file() { meta.len() } else { 0 },
                },
                Err(_) => FileState { exists: false, size: 0 },
            }
        })
        .collect()
}

#[tauri::command]
fn replace_file(from: String, to: String) -> Result<(), String> {
    let from = safe_dest(&from).ok_or("Invalid download path")?;
    let to = safe_dest(&to).ok_or("Invalid download path")?;
    std::fs::rename(&from, &to).map_err(|e| e.to_string())
}

/// Rename without ever overwriting: fails if the destination exists.
/// Used by the UI rename flow; safe-overwrite completion keeps replace_file.
fn rename_no_overwrite(from: &std::path::Path, to: &std::path::Path) -> Result<(), String> {
    if from == to {
        return Ok(());
    }
    if let (Ok(a), Ok(b)) = (from.canonicalize(), to.canonicalize()) {
        if a == b {
            return Ok(());
        }
    }
    if to.symlink_metadata().is_ok() {
        return Err("A file with that name already exists".to_string());
    }
    if let Some(parent) = to.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    // hard_link fails atomically if the destination appeared in the meantime,
    // so a race cannot turn this into a silent overwrite on the same volume.
    match std::fs::hard_link(from, to) {
        Ok(()) => std::fs::remove_file(from).map_err(|e| e.to_string()),
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
            Err("A file with that name already exists".to_string())
        }
        Err(_) => {
            // Cross-volume or filesystem without hard links: re-check, then rename.
            if to.symlink_metadata().is_ok() {
                return Err("A file with that name already exists".to_string());
            }
            std::fs::rename(from, to).map_err(|e| e.to_string())
        }
    }
}

#[tauri::command]
fn rename_file(from: String, to: String) -> Result<(), String> {
    let from = safe_dest(&from).ok_or("Invalid download path")?;
    let to = safe_dest(&to).ok_or("Invalid download path")?;
    rename_no_overwrite(&from, &to)
}



fn urlencoding(s: &str) -> String { s.bytes().map(|b| match b { b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(), _ => format!("%{b:02X}") }).collect() }


/// Bridge request limits. The extension payload is small (URL, filename,
/// referer, user-agent and a cookie capped at 16 KiB when forwarded), but
/// a long cookie can still push the JSON body well past one TCP read.
/// 1 MiB total is generous headroom while bounding memory per connection.
const BRIDGE_MAX_HEADER_BYTES: usize = 64 * 1024;
const BRIDGE_MAX_REQUEST_BYTES: usize = 1024 * 1024;
const BRIDGE_READ_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(5);

#[derive(Debug)]
enum BridgeReadError {
    BadRequest(Option<String>),
    TooLarge(Option<String>),
}

impl BridgeReadError {
    fn head(&self) -> Option<&str> {
        match self {
            Self::BadRequest(head) | Self::TooLarge(head) => head.as_deref(),
        }
    }

    fn status(&self) -> &'static str {
        match self {
            Self::BadRequest(_) => "400 Bad Request",
            Self::TooLarge(_) => "413 Payload Too Large",
        }
    }

    fn body(&self) -> &'static str {
        match self {
            Self::BadRequest(_) => "{\"ok\":false,\"error\":\"bad request\"}",
            Self::TooLarge(_) => "{\"ok\":false,\"error\":\"request too large\"}",
        }
    }
}

/// Locate the blank line ending the headers. Returns the header length
/// (excluding the separator) and the separator length.
fn bridge_header_end(buf: &[u8]) -> Option<(usize, usize)> {
    let crlf = buf.windows(4).position(|w| w == b"\r\n\r\n").map(|i| (i, 4));
    let lf = buf.windows(2).position(|w| w == b"\n\n").map(|i| (i, 2));
    match (crlf, lf) {
        (Some(a), Some(b)) => Some(if a.0 <= b.0 { a } else { b }),
        (Some(a), None) => Some(a),
        (None, Some(b)) => Some(b),
        (None, None) => None,
    }
}

fn parse_bridge_content_length(head: &str) -> Result<usize, BridgeReadError> {
    let mut length: Option<usize> = None;
    for line in head.lines().skip(1) {
        let Some((name, value)) = line.split_once(':') else { continue };
        if name.trim().eq_ignore_ascii_case("transfer-encoding") {
            // The extension always sends Content-Length; chunked bodies
            // are not supported and must not be silently truncated.
            return Err(BridgeReadError::BadRequest(Some(head.to_string())));
        }
        if name.trim().eq_ignore_ascii_case("content-length") {
            let parsed: usize = value
                .trim()
                .parse()
                .map_err(|_| BridgeReadError::BadRequest(Some(head.to_string())))?;
            if length.is_some_and(|existing| existing != parsed) {
                return Err(BridgeReadError::BadRequest(Some(head.to_string())));
            }
            length = Some(parsed);
        }
    }
    Ok(length.unwrap_or(0))
}

/// Read one complete bridge request: headers up to the blank line, then
/// exactly Content-Length body bytes, however the bytes arrive split
/// across TCP reads. Requests with no Content-Length (GET /ping,
/// OPTIONS preflight) finish at the header terminator.
fn read_bridge_request<R: std::io::Read>(reader: &mut R) -> Result<String, BridgeReadError> {
    let mut buf: Vec<u8> = Vec::new();
    let mut chunk = [0u8; 8192];
    let mut needed: Option<usize> = None;

    loop {
        if let Some(total) = needed {
            if buf.len() >= total {
                buf.truncate(total);
                return Ok(String::from_utf8_lossy(&buf).to_string());
            }
        }
        let n = match reader.read(&mut chunk) {
            Ok(0) => {
                // Peer closed before the request was complete.
                let head = if buf.is_empty() {
                    None
                } else {
                    Some(String::from_utf8_lossy(&buf).to_string())
                };
                return Err(BridgeReadError::BadRequest(head));
            }
            Ok(n) => n,
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => {
                let head = if buf.is_empty() {
                    None
                } else {
                    Some(String::from_utf8_lossy(&buf).to_string())
                };
                return Err(BridgeReadError::BadRequest(head));
            }
        };
        buf.extend_from_slice(&chunk[..n]);

        if needed.is_none() {
            match bridge_header_end(&buf) {
                Some((header_len, separator_len)) => {
                    if header_len > BRIDGE_MAX_HEADER_BYTES {
                        let head = String::from_utf8_lossy(&buf[..header_len]).to_string();
                        return Err(BridgeReadError::TooLarge(Some(head)));
                    }
                    let head = String::from_utf8_lossy(&buf[..header_len]).to_string();
                    let body_len = parse_bridge_content_length(&head)?;
                    let total = header_len + separator_len + body_len;
                    if total > BRIDGE_MAX_REQUEST_BYTES {
                        return Err(BridgeReadError::TooLarge(Some(head)));
                    }
                    needed = Some(total);
                }
                None => {
                    if buf.len() > BRIDGE_MAX_HEADER_BYTES {
                        let head = String::from_utf8_lossy(&buf).to_string();
                        return Err(BridgeReadError::TooLarge(Some(head)));
                    }
                }
            }
        }
        if buf.len() > BRIDGE_MAX_REQUEST_BYTES {
            let head = bridge_header_end(&buf)
                .map(|(header_len, _)| String::from_utf8_lossy(&buf[..header_len]).to_string());
            return Err(BridgeReadError::TooLarge(head));
        }
    }
}

fn start_bridge(app: tauri::AppHandle, bridge: Arc<BridgeToken>) {
    std::thread::spawn(move || {
        let listener = match std::net::TcpListener::bind("127.0.0.1:17322") {
            Ok(l) => l,
            Err(_) => return,
        };
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { continue };
            let app = app.clone();
            let bridge = bridge.clone();
            std::thread::spawn(move || {
                use std::io::Write;
                let _ = stream.set_read_timeout(Some(BRIDGE_READ_TIMEOUT));
                let _ = stream.set_write_timeout(Some(BRIDGE_READ_TIMEOUT));
                let read_result = read_bridge_request(&mut stream);
                let req_head = match &read_result {
                    Ok(req) => req.clone(),
                    Err(e) => e.head().unwrap_or("").to_string(),
                };
                let header = |name: &str| -> Option<String> {
                    req_head.lines().skip(1).take_while(|l| !l.is_empty()).find_map(|l| {
                        let (k, v) = l.split_once(':')?;
                        if k.trim().eq_ignore_ascii_case(name) {
                            Some(v.trim().to_string())
                        } else {
                            None
                        }
                    })
                };
                let origin = header("origin");
                let cors = match &origin {
                    Some(o) if origin_allowed(Some(o)) => {
                        format!("Access-Control-Allow-Origin: {o}\r\n")
                    }
                    _ => String::new(),
                };
                let mut respond = |status: &str, body: &str| {
                    let _ = stream.write_all(format!("HTTP/1.1 {status}\r\nContent-Type: application/json\r\n{cors}Access-Control-Allow-Methods: POST, GET, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type, X-RIDM-Token\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).as_bytes());
                };
                if !origin_allowed(origin.as_deref()) {
                    respond("403 Forbidden", "{\"ok\":false,\"error\":\"origin not allowed\"}");
                    return;
                }
                let req = match read_result {
                    Ok(req) => req,
                    Err(e) => {
                        respond(e.status(), e.body());
                        return;
                    }
                };
                if req.starts_with("OPTIONS") { respond("204 No Content", ""); return; }
                if req.starts_with("GET /ping") { respond("200 OK", "{\"app\":\"r-idm\"}"); return; }
                if req.starts_with("POST /download") {
                    let expected = bridge.token.lock().unwrap().clone();
                    if !token_matches(header("x-ridm-token").as_deref(), &expected) {
                        respond("401 Unauthorized", "{\"ok\":false,\"error\":\"pairing required\"}");
                        return;
                    }
                    let body = req.split("\r\n\r\n").nth(1).unwrap_or("");
                    #[derive(serde::Deserialize)]
                    struct In { url: String, filename: Option<String>, cookie: Option<String>, referer: Option<String>, #[serde(rename = "userAgent")] user_agent: Option<String> }
                    if let Ok(input) = serde_json::from_str::<In>(body) {
                        if input.url.starts_with("http://") || input.url.starts_with("https://") {
                            let label = format!("capture-{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0));
                            let mut q = format!("capture.html?url={}", urlencoding(&input.url));
                            if let Some(f) = &input.filename { q.push_str(&format!("&filename={}", urlencoding(&ridm_engine::sanitize_filename(f)))); }
                            if let Some(c) = &input.cookie { q.push_str(&format!("&cookie={}", urlencoding(c))); }
                            if let Some(r) = clean_referer(input.referer.clone()) { q.push_str(&format!("&referer={}", urlencoding(&r))); }
                            if let Some(u) = clean_header_value(input.user_agent.clone(), 512) { q.push_str(&format!("&userAgent={}", urlencoding(&u))); }
                            let _ = tauri::WebviewWindowBuilder::new(&app, label, tauri::WebviewUrl::App(q.into()))
                                .title("R-IDM")
                                .inner_size(460.0, 540.0)
                                .resizable(false)
                                .maximizable(false)
                                .minimizable(false)
                                .always_on_top(true)
                                .center()
                                .build();
                            respond("200 OK", "{\"ok\":true}");
                            return;
                        }
                    }
                    respond("400 Bad Request", "{\"ok\":false}");
                    return;
                }
                respond("404 Not Found", "{\"ok\":false}");
            });
        }
    });
}


/// Stream a file through a hash (SHA-256 / SHA-1 / MD5) without loading
/// it into memory. Runs on a blocking thread so the UI never freezes.
fn hash_file(path: &std::path::Path, algo: &str) -> Result<String, String> {
    use sha1::Digest as _;
    use std::io::Read;
    let mut file = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let mut buf = [0u8; 65536];
    macro_rules! run {
        ($h:expr) => {{
            let mut h = $h;
            loop {
                let n = file.read(&mut buf).map_err(|e| e.to_string())?;
                if n == 0 { break; }
                h.update(&buf[..n]);
            }
            h.finalize().iter().map(|b| format!("{b:02x}")).collect::<String>()
        }};
    }
    Ok(match algo {
        "sha256" => run!(sha2::Sha256::new()),
        "sha1" => run!(sha1::Sha1::new()),
        "md5" => run!(md5::Md5::new()),
        _ => return Err(format!("Unsupported checksum algorithm: {algo}")),
    })
}

#[tauri::command]
async fn checksum_file(path: String, algo: String) -> Result<String, String> {
    let dest = safe_dest(&path).ok_or("Invalid file path")?;
    tokio::task::spawn_blocking(move || hash_file(&dest, &algo))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn default_download_dir() -> String {
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .unwrap_or_default();
    format!("{home}/Downloads")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, None))
        .setup(|app| {
            use tauri::menu::{Menu, MenuItem};
            use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
            let show = MenuItem::with_id(app, "show", "Show R-IDM", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &quit])?;
            let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/128x128.png"))
                .expect("app icon");
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.set_icon(icon.clone());
            }
            TrayIconBuilder::with_id("main")
                .icon(icon)
                .tooltip("R-IDM")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                        let app = tray.app_handle();
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                })
                .build(app)?;
            let token_path = app.path().app_data_dir()
                .map(|d| d.join("bridge-token.txt"))
                .unwrap_or_else(|_| PathBuf::from("bridge-token.txt"));
            let bridge = Arc::new(load_or_create_token(token_path));
            app.manage(bridge.clone());
            start_bridge(app.handle().clone(), bridge);
            Ok(())
        })
        .on_window_event(|window, event| {
            // Only the main window hides to the tray. Capture windows
            // must be destroyed on close: hiding them kept a WebView2
            // process (and its memory) alive per captured download.
            if window.label() == "main" {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .manage(Controls::default())
        .invoke_handler(tauri::generate_handler![
            probe_url,
            start_download,
            pause_download,
            set_speed_limit,
            delete_download,
            check_file,
            replace_file,
            rename_file,
            default_download_dir,
            get_bridge_token,
            regenerate_bridge_token,
            refresh_resume_url,
            checksum_file,
            disk_space,
            file_states
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod bridge_tests {
    use super::{
        build_headers, clean_referer, disk_space, file_states, hash_file, origin_allowed,
        read_bridge_request, rename_no_overwrite, token_matches, BridgeReadError,
    };

    #[test]
    fn disk_and_file_states() {
        let dir = std::env::temp_dir().join(format!("ridm-disk-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("a.bin");
        std::fs::write(&file, [0u8; 1234]).unwrap();

        let space = disk_space(dir.to_string_lossy().into_owned()).unwrap();
        assert!(space.total_bytes > 0);
        assert!(space.free_bytes <= space.total_bytes);

        let states = file_states(vec![
            file.to_string_lossy().into_owned(),
            dir.join("gone.bin").to_string_lossy().into_owned(),
            "../escape.bin".into(),
        ]);
        assert!(states[0].exists && states[0].size == 1234);
        assert!(!states[1].exists && states[1].size == 0);
        assert!(!states[2].exists);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn rename_never_overwrites() {
        let dir = std::env::temp_dir().join(format!("ridm-rename-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let a = dir.join("a.txt");
        let b = dir.join("b.txt");
        std::fs::write(&a, b"aaa").unwrap();
        std::fs::write(&b, b"bbb").unwrap();
        // Existing destination: error, both files untouched.
        let err = rename_no_overwrite(&a, &b).unwrap_err();
        assert!(err.contains("already exists"), "{err}");
        assert_eq!(std::fs::read(&a).unwrap(), b"aaa");
        assert_eq!(std::fs::read(&b).unwrap(), b"bbb");
        // Same name: no-op success.
        rename_no_overwrite(&a, &a).unwrap();
        assert_eq!(std::fs::read(&a).unwrap(), b"aaa");
        // New category folder that does not exist yet: created.
        let c = dir.join("Video").join("a.txt");
        rename_no_overwrite(&a, &c).unwrap();
        assert_eq!(std::fs::read(&c).unwrap(), b"aaa");
        assert!(!a.exists());
        let _ = std::fs::remove_dir_all(&dir);
    }


    #[test]
    fn forwarded_header_rules() {
        let evil = format!("https://example.com/page{}X-Evil: 1", char::from(13));
        let h = build_headers(None, Some(evil), Some(format!("UA{}X-Evil: 1", char::from(10))));
        assert!(h.iter().all(|(_, v)| !v.chars().any(|c| c.is_control())));
        assert_eq!(h[0].0, "Referer");
        assert_eq!(h[1].0, "User-Agent");
        assert!(clean_referer(Some("javascript:alert(1)".into())).is_none());
        assert!(clean_referer(Some("file:///etc/passwd".into())).is_none());
        assert!(clean_referer(Some("  https://example.com/  ".into())).is_some());
        let h = build_headers(None, None, Some("x".repeat(2000)));
        assert_eq!(h[0].1.len(), 512);
    }

    #[test]
    fn origin_rules() {
        assert!(origin_allowed(None));
        assert!(origin_allowed(Some("chrome-extension://abcdefghijklmnop")));
        assert!(origin_allowed(Some("moz-extension://some-id")));
        assert!(!origin_allowed(Some("https://evil.example")));
        assert!(!origin_allowed(Some("http://127.0.0.1:17322")));
        assert!(!origin_allowed(Some("null")));
    }

    #[test]
    fn checksum_known_vectors() {
        let dir = std::env::temp_dir().join(format!("ridm-hash-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("abc.txt");
        std::fs::write(&f, b"abc").unwrap();
        assert_eq!(hash_file(&f, "sha256").unwrap(), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        assert_eq!(hash_file(&f, "sha1").unwrap(), "a9993e364706816aba3e25717850c26c9cd0d89d");
        assert_eq!(hash_file(&f, "md5").unwrap(), "900150983cd24fb0d6963f7d28e17f72");
        assert!(hash_file(&f, "crc32").is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn token_rules() {
        assert!(token_matches(Some("abc123"), "abc123"));
        assert!(!token_matches(Some("abc124"), "abc123"));
        assert!(!token_matches(Some("abc12"), "abc123"));
        assert!(!token_matches(None, "abc123"));
        assert!(!token_matches(Some(""), "abc123"));
    }

    #[test]
    fn bridge_reads_split_and_large_requests() {
        use std::io::Read;

        // Reader that hands back at most `max` bytes per call, simulating
        // a request split across many TCP segments.
        struct ChunkReader<'a> {
            data: &'a [u8],
            pos: usize,
            max: usize,
        }
        impl Read for ChunkReader<'_> {
            fn read(&mut self, out: &mut [u8]) -> std::io::Result<usize> {
                let remaining = &self.data[self.pos..];
                let n = remaining.len().min(out.len()).min(self.max);
                out[..n].copy_from_slice(&remaining[..n]);
                self.pos += n;
                Ok(n)
            }
        }

        // Split headers and body, 3 bytes at a time.
        let body = "{\"url\":\"https://example.com/file.zip\"}";
        let raw = format!(
            "POST /download HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: {}\r\n\r\n{body}",
            body.len()
        );
        let mut reader = ChunkReader { data: raw.as_bytes(), pos: 0, max: 3 };
        let req = read_bridge_request(&mut reader).unwrap();
        assert!(req.ends_with(body), "{req}");

        // Long cookie: total request well past the old single 64 KiB read.
        let cookie = "x".repeat(100 * 1024);
        let body = format!("{{\"url\":\"https://example.com/f.zip\",\"cookie\":\"{cookie}\"}}");
        let raw = format!(
            "POST /download HTTP/1.1\r\nContent-Length: {}\r\n\r\n{body}",
            body.len()
        );
        assert!(raw.len() > 65536);
        let mut reader = ChunkReader { data: raw.as_bytes(), pos: 0, max: 8192 };
        let req = read_bridge_request(&mut reader).unwrap();
        assert_eq!(req.len(), raw.len());
        assert!(req.ends_with(&cookie) || req.contains(&cookie));

        // Content-Length is exact: trailing bytes are not part of the body.
        let raw = "POST /download HTTP/1.1\r\nContent-Length: 3\r\n\r\nabcXYZ";
        let mut reader = ChunkReader { data: raw.as_bytes(), pos: 0, max: 8192 };
        let req = read_bridge_request(&mut reader).unwrap();
        assert!(req.ends_with("abc"), "{req}");
        assert!(!req.contains("XYZ"));

        // No body: GET /ping and OPTIONS finish at the header terminator.
        let raw = "GET /ping HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n";
        let mut reader = ChunkReader { data: raw.as_bytes(), pos: 0, max: 5 };
        assert_eq!(read_bridge_request(&mut reader).unwrap(), raw);
    }

    #[test]
    fn bridge_rejects_bad_and_oversize_requests() {
        use std::io::Cursor;

        // Malformed Content-Length.
        let raw = "POST /download HTTP/1.1\r\nContent-Length: abc\r\n\r\n{}";
        let err = read_bridge_request(&mut Cursor::new(raw.as_bytes())).unwrap_err();
        assert!(matches!(err, BridgeReadError::BadRequest(_)), "{err:?}");
        assert_eq!(err.status(), "400 Bad Request");

        // Body shorter than Content-Length, then EOF.
        let raw = "POST /download HTTP/1.1\r\nContent-Length: 100\r\n\r\n{}";
        let err = read_bridge_request(&mut Cursor::new(raw.as_bytes())).unwrap_err();
        assert!(matches!(err, BridgeReadError::BadRequest(_)), "{err:?}");

        // Declared body over the 1 MiB cap: rejected from the headers
        // alone, without waiting for the body to arrive.
        let raw = "POST /download HTTP/1.1\r\nContent-Length: 2000000\r\n\r\n";
        let err = read_bridge_request(&mut Cursor::new(raw.as_bytes())).unwrap_err();
        assert!(matches!(err, BridgeReadError::TooLarge(_)), "{err:?}");
        assert_eq!(err.status(), "413 Payload Too Large");

        // Headers over the 64 KiB cap with no terminator.
        let raw = format!("POST /download HTTP/1.1\r\nX-Pad: {}\r\n", "y".repeat(70 * 1024));
        let err = read_bridge_request(&mut Cursor::new(raw.as_bytes())).unwrap_err();
        assert!(matches!(err, BridgeReadError::TooLarge(_)), "{err:?}");
    }
}
