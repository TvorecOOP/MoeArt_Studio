use base64::{engine::general_purpose, Engine as _};
use reqwest::Client;
use serde_json::{json, Value};
use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::process::Child;
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

static COMFY: Mutex<Option<Child>> = Mutex::new(None);
static APP_LOGS: Mutex<Option<VecDeque<String>>> = Mutex::new(None);

fn config_file_path() -> PathBuf {
    PathBuf::from(r"C:\Users\Admin\Desktop\Services\MoeArtStudio\app_settings.json")
}

fn load_saved_exe_path() -> String {
    if let Ok(raw) = std::fs::read_to_string(config_file_path()) {
        if let Ok(v) = serde_json::from_str::<Value>(&raw) {
            if let Some(p) = v.get("comfy_exe").and_then(|x| x.as_str()) {
                if !p.is_empty() {
                    return p.to_string();
                }
            }
        }
    }
    String::new()
}

fn save_exe_path(path: &str) {
    let mut cfg: Value = std::fs::read_to_string(config_file_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| json!({}));
    cfg["comfy_exe"] = json!(path);
    let _ = std::fs::write(config_file_path(), serde_json::to_string_pretty(&cfg).unwrap_or_default());
}

#[tauri::command]
fn get_ui_settings() -> Value {
    std::fs::read_to_string(config_file_path())
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .and_then(|v| v.get("ui").cloned())
        .unwrap_or_else(|| json!({}))
}

#[tauri::command]
fn save_ui_settings(ui: Value) -> Result<(), String> {
    let mut cfg: Value = std::fs::read_to_string(config_file_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| json!({}));
    cfg["ui"] = ui;
    std::fs::write(config_file_path(), serde_json::to_string_pretty(&cfg).unwrap_or_default())
        .map_err(|e| e.to_string())
}

fn push_log(level: &str, module: &str, msg: impl AsRef<str>) {
    let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default();
    let total_secs = now.as_secs() % 86400;
    let h = (total_secs / 3600 + 3) % 24;
    let m = (total_secs % 3600) / 60;
    let s = total_secs % 60;
    let ms = now.subsec_millis();
    let line = format!("{:02}:{:02}:{:02}.{:03} | {:<5} | {:<6} | {}", h, m, s, ms, level, module, msg.as_ref());

    if let Ok(mut guard) = APP_LOGS.lock() {
        let queue = guard.get_or_insert_with(|| VecDeque::with_capacity(300));
        if queue.len() >= 300 {
            queue.pop_front();
        }
        queue.push_back(line);
    }
}

#[tauri::command]
fn get_app_logs() -> Vec<String> {
    if let Ok(guard) = APP_LOGS.lock() {
        if let Some(queue) = guard.as_ref() {
            return queue.iter().cloned().collect();
        }
    }
    vec![]
}

#[tauri::command]
fn get_comfy_exe() -> String {
    load_saved_exe_path()
}

#[tauri::command]
async fn pick_comfy_exe() -> Result<String, String> {
    push_log("INFO", "CFG", "Открытие диалога выбора исполняемого файла...");
    let file = rfd::AsyncFileDialog::new()
        .set_title("Выберите Comfy Desktop.exe или запускающий скрипт")
        .add_filter("Executable", &["exe", "bat", "cmd"])
        .pick_file()
        .await;

    if let Some(handle) = file {
        let path_str = handle.path().to_string_lossy().to_string();
        save_exe_path(&path_str);
        push_log("OK", "CFG", format!("Путь сохранён: {}", path_str));
        return Ok(path_str);
    }
    Err("Выбор отменён".into())
}

async fn is_port_open() -> bool {
    tokio::time::timeout(
        Duration::from_millis(300),
        tokio::net::TcpStream::connect("127.0.0.1:8188"),
    )
    .await
    .map(|r| r.is_ok())
    .unwrap_or(false)
}

#[tauri::command]
async fn start_comfy() -> Result<String, String> {
    push_log("INFO", "COMFY", "Проверка порта 127.0.0.1:8188...");
    if is_port_open().await {
        push_log("OK", "COMFY", "Сервер ComfyUI уже активен на порту 8188");
        return Ok("already running".into());
    }

    let exe = load_saved_exe_path();
    if exe.is_empty() {
        let err = "Путь к ComfyUI не задан! Нажмите кнопку выбора .exe рядом.";
        push_log("WARN", "CFG", err);
        return Err(err.into());
    }
    if !Path::new(&exe).exists() {
        let err = format!("Файл не найден по сохранённому пути: {}", exe);
        push_log("ERR", "COMFY", &err);
        return Err(err);
    }

    push_log("INFO", "PROC", format!("Запуск в фоновом потоке: {}", exe));
    let exe_clone = exe.clone();
    tokio::task::spawn_blocking(move || -> Result<(), String> {
        let mut cmd = std::process::Command::new(&exe_clone);
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000);
        }
        let child = cmd.spawn().map_err(|e| e.to_string())?;
        if let Ok(mut guard) = COMFY.lock() {
            *guard = Some(child);
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())??;

    push_log("WAIT", "NET", "Ожидание инициализации PyTorch и API (до 90 сек)...");
    for sec in 1..=90 {
        if is_port_open().await {
            push_log("OK", "NET", format!("API ComfyUI готово к работе ({} сек)", sec));
            return Ok("started".into());
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
    let err = "Таймаут ожидания запуска ComfyUI (90 сек)".to_string();
    push_log("ERR", "NET", &err);
    Err(err)
}

#[tauri::command]
async fn stop_comfy() -> Result<String, String> {
    push_log("WARN", "PROC", "Завершение процесса ComfyUI в фоне...");
    tokio::task::spawn_blocking(|| {
        if let Ok(mut guard) = COMFY.lock() {
            if let Some(mut child) = guard.take() {
                let _ = child.kill();
            }
        }
        let exe = load_saved_exe_path();
        let exe_name = Path::new(&exe)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("Comfy Desktop.exe");

        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            let _ = std::process::Command::new("taskkill")
                .args(["/F", "/IM", exe_name])
                .creation_flags(0x08000000)
                .output();
        }
        push_log("OK", "PROC", format!("Процесс {} остановлен", exe_name));
    })
    .await
    .map_err(|e| e.to_string())?;

    Ok("stopped".into())
}

#[tauri::command]
async fn comfy_status() -> String {
    if is_port_open().await {
        "running".into()
    } else {
        "stopped".into()
    }
}
fn collect_logs_recursive(dir: &Path, out: &mut Vec<PathBuf>, depth: usize) {
    if depth > 3 {
        return;
    }
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                collect_logs_recursive(&p, out, depth + 1);
            } else if p.extension().map(|ext| ext == "log").unwrap_or(false) {
                out.push(p);
            }
        }
    }
}

fn read_text_smart(path: &Path) -> Option<String> {
    let bytes = std::fs::read(path).ok()?;
    if bytes.starts_with(&[0xFF, 0xFE]) {
        let u16s: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .collect();
        return Some(String::from_utf16_lossy(&u16s));
    }
    Some(String::from_utf8_lossy(&bytes).into_owned())
}

#[tauri::command]
async fn read_comfy_logs() -> String {
    let mut header_info = String::new();

    if let Ok(client) = Client::builder().timeout(Duration::from_millis(800)).build() {
        if let Ok(resp) = client.get("http://127.0.0").send().await {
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
        if let Ok(resp) = client.get("http://127.0.0").send().await {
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
            if let Some(parent) = Path::new(&saved_exe).parent() {
                collect_logs_recursive(parent, &mut all_logs, 0);
            }
        }

        all_logs.sort_by_key(|p| std::fs::metadata(p).and_then(|m| m.modified()).ok());

        if let Some(latest) = all_logs.pop() {
            if let Some(content) = read_text_smart(&latest) {
                let lines: Vec<&str> = content.lines().rev().take(100).collect();
                let ordered: Vec<&str> = lines.into_iter().rev().collect();
                return Some(format!("[Файл лога: {}]\n{}", latest.display(), ordered.join("\n")));
            }
        }
        None
    })
    .await
    .unwrap_or(None);

    if let Some(fl) = file_log {
        return format!("{}{}", header_info, fl);
    }

    if !header_info.is_empty() {
        return format!("{}Текстовые .log файлы пока пусты.", header_info);
    }

    "Сервер ComfyUI остановлен, свежие лог-файлы не найдены.".into()
}

#[tauri::command]
async fn get_vram_gb() -> Result<u64, String> {
    let client = Client::builder().timeout(Duration::from_secs(2)).build().map_err(|e| e.to_string())?;
    let base = "http://127.0.0.1:8188";
    let stats: Value = client
        .get(format!("{}/system_stats", base))
        .send()
        .await
        .map_err(|e| e.to_string())?
        .json()
        .await
        .map_err(|e| e.to_string())?;

    let vram_bytes = stats["devices"][0]["vram_total"].as_u64().unwrap_or(0);
    let gb = (vram_bytes as f64 / (1024.0 * 1024.0 * 1024.0)).round() as u64;
    Ok(gb)
}

#[tauri::command]
async fn interrupt_comfy() -> Result<String, String> {
    push_log("WARN", "COMFY", "Отправка сигнала прерывания генерации (POST /interrupt)...");
    let client = Client::builder().timeout(Duration::from_secs(3)).build().map_err(|e| e.to_string())?;
    let base = "http://127.0.0.1:8188";
    let _ = client.post(format!("{}/interrupt", base)).send().await;
    let _ = client.post(format!("{}/queue", base)).json(&json!({"clear": true})).send().await;
    push_log("OK", "COMFY", "Сигнал прерывания принят сервером.");
    Ok("interrupted".into())
}

fn media_root_dir() -> std::path::PathBuf {
    std::path::PathBuf::from(r"C:\Users\Admin\Desktop\Services\MoeArtStudio\media")
}

fn resolve_safe_subpath(rel: &str) -> Result<std::path::PathBuf, String> {
    let base = media_root_dir();
    let _ = std::fs::create_dir_all(&base);
    let _ = std::fs::create_dir_all(base.join("Избранное"));
    let mut target = base.clone();
    for part in rel.replace('\\', "/").split('/') {
        let p = part.trim();
        if p.is_empty() || p == "." { continue; }
        if p == ".." || p.contains(':') { return Err("Недопустимый путь".into()); }
        target.push(p);
    }
    Ok(target)
}

#[tauri::command]
async fn list_media(rel_path: String) -> Result<Value, String> {
    let dir = resolve_safe_subpath(&rel_path)?;
    let _ = tokio::fs::create_dir_all(&dir).await;
    let mut folders: Vec<String> = Vec::new();
    let mut files: Vec<Value> = Vec::new();

    if let Ok(mut rd) = tokio::fs::read_dir(&dir).await {
        while let Ok(Some(entry)) = rd.next_entry().await {
            let name = entry.file_name().to_string_lossy().to_string();
            if let Ok(ft) = entry.file_type().await {
                if ft.is_dir() {
                    folders.push(name);
                } else if ft.is_file() && name.to_lowercase().ends_with(".png") {
                    let path = entry.path();
                    let modified = entry.metadata().await.ok()
                        .and_then(|m| m.modified().ok())
                        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                        .map(|d| d.as_secs()).unwrap_or(0);
                    let meta: Value = tokio::fs::read_to_string(path.with_extension("json")).await.ok()
                        .and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_else(|| json!({}));
                    files.push(json!({ "name": name, "modified": modified, "meta": meta }));
                }
            }
        }
    }
    folders.sort_by(|a, b| {
        if a == "Избранное" { std::cmp::Ordering::Less }
        else if b == "Избранное" { std::cmp::Ordering::Greater }
        else { a.to_lowercase().cmp(&b.to_lowercase()) }
    });
    files.sort_by(|a, b| b["modified"].as_u64().unwrap_or(0).cmp(&a["modified"].as_u64().unwrap_or(0)));
    Ok(json!({ "folders": folders, "files": files }))
}

#[tauri::command]
async fn read_media_b64(rel_path: String, file_name: String) -> Result<String, String> {
    let dir = resolve_safe_subpath(&rel_path)?;
    let safe_name = Path::new(&file_name).file_name().ok_or("Некорректное имя файла")?;
    let bytes = tokio::fs::read(dir.join(safe_name)).await.map_err(|e| e.to_string())?;
    Ok(format!("data:image/png;base64,{}", general_purpose::STANDARD.encode(&bytes)))
}

#[tauri::command]
async fn create_media_folder(rel_path: String, folder_name: String) -> Result<(), String> {
    let clean: String = folder_name.trim().chars()
        .filter(|c| !['\\', '/', ':', '*', '?', '"', '<', '>', '|'].contains(c)).collect();
    if clean.is_empty() || clean == "." || clean == ".." { return Err("Некорректное имя папки".into()); }
    let dir = resolve_safe_subpath(&rel_path)?;
    tokio::fs::create_dir_all(dir.join(clean)).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn move_media_file(src_rel: String, dst_rel: String, file_name: String) -> Result<(), String> {
    let src_dir = resolve_safe_subpath(&src_rel)?;
    let dst_dir = resolve_safe_subpath(&dst_rel)?;
    let _ = tokio::fs::create_dir_all(&dst_dir).await;
    let safe_name = Path::new(&file_name).file_name().ok_or("Некорректное имя")?;
    let src_png = src_dir.join(safe_name);
    let dst_png = dst_dir.join(safe_name);
    tokio::fs::rename(&src_png, &dst_png).await.map_err(|e| e.to_string())?;
    let src_json = src_png.with_extension("json");
    if src_json.exists() { let _ = tokio::fs::rename(&src_json, dst_png.with_extension("json")).await; }
    Ok(())
}

#[tauri::command]
async fn favorite_media_file(src_rel: String, file_name: String) -> Result<(), String> {
    let src_dir = resolve_safe_subpath(&src_rel)?;
    let fav_dir = resolve_safe_subpath("Избранное")?;
    let safe_name = Path::new(&file_name).file_name().ok_or("Некорректное имя")?;
    let src_png = src_dir.join(safe_name);
    let dst_png = fav_dir.join(safe_name);
    tokio::fs::copy(&src_png, &dst_png).await.map_err(|e| e.to_string())?;
    let src_json = src_png.with_extension("json");
    if src_json.exists() { let _ = tokio::fs::copy(&src_json, dst_png.with_extension("json")).await; }
    Ok(())
}

#[tauri::command]
async fn delete_media_file(rel_path: String, file_name: String) -> Result<(), String> {
    let dir = resolve_safe_subpath(&rel_path)?;
    let safe_name = Path::new(&file_name).file_name().ok_or("Некорректное имя")?;
    let png = dir.join(safe_name);
    let _ = tokio::fs::remove_file(&png).await;
    let _ = tokio::fs::remove_file(png.with_extension("json")).await;
    Ok(())
}

#[tauri::command]
async fn get_sampler_info() -> Result<Value, String> {
    let client = Client::builder().timeout(Duration::from_secs(3)).build().map_err(|e| e.to_string())?;
    let base = "http://127.0.0.1:8188";
    let resp: Value = client
        .get(format!("{}/object_info/KSamplerAdvanced", base))
        .send()
        .await
        .map_err(|e| e.to_string())?
        .json()
        .await
        .map_err(|e| e.to_string())?;

    let samplers = resp["KSamplerAdvanced"]["input"]["required"]["sampler_name"][0].clone();
    let schedulers = resp["KSamplerAdvanced"]["input"]["required"]["scheduler"][0].clone();
    Ok(json!({ "samplers": samplers, "schedulers": schedulers }))
}

#[tauri::command]
async fn get_models() -> Result<Vec<String>, String> {
    let client = Client::builder().timeout(Duration::from_secs(3)).build().map_err(|e| e.to_string())?;
    let base = "http://127.0.0.1:8188";
    let resp: Value = client
        .get(format!("{}/object_info/CheckpointLoaderSimple", base))
        .send()
        .await
        .map_err(|e| e.to_string())?
        .json()
        .await
        .map_err(|e| e.to_string())?;

    let mut list = Vec::new();
    if let Some(arr) = resp["CheckpointLoaderSimple"]["input"]["required"]["ckpt_name"][0].as_array() {
        for item in arr {
            if let Some(s) = item.as_str() {
                list.push(s.to_string());
            }
        }
    }
    Ok(list)
}

#[tauri::command]
async fn generate_direct(
    prompt: String,
    negative: String,
    model: Option<String>,
    width: Option<u64>,
    height: Option<u64>,
    batch_size: Option<u64>,
    steps: Option<u64>,
    cfg: Option<f64>,
    sampler: Option<String>,
    scheduler: Option<String>,
    seed: Option<i64>,
    save_rel_path: Option<String>,
) -> Result<Value, String> {
    push_log("INFO", "WORK", "Загрузка графа sdxl_simple_example.json...");

    let wf_path = if Path::new("sdxl_simple_example.json").exists() {
        "sdxl_simple_example.json".to_string()
    } else {
        r"C:\Users\Admin\Desktop\Services\MoeArtStudio\sdxl_simple_example.json".to_string()
    };

    let wf_raw = tokio::fs::read_to_string(&wf_path).await.map_err(|e| {
        let err = format!("Не удалось открыть {}: {}", wf_path, e);
        push_log("ERR", "FS", &err);
        err
    })?;

    let mut wf: Value = serde_json::from_str(wf_raw.trim_start_matches('\u{feff}')).map_err(|e| {
        let err = format!("Ошибка парсинга JSON: {}", e);
        push_log("ERR", "JSON", &err);
        err
    })?;

    if let Some(v) = wf.get_mut("6").and_then(|n| n.get_mut("inputs")).and_then(|i| i.get_mut("text")) { *v = json!(prompt); }
    if let Some(v) = wf.get_mut("15").and_then(|n| n.get_mut("inputs")).and_then(|i| i.get_mut("text")) { *v = json!(prompt); }
    if let Some(v) = wf.get_mut("7").and_then(|n| n.get_mut("inputs")).and_then(|i| i.get_mut("text")) { *v = json!(negative); }
    if let Some(v) = wf.get_mut("16").and_then(|n| n.get_mut("inputs")).and_then(|i| i.get_mut("text")) { *v = json!(negative); }

    let actual_seed: u64 = match seed {
        Some(s) if s >= 0 => s as u64,
        _ => SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos() as u64 % 1_000_000_000_000,
    };
    if let Some(v) = wf.get_mut("10").and_then(|n| n.get_mut("inputs")).and_then(|i| i.get_mut("noise_seed")) {
        *v = json!(actual_seed);
    }

    if let Some(ref m) = model {
        if !m.is_empty() {
            if let Some(v) = wf.get_mut("4").and_then(|n| n.get_mut("inputs")).and_then(|i| i.get_mut("ckpt_name")) { *v = json!(m); }
            if let Some(v) = wf.get_mut("12").and_then(|n| n.get_mut("inputs")).and_then(|i| i.get_mut("ckpt_name")) { *v = json!(m); }
        }
    }

    let w = width.unwrap_or(832);
    let h = height.unwrap_or(1216);
    let bs = batch_size.unwrap_or(1).max(1);
    if let Some(v) = wf.get_mut("5").and_then(|n| n.get_mut("inputs")).and_then(|i| i.get_mut("width")) { *v = json!(w); }
    if let Some(v) = wf.get_mut("5").and_then(|n| n.get_mut("inputs")).and_then(|i| i.get_mut("height")) { *v = json!(h); }
    if let Some(v) = wf.get_mut("5").and_then(|n| n.get_mut("inputs")).and_then(|i| i.get_mut("batch_size")) { *v = json!(bs); }

    let st = steps.unwrap_or(28).clamp(5, 60);
    if let Some(v) = wf.get_mut("20").and_then(|n| n.get_mut("inputs")).and_then(|i| i.get_mut("value")) { *v = json!(st); }
    if let Some(v) = wf.get_mut("21").and_then(|n| n.get_mut("inputs")).and_then(|i| i.get_mut("value")) { *v = json!(st); }

    let cfg_val = cfg.unwrap_or(5.0).clamp(1.0, 20.0);
    let smp_val = sampler.unwrap_or_else(|| "euler_ancestral".into());
    let sch_val = scheduler.unwrap_or_else(|| "normal".into());

    for node_id in ["10", "11"] {
        if let Some(inputs) = wf.get_mut(node_id).and_then(|n| n.get_mut("inputs")) {
            inputs["steps"] = json!(st);
            inputs["end_at_step"] = json!(st);
            inputs["cfg"] = json!(cfg_val);
            inputs["sampler_name"] = json!(smp_val);
            inputs["scheduler"] = json!(sch_val);
        }
    }

    push_log("INFO", "PARAMS", format!("{}x{} | Шаги: {} | CFG: {:.1} | {}/{} | Seed: {}", w, h, st, cfg_val, smp_val, sch_val, actual_seed));

    let client = Client::builder().timeout(Duration::from_secs(600)).build().map_err(|e| e.to_string())?;
    let comfy_url = "http://127.0.0.1:8188";

    push_log("NET", "POST", format!("Отправка POST {}/prompt...", comfy_url));
    let resp: Value = client
        .post(format!("{}/prompt", comfy_url))
        .json(&json!({"prompt": wf, "client_id": "moeart-desktop"}))
        .send()
        .await
        .map_err(|e| {
            let err = format!("Сбой соединения с ComfyUI: {}", e);
            push_log("ERR", "NET", &err);
            err
        })?
        .json()
        .await
        .map_err(|e| e.to_string())?;

    let prompt_id = resp["prompt_id"]
        .as_str()
        .ok_or_else(|| {
            let err = format!("Некорректный ответ ComfyUI: {}", resp);
            push_log("ERR", "COMFY", &err);
            err
        })?
        .to_string();

    push_log("OK", "QUEUE", format!("Задача в очереди. ID: {}", prompt_id));

    for i in 1..300 {
        tokio::time::sleep(Duration::from_secs(1)).await;
        let hist: Value = client
            .get(format!("{}/history/{}", comfy_url, prompt_id))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;

        if let Some(entry) = hist.get(&prompt_id) {
            push_log("OK", "RENDER", format!("Рендер завершен за {} сек. Загрузка...", i));
            let outputs = entry.get("outputs").ok_or("Нет outputs")?;
            let node = outputs.get("19")
                .or_else(|| outputs.as_object().and_then(|o| o.values().next()))
                .ok_or("Нет выходной ноды")?;
            let images_arr = node["images"].as_array().ok_or("Нет массива images")?;
                        let target_dir = resolve_safe_subpath(save_rel_path.as_deref().unwrap_or(""))?;
            let _ = tokio::fs::create_dir_all(&target_dir).await;
            let mut results_b64: Vec<String> = Vec::new();

            let meta_json = json!({
                "width": w,
                "height": h,
                "modelName": model.as_deref().unwrap_or("По умолчанию"),
                "steps": st,
                "cfg": cfg_val,
                "sampler": smp_val,
                "scheduler": sch_val,
                "seed": actual_seed,
                "prompt": prompt,
                "negative": negative
            });

            for (idx, img) in images_arr.iter().enumerate() {
                let filename = img["filename"].as_str().unwrap_or_default();
                if filename.is_empty() { continue; }
                let subfolder = img["subfolder"].as_str().unwrap_or("");
                let img_type = img["type"].as_str().unwrap_or("output");

                let url = format!("{}/view?filename={}&subfolder={}&type={}", comfy_url, filename, subfolder, img_type);
                let bytes = client.get(&url).send().await.map_err(|e| e.to_string())?.bytes().await.map_err(|e| e.to_string())?;

                let file_tag = if images_arr.len() > 1 {
                    format!("{}_{}", prompt_id, idx + 1)
                } else {
                    prompt_id.clone()
                };
                let out_path = target_dir.join(format!("{}.png", file_tag));
                tokio::fs::write(&out_path, &bytes).await.map_err(|e| e.to_string())?;
                let _ = tokio::fs::write(out_path.with_extension("json"), serde_json::to_string(&meta_json).unwrap_or_default()).await;

                let size_kb = bytes.len() / 1024;
                push_log("OK", "DISK", format!("Сохранено: {}.png ({} КБ)", file_tag, size_kb));

                let b64 = general_purpose::STANDARD.encode(&bytes);
                results_b64.push(format!("data:image/png;base64,{}", b64));
            }
            return Ok(json!({ "images": results_b64, "seed": actual_seed }));
        }
        if i % 3 == 0 {
            push_log("WAIT", "GPU", format!("Сэмплирование KSampler... {} сек", i));
        }
    }

    push_log("ERR", "TIME", "Таймаут ожидания (300 сек)");
    Err("Таймаут генерации".into())
}


pub fn run() {
    push_log("INFO", "BOOT", "Инициализация ядра MoeArt Studio v0.1.0...");
    let saved = load_saved_exe_path();
    if saved.is_empty() {
        push_log("WARN", "CFG", "Путь к ComfyUI ещё не указан. Выберите .exe файл в интерфейсе.");
    } else {
        push_log("INFO", "CFG", format!("Загружен путь к ComfyUI: {}", saved));
    }

    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            start_comfy,
            stop_comfy,
            comfy_status,
            read_comfy_logs,
            generate_direct,
            get_app_logs,
            get_comfy_exe,
            pick_comfy_exe,
            get_models,
            get_ui_settings,
            save_ui_settings,
            get_vram_gb,
            interrupt_comfy,
            get_sampler_info,
            list_media,
            read_media_b64,
            create_media_folder,
            move_media_file,
            favorite_media_file,
            delete_media_file
        ])
        .setup(|_app| {
            push_log("INFO", "NET", "Запуск фонового LAN-сервера (порт 8000)...");
            std::thread::spawn(|| {
                let rt = tokio::runtime::Runtime::new().unwrap();
                rt.block_on(async {
                    moeart_core::run().await;
                });
            });
push_log("OK", "BOOT", "Система готова к работе.");
Ok(())
})
.run(tauri::generate_context!())
.expect("error while running tauri application");
}