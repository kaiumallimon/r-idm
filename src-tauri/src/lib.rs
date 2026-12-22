use serde::Serialize;
use std::path::PathBuf;
use tauri::Emitter;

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
    status: String,
    error: Option<String>,
}

#[tauri::command]
async fn probe_url(url: String) -> Result<ProbeResult, String> {
    let p = ridm_engine::probe(&url).await.map_err(|e| e.to_string())?;
    Ok(ProbeResult {
        filename: p.filename,
        size: p.size,
        supports_range: p.supports_range,
        content_type: p.content_type,
        final_url: p.final_url,
    })
}

#[tauri::command]
async fn start_download(
    app: tauri::AppHandle,
    id: String,
    url: String,
    dest: String,
    segments: u32,
) -> Result<(), String> {
    let dest = PathBuf::from(dest);
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    tokio::spawn(async move {
        let app2 = app.clone();
        let id2 = id.clone();
        let result = ridm_engine::download_resumable(&url, &dest, segments, move |p| {
            let _ = app2.emit(
                "download-progress",
                ProgressEvent {
                    id: id2.clone(),
                    downloaded: p.downloaded,
                    total: p.total,
                    status: "downloading".into(),
                    error: None,
                },
            );
        })
        .await;
        let (status, error) = match result {
            Ok(_) => ("completed".to_string(), None),
            Err(e) => ("failed".to_string(), Some(e.to_string())),
        };
        let _ = app.emit(
            "download-progress",
            ProgressEvent { id, downloaded: 0, total: None, status, error },
        );
    });
    Ok(())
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
        .invoke_handler(tauri::generate_handler![probe_url, start_download, default_download_dir])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
