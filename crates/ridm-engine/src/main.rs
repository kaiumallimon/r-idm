use std::io::Write;
use std::path::PathBuf;

#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() == 3 && args[1] == "probe" {
        match ridm_engine::probe(&args[2]).await {
            Ok(p) => {
                println!("filename:       {}", p.filename);
                println!(
                    "size:           {}",
                    p.size.map(|s| format!("{s} bytes")).unwrap_or_else(|| "unknown".into())
                );
                println!("range support:  {}", if p.supports_range { "yes (segmented possible)" } else { "no (single connection)" });
                println!("content type:   {}", p.content_type.unwrap_or_else(|| "unknown".into()));
                println!("final url:      {}", p.final_url);
            }
            Err(e) => {
                eprintln!("probe failed: {e}");
                std::process::exit(1);
            }
        }
        return;
    }
    if args.len() == 5 && args[1] == "seg" {
        let segments: u32 = args[4].parse().unwrap_or(8);
        let dest = PathBuf::from(&args[3]);
        let started = std::time::Instant::now();
        let speed = std::sync::Arc::new(std::sync::Mutex::new((std::time::Instant::now(), 0u64, 0.0f64)));
        let result = ridm_engine::download_resumable(&args[2], &dest, segments, move |p| {
            if let Some(total) = p.total {
                if total > 0 {
                    let mut state = speed.lock().unwrap();
                    let elapsed = state.0.elapsed().as_secs_f64();
                    if elapsed >= 0.5 {
                        let instant = (p.downloaded - state.1) as f64 / elapsed;
                        state.2 = if state.2 == 0.0 { instant } else { state.2 * 0.7 + instant * 0.3 };
                        state.0 = std::time::Instant::now();
                        state.1 = p.downloaded;
                    }
                    let rate = state.2;
                    let eta = if rate > 0.0 { (total - p.downloaded) as f64 / rate } else { 0.0 };
                    print!(
                        "\r{:.1}%  {:.1}/{:.1} MB  {:.2} MB/s  ETA {}s   ",
                        p.downloaded as f64 * 100.0 / total as f64,
                        p.downloaded as f64 / 1048576.0,
                        total as f64 / 1048576.0,
                        rate / 1048576.0,
                        eta as u64
                    );
                    let _ = std::io::stdout().flush();
                }
            }
        })
        .await;
        match result {
            Ok(bytes) => println!("\ndone: {} bytes in {:.1}s -> {}", bytes, started.elapsed().as_secs_f64(), dest.display()),
            Err(e) => {
                eprintln!("\nfailed: {e}");
                std::process::exit(1);
            }
        }
        return;
    }
    if args.len() != 3 {
        eprintln!("usage: ridm-cli <url> <output-file>");
        eprintln!("       ridm-cli probe <url>");
        eprintln!("       ridm-cli seg <url> <output-file> <segments>");
        std::process::exit(2);
    }
    let dest = PathBuf::from(&args[2]);
    let result = ridm_engine::download_single(&args[1], &dest, &Vec::new(), std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false)), |p| {
        match p.total {
            Some(total) if total > 0 => {
                let pct = p.downloaded as f64 * 100.0 / total as f64;
                print!("\r{:.1}%  {} / {} bytes", pct, p.downloaded, total);
            }
            _ => print!("\r{} bytes", p.downloaded),
        }
        let _ = std::io::stdout().flush();
    })
    .await;

    match result {
        Ok(bytes) => println!("\ndone: {} bytes -> {}", bytes, dest.display()),
        Err(e) => {
            eprintln!("\nfailed: {e}");
            std::process::exit(1);
        }
    }
}
