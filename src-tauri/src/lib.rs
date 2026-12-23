use serde::Serialize;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{Emitter, Manager};

#[derive(Default)]
struct Controls(Mutex<HashMap<String, Arc<AtomicBool>>>);

#[derive(Serialize, Clone)]
struct ProbeResult {
    filename: String,
    size: Option<u64>,
    supports_range: bool,
    content_type: Option<String>,
    final_url: String,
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
fn safe_dest(dest: &str) -> Option<PathBuf> {
    use std::path::Component;
    let path = PathBuf::from(dest);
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

#[tauri::command]
async fn probe_url(url: String, cookie: Option<String>) -> Result<ProbeResult, String> {
    let headers = cookie.map(|c| vec![("Cookie".to_string(), c)]).unwrap_or_default();
    let p = ridm_engine::probe_with(&url, &headers).await.map_err(|e| e.to_string())?;
    Ok(ProbeResult {
        filename: ridm_engine::sanitize_filename(&p.filename),
        size: p.size,
        supports_range: p.supports_range,
        content_type: p.content_type,
        final_url: p.final_url,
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
        let result = ridm_engine::download_resumable_control(&url, &dest, segments, cookie.map(|c| vec![("Cookie".to_string(), c)]).unwrap_or_default(), flag, move |p| {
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

#[tauri::command]
fn replace_file(from: String, to: String) -> Result<(), String> {
    let from = safe_dest(&from).ok_or("Invalid download path")?;
    let to = safe_dest(&to).ok_or("Invalid download path")?;
    std::fs::rename(&from, &to).map_err(|e| e.to_string())
}



fn urlencoding(s: &str) -> String { s.bytes().map(|b| match b { b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(), _ => format!("%{b:02X}") }).collect() }

fn start_bridge(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        let listener = match std::net::TcpListener::bind("127.0.0.1:17322") {
            Ok(l) => l,
            Err(_) => return,
        };
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { continue };
            let app = app.clone();
            std::thread::spawn(move || {
                use std::io::{Read, Write};
                let mut buf = vec![0u8; 65536];
                let n = stream.read(&mut buf).unwrap_or(0);
                let req = String::from_utf8_lossy(&buf[..n]).to_string();
                let mut respond = |status: &str, body: &str| {
                    let _ = stream.write_all(format!("HTTP/1.1 {status}\r\nContent-Type: application/json\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: POST, GET, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).as_bytes());
                };
                if req.starts_with("OPTIONS") { respond("204 No Content", ""); return; }
                if req.starts_with("GET /ping") { respond("200 OK", "{\"app\":\"r-idm\"}"); return; }
                if req.starts_with("POST /download") {
                    let body = req.split("\r\n\r\n").nth(1).unwrap_or("");
                    #[derive(serde::Deserialize)]
                    struct In { url: String, filename: Option<String>, cookie: Option<String> }
                    if let Ok(input) = serde_json::from_str::<In>(body) {
                        if input.url.starts_with("http://") || input.url.starts_with("https://") {
                            let label = format!("capture-{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0));
                            let mut q = format!("capture.html?url={}", urlencoding(&input.url));
                            if let Some(f) = &input.filename { q.push_str(&format!("&filename={}", urlencoding(&ridm_engine::sanitize_filename(f)))); }
                            if let Some(c) = &input.cookie { q.push_str(&format!("&cookie={}", urlencoding(c))); }
                            let _ = tauri::WebviewWindowBuilder::new(&app, label, tauri::WebviewUrl::App(q.into()))
                                .title("R-IDM")
                                .inner_size(460.0, 440.0)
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
            start_bridge(app.handle().clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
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
            default_download_dir
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
