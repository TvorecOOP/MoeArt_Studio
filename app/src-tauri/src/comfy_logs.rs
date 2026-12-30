use reqwest::Client;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::time::Duration;
use crate::config::load_saved_exe_path;

const COMFY_HOST: &str = "http://127.0.0.1:8188";

fn is_ignored_dir(name: &str) -> bool {
    matches!(
        name.to_lowercase().as_str(),
        "leveldb" | "indexeddb" | "cache" | "code cache" | "gpucache" | "crashpad" | "session storage" | "local storage" | "blob_storage"
    )
}

fn collect_logs_recursive(dir: &Path, out: &mut Vec<PathBuf>, depth: usize) {
    if depth > 3 { return; }
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            if p.is_dir() {
                if !is_ignored_dir(&name) {
                    collect_logs_recursive(&p, out, depth + 1);
                }
            } else if p.extension().map(|ext| ext == "log").unwrap_or(false) {
                out.push(p);
            }
        }
    }
}

fn read_text_smart(path: &Path) -> Option<String> {
    let bytes = std::fs::read(path).ok()?;
    if bytes.starts_with(&[0xFF, 0xFE]) {
        let u16s: Vec<u16> = bytes[2..].chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        return Some(String::from_utf16_lossy(&u16s));
    }
    Some(String::from_utf8_lossy(&bytes).into_owned())
}

#[tauri::command]
pub async fn read_comfy_logs() -> String {
    let mut header_info = String::new();

    if let Ok(client) = Client::builder().timeout(Duration::from_millis(800)).build() {
        if let Ok(resp) = client.get(format!("{}/system_stats", COMFY_HOST)).send().await {
            if let Ok(stats) = resp.json::<Value>().await {
                let ver = stats["system"]["comfyui_version"].as_str().unwrap_or("?");
                let py = stats["system"]["python_version"].as_str().unwrap_or("?");
                let dev_name = stats["devices"][0]["name"].as_str().unwrap_or("GPU");
                let vram_total = stats["devices"][0]["vram_total"].as_u64().unwrap_or(0) / (1024 * 1024);
                let vram_free = stats["devices"][0]["vram_free"].as_u64().unwrap_or(0) / (1024 * 1024);
                header_info.push_str(&format!(
                    "=== COMFYUI LIVE TELEMETRY (v{} | Python {}) ===\nGPU: {} | VRAM свободно: {} МБ / {} МБ\n",
                    ver, py.split_whitespace().next().unwrap_or(py), dev_name, vram_free, vram_total
                ));
            }
        }
        if let Ok(resp) = client.get(format!("{}/queue", COMFY_HOST)).send().await {
            if let Ok(q) = resp.json::<Value>().await {
                let running = q["queue_running"].as_array().map(|a| a.len()).unwrap_or(0);
                let pending = q["queue_pending"].as_array().map(|a| a.len()).unwrap_or(0);
                header_info.push_str(&format!(
                    "Очередь задач: в работе = {}, в ожидании = {}\n==================================================\n",
                    running, pending
                ));
            }
        }
    }

    let file_log = tokio::task::spawn_blocking(|| -> Option<String> {
        let mut all_logs: Vec<PathBuf> = Vec::new();
        if let Ok(appdata) = std::env::var("APPDATA") {
            let base = PathBuf::from(&appdata);
            collect_logs_recursive(&base.join("Comfy Desktop"), &mut all_logs, 0);
            collect_logs_recursive(&base.join("ComfyUI"), &mut all_logs, 0);
            collect_logs_recursive(&base.join("@comfyorgcomfyui-electron"), &mut all_logs, 0);
        }
        let saved_exe = load_saved_exe_path();
        if !saved_exe.is_empty() {
            if let Some(parent) = Path::new(&saved_exe).parent() { collect_logs_recursive(parent, &mut all_logs, 0); }
        }
        all_logs.sort_by_key(|p| std::fs::metadata(p).and_then(|m| m.modified()).ok());
        if let Some(latest) = all_logs.pop() {
            if let Some(content) = read_text_smart(&latest) {
                let ordered: Vec<&str> = content.lines().rev().take(100).collect::<Vec<_>>().into_iter().rev().collect();
                return Some(format!("[Файл лога: {}]\n{}", latest.display(), ordered.join("\n")));
            }
        }
        None
    }).await.unwrap_or(None);

    if let Some(fl) = file_log { return format!("{}{}", header_info, fl); }
    if !header_info.is_empty() { return format!("{}Текстовые .log файлы пока пусты.", header_info); }
    "Сервер ComfyUI остановлен, свежие лог-файлы не найдены.".into()
}
