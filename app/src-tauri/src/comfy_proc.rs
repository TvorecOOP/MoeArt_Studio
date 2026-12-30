use std::path::Path;
use std::process::Child;
use std::sync::Mutex;
use std::time::Duration;
use crate::config::load_saved_exe_path;
use crate::logger::push_log;

static COMFY: Mutex<Option<Child>> = Mutex::new(None);

pub(crate) async fn is_port_open() -> bool {
    tokio::time::timeout(Duration::from_millis(300), tokio::net::TcpStream::connect("127.0.0.1:8188"))
        .await.map(|r| r.is_ok()).unwrap_or(false)
}

#[tauri::command]
pub async fn start_comfy() -> Result<String, String> {
    push_log("INFO", "COMFY", "Проверка порта 127.0.0.1:8188...");
    if is_port_open().await { push_log("OK", "COMFY", "Сервер ComfyUI уже активен на порту 8188"); return Ok("already running".into()); }
    let exe = load_saved_exe_path();
    if exe.is_empty() { let e = "Путь к ComfyUI не задан! Нажмите кнопку выбора .exe рядом."; push_log("WARN", "CFG", e); return Err(e.into()); }
    if !Path::new(&exe).exists() { let e = format!("Файл не найден по сохранённому пути: {}", exe); push_log("ERR", "COMFY", &e); return Err(e); }

    push_log("INFO", "PROC", format!("Запуск в фоновом потоке: {}", exe));
    let exe_clone = exe.clone();
    tokio::task::spawn_blocking(move || -> Result<(), String> {
        let mut cmd = std::process::Command::new(&exe_clone);
        #[cfg(target_os = "windows")]
        { use std::os::windows::process::CommandExt; cmd.creation_flags(0x08000000); }
        let child = cmd.spawn().map_err(|e| e.to_string())?;
        if let Ok(mut guard) = COMFY.lock() { *guard = Some(child); }
        Ok(())
    }).await.map_err(|e| e.to_string())??;

    push_log("WAIT", "NET", "Ожидание инициализации PyTorch и API (до 90 сек)...");
    for sec in 1..=90 {
        if is_port_open().await { push_log("OK", "NET", format!("API ComfyUI готово к работе ({} сек)", sec)); return Ok("started".into()); }
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
    let err = "Таймаут ожидания запуска ComfyUI (90 сек)".to_string();
    push_log("ERR", "NET", &err);
    Err(err)
}

#[tauri::command]
pub async fn stop_comfy() -> Result<String, String> {
    push_log("WARN", "PROC", "Завершение процесса ComfyUI в фоне...");
    tokio::task::spawn_blocking(|| {
        if let Ok(mut guard) = COMFY.lock() { if let Some(mut child) = guard.take() { let _ = child.kill(); } }
        let exe = load_saved_exe_path();
        let exe_name = Path::new(&exe).file_name().and_then(|n| n.to_str()).unwrap_or("Comfy Desktop.exe");
        #[cfg(target_os = "windows")]
        { use std::os::windows::process::CommandExt; let _ = std::process::Command::new("taskkill").args(["/F", "/IM", exe_name]).creation_flags(0x08000000).output(); }
        push_log("OK", "PROC", format!("Процесс {} остановлен", exe_name));
    }).await.map_err(|e| e.to_string())?;
    Ok("stopped".into())
}

#[tauri::command]
pub async fn comfy_status() -> String {
    if is_port_open().await { "running".into() } else { "stopped".into() }
}
