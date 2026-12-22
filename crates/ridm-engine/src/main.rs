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
        let result = ridm_engine::download_segmented(&args[2], &dest, segments, |p| {
            if let Some(total) = p.total {
                if total > 0 {
                    print!("\r{:.1}%  {} / {} bytes", p.downloaded as f64 * 100.0 / total as f64, p.downloaded, total);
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
    let result = ridm_engine::download_single(&args[1], &dest, |p| {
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
